import fs from 'node:fs';
import path from 'node:path';
import type { Archive, AnchorArchive, ChartArchive, RiskEvent, ScoreCardRecord, ScorePoint, SlashEvent } from './types.js';
import { emptyArchive } from './types.js';

/** Reads the archive, or returns an empty one when the file doesn't exist
 * yet. A corrupt file is never silently discarded — losing accumulated
 * history is worse than failing loudly. */
export function loadArchive(filePath: string): Archive {
  if (!fs.existsSync(filePath)) return emptyArchive();
  const raw = fs.readFileSync(filePath, 'utf-8');
  const parsed = JSON.parse(raw) as Archive;
  if (parsed.version !== 1 || typeof parsed.anchors !== 'object' || parsed.anchors === null) {
    throw new Error(`Unrecognized archive format at ${filePath}`);
  }
  return parsed;
}

/** Writes via a temp file + rename so a crash mid-write can't truncate the
 * archive, and keeps one .bak copy of the previous contents. */
export function saveArchive(filePath: string, archive: Archive): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  if (fs.existsSync(filePath)) {
    fs.copyFileSync(filePath, `${filePath}.bak`);
  }
  writeJson(filePath, archive);
}

function writeJson(filePath: string, value: unknown): void {
  const tmp = `${filePath}.tmp`;
  // Compact: the file is read by programs, and holds tens of thousands of points.
  fs.writeFileSync(tmp, JSON.stringify(value));
  fs.renameSync(tmp, filePath);
}

/** Points per anchor in the chart file. Next.js caches a fetched body as
 * base64 and only up to 2 MB, so about 1.5 MB of JSON; at some 50 bytes a
 * point, 200 stay under that for 140 anchors. */
export const CHART_POINTS = 200;

/** Keeps at most `max` of the given points, evenly spread over the list, the
 * first and last always among them. Every point kept is a real report. */
function thin(points: ScorePoint[], max: number): ScorePoint[] {
  if (points.length <= max) return points;
  const step = (points.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, k) => points[Math.round(k * step)]);
}

/** What the dashboard's charts need from the archive: a thinned score
 * history per anchor and its slashes. The archive itself grows by half a
 * megabyte a day and is too large to download for every page view. Only the
 * latest point with evidence carries its hash: the one the dashboard links. */
export function chartArchive(archive: Archive, max = CHART_POINTS): ChartArchive {
  const anchors: ChartArchive['anchors'] = {};
  for (const [anchorId, { scoreHistory, slashEvents }] of Object.entries(archive.anchors)) {
    const latest = [...scoreHistory].reverse().find((p) => p.evidence);
    const points = thin(scoreHistory, latest ? max - 1 : max);
    const kept = !latest || points.includes(latest) ? points : mergeSorted(points, [latest], scorePointKey);
    anchors[anchorId] = {
      scoreHistory: kept.map((p) => (p === latest ? p : { timestamp: p.timestamp, score: p.score })),
      slashEvents,
    };
  }
  return { version: 1, updatedAt: archive.updatedAt, thinned: true, anchors };
}

/** `history.json` → `history-chart.json`, in the same directory. */
export const chartPath = (archivePath: string) =>
  path.join(path.dirname(archivePath), `${path.basename(archivePath, '.json')}-chart.json`);

export function saveChartArchive(archivePath: string, archive: Archive): void {
  writeJson(chartPath(archivePath), chartArchive(archive));
}

function mergeSorted<T>(existing: T[], incoming: T[], keyOf: (item: T) => string): T[] {
  const byKey = new Map(existing.map((item) => [keyOf(item), item]));
  for (const item of incoming) {
    byKey.set(keyOf(item), item);
  }
  return Array.from(byKey.values()).sort((a, b) => keyOf(a).localeCompare(keyOf(b)));
}

export const scorePointKey = (p: ScorePoint) => `${p.timestamp}|${p.score}`;
export const slashEventKey = (e: SlashEvent) => `${e.timestamp}|${e.amountStroops}`;
export const riskEventKey = (e: RiskEvent) => `${e.timestamp}|${e.riskReason}`;
export const scoreCardKey = (c: ScoreCardRecord) => `${c.timestamp}|${c.inputsHash}`;

/** Merges one anchor's freshly-read events into what's already archived.
 * Existing entries are never removed — a run that reads nothing (RPC
 * hiccup, pruned window) leaves the archive intact. */
export function mergeAnchor(
  existing: AnchorArchive | undefined,
  incoming: {
    scoreHistory: ScorePoint[];
    slashEvents: SlashEvent[];
    riskEvents?: RiskEvent[];
    scoreCards?: ScoreCardRecord[];
  },
): AnchorArchive {
  const base: AnchorArchive = existing ?? { scoreHistory: [], slashEvents: [] };
  return {
    scoreHistory: mergeSorted(base.scoreHistory, incoming.scoreHistory, scorePointKey),
    slashEvents: mergeSorted(base.slashEvents, incoming.slashEvents, slashEventKey),
    riskEvents: mergeSorted(base.riskEvents ?? [], incoming.riskEvents ?? [], riskEventKey),
    scoreCards: mergeSorted(base.scoreCards ?? [], incoming.scoreCards ?? [], scoreCardKey),
  };
}

import { stroopsToXlm } from './format';
import type { AnchorViewModel, ScorePoint, SlashEvent } from './types';

/** The public Soroban RPC only serves contract events for the last 7 days,
 * so a chart built from RPC alone can never show more than that. The
 * history-archiver service on the collector host merges every run's events
 * into a durable file and serves it over HTTP; this reads that file and
 * unions it with whatever the live read returned.
 *
 * Fetched server-side only (the URL is plain HTTP on the collector host, so
 * a browser on an HTTPS page would refuse it as mixed content). */
const ARCHIVE_URL = process.env.HISTORY_ARCHIVE_URL ?? '';
const FETCH_TIMEOUT_MS = Number(process.env.HISTORY_FETCH_TIMEOUT_MS ?? '5000');

interface ArchiveFile {
  version: number;
  updatedAt: string;
  /** Set in the archiver's small chart file (history-chart.json), which
   * keeps an even selection of each anchor's points. */
  thinned?: boolean;
  anchors: Record<
    string,
    {
      scoreHistory: Array<{ timestamp: string; score: number; evidence?: string }>;
      slashEvents: Array<{ timestamp: string; amountStroops: string }>;
    }
  >;
}

export async function fetchArchive(): Promise<ArchiveFile | null> {
  if (!ARCHIVE_URL) return null;
  try {
    const res = await fetch(ARCHIVE_URL, {
      // Cached with the page; `no-store` would force every request dynamic.
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const parsed = (await res.json()) as ArchiveFile;
    if (parsed.version !== 1 || typeof parsed.anchors !== 'object' || parsed.anchors === null) {
      throw new Error('unrecognized archive format');
    }
    return parsed;
  } catch (err) {
    // The archive is an enrichment, never a requirement: a live dashboard
    // with a short chart beats no dashboard at all.
    console.warn(`[dashboard] history archive unavailable (${ARCHIVE_URL}):`, (err as Error).message);
    return null;
  }
}

function unionBy<T>(a: T[], b: T[], keyOf: (item: T) => string): T[] {
  const byKey = new Map(a.map((item) => [keyOf(item), item]));
  for (const item of b) byKey.set(keyOf(item), item);
  return Array.from(byKey.values()).sort((x, y) => keyOf(x).localeCompare(keyOf(y)));
}

/** Skips entries an older archive may hold in a shape we can't read. The
 * archive enriches the live view; it must never be able to break it. */
function toSlashEvents(entries: Array<{ timestamp: string; amountStroops: string }>): SlashEvent[] {
  return entries.flatMap((e) => {
    if (!/^-?\d+$/.test(String(e.amountStroops))) return [];
    return [{ timestamp: e.timestamp, amount: stroopsToXlm(BigInt(e.amountStroops)) }];
  });
}

const scoreKey = (p: ScorePoint) => `${p.timestamp}|${p.score}`;

// The archive holds every report ever made — the retired simulated anchors
// alone reported every minute for a week — and all of it would otherwise be
// shipped to the browser for a chart a few hundred pixels wide.
export const MAX_CHART_POINTS = 500;

/** Keeps at most `max` of the given points, evenly spread over the list.
 * Every point kept is a real report: nothing is averaged or interpolated.
 * The first and last points and the latest one carrying evidence are
 * always kept, so the chart's span and the evidence link stay exact. */
export function thinHistory(points: ScorePoint[], max = MAX_CHART_POINTS): ScorePoint[] {
  if (points.length <= max) return points;
  const keep = new Set<number>([0, points.length - 1]);
  for (let i = points.length - 1; i >= 0; i--) {
    if (points[i].evidence) {
      keep.add(i);
      break;
    }
  }
  const step = (points.length - 1) / (max - keep.size + 1);
  for (let k = 1; keep.size < max; k++) keep.add(Math.round(k * step));
  return [...keep].sort((a, b) => a - b).map((i) => points[i]);
}
const slashKey = (e: SlashEvent) => `${e.timestamp}|${e.amount}`;

/** The live points to add to the archived ones. A thinned archive already
 * covers the time up to its last point; adding every live point of the last
 * week there would stretch that week over nearly half of the chart. */
function liveScores(anchor: AnchorViewModel, archived: ScorePoint[], thinned?: boolean): ScorePoint[] {
  const last = archived.at(-1);
  if (!thinned || !last) return anchor.scoreHistory;
  return anchor.scoreHistory.filter((p) => p.timestamp > last.timestamp);
}

/** Unions archived history into the live anchors. Live data wins nothing and
 * loses nothing — both sides are merged, so a gap in either is filled by the
 * other. */
export function mergeArchiveInto(
  anchors: AnchorViewModel[],
  archive: ArchiveFile | null,
): AnchorViewModel[] {
  if (!archive) return anchors;
  return anchors.map((anchor) => {
    const archived = archive.anchors[anchor.anchorId];
    if (!archived) return anchor;
    return {
      ...anchor,
      scoreHistory: thinHistory(unionBy(liveScores(anchor, archived.scoreHistory, archive.thinned), archived.scoreHistory, scoreKey)),
      slashEvents: unionBy(anchor.slashEvents, toSlashEvents(archived.slashEvents), slashKey),
    };
  });
}

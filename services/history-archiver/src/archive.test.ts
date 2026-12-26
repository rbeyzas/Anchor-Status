import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CHART_POINTS, chartArchive, chartPath, loadArchive, mergeAnchor, saveArchive, saveChartArchive } from './archive.js';
import { emptyArchive } from './types.js';

describe('mergeAnchor', () => {
  it('keeps existing entries when a run returns nothing', () => {
    const existing = {
      scoreHistory: [{ timestamp: '2026-09-17T10:00:00Z', score: 80 }],
      slashEvents: [{ timestamp: '2026-09-17T10:00:00Z', amountStroops: '100' }],
    };
    // Every existing entry survives; the merge may add an empty riskEvents list.
    expect(mergeAnchor(existing, { scoreHistory: [], slashEvents: [] })).toMatchObject(existing);
  });

  it('does not duplicate an entry seen in two overlapping runs', () => {
    const point = { timestamp: '2026-09-17T10:00:00Z', score: 80 };
    const once = mergeAnchor(undefined, { scoreHistory: [point], slashEvents: [] });
    const twice = mergeAnchor(once, { scoreHistory: [point], slashEvents: [] });
    expect(twice.scoreHistory).toHaveLength(1);
  });

  it('keeps two different scores that share a ledger close time', () => {
    const merged = mergeAnchor(undefined, {
      scoreHistory: [
        { timestamp: '2026-09-17T10:00:00Z', score: 80 },
        { timestamp: '2026-09-17T10:00:00Z', score: 75 },
      ],
      slashEvents: [],
    });
    expect(merged.scoreHistory).toHaveLength(2);
  });

  it('sorts merged history oldest first', () => {
    const merged = mergeAnchor(
      { scoreHistory: [{ timestamp: '2026-09-17T12:00:00Z', score: 60 }], slashEvents: [] },
      { scoreHistory: [{ timestamp: '2026-09-17T09:00:00Z', score: 90 }], slashEvents: [] },
    );
    expect(merged.scoreHistory.map((p) => p.score)).toEqual([90, 60]);
  });
});

describe('mergeAnchor risk events', () => {
  it('reads an archive written before risk tracking, and adds risk events to it', () => {
    const old = { scoreHistory: [{ timestamp: '2026-09-17T10:00:00Z', score: 80 }], slashEvents: [] };
    const merged = mergeAnchor(old, {
      scoreHistory: [],
      slashEvents: [],
      riskEvents: [{ timestamp: '2026-09-18T10:00:00Z', riskReason: 'ConsecutiveFailures', score: 61, trend: 'Degrading' }],
    });
    expect(merged.scoreHistory).toHaveLength(1);
    expect(merged.riskEvents).toHaveLength(1);
  });

  it('does not duplicate a risk event seen in overlapping runs', () => {
    const event = { timestamp: '2026-09-18T10:00:00Z', riskReason: 'LowSuccessRate', score: 58, trend: 'Improving' };
    const once = mergeAnchor(undefined, { scoreHistory: [], slashEvents: [], riskEvents: [event] });
    const twice = mergeAnchor(once, { scoreHistory: [], slashEvents: [], riskEvents: [event] });
    expect(twice.riskEvents).toHaveLength(1);
  });
});

describe('mergeAnchor score cards', () => {
  const card = { timestamp: '2026-10-18T10:00:00Z', score: 81, confidence: 64, flags: 0, methodologyVersion: 1, inputsHash: 'ab'.repeat(32) };

  it('adds cards to an archive written before cards were archived', () => {
    const old = { scoreHistory: [{ timestamp: '2026-09-17T10:00:00Z', score: 80 }], slashEvents: [] };
    const merged = mergeAnchor(old, { scoreHistory: [], slashEvents: [], scoreCards: [card] });
    expect(merged.scoreHistory).toHaveLength(1);
    expect(merged.scoreCards).toEqual([card]);
  });

  it('keeps every card once, even when runs overlap, and never drops one', () => {
    const later = { ...card, timestamp: '2026-10-18T16:00:00Z', score: 79, inputsHash: 'cd'.repeat(32) };
    const once = mergeAnchor(undefined, { scoreHistory: [], slashEvents: [], scoreCards: [card] });
    const twice = mergeAnchor(once, { scoreHistory: [], slashEvents: [], scoreCards: [card, later] });
    const quiet = mergeAnchor(twice, { scoreHistory: [], slashEvents: [], scoreCards: [] });
    expect(quiet.scoreCards?.map((c) => c.score)).toEqual([81, 79]);
  });
});

describe('loadArchive / saveArchive', () => {
  it('round-trips and keeps a .bak of the previous contents', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'archive-'));
    const file = path.join(dir, 'history.json');

    const first = emptyArchive();
    first.anchors.a = { scoreHistory: [{ timestamp: '2026-09-17T10:00:00Z', score: 1 }], slashEvents: [] };
    saveArchive(file, first);

    const second = loadArchive(file);
    second.anchors.a.scoreHistory.push({ timestamp: '2026-09-17T11:00:00Z', score: 2 });
    saveArchive(file, second);

    expect(loadArchive(file).anchors.a.scoreHistory).toHaveLength(2);
    expect(JSON.parse(fs.readFileSync(`${file}.bak`, 'utf-8')).anchors.a.scoreHistory).toHaveLength(1);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('returns an empty archive when the file does not exist', () => {
    expect(loadArchive('/nonexistent/history.json').anchors).toEqual({});
  });

  it('refuses to load an unrecognized format rather than dropping history', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'archive-'));
    const file = path.join(dir, 'history.json');
    fs.writeFileSync(file, JSON.stringify({ version: 99, anchors: {} }));
    expect(() => loadArchive(file)).toThrow(/Unrecognized archive format/);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe('chartArchive', () => {
  const at = (i: number) => new Date(Date.UTC(2026, 8, 18) + i * 1_200_000).toISOString().replace('.000Z', 'Z');
  const points = (n: number) => Array.from({ length: n }, (_, i) => ({ timestamp: at(i), score: i % 101, evidence: 'ab'.repeat(32) }));
  const archiveOf = (n: number) => ({ ...emptyArchive(), anchors: { a: { scoreHistory: points(n), slashEvents: [], scoreCards: [] } } });

  it('keeps real points only, in order, from the first to the last, within the limit', () => {
    const all = points(7000);
    const { scoreHistory } = chartArchive(archiveOf(7000)).anchors.a;
    expect(scoreHistory.length).toBeLessThanOrEqual(CHART_POINTS);
    expect(scoreHistory.length).toBeGreaterThanOrEqual(CHART_POINTS - 1);
    expect(scoreHistory[0].timestamp).toBe(all[0].timestamp);
    expect(scoreHistory.at(-1)!.timestamp).toBe(all.at(-1)!.timestamp);
    const real = new Map(all.map((p) => [p.timestamp, p.score]));
    for (const p of scoreHistory) expect(real.get(p.timestamp)).toBe(p.score);
    expect([...scoreHistory].sort((x, y) => x.timestamp.localeCompare(y.timestamp))).toEqual(scoreHistory);
  });

  it('carries evidence on the latest point that has it, and keeps that point', () => {
    const archive = archiveOf(7000);
    // The latest reports carry none; the last one that does is off the even grid.
    for (const p of archive.anchors.a.scoreHistory.slice(6990)) delete (p as { evidence?: string }).evidence;
    const { scoreHistory } = chartArchive(archive).anchors.a;
    expect(scoreHistory.length).toBeLessThanOrEqual(CHART_POINTS);
    expect(scoreHistory.filter((p) => p.evidence)).toEqual([archive.anchors.a.scoreHistory[6989]]);
  });

  it('leaves a short history whole and the archive itself untouched', () => {
    const archive = archiveOf(5);
    const before = JSON.stringify(archive);
    expect(chartArchive(archive).anchors.a.scoreHistory).toHaveLength(5);
    expect(JSON.stringify(archive)).toBe(before);
  });

  it('fits the 2 MB a Next.js cache entry holds, as base64, with 140 anchors at the limit', () => {
    const anchor = { scoreHistory: points(7000), slashEvents: [] };
    const anchors = Object.fromEntries(Array.from({ length: 140 }, (_, i) => [`some_anchor_domain_${i}`, anchor]));
    const json = JSON.stringify(chartArchive({ ...emptyArchive(), anchors }));
    expect(Buffer.from(json).toString('base64').length).toBeLessThan(2 * 1024 * 1024 - 1024);
  });

  it('is written beside the archive, readable as one', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'archive-'));
    const file = path.join(dir, 'history.json');
    saveChartArchive(file, archiveOf(3));
    expect(chartPath(file)).toBe(path.join(dir, 'history-chart.json'));
    expect(loadArchive(chartPath(file)).anchors.a.scoreHistory).toHaveLength(3);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

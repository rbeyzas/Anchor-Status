import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkArchive, dayManifest, dayOf, documentsOfDay, manifestPath, merkleProof, merkleRoot, rootFromProof } from './archive.js';
import { daysToCheck, manifestsToCommit } from './archive-roots.js';
import { writeDocument } from './evidence.js';

const h = (s: string) => createHash('sha256').update(s).digest('hex');
const node = (prefix: number, ...parts: string[]) =>
  createHash('sha256').update(Buffer.concat([Buffer.from([prefix]), ...parts.map((p) => Buffer.from(p, 'hex'))])).digest('hex');
const leaves = (n: number) => Array.from({ length: n }, (_, i) => h(`doc ${i}`)).sort();

describe('merkle tree', () => {
  it('follows the published rules: leaf 0x00, node 0x01, odd last node moves up', () => {
    const [a, b, c] = leaves(3);
    expect(merkleRoot([a])).toBe(node(0, a));
    expect(merkleRoot([a, b])).toBe(node(1, node(0, a), node(0, b)));
    expect(merkleRoot([a, b, c])).toBe(node(1, node(1, node(0, a), node(0, b)), node(0, c)));
    expect(merkleRoot([])).toBe(h(''));
  });

  it('proves every leaf of trees of every size up to 33, and nothing else', () => {
    for (let n = 1; n <= 33; n++) {
      const l = leaves(n);
      const root = merkleRoot(l);
      for (const leaf of l) expect(rootFromProof(leaf, merkleProof(l, leaf)!)).toBe(root);
      expect(merkleProof(l, h('not in it'))).toBeNull();
      // A changed leaf no longer reaches the root.
      expect(rootFromProof(h('forged'), merkleProof(l, l[0])!)).not.toBe(root);
    }
  });
});

describe('day manifest', () => {
  const dirs: string[] = [];
  afterEach(() => dirs.splice(0).forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
  const tmp = () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'archive-'));
    dirs.push(d);
    return d;
  };
  const DAY = 20_444; // 22 Dec 2025, any finished day works
  const at = (day: number, hour: number) => new Date((day * 86_400 + hour * 3600) * 1000);
  const put = (dir: string, doc: Record<string, unknown>, when: Date) => {
    const hash = writeDocument(dir, doc);
    fs.utimesSync(path.join(dir, `${hash}.json`), when, when);
    return hash;
  };

  it('takes the documents written in that UTC day only, and nothing but documents', () => {
    const dir = tmp();
    const early = put(dir, { n: 1 }, at(DAY, 0));
    const late = put(dir, { n: 2 }, at(DAY, 23.99));
    put(dir, { n: 3 }, at(DAY - 1, 23.99));
    put(dir, { n: 4 }, at(DAY + 1, 0));
    fs.writeFileSync(path.join(dir, 'notes.json'), '{}');
    fs.utimesSync(path.join(dir, 'notes.json'), at(DAY, 5), at(DAY, 5));
    expect(documentsOfDay(dir, DAY)).toEqual([early, late].sort());
  });

  it('is written once and reused, so the committed root cannot drift', () => {
    const dir = tmp();
    const a = put(dir, { n: 1 }, at(DAY, 3));
    const now = at(DAY + 1, 0.2).getTime();
    const m = dayManifest(dir, DAY, now);
    expect(m).toMatchObject({ day: DAY, date: '2025-12-22', count: 1, leaves: [a], root: merkleRoot([a]) });
    // A document that turns up later with that day's time does not change it.
    put(dir, { n: 2 }, at(DAY, 4));
    expect(dayManifest(dir, DAY, now).root).toBe(m.root);
    expect(fs.existsSync(manifestPath(dir, DAY))).toBe(true);
  });

  it('leaves no file behind on a dry run', () => {
    const dir = tmp();
    put(dir, { n: 1 }, at(DAY, 3));
    dayManifest(dir, DAY, at(DAY + 1, 1).getTime(), false);
    expect(fs.existsSync(manifestPath(dir, DAY))).toBe(false);
  });

  it('refuses a day that is not over, and a tampered manifest', () => {
    const dir = tmp();
    expect(() => dayManifest(dir, DAY, at(DAY, 23).getTime())).toThrow(/not over/);
    dayManifest(dir, DAY, at(DAY + 1, 1).getTime());
    const file = manifestPath(dir, DAY);
    const m = JSON.parse(fs.readFileSync(file, 'utf-8'));
    fs.writeFileSync(file, JSON.stringify({ ...m, leaves: [h('slipped in')] }));
    expect(() => dayManifest(dir, DAY, at(DAY + 1, 1).getTime())).toThrow(/not a consistent manifest/);
  });

  it('looks back over finished days only, oldest first', () => {
    const now = at(DAY, 0.1).getTime();
    expect(dayOf(now)).toBe(DAY);
    expect(daysToCheck(now, 3)).toEqual([DAY - 3, DAY - 2, DAY - 1]);
  });

  it('starts at the first day with documents: none before the server existed, but an outage keeps its empty root', () => {
    const dir = tmp();
    const now = at(DAY, 1).getTime();
    expect(manifestsToCommit(dir, now, true, 7)).toEqual([]);
    put(dir, { n: 1 }, at(DAY - 4, 22));
    put(dir, { n: 2 }, at(DAY - 1, 9));
    expect(manifestsToCommit(dir, now, true, 7).map((m) => [m.day, m.count])).toEqual([
      [DAY - 4, 1],
      [DAY - 3, 0],
      [DAY - 2, 0],
      [DAY - 1, 1],
    ]);
    expect(fs.existsSync(manifestPath(dir, DAY - 5))).toBe(false);
    expect(fs.existsSync(manifestPath(dir, DAY - 2))).toBe(true);
  });
});

describe('checkArchive (verify-score --archive)', () => {
  const l = leaves(5);
  const m = { schema: 'anchor-status/archive-day/v1' as const, day: 7, date: '1970-01-08', count: 5, root: merkleRoot(l), leaves: l };

  it('matches a document against the root its reporter committed', () => {
    expect(checkArchive(l[3], m, 7, m.root)).toMatchObject({ status: 'match', root: m.root });
  });
  it('says no root, not a mismatch, when this key committed none (a server\'s other key may have)', () => {
    expect(checkArchive(l[3], m, 7, null).status).toBe('no-root');
  });
  it('catches a different root, a document that is not a leaf, and a manifest that does not add up', () => {
    expect(checkArchive(l[3], m, 7, h('other root')).status).toBe('differs');
    expect(checkArchive(h('elsewhere'), m, 7, m.root).status).toBe('not-in-manifest');
    expect(checkArchive(l[3], { ...m, leaves: [...l.slice(0, 4), h('swapped')] }, 7, m.root).status).toBe('bad-manifest');
    expect(checkArchive(l[3], m, 8, m.root).status).toBe('bad-manifest');
  });
});

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { canonicalJson } from './evidence.js';

// The daily archive root (Instaward 2, D2). Every reporter commits, once
// per finished UTC day, the Merkle root of the evidence documents it wrote
// that day (PerformanceOracle.commit_archive_root). The day's leaves are
// published next to the documents as `days/<day>.json`, so anyone can
// rebuild the root and prove that one document was in the archive that day.
//
// The tree, exactly (anyone recomputing a root must follow it):
//   - day: UTC day number, floor(unix seconds / 86400), as the contract takes it.
//   - leaves: the SHA-256 of each document (its file name), sorted ascending,
//     each once.
//   - leaf node: SHA-256(0x00 || leaf), node: SHA-256(0x01 || left || right).
//   - odd level: the last node moves up unchanged (it is not duplicated).
//   - a day with no documents: SHA-256 of nothing (e3b0c442…b855).
// A document belongs to the day its file was first written: documents are
// content-addressed and never rewritten, so writing the same document again
// later changes nothing.

export const ARCHIVE_DAY_SCHEMA = 'anchor-status/archive-day/v1';
export const DAY_SECONDS = 86_400;
const HASH_FILE = /^([0-9a-f]{64})\.json$/;

const sha256 = (...parts: Buffer[]) => createHash('sha256').update(Buffer.concat(parts)).digest();
const LEAF = Buffer.from([0]);
const NODE = Buffer.from([1]);

export const dayOf = (unixMs: number) => Math.floor(unixMs / 1000 / DAY_SECONDS);
export const dateOf = (day: number) => new Date(day * DAY_SECONDS * 1000).toISOString().slice(0, 10);

function levels(leaves: string[]): Buffer[][] {
  const out: Buffer[][] = [leaves.map((h) => sha256(LEAF, Buffer.from(h, 'hex')))];
  while (out[out.length - 1].length > 1) {
    const prev = out[out.length - 1];
    const next: Buffer[] = [];
    for (let i = 0; i < prev.length; i += 2) next.push(i + 1 < prev.length ? sha256(NODE, prev[i], prev[i + 1]) : prev[i]);
    out.push(next);
  }
  return out;
}

/** The root over sorted, distinct leaves (hex SHA-256), as hex. */
export function merkleRoot(leaves: string[]): string {
  if (!leaves.length) return sha256().toString('hex');
  const all = levels(leaves);
  return all[all.length - 1][0].toString('hex');
}

export interface ProofStep {
  /** The sibling node, hex. */
  hash: string;
  /** Whether the sibling is on the left. */
  left: boolean;
}

/** The path from `leaf` to the root, or null when it is not a leaf. */
export function merkleProof(leaves: string[], leaf: string): ProofStep[] | null {
  let i = leaves.indexOf(leaf);
  if (i < 0) return null;
  const proof: ProofStep[] = [];
  for (const level of levels(leaves).slice(0, -1)) {
    const sibling = i % 2 ? i - 1 : i + 1;
    if (sibling < level.length) proof.push({ hash: level[sibling].toString('hex'), left: sibling < i });
    i = Math.floor(i / 2);
  }
  return proof;
}

/** The root that `leaf` and its proof lead to, hex. */
export function rootFromProof(leaf: string, proof: ProofStep[]): string {
  let node = sha256(LEAF, Buffer.from(leaf, 'hex'));
  for (const step of proof) {
    const sibling = Buffer.from(step.hash, 'hex');
    node = step.left ? sha256(NODE, sibling, node) : sha256(NODE, node, sibling);
  }
  return node.toString('hex');
}

export type ArchiveCheck =
  | { status: 'bad-manifest' }
  | { status: 'not-in-manifest' }
  | { status: 'no-root'; root: string; proof: ProofStep[] }
  | { status: 'match' | 'differs'; root: string; onChain: string; proof: ProofStep[] };

/**
 * Whether document `hash` is in a published day manifest whose root is the
 * one a reporter committed. The manifest must rebuild to its own root, the
 * document must be one of its leaves, and the proof must lead to `onChain`.
 */
export function checkArchive(hash: string, m: DayManifest, day: number, onChain: string | null): ArchiveCheck {
  if (m.schema !== ARCHIVE_DAY_SCHEMA || m.day !== day || merkleRoot(m.leaves) !== m.root) return { status: 'bad-manifest' };
  const proof = merkleProof(m.leaves, hash);
  if (!proof) return { status: 'not-in-manifest' };
  const root = rootFromProof(hash, proof);
  if (onChain === null) return { status: 'no-root', root, proof };
  return { status: onChain === root ? 'match' : 'differs', root, onChain, proof };
}

export interface DayManifest {
  schema: typeof ARCHIVE_DAY_SCHEMA;
  day: number;
  date: string;
  count: number;
  root: string;
  leaves: string[];
}

/** The documents first written on `day` (UTC), by file time, sorted. */
export function documentsOfDay(evidenceDir: string, day: number): string[] {
  if (!fs.existsSync(evidenceDir)) return [];
  const out: string[] = [];
  for (const name of fs.readdirSync(evidenceDir)) {
    const hash = HASH_FILE.exec(name)?.[1];
    if (hash && dayOf(fs.statSync(path.join(evidenceDir, name)).mtimeMs) === day) out.push(hash);
  }
  return out.sort();
}

export const manifestPath = (evidenceDir: string, day: number) => path.join(evidenceDir, 'days', `${day}.json`);

/**
 * The manifest of a finished day: the one already written if there is one
 * (it is what a root may already have been committed for, so it is never
 * rebuilt), else built from the folder and written atomically (unless
 * `write` is false: a dry run leaves no file behind).
 */
export function dayManifest(evidenceDir: string, day: number, nowMs = Date.now(), write = true): DayManifest {
  if (day >= dayOf(nowMs)) throw new Error(`day ${day} (${dateOf(day)}) is not over yet`);
  const file = manifestPath(evidenceDir, day);
  if (fs.existsSync(file)) {
    const m = JSON.parse(fs.readFileSync(file, 'utf-8')) as DayManifest;
    if (m.schema !== ARCHIVE_DAY_SCHEMA || m.day !== day || merkleRoot(m.leaves) !== m.root) {
      throw new Error(`${file} is not a consistent manifest of day ${day}`);
    }
    return m;
  }
  const leaves = documentsOfDay(evidenceDir, day);
  const m: DayManifest = { schema: ARCHIVE_DAY_SCHEMA, day, date: dateOf(day), count: leaves.length, root: merkleRoot(leaves), leaves };
  if (!write) return m;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, canonicalJson(m));
  fs.renameSync(tmp, file);
  return m;
}

// Collects the sprint's on-chain evidence, read-only: who did what on the two
// contracts, each reporter's daily archive root, and the final cards that
// include one reporter's submission. Prints markdown with transaction links.
//
//   npm run evidence -- [--cards-of <label or G...>] [--from 2026-12-31] [--days 7]
//                       [--reporter <label>=<G...>]... [--file <events.json>]
//
// Reporters come from MonaRank's stellar.toml ([[MONA_REPORTERS]]), or from
// --reporter. The public RPC keeps events for 7 days and the oracle only an
// anchor's latest quorum, so with --file every run adds what it read to that
// file: run it at least once a week and nothing drops out.
import fs from 'node:fs';
import path from 'node:path';
import { rpc, scValToNative, StrKey, xdr } from '@stellar/stellar-sdk';
import { config } from './config.js';
import { scanEvents, type ContractPair } from './events.js';
import { FALLBACK_CONCURRENCY, PRIMARY_CONCURRENCY, provider, RpcPool } from './rpc.js';

const DAY_SECONDS = 86_400;
const EXPLORER = 'https://stellar.expert/explorer/testnet/tx/';

/** Events that are evidence by themselves; the scores' stream is not. */
const ACTS = [
  'upgrade_proposed',
  'upgrade_executed',
  'upgrade_cancelled',
  'reporter_applied',
  'reporter_authorized',
  'reporter_revoked',
  'archive_root_committed',
  'signing_key_attestation',
  'signing_key_attested',
  'anchor_registered',
  'anchor_claimed',
  'anchor_deactivated',
  'anchor_reactivated',
  'anchor_retired',
  'maintenance_announced',
  'maintenance_cancelled',
];
const CARD = 'score_card_submitted';

export interface Act {
  id: string;
  at: string;
  tx: string;
  contract: 'oracle' | 'registry';
  name: string;
  /** The event's second topic: the reporter or the anchor, if it has one. */
  subject?: string;
  data: Record<string, unknown>;
}

/** One reporter's card in one round, and the transaction that made it final. */
export interface CardInRound {
  reporter: string;
  anchor: string;
  window_end: number;
  score: number;
  at: string;
  tx: string;
  /** Absent while the round waits for more reporters. */
  final_tx?: string;
  /** Cards in the final round, late ones included. */
  cards?: number;
}

export interface Collected {
  /** The contract the events are from: a file never mixes two deployments. */
  oracle?: string;
  acts: Act[];
  cards: CardInRound[];
}

/** At most 5 topic lists per filter and 5 filters per call. "**": any number
 * of further topics (upgrades have none, a reporter's or anchor's act has one). */
export function evidenceFilters(pair: ContractPair): rpc.Api.EventFilter[] {
  const topics = [...ACTS, CARD].map((name) => [xdr.ScVal.scvSymbol(name).toXDR('base64'), '**']);
  const filters: rpc.Api.EventFilter[] = [];
  for (let i = 0; i < topics.length; i += 5) {
    filters.push({ type: 'contract', contractIds: [pair.oracle, pair.registry], topics: topics.slice(i, i + 5) });
  }
  return filters;
}

const plain = (v: unknown): unknown =>
  typeof v === 'bigint' ? Number(v) : v instanceof Uint8Array ? Buffer.from(v).toString('hex') : Array.isArray(v) && v.length === 1 ? plain(v[0]) : v;

export function decode(event: rpc.Api.EventResponse, pair: ContractPair): Act {
  const [name, subject] = event.topic.map((t) => String(scValToNative(t)));
  const raw = scValToNative(event.value) as unknown;
  const fields = raw && typeof raw === 'object' && !Array.isArray(raw) && !(raw instanceof Uint8Array) ? raw : {};
  return {
    id: event.id,
    at: new Date(event.ledgerClosedAt).toISOString(),
    tx: event.txHash,
    contract: String(event.contractId) === pair.oracle ? 'oracle' : 'registry',
    name,
    ...(subject === undefined ? {} : { subject }),
    data: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, plain(v)])),
  };
}

/** `reporter`'s cards, each with the transaction that made its round final.
 * That is the reporter's own when its card reached the quorum or came late;
 * when it was among the first, the one that reached it. */
export function cardsOf(reporter: string, submissions: Act[]): CardInRound[] {
  const rounds = new Map<string, Act[]>();
  for (const s of submissions) {
    const key = `${s.subject}@${s.data.window_end}`;
    rounds.set(key, [...(rounds.get(key) ?? []), s]);
  }
  const out: CardInRound[] = [];
  for (const round of rounds.values()) {
    const mine = round.find((s) => s.data.reporter === reporter);
    if (!mine) continue;
    const n = (s: Act) => Number(s.data.submitted);
    const final = round.filter((s) => n(s) >= Number(s.data.threshold) && n(s) >= n(mine)).sort((a, b) => n(a) - n(b))[0];
    out.push({
      reporter,
      anchor: mine.subject!,
      window_end: Number(mine.data.window_end),
      score: Number(mine.data.score),
      at: mine.at,
      tx: mine.tx,
      ...(final ? { final_tx: final.tx, cards: Math.max(...round.map(n)) } : {}),
    });
  }
  return out;
}

/** Adds a run to what earlier runs collected. A round seen again replaces
 * the earlier reading, unless it knew more (its first cards fell out of the
 * RPC's window since). */
export function merge(before: Collected, now: Collected): Collected {
  if (before.oracle && now.oracle && before.oracle !== now.oracle) {
    throw new Error(`the file holds events of oracle ${before.oracle}, this run read ${now.oracle}: use another --file`);
  }
  const acts = new Map([...before.acts, ...now.acts].map((a) => [a.id, a]));
  const cards = new Map(before.cards.map((c) => [`${c.reporter}/${c.anchor}@${c.window_end}`, c]));
  for (const c of now.cards) {
    const key = `${c.reporter}/${c.anchor}@${c.window_end}`;
    if ((cards.get(key)?.cards ?? 0) <= (c.cards ?? 0)) cards.set(key, c);
  }
  const byTime = (a: { at: string }, b: { at: string }) => a.at.localeCompare(b.at);
  return { ...(now.oracle ? { oracle: now.oracle } : {}), acts: [...acts.values()].sort((a, b) => byTime(a, b) || a.id.localeCompare(b.id)), cards: [...cards.values()].sort(byTime) };
}

export type Reporters = Map<string, string>;

/** The address `--cards-of` names, or why there is none. An unknown label
 * must not stop the run: the reporter may not be listed yet, and everything
 * else still has to be read before the RPC drops it. */
export function findReporter(given: string | undefined, reporters: Reporters): { key?: string; note?: string } {
  if (!given) return {};
  const key = reporters.get(given) ?? given;
  return StrKey.isValidEd25519PublicKey(key)
    ? { key }
    : { note: `**${given} is not in stellar.toml yet**: the tables below do not include it, and its cards were not looked for.` };
}

/** label -> the key that signs mainnet cards and the daily roots. */
export function reportersFromToml(toml: string): Reporters {
  const out: Reporters = new Map();
  for (const block of toml.split(/^\[\[MONA_REPORTERS\]\]\s*$/m).slice(1)) {
    const body = block.split(/^\[/m)[0];
    const label = /^server\s*=\s*"([^"]+)"/m.exec(body)?.[1];
    const key = /^mainnet\s*=\s*"(G[A-Z2-7]{55})"/m.exec(body)?.[1];
    if (label && key) out.set(label, key);
  }
  return out;
}

const link = (tx: string) => `[\`${tx.slice(0, 8)}\`](${EXPLORER}${tx})`;
const minute = (iso: string) => iso.slice(0, 16).replace('T', ' ');
const dateOf = (day: number) => new Date(day * DAY_SECONDS * 1000).toISOString().slice(0, 10);

/** Days × reporters, each cell the transaction that committed the root. */
export function rootsTable(acts: Act[], reporters: Reporters, fromDay: number, days: number, today: number): { lines: string[]; missing: number } {
  const roots = new Map(acts.filter((a) => a.name === 'archive_root_committed').map((a) => [`${a.subject}@${a.data.day}`, a.tx]));
  let missing = 0;
  const lines = [`| Day (UTC) | ${[...reporters.keys()].join(' | ')} |`, `| --- | ${[...reporters].map(() => '---').join(' | ')} |`];
  for (let day = fromDay; day < fromDay + days; day++) {
    const cells = [...reporters.values()].map((key) => {
      const tx = roots.get(`${key}@${day}`);
      if (tx) return link(tx);
      if (day >= today) return 'not over yet';
      missing++;
      return '**none found**';
    });
    lines.push(`| ${dateOf(day)} | ${cells.join(' | ')} |`);
  }
  return { lines, missing };
}

export function actsTable(acts: Act[], reporters: Reporters): string[] {
  const label = new Map([...reporters].map(([name, key]) => [key, name]));
  const who = (v: unknown) => (typeof v === 'string' && StrKey.isValidEd25519PublicKey(v) ? (label.get(v) ?? `${v.slice(0, 8)}…`) : String(v));
  const detail = (a: Act) =>
    [
      a.subject === undefined ? '' : who(a.subject),
      a.data.reporter ? `by ${who(a.data.reporter)}` : '',
      a.data.wasm_hash ? `wasm ${String(a.data.wasm_hash).slice(0, 8)}…` : '',
      a.data.starts_at ? `${minute(new Date(Number(a.data.starts_at) * 1000).toISOString())} to ${minute(new Date(Number(a.data.ends_at) * 1000).toISOString())}` : '',
    ]
      .filter(Boolean)
      .join(', ');
  return [
    '| Time (UTC) | Contract | What | Detail | Transaction |',
    '| --- | --- | --- | --- | --- |',
    ...acts.filter((a) => a.name !== 'archive_root_committed').map((a) => `| ${minute(a.at)} | ${a.contract} | ${a.name} | ${detail(a)} | ${link(a.tx)} |`),
  ];
}

export function cardsTable(cards: CardInRound[], limit = 10): string[] {
  const final = cards.filter((c) => c.final_tx);
  // One line per anchor first: ten rounds of one anchor show less.
  const seen = new Set<string>();
  const pick = [...final].reverse().filter((c) => !seen.has(c.anchor) && seen.add(c.anchor)).slice(0, limit);
  return [
    `${final.length} final card(s) of ${new Set(final.map((c) => c.anchor)).size} anchor(s); ${cards.length - final.length} round(s) without a quorum. The latest of each anchor, at most ${limit}:`,
    '',
    '| Anchor | Window ends (UTC) | Its score | Cards in the round | Its card | Final |',
    '| --- | --- | ---: | ---: | --- | --- |',
    ...pick.map((c) => `| ${c.anchor} | ${minute(new Date(c.window_end * 1000).toISOString())} | ${c.score} | ${c.cards} | ${link(c.tx)} | ${c.final_tx === c.tx ? 'same transaction' : link(c.final_tx!)} |`),
  ];
}

export function parseArgs(argv: string[]): { cardsOf?: string; from?: number; days: number; file?: string; reporters: Reporters } {
  const out: ReturnType<typeof parseArgs> = { days: 7, reporters: new Map() };
  for (let i = 0; i < argv.length; i += 2) {
    const [flag, value] = [argv[i], argv[i + 1]];
    if (value === undefined) throw new Error(`${flag} needs a value`);
    if (flag === '--cards-of') out.cardsOf = value;
    else if (flag === '--file') out.file = value;
    else if (flag === '--from' && /^\d{4}-\d{2}-\d{2}$/.test(value)) out.from = Date.parse(`${value}T00:00:00Z`) / 1000 / DAY_SECONDS;
    else if (flag === '--days' && Number(value) > 0) out.days = Math.floor(Number(value));
    else if (flag === '--reporter' && StrKey.isValidEd25519PublicKey(value.split('=')[1] ?? '')) out.reporters.set(value.split('=')[0], value.split('=')[1]);
    else throw new Error(`cannot read ${flag} ${value}`);
  }
  return out;
}

async function balanceOf(key: string): Promise<string> {
  try {
    const res = await fetch(`${process.env.HORIZON_TESTNET_URL ?? 'https://horizon-testnet.stellar.org'}/accounts/${key}`, { signal: AbortSignal.timeout(10_000) });
    const body = (await res.json()) as { balances?: { asset_type: string; balance: string }[] };
    const xlm = body.balances?.find((b) => b.asset_type === 'native')?.balance;
    return xlm ? `${Math.floor(Number(xlm))} XLM` : 'no account';
  } catch {
    return 'not read';
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const pair = config.contracts()[0];
  const reporters: Reporters = args.reporters.size
    ? args.reporters
    : reportersFromToml(await (await fetch(process.env.STELLAR_TOML_URL ?? 'https://monarank.xyz/.well-known/stellar.toml')).text());
  if (!reporters.size) throw new Error('no reporters: none in stellar.toml and none given with --reporter');
  const { key: target, note } = findReporter(args.cardsOf, reporters);
  // Read before anything else: a broken file must stop the run, not be replaced.
  const before: Collected = args.file && fs.existsSync(args.file) ? JSON.parse(fs.readFileSync(args.file, 'utf-8')) : { acts: [], cards: [] };

  const pool = new RpcPool([
    provider('public', config.rpcUrl, PRIMARY_CONCURRENCY),
    ...(config.fallbackRpcUrl ? [provider('backup', config.fallbackRpcUrl, FALLBACK_CONCURRENCY)] : []),
  ]);
  const health = await pool.call((s) => s.getHealth());
  const start = Math.max(health.oldestLedger + 1, health.latestLedger + 1 - config.lookbackLedgers);
  const first = await pool.call((s) => s.getLedgers({ startLedger: start, pagination: { limit: 1 } }));
  const readFrom = new Date(Number(first.ledgers[0].ledgerCloseTime) * 1000).toISOString();
  const events = (await scanEvents(pool, evidenceFilters(pair), start, health.latestLedger + 1)).map((e) => decode(e, pair));
  const submissions = events.filter((e) => e.name === CARD);
  const all = merge(before, { oracle: pair.oracle, acts: events.filter((e) => e.name !== CARD), cards: target ? cardsOf(target, submissions) : [] });
  if (args.file) {
    const tmp = `${args.file}.tmp`;
    fs.mkdirSync(path.dirname(path.resolve(args.file)), { recursive: true });
    fs.writeFileSync(tmp, `${JSON.stringify(all, null, 1)}\n`);
    fs.renameSync(tmp, args.file);
  }

  const today = Math.floor(Date.now() / 1000 / DAY_SECONDS);
  const roots = rootsTable(all.acts, reporters, args.from ?? today - args.days, args.days, today);
  const out = [
    `Oracle ${pair.oracle}, registry ${pair.registry}. Read from the chain back to ${minute(readFrom)} UTC${args.file ? `; older events from ${path.basename(args.file)}` : ''}.`,
    '',
    ...(note ? [note, ''] : []),
    '## Reporters',
    '',
    '| Reporter | Address | Last card (UTC) | Balance |',
    '| --- | --- | --- | --- |',
  ];
  for (const [name, key] of reporters) {
    const last = submissions.filter((s) => s.data.reporter === key).map((s) => s.at).sort().at(-1);
    out.push(`| ${name} | \`${key}\` | ${last ? minute(last) : '**none in this window**'} | ${await balanceOf(key)} |`);
  }
  out.push('', '## Daily archive roots', '', ...roots.lines, '', roots.missing ? `${roots.missing} root(s) not found among the events read.` : `No finished day is missing for ${[...reporters.keys()].join(', ')}.`);
  if (target) out.push('', `## Final cards with ${args.cardsOf}`, '', ...cardsTable(all.cards.filter((c) => c.reporter === target)));
  out.push('', '## Contract acts', '', ...actsTable(all.acts, reporters));
  console.log(out.join('\n'));
}

if (process.argv[1]?.endsWith('chain-evidence.ts')) {
  await main().catch((err) => {
    console.error(`[evidence] ${(err as Error).message.split('\n')[0]}`);
    process.exitCode = 1;
  });
}

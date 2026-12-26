import { Keypair, nativeToScVal, rpc, xdr } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { cardsOf, cardsTable, decode, evidenceFilters, findReporter, merge, parseArgs, reportersFromToml, rootsTable, type Act } from './chain-evidence.js';

const [A, B, EXT] = [0, 1, 2].map(() => Keypair.random().publicKey());
const W = 1_798_322_400;
let seq = 0;
const act = (name: string, subject: string, data: Record<string, unknown>, tx = `tx${++seq}`): Act => ({
  id: `${++seq}`,
  at: new Date(1_798_322_500_000 + seq * 1000).toISOString(),
  tx,
  contract: 'oracle',
  name,
  subject,
  data,
});
const card = (reporter: string, submitted: number, tx: string, window = W) =>
  act('score_card_submitted', 'anchor_x', { reporter, window_end: window, score: 80, submitted, threshold: 2 }, tx);

describe('cardsOf', () => {
  it('a card that reaches the quorum, and a late one, are final in their own transaction', () => {
    expect(cardsOf(EXT, [card(A, 1, 'a'), card(EXT, 2, 'e')])).toMatchObject([{ tx: 'e', final_tx: 'e', cards: 2 }]);
    expect(cardsOf(EXT, [card(A, 1, 'a'), card(B, 2, 'b'), card(EXT, 3, 'e')])).toMatchObject([{ tx: 'e', final_tx: 'e', cards: 3 }]);
  });

  it('a first card is final in the transaction that reached the quorum, not in a later one', () => {
    const events = [card(B, 3, 'b'), card(EXT, 1, 'e'), card(A, 2, 'a')];
    expect(cardsOf(EXT, events)).toMatchObject([{ tx: 'e', final_tx: 'a', cards: 3 }]);
  });

  it('a round without a quorum is not final, and a round without the reporter is not its card', () => {
    const [waiting] = cardsOf(EXT, [card(EXT, 1, 'e'), card(A, 1, 'a', W + 3600), card(B, 2, 'b', W + 3600)]);
    expect(waiting.final_tx).toBeUndefined();
    expect(cardsOf(EXT, [card(A, 1, 'a'), card(B, 2, 'b')])).toEqual([]);
    expect(cardsTable([waiting])[0]).toContain('0 final card(s) of 0 anchor(s); 1 round(s) without a quorum');
  });
});

describe('merge', () => {
  it('keeps what fell out of the RPC window, adds what is new, and counts nothing twice', () => {
    const root = act('archive_root_committed', EXT, { day: 20_818 });
    const later = act('archive_root_committed', EXT, { day: 20_819 });
    const before = { acts: [root], cards: cardsOf(EXT, [card(EXT, 1, 'e'), card(A, 2, 'a'), card(B, 3, 'b')]) };
    // The round is read again after the final card's event has gone.
    const now = { acts: [root, later], cards: cardsOf(EXT, [card(EXT, 1, 'e')]) };
    const all = merge(before, now);
    expect(all.acts).toEqual([root, later]);
    expect(all.cards).toMatchObject([{ final_tx: 'a', cards: 3 }]);
    // Two deployments never end up in one file.
    expect(() => merge({ ...before, oracle: 'O1' }, { ...now, oracle: 'O2' })).toThrow(/another --file/);
    // The other way round: a waiting card becomes final.
    expect(merge(now, before).cards).toMatchObject([{ final_tx: 'a' }]);
  });
});

describe('findReporter', () => {
  it('goes on without a reporter that is not listed yet, and says so', () => {
    const known = new Map([['A', A]]);
    expect(findReporter('A', known)).toEqual({ key: A });
    expect(findReporter(EXT, known)).toEqual({ key: EXT });
    expect(findReporter(undefined, known)).toEqual({});
    const missing = findReporter('External reporter 1', known);
    expect(missing.key).toBeUndefined();
    expect(missing.note).toContain('External reporter 1 is not in stellar.toml yet');
  });
});

describe('rootsTable', () => {
  it('shows each root, a missing one, and a day that is not over', () => {
    const acts = [act('archive_root_committed', A, { day: 100 }, 'roota'), act('archive_root_committed', EXT, { day: 100 }, 'roote')];
    const { lines, missing } = rootsTable(acts, new Map([['A', A], ['External 1', EXT]]), 100, 3, 102);
    expect(lines[0]).toBe('| Day (UTC) | A | External 1 |');
    expect(lines[2]).toMatch(/^\| 1970-04-11 \| \[`roota`].*\| \[`roote`]/);
    expect(lines[3]).toBe('| 1970-04-12 | **none found** | **none found** |');
    expect(lines[4]).toBe('| 1970-04-13 | not over yet | not over yet |');
    expect(missing).toBe(2);
  });
});

describe('reading the chain and the arguments', () => {
  it('decodes an event with a reporter topic', () => {
    const event = {
      id: '9-1',
      ledgerClosedAt: '2026-12-31T00:12:00Z',
      txHash: 'cd'.repeat(32),
      contractId: 'ORACLE',
      topic: [xdr.ScVal.scvSymbol('archive_root_committed'), nativeToScVal(EXT, { type: 'address' })],
      value: xdr.ScVal.scvMap([
        new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('day'), val: xdr.ScVal.scvU32(20_817) }),
        new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('root'), val: xdr.ScVal.scvBytes(Buffer.alloc(32, 0xab)) }),
      ]),
    } as unknown as rpc.Api.EventResponse;
    expect(decode(event, { oracle: 'ORACLE', registry: 'REGISTRY' })).toMatchObject({
      contract: 'oracle',
      name: 'archive_root_committed',
      subject: EXT,
      data: { day: 20_817, root: 'ab'.repeat(32) },
    });
  });

  it('stays within the RPC limits: 5 filters of 5 topic lists', () => {
    const filters = evidenceFilters({ oracle: 'O', registry: 'R' });
    expect(filters.length).toBeLessThanOrEqual(5);
    for (const f of filters) expect(f.topics!.length).toBeLessThanOrEqual(5);
  });

  it('takes a reporter without a testnet key from stellar.toml', () => {
    const toml = `[[MONA_REPORTERS]]\nserver = "A"\nmainnet = "${A}"\ntestnet = "${B}"\n\n[[MONA_REPORTERS]]\nserver = "External 1"\nmainnet = "${EXT}"\nevidence = "http://203.0.113.7/evidence/"\n\n[DOCUMENTATION]\n`;
    expect([...reportersFromToml(toml)]).toEqual([['A', A], ['External 1', EXT]]);
  });

  it('reads its options and refuses what it does not know', () => {
    expect(parseArgs(['--from', '2026-12-31', '--days', '7', '--cards-of', 'External 1'])).toMatchObject({ from: 20_818, days: 7, cardsOf: 'External 1' });
    expect(() => parseArgs(['--form', '2026-12-31'])).toThrow(/cannot read/);
    expect(() => parseArgs(['--file'])).toThrow(/needs a value/);
  });
});

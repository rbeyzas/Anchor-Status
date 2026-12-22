import { describe, expect, it } from 'vitest';
import { benignCardError, parseMinConfidence, selectToPublish, windowEndFor } from './publisher.js';
import type { ScoreCard } from './types.js';

const HOUR = 60 * 60 * 1000;
const card = (score: number, window_end: number): ScoreCard => ({
  score,
  availability: 100,
  speed: 100,
  integrity: 100,
  market: null,
  confidence: 80,
  flags: 0,
  window_end,
  methodology_version: 2,
});

describe('windowEndFor', () => {
  const now = Date.parse('2026-10-18T17:42:10Z');

  it('ends on the last full hour without rounds', () => {
    expect(new Date(windowEndFor(now, 0)).toISOString()).toBe('2026-10-18T17:00:00.000Z');
  });

  it('ends on the last round boundary, the window every reporter scores', () => {
    expect(new Date(windowEndFor(now, 6 * 3600)).toISOString()).toBe('2026-10-18T12:00:00.000Z');
    expect(windowEndFor(now, 6 * 3600) / 1000 % (6 * 3600)).toBe(0);
  });
});

describe('selectToPublish with a quorum', () => {
  const now = Date.parse('2026-10-18T18:00:00Z');
  const last = (c: ScoreCard) => ({ published_at: new Date(now - HOUR).toISOString(), inputs_hash: 'h', card: c });

  it('sends every anchor once per round, changed or not', () => {
    const unchanged = { anchorId: 'a', card: card(80, 200) };
    expect(selectToPublish([unchanged], { a: last(card(80, 100)) }, now)).toEqual([]);
    expect(selectToPublish([unchanged], { a: last(card(80, 100)) }, now, true)).toEqual([unchanged]);
  });

  it('still never sends the same round twice', () => {
    expect(selectToPublish([{ anchorId: 'a', card: card(80, 100) }], { a: last(card(80, 100)) }, now, true)).toEqual([]);
  });
});

describe('MIN_CARD_CONFIDENCE', () => {
  const now = Date.parse('2026-12-30T18:00:00Z');
  const cards = [0, 39, 59, 60, 100].map((confidence) => ({ anchorId: `c${confidence}`, card: { ...card(80, 200), confidence } }));
  const ids = (min?: number, everyRound = true) => selectToPublish(cards, {}, now, everyRound, Infinity, min).map((c) => c.anchorId);

  it('holds back cards under the minimum and leaves the others as they are', () => {
    expect(ids(60).sort()).toEqual(['c100', 'c60']);
    expect(ids(60, false).sort()).toEqual(['c100', 'c60']);
    expect(selectToPublish(cards, {}, now, true, Infinity, 60).find((c) => c.anchorId === 'c60')).toBe(cards[3]);
  });

  it('holds back a card whose confidence fell after it was once published', () => {
    const before = { published_at: new Date(now - HOUR).toISOString(), inputs_hash: 'h', card: card(80, 100) };
    expect(selectToPublish([cards[2]], { c59: before }, now, true, Infinity, 60)).toEqual([]);
  });

  it('sends every card when it is not set', () => {
    expect(ids().length).toBe(cards.length);
    expect(ids(parseMinConfidence(undefined)).length).toBe(cards.length);
    expect(parseMinConfidence('')).toBe(0);
  });

  it('refuses a value it cannot read', () => {
    expect(parseMinConfidence('60')).toBe(60);
    for (const bad of ['sixty', '-1', '101', '59.5', '60%']) expect(() => parseMinConfidence(bad)).toThrow(/MIN_CARD_CONFIDENCE/);
  });
});

describe('benignCardError', () => {
  const sim = (code: number) => `Transaction simulation failed: "HostError: Error(Contract, #${code})"`;

  it('names the outcomes that are not failures', () => {
    expect(benignCardError(sim(8))).toBe('round already final');
    expect(benignCardError(sim(12))).toBe('already submitted');
    expect(benignCardError(sim(9))).toBe('not registered');
    expect(benignCardError(sim(10))).toBe('deactivated');
  });

  it('leaves real failures alone', () => {
    expect(benignCardError(sim(7))).toBeNull();
    expect(benignCardError(sim(11))).toBeNull();
    expect(benignCardError(sim(13))).toBeNull();
    expect(benignCardError('fetch failed')).toBeNull();
  });
});

describe('compareShadow', async () => {
  const { compareShadow } = await import('./shadow.js');
  const row = (anchor_id: string, window_end: number, score: number, confidence = 80) => ({
    anchor_id,
    window_end,
    score,
    confidence,
    flags: 0,
    methodology_version: 2,
    recorded_at: '',
  });

  it('pairs the same anchor and window and measures the gap', () => {
    const r = compareShadow(
      [row('a', 1, 80), row('b', 1, 50), row('c', 1, 70), row('only_a', 1, 10)],
      [row('a', 1, 84), row('b', 1, 70), row('c', 2, 70)],
    );
    expect(r.pairs).toBe(2);
    expect(r.shown_pairs).toBe(2);
    expect(r.max).toBe(20);
    expect(r.over['10']).toBe(0.5);
    expect(r.worst[0]).toEqual({ anchor_id: 'b', window_end: 1, a: 50, b: 70 });
  });

  it('leaves out cards either host would withhold', () => {
    const r = compareShadow([row('a', 1, 80, 30)], [row('a', 1, 20)]);
    expect(r.pairs).toBe(1);
    expect(r.shown_pairs).toBe(0);
    expect(r.max).toBe(0);
  });
});

describe('signingKeyFromToml', async () => {
  const { signingKeyFromToml } = await import('../d3.js');
  it('reads the top-level SIGNING_KEY', () => {
    const key = 'GBA7U6K6JNTVEATZNJOT66O6P2W6NLUYQI25JOA6MRM2GHTI26THJXAB';
    expect(signingKeyFromToml(`VERSION = "2.0.0"\nSIGNING_KEY = "${key}"\n`)).toBe(key);
    expect(signingKeyFromToml('VERSION = "2.0.0"\n')).toBeNull();
  });

  it('reads every valid TOML spelling, as the probe does', () => {
    const key = 'GBA7U6K6JNTVEATZNJOT66O6P2W6NLUYQI25JOA6MRM2GHTI26THJXAB';
    expect(signingKeyFromToml(`SIGNING_KEY = '${key}'\n`)).toBe(key);
    expect(signingKeyFromToml(`"SIGNING_KEY"="${key}" # ours\r\n`)).toBe(key);
  });

  it('takes no key from another table, a comment, a bad checksum or a broken file', () => {
    const key = 'GBA7U6K6JNTVEATZNJOT66O6P2W6NLUYQI25JOA6MRM2GHTI26THJXAB';
    expect(signingKeyFromToml(`[DOCUMENTATION]\nSIGNING_KEY = "${key}"\n`)).toBeNull();
    expect(signingKeyFromToml(`# SIGNING_KEY = "${key}"\n`)).toBeNull();
    expect(signingKeyFromToml(`SIGNING_KEY = "${key.slice(0, -1)}C"\n`)).toBeNull();
    expect(signingKeyFromToml(`SIGNING_KEY = "${key}"\nVERSION = \n`)).toBeNull();
  });
});

describe('quorum verification', async () => {
  const { checkQuorum, combineCards, evidenceUrlsFromToml, FLAG_REPORTER_DISAGREEMENT, lowerMedian, majorityFlags } = await import('./quorum-verify.js');
  const c = (score: number, extra: Partial<ScoreCard> = {}): ScoreCard => ({ ...card(score, 7200), ...extra });

  it('takes the lower median and majority flags, like the contract', () => {
    expect(lowerMedian([9, 1])).toBe(1);
    expect(lowerMedian([3, 9, 1])).toBe(3);
    expect(majorityFlags([0b011, 0b001, 0b100])).toBe(0b001);
    const { card: out, spread } = combineCards([c(74, { market: 90 }), c(95, { market: null })], 10);
    expect(out.score).toBe(74);
    expect(spread).toBe(21);
    expect(out.market).toBeNull();
    expect(out.flags & FLAG_REPORTER_DISAGREEMENT).not.toBe(0);
  });

  it('accepts a card rebuilt exactly from its bundles and names any difference', () => {
    const info = { window_end: 7200, reporters: ['GA', 'GB'], scores: [74, 95], inputs_hashes: ['aa', 'bb'], spread: 21, outliers: ['GB'] };
    const bundles = [c(74), c(95)];
    const chain = { ...combineCards(bundles, 10).card, inputs_hash: 'aa' };
    expect(checkQuorum(info, bundles, chain, 10)).toEqual([]);
    expect(checkQuorum(info, [c(74), c(80)], chain, 10)).toContain('reporter GB: submitted 95, its bundle gives 80');
    expect(checkQuorum(info, bundles, { ...chain, score: 95 }, 10).some((p) => p.startsWith('score:'))).toBe(true);
    expect(checkQuorum({ ...info, outliers: [] }, bundles, chain, 10)).toContain('outliers: chain [], rebuilt [GB]');
  });

  it('rebuilds a round a late card settled: the median moves and the outliers clear', () => {
    // A and B disagree (74, 95); C's late card lands between them.
    const bundles = [c(74), c(95), c(86)];
    const rebuilt = combineCards(bundles, 15);
    expect(rebuilt.card.score).toBe(86);
    expect(rebuilt.card.flags & FLAG_REPORTER_DISAGREEMENT).not.toBe(0); // 95 - 74 = 21 > 15
    const info = { window_end: 7200, reporters: ['GA', 'GB', 'GC'], scores: [74, 95, 86], inputs_hashes: ['aa', 'bb', 'cc'], spread: 21, outliers: [] };
    const chain = { ...rebuilt.card, inputs_hash: 'cc' };
    expect(checkQuorum(info, bundles, chain, 15)).toEqual([]);
    // The two-card record the late card replaced would no longer match the chain.
    expect(checkQuorum({ ...info, reporters: ['GA', 'GB'], scores: [74, 95], inputs_hashes: ['aa', 'bb'], outliers: ['GB'] }, bundles.slice(0, 2), chain, 15).length).toBeGreaterThan(0);
  });

  it('maps every reporter key to its server\'s evidence URL', () => {
    const toml = `[[MONA_REPORTERS]]\nserver = "A"\nmainnet = "GDLWUVYW6ZEDFCMRLQPM4TLRLMXX6M3UQ3XE7AEALFXY5VV55WKZX54H"\ntestnet = "GBWXKNZBCZYKCMLGUBWQBBVLYTZ6OYMXVATDH6UWNRELHS2D2C5MHPQG"\nevidence = "http://a.example/evidence"\n\n[[MONA_REPORTERS]]\nserver = "B"\nmainnet = "GC3ODFHC32QZKAR3FQWSKZHH5QWN5ZDDYS5KLCH5FNDDRXRAVMMH2OX5"\nevidence = "http://b.example/evidence/"\n\n[DOCUMENTATION]\nORG_NAME = "x"\n`;
    const urls = evidenceUrlsFromToml(toml);
    expect(urls.get('GBWXKNZBCZYKCMLGUBWQBBVLYTZ6OYMXVATDH6UWNRELHS2D2C5MHPQG')).toBe('http://a.example/evidence/');
    expect(urls.get('GC3ODFHC32QZKAR3FQWSKZHH5QWN5ZDDYS5KLCH5FNDDRXRAVMMH2OX5')).toBe('http://b.example/evidence/');
    expect(urls.size).toBe(3);
  });
});

import path from 'node:path';
import { config, scoreCardsStatePath } from '../config.js';
import { publishScoreCard, readQuorumConfig, ScoreCardsUnsupported, type QuorumSettings } from '../contract.js';
import { MAX_CARDS_PER_RUN } from './constants.js';
import { computeCard, flagNames } from './engine.js';
import { buildInputs } from './inputs.js';
import {
  contextFor,
  fillLegacySigningKeys,
  readAliases,
  readAssets,
  readFlows,
  readMarketSamples,
  readProbeHistory,
  readSupplySamples,
  readTestnetProbeLines,
  writeIncidents,
  writeInputsBundle,
} from './load.js';
import {
  benignCardError,
  loadPublished,
  parseMinConfidence,
  savePublished,
  selectToPublish,
  windowEndFor,
  writeSummary,
  type Candidate,
} from './publisher.js';
import type { ScoreInputs } from './types.js';

export interface ScoringResult {
  cards: (Candidate & { inputs: ScoreInputs })[];
  published: number;
  failed: number;
}

/**
 * Computes every RealMainnet and RealTestnet anchor's card and publishes the ones due. With
 * `dryRun`, computes and returns them without writing a bundle or sending a
 * transaction.
 */
export async function runScoring({
  dryRun = false,
  now = Date.now(),
  quorum,
}: { dryRun?: boolean; now?: number; quorum?: QuorumSettings | null } = {}): Promise<ScoringResult> {
  // The oracle says which window every reporter scores (its rounds) and
  // whether a card needs other reporters too. An oracle from before the
  // quorum: hourly windows, one reporter.
  const q = quorum !== undefined ? quorum : dryRun ? null : await readQuorumConfig().catch(() => null);
  const windowEnd = windowEndFor(now, q?.round_seconds ?? 0);
  const everyRound = (q?.threshold ?? 1) > 1;
  const probes = await readProbeHistory(config.mainnetProbeResultsDir, windowEnd);
  fillLegacySigningKeys(probes, config.evidenceDir);
  // Testnet anchors are scored the same way, from their own log.
  const testnetProbes = readTestnetProbeLines(config.testnetProbeLogPath);
  const testnetIds = new Set(testnetProbes.map((p) => p.anchor_id));
  probes.push(...testnetProbes);
  const assets = readAssets(config.mainnetStatusPath);
  const samples = await readMarketSamples(config.marketSamplesDir, windowEnd);
  const supply = await readSupplySamples(config.supplySamplesDir, windowEnd);
  const flows = readFlows(config.flowsPath);

  const aliases = readAliases(config.mainnetStatusPath);
  const anchorIds = [...new Set(probes.map((p) => p.anchor_id))].filter((id) => !aliases.has(id)).sort();
  const cards: ScoringResult['cards'] = [];
  for (const anchorId of anchorIds) {
    const inputs = buildInputs(anchorId, probes, windowEnd, contextFor(anchorId, assets, samples, flows, supply));
    if (inputs) cards.push({ anchorId, card: computeCard(inputs), inputs });
  }
  if (dryRun) return { cards, published: 0, failed: 0 };

  const statePath = scoreCardsStatePath();
  const state = loadPublished(statePath);
  // Uncapped here: a closed or unregistered anchor is never recorded, so it
  // stays first in line every run and must not use up the run's cap.
  const minConfidence = parseMinConfidence(process.env.MIN_CARD_CONFIDENCE);
  const due = selectToPublish(cards, state, now, everyRound, Infinity, minConfidence);
  const heldBack = cards.filter((c) => c.card.confidence < minConfidence).length;
  console.log(
    `[aggregator] score cards: ${cards.length} computed, ${due.length} due for publishing, up to ${MAX_CARDS_PER_RUN} sent` +
      (q ? ` (quorum ${q.threshold}, ${q.round_seconds ? `${q.round_seconds / 3600} h rounds` : 'no rounds'})` : '') +
      (minConfidence ? `; ${heldBack} held back under confidence ${minConfidence}` : ''),
  );

  let published = 0;
  let failed = 0;
  let sent = 0;
  for (const { anchorId, card } of due) {
    if (sent >= MAX_CARDS_PER_RUN) break;
    const inputs = cards.find((c) => c.anchorId === anchorId)!.inputs;
    const inputsHash = writeInputsBundle(config.evidenceDir, inputs);
    const record = () => {
      state[anchorId] = {
        published_at: new Date(now).toISOString(),
        inputs_hash: inputsHash,
        card,
        summary: {
          monitored_days: inputs.monitored_days,
          n30: inputs.uptime.n30,
          coverage: inputs.coverage,
          ...(inputs.market_na ? { market_na: inputs.market_na } : {}),
          ...(inputs.excluded ? { excluded: inputs.excluded } : {}),
        },
      };
      savePublished(statePath, state);
    };
    try {
      await publishScoreCard(anchorId, card, inputsHash, testnetIds.has(anchorId) ? 'RealTestnet' : 'RealMainnet');
      sent++;
      record();
      published++;
      const flags = flagNames(card.flags);
      console.log(
        `[aggregator] card ${anchorId}: ${card.score} (A${card.availability} S${card.speed} I${card.integrity} M${card.market ?? 'n/a'}, ` +
          `confidence ${card.confidence}${flags.length ? `, ${flags.join(' ')}` : ''}) inputs ${inputsHash.slice(0, 12)}`,
      );
    } catch (err) {
      if (err instanceof ScoreCardsUnsupported) {
        console.warn('[aggregator] PerformanceOracle has no publish_score_card yet (not upgraded); skipping score cards');
        break;
      }
      const benign = benignCardError((err as Error).message);
      if (benign === 'round already final' || benign === 'already submitted') sent++;
      if (benign) {
        // Not a failure. A round others already finished, or one already
        // sent, is done for this reporter too; an anchor off the registry
        // is simply not scored.
        if (benign === 'round already final' || benign === 'already submitted') record();
        console.log(`[aggregator] card ${anchorId} not sent: ${benign}`);
        continue;
      }
      failed++;
      sent++;
      console.error(`[aggregator] failed to publish the card for ${anchorId}: ${(err as Error).message.split('\n')[0]}`);
    }
  }
  // Beside mainnet-probe's status file; the collector host serves them all.
  const publicDir = path.dirname(config.mainnetStatusPath);
  writeSummary(path.join(publicDir, 'score-summary.json'), state, now);
  writeIncidents(path.join(publicDir, 'incidents.json'), now);
  return { cards, published, failed };
}

import { config } from './config.js';
import { submitReport } from './contract.js';
import { dedupKey } from './normalize.js';
import { readMainnetProbeReports, readPassiveMonitorReports, readTestnetProbeReports } from './sources.js';
import { readAliases } from './scoring/load.js';
import { benignCardError } from './scoring/publisher.js';
import { runScoring } from './scoring/run.js';
import { loadState, saveState } from './state.js';
import type { NormalizedReport } from './types.js';

async function main() {
  const all: NormalizedReport[] = [
    ...readMainnetProbeReports(config.mainnetProbeResultsDir),
    ...(config.submitPassiveMonitor ? readPassiveMonitorReports(config.passiveMonitorProfilesPath) : []),
    ...readTestnetProbeReports(config.testnetProbeLogPath),
  ];
  const cutoff = Date.now() - config.maxReportAgeMs;
  // Another domain of an operator measured under a different id: its
  // reports would count the same anchor twice.
  const aliases = readAliases(config.mainnetStatusPath);
  const reports = all.filter(
    (r) => new Date(r.timestamp).getTime() >= cutoff && !(r.source_type === 'RealMainnet' && aliases.has(r.anchor_id)),
  );
  console.log(
    `[aggregator] read ${all.length} report(s) across all sources, ${all.length - reports.length} too old to submit`,
  );

  const submitted = loadState(config.statePath);
  // A cards-only host (a secondary reporter) sends no single reports.
  const pending = config.cardsOnly ? [] : reports.filter((r) => !submitted.has(dedupKey(r)));
  if (config.cardsOnly) console.log('[aggregator] cards only: single reports are not sent from this host');
  const skipReason = config.cardsOnly ? 'not sent from a cards-only host' : 'already sent';
  console.log(`[aggregator] ${pending.length} new report(s) to submit (${reports.length - pending.length} ${skipReason})`);

  let succeeded = 0;
  let failed = 0;
  for (const report of pending) {
    const key = dedupKey(report);
    try {
      await submitReport(report);
      submitted.add(key);
      saveState(config.statePath, submitted); // persist after every success so a crash mid-run doesn't resubmit
      succeeded++;
      console.log(`[aggregator] submitted ${key} (success=${report.success}, ${report.settlement_seconds.toFixed(1)}s)`);
    } catch (err) {
      // A closed (deactivated) anchor is no longer measured: done, not a failure.
      if (benignCardError((err as Error).message) === 'deactivated') {
        submitted.add(key);
        saveState(config.statePath, submitted);
        console.log(`[aggregator] ${key} not sent: anchor deactivated`);
        continue;
      }
      failed++;
      console.error(`[aggregator] failed to submit ${key}: ${(err as Error).message}`);
    }
  }

  console.log(`[aggregator] done: ${succeeded} submitted, ${failed} failed, ${reports.length - pending.length} skipped (${skipReason})`);

  // Score cards come after the reports, so a card never lands before the
  // report that its window already counts.
  const scoring = await runScoring().catch((err) => {
    console.error(`[aggregator] scoring failed: ${(err as Error).message}`);
    return { published: 0, failed: 1 };
  });
  if (failed > 0 || scoring.failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('[aggregator] fatal error:', err);
  process.exitCode = 1;
});

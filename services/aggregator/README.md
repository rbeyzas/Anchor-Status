# aggregator

Node/TypeScript service. Two jobs, in this order, every collection round:

1. **Reports.** Merges reports from the collectors and writes new ones to
   `PerformanceOracle.submit_report_with_evidence()` on testnet, signed by the
   reporter key authorized for each source type. Sources:
   `mainnet-probe`'s daily JSON-lines log (RealMainnet), `testnet-probe`'s
   log (RealTestnet). Dedup keys live in `AGGREGATOR_STATE_PATH`.
2. **Score cards** ([`docs/SCORING.md`](../../docs/SCORING.md)). For every
   measured anchor with a conclusive probe in 30 days, mainnet or testnet:
   build its inputs from the probe logs (`mainnet-probe`'s daily JSONL and
   `testnet-probe`'s log, which carries the same public-surface stages),
   `mainnet-probe`'s status file (listed and issued assets) and
   `passive-monitor`'s flows and market samples; compute the card; and
   publish the ones that changed, or are a day old, with
   `publish_score_card`, signed by the reporter key of that anchor's source
   type, at most 40 per run. Each card's inputs are written
   first as a content-addressed bundle (`anchor-status/score-inputs/v1`)
   into `EVIDENCE_DIR`, and its SHA-256 goes on-chain with the card.

Rounds where our own collector, not the anchor, was what failed are declared
in `src/scoring/incidents.ts` and dropped as inconclusive before anything is
computed ([`docs/SCORING.md`](../../docs/SCORING.md) section 5.1). An
incident names rounds, never anchors: which checks come out is derived from
the probe log, so it can be re-derived by anyone. The list is published as
`incidents.json` beside the status file, and a card that lost checks says so
in its bundle and in `score-summary.json`.

The engine (`src/scoring/engine.ts`) is a pure function from a bundle to a
card: no I/O, no clock, no randomness. Its constants are all in
`src/scoring/constants.ts`; changing one means a new methodology version.

```bash
npm install
npm run aggregate                 # reports, then due score cards
npm run score -- --dry-run        # print every card from local data; sends nothing
npm run verify-score -- <sha256 | url | file> [--anchor <id>] [--logs <dir>]
npm test
npm run typecheck
```

`verify-score` checks that a bundle hashes to its name, recomputes the card
from it, and with `--anchor` compares it with the card stored on-chain (read
straight from the ledger, no account needed). With `--logs` it also checks
the bundle's per-day digests against a copy of the probe logs, which the
collector host serves at `/probe-results/`, applying the same incidents the
scorer applied.

Paths (all env-overridable): `MAINNET_PROBE_RESULTS_DIR`,
`MAINNET_STATUS_PATH`, `EVIDENCE_DIR`, `PASSIVE_MONITOR_FLOWS_PATH`,
`PASSIVE_MONITOR_MARKET_DIR`. The last published card per anchor is kept in
`score-cards.json` beside the dedup state; `score-summary.json`, beside the
status file, is the public summary the dashboard reads.

`MIN_CARD_CONFIDENCE` (0-100, unset = every card) holds back this reporter's
cards under that confidence. A reporter that has just started measuring sets
it to 60: with little history its scores sit near 50 and would read as a
disagreement with the others. It changes which cards are sent, never a card.

`npm run archive-roots` (every round, from `scripts/collect.sh`) writes, for
each finished UTC day of the last `ARCHIVE_ROOT_LOOKBACK_DAYS` (default 7),
the day's manifest `EVIDENCE_DIR/days/<day>.json` and commits its Merkle
root with `PerformanceOracle.commit_archive_root`, signed by the RealMainnet
reporter key (or the RealTestnet one on a host that has only that). The
leaves are the SHA-256 names of the documents first written that day,
sorted; a leaf node is SHA-256(0x00 || leaf), a node SHA-256(0x01 || left ||
right), the last node of an odd level moves up unchanged, and an empty day's
root is SHA-256 of nothing (`src/archive.ts`). Days before a host's first
document get no root: it was not measuring yet. A manifest is written once
and never rebuilt. A secondary commits only with `SECONDARY_PUBLISH=true`.
`npm run verify-score -- --archive <sha256>` proves a document against the
on-chain root of its day. A host may hold one reporter key only:
`attest-keys` and `disputes` then act for that source type alone.

The passive-monitor payment profiles are not submitted as reports by
default (`AGGREGATOR_SUBMIT_PASSIVE_MONITOR`): they encoded volume as a
latency, and volume is not reliability.

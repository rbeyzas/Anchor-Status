# Graph Report - Anchor-Status  (2026-12-06)

## Corpus Check
- 115 files · ~766,766 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 2724 nodes · 6010 edges · 152 communities (123 shown, 29 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 79 edges (avg confidence: 0.86)
- Token cost: 514,300 input · 0 output

## Community Hubs (Navigation)
- PerformanceOracle Contract
- Oracle Contract Tests
- AnchorRegistry Contract
- History Archive Merging
- Scores Page & Contract State
- Registry Tests & Claims
- Admin Queue & Dispute Lib
- Aggregator Disputes & Attest Keys
- Scoring Constants
- Landing Page Content
- Apply Pages
- Reference Anchor Server
- Project README & Demo Flow
- Aggregator Config
- Probe Intake & Dispute Store
- Score Input Builder
- Payment Aggregation
- Mainnet Candidate Intake
- Rust EMA Scoring
- Queue Panel & Admin Calls
- Mainnet Probe Core
- Anchor Aliases & Dormancy
- Site Nav & Page Shell
- Mainnet Onboarding
- Operator View & Dispute Parts
- Testnet Accounts & Payments
- Methodology Page
- Anchor Detail Modal
- Governance Data Loader
- Landing & Dashboard Shell
- Dashboard Filters
- Dashboard TS Config
- Passive Monitor Package
- Testnet Money Flow
- Registry Events
- Chain Anchor Sync
- Mainnet Evidence Hashing
- Mainnet Probe Docs
- Aggregator Evidence Docs
- Anchor Card & Score Journey
- Report Normalization
- Chain Signals & Issued Assets
- Testnet Candidates
- Mainnet Anchor Discovery
- Reflector Price Feeds
- Testnet Anchors File
- Scoring Calibration
- Reference Anchor Package
- Security & Evidence Docs
- Architecture Diagram
- Testnet Registry Chain
- Aggregator TS Config
- Archiver TS Config
- Mainnet Probe TS Config
- Passive Monitor TS Config
- Panel Shell & Wallet
- Root Layout & Shared UI
- Mainnet Probe Package
- Scores Page & Contract State (2)
- Aggregator Package
- History Archiver Package
- FX Rates & Chain Tests
- AMM Market Quotes
- Testnet Probe TS Config
- Registry Client Interface
- Oracle Events
- Onboarding API Routes
- Scores Page & Contract State (3)
- D3 Dispute Roles Evidence
- Reporters Panel Evidence
- Dashboard Contract Docs
- Asset Flow Bucketing
- Testnet Probe Package
- Wallet & Explorer Links
- Mainnet Runbook & Upgrades
- Anchor Status Fetch
- Contract Docs & Verdicts
- D3 Rehearsal Script
- Collector Incidents
- Oracle Property Tests
- Admin Signer View
- Operator Claim View
- Landing Page Content (2)
- Root Layout & Shared UI (2)
- D3 Rejected Dispute Evidence
- Multisig Rehearsal Script
- Aggregator Scripts
- D3 Upheld Score Evidence
- Scoring v2 Prompt
- Scoring Methodology v2
- Peer Watch Script
- Mainnet Probe Scripts
- Mainnet Candidate Intake (2)
- Reference Anchor TS Config
- Testnet Probe Dev Deps
- SEP-6 Sandbox Flow
- Registry Property Tests
- Root Layout & Shared UI (3)
- Mainnet Probe Package (2)
- Passive Monitor Config
- Oracle Fuzz Target
- D3 Panel Decision Evidence
- D3 Upheld Panel Evidence
- Interactive Flow
- Live Contract Fixtures
- Trade History Drawdown
- Horizon Payment Verify
- Services Pipeline Docs
- Panel Guides
- Root Layout & Shared UI (4)
- Graph Sync Script
- Reference Anchor Setup
- SEP-24 Deposit Flow
- Registry Upgrade Test
- Score Submission Tx Evidence
- Upgrade Rehearsal Script
- History Archiver Package (2)
- Reporter Quorum (D1)
- Scores Page & Contract State (4)
- Archive Backup Script
- Testnet Evidence Hashing
- Orbit Trails
- Reporter Vote Tx Evidence
- Contract Crates
- Collect Script
- Server Autodeploy
- Registry Errors
- Oracle Errors
- Next Config
- Next Env Types
- Tailwind Config
- Collector Host Docs
- Deploy-to-Server Script
- Collector Host Docs (2)
- Setup Secondary Script
- AnchorHealth Type
- AnchorInfo Type
- Bytes Type
- Client Type
- AnchorInfo Type (2)
- AnchorInfo Type (3)
- AnchorHealth Type (2)
- ScoreCardInput Type
- ScoreCardInput Type (2)
- Scoring v2 Prompt
- Roadmap & SCF Plan
- ScoreCard Type
- Vec Type
- Verdict Type

## God Nodes (most connected - your core abstractions)
1. `setup()` - 71 edges
2. `setup()` - 41 edges
3. `PerformanceOracle` - 32 edges
4. `AnchorRegistry` - 31 edges
5. `fetchLiveDashboardData()` - 29 edges
6. `quorum_setup()` - 25 edges
7. `register_and_stake()` - 24 edges
8. `main()` - 21 edges
9. `card()` - 21 edges
10. `mainnet_anchor()` - 21 edges

## Surprising Connections (you probably didn't know these)
- `Known limitations (team-run reporters, no audit)` --rationale_for--> `Reporter quorum (2 reporters, lower median)`  [INFERRED]
  docs/SECURITY.md → README.md
- `verify-score (recompute quorum card)` --semantically_similar_to--> `Property tests and cargo-fuzz`  [INFERRED] [semantically similar]
  README.md → docs/SECURITY.md
- `Hackathon judging criteria` --conceptually_related_to--> `Mona: Soroban SEP-24 reliability oracle`  [INFERRED]
  judging-criteria.md → README.md
- `Serena project config (Anchor-Status, TypeScript LS)` --conceptually_related_to--> `Mona: Soroban SEP-24 reliability oracle`  [INFERRED]
  .serena/project.yml → README.md
- `setup-secondary.sh (second reporter server)` --implements--> `Reporter quorum (2 reporters, lower median)`  [INFERRED]
  scripts/README.md → README.md

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Three evidence sources feeding one on-chain score** — assets_readme_hero_real_mainnet, assets_readme_hero_real_testnet, assets_readme_hero_mock_anchors, assets_readme_hero_onchain_score [EXTRACTED 1.00]
- **Four collectors feeding the aggregator** — assets_readme_architecture_mainnet_probe, assets_readme_architecture_testnet_probe, assets_readme_architecture_passive_monitor, assets_readme_hero_mock_anchors, assets_readme_architecture_aggregator [EXTRACTED 1.00]
- **Aggregator publishes scores across two Soroban contracts** — assets_readme_architecture_aggregator, assets_readme_architecture_performance_oracle, assets_readme_architecture_anchor_registry, assets_readme_architecture_dashboard [EXTRACTED 1.00]
- **Score card pillars, confidence and gates compose the headline** — docs_scoring_availability, docs_scoring_speed, docs_scoring_integrity, docs_scoring_market, docs_scoring_confidence, docs_scoring_gates, docs_scoring_headline_formula [EXTRACTED 0.95]
- **Verifiable score chain: bundle, engine, on-chain card, verify-score** — docs_scoring_inputs_bundle, docs_scoring_engine, contracts_performance_oracle_readme_publish_score_card, services_aggregator_readme_verify_score [INFERRED 0.85]
- **Collect-aggregate-oracle pipeline** — readme_mainnet_probe, readme_testnet_probe, readme_passive_monitor, readme_aggregator, contracts_performance_oracle_readme_performanceoracle, contracts_anchor_registry_readme_anchorregistry [EXTRACTED 1.00]
- **Operator claim flow** — readme_operator_claim, contracts_performance_oracle_readme_attest_signing_key, contracts_anchor_registry_readme_set_signing_key, dashboard_readme_panel [EXTRACTED 1.00]
- **Contract governance controls** — readme_multisig_admin, readme_timelocked_upgrade, scripts_upgrade_contracts, contracts_performance_oracle_readme_governance [INFERRED 0.85]
- **D3 dispute flow: open, admin decide, upheld, score withheld** — docs_instaward_evidence_2026_11_21_d3_panel_decision_dispute_ref1, docs_instaward_evidence_2026_11_21_d3_panel_decision_admin_multisig_uphold, docs_instaward_evidence_2026_11_21_d3_upheld_detail_dispute_upheld_result, docs_instaward_evidence_2026_11_21_d3_upheld_card_score_withheld [INFERRED 0.85]
- **D3 rejected dispute flow evidence sequence** — docs_instaward_evidence_d3_rejected_2_panel_admin_open, docs_instaward_evidence_d3_rejected_3_panel_operator_open, docs_instaward_evidence_d3_rejected_4_panel_admin_compare, docs_instaward_evidence_d3_rejected_5_panel_admin_decided, docs_instaward_evidence_d3_rejected_6_reporter_vote_tx [INFERRED 0.95]
- **D3 Upheld Dispute On-Chain Flow (stake -> open_dispute -> reporter vote)** — docs_instaward_evidence_d3_upheld_1_stake_tx_screenshot, docs_instaward_evidence_d3_upheld_2_open_dispute_tx_screenshot, docs_instaward_evidence_d3_upheld_3_reporter_vote_tx_screenshot [INFERRED 0.95]
- **Dispute Panel Roles (operator, admin signer, reporter)** — docs_instaward_evidence_d3_rejected_7_panel_operator_rejected_operator_wallet_gcyu_7u60, docs_instaward_evidence_d3_rejected_2_panel_admin_open_admin_signer_role, docs_instaward_evidence_d3_upheld_3_reporter_vote_tx_reporter_gbwx_hpqg [INFERRED 0.85]
- **Dispute upheld end-to-end evidence (operator + admin views)** — docs_instaward_evidence_d3_upheld_4_panel_operator_screenshot, docs_instaward_evidence_d3_upheld_5_panel_admin_decided_screenshot, docs_instaward_evidence_d3_upheld_4_panel_operator_dispute_lifecycle, docs_instaward_evidence_2026_11_21_d3_panel_decision_ref1_anchor [INFERRED 0.85]
- **On-chain publish_score_card submissions to oracle** — docs_instaward_evidence_q41_1_citron_b_submit_tx_screenshot, docs_instaward_evidence_q41_2_citron_a_quorum_tx_screenshot, docs_instaward_evidence_q42_1_ref1_a_submit_tx_screenshot, docs_instaward_evidence_q41_1_citron_b_submit_tx_publish_score_card [EXTRACTED 1.00]
- **Multi-reporter quorum: reporters publish cards to oracle, panel shows spread and pending rounds** — docs_instaward_evidence_q42_2_ref1_outlier_tx_publish_score_card, docs_instaward_evidence_q44_2_ref1_reporters_panel_reporters_panel, docs_instaward_evidence_q44_2_ref1_reporters_panel_pending_round, docs_instaward_evidence_q44_3_moneygram_reporters_panel, docs_instaward_evidence_q44_4_pending_card [INFERRED 0.85]

## Communities (152 total, 29 thin omitted)

### Community 0 - "PerformanceOracle Contract"
Cohesion: 0.06
Nodes (80): bump_instance(), bump_persistent(), DAY_IN_LEDGERS, DEFAULT_DISPUTE_COOLDOWN_SECONDS, DEFAULT_DISPUTE_MIN_STAKE, dispute_config(), FLAG_DISPUTED, floor_score() (+72 more)

### Community 1 - "Oracle Contract Tests"
Cohesion: 0.06
Nodes (96): a_card_for_an_unregistered_anchor_is_rejected(), a_card_from_an_unauthorized_reporter_is_rejected(), a_card_must_come_from_a_reporter_for_the_anchors_own_source_type(), a_card_whose_window_ends_in_the_future_is_rejected(), a_deactivated_anchor_gets_no_report_or_card_until_reactivated(), a_dispute_names_the_current_card(), a_dispute_needs_the_minimum_stake(), a_flag_holds_when_most_reporters_raise_it() (+88 more)

### Community 2 - "AnchorRegistry Contract"
Cohesion: 0.09
Nodes (46): AnchorRegistry, bump_instance(), bump_persistent(), claim_message_bytes(), DAY_IN_LEDGERS, INSTANCE_BUMP_AMOUNT, INSTANCE_LIFETIME_THRESHOLD, is_deactivated() (+38 more)

### Community 3 - "History Archive Merging"
Cohesion: 0.07
Nodes (42): loadArchive(), mergeAnchor(), mergeSorted(), riskEventKey(), saveArchive(), scoreCardKey(), scorePointKey(), slashEventKey() (+34 more)

### Community 4 - "Scores Page & Contract State"
Cohesion: 0.10
Nodes (48): anchorAtKey(), anchorInfoKey(), cardKey(), claimKey(), contractDataKey(), contractDataVal(), decodeAnchorAt(), decodeAnchorInfo() (+40 more)

### Community 5 - "Registry Tests & Claims"
Cohesion: 0.10
Nodes (55): a_claim_signature_works_once(), a_claim_signed_by_another_key_fails(), a_claim_signed_for_another_network_or_operator_fails(), a_deactivated_anchor_cannot_be_claimed(), a_pending_withdrawal_blocks_removal(), a_record_holding_a_stake_cannot_be_claimed(), a_score_update_keeps_the_index_entries_alive(), an_upgrade_waits_out_the_delay_and_can_be_cancelled() (+47 more)

### Community 6 - "Admin Queue & Dispute Lib"
Cohesion: 0.09
Nodes (48): dynamic, GET(), maxDuration, options(), POST(), dynamic, GET(), options() (+40 more)

### Community 7 - "Aggregator Disputes & Attest Keys"
Cohesion: 0.07
Nodes (48): gKey(), main(), needsAttest(), pool(), SourceType, tomlKey(), anchorInfo(), attest() (+40 more)

### Community 8 - "Scoring Constants"
Cohesion: 0.08
Nodes (50): AVAILABILITY_RECENT_SHARE, CONFIDENCE_FULL_DAYS, CONFIDENCE_FULL_SAMPLES, CONFIDENCE_INSUFFICIENT, CONFIDENCE_LOW, CONFIDENCE_MEDIUM, COVERAGE_UNKNOWN, DEPEG_HOURS (+42 more)

### Community 9 - "Landing Page Content"
Cohesion: 0.09
Nodes (36): CheckRow(), dynamic, EMPTY, EVIDENCE, HomeSnapshot, LandingPage(), loadSnapshot(), STEPS (+28 more)

### Community 10 - "Apply Pages"
Cohesion: 0.08
Nodes (38): ApplicationDetail(), ApplyPage(), metadata, ApplicationDetail(), ApplyTestnetPage(), metadata, STEPS, ApplyForm() (+30 more)

### Community 11 - "Reference Anchor Server"
Cohesion: 0.07
Nodes (35): AnchorConfig, b64url(), Chain, createAnchor(), account(), balance(), handle(), newTransfer() (+27 more)

### Community 12 - "Project README & Demo Flow"
Cohesion: 0.05
Nodes (40): anchor-registry README, anchor-registry, Live contract fixtures README, performance_oracle_live.wasm, anchor_registry_live.wasm, Upgrade test (tests/upgrade.rs), performance-oracle README, performance-oracle (+32 more)

### Community 13 - "Aggregator Config"
Cohesion: 0.09
Nodes (34): config, __dirname, repoRoot, scoreCardsStatePath(), clientCache, getReporterClient(), publishScoreCard(), QuorumSettings (+26 more)

### Community 14 - "Probe Intake & Dispute Store"
Cohesion: 0.11
Nodes (35): CREATE_FIELDS, createItem(), LIMITS, loadQueue(), MAX_OPEN, pickFields(), QueueItem, QueueStatus (+27 more)

### Community 15 - "Score Input Builder"
Cohesion: 0.10
Nodes (32): METHODOLOGY_VERSION, AnchorContext, buildInputs(), coverageOf(), dayDigest(), fixed(), flowAggregates(), FlowHistory (+24 more)

### Community 16 - "Payment Aggregation"
Cohesion: 0.11
Nodes (26): aggregatePayments(), statsFor(), loadAnchorsFile(), fetchRecentPayments(), isHistoryMissing(), PAYMENT_TYPES, RecentPayments, sleep() (+18 more)

### Community 17 - "Mainnet Candidate Intake"
Cohesion: 0.11
Nodes (29): loadAnchorsFile(), appendSubmission(), CandidateStatus, CheckName, CheckResult, decideSubmission(), Decision, __dirname (+21 more)

### Community 18 - "Rust EMA Scoring"
Cohesion: 0.13
Nodes (26): a_steady_anchor_below_100_does_not_read_as_degrading_from_the_start(), consecutive_failures_reset_on_success(), decay(), ema_converges_toward_observation(), ema_update(), ema_weights_real_sources_more_than_mock(), ema_with_weight(), feed() (+18 more)

### Community 19 - "Queue Panel & Admin Calls"
Cohesion: 0.13
Nodes (30): decide(), FormField(), ACTION_HELP, actionLabel(), api(), bySequence(), contractName(), currentValue() (+22 more)

### Community 20 - "Mainnet Probe Core"
Cohesion: 0.11
Nodes (25): Fetch, HttpError, Timed, timedFetch(), firstDepositAsset(), infoListsEnabledAsset(), isPolicyRejection(), message() (+17 more)

### Community 21 - "Anchor Aliases & Dormancy"
Cohesion: 0.14
Nodes (22): assignAliases(), operatorKey(), isDormant(), MainnetAnchor, mapWithConcurrency(), AssetStatus, listDomainAssets(), loadIssuerCache() (+14 more)

### Community 22 - "Site Nav & Page Shell"
Cohesion: 0.09
Nodes (18): metadata, mono, sans, metadata, LIMITS, liveToml(), metadata, REAL (+10 more)

### Community 23 - "Mainnet Onboarding"
Cohesion: 0.12
Nodes (26): DomainListing, fresh(), ISSUER_CACHE_MS, IssuerCache, issuerMatches(), IssuerRecord, normalizeDomain(), now (+18 more)

### Community 24 - "Operator View & Dispute Parts"
Cohesion: 0.16
Nodes (26): carried(), cooldownUntil(), decisionsFor(), disputeSteps(), RESULT, useDisputesData(), CHOICE, DisputeDecisions() (+18 more)

### Community 25 - "Testnet Accounts & Payments"
Cohesion: 0.11
Nodes (19): anchor(), createAndFundAccount(), balanceOf(), memoFor(), sendPayment(), isProbeEnvironmentError(), liveDeps(), publicChecks() (+11 more)

### Community 26 - "Methodology Page"
Cohesion: 0.13
Nodes (21): metadata, PILLAR_COPY, STAGES, PILLAR_LABEL, PRESETS, ScoreCalculator(), CONFIDENCE_BANDS, GATES (+13 more)

### Community 27 - "Anchor Detail Modal"
Cohesion: 0.13
Nodes (23): PillarRadar(), BAND_TONE, ConfidenceChip(), PillarBars(), average(), StatsBar(), FETCH_TIMEOUT_MS, fetchScoreSummary() (+15 more)

### Community 28 - "Governance Data Loader"
Cohesion: 0.13
Nodes (24): dynamic, metadata, PanelPage(), allowedSources(), instanceKey(), keyId(), AdminAccount, ContractGovernance (+16 more)

### Community 29 - "Landing & Dashboard Shell"
Cohesion: 0.16
Nodes (24): AnchorCard(), accountUrl(), AnchorDetailModal(), DISPUTE_TONE, DisputePanel(), QuorumPanel(), shortKey(), Dashboard() (+16 more)

### Community 30 - "Dashboard Filters"
Cohesion: 0.13
Nodes (20): SOURCE_ORDER, FilterBar(), FILTERS, FilterValue, AnchorInfo, describeHealth(), RISK_LABEL, healthy (+12 more)

### Community 31 - "Dashboard TS Config"
Cohesion: 0.07
Nodes (26): compilerOptions, allowJs, baseUrl, esModuleInterop, incremental, isolatedModules, jsx, lib (+18 more)

### Community 32 - "Passive Monitor Package"
Cohesion: 0.07
Nodes (26): dependencies, dotenv, smol-toml, @stellar/stellar-sdk, description, devDependencies, tsx, @types/node (+18 more)

### Community 33 - "Testnet Money Flow"
Cohesion: 0.13
Nodes (23): floor7(), FlowDeps, msg(), runMoneyFlow(), step(), short(), StepFailure, TERMINAL (+15 more)

### Community 34 - "Registry Events"
Cohesion: 0.14
Nodes (24): AdminChanged, AdminProposed, AnchorClaimed, AnchorDeactivated, AnchorReactivated, AnchorRegistered, AnchorRemoved, IndexFinalized (+16 more)

### Community 35 - "Chain Anchor Sync"
Cohesion: 0.14
Nodes (17): ChainAnchor, mainnetFromChain(), chain, testnetFromChain(), TestnetListEntry, config, __dirname, repoRoot (+9 more)

### Community 36 - "Mainnet Evidence Hashing"
Cohesion: 0.16
Nodes (17): canonicalJson(), EVIDENCE_SCHEMA, sha256Hex(), writeEvidence(), fetchAnchorToml(), parseAnchorToml(), parseCurrencies(), Check (+9 more)

### Community 37 - "Mainnet Probe Docs"
Cohesion: 0.09
Nodes (21): End-to-end demo walkthrough, Applications — `npm run onboard` and `npm run intake`, Anchor discovery, Discovery — `npm run discover`, Evidence documents (SHA-256 on-chain), Evidence — `npm run verify -- <sha256>`, Inconclusive rounds (collector-side failure), mainnet-probe (+13 more)

### Community 38 - "Aggregator Evidence Docs"
Cohesion: 0.18
Nodes (19): canonicalJson(), SCORE_INPUTS_SCHEMA, sha256Hex(), writeDocument(), checkQuorum(), combineCards(), evidenceUrlsFromToml(), FLAG_REPORTER_DISAGREEMENT (+11 more)

### Community 39 - "Anchor Card & Score Journey"
Cohesion: 0.15
Nodes (16): FlagChips(), PillarDots(), reducedMotion(), scoreColorClass(), ScoreValue(), TIER_STROKE_VAR, TIER_TEXT_CLASS, useCountUp() (+8 more)

### Community 40 - "Report Normalization"
Cohesion: 0.23
Nodes (14): dedupKey(), normalizeMainnetProbeResult(), normalizePassiveMonitorProfile(), normalizeTestnetProbeResult(), readJsonArray(), readMainnetProbeReports(), readPassiveMonitorReports(), readTestnetProbeReports() (+6 more)

### Community 41 - "Chain Signals & Issued Assets"
Cohesion: 0.16
Nodes (13): issuedAssets(), IssuedFiat, runChainSignals(), StatusFile, IssuedAsset, ReferenceRates, appendSupplySamples(), AssetRecord (+5 more)

### Community 42 - "Testnet Candidates"
Cohesion: 0.13
Nodes (16): CandidateStatus, CheckName, HOSTNAME, ingestSubmissions(), loadOnboardingFile(), normalizeDomainInput(), OnboardingCandidate, OnboardingFile (+8 more)

### Community 43 - "Mainnet Anchor Discovery"
Cohesion: 0.18
Nodes (15): anchorIdFor(), AnchorsFile, Candidate, cleanDirectoryName(), dedupeByTransferHost(), Listing, listingFrom(), mergeAnchors() (+7 more)

### Community 44 - "Reflector Price Feeds"
Cohesion: 0.18
Nodes (13): AssetKey, assetName(), assetScVal(), contractAsset(), FEEDS, Invoke, Reflector, ReflectorOptions (+5 more)

### Community 45 - "Testnet Anchors File"
Cohesion: 0.16
Nodes (17): saveTestnetAnchors(), TestnetAnchor, testnetAnchorId(), TestnetAnchorsFile, CheckResult, FlowResult, FlowTarget, ADMISSION_RULE (+9 more)

### Community 46 - "Scoring Calibration"
Cohesion: 0.25
Nodes (18): asToday(), main(), AssetInfo, floorToHour(), AnchorFlowHistory, contextFor(), dates(), fillLegacySigningKeys() (+10 more)

### Community 47 - "Reference Anchor Package"
Cohesion: 0.10
Nodes (19): dependencies, @stellar/stellar-sdk, tsx, description, devDependencies, @types/node, typescript, vitest (+11 more)

### Community 48 - "Security & Evidence Docs"
Cohesion: 0.14
Nodes (19): Serena project config (Anchor-Status, TypeScript LS), set_signing_key / claim_message, attest_signing_key, /panel (operator and admin signer actions), D3: operator claim and on-chain disputes, Evidence log (deliverables D1-D3), Property tests and cargo-fuzz, Known limitations (team-run reporters, no audit) (+11 more)

### Community 49 - "Architecture Diagram"
Cohesion: 0.12
Nodes (19): Oracle Pipeline Architecture Diagram, aggregator, AnchorRegistry (Soroban contract), /apply onboarding intake, dashboard, mainnet-probe, passive-monitor, PerformanceOracle (Soroban contract) (+11 more)

### Community 50 - "Testnet Registry Chain"
Cohesion: 0.18
Nodes (14): dotenv, loadTestnetAnchors(), registeredAnchorIds(), registerTestnetAnchor(), registry(), config, __dirname, repoRoot (+6 more)

### Community 51 - "Aggregator TS Config"
Cohesion: 0.11
Nodes (17): compilerOptions, declaration, esModuleInterop, forceConsistentCasingInFileNames, lib, module, moduleResolution, outDir (+9 more)

### Community 52 - "Archiver TS Config"
Cohesion: 0.11
Nodes (17): compilerOptions, declaration, esModuleInterop, forceConsistentCasingInFileNames, lib, module, moduleResolution, outDir (+9 more)

### Community 53 - "Mainnet Probe TS Config"
Cohesion: 0.11
Nodes (17): compilerOptions, declaration, esModuleInterop, forceConsistentCasingInFileNames, lib, module, moduleResolution, outDir (+9 more)

### Community 54 - "Passive Monitor TS Config"
Cohesion: 0.11
Nodes (17): compilerOptions, declaration, esModuleInterop, forceConsistentCasingInFileNames, lib, module, moduleResolution, outDir (+9 more)

### Community 55 - "Panel Shell & Wallet"
Cohesion: 0.17
Nodes (14): OperatorView(), isAdminSigner(), Panel(), connect(), disconnect(), PanelAnchor, ROLES, TabId (+6 more)

### Community 56 - "Root Layout & Shared UI"
Cohesion: 0.12
Nodes (16): Kit, vitest, name, private, version, autoprefixer, @creit-tech/stellar-wallets-kit, dotenv-cli (+8 more)

### Community 57 - "Mainnet Probe Package"
Cohesion: 0.12
Nodes (16): dependencies, dotenv, smol-toml, @stellar/stellar-sdk, description, devDependencies, tsx, @types/node (+8 more)

### Community 58 - "Scores Page & Contract State (2)"
Cohesion: 0.18
Nodes (8): createRpcPool(), FALLBACK_CONCURRENCY, PRIMARY_CONCURRENCY, Provider, RpcPool, Semaphore, pool(), server()

### Community 59 - "Aggregator Package"
Cohesion: 0.12
Nodes (15): dependencies, dotenv, @stellar/stellar-sdk, description, devDependencies, tsx, @types/node, typescript (+7 more)

### Community 60 - "History Archiver Package"
Cohesion: 0.12
Nodes (15): dependencies, dotenv, @stellar/stellar-sdk, description, devDependencies, tsx, @types/node, typescript (+7 more)

### Community 61 - "FX Rates & Chain Tests"
Cohesion: 0.19
Nodes (9): ARST, CURRENCY_API, EXCHANGERATE_API, FxSource, FxTable, loadFxTable(), usdPerUnit(), Reference (+1 more)

### Community 62 - "AMM Market Quotes"
Cohesion: 0.15
Nodes (15): AmmQuote, appendSamples(), assetParams(), DEPTH_BAND, fetchQuotes(), Level, MarketSample, MAX_SPREAD (+7 more)

### Community 63 - "Testnet Probe TS Config"
Cohesion: 0.12
Nodes (15): compilerOptions, declaration, esModuleInterop, forceConsistentCasingInFileNames, lib, module, moduleResolution, outDir (+7 more)

### Community 64 - "Registry Client Interface"
Cohesion: 0.30
Nodes (8): AnchorRegistryInterface, Address, BytesN, Env, Error, Option, Result, Symbol

### Community 65 - "Oracle Events"
Cohesion: 0.21
Nodes (14): AdminChanged, AdminProposed, DisputeConfigSet, Initialized, QuorumConfigSet, ReporterAuthorized, ReporterRevoked, Address (+6 more)

### Community 66 - "Onboarding API Routes"
Cohesion: 0.19
Nodes (9): dynamic, POST(), base, dynamic, POST(), handleApplication(), json(), ProxyOptions (+1 more)

### Community 67 - "Scores Page & Contract State (3)"
Cohesion: 0.21
Nodes (11): ArchiveFile, FETCH_TIMEOUT_MS, fetchArchive(), MAX_CHART_POINTS, mergeArchiveInto(), scoreKey(), slashKey(), thinHistory() (+3 more)

### Community 68 - "D3 Dispute Roles Evidence"
Cohesion: 0.28
Nodes (15): Screenshot: admin panel, open dispute waiting for decision, Admin signer role (decides disputes, co-signs contract changes), Dispute lifecycle: Opened, Admins decide, Reporters vote, Result, Operators and admins panel (wallet-connected, on-chain checked), Operator dispute of OUTAGE flag (reason code 1, 10 XLM staked), Uphold/Reject decision via signed message (no fee, threshold), Screenshot: operator panel view of dispute with admins, Dispute preconditions: card exists, >=10 XLM staked, one per card, no cooldown (+7 more)

### Community 69 - "Reporters Panel Evidence"
Cohesion: 0.15
Nodes (15): Evidence: ref1 outlier publish_score_card tx (StellarExpert testnet), Performance oracle contract CBDD...WGWU, publish_score_card contract call (score 96, methodology v2, inputs_hash), Reporter account GBN2...J2RB, Evidence: MonaRank reference anchor 1 card detail (score 88, dispute rejected), Dispute rejected banner (0 uphold, 1 reject, card stands), MonaRank reference anchor 1 (ref1.monarank.xyz, testnet), Score card radar (availability, speed, integrity, market; methodology v2) (+7 more)

### Community 70 - "Dashboard Contract Docs"
Cohesion: 0.15
Nodes (14): AnchorRegistry contract, deactivate/reactivate/remove anchor, Stake and 7-day withdrawal cooldown (no slashing), update_score (oracle-only), PerformanceOracle contract, dashboard README, Applications, dashboard (+6 more)

### Community 71 - "Asset Flow Bucketing"
Cohesion: 0.21
Nodes (13): AssetFlows, assetKey(), bucketize(), classify(), DayBucket, emptyBucket(), FLOW_DAYS, FlowsFile (+5 more)

### Community 72 - "Testnet Probe Package"
Cohesion: 0.14
Nodes (13): description, name, private, scripts, build, onboard, probe, register (+5 more)

### Community 73 - "Wallet & Explorer Links"
Cohesion: 0.15
Nodes (5): TxLink(), explorerAccount(), explorerTx(), MAINNET, NETWORK_PASSPHRASE

### Community 74 - "Mainnet Runbook & Upgrades"
Cohesion: 0.21
Nodes (11): migrate_anchor_index / finalize_migration, Paged anchor index (list_anchors_page, AnchorAt/AnchorPos), Oracle governance (admin, upgrades, events), D2: registry hardening, governance, runbook, Measured contract call costs, Mainnet deployment runbook, 2-of-3 multisig admin account, 24-hour time-locked upgrades (TimelockActive) (+3 more)

### Community 75 - "Anchor Status Fetch"
Cohesion: 0.26
Nodes (10): describeProblem(), FETCH_TIMEOUT_MS, fetchAnchorStatus(), issuedAssets(), lastProbeView(), mergeStatusInto(), policyNote(), StatusAsset (+2 more)

### Community 76 - "Contract Docs & Verdicts"
Cohesion: 0.17
Nodes (13): Collector incidents, Scoring engine computeCard, Inputs bundle (score-inputs/v1), Verifiability (verify-score), passive-monitor service, aggregator README, aggregator, Pure scoring engine (engine.ts) (+5 more)

### Community 77 - "D3 Rehearsal Script"
Cohesion: 0.27
Nodes (7): addr(), call(), log(), publish(), raw(), refused(), rehearse-d3.sh script

### Community 78 - "Collector Incidents"
Cohesion: 0.24
Nodes (11): applyIncidents(), COLLECTOR_INCIDENTS, CollectorIncident, IncidentExclusion, isConnectionFailure(), INCIDENT, probe(), proof() (+3 more)

### Community 79 - "Oracle Property Tests"
Cohesion: 0.24
Nodes (11): Card, CASES, round(), Address, Env, Option, StdVec, Strategy (+3 more)

### Community 80 - "Admin Signer View"
Cohesion: 0.27
Nodes (11): AdminView(), ContractsView(), EVENT, eventSummary(), Waiting, waitingOn(), AccountLink(), humanDuration() (+3 more)

### Community 81 - "Operator Claim View"
Cohesion: 0.27
Nodes (11): ClaimView(), Lookup, signCommand(), useAction(), run(), bytesToHex(), Field(), hexToBytes() (+3 more)

### Community 82 - "Landing Page Content (2)"
Cohesion: 0.21
Nodes (9): ICONS, SourceBadge(), STYLES, DATE_FORMATTER, SOURCE_LABELS, sourceLabel(), TIME_FORMATTER, XLM_FORMATTER (+1 more)

### Community 83 - "Root Layout & Shared UI (2)"
Cohesion: 0.17
Nodes (12): dependencies, @creit-tech/stellar-wallets-kit, framer-motion, next, next-themes, @phosphor-icons/react, react, react-dom (+4 more)

### Community 84 - "D3 Rejected Dispute Evidence"
Cohesion: 0.23
Nodes (12): Dispute Eligibility Checklist (card exists, >=10 XLM stake, one per card, cooldown), Dispute Timeline (Opened > Admins decide > Reporters vote > Outcome), Operator Wallet GCYU...7U60, 7-Day Cooldown After Rejected Dispute, Panel Operator View: Dispute Rejected, Panel Admin Signer View: Decided Disputes, StellarExpert Stake Tx a95b1e9a (testnet), Stake Contract CBQG...E4AB stake(anchor, 10 XLM) (+4 more)

### Community 85 - "Multisig Rehearsal Script"
Cohesion: 0.36
Nodes (10): addr(), call(), classic(), log(), look(), refused(), send_file(), rehearse-multisig.sh script (+2 more)

### Community 86 - "Aggregator Scripts"
Cohesion: 0.17
Nodes (12): scripts, aggregate, attest-keys, build, calibrate, d3, disputes, score (+4 more)

### Community 87 - "D3 Upheld Score Evidence"
Cohesion: 0.18
Nodes (11): Screenshot: anchor card showing Dispute upheld, score withheld, Score withheld after a dispute (card badge), Screenshot: anchor detail modal after upheld dispute, Dispute upheld: votes 1 uphold 0 reject, score withheld until next card, Inputs bundle hash on-chain (recomputable score), Score card methodology v2 (Availability 91, Speed 100, Integrity 56, Market n/a), Testnet deep check: real deposit funded via Friendbot, ledger-verified, Screenshot: anchor score grid incl. withheld MonaRank card (+3 more)

### Community 88 - "Scoring v2 Prompt"
Cohesion: 0.18
Nodes (10): Context you must know, Ground rules, Part A: remove the TRY focus, Part B: implementation, Phase 1: contract, engine and publisher on existing data, Phase 2: integrity checklist, Phase 3: chain signals (Market and flows), Phase 4: docs and handoff (+2 more)

### Community 89 - "Scoring Methodology v2"
Cohesion: 0.24
Nodes (11): Scoring methodology v2, Availability pillar, Confidence, Gates and flags, Headline formula (shrinkage toward prior 50), Integrity pillar, Issuer rule (score only issued assets), Market pillar (+3 more)

### Community 90 - "Peer Watch Script"
Cohesion: 0.47
Nodes (10): check(), main(), parseRounds(), readTail(), selftest(), send(), step(), stepRounds() (+2 more)

### Community 91 - "Mainnet Probe Scripts"
Cohesion: 0.18
Nodes (11): scripts, build, discover, intake, onboard, probe, register, sync-from-chain (+3 more)

### Community 92 - "Mainnet Candidate Intake (2)"
Cohesion: 0.27
Nodes (6): STELLAR_EXPERT_API, assetPaymentCount(), isPrivateAddress(), Resolver, resolvesToPublicAddress(), v4Private()

### Community 93 - "Reference Anchor TS Config"
Cohesion: 0.18
Nodes (10): compilerOptions, esModuleInterop, lib, module, moduleResolution, noEmit, skipLibCheck, strict (+2 more)

### Community 94 - "Testnet Probe Dev Deps"
Cohesion: 0.18
Nodes (11): devDependencies, tsx, @types/node, @types/node-schedule, typescript, vitest, tsx, @types/node (+3 more)

### Community 95 - "SEP-6 Sandbox Flow"
Cohesion: 0.31
Nodes (10): attr(), base(), completeSandboxLeg(), findSandboxForm(), getJson(), getSep6Info(), requestDeposit(), requestWithdraw() (+2 more)

### Community 96 - "Registry Property Tests"
Cohesion: 0.22
Nodes (9): id(), listed(), Op, AnchorRegistryClient, Env, StdVec, Strategy, Symbol (+1 more)

### Community 97 - "Root Layout & Shared UI (3)"
Cohesion: 0.20
Nodes (10): devDependencies, autoprefixer, dotenv-cli, postcss, tailwindcss, @types/node, @types/react, @types/react-dom (+2 more)

### Community 98 - "Mainnet Probe Package (2)"
Cohesion: 0.20
Nodes (10): node-schedule, dependencies, dotenv, node-schedule, playwright, smol-toml, @stellar/stellar-sdk, playwright (+2 more)

### Community 99 - "Passive Monitor Config"
Cohesion: 0.27
Nodes (5): config, __dirname, repoRoot, USER_AGENT, withUserAgent()

### Community 100 - "Oracle Fuzz Target"
Cohesion: 0.31
Nodes (8): card(), Input, lower_median(), NOW, ROUND, Env, Vec, Step

### Community 101 - "D3 Panel Decision Evidence"
Cohesion: 0.33
Nodes (9): Screenshot: Panel dispute decision (admin signer view), Admin signers 2/2 signed uphold (off-chain message, reporters vote next round), D3 dispute on ref1 card (reason code 1, 10 XLM stake), MonaRank reference anchor 1 (testnet) ref1.monarank.xyz, Reporter disagreement A score 50 OUTAGE vs B score 100, Suggests uphold hint (reporter spread heuristic), Screenshot: StellarExpert testnet tx open_dispute invocation, Dispute contract CBDD...WGWU (Soroban) (+1 more)

### Community 102 - "D3 Upheld Panel Evidence"
Cohesion: 0.28
Nodes (9): Dispute lifecycle: Opened -> Admins decide (2 of 2) -> Reporters vote -> Upheld, Open dispute form (evidence SHA-256 on-chain, reason code, one per card, 7-day cooldown after reject), Operator stake (10 XLM minimum to dispute, 7-day withdrawal cooldown), Operators and admins Panel (wallet-connected, role-aware), Operator panel: ref1 anchor dispute upheld, Admin signer role (decide disputes, co-sign contract changes), Admins' Telegram dispute notification, Admin signer panel: Decided dispute upheld (+1 more)

### Community 103 - "Interactive Flow"
Cohesion: 0.36
Nodes (5): completeInteractiveFlow(), preinstalledChromiumPath(), tryFillAndSubmit(), USER_AGENT, withUserAgent()

### Community 104 - "Live Contract Fixtures"
Cohesion: 0.25
Nodes (8): pubkey_of(), deploy-contracts.sh script, STELLAR_ACCOUNT, scripts README, Collector host: the onboarding intake, Collector host: the public files, scripts, watch-peer.mjs (stale peer alerts)

### Community 105 - "Trade History Drawdown"
Cohesion: 0.36
Nodes (6): USDC, assetParams(), Candle, fetchTradeHistory(), maxDrawdownPct(), TradeHistory

### Community 106 - "Horizon Payment Verify"
Cohesion: 0.33
Nodes (6): checkOperations(), Operation, same(), USDC, Transfer, verifyPayment()

### Community 107 - "Services Pipeline Docs"
Cohesion: 0.25
Nodes (8): submit_report (EMA, health record), aggregator service, history-archiver service, mainnet-probe service, RealMainnet source type, RealTestnet source type, testnet-probe service, collect.sh (20-min collection round)

### Community 108 - "Panel Guides"
Cohesion: 0.29
Nodes (7): CLAIM_GUIDE, days(), DECISION_GUIDE, disputeGuide(), QUEUE_GUIDE, WAITING_GUIDE, GuideContent

### Community 109 - "Root Layout & Shared UI (4)"
Cohesion: 0.25
Nodes (8): scripts, build, dev, lint, start, sync-graph, test, typecheck

### Community 110 - "Graph Sync Script"
Cohesion: 0.25
Nodes (6): chrome, cut, html, nodes, out, src

### Community 111 - "Reference Anchor Setup"
Cohesion: 0.25
Nodes (5): asset, distribution, horizon, issuer, signing

### Community 112 - "SEP-24 Deposit Flow"
Cohesion: 0.36
Nodes (6): getTransactionStatus(), initiateInteractiveDeposit(), InteractiveDepositResponse, isTerminalStatus(), pollUntilTerminal(), TERMINAL_STATUSES

### Community 113 - "Registry Upgrade Test"
Cohesion: 0.33
Nodes (6): ANCHORS, BATCH, new_wasm(), Bytes, Env, upgrades_the_live_registry_and_migrates_its_index()

### Community 114 - "Score Submission Tx Evidence"
Cohesion: 0.38
Nodes (7): citron_cash anchor (score 13, availability 0, flags 3), publish_score_card (oracle contract CBDD...WGWU), Score card fields (availability, confidence, flags, inputs_hash, integrity, market, methodology_version 2, score, speed, window_end), StellarExpert tx 1a04441c: reporter B publish_score_card citron_cash, StellarExpert tx 264fda8b: reporter A citron_cash submission reaching quorum, ref1 score submission (score 79, availability 80, speed 100, integrity 56), StellarExpert tx 90d119e9: reporter A publish_score_card ref1_monarank_xyz_testnet

### Community 115 - "Upgrade Rehearsal Script"
Cohesion: 0.67
Nodes (6): call(), has_timelock(), log(), read_call(), rehearse-upgrade.sh script, snapshot()

### Community 116 - "History Archiver Package (2)"
Cohesion: 0.29
Nodes (7): scripts, archive, backfill, build, test, typecheck, verify

### Community 117 - "Reporter Quorum (D1)"
Cohesion: 0.40
Nodes (5): publish_score_card (rounds, quorum), D1: reporter quorum, second server, SEP-1, Reporter quorum (2 reporters, lower median), Score card (four pillars + confidence), setup-secondary.sh (second reporter server)

### Community 118 - "Scores Page & Contract State (4)"
Cohesion: 0.50
Nodes (4): dynamic, metadata, Page(), getDashboardData()

### Community 119 - "Archive Backup Script"
Cohesion: 0.80
Nodes (4): log(), push(), backup-archive.sh script, snapshot()

### Community 120 - "Testnet Evidence Hashing"
Cohesion: 0.60
Nodes (4): canonicalJson(), EVIDENCE_SCHEMA, sha256Hex(), writeEvidence()

### Community 122 - "Reporter Vote Tx Evidence"
Cohesion: 1.00
Nodes (3): Screenshot: stellar.expert testnet tx of reporter vote_dispute, Soroban dispute contract CBDD...WGWU (testnet), vote_dispute(reporter, ref1_monarank_xyz_testnet, false) -> Rejected

### Community 123 - "Contract Crates"
Cohesion: 1.00
Nodes (3): anchor-registry, performance-oracle, performance-oracle-fuzz

## Ambiguous Edges - Review These
- `D3 dispute on ref1 card (reason code 1, 10 XLM stake)` → `open_dispute contract call (anchor ref1_monarank_xyz_testnet, reason 1, evidence hash)`  [AMBIGUOUS]
  docs/instaward/evidence/d3-rejected-1-open-dispute-tx.png · relation: conceptually_related_to

## Knowledge Gaps
- **686 isolated node(s):** `CardSummary`, `PublishedCards`, `SummaryFile`, `RecentPayments`, `FakePage` (+681 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 868 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **29 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **What is the exact relationship between `D3 dispute on ref1 card (reason code 1, 10 XLM stake)` and `open_dispute contract call (anchor ref1_monarank_xyz_testnet, reason 1, evidence hash)`?**
  _Edge tagged AMBIGUOUS (relation: conceptually_related_to) - confidence is low._
- **Why does `dotenv` connect `Testnet Registry Chain` to `Mainnet Probe Package (2)`, `Chain Anchor Sync`, `Passive Monitor Config`, `Aggregator Config`, `Mainnet Probe Package`, `Aggregator Package`, `History Archiver Package`?**
  _High betweenness centrality (0.113) - this node is a cross-community bridge._
- **Why does `anchor()` connect `Testnet Accounts & Payments` to `Anchor Status Fetch`?**
  _High betweenness centrality (0.064) - this node is a cross-community bridge._
- **Why does `@stellar/stellar-sdk` connect `Mainnet Probe Package (2)` to `Aggregator Evidence Docs`, `Aggregator Disputes & Attest Keys`, `Aggregator Config`, `Reference Anchor Package`, `Root Layout & Shared UI`, `Mainnet Probe Package`, `Aggregator Package`, `History Archiver Package`?**
  _High betweenness centrality (0.060) - this node is a cross-community bridge._
- **What connects `CardSummary`, `PublishedCards`, `SummaryFile` to the rest of the system?**
  _686 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `PerformanceOracle Contract` be split into smaller, more focused modules?**
  _Cohesion score 0.05961807172799255 - nodes in this community are weakly interconnected._
- **Should `Oracle Contract Tests` be split into smaller, more focused modules?**
  _Cohesion score 0.06225520511234797 - nodes in this community are weakly interconnected._
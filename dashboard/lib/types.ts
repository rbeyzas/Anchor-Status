import type { FlagName, MarketNa } from './scorecard';

export type SourceType = 'RealMainnet' | 'RealTestnet' | 'SimulatedMock';

export interface ScorePoint {
  /** ISO 8601 timestamp. */
  timestamp: string;
  score: number;
  /** SHA-256 (hex) of the evidence document published with the report. */
  evidence?: string;
}

export interface SlashEvent {
  /** ISO 8601 timestamp. */
  timestamp: string;
  /** Amount slashed, in XLM (already converted from stroops). */
  amount: number;
}

export type Trend = 'Stable' | 'Improving' | 'Degrading';
export type RiskReason = 'None' | 'ConsecutiveFailures' | 'LowSuccessRate' | 'ScoreBelowFloor';

/** PerformanceOracle's on-chain health record for one anchor. */
export interface AnchorHealth {
  trend: Trend;
  riskReason: RiskReason;
  consecutiveFailures: number;
  /** Success rate over the recent outcome window, whole percent. */
  recentSuccessPercent: number;
  recentCount: number;
  /** Total reports ever received — confidence in the score, not part of it. */
  observations: number;
}

/** A windowed score card published on-chain (docs/SCORING.md). */
export interface ScoreCardView {
  score: number;
  availability: number;
  speed: number;
  integrity: number;
  /** null when the Market pillar does not apply. */
  market: number | null;
  confidence: number;
  flags: FlagName[];
  /** ISO time the measured window ends. */
  windowEnd: string;
  methodologyVersion: number;
  /** SHA-256 of the published inputs bundle. */
  inputsHash: string;
  publishedAt: string;
}

/** What the card was computed from, as published by the aggregator beside
 * the bundle: the confidence factors and why Market is n/a. Shown only
 * when it describes the same bundle as the on-chain card. */
export interface ScoreCardContext {
  inputsHash: string;
  monitoredDays: number;
  checks30d: number;
  /** Median share of the expected steps we could test; null if unknown. */
  coverage: number | null;
  marketNa?: MarketNa;
  /** Checks dropped from this window because our own collector failed, not
   * the anchor. Absent when nothing was dropped. */
  excluded?: { incident: string; probes: number }[];
}

/** The reporters behind the current card (oracle `Quorum(id)`). */
export interface QuorumView {
  windowEnd: string;
  /** Each reporter's own score; outliers were further than max_spread
   * from the median. */
  reporters: { address: string; score: number; outlier: boolean }[];
  /** Highest minus lowest score. */
  spread: number;
  /** Reporters needed for a card to count. */
  threshold: number;
}

/** A round still collecting cards (oracle `Round(id)`). */
export interface PendingRoundView {
  windowEnd: string;
  submitted: number;
  threshold: number;
}

export type DisputeStatus = 'Open' | 'Upheld' | 'Rejected' | 'Superseded';

/** The anchor's latest dispute (oracle `Dispute(id)`). */
export interface DisputeView {
  status: DisputeStatus;
  /** The window of the card it objects to. */
  windowEnd: string;
  openedAt: string;
  resolvedAt?: string;
  reasonCode: number;
  evidenceHash: string;
  upholdVotes: number;
  rejectVotes: number;
}

/** Who claimed the anchor's record (registry `Claim(id)`). */
export interface ClaimView {
  operator: string;
  claimedAt: string;
}

/** The operator's latest maintenance window (registry `Maintenance(id)`):
 * upcoming, running, past or cancelled. It never changes a score. */
export interface MaintenanceView {
  startsAt: string;
  endsAt: string;
  announcedAt: string;
  /** SHA-256 of the operator's note about the work, published off-chain. */
  noteHash: string;
  cancelled: boolean;
}

/** A stake withdrawal waiting out its cooldown. */
export interface WithdrawalView {
  /** In XLM (already converted from stroops). */
  amount: number;
  unlockAt: string;
}

/** A deactivated anchor's on-chain status (registry `Status(id)`). */
export interface LifecycleView {
  /** In the operator's words, shown as they are. */
  reason: string;
  since: string;
}

/** Off-chain context from mainnet-probe: how the directory lists the anchor,
 * and what its latest check found. */
export interface AnchorStatusView {
  /** StellarExpert's directory flag. Shown next to what we measured. */
  listing?: 'abandoned' | 'unsafe';
  /** Not seen answering for a week; checked every few hours. */
  dormant: boolean;
  checkedAt?: string;
  /** undefined when the last check was inconclusive (our failure, not theirs). */
  reachable?: boolean;
  problem?: string;
  policyNote?: string;
  /** Codes of the assets it issues itself (the issuer points back at it). */
  issuedAssets?: string[];
  /** Creation of its oldest issuer account. Context, never scored. */
  onChainSince?: string;
  /** Another domain of an operator we already measure under this entry. */
  aliasOf?: { anchorId: string; domain: string };
  /** Each step of the latest check, in order, with its time. */
  lastProbe?: LastProbeView;
}

export type ProbeStage = 'toml' | 'info' | 'challenge' | 'token' | 'initiate';

export interface LastProbeView {
  at: string;
  success: boolean;
  stages: Array<{ stage: ProbeStage; ok: boolean; ms?: number; policy?: boolean }>;
  /** The steps its own stellar.toml says a full check reaches. */
  expected: ProbeStage[];
  seconds?: number;
}

export interface AnchorViewModel {
  anchorId: string;
  name: string;
  domain: string;
  sourceType: SourceType;
  /** The address that may stake for it and dispute its cards: the admin
   * until the anchor claims its record. */
  operator: string;
  claim?: ClaimView;
  withdrawal?: WithdrawalView;
  maintenance?: MaintenanceView;
  /** Admitted through /apply rather than registered by us or found by
   * discovery. Kept on the view model, not in `status`, because testnet has
   * no status file: the applications files are the only record both
   * networks share (see fetchImportedAnchorIds). */
  imported?: boolean;
  /** Stake, in XLM (already converted from stroops). */
  stake: number;
  score: number;
  /** Ascending by timestamp, oldest first. Up to ~30 days, limited by
   * Soroban RPC's event retention window when backed by live data. */
  scoreHistory: ScorePoint[];
  slashEvents: SlashEvent[];
  lastUpdated: string;
  /** Absent when reading a contract deployed before health tracking. */
  health?: AnchorHealth;
  status?: AnchorStatusView;
  /** The anchor's score card, when one has been published. */
  card?: ScoreCardView;
  cardContext?: ScoreCardContext;
  quorum?: QuorumView;
  pendingRound?: PendingRoundView;
  dispute?: DisputeView;
  /** Set once deactivated in the registry: no longer measured or ranked. */
  deactivated?: LifecycleView;
}

/** 'unavailable': the chain could not be read, and nothing is shown. */
export type DataSource = 'live' | 'unavailable';

/** A registered anchor whose on-chain record could not be read this time. */
export interface UnreadableAnchor {
  anchorId: string;
  error: string;
}

export interface DashboardData {
  anchors: AnchorViewModel[];
  dataSource: DataSource;
  unreadable: UnreadableAnchor[];
  /** Why the chain could not be read, when dataSource === 'unavailable'. */
  liveError?: string;
}

export type ScoreTier = 'high' | 'medium' | 'low';

export function scoreTier(score: number): ScoreTier {
  if (score >= 80) return 'high';
  if (score >= 55) return 'medium';
  return 'low';
}

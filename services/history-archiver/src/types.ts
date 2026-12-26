export interface ScorePoint {
  /** ISO 8601, from the ledger close time. */
  timestamp: string;
  score: number;
  /** SHA-256 (hex) of the evidence document published with this report. */
  evidence?: string;
}

export interface SlashEvent {
  timestamp: string;
  /** Amount slashed, in stroops (converted for display by the dashboard). */
  amountStroops: string;
}

/** A change in PerformanceOracle's risk verdict for one anchor. */
export interface RiskEvent {
  timestamp: string;
  /** "None" when the anchor left risk. */
  riskReason: string;
  score: number;
  trend: string;
}

/** A score card PerformanceOracle accepted. The contract keeps only the
 * latest per anchor, so this is the only record of the earlier ones, and of
 * the inputs hash each was computed from. */
export interface ScoreCardRecord {
  timestamp: string;
  score: number;
  confidence: number;
  flags: number;
  methodologyVersion: number;
  /** SHA-256 (hex) of the inputs bundle the card was computed from. */
  inputsHash: string;
  /** Unix seconds: the window the card covers. Absent in events published
   * before December 2026. A late card republishes the same window: the last
   * record for a window is the card that stands. */
  windowEnd?: number;
}

export interface AnchorArchive {
  scoreHistory: ScorePoint[];
  /** Only from the oracle version that slashed; nothing new is ever added. */
  slashEvents: SlashEvent[];
  /** Absent in archives written before risk tracking existed. */
  riskEvents?: RiskEvent[];
  /** Absent in archives written before score cards were archived. */
  scoreCards?: ScoreCardRecord[];
}

/** The persisted file. `anchors` grows forever; nothing is ever dropped. */
export interface Archive {
  /** Schema version, so a future format change can migrate rather than reset. */
  version: 1;
  updatedAt: string;
  anchors: Record<string, AnchorArchive>;
}

/** The small file the dashboard reads for its charts, derived from the
 * archive on every run. `thinned` tells it that points are missing between
 * the first and the last, so the last week's live points must not be mixed
 * into them. */
export interface ChartArchive {
  version: 1;
  updatedAt: string;
  thinned: true;
  anchors: Record<string, Pick<AnchorArchive, 'scoreHistory' | 'slashEvents'>>;
}

export function emptyArchive(): Archive {
  return { version: 1, updatedAt: new Date(0).toISOString(), anchors: {} };
}

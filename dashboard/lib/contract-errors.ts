// The contracts' error codes in words, for /panel. The two contracts number
// their errors separately (24 is NotClaimed in the registry and
// DisputeCoolingDown in the oracle), so a code means nothing without its
// contract. Mirrors contracts/*/src/errors.rs; the test compares the names.

export type ContractName = 'registry' | 'oracle';

/** [name, what it means to whoever pressed the button]. */
type Entry = readonly [string, string];

const SHARED: Record<number, Entry> = {
  1: ['AlreadyInitialized', 'The contract is already initialized.'],
  2: ['NotInitialized', 'The contract is not initialized.'],
  18: ['NoPendingAdmin', 'No admin handover is proposed.'],
  19: ['UpgradePending', 'Another upgrade is already proposed: cancel it first.'],
  20: ['NoPendingUpgrade', 'No upgrade is proposed.'],
  21: ['TimelockActive', 'The time lock has not passed yet.'],
  22: ['DelayTooLong', 'That time lock is longer than the contract allows.'],
};

export const CONTRACT_ERRORS: Record<ContractName, Record<number, Entry>> = {
  registry: {
    ...SHARED,
    3: ['AnchorAlreadyExists', 'An anchor with this id is already registered.'],
    4: ['AnchorNotFound', 'No anchor with this id is registered.'],
    5: ['InvalidAmount', 'The amount must be more than zero.'],
    6: ['InsufficientStake', 'The record holds less stake than that.'],
    7: ['NoWithdrawalRequest', 'No withdrawal was requested.'],
    8: ['CooldownNotElapsed', 'The withdrawal cooldown has not passed yet.'],
    9: ['InvalidScore', 'The score is out of range.'],
    10: ['MigrationInProgress', 'The anchor index is being migrated.'],
    11: ['NothingToMigrate', 'There is no index to migrate.'],
    12: ['MigrationIncomplete', 'The index migration is not complete.'],
    13: ['AnchorDeactivated', 'This anchor is closed.'],
    14: ['NotDeactivated', 'This anchor is not closed.'],
    15: ['StakeNotZero', 'The record still holds stake: withdraw it first.'],
    16: ['WithdrawalPending', 'A stake withdrawal is pending on the record: complete it first.'],
    17: ['ReasonTooLong', 'The reason is too long.'],
    23: ['NoSigningKey', 'The reporters have not recorded this anchor’s SIGNING_KEY yet.'],
    24: ['NotClaimed', 'Nobody has claimed this anchor yet: claim it first.'],
    25: ['MaintenanceInPast', 'The window starts in the past.'],
    26: ['InvalidMaintenanceWindow', 'The window must end after it starts.'],
    27: ['MaintenanceTooLong', 'A window can last at most 72 hours.'],
    28: ['MaintenancePending', 'A window is already announced and has not ended: cancel it first.'],
    29: ['NoMaintenance', 'There is no upcoming or running window to cancel.'],
    30: ['MaintenanceTooFarAhead', 'A window can start at most 60 days from now.'],
  },
  oracle: {
    ...SHARED,
    3: ['NotAuthorizedReporter', 'This account is not an authorized reporter.'],
    4: ['ReporterWrongSourceType', 'The reporter is authorized for another source type.'],
    5: ['ReportTimestampInFuture', 'The report is dated in the future.'],
    6: ['ReportTimestampTooOld', 'The report is too old.'],
    7: ['InvalidScoreCard', 'The score card has a value out of range.'],
    8: ['StaleScoreCard', 'The card is for an older window than the current one.'],
    9: ['AnchorNotFound', 'No anchor with this id is registered.'],
    10: ['AnchorDeactivated', 'This anchor is closed: nothing more is taken for it.'],
    11: ['MisalignedWindow', 'The card’s window does not end on a round boundary.'],
    12: ['DuplicateSubmission', 'The reporter already sent a card for this round.'],
    13: ['MethodologyMismatch', 'The round’s cards use another methodology version.'],
    14: ['TooManyReporters', 'The most reporters allowed are already authorized.'],
    15: ['InvalidQuorumConfig', 'The threshold or spread is out of range.'],
    16: ['ReporterNotFound', 'This address is not an authorized reporter.'],
    17: ['NotTheClaimedOperator', 'Only the operator who claimed this anchor can do that.'],
    23: ['DisputeAlreadyOpen', 'The current card is already disputed.'],
    24: ['DisputeCoolingDown', 'A dispute was rejected recently: wait for the cooldown.'],
    25: ['StakeTooLow', 'The record holds less stake than a dispute needs.'],
    26: ['NotTheCurrentCard', 'A newer card replaced this one: refresh the page.'],
    27: ['NoOpenDispute', 'There is no open dispute.'],
    28: ['AlreadyVoted', 'The reporter already voted on this dispute.'],
    29: ['InvalidDisputeConfig', 'The stake or cooldown is out of range.'],
    30: ['AlreadyReporter', 'This address is already an authorized reporter.'],
    31: ['ArchiveDayNotOver', 'That UTC day is not over yet.'],
    32: ['ArchiveRootExists', 'A root for that day is already recorded.'],
  },
};

/** A failed call's message, short: the contract's error in words with its
 * number kept, or the first line of whatever else went wrong. */
export function explainFailure(contract: ContractName, message: string): string {
  const code = /Error\(Contract, #(\d+)\)/.exec(message)?.[1];
  if (!code) return message.split('\n')[0].slice(0, 300);
  const known = CONTRACT_ERRORS[contract][Number(code)];
  return known ? `${known[1]} (${known[0]}, #${code})` : `Error(Contract, #${code})`;
}

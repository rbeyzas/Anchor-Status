use soroban_sdk::contracterror;

// Exported into the spec only when this crate is the contract. As a library
// of PerformanceOracle (no "contract" feature) it would put a second `Error`
// into the oracle's spec, which `contractimport!` then refuses.
#[cfg_attr(feature = "contract", contracterror)]
#[cfg_attr(not(feature = "contract"), contracterror(export = false))]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    AnchorAlreadyExists = 3,
    AnchorNotFound = 4,
    InvalidAmount = 5,
    InsufficientStake = 6,
    NoWithdrawalRequest = 7,
    CooldownNotElapsed = 8,
    InvalidScore = 9,
    /// The old AnchorIds index is still in place: run migrate_anchor_index
    /// and finalize_migration first.
    MigrationInProgress = 10,
    /// There is no AnchorIds index to migrate.
    NothingToMigrate = 11,
    /// finalize_migration before every id was copied.
    MigrationIncomplete = 12,
    /// The anchor is deactivated.
    AnchorDeactivated = 13,
    /// Only a deactivated anchor can be reactivated or removed.
    NotDeactivated = 14,
    /// remove_anchor with stake still held: it must be withdrawn first.
    StakeNotZero = 15,
    /// remove_anchor while a stake withdrawal is pending.
    WithdrawalPending = 16,
    /// A deactivation reason over MAX_REASON_BYTES.
    ReasonTooLong = 17,
    /// accept_admin with no admin proposed.
    NoPendingAdmin = 18,
    /// propose_upgrade while another one is pending: cancel it first.
    UpgradePending = 19,
    /// execute_upgrade or cancel_upgrade with nothing proposed.
    NoPendingUpgrade = 20,
    /// execute_upgrade before the delay has passed.
    TimelockActive = 21,
    /// An upgrade delay over MAX_UPGRADE_DELAY_SECONDS.
    DelayTooLong = 22,
    /// claim_anchor before a quorum of reporters attested the anchor's
    /// SIGNING_KEY.
    NoSigningKey = 23,
    /// An operator action on an anchor nobody has claimed.
    NotClaimed = 24,
    /// A maintenance window that starts before now.
    MaintenanceInPast = 25,
    /// A maintenance window that does not end after it starts.
    InvalidMaintenanceWindow = 26,
    /// A maintenance window over MAX_MAINTENANCE_SECONDS.
    MaintenanceTooLong = 27,
    /// The anchor's current window has not ended: cancel it first.
    MaintenancePending = 28,
    /// cancel_maintenance with no window that is upcoming or running.
    NoMaintenance = 29,
    /// A maintenance window starting over MAX_MAINTENANCE_NOTICE_SECONDS from
    /// now.
    MaintenanceTooFarAhead = 30,
}

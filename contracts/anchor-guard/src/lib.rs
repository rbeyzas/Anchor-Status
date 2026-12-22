//! AnchorGuard answers "is this anchor safe to send to right now, and if
//! not, why?" in one call, for any wallet or contract. It reads the
//! PerformanceOracle's verdict and the AnchorRegistry's status and
//! maintenance window through cross-contract calls. It stores only those two
//! addresses, holds nothing and has no admin.
//!
//! An anchor passes a policy when, in this order:
//!
//! 1. it is registered (else `Unknown`) and active (else `Inactive`);
//! 2. no maintenance window its operator announced is in force, or starts
//!    within the policy's margin (else `Maintenance`);
//! 3. it has a quorum score card (else `Unknown`), no older than the
//!    policy allows (else `Unknown`);
//! 4. the card is not withheld: confidence too low to show its score, or a
//!    dispute against it upheld (else `Withheld`);
//! 5. the card carries none of the flags the policy blocks (else
//!    `GateFlag`);
//! 6. its confidence and score of record reach the policy's minimums (else
//!    `BelowConfidence`, then `BelowScore`).
//!
//! The thresholds come last on purpose: a gate caps the score, and the
//! reason a wallet needs is the gate, not the number it caps.
//!
//! A policy can only ask for more than `is_safe` does, never less: the gate
//! flags always block and a card is never older than a day. So whatever the
//! policy, `pick` returns no anchor for which `is_safe(id, policy.min_score,
//! policy.min_confidence)` is false.
//!
//! The asset-to-anchor mapping stays with the caller: `pick` chooses among
//! the anchors it is given.
//!
//! Build the registry and the oracle first (their wasm is imported below).
#![no_std]

use soroban_sdk::{contract, contracterror, contractimpl, contracttype, panic_with_error, Address, Env, Symbol, Vec};

/// The registry's interface, from its built wasm.
pub mod registry {
    soroban_sdk::contractimport!(file = "../anchor-registry/target/wasm32v1-none/release/anchor_registry.wasm");
}

/// The oracle's interface, from its built wasm.
pub mod oracle {
    soroban_sdk::contractimport!(file = "../performance-oracle/target/wasm32v1-none/release/performance_oracle.wasm");
}

#[cfg(test)]
mod proptests;
#[cfg(test)]
mod test;

/// The card flags that cap a score (docs/SCORING.md, section 8): OUTAGE (bit
/// 0), LOW_UPTIME (1), SEP10_MISMATCH (2), DEPEG (3), ONE_WAY_FLOW (4),
/// FROZEN_SUPPLY (8) and VOLATILE (9). The information flags (5 to 7),
/// reporter disagreement (16) and an open dispute (17) do not block by
/// default: the score of record already accounts for them.
pub const GATE_FLAGS: u32 = 0b11_0001_1111;

/// The oldest card `is_safe` accepts, by the end of its window: one day.
/// Reporters send a card for every anchor every round, so a card this old
/// means they stopped measuring it.
pub const DEFAULT_MAX_CARD_AGE: u64 = 24 * 60 * 60;

/// The most anchors `pick` compares in one call. Each costs four calls
/// into the other contracts, and each call starts their VM: about 5 MB per
/// anchor against the 40 MiB per-transaction memory limit the SDK's test
/// host enforces, where 7 is the most that fits (tests/importable.rs). 5
/// leaves room; a simulation on testnet gives the network's own figure.
pub const MAX_CANDIDATES: u32 = 5;

/// Why an anchor did not pass. The numbers follow the order of the checks.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum GuardError {
    /// No verdict to go on: the anchor is not registered, has no quorum
    /// score card, or its card is older than the policy allows.
    Unknown = 1,
    /// Deactivated or retired in the registry: no longer measured.
    Inactive = 2,
    /// Inside a maintenance window its operator announced, or within the
    /// policy's margin before one.
    Maintenance = 3,
    /// The card's confidence is too low for its score to be shown, or a
    /// dispute against the card was upheld.
    Withheld = 4,
    /// The card carries a flag the policy blocks.
    GateFlag = 5,
    /// The card's confidence is under the policy's minimum.
    BelowConfidence = 6,
    /// The score of record is under the policy's minimum.
    BelowScore = 7,
    /// `pick` was given more than MAX_CANDIDATES anchors.
    TooManyCandidates = 8,
}

/// What the caller requires of an anchor, beyond what `is_safe` always
/// requires. Start from `default_policy`.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Policy {
    /// Lowest acceptable score of record, 0 to 100.
    pub min_score: u32,
    /// Lowest acceptable card confidence, 0 to 100.
    pub min_confidence: u32,
    /// Card flags that make the anchor unsafe, on top of GATE_FLAGS, which
    /// always do (for example bit 17, a disputed card).
    pub blocked_flags: u32,
    /// Seconds: a card whose window ended longer ago than this is too old to
    /// trust. At most DEFAULT_MAX_CARD_AGE; 0, or anything longer, means
    /// DEFAULT_MAX_CARD_AGE.
    pub max_card_age: u64,
    /// Seconds: a maintenance window that starts within this counts as in
    /// force already, for a transfer that takes time to complete.
    pub maintenance_margin: u64,
}

#[contracttype]
enum DataKey {
    Oracle,
    Registry,
}

#[contract]
pub struct AnchorGuard;

fn oracle_client(env: &Env) -> oracle::Client<'_> {
    let address: Address = env.storage().instance().get(&DataKey::Oracle).unwrap();
    oracle::Client::new(env, &address)
}

fn registry_client(env: &Env) -> registry::Client<'_> {
    let address: Address = env.storage().instance().get(&DataKey::Registry).unwrap();
    registry::Client::new(env, &address)
}

fn policy_for(min_score: u32, min_confidence: u32) -> Policy {
    Policy {
        min_score,
        min_confidence,
        blocked_flags: GATE_FLAGS,
        max_card_age: DEFAULT_MAX_CARD_AGE,
        maintenance_margin: 0,
    }
}

/// The anchor's score of record if it passes `policy`, else the first
/// reason it does not. Every read is a `try_` call: an anchor the other
/// contracts cannot answer for is `Unknown`, never a trap, so one bad
/// candidate does not stop `pick`.
fn judge(env: &Env, anchor_id: &Symbol, policy: &Policy) -> Result<u32, GuardError> {
    let registry = registry_client(env);
    let oracle = oracle_client(env);
    let now = env.ledger().timestamp();

    let status = match registry.try_get_anchor_status(anchor_id) {
        Ok(Ok(status)) => status,
        _ => return Err(GuardError::Unknown),
    };
    if status.state != registry::AnchorState::Active {
        return Err(GuardError::Inactive);
    }
    match registry.try_get_maintenance(anchor_id) {
        Ok(Ok(None)) => {}
        Ok(Ok(Some(window))) => {
            let in_force = !window.cancelled
                && window.starts_at <= now.saturating_add(policy.maintenance_margin)
                && now < window.ends_at;
            if in_force {
                return Err(GuardError::Maintenance);
            }
        }
        // A registry that cannot say: nothing is known about the window.
        _ => return Err(GuardError::Unknown),
    }

    let verdict = match oracle.try_get_verdict(anchor_id) {
        Ok(Ok(verdict)) => verdict,
        _ => return Err(GuardError::Unknown),
    };
    // Only a quorum card counts; a score from single reports does not.
    if verdict.card_score.is_none() {
        return Err(GuardError::Unknown);
    }
    let max_age = match policy.max_card_age {
        0 => DEFAULT_MAX_CARD_AGE,
        age => age.min(DEFAULT_MAX_CARD_AGE),
    };
    let card = match oracle.try_get_score_card(anchor_id) {
        Ok(Ok(Some(card))) => card,
        _ => return Err(GuardError::Unknown),
    };
    if card.window_end.saturating_add(max_age) < now {
        return Err(GuardError::Unknown);
    }
    if verdict.withheld {
        return Err(GuardError::Withheld);
    }
    if verdict.flags & (GATE_FLAGS | policy.blocked_flags) != 0 {
        return Err(GuardError::GateFlag);
    }
    if verdict.confidence.unwrap_or(0) < policy.min_confidence {
        return Err(GuardError::BelowConfidence);
    }
    if verdict.score < policy.min_score {
        return Err(GuardError::BelowScore);
    }
    Ok(verdict.score)
}

#[contractimpl]
impl AnchorGuard {
    /// Sets the two contracts the guard reads, once, at deployment.
    pub fn __constructor(env: Env, oracle: Address, registry: Address) {
        let storage = env.storage().instance();
        storage.set(&DataKey::Oracle, &oracle);
        storage.set(&DataKey::Registry, &registry);
        let max = env.storage().max_ttl();
        storage.extend_ttl(max, max);
    }

    pub fn get_oracle(env: Env) -> Address {
        env.storage().instance().get(&DataKey::Oracle).unwrap()
    }

    pub fn get_registry(env: Env) -> Address {
        env.storage().instance().get(&DataKey::Registry).unwrap()
    }

    /// The policy `is_safe` applies: the two minimums, every gate flag
    /// blocked, cards at most a day old, no maintenance margin.
    pub fn default_policy(_env: Env, min_score: u32, min_confidence: u32) -> Policy {
        policy_for(min_score, min_confidence)
    }

    /// Whether `anchor_id` passes `default_policy(min_score, min_confidence)`.
    pub fn is_safe(env: Env, anchor_id: Symbol, min_score: u32, min_confidence: u32) -> bool {
        judge(&env, &anchor_id, &policy_for(min_score, min_confidence)).is_ok()
    }

    /// Passes when `anchor_id` meets `policy`; otherwise fails with the
    /// first reason it does not, so a contract that calls it stops there.
    pub fn check(env: Env, anchor_id: Symbol, policy: Policy) -> Result<(), GuardError> {
        judge(&env, &anchor_id, &policy).map(|_| ())
    }

    /// The highest-scoring anchor among `candidates` that meets `policy`;
    /// on a tie, the one listed first. None when none does. At most
    /// MAX_CANDIDATES.
    pub fn pick(env: Env, candidates: Vec<Symbol>, policy: Policy) -> Option<Symbol> {
        if candidates.len() > MAX_CANDIDATES {
            panic_with_error!(&env, GuardError::TooManyCandidates);
        }
        let mut best: Option<(Symbol, u32)> = None;
        for anchor_id in candidates.iter() {
            if let Ok(score) = judge(&env, &anchor_id, &policy) {
                if best.as_ref().map_or(true, |(_, top)| score > *top) {
                    best = Some((anchor_id, score));
                }
            }
        }
        best.map(|(anchor_id, _)| anchor_id)
    }
}

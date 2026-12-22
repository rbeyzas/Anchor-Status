//! The guard against stand-in contracts that answer whatever a test sets,
//! including states the real contracts would not reach. Every GuardError,
//! the order of the checks, and `pick`. tests/real_contracts.rs runs the
//! same paths against the real oracle and registry wasm.

use super::*;
use soroban_sdk::{
    contract, contractimpl, contracttype,
    testutils::Ledger,
    vec, BytesN, Env, String, Symbol,
};

pub(crate) const NOW: u64 = 1_000_000;
pub(crate) const DAY: u64 = 24 * 60 * 60;

#[contracttype]
enum MockKey {
    Status(Symbol),
    Window(Symbol),
    Verdict(Symbol),
    Card(Symbol),
}

/// Answers like AnchorRegistry, from what the test set.
#[contract]
pub(crate) struct MockRegistry;

#[contractimpl]
impl MockRegistry {
    pub fn set_status(env: Env, anchor_id: Symbol, status: Option<registry::AnchorStatus>) {
        let key = MockKey::Status(anchor_id);
        match status {
            Some(s) => env.storage().persistent().set(&key, &s),
            None => env.storage().persistent().remove(&key),
        }
    }

    pub fn set_maintenance(env: Env, anchor_id: Symbol, window: Option<registry::MaintenanceWindow>) {
        let key = MockKey::Window(anchor_id);
        match window {
            Some(w) => env.storage().persistent().set(&key, &w),
            None => env.storage().persistent().remove(&key),
        }
    }

    pub fn get_anchor_status(env: Env, anchor_id: Symbol) -> Result<registry::AnchorStatus, registry::Error> {
        env.storage()
            .persistent()
            .get(&MockKey::Status(anchor_id))
            .ok_or(registry::Error::AnchorNotFound)
    }

    pub fn get_maintenance(env: Env, anchor_id: Symbol) -> Option<registry::MaintenanceWindow> {
        env.storage().persistent().get(&MockKey::Window(anchor_id))
    }
}

/// A registry from before maintenance windows existed.
#[contract]
pub(crate) struct OldRegistry;

#[contractimpl]
impl OldRegistry {
    pub fn get_anchor_status(env: Env, _anchor_id: Symbol) -> registry::AnchorStatus {
        active(&env)
    }
}

/// Answers like PerformanceOracle, from what the test set.
#[contract]
pub(crate) struct MockOracle;

#[contractimpl]
impl MockOracle {
    pub fn set(env: Env, anchor_id: Symbol, verdict: oracle::Verdict, card: Option<oracle::ScoreCard>) {
        env.storage().persistent().set(&MockKey::Verdict(anchor_id.clone()), &verdict);
        let key = MockKey::Card(anchor_id);
        match card {
            Some(c) => env.storage().persistent().set(&key, &c),
            None => env.storage().persistent().remove(&key),
        }
    }

    pub fn get_verdict(env: Env, anchor_id: Symbol) -> oracle::Verdict {
        env.storage().persistent().get(&MockKey::Verdict(anchor_id)).unwrap_or(oracle::Verdict {
            score: 0,
            confidence: None,
            flags: 0,
            withheld: false,
            card_score: None,
        })
    }

    pub fn get_score_card(env: Env, anchor_id: Symbol) -> Option<oracle::ScoreCard> {
        env.storage().persistent().get(&MockKey::Card(anchor_id))
    }
}

pub(crate) fn active(env: &Env) -> registry::AnchorStatus {
    registry::AnchorStatus { state: registry::AnchorState::Active, reason: String::from_str(env, ""), since: 0 }
}

pub(crate) fn window(env: &Env, starts_at: u64, ends_at: u64, cancelled: bool) -> registry::MaintenanceWindow {
    registry::MaintenanceWindow {
        starts_at,
        ends_at,
        note_hash: BytesN::from_array(env, &[7; 32]),
        announced_at: 0,
        cancelled,
    }
}

pub(crate) fn card(env: &Env, score: u32, confidence: u32, flags: u32, window_end: u64) -> oracle::ScoreCard {
    oracle::ScoreCard {
        score,
        availability: 100,
        speed: 100,
        integrity: 100,
        market: None,
        confidence,
        flags,
        window_end,
        methodology_version: 1,
        inputs_hash: BytesN::from_array(env, &[1; 32]),
        published_at: window_end,
    }
}

pub(crate) struct Mocks<'a> {
    pub env: Env,
    pub guard: AnchorGuardClient<'a>,
    pub registry: MockRegistryClient<'a>,
    pub oracle: MockOracleClient<'a>,
}

pub(crate) fn mocks<'a>() -> Mocks<'a> {
    mocks_in(Env::default())
}

pub(crate) fn mocks_in<'a>(env: Env) -> Mocks<'a> {
    env.ledger().with_mut(|l| l.timestamp = NOW);
    let registry_id = env.register(MockRegistry, ());
    let oracle_id = env.register(MockOracle, ());
    let guard_id = env.register(AnchorGuard, (oracle_id.clone(), registry_id.clone()));
    Mocks {
        guard: AnchorGuardClient::new(&env, &guard_id),
        registry: MockRegistryClient::new(&env, &registry_id),
        oracle: MockOracleClient::new(&env, &oracle_id),
        env,
    }
}

impl Mocks<'_> {
    /// A registered, active anchor with a fresh card and no window.
    fn scored(&self, name: &str, score: u32, confidence: u32, flags: u32) -> Symbol {
        let id = Symbol::new(&self.env, name);
        self.registry.set_status(&id, &Some(active(&self.env)));
        self.set_card(&id, score, confidence, flags, NOW - 3_600);
        id
    }

    fn set_card(&self, id: &Symbol, score: u32, confidence: u32, flags: u32, window_end: u64) {
        let verdict = oracle::Verdict {
            score: if confidence < 40 { 0 } else { score },
            confidence: Some(confidence),
            flags,
            withheld: confidence < 40,
            card_score: Some(score),
        };
        self.oracle.set(id, &verdict, &Some(card(&self.env, score, confidence, flags, window_end)));
    }

    fn reason(&self, id: &Symbol, policy: &Policy) -> Option<GuardError> {
        match self.guard.try_check(id, policy) {
            Ok(Ok(())) => None,
            Err(Ok(reason)) => Some(reason),
            other => panic!("check did not answer: {other:?}"),
        }
    }

    fn default(&self, min_score: u32, min_confidence: u32) -> Policy {
        self.guard.default_policy(&min_score, &min_confidence)
    }
}

#[test]
fn the_constructor_keeps_the_two_addresses() {
    let m = mocks();
    assert_eq!(m.guard.get_oracle(), m.oracle.address);
    assert_eq!(m.guard.get_registry(), m.registry.address);
}

#[test]
fn the_gate_flags_are_the_capping_flags_of_the_methodology() {
    // docs/SCORING.md section 8: bits 0-4, 8 and 9 cap the score; 5-7 are
    // information; 16 (reporter disagreement) and 17 (disputed) come from
    // the oracle.
    let gates = [0, 1, 2, 3, 4, 8, 9].iter().fold(0u32, |mask, bit| mask | 1 << bit);
    assert_eq!(GATE_FLAGS, gates);
}

#[test]
fn a_sound_anchor_passes() {
    let m = mocks();
    let id = m.scored("good", 82, 90, 0);
    assert_eq!(m.reason(&id, &m.default(80, 60)), None);
    assert!(m.guard.is_safe(&id, &80, &60));
    assert!(m.guard.is_safe(&id, &82, &90), "a minimum is met by an equal value");
}

#[test]
fn an_unregistered_anchor_is_unknown() {
    let m = mocks();
    let id = Symbol::new(&m.env, "nobody");
    assert_eq!(m.reason(&id, &m.default(0, 0)), Some(GuardError::Unknown));
    assert!(!m.guard.is_safe(&id, &0, &0));
}

#[test]
fn an_anchor_without_a_quorum_card_is_unknown_whatever_its_score() {
    let m = mocks();
    let id = Symbol::new(&m.env, "reports");
    m.registry.set_status(&id, &Some(active(&m.env)));
    // Scored from single reports only: a number, but no card behind it.
    let verdict = oracle::Verdict { score: 95, confidence: None, flags: 0, withheld: false, card_score: None };
    m.oracle.set(&id, &verdict, &None);
    assert_eq!(m.reason(&id, &m.default(0, 0)), Some(GuardError::Unknown));
    assert!(!m.guard.is_safe(&id, &0, &0));
}

#[test]
fn a_card_older_than_the_policy_allows_is_unknown() {
    let m = mocks();
    let id = m.scored("old", 90, 90, 0);
    m.set_card(&id, 90, 90, 0, NOW - DAY);
    assert_eq!(m.reason(&id, &m.default(0, 0)), None, "exactly a day old still counts");
    m.set_card(&id, 90, 90, 0, NOW - DAY - 1);
    assert_eq!(m.reason(&id, &m.default(0, 0)), Some(GuardError::Unknown));
    // A policy can shorten the age, never lengthen it.
    for longer in [0, 7 * DAY] {
        let policy = Policy { max_card_age: longer, ..m.default(0, 0) };
        assert_eq!(m.reason(&id, &policy), Some(GuardError::Unknown), "max_card_age {longer}");
    }
    m.set_card(&id, 90, 90, 0, NOW - 3_600);
    let hour = Policy { max_card_age: 3_599, ..m.default(0, 0) };
    assert_eq!(m.reason(&id, &hour), Some(GuardError::Unknown));
    let enough = Policy { max_card_age: 3_600, ..m.default(0, 0) };
    assert_eq!(m.reason(&id, &enough), None);
}

#[test]
fn a_registry_that_cannot_tell_the_maintenance_window_fails_closed() {
    let env = Env::default();
    env.ledger().with_mut(|l| l.timestamp = NOW);
    let registry_id = env.register(OldRegistry, ());
    let oracle_id = env.register(MockOracle, ());
    let guard = AnchorGuardClient::new(&env, &env.register(AnchorGuard, (oracle_id.clone(), registry_id)));
    let id = Symbol::new(&env, "a");
    let verdict = oracle::Verdict { score: 90, confidence: Some(90), flags: 0, withheld: false, card_score: Some(90) };
    MockOracleClient::new(&env, &oracle_id).set(&id, &verdict, &Some(card(&env, 90, 90, 0, NOW)));
    assert_eq!(guard.try_check(&id, &guard.default_policy(&0, &0)), Err(Ok(GuardError::Unknown)));
}

#[test]
fn a_deactivated_anchor_is_inactive_even_without_a_card() {
    let m = mocks();
    let id = m.scored("gone", 90, 90, 0);
    let deactivated = registry::AnchorStatus {
        state: registry::AnchorState::Deactivated,
        reason: String::from_str(&m.env, "retired by its operator"),
        since: NOW,
    };
    m.registry.set_status(&id, &Some(deactivated.clone()));
    assert_eq!(m.reason(&id, &m.default(0, 0)), Some(GuardError::Inactive));
    let bare = Symbol::new(&m.env, "bare");
    m.registry.set_status(&bare, &Some(deactivated));
    assert_eq!(m.reason(&bare, &m.default(0, 0)), Some(GuardError::Inactive));
}

#[test]
fn a_window_in_force_is_maintenance_and_only_then() {
    let m = mocks();
    let id = m.scored("busy", 90, 90, 0);
    let policy = m.default(0, 0);
    let cases = [
        (window(&m.env, NOW, NOW + 3_600, false), Some(GuardError::Maintenance)), // starts now
        (window(&m.env, NOW - 60, NOW + 1, false), Some(GuardError::Maintenance)), // last second
        (window(&m.env, NOW - 3_600, NOW, false), None),                           // ended
        (window(&m.env, NOW + 1, NOW + 3_600, false), None),                       // not yet
        (window(&m.env, NOW - 60, NOW + 3_600, true), None),                       // cancelled
    ];
    for (w, expected) in cases {
        m.registry.set_maintenance(&id, &Some(w.clone()));
        assert_eq!(m.reason(&id, &policy), expected, "{w:?}");
    }
}

#[test]
fn the_margin_counts_a_window_about_to_start() {
    let m = mocks();
    let id = m.scored("soon", 90, 90, 0);
    m.registry.set_maintenance(&id, &Some(window(&m.env, NOW + 1_800, NOW + 7_200, false)));
    assert_eq!(m.reason(&id, &m.default(0, 0)), None);
    let hour = Policy { maintenance_margin: 3_600, ..m.default(0, 0) };
    assert_eq!(m.reason(&id, &hour), Some(GuardError::Maintenance));
    let short = Policy { maintenance_margin: 1_799, ..m.default(0, 0) };
    assert_eq!(m.reason(&id, &short), None);
}

#[test]
fn a_withheld_card_fails_even_with_no_minimums() {
    let m = mocks();
    let id = m.scored("thin", 75, 30, 0);
    assert_eq!(m.reason(&id, &m.default(0, 0)), Some(GuardError::Withheld));
    assert!(!m.guard.is_safe(&id, &0, &0));
    // An upheld dispute withholds a confident card too.
    let upheld = oracle::Verdict { score: 0, confidence: Some(90), flags: 1 << 17, withheld: true, card_score: Some(75) };
    m.oracle.set(&id, &upheld, &Some(card(&m.env, 75, 90, 0, NOW)));
    assert_eq!(m.reason(&id, &m.default(0, 0)), Some(GuardError::Withheld));
}

#[test]
fn every_gate_flag_blocks_and_no_other_flag_does_by_default() {
    let m = mocks();
    for bit in 0..32u32 {
        let id = m.scored("flagged", 60, 90, 1 << bit);
        let expected = if GATE_FLAGS & (1 << bit) != 0 { Some(GuardError::GateFlag) } else { None };
        assert_eq!(m.reason(&id, &m.default(0, 0)), expected, "bit {bit}");
    }
}

#[test]
fn a_policy_can_block_more_flags_but_never_fewer() {
    let m = mocks();
    let disputed = m.scored("disputed", 80, 90, 1 << 17);
    let frozen = m.scored("frozen", 70, 90, 1 << 8);
    let strict = Policy { blocked_flags: 1 << 16 | 1 << 17, ..m.default(0, 0) };
    assert_eq!(m.reason(&disputed, &strict), Some(GuardError::GateFlag));
    assert_eq!(m.reason(&disputed, &m.default(0, 0)), None);
    let none = Policy { blocked_flags: 0, ..m.default(0, 0) };
    assert_eq!(m.reason(&frozen, &none), Some(GuardError::GateFlag), "the gates always block");
}

#[test]
fn confidence_and_score_are_checked_last() {
    let m = mocks();
    let id = m.scored("middling", 70, 55, 0);
    assert_eq!(m.reason(&id, &m.default(0, 60)), Some(GuardError::BelowConfidence));
    assert_eq!(m.reason(&id, &m.default(71, 0)), Some(GuardError::BelowScore));
    assert_eq!(m.reason(&id, &m.default(71, 60)), Some(GuardError::BelowConfidence), "confidence first");
    assert_eq!(m.reason(&id, &m.default(70, 55)), None);
}

#[test]
fn the_reasons_come_in_the_documented_order() {
    // One anchor wrong in every way; each fix uncovers the next reason.
    let m = mocks();
    let id = Symbol::new(&m.env, "worst");
    let policy = m.default(90, 90);
    let deactivated = registry::AnchorStatus {
        state: registry::AnchorState::Deactivated,
        reason: String::from_str(&m.env, "x"),
        since: 0,
    };
    m.registry.set_maintenance(&id, &Some(window(&m.env, NOW, NOW + 60, false)));
    let thin = oracle::Verdict { score: 0, confidence: Some(30), flags: 1, withheld: true, card_score: Some(50) };
    m.oracle.set(&id, &thin, &Some(card(&m.env, 50, 30, 1, NOW - 2 * DAY)));
    // Not registered at all.
    assert_eq!(m.reason(&id, &policy), Some(GuardError::Unknown));
    m.registry.set_status(&id, &Some(deactivated));
    assert_eq!(m.reason(&id, &policy), Some(GuardError::Inactive));
    m.registry.set_status(&id, &Some(active(&m.env)));
    assert_eq!(m.reason(&id, &policy), Some(GuardError::Maintenance));
    m.registry.set_maintenance(&id, &None);
    assert_eq!(m.reason(&id, &policy), Some(GuardError::Unknown), "the card is two days old");
    m.oracle.set(&id, &thin, &Some(card(&m.env, 50, 30, 1, NOW)));
    assert_eq!(m.reason(&id, &policy), Some(GuardError::Withheld));
    let flagged = oracle::Verdict { score: 50, confidence: Some(80), flags: 1, withheld: false, card_score: Some(50) };
    m.oracle.set(&id, &flagged, &Some(card(&m.env, 50, 80, 1, NOW)));
    assert_eq!(m.reason(&id, &policy), Some(GuardError::GateFlag));
    let low = oracle::Verdict { flags: 0, ..flagged };
    m.oracle.set(&id, &low, &Some(card(&m.env, 50, 80, 0, NOW)));
    assert_eq!(m.reason(&id, &policy), Some(GuardError::BelowConfidence));
    let unsure = oracle::Verdict { confidence: Some(95), ..low };
    m.oracle.set(&id, &unsure, &Some(card(&m.env, 50, 95, 0, NOW)));
    assert_eq!(m.reason(&id, &policy), Some(GuardError::BelowScore));
    let fine = oracle::Verdict { score: 92, card_score: Some(92), ..unsure };
    m.oracle.set(&id, &fine, &Some(card(&m.env, 92, 95, 0, NOW)));
    assert_eq!(m.reason(&id, &policy), None);
}

#[test]
fn pick_takes_the_highest_safe_score_and_the_first_on_a_tie() {
    let m = mocks();
    let low = m.scored("low", 72, 90, 0);
    let high = m.scored("high", 88, 90, 0);
    let twin = m.scored("twin", 88, 90, 0);
    let gated = m.scored("gated", 99, 90, 1);
    let nobody = Symbol::new(&m.env, "nobody");
    let policy = m.default(70, 60);
    let all = vec![&m.env, nobody.clone(), low.clone(), gated.clone(), high.clone(), twin.clone()];
    assert_eq!(m.guard.pick(&all, &policy), Some(high.clone()));
    let swapped = vec![&m.env, twin.clone(), high.clone(), low.clone()];
    assert_eq!(m.guard.pick(&swapped, &policy), Some(twin));
    assert_eq!(m.guard.pick(&vec![&m.env, low.clone()], &m.default(80, 60)), None);
    assert_eq!(m.guard.pick(&vec![&m.env, gated, nobody], &policy), None);
    assert_eq!(m.guard.pick(&vec![&m.env], &policy), None);
}

#[test]
fn pick_takes_at_most_max_candidates() {
    let m = mocks();
    let id = m.scored("a", 80, 90, 0);
    let mut full = vec![&m.env];
    for _ in 0..MAX_CANDIDATES {
        full.push_back(id.clone());
    }
    assert_eq!(m.guard.pick(&full, &m.default(0, 0)), Some(id.clone()));
    full.push_back(id);
    assert_eq!(
        m.guard.try_pick(&full, &m.default(0, 0)),
        Err(Ok(soroban_sdk::Error::from_contract_error(GuardError::TooManyCandidates as u32)))
    );
}

#[test]
fn the_default_policy_is_what_is_safe_applies() {
    let m = mocks();
    assert_eq!(
        m.default(75, 60),
        Policy { min_score: 75, min_confidence: 60, blocked_flags: GATE_FLAGS, max_card_age: DAY, maintenance_margin: 0 }
    );
}

#[test]
fn a_check_needs_no_signature() {
    // Read-only: anyone may ask, no auth is requested.
    let m = mocks();
    let id = m.scored("open", 80, 90, 0);
    m.guard.check(&id, &m.default(0, 0));
    m.guard.pick(&vec![&m.env, id], &m.default(0, 0));
    assert!(m.env.auths().is_empty());
}

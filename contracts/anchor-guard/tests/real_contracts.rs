//! The guard against the real PerformanceOracle and AnchorRegistry, loaded
//! from their wasm with contractimport! (SOW D3): every reason the real
//! contracts can produce, reached the way it happens on chain.
//!
//! Until the December upgrade is executed, the wasm is this repository's
//! build (the code proposed for it); afterwards the live wasm from
//! contracts/fixtures takes its place. Build the registry and the oracle
//! first: `stellar contract build` in each.

use anchor_guard::{oracle, registry, AnchorGuard, AnchorGuardClient, GuardError, Policy, DEFAULT_MAX_CARD_AGE};
use ed25519_dalek::{Signer, SigningKey};
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    vec, Address, BytesN, Env, String, Symbol,
};

const NOW: u64 = 100 * 3_600;
const WINDOW: u64 = NOW - 3_600;

struct Real<'a> {
    env: Env,
    registry: registry::Client<'a>,
    oracle: oracle::Client<'a>,
    guard: AnchorGuardClient<'a>,
    reporter: Address,
}

fn setup<'a>() -> Real<'a> {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|l| l.timestamp = NOW);
    let admin = Address::generate(&env);
    let token = env.register_stellar_asset_contract_v2(admin.clone()).address();
    let registry_id = env.register(registry::WASM, ());
    let oracle_id = env.register(oracle::WASM, ());
    let registry = registry::Client::new(&env, &registry_id);
    let oracle = oracle::Client::new(&env, &oracle_id);
    registry.init(&admin, &oracle_id, &token);
    oracle.init(&admin, &registry_id);
    let reporter = Address::generate(&env);
    oracle.authorize_reporter(&reporter, &oracle::SourceType::RealMainnet);
    let guard = AnchorGuardClient::new(&env, &env.register(AnchorGuard, (oracle_id, registry_id)));
    Real { env, registry, oracle, guard, reporter }
}

impl Real<'_> {
    fn register(&self, name: &str) -> Symbol {
        let id = Symbol::new(&self.env, name);
        self.registry.register_anchor(
            &Address::generate(&self.env),
            &id,
            &String::from_str(&self.env, name),
            &String::from_str(&self.env, "anchor.example"),
            &registry::SourceType::RealMainnet,
        );
        id
    }

    fn card(&self, id: &Symbol, score: u32, confidence: u32, flags: u32, window_end: u64) {
        self.oracle.publish_score_card(
            &self.reporter,
            id,
            &oracle::ScoreCardInput {
                score,
                availability: score,
                speed: score,
                integrity: score,
                market: None,
                confidence,
                flags,
                window_end,
                methodology_version: 1,
                inputs_hash: BytesN::from_array(&self.env, &[score as u8; 32]),
            },
        );
    }

    fn scored(&self, name: &str, score: u32, confidence: u32, flags: u32) -> Symbol {
        let id = self.register(name);
        self.card(&id, score, confidence, flags, WINDOW);
        id
    }

    /// The anchor's SIGNING_KEY attested by the reporter, then its record
    /// claimed with a signature by that key, as on chain.
    fn claim(&self, id: &Symbol) -> Address {
        let key = SigningKey::from_bytes(&[9; 32]);
        self.oracle.attest_signing_key(&self.reporter, id, &BytesN::from_array(&self.env, &key.verifying_key().to_bytes()));
        let operator = Address::generate(&self.env);
        let message = self.registry.claim_message(id, &operator);
        let mut bytes = std::vec![0u8; message.len() as usize];
        message.copy_into_slice(&mut bytes);
        self.registry.claim_anchor(id, &operator, &BytesN::from_array(&self.env, &key.sign(&bytes).to_bytes()));
        operator
    }

    fn reason(&self, id: &Symbol, policy: &Policy) -> Option<GuardError> {
        match self.guard.try_check(id, policy) {
            Ok(Ok(())) => None,
            Err(Ok(reason)) => Some(reason),
            other => panic!("check did not answer: {other:?}"),
        }
    }

    fn policy(&self, min_score: u32, min_confidence: u32) -> Policy {
        self.guard.default_policy(&min_score, &min_confidence)
    }
}

#[test]
fn a_scored_anchor_passes() {
    let r = setup();
    let id = r.scored("good", 84, 90, 0);
    assert_eq!(r.reason(&id, &r.policy(80, 60)), None);
    assert!(r.guard.is_safe(&id, &80, &60));
    assert!(!r.guard.is_safe(&id, &85, &60));
}

#[test]
fn unknown_unregistered_unscored_or_out_of_date() {
    let r = setup();
    assert_eq!(r.reason(&Symbol::new(&r.env, "nobody"), &r.policy(0, 0)), Some(GuardError::Unknown));
    let bare = r.register("bare");
    assert_eq!(r.reason(&bare, &r.policy(0, 0)), Some(GuardError::Unknown), "registered, never scored");
    let id = r.scored("quiet", 84, 90, 0);
    r.env.ledger().with_mut(|l| l.timestamp = WINDOW + DEFAULT_MAX_CARD_AGE + 1);
    assert_eq!(r.reason(&id, &r.policy(0, 0)), Some(GuardError::Unknown), "no card for over a day");
    // A new round brings it back.
    r.card(&id, 84, 90, 0, WINDOW + DEFAULT_MAX_CARD_AGE);
    assert_eq!(r.reason(&id, &r.policy(0, 0)), None);
}

#[test]
fn inactive_once_the_admin_deactivates_it() {
    let r = setup();
    let id = r.scored("listed", 84, 90, 0);
    r.registry.deactivate_anchor(&id, &String::from_str(&r.env, "not listed on anchors.stellar.org"));
    assert_eq!(r.reason(&id, &r.policy(0, 0)), Some(GuardError::Inactive));
    r.registry.reactivate_anchor(&id);
    assert_eq!(r.reason(&id, &r.policy(0, 0)), None);
}

#[test]
fn maintenance_while_the_operators_window_runs_and_inactive_once_retired() {
    let r = setup();
    let id = r.scored("ref1", 84, 90, 0);
    r.claim(&id);
    let note = BytesN::from_array(&r.env, &[4; 32]);
    r.registry.announce_maintenance(&id, &(NOW + 1_800), &(NOW + 5_400), &note);
    assert_eq!(r.reason(&id, &r.policy(0, 0)), None, "announced, not started");
    let margin = Policy { maintenance_margin: 3_600, ..r.policy(0, 0) };
    assert_eq!(r.reason(&id, &margin), Some(GuardError::Maintenance), "starts within the margin");
    r.env.ledger().with_mut(|l| l.timestamp = NOW + 1_800);
    assert_eq!(r.reason(&id, &r.policy(0, 0)), Some(GuardError::Maintenance));
    assert!(!r.guard.is_safe(&id, &0, &0));
    r.registry.cancel_maintenance(&id);
    assert_eq!(r.reason(&id, &r.policy(0, 0)), None, "cancelled");
    r.registry.retire_anchor(&id, &note);
    assert_eq!(r.reason(&id, &r.policy(0, 0)), Some(GuardError::Inactive));
}

#[test]
fn withheld_when_the_card_is_not_confident_enough_to_show() {
    let r = setup();
    let id = r.scored("thin", 78, 30, 0);
    assert_eq!(r.oracle.get_verdict(&id).score, 0, "the oracle withholds it");
    assert_eq!(r.reason(&id, &r.policy(0, 0)), Some(GuardError::Withheld));
}

#[test]
fn a_gate_flag_blocks_an_otherwise_fine_card() {
    let r = setup();
    let outage = r.scored("outage", 50, 90, 1); // OUTAGE caps at 50
    let frozen = r.scored("frozen", 70, 90, 1 << 8); // FROZEN_SUPPLY caps at 70
    assert_eq!(r.reason(&outage, &r.policy(0, 0)), Some(GuardError::GateFlag));
    assert_eq!(r.reason(&frozen, &r.policy(0, 0)), Some(GuardError::GateFlag));
    let silent = r.scored("silent", 90, 90, 1 << 5); // SILENT is information
    assert_eq!(r.reason(&silent, &r.policy(0, 0)), None);
}

#[test]
fn below_the_policys_confidence_or_score() {
    let r = setup();
    let id = r.scored("middling", 72, 55, 0);
    assert_eq!(r.reason(&id, &r.policy(0, 60)), Some(GuardError::BelowConfidence));
    assert_eq!(r.reason(&id, &r.policy(80, 0)), Some(GuardError::BelowScore));
}

#[test]
fn pick_chooses_among_real_anchors() {
    let r = setup();
    let ok = r.scored("ok", 76, 90, 0);
    let best = r.scored("best", 91, 90, 0);
    let gated = r.scored("gated", 95, 90, 1 << 2);
    let gone = r.scored("gone", 99, 90, 0);
    r.registry.deactivate_anchor(&gone, &String::from_str(&r.env, "x"));
    let unknown = Symbol::new(&r.env, "unknown");
    let candidates = vec![&r.env, unknown, gone, gated, ok.clone(), best.clone()];
    assert_eq!(r.guard.pick(&candidates, &r.policy(70, 60)), Some(best));
    assert_eq!(r.guard.pick(&candidates, &r.policy(92, 60)), None);
    assert!(r.guard.is_safe(&ok, &70, &60));
}

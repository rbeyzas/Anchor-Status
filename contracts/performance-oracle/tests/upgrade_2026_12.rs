//! Upgrade rehearsal from the code testnet runs since the first sprint
//! (contracts/fixtures/performance_oracle_2026_12.wasm and
//! anchor_registry_2026_12.wasm) to this code, in the order the live
//! upgrade takes: both proposed, then the registry executed, a round still
//! closing on the old oracle in between, then the oracle executed.
//!
//! Checks that everything the old oracle stored reads back the same (cards,
//! quorum records, a decided dispute, report-driven health), that rounds
//! left half-done by the old code finish on either side of the oracle's
//! upgrade, and that the new D2
//! functions (applications, late cards, reporter stats, archive roots) and
//! the operator's retirement work on the old records.
//!
//! Needs both crates built as wasm first:
//!   (cd ../anchor-registry && stellar contract build) && stellar contract build && cargo test

use anchor_registry::{AnchorRegistryClient, AnchorState, SourceType};
use ed25519_dalek::{Signer, SigningKey};
use performance_oracle::{DisputeConfig, DisputeStatus, Error, PerformanceOracleClient, QuorumConfig, ReporterStats, ScoreCardInput};
use soroban_sdk::{testutils::{Address as _, Ledger}, Address, Bytes, BytesN, Env, String, Symbol};

mod old_registry {
    soroban_sdk::contractimport!(file = "../fixtures/anchor_registry_2026_12.wasm");
}
/// The old oracle's spec lists `Error` twice (its own and the registry's),
/// which `contractimport!` refuses, so it is loaded as bytes and driven with
/// this crate's client: every function the test calls on it has the same
/// signature in both versions.
const OLD_ORACLE: &[u8] = include_bytes!("../../fixtures/performance_oracle_2026_12.wasm");

const DELAY: u64 = 24 * 60 * 60;
const HOUR: u64 = 3_600;
/// A round boundary (a multiple of an hour).
const NOW: u64 = 1_800_000_000;

fn wasm(env: &Env, path: &str) -> BytesN<32> {
    let bytes = std::fs::read(path).unwrap_or_else(|_| panic!("{path} is missing: run `stellar contract build` in its crate first"));
    env.deployer().upload_contract_wasm(Bytes::from_slice(env, &bytes))
}

fn at(env: &Env, timestamp: u64) {
    env.ledger().with_mut(|l| l.timestamp = timestamp);
}

fn card(env: &Env, score: u32, window_end: u64) -> ScoreCardInput {
    ScoreCardInput {
        score,
        availability: 100,
        speed: 90,
        integrity: 83,
        market: None,
        confidence: 100,
        flags: 0,
        window_end,
        methodology_version: 2,
        inputs_hash: BytesN::from_array(env, &[score as u8; 32]),
    }
}

#[test]
fn upgrades_the_december_oracle_after_the_registry() {
    let env = Env::default();
    env.mock_all_auths();
    env.cost_estimate().budget().reset_unlimited();
    at(&env, NOW);
    let admin = Address::generate(&env);
    let token = env.register_stellar_asset_contract_v2(admin.clone()).address();

    // The two contracts as they run on testnet today.
    let oracle_id = env.register(OLD_ORACLE, ());
    let registry_id = env.register(old_registry::WASM, ());
    let old_reg = old_registry::Client::new(&env, &registry_id);
    let old_ora = PerformanceOracleClient::new(&env, &oracle_id);
    old_reg.init(&admin, &oracle_id, &token);
    old_ora.init(&admin, &registry_id);
    old_reg.set_upgrade_delay(&DELAY);
    old_ora.set_upgrade_delay(&DELAY);
    let quorum = QuorumConfig { threshold: 2, max_spread: 15, round_seconds: HOUR };
    old_ora.set_quorum_config(&quorum);
    let (a, b) = (Address::generate(&env), Address::generate(&env));
    for r in [&a, &b] {
        old_ora.authorize_reporter(r, &SourceType::RealMainnet);
    }

    // `live`: a final card from both reporters, its SIGNING_KEY attested by
    // both, claimed by its operator, a dispute on it rejected. `half` and
    // `slow`: rounds with one card of two, finished on the old and on the
    // new oracle. `rep`: health from plain reports only.
    let [live, half, slow, rep] = ["live", "half", "slow", "rep"].map(|name| {
        let anchor_id = Symbol::new(&env, name);
        old_reg.register_anchor(
            &Address::generate(&env),
            &anchor_id,
            &String::from_str(&env, name),
            &String::from_str(&env, "anchor.example.com"),
            &old_registry::SourceType::RealMainnet,
        );
        anchor_id
    });
    let w1 = NOW;
    old_ora.publish_score_card(&a, &live, &card(&env, 90, w1));
    old_ora.publish_score_card(&b, &live, &card(&env, 94, w1));
    old_ora.publish_score_card(&a, &half, &card(&env, 70, w1));
    old_ora.publish_score_card(&a, &slow, &card(&env, 80, w1));
    for (i, ok) in [true, false, false, true].into_iter().enumerate() {
        old_ora.submit_report(&a, &rep, &ok, &(3 + i as u64), &(NOW - 400 + 100 * i as u64), &SourceType::RealMainnet);
    }
    let key = SigningKey::from_bytes(&[7; 32]);
    let signing_key = BytesN::from_array(&env, &key.verifying_key().to_bytes());
    old_ora.attest_signing_key(&a, &live, &signing_key);
    old_ora.attest_signing_key(&b, &live, &signing_key);
    let operator = Address::generate(&env);
    let message = old_reg.claim_message(&live, &operator);
    let mut raw = vec![0u8; message.len() as usize];
    message.copy_into_slice(&mut raw);
    old_reg.claim_anchor(&live, &operator, &BytesN::from_array(&env, &key.sign(&raw).to_bytes()));
    old_ora.set_dispute_config(&DisputeConfig { min_stake: 0, cooldown_seconds: HOUR });
    old_ora.open_dispute(&operator, &live, &w1, &3, &BytesN::from_array(&env, &[4; 32]));
    old_ora.vote_dispute(&a, &live, &false);
    assert_eq!(old_ora.vote_dispute(&b, &live, &false), DisputeStatus::Rejected);
    let dispute_before = old_ora.get_dispute(&live).unwrap();
    let health_before = old_ora.get_health(&rep);
    let card_before = old_ora.get_score_card(&live).unwrap();
    let quorum_before = old_ora.get_quorum_info(&live).unwrap();
    let verdict_before = old_ora.get_verdict(&live);
    assert_eq!(card_before.score, 90, "the lower median of two");

    // It really is the old code: no applications, and a third card for a
    // finished round is refused.
    let early = Address::generate(&env);
    assert!(old_ora.try_apply_reporter(&early, &SourceType::RealMainnet, &BytesN::from_array(&env, &[1; 32])).is_err());
    old_ora.authorize_reporter(&early, &SourceType::RealMainnet);
    assert_eq!(old_ora.try_publish_score_card(&early, &live, &card(&env, 60, w1)), Err(Ok(Error::StaleScoreCard)));
    old_ora.revoke_reporter(&early);

    // Both proposed; nothing runs before the delay.
    old_reg.propose_upgrade(&wasm(&env, concat!(env!("CARGO_MANIFEST_DIR"), "/../anchor-registry/target/wasm32v1-none/release/anchor_registry.wasm")));
    old_ora.propose_upgrade(&wasm(&env, concat!(env!("CARGO_MANIFEST_DIR"), "/target/wasm32v1-none/release/performance_oracle.wasm")));
    assert!(old_ora.try_execute_upgrade().is_err(), "not before the delay");

    // The registry first. The old oracle keeps working against it: `half`
    // closes with the second card in between the two executions.
    at(&env, NOW + DELAY);
    old_reg.execute_upgrade();
    old_ora.publish_score_card(&b, &half, &card(&env, 74, w1));
    assert_eq!(AnchorRegistryClient::new(&env, &registry_id).get_anchor_info(&half).score, 70);
    old_ora.execute_upgrade();
    let oracle = PerformanceOracleClient::new(&env, &oracle_id);
    let registry = AnchorRegistryClient::new(&env, &registry_id);

    // Nothing stored before was lost or reads differently.
    let after = oracle.get_score_card(&live).unwrap();
    assert_eq!(
        (after.score, after.window_end, after.inputs_hash.clone(), after.published_at),
        (card_before.score, card_before.window_end, card_before.inputs_hash.clone(), card_before.published_at)
    );
    let q = oracle.get_quorum_info(&live).unwrap();
    assert_eq!((q.reporters, q.scores, q.spread), (quorum_before.reporters, quorum_before.scores, quorum_before.spread));
    let v = oracle.get_verdict(&live);
    assert_eq!((v.score, v.withheld, v.card_score), (verdict_before.score, verdict_before.withheld, verdict_before.card_score));
    assert_eq!(oracle.get_quorum_config(), QuorumConfig { threshold: 2, max_spread: 15, round_seconds: HOUR });
    assert_eq!(oracle.get_reporters(&SourceType::RealMainnet), soroban_sdk::vec![&env, a.clone(), b.clone()]);
    assert_eq!(oracle.get_score_card(&half).unwrap().score, 70);
    assert_eq!(oracle.get_upgrade_delay(), DELAY);
    assert_eq!(oracle.get_pending_upgrade(), None);
    assert_eq!(oracle.get_admin(), admin);
    assert_eq!(registry.get_signing_key(&live), Some(signing_key));
    assert_eq!(registry.get_claim(&live).unwrap().operator, operator);
    assert_eq!(oracle.get_dispute(&live).unwrap(), dispute_before);
    assert_eq!(oracle.get_health(&rep), health_before);
    assert_eq!(oracle.get_dispute_config(), DisputeConfig { min_stake: 0, cooldown_seconds: HOUR });

    // Statistics start at the upgrade; nothing earlier is counted twice.
    assert_eq!(oracle.get_reporter_stats(&a), ReporterStats { rounds_joined: 0, outliers: 0 });

    // The external reporter applies and is approved.
    let c = Address::generate(&env);
    let metadata = BytesN::from_array(&env, &[3; 32]);
    oracle.apply_reporter(&c, &SourceType::RealMainnet, &metadata);
    assert_eq!(oracle.get_applications().get(0).unwrap().reporter, c);
    oracle.authorize_reporter(&c, &SourceType::RealMainnet);
    assert_eq!(oracle.get_applications().len(), 0, "approval settles the application");

    // A round finished by the old code keeps no cards, so it takes no late card.
    assert_eq!(oracle.try_publish_score_card(&c, &live, &card(&env, 60, w1)), Err(Ok(Error::StaleScoreCard)));
    assert_eq!(oracle.try_publish_score_card(&c, &half, &card(&env, 60, w1)), Err(Ok(Error::StaleScoreCard)));

    // A round the old code left half-done, finished by the new code (the
    // case on the day of the upgrade): it counts once per reporter, and a
    // late card then joins it.
    oracle.publish_score_card(&b, &slow, &card(&env, 84, w1));
    assert_eq!(oracle.get_score_card(&slow).unwrap().score, 80);
    oracle.publish_score_card(&c, &slow, &card(&env, 82, w1));
    assert_eq!(oracle.get_score_card(&slow).unwrap().score, 82, "the middle of three");
    assert_eq!(registry.get_anchor_info(&slow).score, 82);
    for r in [&a, &b, &c] {
        assert_eq!(oracle.get_reporter_stats(r), ReporterStats { rounds_joined: 1, outliers: 0 });
    }

    // A new round: final with two cards, then re-medianed by the third.
    let w2 = NOW + DELAY + HOUR;
    at(&env, w2 + 60);
    oracle.publish_score_card(&a, &live, &card(&env, 91, w2));
    oracle.publish_score_card(&b, &live, &card(&env, 95, w2));
    assert_eq!(oracle.get_score_card(&live).unwrap().score, 91);
    oracle.publish_score_card(&c, &live, &card(&env, 93, w2));
    assert_eq!(oracle.get_score_card(&live).unwrap().score, 93, "the middle of three");
    assert_eq!(oracle.get_quorum_info(&live).unwrap().reporters.len(), 3);
    assert_eq!(registry.get_anchor_info(&live).score, 93);
    for r in [&a, &b, &c] {
        assert_eq!(oracle.get_reporter_stats(r), ReporterStats { rounds_joined: 2, outliers: 0 });
    }

    // Archive roots, from an old reporter and the new one; a stranger cannot.
    let yesterday = ((w2 / DELAY) - 1) as u32;
    let root = BytesN::from_array(&env, &[5; 32]);
    oracle.commit_archive_root(&a, &yesterday, &root);
    oracle.commit_archive_root(&c, &yesterday, &root);
    assert_eq!(oracle.get_archive_root(&a, &yesterday).unwrap().root, root);
    assert_eq!(oracle.try_commit_archive_root(&Address::generate(&env), &yesterday, &root), Err(Ok(Error::NotAuthorizedReporter)));

    // The operator claimed before the upgrade announces maintenance and
    // retires the anchor; the oracle then takes no new card for it.
    let note = BytesN::from_array(&env, &[9; 32]);
    registry.announce_maintenance(&live, &(w2 + 600), &(w2 + 2 * HOUR), &note);
    assert!(registry.get_maintenance(&live).is_some());
    registry.retire_anchor(&live, &note);
    assert_eq!(registry.get_anchor_status(&live).state, AnchorState::Deactivated);
    at(&env, w2 + HOUR + 60);
    assert_eq!(oracle.try_publish_score_card(&a, &live, &card(&env, 91, w2 + HOUR)), Err(Ok(Error::AnchorDeactivated)));
}

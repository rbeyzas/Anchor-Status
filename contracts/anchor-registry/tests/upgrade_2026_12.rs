//! Upgrade rehearsal from the code testnet runs since the first sprint
//! (contracts/fixtures/anchor_registry_2026_12.wasm, paged index and time
//! lock) to this crate's code: everything stored before the upgrade reads
//! back, and the operator of an anchor claimed before it can announce
//! maintenance and retire the anchor after.
//!
//! Needs this crate built as wasm first:
//!   stellar contract build && cargo test

use anchor_registry::{AnchorRegistryClient, AnchorState, Error};
use ed25519_dalek::{Signer, SigningKey};
use soroban_sdk::{testutils::{Address as _, Ledger}, Address, Bytes, BytesN, Env, String, Symbol};

mod live {
    soroban_sdk::contractimport!(file = "../fixtures/anchor_registry_2026_12.wasm");
}

const DELAY: u64 = 24 * 60 * 60;
const NOW: u64 = 1_800_000_000;

fn new_wasm(env: &Env) -> Bytes {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/target/wasm32v1-none/release/anchor_registry.wasm");
    let bytes = std::fs::read(path).unwrap_or_else(|_| panic!("{path} is missing: run `stellar contract build` first"));
    Bytes::from_slice(env, &bytes)
}

#[test]
fn upgrades_the_december_registry_through_the_time_lock() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|l| l.timestamp = NOW);
    let admin = Address::generate(&env);
    let token = env.register_stellar_asset_contract_v2(admin.clone()).address();
    let id = env.register(live::WASM, ());
    let old = live::Client::new(&env, &id);
    old.init(&admin, &Address::generate(&env), &token);
    old.set_upgrade_delay(&DELAY);

    // One anchor claimed, one deactivated, one plain.
    let [claimed, closed, plain] = ["claimed", "closed", "plain"].map(|name| {
        let anchor_id = Symbol::new(&env, name);
        old.register_anchor(
            &Address::generate(&env),
            &anchor_id,
            &String::from_str(&env, name),
            &String::from_str(&env, "anchor.example.com"),
            &live::SourceType::RealMainnet,
        );
        anchor_id
    });
    let key = SigningKey::from_bytes(&[7; 32]);
    let signing_key = BytesN::from_array(&env, &key.verifying_key().to_bytes());
    old.set_signing_key(&claimed, &signing_key);
    let operator = Address::generate(&env);
    let message = old.claim_message(&claimed, &operator);
    let mut raw = vec![0u8; message.len() as usize];
    message.copy_into_slice(&mut raw);
    old.claim_anchor(&claimed, &operator, &BytesN::from_array(&env, &key.sign(&raw).to_bytes()));
    old.update_score(&claimed, &91);
    old.deactivate_anchor(&closed, &String::from_str(&env, "closed"));

    let hash = env.deployer().upload_contract_wasm(new_wasm(&env));
    old.propose_upgrade(&hash);
    assert!(old.try_execute_upgrade().is_err(), "not before the delay");
    env.ledger().with_mut(|l| l.timestamp = NOW + DELAY);
    old.execute_upgrade();
    let registry = AnchorRegistryClient::new(&env, &id);

    // Nothing stored before was lost or reads differently.
    assert_eq!(registry.list_anchors(), soroban_sdk::vec![&env, claimed.clone(), closed.clone(), plain.clone()]);
    let info = registry.get_anchor_info(&claimed);
    assert_eq!((info.score, info.operator), (91, operator.clone()));
    let claim = registry.get_claim(&claimed).unwrap();
    assert_eq!((claim.operator, claim.signing_key), (operator, signing_key.clone()));
    assert_eq!(registry.get_signing_key(&claimed), Some(signing_key));
    assert_eq!(registry.get_anchor_status(&closed).state, AnchorState::Deactivated);
    assert_eq!(registry.get_anchor_status(&closed).reason, String::from_str(&env, "closed"));
    assert_eq!(registry.get_upgrade_delay(), DELAY);
    assert_eq!(registry.get_pending_upgrade(), None);
    assert_eq!(registry.get_admin(), admin);

    // The new functions work on the old records.
    let note = BytesN::from_array(&env, &[9; 32]);
    let (starts_at, ends_at) = (NOW + DELAY + 60, NOW + DELAY + 3_600);
    for anchor_id in [&claimed, &closed, &plain] {
        assert_eq!(registry.get_maintenance(anchor_id), None, "no window before the first announcement");
    }
    registry.announce_maintenance(&claimed, &starts_at, &ends_at, &note);
    assert_eq!(registry.get_maintenance(&claimed).unwrap().ends_at, ends_at);
    registry.retire_anchor(&claimed, &note);
    assert_eq!(registry.get_anchor_status(&claimed).state, AnchorState::Deactivated);
    assert_eq!(registry.try_retire_anchor(&plain, &note), Err(Ok(Error::NotClaimed)));
    assert_eq!(registry.try_announce_maintenance(&plain, &starts_at, &ends_at, &note), Err(Ok(Error::NotClaimed)));
}

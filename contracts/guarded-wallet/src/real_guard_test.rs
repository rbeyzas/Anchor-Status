//! The demo's two transactions, with every contract as wasm: the wallet,
//! the real AnchorGuard, PerformanceOracle and AnchorRegistry. The owner's
//! passkey signs a real authorization entry; a withdrawal to a safe anchor
//! pays, one to a flagged anchor fails with the guard's reason. Also what a
//! guarded withdrawal costs.
//!
//! Needs all four built as wasm: registry, oracle, guard, then this crate.

extern crate std;

use crate::test::{authorize, policy, Passkey};
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token::{StellarAssetClient, TokenClient},
    Address, BytesN, Env, IntoVal, MuxedAddress, String, Symbol,
};

mod registry {
    soroban_sdk::contractimport!(file = "../anchor-registry/target/wasm32v1-none/release/anchor_registry.wasm");
}
mod oracle {
    soroban_sdk::contractimport!(file = "../performance-oracle/target/wasm32v1-none/release/performance_oracle.wasm");
}
mod built {
    // __check_auth takes the host's auth contexts.
    use soroban_sdk::auth::Context;
    soroban_sdk::contractimport!(file = "target/wasm32v1-none/release/guarded_wallet.wasm");
}

const NOW: u64 = 100 * 3_600;

#[test]
fn a_safe_anchor_is_paid_and_a_flagged_one_refused_with_its_reason() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|l| l.timestamp = NOW);
    let admin = Address::generate(&env);
    let issuer = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(issuer);
    let registry_id = env.register(registry::WASM, ());
    let oracle_id = env.register(oracle::WASM, ());
    let registry = registry::Client::new(&env, &registry_id);
    let oracle = oracle::Client::new(&env, &oracle_id);
    registry.init(&admin, &oracle_id, &sac.address());
    oracle.init(&admin, &registry_id);
    let reporter = Address::generate(&env);
    oracle.authorize_reporter(&reporter, &oracle::SourceType::RealMainnet);
    let guard = env.register(crate::guard::WASM, (oracle_id.clone(), registry_id.clone()));

    let anchor = |name: &str, score: u32, flags: u32| {
        let id = Symbol::new(&env, name);
        registry.register_anchor(
            &Address::generate(&env),
            &id,
            &String::from_str(&env, name),
            &String::from_str(&env, "anchor.example"),
            &registry::SourceType::RealMainnet,
        );
        oracle.publish_score_card(
            &reporter,
            &id,
            &oracle::ScoreCardInput {
                score,
                availability: score,
                speed: score,
                integrity: score,
                market: None,
                confidence: 90,
                flags,
                window_end: NOW - 3_600,
                methodology_version: 1,
                inputs_hash: BytesN::from_array(&env, &[score as u8; 32]),
            },
        );
        id
    };
    let safe = anchor("ref1", 84, 0);
    let flagged = anchor("ref2", 60, 1); // OUTAGE

    let owner = Passkey::new(11);
    let wallet_id = env.register(built::WASM, (owner.public(&env), guard, policy()));
    let wallet = built::Client::new(&env, &wallet_id);
    StellarAssetClient::new(&env, &sac.address()).mint(&wallet_id, &1_000);
    let (safe_desk, flagged_desk) = (Address::generate(&env), Address::generate(&env));
    wallet.set_destination(&safe, &safe_desk);
    wallet.set_destination(&flagged, &flagged_desk);
    env.set_auths(&[]);
    let token = TokenClient::new(&env, &sac.address());

    let sign_withdraw = |nonce: i64, anchor_id: &Symbol, amount: i128| {
        let args = std::vec![sac.address().into_val(&env), anchor_id.into_val(&env), amount.into_val(&env)];
        authorize(&env, &wallet_id, nonce, &wallet_id, "withdraw", args, |p| owner.assert(&env, p, 0x05));
    };

    sign_withdraw(1, &safe, 300);
    wallet.withdraw(&sac.address(), &safe, &300);
    let budget = env.cost_estimate().budget();
    let (cpu, memory) = (budget.cpu_instruction_cost(), budget.memory_bytes_cost());
    let resources = env.cost_estimate().resources();
    std::println!("guarded withdrawal: {cpu} CPU instructions, {memory} bytes of memory, {resources:?}");
    assert_eq!(token.balance(&safe_desk), 300);
    // The test host's per-transaction memory limit is 40 MiB.
    assert!(memory < 40 * 1024 * 1024 / 2, "{memory} bytes");

    sign_withdraw(2, &flagged, 300);
    assert_eq!(wallet.try_withdraw(&sac.address(), &flagged, &300), Err(Ok(built::WalletError::GateFlag)));
    assert_eq!(token.balance(&flagged_desk), 0);
    assert_eq!(token.balance(&wallet_id), 700);

    // A transfer the owner signs directly is checked in __check_auth.
    let sign_transfer = |nonce: i64, to: &Address, amount: i128| {
        let args = std::vec![wallet_id.into_val(&env), to.into_val(&env), amount.into_val(&env)];
        authorize(&env, &wallet_id, nonce, &sac.address(), "transfer", args, |p| owner.assert(&env, p, 0x05));
    };
    sign_transfer(3, &flagged_desk, 50);
    assert!(token.try_transfer(&wallet_id, &MuxedAddress::from(flagged_desk.clone()), &50).is_err());
    assert_eq!(token.balance(&flagged_desk), 0);
    sign_transfer(4, &safe_desk, 50);
    token.transfer(&wallet_id, &MuxedAddress::from(safe_desk.clone()), &50);
    assert_eq!(token.balance(&safe_desk), 350);
}

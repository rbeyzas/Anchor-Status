//! The guard's own wasm: the guarded wallet imports it with
//! contractimport!, so its spec must hold only its own types (the oracle's
//! did not, once). Also what `pick` costs with all three contracts as wasm.
//!
//! Needs this crate built as wasm first: stellar contract build && cargo test

use anchor_guard::{oracle, registry, MAX_CANDIDATES};
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    Address, BytesN, Env, String, Symbol, Vec,
};

mod built {
    soroban_sdk::contractimport!(file = "target/wasm32v1-none/release/anchor_guard.wasm");
}

const NOW: u64 = 100 * 3_600;

#[test]
fn the_built_guard_imports_and_answers() {
    let env = Env::default();
    let id = env.register(built::WASM, (Address::generate(&env), Address::generate(&env)));
    let guard = built::Client::new(&env, &id);
    let policy = guard.default_policy(&70, &60);
    assert_eq!(policy.blocked_flags, anchor_guard::GATE_FLAGS);
    assert_eq!(built::GuardError::Unknown as u32, anchor_guard::GuardError::Unknown as u32);
}

#[test]
fn pick_over_the_most_candidates_fits_a_transaction() {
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
    let guard = built::Client::new(&env, &env.register(built::WASM, (oracle_id, registry_id)));

    let mut candidates = Vec::new(&env);
    for i in 0..MAX_CANDIDATES {
        let id = Symbol::new(&env, &format!("anchor_{i}"));
        registry.register_anchor(
            &Address::generate(&env),
            &id,
            &String::from_str(&env, "a"),
            &String::from_str(&env, "a.example"),
            &registry::SourceType::RealMainnet,
        );
        oracle.publish_score_card(
            &reporter,
            &id,
            &oracle::ScoreCardInput {
                score: 60 + i,
                availability: 90,
                speed: 90,
                integrity: 90,
                market: None,
                confidence: 90,
                flags: 0,
                window_end: NOW - 3_600,
                methodology_version: 1,
                inputs_hash: BytesN::from_array(&env, &[i as u8; 32]),
            },
        );
        candidates.push_back(id);
    }

    // Every candidate passes, so every read is made: the worst case. The
    // test host stops an invocation over the network's per-transaction
    // limits, so reaching the asserts means it fits.
    let best = guard.pick(&candidates, &guard.default_policy(&0, &0));
    assert_eq!(best, Some(Symbol::new(&env, &format!("anchor_{}", MAX_CANDIDATES - 1))));
    let budget = env.cost_estimate().budget();
    let (cpu, memory) = (budget.cpu_instruction_cost(), budget.memory_bytes_cost());
    let resources = env.cost_estimate().resources();
    std::println!("pick over {MAX_CANDIDATES} anchors: {cpu} CPU instructions, {memory} bytes of memory, {resources:?}");
    // The test host's per-transaction memory limit is 40 MiB (its own
    // message when 10 candidates went over: 51,589,520 > 41,943,040).
    assert!(memory < 40 * 1024 * 1024 * 3 / 4, "{memory} bytes: too close to the limit");
    assert_eq!(resources.write_entries, 0, "pick only reads");
}

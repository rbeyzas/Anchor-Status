//! The wasm this crate builds must be importable with `contractimport!`:
//! AnchorGuard's tests import the deployed oracle that way (SOW D3). The
//! December wasm was not (its spec listed `Error` and `DataKey` twice, the
//! registry's leaking in), so a spec that breaks the import again fails to
//! compile here, before it is proposed as an upgrade.
//!
//! Needs this crate built as wasm first: stellar contract build && cargo test

use soroban_sdk::{testutils::Address as _, Address, Env};

mod built {
    soroban_sdk::contractimport!(file = "target/wasm32v1-none/release/performance_oracle.wasm");
}

#[test]
fn the_built_oracle_imports_and_answers() {
    let env = Env::default();
    env.mock_all_auths();
    let id = env.register(built::WASM, ());
    let oracle = built::Client::new(&env, &id);
    oracle.init(&Address::generate(&env), &Address::generate(&env));
    assert_eq!(oracle.get_quorum_config().threshold, 1);
    assert_eq!(oracle.try_commit_archive_root(&Address::generate(&env), &1, &soroban_sdk::BytesN::from_array(&env, &[0; 32])), Err(Ok(built::Error::NotAuthorizedReporter)));
}

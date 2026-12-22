//! Authorization entries signed by the demo page's own code
//! (demo/passkey-wallet/passkey.js, with a software P-256 key), run through
//! the real `__check_auth`: the page and the contract agree on the payload,
//! the signature's encoding and the WebAuthn fields. Regenerate with
//! `npm run fixture` in demo/passkey-wallet.

extern crate std;

use super::test::{policy, MockGuard, MockGuardClient};
use super::*;
use soroban_sdk::{
    testutils::Ledger as _,
    xdr::{Limits, ReadXdr, SorobanAuthorizationEntry},
};
use std::collections::BTreeMap;

const FIXTURE: &str = include_str!("../test_fixtures/js-signed-entries.txt");

fn fixture() -> BTreeMap<&'static str, &'static str> {
    FIXTURE
        .lines()
        .filter(|l| !l.starts_with('#') && !l.is_empty())
        .map(|l| l.split_once('=').unwrap())
        .collect()
}

fn entry(f: &BTreeMap<&str, &str>, key: &str) -> SorobanAuthorizationEntry {
    SorobanAuthorizationEntry::from_xdr_base64(f[key], Limits::none()).unwrap()
}

fn hex(text: &str) -> std::vec::Vec<u8> {
    (0..text.len()).step_by(2).map(|i| u8::from_str_radix(&text[i..i + 2], 16).unwrap()).collect()
}

#[test]
fn entries_signed_by_the_page_pass_check_auth() {
    let f = fixture();
    let env = Env::default();
    env.ledger().with_mut(|l| {
        l.network_id = env.crypto().sha256(&Bytes::from_slice(&env, f["network_passphrase"].as_bytes())).to_array();
        l.sequence_number = 10;
    });
    let owner_key = BytesN::<65>::from_array(&env, &hex(f["owner_key"]).try_into().unwrap());
    let guard = MockGuardClient::new(&env, &env.register(MockGuard, ()));
    let wallet_id = Address::from_str(&env, f["wallet"]);
    env.register_at(&wallet_id, GuardedWallet, (owner_key, guard.address.clone(), policy()));
    let wallet = GuardedWalletClient::new(&env, &wallet_id);
    let anchor = Symbol::new(&env, f["anchor"]);
    let desk = Address::from_str(&env, f["desk"]);

    // One byte of clientDataJSON changed after signing: the signature fails.
    env.set_auths(&[entry(&f, "tampered_set_destination")]);
    assert!(wallet.try_set_destination(&anchor, &desk).is_err());
    assert_eq!(wallet.get_destination(&anchor), None);

    env.set_auths(&[entry(&f, "set_destination")]);
    wallet.set_destination(&anchor, &desk);
    assert_eq!(wallet.get_destination(&anchor), Some(desk));

    // The withdrawal's signature passes; the guard then refuses before the
    // token is called, so its reason comes back (the token is only an
    // address here).
    guard.set(&anchor, &Some(3));
    env.set_auths(&[entry(&f, "withdraw")]);
    let token = Address::from_str(&env, f["token"]);
    let amount: i128 = f["amount"].parse().unwrap();
    assert_eq!(wallet.try_withdraw(&token, &anchor, &amount), Err(Ok(WalletError::Maintenance)));

    // The same entry again: its nonce is spent.
    env.set_auths(&[entry(&f, "set_destination")]);
    assert!(wallet.try_set_destination(&anchor, &Address::from_str(&env, f["desk"])).is_err());
}

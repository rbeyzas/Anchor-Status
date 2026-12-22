//! The wallet with real authorization: the host computes each signature
//! payload from a real authorization entry and runs `__check_auth`; a P-256
//! key signs WebAuthn-shaped assertions as a passkey would. A stand-in
//! guard returns whatever reason a test sets; tests/real_guard.rs uses the
//! real guard, oracle and registry.

extern crate std;

use super::*;
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use p256::ecdsa::{signature::hazmat::PrehashSigner, Signature, SigningKey};
use sha2::{Digest, Sha256};
use soroban_sdk::{
    testutils::{Address as _, MuxedAddress as _},
    token::{StellarAssetClient, TokenClient},
    xdr::{
        self, HashIdPreimage, HashIdPreimageSorobanAuthorization, InvokeContractArgs, Limits, ScAddress, ScSymbol, ScVal,
        SorobanAddressCredentials, SorobanAuthorizationEntry, SorobanAuthorizedFunction, SorobanAuthorizedInvocation,
        SorobanCredentials, WriteXdr,
    },
    IntoVal, Val,
};
use std::{format, string::String as StdString, vec::Vec as StdVec};

/// Stands in for AnchorGuard: fails `check` with the reason set for the
/// anchor, passes otherwise.
#[contract]
pub(crate) struct MockGuard;

#[contracttype]
enum MockKey {
    Reason(Symbol),
}

#[contractimpl]
impl MockGuard {
    pub fn set(env: Env, anchor_id: Symbol, reason: Option<u32>) {
        let key = MockKey::Reason(anchor_id);
        match reason {
            Some(r) => env.storage().instance().set(&key, &r),
            None => env.storage().instance().remove(&key),
        }
    }

    pub fn check(env: Env, anchor_id: Symbol, _policy: guard::Policy) -> Result<(), soroban_sdk::Error> {
        match env.storage().instance().get::<_, u32>(&MockKey::Reason(anchor_id)) {
            Some(r) => Err(soroban_sdk::Error::from_contract_error(r)),
            None => Ok(()),
        }
    }
}

/// Flags in authenticatorData: user present (UP) and user verified (UV).
const UP_UV: u8 = 0x05;

pub(crate) struct Passkey {
    key: SigningKey,
}

impl Passkey {
    pub(crate) fn new(seed: u8) -> Self {
        Passkey { key: SigningKey::from_bytes(&[seed; 32].into()).unwrap() }
    }

    pub(crate) fn public(&self, env: &Env) -> BytesN<65> {
        let point = self.key.verifying_key().to_encoded_point(false);
        BytesN::from_array(env, point.as_bytes().try_into().unwrap())
    }

    /// What navigator.credentials.get returns for `challenge`, as the demo
    /// page passes it on: s in its low form.
    pub(crate) fn assert(&self, env: &Env, challenge: &[u8; 32], flags: u8) -> PasskeySignature {
        self.assert_raw(env, &client_data(challenge), flags, true)
    }

    pub(crate) fn assert_raw(&self, env: &Env, client_data_json: &str, flags: u8, low_s: bool) -> PasskeySignature {
        let mut authenticator_data = Sha256::digest(b"localhost").to_vec();
        authenticator_data.push(flags);
        authenticator_data.extend_from_slice(&[0, 0, 0, 1]);
        let mut signed = authenticator_data.clone();
        signed.extend_from_slice(&Sha256::digest(client_data_json.as_bytes()));
        let signature: Signature = self.key.sign_prehash(&Sha256::digest(&signed)).unwrap();
        let low = signature.normalize_s().unwrap_or(signature);
        let chosen = if low_s {
            low
        } else {
            // The same signature with s replaced by n - s: also valid ECDSA.
            Signature::from_scalars(low.r(), -*low.s()).unwrap()
        };
        PasskeySignature {
            authenticator_data: Bytes::from_slice(env, &authenticator_data),
            client_data_json: Bytes::from_slice(env, client_data_json.as_bytes()),
            signature: BytesN::from_array(env, &chosen.to_bytes().into()),
        }
    }
}

pub(crate) fn client_data(challenge: &[u8; 32]) -> StdString {
    format!(
        r#"{{"type":"webauthn.get","challenge":"{}","origin":"http://localhost:8080","crossOrigin":false}}"#,
        URL_SAFE_NO_PAD.encode(challenge)
    )
}

/// One authorization entry for `wallet`: `contract.fn_name(args)`, signed by
/// whatever `sign` makes of the payload the host will compute.
pub(crate) fn authorize(
    env: &Env,
    wallet: &Address,
    nonce: i64,
    contract: &Address,
    fn_name: &str,
    args: StdVec<Val>,
    sign: impl Fn(&[u8; 32]) -> PasskeySignature,
) {
    let expiration = env.ledger().sequence() + 100;
    let invocation = SorobanAuthorizedInvocation {
        function: SorobanAuthorizedFunction::ContractFn(InvokeContractArgs {
            contract_address: ScAddress::from(contract),
            function_name: ScSymbol(fn_name.try_into().unwrap()),
            args: args
                .iter()
                .map(|v| ScVal::try_from_val(env, v).unwrap())
                .collect::<StdVec<_>>()
                .try_into()
                .unwrap(),
        }),
        sub_invocations: Default::default(),
    };
    let preimage = HashIdPreimage::SorobanAuthorization(HashIdPreimageSorobanAuthorization {
        network_id: xdr::Hash(env.ledger().network_id().to_array()),
        nonce,
        signature_expiration_ledger: expiration,
        invocation: invocation.clone(),
    });
    let payload: [u8; 32] = Sha256::digest(preimage.to_xdr(Limits::none()).unwrap()).into();
    let signature: Val = sign(&payload).into_val(env);
    env.set_auths(&[SorobanAuthorizationEntry {
        credentials: SorobanCredentials::Address(SorobanAddressCredentials {
            address: ScAddress::from(wallet),
            nonce,
            signature_expiration_ledger: expiration,
            signature: ScVal::try_from_val(env, &signature).unwrap(),
        }),
        root_invocation: invocation,
    }]);
}

pub(crate) fn policy() -> WalletPolicy {
    WalletPolicy { min_score: 70, min_confidence: 60, blocked_flags: 0, max_card_age: 0, maintenance_margin: 0 }
}

struct Setup<'a> {
    env: Env,
    owner: Passkey,
    wallet: GuardedWalletClient<'a>,
    guard: MockGuardClient<'a>,
    token: TokenClient<'a>,
    anchor: Symbol,
    desk: Address,
}

fn setup<'a>() -> Setup<'a> {
    let env = Env::default();
    let owner = Passkey::new(7);
    let guard = MockGuardClient::new(&env, &env.register(MockGuard, ()));
    let wallet_id = env.register(GuardedWallet, (owner.public(&env), guard.address.clone(), policy()));
    let wallet = GuardedWalletClient::new(&env, &wallet_id);
    let issuer = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(issuer);
    env.mock_all_auths();
    StellarAssetClient::new(&env, &sac.address()).mint(&wallet_id, &1_000);
    let anchor = Symbol::new(&env, "ref1");
    let desk = Address::generate(&env);
    wallet.set_destination(&anchor, &desk);
    // From here on, only signed entries authorize anything.
    env.set_auths(&[]);
    Setup { token: TokenClient::new(&env, &sac.address()), env, owner, wallet, guard, anchor, desk }
}

impl Setup<'_> {
    fn sign_withdraw(&self, nonce: i64, amount: i128) {
        let args = std::vec![self.token.address.into_val(&self.env), self.anchor.into_val(&self.env), amount.into_val(&self.env)];
        authorize(&self.env, &self.wallet.address, nonce, &self.wallet.address, "withdraw", args, |p| {
            self.owner.assert(&self.env, p, UP_UV)
        });
    }

    fn sign_transfer(&self, nonce: i64, to: Val, amount: i128, signer: &Passkey) {
        let args = std::vec![self.wallet.address.into_val(&self.env), to, amount.into_val(&self.env)];
        authorize(&self.env, &self.wallet.address, nonce, &self.token.address, "transfer", args, |p| {
            signer.assert(&self.env, p, UP_UV)
        });
    }
}

#[test]
fn a_passkey_signed_withdrawal_pays_a_safe_anchor() {
    let s = setup();
    s.sign_withdraw(1, 250);
    s.wallet.withdraw(&s.token.address, &s.anchor, &250);
    assert_eq!(s.token.balance(&s.desk), 250);
    assert_eq!(s.token.balance(&s.wallet.address), 750);
}

#[test]
fn a_withdrawal_to_an_unsafe_anchor_fails_with_the_guards_reason() {
    let s = setup();
    s.guard.set(&s.anchor, &Some(3)); // Maintenance
    s.sign_withdraw(1, 250);
    assert_eq!(s.wallet.try_withdraw(&s.token.address, &s.anchor, &250), Err(Ok(WalletError::Maintenance)));
    assert_eq!(s.token.balance(&s.desk), 0);
}

#[test]
fn every_guard_reason_comes_back_under_its_number() {
    let reasons = [
        WalletError::Unknown,
        WalletError::Inactive,
        WalletError::Maintenance,
        WalletError::Withheld,
        WalletError::GateFlag,
        WalletError::BelowConfidence,
        WalletError::BelowScore,
    ];
    for (code, reason) in (1u32..=7).zip(reasons) {
        let s = setup();
        s.guard.set(&s.anchor, &Some(code));
        s.sign_withdraw(1, 10);
        assert_eq!(s.wallet.try_withdraw(&s.token.address, &s.anchor, &10), Err(Ok(reason)), "guard code {code}");
        assert_eq!(reason as u32, code);
    }
}

#[test]
fn a_guard_that_does_not_answer_refuses() {
    let s = setup();
    s.guard.set(&s.anchor, &Some(99));
    s.sign_withdraw(1, 10);
    assert_eq!(s.wallet.try_withdraw(&s.token.address, &s.anchor, &10), Err(Ok(WalletError::GuardUnavailable)));
}

#[test]
fn a_directly_signed_transfer_to_a_mapped_address_is_guarded_too() {
    let s = setup();
    s.guard.set(&s.anchor, &Some(3));
    s.sign_transfer(1, s.desk.into_val(&s.env), 100, &s.owner);
    let refused = s.token.try_transfer(&s.wallet.address, &MuxedAddress::from(s.desk.clone()), &100);
    std::println!("a direct transfer refused in __check_auth: {refused:?}");
    assert!(refused.is_err());
    assert_eq!(s.token.balance(&s.desk), 0);
    s.guard.set(&s.anchor, &None);
    s.sign_transfer(2, s.desk.into_val(&s.env), 100, &s.owner);
    s.token.transfer(&s.wallet.address, &MuxedAddress::from(s.desk.clone()), &100);
    assert_eq!(s.token.balance(&s.desk), 100);
}

#[test]
fn a_muxed_address_is_guarded_as_its_account() {
    // At __check_auth: a stellar-asset payment to a generated account would
    // fail on its missing trustline whatever the guard said.
    let env = Env::default();
    let owner = Passkey::new(7);
    let guard = MockGuardClient::new(&env, &env.register(MockGuard, ()));
    let wallet = env.register(GuardedWallet, (owner.public(&env), guard.address.clone(), policy()));
    let account = MuxedAddress::generate(&env).address();
    let muxed = <MuxedAddress as soroban_sdk::testutils::MuxedAddress>::new(account.clone(), 42);
    let anchor = Symbol::new(&env, "memo_anchor");
    env.as_contract(&wallet, || env.storage().instance().set(&DataKey::AnchorAt(account), &anchor));
    let contexts = Vec::from_array(
        &env,
        [Context::Contract(soroban_sdk::auth::ContractContext {
            contract: Address::generate(&env),
            fn_name: Symbol::new(&env, "transfer"),
            args: (wallet.clone(), muxed, 1i128).into_val(&env),
        })],
    );
    let check = |env: &Env| {
        env.try_invoke_contract_check_auth::<WalletError>(
            &wallet,
            &BytesN::from_array(env, &[2; 32]),
            owner.assert(env, &[2; 32], UP_UV).into_val(env),
            &contexts,
        )
    };
    guard.set(&anchor, &Some(2));
    assert_eq!(check(&env), Err(Ok(WalletError::Inactive)));
    guard.set(&anchor, &None);
    assert_eq!(check(&env), Ok(()));
}

#[test]
fn a_transfer_to_an_address_not_mapped_needs_no_guard() {
    let s = setup();
    s.guard.set(&s.anchor, &Some(3));
    let friend = Address::generate(&s.env);
    s.sign_transfer(1, friend.into_val(&s.env), 100, &s.owner);
    s.token.transfer(&s.wallet.address, &MuxedAddress::from(friend.clone()), &100);
    assert_eq!(s.token.balance(&friend), 100);
}

#[test]
fn the_wallet_signs_no_allowance() {
    let env = Env::default();
    let owner = Passkey::new(7);
    let wallet = env.register(GuardedWallet, (owner.public(&env), env.register(MockGuard, ()), policy()));
    let approve = Vec::from_array(
        &env,
        [Context::Contract(soroban_sdk::auth::ContractContext {
            contract: Address::generate(&env),
            fn_name: Symbol::new(&env, "approve"),
            args: (wallet.clone(), Address::generate(&env), 100i128, 1_000u32).into_val(&env),
        })],
    );
    let payload = BytesN::from_array(&env, &[8; 32]);
    let signed = owner.assert(&env, &[8; 32], UP_UV);
    assert_eq!(
        env.try_invoke_contract_check_auth::<WalletError>(&wallet, &payload, signed.into_val(&env), &approve),
        Err(Ok(WalletError::ApproveRefused))
    );
}

#[test]
fn another_key_cannot_sign() {
    let s = setup();
    let friend = Address::generate(&s.env);
    s.sign_transfer(1, friend.into_val(&s.env), 100, &Passkey::new(8));
    assert!(s.token.try_transfer(&s.wallet.address, &MuxedAddress::from(friend.clone()), &100).is_err());
    assert_eq!(s.token.balance(&friend), 0);
    // The same payment, signed by the owner, goes through.
    s.sign_transfer(2, friend.into_val(&s.env), 100, &s.owner);
    s.token.transfer(&s.wallet.address, &MuxedAddress::from(friend.clone()), &100);
    assert_eq!(s.token.balance(&friend), 100);
}

#[test]
fn an_address_belongs_to_one_anchor() {
    let s = setup();
    let other = Symbol::new(&s.env, "other");
    s.env.mock_all_auths();
    // ref1 is paid at `desk`; another anchor cannot take it over.
    assert_eq!(s.wallet.try_set_destination(&other, &s.desk), Err(Ok(WalletError::AddressTaken)));
    s.wallet.set_destination(&s.anchor, &s.desk); // the same mapping again
    let moved = Address::generate(&s.env);
    s.wallet.set_destination(&s.anchor, &moved);
    s.wallet.set_destination(&other, &s.desk); // free again
    assert_eq!(anchor_at_of(&s, &s.desk), Some(other.clone()));
    s.wallet.remove_destination(&other);
    assert_eq!(anchor_at_of(&s, &s.desk), None);
    assert_eq!(anchor_at_of(&s, &moved), Some(s.anchor.clone()));
}

#[test]
fn an_assertion_of_another_challenge_does_not_count() {
    let s = setup();
    let args = std::vec![s.token.address.into_val(&s.env), s.anchor.into_val(&s.env), 10i128.into_val(&s.env)];
    // Validly signed by the owner, but over another payload.
    authorize(&s.env, &s.wallet.address, 1, &s.wallet.address, "withdraw", args, |_| {
        s.owner.assert(&s.env, &[9; 32], UP_UV)
    });
    assert!(s.wallet.try_withdraw(&s.token.address, &s.anchor, &10).is_err());
}

#[test]
fn the_client_data_must_be_a_webauthn_get_of_the_payload() {
    let env = Env::default();
    let payload = [5u8; 32];
    let good = client_data(&payload);
    assert_eq!(check_client_data(&Bytes::from_slice(&env, good.as_bytes()), &payload), Ok(()));
    let create = good.replace("webauthn.get", "webauthn.create");
    let reordered = format!(r#"{{"challenge":"{}","type":"webauthn.get"}}"#, URL_SAFE_NO_PAD.encode(payload));
    let padded = good.replacen(&URL_SAFE_NO_PAD.encode(payload), &format!("{}=", URL_SAFE_NO_PAD.encode(payload)), 1);
    for bad in [create, reordered, padded, client_data(&[6; 32]), StdString::from("{}")] {
        assert_eq!(
            check_client_data(&Bytes::from_slice(&env, bad.as_bytes()), &payload),
            Err(WalletError::ChallengeMismatch),
            "{bad}"
        );
    }
    let long = format!("{good}{}", " ".repeat(1024));
    assert_eq!(check_client_data(&Bytes::from_slice(&env, long.as_bytes()), &payload), Err(WalletError::ChallengeMismatch));
}

#[test]
fn base64url_matches_a_reference_encoder() {
    for seed in 0..=255u8 {
        let input: [u8; 32] = core::array::from_fn(|i| seed.wrapping_mul(31).wrapping_add(i as u8 * 7));
        assert_eq!(&base64url_32(&input)[..], URL_SAFE_NO_PAD.encode(input).as_bytes());
    }
}

#[test]
fn the_user_must_be_present() {
    let env = Env::default();
    let owner = Passkey::new(7);
    let guard = env.register(MockGuard, ());
    let wallet = env.register(GuardedWallet, (owner.public(&env), guard, policy()));
    let payload = BytesN::from_array(&env, &[3; 32]);
    let absent = owner.assert(&env, &[3; 32], 0x04);
    let result = env.try_invoke_contract_check_auth::<WalletError>(&wallet, &payload, absent.into_val(&env), &Vec::new(&env));
    assert_eq!(result, Err(Ok(WalletError::UserNotPresent)));
    let present = owner.assert(&env, &[3; 32], UP_UV);
    assert_eq!(env.try_invoke_contract_check_auth::<WalletError>(&wallet, &payload, present.into_val(&env), &Vec::new(&env)), Ok(()));
    let mut short = owner.assert(&env, &[3; 32], UP_UV);
    short.authenticator_data = short.authenticator_data.slice(0..36);
    assert_eq!(
        env.try_invoke_contract_check_auth::<WalletError>(&wallet, &payload, short.into_val(&env), &Vec::new(&env)),
        Err(Ok(WalletError::BadAuthenticatorData))
    );
}

#[test]
fn a_high_s_signature_is_refused() {
    // The host takes s in its low form only; the demo page converts.
    use p256::ecdsa::{signature::hazmat::PrehashVerifier, VerifyingKey};
    let env = Env::default();
    let owner = Passkey::new(7);
    let wallet = env.register(GuardedWallet, (owner.public(&env), env.register(MockGuard, ()), policy()));
    let payload = BytesN::from_array(&env, &[4; 32]);
    let high = owner.assert_raw(&env, &client_data(&[4; 32]), UP_UV, false);
    // Valid ECDSA all the same: the refusal is about s alone.
    let mut signed = StdVec::from(high.authenticator_data.to_buffer::<64>().as_slice());
    signed.extend_from_slice(&Sha256::digest(high.client_data_json.to_buffer::<256>().as_slice()));
    let raw = Signature::from_slice(&high.signature.to_array()).unwrap();
    assert!(raw.normalize_s().is_some(), "s is high");
    let key = VerifyingKey::from_sec1_bytes(&owner.public(&env).to_array()).unwrap();
    assert!(key.verify_prehash(&Sha256::digest(&signed), &raw).is_ok());
    let result = env.try_invoke_contract_check_auth::<WalletError>(&wallet, &payload, high.into_val(&env), &Vec::new(&env));
    assert!(result.is_err());
    let low = owner.assert(&env, &[4; 32], UP_UV);
    assert_eq!(env.try_invoke_contract_check_auth::<WalletError>(&wallet, &payload, low.into_val(&env), &Vec::new(&env)), Ok(()));
}

#[test]
fn a_signature_serves_once() {
    let s = setup();
    s.sign_withdraw(1, 100);
    s.wallet.withdraw(&s.token.address, &s.anchor, &100);
    // The same entry again: its nonce is spent.
    s.sign_withdraw(1, 100);
    assert!(s.wallet.try_withdraw(&s.token.address, &s.anchor, &100).is_err());
    assert_eq!(s.token.balance(&s.desk), 100);
}

#[test]
fn settings_change_only_with_the_owners_passkey() {
    let s = setup();
    let other = Address::generate(&s.env);
    assert!(s.wallet.try_set_destination(&s.anchor, &other).is_err(), "unsigned");
    let args = std::vec![s.anchor.into_val(&s.env), other.into_val(&s.env)];
    let stranger = Passkey::new(9);
    authorize(&s.env, &s.wallet.address, 1, &s.wallet.address, "set_destination", args.clone(), |p| {
        stranger.assert(&s.env, p, UP_UV)
    });
    assert!(s.wallet.try_set_destination(&s.anchor, &other).is_err(), "another key");
    authorize(&s.env, &s.wallet.address, 2, &s.wallet.address, "set_destination", args, |p| s.owner.assert(&s.env, p, UP_UV));
    s.wallet.set_destination(&s.anchor, &other);
    assert_eq!(s.wallet.get_destination(&s.anchor), Some(other.clone()));
    // The old address is no longer guarded as that anchor's.
    assert_eq!(anchor_at_of(&s, &s.desk), None);
    assert_eq!(anchor_at_of(&s, &other), Some(s.anchor.clone()));
}

fn anchor_at_of(s: &Setup, to: &Address) -> Option<Symbol> {
    s.env.as_contract(&s.wallet.address, || anchor_at(&s.env, to))
}

#[test]
fn withdraw_refuses_an_unmapped_anchor_and_a_bad_amount() {
    let s = setup();
    let elsewhere = Symbol::new(&s.env, "elsewhere");
    let args = std::vec![s.token.address.into_val(&s.env), elsewhere.into_val(&s.env), 10i128.into_val(&s.env)];
    authorize(&s.env, &s.wallet.address, 1, &s.wallet.address, "withdraw", args, |p| s.owner.assert(&s.env, p, UP_UV));
    assert_eq!(s.wallet.try_withdraw(&s.token.address, &elsewhere, &10), Err(Ok(WalletError::NoDestination)));
    s.sign_withdraw(2, 0);
    assert_eq!(s.wallet.try_withdraw(&s.token.address, &s.anchor, &0), Err(Ok(WalletError::InvalidAmount)));
}

#[test]
fn one_signature_guards_at_most_two_payments() {
    let env = Env::default();
    let owner = Passkey::new(7);
    let guard = env.register(MockGuard, ());
    let wallet = env.register(GuardedWallet, (owner.public(&env), guard, policy()));
    let token = Address::generate(&env);
    let mut contexts = Vec::new(&env);
    for i in 0..3u32 {
        let to = Address::generate(&env);
        env.as_contract(&wallet, || {
            env.storage().instance().set(&DataKey::AnchorAt(to.clone()), &Symbol::new(&env, &format!("a{i}")));
        });
        contexts.push_back(Context::Contract(soroban_sdk::auth::ContractContext {
            contract: token.clone(),
            fn_name: Symbol::new(&env, "transfer"),
            args: (wallet.clone(), to, 1i128).into_val(&env),
        }));
        let result = env.try_invoke_contract_check_auth::<WalletError>(
            &wallet,
            &BytesN::from_array(&env, &[1; 32]),
            owner.assert(&env, &[1; 32], UP_UV).into_val(&env),
            &contexts,
        );
        let expected = if i < 2 { Ok(()) } else { Err(Ok(WalletError::TooManyGuardedPayments)) };
        assert_eq!(result, expected, "{} payments", i + 1);
    }
}

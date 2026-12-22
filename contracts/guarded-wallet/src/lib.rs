//! A demo smart wallet (SOW D3): its owner signs with a passkey, and a
//! payment to an anchor goes through only if AnchorGuard says the anchor is
//! safe under the owner's policy.
//!
//! - The owner's key is a P-256 public key from a passkey (WebAuthn).
//!   `__check_auth` verifies the assertion: the challenge must be the
//!   transaction's signature payload, so a signature never serves twice.
//! - The owner maps anchor IDs to the addresses it pays them at, one anchor
//!   per address. A token `transfer` from the wallet to a mapped address
//!   needs `AnchorGuard.check` to pass, whether it is sent through `withdraw`
//!   or signed directly. `withdraw` fails with the guard's reason under the
//!   same number; a refusal inside `__check_auth` reaches the caller only as
//!   an auth failure.
//! - The wallet never signs an `approve`: an allowance would let a payment
//!   reach a mapped address later, without the guard.
//! - Settings change only with the owner's signature. The guard is set once,
//!   at deployment.
//!
//! Testnet demo: it holds testnet tokens only and is not audited. It does
//! not check the relying party, the origin or the signature counter of the
//! passkey assertion (see README).
#![no_std]

use soroban_sdk::{
    auth::{Context, CustomAccountInterface},
    contract, contracterror, contractevent, contractimpl, contracttype,
    crypto::Hash,
    token, Address, Bytes, BytesN, Env, MuxedAddress, Symbol, TryFromVal, Vec,
};

/// AnchorGuard's interface, from its built wasm.
pub mod guard {
    soroban_sdk::contractimport!(file = "../anchor-guard/target/wasm32v1-none/release/anchor_guard.wasm");
}

#[cfg(test)]
mod js_fixture_test;
#[cfg(test)]
mod real_guard_test;
#[cfg(test)]
mod test;

/// The most guarded payments one signature may authorize: each asks the
/// guard, which asks the oracle and the registry.
pub const MAX_GUARDED_PER_AUTH: u32 = 2;

/// Longest clientDataJSON accepted, in bytes.
const MAX_CLIENT_DATA: u32 = 1024;

/// What a WebAuthn assertion gives the page, passed as the signature.
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct PasskeySignature {
    pub authenticator_data: Bytes,
    pub client_data_json: Bytes,
    /// r ‖ s, 32 bytes each, s in its low form.
    pub signature: BytesN<64>,
}

/// The owner's requirements, passed to `AnchorGuard.check`. The same fields
/// as the guard's `Policy`; the guard adds its own floor (gate flags always
/// block, cards at most a day old).
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct WalletPolicy {
    pub min_score: u32,
    pub min_confidence: u32,
    pub blocked_flags: u32,
    pub max_card_age: u64,
    pub maintenance_margin: u64,
}

/// 1 to 7 are AnchorGuard's reasons under the same numbers.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum WalletError {
    Unknown = 1,
    Inactive = 2,
    Maintenance = 3,
    Withheld = 4,
    GateFlag = 5,
    BelowConfidence = 6,
    BelowScore = 7,
    /// The guard did not answer.
    GuardUnavailable = 10,
    /// clientDataJSON is not a WebAuthn assertion of this payload.
    ChallengeMismatch = 11,
    /// The authenticator did not report the user present.
    UserNotPresent = 12,
    /// The assertion's authenticator data is too short.
    BadAuthenticatorData = 13,
    /// The wallet does not sign allowances.
    ApproveRefused = 14,
    /// More than MAX_GUARDED_PER_AUTH guarded payments in one signature.
    TooManyGuardedPayments = 15,
    /// `withdraw` to an anchor with no address mapped.
    NoDestination = 16,
    /// A payment amount of zero or less.
    InvalidAmount = 17,
    /// The address is already mapped to another anchor: one address, one
    /// anchor, so a payment to it is checked against the right one.
    AddressTaken = 18,
}

#[contracttype]
enum DataKey {
    OwnerKey,
    Guard,
    Policy,
    /// anchor id -> address
    Destination(Symbol),
    /// address -> anchor id, for checking a signed transfer
    AnchorAt(Address),
}

/// A payment `withdraw` sent, after the guard passed it.
#[contractevent(topics = ["withdrawal"])]
#[derive(Clone, Debug, PartialEq)]
pub struct Withdrawal {
    #[topic]
    pub anchor_id: Symbol,
    pub token: Address,
    pub to: Address,
    pub amount: i128,
}

#[contractevent(topics = ["destination_set"])]
#[derive(Clone, Debug, PartialEq)]
pub struct DestinationSet {
    #[topic]
    pub anchor_id: Symbol,
    pub to: Option<Address>,
}

#[contractevent(topics = ["owner_key_set"])]
#[derive(Clone, Debug, PartialEq)]
pub struct OwnerKeySet {
    pub owner_key: BytesN<65>,
}

#[contractevent(topics = ["policy_set"])]
#[derive(Clone, Debug, PartialEq)]
pub struct PolicySet {
    pub policy: WalletPolicy,
}

#[contract]
pub struct GuardedWallet;

fn require_owner(env: &Env) {
    env.current_contract_address().require_auth();
}

fn policy(env: &Env) -> WalletPolicy {
    env.storage().instance().get(&DataKey::Policy).unwrap()
}

/// Asks the guard about `anchor_id` under the owner's policy. Its reason
/// comes back under the same number; a guard that does not answer refuses.
fn guard_check(env: &Env, anchor_id: &Symbol) -> Result<(), WalletError> {
    let address: Address = env.storage().instance().get(&DataKey::Guard).unwrap();
    let p = policy(env);
    let guard_policy = guard::Policy {
        min_score: p.min_score,
        min_confidence: p.min_confidence,
        blocked_flags: p.blocked_flags,
        max_card_age: p.max_card_age,
        maintenance_margin: p.maintenance_margin,
    };
    match guard::Client::new(env, &address).try_check(anchor_id, &guard_policy) {
        Ok(Ok(())) => Ok(()),
        Err(Ok(reason)) => Err(match reason {
            guard::GuardError::Unknown => WalletError::Unknown,
            guard::GuardError::Inactive => WalletError::Inactive,
            guard::GuardError::Maintenance => WalletError::Maintenance,
            guard::GuardError::Withheld => WalletError::Withheld,
            guard::GuardError::GateFlag => WalletError::GateFlag,
            guard::GuardError::BelowConfidence => WalletError::BelowConfidence,
            guard::GuardError::BelowScore => WalletError::BelowScore,
            guard::GuardError::TooManyCandidates => WalletError::GuardUnavailable,
        }),
        _ => Err(WalletError::GuardUnavailable),
    }
}

fn anchor_at(env: &Env, to: &Address) -> Option<Symbol> {
    env.storage().instance().get(&DataKey::AnchorAt(to.clone()))
}

const BASE64URL: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/// base64url without padding: 32 bytes give 43 characters.
fn base64url_32(input: &[u8; 32]) -> [u8; 43] {
    let mut out = [0u8; 43];
    let mut o = 0;
    let mut i = 0;
    while i + 3 <= 32 {
        let n = (input[i] as u32) << 16 | (input[i + 1] as u32) << 8 | input[i + 2] as u32;
        for shift in [18, 12, 6, 0] {
            out[o] = BASE64URL[(n >> shift & 63) as usize];
            o += 1;
        }
        i += 3;
    }
    // Two bytes left: three characters.
    let n = (input[30] as u32) << 16 | (input[31] as u32) << 8;
    for shift in [18, 12, 6] {
        out[o] = BASE64URL[(n >> shift & 63) as usize];
        o += 1;
    }
    out
}

/// The WebAuthn limited verification: clientDataJSON starts with
/// `{"type":"webauthn.get","challenge":"<payload, base64url>"`, the order
/// and spelling the spec fixes for that serialization.
fn check_client_data(client_data: &Bytes, payload: &[u8; 32]) -> Result<(), WalletError> {
    const PREFIX: &[u8] = br#"{"type":"webauthn.get","challenge":""#;
    let want = PREFIX.len() + 43 + 1;
    if client_data.len() > MAX_CLIENT_DATA || (client_data.len() as usize) < want {
        return Err(WalletError::ChallengeMismatch);
    }
    let mut head = [0u8; 36 + 43 + 1];
    client_data.slice(0..want as u32).copy_into_slice(&mut head);
    let challenge = base64url_32(payload);
    if &head[..PREFIX.len()] != PREFIX || head[PREFIX.len()..PREFIX.len() + 43] != challenge || head[want - 1] != b'"' {
        return Err(WalletError::ChallengeMismatch);
    }
    Ok(())
}

#[contractimpl]
impl GuardedWallet {
    /// `owner_key`: the passkey's P-256 public key, uncompressed (0x04 ‖ x ‖
    /// y). `guard`: the AnchorGuard to ask, fixed for the wallet's life.
    pub fn __constructor(env: Env, owner_key: BytesN<65>, guard: Address, policy: WalletPolicy) {
        let storage = env.storage().instance();
        storage.set(&DataKey::OwnerKey, &owner_key);
        storage.set(&DataKey::Guard, &guard);
        storage.set(&DataKey::Policy, &policy);
        let max = env.storage().max_ttl();
        storage.extend_ttl(max, max);
    }

    /// Owner only: pay `anchor_id` at `to` from now on. A payment to `to`
    /// then needs the guard's pass for that anchor. An address belongs to
    /// one anchor at a time.
    pub fn set_destination(env: Env, anchor_id: Symbol, to: Address) -> Result<(), WalletError> {
        require_owner(&env);
        let storage = env.storage().instance();
        if anchor_at(&env, &to).is_some_and(|other| other != anchor_id) {
            return Err(WalletError::AddressTaken);
        }
        if let Some(old) = storage.get::<_, Address>(&DataKey::Destination(anchor_id.clone())) {
            storage.remove(&DataKey::AnchorAt(old));
        }
        storage.set(&DataKey::Destination(anchor_id.clone()), &to);
        storage.set(&DataKey::AnchorAt(to.clone()), &anchor_id);
        DestinationSet { anchor_id, to: Some(to) }.publish(&env);
        Ok(())
    }

    /// Owner only: forget the anchor's address.
    pub fn remove_destination(env: Env, anchor_id: Symbol) {
        require_owner(&env);
        let storage = env.storage().instance();
        if let Some(old) = storage.get::<_, Address>(&DataKey::Destination(anchor_id.clone())) {
            storage.remove(&DataKey::AnchorAt(old));
            storage.remove(&DataKey::Destination(anchor_id.clone()));
        }
        DestinationSet { anchor_id, to: None }.publish(&env);
    }

    /// Owner only.
    pub fn set_policy(env: Env, policy: WalletPolicy) {
        require_owner(&env);
        env.storage().instance().set(&DataKey::Policy, &policy);
        PolicySet { policy }.publish(&env);
    }

    /// Owner only: a new passkey.
    pub fn set_owner_key(env: Env, owner_key: BytesN<65>) {
        require_owner(&env);
        env.storage().instance().set(&DataKey::OwnerKey, &owner_key);
        OwnerKeySet { owner_key }.publish(&env);
    }

    /// Owner only: pays `amount` of `token` to the address mapped for
    /// `anchor_id`, if the guard passes the anchor. A refusal fails the call
    /// with the guard's reason.
    pub fn withdraw(env: Env, token: Address, anchor_id: Symbol, amount: i128) -> Result<(), WalletError> {
        require_owner(&env);
        if amount <= 0 {
            return Err(WalletError::InvalidAmount);
        }
        let to: Address = env
            .storage()
            .instance()
            .get(&DataKey::Destination(anchor_id.clone()))
            .ok_or(WalletError::NoDestination)?;
        guard_check(&env, &anchor_id)?;
        token::Client::new(&env, &token).transfer(&env.current_contract_address(), &to, &amount);
        Withdrawal { anchor_id, token, to, amount }.publish(&env);
        Ok(())
    }

    pub fn get_destination(env: Env, anchor_id: Symbol) -> Option<Address> {
        env.storage().instance().get(&DataKey::Destination(anchor_id))
    }

    pub fn get_policy(env: Env) -> WalletPolicy {
        policy(&env)
    }

    pub fn get_guard(env: Env) -> Address {
        env.storage().instance().get(&DataKey::Guard).unwrap()
    }

    pub fn get_owner_key(env: Env) -> BytesN<65> {
        env.storage().instance().get(&DataKey::OwnerKey).unwrap()
    }
}

#[contractimpl]
impl CustomAccountInterface for GuardedWallet {
    type Signature = PasskeySignature;
    type Error = WalletError;

    /// The passkey assertion must sign this payload; then every payment it
    /// authorizes to a mapped address must pass the guard.
    fn __check_auth(
        env: Env,
        signature_payload: Hash<32>,
        signature: PasskeySignature,
        auth_contexts: Vec<Context>,
    ) -> Result<(), WalletError> {
        // authenticatorData: rpIdHash (32), flags (1), signCount (4), ...
        if signature.authenticator_data.len() < 37 {
            return Err(WalletError::BadAuthenticatorData);
        }
        if signature.authenticator_data.get_unchecked(32) & 0x01 == 0 {
            return Err(WalletError::UserNotPresent);
        }
        let payload = signature_payload.to_array();
        check_client_data(&signature.client_data_json, &payload)?;

        let mut signed = signature.authenticator_data.clone();
        signed.append(&env.crypto().sha256(&signature.client_data_json).into());
        let digest = env.crypto().sha256(&signed);
        let owner_key: BytesN<65> = env.storage().instance().get(&DataKey::OwnerKey).unwrap();
        // Traps on a signature that does not verify.
        env.crypto().secp256r1_verify(&owner_key, &digest, &signature.signature);

        let transfer = Symbol::new(&env, "transfer");
        let approve = Symbol::new(&env, "approve");
        let mut guarded = 0u32;
        for context in auth_contexts.iter() {
            let Context::Contract(call) = context else { continue };
            if call.fn_name == approve {
                return Err(WalletError::ApproveRefused);
            }
            if call.fn_name != transfer {
                continue;
            }
            // transfer(from, to, amount); `to` may be a muxed address: its
            // account is what is mapped.
            let Some(to) = call.args.get(1).and_then(|v| MuxedAddress::try_from_val(&env, &v).ok()) else {
                continue;
            };
            if let Some(anchor_id) = anchor_at(&env, &to.address()) {
                guarded += 1;
                if guarded > MAX_GUARDED_PER_AUTH {
                    return Err(WalletError::TooManyGuardedPayments);
                }
                guard_check(&env, &anchor_id)?;
            }
        }
        Ok(())
    }
}

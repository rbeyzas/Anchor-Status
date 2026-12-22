# Guarded wallet (demo)

A Soroban smart wallet whose owner signs with a passkey, and which pays an
anchor only if [AnchorGuard](../anchor-guard) says the anchor is safe under
the owner's policy. It is a testnet demo of the policy pattern: it holds
testnet tokens only and is not audited.

## How it works

- **Owner key.** The passkey's P-256 public key, uncompressed (65 bytes,
  `0x04 ‖ x ‖ y`), set at deployment. `__check_auth` verifies each
  WebAuthn assertion against it.
- **Destinations.** The owner maps anchor IDs to the addresses it pays them
  at (`set_destination`), one anchor per address.
- **Paying an anchor.** `withdraw(token, anchor_id, amount)` asks
  `AnchorGuard.check` under the owner's policy, then pays the mapped
  address. A refusal fails the call with the guard's reason under the same
  number (`WalletError` 1–7 = `GuardError` 1–7). That is what the tests
  show; what a refused transaction leaves on the network is checked in the
  testnet rehearsal.
- **Direct transfers.** A token `transfer` the owner signs directly, to a
  mapped address, is checked in `__check_auth` as well; a muxed address
  counts as its account. Refused there, the reason does not reach the
  caller (the host reports `Error(Context, InvalidAction)`), so the demo
  pays through `withdraw`.
- **What is not guarded.** Payments to addresses that are not mapped. The
  owner can also unmap an address, or pay from another account: the guard
  is a check on this wallet's payments to the anchors it knows, not a
  restriction on its owner.
- **No allowances.** The wallet never signs `approve`: an allowance would let
  a payment reach a mapped address later, without the guard.
- **Settings** (`set_destination`, `remove_destination`, `set_policy`,
  `set_owner_key`) need the owner's passkey. The guard is fixed at
  deployment.
- One signature can authorize at most 2 guarded payments (each asks the
  guard, which asks the oracle and the registry).
- The wallet's instance is extended to the network's maximum at deployment
  and by nothing after; extend it with `stellar contract extend` before it
  runs out.

## The signature

The page ([demo/passkey-wallet](../../demo/passkey-wallet)) passes what
`navigator.credentials.get` returns as a
`PasskeySignature`:

| Field | Content |
| --- | --- |
| `authenticator_data` | as returned; the user-present flag must be set |
| `client_data_json` | as returned; it must start with `{"type":"webauthn.get","challenge":"<signature payload, base64url, no padding>"` |
| `signature` | r ‖ s, 32 bytes each. The authenticator returns DER: convert it, and replace s by n − s when s > n/2. The host refuses a signature with a high s |

The challenge must be the authorization entry's signature payload, so an
assertion serves one entry once (the entry's nonce is spent).

**Not checked (demo):** the relying-party ID hash, the origin, the sign
counter, and user verification (only user presence is required).

## Cost

One guarded `withdraw` with the wallet, the guard, the oracle and the
registry all as wasm, under a real passkey-signed authorization: 7.5M CPU
instructions and 9.3 MB of memory in the SDK's test host (its limit is
40 MiB). A simulation on testnet gives the network's own figures; simulate
again with the signed entry, since a recording simulation does not run
`__check_auth`.

## Build and test

```bash
(cd ../anchor-registry && stellar contract build)
(cd ../performance-oracle && stellar contract build)
(cd ../anchor-guard && stellar contract build)
stellar contract build
cargo test
```

- `src/test.rs`: real authorization entries, signed by a P-256 key in
  WebAuthn form, against a stand-in guard: a safe and a refused withdrawal,
  all 7 reasons, a guarded and an unguarded direct transfer, a muxed
  address, no allowance, another key, another challenge, a high s, user
  presence, a replayed entry, settings, one anchor per address, the limit of
  2 guarded payments.
- `src/real_guard_test.rs`: the demo's two withdrawals and two direct
  transfers with every contract as wasm, and the cost of a withdrawal.
- `src/js_fixture_test.rs`: entries signed by the demo page's code
  ([demo/passkey-wallet](../../demo/passkey-wallet)) pass `__check_auth`; a
  tampered one and a replayed one do not.

# Passkey demo page

A local page that signs [guarded wallet](../../contracts/guarded-wallet)
calls with a passkey, on testnet. It creates the passkey, gives the wallet's
deploy command with the passkey's public key, and then signs, simulates and
sends `set_destination`, `remove_destination`, `set_policy` and `withdraw`.
Testnet only; not part of the dashboard.

```bash
npm install
npm start          # http://localhost:8080
```

Open it as `http://localhost:8080`, not `127.0.0.1`: a passkey belongs to a
domain name, and `localhost` is the only one served without HTTPS. The
passkey stays in the browser profile (or the password manager) that made it,
and the page keeps its public key in that profile's local storage. If the
page loses that record, "Find it again from the wallet" picks the passkey
from the authenticator and keeps it if its signature verifies under the
wallet's owner key.

## What the page does

1. **Passkey.** `navigator.credentials.create` with ES256 only. The owner
   key is the 65-byte point (`0x04 ‖ x ‖ y`) at the end of the
   `getPublicKey()` SPKI.
2. **Fee payer.** A new testnet account from Friendbot, in memory. It pays
   for and sends the transactions; it authorizes nothing for the wallet.
3. **Deploy.** The page prints the `stellar contract deploy` command with
   the owner key, the guard and the policy.
4. **A wallet call.** The page builds the authorization entry itself: the
   wallet's address, a random nonce, the call as its root with nothing under
   it. The passkey signs the entry's signature payload as its WebAuthn
   challenge. The page checks the assertion as `__check_auth` will (user
   present; `clientDataJSON` starting with the challenge), converts the DER
   signature to r ‖ s with s in its low form, and simulates the call with
   the signed entry: a recording simulation does not run `__check_auth`.
5. **Send.** A separate step. The signature does not cover the envelope, so
   a prepared call is sent with the fee payer's sequence at that moment.

A call the guard refuses fails its simulation with the reason (for example
`#5 GateFlag`), so there is nothing to send. To put a refusal on chain,
prepare the call with the margin box ticked while the anchor passes, change
the anchor's (or the wallet's) state, then send it.

## Tests

```bash
npm test           # the signing code, with a software P-256 key
npm run fixture    # entries for the wallet's Rust test
```

- `test/passkey.test.mjs` runs against the SDK package and the browser
  bundle the page loads: the public key, DER to r ‖ s and low s, the checks
  `__check_auth` makes, the signature's map, and the payload the host will
  compute.
- `npm run fixture` writes entries signed by this code to
  `contracts/guarded-wallet/test_fixtures/`; the wallet's
  `src/js_fixture_test.rs` runs them through the real `__check_auth`.
- `test/e2e-testnet.mjs` does it all on testnet with a software passkey and
  throwaway keys: deploy, map, a payment that passes, a refused simulation,
  and a refusal sent on chain.

  ```bash
  node test/e2e-testnet.mjs <guarded_wallet.wasm> <AnchorGuard ID> <passing anchor> <refused anchor>
  ```

- `test/maintenance-testnet.mjs` does the same for an anchor with an
  announced maintenance window: a payment before it passes, one prepared
  before it and sent while it runs fails with `#3 Maintenance`.
  `scripts/rehearse-december.sh` runs it when given the wallet's wasm.

// Turns a WebAuthn passkey into a signature the guarded wallet accepts
// (contracts/guarded-wallet). No browser APIs and no SDK import here: the
// page passes the browser's assertion and the SDK in, and the Node tests do
// the same with a software P-256 key.

/** P-256 group order. */
const N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
const HALF_N = N >> 1n;

const PREFIX = '{"type":"webauthn.get","challenge":"';

export async function sha256(bytes) {
  return new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes));
}

export function toHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function fromHex(hex) {
  if (!/^([0-9a-f]{2})*$/i.test(hex)) throw new Error('not hex');
  return Uint8Array.from(hex.match(/../g) ?? [], (h) => parseInt(h, 16));
}

/** base64url without padding, as WebAuthn writes the challenge. */
export function base64url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64urlDecode(text) {
  const b = atob(text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

/**
 * The owner key the wallet takes: the uncompressed P-256 point
 * (0x04 ‖ x ‖ y, 65 bytes) at the end of the SubjectPublicKeyInfo that
 * `getPublicKey()` returns.
 */
export function publicKeyFromSpki(spki) {
  const bytes = new Uint8Array(spki);
  // A P-256 SPKI is 91 bytes: a 26-byte header (id-ecPublicKey, prime256v1)
  // and the 65-byte point.
  if (bytes.length !== 91) throw new Error(`expected a 91-byte P-256 SPKI, got ${bytes.length} bytes`);
  const oidP256 = [0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07];
  if (!toHex(bytes.subarray(0, 26)).includes(toHex(oidP256))) throw new Error('the key is not on P-256');
  const point = bytes.slice(26);
  if (point[0] !== 0x04) throw new Error('the point is not uncompressed');
  return point;
}

function readDerInteger(der, at) {
  if (der[at] !== 0x02) throw new Error('DER: expected an INTEGER');
  const len = der[at + 1];
  if (len < 1 || len > 33) throw new Error('DER: bad INTEGER length');
  let value = 0n;
  for (const b of der.subarray(at + 2, at + 2 + len)) value = (value << 8n) | BigInt(b);
  return { value, next: at + 2 + len };
}

function to32(value) {
  const out = new Uint8Array(32);
  for (let i = 31; i >= 0; i--) {
    out[i] = Number(value & 0xffn);
    value >>= 8n;
  }
  return out;
}

/**
 * The authenticator's DER signature as r ‖ s (32 bytes each), with s in its
 * low form: the host refuses s > n/2, and n − s is the same signature.
 */
export function derToCompactLowS(derSignature) {
  const der = new Uint8Array(derSignature);
  if (der[0] !== 0x30 || der[1] !== der.length - 2) throw new Error('DER: expected a SEQUENCE');
  const r = readDerInteger(der, 2);
  const s = readDerInteger(der, r.next);
  if (s.next !== der.length) throw new Error('DER: trailing bytes');
  if (r.value <= 0n || r.value >= N || s.value <= 0n || s.value >= N) throw new Error('DER: r or s out of range');
  const low = s.value > HALF_N ? N - s.value : s.value;
  const out = new Uint8Array(64);
  out.set(to32(r.value), 0);
  out.set(to32(low), 32);
  return out;
}

/**
 * The checks `__check_auth` makes before the signature, so a mismatch shows
 * here and not as a failed simulation: user present, and clientDataJSON
 * starting `{"type":"webauthn.get","challenge":"<payload>"`.
 */
export function checkAssertion({ authenticatorData, clientDataJSON }, payload) {
  const auth = new Uint8Array(authenticatorData);
  if (auth.length < 37) throw new Error('authenticator data is shorter than 37 bytes (wallet error #13)');
  if ((auth[32] & 0x01) === 0) throw new Error('the authenticator did not report the user present (wallet error #12)');
  const text = new TextDecoder().decode(clientDataJSON);
  const want = `${PREFIX}${base64url(payload)}"`;
  if (!text.startsWith(want)) {
    throw new Error(
      `clientDataJSON does not start with the payload as challenge (wallet error #11). ` +
        `A browser extension may have answered instead of the browser: ${text.slice(0, 120)}`,
    );
  }
}

/** The `PasskeySignature` struct as the contract decodes it: a map, keys in order. */
export function passkeySignatureScVal(sdk, { authenticatorData, clientDataJSON, signature }) {
  const { xdr } = sdk;
  const entry = (key, bytes) =>
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(key), val: sdk.nativeToScVal(new Uint8Array(bytes)) });
  return xdr.ScVal.scvMap([
    entry('authenticator_data', authenticatorData),
    entry('client_data_json', clientDataJSON),
    entry('signature', signature),
  ]);
}

/** A random non-negative i64 nonce for an authorization entry. */
export function randomNonce() {
  const b = globalThis.crypto.getRandomValues(new Uint8Array(8));
  b[0] &= 0x7f;
  return b.reduce((v, x) => (v << 8n) | BigInt(x), 0n);
}

/**
 * An unsigned authorization entry for `wallet.fn(args)` with the wallet as
 * the address to authorize, the shape `require_auth` on the wallet's own
 * address needs: the call itself is the root, with nothing under it (the
 * wallet pays the token as its direct caller).
 */
export function walletAuthEntry(sdk, { wallet, fn, args, nonce }) {
  const { xdr, Address } = sdk;
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({
        address: new Address(wallet).toScAddress(),
        nonce,
        signatureExpirationLedger: 0,
        signature: xdr.ScVal.scvVoid(),
      }),
    ),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        new xdr.InvokeContractArgs({
          contractAddress: new Address(wallet).toScAddress(),
          functionName: fn,
          args,
        }),
      ),
      subInvocations: [],
    }),
  });
}

/**
 * The entry's address credentials. The wallet takes the plain address form;
 * the address-bound forms of protocol 30 (CAP-71) sign another preimage.
 */
function addressCredentials(entry) {
  if (entry.credentials.type !== 'sorobanCredentialsAddress') {
    throw new Error(`unsupported credentials ${entry.credentials.type}: the page signs plain address credentials`);
  }
  return entry.credentials.address;
}

/** The 32 bytes the passkey must sign for `entry`, valid until `validUntil`. */
export async function signaturePayload(sdk, entry, validUntil, networkId) {
  const { xdr } = sdk;
  const creds = addressCredentials(entry);
  const preimage = xdr.HashIdPreimage.envelopeTypeSorobanAuthorization(
    new xdr.HashIdPreimageSorobanAuthorization({
      networkId,
      nonce: creds.nonce,
      signatureExpirationLedger: validUntil,
      invocation: entry.rootInvocation,
    }),
  );
  return sha256(preimage.toXDR());
}

/**
 * Signs `entry`: asks `assert(payload)` for a WebAuthn assertion of the
 * payload ({ authenticatorData, clientDataJSON, signature (DER) }), checks
 * it, and returns the entry with its expiration and `PasskeySignature` set,
 * with the payload and r ‖ s for the page to show.
 */
export async function signWalletEntry(sdk, entry, { validUntil, networkId, assert }) {
  const payload = await signaturePayload(sdk, entry, validUntil, networkId);
  const assertion = await assert(payload);
  checkAssertion(assertion, payload);
  const signature = derToCompactLowS(assertion.signature);
  const { xdr } = sdk;
  const creds = addressCredentials(entry);
  const signed = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({
        address: creds.address,
        nonce: creds.nonce,
        signatureExpirationLedger: validUntil,
        signature: passkeySignatureScVal(sdk, {
          authenticatorData: assertion.authenticatorData,
          clientDataJSON: assertion.clientDataJSON,
          signature,
        }),
      }),
    ),
    rootInvocation: entry.rootInvocation,
  });
  return { entry: signed, payload, signature };
}

/** `sha256(passphrase)`, the network id an authorization entry commits to. */
export function networkIdOf(passphrase) {
  return sha256(new TextEncoder().encode(passphrase));
}

/** The wallet's errors (contracts/guarded-wallet/src/lib.rs). */
export const WALLET_ERRORS = {
  1: 'Unknown: the anchor is not in the registry',
  2: 'Inactive: the anchor is deactivated or retired',
  3: 'Maintenance: the anchor announced a maintenance window now or soon',
  4: 'Withheld: no final card, or the card is older than the policy allows',
  5: 'GateFlag: a gate flag is set on the anchor',
  6: 'BelowConfidence',
  7: 'BelowScore',
  10: 'GuardUnavailable',
  11: 'ChallengeMismatch',
  12: 'UserNotPresent',
  13: 'BadAuthenticatorData',
  14: 'ApproveRefused',
  15: 'TooManyGuardedPayments',
  16: 'NoDestination: no address mapped for this anchor',
  17: 'InvalidAmount',
  18: 'AddressTaken: the address is mapped to another anchor',
};

/** "Error(Contract, #5)" in a host error, explained. */
export function explainError(text) {
  const m = /Error\(Contract, #(\d+)\)/.exec(text ?? '');
  if (!m) return null;
  return `#${m[1]} ${WALLET_ERRORS[m[1]] ?? '(not a wallet error: another contract refused)'}`;
}

// The page's signing code against a software passkey. Every test runs twice:
// with the SDK package Node imports, and with the browser bundle the page
// loads (dist/stellar-sdk.min.js, with its own Buffer), so plain Uint8Arrays
// are tested the way the browser passes them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createPublicKey, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import * as esm from '@stellar/stellar-sdk';
import {
  base64url,
  checkAssertion,
  derToCompactLowS,
  explainError,
  networkIdOf,
  passkeySignatureScVal,
  publicKeyFromSpki,
  randomNonce,
  sha256,
  signaturePayload,
  signWalletEntry,
  walletAuthEntry,
} from '../passkey.js';
import { contractCodes } from '../wallet-client.js';
import { softwarePasskey } from './authenticator.mjs';

// The UMD bundle the page loads, run as the browser runs it: it keeps its
// own Buffer and gets plain Uint8Arrays from the page.
const bundle = {};
new Function('exports', 'module', readFileSync(new URL('../node_modules/@stellar/stellar-sdk/dist/stellar-sdk.min.js', import.meta.url), 'utf8'))(
  bundle,
  { exports: bundle },
);
const N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
const WALLET = 'CA3D5KRYM6CB7OWQ6TWYRR3Z4T7GNZLKERYNZGGA5SOAOPIFY6YQGAXE';
const TESTNET = 'Test SDF Network ; September 2015';

function bigint(bytes) {
  return bytes.reduce((v, b) => (v << 8n) | BigInt(b), 0n);
}

function derOf(r, s) {
  const int = (v) => {
    let hex = v.toString(16);
    if (hex.length % 2) hex = '0' + hex;
    let bytes = Buffer.from(hex, 'hex');
    if (bytes[0] & 0x80) bytes = Buffer.concat([Buffer.from([0]), bytes]);
    return Buffer.concat([Buffer.from([0x02, bytes.length]), bytes]);
  };
  const body = Buffer.concat([int(r), int(s)]);
  return new Uint8Array(Buffer.concat([Buffer.from([0x30, body.length]), body]));
}

/** Does r ‖ s verify, as the host's secp256r1_verify would check it? */
function verifies(spki, assertion, compact) {
  const key = createPublicKey({ key: Buffer.from(spki), format: 'der', type: 'spki' });
  const hashOfClient = createHash('sha256').update(Buffer.from(assertion.clientDataJSON)).digest();
  const signed = Buffer.concat([Buffer.from(assertion.authenticatorData), hashOfClient]);
  return verify('sha256', signed, { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(compact));
}
test('the owner key is the 65-byte point of the SPKI', () => {
  const pk = softwarePasskey();
  const point = publicKeyFromSpki(pk.spki);
  assert.equal(point.length, 65);
  assert.equal(point[0], 0x04);
  const jwk = createPublicKey({ key: Buffer.from(pk.spki), format: 'der', type: 'spki' }).export({ format: 'jwk' });
  assert.equal(Buffer.from(point.subarray(1, 33)).toString('base64url'), jwk.x);
  assert.equal(Buffer.from(point.subarray(33)).toString('base64url'), jwk.y);
  assert.throws(() => publicKeyFromSpki(pk.spki.subarray(1)), /91-byte/);
});

test('DER becomes r ‖ s with a low s, and still verifies', async () => {
  const pk = softwarePasskey();
  for (let i = 0; i < 64; i++) {
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const a = await pk.assert(challenge);
    const compact = derToCompactLowS(a.signature);
    assert.equal(compact.length, 64);
    const s = bigint(compact.subarray(32));
    assert.ok(s <= N >> 1n, 's is low');
    assert.ok(verifies(pk.spki, a, compact));
    // The same signature with s replaced by n − s gives the same result.
    const r = bigint(compact.subarray(0, 32));
    const high = derToCompactLowS(derOf(r, N - s));
    assert.deepEqual(high, compact);
  }
});

test('short r and s are padded to 32 bytes', () => {
  const compact = derToCompactLowS(derOf(5n, 7n));
  assert.equal(compact[31], 5);
  assert.equal(compact[63], 7);
  assert.deepEqual(compact.subarray(0, 31), new Uint8Array(31));
  assert.throws(() => derToCompactLowS(derOf(0n, 7n)), /out of range/);
  assert.throws(() => derToCompactLowS(derOf(N, 7n)), /out of range/);
  assert.throws(() => derToCompactLowS(new Uint8Array([0x30, 0x02, 0x02, 0x00])), /DER/);
});

test('the assertion is checked as __check_auth checks it', async () => {
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const good = await softwarePasskey().assert(challenge);
  checkAssertion(good, challenge);
  const other = crypto.getRandomValues(new Uint8Array(32));
  assert.throws(() => checkAssertion(good, other), /#11/);
  const reordered = await softwarePasskey().assert(challenge, {
    clientData: JSON.stringify({ challenge: base64url(challenge), type: 'webauthn.get' }),
  });
  assert.throws(() => checkAssertion(reordered, challenge), /#11/);
  const absent = await softwarePasskey({ flags: 0x04 }).assert(challenge);
  assert.throws(() => checkAssertion(absent, challenge), /#12/);
  assert.throws(() => checkAssertion({ ...good, authenticatorData: good.authenticatorData.subarray(0, 36) }, challenge), /#13/);
});

test('contract errors are explained', () => {
  assert.match(explainError('HostError: Error(Contract, #5)'), /GateFlag/);
  assert.match(explainError('Error(Contract, #3)\n...'), /Maintenance/);
  assert.equal(explainError('Error(Auth, InvalidAction)'), null);
});

test('a failed transaction\'s reason is read from its diagnostic events', () => {
  for (const sdk of [esm, bundle]) {
    const { xdr } = sdk;
    const event = (error) =>
      new xdr.DiagnosticEvent({
        inSuccessfulContractCall: false,
        event: new xdr.ContractEvent({
          ext: xdr.ExtensionPoint.v0(),
          contractId: null,
          type: xdr.ContractEventType.diagnostic,
          body: xdr.ContractEventBody.v0(
            new xdr.ContractEventV0({ topics: [xdr.ScVal.scvSymbol('host_fn_failed'), xdr.ScVal.scvError(error)], data: xdr.ScVal.scvVoid() }),
          ),
        }),
      });
    assert.deepEqual(contractCodes({ diagnosticEventsXdr: [event(xdr.ScError.sceContract(7))] }), ['7']);
  }
  assert.deepEqual(contractCodes({ error: 'HostError: Error(Contract, #5)' }), ['5']);
  assert.deepEqual(contractCodes({ status: 'SUCCESS', amount: 7n }), []);
  assert.deepEqual(contractCodes(undefined), []);
});

for (const [name, sdk] of [
  ['package', esm],
  ['browser bundle', bundle],
]) {
  test(`${name}: the signature is the PasskeySignature map, keys in order`, () => {
    const v = passkeySignatureScVal(sdk, {
      authenticatorData: new Uint8Array([1, 2]),
      clientDataJSON: new Uint8Array([3]),
      signature: new Uint8Array(64).fill(9),
    });
    const back = esm.xdr.ScVal.fromXDR(v.toXDR('base64'), 'base64');
    assert.equal(back.type, 'scvMap');
    assert.deepEqual(
      back.map.map((e) => String(e.key.sym)),
      ['authenticator_data', 'client_data_json', 'signature'],
    );
    assert.deepEqual(new Uint8Array(back.map[2].val.bytes.value), new Uint8Array(64).fill(9));
  });

  test(`${name}: a signed entry carries the payload the host will compute`, async () => {
    const pk = softwarePasskey();
    const args = [esm.nativeToScVal('ref1', { type: 'symbol' })].map((v) => sdk.xdr.ScVal.fromXDR(v.toXDR()));
    const entry = walletAuthEntry(sdk, { wallet: WALLET, fn: 'remove_destination', args, nonce: randomNonce() });
    const networkId = await networkIdOf(TESTNET);
    let asked;
    const { entry: signedEntry, payload, signature } = await signWalletEntry(sdk, entry, {
      validUntil: 123456,
      networkId,
      assert: async (p) => {
        asked = p;
        return pk.assert(p);
      },
    });
    assert.deepEqual(payload, asked);
    // Recompute from the XDR as sent, with the SDK's own preimage builder.
    const sent = esm.xdr.SorobanAuthorizationEntry.fromXDR(signedEntry.toXDR('base64'), 'base64');
    assert.equal(sent.credentials.address.signatureExpirationLedger, 123456);
    const preimage = esm.buildAuthorizationEntryPreimage
      ? esm.buildAuthorizationEntryPreimage(sent, 123456, TESTNET)
      : null;
    const again = await signaturePayload(esm, sent, 123456, await networkIdOf(TESTNET));
    assert.deepEqual(again, payload);
    if (preimage) assert.deepEqual(new Uint8Array(esm.hash(preimage.toXDR())), payload);
    // The stored signature verifies over what the authenticator signed.
    const sig = sent.credentials.address.signature.map;
    const assertion = {
      authenticatorData: new Uint8Array(sig[0].val.bytes.value),
      clientDataJSON: new Uint8Array(sig[1].val.bytes.value),
    };
    assert.deepEqual(new Uint8Array(sig[2].val.bytes.value), signature);
    assert.ok(verifies(pk.spki, assertion, signature));
    assert.deepEqual(networkId, await sha256(new TextEncoder().encode(TESTNET)));
  });
}

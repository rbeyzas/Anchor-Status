// Writes authorization entries signed by the page's own code
// (passkey.js) with a software passkey, for the wallet's Rust test
// (contracts/guarded-wallet/src/js_fixture_test.rs) to run through the real
// `__check_auth`. Run: npm run fixture.
import { writeFileSync } from 'node:fs';
import * as sdk from '@stellar/stellar-sdk';
import { networkIdOf, publicKeyFromSpki, randomNonce, signWalletEntry, toHex, walletAuthEntry } from '../passkey.js';
import { softwarePasskey } from './authenticator.mjs';

const PASSPHRASE = sdk.Networks.TESTNET;
const EXPIRATION = 100;
const random32 = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32)));

const passkey = softwarePasskey();
const wallet = sdk.StrKey.encodeContract(random32());
const token = sdk.StrKey.encodeContract(random32());
const desk = sdk.Keypair.random().publicKey();
const networkId = await networkIdOf(PASSPHRASE);
const anchor = sdk.nativeToScVal('ref1', { type: 'symbol' });

async function signed(fn, args, tamper) {
  const entry = walletAuthEntry(sdk, { wallet, fn, args, nonce: randomNonce() });
  const { entry: out } = await signWalletEntry(sdk, entry, {
    validUntil: EXPIRATION,
    networkId,
    assert: async (payload) => {
      const a = await passkey.assert(payload);
      // The origin, after the challenge: the prefix still matches, the
      // signature no longer does.
      if (tamper) a.clientDataJSON[a.clientDataJSON.length - 3] ^= 1;
      return a;
    },
  });
  return out.toXDR('base64');
}

const lines = {
  network_passphrase: PASSPHRASE,
  expiration: EXPIRATION,
  owner_key: toHex(publicKeyFromSpki(passkey.spki)),
  wallet,
  token,
  anchor: 'ref1',
  desk,
  amount: 250,
  tampered_set_destination: await signed('set_destination', [anchor, sdk.nativeToScVal(sdk.Address.fromString(desk))], true),
  set_destination: await signed('set_destination', [anchor, sdk.nativeToScVal(sdk.Address.fromString(desk))]),
  withdraw: await signed('withdraw', [
    sdk.nativeToScVal(sdk.Address.fromString(token)),
    anchor,
    sdk.nativeToScVal(250n, { type: 'i128' }),
  ]),
};

const out = new URL('../../../contracts/guarded-wallet/test_fixtures/js-signed-entries.txt', import.meta.url);
writeFileSync(
  out,
  '# Written by demo/passkey-wallet (npm run fixture): entries signed by the\n' +
    "# page's code with a software P-256 key. Read by src/js_fixture_test.rs.\n" +
    Object.entries(lines)
      .map(([k, v]) => `${k}=${v}`)
      .join('\n') +
    '\n',
);
console.log(`wrote ${out.pathname}`);

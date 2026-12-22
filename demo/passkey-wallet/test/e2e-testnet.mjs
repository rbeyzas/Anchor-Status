// End to end on testnet with the page's own code (passkey.js,
// wallet-client.js) and a software passkey instead of the browser's:
// deploys a throwaway wallet, maps two anchors, pays the one the guard
// passes, and shows what the network does with the one it refuses:
//   1. its simulation (does a failed simulation give a footprint?);
//   2. a withdrawal prepared while the anchor passes, sent after the
//      wallet's own policy has made it fail (what a refused transaction
//      leaves on chain).
// Every key is new and thrown away; nothing is written to disk.
//
//   node test/e2e-testnet.mjs <guarded_wallet.wasm> <guard C…> <passing anchor> <refused anchor>
import { readFileSync } from 'node:fs';
import * as sdk from '@stellar/stellar-sdk';
import { publicKeyFromSpki } from '../passkey.js';
import { makeClient, safeJson } from '../wallet-client.js';
import { softwarePasskey } from './authenticator.mjs';

const [wasmPath, guard, passing, refused] = process.argv.slice(2);
if (!refused) {
  console.error('usage: node test/e2e-testnet.mjs <guarded_wallet.wasm> <guard C…> <passing anchor> <refused anchor>');
  process.exit(2);
}
const RPC = process.env.SOROBAN_RPC_URL ?? 'https://soroban-testnet.stellar.org';
const FRIENDBOT = 'https://friendbot.stellar.org';
const { Address, Keypair, Operation, TransactionBuilder, BASE_FEE, Networks, nativeToScVal, xdr } = sdk;
const c = makeClient(sdk, { rpcUrl: RPC, passphrase: Networks.TESTNET });
const passkey = softwarePasskey();
const sym = (s) => nativeToScVal(s, { type: 'symbol' });
const addr = (a) => nativeToScVal(Address.fromString(a));
const i128 = (n) => nativeToScVal(BigInt(n), { type: 'i128' });
const ok = (cond, what) => {
  if (!cond) throw new Error(`not as it must be: ${what}`);
  console.log(`  ok: ${what}`);
};

async function friendbot(kp) {
  const res = await fetch(`${FRIENDBOT}?addr=${kp.publicKey()}`);
  if (!res.ok) throw new Error(`friendbot ${res.status}`);
  return kp;
}

async function asSource(payer, op) {
  const account = await c.server.getAccount(payer.publicKey());
  const raw = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET }).addOperation(op).setTimeout(300).build();
  const tx = await c.server.prepareTransaction(raw);
  tx.sign(payer);
  const sent = await c.server.sendTransaction(tx);
  if (sent.status === 'ERROR') throw new Error(`send: ${safeJson(sent.errorResult)}`);
  const res = await c.server.pollTransaction(sent.hash, { attempts: 30 });
  if (res.status !== 'SUCCESS') throw new Error(`${sent.hash}: ${res.status}`);
  return res;
}

async function walletCall(payer, wallet, fn, args, opts = {}) {
  return c.prepareWalletCall({ wallet, fn, args, feePayer: payer.publicKey(), validFor: 720, assert: (p) => passkey.assert(p), ...opts });
}

async function sendPrepared(r, payer, label) {
  if (!r.ok) throw new Error(`${label}: simulation refused: ${r.explained ?? r.error}`);
  const sent = await c.send(r.prepared, payer);
  console.log(`  ${label}: ${sent.status} ${sent.hash} (${r.cost.instructions} instructions, fee ${r.cost.resourceFee})`);
  return sent;
}

const balance = (who) => c.read(c.nativeToken, 'balance', [addr(who)]);

console.log('1. Fee payer and payment desk from Friendbot');
const payer = await friendbot(Keypair.random());
const desk = await friendbot(Keypair.random());
const refusedDesk = Keypair.random().publicKey(); // never paid
console.log(`  payer ${payer.publicKey()}\n  desk ${desk.publicKey()}`);

console.log('2. Deploy the wallet with the software passkey as owner');
const ownerKey = publicKeyFromSpki(passkey.spki);
const policy = await c.read(guard, 'default_policy', [nativeToScVal(60, { type: 'u32' }), nativeToScVal(50, { type: 'u32' })]);
const policyVal = (p) =>
  nativeToScVal(p, {
    type: {
      blocked_flags: ['symbol', 'u32'],
      maintenance_margin: ['symbol', 'u64'],
      max_card_age: ['symbol', 'u64'],
      min_confidence: ['symbol', 'u32'],
      min_score: ['symbol', 'u32'],
    },
  });
const wasm = readFileSync(wasmPath);
const upload = await asSource(payer, Operation.uploadContractWasm({ wasm }));
const wasmHash = sdk.scValToNative(upload.returnValue);
const created = await asSource(
  payer,
  Operation.createCustomContract({
    address: Address.fromString(payer.publicKey()),
    wasmHash,
    salt: Buffer.from(crypto.getRandomValues(new Uint8Array(32))),
    constructorArgs: [nativeToScVal(ownerKey), addr(guard), policyVal(policy)],
  }),
);
const wallet = Address.fromScAddress(created.returnValue.address).toString();
console.log(`  wallet ${wallet}`);
ok(Buffer.from(await c.read(wallet, 'get_owner_key')).equals(Buffer.from(ownerKey)), 'the owner key is the passkey');

console.log('3. Fund the wallet: 20 XLM');
await asSource(
  payer,
  Operation.invokeContractFunction({ contract: c.nativeToken, function: 'transfer', args: [addr(payer.publicKey()), addr(wallet), i128(200_000_000)] }),
);
ok((await balance(wallet)) === 200_000_000n, 'the wallet holds 20 XLM');

console.log('4. Map both anchors, signed with the passkey');
await sendPrepared(await walletCall(payer, wallet, 'set_destination', [sym(passing), addr(desk.publicKey())]), payer, `set_destination(${passing})`);
await sendPrepared(await walletCall(payer, wallet, 'set_destination', [sym(refused), addr(refusedDesk)]), payer, `set_destination(${refused})`);
ok((await c.read(wallet, 'get_destination', [sym(passing)])) === desk.publicKey(), 'the passing anchor is mapped');

console.log(`5. Pay ${passing}: 1 XLM`);
const before = await balance(desk.publicKey());
const paid = await sendPrepared(await walletCall(payer, wallet, 'withdraw', [addr(c.nativeToken), sym(passing), i128(10_000_000)]), payer, `withdraw(${passing})`);
ok(paid.status === 'SUCCESS', 'the payment succeeded');
ok((await balance(desk.publicKey())) - before === 10_000_000n, 'the desk got 1 XLM');

console.log(`6. Pay ${refused}: the simulation`);
const r = await walletCall(payer, wallet, 'withdraw', [addr(c.nativeToken), sym(refused), i128(10_000_000)]);
ok(!r.ok, `the simulation refuses: ${r.explained}`);
console.log(`  simulation keys: ${Object.keys(r.simulation).join(', ')}`);
console.log(`  footprint in the failed simulation: ${'transactionData' in r.simulation ? 'yes' : 'no'}`);

console.log(`7. A refusal on chain: prepared while ${passing} passes, sent after the wallet's policy makes it fail`);
const later = await walletCall(payer, wallet, 'withdraw', [addr(c.nativeToken), sym(passing), i128(10_000_000)], { margin: true });
ok(later.ok, 'prepared while it passes (with margin)');
const strict = { ...policy, min_score: 101 };
await sendPrepared(await walletCall(payer, wallet, 'set_policy', [policyVal(strict)]), payer, 'set_policy(min_score 101)');
const desk2 = await balance(desk.publicKey());
const sentLater = await c.send(later.prepared, payer);
console.log(`  sent: ${sentLater.status} ${sentLater.hash}; contract codes found in the result: ${sentLater.codes.join(', ') || 'none'}`);
console.log(`  result keys: ${Object.keys(sentLater.detail ?? {}).join(', ')}`);
console.log(`  detail: ${safeJson(sentLater.detail).slice(0, 1500)}`);
ok(sentLater.status !== 'SUCCESS', 'the refused payment did not succeed');
ok((await balance(desk.publicKey())) === desk2, 'the desk got nothing');

console.log(`\nwallet ${wallet}\nrefused tx https://stellar.expert/explorer/testnet/tx/${sentLater.hash}`);

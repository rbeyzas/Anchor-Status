// End to end on testnet with the page's own code (passkey.js,
// wallet-client.js) and a software passkey instead of the browser's:
// deploys a throwaway wallet, maps two anchors, pays the one the guard
// passes, and shows what the network does with the one it refuses:
//   1. its simulation (does a failed simulation give a footprint?);
//   2. a withdrawal prepared while the anchor passes, sent after the
//      wallet's own policy has made it fail (what a refused transaction
//      leaves on chain).
//
//   node test/e2e-testnet.mjs <guarded_wallet.wasm> <guard C…> <passing anchor> <refused anchor>
import { Keypair } from '@stellar/stellar-sdk';
import { balance, fundedAccount, ok, policyVal, recordCost, throwawayWallet, XLM } from './testnet-wallet.mjs';

const [wasmPath, guard, passing, refused] = process.argv.slice(2);
if (!refused) {
  console.error('usage: node test/e2e-testnet.mjs <guarded_wallet.wasm> <guard C…> <passing anchor> <refused anchor>');
  process.exit(2);
}

console.log('1. Fee payer and payment desk from Friendbot, the wallet and 20 XLM');
const [payer, deskKey] = await Promise.all([fundedAccount(), fundedAccount()]);
const desk = deskKey.publicKey();
const w = await throwawayWallet({ wasmPath, guard, payer });

console.log('2. Map both anchors, signed with the passkey');
await w.map(passing, desk);
await w.map(refused, Keypair.random().publicKey()); // never paid

console.log(`3. Pay ${passing}: 1 XLM`);
const before = await balance(desk);
const payment = await w.pay(passing, 1n);
const paid = await w.send(payment, `withdraw(${passing})`);
ok(paid.status === 'SUCCESS' && (await balance(desk)) - before === XLM, 'the desk got 1 XLM');
recordCost('wallet withdraw (passkey, AnchorGuard)', payment.cost);

console.log(`4. Pay ${refused}: the simulation`);
const r = await w.pay(refused, 1n);
ok(!r.ok, `the simulation refuses: ${r.explained}`);
console.log(`  footprint in the failed simulation: ${'transactionData' in r.simulation ? 'yes' : 'no'}`);

console.log(`5. A refusal on chain: prepared while ${passing} passes, sent after the wallet's policy makes it fail`);
const later = await w.pay(passing, 1n, { margin: true });
ok(later.ok, 'prepared while it passes (with margin)');
await w.send(await w.prepare('set_policy', [policyVal({ ...w.policy, min_score: 101 })]), 'set_policy(min_score 101)');
const held = await balance(desk);
const sent = await w.send(later, `withdraw(${passing})`);
ok(sent.status === 'FAILED' && sent.codes.join() === '7', 'the refused payment failed with #7 BelowScore');
ok((await balance(desk)) === held, 'the desk got nothing');

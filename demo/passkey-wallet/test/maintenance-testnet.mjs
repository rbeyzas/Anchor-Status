// The demo's refused payment, on testnet: an anchor announced a maintenance
// window; a payment to it passes before the window, a second one is
// prepared before it and sent while it runs, and must fail on chain with
// #3 Maintenance. Uses the page's own code with a software passkey.
// scripts/rehearse-december.sh runs it inside its maintenance step.
//
//   node test/maintenance-testnet.mjs <guarded_wallet.wasm> <guard C…> <registry C…> <anchor>
//
// The window must be announced and not yet running; the two payments need
// about a minute before it starts.
import { balance, client, fundedAccount, ok, policyVal, recordCost, sym, throwawayWallet, XLM } from './testnet-wallet.mjs';

const [wasmPath, guard, registry, anchor] = process.argv.slice(2);
if (!anchor) {
  console.error('usage: node test/maintenance-testnet.mjs <guarded_wallet.wasm> <guard C…> <registry C…> <anchor>');
  process.exit(2);
}
const now = () => Math.floor(Date.now() / 1000);
const window = await client.read(registry, 'get_maintenance', [sym(anchor)]);
ok(window && !window.cancelled && Number(window.starts_at) > now(), `${anchor} has an upcoming window`);
const starts = Number(window.starts_at);
console.log(`  it starts in ${starts - now()} s`);

const [payer, deskKey] = await Promise.all([fundedAccount(), fundedAccount()]);
const desk = deskKey.publicKey();
const w = await throwawayWallet({ wasmPath, guard, payer });
await w.map(anchor, desk);

const before = await balance(desk);
const payment = await w.pay(anchor, 1n);
const paid = await w.send(payment, `withdraw(${anchor}) before the window`);
ok(paid.status === 'SUCCESS' && (await balance(desk)) - before === XLM, 'the desk got 1 XLM');
recordCost('wallet withdraw (passkey, AnchorGuard)', payment.cost);

const later = await w.pay(anchor, 1n, { margin: true });
ok(later.ok && now() < starts, 'a second payment is prepared before the window starts');

// The contract compares the ledger's time, not this clock: wait until a
// ledger past the start answers.
console.log(`  waiting for the window: ${Math.max(0, starts - now())} s`);
await new Promise((r) => setTimeout(r, Math.max(0, starts - now()) * 1000));
const deadline = Date.now() + 90_000;
for (;;) {
  const refusal = await client.read(guard, 'check', [sym(anchor), policyVal(w.policy)]).then(
    () => null,
    (e) => e.message,
  );
  if (refusal?.includes('#3 ')) break;
  if (refusal) throw new Error(`the guard refuses for another reason: ${refusal}`);
  if (Date.now() > deadline) throw new Error('the guard still passes the anchor 90 s after the window started');
  await new Promise((r) => setTimeout(r, 2000));
}
const held = await balance(desk);
const sent = await w.send(later, `withdraw(${anchor}) during the window`);
ok(sent.status === 'FAILED' && sent.codes.join() === '3', 'the payment failed on chain with #3 Maintenance');
ok((await balance(desk)) === held, 'the desk got nothing');

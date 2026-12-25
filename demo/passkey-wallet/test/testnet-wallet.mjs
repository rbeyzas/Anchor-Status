// A throwaway guarded wallet on testnet, owned by a software passkey: what
// the testnet scripts share. Every key is new; nothing is written to disk.
import { appendFileSync, readFileSync } from 'node:fs';
import * as sdk from '@stellar/stellar-sdk';
import { publicKeyFromSpki } from '../passkey.js';
import { makeClient, safeJson } from '../wallet-client.js';
import { softwarePasskey } from './authenticator.mjs';

const RPC = process.env.SOROBAN_RPC_URL ?? 'https://soroban-testnet.stellar.org';
const FRIENDBOT = 'https://friendbot.stellar.org';
const { Address, Keypair, Operation, TransactionBuilder, BASE_FEE, Networks, nativeToScVal } = sdk;

export const client = makeClient(sdk, { rpcUrl: RPC, passphrase: Networks.TESTNET });
export const sym = (s) => nativeToScVal(s, { type: 'symbol' });
export const addr = (a) => nativeToScVal(Address.fromString(a));
export const i128 = (n) => nativeToScVal(BigInt(n), { type: 'i128' });
export const XLM = 10_000_000n;
export const balance = (who) => client.read(client.nativeToken, 'balance', [addr(who)]);

export const policyVal = (p) =>
  nativeToScVal(p, {
    type: {
      blocked_flags: ['symbol', 'u32'],
      maintenance_margin: ['symbol', 'u64'],
      max_card_age: ['symbol', 'u64'],
      min_confidence: ['symbol', 'u32'],
      min_score: ['symbol', 'u32'],
    },
  });

export function ok(cond, what) {
  if (!cond) throw new Error(`not as it must be: ${what}`);
  console.log(`  ok: ${what}`);
}

export async function fundedAccount() {
  const kp = Keypair.random();
  const res = await fetch(`${FRIENDBOT}?addr=${kp.publicKey()}`);
  if (!res.ok) throw new Error(`friendbot ${res.status}`);
  return kp;
}

async function asSource(payer, op) {
  const account = await client.server.getAccount(payer.publicKey());
  const raw = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET }).addOperation(op).setTimeout(300).build();
  const tx = await client.server.prepareTransaction(raw);
  tx.sign(payer);
  const sent = await client.server.sendTransaction(tx);
  if (sent.status === 'ERROR') throw new Error(`send: ${safeJson(sent.errorResult)}`);
  const res = await client.server.pollTransaction(sent.hash, { attempts: 30 });
  if (res.status !== 'SUCCESS') throw new Error(`${sent.hash}: ${res.status}`);
  return res;
}

/**
 * Deploys the wallet with a new software passkey as its owner and the
 * guard's default_policy(60, 50), and sends it `xlm` XLM.
 * Returns { wallet, policy, prepare, send, pay, map }.
 */
export async function throwawayWallet({ wasmPath, guard, payer, xlm = 20n }) {
  const passkey = softwarePasskey();
  const ownerKey = publicKeyFromSpki(passkey.spki);
  const u32 = (n) => nativeToScVal(n, { type: 'u32' });
  const policy = await client.read(guard, 'default_policy', [u32(60), u32(50)]);
  const upload = await asSource(payer, Operation.uploadContractWasm({ wasm: readFileSync(wasmPath) }));
  const created = await asSource(
    payer,
    Operation.createCustomContract({
      address: Address.fromString(payer.publicKey()),
      wasmHash: sdk.scValToNative(upload.returnValue),
      salt: Buffer.from(crypto.getRandomValues(new Uint8Array(32))),
      constructorArgs: [nativeToScVal(ownerKey), addr(guard), policyVal(policy)],
    }),
  );
  const wallet = Address.fromScAddress(created.returnValue.address).toString();
  console.log(`  wallet ${wallet}`);
  ok(Buffer.from(await client.read(wallet, 'get_owner_key')).equals(Buffer.from(ownerKey)), 'the owner key is the passkey');
  await asSource(
    payer,
    Operation.invokeContractFunction({
      contract: client.nativeToken,
      function: 'transfer',
      args: [addr(payer.publicKey()), addr(wallet), i128(xlm * XLM)],
    }),
  );
  ok((await balance(wallet)) === xlm * XLM, `the wallet holds ${xlm} XLM`);

  const prepare = (fn, args, opts = {}) =>
    client.prepareWalletCall({ wallet, fn, args, feePayer: payer.publicKey(), validFor: 720, assert: (p) => passkey.assert(p), ...opts });
  /** Sends a prepared call; prints its hash, and its cost for the table. */
  async function send(r, label) {
    if (!r.ok) throw new Error(`${label}: simulation refused: ${r.explained ?? r.error}`);
    const sent = await client.send(r.prepared, payer);
    console.log(`  ${label}: ${sent.status} tx ${sent.hash}`);
    return sent;
  }
  const pay = (anchor, xlmAmount, opts) => prepare('withdraw', [addr(client.nativeToken), sym(anchor), i128(xlmAmount * XLM)], opts);
  const map = async (anchor, to) => {
    const sent = await send(await prepare('set_destination', [sym(anchor), addr(to)]), `set_destination(${anchor})`);
    ok(sent.status === 'SUCCESS' && (await client.read(wallet, 'get_destination', [sym(anchor)])) === to, `${anchor} is mapped`);
  };
  return { wallet, policy, prepare, send, pay, map };
}

/** One row of a rehearsal's cost table: label, instructions, bytes
 * written, resource fee. Only when COSTS_OUT names its file. */
export function recordCost(label, cost) {
  console.log(`  cost of ${label}: ${cost.instructions} instructions, ${cost.writeBytes} bytes written, fee ${cost.resourceFee} stroops`);
  if (process.env.COSTS_OUT) appendFileSync(process.env.COSTS_OUT, `${label}\t${cost.instructions}\t${cost.writeBytes}\t${cost.resourceFee}\n`);
}

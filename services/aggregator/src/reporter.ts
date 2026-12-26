// The keys and the on-chain application of an external reporter server
// (reporter-kit/README.md). Its operator runs these through the
// `anchor-reporter` command, never by hand.
//
//   npm run reporter -- init      create the reporter key if there is none,
//                                 fund it on testnet, print its address
//   npm run reporter -- status    address, balance, application, authorization
//   npm run reporter -- apply     apply_reporter for RealMainnet
//   npm run reporter -- authorized   exit code 0 once the admins approved it
//
// The secret is written to the .env and never printed.
import fs from 'node:fs';
import { contract, Keypair } from '@stellar/stellar-sdk';
import { config } from './config.js';
import { writeDocument } from './evidence.js';
import { METHODOLOGY_VERSION } from './scoring/constants.js';
import { parseMinConfidence } from './scoring/publisher.js';

export const KEY_NAME = 'REPORTER_MAINNET_SECRET_KEY';
export const APPLICATION_SCHEMA = 'anchor-status/reporter-application/v1';

/** `text` with the line `name=value` set: replaced where it is, else added. */
export function withEnvLine(text: string, name: string, value: string): string {
  const line = new RegExp(`^${name}=.*$`, 'm');
  if (line.test(text)) return text.replace(line, () => `${name}=${value}`);
  return `${text}${text === '' || text.endsWith('\n') ? '' : '\n'}${name}=${value}\n`;
}

/** The value of `name` in an env file's text, '' when absent or empty. */
export const envValue = (text: string, name: string) => new RegExp(`^${name}=(.*)$`, 'm').exec(text)?.[1].trim() ?? '';

/** The reporter key in the env file, created there if it has none. A key
 * that is already there is never replaced: the reporter is that key. */
export function ensureKey(envPath: string): { address: string; created: boolean } {
  const text = fs.readFileSync(envPath, 'utf-8');
  const existing = envValue(text, KEY_NAME);
  if (existing) return { address: Keypair.fromSecret(existing).publicKey(), created: false };
  const keypair = Keypair.random();
  const tmp = `${envPath}.tmp`;
  fs.writeFileSync(tmp, withEnvLine(text, KEY_NAME, keypair.secret()), { mode: 0o600 });
  fs.renameSync(tmp, envPath);
  return { address: keypair.publicKey(), created: true };
}

/** What the application's metadata_hash is the SHA-256 of. Everything in it
 * is public; it says nothing about who runs the server. */
export function applicationDocument(o: { reporter: string; publicUrl: string; commit: string; minConfidence: number }): Record<string, unknown> {
  const base = o.publicUrl.replace(/\/+$/, '');
  return {
    schema: APPLICATION_SCHEMA,
    reporter: o.reporter,
    source_type: 'RealMainnet',
    evidence_url: `${base}/evidence/`,
    shadow_cards_url: `${base}/shadow-cards.jsonl`,
    methodology_version: METHODOLOGY_VERSION,
    min_card_confidence: o.minConfidence,
    code: { repository: 'https://github.com/rbeyzas/Anchor-Status', commit: o.commit },
  };
}

const HORIZON = (process.env.HORIZON_TESTNET_URL ?? 'https://horizon-testnet.stellar.org').replace(/\/$/, '');
const FRIENDBOT = (process.env.FRIENDBOT_URL ?? 'https://friendbot.stellar.org').replace(/\/$/, '');

/** The account's XLM, null when it does not exist yet. */
async function balance(address: string): Promise<string | null> {
  const res = await fetch(`${HORIZON}/accounts/${address}`, { signal: AbortSignal.timeout(20_000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Horizon answered ${res.status}`);
  const { balances } = (await res.json()) as { balances: { asset_type: string; balance: string }[] };
  return balances.find((b) => b.asset_type === 'native')?.balance ?? '0';
}

function reporterKey(): Keypair {
  const secret = config.optionalReporterSecret('RealMainnet');
  if (!secret) throw new Error('this server has no reporter key yet: run the installer again');
  return Keypair.fromSecret(secret);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function oracleClient(signer?: Keypair): Promise<any> {
  return contract.Client.from({
    contractId: config.performanceOracleContractId(),
    networkPassphrase: config.networkPassphrase,
    rpcUrl: config.rpcUrl,
    ...(signer ? { publicKey: signer.publicKey(), signTransaction: new contract.KeypairSigner(signer, config.networkPassphrase) } : {}),
  });
}

type State = 'authorized' | 'applied' | 'not applied' | 'applications not open yet';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function stateOf(oracle: any, address: string): Promise<State> {
  const reporters = (await oracle.get_reporters({ source_type: { tag: 'RealMainnet', values: undefined } })).result as string[];
  if (reporters.includes(address)) return 'authorized';
  if (typeof oracle.apply_reporter !== 'function') return 'applications not open yet';
  const waiting = (await oracle.get_applications()).result as { reporter: string }[];
  return waiting.some((a) => a.reporter === address) ? 'applied' : 'not applied';
}

async function init() {
  const envPath = process.env.REPORTER_ENV_PATH;
  if (!envPath) throw new Error('REPORTER_ENV_PATH is not set');
  const { address, created } = ensureKey(envPath);
  console.log(created ? 'A new reporter key was created on this server.' : 'This server already has its reporter key; it was kept.');
  if ((await balance(address)) === null) {
    const res = await fetch(`${FRIENDBOT}?addr=${address}`, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok && (await balance(address)) === null) throw new Error(`Friendbot could not fund ${address} (HTTP ${res.status}); run the installer again later`);
    console.log('It was funded with testnet XLM, which has no value.');
  }
  console.log(`Reporter address: ${address}`);
}

async function status() {
  const address = reporterKey().publicKey();
  console.log(`Reporter address: ${address}`);
  const xlm = await balance(address).catch((err: Error) => `unknown (${err.message})`);
  console.log(`Balance:          ${xlm === null ? 'the account is not funded yet' : `${xlm} testnet XLM`}`);
  console.log(`Application:      ${await stateOf(await oracleClient(), address)}`);
}

async function apply() {
  const key = reporterKey();
  const address = key.publicKey();
  const publicUrl = process.env.REPORTER_PUBLIC_URL;
  if (!publicUrl) throw new Error('REPORTER_PUBLIC_URL is not set in the .env');
  const oracle = await oracleClient(key);
  const state = await stateOf(oracle, address);
  if (state === 'authorized') return console.log('This reporter is already authorized; there is nothing to apply for.');
  if (state === 'applications not open yet') throw new Error('the contract does not take applications yet; try again after its upgrade');

  const doc = applicationDocument({
    reporter: address,
    publicUrl,
    commit: process.env.REPORTER_COMMIT ?? 'unknown',
    minConfidence: parseMinConfidence(process.env.MIN_CARD_CONFIDENCE),
  });
  // Served with the evidence, under its own hash, so anyone can read it.
  const hash = writeDocument(config.evidenceDir, doc);

  const tx = await oracle.apply_reporter({
    reporter: address,
    source_type: { tag: 'RealMainnet', values: undefined },
    metadata_hash: Buffer.from(hash, 'hex'),
  });
  const sent = await tx.signAndSend();
  console.log(`Applied as ${address}`);
  console.log(`Transaction: https://stellar.expert/explorer/testnet/tx/${sent.sendTransactionResponse?.hash ?? '?'}`);
  console.log(`Described by: ${publicUrl.replace(/\/+$/, '')}/evidence/${hash}.json`);
}

async function authorized() {
  const state = await stateOf(await oracleClient(), reporterKey().publicKey());
  if (state !== 'authorized') {
    console.error(`Not authorized yet (${state}).`);
    process.exitCode = 1;
  }
}

if (process.argv[1]?.endsWith('reporter.ts')) {
  const commands: Record<string, () => Promise<unknown>> = { init, status, apply, authorized };
  const run = commands[process.argv[2] ?? ''];
  if (!run) {
    console.error(`usage: npm run reporter -- ${Object.keys(commands).join('|')}`);
    process.exitCode = 2;
  } else {
    await run().catch((err: Error) => {
      console.error(err.message.split('\n')[0]);
      process.exitCode = 1;
    });
  }
}

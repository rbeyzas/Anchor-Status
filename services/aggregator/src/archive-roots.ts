// Every round (`npm run archive-roots`): for each finished UTC day of the
// last ARCHIVE_ROOT_LOOKBACK_DAYS (default 7), write the day's manifest
// (evidence/days/<day>.json, served with the documents) and commit its
// Merkle root on-chain if this reporter has none for that day yet. A missed
// day is therefore committed late by the next round that runs. See
// archive.ts for the tree.
//
// One root per server, signed with its RealMainnet reporter key (the
// RealTestnet one on a host that has only that). A secondary host commits
// only once it publishes (SECONDARY_PUBLISH=true); before that, and against
// an oracle without commit_archive_root, it only writes the manifests.
//
//   npm run archive-roots -- --dry-run   prints the roots; writes and sends nothing
import { contract, Keypair } from '@stellar/stellar-sdk';
import { dateOf, dayManifest, dayOf } from './archive.js';
import { config } from './config.js';

const LOOKBACK = Math.max(1, Number(process.env.ARCHIVE_ROOT_LOOKBACK_DAYS ?? 7));

/** The finished days to look at, oldest first. */
export const daysToCheck = (nowMs: number, lookback = LOOKBACK) =>
  Array.from({ length: lookback }, (_, i) => dayOf(nowMs) - lookback + i);

const hex = (raw: unknown) => Buffer.from(raw as Uint8Array).toString('hex');

async function main() {
  const dry = process.argv.includes('--dry-run');
  const primary = (process.env.COLLECTOR_ROLE ?? 'primary') === 'primary';
  const publishing = primary || process.env.SECONDARY_PUBLISH === 'true';
  const secret = config.optionalReporterSecret('RealMainnet') ?? config.optionalReporterSecret('RealTestnet');
  const now = Date.now();

  const manifests = daysToCheck(now).map((day) => dayManifest(config.evidenceDir, day, now, !dry));
  for (const m of manifests) console.log(`[archive-roots] ${m.date} (day ${m.day}): ${m.count} document(s), root ${m.root}`);
  if (dry || !publishing || !secret) {
    console.log(`[archive-roots] not committing: ${dry ? 'dry run' : !secret ? 'no reporter key' : 'secondary not publishing yet'}`);
    return;
  }

  const reporter = Keypair.fromSecret(secret);
  const oracle = (await contract.Client.from({
    contractId: config.performanceOracleContractId(),
    networkPassphrase: config.networkPassphrase,
    rpcUrl: config.rpcUrl,
    publicKey: reporter.publicKey(),
    signTransaction: new contract.KeypairSigner(reporter, config.networkPassphrase),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  })) as any;
  if (typeof oracle.commit_archive_root !== 'function') {
    console.log('[archive-roots] the oracle has no commit_archive_root yet (not upgraded); manifests only');
    return;
  }

  for (const m of manifests) {
    const stored = (await oracle.get_archive_root({ reporter: reporter.publicKey(), day: m.day })).result;
    if (stored) {
      const onChain = hex(stored.root);
      if (onChain !== m.root) {
        console.error(`[archive-roots] MISMATCH ${m.date}: on-chain root ${onChain}, manifest ${m.root}. The manifest must not change; investigate.`);
        process.exitCode = 1;
      }
      continue;
    }
    try {
      const tx = await oracle.commit_archive_root({ reporter: reporter.publicKey(), day: m.day, root: Buffer.from(m.root, 'hex') });
      const sent = await tx.signAndSend();
      console.log(`[archive-roots] committed ${m.date} (day ${m.day}) as ${reporter.publicKey()}; tx ${sent.sendTransactionResponse?.hash ?? '?'}`);
    } catch (err) {
      const msg = (err as Error).message;
      // 3: not an authorized reporter yet (shadow mode before the multisig
      // approves); 31/32: day not over / already committed (a race).
      const code = /Error\(Contract, #(\d+)\)/.exec(msg)?.[1];
      if (code === '3' || code === '31' || code === '32') console.log(`[archive-roots] ${dateOf(m.day)} not committed: contract error #${code}`);
      else console.error(`[archive-roots] ${dateOf(m.day)}: ${msg.split('\n')[0]}`);
    }
  }
}

if (process.argv[1]?.endsWith('archive-roots.ts')) {
  await main().catch((err) => {
    console.error(`[archive-roots] ${(err as Error).message.split('\n')[0]}`);
    process.exitCode = 1;
  });
}

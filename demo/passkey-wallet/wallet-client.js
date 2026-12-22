// What the page does on the network, without the page: reads, the
// passkey-signed wallet calls, and sending. The page passes the browser SDK
// and the browser's passkey; test/e2e-testnet.mjs passes the Node SDK and a
// software key.
import { explainError, networkIdOf, signWalletEntry, walletAuthEntry, randomNonce } from './passkey.js';

/**
 * The contract error codes in a transaction's diagnostic events, or in a
 * host error's text. A failed transaction's result says only "trapped"; the
 * reason is in the diagnostic events the RPC keeps with it.
 */
export function contractCodes(value) {
  const codes = new Set();
  for (const m of (safeJson(value) ?? '').matchAll(/Error\(Contract, #(\d+)\)|"error":\{"contract":(\d+)\}/g)) codes.add(m[1] ?? m[2]);
  return [...codes];
}

export function safeJson(value) {
  return JSON.stringify(value, (_, v) => {
    if (typeof v === 'bigint') return v.toString();
    if (v instanceof Uint8Array) return `0x${Array.from(v, (b) => b.toString(16).padStart(2, '0')).join('')}`;
    return v;
  });
}

/**
 * The simulation with room to spare: 25% more instructions, 4 KiB more to
 * read (an entry the call did not find may exist by the time it is sent),
 * twice the resource fee.
 */
export function withMargin(sdk, sim) {
  const data = sim.transactionData.build();
  const r = data.resources;
  const fee = BigInt(sim.minResourceFee) * 2n;
  const builder = new sdk.SorobanDataBuilder(data)
    .setResources(Math.ceil(r.instructions * 1.25), r.diskReadBytes + 4096, r.writeBytes)
    .setResourceFee(fee);
  return { ...sim, transactionData: builder, minResourceFee: fee.toString() };
}

export function makeClient(sdk, { rpcUrl, passphrase }) {
  const { rpc, xdr, Address, Asset, Account, Keypair, TransactionBuilder, Operation, BASE_FEE, scValToNative } = sdk;
  const server = new rpc.Server(rpcUrl, { allowHttp: rpcUrl.startsWith('http://') });
  const nativeToken = Asset.native().contractId(passphrase);

  function invokeFunc(contract, fn, args) {
    return xdr.HostFunction.hostFunctionTypeInvokeContract(
      new xdr.InvokeContractArgs({ contractAddress: new Address(contract).toScAddress(), functionName: fn, args }),
    );
  }

  function buildTx(account, func, auth) {
    return new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: passphrase })
      .addOperation(Operation.invokeHostFunction({ func, auth }))
      .setTimeout(300)
      .build();
  }

  function cost(sim) {
    const r = sim.transactionData.build().resources;
    return {
      instructions: r.instructions,
      diskReadBytes: r.diskReadBytes,
      writeBytes: r.writeBytes,
      resourceFee: String(sim.minResourceFee),
    };
  }

  /** A view call, simulated only. */
  async function read(contract, fn, args = [], source) {
    const account = source ? await server.getAccount(source) : new Account(Keypair.random().publicKey(), '0');
    const sim = await server.simulateTransaction(buildTx(account, invokeFunc(contract, fn, args), []));
    if (rpc.Api.isSimulationError(sim)) throw new Error(`${fn}: ${explainError(sim.error) ?? sim.error}`);
    return scValToNative(sim.result.retval);
  }

  /**
   * Signs `wallet.fn(args)` with the passkey and simulates it with the
   * signed entry (a recording simulation would not run `__check_auth`).
   * Returns { ok, prepared?, cost?, error?, explained?, simulation }.
   * `prepared` can be sent later with `send`: the signature does not cover
   * the envelope, so a later send takes the fee payer's sequence then.
   * `margin` adds room to the resources, for a call sent after the
   * anchor's state changes.
   */
  async function prepareWalletCall({ wallet, fn, args, feePayer, validFor, assert, margin = false }) {
    const latest = (await server.getLatestLedger()).sequence;
    const validUntil = latest + validFor;
    const unsigned = walletAuthEntry(sdk, { wallet, fn, args, nonce: randomNonce() });
    const { entry, payload, signature } = await signWalletEntry(sdk, unsigned, {
      validUntil,
      networkId: await networkIdOf(passphrase),
      assert,
    });
    const func = invokeFunc(wallet, fn, args);
    const account = await server.getAccount(feePayer);
    const sim = await server.simulateTransaction(buildTx(account, func, [entry]));
    const signed = { payload, signature, validUntil, entryXdr: entry.toXDR('base64') };
    if (rpc.Api.isSimulationError(sim)) {
      return { ok: false, error: sim.error, explained: explainError(sim.error), simulation: sim, signed };
    }
    const used = margin ? withMargin(sdk, sim) : sim;
    return { ok: true, prepared: { fn, func, entry, sim: used, validUntil }, cost: cost(used), simulation: sim, signed };
  }

  /** Sends a prepared call, paid and signed by `feePayer` (a Keypair). */
  async function send(prepared, feePayer) {
    const account = await server.getAccount(feePayer.publicKey());
    const tx = rpc.assembleTransaction(buildTx(account, prepared.func, [prepared.entry]), prepared.sim).build();
    tx.sign(feePayer);
    return submit(tx);
  }

  async function submit(tx) {
    const sent = await server.sendTransaction(tx);
    if (sent.status === 'ERROR') {
      return { hash: sent.hash, status: 'REJECTED', detail: sent.errorResult, codes: contractCodes(sent) };
    }
    const res = await server.pollTransaction(sent.hash, { attempts: 30 });
    return { hash: sent.hash, status: res.status, ledger: res.ledger, detail: res, codes: contractCodes(res) };
  }

  /** A call the fee payer itself authorizes (as the source account). */
  async function sendAsSource(contract, fn, args, feePayer) {
    const account = await server.getAccount(feePayer.publicKey());
    const tx = await server.prepareTransaction(buildTx(account, invokeFunc(contract, fn, args), []));
    tx.sign(feePayer);
    return submit(tx);
  }

  return { server, nativeToken, read, prepareWalletCall, send, sendAsSource, cost };
}

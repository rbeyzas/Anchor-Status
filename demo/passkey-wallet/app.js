// The page: the browser's passkey and the buttons. Signing is in
// passkey.js, the network in wallet-client.js.
import { base64url, base64urlDecode, derToCompactLowS, explainError, fromHex, publicKeyFromSpki, toHex } from './passkey.js';
import { makeClient, safeJson } from './wallet-client.js';

const sdk = window.StellarSdk;
const { Address, Keypair, Networks, StrKey, nativeToScVal } = sdk;

const RPC_URL = 'https://soroban-testnet.stellar.org';
const FRIENDBOT = 'https://friendbot.stellar.org';
const EXPERT = 'https://stellar.expert/explorer/testnet';
const PASSPHRASE = Networks.TESTNET;
const STORE = 'guarded-wallet-demo:passkey';

const client = makeClient(sdk, { rpcUrl: RPC_URL, passphrase: PASSPHRASE });
const state = { payer: null, prepared: null };
const $ = (id) => document.getElementById(id);

// ---- output ---------------------------------------------------------------

function log(text, cls = '') {
  const line = document.createElement('div');
  if (cls) line.className = cls;
  line.textContent = `${new Date().toISOString().slice(11, 19)}Z  ${text}`;
  $('log').prepend(line);
}

function kv(el, pairs) {
  el.replaceChildren();
  for (const [k, v, cls] of pairs) {
    const dt = document.createElement('dt');
    dt.textContent = k;
    const dd = document.createElement('dd');
    if (v instanceof Node) dd.append(v);
    else dd.textContent = v;
    if (cls) dd.className = cls;
    el.append(dt, dd);
  }
}

function link(href, text) {
  const a = document.createElement('a');
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener';
  a.textContent = text;
  return a;
}

function showResult(status, cls, detail) {
  $('result-status').textContent = status;
  $('result-status').className = cls;
  $('result-detail').replaceChildren(...(Array.isArray(detail) ? detail : [detail ?? '']));
}

/** Runs a button's action, with its errors in the log and the result box. */
function action(id, fn) {
  $(id).addEventListener('click', async () => {
    const button = $(id);
    button.disabled = true;
    try {
      await fn();
    } catch (e) {
      const text = e?.message ?? String(e);
      log(text, 'bad');
      showResult('Failed', 'bad', explainError(text) ? `${explainError(text)}\n\n${text}` : text);
    } finally {
      button.disabled = id === 'send' ? !state.prepared : false;
    }
  });
}

// ---- inputs ---------------------------------------------------------------

function contractId(id, what) {
  const v = $(id).value.trim();
  if (!StrKey.isValidContract(v)) throw new Error(`${what}: enter a contract ID (C…)`);
  return v;
}

function anchorId() {
  const v = $('anchor-id').value.trim();
  if (!/^[A-Za-z0-9_]{1,32}$/.test(v)) throw new Error('Anchor ID: letters, digits and _, at most 32');
  return v;
}

function stroops(id) {
  const v = $(id).value.trim();
  const m = /^(\d+)(?:\.(\d{1,7}))?$/.exec(v);
  if (!m) throw new Error('Amount: XLM with at most 7 decimals');
  const amount = BigInt(m[1]) * 10_000_000n + BigInt((m[2] ?? '').padEnd(7, '0'));
  if (amount <= 0n) throw new Error('Amount: more than zero');
  return amount;
}

function u(id, type) {
  const v = $(id).value.trim();
  if (!/^\d+$/.test(v)) throw new Error(`${id}: a whole number`);
  return type === 'u64' ? BigInt(v) : Number(v);
}

function policy() {
  return {
    min_score: u('p-score', 'u32'),
    min_confidence: u('p-conf', 'u32'),
    blocked_flags: u('p-flags', 'u32'),
    max_card_age: u('p-age', 'u64'),
    maintenance_margin: u('p-margin', 'u64'),
  };
}

function policyScVal(p) {
  return nativeToScVal(p, {
    type: {
      blocked_flags: ['symbol', 'u32'],
      maintenance_margin: ['symbol', 'u64'],
      max_card_age: ['symbol', 'u64'],
      min_confidence: ['symbol', 'u32'],
      min_score: ['symbol', 'u32'],
    },
  });
}

function requirePayer() {
  if (!state.payer) throw new Error('Make a fee payer first (step 2)');
  return state.payer;
}

// ---- passkey --------------------------------------------------------------

function savedPasskey() {
  try {
    return JSON.parse(localStorage.getItem(STORE));
  } catch {
    return null;
  }
}

function showPasskey() {
  const p = savedPasskey();
  kv(
    $('passkey-info'),
    p
      ? [
          ['credential', p.credentialId],
          ['public key', p.publicKey],
          ['created', p.created],
        ]
      : [['passkey', 'none on this page yet']],
  );
  updateDeployCommand();
}

async function createPasskey() {
  if (location.hostname !== 'localhost') throw new Error('Open the page as http://localhost:…, the passkey is made for that name');
  if (savedPasskey() && !confirm('A passkey is already kept here. Make a new one? A wallet deployed with the old key will not accept the new one.')) return;
  const cred = await navigator.credentials.create({
    publicKey: {
      rp: { name: 'Guarded wallet demo', id: location.hostname },
      user: {
        id: crypto.getRandomValues(new Uint8Array(16)),
        name: 'guarded-wallet-demo',
        displayName: 'Guarded wallet demo',
      },
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      // Discoverable, so the page can find it again with the wallet's key
      // if this page's record is lost (see recoverPasskey).
      authenticatorSelection: { residentKey: 'required', userVerification: 'preferred' },
      attestation: 'none',
      timeout: 120000,
    },
  });
  if (cred.response.getPublicKeyAlgorithm() !== -7) throw new Error('The authenticator did not make a P-256 (ES256) key');
  const key = publicKeyFromSpki(cred.response.getPublicKey());
  const record = {
    credentialId: base64url(new Uint8Array(cred.rawId)),
    publicKey: toHex(key),
    created: new Date().toISOString(),
  };
  localStorage.setItem(STORE, JSON.stringify(record));
  log(`Passkey created: ${record.credentialId}`, 'ok');
  showPasskey();
}

/** What the passkey returns for `payload`, as passkey.js takes it. */
async function assertWithPasskey(payload) {
  const p = savedPasskey();
  if (!p) throw new Error('Create a passkey first (step 1)');
  log(`Passkey asked to sign payload ${toHex(payload)}`);
  const a = await navigator.credentials.get({
    publicKey: {
      challenge: payload,
      rpId: location.hostname,
      allowCredentials: [{ type: 'public-key', id: base64urlDecode(p.credentialId) }],
      userVerification: 'preferred',
      timeout: 120000,
    },
  });
  return {
    authenticatorData: new Uint8Array(a.response.authenticatorData),
    clientDataJSON: new Uint8Array(a.response.clientDataJSON),
    signature: new Uint8Array(a.response.signature),
  };
}

/**
 * When this page lost its record (site data cleared, another port): the
 * wallet holds the owner key; the passkey is picked from the
 * authenticator, and kept only if its signature verifies under that key.
 */
async function recoverPasskey() {
  const wallet = contractId('wallet-id', 'Wallet (step 4)');
  const ownerKey = toHex(await client.read(wallet, 'get_owner_key'));
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const a = await navigator.credentials.get({
    publicKey: { challenge, rpId: location.hostname, userVerification: 'preferred', timeout: 120000 },
  });
  const authData = new Uint8Array(a.response.authenticatorData);
  const clientHash = new Uint8Array(await crypto.subtle.digest('SHA-256', a.response.clientDataJSON));
  const signed = new Uint8Array([...authData, ...clientHash]);
  const key = await crypto.subtle.importKey('raw', fromHex(ownerKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  const valid = await crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    derToCompactLowS(new Uint8Array(a.response.signature)),
    signed,
  );
  if (!valid) throw new Error('That passkey is not the wallet\'s owner key');
  const record = { credentialId: base64url(new Uint8Array(a.rawId)), publicKey: ownerKey, created: 'recovered ' + new Date().toISOString() };
  localStorage.setItem(STORE, JSON.stringify(record));
  log(`Passkey recovered from wallet ${wallet}: ${record.credentialId}`, 'ok');
  showPasskey();
}

function updateDeployCommand() {
  const p = savedPasskey();
  const guard = $('guard-id').value.trim();
  if (!p || !StrKey.isValidContract(guard)) {
    $('deploy-cmd').textContent = 'Create a passkey and enter the guard\'s ID first.';
    return;
  }
  let pol;
  try {
    pol = policy();
  } catch (e) {
    $('deploy-cmd').textContent = e.message;
    return;
  }
  const json = JSON.stringify(pol, (_, v) => (typeof v === 'bigint' ? Number(v) : v));
  $('deploy-cmd').textContent = [
    '(cd contracts/guarded-wallet && stellar contract build)',
    'stellar contract deploy \\',
    '  --wasm contracts/guarded-wallet/target/wasm32v1-none/release/guarded_wallet.wasm \\',
    '  --source <your testnet key> --network testnet \\',
    `  -- --owner_key ${p.publicKey} \\`,
    `  --guard ${guard} \\`,
    `  --policy '${json}'`,
  ].join('\n');
}

// ---- fee payer ------------------------------------------------------------

async function newPayer() {
  const kp = Keypair.random();
  log(`Asking Friendbot to fund ${kp.publicKey()}`);
  const res = await fetch(`${FRIENDBOT}?addr=${encodeURIComponent(kp.publicKey())}`);
  if (!res.ok) throw new Error(`Friendbot: HTTP ${res.status}`);
  state.payer = kp;
  await showPayer();
  log('Fee payer funded', 'ok');
}

async function showPayer() {
  const kp = state.payer;
  const balance = await client.read(client.nativeToken, 'balance', [nativeToScVal(Address.fromString(kp.publicKey()))]);
  kv($('payer-info'), [
    ['account', link(`${EXPERT}/account/${kp.publicKey()}`, kp.publicKey())],
    ['balance', `${xlm(balance)} XLM`],
  ]);
}

function xlm(stroopAmount) {
  const v = BigInt(stroopAmount);
  return `${v / 10_000_000n}.${(v % 10_000_000n).toString().padStart(7, '0')}`;
}

// ---- wallet ---------------------------------------------------------------

async function loadWallet() {
  const wallet = contractId('wallet-id', 'Wallet');
  const [ownerKey, guard, pol, balance] = await Promise.all([
    client.read(wallet, 'get_owner_key'),
    client.read(wallet, 'get_guard'),
    client.read(wallet, 'get_policy'),
    client.read(client.nativeToken, 'balance', [nativeToScVal(Address.fromString(wallet))]),
  ]);
  const mine = savedPasskey()?.publicKey === toHex(ownerKey);
  kv($('wallet-info'), [
    ['wallet', link(`${EXPERT}/contract/${wallet}`, wallet)],
    ['owner key', mine ? 'this page\'s passkey' : `another key: ${toHex(ownerKey)}`, mine ? 'ok' : 'bad'],
    ['guard', link(`${EXPERT}/contract/${guard}`, guard)],
    ['policy', safeJson(pol)],
    ['balance', `${xlm(balance)} XLM`],
  ]);
  log(`Wallet read: ${wallet}`);
}

async function fund() {
  const payer = requirePayer();
  const wallet = contractId('wallet-id', 'Wallet');
  const amount = stroops('fund-amount');
  log(`Sending ${xlm(amount)} XLM from the fee payer to the wallet`);
  const r = await client.sendAsSource(
    client.nativeToken,
    'transfer',
    [nativeToScVal(Address.fromString(payer.publicKey())), nativeToScVal(Address.fromString(wallet)), nativeToScVal(amount, { type: 'i128' })],
    payer,
  );
  report('transfer to the wallet', r);
  await loadWallet();
}

/** Signs a wallet call with the passkey and simulates it. */
async function prepare(fn, args, label) {
  const payer = requirePayer();
  const wallet = contractId('wallet-id', 'Wallet');
  const validFor = u('valid-for', 'u32');
  log(`${label}: signing with the passkey`);
  const r = await client.prepareWalletCall({
    wallet,
    fn,
    args,
    feePayer: payer.publicKey(),
    validFor,
    assert: assertWithPasskey,
    margin: $('margin').checked,
  });
  log(`${label}: signature valid until ledger ${r.signed.validUntil}`);
  if (!r.ok) {
    log(`${label}: refused in simulation: ${r.explained ?? r.error.split('\n')[0]}`, 'bad');
    showResult(
      `Refused in simulation: ${r.explained ?? 'see below'}`,
      'bad',
      `Simulation returned no footprint to send (keys: ${Object.keys(r.simulation).join(', ')}).\n\n${r.error}`,
    );
    return;
  }
  state.prepared = { ...r.prepared, label };
  kv($('prepared-info'), [
    ['call', label],
    ['valid until', `ledger ${r.prepared.validUntil}`],
    ['instructions', String(r.cost.instructions)],
    ['read bytes', String(r.cost.diskReadBytes)],
    ['write bytes', String(r.cost.writeBytes)],
    ['resource fee', `${r.cost.resourceFee} stroops`],
    ['margin', $('margin').checked ? 'yes' : 'no'],
  ]);
  $('send').disabled = false;
  log(`${label}: simulation passed, ready to send`, 'ok');
  showResult(`Simulation passed: ${label}`, 'ok', 'Press Send to submit it.');
}

function report(label, r) {
  const ok = r.status === 'SUCCESS';
  const codes = r.codes.map((c) => explainError(`Error(Contract, #${c})`)).join('; ');
  log(`${label}: ${r.status} ${r.hash}`, ok ? 'ok' : 'bad');
  showResult(`${label}: ${r.status}${codes ? ` (${codes})` : ''}`, ok ? 'ok' : 'bad', [
    link(`${EXPERT}/tx/${r.hash}`, r.hash),
    `\nledger ${r.ledger ?? '–'}\n\n`,
    ok ? '' : safeJson(r.detail).slice(0, 6000),
  ]);
}

async function send() {
  const payer = requirePayer();
  const p = state.prepared;
  if (!p) throw new Error('Nothing prepared');
  log(`${p.label}: sending`);
  const r = await client.send(p, payer);
  report(p.label, r);
  if (r.status === 'SUCCESS') {
    state.prepared = null;
    kv($('prepared-info'), [['call', 'none']]);
  }
  await showPayer();
  if (StrKey.isValidContract($('wallet-id').value.trim())) await loadWallet();
}

// ---- wiring ---------------------------------------------------------------

action('create-passkey', createPasskey);
action('forget-passkey', async () => {
  if (!confirm('Forget the passkey on this page? The passkey itself stays in the authenticator, but this page loses its public key and ID.')) return;
  localStorage.removeItem(STORE);
  showPasskey();
});
action('recover-passkey', recoverPasskey);
action('new-payer', newPayer);
action('load-wallet', loadWallet);
action('fund', fund);
action('set-dest', () => {
  const id = anchorId();
  const to = $('desk').value.trim();
  if (!StrKey.isValidEd25519PublicKey(to) && !StrKey.isValidContract(to)) throw new Error('Payment address: G… or C…');
  return prepare('set_destination', [nativeToScVal(id, { type: 'symbol' }), nativeToScVal(Address.fromString(to))], `set_destination(${id})`);
});
action('remove-dest', () => {
  const id = anchorId();
  return prepare('remove_destination', [nativeToScVal(id, { type: 'symbol' })], `remove_destination(${id})`);
});
action('withdraw', () => {
  const id = anchorId();
  const amount = stroops('withdraw-amount');
  return prepare(
    'withdraw',
    [nativeToScVal(Address.fromString(client.nativeToken)), nativeToScVal(id, { type: 'symbol' }), nativeToScVal(amount, { type: 'i128' })],
    `withdraw(${xlm(amount)} XLM to ${id})`,
  );
});
action('set-policy', () => {
  const p = policy();
  return prepare('set_policy', [policyScVal(p)], `set_policy(${safeJson(p)})`);
});
action('send', send);
for (const id of ['guard-id', 'p-score', 'p-conf', 'p-flags', 'p-age', 'p-margin']) $(id).addEventListener('input', updateDeployCommand);

showPasskey();
if (!window.PublicKeyCredential) log('This browser has no WebAuthn: passkeys will not work here', 'bad');

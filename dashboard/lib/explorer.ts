// Links to the network the contracts are on (testnet for now), without the
// SDK that lib/wallet.ts brings, so public pages can use them too.
const MAINNET = (process.env.NEXT_PUBLIC_NETWORK_PASSPHRASE ?? '').startsWith('Public Global');
const BASE = `https://stellar.expert/explorer/${MAINNET ? 'public' : 'testnet'}`;

export const explorerTx = (hash: string) => `${BASE}/tx/${hash}`;
export const explorerAccount = (address: string) => `${BASE}/account/${address}`;

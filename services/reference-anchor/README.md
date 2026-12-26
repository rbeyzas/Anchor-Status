# reference-anchor

A small testnet anchor we control, at `https://ref1.monarank.xyz`. It is
registered as `RealTestnet` and measured like any other anchor: testnet-probe
signs in with SEP-10, deposits and withdraws over SEP-6, and checks every
payment on the ledger. Because its stellar.toml and `SIGNING_KEY` are ours,
the operator claim and dispute flows (D3) can be shown on it end to end.

| Path | |
| --- | --- |
| `GET /.well-known/stellar.toml` | SEP-1, with CORS |
| `GET /auth?account=`, `POST /auth` | SEP-10 challenge and token |
| `GET /sep6/info` | One asset, `MONAREF`, 1–100 per transfer, no fee |
| `GET /sep6/deposit`, `/sep6/withdraw`, `/sep6/transaction` | SEP-6, with the token |
| `GET /sep6/more_info?id=`, `POST /sep6/more_info` | The sandbox page: "Simulate incoming transfer" pays the deposit out |

There is no fiat. A deposit is paid from the distribution account once its
sandbox button is pressed; a withdrawal completes once a payment of the
amount, with its text memo, from the account that asked, is on the ledger.
Transfers are kept in memory, so a restart drops the ones in flight.
`MONAREF` has no value; the issuer's `home_domain` is `ref1.monarank.xyz`.

## Fair-use limits

It is a public sandbox, so nobody may drain the asset, flood the one-at-a-time
payout queue or memory, or crowd out our own reporters' probes
(`DEFAULT_LIMITS` in `src/anchor.ts`):

| Limit | Default |
| --- | --- |
| Deposits per account / per IP address, per day | 5 / 20 |
| Transfers in flight per account | 3 |
| Requests per IP address, per minute (not `stellar.toml`) | 120 |
| Transfers kept in memory | 5,000 |
| Payouts waiting at once | 10 |
| Reserve: below this `MONAREF` balance only trusted clients get deposits | 50,000 |

`TRUSTED_IPS` (in `fly.toml`) lists the reporters' addresses; they skip every
limit. A withdrawal's payment is searched for back to when it was asked for
(not only the last 100 payments, which anyone could push out), at most every
5 s. `GET /health` reports the balance (`low` under the reserve), transfers
and payouts in flight.

Tests: `npm test`. They drive the anchor with testnet-probe's own parsers
(stellar.toml, the sandbox form, SEP-10 signature checks), with the ledger
faked.

## Setup (once)

```bash
npm install
HOME_DOMAIN=ref1.monarank.xyz npm run setup -- .env.ref1
```

creates new issuer, distribution and signing keys, funds them with
Friendbot, sets the issuer's `home_domain`, and sends the distribution
account 1,000,000 `MONAREF`. The secrets are written only to `.env.ref1`
(mode 600, git-ignored). The issuer's secret is not needed to run the anchor
and is not sent to the server.

## Deploy (fly.io)

```bash
fly apps create monarank-ref1
grep -v '^ISSUER_SECRET=' .env.ref1 | fly secrets import -a monarank-ref1
fly deploy
fly certs add ref1.monarank.xyz -a monarank-ref1
```

then point `ref1.monarank.xyz` at the app (a `CNAME` to
`monarank-ref1.fly.dev`, in the DNS for `monarank.xyz`). The machine stays
on (`auto_stop_machines = "off"`): a stopped one would fail probe rounds.

## A second one: ref2

[`fly.ref2.toml`](fly.ref2.toml) is the configuration for running the same
code as a separate anchor at `https://ref2.monarank.xyz`, with keys, accounts
and an asset issuer of its own. It is there to be closed: its operator claims the record and then
retires it (`retire_anchor`), which ref1, the anchor people integrate
against, cannot show.

```bash
HOME_DOMAIN=ref2.monarank.xyz npm run setup -- .env.ref2
fly apps create monarank-ref2
grep -v '^ISSUER_SECRET=' .env.ref2 | fly secrets import -a monarank-ref2
fly deploy -c fly.ref2.toml
fly certs add ref2.monarank.xyz -a monarank-ref2
```

then, in the DNS for `monarank.xyz`, a `CNAME` from `ref2` to
`monarank-ref2.fly.dev`. Always pass `-c fly.ref2.toml`: without it, `fly`
reads `fly.toml` and acts on ref1.

From there it goes the way of any testnet anchor:

1. Apply with `ref2.monarank.xyz` at
   [monarank.xyz/apply/testnet](https://monarank.xyz/apply/testnet). The next
   collection round runs the full money flow and registers it as
   `ref2_monarank_xyz_testnet`.
2. Each reporter reads its `SIGNING_KEY` and attests it on-chain in its own
   next round; two of them make it claimable.
3. At [monarank.xyz/panel](https://monarank.xyz/panel), with the wallet that
   should operate it (on testnet, with some XLM for fees), claim it. The
   message to sign is signed with `SIGNING_SECRET` from `.env.ref2`, on the
   machine that holds the file.
4. Retire it from the same wallet. The oracle refuses cards for it from then
   on. The reporters go on testing it while it answers, so stop the app when
   it is no longer needed.

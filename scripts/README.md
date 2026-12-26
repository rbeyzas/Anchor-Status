# scripts

Root-level setup / deploy / demo scripts.

- `setup-env.sh` — toolchain check, creates and funds a deployer account
  (testnet, requires Friendbot).
- `deploy-contracts.sh` — deploys the `anchor-registry` and
  `performance-oracle` contracts to testnet, writes the resulting
  contract IDs into `.env`.
- `demo.sh` — brings the whole system up end-to-end for a live demo.
- `backup-archive.sh` — nightly private copy of A's `/var/lib/anchor-status`
  on B: A pushes (03:05 UTC) into a write-only, no-delete `incoming/`, B
  turns it into a dated, hardlinked snapshot (03:50 UTC), 30 kept.
  Installed by `setup-secondary.sh`.
- `collect.sh` — one collection round, run by cron every 20 minutes on
  each reporter server: probes, aggregator (reports and score cards),
  `attest-keys`, `disputes`, then the history archiver on the primary.
- `setup-secondary.sh` — sets up the second reporter server
  (`COLLECTOR_ROLE=secondary`): it copies the primary's public settings
  only (no key leaves the primary), installs the code, cron, the nightly
  backup and the watch job, and serves the server's evidence over nginx
  (`nginx/secondary.conf`). The server's own reporter keys are generated
  on it afterwards; it writes nothing on-chain until they are authorized
  and `SECONDARY_PUBLISH=true` is set.
- An external operator's server is set up with
  [`reporter-kit/`](../reporter-kit) instead: one command on that server,
  no access to ours. It runs the same `collect.sh`, with `MAINNET_ONLY=true`
  (no testnet money-flow probe).
- `upgrade-contracts.sh upload|propose|execute|cancel|status|delay|send`
  — time-locked contract upgrades. With `ADMIN=G…` and no signing key it
  writes the unsigned, simulated transaction for the multisig admin's
  signers (`stellar tx sign`, then `send`).
- `rehearse-upgrade.sh`, `rehearse-d3.sh`, `rehearse-multisig.sh`,
  `rehearse-december.sh` — run an upgrade, the claim and dispute flow, the
  multisig handover, or the December 2026 functions (reporter applications,
  late cards, archive roots, maintenance, retirement, AnchorGuard and,
  given its wasm, the guarded wallet, with the simulated cost of each) on freshly deployed testnet contracts before
  touching the live ones.
- `deploy-guard.sh plan|deploy|check` — puts AnchorGuard next to the live
  registry and oracle: the rehearsed wasm, already on testnet, by its hash,
  and only once both run the code it was rehearsed with. `check <id>` reads a
  deployed one: its code, the contracts it reads, its answer for an anchor.
- `watch-peer.mjs` — every 10 minutes: alerts (Telegram) when the other
  server's data goes stale or a step of this server's round fails several
  rounds in a row.
- `deploy-to-server.sh`, `server-autodeploy.sh` — see below.

These scripts **require network access** to Stellar testnet.

## Updating the servers

Both servers run a git clone of this repo in `/opt/anchor-status`, and only
what is pushed to `main` goes live:

```sh
COLLECTOR_HOST=root@<host> bash scripts/deploy-to-server.sh
```

runs `scripts/server-autodeploy.sh` on the host (under the collection lock:
fetch, hard reset to `origin/main`, install changed dependencies, restart
the intake if it changed), so `git rev-parse HEAD` there is the code that
runs. Untracked files (`.env`, `node_modules`, data) are never touched.

Until 24 Oct 2026 the deploy copied the local tree with rsync instead: it
could ship unpushed changes and never removed deleted files. On that day A's
stale checkout was moved to `origin/main` without touching its files (the
old position is the branch `pre-align-2026-10-24`), B got git and the same
clone (`safe.directory` set for root, the tree being owned by uid 501 from
the rsync copies). Files removed from the repo before then may still lie
untracked on both; `git status` lists them.

## Collector host: the public files

nginx serves each public file by an explicit `location =`; everything else
is a 404, so a new output file is invisible until it gets a block of its
own. Beside `/history.json`, `/anchor-status.json`, `/score-summary.json`,
`/evidence/` and `/probe-results/`, the aggregator publishes the collector
incidents the scorer applies ([`docs/SCORING.md`](../docs/SCORING.md)
section 5.1):

```nginx
location = /incidents.json {
    alias /var/lib/anchor-status/incidents.json;
    default_type application/json;
    add_header Access-Control-Allow-Origin "*" always;
    add_header Cache-Control "no-store" always;
}
```

`history-archiver` writes a second, small file beside `history.json` on
every run: `history-chart.json`, at most 200 points per anchor, for the
dashboard's charts. The full archive stays at `/history.json`.

```nginx
location = /history-chart.json {
    alias /var/lib/anchor-status/history-chart.json;
    default_type application/json;
    add_header Access-Control-Allow-Origin "*" always;
    add_header Cache-Control "no-store" always;
}
```

Once `curl http://<host>/history-chart.json` answers, point the dashboard at
it (Vercel): `HISTORY_ARCHIVE_URL=http://<host>/history-chart.json`, and
redeploy.

Keep backups of the config out of `sites-enabled/`: nginx globs that
directory, and a copy of the server block there fails the config test as a
duplicate default server.

## Collector host: the onboarding intake

Applications from the dashboard's `/apply` page reach the collector through
a small always-on process (`onboarding-intake.service`, running
`services/mainnet-probe/src/intake-server.ts`); the 20-minute round checks
them (`npm run onboard` in `collect.sh`). One-time setup, as root:

```bash
useradd --system --no-create-home --shell /usr/sbin/nologin anchor-intake
install -d -o anchor-intake -g anchor-intake -m 755 /var/lib/anchor-status/onboarding
install -d -m 750 /etc/anchor-status
umask 077; cat > /etc/anchor-status/onboarding-intake.env <<ENV
ONBOARDING_INTAKE_TOKEN=$(openssl rand -hex 32)
ONBOARDING_DIR=/var/lib/anchor-status/onboarding
ENV
chgrp anchor-intake /etc/anchor-status /etc/anchor-status/onboarding-intake.env
chmod 640 /etc/anchor-status/onboarding-intake.env
echo 'ONBOARDING_DIR=/var/lib/anchor-status/onboarding' >> /opt/anchor-status/.env   # for the round
cp /opt/anchor-status/scripts/onboarding-intake.service /etc/systemd/system/
systemctl daemon-reload && systemctl enable --now onboarding-intake
curl -s http://127.0.0.1:8787/health   # {"ok":true}
```

Testnet applications have their own queue under the same intake:

```bash
install -d -o anchor-intake -g anchor-intake -m 755 /var/lib/anchor-status/onboarding/testnet
echo 'TESTNET_ANCHORS_PATH=/var/lib/anchor-status/testnet-anchors.json' >> /opt/anchor-status/.env
```

nginx: `limit_req_zone $binary_remote_addr zone=onboarding:1m rate=30r/m;` in
the `http` block, and in the server block:

```nginx
location = /api/onboarding {
    limit_req zone=onboarding burst=10 nodelay;
    client_max_body_size 4k;
    proxy_pass http://127.0.0.1:8787/;
}
location = /api/onboarding/testnet {
    limit_req zone=onboarding burst=10 nodelay;
    client_max_body_size 4k;
    proxy_pass http://127.0.0.1:8787/testnet;
}
location = /onboarding.json {
    alias /var/lib/anchor-status/onboarding/onboarding.json;
    add_header Cache-Control "no-cache";
}
location = /onboarding-testnet.json {
    alias /var/lib/anchor-status/onboarding/testnet/onboarding.json;
    add_header Cache-Control "no-cache";
}
```

Then, on the dashboard (Vercel): `ONBOARDING_INTAKE_URL=http://<host>/api/onboarding`
and `ONBOARDING_INTAKE_TOKEN` with the same token. The collector is plain
HTTP, so the token crosses the internet in the clear: it keeps casual
callers out, not a determined one on the path; the intake's limits are what
bound the damage. TLS on the collector would fix it.

The multisig admin's transaction queue (`/panel`, `dashboard/lib/admin-queue.ts`)
is kept by the same intake in `/var/lib/anchor-status/onboarding/admin-queue.json`,
behind its own location; the dashboard finds it beside `ONBOARDING_INTAKE_URL`
(or at `ADMIN_QUEUE_URL`):

```nginx
location /api/admin-queue {
    limit_req zone=onboarding burst=20 nodelay;
    client_max_body_size 64k;
    proxy_pass http://127.0.0.1:8787/admin-queue;
}
```

The intake only stores the list; the dashboard checks every signature
against the admin's signers on Horizon and sends the transaction. Someone
holding the token could still edit the stored list, so the panel shows each
transaction's contract, function and arguments read from its envelope, not
from the stored label: a signer approves what the wallet signs.

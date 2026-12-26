#!/usr/bin/env bash
# Sets up an external reporter server for MonaRank (monarank.xyz), or
# updates one. On a new Ubuntu 24.04 or 26.04 server, as root:
#
#   curl -fsSL https://raw.githubusercontent.com/rbeyzas/Anchor-Status/main/reporter-kit/install.sh | bash
#
# See reporter-kit/README.md for what the server does and what to do next.
#
# Safe to run again: the settings (.env), the reporter key and everything
# measured so far are kept. It needs no access to any other server and asks
# for no password or key; the reporter key is created here and stays here.
#
#   REPORTER_REF=<branch, tag or full commit>   the code to run (default main)
#   REPORTER_PUBLIC_URL=http://<address>        how others reach this server,
#                                               when it cannot tell by itself
set -Eeuo pipefail

REPO_URL="${REPORTER_REPO:-https://github.com/rbeyzas/Anchor-Status.git}"
REF="${REPORTER_REF:-main}"
CODE=/opt/anchor-status
DATA=/var/lib/anchor-status
LOGS=/var/log/anchor-status
RUN_AS=anchor
LOCK=$DATA/.collect.lock
SERVICES="mainnet-probe passive-monitor aggregator"

STEP=start
say() { STEP="$*"; echo; echo "== $*"; }
die() { trap - ERR; echo "STOPPED: $*" >&2; exit 1; }
# Never stop without a word.
trap 'echo "STOPPED in \"$STEP\" (line $LINENO). Nothing measured or written before is lost; run the same command again, and send these lines to MonaRank if it stops again." >&2' ERR
# Runs a noisy command; its output is shown only if it fails.
quiet() {
  local out; out=$(mktemp)
  if "$@" >"$out" 2>&1 </dev/null; then rm -f "$out"; return; fi
  tail -20 "$out" >&2; rm -f "$out"; return 1
}
# As the unprivileged user that owns the code and the data.
as_user() { runuser -u "$RUN_AS" -- env HOME="$DATA" "$@"; }

public_url() {
  if [ -n "${REPORTER_PUBLIC_URL:-}" ]; then echo "${REPORTER_PUBLIC_URL%/}"; return; fi
  local ip
  ip=$(ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p' | head -1 || true)
  case "$ip" in
    ''|10.*|127.*|169.254.*|192.168.*|172.1[6-9].*|172.2[0-9].*|172.3[01].*|100.6[4-9].*|100.[7-9][0-9].*|100.1[01][0-9].*|100.12[0-7].*)
      die "this server's public address is not clear (it sees itself as '${ip:-nothing}').
Run the command again with the address from your provider's page, for example:
  curl -fsSL <the same address> | REPORTER_PUBLIC_URL=http://203.0.113.7 bash" ;;
  esac
  echo "http://$ip"
}

# Everything is in main(), called on the last line: a download cut short
# runs nothing.
main() {
  [ "$(id -u)" = 0 ] || die "run this as root"
  command -v apt-get >/dev/null || die "this needs Ubuntu 24.04 or 26.04"
  # Found out before anything is changed.
  local url=''
  [ -f "$CODE/.env" ] || url=$(public_url) || { trap - ERR; exit 1; }
  if [ ! -d "$CODE/.git" ] && [ -e "$CODE" ] && [ -n "$(ls -A "$CODE")" ]; then
    die "$CODE exists but was not made by this installer"
  fi
  local site
  for site in /etc/nginx/sites-enabled/*; do
    [ -e "$site" ] || continue
    case "${site##*/}" in
      default|anchor-status) ;;
      *) die "this server already serves a website (${site##*/}); use a server for this job only" ;;
    esac
  done

  say "1/6 system packages"
  export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a
  # A new server is often still installing its own updates: wait for them.
  local apt=(apt-get -o DPkg::Lock::Timeout=900 -yq) try
  for try in 1 2 3 4 5 6 7 8 9 10; do
    if quiet "${apt[@]}" update; then break; fi
    [ "$try" -lt 10 ] || die "apt-get update keeps failing (see above)"
    echo "the package list is busy or unreachable; trying again in 30 seconds"
    sleep 30
  done
  quiet "${apt[@]}" install curl git ca-certificates cron nginx logrotate util-linux iproute2
  if ! node -v 2>/dev/null | grep -qE '^v(2[2-9]|[3-9][0-9])\.'; then
    local setup; setup=$(mktemp)
    curl -fsSL https://deb.nodesource.com/setup_22.x -o "$setup"
    quiet bash "$setup"
    rm -f "$setup"
    quiet "${apt[@]}" install nodejs
  fi
  echo "node $(node -v)"

  say "2/6 user and folders"
  id "$RUN_AS" >/dev/null 2>&1 || useradd --system --home-dir "$DATA" --no-create-home --shell /usr/sbin/nologin "$RUN_AS"
  install -d -o "$RUN_AS" -g "$RUN_AS" -m 755 "$CODE" "$DATA" "$DATA/evidence" "$LOGS"

  say "3/6 code ($REF)"
  # A round reads these files while it runs: wait for it to finish, and keep
  # the next one waiting until the new code is complete.
  as_user touch "$LOCK"
  exec 9<"$LOCK"
  flock -n 9 || { echo "a measuring round is running; waiting for it to finish (usually under 15 minutes)"; flock -w 2400 9 || die "the round did not finish"; }
  if [ ! -d "$CODE/.git" ]; then
    as_user git init -q -b main "$CODE"
    as_user git -C "$CODE" remote add origin "$REPO_URL"
  fi
  as_user git -C "$CODE" fetch -q --depth 1 origin "$REF"
  as_user git -C "$CODE" -c advice.detachedHead=false checkout -q --force --detach FETCH_HEAD
  echo "commit $(as_user git -C "$CODE" rev-parse HEAD)"

  local svc sum
  for svc in $SERVICES; do
    sum=$(md5sum < "$CODE/services/$svc/package-lock.json" | cut -d' ' -f1)
    if [ "$(cat "$CODE/services/$svc/.deps.sum" 2>/dev/null)" != "$sum" ]; then
      echo "installing $svc"
      (cd "$CODE/services/$svc" && quiet as_user npm ci --no-audit --no-fund)
      echo "$sum" | as_user tee "$CODE/services/$svc/.deps.sum" >/dev/null
    fi
  done

  say "4/6 settings and the reporter key"
  if [ -f "$CODE/.env" ]; then
    echo "settings kept as they are"
  else
    # Private from its first byte: the key is written into it next.
    install -o "$RUN_AS" -g "$RUN_AS" -m 600 /dev/null "$CODE/.env.new"
    sed "s|@PUBLIC_URL@|$url|" "$CODE/reporter-kit/env.template" > "$CODE/.env.new"
    mv "$CODE/.env.new" "$CODE/.env"
    echo "settings written; this server is $url"
  fi
  (cd "$CODE/services/aggregator" && as_user env REPORTER_ENV_PATH="$CODE/.env" npm run --silent reporter -- init)
  # Let go of the round's lock before any service is restarted: a daemon
  # started from here would inherit it and hold it for good.
  exec 9<&-

  say "5/6 the web address of the evidence"
  install -m 644 "$CODE/scripts/nginx/secondary.conf" /etc/nginx/sites-available/anchor-status
  install -d /etc/systemd/system/nginx.service.d
  install -m 644 "$CODE/scripts/nginx/restart.conf" /etc/systemd/system/nginx.service.d/restart.conf
  ln -sfn /etc/nginx/sites-available/anchor-status /etc/nginx/sites-enabled/anchor-status
  rm -f /etc/nginx/sites-enabled/default
  quiet nginx -t
  if [ -d /run/systemd/system ]; then
    systemctl daemon-reload
    systemctl enable -q nginx cron
    systemctl reload-or-restart nginx
    systemctl restart cron
  else
    # A container: no service manager.
    nginx -s reload 2>/dev/null || service nginx start >/dev/null
    service cron start >/dev/null
  fi
  if command -v ufw >/dev/null && ufw status | grep -q '^Status: active'; then ufw allow 80/tcp >/dev/null; fi

  say "6/6 the measuring round, every 20 minutes"
  cat > /etc/cron.d/anchor-status <<CRON
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
HOME=$DATA
*/20 * * * * $RUN_AS /usr/bin/flock -n $LOCK $CODE/scripts/collect.sh >> $LOGS/collect.log 2>&1
CRON
  chmod 644 /etc/cron.d/anchor-status
  cat > /etc/logrotate.d/anchor-status <<ROTATE
$LOGS/*.log {
    su $RUN_AS $RUN_AS
    weekly
    maxsize 50M
    rotate 4
    compress
    delaycompress
    missingok
    notifempty
    copytruncate
}
ROTATE
  chmod 644 /etc/logrotate.d/anchor-status
  ln -sfn "$CODE/reporter-kit/anchor-reporter" /usr/local/bin/anchor-reporter

  say "Done. The first round starts within 20 minutes. The first scores follow within two hours."
  echo "Nothing is written on-chain until the reporter is authorized."
  echo "Send the reporter address above to MonaRank. To see how it is going:"
  echo
  echo "  anchor-reporter status"
}

main "$@"

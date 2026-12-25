#!/usr/bin/env bash
# Rehearses the December 2026 code (Instaward 2) end to end on brand-new
# testnet contracts, before the live pair is upgraded to it. Needs no key
# from .env; every key is a throwaway funded by Friendbot.
#
#   scripts/rehearse-december.sh <registry.wasm> <oracle.wasm> <anchor_guard.wasm> [guarded_wallet.wasm]
#
#   1. the wasm both live contracts run today, under new IDs, upgraded to
#      the given wasm the way the live pair will be: registry first, then
#      oracle, each with propose_upgrade + execute_upgrade; the quorum
#      config copied from the live oracle;
#   2. three reporters apply (apply_reporter); one that is not yet
#      authorized is refused an archive root; the admin authorizes all three;
#   3. an anchor whose SIGNING_KEY is a throwaway key: attested, claimed;
#   4. a three-card round: two cards make it final, the third arrives late
#      and joins the median; the registry gets the new score; the same
#      reporter cannot send its card twice; reporter stats;
#   5. evidence archive: `npm run archive-roots` commits yesterday's root
#      for a directory of throwaway documents, served on 127.0.0.1;
#      `npm run verify-score -- --archive` must print "match"; a second
#      root for the same day and a root for today are refused;
#   6. AnchorGuard deployed against the new pair: check, is_safe and pick
#      over five anchors, one of them with a gate flag;
#   7. maintenance: an unclaimed anchor, a window in the past and a
#      73-hour window are refused; a window is announced, AnchorGuard
#      refuses the anchor while it runs, it is cancelled and the anchor
#      passes again. With the wallet's wasm given, a passkey-owned guarded
#      wallet (a software passkey, demo/passkey-wallet) also pays the
#      anchor before the window, and a payment prepared then and sent
#      while it runs must fail on chain with #3 Maintenance;
#   8. retirement: an unclaimed anchor is refused; the operator retires
#      dec_a; a new card is refused and AnchorGuard says Inactive.
#
# Every step checks its result and the script stops at the first that is
# not what it must be.
#
# Every transaction hash goes to rehearsal-december-<UTC time>.log, and the
# simulated cost of every new function to the table at its end
# (instructions, bytes written, resource fee in stroops), in the directory
# it is run from. Uses ~/.local/bin/stellar if it is there (STELLAR=... to
# choose another).
set -euo pipefail
HERE="$PWD"
cd "$(dirname "$0")/.."
REPO="$PWD"
REG_WASM="${1:-}"; ORA_WASM="${2:-}"; GUARD_WASM="${3:-}"; WALLET_WASM="${4:-}"
if [ -z "$GUARD_WASM" ]; then sed -n '2,41p' "$0" | sed 's/^# \{0,1\}//'; exit 2; fi
for f in "$REG_WASM" "$ORA_WASM" "$GUARD_WASM"; do [ -f "$f" ] || { echo "no wasm at $f"; exit 2; }; done
command -v jq >/dev/null || { echo "jq is required"; exit 2; }
command -v python3 >/dev/null || { echo "python3 is required (serves the evidence directory)"; exit 2; }
[ -d services/aggregator/node_modules ] || { echo "run npm install in services/aggregator first"; exit 2; }
if [ -n "$WALLET_WASM" ]; then
  [ -f "$WALLET_WASM" ] || { echo "no wasm at $WALLET_WASM"; exit 2; }
  WALLET_WASM="$(cd "$(dirname "$WALLET_WASM")" && pwd)/$(basename "$WALLET_WASM")"
  [ -d demo/passkey-wallet/node_modules ] || { echo "run npm install in demo/passkey-wallet first"; exit 2; }
fi

if [ -z "${STELLAR:-}" ]; then
  if [ -x "$HOME/.local/bin/stellar" ]; then STELLAR="$HOME/.local/bin/stellar"; else STELLAR=stellar; fi
fi
stellar() { "$STELLAR" "$@"; }

LIVE_REGISTRY=CBQGNUIX5ZDQOE6VBDHTF3SSWSCNMYK37ES5CBYUTQAED7NLZOFEE4AB
LIVE_ORACLE=CBDDBO5YU3MERDJ7LFA5RIXFORW5HI3NKMK67TG5TPO5QT64M5GUWGWU
RPC=https://soroban-testnet.stellar.org
PASSPHRASE="Test SDF Network ; September 2015"
NET=(--network testnet)
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
LOG="$HERE/rehearsal-december-$STAMP.log"
WORK=$(mktemp -d)
SERVER_PID=
cleanup() {
  if [ -n "$SERVER_PID" ]; then kill "$SERVER_PID" 2>/dev/null || true; wait "$SERVER_PID" 2>/dev/null || true; fi
  rm -rf "$WORK"
}
trap cleanup EXIT
COSTS="$WORK/costs"
: >"$COSTS"

log() { echo "$*" | tee -a "$LOG"; }
txof() { sed -n -E 's/.*Signing transaction: ([0-9a-f]{64}).*/\1/p' "$1" | tail -1; }
addr() { stellar keys address "$1"; }
secret() { stellar keys secret "$1"; }
# Simulates a call as identity $1 and adds its cost to the table.
cost() {
  local who="$1" label="$2"; shift 2
  local xdr
  xdr=$(stellar contract invoke "${NET[@]}" --source "$who" --build-only "$@" 2>/dev/null) || { echo "$label	(could not build)" >>"$COSTS"; return 0; }
  (cd services/aggregator && node --input-type=module -e '
    import { rpc, TransactionBuilder } from "@stellar/stellar-sdk";
    const [xdr, label, url, passphrase] = process.argv.slice(1);
    const s = await new rpc.Server(url).simulateTransaction(TransactionBuilder.fromXDR(xdr, passphrase));
    if (rpc.Api.isSimulationError(s)) { console.log(`${label}\t(simulation failed)`); process.exit(0); }
    const r = s.transactionData.build().toXdrObject().resources;
    console.log(`${label}\t${r.instructions}\t${r.writeBytes}\t${s.minResourceFee}`);
  ' "$xdr" "$label" "$RPC" "$PASSPHRASE") >>"$COSTS" 2>/dev/null || echo "$label	(simulation failed)" >>"$COSTS"
}
# A contract call signed by identity $1; logs its transaction.
call() {
  local who="$1" label="$2"; shift 2
  local out
  out=$(stellar contract invoke "${NET[@]}" --source "$who" "$@" 2>"$WORK/err") || { cat "$WORK/err" >&2; return 1; }
  log "  $label: tx $(txof "$WORK/err")"
  printf '%s' "$out"
}
# The same, with its simulated cost in the table first.
costed() { cost "$@"; call "$@"; }
# A call that must fail with contract error #$3; logs the error.
refused() {
  local who="$1" label="$2" code="$3"; shift 3
  if stellar contract invoke "${NET[@]}" --source "$who" "$@" >/dev/null 2>"$WORK/err"; then
    log "  $label: SUCCEEDED, but must be refused"; exit 1
  fi
  local got
  got=$(grep -o -E 'Error\(Contract, #[0-9]+\)' "$WORK/err" | sort -u | tr '\n' ' ')
  log "  $label: refused, $got"
  case "$got" in *"#$code)"*) ;; *) log "  expected Error(Contract, #$code)"; cat "$WORK/err" >&2; exit 1 ;; esac
}
# Stops the rehearsal unless $2 (what happened) equals $3 (what must).
must() {
  if [ "$2" != "$3" ]; then log "  FAILED: $1 is '$2', must be '$3'"; exit 1; fi
}
look() { stellar contract invoke "${NET[@]}" --source "$ADMIN" --send=no "$@" 2>/dev/null; }
# An aggregator command against the fresh pair, on testnet, whatever .env says.
agg() {
  (cd services/aggregator && env ANCHOR_REGISTRY_CONTRACT_ID="$REG" PERFORMANCE_ORACLE_CONTRACT_ID="$ORA" \
    SOROBAN_RPC_URL="$RPC" SOROBAN_NETWORK_PASSPHRASE="$PASSPHRASE" "$@") 2>&1 | grep -v -i localstorage
}
raw() { (cd services/aggregator && node -e "console.log(Buffer.from(require('@stellar/stellar-sdk').StrKey.decodeEd25519PublicKey(process.argv[1])).toString('hex'))" "$1" 2>/dev/null); }
sha() { printf '%s' "$1" | shasum -a 256 | cut -c1-64; }

log "== rehearsal of the December 2026 code, $STAMP"
log "registry wasm     $(shasum -a 256 "$REG_WASM" | cut -c1-64)"
log "oracle wasm       $(shasum -a 256 "$ORA_WASM" | cut -c1-64)"
log "AnchorGuard wasm  $(shasum -a 256 "$GUARD_WASM" | cut -c1-64)"
[ -z "$WALLET_WASM" ] || log "wallet wasm       $(shasum -a 256 "$WALLET_WASM" | cut -c1-64)"
log "stellar CLI       $(stellar --version | head -1)"

for name in admin r1 r2 r3 operator signer; do
  stellar keys generate "dec-$name-$STAMP" "${NET[@]}" --fund >/dev/null 2>&1
done
ADMIN="dec-admin-$STAMP"; R1="dec-r1-$STAMP"; R2="dec-r2-$STAMP"; R3="dec-r3-$STAMP"
OP="dec-operator-$STAMP"; SIGNER="dec-signer-$STAMP"
short() { addr "$1" | cut -c1-8; }
# Uploading new code costs thousands of XLM on testnet while its state is
# near the target size (22 Dec 2026: registry 9,577, oracle 15,436,
# AnchorGuard 2,523 XLM). Friendbot gives 10,000 a key: merge EXTRA_FUNDS
# more throwaway keys (default 3) into the admin.
for i in $(seq 1 "${EXTRA_FUNDS:-3}"); do
  stellar keys generate "dec-fund$i-$STAMP" "${NET[@]}" --fund >/dev/null 2>&1
  stellar tx new account-merge "${NET[@]}" --source "dec-fund$i-$STAMP" --account "$(addr "$ADMIN")" >/dev/null 2>"$WORK/err" \
    || { cat "$WORK/err" >&2; exit 1; }
done
log "admin balance: $(curl -s "https://horizon-testnet.stellar.org/accounts/$(addr "$ADMIN")" | jq -r '.balances[] | select(.asset_type=="native") | .balance') XLM"

log "1. the live code under new IDs, upgraded registry first:"
stellar contract fetch "${NET[@]}" --id "$LIVE_REGISTRY" -o "$WORK/registry-live.wasm" >/dev/null 2>&1
stellar contract fetch "${NET[@]}" --id "$LIVE_ORACLE" -o "$WORK/oracle-live.wasm" >/dev/null 2>&1
REG=$(stellar contract deploy "${NET[@]}" --source "$ADMIN" --wasm "$WORK/registry-live.wasm" 2>/dev/null)
ORA=$(stellar contract deploy "${NET[@]}" --source "$ADMIN" --wasm "$WORK/oracle-live.wasm" 2>/dev/null)
TOKEN=$(stellar contract id asset --asset native "${NET[@]}")
log "  fresh registry $REG (live code $(shasum -a 256 "$WORK/registry-live.wasm" | cut -c1-8))"
log "  fresh oracle   $ORA (live code $(shasum -a 256 "$WORK/oracle-live.wasm" | cut -c1-8))"
call "$ADMIN" "registry init" --id "$REG" -- init --admin "$(addr "$ADMIN")" --oracle_address "$ORA" --token_address "$TOKEN" >/dev/null
call "$ADMIN" "oracle init" --id "$ORA" -- init --admin "$(addr "$ADMIN")" --registry_address "$REG" >/dev/null
ANCHORS=(dec_a dec_b dec_c dec_d dec_e)
for a in "${ANCHORS[@]}"; do
  call "$ADMIN" "register $a" --id "$REG" -- register_anchor --operator "$(addr "$ADMIN")" --anchor_id "$a" \
    --name "$a" --domain "${a//_/-}.invalid" --source_type RealTestnet >/dev/null
done
for c in "$REG $REG_WASM registry" "$ORA $ORA_WASM oracle"; do
  set -- $c
  hash=$(stellar contract upload "${NET[@]}" --source "$ADMIN" --wasm "$2" 2>"$WORK/err") || { cat "$WORK/err" >&2; exit 1; }
  log "  $3 code uploaded: tx $(txof "$WORK/err")"
  call "$ADMIN" "$3 propose_upgrade" --id "$1" -- propose_upgrade --wasm_hash "$hash" >/dev/null
  call "$ADMIN" "$3 execute_upgrade" --id "$1" -- execute_upgrade >/dev/null
done

log "2. three reporters apply, the admin authorizes them:"
META=$(sha "rehearsal reporter setup $STAMP")
for r in "$R1" "$R2" "$R3"; do
  costed "$r" "apply_reporter $(short "$r")" --id "$ORA" -- apply_reporter --reporter "$(addr "$r")" \
    --source_type RealTestnet --metadata_hash "$META" >/dev/null
done
cost "$ADMIN" "get_applications" --id "$ORA" -- get_applications
waiting=$(look --id "$ORA" -- get_applications | jq -r 'length')
log "  waiting: $waiting application(s)"
must "applications waiting" "$waiting" 3
YESTERDAY=$(( $(date -u +%s) / 86400 - 1 ))
refused "$R3" "archive root from a reporter not yet authorized" 3 --id "$ORA" -- commit_archive_root \
  --reporter "$(addr "$R3")" --day "$YESTERDAY" --root "$(sha early)"
for r in "$R1" "$R2" "$R3"; do
  costed "$ADMIN" "authorize_reporter $(short "$r")" --id "$ORA" -- authorize_reporter --reporter "$(addr "$r")" --source_type RealTestnet >/dev/null
done
waiting=$(look --id "$ORA" -- get_applications | jq -r 'length')
log "  waiting after approval: $waiting application(s)"
must "applications waiting after approval" "$waiting" 0
QUORUM=$(look --id "$LIVE_ORACLE" -- get_quorum_config)
call "$ADMIN" "set_quorum_config as live $QUORUM" --id "$ORA" -- set_quorum_config --config "$QUORUM" >/dev/null
ROUND=$(jq -r .round_seconds <<<"$QUORUM")
THRESHOLD=$(jq -r .threshold <<<"$QUORUM")
[ "$THRESHOLD" = 2 ] || { log "  the live threshold is $THRESHOLD; this rehearsal assumes 2"; exit 1; }

log "3. dec_a gets a SIGNING_KEY (a throwaway key) and is claimed:"
KEYHEX=$(raw "$(addr "$SIGNER")")
for r in "$R1" "$R2"; do
  call "$r" "attest by $(short "$r")" --id "$ORA" -- attest_signing_key --reporter "$(addr "$r")" \
    --anchor_id dec_a --signing_key "$KEYHEX" >/dev/null
done
log "  $(agg CLAIM_SIGNING_SECRET="$(secret "$SIGNER")" OPERATOR_SECRET="$(secret "$OP")" npm run --silent d3 -- claim dec_a)"
[ "$(look --id "$REG" -- get_claim --anchor_id dec_a | jq -r .operator)" = "$(addr "$OP")" ] || { log "  CLAIM FAILED"; exit 1; }

log "4. a three-card round on dec_a, the third card late:"
NOW=$(date -u +%s)
if [ "$ROUND" -gt 0 ]; then W=$(( (NOW / ROUND - 1) * ROUND )); else W=$(( NOW - 3600 )); fi
card() { echo "{\"score\":$1,\"availability\":100,\"speed\":90,\"integrity\":83,\"market\":null,\"confidence\":${3:-80},\"flags\":${4:-0},\"window_end\":$2,\"methodology_version\":2,\"inputs_hash\":\"$(printf '%064x' "$1")\"}"; }
costed "$R1" "card 84 from $(short "$R1")" --id "$ORA" -- publish_score_card --reporter "$(addr "$R1")" --anchor_id dec_a --card "$(card 84 $W)" >/dev/null
costed "$R2" "card 76 from $(short "$R2") (final)" --id "$ORA" -- publish_score_card --reporter "$(addr "$R2")" --anchor_id dec_a --card "$(card 76 $W)" >/dev/null
card_score() { look --id "$ORA" -- get_score_card --anchor_id dec_a | jq -r .score; }
reg_score() { look --id "$REG" -- get_anchor_info --anchor_id dec_a | jq -r .score; }
log "  after two: card $(card_score), registry $(reg_score) (lower median of 84 and 76)"
must "card after two" "$(card_score)" 76
must "registry score after two" "$(reg_score)" 76
costed "$R3" "late card 82 from $(short "$R3")" --id "$ORA" -- publish_score_card --reporter "$(addr "$R3")" --anchor_id dec_a --card "$(card 82 $W)" >/dev/null
log "  after the late card: card $(card_score), registry $(reg_score) (median of 84, 76, 82)"
must "card after the late card" "$(card_score)" 82
must "registry score after the late card" "$(reg_score)" 82
QINFO=$(look --id "$ORA" -- get_quorum_info --anchor_id dec_a)
log "  quorum: $(jq -c '{reporters: (.reporters | length), scores, spread, outliers}' <<<"$QINFO")"
must "reporters in the round" "$(jq -r '.reporters | length' <<<"$QINFO")" 3
refused "$R3" "the same reporter's card again" 12 --id "$ORA" -- publish_score_card --reporter "$(addr "$R3")" --anchor_id dec_a --card "$(card 71 $W)"
cost "$ADMIN" "get_reporter_stats" --id "$ORA" -- get_reporter_stats --reporter "$(addr "$R3")"
log "  stats of $(short "$R3"): $(look --id "$ORA" -- get_reporter_stats --reporter "$(addr "$R3")" | jq -c .)"

log "   cards for the other anchors (dec_c with a gate flag, bit 0):"
for a in dec_b dec_c dec_d dec_e; do
  flags=0; [ "$a" = dec_c ] && flags=1
  for r in "$R1" "$R2"; do
    call "$r" "card $a from $(short "$r")" --id "$ORA" -- publish_score_card --reporter "$(addr "$r")" --anchor_id "$a" --card "$(card 75 $W 80 $flags)" >/dev/null
  done
done

log "5. evidence archive of yesterday ($YESTERDAY), committed and verified:"
EV="$WORK/evidence"; mkdir -p "$EV"
DOC=
for i in 1 2 3; do
  body="{\"rehearsal\":\"$STAMP\",\"document\":$i,\"note\":\"throwaway document of a rehearsal, not evidence\"}"
  h=$(sha "$body"); printf '%s' "$body" >"$EV/$h.json"; DOC=${DOC:-$h}
done
# Written "yesterday", the way a collector would have written them.
(cd services/aggregator && node -e '
  const fs = require("fs"), path = require("path");
  const t = (Number(process.argv[2]) * 86400 + 43200);
  for (const f of fs.readdirSync(process.argv[1])) if (f.endsWith(".json")) fs.utimesSync(path.join(process.argv[1], f), t, t);
' "$EV" "$YESTERDAY")
: >"$EV/stellar.toml"
PORT=$(( 20000 + RANDOM % 20000 ))
python3 -m http.server "$PORT" --bind 127.0.0.1 --directory "$EV" >/dev/null 2>&1 &
SERVER_PID=$!
sleep 1
archive() {
  agg EVIDENCE_DIR="$EV" ARCHIVE_ROOT_LOOKBACK_DAYS=1 COLLECTOR_ROLE=primary \
    REPORTER_MAINNET_SECRET_KEY="$(secret "$R1")" REPORTER_TESTNET_SECRET_KEY="$(secret "$R1")" npm run --silent archive-roots
}
cost "$R1" "commit_archive_root" --id "$ORA" -- commit_archive_root --reporter "$(addr "$R1")" --day "$YESTERDAY" --root "$(sha cost)"
archive | sed 's/^/  /' | tee -a "$LOG"
cost "$ADMIN" "get_archive_root" --id "$ORA" -- get_archive_root --reporter "$(addr "$R1")" --day "$YESTERDAY"
log "  on-chain: $(look --id "$ORA" -- get_archive_root --reporter "$(addr "$R1")" --day "$YESTERDAY" | jq -c .)"
log "  archive-roots again (must commit nothing new):"
archive | sed 's/^/  /' | tee -a "$LOG"
VERIFY=$(agg EVIDENCE_BASE_URL="http://127.0.0.1:$PORT/" STELLAR_TOML_URL="http://127.0.0.1:$PORT/stellar.toml" \
  npm run --silent verify-score -- --archive "$DOC" --reporter "$(addr "$R1")" --day "$YESTERDAY" || true)
echo "$VERIFY" | sed 's/^/  /' | tee -a "$LOG"
[ "$(echo "$VERIFY" | tail -1)" = match ] || { log "  verify-score did not print match"; exit 1; }
refused "$R1" "a second root for the same day" 32 --id "$ORA" -- commit_archive_root --reporter "$(addr "$R1")" --day "$YESTERDAY" --root "$(sha other)"
refused "$R1" "a root for today" 31 --id "$ORA" -- commit_archive_root --reporter "$(addr "$R1")" --day "$((YESTERDAY + 1))" --root "$(sha today)"
for r in "$R2" "$R3"; do
  call "$r" "root of yesterday from $(short "$r")" --id "$ORA" -- commit_archive_root --reporter "$(addr "$r")" --day "$YESTERDAY" --root "$(sha "$r")" >/dev/null
done

log "6. AnchorGuard against the new pair:"
GUARD=$(stellar contract deploy "${NET[@]}" --source "$ADMIN" --wasm "$GUARD_WASM" -- --oracle "$ORA" --registry "$REG" 2>"$WORK/err") || { cat "$WORK/err" >&2; exit 1; }
log "  AnchorGuard $GUARD: tx $(txof "$WORK/err")"
POLICY=$(look --id "$GUARD" -- default_policy --min_score 60 --min_confidence 50)
log "  default_policy(60, 50): $POLICY"
gcheck() {
  if stellar contract invoke "${NET[@]}" --source "$ADMIN" --send=no --id "$GUARD" -- check --anchor_id "$1" --policy "$POLICY" >/dev/null 2>"$WORK/gerr"; then
    echo pass
  else
    grep -o -E 'Error\(Contract, #[0-9]+\)' "$WORK/gerr" | head -1 | sed -E 's/.*#([0-9]+).*/#\1/'
  fi
}
G=$(gcheck dec_a); log "  check dec_a: $G"; must "check dec_a" "$G" pass
G=$(gcheck dec_c); log "  check dec_c (gate flag): $G (5 = GateFlag)"; must "check dec_c" "$G" "#5"
log "  is_safe dec_a: $(look --id "$GUARD" -- is_safe --anchor_id dec_a --min_score 60 --min_confidence 50)"
CANDS=$(printf '"%s",' dec_c dec_b dec_d dec_e dec_a | sed 's/,$//')
PICKED=$(look --id "$GUARD" -- pick --candidates "[$CANDS]" --policy "$POLICY" | tr -d '"')
log "  pick [$CANDS]: $PICKED (dec_a scores 82, the rest 75, dec_c is flagged)"
must "pick" "$PICKED" dec_a
cost "$ADMIN" "AnchorGuard check" --id "$GUARD" -- check --anchor_id dec_a --policy "$POLICY"
cost "$ADMIN" "AnchorGuard is_safe" --id "$GUARD" -- is_safe --anchor_id dec_a --min_score 60 --min_confidence 50
cost "$ADMIN" "AnchorGuard pick (5 candidates)" --id "$GUARD" -- pick --candidates "[$CANDS]" --policy "$POLICY"

log "7. maintenance on dec_a:"
NOTE=$(sha "rehearsal maintenance note $STAMP")
NOW=$(date -u +%s)
refused "$ADMIN" "a window on dec_b, which nobody claimed" 24 --id "$REG" -- announce_maintenance --anchor_id dec_b \
  --starts_at $((NOW + 600)) --ends_at $((NOW + 4200)) --note_hash "$NOTE"
refused "$OP" "a window that started an hour ago" 25 --id "$REG" -- announce_maintenance --anchor_id dec_a \
  --starts_at $((NOW - 3600)) --ends_at $((NOW + 3600)) --note_hash "$NOTE"
refused "$OP" "a 73-hour window" 27 --id "$REG" -- announce_maintenance --anchor_id dec_a \
  --starts_at $((NOW + 600)) --ends_at $((NOW + 600 + 73 * 3600)) --note_hash "$NOTE"
# The wallet needs about a minute before the window for its two payments.
LEAD=90; [ -z "$WALLET_WASM" ] || LEAD=150
START=$(( $(date -u +%s) + LEAD ))
costed "$OP" "announce_maintenance, starts in $LEAD s, 1 hour" --id "$REG" -- announce_maintenance --anchor_id dec_a \
  --starts_at $START --ends_at $((START + 3600)) --note_hash "$NOTE" >/dev/null
cost "$ADMIN" "get_maintenance" --id "$REG" -- get_maintenance --anchor_id dec_a
log "  window: $(look --id "$REG" -- get_maintenance --anchor_id dec_a | jq -c .)"
G=$(gcheck dec_a); log "  check dec_a before it starts: $G"; must "check before the window" "$G" pass
if [ -n "$WALLET_WASM" ]; then
  log "   a guarded wallet pays dec_a before the window and is refused while it runs:"
  (cd demo/passkey-wallet && COSTS_OUT="$COSTS" SOROBAN_RPC_URL="$RPC" \
    node test/maintenance-testnet.mjs "$WALLET_WASM" "$GUARD" "$REG" dec_a 2>&1) | tee -a "$LOG"
fi
while [ "$(date -u +%s)" -lt $((START + 15)) ]; do sleep 5; done
G=$(gcheck dec_a); log "  check dec_a while it runs: $G (3 = Maintenance)"; must "check during the window" "$G" "#3"
log "  card while it runs: $(card_score) (the window changes no score)"
must "card during the window" "$(card_score)" 82
cost "$OP" "cancel_maintenance" --id "$REG" -- cancel_maintenance --anchor_id dec_a
call "$OP" "cancel_maintenance" --id "$REG" -- cancel_maintenance --anchor_id dec_a >/dev/null
CANCELLED=$(look --id "$REG" -- get_maintenance --anchor_id dec_a | jq -r .cancelled)
log "  window cancelled: $CANCELLED"; must "window cancelled" "$CANCELLED" true
G=$(gcheck dec_a); log "  check dec_a after the cancel: $G"; must "check after the cancel" "$G" pass

log "8. retirement of dec_a:"
REASON=$(sha "rehearsal retirement statement $STAMP")
refused "$ADMIN" "retiring dec_b, which nobody claimed" 24 --id "$REG" -- retire_anchor --anchor_id dec_b --reason_hash "$REASON"
costed "$OP" "retire_anchor" --id "$REG" -- retire_anchor --anchor_id dec_a --reason_hash "$REASON" >/dev/null
log "  status: $(look --id "$REG" -- get_anchor_status --anchor_id dec_a | jq -c .)"
NEXT=$(( W + (ROUND > 0 ? ROUND : 60) ))
refused "$R1" "a new card for the retired anchor" 10 --id "$ORA" -- publish_score_card --reporter "$(addr "$R1")" --anchor_id dec_a --card "$(card 84 $NEXT)"
G=$(gcheck dec_a); log "  check dec_a: $G (2 = Inactive)"; must "check after retirement" "$G" "#2"

log ""
log "simulated cost (testnet RPC, $STAMP):"
log "$(printf '%-48s %12s %8s %12s' call instructions written 'fee, stroops')"
while IFS=$'\t' read -r label cpu write fee; do
  log "$(printf '%-48s %12s %8s %12s' "$label" "$cpu" "${write:-}" "${fee:-}")"
done <"$COSTS"
log ""
log "registry  $REG"
log "oracle    $ORA"
log "guard     $GUARD"
log "== December rehearsal passed; log: $LOG"

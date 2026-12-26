#!/usr/bin/env bash
# Deploys AnchorGuard next to the live registry and oracle (TESTNET), and
# checks a deployed one.
#
#   scripts/deploy-guard.sh plan             everything deploy checks, and the
#                                            simulated fee; sends nothing
#   scripts/deploy-guard.sh deploy           the same, then deploys
#   scripts/deploy-guard.sh check <guard id> [anchor id ...]
#                                            read-only: its code, the two
#                                            contracts it reads, and its answer
#                                            for each anchor
#
# Nothing is built here. The code deployed is the wasm that passed
# scripts/rehearse-december.sh, already uploaded to testnet, by its hash. It
# goes out only if the registry and the oracle run the code it was rehearsed
# with, so not before their December 2026 upgrade.
#
# plan and deploy sign with SIGNER (a stellar-cli identity or a secret), or
# DEPLOYER_SECRET_KEY from .env. The key pays the fee and gets no rights:
# AnchorGuard has no admin. REGISTRY, ORACLE: another pair (a rehearsal's).
# MAX_FEE_XLM: stop above this fee (default 50). Uses ~/.local/bin/stellar if
# it is there (STELLAR=... to choose another).
set -euo pipefail
cd "$(dirname "$0")/.."

REGISTRY="${REGISTRY:-CBQGNUIX5ZDQOE6VBDHTF3SSWSCNMYK37ES5CBYUTQAED7NLZOFEE4AB}"
ORACLE="${ORACLE:-CBDDBO5YU3MERDJ7LFA5RIXFORW5HI3NKMK67TG5TPO5QT64M5GUWGWU}"
# What the 26 Dec 2026 rehearsal ran.
REGISTRY_CODE=d5c87321b14b1b55219c6bb49b26cb741e2f7301e524cf74cfc16d4bbf3f5aa3
ORACLE_CODE=da53dcad8c4c6165997bafde4390bc9c19e2bec6b2f08f18840954c7ddb125f7
GUARD_CODE=c3041d8fb6ac8cd8e3563741e4ba64c0696994e1690e44eea4f059e4773dbbbb
MAX_FEE_XLM="${MAX_FEE_XLM:-50}"
# Reads are simulations; they need an existing account and no signature.
READER=GBLHN3SLZUV245KXQNCL5I6RWJ6RT3EMKHKLJNOIU77XU2WW5X2MJO2F
TOML=dashboard/public/.well-known/stellar.toml
NET=(--network testnet)

usage() { sed -n '2,22p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
die() { echo "STOPPED: $*" >&2; exit 1; }
command -v jq >/dev/null || die "jq is required"
if [ -z "${STELLAR:-}" ]; then
  if [ -x "$HOME/.local/bin/stellar" ]; then STELLAR="$HOME/.local/bin/stellar"; else STELLAR=stellar; fi
fi
stellar() { "$STELLAR" "$@"; }
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

code_of() { stellar contract info hash "${NET[@]}" --id "$1" 2>"$WORK/err" || { cat "$WORK/err" >&2; die "could not read the code of $1"; }; }
expect_code() {
  local got; got=$(code_of "$2")
  [ "$got" = "$3" ] || die "$1 $2 runs $got, not the rehearsed $3.${4:-}"
  echo "  $1 code ${got:0:8}… as rehearsed"
}
look() { stellar contract invoke "${NET[@]}" --source-account "$READER" --send=no --id "$GUARD" -- "$@" 2>"$WORK/err"; }
read_or_die() { look "$@" || { cat "$WORK/err" >&2; die "$1 could not be read"; }; }
reason() {
  case "$1" in
    1) echo Unknown ;; 2) echo Inactive ;; 3) echo Maintenance ;; 4) echo Withheld ;;
    5) echo GateFlag ;; 6) echo BelowConfidence ;; 7) echo BelowScore ;; *) echo "error $1" ;;
  esac
}

check_guard() {
  GUARD="$1"; shift
  local policy id code safe cands="" picked
  echo "AnchorGuard $GUARD"
  expect_code AnchorGuard "$GUARD" "$GUARD_CODE"
  [ "$(read_or_die get_registry | tr -d '"')" = "$REGISTRY" ] || die "it reads another registry than $REGISTRY"
  [ "$(read_or_die get_oracle | tr -d '"')" = "$ORACLE" ] || die "it reads another oracle than $ORACLE"
  echo "  reads $REGISTRY and $ORACLE"
  [ $# -gt 0 ] || return 0
  policy=$(read_or_die default_policy --min_score 60 --min_confidence 50)
  echo "  under a policy of score 60, confidence 50:"
  for id in "$@"; do
    if look check --anchor_id "$id" --policy "$policy" >/dev/null; then
      echo "    $id: safe"; safe=true
    else
      code=$(sed -n -E 's/.*Error\(Contract, #([0-9]+)\).*/\1/p' "$WORK/err" | head -1)
      [ -n "$code" ] || { cat "$WORK/err" >&2; die "check $id could not be read"; }
      echo "    $id: refused, #$code $(reason "$code")"; safe=false
    fi
    [ "$(read_or_die is_safe --anchor_id "$id" --min_score 60 --min_confidence 50)" = "$safe" ] || die "is_safe $id does not agree with check"
    cands="$cands${cands:+,}\"$id\""
  done
  if [ $# -le 5 ]; then
    picked=$(read_or_die pick --candidates "[$cands]" --policy "$policy" | tr -d '"')
    echo "    pick: $picked"
  fi
}

# Everything that must hold before a deploy. Leaves the fee in FEE.
prepare() {
  if [ -z "${SIGNER:-}" ] && [ -f .env ]; then SIGNER=$(set +eu; . ./.env >/dev/null 2>&1; printf %s "${DEPLOYER_SECRET_KEY:-}"); fi
  [ -n "${SIGNER:-}" ] || die "set SIGNER, or DEPLOYER_SECRET_KEY in .env"
  # From here, which keeps a secret out of the process list.
  export STELLAR_ACCOUNT="$SIGNER"
  local hint=" The December upgrade has to be executed first."
  expect_code registry "$REGISTRY" "$REGISTRY_CODE" "$hint"
  expect_code oracle "$ORACLE" "$ORACLE_CODE" "$hint"
  stellar contract fetch "${NET[@]}" --wasm-hash "$GUARD_CODE" --out-file "$WORK/guard.wasm" 2>"$WORK/err" \
    || { cat "$WORK/err" >&2; die "AnchorGuard's code $GUARD_CODE is not on testnet"; }
  [ "$(shasum -a 256 "$WORK/guard.wasm" | cut -c1-64)" = "$GUARD_CODE" ] || die "the code on testnet does not match its hash"
  echo "  AnchorGuard code ${GUARD_CODE:0:8}… is on testnet"
  # --build-only refuses --wasm-hash (stellar-cli 28.0.0), hence the file.
  stellar contract deploy "${NET[@]}" --wasm "$WORK/guard.wasm" --build-only -- --oracle "$ORACLE" --registry "$REGISTRY" >"$WORK/tx" 2>"$WORK/err" \
    || { cat "$WORK/err" >&2; die "could not build the deploy transaction"; }
  stellar tx simulate "${NET[@]}" <"$WORK/tx" >"$WORK/sim" 2>"$WORK/err" \
    || { cat "$WORK/err" >&2; die "the deploy fails in simulation"; }
  stellar tx decode <"$WORK/sim" >"$WORK/sim.json"
  local payer fee
  payer=$(jq -r '.tx.tx.source_account' "$WORK/sim.json")
  fee=$(jq -r '.tx.tx.fee' "$WORK/sim.json")
  [[ "$fee" =~ ^[0-9]+$ ]] || die "no fee in the simulated transaction"
  echo "  paid by $payer"
  grep -q "\"$payer\"" "$TOML" || echo "  note: that account is not in ACCOUNTS of $TOML, which says it lists every account we control"
  echo "  simulated fee $(awk -v f="$fee" 'BEGIN{printf "%.4f", f/1e7}') XLM (limit $MAX_FEE_XLM)"
  awk -v f="$fee" -v m="$MAX_FEE_XLM" 'BEGIN{exit !(f/1e7 <= m)}' || die "the fee is above $MAX_FEE_XLM XLM; testnet write fees spike at times, try again later"
}

case "${1:-}" in
  plan) prepare; echo "Ready. Nothing was sent." ;;
  deploy)
    prepare
    GUARD=$(stellar contract deploy "${NET[@]}" --wasm-hash "$GUARD_CODE" -- --oracle "$ORACLE" --registry "$REGISTRY" 2>"$WORK/deploy.err") \
      || { cat "$WORK/deploy.err" >&2; die "the deploy failed. Before trying again, see whether its transaction went through"; }
    tx=$(sed -n -E 's/.*Signing transaction: ([0-9a-f]{64}).*/\1/p' "$WORK/deploy.err" | tail -1)
    echo "Deployed AnchorGuard $GUARD"
    echo "  https://stellar.expert/explorer/testnet/tx/$tx"
    echo
    echo "README.md, \"Deployed testnet contracts\":"
    echo "| \`AnchorGuard\` | [\`$GUARD\`](https://stellar.expert/explorer/testnet/contract/$GUARD) |"
    echo "$TOML, under MONA_PERFORMANCE_ORACLE:"
    echo "MONA_ANCHOR_GUARD = \"$GUARD\""
    echo
    check_guard "$GUARD" || die "deployed, but the check above did not pass: scripts/deploy-guard.sh check $GUARD"
    ;;
  check)
    [ -n "${2:-}" ] || usage
    guard="$2"; shift 2
    if [ $# -eq 0 ]; then set -- ref1_monarank_xyz_testnet stellar_test_anchor sofizpay_com; fi
    check_guard "$guard" "$@"
    ;;
  *) usage ;;
esac

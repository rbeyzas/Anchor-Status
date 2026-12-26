# AnchorGuard

A Soroban contract that answers "is this anchor safe to send to right now,
and if not, why?" in one call, for any wallet or contract. It reads the
PerformanceOracle's verdict and the AnchorRegistry's status and maintenance
window through cross-contract calls. It stores only those two addresses,
holds nothing, has no admin, and every function only reads.

## Functions

| Function | Returns |
| --- | --- |
| `is_safe(anchor_id, min_score, min_confidence)` | `bool`: whether the anchor passes `default_policy(min_score, min_confidence)` |
| `check(anchor_id, policy)` | `Ok(())`, or fails with the `GuardError` that says why; a contract that calls it stops there |
| `pick(candidates, policy)` | the highest-scoring anchor among `candidates` that passes `policy`, the first listed on a tie; `None` if none does. At most 5 candidates |
| `default_policy(min_score, min_confidence)` | the policy `is_safe` applies |
| `get_oracle()`, `get_registry()` | the two contracts it reads, set at deployment |

The caller keeps the asset-to-anchor mapping and passes the candidates.

A policy can only ask for more than `is_safe` does: the gate flags always
block and a card is never trusted after a day. So whatever the policy,
`pick` returns no anchor for which `is_safe(id, policy.min_score,
policy.min_confidence)` is false.

## Policy

| Field | Meaning | Default |
| --- | --- | --- |
| `min_score` | lowest acceptable score of record, 0–100 | caller's |
| `min_confidence` | lowest acceptable card confidence, 0–100 | caller's |
| `blocked_flags` | card flags that make the anchor unsafe, on top of `GATE_FLAGS` (the flags that cap a score in [`docs/SCORING.md`](../../docs/SCORING.md) section 8: bits 0–4, 8, 9), which always do | `GATE_FLAGS` |
| `max_card_age` | seconds since the card's window ended; older is not trusted. At most one day; 0, or more than a day, means one day | one day |
| `maintenance_margin` | seconds; a window that starts within this counts as in force | 0 |

## Reasons, in the order they are checked

| `GuardError` | When |
| --- | --- |
| `Unknown` (1) | not registered |
| `Inactive` (2) | deactivated or retired |
| `Maintenance` (3) | inside a window its operator announced, or within the margin before one |
| `Unknown` (1) | no quorum score card (a score from single reports does not count), or the card is older than `max_card_age` |
| `Withheld` (4) | the card's confidence is too low for its score to be shown, or a dispute against it was upheld |
| `GateFlag` (5) | the card carries a flag in `blocked_flags` |
| `BelowConfidence` (6) | confidence under `min_confidence` |
| `BelowScore` (7) | score of record under `min_score` |

`TooManyCandidates` (8) is `pick` given more than 5 anchors.

The thresholds come last: a gate caps the score, and the reason that
matters is the gate, not the number it caps. An announced window never
helps an anchor's score (its checks count toward uptime as usual); the guard
only reports it.

## Cost

Each candidate costs four calls into the other two contracts, and each call
starts that contract's VM: about 5 MB per anchor. Measured by the SDK's
test host with all three contracts as wasm, `pick` over 5 anchors takes
12.8M CPU instructions, 26.9 MB of memory (the host's limit is 40 MiB), 31
entries read and nothing written (`tests/importable.rs`, which fails over
the host's limits). Seven anchors is the most that fits there. A
simulation on testnet gives the network's own figures.

The guard's instance lives as long as the network allows from deployment
(its constructor extends it to the maximum); nothing extends it later.
Extend it with `stellar contract extend` before it runs out.

## Deploy

[`scripts/deploy-guard.sh`](../../scripts/deploy-guard.sh) deploys it against
the live registry and oracle on testnet (`plan` shows what it would do and
sends nothing). Any funded key can deploy it; the key gets no rights over it.

## Build and test

The oracle and registry interfaces come from their built wasm
(`contractimport!`), so build them first:

```bash
(cd ../anchor-registry && stellar contract build)
(cd ../performance-oracle && stellar contract build)
stellar contract build
cargo test
```

- `src/test.rs`: every reason, their order, and `pick`, against stand-in
  contracts that answer whatever a test sets.
- `src/proptests.rs`: 10,000 random sets of candidates and policies; `pick`
  never returns an anchor for which `is_safe` (with the policy's two
  minimums) or `check` (under the policy) is false, and when one passes it
  returns the highest-scoring one.
  The run fails if it did not see every reason and both outcomes of `pick`.
- `tests/real_contracts.rs`: the same reasons against the real oracle and
  registry wasm, reached as on chain (a claim, an announced and cancelled
  window, a retirement, a deactivation, an out-of-date card).
- `tests/importable.rs`: the guard's own wasm imports cleanly (the guarded
  wallet imports it) and the cost above.

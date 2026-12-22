# Live contract fixtures

The exact code the testnet deployment runs or ran, fetched from the ledger
so the upgrade tests (`contractimport!`) start from what was really on-chain,
not from a rebuild of the source.

## On-chain on 21 December 2026

The "before" side of the next upgrade (`tests/upgrade_2026_12.rs` in each
crate; the oracle's test upgrades both contracts in the live order, registry
first). The oracle's spec lists `Error` twice, which `contractimport!`
refuses, so its test loads this file as bytes.

| File | Contract | Contract ID | wasm SHA-256 |
| --- | --- | --- | --- |
| `anchor_registry_2026_12.wasm` | AnchorRegistry | `CBQGNUIX5ZDQOE6VBDHTF3SSWSCNMYK37ES5CBYUTQAED7NLZOFEE4AB` | `e62e6e25f9121def544cfa6a7b6f11030d2a386c1c280776c0dd8297e165085a` |
| `performance_oracle_2026_12.wasm` | PerformanceOracle | `CBDDBO5YU3MERDJ7LFA5RIXFORW5HI3NKMK67TG5TPO5QT64M5GUWGWU` | `42a8d3328f2b281f59ef3f0391c2ab5a21ad82ae4d1854f30ee2963226fafa88` |

Fetched 2026-12-21. Building the source as it was that day (Rust 1.98.0,
stellar-cli 28.0.0) gives the same bytes.

## On-chain on 18 October 2026

The "before" side of the October upgrade (`tests/upgrade.rs`).

| File | Contract | Contract ID | wasm SHA-256 |
| --- | --- | --- | --- |
| `anchor_registry_live.wasm` | AnchorRegistry | `CBQGNUIX5ZDQOE6VBDHTF3SSWSCNMYK37ES5CBYUTQAED7NLZOFEE4AB` | `9b8a9ab896178a6ce3f23810490463de87d286cd9a81c55e8c4a131192b07868` |
| `performance_oracle_live.wasm` | PerformanceOracle | `CBDDBO5YU3MERDJ7LFA5RIXFORW5HI3NKMK67TG5TPO5QT64M5GUWGWU` | `0929e46823482cca5971e1896bf0453e544ed4170aaf6387e9b760a40247bde2` |

Fetched 2026-10-18. Each SHA-256 equals the wasm hash in the contract's
on-chain instance. The registry still keeps the single `AnchorIds` list
(`list_anchors`, no `anchor_count`), which is the layout the upgrade test
migrates from.

Re-fetch, and check against the chain, with:

```bash
stellar contract fetch --id <contract id> --network testnet -o contracts/fixtures/<file>.wasm
shasum -a 256 contracts/fixtures/<file>.wasm
stellar ledger entry fetch contract-data --contract <contract id> --instance --network testnet
```

After an upgrade has gone live, add the new code as a new file and keep the
older ones: each upgrade test starts from its own file.

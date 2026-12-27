# Reproducing the 3-Way Typst Benchmarks (Rust vs. Blood vs. MoonBit)

This directory contains a clean, self-contained, zero-hardcoded-numbers reproduction suite that re-runs **every** 3-way benchmark (local standalone `workerd`, live Cloudflare Edge, native arm64 CLI, and Wasm + Native toolchain compile times) and dynamically generates all 3 publication-ready 2× Retina charts directly from `results/*.json`.

## Prerequisites

- **OS / Hardware:** macOS arm64 (Apple Silicon) with `/usr/bin/time -l` (exact kernel `ri_phys_footprint` & `ru_maxrss`) and Xcode Command Line Tools (`swiftc` for 2× Retina WebKit SVG→PNG rendering).
- **Toolchains:**
  - **Rust:** `rustc 1.100.1` (`rustup` stable with `wasm32-unknown-unknown` target installed)
  - **Blood:** `blood 0.0.19` (`~/.blood/toolchains/v0.0.19`) + LLVM `wasm-ld` (`brew install lld`, `BLOOD_WASM_LD=/opt/homebrew/opt/lld/bin/wasm-ld`)
  - **MoonBit:** `moon 0.1.20261207` (`~/.moon/bin`)
  - **Binaryen:** `wasm-opt` 134 (`brew install binaryen`)
  - **Node.js & Python 3:** Node v26+ (`npm install` populates `workerd`, `wrangler`, and `cf`), Python 3.12+
- **Sibling Source Repositories (Read-Only):**
  - `./vendor/typst` (upstream Rust Typst `0.15.1` @ `e58a63a`)
  - `../typst-blood` ([`jmorrell/typst-blood`](https://github.com/jmorrell/typst-blood), override via `BLOOD_REPO`)
  - `../typst-mbt` ([`jmorrell/typst.mbt`](https://github.com/jmorrell/typst.mbt), override via `MBT_REPO`)
  - *Guarantee:* None of these working trees are ever modified. Every build-time measurement runs inside isolated temporary detached `git worktree`s under `/tmp/` that are strictly removed via `trap`/`finally`.

## Quick Commands

Run from the repository root (`typst-workers-bench/`). For live edge telemetry (`logs.workersLogs`), export `CF_ACCOUNT_ID` (and `CLOUDFLARE_ACCOUNT_ID` if deploying Workers). If running `workerd` from a fresh clone, copy or symlink `./fonts/*` into each `worker-*/public/fonts/` and place the built `.opt.wasm` binaries in `worker-*/src/`.

```bash
# 1. Full end-to-end 3-way reproduction (workerd -> edge -> native -> builds -> charts)
./scripts/reproduce-3way.sh --all

# 2. Offline / no Cloudflare auth (skips live edge; reuses existing edge JSON or falls back cleanly)
./scripts/reproduce-3way.sh --skip-edge

# 3. Run specific stages only (comma-separated subset of workerd,edge,native,builds,charts)
./scripts/reproduce-3way.sh --only workerd,native,charts

# 4. Fast chart-only regeneration from existing results/*.json (~2 seconds)
./scripts/reproduce-3way.sh --charts-only
```

## Pipeline Stages & Outputs

| Stage | Script | What It Measures | Output JSON |
| :--- | :--- | :--- | :--- |
| **`workerd`** | `scripts/bench-workerd-3way.mjs` | Pre-bundles `worker-rust`, `worker-blood`, and `worker-mbt-wasm-gc` via `wrangler deploy --dry-run` (recording raw WASM, gzip-9, and Worker upload sizes), then runs standalone `workerd serve --experimental` wrapped in `/usr/bin/time -l` with clean `SIGTERM` drain for idle baseline, cold `/health` (17 fonts), unconstrained compiles (1 cold + 2 warm × 4 docs × PDF/SVG), and `WORKERD_ISOLATE_MEMORY_MB=128` constrained compiles. Verifies `4/4` exact Rust `0.15.1` SVG SHA-256 parity. | `results/workerd-whole-memory-3way.json` |
| **`edge`** | `scripts/bench-edge-3way.mjs` | Same-minute interleaved round-robin sweep across live `typst-bench-rust`, `typst-bench-blood`, and `typst-bench-mbt-wasm-gc` (`01–04` PDF & SVG; 1 warmup + 3 measured runs rotating start order each round). Joins every `cf-ray` against Cloudflare `logs.workersLogs` via `./node_modules/.bin/cf sql query` for authoritative `$workers.cpuTimeMs`, `$workers.wallTimeMs`, `gcGapMs`, and `$workers.outcome`. Verifies `4/4` SVG parity. | `results/edge-3way-same-minute.json` |
| **`native`** | `scripts/bench-native-3way.py` | Stages & strips (`strip -x`) native arm64 binaries for Rust (`typst-cli`), Blood (`--release --lto full`), and MoonBit (`--target native --release cmd`), dynamically computes exact embedded font byte splits (`17` main OTF/TTF + `14` Foxit PFB fonts = `9.49 MiB` for Rust & MoonBit, `0` for Blood), and runs median-of-3 `/usr/bin/time -l` benchmarks across all 5 configs (`rust-1t`, `rust-mt`, `blood-1t`, `blood-mt`, `mbt`) on all 4 docs (PDF & SVG). Verifies `4/4` SVG parity. | `results/native-bench-3way.json` |
| **`builds`** | `scripts/bench-build-times-3way.py` | Sequentially times **Wasm Release** (clean + 1-line incremental, pre-`wasm-opt`, + `wasm-opt -Oz`) and **Native arm64 Release** (clean + 1-line incremental for Rust thin LTO, Blood thin & full LTO, and MoonBit with exact `MOON_CC_WRAPPER` `moonc` vs. `clang` split) inside isolated `/tmp/` detached git worktrees (`BLOOD_OBJ_CACHE=0` for cold Blood clean). | `results/toolchain-build-times-3way.json` & `results/toolchain-build-times-native.json` |
| **`charts`** | `scripts/generate-charts.py` + `scripts/svg2png.swift` | Reads 100% dynamically from `results/*.json` (zero hardcoded numbers, auto-scaled round axes, dynamic winner highlighting, XML-validated SVGs), auto-compiles `scripts/svg2png.swift` → `_build/svg2png`, and renders all 3 charts at 2× Retina resolution. | `results/charts/typst_3way_{latency,footprint,native}.{svg,png}` |

## Generated Charts (`results/charts/`)

1. **`typst_3way_latency.{svg,png}`** (`1520×610` / `3040×1220` 2× Retina) — 3-panel PDF latency: Local `workerd` Cold Compile · Local `workerd` Warm Compile · Live Cloudflare Edge CPU p50.
2. **`typst_3way_footprint.{svg,png}`** (`1420×845` / `2840×1690` 2× Retina) — 2×2 Wasm metrics: Cloudflare Worker Bundle Size · Worker Cold Initialization · Toolchain Wasm Release Build Time · Whole-Process `workerd` PDF Footprint (including `128 MiB` cap pass/fail).
3. **`typst_3way_native.{svg,png}`** (`1420×1020` / `2840×2040` 2× Retina) — Symmetrical 2×2 Native arm64 PDF metrics: Grouped Native CLI Wall Time (1T & MT pairs) · Native 1T Peak Memory Footprint · Native Release Build Time (with MoonBit `moonc` + `clang` stacked split) · Native arm64 Binary Size (Code vs. Embedded Fonts stacked split).
4. **`typst_3way_builds.{svg,png}`** (`1420×485` / `2840×970` 2× Retina) — Side-by-side Wasm Release Build Time (left) vs. Native arm64 Release Build Time (right) on a shared `0–100s` axis, highlighting MoonBit's `moonc` + `clang` native split.
5. **`typst_3way_native_vs_workerd_cold.{svg,png}`** (`1420×690` / `2840×1380` 2× Retina) — Side-by-side Native CLI Wall Time (left, 1T & MT pairs) vs. Local `workerd` Cold Compile (right, V8 Liftoff JIT) on a shared `0–1000ms` axis.

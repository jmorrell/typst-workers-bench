import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { performance } from "node:perf_hooks";

const BASE_PATH = [
  `${process.env.HOME}/.rustup/toolchains/stable-aarch64-apple-darwin/bin`,
  `${process.env.HOME}/.local/share/mise/shims`,
  `${process.env.HOME}/.moon/bin`,
  `${process.env.HOME}/.cargo/bin`,
  "/opt/homebrew/bin",
  `${process.env.HOME}/.local/bin`,
  "/usr/local/bin",
  process.env.PATH || "",
].join(":");

const ENV = { ...process.env, PATH: BASE_PATH, WRANGLER_HIDE_BANNER: "true", CI: "true" };

function runTimed(label, cmd, args, { cwd = process.cwd() } = {}) {
  console.log(`> [${label}] ${cmd} ${args.join(" ")}`);
  const t0 = performance.now();
  const res = spawnSync(cmd, args, { cwd, env: ENV, encoding: "utf8", maxBuffer: 50 * 1024 * 1024 });
  const elapsedMs = +(performance.now() - t0).toFixed(1);
  if (res.status !== 0) {
    console.error(`FAILED [${label}] (${elapsedMs}ms):`, res.stderr?.slice(-1000) || res.stdout?.slice(-1000));
    throw new Error(`Command failed for ${label}: exit ${res.status}`);
  }
  console.log(`  done in ${(elapsedMs / 1000).toFixed(2)}s (${elapsedMs}ms)`);
  return {
    cmd: `${cmd} ${args.join(" ")}`,
    elapsedMs,
    elapsedSec: +(elapsedMs / 1000).toFixed(2),
  };
}

function withOneLineEdit(filePath, marker, replacement, fn) {
  const original = fs.readFileSync(filePath, "utf8");
  if (!original.includes(marker)) {
    throw new Error(`Marker not found in ${filePath}: ${marker}`);
  }
  const modified = original.replace(marker, replacement);
  fs.writeFileSync(filePath, modified, "utf8");
  try {
    return fn();
  } finally {
    fs.writeFileSync(filePath, original, "utf8");
  }
}

const WASM_OPT_BASE = [
  "-Oz",
  "--strip-debug",
  "--strip-producers",
  "--enable-bulk-memory",
  "--enable-sign-ext",
  "--enable-nontrapping-float-to-int",
  "--enable-mutable-globals",
  "--enable-multivalue",
  "--enable-reference-types",
  "--enable-simd",
  "--enable-tail-call",
  "--enable-extended-const",
];

const WASM_OPT_GC = [
  ...WASM_OPT_BASE,
  "--enable-gc",
  "--enable-exception-handling",
];

const results = {
  timestamp: new Date().toISOString(),
  toolchainVersions: {
    rustc: spawnSync("rustc", ["--version"], { env: ENV, encoding: "utf8" }).stdout.trim(),
    cargo: spawnSync("cargo", ["--version"], { env: ENV, encoding: "utf8" }).stdout.trim(),
    moon: spawnSync("moon", ["version"], { env: ENV, encoding: "utf8" }).stdout.trim(),
    wasmOpt: spawnSync("wasm-opt", ["--version"], { env: ENV, encoding: "utf8" }).stdout.trim(),
    wrangler: spawnSync("npx", ["wrangler", "--version"], { env: ENV, encoding: "utf8" }).stdout.trim(),
  },
  targets: {},
};

// 1. MoonBit linear WASM
console.log("\n=== 1. MoonBit --target wasm --release ===");
fs.rmSync("_build/wasm", { recursive: true, force: true });
const mbtWasmClean = runTimed("mbt-wasm clean", "moon", ["build", "--target", "wasm", "--release", "mbt-engine"]);
const mbtWasmInc = withOneLineEdit(
  "mbt-engine/engine.mbt",
  "fn compile_source_impl(src_text : String, format : Int) -> Int {\n  state.output = b\"\"",
  "fn compile_source_impl(src_text : String, format : Int) -> Int {\n  let _ = 1\n  state.output = b\"\"",
  () => runTimed("mbt-wasm incremental 1-line", "moon", ["build", "--target", "wasm", "--release", "mbt-engine"]),
);
// Rebuild reverted version so artifact is clean
runTimed("mbt-wasm restore", "moon", ["build", "--target", "wasm", "--release", "mbt-engine"]);
const mbtWasmOpt = runTimed("mbt-wasm wasm-opt -Oz", "wasm-opt", [
  ...WASM_OPT_BASE,
  "_build/wasm/release/build/bench/typst_mbt_worker/typst_mbt_worker.wasm",
  "-o",
  "_opt/typst_mbt.opt.wasm",
]);
fs.copyFileSync("_opt/typst_mbt.opt.wasm", "worker-mbt/src/typst_mbt.wasm");
results.targets["mbt-wasm"] = {
  cleanFullMs: mbtWasmClean.elapsedMs,
  cleanFullSec: mbtWasmClean.elapsedSec,
  incremental1LineMs: mbtWasmInc.elapsedMs,
  incremental1LineSec: mbtWasmInc.elapsedSec,
  wasmOptMs: mbtWasmOpt.elapsedMs,
  wasmOptSec: mbtWasmOpt.elapsedSec,
  totalCleanPlusOptSec: +((mbtWasmClean.elapsedMs + mbtWasmOpt.elapsedMs) / 1000).toFixed(2),
  totalIncPlusOptSec: +((mbtWasmInc.elapsedMs + mbtWasmOpt.elapsedMs) / 1000).toFixed(2),
  note: "Clean removes _build/wasm (rebuilds all typst.mbt packages + mbt-engine from source; .mooncakes cached).",
};

// 2. MoonBit WasmGC
console.log("\n=== 2. MoonBit --target wasm-gc --release ===");
fs.rmSync("_build/wasm-gc", { recursive: true, force: true });
const mbtGcClean = runTimed("mbt-wasm-gc clean", "moon", ["build", "--target", "wasm-gc", "--release", "mbt-engine"]);
const mbtGcInc = withOneLineEdit(
  "mbt-engine/engine.mbt",
  "fn compile_source_impl(src_text : String, format : Int) -> Int {\n  state.output = b\"\"",
  "fn compile_source_impl(src_text : String, format : Int) -> Int {\n  let _ = 2\n  state.output = b\"\"",
  () => runTimed("mbt-wasm-gc incremental 1-line", "moon", ["build", "--target", "wasm-gc", "--release", "mbt-engine"]),
);
runTimed("mbt-wasm-gc restore", "moon", ["build", "--target", "wasm-gc", "--release", "mbt-engine"]);
const mbtGcOpt = runTimed("mbt-wasm-gc wasm-opt -Oz", "wasm-opt", [
  ...WASM_OPT_GC,
  "_build/wasm-gc/release/build/bench/typst_mbt_worker/typst_mbt_worker.wasm",
  "-o",
  "_opt/typst_mbt_wasm_gc.opt.wasm",
]);
fs.copyFileSync("_opt/typst_mbt_wasm_gc.opt.wasm", "worker-mbt-wasm-gc/src/typst_mbt_wasm_gc.wasm");
results.targets["mbt-wasm-gc"] = {
  cleanFullMs: mbtGcClean.elapsedMs,
  cleanFullSec: mbtGcClean.elapsedSec,
  incremental1LineMs: mbtGcInc.elapsedMs,
  incremental1LineSec: mbtGcInc.elapsedSec,
  wasmOptMs: mbtGcOpt.elapsedMs,
  wasmOptSec: mbtGcOpt.elapsedSec,
  totalCleanPlusOptSec: +((mbtGcClean.elapsedMs + mbtGcOpt.elapsedMs) / 1000).toFixed(2),
  totalIncPlusOptSec: +((mbtGcInc.elapsedMs + mbtGcOpt.elapsedMs) / 1000).toFixed(2),
  note: "Clean removes _build/wasm-gc (rebuilds all typst.mbt packages + mbt-engine from source; .mooncakes cached).",
};

// 3. MoonBit JS
console.log("\n=== 3. MoonBit --target js --release ===");
fs.rmSync("_build/js", { recursive: true, force: true });
const mbtJsClean = runTimed("mbt-js clean", "moon", ["build", "--target", "js", "--release", "mbt-engine"]);
const mbtJsInc = withOneLineEdit(
  "mbt-engine/engine.mbt",
  "fn compile_source_impl(src_text : String, format : Int) -> Int {\n  state.output = b\"\"",
  "fn compile_source_impl(src_text : String, format : Int) -> Int {\n  let _ = 3\n  state.output = b\"\"",
  () => runTimed("mbt-js incremental 1-line", "moon", ["build", "--target", "js", "--release", "mbt-engine"]),
);
runTimed("mbt-js restore", "moon", ["build", "--target", "js", "--release", "mbt-engine"]);
fs.rmSync("worker-mbt-js/_opt/dist-mbt-js", { recursive: true, force: true });
const mbtJsBundle = runTimed("mbt-js wrangler bundle (esbuild)", "npx", [
  "wrangler",
  "deploy",
  "--dry-run",
  "--config",
  "worker-mbt-js/wrangler.jsonc",
  "--outdir",
  "worker-mbt-js/_opt/dist-mbt-js",
]);
results.targets["mbt-js"] = {
  cleanFullMs: mbtJsClean.elapsedMs,
  cleanFullSec: mbtJsClean.elapsedSec,
  incremental1LineMs: mbtJsInc.elapsedMs,
  incremental1LineSec: mbtJsInc.elapsedSec,
  bundleMs: mbtJsBundle.elapsedMs,
  bundleSec: mbtJsBundle.elapsedSec,
  totalCleanPlusBundleSec: +((mbtJsClean.elapsedMs + mbtJsBundle.elapsedMs) / 1000).toFixed(2),
  totalIncPlusBundleSec: +((mbtJsInc.elapsedMs + mbtJsBundle.elapsedMs) / 1000).toFixed(2),
  note: "Clean removes _build/js (rebuilds all typst.mbt packages + mbt-engine from source); bundle is wrangler/esbuild dry-run.",
};

// 4. Rust WASM
console.log("\n=== 4. Rust cargo build --target wasm32-unknown-unknown --release ===");
runTimed("rust cargo clean (full)", "cargo", ["clean"], { cwd: "rust-engine" });
const rustCleanFull = runTimed(
  "rust clean full (crates cached)",
  "cargo",
  ["build", "--target", "wasm32-unknown-unknown", "--release"],
  { cwd: "rust-engine" },
);
runTimed("rust cargo clean -p typst-bench-rust", "cargo", ["clean", "-p", "typst-bench-rust", "--target", "wasm32-unknown-unknown", "--release"], { cwd: "rust-engine" });
const rustCleanCrate = runTimed(
  "rust clean crate only (deps cached, full LTO)",
  "cargo",
  ["build", "--target", "wasm32-unknown-unknown", "--release"],
  { cwd: "rust-engine" },
);
const rustInc = withOneLineEdit(
  "rust-engine/src/lib.rs",
  "let result = STATE.with(|s| {\n        let mut s = s.borrow_mut();",
  "let result = STATE.with(|s| {\n        let _ = 1u32;\n        let mut s = s.borrow_mut();",
  () =>
    runTimed(
      "rust incremental 1-line (full LTO)",
      "cargo",
      ["build", "--target", "wasm32-unknown-unknown", "--release"],
      { cwd: "rust-engine" },
    ),
);
runTimed("rust restore", "cargo", ["build", "--target", "wasm32-unknown-unknown", "--release"], { cwd: "rust-engine" });
const rustOpt = runTimed("rust wasm-opt -Oz", "wasm-opt", [
  ...WASM_OPT_BASE,
  "rust-engine/target/wasm32-unknown-unknown/release/typst_bench_rust.wasm",
  "-o",
  "_opt/typst_rust.opt.wasm",
]);
fs.copyFileSync("_opt/typst_rust.opt.wasm", "worker-rust/src/typst_rust.wasm");
results.targets["rust-wasm"] = {
  cleanFullMs: rustCleanFull.elapsedMs,
  cleanFullSec: rustCleanFull.elapsedSec,
  cleanCrateDepsCachedMs: rustCleanCrate.elapsedMs,
  cleanCrateDepsCachedSec: rustCleanCrate.elapsedSec,
  incremental1LineMs: rustInc.elapsedMs,
  incremental1LineSec: rustInc.elapsedSec,
  wasmOptMs: rustOpt.elapsedMs,
  wasmOptSec: rustOpt.elapsedSec,
  totalCleanFullPlusOptSec: +((rustCleanFull.elapsedMs + rustOpt.elapsedMs) / 1000).toFixed(2),
  totalIncPlusOptSec: +((rustInc.elapsedMs + rustOpt.elapsedMs) / 1000).toFixed(2),
  note: "Profile: opt-level='z', lto=true, codegen-units=1, panic='abort', strip=true. Clean full runs `cargo clean` (crates.io registry cached locally); cleanCrate runs `cargo clean -p typst-bench-rust`.",
};

fs.mkdirSync("results", { recursive: true });
fs.writeFileSync("results/toolchain-build-times.json", JSON.stringify(results, null, 2));
console.log("\nSaved results/toolchain-build-times.json:");
console.log(JSON.stringify(results.targets, null, 2));

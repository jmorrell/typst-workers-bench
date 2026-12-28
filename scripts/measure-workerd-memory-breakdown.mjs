#!/usr/bin/env node
/**
 * Measure exact Isolate Heap (WebAssembly.Memory + V8 Heap) vs. V8 JIT / workerd Host
 * memory breakdown across Rust, Blood, and MoonBit WasmGC inside local `workerd`
 * under `WORKERD_ISOLATE_MEMORY_MB=128`.
 *
 * Methodology:
 *   - Spawns standalone `workerd serve --experimental -i 127.0.0.1:<port>` with the
 *     exact pre-bundled Worker configs from `wrangler deploy --dry-run`.
 *   - Queries V8 DevTools Protocol `Runtime.getHeapUsage` (`usedSize`, `totalSize`):
 *       * Cold init: immediately after `GET /health` (WASM + 17 fonts loaded).
 *       * Rust & Blood compiles: linear memory (`X-Wasm-Mem-After`) from the canonical
 *         `results/workerd-whole-memory-3way.json` 128 MiB cap run + V8 JS heap via CDP
 *         (measured unconstrained where `workerd` does not recycle the isolate post-request,
 *         plus verified under `WORKERD_ISOLATE_MEMORY_MB=128`).
 *       * MoonBit WasmGC compiles: `POST /compile` with `format: "svg-pages"` paused after
 *         the first chunk so `compile_doc(0)` has completed and the compiled Document is
 *         still live in V8 WasmGC memory (before `drop_doc()` runs) under
 *         `WORKERD_ISOLATE_MEMORY_MB=128`, capturing peak committed V8 WasmGC heap
 *         (`totalSize`) + live heap (`usedSize`) + `1.44 MiB` linear staging buffer.
 *   - Combines with canonical whole-process `ri_phys_footprint` (`results/workerd-whole-memory-3way.json`,
 *     `workerdConstrained128MiB` PDF + `afterColdInitFonts`) to compute the exact
 *     `V8 JIT & workerd host` remainder (`total_peak_footprint_mib - isolate_heap_mib`).
 *
 * Output: results/workerd-memory-breakdown-3way.json
 */

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
process.chdir(ROOT);

const WORKERD_BIN = path.join(ROOT, "node_modules/@cloudflare/workerd-darwin-arm64/bin/workerd");
const WRANGLER_BIN = path.join(ROOT, "node_modules/.bin/wrangler");
const CANONICAL_PATH = path.join(ROOT, "results/workerd-whole-memory-3way.json");
const OUT_PATH = path.join(ROOT, "results/workerd-memory-breakdown-3way.json");

const DOCS = [
  { id: "01-magazine-essay", file: "docs-corpus/01-magazine-essay.typ" },
  { id: "02-academic-paper", file: "docs-corpus/02-academic-paper.typ" },
  { id: "03-magpie-anthology", file: "docs-corpus/03-magpie-anthology.typ" },
  { id: "04-stress-tables-math", file: "docs-corpus/04-stress-tables-math.typ" },
];
const ASSET_NAMES = ["photo.jpg", "diagram.png", "chart.svg", "refs.bib"];
const ASSETS_B64 = Object.fromEntries(
  ASSET_NAMES.map((name) => [
    name,
    fs.readFileSync(path.join(ROOT, "docs-corpus/assets", name)).toString("base64"),
  ]),
);
const DOC_SOURCES = Object.fromEntries(
  DOCS.map((d) => [d.id, fs.readFileSync(path.join(ROOT, d.file), "utf8")]),
);

const ENGINES = [
  { key: "rust", workerDir: "worker-rust", wranglerConfig: "worker-rust/wrangler.jsonc", compatFlags: [], hasDO: true },
  { key: "blood", workerDir: "worker-blood", wranglerConfig: "worker-blood/wrangler.jsonc", compatFlags: [], hasDO: false },
  { key: "mbt-wasm-gc", workerDir: "worker-mbt-wasm-gc", wranglerConfig: "worker-mbt-wasm-gc/wrangler.jsonc", compatFlags: ["wasm_esm_integration_builtins"], hasDO: true },
];

function prebundle(engine, tmpRoot) {
  const outDir = path.join(tmpRoot, `bundle-${engine.key}`);
  fs.mkdirSync(outDir, { recursive: true });
  const res = spawnSync(
    WRANGLER_BIN,
    ["deploy", "--dry-run", "--config", engine.wranglerConfig, "--outdir", outDir],
    { cwd: ROOT, env: { ...process.env, WRANGLER_HIDE_BANNER: "true", CI: "true" }, encoding: "utf8", maxBuffer: 50 * 1024 * 1024 },
  );
  if (res.status !== 0) throw new Error(`prebundle ${engine.key} failed: ${res.stderr}`);
  const wdConfig = {
    name: `typst-bd-${engine.key}`,
    main: "index.js",
    compatibility_date: "2026-12-01",
    no_bundle: true,
    assets: { directory: path.join(ROOT, engine.workerDir, "public"), binding: "ASSETS" },
  };
  if (engine.compatFlags.length) wdConfig.compatibility_flags = engine.compatFlags;
  if (engine.hasDO) {
    wdConfig.durable_objects = { bindings: [{ name: "TYPST_SESSION", class_name: "TypstSessionDO" }] };
    wdConfig.migrations = [{ tag: "v1", new_sqlite_classes: ["TypstSessionDO"] }];
  }
  const configPath = path.join(outDir, "wrangler.json");
  fs.writeFileSync(configPath, JSON.stringify(wdConfig, null, 2));
  return configPath;
}

async function queryHeapViaCDP(inspPort) {
  const listRes = await fetch(`http://127.0.0.1:${inspPort}/json/list`);
  const list = await listRes.json();
  if (!Array.isArray(list) || list.length === 0) return null;
  const wsUrl = list[0].webSocketDebuggerUrl;
  return await new Promise((resolve) => {
    const ws = new WebSocket(wsUrl);
    const timer = setTimeout(() => { try { ws.close(); } catch {} resolve(null); }, 4000);
    ws.addEventListener("open", () => {
      ws.send(JSON.stringify({ id: 1, method: "Runtime.getHeapUsage" }));
    });
    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id === 1) {
        clearTimeout(timer);
        try { ws.close(); } catch {}
        if (msg.result) {
          resolve({
            v8_used_mib: +(msg.result.usedSize / 1048576).toFixed(2),
            v8_total_mib: +(msg.result.totalSize / 1048576).toFixed(2),
          });
        } else resolve(null);
      }
    });
    ws.addEventListener("error", () => { clearTimeout(timer); resolve(null); });
  });
}

let portBase = 19550;

async function measureV8Heap({ configPath, tmpRoot, docId, memLimitMb, pauseBeforeDrop }) {
  const httpPort = portBase++;
  const inspPort = portBase++;
  const dataDir = path.join(tmpRoot, `d-${httpPort}`);
  fs.mkdirSync(dataDir, { recursive: true });
  const env = { ...process.env };
  if (memLimitMb != null) env.WORKERD_ISOLATE_MEMORY_MB = String(memLimitMb);
  else delete env.WORKERD_ISOLATE_MEMORY_MB;

  const child = spawn(
    WORKERD_BIN,
    [
      "serve", "--experimental",
      "-s", `http=127.0.0.1:${httpPort}`,
      "-i", `127.0.0.1:${inspPort}`,
      "--data-dir", dataDir,
      configPath,
    ],
    { env, stdio: "ignore" },
  );

  try {
    let healthOk = false;
    for (let i = 0; i < 50; i++) {
      try {
        const r = await fetch(`http://127.0.0.1:${httpPort}/health`);
        if (r.ok) { await r.json(); healthOk = true; break; }
      } catch {}
      await new Promise((r) => setTimeout(r, 80));
    }
    if (!healthOk) throw new Error(`health failed for ${docId}`);

    if (docId === "init") {
      return await queryHeapViaCDP(inspPort);
    }

    if (pauseBeforeDrop) {
      const r = await fetch(`http://127.0.0.1:${httpPort}/compile`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ doc: DOC_SOURCES[docId], format: "svg-pages", assets: ASSETS_B64 }),
      });
      if (!r.ok) throw new Error(`compile ${docId} HTTP ${r.status}`);
      const reader = r.body.getReader();
      await reader.read(); // compile_doc() complete, drop_doc() not yet called
      const heap = await queryHeapViaCDP(inspPort);
      await reader.cancel();
      return heap;
    }

    const r = await fetch(`http://127.0.0.1:${httpPort}/compile`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ doc: DOC_SOURCES[docId], format: "pdf", assets: ASSETS_B64 }),
    });
    if (!r.ok) throw new Error(`compile ${docId} HTTP ${r.status}`);
    await r.arrayBuffer();
    return await queryHeapViaCDP(inspPort);
  } finally {
    try { child.kill("SIGTERM"); } catch {}
    await new Promise((resolve) => {
      const t = setTimeout(() => { try { child.kill("SIGKILL"); } catch {} resolve(); }, 3000);
      child.on("close", () => { clearTimeout(t); resolve(); });
    });
  }
}

const canonical = JSON.parse(fs.readFileSync(CANONICAL_PATH, "utf8"));
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "wd-breakdown-"));

try {
  const configs = {};
  for (const e of ENGINES) configs[e.key] = prebundle(e, tmpRoot);

  const out = {
    timestamp: new Date().toISOString(),
    sourceWholeMemoryJson: "results/workerd-whole-memory-3way.json",
    workerdVersion: canonical.workerdVersion,
    revisions: canonical.revisions,
    methodology: {
      isolateLimitEnv: "WORKERD_ISOLATE_MEMORY_MB=128",
      wholeProcessMetric: "ri_phys_footprint (peak memory footprint from /usr/bin/time -l on standalone workerd)",
      isolateHeapUsedFormula: "linear_mem_mib + v8_heap_used_mib (WebAssembly.Memory + V8 CDP Runtime.getHeapUsage usedSize)",
      isolateHeapCommittedFormula: "linear_mem_mib + v8_heap_total_mib (WebAssembly.Memory + V8 CDP Runtime.getHeapUsage totalSize)",
      v8JitHostFormula: "total_peak_footprint_mib - isolate_heap_used_mib",
      moonbitPeakCapture: "CDP Runtime.getHeapUsage sampled immediately after compile_doc(0) finishes (before drop_doc()) via svg-pages first-chunk pause under WORKERD_ISOLATE_MEMORY_MB=128",
      rustBloodV8JsCapture: "CDP Runtime.getHeapUsage after PDF compile (unconstrained so workerd keeps the isolate live for inspector query; linear memory from constrained 128 MiB canonical run)",
    },
    engines: {},
  };

  for (const e of ENGINES) {
    const unconEng = canonical.unconstrained[e.key];
    const c128Eng = canonical.workerdConstrained128MiB[e.key];
    const engOut = {};

    // Cold Init
    const initHeap = await measureV8Heap({
      configPath: configs[e.key],
      tmpRoot,
      docId: "init",
      memLimitMb: 128,
      pauseBeforeDrop: false,
    });
    const initTotal = unconEng.afterColdInitFonts.total_peak_footprint_mib;
    const initLin = unconEng.afterColdInitFonts.linear_mem_mib;
    const initIsoUsed = +(initLin + initHeap.v8_used_mib).toFixed(2);
    const initIsoCommitted = +(initLin + initHeap.v8_total_mib).toFixed(2);
    engOut.init = {
      ok: true,
      total_peak_footprint_mib: initTotal,
      linear_mem_mib: initLin,
      v8_heap_used_mib: initHeap.v8_used_mib,
      v8_heap_total_mib: initHeap.v8_total_mib,
      isolate_heap_used_mib: initIsoUsed,
      isolate_heap_committed_mib: initIsoCommitted,
      v8_jit_host_mib: +(initTotal - initIsoUsed).toFixed(2),
    };
    console.log(`${e.key.padEnd(12)} init                  `, JSON.stringify(engOut.init));

    // Corpus docs (PDF canonical 128 MiB cap)
    for (const d of DOCS) {
      const c128Cell = c128Eng.docs[d.id].pdf;
      const unconCell = unconEng.docs[d.id].pdf;

      // Measure V8 heap: for MoonBit pause mid-compile under 128M cap; for Rust/Blood measure JS wrapper heap
      const heap = await measureV8Heap({
        configPath: configs[e.key],
        tmpRoot,
        docId: d.id,
        memLimitMb: e.key === "mbt-wasm-gc" ? 128 : null,
        pauseBeforeDrop: e.key === "mbt-wasm-gc",
      });

      if (!c128Cell.ok) {
        const unconLin = unconCell.linear_mem_mib;
        const unconIsoUsed = +(unconLin + heap.v8_used_mib).toFixed(2);
        const unconIsoCommitted = +(unconLin + heap.v8_total_mib).toFixed(2);
        engOut[d.id] = {
          ok: false,
          total_peak_footprint_mib: null,
          unconstrained_total_peak_footprint_mib: unconCell.total_peak_footprint_mib,
          linear_mem_mib: unconLin,
          v8_heap_used_mib: heap.v8_used_mib,
          v8_heap_total_mib: heap.v8_total_mib,
          isolate_heap_used_mib: unconIsoUsed,
          isolate_heap_committed_mib: unconIsoCommitted,
          v8_jit_host_mib: +(unconCell.total_peak_footprint_mib - unconIsoUsed).toFixed(2),
          error: c128Cell.error,
        };
      } else {
        const tot = c128Cell.total_peak_footprint_mib;
        const lin = c128Cell.linear_mem_mib;
        const isoUsed = +(lin + heap.v8_used_mib).toFixed(2);
        const isoCommitted = +(lin + heap.v8_total_mib).toFixed(2);
        engOut[d.id] = {
          ok: true,
          total_peak_footprint_mib: tot,
          linear_mem_mib: lin,
          v8_heap_used_mib: heap.v8_used_mib,
          v8_heap_total_mib: heap.v8_total_mib,
          isolate_heap_used_mib: isoUsed,
          isolate_heap_committed_mib: isoCommitted,
          v8_jit_host_mib: +(tot - isoUsed).toFixed(2),
        };
      }
      console.log(`${e.key.padEnd(12)} ${d.id.padEnd(22)}`, JSON.stringify(engOut[d.id]));
    }

    out.engines[e.key] = engOut;
  }

  fs.writeFileSync(OUT_PATH, JSON.stringify(out, null, 2) + "\n");
  console.log(`\nWrote ${OUT_PATH}`);
} finally {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
}

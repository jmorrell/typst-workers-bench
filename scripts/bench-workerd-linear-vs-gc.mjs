#!/usr/bin/env node
/**
 * 4-Way Local workerd Comparison (All 4 Corpus Docs, PDF):
 *   Rust WASM (e58a63a) vs. Blood WASM (b4379d2) vs.
 *   MoonBit Linear WASM (ef74eb87, --target wasm) vs. MoonBit WasmGC (ef74eb87, --target wasm-gc)
 *
 * Measures exact same-session execution speed (cold & warm compile ms),
 * WebAssembly.Memory linear high-water mark, whole-process peak footprint
 * (`/usr/bin/time -l` `ri_phys_footprint`), and strict `WORKERD_ISOLATE_MEMORY_MB=128`
 * pass/fail across all 4 corpus documents.
 *
 * Output: results/workerd-mbt-linear-vs-gc.json
 */

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
process.chdir(ROOT);

const WORKERD_BIN = path.join(ROOT, "node_modules/@cloudflare/workerd-darwin-arm64/bin/workerd");
const WRANGLER_BIN = path.join(ROOT, "node_modules/.bin/wrangler");
const OUT_PATH = path.join(ROOT, "results/workerd-mbt-linear-vs-gc.json");

const DOCS = [
  { id: "01-magazine-essay", file: "docs-corpus/01-magazine-essay.typ", pages: 11 },
  { id: "02-academic-paper", file: "docs-corpus/02-academic-paper.typ", pages: 11 },
  { id: "03-magpie-anthology", file: "docs-corpus/03-magpie-anthology.typ", pages: 41 },
  { id: "04-stress-tables-math", file: "docs-corpus/04-stress-tables-math.typ", pages: 20 },
];
const DOC_SOURCES = Object.fromEntries(
  DOCS.map((d) => [d.id, fs.readFileSync(path.join(ROOT, d.file), "utf8")]),
);
const ASSETS_B64 = Object.fromEntries(
  ["photo.jpg", "diagram.png", "chart.svg", "refs.bib"].map((n) => [
    n,
    fs.readFileSync(path.join(ROOT, "docs-corpus/assets", n)).toString("base64"),
  ]),
);

const ENGINES = [
  { key: "rust", label: "Rust WASM", workerDir: "worker-rust", wranglerConfig: "worker-rust/wrangler.jsonc", compatFlags: [], hasDO: true },
  { key: "blood", label: "Blood WASM", workerDir: "worker-blood", wranglerConfig: "worker-blood/wrangler.jsonc", compatFlags: [], hasDO: false },
  { key: "mbt-wasm", label: "MoonBit Linear WASM", workerDir: "worker-mbt", wranglerConfig: "worker-mbt/wrangler.jsonc", compatFlags: [], hasDO: false },
  { key: "mbt-wasm-gc", label: "MoonBit WasmGC", workerDir: "worker-mbt-wasm-gc", wranglerConfig: "worker-mbt-wasm-gc/wrangler.jsonc", compatFlags: ["wasm_esm_integration_builtins"], hasDO: true },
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
  const combined = `${res.stdout || ""}\n${res.stderr || ""}`;
  const m = combined.match(/Total Upload:\s+([\d.]+)\s+KiB\s+\/\s+gzip:\s+([\d.]+)\s+KiB/);
  const uploadRawMiB = m ? +(Number(m[1]) / 1024).toFixed(2) : 0;
  const uploadGzipMiB = m ? +(Number(m[2]) / 1024).toFixed(2) : 0;

  const wdConfig = {
    name: `typst-lvg-${engine.key}`,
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
  return { configPath, uploadRawMiB, uploadGzipMiB };
}

function parseTimeL(stderr) {
  const footM = stderr.match(/(\d+)\s+peak memory footprint/);
  const rssM = stderr.match(/(\d+)\s+maximum resident set size/);
  return {
    peak_footprint_mib: footM ? +(Number(footM[1]) / 1048576).toFixed(2) : 0,
    max_rss_mib: rssM ? +(Number(rssM[1]) / 1048576).toFixed(2) : 0,
  };
}

function median(arr) {
  const s = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? +s[mid].toFixed(2) : +((s[mid - 1] + s[mid]) / 2).toFixed(2);
}

let portBase = 19740;

async function runDoc(configPath, tmpRoot, docId, memCapMb) {
  const port = portBase++;
  const dataDir = path.join(tmpRoot, `d-${port}`);
  fs.mkdirSync(dataDir, { recursive: true });
  const env = { ...process.env };
  if (memCapMb != null) env.WORKERD_ISOLATE_MEMORY_MB = String(memCapMb);
  else delete env.WORKERD_ISOLATE_MEMORY_MB;

  const child = spawn(
    "/usr/bin/time",
    ["-l", WORKERD_BIN, "serve", "--experimental", "-s", `http=127.0.0.1:${port}`, "--data-dir", dataDir, configPath],
    { env, stdio: ["ignore", "pipe", "pipe"] },
  );
  let stderr = "";
  child.stderr.on("data", (d) => { stderr += d.toString(); });

  let resObj = { ok: false };
  try {
    let health = null;
    for (let i = 0; i < 60; i++) {
      try {
        const r = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(15000) });
        if (r.ok) { health = await r.json(); break; }
      } catch {}
      await new Promise((r) => setTimeout(r, 70));
    }
    if (!health) throw new Error("health failed");

    const runs = memCapMb == null ? 4 : 1; // 1 cold + 3 warm unconstrained; 1 cold check under 128M cap
    const samples = [];
    let maxLin = health.wasmLinearMemoryBytes || 0;
    let ok = true;
    for (let i = 0; i < runs; i++) {
      const t0 = performance.now();
      const r = await fetch(`http://127.0.0.1:${port}/compile`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ doc: DOC_SOURCES[docId], format: "pdf", assets: ASSETS_B64 }),
      });
      if (!r.ok) { ok = false; break; }
      await r.arrayBuffer();
      const wallMs = +(performance.now() - t0).toFixed(2);
      const compileMs = Number(r.headers.get("x-compile-ms") ?? wallMs);
      const lin = Number(r.headers.get("x-wasm-mem-after") ?? 0);
      if (lin > maxLin) maxLin = lin;
      samples.push(compileMs);
    }
    resObj = {
      ok,
      linear_mem_mib: +(maxLin / 1048576).toFixed(2),
      cold_compile_ms: samples[0] ?? null,
      warm_compile_ms: samples.length > 1 ? median(samples.slice(1)) : null,
      warm_samples_ms: samples.slice(1),
    };
  } catch (e) {
    resObj = { ok: false, error: e.message };
  } finally {
    const pgrep = spawnSync("pgrep", ["-P", String(child.pid)], { encoding: "utf8" });
    const wdPid = Number((pgrep.stdout || "").trim().split(/\s+/)[0]);
    if (wdPid > 0) { try { process.kill(wdPid, "SIGTERM"); } catch {} }
    else { try { child.kill("SIGTERM"); } catch {} }
    await new Promise((resolve) => {
      const t = setTimeout(() => { try { child.kill("SIGKILL"); } catch {} resolve(); }, 4000);
      child.on("close", () => { clearTimeout(t); resolve(); });
    });
  }

  const tl = parseTimeL(stderr);
  return { ...resObj, peak_footprint_mib: tl.peak_footprint_mib, max_rss_mib: tl.max_rss_mib };
}

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "wd-lvg-"));
try {
  const out = {
    timestamp: new Date().toISOString(),
    revisions: { rust: "e58a63a", blood: "b4379d2", mbt: "ef74eb87" },
    engines: {},
  };

  for (const eng of ENGINES) {
    const { configPath, uploadRawMiB, uploadGzipMiB } = prebundle(eng, tmpRoot);
    console.log(`\n=== ${eng.label} (${uploadRawMiB}M raw / ${uploadGzipMiB}M gz) ===`);
    const docsOut = {};
    for (const d of DOCS) {
      const uncon = await runDoc(configPath, tmpRoot, d.id, null);
      const cap128 = await runDoc(configPath, tmpRoot, d.id, 128);
      docsOut[d.id] = {
        pages: d.pages,
        cold_compile_ms: uncon.cold_compile_ms,
        warm_compile_ms: uncon.warm_compile_ms,
        linear_mem_mib: uncon.linear_mem_mib,
        peak_footprint_mib: uncon.peak_footprint_mib,
        cap128_ok: cap128.ok,
        cap128_peak_footprint_mib: cap128.ok ? cap128.peak_footprint_mib : null,
        cap128_linear_mem_mib: cap128.ok ? cap128.linear_mem_mib : null,
      };
      console.log(
        `  ${d.id.padEnd(22)} cold=${uncon.cold_compile_ms}ms warm=${uncon.warm_compile_ms}ms ` +
        `lin=${uncon.linear_mem_mib}M peak=${uncon.peak_footprint_mib}M cap128=${cap128.ok ? "PASS(" + cap128.peak_footprint_mib + "M)" : "FAIL"}`,
      );
    }
    out.engines[eng.key] = { label: eng.label, upload_raw_mib: uploadRawMiB, upload_gzip_mib: uploadGzipMiB, docs: docsOut };
  }

  fs.writeFileSync(OUT_PATH, JSON.stringify(out, null, 2) + "\n");
  console.log(`\nWrote ${OUT_PATH}`);
} finally {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
}

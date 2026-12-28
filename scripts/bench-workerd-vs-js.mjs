#!/usr/bin/env node
/**
 * 4-Way Local workerd Comparison on 01-magazine-essay (PDF & SVG):
 *   Rust WASM (e58a63a) vs. Blood WASM (b4379d2) vs. MoonBit WasmGC (ef74eb87) vs. MoonBit JS/TS (ef74eb87)
 *
 * Uses the exact same standalone `workerd serve --experimental` + `/usr/bin/time -l`
 * methodology as `bench-workerd-3way.mjs` (1 cold + 2 warm compiles per fresh workerd process,
 * exact `ri_phys_footprint`, exact Rust SVG SHA-256 parity verification).
 *
 * Output: results/workerd-01-magazine-vs-js.json
 */

import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
process.chdir(ROOT);

const WORKERD_BIN = path.join(ROOT, "node_modules/@cloudflare/workerd-darwin-arm64/bin/workerd");
const WRANGLER_BIN = path.join(ROOT, "node_modules/.bin/wrangler");
const OUT_PATH = path.join(ROOT, "results/workerd-01-magazine-vs-js.json");

const DOC_ID = "01-magazine-essay";
const DOC_SRC = fs.readFileSync(path.join(ROOT, "docs-corpus/01-magazine-essay.typ"), "utf8");
const ASSETS_B64 = Object.fromEntries(
  ["photo.jpg", "diagram.png", "chart.svg", "refs.bib"].map((n) => [
    n,
    fs.readFileSync(path.join(ROOT, "docs-corpus/assets", n)).toString("base64"),
  ]),
);

const ENGINES = [
  {
    key: "rust",
    label: "Rust WASM",
    workerDir: "worker-rust",
    wranglerConfig: "worker-rust/wrangler.jsonc",
    compatFlags: [],
    hasDO: true,
  },
  {
    key: "blood",
    label: "Blood WASM",
    workerDir: "worker-blood",
    wranglerConfig: "worker-blood/wrangler.jsonc",
    compatFlags: [],
    hasDO: false,
  },
  {
    key: "mbt-wasm-gc",
    label: "MoonBit WasmGC",
    workerDir: "worker-mbt-wasm-gc",
    wranglerConfig: "worker-mbt-wasm-gc/wrangler.jsonc",
    compatFlags: ["wasm_esm_integration_builtins"],
    hasDO: true,
  },
  {
    key: "mbt-js",
    label: "MoonBit JS/TS",
    workerDir: "worker-mbt-js",
    wranglerConfig: "worker-mbt-js/wrangler.jsonc",
    compatFlags: [],
    hasDO: false,
  },
];

function prebundle(engine, tmpRoot) {
  const outDir = path.join(tmpRoot, `bundle-${engine.key}`);
  fs.mkdirSync(outDir, { recursive: true });
  const res = spawnSync(
    WRANGLER_BIN,
    ["deploy", "--dry-run", "--config", engine.wranglerConfig, "--outdir", outDir],
    {
      cwd: ROOT,
      env: { ...process.env, WRANGLER_HIDE_BANNER: "true", CI: "true" },
      encoding: "utf8",
      maxBuffer: 50 * 1024 * 1024,
    },
  );
  if (res.status !== 0) throw new Error(`prebundle ${engine.key} failed: ${res.stderr}`);
  const combined = `${res.stdout || ""}\n${res.stderr || ""}`;
  const m = combined.match(/Total Upload:\s+([\d.]+)\s+KiB\s+\/\s+gzip:\s+([\d.]+)\s+KiB/);
  const uploadRawMiB = m ? +(Number(m[1]) / 1024).toFixed(2) : 0;
  const uploadGzipMiB = m ? +(Number(m[2]) / 1024).toFixed(2) : 0;

  const wdConfig = {
    name: `typst-vsjs-${engine.key}`,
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

let portBase = 19620;

async function runFreshWorkerd(configPath, tmpRoot, onReady) {
  const port = portBase++;
  const dataDir = path.join(tmpRoot, `d-${port}`);
  fs.mkdirSync(dataDir, { recursive: true });
  const child = spawn(
    "/usr/bin/time",
    [
      "-l",
      WORKERD_BIN,
      "serve",
      "--experimental",
      "-s", `http=127.0.0.1:${port}`,
      "--data-dir", dataDir,
      configPath,
    ],
    { env: { ...process.env }, stdio: ["ignore", "pipe", "pipe"] },
  );
  let stderr = "";
  child.stderr.on("data", (d) => { stderr += d.toString(); });

  let result = null;
  try {
    const t0 = performance.now();
    let health = null;
    for (let i = 0; i < 80; i++) {
      try {
        const r = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(20000) });
        if (r.ok) { health = await r.json(); break; }
      } catch {}
      await new Promise((r) => setTimeout(r, 80));
    }
    const startupWallMs = +(performance.now() - t0).toFixed(2);
    if (!health) throw new Error("health failed");
    result = await onReady(`http://127.0.0.1:${port}`, health, startupWallMs);
  } finally {
    const pgrep = spawnSync("pgrep", ["-P", String(child.pid)], { encoding: "utf8" });
    const wdPid = Number((pgrep.stdout || "").trim().split(/\s+/)[0]);
    if (wdPid > 0) { try { process.kill(wdPid, "SIGTERM"); } catch {} }
    else { try { child.kill("SIGTERM"); } catch {} }
    await new Promise((resolve) => {
      const t = setTimeout(() => { try { child.kill("SIGKILL"); } catch {} resolve(); }, 5000);
      child.on("close", () => { clearTimeout(t); resolve(); });
    });
  }
  return { result, timing: parseTimeL(stderr) };
}

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "wd-vsjs-"));
try {
  const out = {
    timestamp: new Date().toISOString(),
    doc: DOC_ID,
    pages: 11,
    revisions: { rust: "e58a63a", blood: "b4379d2", mbt: "ef74eb87" },
    engines: {},
  };

  let rustSvgSha = null;

  for (const eng of ENGINES) {
    const { configPath, uploadRawMiB, uploadGzipMiB } = prebundle(eng, tmpRoot);
    console.log(`=== ${eng.label} (upload ${uploadRawMiB} MiB raw / ${uploadGzipMiB} MiB gzip) ===`);

    // 1. Cold init
    const initRun = await runFreshWorkerd(configPath, tmpRoot, async (_url, health, startupWallMs) => ({
      initMs: health.initMs,
      startupWallMs,
      fontsLoaded: health.fontsLoaded,
    }));

    // 2. PDF (1 cold + 3 warm)
    const pdfRun = await runFreshWorkerd(configPath, tmpRoot, async (url) => {
      const samples = [];
      let pages = 0, outBytes = 0;
      for (let i = 0; i < 4; i++) {
        const t0 = performance.now();
        const r = await fetch(`${url}/compile`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ doc: DOC_SRC, format: "pdf", assets: ASSETS_B64 }),
        });
        if (!r.ok) throw new Error(`PDF HTTP ${r.status}`);
        const buf = new Uint8Array(await r.arrayBuffer());
        const wallMs = +(performance.now() - t0).toFixed(2);
        const compileMs = Number(r.headers.get("x-compile-ms") ?? wallMs);
        pages = Number(r.headers.get("x-pages") ?? 0);
        outBytes = buf.byteLength;
        samples.push({ compileMs, wallMs });
      }
      return {
        pages,
        outBytes,
        cold_compile_ms: samples[0].compileMs,
        warm_compile_ms: median(samples.slice(1).map((s) => s.compileMs)),
        warm_samples_ms: samples.slice(1).map((s) => s.compileMs),
      };
    });

    // 3. SVG (1 cold + 2 warm, verify byte-for-byte SHA-256 parity)
    const svgRun = await runFreshWorkerd(configPath, tmpRoot, async (url) => {
      const samples = [];
      let sha256 = null, pages = 0, outBytes = 0;
      for (let i = 0; i < 3; i++) {
        const t0 = performance.now();
        const r = await fetch(`${url}/compile`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ doc: DOC_SRC, format: "svg", assets: ASSETS_B64 }),
        });
        if (!r.ok) throw new Error(`SVG HTTP ${r.status}`);
        const buf = new Uint8Array(await r.arrayBuffer());
        const wallMs = +(performance.now() - t0).toFixed(2);
        const compileMs = Number(r.headers.get("x-compile-ms") ?? wallMs);
        pages = Number(r.headers.get("x-pages") ?? 0);
        outBytes = buf.byteLength;
        if (i === 0) sha256 = crypto.createHash("sha256").update(buf).digest("hex");
        samples.push({ compileMs, wallMs });
      }
      return {
        pages,
        outBytes,
        sha256,
        cold_compile_ms: samples[0].compileMs,
        warm_compile_ms: median(samples.slice(1).map((s) => s.compileMs)),
        warm_samples_ms: samples.slice(1).map((s) => s.compileMs),
      };
    });

    if (eng.key === "rust") rustSvgSha = svgRun.result.sha256;
    const svgParity = svgRun.result.sha256 === rustSvgSha;

    out.engines[eng.key] = {
      label: eng.label,
      upload_raw_mib: uploadRawMiB,
      upload_gzip_mib: uploadGzipMiB,
      cold_init_ms: initRun.result.initMs,
      cold_init_peak_footprint_mib: initRun.timing.peak_footprint_mib,
      pdf: {
        ...pdfRun.result,
        peak_footprint_mib: pdfRun.timing.peak_footprint_mib,
        max_rss_mib: pdfRun.timing.max_rss_mib,
      },
      svg: {
        ...svgRun.result,
        svgParity,
        peak_footprint_mib: svgRun.timing.peak_footprint_mib,
        max_rss_mib: svgRun.timing.max_rss_mib,
      },
    };
    console.log(
      `  PDF cold=${pdfRun.result.cold_compile_ms}ms warm=${pdfRun.result.warm_compile_ms}ms peak=${pdfRun.timing.peak_footprint_mib}M | ` +
      `SVG cold=${svgRun.result.cold_compile_ms}ms warm=${svgRun.result.warm_compile_ms}ms peak=${svgRun.timing.peak_footprint_mib}M parity=${svgParity}`,
    );
  }

  fs.writeFileSync(OUT_PATH, JSON.stringify(out, null, 2) + "\n");
  console.log(`\nWrote ${OUT_PATH}`);
} finally {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
}

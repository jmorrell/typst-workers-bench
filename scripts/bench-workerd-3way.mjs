#!/usr/bin/env node
/**
 * 3-Way Standalone workerd Whole-Process Memory & Latency Benchmark
 * (Rust vs. Blood vs. MoonBit WasmGC)
 *
 * Pre-bundles each Worker via `wrangler deploy --dry-run` into a temp directory,
 * then executes standalone `workerd serve --experimental` directly wrapped in
 * macOS `/usr/bin/time -l` (exact kernel `ri_phys_footprint` & `ru_maxrss`) with
 * clean SIGTERM drain — zero wrangler dev, zero esbuild at runtime, zero polling race.
 *
 * Measures:
 *   - idleEmptyWorker (2 runs)
 *   - bundleSizes (raw wasm-opt -Oz MiB, gzip -9 MiB, Wrangler upload raw/gzip MiB, WASM sections)
 *   - unconstrained: cold /health (17 fonts), + all 4 corpus docs (PDF & SVG: 1 cold + 2 warm)
 *   - workerdConstrained128MiB (WORKERD_ISOLATE_MEMORY_MB=128): all 4 corpus docs (PDF & SVG)
 *   - exact Rust 0.15.1 SVG SHA-256 parity across all 3 engines (4/4)
 *
 * Output: results/workerd-whole-memory-3way.json
 */

import { spawn, spawnSync, execSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import zlib from "node:zlib";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
process.chdir(ROOT);

const WORKERD_BIN = path.join(
  ROOT,
  "node_modules/@cloudflare/workerd-darwin-arm64/bin/workerd",
);
const WRANGLER_BIN = path.join(ROOT, "node_modules/.bin/wrangler");
const OUT_PATH = path.join(ROOT, "results/workerd-whole-memory-3way.json");

const DOCS = [
  { id: "01-magazine-essay", file: "docs-corpus/01-magazine-essay.typ", expectedPages: 11 },
  { id: "02-academic-paper", file: "docs-corpus/02-academic-paper.typ", expectedPages: 11 },
  { id: "03-magpie-anthology", file: "docs-corpus/03-magpie-anthology.typ", expectedPages: 41 },
  { id: "04-stress-tables-math", file: "docs-corpus/04-stress-tables-math.typ", expectedPages: 20 },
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

function gitShortRev(repoPath) {
  const res = spawnSync("git", ["-C", repoPath, "rev-parse", "--short", "HEAD"], {
    encoding: "utf8",
  });
  return res.status === 0 ? res.stdout.trim() : "unknown";
}

function cmdOutput(cmd, args) {
  const res = spawnSync(cmd, args, { encoding: "utf8" });
  return res.status === 0 ? (res.stdout || res.stderr || "").trim() : "unknown";
}

const REVISIONS = {
  rust: gitShortRev(path.join(ROOT, "vendor/typst")),
  blood: gitShortRev(process.env.BLOOD_REPO || path.resolve(ROOT, "../typst-blood")),
  mbt: gitShortRev(process.env.MBT_REPO || path.resolve(ROOT, "../typst-mbt")),
};

// Strict order: Rust first so its freshly compiled SVG SHA-256 serves as the
// authoritative dynamic parity oracle for Blood and MoonBit WasmGC.
const ENGINES = [
  {
    key: "rust",
    label: `Rust 0.15.1 (${REVISIONS.rust})`,
    workerDir: "worker-rust",
    wranglerConfig: "worker-rust/wrangler.jsonc",
    wasmSrc: "worker-rust/src/typst_rust.wasm",
    compatFlags: [],
    hasDurableObject: true,
  },
  {
    key: "blood",
    label: `Blood (${REVISIONS.blood})`,
    workerDir: "worker-blood",
    wranglerConfig: "worker-blood/wrangler.jsonc",
    wasmSrc: "worker-blood/src/typst_blood.wasm",
    compatFlags: [],
    hasDurableObject: false,
  },
  {
    key: "mbt-wasm-gc",
    label: `MoonBit WasmGC (${REVISIONS.mbt})`,
    workerDir: "worker-mbt-wasm-gc",
    wranglerConfig: "worker-mbt-wasm-gc/wrangler.jsonc",
    wasmSrc: "worker-mbt-wasm-gc/src/typst_mbt_wasm_gc.wasm",
    compatFlags: ["wasm_esm_integration_builtins"],
    hasDurableObject: true,
  },
];

// --- Minimal WASM section inspector (zero external deps) ---
function readUleb(buf, pos) {
  let val = 0;
  let shift = 0;
  while (true) {
    const b = buf[pos++];
    val |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) break;
    shift += 7;
  }
  return [val, pos];
}

const SECTION_NAMES = {
  0: "custom",
  1: "type",
  2: "import",
  3: "function",
  4: "table",
  5: "memory",
  6: "global",
  7: "export",
  8: "start",
  9: "element",
  10: "code",
  11: "data",
  12: "datacount",
  13: "tag",
};

function inspectWasmFile(filePath) {
  const buf = fs.readFileSync(filePath);
  const gzip9Bytes = zlib.gzipSync(buf, { level: 9 }).length;
  let pos = 8;
  const sections = {};
  let importCount = 0;
  while (pos < buf.length) {
    const id = buf[pos++];
    const [size, next] = readUleb(buf, pos);
    const body = buf.subarray(next, next + size);
    const name = SECTION_NAMES[id] ?? `sec_${id}`;
    if (!sections[name]) sections[name] = 0;
    sections[name] += size;
    if (id === 2 && body.length > 0) {
      const [cnt] = readUleb(body, 0);
      importCount += cnt;
    }
    pos = next + size;
  }
  return {
    raw_wasm_bytes: buf.length,
    raw_wasm_mib: +(buf.length / 1048576).toFixed(2),
    gzip9_wasm_bytes: gzip9Bytes,
    gzip9_wasm_mib: +(gzip9Bytes / 1048576).toFixed(2),
    import_count: importCount,
    import_section_bytes: sections.import || 0,
    import_section_mib: +((sections.import || 0) / 1048576).toFixed(2),
    code_section_bytes: sections.code || 0,
    code_section_mib: +((sections.code || 0) / 1048576).toFixed(2),
    data_section_bytes: sections.data || 0,
    data_section_mib: +((sections.data || 0) / 1048576).toFixed(2),
  };
}

function prebundleWorker(engine, tmpRoot) {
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
  if (res.status !== 0) {
    throw new Error(
      `wrangler deploy --dry-run failed for ${engine.key}: ${res.stderr || res.stdout}`,
    );
  }
  const combined = `${res.stdout || ""}\n${res.stderr || ""}`;
  const m = combined.match(/Total Upload:\s+([\d.]+)\s+KiB\s+\/\s+gzip:\s+([\d.]+)\s+KiB/);
  if (!m) {
    throw new Error(
      `Could not parse Total Upload size from wrangler output for ${engine.key}:\n${combined}`,
    );
  }
  const uploadRawKiB = Number(m[1]);
  const uploadGzipKiB = Number(m[2]);

  // Write standalone workerd config with no_bundle: true
  const wdConfig = {
    name: `typst-bench-${engine.key}`,
    main: "index.js",
    compatibility_date: "2026-12-01",
    no_bundle: true,
    assets: {
      directory: path.join(ROOT, engine.workerDir, "public"),
      binding: "ASSETS",
    },
  };
  if (engine.compatFlags.length > 0) {
    wdConfig.compatibility_flags = engine.compatFlags;
  }
  if (engine.hasDurableObject) {
    wdConfig.durable_objects = {
      bindings: [{ name: "TYPST_SESSION", class_name: "TypstSessionDO" }],
    };
    wdConfig.migrations = [{ tag: "v1", new_sqlite_classes: ["TypstSessionDO"] }];
  }
  const configPath = path.join(outDir, "wrangler.json");
  fs.writeFileSync(configPath, JSON.stringify(wdConfig, null, 2));

  const wasmInfo = inspectWasmFile(path.join(ROOT, engine.wasmSrc));
  return {
    configPath,
    bundleStats: {
      ...wasmInfo,
      upload_raw_kib: uploadRawKiB,
      upload_raw_mib: +(uploadRawKiB / 1024).toFixed(2),
      upload_gzip_kib: uploadGzipKiB,
      upload_gzip_mib: +(uploadGzipKiB / 1024).toFixed(2),
    },
  };
}

function parseTimeL(stderr) {
  const realM = stderr.match(/([\d.]+)\s+real\s+([\d.]+)\s+user\s+([\d.]+)\s+sys/);
  const rssM = stderr.match(/(\d+)\s+maximum resident set size/);
  const footM = stderr.match(/(\d+)\s+peak memory footprint/);
  const maxRssBytes = rssM ? Number(rssM[1]) : 0;
  const peakFootBytes = footM ? Number(footM[1]) : 0;
  return {
    real_s: realM ? +Number(realM[1]).toFixed(2) : 0,
    user_s: realM ? +Number(realM[2]).toFixed(2) : 0,
    sys_s: realM ? +Number(realM[3]).toFixed(2) : 0,
    max_rss_bytes: maxRssBytes,
    max_rss_mib: +(maxRssBytes / 1048576).toFixed(2),
    peak_footprint_bytes: peakFootBytes,
    total_peak_footprint_mib: +(peakFootBytes / 1048576).toFixed(2),
  };
}

function findChildPid(parentPid) {
  try {
    const out = execSync(`pgrep -P ${parentPid} 2>/dev/null || true`, { encoding: "utf8" }).trim();
    const pids = out
      .split(/\s+/)
      .map(Number)
      .filter((n) => Number.isFinite(n) && n > 0);
    return pids[0] || null;
  } catch {
    return null;
  }
}

let nextPort = 19100;
const activeChildren = new Set();

async function runWorkerdTimed({ configPath, dataDir, envExtra = {}, onReady }) {
  const port = nextPort++;
  fs.mkdirSync(dataDir, { recursive: true });
  const args = [
    "-l",
    WORKERD_BIN,
    "serve",
    "--experimental",
    "-s",
    `http=127.0.0.1:${port}`,
    "--data-dir",
    dataDir,
    configPath,
  ];
  const env = { ...process.env, ...envExtra };
  const proc = spawn("/usr/bin/time", args, { env, stdio: ["ignore", "pipe", "pipe"] });
  activeChildren.add(proc);

  let stderr = "";
  let stdout = "";
  let exited = false;
  let exitCode = null;
  let readyResolve;
  let readyReject;
  const readyPromise = new Promise((resolve, reject) => {
    readyResolve = resolve;
    readyReject = reject;
  });

  const readyTimer = setTimeout(() => {
    readyReject(new Error(`Timed out waiting for workerd on port ${port}\nstderr:\n${stderr}`));
  }, 15000);

  proc.stdout.on("data", (chunk) => {
    stdout += chunk.toString();
  });
  proc.stderr.on("data", (chunk) => {
    const s = chunk.toString();
    stderr += s;
    if (stderr.includes(`Listening on http://127.0.0.1:${port}`)) {
      clearTimeout(readyTimer);
      readyResolve();
    }
  });

  const exitPromise = new Promise((resolve) => {
    proc.on("exit", (code) => {
      exited = true;
      exitCode = code ?? 0;
      activeChildren.delete(proc);
      clearTimeout(readyTimer);
      readyReject(new Error(`workerd exited prematurely (code ${exitCode})\n${stderr}`));
      resolve(exitCode);
    });
  });

  let callbackResult = null;
  let callbackError = null;
  try {
    await readyPromise;
    callbackResult = await onReady(`http://127.0.0.1:${port}`);
  } catch (err) {
    callbackError = err;
  } finally {
    if (!exited) {
      const childPid = findChildPid(proc.pid);
      if (childPid) {
        try {
          process.kill(childPid, "SIGTERM");
        } catch {}
      } else {
        try {
          proc.kill("SIGTERM");
        } catch {}
      }
      const killTimer = setTimeout(() => {
        if (!exited) {
          const cpid = findChildPid(proc.pid);
          if (cpid) {
            try {
              process.kill(cpid, "SIGKILL");
            } catch {}
          }
          try {
            proc.kill("SIGKILL");
          } catch {}
        }
      }, 6000);
      await exitPromise;
      clearTimeout(killTimer);
    }
    fs.rmSync(dataDir, { recursive: true, force: true });
  }

  const timing = parseTimeL(stderr);
  const stderrOom =
    /memory limit|out of memory|exceeded.*memory|allocation failed|isolate.*oom|fatal javascript oom/i.test(
      stderr,
    );

  return {
    exitCode: exitCode ?? 0,
    timing,
    stderrOom,
    stderr,
    stdout,
    callbackResult,
    callbackError,
  };
}

function validateOutput(format, buf) {
  if (!buf || buf.byteLength === 0) return false;
  if (format === "pdf") {
    const head = new TextDecoder().decode(buf.subarray(0, 8));
    const tail = new TextDecoder().decode(buf.subarray(Math.max(0, buf.byteLength - 64)));
    return head.startsWith("%PDF-") && tail.includes("%%EOF");
  }
  const head = new TextDecoder().decode(buf.subarray(0, 64));
  const tail = new TextDecoder().decode(buf.subarray(Math.max(0, buf.byteLength - 64)));
  return head.trimStart().startsWith("<svg") && tail.includes("</svg>");
}

async function postCompile(baseUrl, doc, format) {
  const t0 = performance.now();
  const res = await fetch(
    `${baseUrl}/compile?doc=${encodeURIComponent(doc.id)}&format=${format}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ doc: DOC_SOURCES[doc.id], format, assets: ASSETS_B64 }),
      signal: AbortSignal.timeout(45000),
    },
  );
  const buf = new Uint8Array(await res.arrayBuffer());
  const wallMs = +(performance.now() - t0).toFixed(2);
  const ok = res.status === 200 && validateOutput(format, buf);
  return {
    status: res.status,
    ok,
    wallMs,
    compileMs: Number(res.headers.get("x-compile-ms") ?? -1),
    memAfterBytes: Number(res.headers.get("x-wasm-mem-after") ?? 0),
    pages: Number(res.headers.get("x-pages") ?? -1),
    outBytes: buf.byteLength,
    sha256: ok ? crypto.createHash("sha256").update(buf).digest("hex") : null,
    error: ok ? null : new TextDecoder().decode(buf).trim().slice(0, 200) || `HTTP ${res.status}`,
  };
}

function median(nums) {
  if (!nums.length) return null;
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid] : +((s[mid - 1] + s[mid]) / 2).toFixed(2);
}

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "workerd-3way-"));
function cleanup() {
  for (const proc of activeChildren) {
    try {
      const cpid = findChildPid(proc.pid);
      if (cpid) process.kill(cpid, "SIGKILL");
      proc.kill("SIGKILL");
    } catch {}
  }
  fs.rmSync(tmpRoot, { recursive: true, force: true });
}
process.on("SIGINT", () => {
  cleanup();
  process.exit(130);
});
process.on("SIGTERM", () => {
  cleanup();
  process.exit(143);
});

try {
  console.log("=== Pre-bundling 3 Workers via wrangler deploy --dry-run ===");
  const bundles = {};
  const bundleSizes = {};
  for (const engine of ENGINES) {
    const b = prebundleWorker(engine, tmpRoot);
    bundles[engine.key] = b.configPath;
    bundleSizes[engine.key] = b.bundleStats;
    console.log(
      `  ${engine.key.padEnd(12)} rawWasm=${b.bundleStats.raw_wasm_mib.toFixed(2)} MiB ` +
        `gzip9Wasm=${b.bundleStats.gzip9_wasm_mib.toFixed(2)} MiB ` +
        `uploadGzip=${b.bundleStats.upload_gzip_mib.toFixed(2)} MiB ` +
        `imports=${b.bundleStats.import_count}`,
    );
  }

  // Create idle empty worker
  const idleDir = path.join(tmpRoot, "idle-empty");
  fs.mkdirSync(idleDir, { recursive: true });
  fs.writeFileSync(
    path.join(idleDir, "index.js"),
    'export default { fetch() { return new Response("ok"); } };\n',
  );
  const idleConfig = path.join(idleDir, "wrangler.json");
  fs.writeFileSync(
    idleConfig,
    JSON.stringify(
      { name: "idle-empty", main: "index.js", compatibility_date: "2026-12-01", no_bundle: true },
      null,
      2,
    ),
  );

  // 1. Idle baseline (2 runs)
  console.log("\n=== Measuring idleEmptyWorker (2 runs) ===");
  const idleRuns = [];
  for (let i = 0; i < 2; i++) {
    const r = await runWorkerdTimed({
      configPath: idleConfig,
      dataDir: path.join(tmpRoot, `data-idle-${i}`),
      onReady: async (url) => {
        const res = await fetch(`${url}/`, { signal: AbortSignal.timeout(5000) });
        await res.text();
        return res.status;
      },
    });
    idleRuns.push({
      exitCode: r.exitCode,
      total_peak_footprint_mib: r.timing.total_peak_footprint_mib,
      peak_footprint_bytes: r.timing.peak_footprint_bytes,
      max_rss_mib: r.timing.max_rss_mib,
      max_rss_bytes: r.timing.max_rss_bytes,
      real_s: r.timing.real_s,
      user_s: r.timing.user_s,
      sys_s: r.timing.sys_s,
    });
  }
  const idleMeanFootMiB = +(
    idleRuns.reduce((a, r) => a + r.total_peak_footprint_mib, 0) / idleRuns.length
  ).toFixed(2);
  const idleMeanFootBytes = Math.round(
    idleRuns.reduce((a, r) => a + r.peak_footprint_bytes, 0) / idleRuns.length,
  );
  const idleMeanRssMiB = +(
    idleRuns.reduce((a, r) => a + r.max_rss_mib, 0) / idleRuns.length
  ).toFixed(2);
  console.log(`  Idle mean peak footprint: ${idleMeanFootMiB} MiB (max RSS: ${idleMeanRssMiB} MiB)`);

  const rustSvgOracle = {};

  async function measureCell(engine, doc, format, envExtra) {
    const r = await runWorkerdTimed({
      configPath: bundles[engine.key],
      dataDir: path.join(
        tmpRoot,
        `data-${engine.key}-${doc.id}-${format}-${envExtra.WORKERD_ISOLATE_MEMORY_MB || "uncon"}`,
      ),
      envExtra,
      onReady: async (url) => {
        const hRes = await fetch(`${url}/health`, { signal: AbortSignal.timeout(20000) });
        if (!hRes.ok) {
          throw new Error(`GET /health returned HTTP ${hRes.status}`);
        }
        await hRes.json();

        const cold = await postCompile(url, doc, format);
        if (!cold.ok) {
          return { ok: false, cold, warm: [] };
        }
        const warm = [];
        for (let w = 0; w < 2; w++) {
          const wr = await postCompile(url, doc, format);
          warm.push(wr);
          if (!wr.ok) {
            return { ok: false, cold, warm };
          }
        }
        return { ok: true, cold, warm };
      },
    });

    const deltaMiB = +(r.timing.total_peak_footprint_mib - idleMeanFootMiB).toFixed(2);
    if (r.callbackError || !r.callbackResult || !r.callbackResult.ok) {
      const failSample =
        r.callbackResult?.warm?.find((w) => !w.ok) || r.callbackResult?.cold || null;
      return {
        exitCode: r.exitCode,
        ok: false,
        expectedPages: doc.expectedPages,
        total_peak_footprint_mib: r.timing.total_peak_footprint_mib,
        peak_footprint_bytes: r.timing.peak_footprint_bytes,
        delta_over_idle_mib: deltaMiB,
        max_rss_mib: r.timing.max_rss_mib,
        max_rss_bytes: r.timing.max_rss_bytes,
        linear_mem_mib: 0,
        linear_mem_bytes: 0,
        cold_compile_ms: null,
        warm_compile_ms: null,
        warm_wall_ms: null,
        real_s: r.timing.real_s,
        user_s: r.timing.user_s,
        sys_s: r.timing.sys_s,
        error: failSample?.error || r.callbackError?.message || "Unknown error",
        stderrOom: r.stderrOom,
      };
    }

    const { cold, warm } = r.callbackResult;
    const allRuns = [cold, ...warm];
    const maxLinBytes = Math.max(...allRuns.map((x) => x.memAfterBytes));
    const warmCompiles = warm.map((x) => x.compileMs);
    const warmWalls = warm.map((x) => x.wallMs);

    let svgParity = null;
    if (format === "svg") {
      if (engine.key === "rust" && !envExtra.WORKERD_ISOLATE_MEMORY_MB) {
        rustSvgOracle[doc.id] = cold.sha256;
      }
      if (rustSvgOracle[doc.id]) {
        svgParity = cold.sha256 === rustSvgOracle[doc.id];
      }
    }

    return {
      exitCode: r.exitCode,
      ok: true,
      expectedPages: doc.expectedPages,
      pages: cold.pages,
      outBytes: cold.outBytes,
      sha256: cold.sha256,
      svgParity,
      total_peak_footprint_mib: r.timing.total_peak_footprint_mib,
      peak_footprint_bytes: r.timing.peak_footprint_bytes,
      delta_over_idle_mib: deltaMiB,
      max_rss_mib: r.timing.max_rss_mib,
      max_rss_bytes: r.timing.max_rss_bytes,
      linear_mem_mib: +(maxLinBytes / 1048576).toFixed(2),
      linear_mem_bytes: maxLinBytes,
      cold_compile_ms: +cold.compileMs.toFixed(2),
      warm_compile_ms: median(warmCompiles),
      warm_compile_samples_ms: warmCompiles.map((x) => +x.toFixed(2)),
      warm_wall_ms: median(warmWalls),
      real_s: r.timing.real_s,
      user_s: r.timing.user_s,
      sys_s: r.timing.sys_s,
      error: null,
      stderrOom: r.stderrOom,
    };
  }

  // 2. Unconstrained pass
  console.log("\n=== Unconstrained standalone workerd ===");
  const unconstrained = {};
  for (const engine of ENGINES) {
    console.log(`\n--- ${engine.label} (unconstrained) ---`);
    const healthRes = await runWorkerdTimed({
      configPath: bundles[engine.key],
      dataDir: path.join(tmpRoot, `data-${engine.key}-health`),
      onReady: async (url) => {
        const res = await fetch(`${url}/health`, { signal: AbortSignal.timeout(20000) });
        const json = await res.json();
        return { status: res.status, json };
      },
    });
    if (healthRes.callbackError || !healthRes.callbackResult) {
      throw new Error(
        `Cold /health failed for ${engine.key}: ${healthRes.callbackError?.message || healthRes.stderr}`,
      );
    }
    const hj = healthRes.callbackResult.json;
    const afterColdInitFonts = {
      exitCode: healthRes.exitCode,
      status: healthRes.callbackResult.status,
      fontsLoaded: hj.fontsLoaded,
      initMs: hj.initMs,
      wasmInstantiateMs: hj.wasmInstantiateMs,
      fontsFetchMs: hj.fontsFetchMs,
      fontsLoadMs: hj.fontsLoadMs,
      linear_mem_mib: +((hj.wasmLinearMemoryBytes || 0) / 1048576).toFixed(2),
      total_peak_footprint_mib: healthRes.timing.total_peak_footprint_mib,
      delta_over_idle_mib: +(healthRes.timing.total_peak_footprint_mib - idleMeanFootMiB).toFixed(2),
      max_rss_mib: healthRes.timing.max_rss_mib,
      real_s: healthRes.timing.real_s,
      user_s: healthRes.timing.user_s,
      sys_s: healthRes.timing.sys_s,
    };
    console.log(
      `  Cold /health: init=${afterColdInitFonts.initMs}ms (wasm=${afterColdInitFonts.wasmInstantiateMs}ms) ` +
        `foot=${afterColdInitFonts.total_peak_footprint_mib}M lin=${afterColdInitFonts.linear_mem_mib}M`,
    );

    const docsOut = {};
    for (const doc of DOCS) {
      docsOut[doc.id] = {};
      for (const format of ["svg", "pdf"]) {
        const cell = await measureCell(engine, doc, format, {});
        docsOut[doc.id][format] = cell;
        console.log(
          `  ${doc.id.padEnd(22)} ${format.toUpperCase()} ok=${cell.ok} ` +
            `cold=${cell.cold_compile_ms}ms warm=${cell.warm_compile_ms}ms ` +
            `foot=${cell.total_peak_footprint_mib}M lin=${cell.linear_mem_mib}M` +
            (format === "svg" ? ` parity=${cell.svgParity}` : ""),
        );
      }
    }
    unconstrained[engine.key] = {
      label: engine.label,
      afterColdInitFonts,
      docs: docsOut,
    };
  }

  // 3. Constrained 128 MiB pass
  console.log("\n=== Constrained standalone workerd (WORKERD_ISOLATE_MEMORY_MB=128) ===");
  const workerdConstrained128MiB = {};
  for (const engine of ENGINES) {
    console.log(`\n--- ${engine.label} (128 MiB cap) ---`);
    const docsOut = {};
    let passed = 0;
    let passedPdf = 0;
    let passedSvg = 0;
    for (const doc of DOCS) {
      docsOut[doc.id] = {};
      for (const format of ["svg", "pdf"]) {
        const cell = await measureCell(engine, doc, format, {
          WORKERD_ISOLATE_MEMORY_MB: "128",
        });
        docsOut[doc.id][format] = cell;
        if (cell.ok) {
          passed++;
          if (format === "pdf") passedPdf++;
          else passedSvg++;
        }
        console.log(
          `  ${doc.id.padEnd(22)} ${format.toUpperCase()} ok=${cell.ok} ` +
            `cold=${cell.cold_compile_ms}ms warm=${cell.warm_compile_ms}ms ` +
            `foot=${cell.total_peak_footprint_mib}M lin=${cell.linear_mem_mib}M oom=${cell.stderrOom}`,
        );
      }
    }
    workerdConstrained128MiB[engine.key] = {
      label: engine.label,
      passed,
      total: DOCS.length * 2,
      passedPdf,
      totalPdf: DOCS.length,
      passedSvg,
      totalSvg: DOCS.length,
      docs: docsOut,
    };
  }

  // 4. Dynamic parity summary
  const parityPerEngine = {};
  let allMatch = true;
  for (const engine of ENGINES) {
    let matches = 0;
    for (const doc of DOCS) {
      const cell = unconstrained[engine.key].docs[doc.id].svg;
      if (cell.ok && cell.svgParity === true) matches++;
      else allMatch = false;
    }
    parityPerEngine[engine.key] = `${matches}/${DOCS.length}`;
  }

  const outJson = {
    timestamp: new Date().toISOString(),
    machine: `${cmdOutput("uname", ["-m"])} macOS ${cmdOutput("sw_vers", ["-productVersion"])}`,
    workerdBinary: WORKERD_BIN,
    workerdVersion: cmdOutput(WORKERD_BIN, ["--version"]),
    nodeVersion: process.version,
    revisions: REVISIONS,
    toolchainVersions: {
      rustc: cmdOutput("rustc", ["--version"]),
      blood: cmdOutput("blood", ["--version"]),
      moon: cmdOutput("moon", ["version"]),
      wasmOpt: cmdOutput("wasm-opt", ["--version"]),
    },
    methodology: {
      measurement:
        "/usr/bin/time -l wrapping standalone `workerd serve --experimental` directly (zero wrangler dev, zero runtime esbuild, zero polling race)",
      termination:
        "Clean SIGTERM drain; exact kernel ri_phys_footprint (`peak memory footprint`) & ru_maxrss (`maximum resident set size`)",
      bundleMode:
        "Pre-bundled via `wrangler deploy --dry-run` with exact production ASSETS & Durable Object bindings",
      compileProtocol:
        "GET /health (cold init) -> POST /compile (1 cold + 2 warm requests) per fresh workerd process",
    },
    bundleSizes,
    svgOracleSha256: rustSvgOracle,
    paritySummary: {
      allMatch,
      perEngine: parityPerEngine,
    },
    idleEmptyWorker: {
      runs: idleRuns,
      mean_peak_footprint_mib: idleMeanFootMiB,
      mean_peak_footprint_bytes: idleMeanFootBytes,
      mean_max_rss_mib: idleMeanRssMiB,
    },
    unconstrained,
    workerdConstrained128MiB,
  };

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  const tmpOut = `${OUT_PATH}.tmp`;
  fs.writeFileSync(tmpOut, JSON.stringify(outJson, null, 2) + "\n");
  fs.renameSync(tmpOut, OUT_PATH);

  console.log(`\nSaved ${OUT_PATH}`);
  console.log(`SVG SHA-256 Parity vs Rust 0.15.1:`, parityPerEngine);
  if (!allMatch) {
    console.error("ERROR: SVG parity check failed!");
    process.exit(1);
  }
} finally {
  cleanup();
}

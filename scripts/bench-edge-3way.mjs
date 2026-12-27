#!/usr/bin/env node
/**
 * 3-Way Live Cloudflare Edge Interleaved Same-Minute Benchmark
 * (Rust vs. Blood vs. MoonBit WasmGC)
 *
 * Runs an interleaved round-robin sweep across:
 *   - typst-bench-rust
 *   - typst-bench-blood
 *   - typst-bench-mbt-wasm-gc
 * across all 4 corpus docs (PDF & SVG): 1 warmup + 3 measured runs per cell,
 * rotating start order every round so all 3 engines run under identical edge load.
 *
 * Joins every request's `cf-ray` to authoritative Cloudflare `logs.workersLogs`
 * telemetry via `./node_modules/.bin/cf -q sql query` to extract hypervisor
 * `$workers.cpuTimeMs`, `$workers.wallTimeMs`, `$workers.outcome`, and PoP `colo`.
 *
 * Output: results/edge-3way-same-minute.json
 */

import { execSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
process.chdir(ROOT);

const CF_BIN = path.join(ROOT, "node_modules/.bin/cf");
const ACCOUNT_TAG = process.env.CF_ACCOUNT_ID || process.env.CLOUDFLARE_ACCOUNT_ID || "";
const OUT_PATH = path.join(ROOT, "results/edge-3way-same-minute.json");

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

const ENGINES = [
  {
    key: "rust",
    serviceName: "typst-bench-rust",
    url: "https://typst-bench-rust.jeremymorrell.workers.dev",
  },
  {
    key: "blood",
    serviceName: "typst-bench-blood",
    url: "https://typst-bench-blood.jeremymorrell.workers.dev",
  },
  {
    key: "mbt-wasm-gc",
    serviceName: "typst-bench-mbt-wasm-gc",
    url: "https://typst-bench-mbt-wasm-gc.jeremymorrell.workers.dev",
  },
];

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
}

function summarize(nums) {
  if (!nums || nums.length === 0) return null;
  const sorted = [...nums].sort((a, b) => a - b);
  const sum = sorted.reduce((a, b) => a + b, 0);
  return {
    n: sorted.length,
    min: +sorted[0].toFixed(2),
    p50: +percentile(sorted, 50).toFixed(2),
    mean: +(sum / sorted.length).toFixed(2),
    p95: +percentile(sorted, 95).toFixed(2),
    max: +sorted[sorted.length - 1].toFixed(2),
    samples: nums.map((x) => +x.toFixed(2)),
  };
}

function validateOutput(format, buf) {
  if (buf.byteLength === 0) return false;
  if (format === "pdf") {
    const head = new TextDecoder().decode(buf.subarray(0, 8));
    const tail = new TextDecoder().decode(buf.subarray(Math.max(0, buf.byteLength - 64)));
    return head.startsWith("%PDF-") && tail.includes("%%EOF");
  }
  const head = new TextDecoder().decode(buf.subarray(0, 64));
  const tail = new TextDecoder().decode(buf.subarray(Math.max(0, buf.byteLength - 64)));
  return head.trimStart().startsWith("<svg") && tail.includes("</svg>");
}

async function callEdgeCompile(engine, doc, format, round, isWarmup) {
  const t0 = performance.now();
  try {
    const res = await fetch(
      `${engine.url}/compile?doc=${encodeURIComponent(doc.id)}&format=${format}&round=${round}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ doc: DOC_SOURCES[doc.id], format, assets: ASSETS_B64 }),
        signal: AbortSignal.timeout(45000),
      },
    );
    const buf = new Uint8Array(await res.arrayBuffer());
    const clientWallMs = +(performance.now() - t0).toFixed(2);
    const cfRay = res.headers.get("cf-ray");
    const rayId = cfRay ? cfRay.split("-")[0] : null;
    const ok = res.status === 200 && validateOutput(format, buf);
    return {
      engine: engine.key,
      serviceName: engine.serviceName,
      doc: doc.id,
      format,
      round,
      isWarmup,
      status: res.status,
      ok,
      cfRay,
      rayId,
      clientWallMs,
      pages: Number(res.headers.get("x-pages") ?? -1),
      memBeforeBytes: Number(res.headers.get("x-wasm-mem-before") ?? 0),
      memAfterBytes: Number(res.headers.get("x-wasm-mem-after") ?? 0),
      outBytes: buf.byteLength,
      sha256: ok ? crypto.createHash("sha256").update(buf).digest("hex") : null,
      errorText: ok ? null : new TextDecoder().decode(buf).slice(0, 300),
    };
  } catch (err) {
    return {
      engine: engine.key,
      serviceName: engine.serviceName,
      doc: doc.id,
      format,
      round,
      isWarmup,
      status: 0,
      ok: false,
      cfRay: null,
      rayId: null,
      clientWallMs: +(performance.now() - t0).toFixed(2),
      pages: -1,
      memBeforeBytes: 0,
      memAfterBytes: 0,
      outBytes: 0,
      sha256: null,
      errorText: err.message,
    };
  }
}

function queryCfWorkersLogs(startIso, endIso) {
  const sql =
    "SELECT timestamp, scriptName, logType, httpStatus, rayId, error, attributes " +
    "FROM logs.workersLogs " +
    "WHERE scriptName IN ('typst-bench-rust', 'typst-bench-blood', 'typst-bench-mbt-wasm-gc') " +
    "AND logType = 'cf-worker-event' " +
    "ORDER BY timestamp ASC LIMIT 1000 FORMAT JSON";
  const cmd = `${JSON.stringify(CF_BIN)} -q sql query ${JSON.stringify(sql)} --scope-account ${ACCOUNT_TAG} --time-since ${startIso} --time-until ${endIso}`;
  const out = execSync(cmd, { encoding: "utf8", maxBuffer: 50 * 1024 * 1024 });
  const parsed = JSON.parse(out);
  return parsed.data || [];
}

const sweepT0 = performance.now();
const startTimeIso = new Date(Date.now() - 5000).toISOString();
const requests = [];

console.log("=== Live Cloudflare Edge Same-Minute Interleaved 3-Way Sweep ===");
console.log(`Start UTC: ${startTimeIso}`);

let cellIdx = 0;
for (const doc of DOCS) {
  for (const format of ["pdf", "svg"]) {
    console.log(`\n--- ${doc.id} (${format.toUpperCase()}) ---`);
    // round 0 = warmup, rounds 1..3 = measured
    for (let round = 0; round < 4; round++) {
      const isWarmup = round === 0;
      const rot = (cellIdx + round) % ENGINES.length;
      const order = [
        ENGINES[rot],
        ENGINES[(rot + 1) % ENGINES.length],
        ENGINES[(rot + 2) % ENGINES.length],
      ];
      for (const engine of order) {
        const rec = await callEdgeCompile(engine, doc, format, round, isWarmup);
        requests.push(rec);
        console.log(
          `  ${isWarmup ? "WARM" : `R${round}  `} ${engine.key.padEnd(11)} ` +
            `HTTP=${rec.status} ok=${rec.ok} pages=${rec.pages}/${doc.expectedPages} ` +
            `client=${rec.clientWallMs}ms lin=${(rec.memAfterBytes / 1048576).toFixed(1)}M ` +
            `ray=${rec.cfRay || "none"}`,
        );
        if (!rec.ok) {
          await new Promise((r) => setTimeout(r, 350));
        }
      }
    }
    cellIdx++;
  }
}

const sweepDurationS = +((performance.now() - sweepT0) / 1000).toFixed(2);
console.log(`\nSweep finished in ${sweepDurationS}s (${requests.length} requests).`);

// Wait for Cloudflare logs.workersLogs ingestion and retry up to 3 times if partial
let logsByRay = new Map();
let endTimeIso = new Date().toISOString();
const waitSteps = [15000, 12000, 12000];
let matchedCount = 0;
for (let attempt = 0; attempt < waitSteps.length; attempt++) {
  console.log(
    `Waiting ${waitSteps[attempt] / 1000}s for Cloudflare logs.workersLogs ingestion (attempt ${attempt + 1}/${waitSteps.length})...`,
  );
  await new Promise((r) => setTimeout(r, waitSteps[attempt]));
  endTimeIso = new Date(Date.now() + 5000).toISOString();
  const rows = queryCfWorkersLogs(startTimeIso, endTimeIso);
  logsByRay = new Map();
  for (const row of rows) {
    if (row.rayId) logsByRay.set(row.rayId, row);
  }
  matchedCount = requests.filter((r) => r.rayId && logsByRay.has(r.rayId)).length;
  console.log(`  Matched ${matchedCount}/${requests.length} requests in logs.workersLogs (${rows.length} rows).`);
  if (matchedCount >= requests.length) break;
}

// Join CF telemetry onto requests
for (const rec of requests) {
  const row = rec.rayId ? logsByRay.get(rec.rayId) : null;
  if (row && row.attributes) {
    const a = row.attributes;
    const cpu = Number(a["$workers.cpuTimeMs"]);
    const wall = Number(a["$workers.wallTimeMs"]);
    rec.cfMatched = true;
    rec.cfOutcome = a["$workers.outcome"] || null;
    rec.cfColo = a["$workers.event.request.cf.colo"] || null;
    rec.cfVersion = a["$workers.scriptVersion.id"] || null;
    rec.serverCpuMs = Number.isFinite(cpu) ? cpu : null;
    rec.serverWallMs = Number.isFinite(wall) ? wall : null;
    rec.gcGapMs =
      Number.isFinite(cpu) && Number.isFinite(wall) ? Math.max(0, +(wall - cpu).toFixed(2)) : null;
  } else {
    rec.cfMatched = false;
    rec.cfOutcome = null;
    rec.cfColo = null;
    rec.cfVersion = null;
    rec.serverCpuMs = null;
    rec.serverWallMs = null;
    rec.gcGapMs = null;
  }
}

// Build Rust SVG oracle from this live run
const rustEdgeSvgSha = {};
for (const doc of DOCS) {
  const sample = requests.find(
    (r) => r.engine === "rust" && r.doc === doc.id && r.format === "svg" && r.ok && r.sha256,
  );
  if (sample) rustEdgeSvgSha[doc.id] = sample.sha256;
}

// Build per-engine summary matching results/edge-3way-same-minute.json schema
const summary = {};
let allSvgParity = true;
for (const engine of ENGINES) {
  const engReqs = requests.filter((r) => r.engine === engine.key);
  const measured = engReqs.filter((r) => !r.isWarmup);
  const colos = [...new Set(engReqs.map((r) => r.cfColo).filter(Boolean))];
  const versions = [...new Set(engReqs.map((r) => r.cfVersion).filter(Boolean))];

  let svgMatches = 0;
  const docsSummary = {};
  for (const doc of DOCS) {
    docsSummary[doc.id] = {};
    for (const format of ["pdf", "svg"]) {
      const cellAll = engReqs.filter((r) => r.doc === doc.id && r.format === format);
      const cellMeas = cellAll.filter((r) => !r.isWarmup);
      const cellOk = cellMeas.filter((r) => r.ok);
      const cellMatchedOk = cellOk.filter((r) => r.cfMatched && r.serverCpuMs !== null);
      const ref = cellOk[0] || cellAll.find((r) => r.ok) || null;

      let svgParity = null;
      if (format === "svg") {
        svgParity = Boolean(ref?.sha256 && rustEdgeSvgSha[doc.id] && ref.sha256 === rustEdgeSvgSha[doc.id]);
        if (svgParity) svgMatches++;
        else allSvgParity = false;
      }

      docsSummary[doc.id][format] = {
        measuredOk: cellOk.length,
        measuredAttempts: cellMeas.length,
        allOk: cellAll.filter((r) => r.ok).length,
        allAttempts: cellAll.length,
        cfMatched: cellMatchedOk.length,
        outcomes: cellMeas.map((r) => r.cfOutcome || (r.ok ? "ok" : `http_${r.status}`)),
        serverCpuMs: summarize(cellMatchedOk.map((r) => r.serverCpuMs)),
        serverWallMs: summarize(cellMatchedOk.map((r) => r.serverWallMs)),
        gcGapMs: summarize(cellMatchedOk.map((r) => r.gcGapMs)),
        clientWallMs: summarize(cellOk.map((r) => r.clientWallMs)),
        wasmMemAfterMaxMB: cellOk.length
          ? +(Math.max(...cellOk.map((r) => r.memAfterBytes)) / 1048576).toFixed(2)
          : 0,
        outBytes: ref ? ref.outBytes : 0,
        pages: ref ? ref.pages : -1,
        svgParity,
      };
    }
  }

  summary[engine.key] = {
    serviceName: engine.serviceName,
    url: engine.url,
    colos,
    versions,
    measuredOk: measured.filter((r) => r.ok).length,
    measuredTotal: measured.length,
    allOk: engReqs.filter((r) => r.ok).length,
    allTotal: engReqs.length,
    svgParity: `${svgMatches}/${DOCS.length}`,
    docs: docsSummary,
  };
}

const outJson = {
  timestamp: new Date().toISOString(),
  startTimeIso,
  endTimeIso,
  sweepDurationS,
  protocol:
    "Interleaved round-robin across rust, blood, mbt-wasm-gc per cell: 1 warmup + 3 measured runs per cell (rotating start order each round); joined via cfRay to logs.workersLogs",
  totalRequests: requests.length,
  matchedCfLogs: matchedCount,
  summary,
  requests,
};

fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
const tmpOut = `${OUT_PATH}.tmp`;
fs.writeFileSync(tmpOut, JSON.stringify(outJson, null, 2) + "\n");
fs.renameSync(tmpOut, OUT_PATH);

console.log(`\nSaved ${OUT_PATH}`);
for (const engine of ENGINES) {
  const s = summary[engine.key];
  console.log(
    `  ${engine.key.padEnd(11)} ok=${s.measuredOk}/${s.measuredTotal} ` +
      `colos=[${s.colos.join(",")}] svgParity=${s.svgParity}`,
  );
}
if (!allSvgParity) {
  console.error("ERROR: Edge SVG SHA-256 parity check failed!");
  process.exit(1);
}
if (matchedCount < requests.length * 0.9) {
  console.error(`ERROR: Only matched ${matchedCount}/${requests.length} requests in Cloudflare logs.workersLogs!`);
  process.exit(1);
}

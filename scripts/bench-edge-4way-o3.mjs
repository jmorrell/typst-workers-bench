#!/usr/bin/env node
/**
 * 4-Way Live Cloudflare Edge Interleaved Same-Minute Benchmark
 * (Rust -O3 vs. Rust -Oz vs. Blood vs. MoonBit WasmGC)
 *
 * Runs an interleaved round-robin sweep across:
 *   - typst-bench-rust-o3
 *   - typst-bench-rust (-Oz)
 *   - typst-bench-blood
 *   - typst-bench-mbt-wasm-gc
 * across all 4 corpus docs:
 *   - PDF: 1 warmup + 3 measured interleaved rounds per doc (rotating start order)
 *   - SVG: 1 parity verification pass per doc across all 4 engines
 *
 * Joins every request's `cf-ray` to authoritative Cloudflare `logs.workersLogs`
 * telemetry via `./node_modules/.bin/cf -q sql query` to extract hypervisor
 * `$workers.cpuTimeMs`, `$workers.wallTimeMs`, `$workers.outcome`, and PoP `colo`.
 *
 * Output: results/edge-4way-same-minute.json
 */

import { execSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
process.chdir(ROOT);

const CF_BIN = path.join(ROOT, "node_modules/.bin/cf");
const OUT_PATH = path.join(ROOT, "results/edge-4way-same-minute.json");

function resolveAccountId() {
  if (process.env.CF_ACCOUNT_ID) return process.env.CF_ACCOUNT_ID;
  if (process.env.CLOUDFLARE_ACCOUNT_ID) return process.env.CLOUDFLARE_ACCOUNT_ID;
  const out = execSync(`${JSON.stringify(CF_BIN)} whoami`, { encoding: "utf8" });
  const parsed = JSON.parse(out);
  const id = parsed?.accounts?.[0]?.id;
  if (!id) throw new Error("Could not resolve Cloudflare account ID from `cf whoami`");
  return id;
}

const ACCOUNT_TAG = resolveAccountId();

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
    key: "rust-o3",
    serviceName: "typst-bench-rust-o3",
    url: "https://typst-bench-rust-o3.jeremymorrell.workers.dev",
  },
  {
    key: "rust-oz",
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
  const names = ENGINES.map((e) => `'${e.serviceName}'`).join(", ");
  const sql =
    "SELECT timestamp, scriptName, logType, httpStatus, rayId, error, attributes " +
    `FROM logs.workersLogs WHERE scriptName IN (${names}) ` +
    "AND logType = 'cf-worker-event' ORDER BY timestamp ASC LIMIT 1000 FORMAT JSON";
  const cmd = `${JSON.stringify(CF_BIN)} -q sql query ${JSON.stringify(sql)} --scope-account ${ACCOUNT_TAG} --time-since ${startIso} --time-until ${endIso}`;
  const out = execSync(cmd, { encoding: "utf8", maxBuffer: 50 * 1024 * 1024 });
  const parsed = JSON.parse(out);
  return parsed.data || [];
}

const sweepT0 = performance.now();
const startTimeIso = new Date(Date.now() - 5000).toISOString();
const requests = [];

console.log("=== Live Cloudflare Edge Same-Minute Interleaved 4-Way Sweep (PDF + SVG Parity) ===");
console.log(`Start UTC: ${startTimeIso}`);

let cellIdx = 0;
for (const doc of DOCS) {
  console.log(`\n--- ${doc.id} (PDF: 1 warmup + 3 measured) ---`);
  for (let round = 0; round < 4; round++) {
    const isWarmup = round === 0;
    const rot = (cellIdx + round) % ENGINES.length;
    const order = Array.from({ length: ENGINES.length }, (_, k) => ENGINES[(rot + k) % ENGINES.length]);
    for (const engine of order) {
      const rec = await callEdgeCompile(engine, doc, "pdf", round, isWarmup);
      requests.push(rec);
      console.log(
        `  ${isWarmup ? "WARM" : `R${round}  `} ${engine.key.padEnd(11)} ` +
          `HTTP=${rec.status} ok=${rec.ok} pages=${rec.pages}/${doc.expectedPages} ` +
          `client=${rec.clientWallMs}ms lin=${(rec.memAfterBytes / 1048576).toFixed(1)}M ray=${rec.cfRay || "none"}`,
      );
      if (!rec.ok) await new Promise((r) => setTimeout(r, 350));
    }
  }
  // Quick 1-round SVG parity check across all 4
  console.log(`--- ${doc.id} (SVG parity check) ---`);
  for (const engine of ENGINES) {
    const rec = await callEdgeCompile(engine, doc, "svg", 1, false);
    requests.push(rec);
    console.log(
      `  SVG  ${engine.key.padEnd(11)} HTTP=${rec.status} ok=${rec.ok} sha=${rec.sha256?.slice(0, 8) || "ERR"} client=${rec.clientWallMs}ms`,
    );
  }
  cellIdx++;
}

const sweepDurationS = +((performance.now() - sweepT0) / 1000).toFixed(2);
console.log(`\nSweep finished in ${sweepDurationS}s (${requests.length} requests).`);

let logsByRay = new Map();
let endTimeIso = new Date().toISOString();
const waitSteps = [15000, 12000, 12000];
let matchedCount = 0;
for (let attempt = 0; attempt < waitSteps.length; attempt++) {
  console.log(`Waiting ${waitSteps[attempt] / 1000}s for Cloudflare logs.workersLogs (attempt ${attempt + 1}/${waitSteps.length})...`);
  await new Promise((r) => setTimeout(r, waitSteps[attempt]));
  endTimeIso = new Date(Date.now() + 5000).toISOString();
  const rows = queryCfWorkersLogs(startTimeIso, endTimeIso);
  logsByRay = new Map();
  for (const row of rows) {
    if (row.rayId) logsByRay.set(row.rayId, row);
  }
  matchedCount = requests.filter((r) => r.rayId && logsByRay.has(r.rayId)).length;
  console.log(`  Matched ${matchedCount}/${requests.length} requests (${rows.length} rows).`);
  if (matchedCount >= requests.length) break;
}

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

const rustEdgeSvgSha = {};
for (const doc of DOCS) {
  const sample = requests.find((r) => r.engine === "rust-oz" && r.doc === doc.id && r.format === "svg" && r.ok && r.sha256);
  if (sample) rustEdgeSvgSha[doc.id] = sample.sha256;
}

const summary = {};
let allSvgParity = true;
for (const engine of ENGINES) {
  const engReqs = requests.filter((r) => r.engine === engine.key);
  const pdfMeasured = engReqs.filter((r) => r.format === "pdf" && !r.isWarmup);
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
    pdfMeasuredOk: pdfMeasured.filter((r) => r.ok).length,
    pdfMeasuredTotal: pdfMeasured.length,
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
    "Interleaved round-robin across rust-o3, rust-oz, blood, mbt-wasm-gc per doc: 1 warmup + 3 measured PDF runs + 1 SVG parity check; joined via cfRay to logs.workersLogs",
  totalRequests: requests.length,
  matchedCfLogs: matchedCount,
  summary,
  requests,
};

fs.writeFileSync(OUT_PATH, JSON.stringify(outJson, null, 2) + "\n");
console.log(`\nSaved ${OUT_PATH}`);
for (const doc of DOCS) {
  const row = ENGINES.map((e) => {
    const c = summary[e.key].docs[doc.id].pdf;
    return `${e.key}=${c.serverCpuMs?.p50 ?? "?"}/${c.serverWallMs?.p50 ?? "?"}ms`;
  }).join(" | ");
  console.log(`  ${doc.id.padEnd(22)} ${row}`);
}
if (!allSvgParity) {
  console.error("ERROR: Edge SVG parity check failed!");
  process.exit(1);
}

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";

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
    fs.readFileSync(path.join("docs-corpus/assets", name)).toString("base64"),
  ]),
);
const DOC_SOURCES = Object.fromEntries(
  DOCS.map((d) => [d.id, fs.readFileSync(d.file, "utf8")]),
);

const ALL_ENGINES = [
  { name: "rust", serviceName: "typst-bench-rust", url: "https://typst-bench-rust.jeremymorrell.workers.dev", iters: 5 },
  { name: "mbt-wasm", serviceName: "typst-bench-mbt", url: "https://typst-bench-mbt.jeremymorrell.workers.dev", iters: 5 },
  { name: "mbt-wasm-gc", serviceName: "typst-bench-mbt-wasm-gc", url: "https://typst-bench-mbt-wasm-gc.jeremymorrell.workers.dev", iters: 5 },
  { name: "mbt-js", serviceName: "typst-bench-mbt-js", url: "https://typst-bench-mbt-js.jeremymorrell.workers.dev", iters: 3 },
  { name: "blood", serviceName: "typst-bench-blood", url: "https://typst-bench-blood.jeremymorrell.workers.dev", iters: 5 },
];

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
}

function summarize(nums) {
  if (nums.length === 0) return null;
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

async function callEdgeCompile(baseUrl, docId, source, format, timeoutMs = 45000) {
  const t0 = performance.now();
  try {
    const res = await fetch(`${baseUrl}/compile?doc=${encodeURIComponent(docId)}&format=${format}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ doc: source, format, assets: ASSETS_B64 }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const buf = new Uint8Array(await res.arrayBuffer());
    const wallMs = +(performance.now() - t0).toFixed(2);
    const cfRay = res.headers.get("cf-ray");
    const ok = res.status === 200;
    return {
      status: res.status,
      cfRay,
      wallMs,
      compileMs: Number(res.headers.get("x-compile-ms") ?? -1),
      initMs: Number(res.headers.get("x-init-ms") ?? -1),
      memBeforeBytes: Number(res.headers.get("x-wasm-mem-before") ?? 0),
      memAfterBytes: Number(res.headers.get("x-wasm-mem-after") ?? 0),
      pages: Number(res.headers.get("x-pages") ?? -1),
      cold: res.headers.get("x-cold") === "1",
      outBytes: buf.byteLength,
      validOutput: ok ? validateOutput(format, buf) : false,
      sha256: ok ? crypto.createHash("sha256").update(buf).digest("hex") : null,
      errorText: ok ? null : new TextDecoder().decode(buf).slice(0, 500),
    };
  } catch (err) {
    return {
      status: 0,
      cfRay: null,
      wallMs: +(performance.now() - t0).toFixed(2),
      compileMs: -1,
      initMs: -1,
      memBeforeBytes: 0,
      memAfterBytes: 0,
      pages: -1,
      cold: false,
      outBytes: 0,
      validOutput: false,
      sha256: null,
      errorText: err.message,
    };
  }
}

async function benchEdgeWorker(engine) {
  console.log(`\n========================================`);
  console.log(`CLOUDFLARE EDGE BENCHMARK: ${engine.name} (${engine.url})`);
  console.log(`========================================`);

  const out = {
    worker: engine.name,
    serviceName: engine.serviceName,
    url: engine.url,
    health: null,
    docs: {},
  };

  // Health probe
  try {
    const t0 = performance.now();
    const res = await fetch(`${engine.url}/health`, { signal: AbortSignal.timeout(30000) });
    const text = await res.text();
    const wallMs = +(performance.now() - t0).toFixed(2);
    let body = null;
    try {
      body = JSON.parse(text);
    } catch {
      body = { rawText: text.slice(0, 500) };
    }
    out.health = {
      status: res.status,
      cfRay: res.headers.get("cf-ray"),
      wallMs,
      body,
    };
    console.log("Health:", out.health);
    if (res.status !== 200) {
      console.log(`Health returned HTTP ${res.status}; still probing doc 01 to capture exact runtime error...`);
    }
  } catch (err) {
    out.health = { status: 0, error: err.message };
    console.error("Health error:", err.message);
  }

  for (const doc of DOCS) {
    out.docs[doc.id] = {};
    for (const format of ["pdf", "svg"]) {
      const runs = [];
      let consecutiveFails = 0;
      for (let i = 0; i < engine.iters; i++) {
        const r = await callEdgeCompile(engine.url, doc.id, DOC_SOURCES[doc.id], format);
        runs.push(r);
        if (r.status !== 200) {
          consecutiveFails++;
          // Give edge isolate a moment to recycle if 503/1102
          await new Promise((resolve) => setTimeout(resolve, 400));
          // If it fails twice in a row (e.g. deterministic 128 MB OOM or 1102), stop hammering
          if (consecutiveFails >= 2) break;
        } else {
          consecutiveFails = 0;
        }
      }

      const okRuns = runs.filter((r) => r.status === 200);
      const coldRuns = okRuns.filter((r) => r.cold || r.initMs > 0);
      const warmRuns = okRuns.filter((r) => !r.cold && r.initMs === 0);
      const failRuns = runs.filter((r) => r.status !== 200);

      const summary = {
        expectedPages: doc.expectedPages,
        attempts: runs.length,
        successes: okRuns.length,
        failures: failRuns.length,
        firstRun: runs[0] || null,
        coldCompileMs: summarize(coldRuns.map((r) => r.compileMs)),
        coldInitMs: summarize(coldRuns.map((r) => r.initMs)),
        warmCompileMs: summarize(warmRuns.map((r) => r.compileMs)),
        warmWallMs: summarize(warmRuns.map((r) => r.wallMs)),
        allOkCompileMs: summarize(okRuns.map((r) => r.compileMs)),
        allOkWallMs: summarize(okRuns.map((r) => r.wallMs)),
        wasmMemBeforeMB: okRuns.length ? +(okRuns[0].memBeforeBytes / 1048576).toFixed(2) : 0,
        wasmMemAfterMaxMB: okRuns.length
          ? +(Math.max(...okRuns.map((r) => r.memAfterBytes)) / 1048576).toFixed(2)
          : 0,
        pages: okRuns.length ? okRuns[0].pages : -1,
        pagesMatch: okRuns.length > 0 && okRuns.every((r) => r.pages === doc.expectedPages),
        validOutput: okRuns.length > 0 && okRuns.every((r) => r.validOutput),
        outBytes: okRuns.length ? okRuns[0].outBytes : 0,
        sha256: okRuns.length ? okRuns[0].sha256 : null,
        errorSample: failRuns.length
          ? { status: failRuns[0].status, cfRay: failRuns[0].cfRay, errorText: failRuns[0].errorText }
          : null,
        runs,
      };
      out.docs[doc.id][format] = summary;

      console.log(
        `${engine.name.padEnd(12)} ${doc.id.padEnd(23)} ${format.toUpperCase()} ` +
          `ok=${okRuns.length}/${runs.length} pages=${summary.pages}/${doc.expectedPages} ` +
          `warmP50=${summary.warmCompileMs?.p50 ?? summary.allOkCompileMs?.p50 ?? -1}ms ` +
          `warmP95=${summary.warmCompileMs?.p95 ?? summary.allOkCompileMs?.p95 ?? -1}ms ` +
          `wallP50=${summary.warmWallMs?.p50 ?? summary.allOkWallMs?.p50 ?? -1}ms ` +
          `mem=${summary.wasmMemBeforeMB}->${summary.wasmMemAfterMaxMB}MB` +
          (summary.errorSample ? ` ERR(HTTP ${summary.errorSample.status}): ${summary.errorSample.errorText?.slice(0, 80).replace(/\s+/g, " ")}` : ""),
      );
    }
  }

  return out;
}

const rawArgs = process.argv.slice(2);
let outPath = "results/edge-bench.json";
const filter = [];
for (let i = 0; i < rawArgs.length; i++) {
  if (rawArgs[i] === "--out" && rawArgs[i + 1]) {
    outPath = rawArgs[++i];
  } else {
    filter.push(rawArgs[i]);
  }
}
const selected = filter.length ? ALL_ENGINES.filter((e) => filter.includes(e.name)) : ALL_ENGINES;

let results = {
  timestamp: new Date().toISOString(),
  startTimeIso: new Date().toISOString(),
  workers: {},
};

if (filter.length && fs.existsSync(outPath)) {
  try {
    results = JSON.parse(fs.readFileSync(outPath, "utf8"));
  } catch {}
}

for (const engine of selected) {
  results.workers[engine.name] = await benchEdgeWorker(engine);
  results.endTimeIso = new Date().toISOString();
  fs.writeFileSync(outPath, JSON.stringify(results, null, 2));
}

console.log(`\nSaved ${outPath}`);

import { spawn, execSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";

const ACCOUNT_TAG = process.env.CF_ACCOUNT_ID || process.env.CLOUDFLARE_ACCOUNT_ID || "";

const DOCS = [
  { id: "04-stress-tables-math", file: "docs-corpus/04-stress-tables-math.typ", expectedPages: 20 },
  { id: "03-magpie-anthology", file: "docs-corpus/03-magpie-anthology.typ", expectedPages: 41 },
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

const ENGINES = [
  {
    name: "mbt-wasm-gc",
    serviceName: "typst-bench-mbt-wasm-gc",
    configPath: "worker-mbt-wasm-gc/wrangler.jsonc",
    url: "https://typst-bench-mbt-wasm-gc.jeremymorrell.workers.dev",
    basePort: 8920,
  },
  {
    name: "rust",
    serviceName: "typst-bench-rust",
    configPath: "worker-rust/wrangler.jsonc",
    url: "https://typst-bench-rust.jeremymorrell.workers.dev",
    basePort: 8940,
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

function findWorkerdRssKB(rootPid, port) {
  try {
    const psOut = execSync("ps -ax -o pid=,ppid=,rss=,comm=", { encoding: "utf8" });
    const procs = psOut
      .trim()
      .split("\n")
      .map((line) => {
        const m = line.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(.+)$/);
        if (!m) return null;
        return { pid: Number(m[1]), ppid: Number(m[2]), rss: Number(m[3]), comm: m[4] };
      })
      .filter(Boolean);

    const descendants = new Set([rootPid]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const p of procs) {
        if (descendants.has(p.ppid) && !descendants.has(p.pid)) {
          descendants.add(p.pid);
          changed = true;
        }
      }
    }

    let maxRss = 0;
    for (const p of procs) {
      if (descendants.has(p.pid) && p.comm.includes("workerd")) {
        if (p.rss > maxRss) maxRss = p.rss;
      }
    }
    if (maxRss > 0) return maxRss;

    const listenPids = execSync(`lsof -tiTCP:${port} -sTCP:LISTEN 2>/dev/null || true`, {
      encoding: "utf8",
    })
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map(Number);
    for (const lp of listenPids) descendants.add(lp);
    changed = true;
    while (changed) {
      changed = false;
      for (const p of procs) {
        if (descendants.has(p.ppid) && !descendants.has(p.pid)) {
          descendants.add(p.pid);
          changed = true;
        }
      }
    }
    for (const p of procs) {
      if (descendants.has(p.pid) && p.comm.includes("workerd")) {
        if (p.rss > maxRss) maxRss = p.rss;
      }
    }
    return maxRss;
  } catch {
    return 0;
  }
}

function killProcessTree(rootPid, port) {
  try {
    const psOut = execSync("ps -ax -o pid=,ppid=", { encoding: "utf8" });
    const pairs = psOut
      .trim()
      .split("\n")
      .map((line) => line.trim().split(/\s+/).map(Number))
      .filter((a) => a.length === 2);

    const tree = new Set([rootPid]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const [pid, ppid] of pairs) {
        if (tree.has(ppid) && !tree.has(pid)) {
          tree.add(pid);
          changed = true;
        }
      }
    }
    for (const pid of [...tree].reverse()) {
      try {
        process.kill(pid, "SIGKILL");
      } catch {}
    }
  } catch {}

  try {
    const pids = execSync(`lsof -tiTCP:${port} -sTCP:LISTEN 2>/dev/null || true`, {
      encoding: "utf8",
    })
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    for (const p of pids) {
      try {
        process.kill(Number(p), "SIGKILL");
      } catch {}
    }
  } catch {}
}

async function startWrangler(configPath, port) {
  const proc = spawn(
    "npx",
    [
      "wrangler",
      "dev",
      "--config",
      configPath,
      "--port",
      String(port),
      "--ip",
      "127.0.0.1",
      "--show-interactive-dev-session=false",
    ],
    {
      env: { ...process.env, WRANGLER_HIDE_BANNER: "true", CI: "true" },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  const procState = { exited: false, exitCode: null };
  let logs = "";
  proc.stdout.on("data", (c) => (logs += c.toString().slice(-8000)));
  proc.stderr.on("data", (c) => (logs += c.toString().slice(-8000)));
  proc.on("exit", (code) => {
    procState.exited = true;
    procState.exitCode = code;
  });

  const url = `http://127.0.0.1:${port}`;
  const start = Date.now();
  while (Date.now() - start < 60000) {
    if (procState.exited) {
      throw new Error(`wrangler exited early (${procState.exitCode}): ${logs.slice(-1000)}`);
    }
    try {
      const r = await fetch(`${url}/not-found-probe`, { signal: AbortSignal.timeout(2000) });
      if (r.status === 404 || r.status === 200) {
        return {
          url,
          proc,
          getLogs: () => logs,
          async stop() {
            try {
              proc.kill("SIGTERM");
            } catch {}
            await new Promise((r) => setTimeout(r, 350));
            killProcessTree(proc.pid, port);
            await new Promise((r) => setTimeout(r, 200));
          },
        };
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  killProcessTree(proc.pid, port);
  throw new Error(`Timed out waiting for wrangler dev on port ${port}`);
}

async function callCompile(baseUrl, docId, source, format, expectedPages, iter, timeoutMs = 45000) {
  const t0 = performance.now();
  try {
    const res = await fetch(
      `${baseUrl}/compile?doc=${encodeURIComponent(docId)}&format=${encodeURIComponent(format)}&phase=3-stream&iter=${iter}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ doc: source, format, assets: ASSETS_B64 }),
        signal: AbortSignal.timeout(timeoutMs),
      },
    );
    const buf = new Uint8Array(await res.arrayBuffer());
    const wallMs = +(performance.now() - t0).toFixed(2);
    const cfRay = res.headers.get("cf-ray");
    const ok = res.status === 200;

    let valid = false;
    let parsedPages = 0;
    let totalSvgBytes = 0;
    if (ok) {
      if (format === "svg-pages") {
        const text = new TextDecoder().decode(buf);
        const lines = text.trim().split("\n").filter(Boolean);
        parsedPages = lines.length;
        valid = parsedPages === expectedPages;
        for (let i = 0; i < lines.length; i++) {
          const obj = JSON.parse(lines[i]);
          if (obj.page !== i || typeof obj.svg !== "string" || !obj.svg.trimStart().startsWith("<svg") || !obj.svg.includes("</svg>")) {
            valid = false;
            break;
          }
          totalSvgBytes += Buffer.byteLength(obj.svg, "utf8");
        }
      } else {
        const text = new TextDecoder().decode(buf);
        parsedPages = Number(res.headers.get("x-pages") ?? 0);
        valid = text.trimStart().startsWith("<svg") && text.includes("</svg>") && parsedPages === expectedPages;
        totalSvgBytes = buf.byteLength;
      }
    }

    return {
      iter,
      status: res.status,
      cfRay,
      wallMs,
      compileMs: Number(res.headers.get("x-compile-ms") ?? -1),
      renderMs: Number(res.headers.get("x-render-ms") ?? -1),
      initMs: Number(res.headers.get("x-init-ms") ?? -1),
      memBeforeMB: +(Number(res.headers.get("x-wasm-mem-before") ?? 0) / 1048576).toFixed(2),
      memAfterMB: +(Number(res.headers.get("x-wasm-mem-after") ?? 0) / 1048576).toFixed(2),
      pagesHeader: Number(res.headers.get("x-pages") ?? -1),
      parsedPages,
      cold: res.headers.get("x-cold") === "1",
      outBytes: buf.byteLength,
      totalSvgBytes,
      valid,
      sha256: ok ? crypto.createHash("sha256").update(buf).digest("hex") : null,
      errorText: ok ? null : new TextDecoder().decode(buf).slice(0, 400),
    };
  } catch (err) {
    return {
      iter,
      status: 0,
      cfRay: null,
      wallMs: +(performance.now() - t0).toFixed(2),
      compileMs: -1,
      renderMs: -1,
      initMs: -1,
      memBeforeMB: 0,
      memAfterMB: 0,
      pagesHeader: -1,
      parsedPages: 0,
      cold: false,
      outBytes: 0,
      totalSvgBytes: 0,
      valid: false,
      sha256: null,
      errorText: err.message,
    };
  }
}

async function runLocalBench() {
  console.log("\n========================================");
  console.log("LOCAL WORKERD: MERGED SVG vs STREAMED SVG-PAGES");
  console.log("========================================");
  const localOut = {};

  for (const engine of ENGINES) {
    localOut[engine.name] = {};
    let portOffset = 0;
    for (const doc of DOCS) {
      localOut[engine.name][doc.id] = {};
      for (const format of ["svg", "svg-pages"]) {
        const port = engine.basePort + portOffset++;
        const srv = await startWrangler(engine.configPath, port);
        try {
          let peakRssKB = findWorkerdRssKB(srv.proc.pid, port);
          const cold = await callCompile(srv.url, doc.id, DOC_SOURCES[doc.id], format, doc.expectedPages, 0);
          peakRssKB = Math.max(peakRssKB, findWorkerdRssKB(srv.proc.pid, port));

          const warmRuns = [];
          for (let i = 1; i <= 5; i++) {
            const r = await callCompile(srv.url, doc.id, DOC_SOURCES[doc.id], format, doc.expectedPages, i);
            warmRuns.push(r);
            peakRssKB = Math.max(peakRssKB, findWorkerdRssKB(srv.proc.pid, port));
          }

          const okWarm = warmRuns.filter((r) => r.status === 200 && r.valid);
          const summary = {
            format,
            expectedPages: doc.expectedPages,
            cold,
            warmCompileMs: summarize(okWarm.map((r) => r.compileMs)),
            warmRenderMs: summarize(okWarm.map((r) => r.renderMs)),
            warmWallMs: summarize(okWarm.map((r) => r.wallMs)),
            wasmMemAfterMaxMB: Math.max(cold.memAfterMB, ...okWarm.map((r) => r.memAfterMB)),
            peakWorkerdRssMB: +(peakRssKB / 1024).toFixed(1),
            outBytes: cold.outBytes,
            totalSvgBytes: cold.totalSvgBytes,
            sha256: cold.sha256,
            allValid: cold.valid && okWarm.length === warmRuns.length,
          };
          localOut[engine.name][doc.id][format] = summary;

          console.log(
            `LOCAL ${engine.name.padEnd(11)} ${doc.id.padEnd(21)} ${format.padEnd(9)} ` +
              `ok=${okWarm.length + (cold.valid ? 1 : 0)}/6 ` +
              `compileP50=${summary.warmCompileMs?.p50}ms wallP50=${summary.warmWallMs?.p50}ms ` +
              `linMem=${summary.wasmMemAfterMaxMB}MB peakRSS=${summary.peakWorkerdRssMB}MB`,
          );
        } finally {
          await srv.stop();
        }
      }
    }
  }
  return localOut;
}

function queryCfWorkersLogs(startIso, endIso) {
  const sql = `SELECT timestamp, scriptName, logType, httpStatus, rayId, error, attributes FROM logs.workersLogs WHERE scriptName IN ('typst-bench-mbt-wasm-gc', 'typst-bench-rust') AND logType = 'cf-worker-event' ORDER BY timestamp ASC LIMIT 1000 FORMAT JSON`;
  const cmd = `npx cf -q sql query ${JSON.stringify(sql)} --scope-account ${ACCOUNT_TAG} --time-since ${startIso} --time-until ${endIso}`;
  try {
    const out = execSync(cmd, { encoding: "utf8", maxBuffer: 50 * 1024 * 1024 });
    const parsed = JSON.parse(out);
    return parsed.data || [];
  } catch (err) {
    console.error("Warning: failed to query logs.workersLogs:", err.message?.slice(0, 400));
    return [];
  }
}

async function runEdgeStressTest() {
  console.log("\n========================================");
  console.log("LIVE CLOUDFLARE EDGE: 10x STREAMING SVG-PAGES STRESS TEST");
  console.log("========================================");

  const edgeStartIso = new Date(Date.now() - 5000).toISOString();
  const edgeOut = {
    edgeStartIso,
    edgeEndIso: null,
    workers: {},
    cfLogsRawCount: 0,
  };

  for (const engine of ENGINES) {
    edgeOut.workers[engine.name] = {};
    // Warm health check
    const hRes = await fetch(`${engine.url}/health`, { signal: AbortSignal.timeout(30000) });
    const hJson = await hRes.json().catch(() => null);
    console.log(`\nEDGE ${engine.name} /health (${hRes.status}):`, hJson ? { hasStagedApi: hJson.hasStagedApi, fontsLoaded: hJson.fontsLoaded } : null);

    for (const doc of DOCS) {
      const runs = [];
      for (let i = 1; i <= 10; i++) {
        const r = await callCompile(engine.url, doc.id, DOC_SOURCES[doc.id], "svg-pages", doc.expectedPages, i, 60000);
        runs.push(r);
        console.log(
          `  EDGE ${engine.name.padEnd(11)} ${doc.id} #${String(i).padStart(2, "0")}/10 ` +
            `HTTP=${r.status} pages=${r.parsedPages}/${doc.expectedPages} valid=${r.valid} ` +
            `wall=${r.wallMs}ms linMem=${r.memBeforeMB}->${r.memAfterMB}MB ray=${r.cfRay}`,
        );
        if (r.status !== 200) {
          await new Promise((resolve) => setTimeout(resolve, 400));
        }
      }
      edgeOut.workers[engine.name][doc.id] = {
        expectedPages: doc.expectedPages,
        attempts: runs.length,
        successes: runs.filter((r) => r.status === 200 && r.valid).length,
        failures: runs.filter((r) => r.status !== 200 || !r.valid).length,
        clientWallMs: summarize(runs.filter((r) => r.status === 200).map((r) => r.wallMs)),
        wasmMemAfterMaxMB: Math.max(...runs.map((r) => r.memAfterMB)),
        outBytes: runs.find((r) => r.status === 200)?.outBytes ?? 0,
        totalSvgBytes: runs.find((r) => r.status === 200)?.totalSvgBytes ?? 0,
        sha256: runs.find((r) => r.status === 200)?.sha256 ?? null,
        runs,
      };
    }
  }

  // Wait 12 seconds for Cloudflare logs.workersLogs ingestion
  console.log("\nWaiting 12s for Cloudflare logs.workersLogs ingestion...");
  await new Promise((r) => setTimeout(r, 12000));
  const edgeEndIso = new Date(Date.now() + 5000).toISOString();
  edgeOut.edgeEndIso = edgeEndIso;

  const logRows = queryCfWorkersLogs(edgeStartIso, edgeEndIso);
  edgeOut.cfLogsRawCount = logRows.length;
  console.log(`Fetched ${logRows.length} rows from logs.workersLogs`);

  // Index logs by rayId prefix (rayId in logs matches cf-ray without -COLO suffix)
  const logsByRay = new Map();
  for (const row of logRows) {
    if (row.rayId) {
      logsByRay.set(row.rayId, row);
    }
  }

  for (const engine of ENGINES) {
    for (const doc of DOCS) {
      const entry = edgeOut.workers[engine.name][doc.id];
      const cpus = [];
      const walls = [];
      const gaps = [];
      const outcomes = {};
      let matched = 0;

      for (const r of entry.runs) {
        const rayPrefix = r.cfRay ? r.cfRay.split("-")[0] : null;
        const log = rayPrefix ? logsByRay.get(rayPrefix) : null;
        if (log) {
          matched++;
          const a = log.attributes || {};
          const cpu = Number(a["$workers.cpuTimeMs"]);
          const wall = Number(a["$workers.wallTimeMs"]);
          const outcome = a["$workers.outcome"] || "unknown";
          r.edgeCpuMs = Number.isFinite(cpu) ? cpu : null;
          r.edgeWallMs = Number.isFinite(wall) ? wall : null;
          r.edgeOutcome = outcome;
          r.edgeError = log.error || null;
          outcomes[outcome] = (outcomes[outcome] || 0) + 1;
          if (Number.isFinite(cpu) && Number.isFinite(wall)) {
            cpus.push(cpu);
            walls.push(wall);
            gaps.push(+(wall - cpu).toFixed(2));
          }
        }
      }

      entry.cfLogsMatched = matched;
      entry.edgeOutcomes = outcomes;
      entry.edgeCpuMs = summarize(cpus);
      entry.edgeWallMs = summarize(walls);
      entry.edgeGcOverheadMs = summarize(gaps);

      console.log(
        `SUMMARY EDGE ${engine.name.padEnd(11)} ${doc.id.padEnd(21)} ` +
          `ok=${entry.successes}/10 logs=${matched}/10 outcomes=${JSON.stringify(outcomes)} ` +
          `cpuP50=${entry.edgeCpuMs?.p50}ms wallP50=${entry.edgeWallMs?.p50}ms gcGapP50=${entry.edgeGcOverheadMs?.p50}ms`,
      );
    }
  }

  return edgeOut;
}

const args = new Set(process.argv.slice(2));
const doLocal = args.size === 0 || args.has("--local");
const doEdge = args.size === 0 || args.has("--edge");

let existing = {};
if (fs.existsSync("results/streaming-reliability.json")) {
  try {
    existing = JSON.parse(fs.readFileSync("results/streaming-reliability.json", "utf8"));
  } catch {}
}

const results = {
  ...existing,
  timestamp: new Date().toISOString(),
};

if (doLocal) {
  results.local = await runLocalBench();
  fs.writeFileSync("results/streaming-reliability.json", JSON.stringify(results, null, 2));
}

if (doEdge) {
  results.edge = await runEdgeStressTest();
  // Cross-engine parity check on edge
  results.parity = {};
  for (const doc of DOCS) {
    const rSha = results.edge.workers.rust?.[doc.id]?.sha256 ?? null;
    const mSha = results.edge.workers["mbt-wasm-gc"]?.[doc.id]?.sha256 ?? null;
    results.parity[doc.id] = {
      rustSha256: rSha,
      mbtWasmGcSha256: mSha,
      exactMatch: Boolean(rSha && mSha && rSha === mSha),
    };
  }
  console.log("\nCROSS-ENGINE STREAMED NDJSON PARITY:", results.parity);
  fs.writeFileSync("results/streaming-reliability.json", JSON.stringify(results, null, 2));
}

console.log("\nSaved results/streaming-reliability.json");

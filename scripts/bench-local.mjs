import { spawn, execSync } from "node:child_process";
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

const ENGINES = [
  { name: "rust", configPath: "worker-rust/wrangler.jsonc", basePort: 8790, warmIters: 5, timeoutMs: 45000 },
  { name: "mbt-wasm", configPath: "worker-mbt/wrangler.jsonc", basePort: 8810, warmIters: 5, timeoutMs: 45000 },
  { name: "mbt-wasm-gc", configPath: "worker-mbt-wasm-gc/wrangler.jsonc", basePort: 8830, warmIters: 5, timeoutMs: 45000 },
  { name: "mbt-js", configPath: "worker-mbt-js/wrangler.jsonc", basePort: 8850, warmIters: 3, timeoutMs: 60000 },
  { name: "blood", configPath: "worker-blood/wrangler.jsonc", basePort: 8870, warmIters: 5, timeoutMs: 45000 },
];

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
}

function summarize(nums) {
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

    // Collect full descendant tree of rootPid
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

    // Prefer workerd descendants of our wrangler proc
    let maxRss = 0;
    for (const p of procs) {
      if (descendants.has(p.pid) && p.comm.includes("workerd")) {
        if (p.rss > maxRss) maxRss = p.rss;
      }
    }
    if (maxRss > 0) return maxRss;

    // Fallback: check listener on port and its descendants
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
    if (maxRss > 0) return maxRss;

    const allWorkerd = procs.filter((p) => p.comm.includes("workerd"));
    if (allWorkerd.length === 1) return allWorkerd[0].rss;
    return 0;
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

async function waitForServer(url, procState, timeoutMs = 60000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (procState.exited) {
      throw new Error(`wrangler dev exited early with code ${procState.exitCode} signal ${procState.exitSignal}`);
    }
    try {
      const res = await fetch(`${url}/not-found-probe`, {
        signal: AbortSignal.timeout(3000),
      });
      if (res.status === 404 || res.status === 200) return true;
    } catch {
      // not ready yet
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for wrangler dev at ${url}`);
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

  const procState = { exited: false, exitCode: null, exitSignal: null };
  let logBuf = "";
  const appendLog = (chunk) => {
    logBuf += chunk.toString();
    if (logBuf.length > 32000) {
      logBuf = logBuf.slice(-16000);
    }
  };
  proc.stderr.on("data", appendLog);
  proc.stdout.on("data", appendLog);
  proc.on("exit", (code, signal) => {
    procState.exited = true;
    procState.exitCode = code;
    procState.exitSignal = signal;
  });

  const url = `http://127.0.0.1:${port}`;
  try {
    await waitForServer(url, procState, 60000);
  } catch (err) {
    killProcessTree(proc.pid, port);
    throw new Error(`${err.message}\nLogs:\n${logBuf.slice(-2000)}`);
  }

  return {
    url,
    proc,
    procState,
    getLogs: () => logBuf,
    async stop() {
      try {
        proc.kill("SIGTERM");
      } catch {}
      await new Promise((r) => setTimeout(r, 400));
      killProcessTree(proc.pid, port);
      await new Promise((r) => setTimeout(r, 250));
    },
  };
}

function classifyError(errText, logs) {
  const combined = `${errText || ""}\n${logs || ""}`;
  if (/out of memory|memory limit|exceeded memory|allocation failed|oom|RangeError: WebAssembly\.Memory|Maximum call stack/i.test(combined)) {
    return "OOM";
  }
  if (/AbortError|TimeoutError|timed out/i.test(combined)) {
    return "TIMEOUT";
  }
  if (/ECONNRESET|ECONNREFUSED|socket|fetch failed|other side closed/i.test(combined)) {
    return "CRASH_OR_RESET";
  }
  return "ERROR";
}

function validateOutput(format, buf) {
  if (buf.byteLength === 0) return { valid: false, reason: "empty output" };
  if (format === "pdf") {
    const head = new TextDecoder().decode(buf.subarray(0, 8));
    const tail = new TextDecoder().decode(buf.subarray(Math.max(0, buf.byteLength - 64)));
    const ok = head.startsWith("%PDF-") && tail.includes("%%EOF");
    return { valid: ok, reason: ok ? null : `invalid PDF markers head=${JSON.stringify(head)}` };
  }
  const head = new TextDecoder().decode(buf.subarray(0, 64));
  const tail = new TextDecoder().decode(buf.subarray(Math.max(0, buf.byteLength - 64)));
  const ok = head.trimStart().startsWith("<svg") && tail.includes("</svg>");
  return { valid: ok, reason: ok ? null : `invalid SVG markers head=${JSON.stringify(head.slice(0, 32))}` };
}

async function compileRequest(url, docId, source, format, timeoutMs) {
  const t0 = performance.now();
  const res = await fetch(`${url}/compile?doc=${encodeURIComponent(docId)}&format=${format}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ doc: source, format, assets: ASSETS_B64 }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const buf = new Uint8Array(await res.arrayBuffer());
  const wallMs = performance.now() - t0;
  const sha256 = res.status === 200 ? crypto.createHash("sha256").update(buf).digest("hex") : null;
  const validity = res.status === 200 ? validateOutput(format, buf) : { valid: false, reason: `HTTP ${res.status}` };
  return {
    status: res.status,
    wallMs: +wallMs.toFixed(2),
    compileMs: Number(res.headers.get("x-compile-ms") ?? -1),
    initMs: Number(res.headers.get("x-init-ms") ?? -1),
    memBeforeBytes: Number(res.headers.get("x-wasm-mem-before") ?? 0),
    memAfterBytes: Number(res.headers.get("x-wasm-mem-after") ?? 0),
    pages: Number(res.headers.get("x-pages") ?? -1),
    cold: res.headers.get("x-cold") === "1",
    outBytes: buf.byteLength,
    sha256,
    validOutput: validity.valid,
    validityReason: validity.reason,
    errorText: res.status !== 200 ? new TextDecoder().decode(buf).slice(0, 400) : null,
    buf: res.status === 200 ? buf : null,
  };
}

function stripBuf(r) {
  if (!r) return r;
  const { buf, ...rest } = r;
  return rest;
}

async function benchWorker(engine) {
  const { name, configPath, basePort, warmIters, timeoutMs } = engine;
  console.log(`\n========================================`);
  console.log(`LOCAL WORKERD BENCHMARK: ${name}`);
  console.log(`========================================`);

  fs.mkdirSync("results/outputs", { recursive: true });

  const result = {
    worker: name,
    configPath,
    coldHealth: null,
    docs: {},
  };

  // 1. Fresh cold /health check
  {
    let srv = null;
    try {
      srv = await startWrangler(configPath, basePort);
      const rssBeforeKB = findWorkerdRssKB(srv.proc.pid, basePort);
      const t0 = performance.now();
      const res = await fetch(`${srv.url}/health`, { signal: AbortSignal.timeout(timeoutMs) });
      const health = await res.json();
      const wallMs = +(performance.now() - t0).toFixed(2);
      const rssAfterKB = findWorkerdRssKB(srv.proc.pid, basePort);
      result.coldHealth = {
        ...health,
        wallMs,
        rssBeforeMB: +(rssBeforeKB / 1024).toFixed(1),
        rssAfterMB: +(rssAfterKB / 1024).toFixed(1),
      };
      console.log(`Cold /health:`, result.coldHealth);
    } catch (err) {
      const logs = srv ? srv.getLogs().slice(-1000) : "";
      const kind = classifyError(err.message, logs);
      result.coldHealth = { errorKind: kind, error: err.message, logsTail: logs.slice(-500) };
      console.error(`Cold /health FAILED (${kind}):`, err.message);
    } finally {
      if (srv) await srv.stop();
    }
  }

  // 2. For each doc & format: fresh cold isolate (1 cold + warmIters warm iterations)
  let portOffset = 1;
  for (const doc of DOCS) {
    result.docs[doc.id] = {};
    for (const format of ["pdf", "svg"]) {
      const port = basePort + portOffset++;
      let srv = null;
      try {
        srv = await startWrangler(configPath, port);
        const rssBeforeKB = findWorkerdRssKB(srv.proc.pid, port);
        let cold = null;
        try {
          cold = await compileRequest(srv.url, doc.id, DOC_SOURCES[doc.id], format, timeoutMs);
        } catch (err) {
          const logs = srv.getLogs().slice(-1500);
          const errorKind = classifyError(err.message, logs);
          console.error(`COLD ERROR ${name} ${doc.id} ${format} [${errorKind}]:`, err.message);
          result.docs[doc.id][format] = {
            expectedPages: doc.expectedPages,
            errorKind,
            error: err.message,
            logsTail: logs.slice(-800),
            peakWorkerdRssMB: +(findWorkerdRssKB(srv.proc.pid, port) / 1024).toFixed(1),
            failures: 1,
          };
          continue;
        }

        const rssAfterColdKB = findWorkerdRssKB(srv.proc.pid, port);

        // Save cold output artifact for parity + visual rendering verification
        if (cold.buf) {
          fs.writeFileSync(path.join("results/outputs", `${doc.id}.${name}.${format}`), cold.buf);
        }

        const warmRuns = [];
        let peakRssKB = Math.max(rssBeforeKB, rssAfterColdKB);
        let warmError = null;

        if (cold.status === 200) {
          for (let i = 0; i < warmIters; i++) {
            try {
              const r = await compileRequest(srv.url, doc.id, DOC_SOURCES[doc.id], format, timeoutMs);
              warmRuns.push(stripBuf(r));
              const rss = findWorkerdRssKB(srv.proc.pid, port);
              if (rss > peakRssKB) peakRssKB = rss;
              if (r.status !== 200) {
                warmError = {
                  iter: i + 1,
                  errorKind: classifyError(r.errorText, srv.getLogs().slice(-1000)),
                  error: r.errorText || `HTTP ${r.status}`,
                };
              }
            } catch (err) {
              const logs = srv.getLogs().slice(-1500);
              const errorKind = classifyError(err.message, logs);
              warmError = {
                iter: i + 1,
                errorKind,
                error: err.message,
                logsTail: logs.slice(-600),
              };
              console.error(`WARM[${i + 1}] ERROR ${name} ${doc.id} ${format} [${errorKind}]:`, err.message);
              // Restart server if we have more warm iterations? Actually once isolate crashes/OOMs on a warm run, record and break cleanly.
              break;
            }
          }
        }

        const okWarm = warmRuns.filter((r) => r.status === 200);
        const coldClean = stripBuf(cold);
        const summary = {
          expectedPages: doc.expectedPages,
          cold: {
            ...coldClean,
            rssBeforeMB: +(rssBeforeKB / 1024).toFixed(1),
            rssAfterMB: +(rssAfterColdKB / 1024).toFixed(1),
          },
          warmCompileMs: okWarm.length ? summarize(okWarm.map((r) => r.compileMs)) : null,
          warmWallMs: okWarm.length ? summarize(okWarm.map((r) => r.wallMs)) : null,
          warmMemBeforeMB: okWarm.length ? +(okWarm[0].memBeforeBytes / 1048576).toFixed(2) : 0,
          warmMemAfterMaxMB: okWarm.length
            ? +(Math.max(...okWarm.map((r) => r.memAfterBytes)) / 1048576).toFixed(2)
            : +(coldClean.memAfterBytes / 1048576).toFixed(2),
          peakWorkerdRssMB: +(peakRssKB / 1024).toFixed(1),
          outBytes: coldClean.outBytes,
          sha256: coldClean.sha256,
          validOutput: coldClean.validOutput,
          pagesMatch: coldClean.pages === doc.expectedPages && okWarm.every((r) => r.pages === doc.expectedPages),
          failures: warmRuns.filter((r) => r.status !== 200).length + (coldClean.status !== 200 ? 1 : 0) + (warmError && warmRuns.length < warmIters ? 1 : 0),
          warmError,
        };
        result.docs[doc.id][format] = summary;

        console.log(
          `${name.padEnd(12)} ${doc.id.padEnd(23)} ${format.toUpperCase()} ` +
            `status=${coldClean.status} pages=${coldClean.pages}/${doc.expectedPages} valid=${coldClean.validOutput} ` +
            `cold=(init ${coldClean.initMs.toFixed(0)}ms + comp ${coldClean.compileMs.toFixed(0)}ms) ` +
            `warmP50=${summary.warmCompileMs?.p50 ?? -1}ms warmP95=${summary.warmCompileMs?.p95 ?? -1}ms ` +
            `wasmMem=${(coldClean.memBeforeBytes / 1048576).toFixed(1)}->${summary.warmMemAfterMaxMB}MB ` +
            `rss=${summary.peakWorkerdRssMB}MB` +
            (warmError ? ` WARN:${warmError.errorKind}` : ""),
        );
      } catch (err) {
        const logs = srv ? srv.getLogs().slice(-1500) : "";
        const errorKind = classifyError(err.message, logs);
        console.error(`FATAL ${name} ${doc.id} ${format} [${errorKind}]:`, err.message);
        result.docs[doc.id][format] = {
          expectedPages: doc.expectedPages,
          errorKind,
          error: err.message,
          logsTail: logs.slice(-800),
          failures: 1,
        };
      } finally {
        if (srv) await srv.stop();
      }
    }
  }

  return result;
}

const rawArgs = process.argv.slice(2);
let outPath = "results/local-bench.json";
const filterEngines = [];
for (let i = 0; i < rawArgs.length; i++) {
  if (rawArgs[i] === "--out" && rawArgs[i + 1]) {
    outPath = rawArgs[++i];
  } else {
    filterEngines.push(rawArgs[i]);
  }
}
const selectedEngines =
  filterEngines.length > 0
    ? ENGINES.filter((e) => filterEngines.includes(e.name))
    : ENGINES;

let results = {
  timestamp: new Date().toISOString(),
  machine: execSync("uname -m && sw_vers -productVersion", { encoding: "utf8" }).trim().replace("\n", " macOS "),
  workers: {},
};

if (filterEngines.length > 0 && fs.existsSync(outPath)) {
  try {
    const existing = JSON.parse(fs.readFileSync(outPath, "utf8"));
    results.workers = existing.workers || {};
  } catch {}
}

for (const engine of selectedEngines) {
  results.workers[engine.name] = await benchWorker(engine);
  results.timestamp = new Date().toISOString();
  fs.writeFileSync(outPath, JSON.stringify(results, null, 2));
  console.log(`Checkpointed ${outPath} after ${engine.name}`);
}

console.log(`\nDone! Saved ${outPath}`);

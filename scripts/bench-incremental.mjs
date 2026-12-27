import { spawn, execSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";

const ACCOUNT_TAG = process.env.CF_ACCOUNT_ID || process.env.CLOUDFLARE_ACCOUNT_ID || "";

const ASSET_NAMES = ["photo.jpg", "diagram.png", "chart.svg", "refs.bib"];
const ASSETS_B64 = Object.fromEntries(
  ASSET_NAMES.map((name) => [
    name,
    fs.readFileSync(path.join("docs-corpus/assets", name)).toString("base64"),
  ]),
);

const ENGINES = [
  {
    name: "rust",
    serviceName: "typst-bench-rust",
    configPath: "worker-rust/wrangler.jsonc",
    url: "https://typst-bench-rust.jeremymorrell.workers.dev",
    basePort: 8960,
  },
  {
    name: "mbt-wasm-gc",
    serviceName: "typst-bench-mbt-wasm-gc",
    configPath: "worker-mbt-wasm-gc/wrangler.jsonc",
    url: "https://typst-bench-mbt-wasm-gc.jeremymorrell.workers.dev",
    basePort: 8970,
  },
];

function mustReplace(src, target, replacement, label) {
  if (!src.includes(target)) {
    throw new Error(`Anchor not found for ${label}: ${target.slice(0, 60)}`);
  }
  return src.replace(target, replacement);
}

// Each edit generator takes (baseSource, passIdx, variantTag) and produces a BRAND-NEW
// never-before-seen Typst source so `comemo` cannot replay a cached result from an earlier iteration.
const DOC_SPECS = [
  {
    id: "03-magpie-anthology",
    file: "docs-corpus/03-magpie-anthology.typ",
    expectedPages: 41,
    lastPageIndex: 40,
    midPageIndex: 18, // Chapter 4 epigraph (page 19 of 41)
    scenarios: {
      "last-page-typo": {
        label: "1-word typo fix on last page (p.41)",
        targetPage: 40,
        formats: ["svg-page", "svg-pages", "pdf"],
        makeEdit(base, idx) {
          const words = [
            "practical", "empirical", "authentic", "technical", "veritable",
            "validated", "benchmark", "canonical", "rigorous!", "workhorse",
          ];
          const w = words[idx % words.length];
          return mustReplace(base, "realistic stress ceiling", `${w} stress ceiling`, "03 last-page-typo");
        },
      },
      "mid-sentence-edit": {
        label: "1-sentence edit in middle (p.19)",
        targetPage: 18,
        formats: ["svg-page", "pdf"],
        makeEdit(base, idx) {
          const anchor = "A table of contents cannot know the page number of Chapter Eight until Chapter Eight has moved past the table of contents.";
          const sentence = ` Fixed-point pass ${idx + 1} verifies incremental layout reuse across unchanged chapters.`;
          return mustReplace(base, anchor, anchor + sentence, "03 mid-sentence-edit");
        },
      },
      "page1-same-len": {
        label: "1-word edit on page 1 (same length, no reflow)",
        targetPage: 0,
        formats: ["svg-page", "pdf"],
        makeEdit(base, idx) {
          const words = ["These", "Grand", "Seven", "Fresh", "Novel", "Prime", "Clear", "Noble"];
          const w = words[idx % words.length];
          return mustReplace(base, "Eight Chapters", `${w} Chapters`, "03 page1-same-len");
        },
      },
      "page1-reflow": {
        label: "Line-reflowing sentence addition on page 1",
        targetPage: 0,
        formats: ["svg-page", "pdf"],
        makeEdit(base, idx) {
          const anchor = "Eight Chapters on Typographic Engines, Incremental Compilers, Linear-Memory WebAssembly, and Edge-Native Print Pipelines";
          const extra = ` — Revised Edition ${idx + 1} featuring live Durable Object incremental compilation and per-page streaming SVG output on Cloudflare Workers.`;
          return mustReplace(base, anchor, anchor + extra, "03 page1-reflow");
        },
      },
      "global-style": {
        label: "Global body font size tweak (10pt -> 10.5pt+)",
        targetPage: 0,
        formats: ["svg-page", "pdf"],
        makeEdit(base, idx) {
          const sizes = ["10.5pt", "10.6pt", "10.4pt", "10.7pt", "10.3pt", "10.8pt"];
          const sz = sizes[idx % sizes.length];
          return mustReplace(base, "  size: 10pt,\n  fill: ink,", `  size: ${sz},\n  fill: ink,`, "03 global-style");
        },
      },
    },
  },
  {
    id: "01-magazine-essay",
    file: "docs-corpus/01-magazine-essay.typ",
    expectedPages: 11,
    lastPageIndex: 10,
    midPageIndex: 4, // Dispatch V p1 (page 5 of 11)
    scenarios: {
      "last-page-typo": {
        label: "1-word typo fix on last page (p.11)",
        targetPage: 10,
        formats: ["svg-page", "svg-pages", "pdf"],
        makeEdit(base, idx) {
          const words = [
            "eleven", "twenty", "thirty", "eighty", "ninety",
            "single", "longer", "robust", "modern", "formal",
          ];
          const w = words[idx % words.length];
          return mustReplace(base, "twelve-thousand-word essay", `${w}-thousand-word essay`, "01 last-page-typo");
        },
      },
      "mid-sentence-edit": {
        label: "1-sentence edit in middle (p.5)",
        targetPage: 4,
        formats: ["svg-page", "pdf"],
        makeEdit(base, idx) {
          const anchor = "olumnar editorial layouts introduce subtle feedback loops that single-pass renderers routinely botch.";
          const sentence = ` Revision ${idx + 1} demonstrates incremental paragraph memoization while preserving multi-column balance.`;
          return mustReplace(base, anchor, anchor + sentence, "01 mid-sentence-edit");
        },
      },
      "page1-same-len": {
        label: "1-word edit on page 1 (same length, no reflow)",
        targetPage: 0,
        formats: ["svg-page", "pdf"],
        makeEdit(base, idx) {
          const words = ["fifty", "sixty", "seven", "three", "eight", "dozen", "many,", "brief"];
          const w = words[idx % words.length];
          return mustReplace(base, "For forty years", `For ${w} years`, "01 page1-same-len");
        },
      },
      "page1-reflow": {
        label: "Line-reflowing sentence addition on page 1",
        targetPage: 0,
        formats: ["svg-page", "pdf"],
        makeEdit(base, idx) {
          const anchor = "changes what reading software can print on demand.";
          const extra = ` Incremental edit pass ${idx + 1} inserts an extra lead sentence right into the masthead banner, pushing the hero plate and reflowing both columns down the opening spread.`;
          return mustReplace(base, anchor, anchor + extra, "01 page1-reflow");
        },
      },
      "global-style": {
        label: "Global body font size tweak (10pt -> 10.5pt+)",
        targetPage: 0,
        formats: ["svg-page", "pdf"],
        makeEdit(base, idx) {
          const sizes = ["10.5pt", "10.6pt", "10.4pt", "10.7pt", "10.3pt", "10.8pt"];
          const sz = sizes[idx % sizes.length];
          return mustReplace(base, "  size: 10pt,\n  fill: ink,", `  size: ${sz},\n  fill: ink,`, "01 global-style");
        },
      },
    },
  },
  {
    id: "04-stress-tables-math",
    file: "docs-corpus/04-stress-tables-math.typ",
    expectedPages: 20,
    lastPageIndex: 19,
    midPageIndex: 5, // Section 3 math matrix intro (page 6 of 20)
    scenarios: {
      "last-page-typo": {
        label: "1-word edit on last page (p.20)",
        targetPage: 19,
        formats: ["svg-page", "svg-pages", "pdf"],
        makeEdit(base, idx) {
          const words = [
            "alpha", "bravo", "delta", "gamma", "kappa",
            "omega", "sigma", "theta", "zeta!", "prime",
          ];
          const w = words[idx % words.length];
          return `${base}\n\n#text(size: 8pt)[End of stress suite — trial ${w}.]\n`;
        },
      },
      "mid-sentence-edit": {
        label: "1-sentence edit in middle (p.6)",
        targetPage: 5,
        formats: ["svg-page", "pdf"],
        makeEdit(base, idx) {
          const anchor = "This section packs dense display equations";
          const repl = `This section (pass ${idx + 1}) tests incremental caching across dense display equations`;
          return mustReplace(base, anchor, repl, "04 mid-sentence-edit");
        },
      },
      "page1-same-len": {
        label: "1-word edit on page 1 (same length, no reflow)",
        targetPage: 0,
        formats: ["svg-page", "pdf"],
        makeEdit(base, idx) {
          const words = ["reveal", "detect", "verify", "assess", "stress", "sample", "report", "target"];
          const w = words[idx % words.length];
          return mustReplace(base, "Designed to expose edge-case", `Designed to ${w} edge-case`, "04 page1-same-len");
        },
      },
      "page1-reflow": {
        label: "Line-reflowing sentence addition on page 1",
        targetPage: 0,
        formats: ["svg-page", "pdf"],
        makeEdit(base, idx) {
          const anchor = "WASM linear-memory fragmentation.";
          const extra = ` Reflow edit pass ${idx + 1} expands the opening header box by two full lines so the 48-row spanning table shifts downward across every subsequent page break.`;
          return mustReplace(base, anchor, anchor + extra, "04 page1-reflow");
        },
      },
      "global-style": {
        label: "Global body font size tweak (8.8pt -> 9.2pt+)",
        targetPage: 0,
        formats: ["svg-page", "pdf"],
        makeEdit(base, idx) {
          const sizes = ["9.2pt", "9.3pt", "9.1pt", "9.4pt", "9.0pt", "9.5pt"];
          const sz = sizes[idx % sizes.length];
          return mustReplace(
            base,
            '#set text(font: "Libertinus Serif", size: 8.8pt, fill: slate, lang: "en")',
            `#set text(font: "Libertinus Serif", size: ${sz}, fill: slate, lang: "en")`,
            "04 global-style",
          );
        },
      },
    },
  },
];

const DOC_SOURCES = Object.fromEntries(
  DOC_SPECS.map((d) => [d.id, fs.readFileSync(d.file, "utf8")]),
);

function percentile(sorted, p) {
  if (!sorted.length) return 0;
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

let reqSeq = 0;

async function postCompile(baseUrl, pathPrefix, reqTag, body, timeoutMs = 60000) {
  const reqId = `inc-${Date.now()}-${++reqSeq}`;
  const url = `${baseUrl}${pathPrefix}?reqId=${encodeURIComponent(reqId)}&tag=${encodeURIComponent(reqTag)}`;
  const t0 = performance.now();
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const buf = new Uint8Array(await res.arrayBuffer());
  const wallMs = +(performance.now() - t0).toFixed(2);
  const ok = res.status === 200;
  return {
    reqId,
    tag: reqTag,
    status: res.status,
    cfRay: res.headers.get("cf-ray"),
    wallMs,
    compileMs: Number(res.headers.get("x-compile-ms") ?? -1),
    renderMs: Number(res.headers.get("x-render-ms") ?? -1),
    initMs: Number(res.headers.get("x-init-ms") ?? -1),
    cacheMode: res.headers.get("x-cache-mode"),
    sessionEdits: Number(res.headers.get("x-session-edits") ?? 0),
    pages: Number(res.headers.get("x-pages") ?? -1),
    memBeforeMB: +(Number(res.headers.get("x-wasm-mem-before") ?? 0) / 1048576).toFixed(2),
    memAfterMB: +(Number(res.headers.get("x-wasm-mem-after") ?? 0) / 1048576).toFixed(2),
    outBytes: buf.byteLength,
    sha256: ok ? crypto.createHash("sha256").update(buf).digest("hex") : null,
    errorText: ok ? null : new TextDecoder().decode(buf).slice(0, 300),
  };
}

async function runSuiteAgainstTarget(engineName, baseUrl, { isEdge, passes = 3, srv = null, port = 0 }) {
  const suiteOut = {
    engine: engineName,
    baseUrl,
    docs: {},
    parityChecks: [],
  };

  for (const docSpec of DOC_SPECS) {
    const baseSource = DOC_SOURCES[docSpec.id];
    const sid = `bench-${docSpec.id}-${Date.now()}`;
    const sessionPath = `/session/${sid}/compile`;
    const docOut = {
      expectedPages: docSpec.expectedPages,
      sessionId: sid,
      initial: {},
      scenarios: {},
      peakWorkerdRssMB: 0,
      doRecycles: 0,
      oomFailures: 0,
    };

    // Warm DO isolate WASM + fonts first so `initial` measures cold-cache compile cleanly
    const hRes = await fetch(`${baseUrl}/session/${sid}/health`, { signal: AbortSignal.timeout(30000) });
    const hJson = await hRes.json().catch(() => null);
    docOut.sessionHealth = hJson;
    console.log(
      `\n[${isEdge ? "EDGE" : "LOCAL"}] ${engineName} :: ${docSpec.id} (${docSpec.expectedPages}p) DO health:`,
      hJson ? { fontsLoaded: hJson.fontsLoaded, initMs: hJson.initMs } : hRes.status,
    );

    // Step 0: Initial cold-session compile for all 3 formats (`svg-page`, `svg-pages`, `pdf`)
    // Last one (`svg-page` on page 0) leaves `baseSource` warm in comemo for subsequent edits.
    for (const fmt of ["pdf", "svg-pages", "svg-page"]) {
      const r = await postCompile(baseUrl, sessionPath, `${docSpec.id}.initial.${fmt}`, {
        doc: baseSource,
        assets: ASSETS_B64,
        format: fmt,
        page: fmt === "svg-page" ? 0 : undefined,
        reset: true,
      });
      if (r.status !== 200) {
        throw new Error(`Initial ${engineName} ${docSpec.id} ${fmt} failed: HTTP ${r.status} ${r.errorText}`);
      }
      docOut.initial[fmt] = r;
      if (srv) {
        docOut.peakWorkerdRssMB = Math.max(docOut.peakWorkerdRssMB, +(findWorkerdRssKB(srv.proc.pid, port) / 1024).toFixed(1));
      }
      console.log(
        `  initial     ${fmt.padEnd(9)} mode=${r.cacheMode} pages=${r.pages} ` +
          `compile=${r.compileMs}ms render=${r.renderMs}ms wall=${r.wallMs}ms mem=${r.memAfterMB}MB`,
      );
    }

    // Also capture baseline page SHAs (from warm cache -> stateless cold) to assert edits actually changed the target page
    const basePageShas = {};
    for (const pIdx of new Set([0, docSpec.midPageIndex, docSpec.lastPageIndex])) {
      const rBase = await postCompile(baseUrl, "/compile", `${docSpec.id}.base-sha.p${pIdx}`, {
        doc: baseSource,
        assets: ASSETS_B64,
        format: "svg-page",
        page: pIdx,
      });
      basePageShas[pIdx] = rBase.sha256;
    }

    // Run each of the 5 edit scenarios
    for (const [scenKey, scen] of Object.entries(docSpec.scenarios)) {
      docOut.scenarios[scenKey] = {
        label: scen.label,
        targetPage: scen.targetPage,
        formats: {},
      };

      let editCounter = 0;
      for (const fmt of scen.formats) {
        const runs = [];
        let scenRecycles = 0;
        let scenOoms = 0;
        for (let p = 0; p < passes; p++) {
          // Ensure session starts warm on unmodified baseSource before applying this edit.
          // Always include ASSETS_B64: warm DOs skip unchanged assets in O(1), while a
          // Cloudflare-recycled DO (>128 MB) auto-recovers cleanly and we record the recycle!
          let prepRes = await postCompile(baseUrl, sessionPath, `${docSpec.id}.prep.${scenKey}.${fmt}.p${p}`, {
            doc: baseSource,
            assets: ASSETS_B64,
            format: "svg-page",
            page: scen.targetPage,
          });
          if (prepRes.status !== 200) {
            scenOoms++;
            docOut.oomFailures++;
            console.warn(`  [OOM/ERR] Prep ${engineName} ${docSpec.id} ${scenKey} ${fmt} p${p}: HTTP ${prepRes.status} ${prepRes.errorText?.slice(0, 120)}`);
            await new Promise((res) => setTimeout(res, 500));
            prepRes = await postCompile(baseUrl, sessionPath, `${docSpec.id}.prep-retry.${scenKey}.${fmt}.p${p}`, {
              doc: baseSource,
              assets: ASSETS_B64,
              format: "svg-page",
              page: scen.targetPage,
            });
          } else if (prepRes.cacheMode === "cold-session") {
            scenRecycles++;
            docOut.doRecycles++;
            console.warn(`  [DO RECYCLED] Detected isolate recycle on prep ${engineName} ${docSpec.id} ${scenKey} ${fmt} p${p} (now re-warmed on base)`);
          }

          let usedSource = scen.makeEdit(baseSource, editCounter++);
          let r = await postCompile(baseUrl, sessionPath, `${docSpec.id}.${scenKey}.${fmt}.p${p}`, {
            doc: usedSource,
            assets: ASSETS_B64,
            format: fmt,
            page: fmt === "svg-page" ? scen.targetPage : undefined,
          });
          if (r.status !== 200) {
            scenOoms++;
            docOut.oomFailures++;
            console.warn(`  [OOM/ERR] Edit ${engineName} ${docSpec.id} ${scenKey} ${fmt} p${p}: HTTP ${r.status} ${r.errorText?.slice(0, 120)}`);
            runs.push(r);
            await new Promise((res) => setTimeout(res, 500));
            continue;
          }
          if (r.cacheMode !== "warm-incremental") {
            scenRecycles++;
            docOut.doRecycles++;
            console.warn(`  [DO RECYCLED] Edit ${engineName} ${docSpec.id} ${scenKey} ${fmt} p${p} hit ${r.cacheMode}; re-warming base + retrying fresh edit once`);
            await postCompile(baseUrl, sessionPath, `${docSpec.id}.rewarm.${scenKey}.${fmt}.p${p}`, {
              doc: baseSource,
              assets: ASSETS_B64,
              format: "svg-page",
              page: scen.targetPage,
            });
            usedSource = scen.makeEdit(baseSource, editCounter++);
            r = await postCompile(baseUrl, sessionPath, `${docSpec.id}.${scenKey}.${fmt}.p${p}.retry`, {
              doc: usedSource,
              assets: ASSETS_B64,
              format: fmt,
              page: fmt === "svg-page" ? scen.targetPage : undefined,
            });
            if (r.status !== 200) {
              scenOoms++;
              docOut.oomFailures++;
              runs.push(r);
              continue;
            }
          }

          // Correctness check on pass 0 for SVG outputs: prove warm incremental DO SHA-256 === fresh cold stateless SHA-256!
          if (p === 0 && (fmt === "svg-page" || fmt === "svg-pages") && r.status === 200) {
            const coldCheck = await postCompile(baseUrl, "/compile", `${docSpec.id}.parity.${scenKey}.${fmt}`, {
              doc: usedSource,
              assets: ASSETS_B64,
              format: fmt,
              page: fmt === "svg-page" ? scen.targetPage : undefined,
            });
            const exactWarmVsCold = coldCheck.status === 200 && coldCheck.sha256 === r.sha256;
            const changedFromBase = fmt === "svg-page" ? r.sha256 !== basePageShas[scen.targetPage] : true;
            const check = {
              doc: docSpec.id,
              scenario: scenKey,
              format: fmt,
              targetPage: scen.targetPage,
              warmSha256: r.sha256,
              coldSha256: coldCheck.sha256,
              exactWarmVsCold,
              changedFromBase,
              pagesWarm: r.pages,
              pagesCold: coldCheck.pages,
            };
            suiteOut.parityChecks.push(check);
            if (!exactWarmVsCold || !changedFromBase) {
              throw new Error(`PARITY/CHANGE FAILURE on ${engineName} ${docSpec.id} ${scenKey} ${fmt}: ${JSON.stringify(check)}`);
            }
          }

          runs.push(r);
          if (srv) {
            docOut.peakWorkerdRssMB = Math.max(docOut.peakWorkerdRssMB, +(findWorkerdRssKB(srv.proc.pid, port) / 1024).toFixed(1));
          }
        }

        const okWarm = runs.filter((r) => r.status === 200 && r.cacheMode === "warm-incremental");
        const okAny = runs.filter((r) => r.status === 200);
        const statRuns = okWarm.length > 0 ? okWarm : okAny;
        const entry = {
          compileMs: summarize(statRuns.map((r) => r.compileMs)),
          renderMs: summarize(statRuns.map((r) => r.renderMs)),
          totalInnerMs: summarize(statRuns.map((r) => +(Math.max(0, r.compileMs) + Math.max(0, r.renderMs)).toFixed(2))),
          wallMs: summarize(statRuns.map((r) => r.wallMs)),
          pages: okAny[0]?.pages ?? -1,
          outBytes: okAny[0]?.outBytes ?? 0,
          memAfterMaxMB: okAny.length ? Math.max(...okAny.map((r) => r.memAfterMB)) : 0,
          successes: okAny.length,
          warmSuccesses: okWarm.length,
          doRecycles: scenRecycles,
          oomFailures: scenOoms,
          runs,
        };
        docOut.scenarios[scenKey].formats[fmt] = entry;

        console.log(
          `  ${scenKey.padEnd(18)} ${fmt.padEnd(9)} ok=${okWarm.length}/${runs.length} pages=${entry.pages} ` +
            `compileP50=${entry.compileMs?.p50 ?? -1}ms renderP50=${entry.renderMs?.p50 ?? -1}ms wallP50=${entry.wallMs?.p50 ?? -1}ms ` +
            `mem=${entry.memAfterMaxMB}MB` +
            (scenRecycles ? ` recycles=${scenRecycles}` : "") +
            (scenOoms ? ` OOMs=${scenOoms}` : ""),
        );
      }
    }

    suiteOut.docs[docSpec.id] = docOut;
  }

  return suiteOut;
}

function queryDoLogsForScript(scriptName, startIso, endIso) {
  const startMs = Date.parse(startIso);
  const endMs = Date.parse(endIso);
  const stepMs = 4 * 60 * 1000;
  const all = [];
  for (let t = startMs; t < endMs; t += stepMs) {
    const sIso = new Date(t).toISOString();
    const eIso = new Date(Math.min(endMs, t + stepMs)).toISOString();
    const sql = `SELECT timestamp, scriptName, httpStatus, error, attributes FROM logs.workersLogs WHERE scriptName = '${scriptName}' AND logType = 'cf-worker-event' ORDER BY timestamp ASC LIMIT 1000 FORMAT JSON`;
    const cmd = `npx cf -q sql query ${JSON.stringify(sql)} --scope-account ${ACCOUNT_TAG} --time-since ${sIso} --time-until ${eIso}`;
    try {
      const out = execSync(cmd, {
        encoding: "utf8",
        maxBuffer: 80 * 1024 * 1024,
        stdio: ["ignore", "pipe", "pipe"],
      });
      const idx = out.indexOf("{");
      if (idx < 0) continue;
      const parsed = JSON.parse(out.slice(idx));
      all.push(...(parsed.data || []));
    } catch (err) {
      console.error(`Warning: failed to query logs for ${scriptName} (${sIso}..${eIso}):`, err.message?.slice(0, 300));
    }
  }
  return all;
}

function attachEdgeDoLogs(engineResult, rows) {
  // Index Durable Object invocations by reqId query param!
  const doByReqId = new Map();
  for (const row of rows) {
    const a = row.attributes || {};
    if (a["$workers.executionModel"] !== "durableObject") continue;
    const reqUrl = a["$workers.event.request.url"] || "";
    const m = reqUrl.match(/[?&]reqId=([^&]+)/);
    if (!m) continue;
    const reqId = decodeURIComponent(m[1]);
    doByReqId.set(reqId, {
      cpuMs: Number(a["$workers.cpuTimeMs"]),
      wallMs: Number(a["$workers.wallTimeMs"]),
      outcome: a["$workers.outcome"] || "unknown",
      entrypoint: a["$workers.entrypoint"] || null,
      error: row.error || null,
    });
  }

  let matchedTotal = 0;
  let expectedTotal = 0;

  for (const [docId, docObj] of Object.entries(engineResult.docs)) {
    // Initial cold-session runs
    for (const [fmt, run] of Object.entries(docObj.initial)) {
      expectedTotal++;
      const log = doByReqId.get(run.reqId);
      if (log) {
        matchedTotal++;
        run.edgeCpuMs = log.cpuMs;
        run.edgeWallMs = log.wallMs;
        run.edgeOutcome = log.outcome;
        run.edgeGcGapMs = +(log.wallMs - log.cpuMs).toFixed(2);
      }
    }
    // Scenario runs
    for (const [scenKey, scenObj] of Object.entries(docObj.scenarios)) {
      for (const [fmt, fmtObj] of Object.entries(scenObj.formats)) {
        const cpus = [];
        const walls = [];
        const gaps = [];
        const outcomes = {};
        for (const run of fmtObj.runs) {
          expectedTotal++;
          const log = doByReqId.get(run.reqId);
          if (log) {
            matchedTotal++;
            run.edgeCpuMs = log.cpuMs;
            run.edgeWallMs = log.wallMs;
            run.edgeOutcome = log.outcome;
            run.edgeGcGapMs = +(log.wallMs - log.cpuMs).toFixed(2);
            outcomes[log.outcome] = (outcomes[log.outcome] || 0) + 1;
            if (Number.isFinite(log.cpuMs) && Number.isFinite(log.wallMs)) {
              cpus.push(log.cpuMs);
              walls.push(log.wallMs);
              gaps.push(+(log.wallMs - log.cpuMs).toFixed(2));
            }
          }
        }
        fmtObj.edgeCpuMs = summarize(cpus);
        fmtObj.edgeWallMs = summarize(walls);
        fmtObj.edgeGcGapMs = summarize(gaps);
        fmtObj.edgeOutcomes = outcomes;
      }
    }
  }

  return { matchedTotal, expectedTotal, doRowsFound: doByReqId.size };
}

function verifyCrossEngineParity(envBlock) {
  const rustChecks = envBlock.rust?.parityChecks || [];
  const gcChecks = envBlock["mbt-wasm-gc"]?.parityChecks || [];
  const byKey = (arr) => new Map(arr.map((c) => [`${c.doc}|${c.scenario}|${c.format}`, c]));
  const rMap = byKey(rustChecks);
  const gMap = byKey(gcChecks);
  const report = [];
  let allPass = true;
  for (const [k, rc] of rMap.entries()) {
    const gc = gMap.get(k);
    const crossEngineExact = Boolean(gc && rc.warmSha256 && rc.warmSha256 === gc.warmSha256);
    const ok = Boolean(rc.exactWarmVsCold && gc?.exactWarmVsCold && rc.changedFromBase && gc?.changedFromBase && crossEngineExact);
    if (!ok) allPass = false;
    report.push({
      key: k,
      rustWarmEqCold: rc.exactWarmVsCold,
      mbtGcWarmEqCold: gc?.exactWarmVsCold ?? false,
      rustEqMbtGc: crossEngineExact,
      changedFromBase: Boolean(rc.changedFromBase && gc?.changedFromBase),
      sha256: rc.warmSha256,
      ok,
    });
  }
  return { totalChecks: report.length, allPass, checks: report };
}

const args = new Set(process.argv.slice(2));
const doLocal = args.size === 0 || args.has("--local");
const doEdge = args.size === 0 || args.has("--edge");

let existing = {};
if (fs.existsSync("results/incremental-bench.json")) {
  try {
    existing = JSON.parse(fs.readFileSync("results/incremental-bench.json", "utf8"));
  } catch {}
}

const results = {
  ...existing,
  timestamp: new Date().toISOString(),
};

if (doLocal) {
  console.log("\n========================================");
  console.log("LOCAL WORKERD: INCREMENTAL DO BENCHMARK");
  console.log("========================================");
  results.local = {};
  for (const engine of ENGINES) {
    const srv = await startWrangler(engine.configPath, engine.basePort);
    try {
      results.local[engine.name] = await runSuiteAgainstTarget(engine.name, srv.url, {
        isEdge: false,
        passes: 3,
        srv,
        port: engine.basePort,
      });
    } finally {
      await srv.stop();
    }
  }
  results.localParity = verifyCrossEngineParity(results.local);
  console.log("\nLOCAL SHA-256 PARITY SUMMARY:", {
    totalChecks: results.localParity.totalChecks,
    allPass: results.localParity.allPass,
  });
  fs.writeFileSync("results/incremental-bench.json", JSON.stringify(results, null, 2));
}

if (doEdge) {
  console.log("\n========================================");
  console.log("LIVE CLOUDFLARE EDGE: INCREMENTAL DO BENCHMARK");
  console.log("========================================");
  const edgeStartIso = new Date(Date.now() - 5000).toISOString();
  results.edge = {
    edgeStartIso,
    edgeEndIso: null,
    workers: {},
    logMatchSummary: {},
  };

  for (const engine of ENGINES) {
    results.edge.workers[engine.name] = await runSuiteAgainstTarget(engine.name, engine.url, {
      isEdge: true,
      passes: 3,
    });
  }

  console.log("\nWaiting 15s for Cloudflare logs.workersLogs DO ingestion...");
  await new Promise((r) => setTimeout(r, 15000));
  const edgeEndIso = new Date(Date.now() + 5000).toISOString();
  results.edge.edgeEndIso = edgeEndIso;

  for (const engine of ENGINES) {
    const rows = queryDoLogsForScript(engine.serviceName, edgeStartIso, edgeEndIso);
    const stats = attachEdgeDoLogs(results.edge.workers[engine.name], rows);
    results.edge.logMatchSummary[engine.name] = { rawRows: rows.length, ...stats };
    console.log(`DO logs matched for ${engine.name}:`, results.edge.logMatchSummary[engine.name]);

    for (const [docId, docObj] of Object.entries(results.edge.workers[engine.name].docs)) {
      console.log(`\n  --- EDGE DO CPU SUMMARY: ${engine.name} / ${docId} ---`);
      for (const fmt of ["svg-page", "svg-pages", "pdf"]) {
        const init = docObj.initial[fmt];
        console.log(
          `    initial            ${fmt.padEnd(9)} edgeCpu=${init.edgeCpuMs}ms edgeWall=${init.edgeWallMs}ms clientWall=${init.wallMs}ms`,
        );
      }
      for (const [scenKey, scenObj] of Object.entries(docObj.scenarios)) {
        for (const [fmt, fmtObj] of Object.entries(scenObj.formats)) {
          console.log(
            `    ${scenKey.padEnd(18)} ${fmt.padEnd(9)} edgeCpuP50=${fmtObj.edgeCpuMs?.p50}ms edgeWallP50=${fmtObj.edgeWallMs?.p50}ms gcGapP50=${fmtObj.edgeGcGapMs?.p50}ms clientWallP50=${fmtObj.wallMs?.p50}ms`,
          );
        }
      }
    }
  }

  results.edgeParity = verifyCrossEngineParity(results.edge.workers);
  console.log("\nEDGE SHA-256 PARITY SUMMARY:", {
    totalChecks: results.edgeParity.totalChecks,
    allPass: results.edgeParity.allPass,
  });
  fs.writeFileSync("results/incremental-bench.json", JSON.stringify(results, null, 2));
}

console.log("\nSaved results/incremental-bench.json");

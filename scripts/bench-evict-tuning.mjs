import { execSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";

const ACCOUNT_TAG = process.env.CF_ACCOUNT_ID || process.env.CLOUDFLARE_ACCOUNT_ID || "";
const EVICT_LEVELS = [1, 2];
const PASSES = 3;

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
    url: "https://typst-bench-rust.jeremymorrell.workers.dev",
  },
  {
    name: "mbt-wasm-gc",
    serviceName: "typst-bench-mbt-wasm-gc",
    url: "https://typst-bench-mbt-wasm-gc.jeremymorrell.workers.dev",
  },
];

function mustReplace(src, target, replacement, label) {
  if (!src.includes(target)) {
    throw new Error(`Anchor not found for ${label}: ${target.slice(0, 60)}`);
  }
  return src.replace(target, replacement);
}

// Focused matrix matching Section 8 scenarios verbatim (using the exact same edit anchors).
const DOC_SPECS = [
  {
    id: "01-magazine-essay",
    file: "docs-corpus/01-magazine-essay.typ",
    expectedPages: 11,
    scenarios: {
      "last-page-typo": {
        label: "1-word typo fix on last page (p.11)",
        targetPage: 10,
        formats: ["svg-page"],
        makeEdit(base, idx) {
          const words = [
            "eleven", "twenty", "thirty", "eighty", "ninety",
            "single", "longer", "robust", "modern", "formal",
          ];
          const w = words[idx % words.length];
          return mustReplace(base, "twelve-thousand-word essay", `${w}-thousand-word essay`, "01 last-page-typo");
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
        formats: ["svg-page"],
        makeEdit(base, idx) {
          const sizes = ["10.5pt", "10.6pt", "10.4pt", "10.7pt", "10.3pt", "10.8pt"];
          const sz = sizes[idx % sizes.length];
          return mustReplace(base, "  size: 10pt,\n  fill: ink,", `  size: ${sz},\n  fill: ink,`, "01 global-style");
        },
      },
    },
  },
  {
    id: "03-magpie-anthology",
    file: "docs-corpus/03-magpie-anthology.typ",
    expectedPages: 41,
    scenarios: {
      "last-page-typo": {
        label: "1-word typo fix on last page (p.41)",
        targetPage: 40,
        formats: ["svg-page", "pdf"],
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
        formats: ["svg-page"],
        makeEdit(base, idx) {
          const anchor = "A table of contents cannot know the page number of Chapter Eight until Chapter Eight has moved past the table of contents.";
          const sentence = ` Fixed-point pass ${idx + 1} verifies incremental layout reuse across unchanged chapters.`;
          return mustReplace(base, anchor, anchor + sentence, "03 mid-sentence-edit");
        },
      },
      "page1-reflow": {
        label: "Line-reflowing sentence addition on page 1",
        targetPage: 0,
        formats: ["svg-page"],
        makeEdit(base, idx) {
          const anchor = "Eight Chapters on Typographic Engines, Incremental Compilers, Linear-Memory WebAssembly, and Edge-Native Print Pipelines";
          const extra = ` — Revised Edition ${idx + 1} featuring live Durable Object incremental compilation and per-page streaming SVG output on Cloudflare Workers.`;
          return mustReplace(base, anchor, anchor + extra, "03 page1-reflow");
        },
      },
      "global-style": {
        label: "Global body font size tweak (10pt -> 10.5pt+)",
        targetPage: 0,
        formats: ["svg-page"],
        makeEdit(base, idx) {
          const sizes = ["10.5pt", "10.6pt", "10.4pt", "10.7pt", "10.3pt", "10.8pt"];
          const sz = sizes[idx % sizes.length];
          return mustReplace(base, "  size: 10pt,\n  fill: ink,", `  size: ${sz},\n  fill: ink,`, "03 global-style");
        },
      },
    },
  },
  {
    id: "04-stress-tables-math",
    file: "docs-corpus/04-stress-tables-math.typ",
    expectedPages: 20,
    scenarios: {
      "last-page-typo": {
        label: "1-word edit on last page (p.20)",
        targetPage: 19,
        formats: ["svg-page", "pdf"],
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
        formats: ["svg-page"],
        makeEdit(base, idx) {
          const anchor = "This section packs dense display equations";
          const repl = `This section (pass ${idx + 1}) tests incremental caching across dense display equations`;
          return mustReplace(base, anchor, repl, "04 mid-sentence-edit");
        },
      },
      "page1-reflow": {
        label: "Line-reflowing sentence addition on page 1",
        targetPage: 0,
        formats: ["svg-page"],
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

let reqSeq = 0;

async function postCompile(baseUrl, pathPrefix, meta, body, timeoutMs = 60000) {
  const reqId = `evt-${Date.now()}-${++reqSeq}`;
  const qs = new URLSearchParams({
    reqId,
    evict: String(meta.evictMaxAge),
    doc: meta.docId,
    scen: meta.scenKey,
    phase: meta.phase,
    fmt: meta.fmt,
  });
  const url = `${baseUrl}${pathPrefix}?${qs.toString()}`;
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
    evictMaxAgeRequested: meta.evictMaxAge,
    evictMaxAgeHeader: res.headers.get("x-evict-max-age") !== null ? Number(res.headers.get("x-evict-max-age")) : null,
    docId: meta.docId,
    scenKey: meta.scenKey,
    phase: meta.phase,
    fmt: meta.fmt,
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
    isPdfHeader: ok && meta.fmt === "pdf" ? buf.length >= 5 && new TextDecoder().decode(buf.subarray(0, 5)) === "%PDF-" : null,
    sha256: ok ? crypto.createHash("sha256").update(buf).digest("hex") : null,
    errorText: ok ? null : new TextDecoder().decode(buf).slice(0, 300),
  };
}

async function runEvictLevel(engine, evictMaxAge, basePageShaCache) {
  const out = {
    engine: engine.name,
    evictMaxAge,
    docs: {},
    parityChecks: [],
    syntaxErrorRecovery: null,
    allDoRequests: [],
    totals: {
      doRequestsSent: 0,
      unexpectedSessionResets: 0,
      httpErrors: 0,
    },
  };

  const trackDoReq = (r, isExpectedReset = false) => {
    out.allDoRequests.push(r);
    out.totals.doRequestsSent += 1;
    if (r.status !== 200) {
      out.totals.httpErrors += 1;
    } else {
      if (r.evictMaxAgeHeader !== evictMaxAge) {
        throw new Error(
          `Expected X-Evict-Max-Age=${evictMaxAge} on ${engine.name} ${r.docId} ${r.scenKey}, got ${r.evictMaxAgeHeader}`,
        );
      }
      if (!isExpectedReset && r.sessionEdits === 1) {
        out.totals.unexpectedSessionResets += 1;
      }
    }
  };

  for (const docSpec of DOC_SPECS) {
    const baseSource = DOC_SOURCES[docSpec.id];
    const sid = `tune-e${evictMaxAge}-${docSpec.id}-${Date.now()}`;
    const sessionPath = `/session/${sid}/compile`;
    const docOut = {
      expectedPages: docSpec.expectedPages,
      sessionId: sid,
      evictMaxAge,
      initial: {},
      scenarios: {},
      doRecycles: 0,
      oomFailures: 0,
    };

    // Warm DO isolate WASM + fonts first so `initial` measures cold-cache compile cleanly
    const hRes = await fetch(`${engine.url}/session/${sid}/health`, { signal: AbortSignal.timeout(30000) });
    const hJson = await hRes.json().catch(() => null);
    docOut.sessionHealth = hJson;
    console.log(
      `\n[EDGE evict(${evictMaxAge})] ${engine.name} :: ${docSpec.id} (${docSpec.expectedPages}p) DO health:`,
      hJson ? { fontsLoaded: hJson.fontsLoaded, initMs: hJson.initMs, defaultEvict: hJson.defaultSessionEvictMaxAge } : hRes.status,
    );

    // Step 0: Initial cold-session compiles (`pdf` then `svg-page` on p.0 so baseSource stays warm)
    for (const fmt of ["pdf", "svg-page"]) {
      const r = await postCompile(
        engine.url,
        sessionPath,
        { evictMaxAge, docId: docSpec.id, scenKey: "initial", phase: "initial", fmt },
        {
          doc: baseSource,
          assets: ASSETS_B64,
          format: fmt,
          page: fmt === "svg-page" ? 0 : undefined,
          reset: true,
          evictMaxAge,
        },
      );
      trackDoReq(r, true);
      if (r.status !== 200) {
        throw new Error(`Initial ${engine.name} evict(${evictMaxAge}) ${docSpec.id} ${fmt} failed: HTTP ${r.status} ${r.errorText}`);
      }
      docOut.initial[fmt] = r;
      console.log(
        `  initial            ${fmt.padEnd(9)} mode=${r.cacheMode} evict=${r.evictMaxAgeHeader} edits=${r.sessionEdits} ` +
          `pages=${r.pages} wall=${r.wallMs}ms mem=${r.memAfterMB}MB`,
      );
    }

    // Capture stateless baseline page SHAs once per (engine, doc, page) to assert edits changed target page
    const targetPages = [...new Set(Object.values(docSpec.scenarios).map((s) => s.targetPage))];
    for (const pIdx of targetPages) {
      const key = `${engine.name}|${docSpec.id}|${pIdx}`;
      if (!basePageShaCache.has(key)) {
        const rBase = await postCompile(
          engine.url,
          "/compile",
          { evictMaxAge: 0, docId: docSpec.id, scenKey: "base-sha", phase: "stateless", fmt: "svg-page" },
          {
            doc: baseSource,
            assets: ASSETS_B64,
            format: "svg-page",
            page: pIdx,
          },
        );
        if (rBase.status !== 200) {
          throw new Error(`Base SHA failed for ${key}: HTTP ${rBase.status}`);
        }
        basePageShaCache.set(key, rBase.sha256);
      }
    }

    // Run each scenario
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
        let checkedParity = false;

        for (let p = 0; p < PASSES; p++) {
          // Prep DO back onto unmodified baseSource
          let prepRes = await postCompile(
            engine.url,
            sessionPath,
            { evictMaxAge, docId: docSpec.id, scenKey, phase: `prep-p${p}`, fmt: "svg-page" },
            {
              doc: baseSource,
              assets: ASSETS_B64,
              format: "svg-page",
              page: scen.targetPage,
              evictMaxAge,
            },
          );
          trackDoReq(prepRes, false);

          if (prepRes.status !== 200) {
            scenOoms++;
            docOut.oomFailures++;
            console.warn(
              `  [OOM/ERR] Prep ${engine.name} evict(${evictMaxAge}) ${docSpec.id} ${scenKey} ${fmt} p${p}: HTTP ${prepRes.status}`,
            );
            await new Promise((res) => setTimeout(res, 500));
            prepRes = await postCompile(
              engine.url,
              sessionPath,
              { evictMaxAge, docId: docSpec.id, scenKey, phase: `prep-retry-p${p}`, fmt: "svg-page" },
              {
                doc: baseSource,
                assets: ASSETS_B64,
                format: "svg-page",
                page: scen.targetPage,
                evictMaxAge,
              },
            );
            trackDoReq(prepRes, false);
          } else if (prepRes.sessionEdits === 1 || prepRes.cacheMode === "cold-session") {
            scenRecycles++;
            docOut.doRecycles++;
            console.warn(
              `  [DO RECYCLED] Prep ${engine.name} evict(${evictMaxAge}) ${docSpec.id} ${scenKey} ${fmt} p${p} (X-Session-Edits=${prepRes.sessionEdits})`,
            );
          }

          let usedSource = scen.makeEdit(baseSource, editCounter++);
          let r = await postCompile(
            engine.url,
            sessionPath,
            { evictMaxAge, docId: docSpec.id, scenKey, phase: `edit-p${p}`, fmt },
            {
              doc: usedSource,
              assets: ASSETS_B64,
              format: fmt,
              page: fmt === "svg-page" ? scen.targetPage : undefined,
              evictMaxAge,
            },
          );
          trackDoReq(r, false);

          if (r.status !== 200) {
            scenOoms++;
            docOut.oomFailures++;
            console.warn(
              `  [OOM/ERR] Edit ${engine.name} evict(${evictMaxAge}) ${docSpec.id} ${scenKey} ${fmt} p${p}: HTTP ${r.status}`,
            );
            runs.push(r);
            await new Promise((res) => setTimeout(res, 500));
            continue;
          }

          if (r.sessionEdits === 1 || r.cacheMode !== "warm-incremental") {
            scenRecycles++;
            docOut.doRecycles++;
            console.warn(
              `  [DO RECYCLED] Edit ${engine.name} evict(${evictMaxAge}) ${docSpec.id} ${scenKey} ${fmt} p${p} hit ${r.cacheMode} (edits=${r.sessionEdits}); re-warming + retrying once`,
            );
            const rw = await postCompile(
              engine.url,
              sessionPath,
              { evictMaxAge, docId: docSpec.id, scenKey, phase: `rewarm-p${p}`, fmt: "svg-page" },
              {
                doc: baseSource,
                assets: ASSETS_B64,
                format: "svg-page",
                page: scen.targetPage,
                evictMaxAge,
              },
            );
            trackDoReq(rw, false);
            usedSource = scen.makeEdit(baseSource, editCounter++);
            r = await postCompile(
              engine.url,
              sessionPath,
              { evictMaxAge, docId: docSpec.id, scenKey, phase: `edit-retry-p${p}`, fmt },
              {
                doc: usedSource,
                assets: ASSETS_B64,
                format: fmt,
                page: fmt === "svg-page" ? scen.targetPage : undefined,
                evictMaxAge,
              },
            );
            trackDoReq(r, false);
            if (r.status !== 200) {
              scenOoms++;
              docOut.oomFailures++;
              runs.push(r);
              await new Promise((res) => setTimeout(res, 500));
              continue;
            }
          }

          // SHA-256 parity check on first successful SVG pass against fresh stateless cold compile
          if (!checkedParity && fmt === "svg-page" && r.status === 200) {
            checkedParity = true;
            const coldCheck = await postCompile(
              engine.url,
              "/compile",
              { evictMaxAge: 0, docId: docSpec.id, scenKey, phase: "parity-cold", fmt },
              {
                doc: usedSource,
                assets: ASSETS_B64,
                format: fmt,
                page: scen.targetPage,
              },
            );
            const baseSha = basePageShaCache.get(`${engine.name}|${docSpec.id}|${scen.targetPage}`);
            const exactWarmVsCold = coldCheck.status === 200 && coldCheck.sha256 === r.sha256;
            const changedFromBase = r.sha256 !== baseSha;
            const check = {
              engine: engine.name,
              evictMaxAge,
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
            out.parityChecks.push(check);
            if (!exactWarmVsCold || !changedFromBase) {
              throw new Error(
                `PARITY/CHANGE FAILURE on ${engine.name} evict(${evictMaxAge}) ${docSpec.id} ${scenKey}: ${JSON.stringify(check)}`,
              );
            }
          }

          runs.push(r);
        }

        const okWarm = runs.filter((r) => r.status === 200 && r.cacheMode === "warm-incremental");
        const okAny = runs.filter((r) => r.status === 200);
        const statRuns = okWarm.length > 0 ? okWarm : okAny;
        const entry = {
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
            `clientWallP50=${entry.wallMs?.p50 ?? -1}ms mem=${entry.memAfterMaxMB}MB` +
            (scenRecycles ? ` recycles=${scenRecycles}` : "") +
            (scenOoms ? ` OOMs=${scenOoms}` : ""),
        );
      }
    }

    out.docs[docSpec.id] = docOut;
  }

  // Dedicated micro-probe in an isolated DO session: mid-typing syntax error recovery (`03-magpie-anthology`)
  {
    const doc03 = DOC_SOURCES["03-magpie-anthology"];
    const errSid = `tune-syntax-e${evictMaxAge}-${Date.now()}`;
    const sp = `/session/${errSid}/compile`;
    await fetch(`${engine.url}/session/${errSid}/health`, { signal: AbortSignal.timeout(30000) });
    const r0 = await postCompile(
      engine.url,
      sp,
      { evictMaxAge, docId: "03-magpie-anthology", scenKey: "syntax-err-probe", phase: "cold", fmt: "svg-page" },
      { doc: doc03, assets: ASSETS_B64, format: "svg-page", page: 40, reset: true, evictMaxAge },
    );
    const rErr = await postCompile(
      engine.url,
      sp,
      { evictMaxAge, docId: "03-magpie-anthology", scenKey: "syntax-err-probe", phase: "err", fmt: "svg-page" },
      { doc: doc03 + "\n#text(", assets: ASSETS_B64, format: "svg-page", page: 40, evictMaxAge },
    );
    const rRec = await postCompile(
      engine.url,
      sp,
      { evictMaxAge, docId: "03-magpie-anthology", scenKey: "syntax-err-probe", phase: "recover", fmt: "svg-page" },
      {
        doc: mustReplace(doc03, "realistic stress ceiling", "resilient stress ceiling", "syntax-recover"),
        assets: ASSETS_B64,
        format: "svg-page",
        page: 40,
        evictMaxAge,
      },
    );
    out.syntaxErrorRecovery = { sessionId: errSid, cold: r0, err: rErr, recover: rRec };
    console.log(
      `  [syntax-err probe] evict(${evictMaxAge}) ${engine.name}: cold=${r0.wallMs}ms -> err(HTTP ${rErr.status}) -> recover=${rRec.wallMs}ms`,
    );
  }

  return out;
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

function attachLogsToEvictRun(evictRun, doByReqId) {
  let matchedTimed = 0;
  let expectedTimed = 0;
  let matchedAllDo = 0;
  const outcomesByDoc = {};
  const allOutcomes = {};

  const attachOne = (r) => {
    const log = doByReqId.get(r.reqId);
    if (!log) return null;
    r.edgeCpuMs = log.cpuMs;
    r.edgeWallMs = log.wallMs;
    r.edgeOutcome = log.outcome;
    r.edgeGcGapMs = +(log.wallMs - log.cpuMs).toFixed(2);
    return log;
  };

  for (const r of evictRun.allDoRequests) {
    const log = attachOne(r);
    if (log) {
      matchedAllDo++;
      allOutcomes[log.outcome] = (allOutcomes[log.outcome] || 0) + 1;
      if (!outcomesByDoc[r.docId]) outcomesByDoc[r.docId] = {};
      outcomesByDoc[r.docId][log.outcome] = (outcomesByDoc[r.docId][log.outcome] || 0) + 1;
    }
  }

  for (const [docId, docObj] of Object.entries(evictRun.docs)) {
    docObj.edgeAllOutcomes = outcomesByDoc[docId] || {};
    docObj.edgeExceededMemoryCount = docObj.edgeAllOutcomes.exceededMemory || 0;
    docObj.unexpectedSessionResets = evictRun.allDoRequests.filter(
      (r) => r.docId === docId && r.phase !== "initial" && r.status === 200 && r.sessionEdits === 1,
    ).length;

    for (const run of Object.values(docObj.initial)) {
      expectedTimed++;
      if (run.edgeOutcome !== undefined) matchedTimed++;
    }
    for (const scenObj of Object.values(docObj.scenarios)) {
      for (const fmtObj of Object.values(scenObj.formats)) {
        const okCpus = [];
        const okWalls = [];
        const okGaps = [];
        const allCpus = [];
        const outcomes = {};
        for (const run of fmtObj.runs) {
          expectedTimed++;
          if (run.edgeOutcome !== undefined) {
            matchedTimed++;
            outcomes[run.edgeOutcome] = (outcomes[run.edgeOutcome] || 0) + 1;
            if (Number.isFinite(run.edgeCpuMs)) allCpus.push(run.edgeCpuMs);
            if (run.status === 200 && run.edgeOutcome === "ok" && Number.isFinite(run.edgeCpuMs) && Number.isFinite(run.edgeWallMs)) {
              okCpus.push(run.edgeCpuMs);
              okWalls.push(run.edgeWallMs);
              okGaps.push(run.edgeGcGapMs);
            }
          }
        }
        fmtObj.edgeCpuMs = summarize(okCpus);
        fmtObj.edgeWallMs = summarize(okWalls);
        fmtObj.edgeGcGapMs = summarize(okGaps);
        fmtObj.edgeCpuMsAll = summarize(allCpus);
        fmtObj.edgeOutcomes = outcomes;
      }
    }
  }

  if (evictRun.syntaxErrorRecovery) {
    attachOne(evictRun.syntaxErrorRecovery.cold);
    attachOne(evictRun.syntaxErrorRecovery.err);
    attachOne(evictRun.syntaxErrorRecovery.recover);
  }

  evictRun.totals.allDoOutcomes = allOutcomes;
  evictRun.totals.exceededMemoryCount = allOutcomes.exceededMemory || 0;

  return {
    matchedTimed,
    expectedTimed,
    matchedAllDo,
    expectedAllDo: evictRun.allDoRequests.length,
    allOutcomes,
  };
}

function verifyParity(workersBlock) {
  const checks = [];
  let allPass = true;
  const index = new Map();
  for (const engineName of ["rust", "mbt-wasm-gc"]) {
    for (const age of EVICT_LEVELS) {
      for (const c of workersBlock[engineName][`evict_${age}`].parityChecks) {
        const k = `${c.doc}|${c.scenario}|${c.format}`;
        if (!index.has(k)) index.set(k, {});
        index.get(k)[`${engineName}:e${age}`] = c;
      }
    }
  }
  for (const [k, group] of index.entries()) {
    const entries = Object.values(group);
    const shas = new Set(entries.map((e) => e.warmSha256));
    const allWarmEqCold = entries.every((e) => e.exactWarmVsCold);
    const allChanged = entries.every((e) => e.changedFromBase);
    const allMatchAcrossEnginesAndEvict = entries.length === 4 && shas.size === 1;
    const ok = allWarmEqCold && allChanged && allMatchAcrossEnginesAndEvict;
    if (!ok) allPass = false;
    checks.push({
      key: k,
      count: entries.length,
      allWarmEqCold,
      allChanged,
      allMatchAcrossEnginesAndEvict,
      sha256: entries[0]?.warmSha256 ?? null,
      ok,
    });
  }
  return { totalScenarioChecks: checks.length, totalIndividualChecks: checks.length * 4, allPass, checks };
}

console.log("==========================================================");
console.log("LIVE CLOUDFLARE EDGE: DO EVICT TUNING (evict(1) vs evict(2))");
console.log("==========================================================");

const edgeStartIso = new Date(Date.now() - 5000).toISOString();
const basePageShaCache = new Map();

const results = {
  timestamp: new Date().toISOString(),
  evictLevels: EVICT_LEVELS,
  passes: PASSES,
  edgeStartIso,
  edgeEndIso: null,
  workers: {
    rust: {},
    "mbt-wasm-gc": {},
  },
  logMatchSummary: {},
  parity: null,
};

for (const engine of ENGINES) {
  for (const age of EVICT_LEVELS) {
    results.workers[engine.name][`evict_${age}`] = await runEvictLevel(engine, age, basePageShaCache);
  }
}

console.log("\nWaiting 20s for Cloudflare logs.workersLogs DO ingestion...");
await new Promise((r) => setTimeout(r, 20000));

for (const engine of ENGINES) {
  let edgeEndIso = new Date(Date.now() + 5000).toISOString();
  let rows = queryDoLogsForScript(engine.serviceName, edgeStartIso, edgeEndIso);
  const buildMap = (logRows) => {
    const m = new Map();
    for (const row of logRows) {
      const a = row.attributes || {};
      if (a["$workers.executionModel"] !== "durableObject") continue;
      const reqUrl = a["$workers.event.request.url"] || "";
      const match = reqUrl.match(/[?&]reqId=([^&]+)/);
      if (!match) continue;
      m.set(decodeURIComponent(match[1]), {
        cpuMs: Number(a["$workers.cpuTimeMs"]),
        wallMs: Number(a["$workers.wallTimeMs"]),
        outcome: a["$workers.outcome"] || "unknown",
        entrypoint: a["$workers.entrypoint"] || null,
        error: row.error || null,
      });
    }
    return m;
  };

  let doByReqId = buildMap(rows);
  const expectedDo = EVICT_LEVELS.reduce(
    (acc, age) => acc + results.workers[engine.name][`evict_${age}`].allDoRequests.length,
    0,
  );
  if (doByReqId.size < expectedDo) {
    console.log(
      `Only found ${doByReqId.size}/${expectedDo} DO logs for ${engine.name}; waiting 15s and re-querying...`,
    );
    await new Promise((r) => setTimeout(r, 15000));
    edgeEndIso = new Date(Date.now() + 5000).toISOString();
    rows = queryDoLogsForScript(engine.serviceName, edgeStartIso, edgeEndIso);
    doByReqId = buildMap(rows);
  }
  results.edgeEndIso = edgeEndIso;

  results.logMatchSummary[engine.name] = { rawRows: rows.length, doRowsFound: doByReqId.size };
  for (const age of EVICT_LEVELS) {
    const key = `evict_${age}`;
    results.logMatchSummary[engine.name][key] = attachLogsToEvictRun(
      results.workers[engine.name][key],
      doByReqId,
    );
  }
  console.log(`\nDO logs matched for ${engine.name}:`, JSON.stringify(results.logMatchSummary[engine.name], null, 2));
}

results.parity = verifyParity(results.workers);
console.log("\nSHA-256 PARITY SUMMARY:", {
  totalScenarioChecks: results.parity.totalScenarioChecks,
  totalIndividualChecks: results.parity.totalIndividualChecks,
  allPass: results.parity.allPass,
});

// Strip verbose allDoRequests array after stats are attached? No, keep compact summary fields so everything is auditable.
fs.writeFileSync("results/evict-tuning.json", JSON.stringify(results, null, 2));
console.log("\nSaved results/evict-tuning.json");

// Print side-by-side comparison vs Phase 3 evict(10) baseline
let phase3 = null;
try {
  phase3 = JSON.parse(fs.readFileSync("results/incremental-bench.json", "utf8"));
} catch {}

for (const engine of ENGINES) {
  console.log(`\n================ ${engine.name.toUpperCase()} COMPARISON (CPU / Wall p50 ms | recycles / OOMs) ================`);
  const e1 = results.workers[engine.name].evict_1;
  const e2 = results.workers[engine.name].evict_2;
  const e10 = phase3?.edge?.workers?.[engine.name];

  for (const docSpec of DOC_SPECS) {
    console.log(`\n  ${docSpec.id} (${docSpec.expectedPages}p)`);
    console.log(
      `    Totals: evict(1) recycles=${e1.docs[docSpec.id].doRecycles} OOMs=${e1.docs[docSpec.id].edgeExceededMemoryCount} | ` +
        `evict(2) recycles=${e2.docs[docSpec.id].doRecycles} OOMs=${e2.docs[docSpec.id].edgeExceededMemoryCount} | ` +
        `evict(10) recycles=${e10?.docs?.[docSpec.id]?.doRecycles ?? "?"} OOMs=${e10?.docs?.[docSpec.id]?.oomFailures ?? "?"}`,
    );
    for (const [scenKey, scen] of Object.entries(docSpec.scenarios)) {
      for (const fmt of scen.formats) {
        const f1 = e1.docs[docSpec.id].scenarios[scenKey].formats[fmt];
        const f2 = e2.docs[docSpec.id].scenarios[scenKey].formats[fmt];
        const f10 = e10?.docs?.[docSpec.id]?.scenarios?.[scenKey]?.formats?.[fmt];
        const fmtCell = (f) => {
          if (!f) return "n/a";
          const cpu = f.edgeCpuMs?.p50 ?? "ERR";
          const wall = f.edgeWallMs?.p50 ?? "ERR";
          return `${cpu}/${wall}ms (r=${f.doRecycles},oom=${f.oomFailures},ok=${f.warmSuccesses}/${f.runs.length})`;
        };
        console.log(
          `    ${scenKey.padEnd(18)} ${fmt.padEnd(8)} | e1: ${fmtCell(f1).padEnd(36)} | e2: ${fmtCell(f2).padEnd(36)} | e10: ${fmtCell(f10)}`,
        );
      }
    }
  }
  console.log(
    `\n  Syntax-error recovery (03-magpie-anthology): ` +
      `evict(1) cold=${e1.syntaxErrorRecovery.cold.edgeCpuMs}ms -> recover=${e1.syntaxErrorRecovery.recover.edgeCpuMs}ms CPU | ` +
      `evict(2) cold=${e2.syntaxErrorRecovery.cold.edgeCpuMs}ms -> recover=${e2.syntaxErrorRecovery.recover.edgeCpuMs}ms CPU`,
  );
}

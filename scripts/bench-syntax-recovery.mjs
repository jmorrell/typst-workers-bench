import { execSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";

const IS_LOCAL = process.argv.includes("--local");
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
    edgeUrl: "https://typst-bench-rust.jeremymorrell.workers.dev",
    localPort: 8981,
  },
  {
    name: "mbt-wasm-gc",
    serviceName: "typst-bench-mbt-wasm-gc",
    configPath: "worker-mbt-wasm-gc/wrangler.jsonc",
    edgeUrl: "https://typst-bench-mbt-wasm-gc.jeremymorrell.workers.dev",
    localPort: 8982,
  },
];

function mustReplace(src, target, replacement, label) {
  if (!src.includes(target)) {
    throw new Error(`Anchor not found for ${label}: ${target.slice(0, 60)}`);
  }
  return src.replace(target, replacement);
}

const DOC_SPECS = [
  {
    id: "03-magpie-anthology",
    file: "docs-corpus/03-magpie-anthology.typ",
    expectedPages: 41,
    targetPage: 40, // p.41
    anchor: "realistic stress ceiling",
    makeValidEdit(base, word) {
      return mustReplace(base, "realistic stress ceiling", `${word} stress ceiling`, "03 valid edit");
    },
    midAnchor:
      "A table of contents cannot know the page number of Chapter Eight until Chapter Eight has moved past the table of contents.",
  },
  {
    id: "01-magazine-essay",
    file: "docs-corpus/01-magazine-essay.typ",
    expectedPages: 11,
    targetPage: 10, // p.11
    anchor: "twelve-thousand-word essay",
    makeValidEdit(base, word) {
      return mustReplace(base, "twelve-thousand-word essay", `${word}-thousand-word essay`, "01 valid edit");
    },
    midAnchor:
      "olumnar editorial layouts introduce subtle feedback loops that single-pass renderers routinely botch.",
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
  const valid = (nums || []).filter((n) => Number.isFinite(n));
  if (!valid.length) return null;
  const sorted = [...valid].sort((a, b) => a - b);
  const sum = sorted.reduce((a, b) => a + b, 0);
  return {
    n: sorted.length,
    min: +sorted[0].toFixed(2),
    p50: +percentile(sorted, 50).toFixed(2),
    mean: +(sum / sorted.length).toFixed(2),
    p95: +percentile(sorted, 95).toFixed(2),
    max: +sorted[sorted.length - 1].toFixed(2),
    samples: valid.map((x) => +x.toFixed(2)),
  };
}

function killProcessTree(rootPid) {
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
}

async function startLocalWrangler(engine) {
  const port = engine.localPort;
  const proc = spawn(
    "npx",
    ["wrangler", "dev", "--config", engine.configPath, "--port", String(port), "--local"],
    {
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, WRANGLER_HIDE_BANNER: "true", CI: "true" },
    },
  );
  let stderrBuf = "";
  proc.stderr.on("data", (d) => {
    stderrBuf += d.toString();
  });
  const baseUrl = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`${baseUrl}/health`, { signal: AbortSignal.timeout(3000) });
      if (r.ok) {
        return { baseUrl, stop: () => killProcessTree(proc.pid) };
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 300));
  }
  killProcessTree(proc.pid);
  throw new Error(`wrangler dev failed to start for ${engine.name}:\n${stderrBuf.slice(-1000)}`);
}

let reqSeq = 0;

async function postCompile(baseUrl, pathPrefix, meta, body, timeoutMs = 60000) {
  const reqId = `syn-${Date.now()}-${++reqSeq}`;
  const qs = new URLSearchParams({
    reqId,
    doc: meta.docId,
    seq: meta.seq,
    step: meta.step,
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
    path: pathPrefix,
    isDo: pathPrefix.startsWith("/session/"),
    docId: meta.docId,
    seq: meta.seq,
    step: meta.step,
    status: res.status,
    cfRay: res.headers.get("cf-ray"),
    clientWallMs: wallMs,
    compileMs: Number(res.headers.get("x-compile-ms") ?? -1),
    renderMs: Number(res.headers.get("x-render-ms") ?? -1),
    initMs: Number(res.headers.get("x-init-ms") ?? -1),
    evictMaxAge:
      res.headers.get("x-evict-max-age") !== null ? Number(res.headers.get("x-evict-max-age")) : null,
    cacheMode: res.headers.get("x-cache-mode"),
    sessionEdits: Number(res.headers.get("x-session-edits") ?? 0),
    pages: Number(res.headers.get("x-pages") ?? -1),
    pageIndex:
      res.headers.get("x-page-index") !== null ? Number(res.headers.get("x-page-index")) : null,
    memBeforeMB: +(Number(res.headers.get("x-wasm-mem-before") ?? 0) / 1048576).toFixed(2),
    memAfterMB: +(Number(res.headers.get("x-wasm-mem-after") ?? 0) / 1048576).toFixed(2),
    outBytes: buf.byteLength,
    sha256: ok ? crypto.createHash("sha256").update(buf).digest("hex") : null,
    errorText: ok ? null : new TextDecoder().decode(buf).slice(0, 300),
  };
}

function assert(cond, msg) {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

async function runDocForEngine(engine, baseUrl, docSpec) {
  const base = DOC_SOURCES[docSpec.id];
  const sid = `synrec-${docSpec.id}-${Date.now()}`;
  const sessionPath = `/session/${sid}/compile`;
  const allRequests = [];
  const parityChecks = [];

  const track = (r) => {
    allRequests.push(r);
    return r;
  };

  // Warm DO isolate WASM + fonts first so `cold` measures cold-cache compile cleanly.
  const hRes = await fetch(`${baseUrl}/session/${sid}/health`, { signal: AbortSignal.timeout(30000) });
  assert(hRes.ok, `DO health failed on ${engine.name} ${docSpec.id}: HTTP ${hRes.status}`);
  const sessionHealth = await hRes.json();
  assert(
    sessionHealth.defaultSessionEvictMaxAge === 1,
    `Expected defaultSessionEvictMaxAge=1, got ${sessionHealth.defaultSessionEvictMaxAge}`,
  );

  const fmtTime = (r) =>
    IS_LOCAL
      ? `compile=${r.compileMs}ms render=${r.renderMs}ms wall=${r.clientWallMs}ms`
      : `clientWall=${r.clientWallMs}ms`;

  console.log(
    `\n[${IS_LOCAL ? "LOCAL" : "EDGE"}] ${engine.name} :: ${docSpec.id} (${docSpec.expectedPages}p, svg-page p.${docSpec.targetPage + 1})`,
  );

  // =========================================================================
  // Sequence 1: Single mid-typing syntax error recovery under evict(1)
  //   base (cold) -> e1 (valid warm) -> [err -> recover] x 3 passes
  // =========================================================================
  const s1Base = track(
    await postCompile(
      baseUrl,
      sessionPath,
      { docId: docSpec.id, seq: "single-error", step: "cold-base" },
      {
        doc: base,
        assets: ASSETS_B64,
        format: "svg-page",
        page: docSpec.targetPage,
        reset: true,
        evictMaxAge: 1,
      },
    ),
  );
  assert(s1Base.status === 200, `s1Base HTTP ${s1Base.status}: ${s1Base.errorText}`);
  assert(s1Base.cacheMode === "cold-session", `s1Base cacheMode=${s1Base.cacheMode}`);
  assert(s1Base.evictMaxAge === 1, `s1Base evict=${s1Base.evictMaxAge}`);
  assert(s1Base.pages === docSpec.expectedPages, `s1Base pages=${s1Base.pages}`);
  console.log(`  1. cold base       HTTP ${s1Base.status} mode=${s1Base.cacheMode} edits=${s1Base.sessionEdits} ${fmtTime(s1Base)} mem=${s1Base.memAfterMB}MB`);

  const e1Src = docSpec.makeValidEdit(base, "baseline");
  const s1Warm = track(
    await postCompile(
      baseUrl,
      sessionPath,
      { docId: docSpec.id, seq: "single-error", step: "warm-e1" },
      {
        doc: e1Src,
        assets: ASSETS_B64,
        format: "svg-page",
        page: docSpec.targetPage,
        evictMaxAge: 1,
      },
    ),
  );
  assert(s1Warm.status === 200, `s1Warm HTTP ${s1Warm.status}: ${s1Warm.errorText}`);
  assert(s1Warm.cacheMode === "warm-incremental", `s1Warm cacheMode=${s1Warm.cacheMode}`);
  assert(s1Warm.sessionEdits === 2, `s1Warm edits=${s1Warm.sessionEdits}`);
  assert(s1Warm.sha256 !== s1Base.sha256, `s1Warm SHA did not change from base`);
  console.log(`  2. warm e1         HTTP ${s1Warm.status} mode=${s1Warm.cacheMode} edits=${s1Warm.sessionEdits} ${fmtTime(s1Warm)} mem=${s1Warm.memAfterMB}MB`);

  const singleErrPasses = [];
  const recWords = ["resilient", "recovered", "validated"];
  let prevValidSrc = e1Src;
  let prevValidSha = s1Warm.sha256;
  let expectedEdits = 2;

  for (let i = 0; i < recWords.length; i++) {
    const errSrc = `${prevValidSrc}\n#text(`;
    const rErr = track(
      await postCompile(
        baseUrl,
        sessionPath,
        { docId: docSpec.id, seq: "single-error", step: `err-p${i}` },
        {
          doc: errSrc,
          assets: ASSETS_B64,
          format: "svg-page",
          page: docSpec.targetPage,
          evictMaxAge: 1,
        },
      ),
    );
    assert(rErr.status === 422, `single-error err-p${i} expected 422, got ${rErr.status}`);
    assert(rErr.sessionEdits === expectedEdits, `err-p${i} changed sessionEdits to ${rErr.sessionEdits}`);
    assert(rErr.evictMaxAge === 1, `err-p${i} evict=${rErr.evictMaxAge}`);

    const recSrc = docSpec.makeValidEdit(base, recWords[i]);
    const rRec = track(
      await postCompile(
        baseUrl,
        sessionPath,
        { docId: docSpec.id, seq: "single-error", step: `recover-p${i}` },
        {
          doc: recSrc,
          assets: ASSETS_B64,
          format: "svg-page",
          page: docSpec.targetPage,
          evictMaxAge: 1,
        },
      ),
    );
    expectedEdits += 1;
    assert(rRec.status === 200, `single-error recover-p${i} HTTP ${rRec.status}: ${rRec.errorText}`);
    assert(rRec.cacheMode === "warm-incremental", `recover-p${i} cacheMode=${rRec.cacheMode}`);
    assert(rRec.sessionEdits === expectedEdits, `recover-p${i} edits=${rRec.sessionEdits} expected=${expectedEdits}`);
    assert(rRec.sha256 !== prevValidSha && rRec.sha256 !== s1Base.sha256, `recover-p${i} SHA unchanged`);

    let coldParity = null;
    if (i === 0) {
      const rCold = track(
        await postCompile(
          baseUrl,
          "/compile",
          { docId: docSpec.id, seq: "single-error", step: "parity-cold-e2" },
          {
            doc: recSrc,
            assets: ASSETS_B64,
            format: "svg-page",
            page: docSpec.targetPage,
          },
        ),
      );
      assert(rCold.status === 200, `parity-cold-e2 HTTP ${rCold.status}`);
      assert(
        rCold.sha256 === rRec.sha256,
        `SHA PARITY MISMATCH on ${engine.name} ${docSpec.id} single-error: warm=${rRec.sha256} cold=${rCold.sha256}`,
      );
      coldParity = {
        seq: "single-error",
        word: recWords[i],
        warmSha256: rRec.sha256,
        coldSha256: rCold.sha256,
        exactMatch: rCold.sha256 === rRec.sha256,
        changedFromBase: rRec.sha256 !== s1Base.sha256,
        changedFromE1: rRec.sha256 !== s1Warm.sha256,
      };
      parityChecks.push(coldParity);
    }

    singleErrPasses.push({ err: rErr, recover: rRec, coldParity });
    console.log(
      `  3.${i + 1} err(422) -> rec HTTP ${rRec.status} mode=${rRec.cacheMode} edits=${rRec.sessionEdits} ${fmtTime(rRec)} mem=${rRec.memAfterMB}MB` +
        (coldParity ? ` shaParity=OK` : ""),
    );
    prevValidSrc = recSrc;
    prevValidSha = rRec.sha256;
  }

  // =========================================================================
  // Sequence 2: 3 consecutive syntax errors (`err1 -> err2 -> err3 -> e2`)
  //   Same DO (reset: true) so host speed matches Sequence 1.
  // =========================================================================
  const s2Base = track(
    await postCompile(
      baseUrl,
      sessionPath,
      { docId: docSpec.id, seq: "triple-error", step: "cold-base" },
      {
        doc: base,
        assets: ASSETS_B64,
        format: "svg-page",
        page: docSpec.targetPage,
        reset: true,
        evictMaxAge: 1,
      },
    ),
  );
  assert(s2Base.status === 200 && s2Base.cacheMode === "cold-session", `s2Base failed`);

  const s2E1Src = docSpec.makeValidEdit(base, "steadfast");
  const s2Warm = track(
    await postCompile(
      baseUrl,
      sessionPath,
      { docId: docSpec.id, seq: "triple-error", step: "warm-e1" },
      {
        doc: s2E1Src,
        assets: ASSETS_B64,
        format: "svg-page",
        page: docSpec.targetPage,
        evictMaxAge: 1,
      },
    ),
  );
  assert(s2Warm.status === 200 && s2Warm.cacheMode === "warm-incremental", `s2Warm failed`);

  const tripleErrPayloads = [
    `${s2E1Src}\n#text(`,
    `${s2E1Src}\n#text(fill: red`,
    `${s2E1Src}\n#text(fill: red, "unclosed`,
  ];
  const tripleErrResults = [];
  for (let i = 0; i < tripleErrPayloads.length; i++) {
    const rErr = track(
      await postCompile(
        baseUrl,
        sessionPath,
        { docId: docSpec.id, seq: "triple-error", step: `err${i + 1}` },
        {
          doc: tripleErrPayloads[i],
          assets: ASSETS_B64,
          format: "svg-page",
          page: docSpec.targetPage,
          evictMaxAge: 1,
        },
      ),
    );
    assert(rErr.status === 422, `triple-error err${i + 1} expected 422, got ${rErr.status}`);
    assert(rErr.sessionEdits === 2, `triple-error err${i + 1} mutated sessionEdits=${rErr.sessionEdits}`);
    tripleErrResults.push(rErr);
  }

  const s2E2Src = docSpec.makeValidEdit(base, "unbroken");
  const s2Recover = track(
    await postCompile(
      baseUrl,
      sessionPath,
      { docId: docSpec.id, seq: "triple-error", step: "recover-e2" },
      {
        doc: s2E2Src,
        assets: ASSETS_B64,
        format: "svg-page",
        page: docSpec.targetPage,
        evictMaxAge: 1,
      },
    ),
  );
  assert(s2Recover.status === 200, `s2Recover HTTP ${s2Recover.status}`);
  assert(s2Recover.cacheMode === "warm-incremental", `s2Recover cacheMode=${s2Recover.cacheMode}`);
  assert(s2Recover.sessionEdits === 3, `s2Recover edits=${s2Recover.sessionEdits}`);

  const s2ColdParityRes = track(
    await postCompile(
      baseUrl,
      "/compile",
      { docId: docSpec.id, seq: "triple-error", step: "parity-cold-e2" },
      {
        doc: s2E2Src,
        assets: ASSETS_B64,
        format: "svg-page",
        page: docSpec.targetPage,
      },
    ),
  );
  assert(s2ColdParityRes.status === 200, `s2ColdParityRes HTTP ${s2ColdParityRes.status}`);
  assert(
    s2ColdParityRes.sha256 === s2Recover.sha256,
    `SHA PARITY MISMATCH on ${engine.name} ${docSpec.id} triple-error`,
  );
  const s2Parity = {
    seq: "triple-error",
    word: "unbroken",
    warmSha256: s2Recover.sha256,
    coldSha256: s2ColdParityRes.sha256,
    exactMatch: s2ColdParityRes.sha256 === s2Recover.sha256,
    changedFromBase: s2Recover.sha256 !== s2Base.sha256,
    changedFromE1: s2Recover.sha256 !== s2Warm.sha256,
  };
  parityChecks.push(s2Parity);
  console.log(
    `  4. 3x err(422) -> rec HTTP ${s2Recover.status} mode=${s2Recover.cacheMode} edits=${s2Recover.sessionEdits} ${fmtTime(s2Recover)} mem=${s2Recover.memAfterMB}MB shaParity=OK`,
  );

  // =========================================================================
  // Sequence 3: Mid-document unclosed syntax error (tests Source::replace span preservation!)
  //   Continuing warm from s2Recover (edits=3): inject unclosed `#text(` + `#let broken = "`
  //   in the MIDDLE of the document (forces full reparse fallback if `main` were mutated!),
  //   then recover with valid last-page edit `e3`.
  // =========================================================================
  const midErrSrc = mustReplace(
    s2E2Src,
    docSpec.midAnchor,
    `${docSpec.midAnchor}\n#text(\n#let broken = "unclosed mid-file`,
    `${docSpec.id} mid-file unclosed`,
  );
  const s3Err = track(
    await postCompile(
      baseUrl,
      sessionPath,
      { docId: docSpec.id, seq: "mid-file-unclosed", step: "err-mid" },
      {
        doc: midErrSrc,
        assets: ASSETS_B64,
        format: "svg-page",
        page: docSpec.targetPage,
        evictMaxAge: 1,
      },
    ),
  );
  assert(s3Err.status === 422, `mid-file-unclosed err expected 422, got ${s3Err.status}`);
  assert(s3Err.sessionEdits === 3, `mid-file-unclosed err mutated sessionEdits=${s3Err.sessionEdits}`);

  const s3RecSrc = docSpec.makeValidEdit(base, "canonical");
  const s3Recover = track(
    await postCompile(
      baseUrl,
      sessionPath,
      { docId: docSpec.id, seq: "mid-file-unclosed", step: "recover-e3" },
      {
        doc: s3RecSrc,
        assets: ASSETS_B64,
        format: "svg-page",
        page: docSpec.targetPage,
        evictMaxAge: 1,
      },
    ),
  );
  assert(s3Recover.status === 200, `s3Recover HTTP ${s3Recover.status}`);
  assert(s3Recover.cacheMode === "warm-incremental", `s3Recover cacheMode=${s3Recover.cacheMode}`);
  assert(s3Recover.sessionEdits === 4, `s3Recover edits=${s3Recover.sessionEdits}`);

  const s3ColdParityRes = track(
    await postCompile(
      baseUrl,
      "/compile",
      { docId: docSpec.id, seq: "mid-file-unclosed", step: "parity-cold-e3" },
      {
        doc: s3RecSrc,
        assets: ASSETS_B64,
        format: "svg-page",
        page: docSpec.targetPage,
      },
    ),
  );
  assert(s3ColdParityRes.status === 200 && s3ColdParityRes.sha256 === s3Recover.sha256, `mid-file parity failed`);
  const s3Parity = {
    seq: "mid-file-unclosed",
    word: "canonical",
    warmSha256: s3Recover.sha256,
    coldSha256: s3ColdParityRes.sha256,
    exactMatch: s3ColdParityRes.sha256 === s3Recover.sha256,
    changedFromBase: s3Recover.sha256 !== s2Base.sha256,
  };
  parityChecks.push(s3Parity);
  console.log(
    `  5. mid-doc err -> rec HTTP ${s3Recover.status} mode=${s3Recover.cacheMode} edits=${s3Recover.sessionEdits} ${fmtTime(s3Recover)} mem=${s3Recover.memAfterMB}MB shaParity=OK`,
  );

  // =========================================================================
  // Sequence 4: Explicit `evictMaxAge: 0` on error MUST still evict cleanly
  //   (continuing on same warm DO: send error with evictMaxAge=0, then valid compile
  //    with evictMaxAge=1 -> must drop back to `cold-session` and cold compile latency!)
  // =========================================================================
  const s4ErrZero = track(
    await postCompile(
      baseUrl,
      sessionPath,
      { docId: docSpec.id, seq: "evict0-on-err", step: "err-evict0" },
      {
        doc: `${s3RecSrc}\n#text(`,
        assets: ASSETS_B64,
        format: "svg-page",
        page: docSpec.targetPage,
        evictMaxAge: 0,
      },
    ),
  );
  assert(s4ErrZero.status === 422, `s4ErrZero expected 422, got ${s4ErrZero.status}`);
  assert(s4ErrZero.evictMaxAge === 0, `s4ErrZero evict=${s4ErrZero.evictMaxAge}`);

  const s4AfterZeroSrc = docSpec.makeValidEdit(base, "evicted");
  const s4AfterZero = track(
    await postCompile(
      baseUrl,
      sessionPath,
      { docId: docSpec.id, seq: "evict0-on-err", step: "after-evict0" },
      {
        doc: s4AfterZeroSrc,
        assets: ASSETS_B64,
        format: "svg-page",
        page: docSpec.targetPage,
        evictMaxAge: 1,
      },
    ),
  );
  assert(s4AfterZero.status === 200, `s4AfterZero HTTP ${s4AfterZero.status}`);
  assert(
    s4AfterZero.cacheMode === "cold-session",
    `Expected cold-session after evictMaxAge:0 error, got ${s4AfterZero.cacheMode}`,
  );
  console.log(
    `  6. evict(0) err -> ok HTTP ${s4AfterZero.status} mode=${s4AfterZero.cacheMode} edits=${s4AfterZero.sessionEdits} ${fmtTime(s4AfterZero)} mem=${s4AfterZero.memAfterMB}MB`,
  );

  // =========================================================================
  // Sequence 5: Stateless `/compile` syntax error (`evict(0)`) evicts cleanly
  // =========================================================================
  const stErr = track(
    await postCompile(
      baseUrl,
      "/compile",
      { docId: docSpec.id, seq: "stateless-evict0", step: "err" },
      {
        doc: `${base}\n#text(`,
        assets: ASSETS_B64,
        format: "svg-page",
        page: docSpec.targetPage,
      },
    ),
  );
  assert(stErr.status === 422, `stateless err expected 422, got ${stErr.status}`);
  assert(stErr.evictMaxAge === 0 && stErr.cacheMode === "stateless-cold", `stateless err headers mismatch`);

  const stAfter = track(
    await postCompile(
      baseUrl,
      "/compile",
      { docId: docSpec.id, seq: "stateless-evict0", step: "after-err" },
      {
        doc: docSpec.makeValidEdit(base, "resilient"),
        assets: ASSETS_B64,
        format: "svg-page",
        page: docSpec.targetPage,
      },
    ),
  );
  assert(stAfter.status === 200, `stateless after-err HTTP ${stAfter.status}`);
  assert(stAfter.evictMaxAge === 0 && stAfter.cacheMode === "stateless-cold", `stateless after-err headers mismatch`);
  assert(stAfter.sha256 === singleErrPasses[0].recover.sha256, `stateless after-err SHA mismatch`);
  console.log(
    `  7. stateless err->ok  HTTP ${stAfter.status} mode=${stAfter.cacheMode} evict=${stAfter.evictMaxAge} ${fmtTime(stAfter)} mem=${stAfter.memAfterMB}MB shaParity=OK`,
  );

  // Local timing assertions to catch regressions immediately before deploy!
  if (IS_LOCAL) {
    const ratioSingle = singleErrPasses[0].recover.compileMs / Math.max(1, s1Base.compileMs);
    const ratioTriple = s2Recover.compileMs / Math.max(1, s2Base.compileMs);
    const ratioMid = s3Recover.compileMs / Math.max(1, s2Base.compileMs);
    const ratioEvict0 = s4AfterZero.compileMs / Math.max(1, s1Base.compileMs);
    console.log(
      `  [LOCAL RATIOS vs cold] singleErr=${(ratioSingle * 100).toFixed(1)}% tripleErr=${(ratioTriple * 100).toFixed(1)}% ` +
        `midFileErr=${(ratioMid * 100).toFixed(1)}% afterEvict0=${(ratioEvict0 * 100).toFixed(1)}%`,
    );
    assert(ratioSingle < 0.25, `Local single-error recovery did not hit warm cache! (${singleErrPasses[0].recover.compileMs}ms vs cold ${s1Base.compileMs}ms)`);
    assert(ratioTriple < 0.25, `Local 3x-error recovery did not hit warm cache! (${s2Recover.compileMs}ms vs cold ${s2Base.compileMs}ms)`);
    assert(ratioMid < 0.25, `Local mid-file-error recovery did not hit warm cache! (${s3Recover.compileMs}ms vs cold ${s2Base.compileMs}ms)`);
    assert(ratioEvict0 > 0.5, `Local evict(0) error did not evict cache! (${s4AfterZero.compileMs}ms vs cold ${s1Base.compileMs}ms)`);
  }

  return {
    docId: docSpec.id,
    expectedPages: docSpec.expectedPages,
    targetPage: docSpec.targetPage,
    sessionId: sid,
    sessionHealth,
    singleSyntaxError: {
      cold: s1Base,
      warmBaseline: s1Warm,
      passes: singleErrPasses,
    },
    threeConsecutiveErrors: {
      cold: s2Base,
      warmBaseline: s2Warm,
      errors: tripleErrResults,
      recover: s2Recover,
      parity: s2Parity,
    },
    midFileUnclosedError: {
      err: s3Err,
      recover: s3Recover,
      parity: s3Parity,
    },
    evictZeroOnError: {
      err: s4ErrZero,
      afterEvictZero: s4AfterZero,
    },
    statelessErrorEviction: {
      err: stErr,
      afterErr: stAfter,
    },
    parityChecks,
    allRequests,
  };
}

function queryLogsForScript(scriptName, startIso, endIso) {
  const sql = `SELECT timestamp, scriptName, httpStatus, error, attributes FROM logs.workersLogs WHERE scriptName = '${scriptName}' AND logType = 'cf-worker-event' ORDER BY timestamp ASC LIMIT 1000 FORMAT JSON`;
  const cmd = `npx cf -q sql query ${JSON.stringify(sql)} --scope-account ${ACCOUNT_TAG} --time-since ${startIso} --time-until ${endIso}`;
  const out = execSync(cmd, {
    encoding: "utf8",
    maxBuffer: 80 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const idx = out.indexOf("{");
  if (idx < 0) return [];
  const parsed = JSON.parse(out.slice(idx));
  return parsed.data || [];
}

function buildLogMaps(rows) {
  const doByReqId = new Map();
  const statelessByReqId = new Map();
  for (const row of rows) {
    const a = row.attributes || {};
    const execModel = a["$workers.executionModel"];
    const reqUrl = a["$workers.event.request.url"] || "";
    const match = reqUrl.match(/[?&]reqId=([^&]+)/);
    if (!match) continue;
    const reqId = decodeURIComponent(match[1]);
    const rec = {
      cpuMs: Number(a["$workers.cpuTimeMs"]),
      wallMs: Number(a["$workers.wallTimeMs"]),
      outcome: a["$workers.outcome"] || "unknown",
      executionModel: execModel || null,
      httpStatus: row.httpStatus ?? null,
      error: row.error || null,
    };
    if (execModel === "durableObject") {
      doByReqId.set(reqId, rec);
    } else if (execModel === "stateless") {
      statelessByReqId.set(reqId, rec);
    }
  }
  return { doByReqId, statelessByReqId };
}

function attachLogsToEngine(engineOut, doByReqId, statelessByReqId) {
  let doMatched = 0;
  let doExpected = 0;
  let statelessMatched = 0;
  let statelessExpected = 0;
  const doOutcomes = {};
  const statelessOutcomes = {};

  for (const docOut of Object.values(engineOut.docs)) {
    for (const r of docOut.allRequests) {
      if (r.isDo) {
        doExpected++;
        const log = doByReqId.get(r.reqId);
        if (log) {
          doMatched++;
          r.edgeCpuMs = log.cpuMs;
          r.edgeWallMs = log.wallMs;
          r.edgeOutcome = log.outcome;
          doOutcomes[log.outcome] = (doOutcomes[log.outcome] || 0) + 1;
        }
      } else {
        statelessExpected++;
        const log = statelessByReqId.get(r.reqId);
        if (log) {
          statelessMatched++;
          r.edgeCpuMs = log.cpuMs;
          r.edgeWallMs = log.wallMs;
          r.edgeOutcome = log.outcome;
          statelessOutcomes[log.outcome] = (statelessOutcomes[log.outcome] || 0) + 1;
        }
      }
    }

    // Add compact summary metrics for each doc
    const recPasses = docOut.singleSyntaxError.passes.map((p) => p.recover);
    docOut.summary = {
      singleErrColdCpuMs: docOut.singleSyntaxError.cold.edgeCpuMs ?? docOut.singleSyntaxError.cold.compileMs,
      singleErrColdWallMs: docOut.singleSyntaxError.cold.edgeWallMs ?? docOut.singleSyntaxError.cold.clientWallMs,
      warmBaselineCpuMs: docOut.singleSyntaxError.warmBaseline.edgeCpuMs ?? docOut.singleSyntaxError.warmBaseline.compileMs,
      warmBaselineWallMs: docOut.singleSyntaxError.warmBaseline.edgeWallMs ?? docOut.singleSyntaxError.warmBaseline.clientWallMs,
      singleErrRecoverCpuMs: summarize(recPasses.map((r) => r.edgeCpuMs ?? r.compileMs)),
      singleErrRecoverWallMs: summarize(recPasses.map((r) => r.edgeWallMs ?? r.clientWallMs)),
      tripleErrColdCpuMs: docOut.threeConsecutiveErrors.cold.edgeCpuMs ?? docOut.threeConsecutiveErrors.cold.compileMs,
      tripleErrWarmBaselineCpuMs: docOut.threeConsecutiveErrors.warmBaseline.edgeCpuMs ?? docOut.threeConsecutiveErrors.warmBaseline.compileMs,
      tripleErrRecoverCpuMs: docOut.threeConsecutiveErrors.recover.edgeCpuMs ?? docOut.threeConsecutiveErrors.recover.compileMs,
      tripleErrRecoverWallMs: docOut.threeConsecutiveErrors.recover.edgeWallMs ?? docOut.threeConsecutiveErrors.recover.clientWallMs,
      midFileErrRecoverCpuMs: docOut.midFileUnclosedError.recover.edgeCpuMs ?? docOut.midFileUnclosedError.recover.compileMs,
      midFileErrRecoverWallMs: docOut.midFileUnclosedError.recover.edgeWallMs ?? docOut.midFileUnclosedError.recover.clientWallMs,
      afterEvictZeroCpuMs: docOut.evictZeroOnError.afterEvictZero.edgeCpuMs ?? docOut.evictZeroOnError.afterEvictZero.compileMs,
      afterEvictZeroWallMs: docOut.evictZeroOnError.afterEvictZero.edgeWallMs ?? docOut.evictZeroOnError.afterEvictZero.clientWallMs,
      statelessAfterErrCpuMs: docOut.statelessErrorEviction.afterErr.edgeCpuMs ?? docOut.statelessErrorEviction.afterErr.compileMs,
      statelessAfterErrWallMs: docOut.statelessErrorEviction.afterErr.edgeWallMs ?? docOut.statelessErrorEviction.afterErr.clientWallMs,
    };
  }

  return { doMatched, doExpected, doOutcomes, statelessMatched, statelessExpected, statelessOutcomes };
}

function verifyCrossEngineParity(workersOut) {
  const checks = [];
  let allPass = true;
  for (const docSpec of DOC_SPECS) {
    const rChecks = workersOut.rust.docs[docSpec.id].parityChecks;
    const mChecks = workersOut["mbt-wasm-gc"].docs[docSpec.id].parityChecks;
    for (let i = 0; i < rChecks.length; i++) {
      const rc = rChecks[i];
      const mc = mChecks[i];
      const ok =
        rc.exactMatch &&
        mc.exactMatch &&
        rc.changedFromBase &&
        mc.changedFromBase &&
        rc.warmSha256 === mc.warmSha256;
      if (!ok) allPass = false;
      checks.push({
        doc: docSpec.id,
        seq: rc.seq,
        word: rc.word,
        rustSha256: rc.warmSha256,
        mbtSha256: mc.warmSha256,
        exactCrossEngineAndWarmVsCold: ok,
      });
    }
  }
  return { totalChecks: checks.length, allPass, checks };
}

console.log("====================================================================");
console.log(
  IS_LOCAL
    ? "LOCAL WRANGLER DEV: SYNTAX-ERROR CACHE RECOVERY VERIFICATION (evict(1))"
    : "LIVE CLOUDFLARE EDGE: SYNTAX-ERROR CACHE RECOVERY VERIFICATION (evict(1))",
);
console.log("====================================================================");

const startIso = new Date(Date.now() - 5000).toISOString();
const results = {
  timestamp: new Date().toISOString(),
  mode: IS_LOCAL ? "local-wrangler-dev" : "live-cloudflare-edge",
  evictMaxAge: 1,
  edgeStartIso: startIso,
  edgeEndIso: null,
  workers: {},
  logMatchSummary: {},
  parity: null,
};

for (const engine of ENGINES) {
  let server = null;
  try {
    const baseUrl = IS_LOCAL ? (server = await startLocalWrangler(engine)).baseUrl : engine.edgeUrl;
    const engineOut = { engine: engine.name, serviceName: engine.serviceName, docs: {} };
    for (const docSpec of DOC_SPECS) {
      engineOut.docs[docSpec.id] = await runDocForEngine(engine, baseUrl, docSpec);
    }
    results.workers[engine.name] = engineOut;
  } finally {
    if (server) server.stop();
  }
}

if (!IS_LOCAL) {
  console.log("\nWaiting 20s for Cloudflare logs.workersLogs ingestion...");
  await new Promise((r) => setTimeout(r, 20000));

  for (const engine of ENGINES) {
    let endIso = new Date(Date.now() + 5000).toISOString();
    let rows = queryLogsForScript(engine.serviceName, startIso, endIso);
    let maps = buildLogMaps(rows);
    const expectedDo = Object.values(results.workers[engine.name].docs).reduce(
      (acc, d) => acc + d.allRequests.filter((r) => r.isDo).length,
      0,
    );
    if (maps.doByReqId.size < expectedDo) {
      console.log(
        `Only found ${maps.doByReqId.size}/${expectedDo} DO logs for ${engine.name}; waiting 15s and retrying...`,
      );
      await new Promise((r) => setTimeout(r, 15000));
      endIso = new Date(Date.now() + 5000).toISOString();
      rows = queryLogsForScript(engine.serviceName, startIso, endIso);
      maps = buildLogMaps(rows);
    }
    results.edgeEndIso = endIso;
    results.logMatchSummary[engine.name] = attachLogsToEngine(
      results.workers[engine.name],
      maps.doByReqId,
      maps.statelessByReqId,
    );
    console.log(
      `\nLogs matched for ${engine.name}:`,
      JSON.stringify(results.logMatchSummary[engine.name]),
    );
  }
} else {
  for (const engine of ENGINES) {
    attachLogsToEngine(results.workers[engine.name], new Map(), new Map());
  }
}

results.parity = verifyCrossEngineParity(results.workers);
assert(results.parity.allPass, `Cross-engine SHA-256 parity FAILED: ${JSON.stringify(results.parity)}`);
console.log("\nSHA-256 PARITY SUMMARY:", {
  totalChecks: results.parity.totalChecks,
  allPass: results.parity.allPass,
});

// Print clean summary table
console.log("\n================ SYNTAX-ERROR RECOVERY SUMMARY (evict(1)) ================");
for (const docSpec of DOC_SPECS) {
  console.log(`\n${docSpec.id} (${docSpec.expectedPages}p, svg-page p.${docSpec.targetPage + 1})`);
  for (const engine of ENGINES) {
    const d = results.workers[engine.name].docs[docSpec.id];
    const s = d.summary;
    const p0 = d.singleSyntaxError.passes[0].recover;
    const p0Cpu = p0.edgeCpuMs ?? p0.compileMs;
    const p0Wall = p0.edgeWallMs ?? p0.clientWallMs;
    console.log(
      `  ${engine.name.padEnd(12)} | cold=${s.singleErrColdCpuMs}/${s.singleErrColdWallMs}ms` +
        ` | warmE1=${s.warmBaselineCpuMs}/${s.warmBaselineWallMs}ms` +
        ` | 1xErrRec=${p0Cpu}/${p0Wall}ms (p50=${s.singleErrRecoverCpuMs.p50}/${s.singleErrRecoverWallMs.p50}ms)` +
        ` | 3xErrRec=${s.tripleErrRecoverCpuMs}/${s.tripleErrRecoverWallMs}ms` +
        ` | midErrRec=${s.midFileErrRecoverCpuMs}/${s.midFileErrRecoverWallMs}ms` +
        ` | afterEvict0=${s.afterEvictZeroCpuMs}/${s.afterEvictZeroWallMs}ms` +
        ` | stateless=${s.statelessAfterErrCpuMs}/${s.statelessAfterErrWallMs}ms`,
    );
  }
}

if (!IS_LOCAL) {
  fs.mkdirSync("results", { recursive: true });
  fs.writeFileSync("results/syntax-recovery.json", JSON.stringify(results, null, 2));
  console.log("\nSaved results/syntax-recovery.json");
} else {
  console.log("\nALL LOCAL VERIFICATION CHECKS PASSED!");
}

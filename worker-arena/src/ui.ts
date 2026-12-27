import type { EngineId } from "./index";

export interface UiEngineOption {
  id: EngineId;
  label: string;
  shortLabel: string;
  accent: string;
  bundleNote: string;
  available: boolean;
}

export interface UiPresetOption {
  id: string;
  label: string;
  pages: number;
}

export interface RenderArenaOptions {
  engines: UiEngineOption[];
  presets: UiPresetOption[];
  defaultPreset: string;
}

function safeJsonForScript(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");
}

export function renderArenaHtml(opts: RenderArenaOptions): string {
  const bootstrap = safeJsonForScript({
    engines: opts.engines,
    presets: opts.presets,
    defaultPreset: opts.defaultPreset,
  });

  const presetOptionsHtml = opts.presets
    .map(
      (p) =>
        `<option value="${p.id}"${p.id === opts.defaultPreset ? " selected" : ""}>${p.label}</option>`,
    )
    .join("");

  const columnsHtml = opts.engines
    .map(
      (e) => `
    <section class="engine-col" id="col-${e.id}" style="--eng: ${e.accent};">
      <div class="col-header">
        <div class="col-title-row">
          <span class="dot"></span>
          <span class="col-title">${e.label}</span>
          <span class="col-bundle">${e.bundleNote}</span>
          <span class="pill neutral" id="status-${e.id}">Waiting</span>
        </div>
        <div class="col-metrics" id="metrics-${e.id}">
          <div class="metric"><span class="k">Edge RTT</span><span class="v">—</span></div>
          <div class="metric"><span class="k">Pages</span><span class="v">—</span></div>
          <div class="metric"><span class="k">SVG</span><span class="v">—</span></div>
          <div class="metric"><span class="k">SHA-256</span><span class="v">—</span></div>
        </div>
      </div>
      <div class="preview-scroll" id="scroll-${e.id}">
        <div class="empty-state"><span class="spinner"></span> Compiling…</div>
      </div>
    </section>`,
    )
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Typst Workers Arena — Rust vs. Blood vs. MoonBit</title>
<style>
  :root {
    --bg: #f6f5f2;
    --surface: #ffffff;
    --surface-muted: #eeece7;
    --border: #dcd9d0;
    --border-strong: #c4bfb3;
    --ink: #18181b;
    --ink-muted: #57534e;
    --ok: #15803d;
    --ok-bg: #dcfce7;
    --warn: #b45309;
    --warn-bg: #fef3c7;
    --err: #b91c1c;
    --err-bg: #fee2e2;
    --stage: #cbd5e1;
    --mono: ui-monospace, "SF Mono", "JetBrains Mono", Menlo, Consolas, monospace;
    --sans: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif;
  }

  * { box-sizing: border-box; }

  html, body {
    margin: 0;
    padding: 0;
    height: 100%;
    background: var(--bg);
    color: var(--ink);
    font-family: var(--sans);
    font-size: 13px;
    line-height: 1.45;
    -webkit-font-smoothing: antialiased;
  }

  .app {
    display: flex;
    flex-direction: column;
    height: 100vh;
    min-height: 0;
  }

  header.topbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
    padding: 9px 16px;
    background: var(--surface);
    border-bottom: 1px solid var(--border);
  }

  .brand {
    display: flex;
    align-items: baseline;
    gap: 8px;
  }

  .brand h1 {
    margin: 0;
    font-size: 14.5px;
    font-weight: 700;
    letter-spacing: -0.015em;
  }

  .brand .sub {
    font-size: 11px;
    color: var(--ink-muted);
    font-family: var(--mono);
  }

  .controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    flex: 1;
  }

  .control-group {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .control-group label {
    font-size: 10.5px;
    font-weight: 600;
    color: var(--ink-muted);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  select, button {
    font-family: inherit;
    font-size: 12.5px;
    border-radius: 6px;
    border: 1px solid var(--border-strong);
    background: var(--surface);
    color: var(--ink);
    padding: 5px 10px;
    cursor: pointer;
    transition: background 120ms ease, border-color 120ms ease;
  }

  select:hover, button:hover { border-color: #78716c; }

  button.primary {
    background: var(--ink);
    border-color: var(--ink);
    color: #fff;
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  button.primary:hover { background: #27272a; }
  button.primary:disabled { opacity: 0.6; cursor: progress; }

  .spacer { flex: 1; }

  .verdict {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-variant-numeric: tabular-nums;
  }

  .verdict-speed {
    font-family: var(--mono);
    font-size: 11.5px;
    font-weight: 700;
    padding: 3px 9px;
    border-radius: 999px;
    background: var(--ink);
    color: #fff;
  }

  .verdict-parity {
    font-size: 11.5px;
    font-weight: 600;
    color: var(--ink-muted);
  }

  .verdict-parity.ok { color: var(--ok); }
  .verdict-parity.bad { color: var(--err); }

  .repo-link {
    font-size: 11.5px;
    color: var(--ink-muted);
    text-decoration: none;
    border-left: 1px solid var(--border);
    padding-left: 10px;
  }

  .repo-link:hover { color: var(--ink); text-decoration: underline; }

  /* 3-Column Arena Grid */
  main.grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    flex: 1;
    min-height: 0;
  }

  .engine-col {
    display: flex;
    flex-direction: column;
    min-height: 0;
    min-width: 0;
    background: var(--stage);
  }

  .engine-col + .engine-col {
    border-left: 1px solid var(--border-strong);
  }

  .col-header {
    background: var(--surface);
    border-top: 3px solid var(--eng);
    border-bottom: 1px solid var(--border);
    padding: 8px 12px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-variant-numeric: tabular-nums;
  }

  .engine-col.winner .col-header {
    background: #f0fdf4;
  }

  .engine-col.failed .col-header {
    background: #fef2f2;
  }

  .col-title-row {
    display: flex;
    align-items: center;
    gap: 7px;
  }

  .dot {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: var(--eng);
    flex-shrink: 0;
  }

  .col-title {
    font-weight: 700;
    font-size: 13px;
    letter-spacing: -0.01em;
  }

  .col-bundle {
    font-family: var(--mono);
    font-size: 10.5px;
    color: var(--ink-muted);
    margin-right: auto;
  }

  .col-metrics {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 6px;
  }

  .metric {
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .metric .k {
    font-size: 9.5px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--ink-muted);
  }

  .metric .v {
    font-family: var(--mono);
    font-size: 11.5px;
    font-weight: 600;
    white-space: nowrap;
  }

  .pill {
    display: inline-flex;
    align-items: center;
    padding: 2px 7px;
    border-radius: 999px;
    font-size: 10px;
    font-weight: 700;
    font-family: var(--mono);
    letter-spacing: 0.02em;
  }

  .pill.neutral { background: var(--surface-muted); color: var(--ink-muted); }
  .pill.warm { background: var(--ok-bg); color: var(--ok); }
  .pill.cold { background: var(--warn-bg); color: var(--warn); }
  .pill.err { background: var(--err-bg); color: var(--err); }

  .preview-scroll {
    flex: 1;
    overflow: auto;
    overscroll-behavior: contain;
    padding: 14px;
    position: relative;
  }

  .svg-stage {
    width: 100%;
    max-width: 780px;
    margin: 0 auto;
  }

  .svg-doc-card {
    background: #fff;
    border-radius: 3px;
    box-shadow: 0 1px 4px rgba(15, 23, 42, 0.16);
    overflow: hidden;
  }

  .svg-doc-img {
    width: 100%;
    height: auto;
    display: block;
    background: #fff;
  }

  .empty-state {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    color: #475569;
    padding: 56px 16px;
    font-size: 12.5px;
    font-weight: 500;
  }

  .error-box {
    background: var(--err-bg);
    border: 1px solid #fca5a5;
    color: #7f1d1d;
    border-radius: 8px;
    padding: 14px 16px;
    margin: 12px auto;
    max-width: 620px;
    font-family: var(--mono);
    font-size: 11.5px;
    white-space: pre-wrap;
    word-break: break-word;
  }

  .error-box .title {
    font-family: var(--sans);
    font-weight: 700;
    font-size: 13px;
    margin-bottom: 6px;
    color: var(--err);
  }

  .spinner {
    display: inline-block;
    width: 12px;
    height: 12px;
    border: 2px solid rgba(24, 24, 27, 0.2);
    border-top-color: var(--ink);
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
  }

  @keyframes spin { to { transform: rotate(360deg); } }

  @media (max-width: 1080px) {
    main.grid {
      grid-template-columns: 1fr;
      overflow-y: auto;
    }
    .engine-col {
      min-height: 70vh;
    }
    .engine-col + .engine-col {
      border-left: none;
      border-top: 1px solid var(--border-strong);
    }
  }
</style>
</head>
<body>
<div class="app">
  <header class="topbar">
    <div class="brand">
      <h1>Typst Workers Arena</h1>
      <span class="sub">Typst 0.15.1 · Cloudflare Edge</span>
    </div>

    <div class="controls">
      <div class="control-group">
        <label for="preset">Document</label>
        <select id="preset">${presetOptionsHtml}</select>
      </div>

      <button id="rerun-btn" class="primary" type="button">Re-run</button>

      <span class="spacer"></span>

      <div class="verdict" aria-live="polite">
        <span class="verdict-speed" id="verdict-speed">Running…</span>
        <span class="verdict-parity" id="verdict-parity">0/3 finished</span>
      </div>

      <a class="repo-link" href="https://github.com/jmorrell/typst-workers-bench" target="_blank" rel="noopener">Benchmarks ↗</a>
    </div>
  </header>

  <main class="grid">${columnsHtml}
  </main>
</div>

<script>
const BOOTSTRAP = ${bootstrap};

const els = {
  preset: document.getElementById("preset"),
  rerunBtn: document.getElementById("rerun-btn"),
  verdictSpeed: document.getElementById("verdict-speed"),
  verdictParity: document.getElementById("verdict-parity"),
  cols: Object.fromEntries(BOOTSTRAP.engines.map((e) => [e.id, document.getElementById("col-" + e.id)])),
  statuses: Object.fromEntries(BOOTSTRAP.engines.map((e) => [e.id, document.getElementById("status-" + e.id)])),
  metrics: Object.fromEntries(BOOTSTRAP.engines.map((e) => [e.id, document.getElementById("metrics-" + e.id)])),
  scrolls: Object.fromEntries(BOOTSTRAP.engines.map((e) => [e.id, document.getElementById("scroll-" + e.id)])),
};

const state = {
  runSeq: 0,
  controller: null,
  blobUrls: new Map(),
  results: new Map(),
};

function fmtBytesMB(b) {
  return (b / 1048576).toFixed(1);
}

function fmtSize(b) {
  if (b >= 1048576) return (b / 1048576).toFixed(2) + " MB";
  return (b / 1024).toFixed(1) + " KB";
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function revokeEngineBlob(id) {
  const prev = state.blobUrls.get(id);
  if (prev) {
    URL.revokeObjectURL(prev);
    state.blobUrls.delete(id);
  }
}

function setLoadingColumn(engine) {
  const col = els.cols[engine.id];
  const st = els.statuses[engine.id];
  col.classList.remove("winner", "failed");
  st.className = "pill neutral";
  st.textContent = "Compiling…";
  els.scrolls[engine.id].innerHTML = '<div class="empty-state"><span class="spinner"></span> Compiling full document…</div>';
}

function renderColumnMetrics(engine, r) {
  const metricsEl = els.metrics[engine.id];
  const st = els.statuses[engine.id];

  if (!r.ok) {
    els.cols[engine.id].classList.add("failed");
    st.className = "pill err";
    st.textContent = "HTTP " + r.status;
    metricsEl.innerHTML =
      '<div class="metric"><span class="k">Edge RTT</span><span class="v">' + r.ttfbMs.toFixed(0) + ' ms</span></div>' +
      '<div class="metric"><span class="k">Pages</span><span class="v">—</span></div>' +
      '<div class="metric"><span class="k">SVG</span><span class="v">—</span></div>' +
      '<div class="metric"><span class="k">SHA-256</span><span class="v">—</span></div>';
    return;
  }

  if (r.cold || r.initMs > 0) {
    st.className = "pill cold";
    st.textContent = r.initMs > 0 ? "COLD +" + r.initMs.toFixed(0) + "ms" : "COLD";
  } else {
    st.className = "pill warm";
    st.textContent = "WARM";
  }

  const timeLabel = r.compileMs > 0 ? "Compile" : "Edge RTT";
  const timeVal = r.compileMs > 0 ? r.compileMs.toFixed(0) + " ms" : r.ttfbMs.toFixed(0) + " ms";
  const timeTitle =
    r.compileMs > 0
      ? "In-isolate compile time (browser TTFB: " + r.ttfbMs.toFixed(0) + " ms)"
      : "Time to first byte from Cloudflare edge (full compile + 1 RTT, before SVG body download; total: " + r.clientMs.toFixed(0) + " ms)";

  const shaShort = r.sha256 ? r.sha256.slice(0, 8) : "—";

  metricsEl.innerHTML =
    '<div class="metric" title="' + escapeHtml(timeTitle) + '"><span class="k">' + timeLabel + '</span><span class="v">' + timeVal + '</span></div>' +
    '<div class="metric"><span class="k">Pages</span><span class="v">' + r.pages + '</span></div>' +
    '<div class="metric"><span class="k">SVG</span><span class="v">' + fmtSize(r.outBytes) + '</span></div>' +
    '<div class="metric" title="' + escapeHtml(r.sha256 || "") + '"><span class="k">SHA-256</span><span class="v">' + shaShort + '</span></div>';
}

function updateVerdict() {
  const total = BOOTSTRAP.engines.length;
  const done = state.results.size;
  const okResults = [];

  for (const e of BOOTSTRAP.engines) {
    els.cols[e.id].classList.remove("winner");
    const r = state.results.get(e.id);
    if (r && r.ok) okResults.push({ engine: e, r });
  }

  if (done < total) {
    els.verdictSpeed.textContent = "Running… (" + done + "/" + total + ")";
    els.verdictParity.className = "verdict-parity";
    els.verdictParity.textContent = okResults.length > 0 ? okResults.map((x) => x.engine.shortLabel + " " + x.r.effectiveMs.toFixed(0) + "ms").join(" · ") : "Waiting on edge…";
    return;
  }

  if (okResults.length === 0) {
    els.verdictSpeed.textContent = "All failed";
    els.verdictParity.className = "verdict-parity bad";
    els.verdictParity.textContent = "Check error panes";
    return;
  }

  okResults.sort((a, b) => a.r.effectiveMs - b.r.effectiveMs);
  const fastest = okResults[0];
  els.cols[fastest.engine.id].classList.add("winner");

  if (okResults.length >= 2) {
    const second = okResults[1];
    const ratio = (second.r.effectiveMs / Math.max(1, fastest.r.effectiveMs)).toFixed(2);
    els.verdictSpeed.textContent = fastest.engine.label + " fastest (" + ratio + "×)";
  } else {
    els.verdictSpeed.textContent = fastest.engine.label + " succeeded";
  }

  if (okResults.length === total) {
    const hashes = new Set(okResults.map((x) => x.r.sha256).filter(Boolean));
    const pages = new Set(okResults.map((x) => x.r.pages));
    if (hashes.size === 1 && pages.size === 1) {
      els.verdictParity.className = "verdict-parity ok";
      els.verdictParity.textContent = "3/3 Byte-identical ✓ (" + fastest.r.pages + "p)";
    } else if (pages.size === 1) {
      els.verdictParity.className = "verdict-parity bad";
      els.verdictParity.textContent = "SVG hash differs (" + fastest.r.pages + "p)";
    } else {
      els.verdictParity.className = "verdict-parity bad";
      els.verdictParity.textContent = "Page count mismatch";
    }
  } else {
    els.verdictParity.className = "verdict-parity bad";
    els.verdictParity.textContent = okResults.length + "/" + total + " succeeded";
  }
}

async function compileEngine(engine, presetId, runSeq, signal) {
  const t0 = performance.now();
  try {
    const res = await fetch("/api/compile/" + encodeURIComponent(engine.id) + "?preset=" + encodeURIComponent(presetId), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ preset: presetId }),
      signal,
    });
    const ttfbMs = performance.now() - t0;

    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      if (runSeq !== state.runSeq) return;
      const result = {
        ok: false,
        status: res.status,
        ttfbMs,
        clientMs: performance.now() - t0,
        error: errJson.error || "HTTP " + res.status,
      };
      state.results.set(engine.id, result);
      renderColumnMetrics(engine, result);
      els.scrolls[engine.id].innerHTML =
        '<div class="error-box"><div class="title">' + escapeHtml(engine.label) + ' failed (HTTP ' + res.status + ')</div>' +
        escapeHtml(result.error) + '</div>';
      updateVerdict();
      return;
    }

    const blob = await res.blob();
    const clientMs = performance.now() - t0;
    if (runSeq !== state.runSeq) return;

    const compileMs = Number(res.headers.get("x-compile-ms")) || 0;
    const initMs = Number(res.headers.get("x-init-ms")) || 0;
    const cold = res.headers.get("x-cold") === "1";
    const pages = Number(res.headers.get("x-pages")) || 0;
    const outBytes = Number(res.headers.get("x-out-bytes")) || blob.size;
    const sha256 = res.headers.get("x-sha256");
    const aspectRatio = res.headers.get("x-svg-aspect-ratio");

    const result = {
      ok: true,
      status: 200,
      ttfbMs,
      compileMs,
      effectiveMs: compileMs > 0 ? compileMs : ttfbMs,
      clientMs,
      initMs,
      cold,
      pages,
      outBytes,
      sha256,
    };

    revokeEngineBlob(engine.id);
    const url = URL.createObjectURL(blob);
    state.blobUrls.set(engine.id, url);

    const scrollEl = els.scrolls[engine.id];
    scrollEl.scrollTop = 0;
    scrollEl.innerHTML = "";

    const stage = document.createElement("div");
    stage.className = "svg-stage";
    const card = document.createElement("div");
    card.className = "svg-doc-card";
    const img = document.createElement("img");
    img.className = "svg-doc-img";
    img.decoding = "async";
    if (aspectRatio) img.style.aspectRatio = aspectRatio;
    img.src = url;
    img.alt = engine.label + " rendered document (" + pages + " pages)";
    card.appendChild(img);
    stage.appendChild(card);
    scrollEl.appendChild(stage);

    state.results.set(engine.id, result);
    renderColumnMetrics(engine, result);
    updateVerdict();
  } catch (err) {
    if (err && err.name === "AbortError") return;
    if (runSeq !== state.runSeq) return;
    const clientMs = performance.now() - t0;
    const result = {
      ok: false,
      status: 0,
      ttfbMs: clientMs,
      clientMs,
      error: err && err.message ? err.message : String(err),
    };
    state.results.set(engine.id, result);
    renderColumnMetrics(engine, result);
    els.scrolls[engine.id].innerHTML =
      '<div class="error-box"><div class="title">' + escapeHtml(engine.label) + ' request error</div>' +
      escapeHtml(result.error) + '</div>';
    updateVerdict();
  }
}

async function runAll() {
  if (state.controller) state.controller.abort();
  state.controller = new AbortController();
  const runSeq = ++state.runSeq;
  state.results.clear();

  const presetId = els.preset.value;
  els.rerunBtn.disabled = true;
  els.verdictSpeed.textContent = "Running… (0/3)";
  els.verdictParity.className = "verdict-parity";
  els.verdictParity.textContent = "Dispatching 3 parallel edge compiles…";

  for (const engine of BOOTSTRAP.engines) {
    setLoadingColumn(engine);
  }

  await Promise.all(
    BOOTSTRAP.engines.map((engine) =>
      compileEngine(engine, presetId, runSeq, state.controller.signal),
    ),
  );

  if (runSeq === state.runSeq) {
    els.rerunBtn.disabled = false;
  }
}

els.preset.addEventListener("change", () => runAll());
els.rerunBtn.addEventListener("click", () => runAll());

// Smooth 3-way active-leader scroll sync without ping-pong fighting.
(function setupSyncScroll(panes) {
  let leader = null;
  let releaseTimer = null;
  const expectedTop = new WeakMap();

  function claimLeader(el) {
    leader = el;
    if (releaseTimer) clearTimeout(releaseTimer);
    releaseTimer = setTimeout(() => {
      leader = null;
      releaseTimer = null;
    }, 140);
  }

  function syncFrom(src) {
    const expected = expectedTop.get(src);
    if (expected !== undefined && Math.abs(src.scrollTop - expected) <= 1.5 && leader && leader !== src) {
      expectedTop.delete(src);
      return;
    }
    if (leader && leader !== src) return;
    claimLeader(src);

    const maxSrc = src.scrollHeight - src.clientHeight;
    const ratio = maxSrc > 0 ? src.scrollTop / maxSrc : 0;

    for (const dst of panes) {
      if (dst === src) continue;
      const maxDst = dst.scrollHeight - dst.clientHeight;
      const targetTop = maxSrc > 0 && maxDst > 0 ? ratio * maxDst : src.scrollTop;
      if (Math.abs(dst.scrollTop - targetTop) > 0.5) {
        expectedTop.set(dst, targetTop);
        dst.scrollTop = targetTop;
      }
    }
  }

  for (const el of panes) {
    el.addEventListener("wheel", () => claimLeader(el), { passive: true });
    el.addEventListener("touchstart", () => claimLeader(el), { passive: true });
    el.addEventListener("pointerdown", () => claimLeader(el), { passive: true });
    el.addEventListener("scroll", () => syncFrom(el), { passive: true });
    el.addEventListener("scrollend", () => {
      if (leader === el) {
        leader = null;
        if (releaseTimer) {
          clearTimeout(releaseTimer);
          releaseTimer = null;
        }
      }
    }, { passive: true });
  }
})(BOOTSTRAP.engines.map((e) => els.scrolls[e.id]));

runAll();
</script>
</body>
</html>`;
}

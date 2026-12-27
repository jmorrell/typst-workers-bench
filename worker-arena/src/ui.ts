import type { EngineId } from "./index";

export interface UiEngineOption {
  id: EngineId;
  label: string;
  shortLabel: string;
  runtimeNote: string;
  supportsStreaming: boolean;
  supportsLiveDo: boolean;
  available: boolean;
}

export interface RenderArenaOptions {
  engines: UiEngineOption[];
  defaultLeft: EngineId;
  defaultRight: EngineId;
  starterSource: string;
}

function safeJsonForScript(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");
}

export function renderArenaHtml(opts: RenderArenaOptions): string {
  const bootstrap = safeJsonForScript({
    engines: opts.engines,
    defaultLeft: opts.defaultLeft,
    defaultRight: opts.defaultRight,
    starterSource: opts.starterSource,
  });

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
    --accent: #b45309;
    --accent-bg: #fef3c7;
    --accent-hover: #92400e;
    --do: #1d4ed8;
    --do-bg: #dbeafe;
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
    gap: 8px;
    padding: 8px 14px;
    background: var(--surface);
    border-bottom: 1px solid var(--border);
  }

  .brand {
    display: flex;
    align-items: baseline;
    gap: 7px;
    margin-right: 4px;
  }

  .brand h1 {
    margin: 0;
    font-size: 14px;
    font-weight: 700;
    letter-spacing: -0.01em;
  }

  .brand .tag {
    font-size: 10.5px;
    font-weight: 700;
    color: var(--accent);
    background: var(--accent-bg);
    padding: 1px 6px;
    border-radius: 4px;
  }

  .controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 7px;
    flex: 1;
  }

  .control-group {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }

  .control-group label {
    font-size: 10.5px;
    font-weight: 600;
    color: var(--ink-muted);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  select, button, input[type="number"] {
    font-family: inherit;
    font-size: 12px;
    border-radius: 6px;
    border: 1px solid var(--border-strong);
    background: var(--surface);
    color: var(--ink);
    padding: 4px 8px;
    transition: background 120ms ease, border-color 120ms ease;
  }

  select, button { cursor: pointer; }
  select:hover, button:hover { border-color: #8c8578; }

  .segmented {
    display: inline-flex;
    border: 1px solid var(--border-strong);
    border-radius: 6px;
    overflow: hidden;
    background: var(--surface-muted);
  }

  .segmented button {
    border: none;
    border-radius: 0;
    background: transparent;
    padding: 4px 9px;
    font-weight: 600;
    color: var(--ink-muted);
  }

  .segmented button.active {
    background: var(--ink);
    color: #fff;
  }

  .segmented button.active-do {
    background: var(--do);
    color: #fff;
  }

  .page-picker {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 1px 4px;
    border: 1px solid var(--border-strong);
    border-radius: 6px;
    background: var(--surface);
    font-variant-numeric: tabular-nums;
  }

  .page-picker.hidden { display: none; }

  .page-picker button {
    border: none;
    padding: 2px 6px;
    font-weight: 700;
    background: transparent;
  }

  .page-picker button:hover { background: var(--surface-muted); }

  .page-picker input {
    width: 44px;
    padding: 2px 4px;
    text-align: center;
    font-family: var(--mono);
    font-weight: 600;
    border: 1px solid var(--border);
  }

  .page-picker .of-total {
    font-family: var(--mono);
    font-size: 11px;
    color: var(--ink-muted);
    padding-right: 4px;
  }

  .session-bar {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }

  .session-bar.hidden { display: none; }

  .session-id-pill {
    font-family: var(--mono);
    font-size: 10.5px;
    padding: 2px 6px;
    border-radius: 4px;
    background: var(--do-bg);
    color: var(--do);
    font-weight: 600;
  }

  button.subtle {
    font-size: 11.5px;
    padding: 4px 8px;
    background: var(--surface-muted);
    color: var(--ink);
    font-weight: 600;
  }

  button.primary {
    background: var(--accent);
    border-color: var(--accent);
    color: #fff;
    font-weight: 600;
    padding: 5px 13px;
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  button.primary:hover {
    background: var(--accent-hover);
    border-color: var(--accent-hover);
  }

  button.primary:disabled {
    opacity: 0.6;
    cursor: progress;
  }

  .kbd {
    font-family: var(--mono);
    font-size: 10px;
    padding: 1px 4px;
    border-radius: 3px;
    background: rgba(255,255,255,0.2);
  }

  .toggle-label {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 11.5px;
    color: var(--ink-muted);
    cursor: pointer;
    user-select: none;
    white-space: nowrap;
  }

  .spacer { flex: 1; }

  /* Comparison Banner */
  .bench-bar {
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    gap: 10px;
    align-items: center;
    padding: 7px 14px;
    background: var(--surface-muted);
    border-bottom: 1px solid var(--border);
    font-variant-numeric: tabular-nums;
  }

  .metric-card {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 9px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 7px;
    padding: 6px 10px;
    min-height: 44px;
  }

  .metric-card.winner {
    border-color: #16a34a;
    box-shadow: inset 3px 0 0 #16a34a;
  }

  .metric-card.failed {
    border-color: #dc2626;
    box-shadow: inset 3px 0 0 #dc2626;
  }

  .metric-engine {
    font-weight: 700;
    font-size: 12px;
    min-width: 106px;
  }

  .metric-item {
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .metric-item .k {
    font-size: 9.5px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--ink-muted);
  }

  .metric-item .v {
    font-family: var(--mono);
    font-size: 11.5px;
    font-weight: 600;
  }

  .pill {
    display: inline-flex;
    align-items: center;
    padding: 2px 7px;
    border-radius: 999px;
    font-size: 10.5px;
    font-weight: 600;
    font-family: var(--mono);
  }

  .pill.cold { background: var(--warn-bg); color: var(--warn); }
  .pill.warm { background: var(--ok-bg); color: var(--ok); }
  .pill.do-warm { background: var(--do-bg); color: var(--do); }
  .pill.err { background: var(--err-bg); color: var(--err); }
  .pill.neutral { background: var(--surface-muted); color: var(--ink-muted); }

  .center-verdict {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 3px;
    min-width: 165px;
    text-align: center;
  }

  .speedup-badge {
    font-family: var(--mono);
    font-size: 12.5px;
    font-weight: 700;
    padding: 4px 10px;
    border-radius: 999px;
    background: var(--ink);
    color: #fff;
  }

  .parity-badge {
    font-size: 11px;
    color: var(--ink-muted);
  }

  .parity-badge.ok { color: var(--ok); font-weight: 600; }
  .parity-badge.bad { color: var(--err); font-weight: 600; }

  /* Workspace Grid */
  .workspace {
    display: grid;
    grid-template-columns: 360px 1fr 1fr;
    flex: 1;
    min-height: 0;
  }

  .workspace.editor-hidden {
    grid-template-columns: 0px 1fr 1fr;
  }

  .editor-pane {
    display: flex;
    flex-direction: column;
    border-right: 1px solid var(--border);
    background: var(--surface);
    min-height: 0;
    overflow: hidden;
  }

  .workspace.editor-hidden .editor-pane { border-right: none; }

  .pane-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 6px 10px;
    background: var(--surface);
    border-bottom: 1px solid var(--border);
    font-size: 12px;
    font-weight: 600;
  }

  .pane-header .sub {
    font-weight: 400;
    font-size: 11px;
    color: var(--ink-muted);
    font-family: var(--mono);
  }

  textarea#source {
    flex: 1;
    width: 100%;
    border: none;
    outline: none;
    resize: none;
    padding: 12px;
    font-family: var(--mono);
    font-size: 12px;
    line-height: 1.5;
    color: var(--ink);
    background: #fcfcfa;
    tab-size: 2;
  }

  .preview-pane {
    display: flex;
    flex-direction: column;
    min-height: 0;
    min-width: 0;
    background: var(--stage);
  }

  .preview-pane + .preview-pane {
    border-left: 1px solid var(--border-strong);
  }

  .preview-actions {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .preview-actions a, .preview-actions button {
    font-size: 11px;
    padding: 3px 8px;
    text-decoration: none;
    border: 1px solid var(--border-strong);
    border-radius: 5px;
    background: var(--surface);
    color: var(--ink);
    font-weight: 500;
  }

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
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .svg-page-card {
    position: relative;
    background: #fff;
    border-radius: 3px;
    box-shadow: 0 1px 4px rgba(15, 23, 42, 0.16);
    overflow: hidden;
  }

  .svg-page-num {
    position: absolute;
    top: 6px;
    right: 8px;
    font-family: var(--mono);
    font-size: 10px;
    font-weight: 600;
    padding: 1px 6px;
    border-radius: 999px;
    background: rgba(24, 24, 27, 0.65);
    color: #fff;
    pointer-events: none;
  }

  .svg-page-img {
    width: 100%;
    height: auto;
    display: block;
    background: #fff;
  }

  .pdf-frame {
    width: 100%;
    height: 100%;
    min-height: 480px;
    border: none;
    background: #525659;
    border-radius: 4px;
  }

  .error-box {
    background: var(--err-bg);
    border: 1px solid #fca5a5;
    color: #7f1d1d;
    border-radius: 8px;
    padding: 14px 16px;
    margin: 12px auto;
    max-width: 680px;
    font-family: var(--mono);
    font-size: 12px;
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

  .empty-state {
    color: #475569;
    text-align: center;
    padding: 40px 20px;
    font-size: 13px;
  }

  .spinner {
    display: inline-block;
    width: 12px;
    height: 12px;
    border: 2px solid rgba(255,255,255,0.4);
    border-top-color: #fff;
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
  }

  @keyframes spin { to { transform: rotate(360deg); } }

  @media (max-width: 1080px) {
    .bench-bar { grid-template-columns: 1fr; }
    .workspace, .workspace.editor-hidden {
      grid-template-columns: 1fr;
      grid-template-rows: 220px 1fr 1fr;
    }
    .workspace.editor-hidden { grid-template-rows: 0px 1fr 1fr; }
    .editor-pane {
      border-right: none;
      border-bottom: 1px solid var(--border);
    }
    .preview-pane + .preview-pane {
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
      <span class="tag">3-WAY · RUST / BLOOD / MOONBIT</span>
    </div>

    <div class="controls">
      <div class="control-group">
        <label for="preset">Doc</label>
        <select id="preset">
          <option value="quick-starter">Quick 1-Page Starter</option>
          <option value="01-magazine-essay">01 · Magazine Essay (11p)</option>
          <option value="02-academic-paper">02 · Academic Paper (11p, math + BibTeX)</option>
          <option value="03-magpie-anthology">03 · Magpie Anthology (41p, TOC + notes)</option>
          <option value="04-stress-tables-math">04 · Stress Tables &amp; Math (20p)</option>
        </select>
      </div>

      <div class="control-group">
        <label for="left-engine">Left</label>
        <select id="left-engine"></select>
      </div>

      <div class="control-group">
        <label for="right-engine">Right</label>
        <select id="right-engine"></select>
      </div>

      <div class="segmented" role="group" aria-label="Cache mode">
        <button id="cache-stateless" class="active" type="button" title="Stateless /compile with comemo::evict(0) every run">Stateless (Cold)</button>
        <button id="cache-live-do" type="button" title="Durable Object TypstSessionDO with Source::replace + evict(max_age) (default 1)">Live Edit (DO Warm)</button>
      </div>

      <div class="session-bar hidden" id="session-bar">
        <span class="session-id-pill" id="session-id-label">sess</span>
        <div class="control-group" title="comemo::evict(max_age) retention depth in TypstSessionDO (1 = lowest 128 MB DO memory &amp; fewest recycles; 2 = survives 1 syntax error; 10 = desktop watch default)">
          <label>Cache depth</label>
          <div class="segmented" role="group" aria-label="DO cache depth">
            <button id="evict-1" class="active-do" type="button" data-evict="1">1</button>
            <button id="evict-2" type="button" data-evict="2">2</button>
            <button id="evict-10" type="button" data-evict="10">10</button>
          </div>
        </div>
        <button id="reset-cache-btn" class="subtle" type="button" title="Run evict(0) and reset DO Source state on both engines">Reset Cache</button>
      </div>

      <div class="segmented" role="group" aria-label="Render scope">
        <button id="fmt-svg-pages" class="active" type="button" title="Stream all pages one by one as NDJSON">All Pages (Streamed)</button>
        <button id="fmt-svg-page" type="button" title="Compile full doc, render only 1 visible page SVG">Single Page</button>
        <button id="fmt-pdf" type="button" title="Full PDF export">PDF</button>
      </div>

      <div class="page-picker hidden" id="page-picker" title="1-based page number to render in Single Page mode">
        <button id="page-prev" type="button" aria-label="Previous page">◀</button>
        <input id="page-input" type="number" min="1" value="1" />
        <span class="of-total" id="page-total">/ 1</span>
        <button id="page-next" type="button" aria-label="Next page">▶</button>
      </div>

      <div class="segmented" role="group" aria-label="Execution mode">
        <button id="mode-parallel" class="active" type="button" title="Call both Service Bindings concurrently">Parallel</button>
        <button id="mode-seq" type="button" title="Call Left then Right sequentially (?mode=seq)">Seq</button>
      </div>

      <label class="toggle-label" title="Automatically recompile 250ms after you stop typing">
        <input id="auto-compile" type="checkbox" />
        Auto-compile (250ms)
      </label>

      <label class="toggle-label" title="Synchronize vertical scrolling between preview panes">
        <input id="sync-scroll" type="checkbox" checked />
        Sync scroll
      </label>

      <button id="toggle-editor" type="button">Hide Editor</button>

      <span class="spacer"></span>

      <button id="compile-btn" class="primary" type="button">
        <span id="compile-btn-label">Compile</span>
        <span class="kbd">⌘↵</span>
      </button>
    </div>
  </header>

  <section class="bench-bar" aria-live="polite">
    <div class="metric-card" id="metrics-left">
      <span class="metric-engine" id="ml-name">Left</span>
      <span class="pill neutral">Ready</span>
    </div>

    <div class="center-verdict">
      <div class="speedup-badge" id="verdict-speedup">Ready</div>
      <div class="parity-badge" id="verdict-parity">Press Compile or ⌘↵</div>
    </div>

    <div class="metric-card" id="metrics-right">
      <span class="metric-engine" id="mr-name">Right</span>
      <span class="pill neutral">Ready</span>
    </div>
  </section>

  <main class="workspace" id="workspace">
    <section class="editor-pane">
      <div class="pane-header">
        <span>Typst Source</span>
        <span class="sub" id="source-meta">0 chars</span>
      </div>
      <textarea id="source" spellcheck="false"></textarea>
    </section>

    <section class="preview-pane">
      <div class="pane-header">
        <span id="left-pane-title">Left Output</span>
        <div class="preview-actions" id="left-actions"></div>
      </div>
      <div class="preview-scroll" id="left-scroll">
        <div class="empty-state">Waiting for first compilation…</div>
      </div>
    </section>

    <section class="preview-pane">
      <div class="pane-header">
        <span id="right-pane-title">Right Output</span>
        <div class="preview-actions" id="right-actions"></div>
      </div>
      <div class="preview-scroll" id="right-scroll">
        <div class="empty-state">Waiting for first compilation…</div>
      </div>
    </section>
  </main>
</div>

<script>
const BOOTSTRAP = ${bootstrap};

function makeSessionId() {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return "arena-" + Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}

const state = {
  format: "svg-pages",
  cacheMode: "stateless",
  evictMaxAge: 1,
  sessionId: makeSessionId(),
  pageIndex: 0,
  totalPages: 1,
  mode: "parallel",
  compiling: false,
  pendingCompile: false,
  debounceTimer: null,
  blobUrls: [],
  editorHidden: false,
};

const els = {
  preset: document.getElementById("preset"),
  leftEngine: document.getElementById("left-engine"),
  rightEngine: document.getElementById("right-engine"),
  cacheStateless: document.getElementById("cache-stateless"),
  cacheLiveDo: document.getElementById("cache-live-do"),
  sessionBar: document.getElementById("session-bar"),
  sessionIdLabel: document.getElementById("session-id-label"),
  evict1: document.getElementById("evict-1"),
  evict2: document.getElementById("evict-2"),
  evict10: document.getElementById("evict-10"),
  resetCacheBtn: document.getElementById("reset-cache-btn"),
  fmtSvgPages: document.getElementById("fmt-svg-pages"),
  fmtSvgPage: document.getElementById("fmt-svg-page"),
  fmtPdf: document.getElementById("fmt-pdf"),
  pagePicker: document.getElementById("page-picker"),
  pagePrev: document.getElementById("page-prev"),
  pageInput: document.getElementById("page-input"),
  pageTotal: document.getElementById("page-total"),
  pageNext: document.getElementById("page-next"),
  modeParallel: document.getElementById("mode-parallel"),
  modeSeq: document.getElementById("mode-seq"),
  autoCompile: document.getElementById("auto-compile"),
  syncScroll: document.getElementById("sync-scroll"),
  toggleEditor: document.getElementById("toggle-editor"),
  compileBtn: document.getElementById("compile-btn"),
  compileBtnLabel: document.getElementById("compile-btn-label"),
  source: document.getElementById("source"),
  sourceMeta: document.getElementById("source-meta"),
  workspace: document.getElementById("workspace"),
  metricsLeft: document.getElementById("metrics-left"),
  metricsRight: document.getElementById("metrics-right"),
  verdictSpeedup: document.getElementById("verdict-speedup"),
  verdictParity: document.getElementById("verdict-parity"),
  leftPaneTitle: document.getElementById("left-pane-title"),
  rightPaneTitle: document.getElementById("right-pane-title"),
  leftActions: document.getElementById("left-actions"),
  rightActions: document.getElementById("right-actions"),
  leftScroll: document.getElementById("left-scroll"),
  rightScroll: document.getElementById("right-scroll"),
};

function populateEngineSelect(selectEl, selectedId) {
  selectEl.innerHTML = "";
  for (const eng of BOOTSTRAP.engines) {
    const opt = document.createElement("option");
    opt.value = eng.id;
    opt.textContent = eng.available ? eng.label : eng.label + " (not deployed)";
    opt.disabled = !eng.available;
    if (eng.id === selectedId) opt.selected = true;
    selectEl.appendChild(opt);
  }
}

populateEngineSelect(els.leftEngine, BOOTSTRAP.defaultLeft);
populateEngineSelect(els.rightEngine, BOOTSTRAP.defaultRight);
els.source.value = BOOTSTRAP.starterSource;
els.sessionIdLabel.textContent = "#" + state.sessionId.slice(-6);
updateSourceMeta();

function updateSourceMeta() {
  const len = els.source.value.length;
  const lines = els.source.value.split("\\n").length;
  els.sourceMeta.textContent = lines + " lines · " + (len / 1024).toFixed(1) + " KB";
}

function updatePagePickerUi() {
  els.pagePicker.classList.toggle("hidden", state.format !== "svg-page");
  els.pageInput.max = String(Math.max(1, state.totalPages));
  els.pageInput.value = String(state.pageIndex + 1);
  els.pageTotal.textContent = "/ " + state.totalPages;
}

function clearBlobUrls() {
  for (const u of state.blobUrls) URL.revokeObjectURL(u);
  state.blobUrls = [];
}

function fmtBytesMB(b) {
  return (b / 1048576).toFixed(1);
}

function fmtKB(b) {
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

function renderMetricsCard(cardEl, side, isWinner) {
  cardEl.classList.remove("winner", "failed");
  if (!side.ok) {
    cardEl.classList.add("failed");
    cardEl.innerHTML =
      '<span class="metric-engine">' + escapeHtml(side.label) + '</span>' +
      '<span class="pill err">HTTP ' + side.status + ' Error</span>' +
      '<div class="metric-item"><span class="k">Wall</span><span class="v">' + side.wallMs.toFixed(0) + ' ms</span></div>';
    return;
  }

  if (isWinner) cardEl.classList.add("winner");

  const evictTag = side.evictMaxAge !== null && side.evictMaxAge !== undefined
    ? " · evict(" + side.evictMaxAge + ")"
    : "";
  let statusPill = "";
  if (side.cacheMode === "warm-incremental") {
    statusPill = '<span class="pill do-warm" title="Durable Object warm comemo incremental rebuild">WARM DO · #' + side.sessionEdits + evictTag + '</span>';
  } else if (side.cacheMode === "cold-session") {
    statusPill = '<span class="pill cold" title="First compile populating DO comemo cache">COLD DO · #' + side.sessionEdits + evictTag + '</span>';
  } else if (side.cold || (side.initMs !== null && side.initMs > 0)) {
    statusPill = '<span class="pill cold">COLD +' + (side.initMs ?? 0).toFixed(0) + 'ms</span>';
  } else {
    statusPill = '<span class="pill warm">STATELESS</span>';
  }

  const memText = side.engine === "mbt-js"
    ? "V8 Heap"
    : side.engine === "mbt-wasm-gc"
      ? fmtBytesMB(side.wasmMemBefore) + "→" + fmtBytesMB(side.wasmMemAfter) + " MB lin*"
      : fmtBytesMB(side.wasmMemBefore) + "→" + fmtBytesMB(side.wasmMemAfter) + " MB";

  const memTitle = side.engine === "mbt-wasm-gc"
    ? "Linear staging memory only (stays 1.4 MB when streaming per-page!); WasmGC objects live on V8 heap"
    : "WASM linear memory before → after compile";

  const hasInnerClock = side.compileMs !== null && side.compileMs > 0;
  let timingHtml = "";
  if (hasInnerClock) {
    const hasRender = side.renderMs !== null && side.renderMs > 0;
    const renderVal = hasRender
      ? side.renderMs.toFixed(1) + " ms"
      : side.streamed
        ? Math.max(0, side.wallMs - side.compileMs).toFixed(1) + " ms*"
        : "0.0 ms";
    timingHtml =
      '<div class="metric-item" title="Typst layout/eval time (X-Compile-Ms)"><span class="k">Layout</span><span class="v">' + side.compileMs.toFixed(1) + ' ms</span></div>' +
      '<div class="metric-item" title="SVG/PDF export time (X-Render-Ms)"><span class="k">Render</span><span class="v">' + renderVal + '</span></div>' +
      '<div class="metric-item" title="End-to-end RTT"><span class="k">RTT</span><span class="v">' + side.wallMs.toFixed(0) + ' ms</span></div>';
  } else {
    timingHtml =
      '<div class="metric-item" title="Service-binding round-trip on Cloudflare edge (Workers freezes synchronous performance.now() for Spectre mitigation; authoritative CPU is in logs.workersLogs)"><span class="k">Edge RTT</span><span class="v">' + side.wallMs.toFixed(0) + ' ms</span></div>';
  }

  const pagesVal =
    side.effectiveFormat === "svg-page" && side.pageIndex !== null
      ? "p." + (side.pageIndex + 1) + "/" + side.pages
      : String(side.pages) + (side.streamed ? " str" : "");

  cardEl.innerHTML =
    '<span class="metric-engine">' + escapeHtml(side.label) + '</span>' +
    timingHtml +
    statusPill +
    '<div class="metric-item" title="' + escapeHtml(memTitle) + '"><span class="k">WASM Mem</span><span class="v">' + memText + '</span></div>' +
    '<div class="metric-item"><span class="k">Pages</span><span class="v">' + pagesVal + '</span></div>' +
    '<div class="metric-item"><span class="k">Output</span><span class="v">' + fmtKB(side.outBytes) + '</span></div>';
}

function base64ToUint8Array(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function extractSvgAspectRatio(svgStr) {
  const head = svgStr.slice(0, 400);
  const vb = head.match(/viewBox="\\s*[-0-9.]+\\s+[-0-9.]+\\s+([0-9.]+)\\s+([0-9.]+)\\s*"/);
  if (vb) {
    const w = parseFloat(vb[1]);
    const h = parseFloat(vb[2]);
    if (w > 0 && h > 0) return w + " / " + h;
  }
  const wm = head.match(/\\bwidth="([0-9.]+)/);
  const hm = head.match(/\\bheight="([0-9.]+)/);
  if (wm && hm) {
    const w = parseFloat(wm[1]);
    const h = parseFloat(hm[1]);
    if (w > 0 && h > 0) return w + " / " + h;
  }
  return null;
}

function renderSideOutput(scrollEl, actionsEl, titleEl, side) {
  const modeTag = side.effectiveFormat === "svg-pages"
    ? "Streamed SVG"
    : side.effectiveFormat === "svg-page"
      ? "Page " + ((side.pageIndex ?? 0) + 1) + " SVG"
      : side.effectiveFormat.toUpperCase();

  titleEl.textContent = side.label + (side.ok ? " · " + side.pages + "p · " + modeTag : " · Failed");
  actionsEl.innerHTML = "";
  scrollEl.innerHTML = "";

  if (!side.ok) {
    const box = document.createElement("div");
    box.className = "error-box";
    box.innerHTML =
      '<div class="title">' + escapeHtml(side.label) + ' failed (HTTP ' + side.status + ')</div>' +
      escapeHtml(side.error || "Unknown error");
    scrollEl.appendChild(box);
    return;
  }

  if (Array.isArray(side.svgPages) && side.svgPages.length > 0) {
    const dlBtn = document.createElement("button");
    dlBtn.type = "button";
    dlBtn.textContent = "Download PDF";
    dlBtn.addEventListener("click", async () => {
      const origText = dlBtn.textContent;
      dlBtn.disabled = true;
      dlBtn.textContent = "Exporting PDF…";
      try {
        const res = await fetch("/api/pdf", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            engine: side.engine,
            source: els.source.value,
            cacheMode: state.cacheMode,
            evictMaxAge: state.cacheMode === "live-do" ? state.evictMaxAge : undefined,
            sessionId: state.cacheMode === "live-do" ? state.sessionId : undefined,
            includeCorpusAssets: els.preset.value !== "quick-starter",
          }),
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.error || "PDF export failed (HTTP " + res.status + ")");
        }
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "typst-" + side.engine + ".pdf";
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
      } catch (err) {
        alert(err && err.message ? err.message : String(err));
      } finally {
        dlBtn.disabled = false;
        dlBtn.textContent = origText;
      }
    });
    actionsEl.appendChild(dlBtn);

    const stage = document.createElement("div");
    stage.className = "svg-stage";

    for (let i = 0; i < side.svgPages.length; i++) {
      const svgStr = side.svgPages[i];
      const pageBlob = new Blob([svgStr], { type: "image/svg+xml;charset=utf-8" });
      const pageUrl = URL.createObjectURL(pageBlob);
      state.blobUrls.push(pageUrl);

      const card = document.createElement("div");
      card.className = "svg-page-card";

      const img = document.createElement("img");
      img.className = "svg-page-img";
      img.decoding = "async";
      const ratio = extractSvgAspectRatio(svgStr);
      if (ratio) img.style.aspectRatio = ratio;
      img.src = pageUrl;
      img.alt = side.label + " page " + (side.pageIndex !== null ? side.pageIndex + 1 : i + 1);
      if (i > 2) img.loading = "lazy";
      card.appendChild(img);

      if (!side.svgMerged) {
        const badge = document.createElement("span");
        badge.className = "svg-page-num";
        const displayNum = side.pageIndex !== null ? side.pageIndex + 1 : i + 1;
        badge.textContent = "p." + displayNum + " / " + side.pages;
        card.appendChild(badge);
      }

      stage.appendChild(card);
    }

    scrollEl.appendChild(stage);
    return;
  }

  if (side.effectiveFormat === "pdf" && typeof side.pdfBase64 === "string") {
    const pdfBytes = base64ToUint8Array(side.pdfBase64);
    const pdfBlob = new Blob([pdfBytes], { type: "application/pdf" });
    const pdfUrl = URL.createObjectURL(pdfBlob);
    state.blobUrls.push(pdfUrl);

    const dl = document.createElement("a");
    dl.href = pdfUrl;
    dl.download = "typst-" + side.engine + ".pdf";
    dl.textContent = "Download PDF";
    actionsEl.appendChild(dl);

    const open = document.createElement("a");
    open.href = pdfUrl;
    open.target = "_blank";
    open.rel = "noopener";
    open.textContent = "Open ↗";
    actionsEl.appendChild(open);

    const iframe = document.createElement("iframe");
    iframe.className = "pdf-frame";
    iframe.src = pdfUrl;
    scrollEl.appendChild(iframe);
  }
}

async function runCompile(opts = {}) {
  if (state.compiling) {
    state.pendingCompile = true;
    return;
  }
  state.compiling = true;
  state.pendingCompile = false;
  els.compileBtn.disabled = true;
  els.compileBtnLabel.innerHTML = '<span class="spinner"></span> Compiling…';
  els.verdictSpeedup.textContent = "Running…";
  els.verdictParity.textContent =
    (state.cacheMode === "live-do" ? "DO Warm · evict(" + state.evictMaxAge + ")" : "Stateless") +
    " · " +
    (state.mode === "seq" ? "Sequential" : "Parallel");
  els.verdictParity.className = "parity-badge";

  try {
    const qs = state.mode === "seq" ? "?mode=seq" : "";
    const res = await fetch("/api/compile" + qs, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: els.source.value,
        format: state.format,
        page: state.pageIndex,
        left: els.leftEngine.value,
        right: els.rightEngine.value,
        cacheMode: state.cacheMode,
        evictMaxAge: state.cacheMode === "live-do" ? state.evictMaxAge : undefined,
        sessionId: state.cacheMode === "live-do" ? state.sessionId : undefined,
        reset: opts.reset === true,
        includeCorpusAssets: els.preset.value !== "quick-starter",
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "Arena HTTP " + res.status);
    }

    const detectedPages = Math.max(
      1,
      data.left.ok ? data.left.pages : 0,
      data.right.ok ? data.right.pages : 0,
    );
    state.totalPages = detectedPages;
    if (state.pageIndex >= state.totalPages) {
      state.pageIndex = Math.max(0, state.totalPages - 1);
    }
    updatePagePickerUi();

    const leftWon = data.speedup && data.speedup.fasterSide === "left";
    const rightWon = data.speedup && data.speedup.fasterSide === "right";

    renderMetricsCard(els.metricsLeft, data.left, leftWon);
    renderMetricsCard(els.metricsRight, data.right, rightWon);

    if (data.speedup) {
      els.verdictSpeedup.textContent = data.speedup.label;
    } else if (data.left.ok && !data.right.ok) {
      els.verdictSpeedup.textContent = "Left succeeded · Right failed";
    } else if (!data.left.ok && data.right.ok) {
      els.verdictSpeedup.textContent = "Right succeeded · Left failed";
    } else {
      els.verdictSpeedup.textContent = "Both failed";
    }

    if (data.parity.pagesMatch === true) {
      const ident = data.parity.byteIdentical ? " · Byte-identical ✓" : "";
      const scopeTxt =
        state.format === "svg-page"
          ? "Page " + (state.pageIndex + 1) + "/" + data.left.pages
          : data.left.pages + "/" + data.right.pages + " pages";
      els.verdictParity.textContent = scopeTxt + " match ✓" + ident;
      els.verdictParity.className = "parity-badge ok";
    } else if (data.parity.pagesMatch === false) {
      els.verdictParity.textContent = "Page mismatch: " + data.left.pages + " vs " + data.right.pages;
      els.verdictParity.className = "parity-badge bad";
    } else {
      els.verdictParity.textContent = "Check inline error pane";
      els.verdictParity.className = "parity-badge bad";
    }

    clearBlobUrls();
    renderSideOutput(els.leftScroll, els.leftActions, els.leftPaneTitle, data.left);
    renderSideOutput(els.rightScroll, els.rightActions, els.rightPaneTitle, data.right);
  } catch (err) {
    els.verdictSpeedup.textContent = "Request Error";
    els.verdictParity.textContent = err.message || String(err);
    els.verdictParity.className = "parity-badge bad";
  } finally {
    state.compiling = false;
    els.compileBtn.disabled = false;
    els.compileBtnLabel.textContent = "Compile";
    if (state.pendingCompile) {
      state.pendingCompile = false;
      runCompile();
    }
  }
}

// Event listeners
els.source.addEventListener("input", () => {
  updateSourceMeta();
  if (els.autoCompile.checked) {
    if (state.debounceTimer) clearTimeout(state.debounceTimer);
    state.debounceTimer = setTimeout(() => {
      state.debounceTimer = null;
      runCompile();
    }, 250);
  }
});

els.preset.addEventListener("change", async () => {
  const id = els.preset.value;
  els.compileBtn.disabled = true;
  els.compileBtnLabel.textContent = "Loading…";
  try {
    const res = await fetch("/api/preset/" + encodeURIComponent(id));
    const data = await res.json();
    if (res.ok && typeof data.source === "string") {
      els.source.value = data.source;
      state.pageIndex = 0;
      updateSourceMeta();
      updatePagePickerUi();
    }
  } finally {
    els.compileBtn.disabled = false;
    els.compileBtnLabel.textContent = "Compile";
  }
  runCompile();
});

function setCacheMode(mode) {
  state.cacheMode = mode;
  els.cacheStateless.classList.toggle("active", mode === "stateless");
  els.cacheLiveDo.classList.toggle("active-do", mode === "live-do");
  els.sessionBar.classList.toggle("hidden", mode !== "live-do");
}

els.cacheStateless.addEventListener("click", () => {
  if (state.cacheMode === "stateless") return;
  setCacheMode("stateless");
  runCompile();
});

els.cacheLiveDo.addEventListener("click", () => {
  if (state.cacheMode === "live-do") return;
  setCacheMode("live-do");
  runCompile();
});

els.resetCacheBtn.addEventListener("click", () => {
  runCompile({ reset: true });
});

function setEvictMaxAge(age) {
  state.evictMaxAge = age;
  els.evict1.classList.toggle("active-do", age === 1);
  els.evict2.classList.toggle("active-do", age === 2);
  els.evict10.classList.toggle("active-do", age === 10);
}

for (const [btn, age] of [[els.evict1, 1], [els.evict2, 2], [els.evict10, 10]]) {
  btn.addEventListener("click", () => {
    if (state.evictMaxAge === age) return;
    setEvictMaxAge(age);
    runCompile();
  });
}

function setFormat(fmt) {
  state.format = fmt;
  els.fmtSvgPages.classList.toggle("active", fmt === "svg-pages");
  els.fmtSvgPage.classList.toggle("active", fmt === "svg-page");
  els.fmtPdf.classList.toggle("active", fmt === "pdf");
  updatePagePickerUi();
}

els.fmtSvgPages.addEventListener("click", () => {
  if (state.format === "svg-pages") return;
  setFormat("svg-pages");
  runCompile();
});

els.fmtSvgPage.addEventListener("click", () => {
  if (state.format === "svg-page") return;
  setFormat("svg-page");
  runCompile();
});

els.fmtPdf.addEventListener("click", () => {
  if (state.format === "pdf") return;
  setFormat("pdf");
  runCompile();
});

els.pagePrev.addEventListener("click", () => {
  if (state.pageIndex <= 0) return;
  state.pageIndex -= 1;
  updatePagePickerUi();
  runCompile();
});

els.pageNext.addEventListener("click", () => {
  if (state.pageIndex + 1 >= state.totalPages) return;
  state.pageIndex += 1;
  updatePagePickerUi();
  runCompile();
});

els.pageInput.addEventListener("change", () => {
  const v = parseInt(els.pageInput.value, 10);
  if (Number.isFinite(v)) {
    state.pageIndex = Math.max(0, Math.min(state.totalPages - 1, v - 1));
    updatePagePickerUi();
    runCompile();
  }
});

els.modeParallel.addEventListener("click", () => {
  state.mode = "parallel";
  els.modeParallel.classList.add("active");
  els.modeSeq.classList.remove("active");
});

els.modeSeq.addEventListener("click", () => {
  state.mode = "seq";
  els.modeSeq.classList.add("active");
  els.modeParallel.classList.remove("active");
});

els.leftEngine.addEventListener("change", () => runCompile());
els.rightEngine.addEventListener("change", () => runCompile());
els.compileBtn.addEventListener("click", () => runCompile());

els.toggleEditor.addEventListener("click", () => {
  state.editorHidden = !state.editorHidden;
  els.workspace.classList.toggle("editor-hidden", state.editorHidden);
  els.toggleEditor.textContent = state.editorHidden ? "Show Editor" : "Hide Editor";
});

window.addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
    e.preventDefault();
    runCompile();
  }
});

// Smooth bidirectional scroll sync without ping-pong fighting.
// Tracks the active user-driven leader pane so consecutive 120Hz trackpad/wheel
// events flow through immediately, while programmatic echoes on the follower are ignored.
(function setupSyncScroll(leftEl, rightEl) {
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

  function syncFrom(src, dst) {
    if (!els.syncScroll.checked) return;
    const expected = expectedTop.get(src);
    if (expected !== undefined && Math.abs(src.scrollTop - expected) <= 1.5 && leader === dst) {
      expectedTop.delete(src);
      return;
    }
    if (leader && leader !== src) return;
    claimLeader(src);

    const maxSrc = src.scrollHeight - src.clientHeight;
    const maxDst = dst.scrollHeight - dst.clientHeight;
    const targetTop =
      maxSrc > 0 && maxDst > 0
        ? (src.scrollTop / maxSrc) * maxDst
        : src.scrollTop;

    if (Math.abs(dst.scrollTop - targetTop) > 0.5) {
      expectedTop.set(dst, targetTop);
      dst.scrollTop = targetTop;
    }
  }

  for (const [el, other] of [[leftEl, rightEl], [rightEl, leftEl]]) {
    el.addEventListener("wheel", () => claimLeader(el), { passive: true });
    el.addEventListener("touchstart", () => claimLeader(el), { passive: true });
    el.addEventListener("pointerdown", () => claimLeader(el), { passive: true });
    el.addEventListener("scroll", () => syncFrom(el, other), { passive: true });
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
})(els.leftScroll, els.rightScroll);

// Initial compile on load
runCompile();
</script>
</body>
</html>`;
}

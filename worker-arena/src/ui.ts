import type { EngineId } from "./index";

export interface UiEngineOption {
  id: EngineId;
  label: string;
  shortLabel: string;
  accent: string;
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

  const barsHtml = opts.engines
    .map(
      (e) => `
      <div class="bar-row" id="barrow-${e.id}" style="--eng: ${e.accent};">
        <div class="bar-head">
          <span class="bar-label"><span class="dot"></span>${e.label}</span>
          <span class="bar-value" id="barval-${e.id}">Waiting…</span>
        </div>
        <div class="bar-track">
          <div class="bar-fill" id="barfill-${e.id}"></div>
        </div>
      </div>`,
    )
    .join("");

  const headersHtml = opts.engines
    .map(
      (e) => `
      <div class="col-header" id="hdr-${e.id}" style="--eng: ${e.accent};">
        <span class="dot"></span>
        <span class="col-title">${e.label}</span>
        <span class="col-sha" id="sha-${e.id}"></span>
        <span class="pill neutral" id="status-${e.id}">Waiting</span>
      </div>`,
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
    background: var(--stage);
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
    padding: 8px 16px;
    background: var(--surface);
    border-bottom: 1px solid var(--border);
    flex-shrink: 0;
    z-index: 20;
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
    transition: background 120ms ease, border-color 120ms ease, transform 120ms ease;
  }

  select:hover, button:hover { border-color: #78716c; }
  button:active { transform: scale(0.98); }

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

  button.results-pill {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    font-family: var(--mono);
    font-size: 11.5px;
    font-weight: 600;
    padding: 4px 11px;
    border-radius: 999px;
    background: var(--surface-muted);
    border: 1px solid var(--border-strong);
    color: var(--ink);
    font-variant-numeric: tabular-nums;
  }

  button.results-pill:hover {
    background: #e4e1d9;
  }

  .spacer { flex: 1; }

  .repo-link {
    font-size: 11.5px;
    color: var(--ink-muted);
    text-decoration: none;
    border-left: 1px solid var(--border);
    padding-left: 10px;
  }

  .repo-link:hover { color: var(--ink); text-decoration: underline; }

  /* Centered Race & Timing Bar-Chart Modal */
  .modal-backdrop {
    position: fixed;
    inset: 0;
    z-index: 50;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 20px;
    background: rgba(15, 23, 42, 0.42);
    backdrop-filter: blur(4px);
    -webkit-backdrop-filter: blur(4px);
    opacity: 1;
    transition: opacity 160ms ease;
  }

  .modal-backdrop.hidden {
    opacity: 0;
    pointer-events: none;
  }

  .modal-card {
    width: 100%;
    max-width: 560px;
    background: var(--surface);
    border: 1px solid var(--border-strong);
    border-radius: 12px;
    box-shadow: 0 20px 50px rgba(15, 23, 42, 0.25);
    padding: 20px 22px 18px;
    display: flex;
    flex-direction: column;
    gap: 16px;
    font-variant-numeric: tabular-nums;
    transform: translateY(0) scale(1);
    transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  .modal-backdrop.hidden .modal-card {
    transform: translateY(8px) scale(0.98);
  }

  .modal-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
  }

  .modal-title {
    margin: 0;
    font-size: 16px;
    font-weight: 700;
    letter-spacing: -0.015em;
  }

  .modal-sub {
    margin-top: 2px;
    font-size: 12px;
    color: var(--ink-muted);
    font-family: var(--mono);
  }

  .modal-close-x {
    border: none;
    background: transparent;
    color: var(--ink-muted);
    font-size: 18px;
    line-height: 1;
    padding: 4px 6px;
    border-radius: 6px;
  }

  .modal-close-x:hover {
    background: var(--surface-muted);
    color: var(--ink);
  }

  .bar-chart {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .bar-row {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .bar-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .bar-label {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    font-size: 13px;
    font-weight: 600;
    color: var(--ink);
  }

  .bar-row.winner .bar-label {
    font-weight: 700;
  }

  .bar-value {
    font-family: var(--mono);
    font-size: 12.5px;
    font-weight: 600;
    color: var(--ink);
  }

  .bar-row.running .bar-value {
    color: var(--ink-muted);
  }

  .bar-row.winner .bar-value {
    color: var(--ok);
    font-weight: 700;
  }

  .bar-row.failed .bar-value {
    color: var(--err);
  }

  .bar-track {
    height: 22px;
    background: #eceae4;
    border-radius: 6px;
    overflow: hidden;
  }

  .bar-fill {
    height: 100%;
    width: 100%;
    background: var(--eng);
    border-radius: 6px;
    transform-origin: left center;
    transform: scaleX(0);
    will-change: transform;
  }

  .bar-row.running .bar-fill {
    opacity: 0.45;
  }

  .bar-row.failed .bar-fill {
    background: var(--err);
    opacity: 0.35;
  }

  .modal-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding-top: 12px;
    border-top: 1px solid var(--border);
  }

  .modal-verdict {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .verdict-parity {
    font-size: 12.5px;
    font-weight: 700;
    color: var(--ink-muted);
  }

  .verdict-parity.ok { color: var(--ok); }
  .verdict-parity.bad { color: var(--err); }

  .verdict-meta {
    font-family: var(--mono);
    font-size: 11px;
    color: var(--ink-muted);
  }

  .modal-actions {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  /* Single native compositor-thread scroller across all 3 columns */
  .stage-scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
    overscroll-behavior: contain;
    position: relative;
  }

  .col-headers-sticky {
    position: sticky;
    top: 0;
    z-index: 10;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    background: var(--surface);
    border-bottom: 1px solid var(--border-strong);
    box-shadow: 0 1px 3px rgba(15, 23, 42, 0.08);
  }

  .col-header {
    background: var(--surface);
    border-top: 3px solid var(--eng);
    padding: 6px 12px;
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
  }

  .col-header + .col-header {
    border-left: 1px solid var(--border-strong);
  }

  .col-header.winner {
    background: #f0fdf4;
  }

  .col-header.failed {
    background: #fef2f2;
  }

  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--eng);
    flex-shrink: 0;
  }

  .col-title {
    font-weight: 700;
    font-size: 12.5px;
    letter-spacing: -0.01em;
    white-space: nowrap;
  }

  .col-sha {
    font-family: var(--mono);
    font-size: 10.5px;
    color: var(--ink-muted);
    margin-right: auto;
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
    flex-shrink: 0;
  }

  .pill.neutral { background: var(--surface-muted); color: var(--ink-muted); }
  .pill.warm { background: var(--ok-bg); color: var(--ok); }
  .pill.cold { background: var(--warn-bg); color: var(--warn); }
  .pill.err { background: var(--err-bg); color: var(--err); }

  /* Aligned 3-column page rows inside the single native scroller */
  .pages-grid {
    display: flex;
    flex-direction: column;
    padding-bottom: 24px;
  }

  .page-row {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    contain: layout style;
  }

  .page-cell {
    padding: 12px 14px 2px;
    min-width: 0;
    display: flex;
    justify-content: center;
  }

  .page-cell + .page-cell {
    border-left: 1px solid var(--border-strong);
  }

  .page-card {
    position: relative;
    width: 100%;
    max-width: 780px;
    background: #fff;
    border-radius: 3px;
    box-shadow: 0 1px 4px rgba(15, 23, 42, 0.16);
    overflow: hidden;
    contain: strict;
  }

  .page-canvas {
    width: 100%;
    height: 100%;
    display: block;
    background: #fff;
  }

  .page-badge {
    position: absolute;
    top: 7px;
    right: 8px;
    font-family: var(--mono);
    font-size: 10px;
    font-weight: 600;
    padding: 1px 6px;
    border-radius: 999px;
    background: rgba(24, 24, 27, 0.62);
    color: #fff;
    pointer-events: none;
  }

  .page-placeholder {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    color: #64748b;
    font-size: 12px;
    font-weight: 500;
    background: #f8fafc;
    transition: opacity 120ms ease;
  }

  .page-placeholder.hidden {
    opacity: 0;
    pointer-events: none;
  }

  .error-box {
    background: var(--err-bg);
    border: 1px solid #fca5a5;
    color: #7f1d1d;
    border-radius: 8px;
    padding: 14px 16px;
    width: 100%;
    max-width: 620px;
    font-family: var(--mono);
    font-size: 11.5px;
    white-space: pre-wrap;
    word-break: break-word;
    align-self: start;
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

  @media (max-width: 960px) {
    .col-sha { display: none; }
    .page-cell { padding: 8px 6px 2px; }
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

      <button id="rerun-btn" class="primary" type="button">Compile</button>

      <span class="spacer"></span>

      <button id="open-results-btn" class="results-pill" type="button" title="Show timing bar chart">
        <span id="pill-summary">Compiling…</span>
      </button>

      <a class="repo-link" href="https://github.com/jmorrell/typst-workers-bench" target="_blank" rel="noopener">Benchmarks ↗</a>
    </div>
  </header>

  <div class="stage-scroll" id="stage-scroll">
    <div class="col-headers-sticky">${headersHtml}
    </div>
    <main class="pages-grid" id="pages-grid"></main>
  </div>
</div>

<!-- Centered Compile Progress & Timing Bar Chart Modal -->
<div class="modal-backdrop" id="results-modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
  <div class="modal-card">
    <div class="modal-header">
      <div>
        <h2 class="modal-title" id="modal-title">Compiling on Cloudflare Edge…</h2>
        <div class="modal-sub" id="modal-sub">Waiting for Rust, Blood, and MoonBit</div>
      </div>
      <button class="modal-close-x" id="modal-close-x" type="button" aria-label="Close">×</button>
    </div>

    <div class="bar-chart">${barsHtml}
    </div>

    <div class="modal-footer">
      <div class="modal-verdict">
        <span class="verdict-parity" id="verdict-parity">0/3 finished</span>
        <span class="verdict-meta" id="verdict-meta">Edge compile RTT (TTFB)</span>
      </div>
      <div class="modal-actions">
        <button id="modal-rerun-btn" type="button">Re-run</button>
        <button id="modal-view-btn" class="primary" type="button">View Output</button>
      </div>
    </div>
  </div>
</div>

<script>
const BOOTSTRAP = ${bootstrap};
const REDUCED_MOTION = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// Inline Web Worker: splits a Typst merged SVG off the main thread into
// individual per-page SVGs with subsetted <defs>, avoiding 113k-node Blink stalls.
const WORKER_SRC = \`
function splitMergedSvg(svg) {
  const firstGt = svg.indexOf(">");
  const rootOpen = svg.slice(0, firstGt + 1);
  const defsStart = svg.indexOf("<defs");
  const defsEnd = defsStart >= 0 ? svg.lastIndexOf("</defs>") : -1;
  const bodyEnd = defsStart >= 0 ? defsStart : svg.lastIndexOf("</svg>");
  const body = svg.slice(firstGt + 1, bodyEnd);

  let pageW = 612, pageH = 792;
  const mBg = body.slice(0, 220).match(/^<path\\\\b[^>]*\\\\bd="M 0 0v ([0-9.]+)h ([0-9.]+)v /);
  if (mBg) {
    pageH = Number(mBg[1]);
    pageW = Number(mBg[2]);
  } else {
    const mVb = rootOpen.match(/viewBox="\\\\s*0\\\\s+0\\\\s+([0-9.]+)\\\\s+([0-9.]+)\\\\s*"/);
    if (mVb) { pageW = Number(mVb[1]); pageH = Number(mVb[2]); }
  }

  const defsMap = new Map();
  if (defsStart >= 0 && defsEnd > defsStart) {
    const defsInner = svg.slice(svg.indexOf(">", defsStart) + 1, defsEnd);
    let depth = 0, i = 0, start = 0;
    const n = defsInner.length;
    while (i < n) {
      if (defsInner.charCodeAt(i) === 60) {
        if (defsInner.charCodeAt(i + 1) === 47) {
          const gt = defsInner.indexOf(">", i + 2);
          if (gt < 0) break;
          depth--;
          i = gt + 1;
          if (depth === 0) {
            const chunk = defsInner.slice(start, i);
            const idm = chunk.slice(0, 160).match(/\\\\bid="([^"]+)"/);
            if (idm) defsMap.set(idm[1], chunk);
          }
          continue;
        }
        const gt = defsInner.indexOf(">", i + 1);
        if (gt < 0) break;
        const selfClose = defsInner.charCodeAt(gt - 1) === 47;
        if (depth === 0) start = i;
        if (!selfClose) depth++;
        i = gt + 1;
        if (depth === 0) {
          const chunk = defsInner.slice(start, i);
          const idm = chunk.slice(0, 160).match(/\\\\bid="([^"]+)"/);
          if (idm) defsMap.set(idm[1], chunk);
        }
      } else {
        const next = defsInner.indexOf("<", i + 1);
        if (next < 0) break;
        i = next;
      }
    }
  }

  const pageSlices = [];
  let depth = 0, i = 0;
  const bn = body.length;
  let curPageStart = -1;
  let curPageOpenEnd = -1;

  while (i < bn) {
    if (body.charCodeAt(i) === 60) {
      if (body.charCodeAt(i + 1) === 47) {
        const gt = body.indexOf(">", i + 2);
        if (gt < 0) break;
        depth--;
        if (depth === 0 && curPageStart >= 0) {
          pageSlices.push(body.slice(curPageOpenEnd, i));
          curPageStart = -1;
        }
        i = gt + 1;
        continue;
      }
      const gt = body.indexOf(">", i + 1);
      if (gt < 0) break;
      const selfClose = body.charCodeAt(gt - 1) === 47;
      if (depth === 0 && !selfClose && body.charCodeAt(i + 1) === 103 && body.charCodeAt(i + 2) === 32) {
        const tag = body.slice(i, gt + 1);
        const mTr = tag.match(/^<g transform="translate\\\\(0 ([0-9.]+)\\\\)">$/);
        if (mTr && Number(mTr[1]) >= pageH) {
          if (pageSlices.length === 0) {
            pageSlices.push(body.slice(0, i));
          }
          curPageStart = i;
          curPageOpenEnd = gt + 1;
        }
      }
      if (!selfClose) depth++;
      i = gt + 1;
    } else {
      const next = body.indexOf("<", i + 1);
      if (next < 0) break;
      i = next;
    }
  }
  if (pageSlices.length === 0) {
    pageSlices.push(body);
  }

  const pageHeader = '<svg viewBox="0 0 ' + pageW + ' ' + pageH + '" width="' + pageW + 'pt" height="' + pageH + 'pt" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:h5="http://www.w3.org/1999/xhtml">';
  const refRe = /(?:xlink:href|href)="#([^"]+)"|url\\\\(#([^)]+)\\\\)/g;
  const blobs = [];

  for (let p = 0; p < pageSlices.length; p++) {
    const pBody = pageSlices[p];
    const used = new Set();
    let m;
    refRe.lastIndex = 0;
    while ((m = refRe.exec(pBody)) !== null) {
      used.add(m[1] || m[2]);
    }
    let defsOut = "";
    if (used.size > 0 && defsMap.size > 0) {
      const parts = [];
      for (const id of used) {
        const d = defsMap.get(id);
        if (d) parts.push(d);
      }
      defsOut = "<defs>" + parts.join("") + "</defs>";
    }
    blobs.push(new Blob([pageHeader, pBody, defsOut, "</svg>"], { type: "image/svg+xml;charset=utf-8" }));
  }
  return { pageW, pageH, blobs };
}

const decoder = new TextDecoder();
self.onmessage = (e) => {
  const { id, buf } = e.data;
  try {
    const svg = decoder.decode(buf);
    const out = splitMergedSvg(svg);
    self.postMessage({ id, ok: true, pageW: out.pageW, pageH: out.pageH, blobs: out.blobs });
  } catch (err) {
    self.postMessage({ id, ok: false, error: err && err.message ? err.message : String(err) });
  }
};
\`;

const splitterWorker = new Worker(URL.createObjectURL(new Blob([WORKER_SRC], { type: "application/javascript" })));
let splitSeq = 0;
const splitResolvers = new Map();
splitterWorker.onmessage = (e) => {
  const { id, ...rest } = e.data;
  const resolve = splitResolvers.get(id);
  if (resolve) {
    splitResolvers.delete(id);
    resolve(rest);
  }
};

function splitSvgOffThread(buf) {
  return new Promise((resolve) => {
    const id = ++splitSeq;
    splitResolvers.set(id, resolve);
    splitterWorker.postMessage({ id, buf }, [buf]);
  });
}

const els = {
  preset: document.getElementById("preset"),
  rerunBtn: document.getElementById("rerun-btn"),
  openResultsBtn: document.getElementById("open-results-btn"),
  pillSummary: document.getElementById("pill-summary"),
  modal: document.getElementById("results-modal"),
  modalTitle: document.getElementById("modal-title"),
  modalSub: document.getElementById("modal-sub"),
  modalCloseX: document.getElementById("modal-close-x"),
  modalRerunBtn: document.getElementById("modal-rerun-btn"),
  modalViewBtn: document.getElementById("modal-view-btn"),
  verdictParity: document.getElementById("verdict-parity"),
  verdictMeta: document.getElementById("verdict-meta"),
  stageScroll: document.getElementById("stage-scroll"),
  pagesGrid: document.getElementById("pages-grid"),
  headers: Object.fromEntries(BOOTSTRAP.engines.map((e) => [e.id, document.getElementById("hdr-" + e.id)])),
  statuses: Object.fromEntries(BOOTSTRAP.engines.map((e) => [e.id, document.getElementById("status-" + e.id)])),
  shas: Object.fromEntries(BOOTSTRAP.engines.map((e) => [e.id, document.getElementById("sha-" + e.id)])),
  barRows: Object.fromEntries(BOOTSTRAP.engines.map((e) => [e.id, document.getElementById("barrow-" + e.id)])),
  barFills: Object.fromEntries(BOOTSTRAP.engines.map((e) => [e.id, document.getElementById("barfill-" + e.id)])),
  barVals: Object.fromEntries(BOOTSTRAP.engines.map((e) => [e.id, document.getElementById("barval-" + e.id)])),
};

const state = {
  runSeq: 0,
  runStartTs: 0,
  barRafId: null,
  controller: null,
  results: new Map(),
  enginePages: new Map(),
  cells: new Map(),
  visibleRows: new Set(),
  pageCount: 0,
  pageW: 612,
  pageH: 792,
  renderBusy: false,
  renderScheduled: false,
  rowObserver: null,
};

function fmtSize(b) {
  if (b >= 1048576) return (b / 1048576).toFixed(2) + " MB";
  return (b / 1024).toFixed(1) + " KB";
}

function fmtMs(ms) {
  if (ms >= 1000) return (ms / 1000).toFixed(2) + " s";
  return Math.round(ms) + " ms";
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function openModal() {
  els.modal.classList.remove("hidden");
}

function closeModal() {
  els.modal.classList.add("hidden");
}

function updateBarChart(nowTs) {
  const allDone = state.results.size === BOOTSTRAP.engines.length;
  const elapsed = Math.max(0, (nowTs ?? performance.now()) - state.runStartTs);

  let maxMs = 0;
  let fastestId = null;
  let fastestMs = Infinity;
  let okCount = 0;

  for (const e of BOOTSTRAP.engines) {
    const r = state.results.get(e.id);
    if (r) {
      const ms = r.ok ? r.effectiveMs : r.ttfbMs;
      if (ms > maxMs) maxMs = ms;
      if (r.ok) {
        okCount++;
        if (ms < fastestMs) {
          fastestMs = ms;
          fastestId = e.id;
        }
      }
    } else if (!REDUCED_MOTION) {
      if (elapsed > maxMs) maxMs = elapsed;
    }
  }

  const scaleMax = allDone ? Math.max(1, maxMs) : Math.max(1200, maxMs * 1.15);

  for (const e of BOOTSTRAP.engines) {
    const row = els.barRows[e.id];
    const fill = els.barFills[e.id];
    const val = els.barVals[e.id];
    const r = state.results.get(e.id);

    row.classList.remove("running", "winner", "failed");

    if (!r) {
      row.classList.add("running");
      if (REDUCED_MOTION) {
        fill.style.transform = "scaleX(0)";
        val.textContent = "Compiling…";
      } else {
        const frac = Math.min(1, Math.max(0.015, elapsed / scaleMax));
        fill.style.transform = "scaleX(" + frac.toFixed(4) + ")";
        val.textContent = fmtMs(elapsed) + "…";
      }
      continue;
    }

    if (!r.ok) {
      row.classList.add("failed");
      const frac = Math.min(1, Math.max(0.02, r.ttfbMs / scaleMax));
      fill.style.transform = "scaleX(" + frac.toFixed(4) + ")";
      val.textContent = "HTTP " + r.status + " (" + fmtMs(r.ttfbMs) + ")";
      continue;
    }

    const isWinner = allDone && okCount >= 2 && e.id === fastestId;
    if (isWinner) row.classList.add("winner");
    const frac = Math.min(1, Math.max(0.02, r.effectiveMs / scaleMax));
    fill.style.transform = "scaleX(" + frac.toFixed(4) + ")";
    const rel = allDone && !isWinner && fastestMs > 0
      ? " (" + (r.effectiveMs / fastestMs).toFixed(2) + "×)"
      : isWinner
        ? " · fastest ★"
        : "";
    val.textContent = fmtMs(r.effectiveMs) + rel;
  }
}

function startBarTicker(runSeq) {
  stopBarTicker();
  if (REDUCED_MOTION) {
    updateBarChart();
    return;
  }
  function tick(now) {
    if (runSeq !== state.runSeq) return;
    updateBarChart(now);
    if (state.results.size < BOOTSTRAP.engines.length) {
      state.barRafId = requestAnimationFrame(tick);
    } else {
      state.barRafId = null;
    }
  }
  state.barRafId = requestAnimationFrame(tick);
}

function stopBarTicker() {
  if (state.barRafId !== null) {
    cancelAnimationFrame(state.barRafId);
    state.barRafId = null;
  }
}

function buildSkeletonGrid(pageCount, pageW, pageH) {
  if (state.rowObserver) state.rowObserver.disconnect();
  state.cells.clear();
  state.visibleRows.clear();
  state.pageCount = pageCount;
  state.pageW = pageW;
  state.pageH = pageH;
  els.pagesGrid.innerHTML = "";

  const ratio = pageW + " / " + pageH;
  const frag = document.createDocumentFragment();

  for (let p = 0; p < pageCount; p++) {
    const row = document.createElement("div");
    row.className = "page-row";
    row.dataset.page = String(p);

    for (const eng of BOOTSTRAP.engines) {
      const cell = document.createElement("div");
      cell.className = "page-cell";
      cell.dataset.engine = eng.id;

      const card = document.createElement("div");
      card.className = "page-card";
      card.style.aspectRatio = ratio;

      const canvas = document.createElement("canvas");
      canvas.className = "page-canvas";
      card.appendChild(canvas);

      const placeholder = document.createElement("div");
      placeholder.className = "page-placeholder";
      placeholder.innerHTML = p === 0 ? '<span class="spinner"></span> Compiling…' : "Page " + (p + 1);
      card.appendChild(placeholder);

      const badge = document.createElement("span");
      badge.className = "page-badge";
      badge.textContent = "p." + (p + 1) + " / " + pageCount;
      card.appendChild(badge);

      cell.appendChild(card);
      row.appendChild(cell);

      state.cells.set(eng.id + ":" + p, {
        engineId: eng.id,
        pageIdx: p,
        cell,
        card,
        canvas,
        placeholder,
        renderedWidth: 0,
        status: "empty",
      });
    }

    frag.appendChild(row);
  }

  els.pagesGrid.appendChild(frag);

  state.rowObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const p = Number(entry.target.dataset.page);
        if (entry.isIntersecting) {
          state.visibleRows.add(p);
        } else {
          state.visibleRows.delete(p);
        }
      }
      evictDistantCanvases();
      scheduleRenderPump();
    },
    { root: els.stageScroll, rootMargin: "1400px 0px" },
  );

  for (const row of els.pagesGrid.children) {
    state.rowObserver.observe(row);
  }
}

function updateGridAspectRatio(pageW, pageH) {
  if (Math.abs(pageW - state.pageW) < 0.5 && Math.abs(pageH - state.pageH) < 0.5) return;
  state.pageW = pageW;
  state.pageH = pageH;
  const ratio = pageW + " / " + pageH;
  for (const rec of state.cells.values()) {
    rec.card.style.aspectRatio = ratio;
  }
}

function evictDistantCanvases() {
  if (state.visibleRows.size === 0) return;
  let minVis = Infinity, maxVis = -Infinity;
  for (const p of state.visibleRows) {
    if (p < minVis) minVis = p;
    if (p > maxVis) maxVis = p;
  }
  for (const rec of state.cells.values()) {
    if (rec.status === "done" && (rec.pageIdx < minVis - 5 || rec.pageIdx > maxVis + 5)) {
      rec.canvas.width = 0;
      rec.canvas.height = 0;
      rec.renderedWidth = 0;
      rec.status = "empty";
      rec.placeholder.textContent = "Page " + (rec.pageIdx + 1);
      rec.placeholder.classList.remove("hidden");
    }
  }
}

function pickNextRenderTask() {
  if (state.visibleRows.size === 0) return null;
  const sortedRows = Array.from(state.visibleRows).sort((a, b) => a - b);
  for (const p of sortedRows) {
    for (const eng of BOOTSTRAP.engines) {
      const ep = state.enginePages.get(eng.id);
      if (!ep || p >= ep.blobs.length) continue;
      const rec = state.cells.get(eng.id + ":" + p);
      if (!rec || rec.status === "rendering") continue;
      const targetCssW = Math.max(200, Math.round(rec.card.clientWidth));
      if (rec.status === "empty" || Math.abs(rec.renderedWidth - targetCssW) > 40) {
        return { rec, ep, targetCssW };
      }
    }
  }
  return null;
}

function scheduleRenderPump() {
  if (state.renderBusy || state.renderScheduled) return;
  state.renderScheduled = true;
  requestAnimationFrame(() => {
    state.renderScheduled = false;
    pumpOnePage();
  });
}

async function pumpOnePage() {
  if (state.renderBusy) return;
  const task = pickNextRenderTask();
  if (!task) return;

  const { rec, ep, targetCssW } = task;
  const runSeq = state.runSeq;
  rec.status = "rendering";
  state.renderBusy = true;

  const blob = ep.blobs[rec.pageIdx];
  const blobUrl = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = blobUrl;
    if (typeof img.decode === "function") {
      await img.decode();
    } else {
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = reject;
      });
    }
    if (runSeq !== state.runSeq) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pxW = Math.round(targetCssW * dpr);
    const pxH = Math.round(pxW * (ep.pageH / ep.pageW));

    rec.canvas.width = pxW;
    rec.canvas.height = pxH;
    const ctx = rec.canvas.getContext("2d", { alpha: false });
    if (ctx) {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, pxW, pxH);
      ctx.drawImage(img, 0, 0, pxW, pxH);
    }
    rec.renderedWidth = targetCssW;
    rec.status = "done";
    rec.placeholder.classList.add("hidden");
  } catch {
    if (runSeq === state.runSeq) {
      rec.status = "empty";
    }
  } finally {
    URL.revokeObjectURL(blobUrl);
    state.renderBusy = false;
    if (runSeq === state.runSeq && pickNextRenderTask()) {
      scheduleRenderPump();
    }
  }
}

function renderColumnHeader(engine, r) {
  const hdr = els.headers[engine.id];
  const st = els.statuses[engine.id];
  const shaEl = els.shas[engine.id];

  if (!r.ok) {
    hdr.classList.add("failed");
    st.className = "pill err";
    st.textContent = "HTTP " + r.status;
    shaEl.textContent = "";
    return;
  }

  if (r.cold || r.initMs > 0) {
    st.className = "pill cold";
    st.textContent = r.initMs > 0 ? "COLD +" + r.initMs.toFixed(0) + "ms" : "COLD";
  } else {
    st.className = "pill warm";
    st.textContent = "WARM";
  }
  shaEl.textContent = r.sha256 ? r.sha256.slice(0, 8) : "";
  shaEl.title = r.sha256 ? "SVG SHA-256: " + r.sha256 : "";
}

function updateVerdict() {
  const total = BOOTSTRAP.engines.length;
  const done = state.results.size;
  const okResults = [];

  for (const e of BOOTSTRAP.engines) {
    els.headers[e.id].classList.remove("winner");
    const r = state.results.get(e.id);
    if (r && r.ok) okResults.push({ engine: e, r });
  }

  updateBarChart();

  if (done < total) {
    els.modalTitle.textContent = "Compiling on Cloudflare Edge…";
    els.modalSub.textContent = "Waiting for all 3 engines (" + done + "/" + total + " done)";
    els.verdictParity.className = "verdict-parity";
    els.verdictParity.textContent = done + "/" + total + " finished";
    els.pillSummary.textContent = "Compiling (" + done + "/" + total + ")…";
    return;
  }

  stopBarTicker();

  if (okResults.length === 0) {
    els.modalTitle.textContent = "All 3 compiles failed";
    els.modalSub.textContent = "Check individual error panes";
    els.verdictParity.className = "verdict-parity bad";
    els.verdictParity.textContent = "0/3 succeeded";
    els.pillSummary.textContent = "Results · 0/3 ok";
    return;
  }

  okResults.sort((a, b) => a.r.effectiveMs - b.r.effectiveMs);
  const fastest = okResults[0];
  els.headers[fastest.engine.id].classList.add("winner");

  if (okResults.length >= 2) {
    const second = okResults[1];
    const ratio = (second.r.effectiveMs / Math.max(1, fastest.r.effectiveMs)).toFixed(2);
    els.modalTitle.textContent = fastest.engine.label + " finished first (" + ratio + "×)";
  } else {
    els.modalTitle.textContent = fastest.engine.label + " finished";
  }

  const presetMeta = BOOTSTRAP.presets.find((p) => p.id === els.preset.value);
  els.modalSub.textContent =
    (presetMeta ? presetMeta.label + " · " : "") + "Edge compile RTT (TTFB, lower is faster)";
  els.verdictMeta.textContent =
    fastest.r.pages + " pages · " + fmtSize(fastest.r.outBytes) + " SVG";

  if (okResults.length === total) {
    const hashes = new Set(okResults.map((x) => x.r.sha256).filter(Boolean));
    const pages = new Set(okResults.map((x) => x.r.pages));
    if (hashes.size === 1 && pages.size === 1) {
      els.verdictParity.className = "verdict-parity ok";
      els.verdictParity.textContent = "3/3 Byte-identical ✓";
      els.pillSummary.textContent = "Chart · " + fastest.engine.shortLabel + " " + fmtMs(fastest.r.effectiveMs) + " · 3/3 ✓";
    } else if (pages.size === 1) {
      els.verdictParity.className = "verdict-parity bad";
      els.verdictParity.textContent = "SVG hash differs";
      els.pillSummary.textContent = "Chart · Hash differs";
    } else {
      els.verdictParity.className = "verdict-parity bad";
      els.verdictParity.textContent = "Page count mismatch";
      els.pillSummary.textContent = "Chart · Page mismatch";
    }
  } else {
    els.verdictParity.className = "verdict-parity bad";
    els.verdictParity.textContent = okResults.length + "/" + total + " succeeded";
    els.pillSummary.textContent = "Chart · " + okResults.length + "/" + total + " ok";
  }
}

function showColumnError(engine, status, message) {
  const firstRec = state.cells.get(engine.id + ":0");
  if (firstRec) {
    firstRec.cell.innerHTML =
      '<div class="error-box"><div class="title">' + escapeHtml(engine.label) +
      (status ? ' failed (HTTP ' + status + ')' : ' request error') + '</div>' +
      escapeHtml(message) + '</div>';
  }
}

async function compileEngine(engine, presetId, runSeq, signal) {
  const t0 = performance.now();
  try {
    const res = await fetch(
      "/api/compile/" + encodeURIComponent(engine.id) + "?preset=" + encodeURIComponent(presetId),
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ preset: presetId }),
        signal,
      },
    );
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
      renderColumnHeader(engine, result);
      showColumnError(engine, res.status, result.error);
      updateVerdict();
      return;
    }

    const buf = await res.arrayBuffer();
    const clientMs = performance.now() - t0;
    if (runSeq !== state.runSeq) return;

    const compileMs = Number(res.headers.get("x-compile-ms")) || 0;
    const initMs = Number(res.headers.get("x-init-ms")) || 0;
    const cold = res.headers.get("x-cold") === "1";
    const pages = Number(res.headers.get("x-pages")) || 0;
    const outBytes = Number(res.headers.get("x-out-bytes")) || buf.byteLength;
    const sha256 = res.headers.get("x-sha256");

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

    state.results.set(engine.id, result);
    renderColumnHeader(engine, result);
    updateVerdict();

    const split = await splitSvgOffThread(buf);
    if (runSeq !== state.runSeq) return;

    if (!split.ok) {
      showColumnError(engine, 0, "SVG split failed: " + split.error);
      return;
    }

    if (split.blobs.length !== state.pageCount) {
      buildSkeletonGrid(split.blobs.length, split.pageW, split.pageH);
    } else {
      updateGridAspectRatio(split.pageW, split.pageH);
    }

    state.enginePages.set(engine.id, {
      pageW: split.pageW,
      pageH: split.pageH,
      blobs: split.blobs,
    });

    const rec0 = state.cells.get(engine.id + ":0");
    if (rec0 && rec0.status === "empty") {
      rec0.placeholder.textContent = "Rendering…";
    }
    scheduleRenderPump();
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
    renderColumnHeader(engine, result);
    showColumnError(engine, 0, result.error);
    updateVerdict();
  }
}

async function runAll() {
  if (state.controller) state.controller.abort();
  state.controller = new AbortController();
  const runSeq = ++state.runSeq;
  state.runStartTs = performance.now();
  state.results.clear();
  state.enginePages.clear();

  const presetId = els.preset.value;
  const presetMeta = BOOTSTRAP.presets.find((p) => p.id === presetId) || BOOTSTRAP.presets[0];
  const isA4 = presetId === "04-stress-tables-math";

  els.rerunBtn.disabled = true;
  els.modalRerunBtn.disabled = true;
  els.modalTitle.textContent = "Compiling on Cloudflare Edge…";
  els.modalSub.textContent = presetMeta.label + " · Waiting for Rust, Blood, and MoonBit";
  els.verdictParity.className = "verdict-parity";
  els.verdictParity.textContent = "0/3 finished";
  els.verdictMeta.textContent = presetMeta.pages + " pages · Edge compile RTT (TTFB)";
  els.pillSummary.textContent = "Compiling (0/3)…";

  for (const engine of BOOTSTRAP.engines) {
    els.headers[engine.id].classList.remove("winner", "failed");
    els.statuses[engine.id].className = "pill neutral";
    els.statuses[engine.id].textContent = "Compiling…";
    els.shas[engine.id].textContent = "";
  }

  openModal();
  els.stageScroll.scrollTop = 0;
  buildSkeletonGrid(presetMeta.pages, isA4 ? 595.28 : 612, isA4 ? 841.89 : 792);
  startBarTicker(runSeq);

  await Promise.all(
    BOOTSTRAP.engines.map((engine) =>
      compileEngine(engine, presetId, runSeq, state.controller.signal),
    ),
  );

  if (runSeq === state.runSeq) {
    stopBarTicker();
    updateBarChart();
    els.rerunBtn.disabled = false;
    els.modalRerunBtn.disabled = false;
  }
}

els.preset.addEventListener("change", () => runAll());
els.rerunBtn.addEventListener("click", () => runAll());
els.modalRerunBtn.addEventListener("click", () => runAll());
els.openResultsBtn.addEventListener("click", () => openModal());
els.modalCloseX.addEventListener("click", () => closeModal());
els.modalViewBtn.addEventListener("click", () => closeModal());
els.modal.addEventListener("click", (e) => {
  if (e.target === els.modal) closeModal();
});
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeModal();
});

let resizeTimer = null;
window.addEventListener("resize", () => {
  if (resizeTimer) clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => scheduleRenderPump(), 150);
}, { passive: true });

runAll();
</script>
</body>
</html>`;
}

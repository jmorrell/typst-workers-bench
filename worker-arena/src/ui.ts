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

  const headersHtml = opts.engines
    .map(
      (e) => `
      <div class="col-header" id="hdr-${e.id}" style="--eng: ${e.accent};">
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
    padding: 9px 16px;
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
    padding: 8px 12px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-variant-numeric: tabular-nums;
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

  .col-title-row {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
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
    white-space: nowrap;
  }

  .col-bundle {
    font-family: var(--mono);
    font-size: 10.5px;
    color: var(--ink-muted);
    margin-right: auto;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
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
    min-width: 0;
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
    .col-bundle { display: none; }
    .col-metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); }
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

      <button id="rerun-btn" class="primary" type="button">Re-run</button>

      <span class="spacer"></span>

      <div class="verdict" aria-live="polite">
        <span class="verdict-speed" id="verdict-speed">Running…</span>
        <span class="verdict-parity" id="verdict-parity">0/3 finished</span>
      </div>

      <a class="repo-link" href="https://github.com/jmorrell/typst-workers-bench" target="_blank" rel="noopener">Benchmarks ↗</a>
    </div>
  </header>

  <div class="stage-scroll" id="stage-scroll">
    <div class="col-headers-sticky">${headersHtml}
    </div>
    <main class="pages-grid" id="pages-grid"></main>
  </div>
</div>

<script>
const BOOTSTRAP = ${bootstrap};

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
  verdictSpeed: document.getElementById("verdict-speed"),
  verdictParity: document.getElementById("verdict-parity"),
  stageScroll: document.getElementById("stage-scroll"),
  pagesGrid: document.getElementById("pages-grid"),
  headers: Object.fromEntries(BOOTSTRAP.engines.map((e) => [e.id, document.getElementById("hdr-" + e.id)])),
  statuses: Object.fromEntries(BOOTSTRAP.engines.map((e) => [e.id, document.getElementById("status-" + e.id)])),
  metrics: Object.fromEntries(BOOTSTRAP.engines.map((e) => [e.id, document.getElementById("metrics-" + e.id)])),
};

const state = {
  runSeq: 0,
  controller: null,
  results: new Map(),
  // Per-engine split page blobs: engineId -> { pageW, pageH, blobs }
  enginePages: new Map(),
  // Grid cells: key = engineId + ":" + pageIdx -> { card, canvas, placeholder, renderedWidth, state }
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

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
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
        status: "empty", // empty | rendering | done
      });
    }

    frag.appendChild(row);
  }

  els.pagesGrid.appendChild(frag);

  // Observe rows with generous vertical margin so pages rasterize just ahead of scroll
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
    // Yield to the next animation frame before rasterizing the next page
    if (runSeq === state.runSeq && pickNextRenderTask()) {
      scheduleRenderPump();
    }
  }
}

function renderColumnMetrics(engine, r) {
  const hdr = els.headers[engine.id];
  const metricsEl = els.metrics[engine.id];
  const st = els.statuses[engine.id];

  if (!r.ok) {
    hdr.classList.add("failed");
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
    els.headers[e.id].classList.remove("winner");
    const r = state.results.get(e.id);
    if (r && r.ok) okResults.push({ engine: e, r });
  }

  if (done < total) {
    els.verdictSpeed.textContent = "Running… (" + done + "/" + total + ")";
    els.verdictParity.className = "verdict-parity";
    els.verdictParity.textContent =
      okResults.length > 0
        ? okResults.map((x) => x.engine.shortLabel + " " + x.r.effectiveMs.toFixed(0) + "ms").join(" · ")
        : "Waiting on edge…";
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
  els.headers[fastest.engine.id].classList.add("winner");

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
      renderColumnMetrics(engine, result);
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
    renderColumnMetrics(engine, result);
    updateVerdict();

    // Split into per-page SVGs off the main thread so Blink never parses a 113k-node SVG at once
    const split = await splitSvgOffThread(buf);
    if (runSeq !== state.runSeq) return;

    if (!split.ok) {
      showColumnError(engine, 0, "SVG split failed: " + split.error);
      return;
    }

    if (split.blobs.length !== state.pageCount) {
      // Rebuild only if actual page count differs from preset metadata
      buildSkeletonGrid(split.blobs.length, split.pageW, split.pageH);
    } else {
      updateGridAspectRatio(split.pageW, split.pageH);
    }

    state.enginePages.set(engine.id, {
      pageW: split.pageW,
      pageH: split.pageH,
      blobs: split.blobs,
    });

    // Update page 0 placeholder text while waiting for its 1-frame canvas paint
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
    renderColumnMetrics(engine, result);
    showColumnError(engine, 0, result.error);
    updateVerdict();
  }
}

async function runAll() {
  if (state.controller) state.controller.abort();
  state.controller = new AbortController();
  const runSeq = ++state.runSeq;
  state.results.clear();
  state.enginePages.clear();

  const presetId = els.preset.value;
  const presetMeta = BOOTSTRAP.presets.find((p) => p.id === presetId) || BOOTSTRAP.presets[0];
  const isA4 = presetId === "04-stress-tables-math";

  els.rerunBtn.disabled = true;
  els.verdictSpeed.textContent = "Running… (0/3)";
  els.verdictParity.className = "verdict-parity";
  els.verdictParity.textContent = "Dispatching 3 parallel edge compiles…";

  for (const engine of BOOTSTRAP.engines) {
    els.headers[engine.id].classList.remove("winner", "failed");
    els.statuses[engine.id].className = "pill neutral";
    els.statuses[engine.id].textContent = "Compiling…";
  }

  els.stageScroll.scrollTop = 0;
  buildSkeletonGrid(presetMeta.pages, isA4 ? 595.28 : 612, isA4 ? 841.89 : 792);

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

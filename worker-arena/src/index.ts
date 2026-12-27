import { renderArenaHtml } from "./ui";

export type EngineId = "rust" | "blood" | "mbt-wasm" | "mbt-wasm-gc" | "mbt-js";
export type ArenaFormat = "svg-pages" | "svg-page" | "svg" | "pdf";
export type ArenaCacheMode = "stateless" | "live-do";
const DEFAULT_DO_EVICT_MAX_AGE = 1;

export interface FetcherBinding {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface ArenaEnv {
  ASSETS: FetcherBinding;
  RUST?: FetcherBinding;
  BLOOD?: FetcherBinding;
  MBT_WASM?: FetcherBinding;
  MBT_WASM_GC?: FetcherBinding;
  MBT_JS?: FetcherBinding;
}

export interface EngineMeta {
  id: EngineId;
  label: string;
  shortLabel: string;
  bindingKey: keyof Pick<ArenaEnv, "RUST" | "BLOOD" | "MBT_WASM" | "MBT_WASM_GC" | "MBT_JS">;
  runtimeNote: string;
  supportsStreaming: boolean;
  supportsLiveDo: boolean;
}

const ENGINES: readonly EngineMeta[] = [
  {
    id: "rust",
    label: "Rust WASM (typst 0.15)",
    shortLabel: "Rust WASM",
    bindingKey: "RUST",
    runtimeNote: "wasm32 linear memory (19.0 MiB raw / 7.6 MiB gz)",
    supportsStreaming: true,
    supportsLiveDo: true,
  },
  {
    id: "mbt-wasm-gc",
    label: "MoonBit WasmGC (wasm:js-string)",
    shortLabel: "MoonBit WasmGC",
    bindingKey: "MBT_WASM_GC",
    runtimeNote: "V8 WasmGC heap + JS string builtins (7.8 MiB raw / 4.2 MiB gz)",
    supportsStreaming: true,
    supportsLiveDo: true,
  },
  {
    id: "blood",
    label: "Blood WASM (typst-blood)",
    shortLabel: "Blood WASM",
    bindingKey: "BLOOD",
    runtimeNote: "Zero-GC freestanding wasm32, 0 imports (11.4 MiB raw / 4.2 MiB gz)",
    supportsStreaming: false,
    supportsLiveDo: false,
  },
  {
    id: "mbt-wasm",
    label: "MoonBit Linear WASM",
    shortLabel: "MoonBit WASM",
    bindingKey: "MBT_WASM",
    runtimeNote: "wasm32 linear memory (23.6 MiB raw / 5.3 MiB gz)",
    supportsStreaming: false,
    supportsLiveDo: false,
  },
  {
    id: "mbt-js",
    label: "MoonBit JS (ESM)",
    shortLabel: "MoonBit JS",
    bindingKey: "MBT_JS",
    runtimeNote: "Native V8 JS bundle (54.8 MiB raw / 6.9 MiB gz)",
    supportsStreaming: false,
    supportsLiveDo: false,
  },
];

const CORPUS_ASSET_NAMES = ["photo.jpg", "diagram.png", "chart.svg", "refs.bib"] as const;

export const QUICK_STARTER_TYP = `#set page(paper: "us-letter", margin: (x: 0.75in, y: 0.75in))
#set text(font: "Libertinus Serif", size: 10.5pt, fill: rgb("#18181b"))
#set par(justify: true, leading: 0.6em)

#align(center)[
  #text(size: 9pt, weight: "semibold", tracking: 0.14em, fill: rgb("#9a3412"))[
    CLOUDFLARE WORKERS · SIDE-BY-SIDE ARENA
  ]
  #v(4pt)
  #text(size: 21pt, weight: "bold")[Rust vs. MoonBit vs. Blood Typst]
  #v(2pt)
  #text(size: 10pt, style: "italic", fill: rgb("#52525b"))[
    Byte-identical Typst 0.15.1 compilation on Cloudflare Workers via Service Bindings
  ]
]

#line(length: 100%, stroke: 0.6pt + rgb("#d4d4d8"))
#v(6pt)

#columns(2, gutter: 18pt)[
  == Live Edge Compilation
  Both engines compile the exact same Typst source using the same 17 embedded fonts (Libertinus Serif, New Computer Modern, NewCM Math, and DejaVu Sans Mono) loaded from Workers Static Assets.

  Switch to *Live Edit (DO Warm)* + *Single Page* and enable *Auto-compile*, then load the 41-page Magpie Anthology and type anywhere to feel incremental \`Source::replace\` + \`evict(1)\` rebuilds live on Cloudflare edge.

  #block(
    fill: rgb("#f4f4f5"),
    stroke: (left: 2.5pt + rgb("#9a3412")),
    inset: 9pt,
    radius: 2pt,
  )[
    *Tip:* Press *Cmd/Ctrl + Enter* anytime to race both engines head-to-head via Cloudflare Service Bindings.
  ]

  == Mathematical Typesetting
  Consider the spectral norm of the optimal line-breaking operator $T_n$ on a paragraph of width $W$:
  $ norm(T_n f)_2 <= C dot (sum_(k=1)^n 1 / k^(2 alpha))^(1/2) integral_0^W abs(f'(x))^2 dif x $
  where $alpha > 1/2$ ensures convergence in bounded isolate memory.

  == Engine Comparison Matrix
  #table(
    columns: (1.2fr, auto, auto),
    inset: 6pt,
    stroke: 0.5pt + rgb("#d4d4d8"),
    fill: (_, y) => if y == 0 { rgb("#f4f4f5") } else { none },
    [*Target*], [*Memory*], [*Caching*],
    [Rust WASM], [Linear], [DO + \`comemo\`],
    [MoonBit WasmGC], [V8 GC], [DO + \`@library\`],
    [Blood WASM], [Zero-GC Linear], [Stateless],
    [MoonBit WASM], [Linear RC], [Stateless],
    [MoonBit JS], [V8 Heap], [Stateless],
  )

  #v(4pt)
  #text(font: "DejaVu Sans Mono", size: 8.5pt)[
    \`\`\`rust
    source.replace(&new_text);
    let doc = typst::compile::<PagedDocument>(&world);
    let svg = typst_svg::svg(&doc.pages()[page], &opts);
    comemo::evict(1);
    \`\`\`
  ]
]
`;

const PRESET_FILES: Record<string, string> = {
  "01-magazine-essay": "01-magazine-essay.typ",
  "02-academic-paper": "02-academic-paper.typ",
  "03-magpie-anthology": "03-magpie-anthology.typ",
  "04-stress-tables-math": "04-stress-tables-math.typ",
};

let cachedCorpusAssets: Promise<Record<string, string>> | null = null;

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    parts.push(String.fromCharCode(...chunk));
  }
  return btoa(parts.join(""));
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function getCorpusAssets(env: ArenaEnv): Promise<Record<string, string>> {
  if (!cachedCorpusAssets) {
    cachedCorpusAssets = Promise.all(
      CORPUS_ASSET_NAMES.map(async (name) => {
        const res = await env.ASSETS.fetch(new Request(`https://assets.local/assets/${name}`));
        if (!res.ok) {
          throw new Error(`failed to load arena corpus asset ${name}: HTTP ${res.status}`);
        }
        const bytes = new Uint8Array(await res.arrayBuffer());
        return [name, bytesToBase64(bytes)] as const;
      }),
    ).then((entries) => Object.fromEntries(entries));
  }
  return cachedCorpusAssets;
}

function resolveAvailableEngines(env: ArenaEnv) {
  return ENGINES.map((e) => ({
    id: e.id,
    label: e.label,
    shortLabel: e.shortLabel,
    runtimeNote: e.runtimeNote,
    supportsStreaming: e.supportsStreaming,
    supportsLiveDo: e.supportsLiveDo,
    available: Boolean(env[e.bindingKey]),
  }));
}

function getBinding(
  env: ArenaEnv,
  id: string,
): { meta: EngineMeta; binding: FetcherBinding } | null {
  const meta = ENGINES.find((e) => e.id === id);
  if (!meta) return null;
  const binding = env[meta.bindingKey];
  if (!binding) return null;
  return { meta, binding };
}

interface SideCompileResult {
  engine: string;
  label: string;
  ok: boolean;
  status: number;
  format: ArenaFormat;
  effectiveFormat: ArenaFormat;
  impl: string | null;
  cacheMode: string | null;
  sessionEdits: number;
  evictMaxAge: number | null;
  compileMs: number | null;
  renderMs: number | null;
  initMs: number | null;
  wallMs: number;
  cold: boolean;
  streamed: boolean;
  wasmMemBefore: number;
  wasmMemAfter: number;
  pages: number;
  pageIndex: number | null;
  outBytes: number;
  sha256: string | null;
  svgPages?: string[];
  svgMerged?: boolean;
  pdfBase64?: string;
  error?: string;
}

interface CompileDispatchOptions {
  source: string;
  format: ArenaFormat;
  page: number;
  assets: Record<string, string>;
  cacheMode: ArenaCacheMode;
  sessionId: string | null;
  evictMaxAge: number;
  reset: boolean;
}

async function compileOnBinding(
  env: ArenaEnv,
  engineId: string,
  opts: CompileDispatchOptions,
): Promise<SideCompileResult> {
  const meta = ENGINES.find((e) => e.id === engineId);
  const label = meta?.label ?? engineId;
  const resolved = getBinding(env, engineId);
  if (!resolved) {
    return {
      engine: engineId,
      label,
      ok: false,
      status: 503,
      format: opts.format,
      effectiveFormat: opts.format,
      impl: null,
      cacheMode: null,
      sessionEdits: 0,
      evictMaxAge: null,
      compileMs: null,
      renderMs: null,
      initMs: null,
      wallMs: 0,
      cold: false,
      streamed: false,
      wasmMemBefore: 0,
      wasmMemAfter: 0,
      pages: 0,
      pageIndex: null,
      outBytes: 0,
      sha256: null,
      error: `Engine "${engineId}" is not deployed or bound on Cloudflare edge.`,
    };
  }

  const useLiveDo = opts.cacheMode === "live-do" && Boolean(opts.sessionId) && resolved.meta.supportsLiveDo;
  const effectiveFormat: ArenaFormat =
    !resolved.meta.supportsStreaming && (opts.format === "svg-pages" || opts.format === "svg-page")
      ? "svg"
      : opts.format;

  const targetPath = useLiveDo
    ? `/session/${encodeURIComponent(opts.sessionId!)}/compile?format=${encodeURIComponent(effectiveFormat)}`
    : `/compile?format=${encodeURIComponent(effectiveFormat)}`;

  const payload: Record<string, unknown> = {
    doc: opts.source,
    format: effectiveFormat,
    assets: opts.assets,
  };
  if (effectiveFormat === "svg-page") {
    payload.page = opts.page;
    payload.clampPage = true;
  }
  if (useLiveDo) {
    payload.evictMaxAge = opts.evictMaxAge;
    if (opts.reset) {
      payload.reset = true;
    }
  }

  const t0 = performance.now();
  try {
    const res = await resolved.binding.fetch(
      new Request(`https://engine.internal${targetPath}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }),
    );
    const bytes = new Uint8Array(await res.arrayBuffer());
    const wallMs = +(performance.now() - t0).toFixed(2);

    const parseNum = (h: string | null): number | null => {
      if (h === null) return null;
      const n = Number(h);
      return Number.isFinite(n) ? n : null;
    };

    const impl = res.headers.get("x-impl");
    const cacheModeHeader =
      res.headers.get("x-cache-mode") ?? (useLiveDo ? "warm-incremental" : "stateless-cold");
    const sessionEdits = parseNum(res.headers.get("x-session-edits")) ?? 0;
    const evictMaxAgeHeader = parseNum(res.headers.get("x-evict-max-age"));
    const compileMs = parseNum(res.headers.get("x-compile-ms"));
    const renderMs = parseNum(res.headers.get("x-render-ms"));
    const initMs = parseNum(res.headers.get("x-init-ms"));
    const wasmMemBefore = parseNum(res.headers.get("x-wasm-mem-before")) ?? 0;
    const wasmMemAfter = parseNum(res.headers.get("x-wasm-mem-after")) ?? 0;
    const pages = parseNum(res.headers.get("x-pages")) ?? 0;
    const pageIndex = parseNum(res.headers.get("x-page-index"));
    const cold = res.headers.get("x-cold") === "1";
    const streamed = res.headers.get("x-streamed") === "1";

    if (res.status !== 200) {
      const rawErr = new TextDecoder().decode(bytes);
      let errorMsg = rawErr.slice(0, 800);
      try {
        const parsed = JSON.parse(rawErr) as { error?: string };
        if (typeof parsed.error === "string") errorMsg = parsed.error;
      } catch {
        if (/1102|exceeded resource|memory limit/i.test(rawErr)) {
          errorMsg = `Cloudflare Workers resource limit exceeded (HTTP ${res.status} / 1102 OOM or CPU): ${rawErr
            .replace(/<[^>]+>/g, " ")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 260)}`;
        } else {
          errorMsg = `HTTP ${res.status}: ${rawErr
            .replace(/<[^>]+>/g, " ")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 300)}`;
        }
      }
      return {
        engine: engineId,
        label,
        ok: false,
        status: res.status,
        format: opts.format,
        effectiveFormat,
        impl,
        cacheMode: cacheModeHeader,
        sessionEdits,
        evictMaxAge: evictMaxAgeHeader,
        compileMs,
        renderMs,
        initMs,
        wallMs,
        cold,
        streamed,
        wasmMemBefore,
        wasmMemAfter,
        pages,
        pageIndex,
        outBytes: bytes.byteLength,
        sha256: null,
        error: errorMsg,
      };
    }

    const digest = await sha256Hex(bytes);

    if (effectiveFormat === "svg-pages") {
      const text = new TextDecoder().decode(bytes);
      const lines = text.split("\n").filter((l) => l.trim().length > 0);
      const svgPages: string[] = [];
      for (const line of lines) {
        const parsed = JSON.parse(line) as { page: number; svg: string };
        svgPages.push(parsed.svg);
      }
      return {
        engine: engineId,
        label,
        ok: true,
        status: 200,
        format: opts.format,
        effectiveFormat,
        impl,
        cacheMode: cacheModeHeader,
        sessionEdits,
        evictMaxAge: evictMaxAgeHeader,
        compileMs,
        renderMs,
        initMs,
        wallMs,
        cold,
        streamed: true,
        wasmMemBefore,
        wasmMemAfter,
        pages: pages || svgPages.length,
        pageIndex: null,
        outBytes: bytes.byteLength,
        sha256: digest,
        svgPages,
        svgMerged: false,
      };
    }

    if (effectiveFormat === "svg-page" || effectiveFormat === "svg") {
      const svgText = new TextDecoder().decode(bytes);
      return {
        engine: engineId,
        label,
        ok: true,
        status: 200,
        format: opts.format,
        effectiveFormat,
        impl,
        cacheMode: cacheModeHeader,
        sessionEdits,
        evictMaxAge: evictMaxAgeHeader,
        compileMs,
        renderMs,
        initMs,
        wallMs,
        cold,
        streamed: false,
        wasmMemBefore,
        wasmMemAfter,
        pages,
        pageIndex: effectiveFormat === "svg-page" ? (pageIndex ?? opts.page) : null,
        outBytes: bytes.byteLength,
        sha256: digest,
        svgPages: [svgText],
        svgMerged: effectiveFormat === "svg",
      };
    }

    return {
      engine: engineId,
      label,
      ok: true,
      status: 200,
      format: opts.format,
      effectiveFormat,
      impl,
      cacheMode: cacheModeHeader,
      sessionEdits,
      compileMs,
      renderMs,
      initMs,
      wallMs,
      cold,
      streamed: false,
      wasmMemBefore,
      wasmMemAfter,
      pages,
      pageIndex: null,
      outBytes: bytes.byteLength,
      sha256: digest,
      pdfBase64: bytesToBase64(bytes),
    };
  } catch (err) {
    const wallMs = +(performance.now() - t0).toFixed(2);
    const msg = err instanceof Error ? err.message : String(err);
    return {
      engine: engineId,
      label,
      ok: false,
      status: 502,
      format: opts.format,
      effectiveFormat,
      impl: null,
      cacheMode: null,
      sessionEdits: 0,
      evictMaxAge: null,
      compileMs: null,
      renderMs: null,
      initMs: null,
      wallMs,
      cold: false,
      streamed: false,
      wasmMemBefore: 0,
      wasmMemAfter: 0,
      pages: 0,
      pageIndex: null,
      outBytes: 0,
      sha256: null,
      error: `Service binding call failed: ${msg}`,
    };
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export default {
  async fetch(request: Request, env: ArenaEnv): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
      const engines = resolveAvailableEngines(env);
      const defaultLeft: EngineId =
        engines.find((e) => e.id === "rust" && e.available)?.id ??
        engines.find((e) => e.available)?.id ??
        "rust";
      const defaultRight: EngineId =
        engines.find((e) => e.id === "mbt-wasm-gc" && e.available)?.id ??
        engines.find((e) => e.id === "mbt-wasm" && e.available)?.id ??
        defaultLeft;
      const html = renderArenaHtml({
        engines,
        defaultLeft,
        defaultRight,
        starterSource: QUICK_STARTER_TYP,
      });
      return new Response(html, {
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
        },
      });
    }

    if (request.method === "GET" && url.pathname === "/api/engines") {
      return Response.json({ engines: resolveAvailableEngines(env) });
    }

    if (request.method === "GET" && url.pathname === "/api/health") {
      const engines = resolveAvailableEngines(env);
      const checks = await Promise.all(
        engines.map(async (e) => {
          const resolved = getBinding(env, e.id);
          if (!resolved) {
            return { id: e.id, available: false, status: 503, error: "not bound" };
          }
          const t0 = performance.now();
          try {
            const res = await resolved.binding.fetch(new Request("https://engine.internal/health"));
            const body = await res.json().catch(() => null);
            return {
              id: e.id,
              available: true,
              status: res.status,
              wallMs: +(performance.now() - t0).toFixed(2),
              health: body,
            };
          } catch (err) {
            return {
              id: e.id,
              available: true,
              status: 502,
              wallMs: +(performance.now() - t0).toFixed(2),
              error: err instanceof Error ? err.message : String(err),
            };
          }
        }),
      );
      return Response.json({ ok: true, engines: checks });
    }

    if (request.method === "GET" && url.pathname.startsWith("/api/preset/")) {
      const id = url.pathname.slice("/api/preset/".length);
      if (id === "quick-starter") {
        return Response.json({ id, source: QUICK_STARTER_TYP, needsCorpusAssets: false });
      }
      const fileName = PRESET_FILES[id];
      if (!fileName) {
        return Response.json({ error: `unknown preset "${id}"` }, { status: 404 });
      }
      const res = await env.ASSETS.fetch(new Request(`https://assets.local/presets/${fileName}`));
      if (!res.ok) {
        return Response.json({ error: `failed to load preset ${id}` }, { status: 500 });
      }
      const source = await res.text();
      return Response.json({ id, source, needsCorpusAssets: true });
    }

    if (request.method === "POST" && url.pathname === "/api/session/reset") {
      let raw: unknown;
      try {
        raw = await request.json();
      } catch {
        return Response.json({ error: "invalid JSON body" }, { status: 400 });
      }
      if (!isRecord(raw) || typeof raw.sessionId !== "string" || !raw.sessionId.trim()) {
        return Response.json({ error: "missing string field `sessionId`" }, { status: 400 });
      }
      const sessionId = raw.sessionId.trim();
      const targets = [
        typeof raw.left === "string" ? raw.left : "rust",
        typeof raw.right === "string" ? raw.right : "mbt-wasm-gc",
      ];
      const uniqueTargets = [...new Set(targets)];
      const results = await Promise.all(
        uniqueTargets.map(async (id) => {
          const resolved = getBinding(env, id);
          if (!resolved || !resolved.meta.supportsLiveDo) {
            return { engine: id, reset: false, skipped: true };
          }
          const res = await resolved.binding.fetch(
            new Request(`https://engine.internal/session/${encodeURIComponent(sessionId)}/compile`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ reset: true }),
            }),
          );
          return { engine: id, status: res.status, reset: res.ok };
        }),
      );
      return Response.json({ ok: true, sessionId, results });
    }

    if (request.method === "POST" && url.pathname === "/api/pdf") {
      let raw: unknown;
      try {
        raw = await request.json();
      } catch {
        return Response.json({ error: "invalid JSON body" }, { status: 400 });
      }
      if (!isRecord(raw)) {
        return Response.json({ error: "body must be a JSON object" }, { status: 400 });
      }
      const source =
        typeof raw.source === "string" ? raw.source : typeof raw.doc === "string" ? raw.doc : null;
      if (source === null) {
        return Response.json({ error: "missing string field `source`" }, { status: 400 });
      }
      const engineId = typeof raw.engine === "string" ? raw.engine : "rust";
      const cacheMode: ArenaCacheMode = raw.cacheMode === "live-do" ? "live-do" : "stateless";
      const sessionId =
        typeof raw.sessionId === "string" && raw.sessionId.trim().length > 0
          ? raw.sessionId.trim()
          : null;
      const evictMaxAge =
        cacheMode === "live-do"
          ? typeof raw.evictMaxAge === "number" && Number.isInteger(raw.evictMaxAge)
            ? Math.max(0, Math.min(20, raw.evictMaxAge))
            : DEFAULT_DO_EVICT_MAX_AGE
          : 0;
      const needsAssets =
        raw.includeCorpusAssets === true || CORPUS_ASSET_NAMES.some((name) => source.includes(name));
      const assets: Record<string, string> = {};
      if (needsAssets) {
        Object.assign(assets, await getCorpusAssets(env));
      }
      if (isRecord(raw.assets)) {
        for (const [k, v] of Object.entries(raw.assets)) {
          if (typeof v === "string") assets[k] = v;
        }
      }

      const result = await compileOnBinding(env, engineId, {
        source,
        format: "pdf",
        page: 0,
        assets,
        cacheMode,
        sessionId,
        evictMaxAge,
        reset: false,
      });
      if (!result.ok || !result.pdfBase64) {
        return Response.json(
          { error: result.error || `PDF export failed (HTTP ${result.status})` },
          { status: result.status >= 400 ? result.status : 500 },
        );
      }
      const bin = atob(result.pdfBase64);
      const pdfBytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) pdfBytes[i] = bin.charCodeAt(i);
      return new Response(pdfBytes, {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="typst-${engineId}.pdf"`,
          "Cache-Control": "no-store",
        },
      });
    }

    if (request.method === "POST" && url.pathname === "/api/compile") {
      let raw: unknown;
      try {
        raw = await request.json();
      } catch {
        return Response.json({ error: "invalid JSON body" }, { status: 400 });
      }
      if (!isRecord(raw)) {
        return Response.json({ error: "body must be a JSON object" }, { status: 400 });
      }
      const source =
        typeof raw.source === "string" ? raw.source : typeof raw.doc === "string" ? raw.doc : null;
      if (source === null) {
        return Response.json({ error: "missing string field `source`" }, { status: 400 });
      }

      let format: ArenaFormat;
      if (
        raw.format === "pdf" ||
        raw.format === "svg" ||
        raw.format === "svg-pages" ||
        raw.format === "svg-page"
      ) {
        format = raw.format;
      } else {
        return Response.json(
          { error: 'field `format` must be "svg-pages", "svg-page", "svg", or "pdf"' },
          { status: 400 },
        );
      }

      const page =
        typeof raw.page === "number" && Number.isInteger(raw.page) && raw.page >= 0 ? raw.page : 0;
      const leftId = typeof raw.left === "string" ? raw.left : "rust";
      const rightId =
        typeof raw.right === "string" ? raw.right : env.MBT_WASM_GC ? "mbt-wasm-gc" : "mbt-wasm";
      const mode = url.searchParams.get("mode") === "seq" || raw.mode === "seq" ? "seq" : "parallel";
      const cacheMode: ArenaCacheMode = raw.cacheMode === "live-do" ? "live-do" : "stateless";
      const sessionId =
        typeof raw.sessionId === "string" && raw.sessionId.trim().length > 0
          ? raw.sessionId.trim()
          : null;
      const evictMaxAge =
        cacheMode === "live-do"
          ? typeof raw.evictMaxAge === "number" && Number.isInteger(raw.evictMaxAge)
            ? Math.max(0, Math.min(20, raw.evictMaxAge))
            : DEFAULT_DO_EVICT_MAX_AGE
          : 0;
      const reset = raw.reset === true;

      const needsAssets =
        raw.includeCorpusAssets === true || CORPUS_ASSET_NAMES.some((name) => source.includes(name));

      const assets: Record<string, string> = {};
      if (needsAssets) {
        Object.assign(assets, await getCorpusAssets(env));
      }
      if (isRecord(raw.assets)) {
        for (const [k, v] of Object.entries(raw.assets)) {
          if (typeof v === "string") assets[k] = v;
        }
      }

      // If either engine doesn't support per-page streaming (e.g., Blood, linear WASM, JS)
      // and the user requested all-pages SVG, dispatch merged `svg` to both sides so we get
      // apples-to-apples rendering and live byte-for-byte SHA-256 parity.
      const leftMeta = ENGINES.find((e) => e.id === leftId);
      const rightMeta = ENGINES.find((e) => e.id === rightId);
      const effectiveDispatchFormat: ArenaFormat =
        format === "svg-pages" &&
        ((leftMeta && !leftMeta.supportsStreaming) || (rightMeta && !rightMeta.supportsStreaming))
          ? "svg"
          : format;

      const dispatchOpts: CompileDispatchOptions = {
        source,
        format: effectiveDispatchFormat,
        page,
        assets,
        cacheMode,
        sessionId,
        evictMaxAge,
        reset,
      };

      let left: SideCompileResult;
      let right: SideCompileResult;
      if (mode === "seq") {
        left = await compileOnBinding(env, leftId, dispatchOpts);
        right = await compileOnBinding(env, rightId, dispatchOpts);
      } else {
        [left, right] = await Promise.all([
          compileOnBinding(env, leftId, dispatchOpts),
          compileOnBinding(env, rightId, dispatchOpts),
        ]);
      }

      const effectiveMs = (s: SideCompileResult): number | null => {
        if (!s.ok) return null;
        if (s.compileMs !== null && s.compileMs > 0) {
          return s.compileMs + (s.renderMs && s.renderMs > 0 ? s.renderMs : 0);
        }
        return s.wallMs > 0 ? s.wallMs : null;
      };
      const leftMs = effectiveMs(left);
      const rightMs = effectiveMs(right);

      let speedup: {
        fasterSide: "left" | "right" | "tie";
        ratio: number;
        label: string;
        basis: "compileMs" | "edgeWallMs";
      } | null = null;
      if (leftMs !== null && rightMs !== null) {
        const basis =
          left.compileMs && left.compileMs > 0 && right.compileMs && right.compileMs > 0
            ? "compileMs"
            : "edgeWallMs";
        const leftName = ENGINES.find((e) => e.id === left.engine)?.shortLabel ?? left.engine;
        const rightName = ENGINES.find((e) => e.id === right.engine)?.shortLabel ?? right.engine;
        if (Math.abs(leftMs - rightMs) < 1) {
          speedup = { fasterSide: "tie", ratio: 1, label: "Tie (~1.00×)", basis };
        } else if (leftMs < rightMs) {
          const ratio = +(rightMs / leftMs).toFixed(2);
          speedup = { fasterSide: "left", ratio, label: `${leftName} ${ratio}× faster`, basis };
        } else {
          const ratio = +(leftMs / rightMs).toFixed(2);
          speedup = { fasterSide: "right", ratio, label: `${rightName} ${ratio}× faster`, basis };
        }
      }

      const sameEffectiveFormat = left.effectiveFormat === right.effectiveFormat;
      const parity = {
        pagesMatch: left.ok && right.ok ? left.pages === right.pages : null,
        byteIdentical:
          left.ok &&
          right.ok &&
          sameEffectiveFormat &&
          left.sha256 !== null &&
          right.sha256 !== null
            ? left.sha256 === right.sha256
            : null,
      };

      return Response.json({
        format,
        mode,
        cacheMode,
        evictMaxAge,
        sessionId,
        left,
        right,
        speedup,
        parity,
      });
    }

    return Response.json({ error: "not found" }, { status: 404 });
  },
};

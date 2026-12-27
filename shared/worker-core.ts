export const FONT_FILES = [
  "DejaVuSansMono-Bold.ttf",
  "DejaVuSansMono-BoldOblique.ttf",
  "DejaVuSansMono-Oblique.ttf",
  "DejaVuSansMono.ttf",
  "LibertinusSerif-Bold.otf",
  "LibertinusSerif-BoldItalic.otf",
  "LibertinusSerif-Italic.otf",
  "LibertinusSerif-Regular.otf",
  "LibertinusSerif-Semibold.otf",
  "LibertinusSerif-SemiboldItalic.otf",
  "NewCM10-Bold.otf",
  "NewCM10-BoldItalic.otf",
  "NewCM10-Italic.otf",
  "NewCM10-Regular.otf",
  "NewCMMath-Bold.otf",
  "NewCMMath-Book.otf",
  "NewCMMath-Regular.otf",
] as const;

export interface AssetsBinding {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface DurableObjectIdLike {
  toString(): string;
}

export interface DurableObjectStubLike {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface DurableObjectNamespaceLike {
  idFromName(name: string): DurableObjectIdLike;
  get(id: DurableObjectIdLike): DurableObjectStubLike;
}

export interface BenchEnv {
  ASSETS: AssetsBinding;
  TYPST_SESSION?: DurableObjectNamespaceLike;
}

export interface WasmTypstExports {
  memory: WebAssembly.Memory;
  stage_alloc(len: number): number;
  add_font(): number;
  finalize_fonts(): number;
  clear_assets(): number;
  add_asset(nameLen: number): number;
  compile(format: number): number;
  output_ptr(): number;
  output_len(): number;
  output_clear(): number;
  compile_doc?(evictMaxAge: number): number;
  render_svg_page?(pageIndex: number): number;
  render_svg_merged?(): number;
  render_pdf?(): number;
  drop_doc?(): number;
  reset_session?(): number;
}

export interface WorkerConfig {
  impl: "rust" | "moonbit-wasm" | "moonbit-wasm-gc";
  typstVersion: string;
  wasmModule: WebAssembly.Module;
  imports: WebAssembly.Imports;
}

export const DEFAULT_SESSION_EVICT_MAX_AGE = 1;

type CompileFormat = "pdf" | "svg" | "svg-pages" | "svg-page";

interface CompileRequest {
  source: string | null;
  format: CompileFormat;
  page: number | null;
  clampPage: boolean;
  assets: Record<string, string> | undefined;
  reset: boolean;
  evictMaxAge: number | null;
}

interface EngineState {
  exports: WasmTypstExports;
  hasStagedApi: boolean;
  fontsLoaded: number;
  initMs: number;
  wasmInstantiateMs: number;
  fontsFetchMs: number;
  fontsLoadMs: number;
  wasmMemInitialBytes: number;
  wasmMemAfterInitBytes: number;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseCompileRequest(raw: unknown, allowResetOnly: boolean): CompileRequest | string {
  if (!isRecord(raw)) {
    return "request body must be a JSON object";
  }
  const reset = raw.reset === true;
  const sourceVal =
    typeof raw.doc === "string"
      ? raw.doc
      : typeof raw.source === "string"
        ? raw.source
        : null;

  if (sourceVal === null) {
    if (allowResetOnly && reset) {
      return {
        source: null,
        format: "svg-page",
        page: 0,
        clampPage: false,
        assets: undefined,
        reset: true,
        evictMaxAge: null,
      };
    }
    return "missing string field `doc` (or `source`)";
  }

  let format: CompileFormat;
  if (
    raw.format === "pdf" ||
    raw.format === "svg" ||
    raw.format === "svg-pages" ||
    raw.format === "svg-page"
  ) {
    format = raw.format;
  } else {
    return 'field `format` must be "pdf", "svg", "svg-pages", or "svg-page"';
  }

  let page: number | null = null;
  if (raw.page !== undefined) {
    if (typeof raw.page !== "number" || !Number.isInteger(raw.page) || raw.page < 0) {
      return "field `page` must be a non-negative integer";
    }
    page = raw.page;
    // Allow `format: "svg"` + `page: N` as shorthand for single-page SVG
    if (format === "svg") {
      format = "svg-page";
    }
  } else if (format === "svg-page") {
    page = 0;
  }

  let assets: Record<string, string> | undefined;
  if (raw.assets !== undefined) {
    if (!isRecord(raw.assets)) {
      return "field `assets` must be an object mapping filename to base64 string";
    }
    assets = {};
    for (const [key, val] of Object.entries(raw.assets)) {
      if (typeof val !== "string") {
        return `asset \`${key}\` must be a base64 string`;
      }
      assets[key] = val;
    }
  }

  let evictMaxAge: number | null = null;
  if (raw.evictMaxAge !== undefined) {
    if (typeof raw.evictMaxAge !== "number" || !Number.isInteger(raw.evictMaxAge)) {
      return "field `evictMaxAge` must be an integer";
    }
    evictMaxAge = Math.max(0, Math.min(20, raw.evictMaxAge));
  }

  const clampPage = raw.clampPage === true;

  return { source: sourceVal, format, page, clampPage, assets, reset, evictMaxAge };
}

function decodeBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function isWasmTypstExports(exports: WebAssembly.Exports): exports is WasmTypstExports {
  return (
    exports.memory instanceof WebAssembly.Memory &&
    typeof exports.stage_alloc === "function" &&
    typeof exports.add_font === "function" &&
    typeof exports.finalize_fonts === "function" &&
    typeof exports.clear_assets === "function" &&
    typeof exports.add_asset === "function" &&
    typeof exports.compile === "function" &&
    typeof exports.output_ptr === "function" &&
    typeof exports.output_len === "function" &&
    typeof exports.output_clear === "function"
  );
}

function hasStagedExports(exports: WasmTypstExports): boolean {
  return (
    typeof exports.compile_doc === "function" &&
    typeof exports.render_svg_page === "function" &&
    typeof exports.render_pdf === "function" &&
    typeof exports.drop_doc === "function"
  );
}

class TypstEngineRuntime {
  private readonly config: WorkerConfig;
  private enginePromise: Promise<EngineState> | null = null;
  private lockChain: Promise<void> = Promise.resolve();
  private handledFirstCompile = false;
  private readonly loadedAssets = new Map<string, string>();
  private sessionEdits = 0;
  private cacheWarm = false;

  constructor(config: WorkerConfig) {
    this.config = config;
  }

  private acquireLock(): Promise<() => void> {
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    const prev = this.lockChain;
    this.lockChain = prev.then(() => next);
    return prev.then(() => release);
  }

  private async initEngine(env: BenchEnv): Promise<EngineState> {
    const t0 = performance.now();
    const instance = new WebAssembly.Instance(this.config.wasmModule, this.config.imports);
    if (!isWasmTypstExports(instance.exports)) {
      throw new Error("WASM module missing required typst-bench exports");
    }
    const ex = instance.exports;
    const wasmInstantiateMs = performance.now() - t0;
    const wasmMemInitialBytes = ex.memory.buffer.byteLength;

    const tFetch0 = performance.now();
    const fontBuffers = await Promise.all(
      FONT_FILES.map(async (name) => {
        const res = await env.ASSETS.fetch(new Request(`https://assets.local/fonts/${name}`));
        if (!res.ok) {
          throw new Error(`failed to fetch font asset ${name}: HTTP ${res.status}`);
        }
        return new Uint8Array(await res.arrayBuffer());
      }),
    );
    const fontsFetchMs = performance.now() - tFetch0;

    const tLoad0 = performance.now();
    for (const buf of fontBuffers) {
      const ptr = ex.stage_alloc(buf.byteLength);
      new Uint8Array(ex.memory.buffer, ptr, buf.byteLength).set(buf);
      ex.add_font();
    }
    const fontsLoaded = ex.finalize_fonts();
    const fontsLoadMs = performance.now() - tLoad0;
    const initMs = performance.now() - t0;
    const wasmMemAfterInitBytes = ex.memory.buffer.byteLength;

    return {
      exports: ex,
      hasStagedApi: hasStagedExports(ex),
      fontsLoaded,
      initMs,
      wasmInstantiateMs,
      fontsFetchMs,
      fontsLoadMs,
      wasmMemInitialBytes,
      wasmMemAfterInitBytes,
    };
  }

  private ensureEngine(env: BenchEnv): Promise<{ state: EngineState; initializedNow: boolean }> {
    const initializedNow = this.enginePromise === null;
    if (this.enginePromise === null) {
      this.enginePromise = this.initEngine(env);
    }
    return this.enginePromise.then((state) => ({ state, initializedNow }));
  }

  private uploadAsset(ex: WasmTypstExports, name: string, b64: string): void {
    const nameBytes = encoder.encode(name);
    const fileBytes = decodeBase64(b64);
    const total = nameBytes.byteLength + fileBytes.byteLength;
    const ptr = ex.stage_alloc(total);
    const view = new Uint8Array(ex.memory.buffer, ptr, total);
    view.set(nameBytes, 0);
    view.set(fileBytes, nameBytes.byteLength);
    ex.add_asset(nameBytes.byteLength);
  }

  private syncAssets(
    ex: WasmTypstExports,
    assets: Record<string, string> | undefined,
    isSession: boolean,
  ): void {
    if (!isSession) {
      ex.clear_assets();
      this.loadedAssets.clear();
      if (assets) {
        for (const [name, b64] of Object.entries(assets)) {
          this.uploadAsset(ex, name, b64);
        }
      }
      return;
    }

    // Session mode: omit `assets` to keep previously uploaded assets intact.
    if (assets === undefined) {
      return;
    }

    let needsClear = false;
    for (const existingKey of this.loadedAssets.keys()) {
      if (!(existingKey in assets)) {
        needsClear = true;
        break;
      }
    }

    if (needsClear) {
      ex.clear_assets();
      this.loadedAssets.clear();
    }

    for (const [name, b64] of Object.entries(assets)) {
      if (this.loadedAssets.get(name) === b64) {
        continue;
      }
      this.uploadAsset(ex, name, b64);
      this.loadedAssets.set(name, b64);
    }
  }

  private readOutputCopy(ex: WasmTypstExports): Uint8Array {
    const outLen = ex.output_len();
    if (outLen <= 0) {
      return new Uint8Array(0);
    }
    const outPtr = ex.output_ptr();
    return new Uint8Array(ex.memory.buffer, outPtr, outLen).slice();
  }

  async handleHealth(env: BenchEnv, isSession: boolean): Promise<Response> {
    const { state } = await this.ensureEngine(env);
    return Response.json({
      impl: this.config.impl,
      typstVersion: this.config.typstVersion,
      hasStagedApi: state.hasStagedApi,
      isSession,
      defaultSessionEvictMaxAge: DEFAULT_SESSION_EVICT_MAX_AGE,
      sessionEdits: this.sessionEdits,
      wasmLinearMemoryBytes: state.exports.memory.buffer.byteLength,
      wasmMemInitialBytes: state.wasmMemInitialBytes,
      wasmMemAfterInitBytes: state.wasmMemAfterInitBytes,
      fontsLoaded: state.fontsLoaded,
      initMs: Number(state.initMs.toFixed(2)),
      wasmInstantiateMs: Number(state.wasmInstantiateMs.toFixed(2)),
      fontsFetchMs: Number(state.fontsFetchMs.toFixed(2)),
      fontsLoadMs: Number(state.fontsLoadMs.toFixed(2)),
    });
  }

  async handleCompile(
    request: Request,
    env: BenchEnv,
    mode: "stateless" | "session",
  ): Promise<Response> {
    const isSession = mode === "session";
    let bodyJson: unknown;
    try {
      bodyJson = await request.json();
    } catch {
      return Response.json({ error: "invalid JSON body" }, { status: 400 });
    }

    const parsed = parseCompileRequest(bodyJson, isSession);
    if (typeof parsed === "string") {
      return Response.json({ error: parsed }, { status: 400 });
    }

    const { state, initializedNow } = await this.ensureEngine(env);
    const ex = state.exports;
    const release = await this.acquireLock();
    let lockTransferred = false;

    try {
      if (isSession && parsed.reset) {
        if (typeof ex.reset_session === "function") {
          ex.reset_session();
        } else {
          ex.clear_assets();
        }
        this.loadedAssets.clear();
        this.sessionEdits = 0;
        this.cacheWarm = false;

        if (parsed.source === null) {
          return Response.json(
            { ok: true, reset: true, sessionEdits: 0 },
            {
              headers: {
                "X-Impl": this.config.impl,
                "X-Cache-Mode": "cold-session",
                "X-Session-Edits": "0",
                "X-Evict-Max-Age": "0",
              },
            },
          );
        }
      }

      const source = parsed.source!;
      const cold = initializedNow || !this.handledFirstCompile;
      this.handledFirstCompile = true;
      const reportedInitMs = initializedNow ? state.initMs : 0;

      const cacheMode = isSession
        ? this.cacheWarm
          ? "warm-incremental"
          : "cold-session"
        : "stateless-cold";

      const memBefore = ex.memory.buffer.byteLength;

      // Legacy fallback path for engines without staged API (e.g. old worker-mbt builds)
      if (!state.hasStagedApi) {
        if (parsed.format !== "pdf" && parsed.format !== "svg") {
          return Response.json(
            { error: `format "${parsed.format}" requires staged engine exports` },
            { status: 400 },
          );
        }
        const t0 = performance.now();
        this.syncAssets(ex, parsed.assets, false);
        const srcBytes = encoder.encode(source);
        const srcPtr = ex.stage_alloc(srcBytes.byteLength);
        new Uint8Array(ex.memory.buffer, srcPtr, srcBytes.byteLength).set(srcBytes);
        const pages = ex.compile(parsed.format === "svg" ? 1 : 0);
        const outCopy = this.readOutputCopy(ex);
        ex.output_clear();
        const compileMs = performance.now() - t0;
        const memAfter = ex.memory.buffer.byteLength;

        if (pages < 0) {
          return Response.json(
            { error: decoder.decode(outCopy), code: pages },
            {
              status: 422,
              headers: {
                "X-Impl": this.config.impl,
                "X-Cache-Mode": cacheMode,
                "X-Session-Edits": String(this.sessionEdits),
                "X-Evict-Max-Age": "0",
                "X-Compile-Ms": compileMs.toFixed(2),
                "X-Render-Ms": "0.00",
                "X-Init-Ms": reportedInitMs.toFixed(2),
                "X-Wasm-Mem-Before": String(memBefore),
                "X-Wasm-Mem-After": String(memAfter),
                "X-Pages": "0",
                "X-Cold": cold ? "1" : "0",
              },
            },
          );
        }

        return new Response(outCopy, {
          status: 200,
          headers: {
            "Content-Type":
              parsed.format === "svg" ? "image/svg+xml; charset=utf-8" : "application/pdf",
            "X-Impl": this.config.impl,
            "X-Cache-Mode": cacheMode,
            "X-Session-Edits": String(this.sessionEdits),
            "X-Evict-Max-Age": "0",
            "X-Compile-Ms": compileMs.toFixed(2),
            "X-Render-Ms": "0.00",
            "X-Init-Ms": reportedInitMs.toFixed(2),
            "X-Wasm-Mem-Before": String(memBefore),
            "X-Wasm-Mem-After": String(memAfter),
            "X-Pages": String(pages),
            "X-Cold": cold ? "1" : "0",
            "X-Out-Bytes": String(outCopy.byteLength),
          },
        });
      }

      // Staged compile path: supports PDF, single-page SVG, streaming per-page NDJSON SVG,
      // legacy merged SVG, and incremental DO caching (`evictMaxAge` default 1 for sessions, 0 stateless).
      const evictMaxAge = isSession
        ? (parsed.evictMaxAge ?? DEFAULT_SESSION_EVICT_MAX_AGE)
        : 0;
      const evictMaxAgeStr = String(evictMaxAge);

      const tCompile0 = performance.now();
      this.syncAssets(ex, parsed.assets, isSession);
      const srcBytes = encoder.encode(source);
      const srcPtr = ex.stage_alloc(srcBytes.byteLength);
      new Uint8Array(ex.memory.buffer, srcPtr, srcBytes.byteLength).set(srcBytes);

      const pages = ex.compile_doc!(evictMaxAge);
      const compileMs = performance.now() - tCompile0;

      if (pages < 0) {
        if (isSession && evictMaxAge <= 0) {
          this.cacheWarm = false;
        }
        const errCopy = this.readOutputCopy(ex);
        ex.output_clear();
        const memAfter = ex.memory.buffer.byteLength;
        return Response.json(
          { error: decoder.decode(errCopy), code: pages },
          {
            status: 422,
            headers: {
              "X-Impl": this.config.impl,
              "X-Cache-Mode": cacheMode,
              "X-Session-Edits": String(this.sessionEdits),
              "X-Evict-Max-Age": evictMaxAgeStr,
              "X-Compile-Ms": compileMs.toFixed(2),
              "X-Render-Ms": "0.00",
              "X-Init-Ms": reportedInitMs.toFixed(2),
              "X-Wasm-Mem-Before": String(memBefore),
              "X-Wasm-Mem-After": String(memAfter),
              "X-Pages": "0",
              "X-Cold": cold ? "1" : "0",
            },
          },
        );
      }

      if (isSession) {
        this.sessionEdits += 1;
        this.cacheWarm = evictMaxAge > 0;
      }
      const editCountStr = String(this.sessionEdits);

      // 1. Streaming per-page NDJSON (`format: "svg-pages"`): never holds all SVGs in memory!
      if (parsed.format === "svg-pages") {
        let pageIdx = 0;
        let cleaned = false;
        const cleanup = () => {
          if (cleaned) return;
          cleaned = true;
          try {
            ex.drop_doc!();
          } finally {
            release();
          }
        };

        const stream = new ReadableStream<Uint8Array>({
          pull(controller) {
            if (pageIdx >= pages) {
              cleanup();
              controller.close();
              return;
            }
            try {
              const outLen = ex.render_svg_page!(pageIdx);
              if (outLen < 0) {
                const errBytes = new Uint8Array(
                  ex.memory.buffer,
                  ex.output_ptr(),
                  Math.max(0, ex.output_len()),
                );
                const errMsg = decoder.decode(errBytes);
                cleanup();
                controller.error(
                  new Error(errMsg || `render_svg_page(${pageIdx}) failed (${outLen})`),
                );
                return;
              }
              const outPtr = ex.output_ptr();
              const svgStr = decoder.decode(new Uint8Array(ex.memory.buffer, outPtr, outLen));
              ex.output_clear();
              const ndjsonLine = JSON.stringify({ page: pageIdx, svg: svgStr }) + "\n";
              controller.enqueue(encoder.encode(ndjsonLine));
              pageIdx += 1;
              if (pageIdx >= pages) {
                cleanup();
                controller.close();
              }
            } catch (err) {
              cleanup();
              controller.error(err);
            }
          },
          cancel() {
            cleanup();
          },
        });

        lockTransferred = true;
        return new Response(stream, {
          status: 200,
          headers: {
            "Content-Type": "application/x-ndjson; charset=utf-8",
            "X-Impl": this.config.impl,
            "X-Cache-Mode": cacheMode,
            "X-Session-Edits": editCountStr,
            "X-Evict-Max-Age": evictMaxAgeStr,
            "X-Compile-Ms": compileMs.toFixed(2),
            "X-Render-Ms": "0.00",
            "X-Init-Ms": reportedInitMs.toFixed(2),
            "X-Wasm-Mem-Before": String(memBefore),
            "X-Wasm-Mem-After": String(ex.memory.buffer.byteLength),
            "X-Pages": String(pages),
            "X-Cold": cold ? "1" : "0",
            "X-Streamed": "1",
          },
        });
      }

      // 2. Single-page SVG (`format: "svg-page"` or `format: "svg"` with `page`)
      if (parsed.format === "svg-page") {
        let pageIndex = parsed.page ?? 0;
        if (parsed.clampPage && pages > 0 && pageIndex >= pages) {
          pageIndex = pages - 1;
        }
        if (pageIndex < 0 || pageIndex >= pages) {
          ex.drop_doc!();
          const memAfter = ex.memory.buffer.byteLength;
          return Response.json(
            { error: `page ${pageIndex} out of range (0..${pages - 1})`, pages },
            {
              status: 400,
              headers: {
                "X-Impl": this.config.impl,
                "X-Cache-Mode": cacheMode,
                "X-Session-Edits": editCountStr,
                "X-Evict-Max-Age": evictMaxAgeStr,
                "X-Compile-Ms": compileMs.toFixed(2),
                "X-Render-Ms": "0.00",
                "X-Init-Ms": reportedInitMs.toFixed(2),
                "X-Wasm-Mem-Before": String(memBefore),
                "X-Wasm-Mem-After": String(memAfter),
                "X-Pages": String(pages),
                "X-Cold": cold ? "1" : "0",
              },
            },
          );
        }

        const tRender0 = performance.now();
        const rc = ex.render_svg_page!(pageIndex);
        const outCopy = this.readOutputCopy(ex);
        ex.drop_doc!();
        const renderMs = performance.now() - tRender0;
        const memAfter = ex.memory.buffer.byteLength;

        if (rc < 0) {
          return Response.json(
            { error: decoder.decode(outCopy), code: rc },
            {
              status: 422,
              headers: {
                "X-Impl": this.config.impl,
                "X-Cache-Mode": cacheMode,
                "X-Session-Edits": editCountStr,
                "X-Evict-Max-Age": evictMaxAgeStr,
                "X-Compile-Ms": compileMs.toFixed(2),
                "X-Render-Ms": renderMs.toFixed(2),
                "X-Init-Ms": reportedInitMs.toFixed(2),
                "X-Wasm-Mem-Before": String(memBefore),
                "X-Wasm-Mem-After": String(memAfter),
                "X-Pages": String(pages),
                "X-Cold": cold ? "1" : "0",
              },
            },
          );
        }

        return new Response(outCopy, {
          status: 200,
          headers: {
            "Content-Type": "image/svg+xml; charset=utf-8",
            "X-Impl": this.config.impl,
            "X-Cache-Mode": cacheMode,
            "X-Session-Edits": editCountStr,
            "X-Evict-Max-Age": evictMaxAgeStr,
            "X-Compile-Ms": compileMs.toFixed(2),
            "X-Render-Ms": renderMs.toFixed(2),
            "X-Init-Ms": reportedInitMs.toFixed(2),
            "X-Wasm-Mem-Before": String(memBefore),
            "X-Wasm-Mem-After": String(memAfter),
            "X-Pages": String(pages),
            "X-Page-Index": String(pageIndex),
            "X-Cold": cold ? "1" : "0",
            "X-Out-Bytes": String(outCopy.byteLength),
          },
        });
      }

      // 3. PDF (`format: "pdf"`) or legacy merged SVG (`format: "svg"`)
      const tRender0 = performance.now();
      const rc =
        parsed.format === "pdf"
          ? ex.render_pdf!()
          : typeof ex.render_svg_merged === "function"
            ? ex.render_svg_merged()
            : -5;
      const outCopy = this.readOutputCopy(ex);
      ex.drop_doc!();
      const renderMs = performance.now() - tRender0;
      const memAfter = ex.memory.buffer.byteLength;

      if (rc < 0) {
        return Response.json(
          { error: decoder.decode(outCopy), code: rc },
          {
            status: 422,
            headers: {
              "X-Impl": this.config.impl,
              "X-Cache-Mode": cacheMode,
              "X-Session-Edits": editCountStr,
              "X-Evict-Max-Age": evictMaxAgeStr,
              "X-Compile-Ms": compileMs.toFixed(2),
              "X-Render-Ms": renderMs.toFixed(2),
              "X-Init-Ms": reportedInitMs.toFixed(2),
              "X-Wasm-Mem-Before": String(memBefore),
              "X-Wasm-Mem-After": String(memAfter),
              "X-Pages": String(pages),
              "X-Cold": cold ? "1" : "0",
            },
          },
        );
      }

      return new Response(outCopy, {
        status: 200,
        headers: {
          "Content-Type":
            parsed.format === "svg" ? "image/svg+xml; charset=utf-8" : "application/pdf",
          "X-Impl": this.config.impl,
          "X-Cache-Mode": cacheMode,
          "X-Session-Edits": editCountStr,
          "X-Evict-Max-Age": evictMaxAgeStr,
          "X-Compile-Ms": compileMs.toFixed(2),
          "X-Render-Ms": renderMs.toFixed(2),
          "X-Init-Ms": reportedInitMs.toFixed(2),
          "X-Wasm-Mem-Before": String(memBefore),
          "X-Wasm-Mem-After": String(memAfter),
          "X-Pages": String(pages),
          "X-Cold": cold ? "1" : "0",
          "X-Out-Bytes": String(outCopy.byteLength),
        },
      });
    } finally {
      if (!lockTransferred) {
        release();
      }
    }
  }
}

export function createTypstSessionDOClass(config: WorkerConfig) {
  return class TypstSessionDOBase {
    private readonly env: BenchEnv;
    private readonly runtime: TypstEngineRuntime;

    constructor(_ctx: unknown, env: BenchEnv) {
      this.env = env;
      this.runtime = new TypstEngineRuntime(config);
    }

    async fetch(request: Request): Promise<Response> {
      const url = new URL(request.url);
      if (request.method === "GET" && url.pathname.endsWith("/health")) {
        return this.runtime.handleHealth(this.env, true);
      }
      if (request.method === "POST" && url.pathname.endsWith("/compile")) {
        return this.runtime.handleCompile(request, this.env, "session");
      }
      return Response.json({ error: "not found" }, { status: 404 });
    }
  };
}

export function createTypstWorker(config: WorkerConfig): ExportedHandler<BenchEnv> {
  const runtime = new TypstEngineRuntime(config);

  return {
    async fetch(request: Request, env: BenchEnv): Promise<Response> {
      const url = new URL(request.url);

      if (request.method === "GET" && url.pathname === "/health") {
        return runtime.handleHealth(env, false);
      }

      if (request.method === "POST" && url.pathname === "/compile") {
        return runtime.handleCompile(request, env, "stateless");
      }

      const sessionMatch = url.pathname.match(/^\/session\/([^/]+)\/(compile|health)$/);
      if (sessionMatch) {
        if (!env.TYPST_SESSION) {
          return Response.json(
            { error: "TYPST_SESSION Durable Object binding is not configured on this Worker" },
            { status: 501 },
          );
        }
        const sessionId = decodeURIComponent(sessionMatch[1]);
        const id = env.TYPST_SESSION.idFromName(sessionId);
        const stub = env.TYPST_SESSION.get(id);
        return stub.fetch(request);
      }

      return Response.json({ error: "not found" }, { status: 404 });
    },
  };
}

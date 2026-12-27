import wasmModule from "./typst_blood.wasm";
import { FONT_FILES, type AssetsBinding } from "../../shared/worker-core";

interface BloodEnv {
  ASSETS: AssetsBinding;
}

interface BloodWasmExports {
  memory: WebAssembly.Memory;
  __wasm_call_ctors(): void;
  blood_alloc(size: number, align: number): number;
  blood_free(ptr: number, size: number): void;
  typst_render_svg_full(
    srcPtr: number,
    srcLen: number,
    fontsPtr: number,
    fontsLen: number,
    assetsPtr: number,
    assetsLen: number,
    todayYmdPacked: number,
    outPtr: number,
    outLen: number,
  ): number;
  typst_render_pdf_full(
    srcPtr: number,
    srcLen: number,
    fontsPtr: number,
    fontsLen: number,
    assetsPtr: number,
    assetsLen: number,
    todayYmdPacked: number,
    outPtr: number,
    outLen: number,
  ): number;
}

interface BloodEngineState {
  exports: BloodWasmExports;
  fontsPtr: number;
  fontsLen: number;
  fontsLoaded: number;
  initMs: number;
  wasmInstantiateMs: number;
  fontsFetchMs: number;
  fontsLoadMs: number;
  wasmMemInitialBytes: number;
  wasmMemAfterInitBytes: number;
}

const IMPL = "blood";
const TYPST_VERSION = "0.15.1-e58a63a-blood-r8";
// Match worker-rust & worker-mbt pinned corpus date: 2026-12-17
const TODAY_YMD_PACKED = (2026 << 16) | (12 << 8) | 17;
// Smart per-format output buffer capacities (auto-retries if -needed exceeds initial cap)
const INITIAL_PDF_OUT_CAP = 2 * 1024 * 1024; // 2 MiB (corpus PDFs: 542 KB - 1.14 MB)
const INITIAL_SVG_OUT_CAP = 14 * 1024 * 1024; // 14 MiB (corpus SVGs: 5.49 MB - 13.30 MB)

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function decodeBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function packFonts(fontBuffers: Uint8Array[]): Uint8Array {
  let total = 4;
  for (const b of fontBuffers) {
    total += 4 + b.byteLength;
  }
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, fontBuffers.length, true);
  let pos = 4;
  for (const b of fontBuffers) {
    dv.setUint32(pos, b.byteLength, true);
    pos += 4;
    out.set(b, pos);
    pos += b.byteLength;
  }
  return out;
}

function packAssets(assets: Record<string, string> | undefined): Uint8Array {
  if (!assets) {
    return new Uint8Array(0);
  }
  const keys = Object.keys(assets);
  if (keys.length === 0) {
    return new Uint8Array(0);
  }
  const encoded: Array<[Uint8Array, Uint8Array]> = [];
  let total = 4;
  for (const key of keys) {
    const cleanName = key.replace(/^\/+/, "");
    const nameBytes = encoder.encode(cleanName);
    const dataBytes = decodeBase64(assets[key]);
    encoded.push([nameBytes, dataBytes]);
    total += 4 + nameBytes.byteLength + 4 + dataBytes.byteLength;
  }
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, encoded.length, true);
  let pos = 4;
  for (const [nameBytes, dataBytes] of encoded) {
    dv.setUint32(pos, nameBytes.byteLength, true);
    pos += 4;
    out.set(nameBytes, pos);
    pos += nameBytes.byteLength;
    dv.setUint32(pos, dataBytes.byteLength, true);
    pos += 4;
    out.set(dataBytes, pos);
    pos += dataBytes.byteLength;
  }
  return out;
}

function isBloodWasmExports(exports: WebAssembly.Exports): exports is BloodWasmExports {
  return (
    exports.memory instanceof WebAssembly.Memory &&
    typeof exports.__wasm_call_ctors === "function" &&
    typeof exports.blood_alloc === "function" &&
    typeof exports.blood_free === "function" &&
    typeof exports.typst_render_svg_full === "function" &&
    typeof exports.typst_render_pdf_full === "function"
  );
}

function indexOfBytes(haystack: Uint8Array, needle: Uint8Array, fromIndex = 0): number {
  const nLen = needle.length;
  const hLen = haystack.length;
  if (nLen === 0 || fromIndex + nLen > hLen) return -1;
  const first = needle[0];
  let idx = haystack.indexOf(first, fromIndex);
  while (idx !== -1 && idx + nLen <= hLen) {
    let match = true;
    for (let j = 1; j < nLen; j++) {
      if (haystack[idx + j] !== needle[j]) {
        match = false;
        break;
      }
    }
    if (match) return idx;
    idx = haystack.indexOf(first, idx + 1);
  }
  return -1;
}

const PDF_PAGES_NEEDLE = encoder.encode("/Type /Pages /Kids [");
const PDF_COUNT_NEEDLE = encoder.encode("] /Count ");

function countPdfPages(bytes: Uint8Array): number {
  const idx = indexOfBytes(bytes, PDF_PAGES_NEEDLE, 0);
  if (idx < 0) return -1;
  const cIdx = indexOfBytes(bytes, PDF_COUNT_NEEDLE, idx + PDF_PAGES_NEEDLE.length);
  if (cIdx < 0) return -1;
  let p = cIdx + PDF_COUNT_NEEDLE.length;
  let num = 0;
  let sawDigit = false;
  while (p < bytes.length && bytes[p] >= 48 && bytes[p] <= 57) {
    num = num * 10 + (bytes[p] - 48);
    sawDigit = true;
    p++;
  }
  return sawDigit ? num : -1;
}

function countSvgPages(bytes: Uint8Array): number {
  const firstGt = bytes.indexOf(62); // '>'
  if (firstGt < 0) return 0;
  let i = firstGt + 1;
  const n = bytes.length;

  let page0H = 0;
  const headStr = decoder.decode(bytes.subarray(i, Math.min(n, i + 160)));
  const mBg = headStr.match(/^<path\b[^>]*\bd="M 0 0v ([0-9.]+)h /);
  if (mBg) {
    page0H = Number(mBg[1]);
  }

  let pages = 1;
  let depth = 0;
  while (i < n) {
    if (bytes[i] === 60) {
      // '<'
      const c1 = bytes[i + 1];
      if (c1 === 47) {
        // '</'
        depth--;
        const gt = bytes.indexOf(62, i + 2);
        if (gt < 0) break;
        i = gt + 1;
        continue;
      }
      const gt = bytes.indexOf(62, i + 1);
      if (gt < 0) break;
      const selfClose = bytes[gt - 1] === 47;
      if (depth === 0) {
        if (
          c1 === 100 &&
          bytes[i + 2] === 101 &&
          bytes[i + 3] === 102 &&
          bytes[i + 4] === 115
        ) {
          // '<defs'
          break;
        }
        if (c1 === 103 && bytes[i + 2] === 32) {
          // '<g '
          const tag = decoder.decode(bytes.subarray(i, gt + 1));
          const mTr = tag.match(/^<g transform="translate\(0 ([0-9.]+)\)">$/);
          if (mTr && Number(mTr[1]) >= page0H) {
            pages++;
          }
        }
      }
      if (!selfClose) depth++;
      i = gt + 1;
    } else {
      const nextLt = bytes.indexOf(60, i + 1);
      if (nextLt < 0) break;
      i = nextLt;
    }
  }
  return pages;
}

class BloodTypstRuntime {
  private enginePromise: Promise<BloodEngineState> | null = null;
  private lockChain: Promise<void> = Promise.resolve();
  private handledFirstCompile = false;

  private acquireLock(): Promise<() => void> {
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    const prev = this.lockChain;
    this.lockChain = prev.then(() => next);
    return prev.then(() => release);
  }

  private async initEngine(env: BloodEnv): Promise<BloodEngineState> {
    const t0 = performance.now();
    const instance = new WebAssembly.Instance(wasmModule, {});
    if (!isBloodWasmExports(instance.exports)) {
      throw new Error("Blood WASM module missing required typst_render_*_full exports");
    }
    const ex = instance.exports;
    ex.__wasm_call_ctors();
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

    // Pack all 17 fonts once and keep the packed blob resident in WASM linear memory.
    // `parse_fonts_pack` inside typst-blood borrows faces zero-copy (~1.6 ms per call).
    const tLoad0 = performance.now();
    const fontsPack = packFonts(fontBuffers);
    const fontsPtr = ex.blood_alloc(fontsPack.byteLength, 8);
    new Uint8Array(ex.memory.buffer, fontsPtr, fontsPack.byteLength).set(fontsPack);
    const fontsLoadMs = performance.now() - tLoad0;

    const initMs = performance.now() - t0;
    const wasmMemAfterInitBytes = ex.memory.buffer.byteLength;

    return {
      exports: ex,
      fontsPtr,
      fontsLen: fontsPack.byteLength,
      fontsLoaded: fontBuffers.length,
      initMs,
      wasmInstantiateMs,
      fontsFetchMs,
      fontsLoadMs,
      wasmMemInitialBytes,
      wasmMemAfterInitBytes,
    };
  }

  private ensureEngine(
    env: BloodEnv,
  ): Promise<{ state: BloodEngineState; initializedNow: boolean }> {
    const initializedNow = this.enginePromise === null;
    if (this.enginePromise === null) {
      this.enginePromise = this.initEngine(env);
    }
    return this.enginePromise.then((state) => ({ state, initializedNow }));
  }

  async handleHealth(env: BloodEnv): Promise<Response> {
    const { state } = await this.ensureEngine(env);
    return Response.json({
      impl: IMPL,
      typstVersion: TYPST_VERSION,
      hasStagedApi: false,
      isSession: false,
      wasmLinearMemoryBytes: state.exports.memory.buffer.byteLength,
      wasmMemInitialBytes: state.wasmMemInitialBytes,
      wasmMemAfterInitBytes: state.wasmMemAfterInitBytes,
      fontsLoaded: state.fontsLoaded,
      fontsPackBytes: state.fontsLen,
      initMs: Number(state.initMs.toFixed(2)),
      wasmInstantiateMs: Number(state.wasmInstantiateMs.toFixed(2)),
      fontsFetchMs: Number(state.fontsFetchMs.toFixed(2)),
      fontsLoadMs: Number(state.fontsLoadMs.toFixed(2)),
    });
  }

  async handleCompile(request: Request, env: BloodEnv): Promise<Response> {
    let bodyJson: unknown;
    try {
      bodyJson = await request.json();
    } catch {
      return Response.json({ error: "invalid JSON body" }, { status: 400 });
    }

    if (!isRecord(bodyJson)) {
      return Response.json({ error: "request body must be a JSON object" }, { status: 400 });
    }

    const source =
      typeof bodyJson.doc === "string"
        ? bodyJson.doc
        : typeof bodyJson.source === "string"
          ? bodyJson.source
          : null;
    if (source === null) {
      return Response.json({ error: "missing string field `doc` (or `source`)" }, { status: 400 });
    }

    const format = bodyJson.format;
    if (format !== "pdf" && format !== "svg") {
      return Response.json(
        { error: 'field `format` must be "pdf" or "svg" (stateless Blood engine)' },
        { status: 400 },
      );
    }

    let assets: Record<string, string> | undefined;
    if (bodyJson.assets !== undefined) {
      if (!isRecord(bodyJson.assets)) {
        return Response.json(
          { error: "field `assets` must be an object mapping filename to base64 string" },
          { status: 400 },
        );
      }
      assets = {};
      for (const [k, v] of Object.entries(bodyJson.assets)) {
        if (typeof v !== "string") {
          return Response.json({ error: `asset \`${k}\` must be a base64 string` }, { status: 400 });
        }
        assets[k] = v;
      }
    }

    const { state, initializedNow } = await this.ensureEngine(env);
    const ex = state.exports;
    const release = await this.acquireLock();

    try {
      const cold = initializedNow || !this.handledFirstCompile;
      this.handledFirstCompile = true;
      const reportedInitMs = initializedNow ? state.initMs : 0;
      const memBefore = ex.memory.buffer.byteLength;

      const t0 = performance.now();
      const srcBytes = encoder.encode(source);
      const assetsPack = packAssets(assets);

      const srcAllocLen = Math.max(1, srcBytes.byteLength);
      const srcPtr = ex.blood_alloc(srcAllocLen, 8);
      if (srcBytes.byteLength > 0) {
        new Uint8Array(ex.memory.buffer, srcPtr, srcBytes.byteLength).set(srcBytes);
      }

      let assetsPtr = 0;
      if (assetsPack.byteLength > 0) {
        assetsPtr = ex.blood_alloc(assetsPack.byteLength, 8);
        new Uint8Array(ex.memory.buffer, assetsPtr, assetsPack.byteLength).set(assetsPack);
      }

      let outCap = format === "pdf" ? INITIAL_PDF_OUT_CAP : INITIAL_SVG_OUT_CAP;
      let outPtr = ex.blood_alloc(outCap, 8);

      const callRender = (ptr: number, cap: number): number =>
        format === "svg"
          ? ex.typst_render_svg_full(
              srcPtr,
              srcBytes.byteLength,
              state.fontsPtr,
              state.fontsLen,
              assetsPtr,
              assetsPack.byteLength,
              TODAY_YMD_PACKED,
              ptr,
              cap,
            )
          : ex.typst_render_pdf_full(
              srcPtr,
              srcBytes.byteLength,
              state.fontsPtr,
              state.fontsLen,
              assetsPtr,
              assetsPack.byteLength,
              TODAY_YMD_PACKED,
              ptr,
              cap,
            );

      let outCopy: Uint8Array | null = null;
      let rc = -1;
      try {
        rc = callRender(outPtr, outCap);
        // If output exceeded initial buffer capacity, reallocate exact needed size and retry once.
        if (rc < -1) {
          const needed = -rc;
          ex.blood_free(outPtr, outCap);
          outCap = needed;
          outPtr = ex.blood_alloc(outCap, 8);
          rc = callRender(outPtr, outCap);
        }
        if (rc >= 0) {
          outCopy = new Uint8Array(ex.memory.buffer, outPtr, rc).slice();
        }
      } finally {
        ex.blood_free(outPtr, outCap);
        if (assetsPtr !== 0) {
          ex.blood_free(assetsPtr, assetsPack.byteLength);
        }
        ex.blood_free(srcPtr, srcAllocLen);
      }

      const compileMs = performance.now() - t0;
      const memAfter = ex.memory.buffer.byteLength;

      if (rc < 0 || outCopy === null) {
        return Response.json(
          { error: `typst-blood compile failed (code ${rc})`, code: rc },
          {
            status: 422,
            headers: {
              "X-Impl": IMPL,
              "X-Cache-Mode": "stateless-cold",
              "X-Session-Edits": "0",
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

      const pages = format === "pdf" ? countPdfPages(outCopy) : countSvgPages(outCopy);

      return new Response(outCopy, {
        status: 200,
        headers: {
          "Content-Type":
            format === "svg" ? "image/svg+xml; charset=utf-8" : "application/pdf",
          "X-Impl": IMPL,
          "X-Cache-Mode": "stateless-cold",
          "X-Session-Edits": "0",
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
    } finally {
      release();
    }
  }
}

const runtime = new BloodTypstRuntime();

export default {
  async fetch(request: Request, env: BloodEnv): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") {
      return runtime.handleHealth(env);
    }
    if (request.method === "POST" && url.pathname === "/compile") {
      return runtime.handleCompile(request, env);
    }
    return Response.json({ error: "not found" }, { status: 404 });
  },
};

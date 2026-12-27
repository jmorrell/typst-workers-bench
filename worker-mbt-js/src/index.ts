import * as mbt from "../../_build/js/release/build/bench/typst_mbt_worker/typst_mbt_worker.js";
import { FONT_FILES, type BenchEnv } from "../../shared/worker-core";

interface JsEngineState {
  fontsLoaded: number;
  initMs: number;
  fontsFetchMs: number;
  fontsLoadMs: number;
}

let initPromise: Promise<JsEngineState> | null = null;
let handledFirstCompile = false;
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

async function initJsEngine(env: BenchEnv): Promise<JsEngineState> {
  const t0 = performance.now();
  const tFetch0 = performance.now();
  const buffers = await Promise.all(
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
  for (const buf of buffers) {
    mbt.add_font_js(buf);
  }
  const fontsLoaded = mbt.finalize_fonts();
  const fontsLoadMs = performance.now() - tLoad0;
  return {
    fontsLoaded,
    initMs: performance.now() - t0,
    fontsFetchMs,
    fontsLoadMs,
  };
}

export default {
  async fetch(request: Request, env: BenchEnv): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") {
      if (!initPromise) initPromise = initJsEngine(env);
      const st = await initPromise;
      return Response.json({
        impl: "moonbit-js",
        typstVersion: "0.15.1-e58a63a-mbt-js",
        wasmLinearMemoryBytes: 0,
        wasmMemInitialBytes: 0,
        wasmMemAfterInitBytes: 0,
        fontsLoaded: st.fontsLoaded,
        initMs: Number(st.initMs.toFixed(2)),
        wasmInstantiateMs: 0,
        fontsFetchMs: Number(st.fontsFetchMs.toFixed(2)),
        fontsLoadMs: Number(st.fontsLoadMs.toFixed(2)),
      });
    }
    if (request.method === "POST" && url.pathname === "/compile") {
      let bodyJson: unknown;
      try {
        bodyJson = await request.json();
      } catch {
        return Response.json({ error: "invalid JSON body" }, { status: 400 });
      }
      if (!isRecord(bodyJson)) {
        return Response.json({ error: "request body must be a JSON object" }, { status: 400 });
      }
      const source = typeof bodyJson.doc === "string" ? bodyJson.doc : typeof bodyJson.source === "string" ? bodyJson.source : null;
      if (source === null) {
        return Response.json({ error: "missing string field `doc` (or `source`)" }, { status: 400 });
      }
      if (bodyJson.format !== "pdf" && bodyJson.format !== "svg") {
        return Response.json({ error: 'field `format` must be "pdf" or "svg"' }, { status: 400 });
      }
      const assets: Record<string, string> = {};
      if (bodyJson.assets !== undefined) {
        if (!isRecord(bodyJson.assets)) {
          return Response.json({ error: "field `assets` must be an object mapping filename to base64 string" }, { status: 400 });
        }
        for (const [k, v] of Object.entries(bodyJson.assets)) {
          if (typeof v !== "string") {
            return Response.json({ error: `asset \`${k}\` must be a base64 string` }, { status: 400 });
          }
          assets[k] = v;
        }
      }

      const initializedNow = initPromise === null;
      if (!initPromise) initPromise = initJsEngine(env);
      const st = await initPromise;
      const cold = initializedNow || !handledFirstCompile;
      handledFirstCompile = true;
      const reportedInitMs = initializedNow ? st.initMs : 0;

      const t0 = performance.now();
      mbt.clear_assets();
      for (const [k, v] of Object.entries(assets)) {
        mbt.add_asset_js(k, decodeBase64(v));
      }
      const pages = mbt.compile_js(source, bodyJson.format === "svg" ? 1 : 0);
      const out = new Uint8Array(mbt.get_output_js());
      mbt.output_clear();
      const compileMs = performance.now() - t0;

      if (pages < 0) {
        return Response.json(
          { error: decoder.decode(out), code: pages },
          {
            status: 422,
            headers: {
              "X-Impl": "moonbit-js",
              "X-Compile-Ms": compileMs.toFixed(2),
              "X-Init-Ms": reportedInitMs.toFixed(2),
              "X-Wasm-Mem-Before": "0",
              "X-Wasm-Mem-After": "0",
              "X-Pages": "0",
              "X-Cold": cold ? "1" : "0",
            },
          },
        );
      }

      return new Response(out, {
        status: 200,
        headers: {
          "Content-Type": bodyJson.format === "svg" ? "image/svg+xml; charset=utf-8" : "application/pdf",
          "X-Impl": "moonbit-js",
          "X-Compile-Ms": compileMs.toFixed(2),
          "X-Init-Ms": reportedInitMs.toFixed(2),
          "X-Wasm-Mem-Before": "0",
          "X-Wasm-Mem-After": "0",
          "X-Pages": String(pages),
          "X-Cold": cold ? "1" : "0",
          "X-Out-Bytes": String(out.byteLength),
        },
      });
    }
    return Response.json({ error: "not found" }, { status: 404 });
  },
};

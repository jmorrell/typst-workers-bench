import { renderArenaHtml } from "./ui";

export type EngineId = "rust" | "blood" | "mbt-wasm-gc";

export interface FetcherBinding {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface ArenaEnv {
  ASSETS: FetcherBinding;
  RUST?: FetcherBinding;
  RUST_O3?: FetcherBinding;
  BLOOD?: FetcherBinding;
  MBT_WASM_GC?: FetcherBinding;
}

export interface EngineMeta {
  id: EngineId;
  label: string;
  shortLabel: string;
  accent: string;
  bindingKey: keyof Pick<ArenaEnv, "RUST" | "BLOOD" | "MBT_WASM_GC">;
}

export interface PresetMeta {
  id: string;
  label: string;
  file: string;
  pages: number;
}

const ENGINES: readonly EngineMeta[] = [
  {
    id: "rust",
    label: "Rust WASM",
    shortLabel: "Rust",
    accent: "#e68a00",
    bindingKey: "RUST",
  },
  {
    id: "blood",
    label: "Blood WASM",
    shortLabel: "Blood",
    accent: "#b91c1c",
    bindingKey: "BLOOD",
  },
  {
    id: "mbt-wasm-gc",
    label: "MoonBit WasmGC",
    shortLabel: "MoonBit",
    accent: "#7c3aed",
    bindingKey: "MBT_WASM_GC",
  },
];

const PRESETS: readonly PresetMeta[] = [
  {
    id: "01-magazine-essay",
    label: "01 · Magazine Essay (11p)",
    file: "01-magazine-essay.typ",
    pages: 11,
  },
  {
    id: "02-academic-paper",
    label: "02 · Academic Paper (11p, math + BibTeX)",
    file: "02-academic-paper.typ",
    pages: 11,
  },
  {
    id: "03-magpie-anthology",
    label: "03 · Magpie Anthology (41p, TOC + notes)",
    file: "03-magpie-anthology.typ",
    pages: 41,
  },
  {
    id: "04-stress-tables-math",
    label: "04 · Stress Tables & Math (20p)",
    file: "04-stress-tables-math.typ",
    pages: 20,
  },
  {
    id: "05-stress-tables-math-3x",
    label: "05 · Stress Tables & Math ×3 (60p, OOM test)",
    file: "05-stress-tables-math-3x.typ",
    pages: 60,
  },
];

const CORPUS_ASSET_NAMES = ["photo.jpg", "diagram.png", "chart.svg", "refs.bib"] as const;

let cachedCorpusAssets: Promise<Record<string, string>> | null = null;
const cachedPresetSources = new Map<string, Promise<string>>();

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
          throw new Error(`failed to load corpus asset ${name}: HTTP ${res.status}`);
        }
        const bytes = new Uint8Array(await res.arrayBuffer());
        return [name, bytesToBase64(bytes)] as const;
      }),
    ).then((entries) => Object.fromEntries(entries));
  }
  return cachedCorpusAssets;
}

function getPresetSource(env: ArenaEnv, preset: PresetMeta): Promise<string> {
  let promise = cachedPresetSources.get(preset.id);
  if (!promise) {
    promise = env.ASSETS.fetch(new Request(`https://assets.local/presets/${preset.file}`)).then(
      async (res) => {
        if (!res.ok) {
          cachedPresetSources.delete(preset.id);
          throw new Error(`failed to load preset ${preset.id}: HTTP ${res.status}`);
        }
        return res.text();
      },
    );
    cachedPresetSources.set(preset.id, promise);
  }
  return promise;
}

function extractSvgAspectRatio(bytes: Uint8Array): string | null {
  const head = new TextDecoder().decode(bytes.subarray(0, Math.min(bytes.byteLength, 400)));
  const vb = head.match(/viewBox="\s*[-0-9.]+\s+[-0-9.]+\s+([0-9.]+)\s+([0-9.]+)\s*"/);
  if (vb) {
    const w = Number(vb[1]);
    const h = Number(vb[2]);
    if (w > 0 && h > 0) return `${w} / ${h}`;
  }
  const wm = head.match(/\bwidth="([0-9.]+)/);
  const hm = head.match(/\bheight="([0-9.]+)/);
  if (wm && hm) {
    const w = Number(wm[1]);
    const h = Number(hm[1]);
    if (w > 0 && h > 0) return `${w} / ${h}`;
  }
  return null;
}

function resolveEngines(env: ArenaEnv) {
  return ENGINES.map((e) => ({
    id: e.id,
    label: e.label,
    shortLabel: e.shortLabel,
    accent: e.accent,
    available: Boolean(env[e.bindingKey]),
  }));
}

function formatErrorMessage(status: number, bytes: Uint8Array): string {
  const rawErr = new TextDecoder().decode(bytes);
  try {
    const parsed = JSON.parse(rawErr) as { error?: string };
    if (typeof parsed.error === "string") return parsed.error;
  } catch {
    // fall through
  }
  if (/1102|exceeded resource|memory limit/i.test(rawErr)) {
    return `Exceeded Cloudflare Workers memory limit (HTTP ${status} / Error 1102).`;
  }
  if (/worker threw exception|out of memory|memory\.grow|unreachable|wasm/i.test(rawErr) || status === 500 || status === 503) {
    return `Worker crashed / ran out of memory inside Cloudflare Workers isolate (HTTP ${status}).`;
  }
  return `HTTP ${status}: ${rawErr
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 260)}`;
}

export default {
  async fetch(request: Request, env: ArenaEnv): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
      const html = renderArenaHtml({
        engines: resolveEngines(env),
        presets: PRESETS.map(({ id, label, pages }) => ({ id, label, pages })),
        defaultPreset: PRESETS[0].id,
        hasRustO3: Boolean(env.RUST_O3),
      });
      return new Response(html, {
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
        },
      });
    }

    if (request.method === "GET" && url.pathname === "/api/engines") {
      return Response.json({ engines: resolveEngines(env), presets: PRESETS });
    }

    if (request.method === "GET" && url.pathname === "/api/health") {
      const checks = await Promise.all(
        ENGINES.map(async (meta) => {
          const binding = env[meta.bindingKey];
          if (!binding) {
            return { id: meta.id, available: false, status: 503, error: "not bound" };
          }
          const t0 = performance.now();
          try {
            const res = await binding.fetch(new Request("https://engine.internal/health"));
            const health = await res.json().catch(() => null);
            return {
              id: meta.id,
              available: true,
              status: res.status,
              wallMs: +(performance.now() - t0).toFixed(2),
              health,
            };
          } catch (err) {
            return {
              id: meta.id,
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

    // Independent per-engine endpoint: POST /api/compile/:engine?preset=01-magazine-essay
    // Returns raw image/svg+xml bytes directly (no JSON-escaping, minimal memory in arena worker).
    if (request.method === "POST" && url.pathname.startsWith("/api/compile/")) {
      const engineId = url.pathname.slice("/api/compile/".length) as EngineId;
      const meta = ENGINES.find((e) => e.id === engineId);
      if (!meta) {
        return Response.json({ error: `unknown engine "${engineId}"` }, { status: 404 });
      }
      let presetId = url.searchParams.get("preset") || PRESETS[0].id;
      let rustProfile: "o3" | "oz" =
        url.searchParams.get("rustProfile") === "oz" ? "oz" : "o3";
      if (request.headers.get("content-type")?.includes("application/json")) {
        const body = (await request.json().catch(() => null)) as {
          preset?: unknown;
          rustProfile?: unknown;
        } | null;
        if (body && typeof body.preset === "string" && body.preset.length > 0) {
          presetId = body.preset;
        }
        if (body && (body.rustProfile === "oz" || body.rustProfile === "o3")) {
          rustProfile = body.rustProfile;
        }
      }

      const binding =
        engineId === "rust" && rustProfile === "o3" && env.RUST_O3
          ? env.RUST_O3
          : env[meta.bindingKey];
      if (!binding) {
        return Response.json(
          { error: `engine "${engineId}" is not bound on Cloudflare edge` },
          { status: 503 },
        );
      }

      const preset = PRESETS.find((p) => p.id === presetId);
      if (!preset) {
        return Response.json({ error: `unknown preset "${presetId}"` }, { status: 404 });
      }

      const [source, assets] = await Promise.all([
        getPresetSource(env, preset),
        getCorpusAssets(env),
      ]);

      // Use per-page NDJSON streaming on the 60-page OOM stress preset for engines that
      // support it (Rust & MoonBit) so monolithic 19 MB SVG assembly doesn't mask layout OOMs.
      const useStreamingPages = preset.id === "05-stress-tables-math-3x" && meta.id !== "blood";
      const compileFormat = useStreamingPages ? "svg-pages" : "svg";

      const t0 = performance.now();
      let res: Response;
      try {
        res = await binding.fetch(
          new Request(`https://engine.internal/compile?format=${compileFormat}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ doc: source, format: compileFormat, assets }),
          }),
        );
      } catch (err) {
        const wallMs = +(performance.now() - t0).toFixed(2);
        const msg = err instanceof Error ? err.message : String(err);
        const isOom = /unreachable|memory|resource|1102|disposed|aborted|cancelled|reset|exception/i.test(msg);
        return Response.json(
          {
            error: isOom
              ? `Out of memory in Cloudflare Workers isolate (WASM trap: ${msg})`
              : `Service binding call failed: ${msg}`,
            wallMs,
          },
          { status: isOom ? 503 : 502 },
        );
      }

      if (res.status !== 200) {
        const bytes = new Uint8Array(await res.arrayBuffer());
        const wallMs = +(performance.now() - t0).toFixed(2);
        return Response.json(
          {
            error: formatErrorMessage(res.status, bytes),
            status: res.status,
            wallMs,
          },
          { status: res.status >= 400 ? res.status : 500 },
        );
      }

      if (useStreamingPages && res.body) {
        const wallMs = +(performance.now() - t0).toFixed(2);
        const headers = new Headers({
          "Content-Type": "application/x-ndjson; charset=utf-8",
          "Cache-Control": "no-store",
          "X-Engine": meta.id,
          "X-Pages": res.headers.get("x-pages") ?? String(preset.pages),
          "X-Wall-Ms": String(wallMs),
          "X-Compile-Ms": res.headers.get("x-compile-ms") ?? "0",
          "X-Init-Ms": res.headers.get("x-init-ms") ?? "0",
          "X-Cold": res.headers.get("x-cold") ?? "0",
        });
        return new Response(res.body, { status: 200, headers });
      }

      const bytes = new Uint8Array(await res.arrayBuffer());
      const wallMs = +(performance.now() - t0).toFixed(2);

      const [digest, aspectRatio] = [await sha256Hex(bytes), extractSvgAspectRatio(bytes)];
      const headers = new Headers({
        "Content-Type": "image/svg+xml; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Engine": meta.id,
        "X-Pages": res.headers.get("x-pages") ?? String(preset.pages),
        "X-Wall-Ms": String(wallMs),
        "X-Compile-Ms": res.headers.get("x-compile-ms") ?? "0",
        "X-Init-Ms": res.headers.get("x-init-ms") ?? "0",
        "X-Cold": res.headers.get("x-cold") ?? "0",
        "X-Wasm-Mem-Before": res.headers.get("x-wasm-mem-before") ?? "0",
        "X-Wasm-Mem-After": res.headers.get("x-wasm-mem-after") ?? "0",
        "X-Out-Bytes": String(bytes.byteLength),
        "X-Sha256": digest,
      });
      if (aspectRatio) {
        headers.set("X-Svg-Aspect-Ratio", aspectRatio);
      }
      return new Response(bytes, { status: 200, headers });
    }

    return Response.json({ error: "not found" }, { status: 404 });
  },
};

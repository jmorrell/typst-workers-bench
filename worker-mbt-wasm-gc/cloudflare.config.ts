import { bindings, defineConfig, exports } from "cf/config";

export default defineConfig({
  ...(process.env.CLOUDFLARE_ACCOUNT_ID ? { accountId: process.env.CLOUDFLARE_ACCOUNT_ID } : {}),
  worker: {
    name: "typst-bench-mbt-wasm-gc",
    compatibilityDate: "2026-12-01",
    compatibilityFlags: ["wasm_esm_integration_builtins"],
    entrypoint: "src/index.ts",
    workersDev: true,
    limits: {
      cpuMs: 30000,
    },
    observability: {
      enabled: true,
      traces: {
        enabled: true,
      },
    },
    exports: {
      TypstSessionDO: exports.durableObject({ storage: "sqlite" }),
    },
    env: {
      ASSETS: bindings.assets(),
      TYPST_SESSION: bindings.durableObject({
        worker: "typst-bench-mbt-wasm-gc",
        exportName: "TypstSessionDO",
      }),
    },
  },
});

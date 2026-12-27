import { bindings, defineConfig } from "cf/config";

export default defineConfig({
  ...(process.env.CLOUDFLARE_ACCOUNT_ID ? { accountId: process.env.CLOUDFLARE_ACCOUNT_ID } : {}),
  worker: {
    name: "typst-bench-mbt-js",
    compatibilityDate: "2026-12-01",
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
    env: {
      ASSETS: bindings.assets(),
    },
  },
});

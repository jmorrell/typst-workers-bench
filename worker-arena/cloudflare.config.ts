import { bindings, defineConfig } from "cf/config";

export default defineConfig({
  ...(process.env.CLOUDFLARE_ACCOUNT_ID ? { accountId: process.env.CLOUDFLARE_ACCOUNT_ID } : {}),
  worker: {
    name: "typst-bench-arena",
    compatibilityDate: "2026-12-01",
    entrypoint: "src/index.ts",
    workersDev: true,
    observability: {
      enabled: true,
      traces: {
        enabled: true,
      },
    },
    env: {
      RUST: bindings.worker({ worker: "typst-bench-rust" }),
      RUST_O3: bindings.worker({ worker: "typst-bench-rust-o3" }),
      BLOOD: bindings.worker({ worker: "typst-bench-blood" }),
      MBT_WASM_GC: bindings.worker({ worker: "typst-bench-mbt-wasm-gc" }),
      ASSETS: bindings.assets(),
    },
  },
});

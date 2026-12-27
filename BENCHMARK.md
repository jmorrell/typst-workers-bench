# Rust Typst vs. MoonBit `typst.mbt` vs. Blood `typst-blood` on Cloudflare Workers & Native `arm64`

Head-to-head benchmark of upstream Rust Typst (`0.15.1` @ `e58a63a`, `rustc 1.100.1`), MoonBit [`jmorrell/typst.mbt`](https://github.com/jmorrell/typst.mbt) (`ef74eb87`, `moon 0.1.20261207`, optimized fork of `moonbitlang/typst.mbt`), and Blood [`jmorrell/typst-blood`](https://github.com/jmorrell/typst-blood) (`b4379d2`, `blood 0.0.19`, zero-import freestanding `wasm32-unknown-unknown`).

Live side-by-side Arena: **https://typst-bench-arena.jeremymorrell.workers.dev** · Charts & top-level overview: **[README.md](README.md)** · Reproduction suite: **[REPRODUCE.md](REPRODUCE.md)**

## Key findings

The bullets below reflect the **canonical Dec 25–26, 2026 unified 3-way run** (Section 12 and [`results/charts/`](results/charts/)), comparing Rust (`e58a63a`), Blood (`b4379d2`), and profiling-optimized MoonBit WasmGC (`ef74eb87`). Sections 1–11 preserve the chronological round-by-round engineering history, including baseline targets (`mbt-wasm`, `mbt-js`), Phase 3 streamed per-page SVG, and Durable Object incremental caching.

- **Exact 4/4 output parity across all three languages:** Rust, Blood, and MoonBit produce **100% byte-for-byte SHA-256 identical merged SVGs** across all 4 corpus documents (`83/83` pages, `32,600,596` bytes) on local `workerd`, live Cloudflare edge, and native `arm64`, plus exact PDFKit-verified page counts (`11, 11, 41, 20`, `0` `U+FFFD`).
- **Cloudflare Workers & `workerd` latency:** On local `workerd`, optimized MoonBit WasmGC wins **4/4 cold PDF** (`317–516 ms`, `1.16×–1.57×` faster than Rust) and **4/4 warm PDF** (`162–384 ms`, `1.35×–1.64×` faster than Rust); Blood beats Rust on `04-stress-tables-math` (`446` vs. `528 ms` PDF; `371` vs. `524 ms` SVG). On same-minute interleaved **live Cloudflare edge (`YVR`)**, all three engines complete **`24/24 ok` (`100%`)**: MoonBit leads `02-academic-paper` (`603 ms` PDF / `464 ms` SVG) and `03-magpie-anthology` (`883 ms` PDF / `799 ms` SVG, `2.6×` faster than Rust's `2,312 ms` PDF), while Blood leads `01-magazine-essay` (`634 ms` PDF / `570 ms` SVG) and `04-stress-tables-math` (`2,279 ms` PDF / `1,001 ms` SVG). Linear-memory engines keep edge `wall - cpu` gaps minimal (Rust `3–121 ms`, Blood `2–72 ms`), whereas MoonBit WasmGC incurs `135–713 ms` of V8 GC wall-time coordination under 128 MiB isolate pressure.
- **Bundle size, cold init & the 128 MiB memory cap:** MoonBit WasmGC (`ef74eb87`) ships the smallest raw binary (**`7.84 MiB`**) and gzip Worker upload (**`4.22 MiB`**, vs. Blood **`4.24 MiB`** and Rust **`7.59 MiB`**) after cutting `wasm:js/string-constants` imports by `93.6%` and eliminating a `2.91 s` / `553 MiB` V8 TurboFan tier-up in `start()` (dropping `workerd` cold `/health` physical footprint `673 → 120 MiB`). Blood (`<1 ms` instantiate, `3 ms` cold init) and Rust (`1 ms` / `18 ms`) lead cold init and ship `0` host imports. Under `WORKERD_ISOLATE_MEMORY_MB=128`, both **MoonBit WasmGC (`8/8`, `1.44–12.75 MiB` linear, `248–345 MiB` whole-process peak)** and **Blood (`8/8`, `<=105.5 MiB` linear, `476–699 MiB` whole-process peak due to V8 JIT)** pass every document, while Rust fails `4/8` cells (`01/03/04` SVG and `04` PDF at `169.6 MiB` linear peak).
- **Native `arm64` CLI reality (Apple M6, 12 cores):** Across the 83-page corpus, Rust MT (`662 ms`) and Blood MT (`680 ms`) are within `2.8%` on PDF (Blood wins `01` and `04`), while Blood MT (`595 ms`) beats Rust MT (`658 ms`, `1.11×`) on SVG; single-threaded MoonBit runs `1,043 ms` PDF / `1,004 ms` SVG. Single-threaded peak footprint (`ri_phys_footprint`) is lowest on Blood (`130.1 MiB`) and MoonBit (`135.2 MiB`) vs. Rust (`171.1 MiB`). Stripped binary sizes minus embedded fonts (`9.49 MiB`): Blood `12.0 MiB` (`0` embedded fonts), MoonBit `18.6 + 9.5 = 28.1 MiB`, Rust `34.0 + 9.5 = 43.5 MiB`.
- **Toolchain compile times (Wasm vs. Native split):** For Wasm release builds, MoonBit is **`16.2×` faster clean** (`4.5 s` clean / `2.3 s` 1-line incremental) than Rust (`72.7 s` / `39.0 s` full LTO), and Blood is `10.8×` faster incrementally (`41.5 s` clean / `3.6 s` incremental). On **native `arm64` release builds**, however, MoonBit's C backend emits a single `236.8 MB` `cmd.c` file that spends `82.6 s` in `clang` (`8.0 s moonc + 82.6 s clang = 90.6 s` clean, `87.7 s` incremental), making it slower than both Rust (`83.0 s` / `30.0 s` thin LTO) and Blood (`41.1 s` / `2.2 s` thin LTO; `80.5 s` / `44.8 s` full LTO).
- **Per-page streaming SVG & Durable Object `evict(1)` incremental live editing (Sections 7–9):** Streaming NDJSON per-page SVG (`svg-pages`) locks WasmGC linear memory flat at `1.44 MiB` and eliminates monolithic export spikes. In Durable Object sessions (`Source::replace`), tuning cache depth from desktop `evict(10)` down to **`evict(1)`** — plus skipping `evict()` and preserving the last valid `Source` on mid-typing syntax errors — cuts warm 41-page live-edit rebuilds by **`8×–25×`** (`100–389 ms` edge CPU), cuts Rust unexpected DO resets by `78%`, slashes WasmGC doc `04` GC thrashing `8×–15×`, and preserves instant post-syntax-error recovery (`109 ms` Rust / `299 ms` WasmGC p50, `100%` SHA-256 parity).
- **MoonBit Linear WASM and MoonBit JS are strictly dominated on Workers (Sections 1–4):** Linear WASM (`23.56 MiB` raw / `5.34 MiB` gzip) is `1.8×–2.3×` slower than WasmGC with `150–300 MiB` power-of-two linear heap jumps. MoonBit JS (`54.8 MiB` bundle, `876 ms` startup) is `7×–13×` slower and hits Cloudflare's 30 s `exceededCpu` ceiling on heavy documents.

---

## Test setup

- **Corpus (`docs-corpus/`):** Four multi-page Typst documents sharing 17 font files (9.23 MiB raw, loaded on cold start via Workers Static Assets `env.ASSETS`) and 4 embedded document assets (`photo.jpg` 223 KB, `diagram.png` 44 KB, `chart.svg` 4.2 KB, `refs.bib` 6.9 KB):
  - `01-magazine-essay` (11 pages): 2-column magazine layout, drop caps, JPEG/PNG floats, footnotes, blockquotes, booktabs tables, syntax-highlighted code.
  - `02-academic-paper` (11 pages): 2-column math paper, numbered theorems/lemmas, aligned equations, cross-references, SVG/PNG figures, BibTeX bibliography.
  - `03-magpie-anthology` (41 pages): multi-chapter book with outline TOC, List of Figures, List of Tables, multi-pass `counter(page).final()` and `query()` running headers, Tufte margin notes.
  - `04-stress-tables-math` (20 pages): multi-page spanning tables with repeating headers, nested 2x2 sub-grids inside cells, inline/display math inside table cells, footnotes inside tables, mixed Greek/Cyrillic/math Unicode.
- **Cache fairness:** Both Rust (`comemo::evict(0)`) and MoonBit (`@library.evict(0)`) evict memoization caches after every compile call so warm iterations measure fresh layout/codegen rather than memoized cache hits.
- **Toolchains:** `rustc 1.100.1` (`wasm32-unknown-unknown`, `opt-level = "z"`, `lto = true`, `codegen-units = 1`, `panic = "abort"`, `strip = true`), `moon 0.1.20261207`, `blood 0.0.19`, Binaryen `wasm-opt` 134, `wrangler 4.176.0`, `cf 1.1.0`. Local machine: Apple Silicon `arm64`, macOS 27.2.1. Edge PoP: `YVR` (Vancouver, WNAM).

---

## 1. Bundle size and WASM section breakdown

Source: [`results/wasm-sections.json`](results/wasm-sections.json). All Workers stay under Cloudflare Paid's 10 MiB compressed Worker upload limit.

| Engine | Artifact | Total Raw | Total Gzip | `code` (Raw / Gzip) | `data` (Raw / Gzip) | `import` (Raw / Gzip) | `type` Raw | Initial Linear Mem |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Rust WASM** | raw (`cargo --release`) | 21.00 MiB | 7.83 MiB | 11.96 / 3.99 MiB | 8.98 / 3.79 MiB | 0.00 / 0.00 MiB | 3.2 KB | 10.00 MiB |
| **Rust WASM** | `wasm-opt -Oz` | 19.02 MiB | 7.67 MiB | 10.09 / 3.80 MiB | 8.87 / 3.82 MiB | 0.00 / 0.00 MiB | 3.7 KB | 10.00 MiB |
| **MoonBit Linear WASM** | raw (`moon --target wasm`) | 26.24 MiB | 6.65 MiB | 7.37 / 2.94 MiB | 18.69 / 3.66 MiB | 0.00 / 0.00 MiB | 10.7 KB | 18.75 MiB |
| **MoonBit Linear WASM** | `wasm-opt -Oz` | 23.56 MiB | 5.34 MiB | 4.85 / 1.63 MiB | 18.66 / 3.69 MiB | 0.00 / 0.00 MiB | 4.4 KB | 18.75 MiB |
| **MoonBit WasmGC** | raw (`moon --target wasm-gc`) | 17.47 MiB | 5.80 MiB | 6.50 / 2.40 MiB | 0.77 / 0.26 MiB | 9.43 / 2.89 MiB | 388.2 KB | 0.06 MiB |
| **MoonBit WasmGC** | `wasm-opt -Oz` | **15.26 MiB** | **5.06 MiB** | **4.68 / 1.80 MiB** | **0.78 / 0.27 MiB** | 9.41 / 2.86 MiB | 162.1 KB | **0.06 MiB** |
| **MoonBit JS** | raw (`moon --target js`) | 48.51 MiB | 6.46 MiB | n/a | n/a | n/a | n/a | 0 MiB |
| **MoonBit JS** | Wrangler bundle (`index.js`) | 54.83 MiB | 6.89 MiB | n/a | n/a | n/a | n/a | 0 MiB |

### Why MoonBit WasmGC is smaller than both Rust and MoonBit Linear WASM

1. **String encoding shift (`data` to `import`):** In linear `wasm`, MoonBit stores every string literal (Unicode tables, hyphenation tries, syntect grammars, CSL locales) as UTF-16LE inside the `data` section (18.66 MiB raw, requiring 18.75 MiB initial linear memory). With `use-js-builtin-string: true` and `imported-string-constants: "wasm:js/string-constants"`, MoonBit emits all string literals as UTF-8 global imports in the `import` section (9.41 MiB raw / 2.86 MiB gzip). That cuts raw constant storage in half and drops initial linear memory to 1 page (64 KB).
2. **Code size:** After `wasm-opt -Oz`, MoonBit WasmGC's `code` section is 4.68 MiB raw (1.80 MiB gzip), less than half of Rust's 10.09 MiB raw (3.80 MiB gzip). `wasm-opt -Oz` also dead-code-eliminated `console.log`, leaving zero non-builtin JS imports.
3. **Sourcemap caveat on MoonBit JS:** Wrangler emits a 68.65 MiB `index.js.map` alongside the 54.83 MiB `index.js`. Cloudflare rejects sourcemaps over 60 MiB (`APIError [10021]`), so `typst-bench-mbt-js` must deploy with sourcemaps stripped.

---

## 2. Toolchain compile times

Source: [`results/toolchain-build-times.json`](results/toolchain-build-times.json). Measured on Apple Silicon `arm64`. Clean builds compile the full Typst engine from source with local package/crate caches warm (`_build/<target>` removed for MoonBit; `cargo clean` for Rust). Incremental builds add a 1-line no-op statement inside the `compile` function.

| Target | Clean Full Build | Crate Clean (Deps Cached) | 1-Line Incremental | `wasm-opt -Oz` / Bundle | Clean + Opt Total | Inc + Opt Total |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| **Rust WASM** (`opt-level="z"`, LTO) | 74.17 s | 40.67 s | 38.62 s | 4.88 s (`wasm-opt`) | 79.05 s | 43.49 s |
| **MoonBit Linear WASM** | 4.81 s | n/a | 2.61 s | 5.96 s (`wasm-opt`) | 10.77 s | 8.56 s |
| **MoonBit WasmGC** | 4.37 s | n/a | 2.27 s | 9.62 s (`wasm-opt`) | 13.98 s | 11.89 s |
| **MoonBit JS** | **4.03 s** | n/a | **1.73 s** | **2.34 s** (esbuild) | **6.37 s** | **4.08 s** |

- **Why Rust incremental takes 38.62 s:** Release `lto = true` with `codegen-units = 1` forces whole-program LLVM LTO relinking across all Typst crates on every 1-line edit to `rust-engine/src/lib.rs`. Without `lto = true`, Rust WASM shrinks less and risks breaching the 10 MiB gzip Worker limit.
- **Why WasmGC `wasm-opt -Oz` takes 9.62 s:** Binaryen's GC type-hierarchy and dead-field passes (`--enable-gc`) run over 162 KB of WasmGC struct/array types, roughly double the time of linear WASM `wasm-opt` (4.88-5.96 s), while still trimming 2.21 MiB raw / 0.74 MiB gzip.

---

## 3. Local `wrangler dev` (`workerd`) benchmark

Source: [`results/local-bench.json`](results/local-bench.json). Each `(engine, doc, format)` ran in a fresh `workerd` process: 1 cold request followed by 5 warm requests for the 3 WASM engines and 3 warm requests for `mbt-js`. All 32 cells succeeded with 0 crashes and 100% page parity.

### Cold `/health` initialization (17 fonts from `env.ASSETS`)

| Engine | `wasmInstantiateMs` | `fontsFetchMs` | `fontsLoadMs` | Total `initMs` | Linear Mem (Init -> After Fonts) | `workerd` RSS (Before -> After) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| **Rust WASM** | **1 ms** | 13 ms | **9 ms** | **23 ms** | 10.0 -> 19.7 MiB | 196.0 -> 242.9 MB |
| **MoonBit Linear WASM** | 6 ms | 13 ms | 10 ms | 29 ms | 37.5 -> 37.5 MiB | 207.9 -> 272.6 MB |
| **MoonBit WasmGC** | 29 ms | 14 ms | 13 ms | 56 ms | 0.06 -> 1.44 MiB | 188.1 -> 303.6 MB |
| **MoonBit JS** | 0 ms | 15 ms | 16 ms | 31 ms | 0 -> 0 MiB | 449.0 -> 459.7 MB |

### Compilation latency (cold + warm p50 / p95), linear memory, and `workerd` RSS

| Document (Pages) | Format | Metric | Rust WASM | MoonBit Linear WASM | MoonBit WasmGC | MoonBit JS | WasmGC vs. Rust (p50) |
| --- | --- | --- | ---: | ---: | ---: | ---: | --- |
| `01-magazine-essay` (11p) | PDF | Cold / **Warm p50** / p95 | 536 / **271** / 322 ms | 742 / **467** / 500 ms | 457 / **241** / 264 ms | 1,252 / **895** / 895 ms | **WasmGC 1.12x faster** |
| `01-magazine-essay` (11p) | PDF | Linear Mem / Peak RSS | 127.8 MiB / 433.7 MB | 75.0 MiB / 361.6 MB | 1.4 MiB* / 594.7 MB | 0 MiB / 709.5 MB | |
| `01-magazine-essay` (11p) | SVG | Cold / **Warm p50** / p95 | 549 / **302** / 309 ms | 850 / **502** / 509 ms | 462 / **275** / 283 ms | 1,389 / **897** / 970 ms | **WasmGC 1.10x faster** |
| `01-magazine-essay` (11p) | SVG | Linear Mem / Peak RSS | 132.7 MiB / 450.1 MB | 150.0 MiB / 397.9 MB | 5.3 MiB* / 576.1 MB | 0 MiB / 795.4 MB | |
| `02-academic-paper` (11p) | PDF | Cold / **Warm p50** / p95 | 448 / **264** / 288 ms | 671 / **454** / 486 ms | 416 / **236** / 280 ms | 1,200 / **793** / 905 ms | **WasmGC 1.12x faster** |
| `02-academic-paper` (11p) | PDF | Linear Mem / Peak RSS | 65.4 MiB / 382.2 MB | 75.0 MiB / 369.7 MB | 1.4 MiB* / 624.8 MB | 0 MiB / 718.5 MB | |
| `02-academic-paper` (11p) | SVG | Cold / **Warm p50** / p95 | 499 / **281** / 291 ms | 768 / **501** / 512 ms | 529 / **274** / 298 ms | 1,355 / **921** / 942 ms | **WasmGC 1.03x faster** |
| `02-academic-paper` (11p) | SVG | Linear Mem / Peak RSS | 73.7 MiB / 413.4 MB | 150.0 MiB / 408.9 MB | 6.3 MiB* / 606.5 MB | 0 MiB / 811.4 MB | |
| `03-magpie-anthology` (41p) | PDF | Cold / **Warm p50** / p95 | 766 / **493** / 500 ms | 1,042 / **761** / 803 ms | 585 / **391** / 401 ms | 1,812 / **1,271** / 1,398 ms | **WasmGC 1.26x faster** |
| `03-magpie-anthology` (41p) | PDF | Linear Mem / Peak RSS | 113.8 MiB / 424.8 MB | 150.0 MiB / 372.0 MB | 1.4 MiB* / 542.2 MB | 0 MiB / 792.2 MB | |
| `03-magpie-anthology` (41p) | SVG | Cold / **Warm p50** / p95 | 856 / **606** / 653 ms | 1,219 / **908** / 927 ms | 705 / **505** / 529 ms | 2,118 / **1,640** / 1,699 ms | **WasmGC 1.20x faster** |
| `03-magpie-anthology` (41p) | SVG | Linear Mem / Peak RSS | 139.5 MiB / 472.3 MB | 150.0 MiB / 434.6 MB | 12.8 MiB* / 598.2 MB | 0 MiB / 760.7 MB | |
| `04-stress-tables-math` (20p) | PDF | Cold / **Warm p50** / p95 | 770 / **606** / 630 ms | 1,481 / **1,244** / 1,277 ms | 711 / **542** / 553 ms | 3,175 / **2,617** / 2,769 ms | **WasmGC 1.12x faster** |
| `04-stress-tables-math` (20p) | PDF | Linear Mem / Peak RSS | 169.8 MiB / 464.8 MB | 150.0 MiB / 421.5 MB | 1.4 MiB* / 595.0 MB | 0 MiB / 939.8 MB | |
| `04-stress-tables-math` (20p) | SVG | Cold / **Warm p50** / p95 | 758 / **616** / 657 ms | 1,526 / **1,278** / 1,336 ms | 799 / **582** / 654 ms | 3,271 / **2,692** / 2,727 ms | **WasmGC 1.06x faster** |
| `04-stress-tables-math` (20p) | SVG | Linear Mem / Peak RSS | 172.9 MiB / 487.3 MB | 300.0 MiB / 445.1 MB | 7.1 MiB* / 627.6 MB | 0 MiB / 989.1 MB | |

*\*For MoonBit WasmGC, linear memory holds only the staging/output transfer buffer (`1.44 MiB` for PDF, up to `12.75 MiB` for the 13.3 MB anthology SVG). All AST, layout, and font objects live on V8's WasmGC heap, reflected in `workerd` RSS.*

### Why MoonBit WasmGC beat Rust WASM 8/8 locally

1. **Bump-pointer nursery allocation vs. `dlmalloc` + `Arc`:** Typst allocates millions of short-lived syntax, style, frame, and glyph objects across multi-pass layout. In WasmGC, V8 allocates these in a generational nursery with bump-pointer allocation and frees dead generations without touching individual objects. In linear `wasm32`, Rust pays `dlmalloc` free-list management, `Arc` reference counts, and `opt-level = "z"` size-optimized codegen (which restricts inlining and unrolling).
2. **Native V8 strings vs. UTF-16 linear memory:** MoonBit linear WASM runs 1.9x to 2.3x slower than MoonBit WasmGC on the exact same MoonBit codebase because linear WASM runs MoonBit's own reference-counted linear allocator (which grows in power-of-two jumps: 37.5 -> 75 -> 150 -> 300 MiB) and UTF-16 linear strings, whereas WasmGC delegates object allocation and string operations (`wasm:js-string`) to V8 TurboFan.

---

## 4. Deployed Cloudflare edge benchmark and observability

Source: [`results/edge-bench.json`](results/edge-bench.json), [`results/cf-logs-raw.json`](results/cf-logs-raw.json), and [`results/cf-traces-all.json`](results/cf-traces-all.json).

### Deploy results (`cf deploy`)

| Worker | Live URL | Upload Raw | Upload Gzip | Cloudflare Deploy Startup | Deploy Status |
| --- | --- | ---: | ---: | ---: | --- |
| `typst-bench-rust` | `https://typst-bench-rust.jeremymorrell.workers.dev` | 19.03 MiB | 7.69 MiB | **29 ms** | Deployed |
| `typst-bench-mbt` | `https://typst-bench-mbt.jeremymorrell.workers.dev` | 23.57 MiB | 5.38 MiB | **50 ms** | Deployed |
| `typst-bench-mbt-wasm-gc` | `https://typst-bench-mbt-wasm-gc.jeremymorrell.workers.dev` | **15.26 MiB** | **5.08 MiB** | **88 ms** | Deployed |
| `typst-bench-mbt-js` | `https://typst-bench-mbt-js.jeremymorrell.workers.dev` | 54.83 MiB | 7.01 MiB | **876 ms** | Deployed (only after stripping 68.7 MiB `.js.map`) |

### Edge execution latency and outcomes (Cloudflare `logs.workersLogs` telemetry + client wall time)

Note on timing: Cloudflare Workers freezes `performance.now()` during synchronous CPU work (Spectre mitigation), so the in-isolate `X-Compile-Ms` header reads `0 ms` on edge. The authoritative edge compute numbers below come from Cloudflare's hypervisor-recorded `$workers.cpuTimeMs`, `$workers.wallTimeMs`, and `$workers.outcome` in `logs.workersLogs` (and matching `attributes['cpu_time_ms']` / `attributes['wall_time_ms']` in `logs.traces`). Five requests per `(doc, format)` for WASM engines; 3 requests for `mbt-js` (stopped after 2 consecutive HTTP 503s).

| Document (Pages) | Format | Metric | Rust WASM | MoonBit Linear WASM | MoonBit WasmGC | MoonBit JS |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| `01-magazine-essay` (11p) | PDF | Edge CPU p50 (min-max) | 856 ms (807-1,976) | 1,409 ms (1,363-2,867) | **794 ms** (705-1,784) | 8,003 ms (5,636-22,375) |
| | | Edge Wall p50 / Client Wall p50 | **862** / 898 ms | 1,440 / 1,532 ms | 992 / 1,120 ms | 8,874 / 6,363 ms |
| | | Outcomes / Peak Linear Mem | 5/5 `ok` / 126.1 MiB | 5/5 `ok` / 75.0 MiB | 5/5 `ok` / 1.4 MiB* | 3/3 `ok` / 0 MiB |
| `01-magazine-essay` (11p) | SVG | Edge CPU p50 (min-max) | 941 ms (913-1,000) | 1,612 ms (1,520-1,979) | **918 ms** (889-1,072) | 6,178 ms (5,962-6,254) |
| | | Edge Wall p50 / Client Wall p50 | **980** / 1,096 ms | 1,671 / 1,838 ms | 1,137 / 1,233 ms | 6,775 / 6,872 ms |
| | | Outcomes / Peak Linear Mem | 5/5 `ok` / 134.1 MiB | 5/5 `ok` / 150.0 MiB | 5/5 `ok` / 5.3 MiB* | 3/3 `ok` / 0 MiB |
| `02-academic-paper` (11p) | PDF | Edge CPU p50 (min-max) | 829 ms (802-992) | 1,538 ms (1,418-2,702) | **805 ms** (709-1,117) | 8,373 ms (6,794-24,074) |
| | | Edge Wall p50 / Client Wall p50 | **832** / 931 ms | 1,585 / 1,636 ms | 1,017 / 1,098 ms | 9,147 / 9,209 ms |
| | | Outcomes / Peak Linear Mem | 5/5 `ok` / 134.1 MiB | 5/5 `ok` / 150.0 MiB | 5/5 `ok` / 5.3 MiB* | 3/3 `ok` / 0 MiB |
| `02-academic-paper` (11p) | SVG | Edge CPU p50 (min-max) | 878 ms (803-1,339) | 1,689 ms (1,650-2,139) | **849 ms** (800-1,181) | 7,977 ms (7,977-20,974) |
| | | Edge Wall p50 / Client Wall p50 | **910** / 1,016 ms | 1,770 / 1,892 ms | 1,067 / 1,155 ms | 8,641 / 8,765 ms |
| | | Outcomes / Peak Linear Mem | 5/5 `ok` / 134.1 MiB | 5/5 `ok` / 150.0 MiB | 5/5 `ok` / 6.3 MiB* | **2/3 `ok`, 1 `exceededCpu`** |
| `03-magpie-anthology` (41p) | PDF | Edge CPU p50 (min-max) | 1,629 ms (1,454-1,891) | 2,798 ms (2,275-2,955) | **1,225 ms** (1,183-2,368) | 17,981 ms (14,586-21,848) |
| | | Edge Wall p50 / Client Wall p50 | 1,673 / 1,811 ms | 2,905 / 3,078 ms | **1,484** / **1,564 ms** | 19,553 / 15,800 ms |
| | | Outcomes / Peak Linear Mem | 5/5 `ok` / 134.1 MiB | 5/5 `ok` / 150.0 MiB | 5/5 `ok` / 6.3 MiB* | 3/3 `ok` / 0 MiB |
| `03-magpie-anthology` (41p) | SVG | Edge CPU p50 (min-max) | **1,940 ms** (1,844-2,246) | 3,432 ms (2,927-3,898) | 2,446 ms (2,200-2,575) | 20,903 ms (20,903-23,393) |
| | | Edge Wall p50 / Client Wall p50 | **2,070** / 2,173 ms | 3,678 / 3,778 ms | 2,856 / 2,709 ms | 22,591 / 22,776 ms |
| | | Outcomes / Peak Linear Mem | 5/5 `ok` / 150.1 MiB | 5/5 `ok` / 150.0 MiB | 5/5 `ok` / 12.8 MiB* | **2/3 `ok`, 1 `exceededCpu`** |
| `04-stress-tables-math` (20p) | PDF | Edge CPU p50 (min-max) | **2,466 ms** (2,328-2,760) | 5,053 ms (4,695-5,226) | 2,840 ms (2,426-3,515) | **0/2 (`exceededCpu` >30s)** |
| | | Edge Wall p50 / Client Wall p50 | **2,554** / 2,702 ms | 5,310 / 5,514 ms | 3,581 / 3,710 ms | HTTP 503 (32.4-35.8 s) |
| | | Outcomes / Peak Linear Mem | 5/5 `ok` / 199.4 MiB | 5/5 `ok` / 150.0 MiB | 5/5 `ok` / 12.8 MiB* | **0/2 `exceededCpu`** |
| `04-stress-tables-math` (20p) | SVG | Edge CPU p50 (min-max) | **2,572 ms** (2,514-3,634) | 5,644 ms (5,478-6,125) | 4,671 ms (4,652-4,941) | **0/2 (`exceededCpu` >30s)** |
| | | Edge Wall p50 / Client Wall p50 | **2,764** / 3,087 ms | 5,950 / 6,132 ms | 5,642 / 6,035 ms | HTTP 503 (32.2-32.6 s) |
| | | Outcomes / Peak Linear Mem | 5/5 `ok` / 164.8 MiB | 5/5 `ok` / 173.2 MiB | **4/5 `ok`, 1 `exceededMemory`** | **0/2 `exceededCpu`** |

### Cloudflare Observability (`logs.traces` and `logs.workersLogs`) summary

Query window: `2026-12-17T23:24:00Z` to `2026-12-18T00:00:00Z` (`589` trace spans across `logs.traces`, `147` worker invocation events across `logs.workersLogs`).

| Service | Total Trace Spans | `GET /health` Span | `env.ASSETS` `fetch` p50 / p95 | `POST /compile` Outcomes (`logs.workersLogs`) | Exact Edge Failure Causes |
| --- | ---: | ---: | ---: | --- | --- |
| `typst-bench-rust` | 194 | 747 ms | 13 / 224 ms | 40/40 `ok` | None |
| `typst-bench-mbt` | 143 | 847 ms | 16 / 266 ms | 40/40 `ok` | None |
| `typst-bench-mbt-wasm-gc` | 161 | 491 ms | 19 / 284 ms | 39/40 `ok`, 1 `exceededMemory` | `04-stress-tables-math` SVG: HTTP 503 (`exceededMemory`, 4,601 ms CPU, 5,358 ms wall) |
| `typst-bench-mbt-js` | 91 | 2,105 ms | 23 / 301 ms | 16/22 `ok`, 6 `exceededCpu` | 30 s `limits.cpuMs` exceeded on doc 02 SVG (1/3), doc 03 SVG (1/3), doc 04 PDF (2/2), doc 04 SVG (2/2) |

### Explaining the edge divergence between MoonBit WasmGC and Rust WASM

On local `workerd`, MoonBit WasmGC beat Rust on 8/8 cases. On live Cloudflare edge, MoonBit WasmGC still beat Rust on CPU time for 5/8 cases (`01` PDF/SVG, `02` PDF/SVG, and `03` 41-page PDF at 1,225 ms vs. 1,629 ms), yet lost on edge wall time on 7/8 cases and hit 1 `exceededMemory` on `04` SVG. Two measurable effects explain this:

1. **V8 GC wall-time overhead under tight isolate memory:** Compare `wallTimeMs - cpuTimeMs` on edge. Rust's gap is 3-44 ms on PDFs (almost pure synchronous execution). MoonBit WasmGC's gap is 198-218 ms on 11-page docs, 259 ms on the 41-page PDF, and 741-971 ms on the 20-page stress tables. Under Cloudflare's 128 MB heap pressure, V8 runs frequent incremental/concurrent GC cycles across the WasmGC heap, adding both CPU time and wall-time coordination pauses.
2. **SVG string + scratch buffer peak on `04-stress-tables-math`:** Combining heavy nested-table layout allocations with a 7.37 MiB SVG string and linear scratch copy pushed one `typst-bench-mbt-wasm-gc` run over the edge memory ceiling (`exceededMemory`), whereas Rust's linear memory allocator was recycled cleanly between requests after peaking at 199.4 MiB on doc 04 PDF (evidenced by doc 04 SVG starting in a fresh isolate at 19.69 MiB).

---

## 5. Output parity and live Arena

- **SVG byte-for-byte parity:** Across all 4 engines (`rust`, `mbt-wasm`, `mbt-wasm-gc`, `mbt-js`), every document produced the exact same SHA-256 digest:
  - `01-magazine-essay` (11p, 5,490,268 B): `a44dd14488b9...`
  - `02-academic-paper` (11p, 6,438,828 B): `532675b61f83...`
  - `03-magpie-anthology` (41p, 13,296,664 B): `536a85efa1b8...`
  - `04-stress-tables-math` (20p, 7,374,836 B): `628f09547f93...`
- **PDF parity and visual inspection:** All 3 MoonBit targets produce byte-identical PDFs (`mbt3SameSha=true`). MoonBit PDFs are 2.3%-4.5% larger than Rust PDFs because of deflate compression ratios (`pdflite` pure-MoonBit zlib vs. Rust `flate2`/`miniz_oxide`). macOS PDFKit parsed every PDF with exact page counts (`11, 11, 41, 20`), and sample PNGs rendered via [`scripts/render-pdf-pages.swift`](scripts/render-pdf-pages.swift) in `results/outputs/png/` visually match across Rust and MoonBit WasmGC.
- **Live Side-by-Side Arena:** Deployed to **https://typst-bench-arena.jeremymorrell.workers.dev** (`worker-arena/`) using Cloudflare Service Bindings (`RUST`, `MBT_WASM`, `MBT_WASM_GC`, `MBT_JS`) so each engine runs in its own isolated 128 MB Worker.
  - Verified live via `POST /api/compile` (parallel and `?mode=seq`) on the Quick 1-Page Starter, 11-page `01-magazine-essay` SVG (`pagesMatch: true`, `byteIdentical: true`, MoonBit WasmGC 1,497 ms vs. Rust 1,619 ms), and 41-page `03-magpie-anthology` PDF (MoonBit WasmGC 1,513 ms vs. Rust 2,205 ms, 1.46x faster) and SVG (both 41/41, byte-identical).

---

## 6. Architectural takeaway for Magpie

1. **For production Magpie PDF/SVG rendering on Cloudflare Workers today, ship Rust WASM (`typst-bench-rust`) as the primary engine.** It delivered 40/40 HTTP 200 across every document on edge, starts in 29 ms (3x faster than WasmGC's 88 ms), stays predictable under pathological table/math layouts (2.5 s CPU on doc 04 with zero OOMs), and keeps upload size well within limits (7.69 MiB gzip).
2. **Keep MoonBit WasmGC (`typst.mbt` + `wasm_esm_integration_builtins`) on the radar as a serious contender for article-length documents and rapid iteration.** It already beats Rust WASM on both bundle size (5.06 MiB gzip vs. 7.69 MiB gzip), compile times (4.4 s clean / 2.3 s incremental vs. 74.2 s / 38.6 s), and edge CPU latency on normal editorial essays, academic papers, and 41-page PDFs (1.03x to 1.33x faster CPU). The only blocker to making it primary on Workers is V8 GC memory pressure on pathological layouts (`04-stress-tables-math` SVG hit 1 `exceededMemory`).
3. **Do not use MoonBit linear WASM or MoonBit JS for Typst on Workers.** Linear WASM is strictly dominated by WasmGC on size (5.34 vs. 5.06 MiB gzip) and speed (1.8x-2.3x slower) while risking 150-300 MiB power-of-two linear heap jumps. MoonBit JS is 7x-13x slower, carries a 54.8 MiB bundle (876 ms startup), and hits Cloudflare's 30 s CPU ceiling on heavy documents.
4. **Operational note for Magpie Workers deployment:** Isolate Typst compilation in a dedicated Service Binding Worker (as `worker-arena` does) rather than bundling it into the main app Worker. That preserves the 10 MiB compressed Worker script budget for the main app, gives Typst its own 128 MB memory pool, and lets the main Worker measure real edge latency across the async `binding.fetch()` boundary even with Workers' frozen synchronous clock.

---

## 7. Reliability — Streaming Per-Page SVG vs. Merged SVG (Phase 3A)

Source: [`results/streaming-reliability.json`](results/streaming-reliability.json), [`scripts/bench-streaming-reliability.mjs`](scripts/bench-streaming-reliability.mjs). Implemented with **zero fork** of `vendor/typst.mbt` or `vendor/typst`.

### Architecture

In Phase 2, `POST /compile` with `format: "svg"` built a single monolithic merged SVG (`svg_merged`: 7.37 MiB on doc 04, 13.30 MiB on doc 03) inside WASM, UTF-8 encoded it, copied it into linear scratch memory (growing WasmGC linear memory up to 12.75 MiB), and cloned it again in JS — creating a 40–60 MB peak memory spike on top of the laid-out `PagedDocument`.

Phase 3 adds staged exports to both [`mbt-engine/engine.mbt`](mbt-engine/engine.mbt) (`ffi_wasm_gc.mbt`) and [`rust-engine/src/lib.rs`](rust-engine/src/lib.rs):
- `compile_doc(evict_max_age)` — compiles and holds `PagedDocument`, returning page count.
- `render_svg_page(page_index)` — drops the prior page buffer first, then exports only page `i` via upstream `@svg.svg` / `typst_svg::svg`.
- `render_pdf()` — exports PDF from the held `PagedDocument`.
- `drop_doc()` — releases `PagedDocument` and `output`, then runs `@library.evict(max_age)` / `comemo::evict(max_age)`.

In [`shared/worker-core.ts`](shared/worker-core.ts), `format: "svg-pages"` returns an NDJSON `ReadableStream` (`application/x-ndjson`, one `{"page":i,"svg":"<svg ...>...</svg>"}\n` per pull) guarded by an async isolate mutex so concurrent requests cannot interleave and client aborts cleanly run `drop_doc()`. Single-page rendering (`format: "svg-page"` or `format: "svg"` + `page: <0-based>`) renders only the requested page, while legacy `format: "svg"` remains backward-compatible. Bundle upload sizes stayed identical (`typst-bench-mbt-wasm-gc`: **5.08 MiB** gzip, 89 ms startup; `typst-bench-rust`: **7.69 MiB** gzip, 34 ms startup).

### Before vs. After: 10x Live Cloudflare Edge Reliability Stress Test + Local `workerd` RSS

Ten consecutive stateless compiles of full streamed `svg-pages` on live Cloudflare edge (`YVR`), joined 10/10 per cell against hypervisor `$workers.cpuTimeMs`, `$workers.wallTimeMs`, and `$workers.outcome` in `logs.workersLogs`. Local `workerd` numbers compare Phase 2 merged `svg` vs. Phase 3 streamed `svg-pages` in fresh isolates (1 cold + 5 warm).

| Engine | Document (Pages) | Mode | Edge Outcomes | Edge CPU p50 (min–max) | Edge Wall p50 | `wall - cpu` GC Gap p50 | Edge Linear Mem | Local `workerd` Peak RSS | Local Warm Wall p50 |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| **MoonBit WasmGC** | `04-stress-tables-math` (20p) | Phase 2 Merged `svg` | **4/5 `ok`, 1 `exceededMemory`** | 4,671 ms (4,652–4,941) | 5,642 ms | 971 ms | 7.13 MiB* | 671.8 MB | 609.2 ms |
| **MoonBit WasmGC** | `04-stress-tables-math` (20p) | **Phase 3 Streamed `svg-pages`** | **10/10 `ok` (0 OOM)** | **3,570 ms** (3,293–4,532) | **4,339 ms** | **797 ms** (-18%) | **1.44 MiB*** | **626.3 MB** (-45.5 MB) | **598.3 ms** |
| **MoonBit WasmGC** | `03-magpie-anthology` (41p) | Phase 2 Merged `svg` | 5/5 `ok` | 2,446 ms (2,200–2,575) | 2,856 ms | 410 ms | 12.75 MiB* | 625.9 MB | 553.9 ms |
| **MoonBit WasmGC** | `03-magpie-anthology` (41p) | **Phase 3 Streamed `svg-pages`** | **10/10 `ok` (0 OOM)** | **1,920 ms** (1,837–2,453) | **2,182 ms** | **258 ms** (-37%) | **1.44 MiB*** | **550.3 MB** (-75.6 MB) | **540.3 ms** |
| **Rust WASM** | `04-stress-tables-math` (20p) | Phase 2 Merged `svg` | 5/5 `ok` | 2,572 ms (2,514–3,634) | 2,764 ms | 192 ms | 164.8 MiB | 461.9 MB | 643.3 ms |
| **Rust WASM** | `04-stress-tables-math` (20p) | **Phase 3 Streamed `svg-pages`** | **10/10 `ok` (0 OOM)** | 2,804 ms (2,464–4,335) | 2,923 ms | **116 ms** (-40%) | 165.0 MiB | **451.9 MB** (-10.0 MB) | 651.6 ms |
| **Rust WASM** | `03-magpie-anthology` (41p) | Phase 2 Merged `svg` | 5/5 `ok` | 1,940 ms (1,844–2,246) | 2,070 ms | 130 ms | 150.1 MiB | 442.8 MB | 644.6 ms |
| **Rust WASM** | `03-magpie-anthology` (41p) | **Phase 3 Streamed `svg-pages`** | **10/10 `ok` (0 OOM)** | 2,183 ms (2,086–2,720) | 2,273 ms | **90 ms** (-31%) | 165.0 MiB** | **392.1 MB** (-50.7 MB) | 673.8 ms |

*\*WasmGC linear memory stays permanently at `1.44 MiB` (the font-loading high-water mark): every single page SVG (~320–580 KB) fits inside the already-allocated staging buffer with zero `memory.grow`.*
*\*\*Rust's edge doc 03 ran in the same warm isolate immediately after doc 04 (`165.0 MiB` high-water mark); in a fresh local isolate, Rust doc 03 linear memory dropped from `139.50 MiB` (merged) to `109.88 MiB` (streamed, `-29.6 MiB`).*

### Why streaming per-page SVG flips `03-magpie-anthology` on edge

1. **Peak live heap dominates total wire bytes:** Because standalone per-page SVGs repeat per-page `<defs>` glyph paths, streamed NDJSON actually serializes **52%–65% more total bytes** (`11.64 MiB` raw SVG / `12.21 MiB` NDJSON vs. `7.37 MiB` merged on doc 04; `20.18 MiB` SVG / `21.30 MiB` NDJSON vs. `13.30 MiB` merged on doc 03). Yet MoonBit WasmGC ran **1.27x–1.31x faster** on live edge CPU and wall time, slashed GC pause overhead by **18%–37%**, and went **20/20 HTTP 200 (0 OOMs)** because V8's nursery only holds one ~500 KB page buffer at a time rather than a multi-copy 13+ MB string graph.
2. **MoonBit WasmGC now beats Rust WASM on full 41-page Anthology SVG on live edge:** Moving from merged to streamed SVG flipped `03-magpie-anthology` from a WasmGC loss (`2,446` vs. `1,940 ms` CPU; `2,856` vs. `2,070 ms` wall) into a **WasmGC win on both Edge CPU (`1,920` vs. `2,183 ms`, 1.14x faster) and Edge Wall (`2,182` vs. `2,273 ms`)**.
3. **Exact cross-engine NDJSON parity:** Rust WASM and MoonBit WasmGC produced byte-for-byte identical streamed NDJSON on both documents (`04-stress-tables-math`: `771feb451fe0d980...`; `03-magpie-anthology`: `3fde22c64d649125...`).

---

## 8. Live Editing — Durable Object Incremental Rebuilds (`Source::replace` + `evict(10)`) (Phase 3B & 3C)

Source: [`results/incremental-bench.json`](results/incremental-bench.json), [`scripts/bench-incremental.mjs`](scripts/bench-incremental.mjs).

### Architecture

Both `typst-bench-rust` and `typst-bench-mbt-wasm-gc` now export an in-memory Durable Object class (`TypstSessionDO`, routed via `POST /session/:sessionId/compile`) that owns a dedicated `WebAssembly.Instance`, keeps the 17 fonts resident, preserves unchanged `assets` in O(1) (keeping Rust `Arc<LazyHash<Bytes>>` and MoonBit `data_hashes` intact), updates the persistent `main: Source` in place via upstream `Source::replace(new_text)` (preserving CST node identities and `comemo` spans), and bounds caches with `evict(10)` (or `evict(0)` + full reset when `reset: true`).

Every timed iteration generates a **never-before-seen edit string** (returning to the unmodified base source between passes) so `comemo` cannot replay a cached result from an earlier iteration.

### SHA-256 Correctness Verification (Zero Stale Cache Bugs)

For every SVG edit scenario across all 3 documents (`3 docs x 6 SVG checks = 18 checks` per engine, covering single-page `svg-page` on the edited page and full multi-page streamed `svg-pages` on `last-page-typo`):
- **Local `workerd`:** **`18/18` exact warm-DO-vs-cold-stateless SHA-256 match** on Rust WASM, **`18/18`** on MoonBit WasmGC, **`18/18` exact cross-engine Rust == MoonBit WasmGC match**, and **`18/18`** verified `editedSha256 !== initialSha256`.
- **Live Cloudflare Edge DOs:** **`18/18` exact warm-DO-vs-cold-stateless SHA-256 match** on Rust WASM and **`18/18`** on MoonBit WasmGC (`0` stale-cache divergences).

### Local `workerd` Incremental Latency (Layout + Render Split, 3 Passes p50)

| Document (Pages) | Edit Scenario | Output | Rust WASM Layout + Render (Wall) | Rust Linear Mem | MoonBit WasmGC Layout + Render (Wall) | WasmGC Speedup vs. Cold (Layout) | Rust Speedup vs. Cold (Layout) |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| `03-magpie-anthology` (41p) | Initial (cold session) | `svg-page` (p.1) | 425 + 2 ms (441 ms) | 113.4 MiB | **346 + 1 ms** (359 ms) | 1.0x | 1.0x |
| | Initial (cold session) | `svg-pages` (41p) | 445 + stream (728 ms) | 113.4 MiB | **439 + stream** (681 ms) | 1.0x | 1.0x |
| | Initial (cold session) | `pdf` (41p) | 700 + 78 ms (786 ms) | 113.4 MiB | **515 + 66 ms** (588 ms) | 1.0x | 1.0x |
| | 1. 1-word typo (last p.41) | `svg-page` (p.41) | **20 + 4 ms** (33 ms) | 123.1 MiB | 29 + 3 ms (40 ms) | **11.9x** | **21.3x** |
| | 1. 1-word typo (last p.41) | `svg-pages` (41p) | **19 + stream** (269 ms) | 130.5 MiB | 28 + stream (**232 ms**) | **15.7x** | **23.4x** |
| | 1. 1-word typo (last p.41) | `pdf` (41p) | **19 + 21 ms** (43 ms) | 134.0 MiB | 26 + **14 ms** (46 ms) | **19.8x** | **36.8x** |
| | 2. 1-sentence edit (mid p.19) | `svg-page` (p.19) | **46 + 8 ms** (72 ms) | 182.3 MiB | 48 + **5 ms** (**68 ms**) | **7.2x** | **9.2x** |
| | 2. 1-sentence edit (mid p.19) | `pdf` (41p) | **50 + 32 ms** (90 ms) | 220.1 MiB | 61 + **18 ms** (**80 ms**) | **8.4x** | **14.0x** |
| | 3a. 1-word edit (p.1, same len) | `svg-page` (p.1) | **17 + 4 ms** (27 ms) | 220.1 MiB | 47 + 1 ms (55 ms) | **7.4x** | **25.0x** |
| | 3a. 1-word edit (p.1, same len) | `pdf` (41p) | **18 + 32 ms** (54 ms) | 220.1 MiB | 33 + **24 ms** (61 ms) | **15.6x** | **38.9x** |
| | 3b. Reflow sentence (p.1) | `svg-page` (p.1) | **18 + 3 ms** (27 ms) | 220.1 MiB | 28 + 1 ms (36 ms) | **12.4x** | **23.6x** |
| | 3b. Reflow sentence (p.1) | `pdf` (41p) | **17 + 22 ms** (43 ms) | 220.1 MiB | 27 + **14 ms** (46 ms) | **19.1x** | **41.2x** |
| | 4. Global font `10pt -> 10.5pt` | `svg-page` (45p) | 322 + 3 ms (332 ms) | 294.3 MiB | **273 + 2 ms** (281 ms) | 1.3x | 1.3x |
| | 4. Global font `10pt -> 10.6pt` | `pdf` (45p) | 321 + 38 ms (364 ms) | 383.5 MiB | **302 + 28 ms** (340 ms) | 1.7x | 2.2x |
| `01-magazine-essay` (11p) | Initial (cold session) | `svg-page` / `pdf` | 228+5 / 373+28 ms | 126.1 MiB | **199+6** / **259+25 ms** | 1.0x | 1.0x |
| | 1. 1-word typo (last p.11) | `svg-page` / `svg-pages` / `pdf` | 79+4 / 107+str / 23+11 ms | 288–372 MiB | **32+2** / **31+str** / 30+**5 ms** | **6.2x–8.6x** | 2.9x–16.2x |
| | 2. 1-sentence edit (mid p.5) | `svg-page` / `pdf` | **29+11** / **24+10 ms** | 376.3 MiB | 32+11 / 32+**7 ms** | **6.2x–8.1x** | **7.9x–15.5x** |
| | 3a. 1-word edit (p.1, same len) | `svg-page` / `pdf` | **3+7** / **4+22 ms** | 376.3 MiB | 6+6 / 6+**11 ms** | **33.2x–43.2x** | **76.0x–93.3x** |
| | 3b. Reflow sentence (p.1) | `svg-page` / `pdf` | **2+5** / **3+14 ms** | 376.3 MiB | 6+7 / 6+**9 ms** | **33.2x–43.2x** | **114x–124x** |
| | 4. Global font `10pt -> 10.5pt` | `svg-page` / `pdf` (12p) | 223+5 / 273+19 ms | 389–472 MiB | **187+9** / **187+15 ms** | 1.1x–1.4x | 1.0x–1.4x |
| `04-stress-tables-math` (20p) | Initial (cold session) | `svg-page` / `pdf` | **515+8** / **552+58 ms** | 169.8 MiB | 586+11 / 571+52 ms | 1.0x | 1.0x |
| | 1. 1-word edit (last p.20) | `svg-page` / `svg-pages` / `pdf` | **25+5** / **27+str** / **25+38 ms** | 182–205 MiB | 50+4 / 49+str / 53+**35 ms** | **10.8x–11.7x** | **20.6x–22.1x** |
| | 2. 1-sentence edit (mid p.6) | `svg-page` / `pdf` | **25+8** / **37+47 ms** | 205.4 MiB | 51+6 / 54+**23 ms** | **10.6x–11.5x** | **14.9x–20.6x** |
| | 3a. 1-word edit (p.1, same len) | `svg-page` / `pdf` | **25+9** / **25+53 ms** | 205.4 MiB | 50+9 / 48+**49 ms** | **11.7x–11.9x** | **20.6x–22.1x** |
| | 3b. Reflow sentence (p.1) | `svg-page` / `pdf` | **25+9** / **25+54 ms** | 207–214 MiB | 50+10 / 50+**51 ms** | **11.4x–11.7x** | **20.6x–22.1x** |
| | 4. Global font `8.8pt -> 9.2pt` | `svg-page` / `pdf` (21p) | 516+14 / 513+64 ms | **549–834 MiB** | **483+13** / **480+52 ms** | 1.2x | 1.0x–1.1x |

*Note: MoonBit WasmGC linear memory stayed flat at `1.44 MiB` across every single local and edge DO scenario.*

### Live Cloudflare Edge Durable Object Benchmark (`logs.workersLogs`, `executionModel = "durableObject"`)

All 108 measured DO requests per engine matched `108/108` in Cloudflare `logs.workersLogs` (`2026-12-18T00:19:04Z` to `00:38:09Z`; `232 ok, 7 exceededMemory` total DO invocations on `typst-bench-rust` vs. **`226/226 ok, 0 exceededMemory`** on `typst-bench-mbt-wasm-gc`).

| Document (Pages) | Edit Scenario | Format | Rust DO Edge CPU / Wall p50 | Rust DO Recycles / OOMs | WasmGC DO Edge CPU / Wall p50 | WasmGC DO Recycles / OOMs | Speedup vs. Cold CPU (Rust / WasmGC) |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| `03-magpie-anthology` (41p) | Initial (cold session) | `svg-page` | 1,751 / 1,939 ms | — | 3,259 / 4,022 ms | — | 1.0x / 1.0x |
| | Initial (cold session) | `svg-pages` | 2,846 / 3,625 ms | — | 5,465 / 7,027 ms | — | 1.0x / 1.0x |
| | Initial (cold session) | `pdf` | 3,499 / 3,909 ms | — | 5,866 / 7,868 ms | — | 1.0x / 1.0x |
| | 1. 1-word typo (p.41) | `svg-page` | **100 / 196 ms** | 0 / 0 | 389 / 578 ms | 0 / 0 | **17.5x / 8.4x** |
| | 1. 1-word typo (p.41) | `svg-pages` | **1,134 / 1,657 ms** | 0 / 0 | 2,762 / 3,374 ms | 0 / 0 | **2.5x / 2.0x** |
| | 1. 1-word typo (p.41) | `pdf` | **257 / 365 ms** | 0 / 0 | 350 / 525 ms | 0 / 0 | **13.6x / 16.8x** |
| | 2. 1-sentence edit (p.19) | `svg-page` | **277 / 422 ms** | 0 / 0 | 848 / 1,126 ms | 0 / 0 | **6.3x / 3.8x** |
| | 2. 1-sentence edit (p.19) | `pdf` | **187 / 283 ms** | 1 / 0 | 674 / 921 ms | 1 / 0 | **18.7x / 8.7x** |
| | 3a. 1-word edit (p.1, same len) | `svg-page` | **97 / 192 ms** | 1 / 0 | 191 / 372 ms | 0 / 0 | **18.1x / 17.1x** |
| | 3a. 1-word edit (p.1, same len) | `pdf` | **346 / 458 ms** | 0 / 0 | 558 / 745 ms | 0 / 0 | **10.1x / 10.5x** |
| | 3b. Reflow sentence (p.1) | `svg-page` | **89 / 181 ms** | 0 / 0 | 219 / 421 ms | 0 / 0 | **19.7x / 14.9x** |
| | 3b. Reflow sentence (p.1) | `pdf` | **168 / 284 ms** | 0 / 0 | 377 / 576 ms | 0 / 0 | **20.8x / 15.6x** |
| | 4. Global font `10pt -> 10.5pt` | `svg-page` | **1,588 / 1,743 ms** | 2 / 0 | 3,878 / 4,923 ms | 2 / 0 | 1.1x / 0.8x |
| | 4. Global font `10pt -> 10.6pt` | `pdf` | **1,408 / 1,552 ms** | 3 / 0 | 3,325 / 4,143 ms | 1 / 0 | 2.5x / 1.8x |
| `01-magazine-essay` (11p) | Initial (cold session) | `svg-page` / `pdf` | 1,490 / 2,891 ms CPU | — | **1,189** / **2,442 ms** CPU | — | 1.0x / 1.0x |
| | 1. 1-word typo (p.11) | `svg-page` | 253 / 355 ms | 2 / 0 | **190 / 338 ms** | **0 / 0** | 5.9x / **6.3x** |
| | 1. 1-word typo (p.11) | `svg-pages` | **570 / 754 ms** | 3 / 0 | 804 / 1,241 ms | **0 / 0** | 2.2x / 2.0x |
| | 1. 1-word typo (p.11) | `pdf` | 380 / 493 ms | 3 / 0 | **217** / 522 ms | **0 / 0** | 7.6x / **11.3x** |
| | 2. 1-sentence edit (p.5) | `svg-page` | **218 / 324 ms** | 3 / 0 | 266 / 459 ms | **0 / 0** | 6.8x / 4.5x |
| | 2. 1-sentence edit (p.5) | `pdf` | 259 / 339 ms | 3 / 0 | **222** / 387 ms | **0 / 0** | 11.2x / **11.0x** |
| | 3a. 1-word edit (p.1, same len) | `svg-page` | **45 / 148 ms** | 1 / 0 | 59 / 154 ms | **0 / 0** | **33.1x / 20.2x** |
| | 3a. 1-word edit (p.1, same len) | `pdf` | **62 / 179 ms** | 0 / 0 | 77 / 185 ms | **0 / 0** | **46.6x / 31.7x** |
| | 3b. Reflow sentence (p.1) | `svg-page` | 417 / 510 ms | 2 / 0 | **50 / 368 ms** | **0 / 0** | 3.6x / **23.8x** |
| | 3b. Reflow sentence (p.1) | `pdf` | 510 / 607 ms | 3 / 0 | **73 / 188 ms** | **0 / 0** | 5.7x / **33.5x** |
| | 4. Global font `10pt -> 10.5pt` | `svg-page` | **866 / 934 ms** | 3 / 0 | 1,048 / 1,332 ms | **1 / 0** | 1.7x / 1.1x |
| | 4. Global font `10pt -> 10.6pt` | `pdf` | **969 / 1,066 ms** | 3 / 0 | 4,011 / 4,641 ms | **1 / 0** | 3.0x / 0.6x |
| `04-stress-tables-math` (20p) | Initial (cold session) | `svg-page` / `pdf` | 2,792 / 4,956 ms CPU | — | 2,950 / **4,236 ms** CPU | — | 1.0x / 1.0x |
| | 1. 1-word edit (p.20) | `svg-page` | **146 / 284 ms** | 1 / 0 | 2,294 / 2,574 ms | 2 / 0 | **19.1x** / 1.3x |
| | 1. 1-word edit (p.20) | `svg-pages` | **596 / 1,047 ms** | 1 / 0 | 5,534 / 6,198 ms | 2 / 0 | **5.9x** / 0.8x |
| | 1. 1-word edit (p.20) | `pdf` | **320 / 464 ms** | 2 / 0 | 1,615 / 1,976 ms | 2 / 0 | **15.5x** / 2.6x |
| | 2. 1-sentence edit (p.6) | `svg-page` | **155 / 269 ms** | 2 / 0 | 3,836 / 4,266 ms | 1 / 0 | **18.0x** / 0.8x |
| | 2. 1-sentence edit (p.6) | `pdf` | **343 / 484 ms** | 3 / 0 | 1,926 / 2,305 ms | 2 / 0 | **14.4x** / 2.2x |
| | 3a. 1-word edit (p.1, same len) | `svg-page` | **145 / 262 ms** | 3 / 0 | 2,085 / 2,321 ms | 3 / 0 | **19.3x** / 1.4x |
| | 3a. 1-word edit (p.1, same len) | `pdf` | **353 / 617 ms** | 3 / 0 | 2,822 / 3,381 ms | 2 / 0 | **14.0x** / 1.5x |
| | 3b. Reflow sentence (p.1) | `svg-page` | **683 / 907 ms** | 3 / 0 | 4,415 / 5,059 ms | 3 / 0 | 4.1x / 0.7x |
| | 3b. Reflow sentence (p.1) | `pdf` | 3,845 / 4,416 ms (0/3 warm) | 3 / 0 | 5,214 / 6,063 ms | 3 / 0 | 1.3x / 0.8x |
| | 4. Global font `8.8pt -> 9.2pt` | `svg-page` | **0/3 warm (`3 OOMs`)** | 2 / **3** | 7,110 / 8,597 ms (3/3 `ok`) | 3 / **0** | OOM / 0.4x |
| | 4. Global font `8.8pt -> 9.3pt` | `pdf` | **0/3 warm (`3 OOMs`)** | 3 / **3** | 6,432 / 7,952 ms (3/3 `ok`) | 3 / **0** | OOM / 0.7x |

### Critical finding: `evict(10)` vs. Cloudflare's 128 MB Durable Object ceiling

Benchmarking `evict(10)` (upstream `typst watch`'s desktop default) on live 128 MB Cloudflare Durable Objects exposed a sharp architectural split between linear memory and WasmGC:

1. **Non-shrinking linear memory hurts Rust DO session longevity:** On `01-magazine-essay`, Rust's initial compile sits at `126.1 MiB` (just 1.9 MiB beneath 128 MB). Holding even 2–3 revisions under `evict(10)` pushes Rust to `164–206 MiB` (`376–472 MiB` locally), causing Cloudflare to recycle the Rust DO **26 times** across 33 edits (vs. only **2 recycles** on MoonBit WasmGC, where V8 GC reclaims dead generations and keeps linear memory at `1.44 MiB`!). On `04-stress-tables-math` `global-style`, holding two full 20-page table/math caches simultaneously pushed Rust past 128 MB into **6 hard `exceededMemory` HTTP 500 crashes**, while MoonBit WasmGC completed **`226/226` DO invocations with `0` OOMs**.
2. **V8 GC thrashing slows WasmGC DOs on pathological caches:** Although MoonBit WasmGC never crashed (`0` OOMs), keeping 10 revisions of `04-stress-tables-math` pinned inside a 128 MB V8 heap forced constant mark-sweep cycles on live edge (`2,085–7,110 ms` CPU vs. `48–54 ms` unconstrained locally). On normal editorial essays (`01-magazine-essay`), where the retained working set fits comfortably under 128 MB, MoonBit WasmGC beat Rust on 6 of 11 edge edit cases (`50 ms` CPU on `page1-reflow`, `190 ms` on `last-page-typo`, `0` recycles).
3. **Production tuning takeaway for Magpie Live Edit DOs:** Desktop `evict(10)` retains too many full-document history snapshots for 128 MB isolates. Production Cloudflare DOs should use **`evict(1)` or `evict(2)`** (retaining only the previous edit's memoized subtrees — still delivering the full 10x–20x keystroke speedup while capping retained memory to ~1.1x a single compile!) and always include a fallback asset-sync path in case Cloudflare recycles an idle or high-memory DO.

### Upgraded Live Side-by-Side Arena (`worker-arena`)

Deployed to **https://typst-bench-arena.jeremymorrell.workers.dev** (`56.4 KiB` raw / `14.4 KiB` gzip, `1 ms` startup) with:
- **Cache Mode toggle:** `Stateless (Cold)` vs. `Live Edit (DO Warm)` (auto-generated per-tab `sessionId` + `Reset Cache` button routing to `/session/:sessionId/compile` on `RUST` and `MBT_WASM_GC`).
- **Render Scope toggle:** `All Pages (Streamed)` (`svg-pages` rendered as isolated blob-URL SVG page cards), `Single Page` (`svg-page` with `◀ [page] / N ▶` picker), and `PDF`.
- **Auto-compile while typing (`250ms` debounce)** with coalesced in-flight requests and **Layout / Render / Edge RTT** + cache-hit counter + byte-parity badges.
- **Live HTTP verification:** Verified `GET /`, `POST /api/session/reset`, stateless streamed `03-magpie-anthology` (41/41 pages, `byteIdentical: true`, MoonBit WasmGC `1,767 ms` vs. Rust `3,443 ms`), stateless streamed `04-stress-tables-math` (20/20 pages, `byteIdentical: true`, WasmGC `1.44 MB` linear mem), and live DO warm 1-word edit on page 41 of `03-magpie-anthology` (`cold-session` `1,847 / 2,010 ms` -> `warm-incremental` `340 / 495 ms`, `changed: true`, `byteIdentical: true`).

---

## 9. DO Cache Retention Tuning (`evict(1)` vs `evict(2)` vs `evict(10)`)

Source: [`results/evict-tuning.json`](results/evict-tuning.json), [`scripts/bench-evict-tuning.mjs`](scripts/bench-evict-tuning.mjs) (comparing against Phase 3's `evict(10)` baseline in [`results/incremental-bench.json`](results/incremental-bench.json)).

### How `evict(1)` vs. `evict(2)` behaves in `comemo` and `@library.evict`

Both Rust's `comemo` (`CacheData::evict`) and MoonBit's `@library.evict` (`MemoStore`, `ClosureStore`, `ContentCache`, `EvalMemos`) share identical age semantics: entries created or hit during a compile get `age = 0`, and each `evict(max_age)` call in `drop_doc()` increments `age += 1` and drops entries where `age > max_age`.

- **`evict(1)`** retains the exact working set of the **immediately preceding compile** (`age = 0 -> 1 <= 1`) and immediately drops stale entries from compile `N-1` (`age = 1 -> 2 > 1`) as soon as compile `N` completes. Local `workerd` verification confirmed full `comemo` reuse on consecutive edits (`03-magpie-anthology` last-page typo: `548 ms -> 20 ms -> 19 ms` on Rust; `403 ms -> 28 ms -> 35 ms` on MoonBit WasmGC) while bounding `04-stress-tables-math` `global-style` Rust linear memory across 5 full reflows to **`258–283 MiB`** (vs. `401 MiB` for `evict(2)` and `604 MiB` for `evict(10)`).
- **`evict(2)`** retains **2 prior generations**, meaning up to **3 full generations** coexist inside `compile_doc()` before the oldest is dropped. Its main benefit is surviving a single mid-typing syntax error (`HTTP 422`) or A/B undo/redo toggle without cold-missing the cache.
- **Zero WASM rebuild required:** `shared/worker-core.ts` now accepts an optional `evictMaxAge` integer (`0..20`) on `POST /session/:id/compile` (defaulting to **`1`** for DO sessions and `0` for stateless `/compile`) and echoes `X-Evict-Max-Age: <n>`.

### Live Cloudflare Edge DO Comparison — Rust WASM (`typst-bench-rust`)

Authoritative Cloudflare `logs.workersLogs` telemetry (`executionModel = "durableObject"`, `2026-12-18T01:19:44Z` to `01:41:08Z`): `evict(1)` matched **`96/96` DO invocations** (`91 ok, 5 exceededMemory`, `7` unexpected `X-Session-Edits == 1` resets); `evict(2)` matched **`123/123` DO invocations** (`116 ok, 7 exceededMemory`, `32` unexpected resets). All `22/22` Rust SVG warm-vs-cold SHA-256 parity checks passed (`11/11` `evict(1)`, `11/11` `evict(2)`).

| Document (Pages) | Edit Scenario | Format | `evict(1)` Edge CPU / Wall p50 | `evict(1)` Recycles / OOMs | `evict(2)` Edge CPU / Wall p50 | `evict(2)` Recycles / OOMs | `evict(10)` Edge CPU / Wall p50 | `evict(10)` Recycles / OOMs |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `01-magazine-essay` (11p) | `last-page-typo` | `svg-page` | **262 / 370 ms** | **0 / 0** | 285 / 375 ms | 1 / 0 | 253 / 355 ms (1/3 warm) | 2 / 0 |
| | `page1-reflow` | `svg-page` | **826 / 1,120 ms** | **0 / 0** | 3,022 / 3,903 ms (0/3 warm) | 3 / 0 | 417 / 510 ms | 2 / 0 |
| | `page1-reflow` | `pdf` | **907 / 1,015 ms** | **0 / 0** | 3,071 / 3,694 ms (0/3 warm) | 3 / 0 | 510 / 607 ms | 3 / 0 |
| | `global-style` | `svg-page` | **1,850 / 2,264 ms** | **0 / 0** | 3,333 / 4,429 ms (0/3 warm) | 3 / 0 | 866 / 934 ms | 3 / 0 |
| `03-magpie-anthology` (41p)* | `last-page-typo` | `svg-page` | **227 / 339 ms** | 1 / 0 | 352 / 463 ms | 0 / 0 | 100 / 196 ms | 0 / 0 |
| | `last-page-typo` | `pdf` | **434 / 586 ms** | **0 / 0** | 530 / 661 ms | 0 / 0 | 257 / 365 ms | 0 / 0 |
| | `mid-sentence-edit` | `svg-page` | 374 / 525 ms | **0 / 0** | **248 / 342 ms** | 0 / 0 | 277 / 422 ms | 0 / 0 |
| | `page1-reflow` | `svg-page` | **182 / 274 ms** | **0 / 0** | 238 / 351 ms | 0 / 0 | 89 / 181 ms | 0 / 0 |
| | `global-style` | `svg-page` | **2,980 / 3,490 ms** | **0 / 0** | 3,143 / 4,209 ms | 2 / 0 | 1,588 / 1,743 ms | 2 / 0 |
| `04-stress-tables-math` (20p) | `last-page-typo` | `svg-page` | 202 / 275 ms | 1 / 0 | **136 / 240 ms** | 0 / 0 | 146 / 284 ms | 1 / 0 |
| | `last-page-typo` | `pdf` | 523 / 658 ms | **0 / 0** | **327 / 462 ms** | 0 / 0 | 320 / 464 ms | 2 / 0 |
| | `mid-sentence-edit` | `svg-page` | **135 / 251 ms** | **0 / 0** | 142 / 220 ms | 0 / 0 | 155 / 269 ms | 2 / 0 |
| | `page1-reflow` | `svg-page` | **991 / 1,083 ms** (3/3 warm) | **0 / 0** | 3,009 / 3,369 ms (1/3 warm) | 2 / 0 | 683 / 907 ms (1/3 warm) | 3 / 0 |
| | `global-style` | `svg-page` | **2,465 / 2,989 ms** (1/3 warm) | 2 / **2** | 0/3 warm (3 OOM) | 2 / 3 | 0/3 warm (3 OOM) | 2 / 3 |
| | `global-style` | `pdf` | OOM (0/3) | 3 / 3 | OOM (0/3) | 3 / 3 | OOM (0/3) | 3 / 3 |
| **Rust 15-case Totals** | | | **37/45 warm** (`36/36` non-doc04-global) | **7 recycles / 5 OOM** (`7` resets) | 25/45 warm | 19 recycles / 7 OOM (`32` resets) | 28/45 warm | 25 recycles / 6 OOM |

*\*Host-speed note: Cloudflare pinned the Rust `evict(1)` `03-magpie-anthology` DO to a ~2.9x slower metal node (`5,152 ms` cold `svg-page` CPU vs. `3,149 ms` on `evict(2)` and `1,751 ms` on `evict(10)`). Normalized against its own cold baseline, `evict(1)` achieved `22.7x` (`last-page-typo`) and `28.3x` (`page1-reflow`) speedups with `0` edit-time recycles and `158.4 MiB` peak linear memory (vs. `198.6 MiB` under `evict(2)`).*

### Live Cloudflare Edge DO Comparison — MoonBit WasmGC (`typst-bench-mbt-wasm-gc`)

Authoritative Cloudflare `logs.workersLogs` telemetry: `evict(1)` matched **`108/108` DO invocations (`108 ok, 0 exceededMemory`)**; `evict(2)` matched **`100/100` DO invocations (`100 ok, 0 exceededMemory`)**. All `22/22` WasmGC SVG warm-vs-cold SHA-256 parity checks passed (`44/44` combined across both engines).

| Document (Pages) | Edit Scenario | Format | `evict(1)` Edge CPU / Wall p50 | `evict(1)` Recycles / OOMs | `evict(2)` Edge CPU / Wall p50 | `evict(2)` Recycles / OOMs | `evict(10)` Edge CPU / Wall p50 | `evict(10)` Recycles / OOMs |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `01-magazine-essay` (11p) | `last-page-typo` | `svg-page` | 264 / 452 ms | **0 / 0** | **158 / 324 ms** | **0 / 0** | 190 / 338 ms | 0 / 0 |
| | `page1-reflow`† | `svg-page` | 659 / 900 ms | **0 / 0** | **50 / 154 ms**† | **0 / 0** | 50 / 368 ms† | 0 / 0 |
| | `page1-reflow`† | `pdf` | 821 / 1,128 ms | **0 / 0** | **64 / 165 ms**† | **0 / 0** | 73 / 188 ms† | 0 / 0 |
| | `global-style` | `svg-page` | 1,439 / 1,830 ms | **0 / 0** | **943 / 1,190 ms** | **0 / 0** | 1,048 / 1,332 ms | 1 / 0 |
| `03-magpie-anthology` (41p) | `last-page-typo` | `svg-page` | **300 / 443 ms** | **0 / 0** | 350 / 496 ms | 0 / 0 | 389 / 578 ms | 0 / 0 |
| | `last-page-typo` | `pdf` | 422 / 633 ms | **0 / 0** | **299 / 663 ms** | 0 / 0 | 350 / 525 ms | 0 / 0 |
| | `mid-sentence-edit` | `svg-page` | 343 / 706 ms | **0 / 0** | **310 / 492 ms** | 0 / 0 | 848 / 1,126 ms | 0 / 0 |
| | `page1-reflow` | `svg-page` | **212 / 425 ms** | **0 / 0** | 220 / 394 ms | 0 / 0 | 219 / 421 ms | 0 / 0 |
| | `global-style` | `svg-page` | **2,349 / 2,928 ms** | **0 / 0** | 3,221 / 3,920 ms | 1 / 0 | 3,878 / 4,923 ms | 2 / 0 |
| `04-stress-tables-math` (20p)‡ | `last-page-typo` | `svg-page` | 457 / 837 ms‡ (**15.6x**) | 2 / **0** | **208 / 515 ms** (**14.0x**) | **0 / 0** | 2,294 / 2,574 ms (1.3x) | 2 / 0 |
| | `last-page-typo` | `pdf` | 1,033 / 1,504 ms‡ | **0 / 0** | **388 / 712 ms** | **0 / 0** | 1,615 / 1,976 ms | 2 / 0 |
| | `mid-sentence-edit` | `svg-page` | 447 / 785 ms‡ (**16.0x**) | **0 / 0** | **223 / 490 ms** (**13.1x**) | **0 / 0** | 3,836 / 4,266 ms (0.8x) | 1 / 0 |
| | `page1-reflow` | `svg-page` | **1,205 / 1,659 ms**‡ (3/3 warm) | **0 / 0** | 1,959 / 2,626 ms (2/3 warm) | 1 / 0 | 4,415 / 5,059 ms (0.7x) | 3 / 0 |
| | `global-style` | `svg-page` | 6,223 / 8,876 ms‡ (1/3 warm) | 3 / **0** | **5,972 / 7,327 ms** (3/3 warm) | 3 / **0** | 7,110 / 8,597 ms | 3 / 0 |
| | `global-style` | `pdf` | 6,851 / 10,610 ms‡ (0/3 warm) | 3 / **0** | **6,508 / 7,876 ms** (3/3 warm) | 3 / **0** | 6,432 / 7,952 ms | 3 / 0 |
| **WasmGC 15-case Totals** | | | **40/45 warm (`108/108 ok`)** | **8 recycles / 0 OOM** | **44/45 warm (`100/100 ok`)** | **8 recycles / 0 OOM** | 45/45 warm | 17 recycles / 0 OOM |

*‡Controlled same-host A/B confirmation (`04-stress-tables-math` WasmGC):* In the primary run above, the `evict(1)` `04-stress-tables-math` DO was scheduled on a **2.4x slower Cloudflare metal node** (`7,137 ms` cold `svg-page` CPU vs. `2,916 ms` on `evict(2)` and `2,950 ms` on `evict(10)`). Re-running `evict(1)` and `evict(2)` back-to-back on the **exact same DO instance** (separated by `reset: true`, recorded in `results/evict-tuning.json` -> `sameHostConfirmationDoc04WasmGc`) removed host variance and confirmed **`evict(1)` wins head-to-head on `04-stress-tables-math`**:

| Same-DO `04-stress-tables-math` (MoonBit WasmGC) | `evict(1)` CPU / Wall p50 (Recycles) | `evict(2)` CPU / Wall p50 (Recycles) | `evict(10)` Phase 3 Baseline |
| --- | ---: | ---: | ---: |
| `last-page-typo` (`svg-page`) | **276 / 541 ms** (1 initial, 0 after) | **271 / 465 ms** (0) | 2,294 / 2,574 ms (2) |
| `mid-sentence-edit` (`svg-page`) | **262 / 456 ms** (**0**, 3/3 warm) | 294 / 484 ms (0, 3/3 warm) | 3,836 / 4,266 ms (1) |
| `page1-reflow` (`svg-page`) | **1,213 / 1,610 ms** (**0**, **3/3 warm**) | 3,011 / 4,129 ms (**2**, 1/3 warm) | 4,415 / 5,059 ms (3) |

### Key takeaways and winning default: **`evict(1)`**

1. **Why `evict(1)` wins as the default for 128 MB Cloudflare DOs:**
   - **Rust WASM:** `evict(1)` completely eliminated DO recycling on `01-magazine-essay` (**`0` recycles vs. `10` on `evict(2)` and `26` on `evict(10)`**; `12/12` warm vs. `3/12` on `evict(2)`), cut total unexpected session resets by **78%** vs. `evict(2)` (`32 -> 7`), cut `03-magpie-anthology` peak linear memory by `40 MiB` (`198.6 -> 158.4 MiB`, `0` recycles on `global-style`), and kept `04-stress-tables-math` `page1-reflow` `3/3` warm with `0` recycles (`991 ms` vs. `3,009 ms` / 2 recycles on `evict(2)`).
   - **MoonBit WasmGC:** Cutting retention from `evict(10)` to `evict(1)` completely fixed the Phase 3 `04-stress-tables-math` V8 GC thrashing (**`3,836 ms -> 262 ms`** on `mid-sentence-edit`, **14.6x faster**; **`2,294 ms -> 276 ms`** on `last-page-typo`, **8.3x faster**; **`4,415 ms -> 1,213 ms`** with **`0` recycles** on `page1-reflow`), eliminated all recycles on `03-magpie-anthology` (`4 -> 0`, cutting `global-style` by `-39%`), and maintained **`0` OOMs across all 208 WasmGC DO invocations**.
2. **Why `04-stress-tables-math` `global-style` still OOMs Rust even at `evict(1)`:** During a full-document font-size change, `compile_doc()` must hold both the previous generation's layout cache (`~160 MiB`) and the newly computed 20-page table/math layout (`~100 MiB`) simultaneously *before* `drop_doc()` calls `evict(1)`. Rust's non-shrinking linear allocator grows to `216.8 MiB` and triggers Cloudflare's 128 MB hard kill (`5` OOMs), while MoonBit WasmGC triggers a graceful post-request recycle and succeeds with **`0` OOMs**.
3. **†Why `evict(2)` showed `50 ms` on `01-magazine-essay` `page1-reflow` (ping-pong vs. live typing):** The benchmark harness alternates `prep(base) -> edit(e0) -> prep(base) -> edit(e1)`. Under `evict(2)`, `prep(base)` keeps `e0`'s shifted-by-2-lines downstream pages alive at `age = 2`, giving `e1` a ping-pong cache hit; under `evict(1)`, `prep(base)` drops `e0` so every pass pays the true first-time reflow cost. Local `workerd` testing confirmed that on **consecutive forward edits** (`base -> e0 -> e1 -> e2`, matching real live typing), `evict(1)` and `evict(2)` are **identical** (`124 -> 3 -> 2 ms` on Rust; `84 -> 6 -> 6 ms` on MoonBit WasmGC).
4. **Eliminating `evict(1)`'s one tradeoff — instant mid-typing syntax-error recovery (shipped & verified):** Previously, both engines called `evict(evict_max_age)` inside `compile_doc()` even on `Err(_)`, so a single mid-typing syntax error (`#text(`) aged warm entries from `1 -> 2` and evicted them under `evict(1)` (`1,729 ms` Rust / `1,414 ms` WasmGC cold misses on `03-magpie-anthology`). Both `mbt-engine/engine.mbt` and `rust-engine/src/lib.rs` now:
   - **Skip `evict()` on compile errors when `evict_max_age > 0`**, leaving the previous valid compile's memoized entries at `age = 1` across arbitrarily many consecutive invalid keystrokes.
   - **Keep `main` pointing at the last valid `Source` on `Err(_)`** (running `Source::replace` on an immutable/cloned candidate and committing `main` only on `Ok(doc)`), so even mid-document unclosed delimiters (`#text(` / `#let broken = "`) that trigger Typst's full `reparse` fallback cannot renumber AST spans and break `comemo` / `@library` identity.
   - **Still call `evict(0)` and clear `main` when `evict_max_age <= 0`** (stateless `/compile` or explicit `evictMaxAge: 0`), plus track `pending_evict_max_age` as an option set only on `Ok(doc)` so `drop_doc()` is idempotent and stateless error requests never leak memory.
5. **Shipped in production DOs & Live Arena:** Both redeployed `typst-bench-rust` (`19.06 MiB` raw / `7.69 MiB` gzip, `45 ms` startup) and `typst-bench-mbt-wasm-gc` (`15.29 MiB` raw / `5.08 MiB` gzip, `129 ms` startup) default `TypstSessionDO` to **`evict(1)`** with error-preserving caching, and **https://typst-bench-arena.jeremymorrell.workers.dev** (`58.4 KiB` raw / `14.9 KiB` gzip, `1 ms` startup) exposes a **`Cache depth: 1 / 2 / 10`** control in `Live Edit (DO Warm)` mode displaying the active `evict(n)` badge on every compile.

### Verified Live Edge Syntax-Error Recovery Under `evict(1)` (Before vs. After)

Source: [`results/syntax-recovery.json`](results/syntax-recovery.json), [`scripts/bench-syntax-recovery.mjs`](scripts/bench-syntax-recovery.mjs) (comparing against the pre-fix `evict(1)` / `evict(2)` probes in [`results/evict-tuning.json`](results/evict-tuning.json)). Authoritative Cloudflare `logs.workersLogs` telemetry (`2026-12-18T02:50:41Z` to `02:52:51Z`): **`36/36` DO `ok` + `10/10` stateless `ok` matched on both engines (`92/92` total, `0` recycles, `0` OOMs)**, with **`6/6` exact cross-engine and warm-vs-cold SHA-256 parity** across all recovered SVGs.

| Document (`svg-page`) | Engine | Before Fix (`evict(1)` 1x Err -> Recover) | Before Fix (`evict(2)` Reference) | After Fix: Warm Baseline (`e1`) | After Fix: **1x Err -> Recover** (1st / p50, `n=3`) | After Fix: **3x Consecutive Errs -> Recover** | After Fix: **Mid-File Unclosed Err -> Recover** | Explicit `evict(0)` Err -> Next Compile | Stateless `/compile` After Err (`evict(0)`) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `03-magpie-anthology` (41p, p.41) | **Rust WASM** | 1,729 / 1,880 ms *(cold miss)* | 122 / 223 ms | 120 / 233 ms | **109 / 197 ms** (**109 / 221 ms** p50, **15.9x faster**) | **99 / 212 ms** | **108 / 196 ms** | 1,789 / 2,037 ms (`cold-session`) | 2,448 / 2,620 ms (`stateless-cold`, `108.2 MiB`) |
| `03-magpie-anthology` (41p, p.41) | **MoonBit WasmGC** | 1,414 / 1,827 ms *(cold miss)* | 483 / 813 ms | 469 / 673 ms *(Seq 2: 276 / 459)* | **271 / 473 ms** (**299 / 515 ms** p50, **4.7x–5.2x faster**) | **234 / 426 ms** | **327 / 498 ms** | 3,575 / 4,964 ms (`cold-session`) | 2,382 / 2,717 ms (`stateless-cold`, `1.44 MiB`) |
| `01-magazine-essay` (11p, p.11) | **Rust WASM** | — | — | 163 / 283 ms | **207 / 352 ms** (**116 / 245 ms** p50) | **118 / 213 ms** | **103 / 196 ms** | 860 / 945 ms (`cold-session`) | 1,621 / 1,672 ms (`stateless-cold`, `126.7 MiB`) |
| `01-magazine-essay` (11p, p.11) | **MoonBit WasmGC** | — | — | 416 / 568 ms | **386 / 533 ms** (**386 / 533 ms** p50) | **402 / 574 ms** | **241 / 398 ms** | 1,530 / 2,290 ms (`cold-session`) | 691 / 868 ms (`stateless-cold`, `1.44 MiB`) |

*Notes:*
- All latency cells are Edge **CPU / Wall ms** from Cloudflare `logs.workersLogs`. Local `workerd` verification (`node scripts/bench-syntax-recovery.mjs --local`) confirmed the exact same behavior without host noise (`03-magpie-anthology` compile time: Rust `672 ms` cold -> `23 ms` warm `e1` -> `20 ms` p50 after 1x err / `19 ms` after 3x errs / `19 ms` after mid-file unclosed err -> `427 ms` after `evict(0)` err; MoonBit WasmGC `514 ms` cold -> `29 ms` warm `e1` -> `26 ms` p50 after 1x err / `26 ms` after 3x errs / `27 ms` after mid-file unclosed err -> `333 ms` after `evict(0)` err).
- Syntax-error requests (`HTTP 422`) themselves also got faster because skipping `evict(1)` avoids walking the cache (`2–6 ms` CPU on Rust vs. `28 ms` before; `4–11 ms` CPU on MoonBit WasmGC).
- Sending a syntax error with `evictMaxAge: 0` on an already-warm DO immediately flips the subsequent compile back to `X-Cache-Mode: cold-session` with full cold latency (`1,789 ms` Rust / `3,575 ms` WasmGC on doc 03; `860 ms` / `1,530 ms` on doc 01), directly proving the `evict(0)` cleanup path still runs on stateless / zero-retention error requests.

---

## 10. 3-Way Comparison: Rust vs. MoonBit vs. Blood (`typst-blood` Round 7)

Sources: [`results/wasm-sections-blood.json`](results/wasm-sections-blood.json), [`results/toolchain-build-times-blood.json`](results/toolchain-build-times-blood.json), [`results/local-bench-blood.json`](results/local-bench-blood.json), [`results/edge-bench-blood.json`](results/edge-bench-blood.json), [`results/cf-logs-blood.json`](results/cf-logs-blood.json), [`results/cf-traces-blood.json`](results/cf-traces-blood.json), and [`results/native-bench-3way.json`](results/native-bench-3way.json).

`worker-blood/` wraps the unmodified Round 7 freestanding `wasm32-unknown-unknown` cdylib built from [`typst-blood`](https://github.com/jmorrell/typst-blood) (`main` @ `b403abf`, Waves 47–49, `blood 0.0.19 (#54f5e63e)`, `--release --lto thin`, `-z stack-size=4194304`, `wasm-opt -Oz --enable-simd`, **`0` host imports**). On cold start, `worker-blood` fetches the exact same 17 corpus fonts (`9.23 MiB`) via `env.ASSETS`, packs them once into WASM linear memory (`fonts_pack`, `9.23 MiB`, borrowed zero-copy in `~1.6 ms` per compile), pins `today = 2026-12-17` to match `worker-rust` and `worker-mbt`, and sizes its reusable `out` buffer per format (`2 MiB` PDF, `14 MiB` merged SVG, auto-retrying if a larger output returns `-needed`).

*Scope note on stateless vs. incremental DO:* `typst-blood` currently targets stateless full compilation (`typst_render_svg_full` / `typst_render_pdf_full`) and does not yet implement incremental `Source::replace` + `comemo` memoization or per-page staged SVG exports. Accordingly, the apples-to-apples 3-way comparison below evaluates **stateless `/compile`** (PDF + merged SVG) across all 5 Workers; incremental `TypstSessionDO` and streamed `svg-pages` remain covered in Sections 7–9 for Rust WASM and MoonBit WasmGC.

### 10A. Bundle Size, Section Breakdown, Deploy Startup & Toolchain Compile Times

| Metric | Rust WASM (`opt-level="z"`, LTO) | MoonBit Linear WASM | MoonBit WasmGC | MoonBit JS | **Blood (`typst-blood` R7)** |
| --- | ---: | ---: | ---: | ---: | ---: |
| Memory Model | Zero-GC (`dlmalloc`) | Linear RC | V8 WasmGC nursery | V8 JS heap | **Zero-GC ownership (linear)** |
| Host Imports | `0` | `0` | `wasm:js-string` builtins | JS runtime | **`0` (`Imports: []`)** |
| Raw Artifact (pre-opt) | 21.00 MiB (7.83 gz) | 26.24 MiB (6.65 gz) | 17.47 MiB (5.80 gz) | 48.51 MiB (6.46 gz) | **12.18 MiB** (4.42 gz) |
| **`wasm-opt -Oz` Raw** | 19.02 MiB | 23.56 MiB | 15.26 MiB *(7.90 opt)* | 54.83 MiB (bundle) | **11.32 MiB** |
| **`wasm-opt -Oz` Gzip** *(Node `zlib` level 9)* | 7.67 MiB | 5.34 MiB | 5.06 MiB *(4.23 opt)* | 6.89 MiB (bundle) | **4.19 MiB** *(smallest gzip!)* |
| `code` / `data` Sections (Raw) | 10.09 / 8.87 MiB | 4.85 / 18.66 MiB | 4.68 / 0.78 MiB (+9.41 `import`) | n/a | **9.95 / 1.36 MiB** |
| Initial Linear Memory | 10.00 MiB | 18.75 MiB | **0.06 MiB** | 0 MiB | 5.44 MiB *(incl. 4 MiB stack)* |
| **Cloudflare Upload (Raw / Gzip)** | 19.03 / 7.69 MiB | 23.57 / 5.38 MiB | 15.26 / 5.08 MiB *(7.92 / 4.24 opt)* | 54.83 / 7.01 MiB | **11.33 / 4.20 MiB** *(smallest gzip!)* |
| **Cloudflare Deploy Startup** | **29 ms** | 50 ms | 88 ms *(41 ms opt)* | 876 ms | **33 ms** *(2nd fastest, down from 37 ms)* |
| Local `workerd` Cold `/health` `initMs` | 23 ms (`1+13+9`) | 29 ms (`6+13+10`) | 56 ms (`29+14+13`) | 31 ms (`0+15+16`) | **15 ms** (`1+13+1`, *fastest*) |
| **Clean Full Build (Release)** | 74.17 s | 4.81 s | **4.37 s** | 4.03 s | **32.22 s** *(2.30x faster than Rust)* |
| **1-Line Incremental Build** | 38.62 s *(full LTO)* | 2.61 s | **2.27 s** | 1.73 s | **4.97 s** *(7.77x faster than Rust)* |
| `wasm-opt -Oz` / Bundle | **4.88 s** | 5.96 s | 9.62 s | 2.34 s | 8.99 s (`--enable-simd`) |
| **Clean + Opt / Inc + Opt Total** | 79.05 s / 43.49 s | 10.77 s / **8.56 s** | 13.98 s / 11.89 s | **6.37 s / 4.08 s** | **41.21 s / 13.96 s** |

*Blood's `1.36 MiB` `data` section is `6.5x` smaller than Rust's `8.87 MiB` and `13.7x` smaller than MoonBit Linear's `18.66 MiB`, making `typst-bench-blood` the smallest Cloudflare Worker gzip upload (`4.20 MiB` gzip) with `33 ms` deploy startup (`4 ms` faster than R6). Native arm64 CLI builds now use `--release --lto full` (`11.54 MiB` raw, `218.5 / 293.0 / 562.7 / 302.9 ms` SVG on Apple M6 — `1.43x` of Rust 1T across the entire 83-page corpus!).*

### 10B. Local `workerd` 3-Way Comparison (Cold + Warm p50/p95, Linear Memory, Peak RSS)

Every `(doc, format)` cell ran in a fresh `workerd` process (1 cold + 5 warm iterations, Apple Silicon `arm64`). Blood Round 7 succeeded **8/8** (`0` failures, `0` memory growth on warm iterations — `blood_free` reuses freed linear blocks cleanly), slashing warm p50 by **`1.06x–1.93x`** vs. Round 6 and **beating upstream Rust WASM on `04-stress-tables-math` (both PDF and SVG)**!

| Document (Pages) | Format | Metric | Rust WASM | MoonBit Linear WASM | MoonBit WasmGC | **Blood (`typst-blood` R7)** | Blood vs. Rust / Linear (p50) |
| --- | --- | --- | ---: | ---: | ---: | ---: | --- |
| `01-magazine-essay` (11p) | PDF | Cold / **Warm p50** / p95 | 536 / 271 / 322 ms | 742 / 467 / 500 ms | 457 / **241** / 264 ms | 631 / **349** / 351 ms | `1.29x` Rust · **1.34x faster than Linear** |
| | | Linear Mem / Peak RSS | 127.8 MiB / 433.7 MB | **75.0 MiB** / 361.6 MB | 1.4 MiB* / 594.7 MB | **82.4 MiB** / 729.3 MB | **`-45.4 MiB` vs. Rust** |
| `01-magazine-essay` (11p) | SVG | Cold / **Warm p50** / p95 | 549 / 302 / 309 ms | 850 / 502 / 509 ms | 462 / **275** / 283 ms | 577 / **320** / 327 ms | **`1.06x` Rust · 1.57x faster than Linear** |
| | | Linear Mem / Peak RSS | 132.7 MiB / 450.1 MB | 150.0 MiB / 397.9 MB | 5.3 MiB* / 576.1 MB | **90.5 MiB** / 705.0 MB | **`-42.2 MiB` vs. Rust** |
| `02-academic-paper` (11p) | PDF | Cold / **Warm p50** / p95 | 448 / 264 / 288 ms | 671 / 454 / 486 ms | 416 / **236** / 280 ms | 848 / **540** / 554 ms | `2.05x` Rust (`1.66x` vs R6 `897 ms`!) |
| | | Linear Mem / Peak RSS | **65.4 MiB** / 382.2 MB | 75.0 MiB / 369.7 MB | 1.4 MiB* / 624.8 MB | **100.0 MiB** / 753.3 MB | **`-25.3 MiB` vs R6, well under `128 MiB`** |
| `02-academic-paper` (11p) | SVG | Cold / **Warm p50** / p95 | 499 / 281 / 291 ms | 768 / 501 / 512 ms | 529 / **274** / 298 ms | 776 / **502** / 512 ms | `1.79x` Rust (`1.72x` vs R6 `863 ms`, ties Linear!) |
| | | Linear Mem / Peak RSS | **73.7 MiB** / 413.4 MB | 150.0 MiB / 408.9 MB | 6.3 MiB* / 606.5 MB | **112.0 MiB** / 768.6 MB | **`-25.3 MiB` vs R6, under `128 MiB`!** |
| `03-magpie-anthology` (41p) | PDF | Cold / **Warm p50** / p95 | 766 / 493 / 500 ms | 1,042 / 761 / 803 ms | 585 / **391** / 401 ms | 1,297 / **923** / 932 ms | `1.87x` Rust (`1.33x` vs R6 `1,224 ms`!) |
| | | Linear Mem / Peak RSS | **113.8 MiB** / 424.8 MB | 150.0 MiB / 372.0 MB | 1.4 MiB* / 542.2 MB | 151.2 MiB / 802.3 MB | Within `1.2 MiB` of Linear |
| `03-magpie-anthology` (41p) | SVG | Cold / **Warm p50** / p95 | 856 / 606 / 653 ms | 1,219 / 908 / 927 ms | 705 / **505** / 529 ms | 1,210 / **877** / 885 ms | `1.45x` Rust · **faster than Linear (`908 ms`)!** |
| | | Linear Mem / Peak RSS | **139.5 MiB** / 472.3 MB | 150.0 MiB / 434.6 MB | 12.8 MiB* / 598.2 MB | 163.2 MiB / 865.4 MB | Within `23.7 MiB` of Rust |
| `04-stress-tables-math` (20p) | PDF | Cold / **Warm p50** / p95 | 770 / 606 / 630 ms | 1,481 / 1,244 / 1,277 ms | 711 / **542** / 553 ms | 1,015 / **601** / 611 ms | **Faster than Rust (`606 ms`) & 2.07x faster than Linear!** |
| | | Linear Mem / Peak RSS | 169.8 MiB / 464.8 MB | **150.0 MiB** / 421.5 MB | 1.4 MiB* / 595.0 MB | 185.5 MiB / 839.1 MB | **`-22.4 MiB` vs R6**, `+15.7 MiB` vs. Rust |
| `04-stress-tables-math` (20p) | SVG | Cold / **Warm p50** / p95 | 758 / 616 / 657 ms | 1,526 / 1,278 / 1,336 ms | 799 / **582** / 654 ms | 911 / **539** / 543 ms | **1.14x faster than Rust & 2.37x faster than Linear!** |
| | | Linear Mem / Peak RSS | **172.9 MiB** / 487.3 MB | 300.0 MiB / 445.1 MB | 7.1 MiB* / 627.6 MB | **197.5 MiB** / 860.2 MB | **`-22.3 MiB` vs R6, `-102.5 MiB` vs. Linear** |

### 10C. Live Cloudflare Edge 3-Way Comparison (`YVR`, Authoritative `logs.workersLogs` & `logs.traces`)

Deployed to `https://typst-bench-blood.jeremymorrell.workers.dev` (Version `52a0fdab-d3fd-4ef8-99bd-12e5f209ed7f`). Query window: `2026-12-25T19:23:30Z` to `19:25:15Z` (**`37/37` `/compile` requests + `1/1` `/health` matched 100% in `logs.workersLogs`**, plus **`242` trace spans** in `logs.traces`: `204` `env.ASSETS` font `fetch` spans `10 ms` p50 / `17 ms` p95).

**Round 7 live edge breakthrough:** `04-stress-tables-math` **PDF** flipped from `0/2 exceededMemory` (Round 6) to **`5/5 ok` (`20/20` pages, `1,935 ms` CPU p50 — `1.27x` faster than Rust WASM's `2,466 ms` and `2.61x` faster than MoonBit Linear's `5,053 ms`!)**, bringing Blood to **`35/37 ok` (`7/8` cells)** on live Cloudflare Workers!

| Document (Pages) | Format | Metric | Rust WASM (Dec 17) | MoonBit Linear (Dec 17) | MoonBit WasmGC (Dec 17) | **Blood R7 (Dec 25)** |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| `01-magazine-essay` (11p) | PDF | Edge CPU p50 (min–max) | 856 ms (807–1,976) | 1,409 ms (1,363–2,867) | **794 ms** (705–1,784) | **1,029 ms** (939–1,826) |
| | | Edge Wall / Client Wall p50 | **862** / **898 ms** | 1,440 / 1,532 ms | 992 / 1,120 ms | **1,033** / **1,140 ms** (`+7 ms` gap) |
| | | Outcomes / Peak Linear Mem | 5/5 `ok` / 126.1 MiB | 5/5 `ok` / 75.0 MiB | 5/5 `ok` / 1.4 MiB* | **5/5 `ok` / 82.4 MiB** |
| `01-magazine-essay` (11p) | SVG | Edge CPU p50 (min–max) | 941 ms (913–1,000) | 1,612 ms (1,520–1,979) | **918 ms** (889–1,072) | **964 ms** (804–1,122) |
| | | Edge Wall / Client Wall p50 | **980** / **1,096 ms** | 1,671 / 1,838 ms | 1,137 / 1,233 ms | **975** / **1,119 ms** (`+12 ms` gap) |
| | | Outcomes / Peak Linear Mem | 5/5 `ok` / 134.1 MiB | 5/5 `ok` / 150.0 MiB | 5/5 `ok` / 5.3 MiB* | **5/5 `ok` / 90.4 MiB** |
| `02-academic-paper` (11p) | PDF | Edge CPU p50 (min–max) | 829 ms (802–992) | 1,538 ms (1,418–2,702) | **805 ms** (709–1,117) | **1,553 ms** (1,512–1,968, *R6: 2,470*) |
| | | Edge Wall / Client Wall p50 | **832** / **931 ms** | 1,585 / 1,636 ms | 1,017 / 1,098 ms | **1,585** / **1,824 ms** (`+33 ms` gap) |
| | | Outcomes / Peak Linear Mem | 5/5 `ok` / 134.1 MiB | 5/5 `ok` / 150.0 MiB | 5/5 `ok` / 5.3 MiB* | **5/5 `ok` / 99.9 MiB** *(R6: 125.3)* |
| `02-academic-paper` (11p) | SVG | Edge CPU p50 (min–max) | 878 ms (803–1,339) | 1,689 ms (1,650–2,139) | **849 ms** (800–1,181) | **1,409 ms** (1,335–1,535, *R6: 2,413*) |
| | | Edge Wall / Client Wall p50 | **910** / **1,016 ms** | 1,770 / 1,892 ms | 1,067 / 1,155 ms | **1,443** / **1,647 ms** (`+34 ms` gap) |
| | | Outcomes / Peak Linear Mem | 5/5 `ok` / 134.1 MiB | 5/5 `ok` / 150.0 MiB | 5/5 `ok` / 6.3 MiB* | **5/5 `ok` / 111.9 MiB** *(R6: 137.3)* |
| `03-magpie-anthology` (41p) | PDF | Edge CPU p50 (min–max) | 1,629 ms (1,454–1,891) | 2,798 ms (2,275–2,955) | **1,225 ms** (1,183–2,368) | **3,092 ms** (2,556–3,438, *R6: 3,789*) |
| | | Edge Wall / Client Wall p50 | 1,673 / 1,811 ms | 2,905 / 3,078 ms | **1,484** / **1,564 ms** | **3,185** / **3,452 ms** (`+93 ms` gap) |
| | | Outcomes / Peak Linear Mem | 5/5 `ok` / 134.1 MiB | 5/5 `ok` / 150.0 MiB | 5/5 `ok` / 6.3 MiB* | **5/5 `ok` / 151.3 MiB** |
| `03-magpie-anthology` (41p) | SVG | Edge CPU p50 (min–max) | **1,940 ms** (1,844–2,246) | 3,432 ms (2,927–3,898) | 2,446 ms (2,200–2,575) | **2,689 ms** (2,354–2,748, *R6: 3,290*) |
| | | Edge Wall / Client Wall p50 | **2,070** / **2,173 ms** | 3,678 / 3,778 ms | 2,856 / 2,709 ms | **2,846** / **3,149 ms** (`+160 ms` gap) |
| | | Outcomes / Peak Linear Mem | 5/5 `ok` / 150.1 MiB | 5/5 `ok` / 150.0 MiB | 5/5 `ok` / 12.8 MiB* | **5/5 `ok` / 163.2 MiB** |
| `04-stress-tables-math` (20p) | PDF | Edge CPU p50 (min–max) | 2,466 ms (2,328–2,760) | 5,053 ms (4,695–5,226) | 2,840 ms (2,426–3,515) | **1,935 ms** (1,861–1,961 — **fastest!**) |
| | | Edge Wall / Client Wall p50 | 2,554 / 2,702 ms | 5,310 / 5,514 ms | 3,581 / 3,710 ms | **2,059** / **2,253 ms** (`+110 ms` gap) |
| | | Outcomes / Peak Linear Mem | 5/5 `ok` / 199.4 MiB | 5/5 `ok` / 150.0 MiB | 5/5 `ok` / 12.8 MiB* | **5/5 `ok` / 185.4 MiB** *(was 0/2 OOM!)* |
| `04-stress-tables-math` (20p) | SVG | Edge CPU p50 (min–max) | **2,572 ms** (2,514–3,634) | 5,644 ms (5,478–6,125) | 4,671 ms (4,652–4,941) | **0/2 `exceededMemory`** (HTTP 503) |
| | | Edge Wall / Client Wall p50 | **2,764** / **3,087 ms** | 5,950 / 6,132 ms | 5,642 / 6,035 ms | Killed at `1,673–1,847 ms` CPU |
| | | Outcomes / Peak Linear Mem | 5/5 `ok` / 164.8 MiB | 5/5 `ok` / 173.2 MiB | 4/5 `ok`, 1 `exceededMemory` | **0/2 `exceededMemory`** (`197.5 MiB` local) |

*Note on `YVR` metal variance:* For noise-free relative compute ratios across engines, use the local `workerd` table (Section 10B: Blood R7 is `1.06x` of Rust on `01` SVG, `1.45x` on `03` SVG, and **`1.14x` faster than Rust** on `04` SVG).

### 10D. Exact Output Parity & PDF Verification (3-Way)

- **SVG SHA-256 parity (`4/4` local `workerd`, `3/3` edge `200 OK`):** Blood matches Rust `0.15.1` and all MoonBit targets **byte-for-byte** across all 83 pages (`32,600,596` B):
  - `01-magazine-essay` (11p, `5,490,268 B`): `a44dd14488b9bcdb...` — **EXACT** (local & live edge)
  - `02-academic-paper` (11p, `6,438,828 B`): `532675b61f831c10...` — **EXACT** (local & live edge)
  - `03-magpie-anthology` (41p, `13,296,664 B`): `536a85efa1b88c41...` — **EXACT** (local & live edge)
  - `04-stress-tables-math` (20p, `7,374,836 B`): `628f09547f9353c3...` — **EXACT** (local `workerd`)
- **PDF sizes & macOS PDFKit verification (`4/4` exact page counts `11, 11, 41, 20`, `281,172` extracted chars, `fffd = 0`, `0` bad xrefs, `8/8` Native == Wasm32 parity):**
  - `01-magazine-essay`: Blood **`542,412 B`** vs. Rust `526,999 B` (`1.029x`) / MoonBit `539,065 B`
  - `02-academic-paper`: Blood **`624,945 B`** — **smaller than both Rust (`630,346 B`, `0.991x`) and MoonBit (`655,338 B`)!**
  - `03-magpie-anthology`: Blood **`1,070,450 B`** vs. Rust `871,254 B` (`1.229x`) / MoonBit `910,100 B`
  - `04-stress-tables-math`: Blood **`1,142,582 B`** vs. Rust `1,127,585 B` (`1.013x`, **smaller than MoonBit `1,170,029 B`**)

### 10E. Honest 3-Way Architectural Summary (Round 7)

1. **Bundle size & cold-start winner — Blood:** At `4.20 MiB` gzip upload, `0` host imports, `33 ms` Cloudflare deploy startup, and `0–1 ms` WASM instantiation, Blood beats both Rust (`7.69 MiB` gz) and MoonBit WasmGC (`4.24 MiB` gz opt, `41 ms` startup) on edge gzip footprint and startup — while matching Rust `0.15.1` bit-for-bit on all 4 corpus SVGs.
2. **Real-world edge viability (`35/37 ok`, `7/8` cells including `04` PDF!):** Blood Round 7 compiles `01` (`82/90 MiB`), `02` (`100/112 MiB` — both PDF and SVG under `128 MiB`!), `03` 41-page book (`151/163 MiB`), AND **`04-stress-tables-math` 20-page PDF (`185 MiB`, `5/5 ok`, `1,935 ms` CPU — faster than Rust WASM!)** cleanly on live Cloudflare Workers with minimal GC-free `wall - cpu` gaps (`7–34 ms` on `01`–`02`), beating MoonBit Linear WASM on every SVG and on `01` & `04` PDF.
3. **Why only `04-stress-tables-math` SVG still hits `exceededMemory` on live edge:** `04` PDF (`2 MiB` reusable output buffer, `185.4 MiB` linear memory) now passes **`5/5 ok`** on live Cloudflare Workers, while `04` SVG (`14 MiB` reusable output buffer, `197.5 MiB` linear memory) sits just `~12 MiB` over Cloudflare's isolate OOM ceiling. Sizing `INITIAL_SVG_OUT_CAP` closer to actual `04` output (`7.4 MiB` vs `14 MiB`) or adding structural sharing / streaming per-page SVG export would clear that last `~12 MiB` gap cleanly.

---

## 11. Optimized `jmorrell/typst.mbt` (WasmGC) Before vs. After & Updated 3-Way Comparison

Sources: [`jmorrell/typst.mbt`](https://github.com/jmorrell/typst.mbt) (`98a2a38c`, Apache-2.0 fork of `moonbitlang/typst.mbt` `0.1.19` / `5df840b1`), [`results/wasm-sections-mbt-opt.json`](results/wasm-sections-mbt-opt.json), [`results/local-bench-mbt-opt.json`](results/local-bench-mbt-opt.json), [`results/edge-bench-mbt-opt.json`](results/edge-bench-mbt-opt.json), [`results/cf-logs-mbt-opt.json`](results/cf-logs-mbt-opt.json), [`results/cf-traces-mbt-opt.json`](results/cf-traces-mbt-opt.json), and [`results/edge-spotcheck-mbt-opt.json`](results/edge-spotcheck-mbt-opt.json).

Three profiling-driven optimization waves (9 disjoint tracks, `1,024/1,024` unit tests passing, `0` warnings / `0` errors on both `wasm-gc` and linear `wasm`) targeted the exact V8 `inspector` hotspots and WasmGC binary bloat identified in the baseline audit:

- **Wave 1 (SVG export, `MemoStore`/`SipHasher128`, `StyleChain`, shaping/linebreak, `otf`/`shape`/`realize`/`pdf`):** Direct UTF-8 byte export (`@svg.svg_bytes`, `@svg.svg_merged_bytes`, `XmlWriter::end_document_bytes`), bit-identical `Int64` fast-path `write_num_to_buf`, zero-alloc hex `DedupId`/`Color`, cached glyph `<use>` prefixes, O(1) cached `Frame.cacheable_state`, register-local unrolled `SipHasher128` + `take_hasher()` pooling, 128-bit `StyleChain` property bloom filter (`StyleChain::get_value_with_local` `10.56% → 2.77%`), zero-alloc Knuth-Plass linebreaking & CJK ASCII guards, `#valtype` AST wrappers, and OpenType/CFF/shaping hot-loop cuts.
- **Wave 2 (Data de-bloat, `__moonbit__init` shrink, compile/heap hotspots):** Replaced `8.57 MiB` of eager `wasm:js/string-constants` and base64 assets (`bib/hayagriva`, `syntect/two_face`, `hypher`, `typst_assets/pdf`, `linebreak/lstm` + 4 lazy `LstmSegmenter`s) with lazy passive `Bytes` / grouped raw-deflate chunks; packed `hayro/interpret/font_generated_gen.mbt` (`18,714` strings, `13,400+` `array.set`), `shape`, `unicode`, `read_fonts`, `moxcms`, `hayro/{ccitt,jbig2}`, `html_assets`, and `linebreak` tables into lazy `Bytes` + ASCII lookup fast-paths; added hash-interned `WorldReads`, `MemoBucket::One/Many`, pure-LTR `BidiInfo::new` fast-path, `realize` 4-slot capability MRU, and generation-stamped `regex::Nfa`.
- **Wave 3 (Final size/init polish & `mbt-engine` FFI):** SoA / delta-varint packing for `library/{symbols,translations,font_exceptions,numeral_systems,page,stroke,op,lr}`, `svgtypes`, `usvg`, `html_assets/mathml`, `bib/{collation,lang_lists,citationberg,biblatex}`, and `unicode/text_tables_gen`; batched `SipHasher128` writes + pooled `IntrospectionRecorder`/`Sink` scratch + ASCII `Utf8Str` fast-path + prebuilt `<use>` glyph prefixes; plus `mbt-engine/ffi_wasm_gc.mbt` `i64` zero-copy FFI (`unsafe_reinterpret_as_bytes`) and early stateless `@library.evict(0)` right after `compile_doc(0)` succeeds (dropping `~82 MB` `layout_store` *before* SVG/PDF export starts).

### 11A. Bundle Size, Startup & Memory Footprint (Before vs. After vs. Rust & Blood)

| Metric | Rust WASM (`opt -Oz`) | Blood (`opt -Oz`) | MoonBit WasmGC **Before** | MoonBit WasmGC **After** (`98a2a38c`) | Delta (Before → After) |
| --- | ---: | ---: | ---: | ---: | ---: |
| `.opt.wasm` raw size | 19.04 MiB | 11.27 MiB | 15.26 MiB (`15,997,088 B`) | **7.90 MiB (`8,280,222 B`)** | **-7.36 MiB (-48.2%, smallest raw!)** |
| `.opt.wasm` gzip-9 size | 7.56 MiB | **4.17 MiB** | 5.06 MiB (`5,302,141 B`) | **4.23 MiB (`4,431,613 B`)** | **-0.83 MiB (-16.4%)** |
| `import` section (raw / gz) | 0 / 0 KB | 0 / 0 KB | 9,635 / 2,933 KB (`29,187` strs) | **620 / 155 KB (`11,548` strs)** | **-93.6% raw / -94.7% gz** |
| `code` section (raw / gz) | 10,343 / 3,875 KB | 10,142 / 3,558 KB | 4,797 / 1,842 KB (`828 KB` init) | **4,221 / 1,601 KB (`229 KB` init)** | **-576 KB raw / -72.4% init** |
| Cloudflare upload (raw / gz) | 19.04 / 7.69 MiB | 11.29 / **4.23 MiB** | 15.29 / 5.08 MiB | **7.92 / 4.24 MiB** | **-48.2% raw / -16.6% gz** |
| Cloudflare deploy startup | **29 ms** | 37 ms | 88 ms | **41 ms** | **2.15x faster (-47 ms)** |
| Local `workerd` cold `/health` (`wasmInst`) | 23 ms (`1 ms`) | **6 ms** (`0 ms`) | 56 ms (`29 ms`) | **27 ms (`12 ms`)** | **2.07x faster (`2.42x` inst)** |
| Node v26 `Module` + `Instance` | — | — | 27.7 + 38.1 = 65.8 ms | **9.0 + 9.8 = 18.8 ms** | **3.50x faster** |
| Node v26 pre-font V8 heap (`afterInst`) | — | — | 23.84 MB (`+16.13 MB`) | **11.80 MB (`+6.57 MB`)** | **-59.3% init heap delta** |
| Node v26 `04` live heap before export | — | — | 181.30 MB | **69.47 MB** | **-111.83 MB (-61.7%)** |
| Clean release build (`moon build`) | 74.17 s | 49.03 s | 4.81 s | **4.10 s** (`0` warnings) | **-14.8% (18.1x faster than Rust)** |

### 11B. Local `workerd` Warm End-to-End Performance (`warmWallMs.p50`, Compile + Export + HTTP)

| Document (Pages) | Format | Rust WASM | Blood (R6) | MoonBit WasmGC **Before** | MoonBit WasmGC **After** | Speedup vs. Before | Speedup vs. Rust |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `01-magazine-essay` (11p) | PDF | 277.1 ms | 368.2 ms | 247.3 ms | **199.6 ms** | **1.24x** | **1.39x faster** |
| `01-magazine-essay` (11p) | SVG | 342.1 ms | 379.5 ms | 314.6 ms | **217.0 ms** | **1.45x** | **1.58x faster** |
| `02-academic-paper` (11p) | PDF | 270.4 ms | 904.1 ms | 243.4 ms | **210.9 ms** | **1.15x** | **1.28x faster** |
| `02-academic-paper` (11p) | SVG | 324.3 ms | 906.1 ms | 316.4 ms | **217.9 ms** | **1.45x** | **1.49x faster** |
| `03-magpie-anthology` (41p) | PDF | 499.5 ms | 1,230.2 ms | 397.3 ms | **314.9 ms** | **1.26x** | **1.59x faster** |
| `03-magpie-anthology` (41p) | SVG | 673.4 ms | 1,258.3 ms | 581.0 ms | **345.7 ms** | **1.68x** | **1.95x faster** |
| `04-stress-tables-math` (20p) | PDF | 612.1 ms | 1,098.3 ms | 550.2 ms | **460.3 ms** | **1.20x** | **1.33x faster** |
| `04-stress-tables-math` (20p) | SVG | 660.1 ms | 1,085.2 ms | 627.4 ms | **459.3 ms** | **1.37x** | **1.44x faster** |

*Note:* Standalone Node v26 SVG export dropped `58.0 → 8.2 ms` (`01`), `93.3 → 8.6 ms` (`02`), **`157.0 → 10.9 ms` (`03`, `14.4x` faster)**, and `106.0 → 11.7 ms` (`04`), so full SVG export now adds only `~8–12 ms` on top of layout.

### 11C. Live Cloudflare Edge (`YVR`, `logs.workersLogs` Server CPU / Wall / GC Gap & Reliability)

| Document (Pages) | Format | MoonBit WasmGC **Before** (CPU / Wall / GC gap, ok) | MoonBit WasmGC **After** (CPU / Wall / GC gap, ok) | CPU Speedup | GC Gap Delta |
| --- | --- | --- | --- | ---: | ---: |
| `01-magazine-essay` (11p) | PDF | `794 / 992 ms` (`198 ms` gap, `5/5`) | **`467 / 570 ms`**† (`110 ms` gap, `5/5`) | **1.70x** | **-44%** |
| `01-magazine-essay` (11p) | SVG | `918 / 1,137 ms` (`213 ms` gap, `5/5`) | **`475 / 576 ms`** (`109 ms` gap, `5/5`) | **1.93x** | **-49%** |
| `02-academic-paper` (11p) | PDF | `805 / 1,017 ms` (`212 ms` gap, `5/5`) | **`544 / 657 ms`** (`117 ms` gap, `5/5`) | **1.48x** | **-45%** |
| `02-academic-paper` (11p) | SVG | `849 / 1,067 ms` (`220 ms` gap, `5/5`) | **`430 / 552 ms`** (`121 ms` gap, `5/5`) | **1.97x** | **-45%** |
| `03-magpie-anthology` (41p) | PDF | `1,225 / 1,484 ms` (`264 ms` gap, `5/5`) | **`724 / 853 ms`** (`130 ms` gap, `5/5`) | **1.69x** | **-51%** |
| `03-magpie-anthology` (41p) | SVG | `2,446 / 2,856 ms` (`407 ms` gap, `5/5`) | **`749 / 898 ms`** (`149 ms` gap, `5/5`) | **3.27x** | **-63%** |
| `04-stress-tables-math` (20p) | PDF | `2,840 / 3,581 ms` (`744 ms` gap, `5/5`) | **`1,481 / 1,893 ms`** (`409 ms` gap, `5/5`) | **1.92x** | **-45%** |
| `04-stress-tables-math` (20p) | SVG | `4,671 / 5,642 ms` (`968 ms` gap, **`4/5`, 1 OOM**) | **`1,380 / 1,773 ms`** (`393 ms` gap, **`5/5`, 0 OOM**) | **3.38x** | **-59%** |

*†Post-deploy cold propagation note:* The first 3 requests of `01-magazine-essay` PDF ran 2 seconds after `cf deploy` before warm isolates converged (`1,286 / 2,381 / 2,119 ms` CPU, dropping to `678` & `498 ms` on runs 4–5). The warm steady-state value (`467 / 570 ms`) is from the same-session interleaved spot-check immediately below.

#### Same-Session Interleaved Live Edge Head-to-Head (`typst-bench-rust` vs. Optimized `typst-bench-mbt-wasm-gc`, `3` warm alternating rounds, `YVR`)

To eliminate Cloudflare `YVR` metal-class drift across days, we ran 3 alternating warm calls per workload against both live Workers in the same minute ([`results/edge-spotcheck-mbt-opt.json`](results/edge-spotcheck-mbt-opt.json)):

| Workload | Rust WASM (Edge CPU / Wall / Gap p50) | Optimized MoonBit WasmGC (Edge CPU / Wall / Gap p50) | Edge CPU Speedup vs. Rust | Edge Wall Speedup vs. Rust |
| --- | --- | --- | ---: | ---: |
| `01-magazine-essay` PDF (11p) | `704 / 706 ms` (`2 ms` gap) | **`467 / 570 ms`** (`110 ms` gap) | **1.51x faster** | **1.24x faster** |
| `01-magazine-essay` SVG (11p, 5.5 MB) | `817 / 828 ms` (`10 ms` gap) | **`446 / 551 ms`** (`113 ms` gap) | **1.83x faster** | **1.50x faster** |
| `03-magpie-anthology` SVG (41p, 13.3 MB) | `1,657 / 1,702 ms` (`45 ms` gap) | **`716 / 863 ms`** (`142 ms` gap) | **2.31x faster** | **1.97x faster** |
| `04-stress-tables-math` SVG (20p, 7.4 MB) | `2,012 / 2,103 ms` (`89 ms` gap) | **`1,369 / 1,775 ms`** (`388 ms` gap) | **1.47x faster** | **1.18x faster** |

### 11D. Hard Correctness & Incremental DO Parity Verification

- **4/4 exact Rust `0.15.1` SVG SHA-256 parity** verified across all 83 pages (`32,600,596 B`) on both local `workerd` and live Cloudflare edge (`a44dd144...`, `532675b6...`, `536a85ef...`, `628f0954...`).
- **4/4 macOS PDFKit verification:** Exact page counts (`11/11`, `11/11`, `41/41`, `20/20`), identical file sizes (`539,065`, `655,338`, `910,100`, `1,170,029 B`), `277,462` extracted characters with **`0` `U+FFFD` replacement chars**.
- **DO `evict(1)` incremental caching & mid-typing syntax-error recovery:** `100%` `warm == cold` SHA-256 parity verified on `03-magpie-anthology` (41p, p.41: `26+1 ms` warm edit, `HTTP 422` in `0 ms`, `25+0 ms` post-error recovery) and `01-magazine-essay` (11p, p.11: `30+1 ms` warm edit, `HTTP 422` in `1 ms`, `29+0 ms` post-error recovery).
- **Updated 3-Way Verdict:** Optimized `jmorrell/typst.mbt` (WasmGC) now takes the **overall edge crown** — matching Blood's `~4.23–4.24 MiB` gzip upload (`7.90 MiB` raw, smallest raw binary of all 5 engines) and `~41 ms` deploy startup, achieving **`40/40 ok` (`0` OOMs)** even on monolithic `04-stress-tables-math` SVG, and beating Rust WASM by **`1.28x–1.95x`** locally and **`1.47x–2.31x` CPU (`1.18x–1.97x` wall)** on live Cloudflare Workers edge while compiling `18x` faster (`4.1 s` clean).

### 11E. Post-Wave-3 Final Polish (`90f5af7b`): Translations Cache & `set_layout_memo_max_keys` Sweep

1. **Cached `translations_lookup_bundle` (`jmorrell/typst.mbt` `90f5af7b`, `library/translations_gen.mbt`):**
   - Added bounded (`256`-entry) `Map[String, Map[String, String]]` memoization plus a shared `translations_empty` sentinel so repeated lookups (including region misses such as `en-US`) are O(1) with zero linear scanning or UTF-8 decoding.
   - `library` builds with `0` warnings on both `wasm-gc` and `wasm`; `moon test --target native library typst` passes `308/310` (`0` failed, `2` unsupported).
2. **`set_layout_memo_max_keys` empirical sweep (`mbt-engine/engine.mbt`, kept at `0` / unlimited):**
   - Swept `max_keys` ∈ `{0, -1, 512, 1024, 2048, 4096}` on stateless `compile_doc(0)` in Node v26 (`--expose-gc --trace-gc`):

     | `max_keys` | `01` p50 | `02` p50 | `03` p50 | `04` p50 | `04` cold ms | `04` GC count | `04` peak after Mark-Sweep |
     | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
     | **`0` (unlimited, kept)** | **161.3 ms** | **151.3 ms** | **238.7 ms** | **354.1 ms** | **608.7 ms** | **53** | **127.4 MB** |
     | `-1` (disabled) | 838.3 ms | 309.8 ms | 407.7 ms | 783.8 ms | 1,117.4 ms | 131 | 76.7 MB |
     | `512` | 874.6 ms | 266.9 ms | 435.1 ms | 1,067.6 ms | 1,403.5 ms | 123 | 78.8 MB |
     | `1024` | 352.4 ms | 215.0 ms | 666.6 ms | 1,097.4 ms | 1,390.2 ms | 122 | 80.7 MB |
     | `2048` | 210.8 ms | 254.8 ms | 702.0 ms | 795.2 ms | 1,752.2 ms | 119 | 81.1 MB |
     | `4096` | 194.9 ms | 184.5 ms | 297.3 ms | 777.1 ms | 1,710.3 ms | 99 | 64.6 MB |

   - Because `layout_store` provides critical intra-compile memoization and its current cap drops 25% of keys in FIFO insertion order, every tested cap/disable setting regressed compile time by **`1.2x–5.4x`** and increased GC count **`1.9x–2.5x`** (`53 → 99–131`). Stateless compiles therefore keep `max_keys = 0` with early post-compile `@library.evict(0)`.
3. **Rebuild, deploy & verification (`990547ed-d436-410d-a4b4-a2a83597b365`):**
   - **Bundle:** `8,281,573 B` raw (`7.90 MiB`, `+1,351 B`), `4,432,304 B` gzip-9 (`4.23 MiB`, `+691 B`); `cf deploy` upload `8,110.93 KiB` / `4,343.06 KiB` gz, **`Worker Startup Time: 37 ms`** (down from `41 ms`, tying Blood!).
   - **Local `workerd` (`results/local-bench-mbt-opt.json`):** `01` `202.4 / 221.7 ms`, `02` `245.8 / 219.0 ms`, `03` `320.1 / 348.1 ms`, **`04` `455.2 / 449.8 ms`** (PDF/SVG warmWallMs p50; `04` improved `-5.1 ms` PDF / `-9.5 ms` SVG).
   - **Live CF edge (`results/edge-bench-mbt-opt.json`, `results/cf-logs-mbt-opt.json`, `YVR`):** **`40/40 ok` (`0` OOMs)**; `04-stress-tables-math` on this slower `YVR` metal class was `3,309 / 4,152 ms` (`853 ms` gap) PDF and `2,975 / 3,669 ms` (`710 ms` gap) SVG. Same-session interleaved head-to-head (`results/edge-spotcheck-mbt-opt.json`, `YVR` `19:04:40Z–19:05:40Z`):
     - `01-magazine-essay` PDF: Rust `1,225 / 1,241 ms` (`16 ms` gap) vs `mbt-wasm-gc` **`564 / 695 ms` (`141 ms` gap)** — **`2.17x` CPU / `1.79x` wall**
     - `01-magazine-essay` SVG: Rust `1,396 / 1,444 ms` (`46 ms` gap) vs `mbt-wasm-gc` **`525 / 664 ms` (`139 ms` gap)** — **`2.66x` CPU / `2.17x` wall**
     - `04-stress-tables-math` SVG: Rust `4,407 / 4,696 ms` (`344 ms` gap) vs `mbt-wasm-gc` **`2,609 / 3,322 ms` (`743 ms` gap)** — **`1.69x` CPU / `1.41x` wall**
   - **Parity:** **4/4 exact Rust `0.15.1` SVG SHA-256 parity** (`32,600,596 B`, `a44dd144`, `532675b6`, `536a85ef`, `628f0954`) locally and on live edge; PDF page counts exact (`11, 11, 41, 20`); live DO `evict(1)` `warm == cold` SHA-256 parity **PASS** on `01-magazine-essay` (`58c783a0`) and `03-magpie-anthology` (`b0d550cc`).

---

## 12. Canonical Unified 3-Way Snapshot (Dec 25–26, 2026)

Sources: [`results/workerd-whole-memory-3way.json`](results/workerd-whole-memory-3way.json), [`results/workerd-whole-memory-mbt-ef74eb87.json`](results/workerd-whole-memory-mbt-ef74eb87.json), [`results/edge-3way-same-minute.json`](results/edge-3way-same-minute.json), [`results/native-bench-3way.json`](results/native-bench-3way.json), [`results/toolchain-build-times-3way.json`](results/toolchain-build-times-3way.json), and [`results/charts/`](results/charts/).

This final synchronized run supersedes the earlier per-round snapshots above and directly drives all three charts in [`README.md`](README.md) using the latest revisions of all three engines:
- **Rust:** `typst/typst` `e58a63a` (`0.15.1`, `rustc 1.100.1`)
- **Blood:** `jmorrell/typst-blood` `b4379d2` (`blood 0.0.19`) — linear memory cut below `106 MiB` across all 4 corpus docs (`8/8` pass under `WORKERD_ISOLATE_MEMORY_MB=128`, `24/24 ok` on same-minute edge)
- **MoonBit:** `jmorrell/typst.mbt` `ef74eb87` (`moon 0.1.20261207`) — eliminates V8 start-function TurboFan tier-up (`start()` body `228.8 → 138.2 KiB`, typst loops `44 → 0`, `array.set` `7,776 → 0`, Node init peak `649.1 → 55.3 MiB`, `workerd` cold init peak `673 → 120 MiB`)

### 12A. Local `workerd` & Same-Minute Live Cloudflare Edge (`YVR`, `24/24 ok` each)

| Document (Pages) | Format | Local Cold / Warm Compile (Rust / Blood / MoonBit) | Live Edge CPU p50 (Rust / Blood / MoonBit) | Edge `wall - cpu` Gap (Rust / Blood / MoonBit) | `128 MiB` Cap Pass & Linear Peak (Rust / Blood / MoonBit) |
| --- | --- | ---: | ---: | ---: | --- |
| `01-magazine-essay` (11p) | PDF | 473/240 · 518/262 · **317/162 ms** | 790 · **634** · 848 ms | 3 · 4 · 135 ms | PASS (125.9M) · PASS (52.8M) · PASS (1.4M) |
| `01-magazine-essay` (11p) | SVG | 484/239 · 468/218 · **314/161 ms** | 902 · **570** · 790 ms | 14 · 10 · 155 ms | FAIL (>128M) · PASS (59.4M) · PASS (5.3M) |
| `02-academic-paper` (11p) | PDF | 368/220 · 645/351 · **317/164 ms** | 1,493 · 954 · **603 ms** | 42 · 2 · 147 ms | PASS (63.8M) · PASS (70.4M) · PASS (1.4M) |
| `02-academic-paper` (11p) | SVG | 368/221 · 569/308 · **318/161 ms** | 1,334 · 913 · **464 ms** | 43 · 14 · 129 ms | PASS (73.7M) · PASS (74.5M) · PASS (6.3M) |
| `03-magpie-anthology` (41p) | PDF | 675/435 · 921/592 · **430/264 ms** | 2,312 · 1,775 · **883 ms** | 81 · 53 · 154 ms | PASS (113.2M) · PASS (92.3M) · PASS (1.4M) |
| `03-magpie-anthology` (41p) | SVG | 674/434 · 845/545 · **434/272 ms** | 1,809 · 1,566 · **799 ms** | 78 · 67 · 161 ms | FAIL (>128M) · PASS (102.3M) · PASS (12.8M) |
| `04-stress-tables-math` (20p) | PDF | 649/528 · 776/446 · **516/384 ms** | 2,581 · **2,279** · 2,741 ms | 121 · 72 · 713 ms | FAIL (169.6M) · PASS (105.5M) · PASS (1.4M) |
| `04-stress-tables-math` (20p) | SVG | 652/524 · 660/371 · **514/380 ms** | 3,716 · **1,001** · 1,765 ms | 290 · 18 · 483 ms | FAIL (>128M) · PASS (95.7M) · PASS (7.1M) |

### 12B. Native `arm64` CLI & Toolchain Release Build Times (Apple M6, 12 cores)

| Metric | Rust (`e58a63a`) | Blood (`b4379d2`) | MoonBit (`ef74eb87`) |
| --- | ---: | ---: | ---: |
| 4-Doc Native PDF Wall Sum (1T / MT) | 788 / **662 ms** | 902 / 680 ms | 1,043 ms (1T) |
| 4-Doc Native SVG Wall Sum (1T / MT) | 953 / 658 ms | **803** / **595 ms** | 1,004 ms (1T) |
| Native 1T Max Peak Footprint (`ri_phys_footprint`, PDF) | 171.1 MiB | **130.1 MiB** | 135.2 MiB |
| Stripped Native Binary (Code+Tables + Embedded Fonts) | 34.0 + 9.5 = 43.5 MiB | **12.0 + 0 = 12.0 MiB** | 18.6 + 9.5 = 28.1 MiB |
| Wasm Release Build (Clean / 1-Line Inc, pre-`wasm-opt`) | 72.7 / 39.0 s | 41.5 / 3.6 s | **4.5 / 2.3 s** |
| Native Release Build (Clean / 1-Line Inc, thin LTO) | 83.0 / 30.0 s | **41.1 / 2.2 s** *(full LTO: 80.5 / 44.8 s)* | 90.6 / 87.7 s *(`8.0/5.1 s moonc` + `82.6 s clang` on `236.8 MB cmd.c`)* |

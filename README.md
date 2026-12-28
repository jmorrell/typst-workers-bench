# Typst 3-Way Benchmark: Rust vs. Blood vs. MoonBit

A grounded, byte-verified head-to-head benchmark of three complete implementations of the **[Typst](https://github.com/typst/typst)** typesetting engine (`v0.15.1`, pinned at `e58a63a`) across **Cloudflare Workers (local `workerd` + live edge)** and **native Apple Silicon (`arm64`)**:

- **Rust** — upstream [`typst/typst`](https://github.com/typst/typst) (`e58a63a`, `rustc 1.100.1`), `wasm32-unknown-unknown` (`-O3` speed & `-Oz` size builds, full LTO) & native `typst-cli` (thin LTO)
- **Blood** — [`jmorrell/typst-blood`](https://github.com/jmorrell/typst-blood) (`b4379d2`, `blood 0.0.19`), zero-GC freestanding `wasm32-unknown-unknown` (`0` host imports) & native arm64 (`--lto full`)
- **MoonBit** — [`jmorrell/typst.mbt`](https://github.com/jmorrell/typst.mbt) (`ef74eb87`, `moon 0.1.20261207`, profiling-optimized fork of `moonbitlang/typst.mbt`), WasmGC (`wasm_esm_integration_builtins`) & native arm64

Live side-by-side Arena: **[typst-bench-arena.jeremymorrell.workers.dev](https://typst-bench-arena.jeremymorrell.workers.dev)** · Full chronological writeup & DO incremental caching study: **[BENCHMARK.md](BENCHMARK.md)** · Reproduction guide: **[REPRODUCE.md](REPRODUCE.md)**

---

## Corpus & Correctness Bar

Every number below is measured on the same **4 multi-page Typst documents (83 pages total)** in [`docs-corpus/`](docs-corpus/), using the exact same **17 font files (`9.23 MiB`)** and **4 embedded assets** (`photo.jpg`, `diagram.png`, `chart.svg`, `refs.bib`), with `--today 2026-12-17` and caches evicted between runs:

- `01-magazine-essay` (11 pages) — 2-column editorial layout, drop caps, JPEG/PNG floats, footnotes, tables, syntax-highlighted code
- `02-academic-paper` (11 pages) — 2-column math paper, numbered theorems, aligned equations, SVG/PNG figures, BibTeX bibliography
- `03-magpie-anthology` (41 pages) — multi-chapter book, outline TOC, List of Figures/Tables, `query()` running headers, margin notes
- `04-stress-tables-math` (20 pages) — multi-page spanning tables with repeating headers, nested 2×2 sub-grids, math & footnotes inside cells

**Output parity:** All three engines produce **4/4 byte-for-byte SHA-256 identical merged SVGs** across all 83 pages (`32,600,596` bytes) on local `workerd`, live Cloudflare edge, and native arm64, and exact PDF page counts (`11, 11, 41, 20`) verified with macOS PDFKit (`0` replacement characters).

---

## 1. Cloudflare Workers & `workerd` Latency

![Typst PDF on Cloudflare Workers: Rust (-O3 & -Oz) vs. Blood vs. MoonBit](results/charts/typst_3way_latency.png)

- **Local `workerd` (V8 Liftoff cold & TurboFan warm):**
  - **Rust `-O3` vs. `-Oz`:** Under Cloudflare's unified `64 MiB` uncompressed Worker limit, Rust can ship `opt-level = 3` (`27.0 MiB` raw / `9.91 MiB` gzip vs. `19.0 / 7.56 MiB` at `-Oz`). That jumps Rust warm speed by **`1.61×`** (`866 ms` vs. `1,392 ms` 4-doc sum), edging out MoonBit WasmGC (`957 ms`, `1.11×`) warm — at the cost of `3.4×` larger raw Wasm, `+200 MiB` V8 JIT RAM (`563–631 MiB`), and a `112.2 s` clean / `65.1 s` incremental build (`25.5×` / `28.5×` MoonBit's `4.4 s` / `2.3 s`).
  - **Cold compile:** MoonBit WasmGC (`1,585 ms` 4-doc sum) still edges out Rust `-O3` (`1,667 ms`, winning `01` and `03`) and beats Rust `-Oz` (`2,133 ms`) and Blood (`2,847 ms`) 4/4.
- **Live Cloudflare Edge (`YVR`, same-minute interleaved 4-way sweep, `100% ok`, `4/4` SVG SHA-256 parity):** Every engine wins at least one document — **Rust `-O3`** leads `01-magazine-essay` (`511 ms` CPU) and the 4-doc CPU sum (`3,905 ms`), **MoonBit WasmGC** leads `02-academic-paper` (`609 ms`) and `03-magpie-anthology` (`831 ms`, beating Rust `-O3`'s `1,055 ms` by `1.27×`, `4,226 ms` sum), and **Blood** leads `04-stress-tables-math` (`1,393 ms` CPU).
- **The GC wall-time tax is real:** On live edge, `wallTimeMs - cpuTimeMs` stays tiny for linear-memory engines (Rust `-O3` `3–114 ms`, Blood `3–39 ms`), while MoonBit WasmGC pays **`121–489 ms`** of V8 concurrent/incremental GC coordination gap under 128 MiB isolate pressure.

---

## 2. Wasm Footprint, Cold Init, Build Speed & the 128 MiB Memory Cap

![Typst Wasm Footprint, Cold Init, Build Speed & Memory](results/charts/typst_3way_footprint.png)

- **Bundle size:** After profiling-driven table packing (`ef74eb87`), MoonBit WasmGC ships the smallest raw binary (**`7.84 MiB`**) and edges Blood on Cloudflare gzip upload (**`4.22 MiB`** vs. Blood **`4.24 MiB`** vs. Rust **`7.59 MiB`**). Both Rust and Blood ship **`0` host imports**; MoonBit uses `wasm:js-string` builtins (`0.60 MiB` import section).
- **Cold init:** Linear WASM instantiates almost instantaneously (`<1 ms` Blood, `1 ms` Rust; `3 ms` / `18 ms` total cold `/health` with 17 fonts). MoonBit WasmGC runs its `start()` initializer in `8 ms` (`27 ms` total cold init) after eliminating a `2.91 s` / `553 MiB` V8 TurboFan tier-up in `ef74eb87`.
- **128 MiB cap (`WORKERD_ISOLATE_MEMORY_MB=128`) vs. whole-process OS footprint:**
  - **Blood (`4/4` PDF, `4/4` SVG PASS):** Linear memory peaks at `105.5 MiB` across all 4 docs (under `128 MiB`), but whole-process `ri_phys_footprint` in `workerd` still hits **`591–647 MiB`** because V8 compiles Blood's `10.06 MiB` of Wasm code with Liftoff/TurboFan.
  - **MoonBit WasmGC (`4/4` PDF, `4/4` SVG PASS):** Linear memory stays at `1.44 MiB` (staging buffer only), and whole-process `workerd` peak footprint is the **lowest of all three** (`248–345 MiB` under the 128 MiB cap; `315–468 MiB` unconstrained).
  - **Rust (`3/4` PDF, `1/4` SVG PASS under strict local 128 MiB cap):** `04-stress-tables-math` peaks at `169.6 MiB` linear memory (OOMing local strict-capped `workerd`, though surviving `24/24` on live Cloudflare edge via isolate recycling).
- **Wasm release build times (same-session 4-way sync, pre-`wasm-opt`):** MoonBit compiles clean release Wasm in **`4.4 s`** (`2.3 s` 1-line incremental) — **`25.5×` faster clean / `28.5×` faster incremental** than Rust `-O3` (`112.2 s` / `65.1 s`) and **`16.3×` / `16.6×` faster** than Rust `-Oz` (`71.8 s` / `37.8 s`). Blood compiles clean in `42.5 s` and incrementally in **`4.4 s`** (`14.9×` faster than Rust `-O3`, `8.7×` faster than Rust `-Oz`). (`wasm-opt` adds `4.8 s` Rust `-Oz`, `7.3 s` MoonBit, `8.2 s` Blood, `13.4 s` Rust `-O3`.)

---

## 3. Native `arm64` CLI Performance, Memory, Build Speed & Binary Size

![Typst Native arm64 (PDF): Rust vs. Blood vs. MoonBit (Apple M6)](results/charts/typst_3way_native.png)

- **Wall time (4-doc 83-page sum, quiet median of 3 on Apple M6 12-core):**
  - **PDF:** Rust MT **`662 ms`** vs. Blood MT **`680 ms`** (2.8% gap; Blood wins `01` and `04`), Rust 1T `788 ms`, Blood 1T `902 ms`, MoonBit 1T **`1,043 ms`** (MoonBit is single-threaded).
  - **SVG:** Blood MT **`595 ms`** beats Rust MT **`658 ms`** (`1.11×` faster); single-threaded Blood (`803 ms`) also beats Rust 1T (`953 ms`) and MoonBit 1T (`1,004 ms`).
- **Peak memory (`ri_phys_footprint`, 1T PDF):** Blood peaks at `130.1 MiB`, MoonBit at `135.2 MiB`, and Rust at `171.1 MiB` (with MT peaks at Rust `168.7 MiB` vs. Blood `203.1 MiB`).
- **Native binary size (stripped Mach-O):** Rust `43.5 MiB` (`34.0` code/tables + `9.5` embedded fonts), MoonBit `28.1 MiB` (`18.6` code/tables + `9.5` fonts), Blood **`12.0 MiB`** (`0` embedded fonts; all three ran with `--ignore-embedded-fonts` loading the identical 17 corpus fonts from disk).
- **The native build-time plot twist:** While MoonBit dominates Wasm build speed (`4.5 s`), its native C backend emits a single **`236.8 MB` `cmd.c`** file. On a native release build, `moonc` finishes in **`8.0 s` clean / `5.1 s` incremental**, and then `clang` spends **`82.6 s`** compiling that monolithic C file — making MoonBit's native release build **`90.6 s` clean / `87.7 s` incremental**, slower than both Rust (`83.0 s` / `30.0 s` thin LTO) and Blood (`41.1 s` / `2.2 s` thin LTO; `80.5 s` / `44.8 s` full LTO).

---

## 4. Release Build Times: Wasm vs. Native `arm64`

![Typst Release Build Times (Wasm vs. Native arm64): Rust vs. Blood vs. MoonBit](results/charts/typst_3way_builds.png)

---

## 5. Native `arm64` CLI vs. Local `workerd` Cold Compile

![Typst PDF Latency (Native arm64 vs. Local workerd Cold): Rust vs. Blood vs. MoonBit](results/charts/typst_3way_native_vs_workerd_cold.png)

---

## Repository Layout

| Path | Contents |
| :--- | :--- |
| [`BENCHMARK.md`](BENCHMARK.md) | Full methodology, chronological optimization log, streaming per-page SVG study, and Cloudflare Durable Object `evict(1)` incremental caching & syntax-error recovery benchmarks |
| [`REPRODUCE.md`](REPRODUCE.md) | End-to-end reproduction commands (`./scripts/reproduce-3way.sh`) for `workerd`, live edge, native arm64, build times, and dynamic chart regeneration |
| [`docs-corpus/`](docs-corpus/) | The 4 multi-page benchmark `.typ` documents and shared embedded assets |
| [`fonts/`](fonts/) | Canonical 17 corpus OTF/TTF fonts (`9.23 MiB`) shared by all workers and native runs |
| [`rust-engine/`](rust-engine/), [`mbt-engine/`](mbt-engine/) | Thin WASM FFI wrappers around upstream Rust Typst and MoonBit `typst.mbt` |
| [`shared/`](shared/), `worker-*/` | Cloudflare Workers harnesses (`worker-rust`, `worker-blood`, `worker-mbt-wasm-gc`, `worker-mbt`, `worker-mbt-js`, `worker-arena`) |
| [`scripts/`](scripts/) | Benchmark runners, Cloudflare `logs.workersLogs` joiners, and 100%-data-driven chart generator ([`generate-charts.py`](scripts/generate-charts.py)) |
| [`results/`](results/) | Raw JSON benchmark datasets and rendered 2× Retina charts (`results/charts/`) |

## License

MIT — see [LICENSE](LICENSE). Corpus fonts retain their respective open font licenses (SIL OFL / Bitstream Vera).

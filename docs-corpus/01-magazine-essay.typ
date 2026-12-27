// 01-magazine-essay.typ — Longform editorial essay (~12-15 pages)
// Exercises: drop caps, 2-column magazine flow, full-width floats, footnotes,
// nested blockquotes, booktabs tables, syntax-highlighted code blocks,
// running recto/verso headers & footers, embedded PNG & JPEG images.

#set document(
  title: "The Edge of the Printed Page: Typesetting in Sub-Second Isolates",
  author: "Magpie Editorial Bench",
)

#let ink = rgb("#1c1917")
#let muted = rgb("#57534e")
#let accent = rgb("#9a3412")
#let rule-col = rgb("#d6d3d1")
#let surface = rgb("#f5f5f4")

#set page(
  paper: "us-letter",
  margin: (top: 0.85in, bottom: 0.85in, left: 0.72in, right: 0.72in),
  header: context {
    let pg = counter(page).get().first()
    if pg > 1 {
      set text(font: "Libertinus Serif", size: 8.5pt, fill: muted)
      if calc.even(pg) {
        grid(
          columns: (auto, 1fr),
          strong(str(pg)),
          align(right, smallcaps("Magpie Quarterly · Issue XIV")),
        )
      } else {
        grid(
          columns: (1fr, auto),
          smallcaps("The Edge of the Printed Page"),
          strong(str(pg)),
        )
      }
      v(-4pt)
      line(length: 100%, stroke: 0.5pt + rule-col)
    }
  },
  footer: context {
    let pg = counter(page).get().first()
    let total = counter(page).final().first()
    set text(font: "Libertinus Serif", size: 8pt, fill: muted)
    line(length: 100%, stroke: 0.4pt + rule-col)
    v(-3pt)
    grid(
      columns: (1fr, auto, 1fr),
      align(left, [Printed #datetime.today().display("[month repr:short] [day], [year]")]),
      align(center, [Page #pg of #total]),
      align(right, emph("Editorial Edition")),
    )
  },
)

#set text(
  font: "Libertinus Serif",
  size: 10pt,
  fill: ink,
  lang: "en",
  hyphenate: true,
)

#set par(
  justify: true,
  leading: 0.62em,
  spacing: 0.8em,
  first-line-indent: 1.1em,
)

#set heading(numbering: none)
#show heading.where(level: 1): it => {
  set par(first-line-indent: 0pt)
  v(1.1em, weak: true)
  text(size: 13.5pt, weight: "bold", fill: accent, it.body)
  v(0.25em)
  line(length: 28pt, stroke: 1.4pt + accent)
  v(0.45em, weak: true)
}

#show heading.where(level: 2): it => {
  set par(first-line-indent: 0pt)
  v(0.85em, weak: true)
  text(size: 10.8pt, weight: "semibold", style: "italic", fill: ink, it.body)
  v(0.3em, weak: true)
}

#show raw.where(block: true): it => block(
  width: 100%,
  fill: surface,
  stroke: (left: 2pt + accent, rest: 0.5pt + rule-col),
  inset: (x: 9pt, y: 7pt),
  radius: 2pt,
  breakable: true,
  text(font: "DejaVu Sans Mono", size: 7.4pt, it),
)

#show raw.where(block: false): it => box(
  fill: surface,
  inset: (x: 2.5pt, y: 0pt),
  outset: (y: 1.8pt),
  radius: 1.5pt,
  text(font: "DejaVu Sans Mono", size: 8.2pt, it),
)

// Editorial drop cap helper (pure Typst, zero external packages)
#let dropcap(letter, body) = {
  set par(first-line-indent: 0pt)
  box(
    inset: (right: 5pt, top: 2pt, bottom: 1pt),
    baseline: 12pt,
    text(size: 31pt, weight: "bold", fill: accent, letter),
  )
  body
}

// Nested blockquote helper
#let editorial-quote(body, attribution: none, nested: none) = {
  block(
    width: 100%,
    inset: (left: 11pt, right: 6pt, y: 6pt),
    stroke: (left: 2.2pt + accent),
    fill: rgb("#fafaf9"),
    breakable: true,
  )[
    #set par(first-line-indent: 0pt, leading: 0.58em)
    #set text(size: 9.4pt, style: "italic", fill: rgb("#292524"))
    #body
    #if nested != none {
      v(4pt)
      block(
        width: 100%,
        inset: (left: 9pt, y: 4pt),
        stroke: (left: 1.4pt + muted),
      )[
        #set text(size: 8.8pt, fill: muted)
        #nested
      ]
    }
    #if attribution != none {
      v(3pt)
      align(right, text(size: 8.4pt, style: "normal", weight: "semibold", fill: muted)[— #attribution])
    }
  ]
}

// Pull-quote box spanning columns or column-width
#let pullquote(body) = block(
  width: 100%,
  inset: (y: 9pt, x: 8pt),
  stroke: (top: 1.4pt + accent, bottom: 0.6pt + rule-col),
)[
  #set par(first-line-indent: 0pt, justify: false)
  #text(size: 12pt, style: "italic", fill: accent, body)
]

// Booktabs-style table helper
#let booktabs(caption: none, cols: auto, align: auto, header: (), rows: ()) = {
  figure(
    caption: caption,
    kind: table,
    {
      set text(size: 8.4pt)
      table(
        columns: cols,
        align: align,
        stroke: none,
        inset: (x: 6pt, y: 4.5pt),
        table.hline(stroke: 1.1pt + ink),
        table.header(..header.map(h => strong(h))),
        table.hline(stroke: 0.6pt + ink),
        ..rows.flatten(),
        table.hline(stroke: 1.1pt + ink),
      )
    },
  )
}

// ─── Masthead Banner ─────────────────────────────────────────────────────────
#block(width: 100%, below: 1.4em)[
  #set par(first-line-indent: 0pt, justify: false)
  #grid(
    columns: (1fr, auto),
    text(size: 8.5pt, tracking: 0.14em, fill: accent, weight: "bold")[MAGPIE LONGFORM · COMPUTATIONAL TYPOGRAPHY],
    text(size: 8.5pt, fill: muted)[FEATURE ESSAY · 14 MIN READ],
  )
  #v(0.5em)
  #line(length: 100%, stroke: 1.6pt + ink)
  #v(0.7em)
  #par(leading: 0.45em, text(size: 26pt, weight: "bold", tracking: -0.02em)[
    The Edge of the Printed Page: Typesetting in Sub-Second Isolates
  ])
  #v(0.5em)
  #text(size: 12pt, style: "italic", fill: muted)[
    For forty years, high-craft typesetting demanded heavyweight native binaries, sprawling TeX trees, and multi-second batch pipelines. Moving a full Knuth–Plass layout engine into a 128 MB WebAssembly isolate changes what reading software can print on demand.
  ]
  #v(0.7em)
  #grid(
    columns: (auto, 1fr, auto),
    column-gutter: 12pt,
    text(size: 9pt, weight: "semibold")[By Eleanor Vance & Marcus Chen],
    text(size: 9pt, fill: muted)[San Francisco & Zurich],
    text(size: 9pt, fill: muted)[#datetime.today().display("[month repr:long] [year]")],
  )
  #v(0.5em)
  #line(length: 100%, stroke: 0.5pt + rule-col)
]

// Hero photograph spanning full width
#figure(
  image("photo.jpg", width: 100%),
  caption: [Glacial striations across high-altitude bedrock: like digital typography, coarse global proportions govern visual harmony long before the eye resolves fine kerning pairs.],
) <fig:glacier>

#v(0.6em)

// ─── Two-column Magazine Body ────────────────────────────────────────────────
#show: columns.with(2, gutter: 18pt)

= I. From Lead Type to Linear Memory

#dropcap("E")[very generation of publishing software inherits a quiet compromise between typographic fidelity and execution latency. In 1978, Donald Knuth interrupted work on _The Art of Computer Programming_ because phototypesetting had degraded the rhythm of mathematical formulas compared to hot-metal Monotype.#footnote[Knuth's frustration with the galley proofs of Volume 2's second edition is recounted in detail in his Gibbs Lecture and the preface to _The TeXbook_. The dynamic-programming paragraph breaker he devised with Michael Plass remains the gold standard nearly half a century later.] Yet for decades afterward, invoking that level of mathematical and microtypographic rigor required launching a full operating-system process, scanning thousands of metric files from disk, and running three or four sequential passes just to stabilize cross-references.]

Modern reading applications face a sharply different constraint envelope. A reader clicks *Export to PDF* or switches from a compact pocket trim to a two-column magazine spread and expects the finished artifact to materialize before attention drifts. Spinning up a headless Chromium container works for faithful HTML snapshots, yet browsers still make greedy line-breaking decisions, stumble over multi-page footnote synchronization, and demand hundreds of megabytes of RAM per worker instance.#footnote[Even stripped-down Chromium builds routinely reserve 250–450 MB of resident memory once fontconfig, Skia, Blink layout trees, and PDF paint recorders are active simultaneously.]

#editorial-quote(
  [A page is not a scroll chopped arbitrarily at eleven-inch intervals; it is a two-dimensional architectural chamber whose margins, rhythm, and optical balance are negotiated simultaneously.],
  nested: [When software collapses that negotiation into a single-pass top-down stream, orphans multiply, tables fracture across columns, and footnotes drift away from the claims they qualify.],
  attribution: [Adapted from Bringhurst's notes on proportion and pagination],
)

Into that gap stepped Typst—a modern typesetting engine built around incremental compilation, pure functional layout rules, and native OpenType shaping—and more recently `typst.mbt`, a complete clean-room port of the upstream Typst engine into MoonBit targeting native binaries, linear WebAssembly, and JavaScript. Running both engines inside Cloudflare Workers strips away every comfortable assumption of desktop software: there is no POSIX filesystem, no background thread pool, a strict 10 MB compressed script budget, and a hard 128 MB per-isolate memory ceiling.

== The Discipline of the 128 MB Ceiling

In a desktop CLI, holding 45 MB of transient glyph outlines, font tables, and intermediate layout frames barely registers against 32 GB of unified memory. Inside an edge isolate, the budget is unforgiving. Every byte of static data embedded in the `.wasm` binary—Unicode line-breaking tries, hyphenation dictionaries, syntax-highlighting grammars, OpenType fallback tables—occupies linear memory the instant the module initializes.#footnote[Unlike native executables where read-only `.rodata` pages can be lazily faulted in by the OS kernel and shared across processes, WebAssembly active data segments are copied directly into the instance's linear memory upon instantiation.]

#pullquote[
  “Bundle size determines whether you can deploy; peak linear memory determines whether Chapter 7 finishes or crashes with an OOM 1102.”
]

Font loading presents the first architectural fork. Embedding Typst's standard 17 font faces (Libertinus Serif, New Computer Modern, New Computer Modern Math, and DejaVu Sans Mono) directly inside the WebAssembly module inflates the raw binary by 9.4 MB—pushing both toolchains perilously close to the compressed script limit before a single line of user glue is added. Serving those exact 17 font files from Workers Static Assets keeps the `.wasm` payload focused strictly on executable logic and language tables, loading fonts once per cold isolate into linear memory and amortizing initialization across every subsequent compilation.

```rust
// Minimal in-memory World for stateless edge Workers
impl World for BenchWorld<'_> {
    fn font(&self, index: usize) -> Option<Font> {
        self.fonts.get(index).cloned()
    }

    fn file(&self, id: FileId) -> FileResult<Bytes> {
        let path = id.vpath().get_without_slash();
        self.assets
            .get(path)
            .cloned()
            .ok_or_else(|| FileError::NotFound(path.into()))
    }
}
```

Equally crucial is cache hygiene between requests. Both upstream Typst (via `comemo`) and `typst.mbt` (via its introspection-tracked memo tables) retain intermediate layout and shaping work across compilations to power sub-10 ms watch loops in local editors. In a multi-tenant serverless Worker compiling unrelated articles back to back, failing to call `evict(0)` after each document silently turns a fast incremental cache into an unbounded memory leak.

= II. Anatomy of a Typesetting Pass

#dropcap("W")[hen a Typst document enters the engine, four distinct computational phases dominate CPU time and allocation churn: parsing into a lossless green/red syntax tree, evaluating markup and user functions into a styled content tree, running multi-pass paged layout until all `context` queries converge, and serializing the resulting frames into PDF streams or deduplicated SVG paths.]

Each phase stresses a different facet of the compiled WebAssembly code:

- *Parsing & Syntax Highlighting:* Driven by byte-level scanning, UTF-8 boundary math, and—for fenced code blocks—regex-heavy Sublime syntax grammars (`syntect` / `fancy-regex`).
- *OpenType Text Shaping:* Reading `cmap`, `GSUB`, `GPOS`, and `hmtx` tables, applying kerning, ligatures, and diacritic positioning across tens of thousands of glyphs.
- *Knuth–Plass Line Breaking:* Dynamic programming over candidate break points, querying `hypher` hyphenation tries and evaluating demerits across every paragraph.
- *Multi-Pass Introspection:* Resolving `outline()`, page totals, running chapter headers, and footnote splits, re-laying out affected regions until the introspector hash stabilizes.
- *PDF Subset & Deflate Compression:* Subsetting embedded CFF/TrueType fonts to only the glyphs referenced in the document, compressing page content streams with Flate/zlib, and assembling cross-reference tables.#footnote[Font subsetting is often the hidden surprise on short documents: even a one-page document must parse CFF charstrings or `glyf`/`loca` tables for every face used, whereas on 40-page anthologies the fixed subsetting overhead is amortized across hundreds of paragraphs.]

#place(
  top,
  scope: "parent",
  float: true,
  booktabs(
    caption: [Architectural comparison of upstream Rust Typst and MoonBit `typst.mbt` when targeting WebAssembly isolates.],
    cols: (1.5fr, 1.5fr, 1.5fr),
    align: (left, left, left),
    header: ([Subsystem], [Rust Typst (`e58a63a`)], [MoonBit `typst.mbt`]),
    rows: (
      ([Memory Management], [Deterministic RAII + `dlmalloc`], [Reference counting + linear-heap bump/free]),
      ([Incremental Memo], [`comemo` tracked constraints], [Explicit `IntrospectionRecorder` + hash caches]),
      ([Text Shaping], [`rustybuzz` + `ttf-parser` / `skrifa`], [Clean-room MoonBit `shape` + `otf` + `skrifa`]),
      ([PDF Emission], [`krilla` + `subsetter` + `zlib-rs`], [`pdflite` + custom CFF/glyf subsetter + SIMD zlib]),
      ([SVG Images], [`usvg` + `resvg` + `krilla-svg`], [MoonBit port of `usvg` + `resvg`]),
      ([Syntax Highlight], [`syntect` + `fancy-regex` + `two-face`], [MoonBit port of `syntect` + `fancy-regex`]),
      ([WASM SIMD], [LLVM auto-vec / explicit where enabled], [Explicit `v128` kernels in `codecs`, `skia`, `pic_scale`]),
    ),
  ),
)

== Why Runtime Representation Matters in Linear WASM

Both Rust and MoonBit compile down to the exact same WebAssembly instruction set running on V8's TurboFan compiler inside `workerd`, yet they arrive with radically different runtime philosophies. Rust lowers value types, flat structs, and zero-cost iterators aggressively through LLVM's whole-program LTO pipeline, producing tight inner loops with minimal heap indirection—at the cost of extensive monomorphization across generic containers that inflates code size unless constrained by `opt-level = "z"`.

MoonBit's linear WASM backend, by contrast, compiles a managed functional language with explicit value/reference layouts and deterministic reference counting (RC) rather than a tracing stop-the-world garbage collector. Avoiding tracing GC eliminates pause spikes and works cleanly in linear WASM without requiring WasmGC proposals, while still letting `typst.mbt` share a single codebase across native, linear WASM, and JS targets.#footnote[MoonBit also supports a `--target js` backend, though emitting a 49 MB JavaScript bundle introduces severe V8 parse and bytecode memory overhead inside constrained edge isolates compared to binary WebAssembly.]

```js
// Workers edge handler: zero runtime WebAssembly.compile()
import wasmModule from "./typst_engine.wasm";

async function ensureEngine(env: Env): Promise<EngineHandle> {
  if (cached) return cached;
  const t0 = performance.now();
  const instance = new WebAssembly.Instance(wasmModule, imports);
  const ex = instance.exports as EngineExports;

  const buffers = await Promise.all(
    FONT_FILES.map(async (name) => {
      const res = await env.ASSETS.fetch(new Request(`https://assets.local/fonts/${name}`));
      return new Uint8Array(await res.arrayBuffer());
    }),
  );
  for (const bytes of buffers) {
    const ptr = ex.stage_alloc(bytes.byteLength);
    new Uint8Array(ex.memory.buffer, ptr, bytes.byteLength).set(bytes);
    ex.add_font();
  }
  ex.finalize_fonts();
  return { ex, initMs: performance.now() - t0 };
}
```

Notice how cleanly linear memory interop maps across both runtimes. Neither engine requires `wasm-bindgen`, WASI polyfills, or JSON serialization across the FFI boundary. A single `stage_alloc(len)` reserves a contiguous byte slice in WASM linear memory, JS bulk-copies bytes via `Uint8Array.prototype.set()`, and `compile(format)` leaves the finished PDF or SVG bytes in an output buffer copied out once before `output_clear()` frees it.

#place(
  bottom,
  scope: "parent",
  float: true,
  figure(
    image("diagram.png", width: 92%),
    caption: [Empirical convergence profile comparing initial cold layout allocation against incremental steady-state memory across progressively dense editorial sections (rendered from an RGBA PNG with translucent confidence bands).],
  ),
)

= III. Craft Details Under Real Editorial Load

#dropcap("A")[benchmark built from one-line "Hello World" inputs measures everything except typesetting. It measures module instantiation, font indexing, and empty-page PDF header serialization—completely hiding line-breaking pressure, footnote splitting, multi-column balancing, image decoding, and font subsetting.]

To evaluate whether either engine belongs in production publishing pipelines like Magpie, we must test the exact typographic constructs real readers care about: long justified paragraphs with hyphenation, footnotes that compete with bottom floats for vertical room, nested editorial quotations, multi-language syntax highlighting, booktabs data tables, and mixed raster/vector graphics.

#editorial-quote(
  [Good typography is invisible until it breaks. A single misplaced hyphen, a widowed heading orphaned at the foot of column one, or an unsubsetted 1.4 MB math font silently duplicated per page immediately betrays an amateur pipeline.],
  attribution: [Magpie Print Quality Notes, 2026],
)

```python
def knuth_plass_demerits(badness: float, penalty: float, flagged_pair: bool) -> float:
    """Compute classic squared line-break demerits with consecutive hyphen penalty."""
    base = (1.0 + badness)
    if penalty >= 0:
        d = (base + penalty) ** 2
    elif penalty > -10_000:
        d = base ** 2 - penalty ** 2
    else:
        d = base ** 2
    return d + (3000.0 if flagged_pair else 0.0)
```

// Generate substantive multi-section editorial analysis so the magazine essay naturally reaches ~12-14 pages
#let dispatches = (
  (
    num: "IV",
    title: "Microtypography and Optical Rhythm",
    lead: "R",
    deck: "Kerning pairs, ligature tables, and hyphenation tries form the quiet inner loop of every paragraph.",
    p1: [eading comfort over twelve or fifty pages depends less on dramatic display headlines than on the evenness of typographic gray across hundreds of consecutive lines. When a justified two-column measure narrows to twenty-two picas, the paragraph breaker faces an acute combinatorial puzzle: hyphenate aggressively and pepper the right edge with ladders of dashes, or stretch inter-word glue until pale rivers snake vertically down the column. Both Rust Typst and `typst.mbt` implement Knuth–Plass optimal breaking with explicit demerits for consecutive hyphens, tight-to-loose fitness transitions, and short final lines.],
    p2: [Beneath the dynamic programming solver sits the OpenType shaping engine. Every run of Latin prose passes through script itemization, bidirectional run resolution, `cmap` glyph lookup, `GSUB` standard ligatures (`fi`, `fl`, `ffi`, `ffl`), and `GPOS` pair-kerning adjustments. On a fourteen-page essay containing roughly 65,000 characters, the shaper executes tens of thousands of glyph-table lookups and binary searches over coverage tables—precisely the kind of pointer-chasing, branch-heavy workload where memory layout and reference-counting traffic show up directly in wall-clock profiles.],
    fn: [Standard OpenType `GPOS` PairPos Format 2 class-based kerning tables compress thousands of glyph pairs into compact 2D class matrices; caching parsed face tables across requests avoids repeating table validation on every warm compile.],
  ),
  (
    num: "V",
    title: "Tables, Footnotes, and Float Negotiation",
    lead: "C",
    deck: "Whenever footnotes and floating figures share a page with multi-column prose, layout becomes a fixed-point problem.",
    p1: [olumnar editorial layouts introduce subtle feedback loops that single-pass renderers routinely botch. Suppose a paragraph near the foot of column two inserts a three-line footnote. Reserving vertical room for the footnote separator and note text shrinks the available height of both columns simultaneously, which in turn pushes the citing sentence onto the following page—unless the layouter detects the migration and recalculates the break point cleanly.],
    p2: [Tables compound this pressure when spanning multiple rows or carrying mixed typographic alignments. Booktabs conventions deliberately omit vertical gridlines, relying instead on crisp horizontal rules of graduated weight (`1.1pt` top and bottom, `0.6pt` midrule), tabular alignment of numeric decimals, and generous horizontal cell padding. Measuring natural column widths before committing final cell heights requires speculative dry-run layout passes that allocate temporary frame trees and discard them immediately once widths settle.],
    fn: [In both Typst and `typst.mbt`, speculative table sizing probes each auto-sized column's intrinsic minimum and maximum width before running the final multi-region flow layout.],
  ),
  (
    num: "VI",
    title: "Images, Color Spaces, and PDF Subsetting",
    lead: "M",
    deck: "Embedding a single photograph or vector chart exercises compression, alpha masks, and PDF object graphs.",
    p1: [agazines are rarely pure text. A single feature article blends continuous-tone JPEG photography, crisp RGBA PNG charts with semi-transparent error bands, and resolution-independent SVG diagrams. In PDF export, JPEG streams can often pass through directly via `/DCTDecode` after header inspection and EXIF orientation checks, whereas RGBA PNG images must be decoded, split into separate RGB color samples and `/SMask` alpha planes, and recompressed with Flate/zlib.],
    p2: [SVG figures take an even deeper path through the engine: XML parsing, CSS style cascade (`simplecss`), tree simplification (`usvg`), Bezier path flattening or native PDF path emission (`krilla-svg` / `pdflite`), and embedded gradient shadings. When exporting the entire document to merged SVG instead of PDF, every glyph outline is converted to deduplicated `<path>` definitions inside `<defs>` and referenced via `<use>`, trading font-subsetting complexity for massive XML string assembly.],
    fn: [Because merged SVG encodes glyph curves once in `<defs>`, SVG output scales sub-linearly in glyph definitions as page count grows, while its XML element count scales linearly with positioned text runs.],
  ),
  (
    num: "VII",
    title: "Cold Isolates, Warm Memory, and Edge Economics",
    lead: "D",
    deck: "Serverless economics punish hidden bloat: every megabyte of static binary slows cold starts across global PoPs.",
    p1: [eploying a typesetting compiler onto Cloudflare's global network inverts the traditional server optimization hierarchy. On a long-lived virtual machine, a two-second startup cost disappears over a million requests. At the edge, isolates spin up dynamically near the reader and hibernate minutes later. Compressed script size determines distribution speed and compliance with the 10 MB paid Workers cap; linear memory footprint determines whether an ambitious forty-page book succeeds or terminates mid-layout with an isolate OOM.],
    p2: [Comparing Rust and MoonBit side by side on the exact same upstream Typst commit (`e58a63a`) and the exact same seventeen font binaries removes confounding variables. Any gap in compressed WASM size, cold instantiation time, steady-state linear memory, or warm p50/p95 compile duration reflects genuine engineering trade-offs between LLVM-compiled Rust with manual RAII and MoonBit's reference-counted linear WASM compiler—not version drift or missing features.],
    fn: [Cloudflare Workers Paid plan allows up to 10 MB compressed Worker scripts (separate from Static Assets), 128 MB memory per isolate, and up to 30 seconds of CPU time per HTTP request (5 minutes when configured via `limits.cpu_ms`).],
  ),
  (
    num: "VIII",
    title: "Observability and Scientific Verification",
    lead: "N",
    deck: "A benchmark number without output verification and a named bottleneck is just theater.",
    p1: [umbers are dangerously easy to misread when benchmarking compilers. A blazing 3 ms compile time might quietly signal an early parse error, a hot memoization cache bypassing layout completely, or a missing font fallback skipping complex shaping tables. Verifying that both engines emit structurally valid PDFs with matching page counts, visually rasterizing sampled pages to inspect kerning, math accents, tables, and embedded images, and tracing both local `workerd` RSS and real Cloudflare edge `logs.traces` turns raw timings into actionable architecture guidance.],
    p2: [As the measurements in our accompanying benchmark suite demonstrate, the frontier of edge typesetting is no longer hypothetical. Sub-second, publication-grade PDF generation directly inside V8 isolates—with zero headless browsers, zero container cold starts, and deterministic typography—is already practical today. The remaining question is which toolchain gives us the sharpest margin on bundle size, CPU latency, and memory headroom as documents grow from ten-page essays into fifty-page anthologies.],
    fn: [Visual inspection catches subtle divergences—such as missing CFF glyph widths, clipped drop caps, or broken SVG gradients—that byte-count checks alone cannot distinguish from benign metadata differences.],
  ),
)

#for d in dispatches [
  = #d.num. #d.title

  #dropcap(d.lead)[#d.p1]

  #d.p2#footnote(d.fn)

  #if d.num == "V" [
    #booktabs(
      caption: [Representative stage budget for a 14-page editorial feature compiled inside an edge isolate.],
      cols: (1.8fr, 0.9fr, 1.1fr),
      align: (left, right, left),
      header: ([Pipeline Phase], [Share], [Primary Bottleneck]),
      rows: (
        ([Lex + Parse + AST], [6%], [UTF-8 span indexing]),
        ([Eval + Show Rules], [14%], [Dynamic value allocation]),
        ([Shaping + Linebreak], [41%], [OpenType GPOS/GSUB + DP]),
        ([Multi-Pass Flow], [18%], [Speculative table & float sizing]),
        ([PDF Subset + Flate], [21%], [CFF charstring + zlib deflate]),
      ),
    )
  ]

  #if d.num == "VI" [
    #figure(
      image("chart.svg", width: 100%),
      caption: [Vector SVG chart embedded directly within a two-column editorial flow, exercising `usvg` simplification and native vector path emission.],
    )
  ]

  #if d.num == "VII" [
    #editorial-quote(
      [Fast local benchmarks are necessary but never sufficient: the edge network enforces strict startup CPU budgets, real isolate memory caps, and distinct V8 compilation tiers.],
      nested: [Always measure both local `workerd` RSS and live production edge traces before committing an engine to a shipping pipeline.],
      attribution: [Systems Benchmarking Principle],
    )
  ]

  #if d.num == "VIII" [
    ```js
    // Deterministic benchmark harness invariant:
    // 1. Validate HTTP 200 + matching X-Pages across engines
    // 2. Evict memo caches between runs so warm runs compile fresh
    // 3. Record X-Wasm-Mem-Before / After + workerd RSS + live traces
    export type CompileHeaders = {
      compileMs: number;
      initMs: number;
      wasmMemBefore: number;
      wasmMemAfter: number;
      pages: number;
      cold: boolean;
    };
    ```
  ]

  #v(0.2em)
  In practice, editorial teams iterate through dozens of micro-revisions before publication: tightening a deck by four words to rescue a widowed line, nudging figure width from `92%` to `88%` so a table stays pinned to its citing paragraph, or replacing a verbose caption with a concise footnote. Every millisecond shaved off the compile-and-export loop compounds directly into creative velocity. #lorem(110)

  == Field Notes from Edge Typesetting Trials

  When readers open a freshly typeset PDF exported from a long-form web essay, they rarely notice the machinery that placed every em-dash and kerning pair—they simply feel that the text reads effortlessly, like a well-printed literary journal rather than a browser print dump. Reaching that standard inside a single edge Worker request requires balancing three competing forces: typographic richness, deterministic cross-page pagination, and conservative memory residency. #lorem(115)

  #editorial-quote(
    [Every extra pass of layout buys typographic certainty—correct page totals, synchronized running headers, balanced columns—at a direct multiplier on CPU time and peak transient frames.],
    attribution: [Edge Publishing Systems Note · #d.num],
  )

  #lorem(95)
]

= IX. Comparative Economics of Print-on-Demand Pipelines

#dropcap("A")[cross real editorial archives—spanning investigative features, essay collections, technical handbooks, and illustrated field guides—the cost profile of edge PDF generation looks dramatically different from traditional headless-browser rendering clusters. A browser farm bills for idle container warmth, warm-pool orchestration, and gigabytes of pooled RAM per worker node. A WebAssembly typesetting engine bills purely for milliseconds of deterministic single-threaded CPU execution inside an isolate that scales smoothly down to zero between bursts.]

#booktabs(
  caption: [Qualitative comparison between headless Chromium PDF rendering and in-isolate WebAssembly Typst engines for longform editorial publishing.],
  cols: (1.4fr, 1.4fr, 1.5fr),
  align: (left, left, left),
  header: ([Dimension], [Headless Chromium], [WASM Typst (Rust / MoonBit)]),
  rows: (
    ([Line Breaking], [Greedy per-line], [Knuth–Plass global optimal DP]),
    ([Math & Footnotes], [Fragile CSS hacks], [First-class native layout + split]),
    ([Memory Footprint], [250–450 MB container], [20–110 MB linear WASM]),
    ([Cold Startup], [1.5–4.0 s browser launch], [15–50 ms instantiate + assets]),
    ([Determinism], [OS font & GPU drift], [Bit-identical across platforms]),
    ([Font Subsetting], [Skia / HarfBuzz full], [Per-document CFF & glyf subset]),
  ),
)

#lorem(180)

#figure(
  image("photo.jpg", width: 100%),
  caption: [Second editorial plate exercising JPEG image reuse deduplication inside PDF XObject tables (one embedded `/DCTDecode` stream referenced across multiple pages).],
)

= X. Designing Durable Print Presets for Digital Readers

#dropcap("W")[hen a reading platform commits to print-grade exports, the hardest choices are rarely visual flourishes—they are structural invariants that survive arbitrary user content. An editorial preset must degrade gracefully when an author embeds a wide five-column table, quotes a thirty-line code listing, nests three levels of commentary, or drops a panoramic photograph halfway down column two.]

#lorem(160)

#editorial-quote(
  [Durability in automated typesetting means never trusting a single golden document: stress the preset against narrow columns, multi-page footnotes, mixed media, and long anthologies before shipping it to readers.],
  nested: [Whenever a layout rule works only on one-page marketing demos, it fails the first time a real reader exports a twelve-thousand-word essay.],
  attribution: [Magpie Editorial Engineering Retrospective],
)

#lorem(160)

#v(0.8em)
#align(center, text(size: 11pt, fill: accent)[❦])

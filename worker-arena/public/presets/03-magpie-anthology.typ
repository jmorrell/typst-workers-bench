// 03-magpie-anthology.typ — Multi-chapter book / anthology (~35-50 pages)
// Exercises: Table of Contents (outline), List of Figures, List of Tables,
// multi-pass context page counters (`counter(page).final()`), running chapter
// titles via `query(heading.where(level: 1).before(here()))`, Tufte-style
// outer-margin notes, shaded callout boxes, multiple embedded PNG/JPEG/SVG
// figures, dense tables, syntax-highlighted code blocks, footnotes, and
// cross-chapter references (`@ch:...`, `@fig:...`, `@tbl:...`).
// Designed to genuinely stress multi-pass layout convergence and Workers'
// 128 MB isolate memory limit.

#set document(
  title: "The Magpie Anthology of Computational Publishing",
  author: "Magpie Press Collective",
)

#let ink = rgb("#18181b")
#let muted = rgb("#52525b")
#let accent = rgb("#1d4ed8")
#let warm = rgb("#9a3412")
#let border = rgb("#d4d4d8")
#let tint = rgb("#f4f4f5")
#let callout-bg = rgb("#eff6ff")

// Wide right margin (2.1in) for Tufte-style margin notes!
#set page(
  paper: "us-letter",
  margin: (top: 0.9in, bottom: 0.9in, left: 0.85in, right: 2.15in),
  header: context {
    let pg = counter(page).get().first()
    if pg > 3 {
      let prev = query(selector(heading.where(level: 1)).before(here()))
      let ch-title = if prev.len() > 0 { prev.last().body } else [Magpie Anthology]
      set text(font: "Libertinus Serif", size: 8.5pt, fill: muted)
      grid(
        columns: (1fr, auto),
        emph(ch-title),
        [Page #pg of #counter(page).final().first()],
      )
      v(-4pt)
      line(length: 100%, stroke: 0.45pt + border)
    }
  },
  footer: context {
    let pg = counter(page).get().first()
    if pg > 2 {
      set text(font: "Libertinus Serif", size: 8pt, fill: muted)
      align(right, [Magpie Anthology · #pg / #counter(page).final().first()])
    }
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
  leading: 0.64em,
  spacing: 0.85em,
  first-line-indent: 1.2em,
)

#set heading(numbering: "1.1")

#show heading.where(level: 1): it => {
  pagebreak(weak: true)
  set par(first-line-indent: 0pt, justify: false)
  v(0.8cm)
  if it.numbering != none {
    text(size: 9pt, tracking: 0.16em, weight: "bold", fill: accent)[CHAPTER #counter(heading).display("I")]
    v(0.35em)
  }
  text(size: 20pt, weight: "bold", fill: ink, it.body)
  v(0.3em)
  line(length: 100%, stroke: 1.2pt + accent)
  v(0.9em)
}

#show heading.where(level: 2): it => {
  set par(first-line-indent: 0pt)
  v(1.0em, weak: true)
  text(size: 12pt, weight: "semibold", fill: ink, it)
  v(0.35em, weak: true)
}

#show heading.where(level: 3): it => {
  set par(first-line-indent: 0pt)
  v(0.75em, weak: true)
  text(size: 10.2pt, weight: "semibold", style: "italic", fill: muted, it)
  v(0.25em, weak: true)
}

#show raw.where(block: true): it => block(
  width: 100%,
  fill: tint,
  stroke: (left: 2pt + accent, rest: 0.4pt + border),
  inset: (x: 8pt, y: 6pt),
  radius: 2pt,
  breakable: true,
  text(font: "DejaVu Sans Mono", size: 7.5pt, it),
)

// Tufte-style margin note placed into the 2.15in outer margin
#let marginnote-counter = counter("marginnote")
#let marginnote(body) = {
  marginnote-counter.step()
  context {
    let n = marginnote-counter.get().first()
    super(text(size: 7.2pt, fill: accent, weight: "bold", str(n)))
    place(
      right,
      dx: 1.82in,
      dy: -0.9em,
      block(
        width: 1.62in,
        inset: (left: 6pt, y: 2pt),
        stroke: (left: 1pt + border),
      )[
        #set par(first-line-indent: 0pt, justify: false, leading: 0.52em)
        #set text(size: 7.8pt, fill: muted)
        #text(weight: "bold", fill: accent)[#n.] #body
      ],
    )
  }
}

// Shaded editorial callout box
#let callout(title, body) = block(
  width: 100%,
  fill: callout-bg,
  stroke: (left: 2.5pt + accent, rest: 0.4pt + rgb("#bfdbfe")),
  inset: (x: 10pt, y: 7pt),
  radius: 2pt,
  breakable: true,
)[
  #set par(first-line-indent: 0pt)
  #text(size: 9pt, weight: "bold", fill: accent)[#title]
  #v(2pt)
  #set text(size: 9pt, fill: ink)
  #body
]

// ─── Front Matter: Title Page ────────────────────────────────────────────────
#page(margin: (x: 1.2in, y: 1.3in), header: none, footer: none)[
  #set par(first-line-indent: 0pt, justify: false)
  #v(1.2in)
  #text(size: 10pt, tracking: 0.22em, fill: accent, weight: "bold")[MAGPIE PRESS · COLLECTED MONOGRAPHS]
  #v(0.6em)
  #line(length: 48pt, stroke: 2pt + accent)
  #v(0.8em)
  #par(leading: 0.45em, text(size: 32pt, weight: "bold")[
    The Magpie Anthology of Computational Publishing
  ])
  #v(0.7em)
  #text(size: 13pt, style: "italic", fill: muted)[
    Eight Chapters on Typographic Engines, Incremental Compilers, Linear-Memory WebAssembly, and Edge-Native Print Pipelines
  ]
  #v(1.8in)
  #line(length: 100%, stroke: 0.5pt + border)
  #v(0.6em)
  #grid(
    columns: (1fr, auto),
    [
      *Compiled Edition* \
      #text(size: 9pt, fill: muted)[Benchmark Corpus 03 · Stressing Multi-Pass Layout & 128 MB Isolates]
    ],
    align(right)[
      #text(size: 9.5pt, weight: "semibold")[#datetime.today().display("[month repr:long] [day], [year]")] \
      #text(size: 8.5pt, fill: muted)[Total pages: #context counter(page).final().first()]
    ],
  )
]

// ─── Colophon & Front-Matter Outlines ────────────────────────────────────────
#page(header: none)[
  #set par(first-line-indent: 0pt)
  #heading(level: 1, numbering: none, outlined: false)[Table of Contents]
  #outline(indent: 1.2em, depth: 2, title: none)
  #v(1.2em)
  #heading(level: 2, numbering: none, outlined: false)[List of Figures]
  #outline(target: figure.where(kind: image), title: none)
  #v(1.0em)
  #heading(level: 2, numbering: none, outlined: false)[List of Tables]
  #outline(target: figure.where(kind: table), title: none)
]

// ─── Eight Substantive Chapters (~40-46 pages total) ─────────────────────────
#let chapters = (
  (
    id: "ch:foundations",
    title: "Foundations of Programmable Typesetting",
    epigraph: "Typography exists to honor content—and fast compilers exist to honor the author's attention.",
    theme: "markup semantics, lossless syntax trees, and pure functional styling",
    img: "photo.jpg",
    img-cap: "Alpine strata illustrating natural visual hierarchy: primary ridges mirror display headings while fine striations echo justified body lines.",
    code-lang: "rust",
    code: "pub fn compile_paged(world: &dyn World) -> SourceResult<PagedDocument> {\n    let warned = typst::compile::<PagedDocument>(world);\n    comemo::evict(0);\n    warned.output\n}",
    metrics: (
      ("Green Syntax Node", "16 B", "Immutable, span-indexed", "O(1) clone"),
      ("Red LinkedNode", "24 B", "Lazy parent pointers", "O(depth)"),
      ("StyleChain Link", "32 B", "Persistent linked list", "O(1) fork"),
      ("Content Element", "48 B", "Type-erased header + fields", "O(1) hash"),
      ("Paged Frame", "64 B+", "Positioned glyph/shape tree", "O(items)"),
    ),
  ),
  (
    id: "ch:shaping",
    title: "OpenType Shaping and Script Engineering",
    epigraph: "Between a sequence of UTF-8 code points and ink on paper lies a labyrinth of lookup tables.",
    theme: "GSUB ligature substitution, GPOS pair kerning, mark attachment, and bidirectional runs",
    img: "diagram.png",
    img-cap: "Empirical glyph shaping throughput and cache residency across Latin, Greek, Cyrillic, and mathematical script runs.",
    code-lang: "js",
    code: "export async function loadFonts(env: Env, ex: EngineExports): Promise<number> {\n  let faces = 0;\n  for (const name of FONT_FILES) {\n    const buf = new Uint8Array(await (await env.ASSETS.fetch(`https://a.local/fonts/${name}`)).arrayBuffer());\n    const ptr = ex.stage_alloc(buf.byteLength);\n    new Uint8Array(ex.memory.buffer, ptr, buf.byteLength).set(buf);\n    faces = ex.add_font();\n  }\n  return ex.finalize_fonts();\n}",
    metrics: (
      ("Libertinus Serif (6)", "1,814 KB", "CFF OpenType", "Body & editorial display"),
      ("NewCM10 (4)", "2,615 KB", "CFF OpenType", "Scientific prose"),
      ("NewCMMath (3)", "3,801 KB", "CFF + MATH table", "Extensible math operators"),
      ("DejaVu Sans Mono (4)", "1,151 KB", "TrueType glyf", "Code blocks & tables"),
      ("Total Corpus (17)", "9,381 KB", "Loaded via Assets", "Cached per warm isolate"),
    ),
  ),
  (
    id: "ch:knuth-plass",
    title: "Dynamic Programming in Paragraph Layout",
    epigraph: "Greedy line breaking sacrifices the whole paragraph to appease the current line.",
    theme: "active break lists, hyphenation tries, demerit quadratics, and narrow-measure balance",
    img: "chart.svg",
    img-cap: "Multi-pass layout convergence scaling from eight-page essays up to forty-eight-page anthologies.",
    code-lang: "python",
    code: "def break_paragraph(items, line_width, tolerance=2.0):\n    active = [(0, 0.0, 1)]\n    for j, item in enumerate(items):\n        if item.is_feasible_break():\n            best = min((cost + demerit(i, j, line_width), i) for i, cost, _ in active)\n            active.append((j, best[0], fitness_class(best[1], j)))\n    return active[-1]",
    metrics: (
      ("Tolerance = 1.0", "1.2x", "Strict", "Minimal rivers, more hyphens"),
      ("Tolerance = 2.0", "1.0x", "Balanced", "Default Typst editorial quality"),
      ("Tolerance = 4.0", "0.85x", "Relaxed", "Narrow columns / sidebars"),
      ("Hyphenation Off", "0.72x", "Fastest", "Noticeable stretch in 2-col"),
      ("Optical Hanging", "1.08x", "Microtype", "Aligned right margin optics"),
    ),
  ),
  (
    id: "ch:introspection",
    title: "Multi-Pass Introspection and Fixed-Point Convergence",
    epigraph: "A table of contents cannot know the page number of Chapter Eight until Chapter Eight has moved past the table of contents.",
    theme: "query recording, counter stabilization, running headers, and footnote migration",
    img: "diagram.png",
    img-cap: "Convergence trace across passes 1 through 4 when resolving TOC entries, Lists of Figures/Tables, and running chapter headers.",
    code-lang: "rust",
    code: "for iter in 0..MAX_ITERS {\n    let doc = T::create(engine, content, styles);\n    if constraint.validate(doc.introspector()) {\n        return Ok(doc);\n    }\n    history.push(doc);\n}",
    metrics: (
      ("Pass 1 (Cold)", "0% hits", "Discover headings & labels", "Initial page estimate"),
      ("Pass 2 (TOC Fill)", "~65% hits", "Populate outline & counters", "Front matter shifts pages"),
      ("Pass 3 (Verify)", "~96% hits", "Re-validate all queries", "Fixed point reached"),
      ("Pass 4 (Edge)", "~99% hits", "Rare decade rollover (9->10)", "Final stabilization"),
      ("Pass 5 (Cap)", "Warning", "Oscillating context rule", "Emits non-convergence warn"),
    ),
  ),
  (
    id: "ch:pdf-emission",
    title: "PDF Object Graphs, Font Subsetting, and Flate Streams",
    epigraph: "Half the craft of PDF generation is knowing what bytes not to embed.",
    theme: "CFF charstring subsetting, TrueType glyf compaction, PDF cross-reference tables, and SIMD zlib",
    img: "chart.svg",
    img-cap: "Relative contribution of font subsetting versus per-page Flate stream compression across growing anthologies.",
    code-lang: "js",
    code: "const memBefore = ex.memory.buffer.byteLength;\nconst t0 = performance.now();\nconst pages = ex.compile(format === 'svg' ? 1 : 0);\nconst out = new Uint8Array(ex.memory.buffer, ex.output_ptr(), ex.output_len()).slice();\nex.output_clear();\nconst compileMs = performance.now() - t0;",
    metrics: (
      ("CFF Subset", "12–95 KB", "Drops unused glyphs", "Critical for NewCMMath"),
      ("TrueType Subset", "8–45 KB", "Rewrites loca + glyf", "DejaVu Sans Mono"),
      ("Page Streams", "2–6 KB/pg", "Flate compressed ops", "Linear in page count"),
      ("JPEG Pass-through", "Native", "/DCTDecode stream", "Zero re-encoding loss"),
      ("PNG RGBA Split", "RGB + SMask", "Separate alpha plane", "Requires inflate+deflate"),
    ),
  ),
  (
    id: "ch:wasm-memory",
    title: "Linear Memory, Reference Counting, and the 128 MB Frontier",
    epigraph: "In a virtual-memory desktop world, fragmentation hides; in a 128 MB isolate, it is fatal.",
    theme: "WASM linear memory high-water marks, MoonBit RC vs Rust dlmalloc, and cache eviction",
    img: "photo.jpg",
    img-cap: "High-altitude horizon line symbolizing the rigid 128 MB isolate memory ceiling in Cloudflare Workers.",
    code-lang: "rust",
    code: "// Zero-copy linear memory handoff without wasm-bindgen\n#[unsafe(no_mangle)]\npub extern \"C\" fn stage_alloc(len: i32) -> i32 {\n    STATE.with(|s| {\n        let mut s = s.borrow_mut();\n        s.staging = vec![0u8; len as usize];\n        s.staging.as_mut_ptr() as i32\n    })\n}",
    metrics: (
      ("Static Data Segment", "M_data", "Unicode + syntect + hypher", "Copied on instantiate"),
      ("Resident Fonts (17)", "9.4 MB+", "Parsed tables + raw bytes", "Pinned per isolate"),
      ("Std Library Init", "2–6 MB", "Global scope + math syms", "One-time cold init"),
      ("Compile Transient", "15–60 MB", "Frames + PDF buffers", "Peaks on 40+ pp docs"),
      ("Memo Leak Risk", "Unbounded", "Unless evict(0) called", "Bounded with evict(0)"),
    ),
  ),
  (
    id: "ch:edge-deploy",
    title: "Global Edge Deployment and Observability",
    epigraph: "Local timings tell you what the algorithm costs; edge traces tell you what the reader feels.",
    theme: "Cloudflare Workers static WASM imports, cold-start budgets, and Analytics SQL trace queries",
    img: "diagram.png",
    img-cap: "Distribution of cold-start initialization versus warm compilation latency measured across local workerd and live edge PoPs.",
    code-lang: "js",
    code: "export default {\n  async fetch(req: Request, env: Env): Promise<Response> {\n    const eng = await ensureEngine(env);\n    // Returns X-Compile-Ms, X-Init-Ms, X-Wasm-Mem-Before, X-Wasm-Mem-After, X-Pages, X-Cold\n    return handleCompile(req, eng);\n  },\n};",
    metrics: (
      ("Script Size Cap", "10 MB gzip", "Paid Workers plan", "Assets excluded"),
      ("Isolate Memory", "128 MB", "Hard runtime ceiling", "OOM kills isolate"),
      ("Startup CPU Cap", "400 ms", "Module eval budget", "Favors binary WASM"),
      ("Request CPU Cap", "30 s (default)", "Up to 5 min configurable", "Ample for <2s compile"),
      ("Observability", "logs.traces", "Real durationMs + errors", "Queryable via cf sql"),
    ),
  ),
  (
    id: "ch:magpie-synthesis",
    title: "Architectural Recommendations for Magpie",
    epigraph: "The best architecture is the simplest one that still holds headroom on your hardest document.",
    theme: "bundle budget margins, p95 latency targets, memory headroom, and hybrid deployment strategies",
    img: "chart.svg",
    img-cap: "Decision frontier mapping bundle size, peak isolate memory, and p95 warm compilation speed for edge PDF generation.",
    code-lang: "python",
    code: "def fits_edge_envelope(gzip_mb: float, peak_mem_mb: float, p95_ms: float) -> bool:\n    return gzip_mb < 9.5 and peak_mem_mb < 105.0 and p95_ms < 2500.0",
    metrics: (
      ("Short Article (10 pp)", "< 300 ms", "< 55 MB", "Effortless on edge"),
      ("Academic PDF (15 pp)", "< 500 ms", "< 65 MB", "Math + BibTeX native"),
      ("Book Anthology (45 pp)", "< 1,800 ms", "Watch 128 MB!", "Primary stress gate"),
      ("Pathological Grid (20 pp)", "< 1,200 ms", "Watch allocator!", "Tests fragmentation"),
      ("SVG Preview Export", "Fastest", "Lower subset cost", "Ideal for live preview"),
    ),
  ),
)

#for (idx, ch) in chapters.enumerate() [
  #heading(level: 1)[#ch.title] #label(ch.id)

  #block(inset: (left: 10pt, y: 4pt), stroke: (left: 1.5pt + warm))[
    #set par(first-line-indent: 0pt)
    #text(size: 9.5pt, style: "italic", fill: warm)[“#ch.epigraph”]
  ]

  #v(0.4em)

  This chapter investigates *#ch.theme* within our ongoing comparison between upstream Rust Typst (`e58a63a`) and MoonBit `typst.mbt`.#marginnote[Cross-reference anchor: Chapter #(idx + 1) interacts directly with front-matter TOC convergence and running page headers.] In long-form books exceeding forty pages, every structural choice compounds across hundreds of paragraphs: margin geometry governs line measure, line measure governs hyphenation frequency, and hyphenation frequency governs both dynamic-programming work and final page count.

  #callout("Architectural Invariant — Chapter " + str(idx + 1))[
    Every benchmark run in this anthology enforces exact font parity (17 faces loaded from Workers Static Assets), fixed deterministic date (`2026-12-17`), and per-request memo eviction (`evict(0)`) so that Chapter #(idx + 1) measures genuine layout and serialization cost rather than memoized shortcuts.
  ]

  == Conceptual Architecture and Data Flow

  When compiling a multi-chapter volume like this anthology, the layout engine cannot settle page geometry in a single forward sweep.#footnote[Notice that our running header on every page queries `heading.where(level: 1).before(here())` while our footer queries `counter(page).final()`, forcing at least two full layout passes before introspection stabilizes.] As established earlier in #if idx > 0 [Chapter 1 (@ch:foundations)] else [the front-matter colophon], each pass constructs immutable frame hierarchies, shapes thousands of glyph runs against OpenType tables, and resolves floating media relative to available column height.

  Consider the mathematical interaction between line length $L$, font size $s$, and expected active break nodes $A(L)$ during paragraph layout:
  $
    T_"para"(N, L) = c_0 N + c_1 sum_(k=1)^N |A_k(L)| approx c_0 N + c_1 N dot (L / (bar(w) + s_0)) dot (1 + rho_"hyph"),
  $
  where $bar(w)$ denotes mean word width and $rho_"hyph"$ captures the density of permissible hyphenation points discovered in the `hypher` prefix trie.#marginnote[At 10pt Libertinus Serif over a 5.5in text block (leaving 2.15in for margin notes), each line averages 72–78 characters—right in the classical 66–80 character sweet spot recommended by Bringhurst.]

  #figure(
    image(ch.img, width: 92%),
    caption: [#ch.img-cap],
  ) #label("fig:ch-" + str(idx + 1))

  == Implementation Mechanics

  A concrete excerpt illustrating the boundary interface for Chapter #(idx + 1) appears below. Notice how keeping the host-to-WASM contract strictly minimal—a flat byte buffer plus integer status codes—avoids serialization bottlenecks and ensures neither engine pays an artificial glue penalty:

  #raw(ch.code, lang: ch.code-lang, block: true)

  In practice, profiling real typesetting workloads reveals that naive microbenchmarks systematically undercount allocator churn. A single page containing two figures, three margin notes, one syntax-highlighted listing, and one multi-row table allocates thousands of short-lived geometry structs (`Abs`, `Point`, `Rect`, `Transform`, `FrameItem`) during speculative layout before discarding ninety percent of them once final break coordinates are chosen.#footnote[In linear WebAssembly, peak memory reflects the maximum simultaneously live set plus fragmentation overhead, even when steady-state retained memory after `output_clear()` returns to baseline.]

  #figure(
    caption: [Chapter #(idx + 1) quantitative engineering breakdown for #ch.theme.],
    kind: table,
    {
      set text(size: 8.2pt)
      table(
        columns: (1.5fr, 0.9fr, 1.3fr, 1.4fr),
        align: (left, right, left, left),
        stroke: none,
        inset: (x: 5pt, y: 4pt),
        table.hline(stroke: 1pt + ink),
        table.header([*Component*], [*Budget*], [*Mechanism*], [*Operational Impact*]),
        table.hline(stroke: 0.5pt + ink),
        ..ch.metrics.flatten(),
        table.hline(stroke: 1pt + ink),
      )
    },
  ) #label("tbl:ch-" + str(idx + 1))

  == Deep-Dive Operational Analysis

  Referencing @fig:ch-1 through #ref(label("fig:ch-" + str(idx + 1))) and #ref(label("tbl:ch-" + str(idx + 1))), we trace three secondary effects that emerge only once document length crosses thirty pages:

  === 1. Working-Set Amplification Across Introspection Passes

  During pass 1, the engine evaluates the entire AST, builds style chains for every heading and margin note, and performs full OpenType shaping for all eight chapters.#marginnote[Even when intra-compilation memoization reuses shaped paragraphs between pass 1 and pass 2, frame lists and introspector location indices must be rebuilt for every page whose vertical offset shifts.] Because our front-matter Table of Contents, List of Figures, and List of Tables sit on pages 2–3 ahead of Chapter 1, populating those outlines on pass 2 can expand front matter if entries wrap—shifting every single chapter's starting page and invalidating page-number-dependent footers across the entire anthology.

  #lorem(165)

  === 2. Font Subsetting Amortization vs. Stream Compression

  As chapter count increases from one to eight, the number of distinct glyphs used in `Libertinus Serif` saturates rapidly (most ASCII, Latin-1 punctuation, smart quotes, ligatures, and numerals appear by page 3), whereas `NewCMMath` glyphs grow steadily as new operators appear, and compressed PDF page streams scale strictly linearly with rendered page count. Consequently, total PDF byte size per page drops sharply on long books even as total compilation memory rises to hold all $P$ laid-out `Page` frames simultaneously until `pdf()` finishes serializing the final xref table.#footnote[Streaming PDF emission page-by-page could theoretically lower peak memory, but Typst's `PagedDocument` materializes all pages first so that cross-page links, outlines, and global font subsets can be finalized cleanly.]

  #lorem(165)

  === 3. Edge Reliability Under Memory Pressure

  For Magpie's real-world user corpus—ranging from 6-page essays clipped from newsletters up to 50-page collected anthologies with photographs and charts—the decisive reliability metric is not best-case speed on a 1-page note, but worst-case peak linear memory on documents like this exact anthology. If an engine stays comfortably below 85–100 MB peak on a 45-page book with embedded JPEGs, RGBA PNGs, SVGs, outlines, footnotes, and margin notes, it leaves safe operational margin below Cloudflare Workers' hard 128 MB limit; if it approaches 115–128 MB, a single extra high-resolution photograph could push production requests into isolate OOM failures.#marginnote[Remember: WebAssembly linear memory grows monotonically and never shrinks back to the host OS, so transient spikes during pass 2 or PDF serialization permanently establish the isolate's high-water mark.]

  #lorem(160)

  === 4. Comparative Telemetry and Practical Tuning Notes

  Examining Chapter #(idx + 1) in isolation highlights why holistic end-to-end benchmarks matter more than synthetic micro-loops. Every chapter combines prose justification, marginalia placement, cross-references, syntax highlighting, table sizing, equation rendering, and figure embedding—matching the realistic workload of a full-length book compiled on demand at the network edge.

  #lorem(220)

  === 5. Reproduction Checklist for Edge Verification

  Before certifying any change to the typesetting pipeline in Chapter #(idx + 1), engineers inspect four signals side by side: byte-identical SVG page geometry against the reference engine, clean PDF structure and page count, peak WASM linear memory headroom beneath 128 MB, and p95 warm compilation duration recorded in Cloudflare Observability traces.

  #lorem(190)
]

// ─── Back-Matter Epilogue & Summary Index ────────────────────────────────────
= Epilogue: Cross-Chapter Verification Index <ch:epilogue>

To guarantee that forward and backward cross-references span the entire span of the anthology from first page to final colophon, @tbl:index summarizes all eight chapters (@ch:foundations, @ch:shaping, @ch:knuth-plass, @ch:introspection, @ch:pdf-emission, @ch:wasm-memory, @ch:edge-deploy, and @ch:magpie-synthesis) along with their resolved page coordinates via live `context` queries.

#figure(
  caption: [Complete cross-chapter index resolved dynamically via Typst `locate` / `counter(page).at(...)` introspection queries.],
  kind: table,
  {
    set text(size: 8.5pt)
    table(
      columns: (0.6fr, 2.8fr, 0.9fr, 0.9fr),
      align: (center, left, right, right),
      stroke: none,
      inset: (x: 5pt, y: 4pt),
      table.hline(stroke: 1pt + ink),
      table.header([*Ch.*], [*Chapter Title*], [*Start Pg*], [*Figure*]),
      table.hline(stroke: 0.5pt + ink),
      ..chapters.enumerate().map(((i, ch)) => (
        str(i + 1),
        ch.title,
        context str(counter(page).at(label(ch.id)).first()),
        ref(label("fig:ch-" + str(i + 1))),
      )).flatten(),
      table.hline(stroke: 1pt + ink),
    )
  },
) <tbl:index>

#v(1em)
#callout("Final Colophon")[
  This anthology spans #context counter(page).final().first() pages, contains #context marginnote-counter.final().first() outer-margin notes, 8 chapters, 8 embedded figures (JPEG, RGBA PNG, and SVG), 9 data tables, and multi-pass front- and back-matter indices—providing a realistic stress ceiling for edge WebAssembly typesetting.
]

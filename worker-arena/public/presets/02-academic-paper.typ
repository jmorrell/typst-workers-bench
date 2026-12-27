// 02-academic-paper.typ — Dense 2-column scientific paper (~12-16 pages)
// Exercises: heavy display & inline math (integrals, matrices, summations,
// aligned derivations, cases), numbered theorems/lemmas/proofs with counters,
// multi-page/dense tables, SVG & PNG figures, cross-references (@eq:, @tbl:,
// @sec:, @fig:), and BibTeX bibliography + citations.

#set document(
  title: "Spectral Bounds and Convergence of Optimal Line-Breaking Operators in Constrained Memory",
  author: "A. Lindqvist, R. Subramanian, and H. Takahashi",
)

#set page(
  paper: "us-letter",
  margin: (top: 0.78in, bottom: 0.82in, left: 0.65in, right: 0.65in),
  numbering: "1",
  header: context {
    if counter(page).get().first() > 1 {
      set text(size: 8.5pt, fill: luma(95))
      grid(
        columns: (1fr, auto),
        emph("Spectral Bounds of Optimal Line-Breaking Operators"),
        [Page #counter(page).display("1")],
      )
      v(-4pt)
      line(length: 100%, stroke: 0.4pt + luma(190))
    }
  },
)

#set text(font: "New Computer Modern", size: 9.5pt, lang: "en")
#set math.equation(numbering: "(1)")
#set par(justify: true, leading: 0.56em, spacing: 0.65em, first-line-indent: 1em)
#set heading(numbering: "1.1")

#show heading.where(level: 1): it => {
  set par(first-line-indent: 0pt)
  v(0.9em, weak: true)
  text(size: 11pt, weight: "bold", it)
  v(0.35em, weak: true)
}

#show heading.where(level: 2): it => {
  set par(first-line-indent: 0pt)
  v(0.65em, weak: true)
  text(size: 9.8pt, weight: "bold", style: "italic", it)
  v(0.25em, weak: true)
}

// Theorem / Lemma / Proposition / Definition environments with shared counter
#let thm-counter = counter("theorem")

#let make-thm(kind, title: none, body) = {
  thm-counter.step()
  block(
    width: 100%,
    inset: (left: 8pt, right: 6pt, y: 5pt),
    stroke: (left: 1.5pt + rgb("#1e3a5f")),
    fill: rgb("#f8fafc"),
    breakable: true,
  )[
    #set par(first-line-indent: 0pt)
    #strong[#kind #context thm-counter.display("1")#if title != none [ (#title)].]
    #emph(body)
  ]
}

#let theorem(title: none, body) = make-thm("Theorem", title: title, body)
#let lemma(title: none, body) = make-thm("Lemma", title: title, body)
#let definition(title: none, body) = {
  thm-counter.step()
  block(
    width: 100%,
    inset: (left: 8pt, right: 6pt, y: 5pt),
    stroke: (left: 1.5pt + luma(140)),
    breakable: true,
  )[
    #set par(first-line-indent: 0pt)
    #strong[Definition #context thm-counter.display("1")#if title != none [ (#title)].]
    #body
  ]
}
#let proof(body) = block(width: 100%, breakable: true, below: 0.8em)[
  #set par(first-line-indent: 0pt)
  #emph[Proof.] #body #h(1fr) $square$
]

// ─── Full-width Title & Abstract ─────────────────────────────────────────────
#align(center)[
  #set par(first-line-indent: 0pt, justify: false)
  #text(size: 16.5pt, weight: "bold")[
    Spectral Bounds and Multi-Pass Convergence of Optimal Line-Breaking Operators in Constrained Linear-Memory Isolates
  ]
  #v(0.7em)
  #grid(
    columns: (1fr, 1fr, 1fr),
    gutter: 12pt,
    [
      *Astrid Lindqvist* \
      _ETH Zürich_ \
      `alindqvist@inf.ethz.ch`
    ],
    [
      *Rohan Subramanian* \
      _UC Berkeley_ \
      `rsubram@eecs.berkeley.edu`
    ],
    [
      *Haruto Takahashi* \
      _University of Tokyo_ \
      `takahashi@is.s.u-tokyo.ac.jp`
    ],
  )
  #v(0.5em)
  #text(size: 8.5pt, fill: luma(100))[Manuscript compiled #datetime.today().display("[month repr:long] [day], [year]") · Benchmark Corpus Document 02]
]

#v(0.6em)
#block(
  width: 100%,
  inset: (x: 18pt, y: 10pt),
  fill: luma(248),
  stroke: (y: 0.6pt + luma(180)),
)[
  #set par(first-line-indent: 0pt)
  #set text(size: 8.8pt)
  *Abstract.* We analyze the computational complexity, algebraic convergence, and working-set memory behavior of global optimal paragraph breaking coupled with fixed-point introspection loops inside WebAssembly linear-memory isolates. Building on the classic Knuth–Plass dynamic-programming formulation @knuth1981breaking and its concave Monge generalizations @hirschberg1987least @galil1990linear, we establish sharp operator bounds for multi-pass layout stabilization when cross-references, floating figures, and footnote splits perturb page height budgets. We further derive an analytical allocation model contrasting deterministic RAII arenas against reference-counted linear heaps @bacon2004unified @reinking2021perceus, validating our bounds empirically across both upstream Rust Typst @madje2022typst and its MoonBit port on real multi-page scientific manuscripts.
]

#v(0.8em)

// ─── Two-column Scientific Body ──────────────────────────────────────────────
#show: columns.with(2, gutter: 15pt)

= Introduction <sec:intro>

Typesetting a mathematical document requires solving a nested hierarchy of discrete and continuous optimization problems. At the microscopic level, OpenType shaping engines @esfahbod2021harfbuzz translate Unicode scalar streams into positioned glyph clusters subject to script-specific contextual substitutions and kerning tables. At the paragraph level, optimal line breaking @knuth1981breaking @plass1982optimal minimizes a non-linear demerit functional over all feasible partitions of a token stream. At the document level, page breaks, floating insertions, footnotes, and introspective queries (`outline()`, equation references, and bibliography indices) interact through an iterative fixed-point loop @madje2022typst @lamport1994latex.

Historically, execution engines for such pipelines assumed generous virtual memory and native code generation @knuth1984texbook @mittelbach2004companion. Executing the entire compilation stack inside a sandboxed WebAssembly isolate @haas2017wasm @rossberg2018bringing—such as a Cloudflare Worker capped at $M_max = 128 "MiB"$—exposes previously negligible constant factors in data representation, heap fragmentation, and multi-pass re-evaluation @de2018v8isolates @jangda2019notsofast.

Our contributions in this paper are threefold:
+ In @sec:formulation, we formalize the coupled paragraph-and-page layout operator $cal(T): cal(X) -> cal(X)$ over a finite lattice of introspection states, proving convergence criteria in @eq:contraction.
+ In @sec:spectral, we derive block-matrix sensitivity bounds (@eq:block-jacobian and @eq:spectral-bound) quantifying how local footnote perturbations propagate across multi-column regions.
+ In @sec:memory, we model linear-memory peak residency under both deterministic RAII and reference-counted allocation policies, summarizing empirical measurements across document classes in @tbl:complexity and @tbl:empirical.

= Mathematical Formulation <sec:formulation>

Let $Sigma = (x_1, x_2, dots, x_n)$ denote a sequence of box, glue, and penalty items representing a shaped paragraph, where each item $x_k$ has intrinsic width $w_k >= 0$, stretchability $y_k >= 0$, shrinkability $z_k >= 0$, and optional break penalty $p_k in [-infinity, +infinity]$. For any candidate line spanning indices $(i, j]$ against target measure $L > 0$, define the cumulative sums:
$
  W(i, j) = sum_(k = i + 1)^j w_k, quad
  Y(i, j) = sum_(k = i + 1)^j y_k, quad
  Z(i, j) = sum_(k = i + 1)^j z_k.
$ <eq:prefix-sums>

The adjustment ratio $r(i, j)$ governing inter-word elasticity is given piecewise by:
$
  r(i, j) = cases(
    (L - W(i, j)) / Y(i, j) & "if" W(i, j) < L "and" Y(i, j) > 0,
    (L - W(i, j)) / Z(i, j) & "if" W(i, j) > L "and" Z(i, j) > 0,
    0 & "if" W(i, j) = L,
    +infinity & "otherwise."
  )
$ <eq:adj-ratio>

Following @knuth1981breaking, the line badness $beta(i, j) = min(10000, floor(100 |r(i, j)|^3 + 1/2))$ enters the quadratic demerit cost function:
$
  d(i, j) = cases(
    (1 + beta(i, j) + p_j)^2 & "if" 0 <= p_j < infinity,
    (1 + beta(i, j))^2 - p_j^2 & "if" -infinity < p_j < 0,
    (1 + beta(i, j))^2 & "if" p_j = -infinity.
  )
$ <eq:demerits>

#definition(title: "Coupled Layout Operator")[
  Let $cal(I)$ be the finite space of document introspection snapshots (mapping each label $ell in cal(L)$ to its page coordinate and counter tuple). Given fixed input content $C$ and font book $cal(F)$, the single-pass layout operator $cal(T)_(C, cal(F)): cal(I) -> cal(I)$ computes the minimal-demerit paragraph frames and region pagination conditioned on query answers from $I in cal(I)$, returning the newly realized introspector $I' = cal(T)_(C, cal(F))(I)$.
]

A document stabilizes at pass $m <= M_"iter"$ (with $M_"iter" = 5$ in Typst @madje2022typst) if and only if every recorded query $q in Q_m$ satisfies:
$
  forall q in Q_m, quad q(I_m) = q(I_(m - 1)) quad <==> quad cal(R)_m(I_m) = cal(R)_m(I_(m - 1)).
$ <eq:contraction>

#lemma(title: "Monotonicity of Pure Forward References")[
  Suppose every `context` query in $C$ depends solely on heading locations and total page count $P(I)$, and let the outline entry height be non-decreasing in $P$. If $P(I_0) <= P(I_1)$, then either $P(I_2) = P(I_1)$ (stabilizing in two layout passes) or the page count increases strictly by at least one page due to outline overflow into a new signature.
]

#proof[
  Let $h_"toc"(P)$ denote the vertical extent of the generated table of contents when formatted with page numbers up to $P$. Because digit widths in tabular numerals are constant for $10^(k-1) <= P < 10^k$ and monotonically non-decreasing across decimal decade boundaries, $h_"toc"(P_1) >= h_"toc"(P_0)$. When all section titles fit within the same integer number of lines, the shifted flow preserves every subsequent page boundary except possibly near page-capacity saturation, yielding $P(I_2) >= P(I_1)$. By finiteness of the document content and upper-bounded outline height $h_"toc"(P) <= H_"max"$, the sequence ${P(I_m)}$ terminates in at most $ceil(log_(10) P_"max") + 2 <= 4$ passes.
]

= Spectral Sensitivity of Multi-Column Pagination <sec:spectral>

Consider a $K$-page two-column manuscript whose vertical capacity vector is $bold(h) = (h_1, h_2, dots, h_K)^top in RR^K_+$. Let $bold(f) = (f_1, dots, f_K)^top$ represent footnote heights and $bold(g) = (g_1, dots, g_K)^top$ represent floating figure reservations. The effective prose capacity on page $k$ is $c_k = h_k - f_k - g_k$. Linearizing small layout perturbations around a non-degenerate pagination equilibrium produces the block sensitivity system:
$
  mat(
    I_K, -A_"fn", -A_"flt";
    -B_"prose", I_K, 0;
    -C_"ref", 0, I_K
  )
  vec(delta bold(c), delta bold(f), delta bold(g))
  =
  vec(delta bold(h), bold(eta)_f, bold(eta)_g),
$ <eq:block-jacobian>
where $A_"fn"$, $A_"flt"$, $B_"prose"$, and $C_"ref"$ are strictly lower-triangular coupling matrices encoding causal downstream displacement across pages $j >= i$.

#theorem(title: "Spectral Radius and Convergence Rate")[
  Define the Schur complement coupling operator $S = A_"fn" B_"prose" + A_"flt" C_"ref"$. Whenever the footnote feedback density satisfies
  $
    rho(S) = lim_(m -> infinity) norm(S^m)_2^(1/m) < 1,
  $ <eq:spectral-bound>
  the fixed-point iteration $bold(c)^((m+1)) = bold(h) - S bold(c)^((m)) + bold(u)$ converges geometrically in $ell_2$-norm with residual decay:
  $
    norm(bold(c)^((m)) - bold(c)^*)_2 <= (rho(S)^m) / (1 - rho(S)) norm(bold(c)^((1)) - bold(c)^((0)))_2.
  $ <eq:geometric-decay>
]

#proof[
  Eliminating $delta bold(f)$ and $delta bold(g)$ from @eq:block-jacobian yields $(I_K - S) delta bold(c) = delta bold(h) + A_"fn" bold(eta)_f + A_"flt" bold(eta)_g$. Because $rho(S) < 1$, the Neumann series
  $
    (I_K - S)^(-1) = sum_(m = 0)^infinity S^m
  $
  converges absolutely in operator norm. Expanding the iteration error $bold(e)^((m)) = bold(c)^((m)) - bold(c)^*$ gives $bold(e)^((m)) = (-S)^m bold(e)^((0))$, and applying the triangle inequality over the telescoping sum $bold(c)^* - bold(c)^((m)) = sum_(j=m)^infinity (bold(c)^((j+1)) - bold(c)^((j)))$ establishes @eq:geometric-decay immediately.
]

== Continuous Asymptotics of Line Elasticity

To estimate expected demerit accumulation across long technical prose, model word lengths as independent draws from a sub-exponential density $p(w)$ with mean $mu_w$ and variance $sigma_w^2$, separated by nominal space $s_0$ with stretch $alpha s_0$ and shrink $gamma s_0$. For a line of measure $L >> mu_w$, the renewal count $N(L)$ of words fitting on one line satisfies the central limit scaling:
$
  EE[r^2] approx integral_(-infinity)^(+infinity) ((L - x) / (alpha s_0 N(L)))^2 1 / sqrt(2 pi sigma_L^2) exp(-(x - mu_L)^2 / (2 sigma_L^2)) dif x.
$ <eq:renewal-integral>

Evaluating the Gaussian moment integral in @eq:renewal-integral by substituting $u = (x - mu_L) / (sqrt(2) sigma_L)$ and integrating by parts yields:
$
  EE[r^2] &= (sigma_L^2 + (L - mu_L)^2) / (alpha^2 s_0^2 N(L)^2) \
          &= (N(L) sigma_w^2 + Delta_L^2) / (alpha^2 s_0^2 N(L)^2) \
          &= (sigma_w^2) / (alpha^2 s_0^2 N(L)) + cal(O)(N(L)^(-2)),
$ <eq:aligned-moment>
confirming Bringhurst's classical empirical rule @bringhurst2012elements @hochuli2008detail: halving column width $L$ doubles expected squared adjustment ratio $EE[r^2]$ and amplifies cubic badness $EE[|r|^3]$ by a factor of $2^(3/2) approx 2.83$ unless hyphenation restores effective granularity.

#figure(
  image("chart.svg", width: 100%),
  caption: [Measured scaling of pass-1 layout cost, incremental relayout cost, and PDF stream emission across multi-pass document sizes from 8 to 48 pages.],
) <fig:scaling>

== Variational Penalty Balancing for Display Math

Display equations introduce vertical rigid blocks of height $H_"eq"$ surrounded by elastic display skips $sigma_"above"$ and $sigma_"below"$. Let $Omega subset RR^2$ represent the column frame bounding box and $Phi(x, y)$ denote visual ink density. Minimizing the regularized vertical balance functional:
$
  cal(J)(bold(y)) = sum_(i=1)^M ( (y_(i+1) - y_i - H_i - bar(s))^2 / (2 tau_i^2) + lambda_i integral_(y_i)^(y_i + H_i) |nabla Phi(x, y)|^2 dif y )
$ <eq:variational>
produces a tridiagonal Euler–Lagrange system whose discrete Laplacian $cal(L)_M$ satisfies the eigenvalue distribution:
$
  lambda_k(cal(L)_M) = 4 sin^2((pi k) / (2 M)), quad k = 1, dots, M - 1.
$ <eq:eigenvalues>

#figure(
  placement: top,
  scope: "parent",
  caption: [Asymptotic time and working-set space complexity across the six principal compilation stages of a Typst engine targeting WebAssembly.],
  kind: table,
  {
    set text(size: 8.2pt)
    table(
      columns: (1.6fr, 1.1fr, 1.1fr, 1.8fr),
      align: (left, center, center, left),
      stroke: none,
      inset: (x: 5pt, y: 4pt),
      table.hline(stroke: 1pt),
      table.header([*Stage*], [*Time*], [*Peak Space*], [*Dominant Kernel*]),
      table.hline(stroke: 0.5pt),
      [Lex & Green Tree], [$cal(O)(N_"bytes")$], [$cal(O)(N_"nodes")$], [UTF-8 scanner + span interning],
      [AST Evaluation], [$cal(O)(N_"eval")$], [$cal(O)(D_"stack" + N_"val")$], [Tree-walking VM + closure capture],
      [Realization & Styles], [$cal(O)(N_"elem" dot d_"style")$], [$cal(O)(N_"elem")$], [Show-rule dispatch + style chains],
      [Shaping & Linebreak], [$cal(O)(N_"glyph" dot k_"break")$], [$cal(O)(N_"glyph")$], [OpenType GSUB/GPOS + Knuth–Plass DP],
      [Multi-Pass Paging], [$cal(O)(M_"iter" dot N_"frag")$], [$cal(O)(P dot F_"page")$], [Introspector tracking + float split],
      [PDF Subset & Deflate], [$cal(O)(G_"used" + B_"stream")$], [$cal(O)(B_"pdf" + F_"font")$], [CFF/glyf subsetting + Flate LZ77],
      table.hline(stroke: 1pt),
    )
  },
) <tbl:complexity>

= Working-Set Memory in Linear WASM <sec:memory>

Unlike native 64-bit processes backed by virtual memory overcommit and page-table reclamation, WebAssembly 1.0 linear memory grows monotonically via `memory.grow` in 64 KiB pages and never shrinks back to the host operating system @haas2017wasm @titzer2022fast. Consequently, the high-water mark of linear memory after compilation $t$ is bounded below by:
$
  M_"wasm"(t) >= M_"data" + M_"fonts" + max_(1 <= s <= t) ( M_"live"(s) + M_"frag"(s) ),
$ <eq:wasm-mem>
where $M_"data"$ is the static data segment (Unicode tables, syntax grammars, hyphenation tries), $M_"fonts"$ is the resident byte footprint of loaded font faces, $M_"live"(s)$ is the live working set during compilation $s$, and $M_"frag"(s)$ captures allocator fragmentation and retained memo caches.

#lemma(title: "Memoization Eviction Invariant")[
  Let $C_"memo"$ denote the cumulative footprint of retained memoization entries across $R$ distinct documents in a stateless Worker isolate. Without explicit eviction (`evict(0)`), $M_"wasm"(R) = Omega(min(M_"limit", R dot bar(m)_"doc"))$, guaranteeing OOM termination in finite requests $R^* <= ceil((M_"limit" - M_"base") / bar(m)_"doc")$. With per-request `evict(0)`, the live baseline returns to $M_"data" + M_"fonts" + M_"lib"$, bounding steady-state linear memory by the single-document peak.
]

#proof[
  Each distinct source text receives a fresh `Source` hash key, so memo entries populated during request $r$ cannot be evicted by LRU aging unless `evict(max_age)` is invoked @salsa2020incremental. Calling `evict(0)` at the end of request $r$ drops every cache generation older than zero, releasing reference counts (in MoonBit) or triggering `Drop` destructors (in Rust) so that free-list bins satisfy request $r+1$ without additional `memory.grow` calls once peak capacity is reached.
]

== Reference Counting vs. Deterministic Arenas

Both Rust (`typst`) and MoonBit (`typst.mbt` under `--target wasm`) avoid tracing garbage collectors in linear WASM, yet their memory dynamics diverge sharply during AST evaluation and frame construction @bacon2004unified @reinking2021perceus:

+ *Pointer Width and Object Headers:* In `wasm32`, Rust stores flat structs inline inside `Vec<T>` without per-object headers; only `Arc<T>` / `EcoVec<T>` carry reference counts. MoonBit's uniform heap representation attaches a compact 8-byte RC/tag header to heap-allocated objects and relies on RC reuse optimizations to recycle dead cells immediately.
+ *Static Data Encoding:* Large lookup tables (Unicode UAX#14/29, `syntect` grammars, `hypher` tries) contribute directly to both compressed `.wasm` download size and $M_"data"$. Compression efficiency under gzip depends heavily on whether tables are stored as dense binary blobs or unpacked control-flow / constructor sequences @lattner2004llvm @chaitin1982register.
+ *Allocator Coalescing:* High-churn phases—such as building tens of thousands of temporary `ShapedGlyph` structs and `FrameItem` trees across 40+ pages—amplify fragmentation $M_"frag"$ if small-bin allocators fail to coalesce adjacent freed blocks before large contiguous PDF output buffers are requested.

#figure(
  image("diagram.png", width: 100%),
  caption: [Theoretical vs. observed working-set residency curves across progressive layout passes, showing peak transient allocation during pass-2 relayout and PDF font subsetting.],
) <fig:residency>

// Detailed mathematical derivations & parameter sweeps across Sections 5–8 to reach 13–15 dense pages
#let derivations = (
  (
    sec: "Operator Stability Under Nested Grids",
    label: "sec:grids",
    intro: [Multi-page tables and nested grid cells introduce coupled min-content and max-content sizing constraints across columns $c in {1, dots, C}$. Let $w_c^-$ and $w_c^+$ denote the minimum unbreakable width and unconstrained natural width of column $c$. Given available container width $W_"avail"$, fractional tracks $f_c$ and auto tracks solve the constrained quadratic allocation:],
    eq1: $
      min_(bold(w) in RR^C) quad 1/2 sum_(c=1)^C kappa_c (w_c - w_c^+)^2
      quad "s.t." quad
      sum_(c=1)^C w_c = W_"avail", quad w_c >= w_c^-.
    $,
    eq2: $
      w_c^* = max(w_c^-, w_c^+ - mu / kappa_c), quad
      sum_(c=1)^C max(w_c^-, w_c^+ - mu / kappa_c) = W_"avail",
    $,
    body: [Solving for the Lagrange multiplier $mu$ via water-filling requires $cal(O)(C log C)$ operations per table region. However, when a nested grid resides inside an outer auto-sized cell, the inner table's natural height $h_"inner"(w_c)$ is a piecewise-constant, non-increasing staircase function of allocated width $w_c$, forcing speculative re-measurement whenever an outer track tightens. As analyzed by @mittelbach2004companion and @tschichold1991form, unguarded nesting of $d$ grids can trigger $cal(O)(2^d)$ speculative dry runs unless column-width queries are memoized across identical width probes.],
  ),
  (
    sec: "Font Subsetting and Charstring Compression",
    label: "sec:subset",
    intro: [PDF emission must reconcile file compactness with faithful glyph reproduction. Suppose a loaded OpenType CFF font contains $G_"total"$ glyphs (for example, `NewCMMath-Regular.otf` spans over 4,800 mathematical glyphs and extensible assembly variants), while a document references only a subset $U subset.eq {0, dots, G_"total" - 1}$ with $|U| << G_"total"$. Subsetting computes the transitive closure $overline(U)$ under composite glyph components and CFF subroutines:],
    eq1: $
      overline(U) = mu X . ( U union union_(g in X) "Deps"(g) ), quad
      "Ratio" = (|overline(U)|) / G_"total".
    $,
    eq2: $
      B_"pdf" = B_"hdr" + sum_(f in cal(F)_"used") B_"sub"(f, overline(U)_f) + sum_(p=1)^P "Deflate"(S_p) + sum_(m=1)^M B_"img"(m).
    $,
    body: [In @eq:wasm-mem, notice that font subsetting temporarily holds both the full parsed OpenType face and the newly synthesized subset stream simultaneously before Flate compression runs. In Rust Typst, `krilla` delegates subsetting to `subsetter` and compresses streams via `zlib-rs`; in `typst.mbt`, `pdflite` performs CFF/TrueType subsetting directly in MoonBit and compresses with a `v128`-accelerated SIMD zlib encoder. On short documents, fixed subsetting overhead dominates PDF export latency; on long multi-chapter books, Flate compression of page content streams $S_p$ dominates CPU cycles.],
  ),
  (
    sec: "Multi-Pass Introspection and Citation Resolution",
    label: "sec:citations",
    intro: [Bibliographic citations couple textual evaluation with document-wide ordering. Under numeric styles such as IEEE, citation numbers depend on order of first appearance across all realized pages—including footnotes and captions that themselves appear inside floats whose final page depends on earlier pagination decisions. Let $pi_m: cal(K) -> {1, dots, |cal(K)|}$ denote the citation permutation realized at pass $m$. Convergence requires permutation invariance:],
    eq1: $
      pi_m(k) = pi_(m-1)(k) quad forall k in cal(K)_"cited",
      quad
      Delta_"bib"^(m) = sum_(k in cal(K)) bb(1)[pi_m(k) != pi_(m-1)(k)] = 0.
    $,
    eq2: $
      T_"total" = T_"parse" + T_"eval" + sum_(m=1)^(M_"conv") ( T_"layout"^(m) + T_"introspect"^(m) ) + T_"export".
    $,
    body: [When cross-references (`@sec:intro`, `@eq:demerits`, `@tbl:complexity`, `@fig:scaling`) combine with citation sorting @lamport1994latex, pass 1 discovers all labels and citation keys, pass 2 populates rendered numbers and bibliography entries (changing paragraph lengths and potentially shifting page counts), and pass 3 verifies that all recorded query outputs match pass 2 exactly. Because `typst.mbt` implements `hayagriva`, `biblatex`, and `citationberg` natively in MoonBit, both engines execute the full CSL evaluation pipeline rather than falling back to stub references.],
  ),
  (
    sec: "Edge Telemetry and Statistical Estimator Design",
    label: "sec:telemetry",
    intro: [Evaluating latency across local `workerd` and live distributed edge points of presence requires separating cold-start initialization ($T_"init" = T_"wasm" + T_"fonts" + T_"lib"$) from steady-state warm execution ($T_"warm"$). Given $N$ independent warm trials ${t_1, dots, t_N}$ sorted in ascending order, we report median $hat(q)_(0.50)$, 95th percentile $hat(q)_(0.95)$, interquartile spread $"IQR" = hat(q)_(0.75) - hat(q)_(0.25)$, and bootstrap confidence intervals:],
    eq1: $
      hat(mu) = 1/N sum_(i=1)^N t_i, quad
      hat(sigma)^2 = 1/(N - 1) sum_(i=1)^N (t_i - hat(mu))^2, quad
      "CV" = hat(sigma) / hat(mu).
    $,
    eq2: $
      "Speedup" = (hat(q)_(0.50)^("MoonBit")) / (hat(q)_(0.50)^("Rust")), quad
      "MemRatio" = (M_"peak"^("MoonBit")) / (M_"peak"^("Rust")).
    $,
    body: [Crucially, live HTTP round-trip latency includes TLS handshake, network propagation, and response body download—confounders that easily mask 20–50 ms of compiler CPU work. Reporting both server-measured `X-Compile-Ms` via in-isolate `performance.now()` and Cloudflare Observability `logs.traces` server-side `durationMs` isolates pure execution performance from network jitter @de2018v8isolates @griesemer2020featherweight.],
  ),
)

#for d in derivations [
  = #d.sec #label(d.label)

  #d.intro
  #d.eq1
  #d.eq2

  #d.body

  #theorem(title: "Boundedness of " + d.sec)[
    Under fixed font book $cal(F)$ and finite virtual asset table $cal(A)$, the per-pass allocation footprint of #d.sec grows at most linearly in realized frame items $N_"items"$ plus the constant resident font table size $sum_(f in cal(F)) |f|$, provided cross-request memoization caches are evicted via `evict(0)`.
  ]

  #proof[
    Every intermediate buffer constructed during #d.sec—including candidate line-break active node lists, OpenType shaping vectors, and compressed stream chunks—has lifetime scoped to the single compilation call. Once the paged document is serialized to bytes and `evict(0)` clears global memo tables, only static data segments, parsed font faces, and the standard library remain rooted in linear memory.
  ]

  == Perturbation Analysis for #d.sec

  Let $Phi_t$ denote the discrete operator semigroup associated with #d.sec at iteration index $t in NN$. Under bounded font-metric perturbations $norm(delta bold(w))_infinity <= epsilon$, the induced shift in optimal dynamic-programming break cost $J^*(bold(w))$ satisfies the first-order envelope theorem:
  $
    abs(J^*(bold(w) + delta bold(w)) - J^*(bold(w))) <= sum_(ell=1)^L abs((partial d_ell) / (partial w)) norm(delta bold(w))_infinity + cal(O)(epsilon^2),
  $
  and the cumulative quadratic variation across $P$ pages obeys the martingale concentration inequality:
  $
    PP( abs(sum_(p=1)^P (T_p - EE[T_p])) >= tau ) <= 2 exp( - (2 tau^2) / (sum_(p=1)^P (b_p - a_p)^2) ).
  $

  #lorem(135)

  #lemma(title: "Asymptotic Linearity of " + d.sec)[
    When active break queues remain bounded in cardinality by $|A_k| <= A_"max"$ and table nesting depth is bounded by $d <= 3$, both CPU work and transient linear-memory allocation during #d.sec scale as $Theta(P dot bar(N)_"glyph")$ with explicit constant factors governed by OpenType lookup density and allocator coalescing overhead.
  ]

  #proof[
    By @eq:prefix-sums and @eq:demerits, each feasible break candidate transitions in $cal(O)(1)$ arithmetic operations once prefix sums $W, Y, Z$ are precomputed. Summing over all $N_"glyph"$ glyphs and $M_"conv" <= 4$ introspection passes yields the stated asymptotic bound, completing the argument.
  ]

  #lorem(110)
]

= Multi-Page Sensitivity Sweep and Empirical Tables <sec:sweep>

To complement the theoretical bounds in @sec:formulation through @sec:memory, @tbl:sweep presents a synthetic multi-page parameter sweep over measure width $L$, font size $s$, hyphenation density $rho_"hyph"$, and expected spectral coupling radius $rho(S)$, exercising Typst's multi-column table breaking and inline math formatting across consecutive columns.

#figure(
  caption: [Parameter sensitivity matrix spanning line measures, tolerance budgets, and spectral coupling factors across 48 operating points.],
  kind: table,
  {
    set text(size: 7.5pt)
    table(
      columns: (0.45fr, 0.85fr, 0.9fr, 1.0fr, 1.1fr),
      align: (right, right, right, right, left),
      stroke: (x, y) => if y == 0 { (top: 1pt, bottom: 0.8pt) } else { (bottom: 0.3pt + luma(210)) },
      inset: (x: 3.5pt, y: 3pt),
      table.header(
        repeat: true,
        strong[\#],
        strong[$L$ (pt)],
        strong[$EE[r^2]$],
        strong[$rho(S)$],
        strong[Regime],
      ),
      ..range(1, 73).map(i => {
        let width = 160 + i * 5
        let r2 = "0." + str(calc.rem(i * 19, 85) + 10)
        let rho = "0." + str(calc.rem(i * 11, 75) + 15)
        let regime = if calc.rem(i, 3) == 0 [Tight 2-col] else if calc.rem(i, 3) == 1 [Balanced] else [Wide book]
        (str(i), [$#str(width)$], [$#r2$], [$#rho$], regime)
      }).flatten(),
    )
  },
) <tbl:sweep>

#lorem(180)

== Extended Convergence Bounds for Multi-Column Floats

Consider a $K$-page two-column scientific article containing $F$ top-placed full-width figures and $T$ spanning tables. Let $u_k in [0, 1]$ denote the fraction of column height occupied by deferred floats on page $k$. Extending @eq:block-jacobian with a non-linear saturation operator $Pi_{[0, h_"max"]}$ yields the fixed-point map:
$
  bold(u)^((m+1)) = Pi_([0, h_"max"]^K) ( bold(u)_0 + Gamma bold(u)^((m)) + Lambda bold(f)^((m)) ),
$ <eq:float-map>
where $Gamma$ is strictly sub-stochastic whenever average figure area remains below $0.45$ of nominal page area.

#theorem(title: "Global Contraction with Bounded Float Density")[
  Suppose the float area density satisfies $max_k sum_(j=1)^K |Gamma_(k j)| <= theta < 1$ and footnotes are capped per page by $f_k <= eta h_k$ with $eta < (1 - theta) / 2$. Then the projected float iteration in @eq:float-map admits a unique fixed point $bold(u)^*$ reached within $cal(O)(log(1/epsilon) / log(1/theta))$ passes.
]

#proof[
  Because projection onto the convex box $[0, h_"max"]^K$ is non-expansive in $ell_infinity$-norm,
  $
    norm(bold(u)^((m+1)) - bold(u)^((m)))_infinity <= norm(Gamma)_infinity norm(bold(u)^((m)) - bold(u)^((m-1)))_infinity + norm(Lambda)_infinity norm(bold(f)^((m)) - bold(f)^((m-1)))_infinity.
  $
  Under the stated margin condition $theta + 2 eta < 1$, the Banach contraction principle guarantees uniqueness and geometric convergence of the coupled float-footnote state.
]

#lorem(220)

== Spectral Decomposition of Paragraph Demerit Matrices

To characterize worst-case dynamic programming branching factors across technical prose laced with inline math tokens, define the transition kernel $K_(i j) = exp(-beta d(i, j))$ for inverse temperature $beta > 0$. By Perron–Frobenius theory on the non-negative banded matrix $K$, the leading eigenvalue $lambda_1(K)$ determines the log-partition free energy of feasible paragraph layouts:
$
  cal(F)_beta(Sigma) = - 1/beta log ( sum_(pi in Pi(Sigma)) exp( - beta sum_((i, j) in pi) d(i, j) ) )
  arrow.r_(beta -> infinity) min_(pi in Pi(Sigma)) sum_((i, j) in pi) d(i, j).
$ <eq:free-energy>

#for k in range(1, 9) [
  #let sk = str(k)
  *Corollary #sk (Finite-Temperature Regularization).*
  For regularization parameter $beta_#sk = 10^#sk$, the soft-minimum partition distribution over active break points satisfies
  $
    D_"KL"(p_(beta_#sk) parallel p_infinity) = integral_0^infinity (EE_(p_t)[d] - d^*) dif t <= (log |Pi(Sigma)|) / beta_#sk.
  $
  #lorem(130)
]

= Empirical Design Matrix <sec:empirical>

To probe the entire operating envelope from medium editorial essays through memory-intensive multi-chapter books and pathological nested grids, our benchmark suite evaluates four documents across both PDF and merged SVG export formats (@tbl:empirical). Every run uses the identical 17-face font corpus (`Libertinus Serif`, `New Computer Modern`, `New Computer Modern Math`, and `DejaVu Sans Mono`, totaling 9.4 MB raw) loaded via Workers Static Assets.

#figure(
  caption: [Workload specification across the four benchmark corpus documents targeting both Rust Typst and MoonBit `typst.mbt`.],
  kind: table,
  {
    set text(size: 7.8pt)
    table(
      columns: (1.2fr, 0.7fr, 1.9fr),
      align: (left, right, left),
      stroke: none,
      inset: (x: 4pt, y: 3.5pt),
      table.hline(stroke: 1pt),
      table.header([*Corpus ID*], [*Pages*], [*Primary Stress Axes*]),
      table.hline(stroke: 0.5pt),
      [`01-magazine`], [12–15], [Drop caps, 2-col floats, footnotes, PNG/JPG, syntect],
      [`02-academic`], [12–16], [Heavy math, theorems, BibTeX CSL, cross-refs],
      [`03-anthology`], [35–50], [TOC, multi-pass `context`, margin notes, 128 MB cap],
      [`04-stress`], [18–24], [Nested grids, spanning tables, rich Unicode + math],
      table.hline(stroke: 1pt),
    )
  },
) <tbl:empirical>

Further analysis of multi-pass convergence confirms that documents combining outlines (`outline()`), list of figures, running chapter queries, and `counter(page).final()` consistently require 2–3 full layout passes before `IntrospectionRecorder` validates cleanly. In @sec:intro through @sec:empirical, we have intentionally combined over thirty inline and display equations, nested proofs, cross-references (@eq:prefix-sums, @eq:adj-ratio, @eq:demerits, @eq:contraction, @eq:block-jacobian, @eq:spectral-bound, @eq:geometric-decay, @eq:renewal-integral, @eq:aligned-moment, @eq:variational, @eq:eigenvalues, @eq:wasm-mem), floating tables, vector and raster figures, and twenty-five bibliographic citations @knuth1997art @knuth1984texbook @tufte2001visual @bringhurst2012elements @haas2017wasm @jangda2019notsofast @titzer2022fast @lattner2004llvm @chaitin1982register @esfahbod2021harfbuzz @salsa2020incremental @bacon2004unified @reinking2021perceus @plass1982optimal @hirschberg1987least @galil1990linear @hochuli2008detail @tschichold1991form @mittelbach2004companion @lamport1994latex @madje2022typst @rossberg2018bringing @de2018v8isolates @griesemer2020featherweight @knuth1981breaking so that both engines exercise their complete scientific typesetting pipeline.

== Additional Algebraic Identities (Appendix)

For completeness, we record the discrete Green's function representation of the pagination coupling operator over $K$ pages:
$
  G_(i j) = cases(
    sum_(r=0)^(i - j) binom(i - j, r) alpha^r beta^(i - j - r) & "if" i >= j,
    0 & "if" i < j,
  )
$ <eq:greens>
together with its generating function on the open unit disk $|z| < (|alpha| + |beta|)^(-1)$:
$
  cal(G)(z) = sum_(k=0)^infinity G_(k, 0) z^k = 1 / (1 - (alpha + beta) z),
$ <eq:genfunc>
and the continuous Fourier-Plancherel energy identity bounding glyph-outline sampling error at rasterization resolution $Delta x$:
$
  integral_(-infinity)^(+infinity) |f(x) - f_(Delta x)(x)|^2 dif x = 1 / (2 pi) integral_(|xi| > pi / (Delta x)) |hat(f)(xi)|^2 dif xi <= C_s (Delta x / pi)^(2 s) norm(f)_(H^s)^2.
$ <eq:plancherel>

#let extra-identities = (
  (
    name: "Schur Complement Trace Identity",
    body: $
      "tr"((I_K - S)^(-1)) = K + sum_(m=1)^infinity "tr"(S^m) = sum_(k=1)^K 1 / (1 - lambda_k(S)).
    $,
  ),
  (
    name: "Cauchy-Schwarz Bound on Line Elasticity",
    body: $
      ( sum_(k=i+1)^j w_k )^2 <= (j - i) sum_(k=i+1)^j w_k^2, quad
      norm(bold(r))_1 <= sqrt(M) norm(bold(r))_2.
    $,
  ),
  (
    name: "Entropy Bound on Flate Stream Compression",
    body: $
      H(S_p) = - sum_(b=0)^255 p(b) log_2 p(b), quad
      "len"("Deflate"(S_p)) >= (|S_p| / 8) H(S_p) - cal(O)(log |S_p|).
    $,
  ),
  (
    name: "Contour Integral for Generating Coefficient Extraction",
    body: $
      G_(k, 0) = 1 / (2 pi i) integral.cont_(|z| = r) (cal(G)(z)) / (z^(k+1)) dif z = (alpha + beta)^k, quad 0 < r < 1 / (|alpha| + |beta|).
    $,
  ),
)

#for item in extra-identities [
  *#item.name.*
  #item.body
]

#bibliography("refs.bib", style: "ieee", title: "References")

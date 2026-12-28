// 04-stress-tables-math.typ — Pathological layout stress test (~20 pages)
// Exercises: deeply nested grids & multi-page spanning tables (`table.header`
// repeat, colspan, rowspan, nested grids inside cells) with footnotes, heavy
// math formulas inside cells & display equations, and rich Unicode mixed text
// (Greek, Cyrillic, Extended Latin, IPA, combining diacritics, box drawing,
// arrows, currency, technical & math symbols, smart punctuation, ligatures).

#set document(
  title: "Pathological Layout Stress Suite: Nested Grids, Spanning Tables, Math & Unicode",
  author: "Typst Workers Benchmark Harness",
)

#let slate = rgb("#1e293b")
#let subtle = rgb("#64748b")
#let stripe = rgb("#f8fafc")
#let gridline = rgb("#cbd5e1")
#let accent = rgb("#0f766e")

#set page(
  paper: "a4",
  margin: (top: 0.72in, bottom: 0.75in, left: 0.58in, right: 0.58in),
  header: context {
    set text(font: "Libertinus Serif", size: 8pt, fill: subtle)
    grid(
      columns: (1fr, auto),
      [Corpus 05 · 60-Page Stress Test (3x)],
      [Page #counter(page).display("1 / 1", both: true)],
    )
    v(-4pt)
    line(length: 100%, stroke: 0.4pt + gridline)
  },
  footer: context {
    set text(font: "DejaVu Sans Mono", size: 7pt, fill: subtle)
    align(center)[NESTED GRIDS · MULTI-PAGE TABLES · INLINE/DISPLAY MATH · MULTISCRIPT UNICODE]
  },
)

#set text(font: "Libertinus Serif", size: 8.8pt, fill: slate, lang: "en")
#set par(justify: true, leading: 0.54em, spacing: 0.6em)
#set heading(numbering: "1.1")

#show heading.where(level: 1): it => {
  v(0.9em, weak: true)
  text(size: 13pt, weight: "bold", fill: accent, it)
  v(0.25em)
  line(length: 100%, stroke: 0.8pt + accent)
  v(0.4em, weak: true)
}

#show heading.where(level: 2): it => {
  v(0.7em, weak: true)
  text(size: 10.5pt, weight: "semibold", fill: slate, it)
  v(0.25em, weak: true)
}

// Helper to interpolate integer cleanly into math mode
#let mi(n) = [#n]

// ─── Title Header ────────────────────────────────────────────────────────────
#block(width: 100%, fill: stripe, stroke: 0.8pt + gridline, inset: 10pt, radius: 3pt)[
  #set par(justify: false)
  #text(size: 15pt, weight: "bold", fill: accent)[
    Pathological Layout Stress Test: Nested Grids, Spanning Multi-Page Tables, Dense Math & Rich Unicode
  ]
  #v(4pt)
  #text(size: 8.8pt, fill: subtle)[
    Designed to expose edge-case CPU spikes, speculative table measurement blowups, footnote-vs-table pagination loops, OpenType multi-script shaping, and WASM linear-memory fragmentation.
  ]
]

= Multi-Page Spanning Table with Nested Grids & Math

The table below spans multiple pages with repeating headers (`table.header(repeat: true)`), nested `2 x 2` mini-grids inside metric cells, inline mathematical expressions, and footnotes attached directly to table rows—stressing speculative width measurement, cell splitting, and bottom footnote synchronization simultaneously.

#let row-groups = range(1, 49)

#table(
  columns: (0.45fr, 1.35fr, 1.55fr, 1.75fr, 1.25fr),
  align: (center, left, left, left, left),
  stroke: 0.4pt + gridline,
  inset: (x: 4pt, y: 3.5pt),
  fill: (_, y) => if calc.odd(y) and y > 1 { stripe } else { none },
  table.header(
    repeat: true,
    table.cell(fill: rgb("#0f766e"), text(fill: white, weight: "bold")[ID]),
    table.cell(fill: rgb("#0f766e"), text(fill: white, weight: "bold")[Operator & Domain]),
    table.cell(fill: rgb("#0f766e"), text(fill: white, weight: "bold")[Nested Metric Sub-Grid]),
    table.cell(fill: rgb("#0f766e"), text(fill: white, weight: "bold")[Closed-Form Formula]),
    table.cell(fill: rgb("#0f766e"), text(fill: white, weight: "bold")[Notes & Unicode]),
  ),
  ..row-groups.map(i => {
    let alpha = calc.rem(i * 7, 13) + 1
    let beta = calc.rem(i * 5, 11) + 2
    let gamma = calc.rem(i * 3, 9) + 1
    let has-fn = calc.rem(i, 6) == 0
    let sa = str(alpha)
    let sb = str(beta)
    let sg = str(gamma)
    let si = str(i)
    let sab = str(alpha + beta)
    (
      strong("M-" + si),
      [
        *Kernel #i* ($cal(L)_#si$) \
        #text(size: 7.6pt, fill: subtle)[Order $(p=#sa, q=#sb)$, rank $r=#sg$]
        #if has-fn [ #footnote[Row M-#i triggers footnote allocation inside a multi-page repeating-header table, forcing vertical region re-negotiation.] ]
      ],
      grid(
        columns: (1fr, 1fr),
        inset: 2pt,
        stroke: 0.3pt + rgb("#94a3b8"),
        fill: (gx, gy) => if gx == 0 and gy == 0 { rgb("#f1f5f9") } else { white },
        text(size: 7.2pt)[$mu = #sa\.#sb$],
        text(size: 7.2pt)[$sigma = 0.#sg 4$],
        text(size: 7.2pt)[$kappa = #sab$],
        text(size: 7.2pt)[$rho < 0.9#sg$],
      ),
      [
        $sum_(k=1)^#sb (x_k^#sg) / (k! + #sa) + integral_0^1 t^(#sg - 1) (1 - t)^#sa dif t$
      ],
      [
        #text(size: 7.6pt)[
          αβγδ · ДЖЗЙ · «№#i» · ±∞≈≠≤≥
        ]
      ],
    )
  }).flatten(),
)

= Deeply Nested 3-Level Recursive Grids with Span Merging

Deeply nested grids force recursive box sizing across auto and fractional tracks. Each block below nests a 3-column outer grid containing a `colspan: 3` header banner, a `rowspan: 2` matrix pane, a nested 2-column sub-grid, and a Level-3 micro-table of diagnostics.

#for g in range(1, 21) [
  #let k = g + 2
  #let sg = str(g)
  #let sg1 = str(g + 1)
  #let sg2 = str(g + 2)
  #let sk = str(k)
  #let sdet = str(g * (g + 1) * (g + 2) - g - (g + 2))
  #block(breakable: true, below: 0.7em)[
    #grid(
      columns: (1.1fr, 1.5fr, 1.4fr),
      gutter: 4pt,
      grid.cell(
        colspan: 3,
        fill: rgb("#e2e8f0"),
        inset: 4.5pt,
        stroke: 0.5pt + gridline,
        strong[Composite Grid Cluster \# #g — Coupling Tensor $bold(T)^((#sg)) in RR^(#sk times #sk)$],
      ),
      grid.cell(
        rowspan: 2,
        inset: 4pt,
        stroke: 0.5pt + gridline,
        fill: stripe,
        [
          *Block Matrix*
          $
            M_#sg = mat(
              #sg, -1, 0;
              -1, #sg1, -1;
              0, -1, #sg2
            )
          $
          #text(size: 7.5pt, fill: subtle)[$det(M_#sg) = #sdet$]
        ],
      ),
      grid.cell(
        inset: 3.5pt,
        stroke: 0.5pt + gridline,
        grid(
          columns: (1fr, 1fr),
          inset: 2.5pt,
          stroke: 0.35pt + rgb("#cbd5e1"),
          [*Pass*], [*Residual*],
          [Iter 1], [$10^(-#sg)$],
          [Iter 2], [$10^(-#sg2)$],
          [Iter 3], [$< 10^(-12)$],
        ),
      ),
      grid.cell(
        inset: 3.5pt,
        stroke: 0.5pt + gridline,
        grid(
          columns: (1fr,),
          gutter: 2pt,
          text(size: 7.5pt, weight: "semibold")[Nested Level-3 Diagnostics],
          grid(
            columns: (auto, 1fr, auto),
            inset: 2pt,
            stroke: 0.3pt + rgb("#94a3b8"),
            [A], [$lambda_1 = #sg\.5$], [OK],
            [B], [$lambda_2 = #sg1\.2$], [OK],
          ),
        ),
      ),
      grid.cell(
        colspan: 2,
        inset: 4pt,
        stroke: 0.5pt + gridline,
        text(size: 7.8pt)[
          *Convergence Summary:* For cluster \# #g, $norm(bold(r)_#sg)_2 <= (1 / (#sg + 1)) sum_(j=1)^#sk (|a_(i j)|) / (1 + j^2)$ with verified spectral gap $Delta_#sg > 0$.#if calc.rem(g, 4) == 0 [#footnote[Cluster \# #g includes an embedded footnote inside a `colspan: 2` cell of a multi-level grid.]]
        ],
      ),
    )
  ]
]

= Heavy Symbolic Mathematics Stress Matrix

This section packs dense display equations—large block matrices, nested continued fractions, multi-index summations, contour integrals, piecewise cases, and extensible delimiters—to heavily exercise OpenType `MATH` table lookups, radical/delimiter assembly, and glyph subsetting over `NewCMMath-Regular.otf` and `NewCMMath-Bold.otf`.

#for m in range(1, 37) [
  #let n = m + 3
  #let sm = str(m)
  #let sm1 = str(m + 1)
  #let sn = str(n)
  == Symbolic Identity Family #m

  Consider the parameterized operator family $cal(H)_#sm$ acting on the weighted Sobolev space $H^(#sm)(Omega, dif mu)$:
  $
    cal(H)_#sm [u](x) &= 1 / (2 pi i) integral.cont_(Gamma_#sm) (z^#sm e^(x z)) / (product_(j=1)^4 (z - lambda_(#sm, j))) dif z
    + sum_(k=0)^infinity sum_(j=0)^k binom(k, j) ((-1)^j x^(k + #sm)) / ((k + #sm)! (j + 1)^2) \
    &= cases(
      display(1 / (1 + display(#sm / (2 + display(#sm1 / (3 + x^2)))))) & "if" |x| < 1,
      display(sqrt(1 + (x^2) / (#sn^2)) dot mat(a_(#sm 1), b_(#sm 1), c_(#sm 1); a_(#sm 2), b_(#sm 2), c_(#sm 2); a_(#sm 3), b_(#sm 3), c_(#sm 3)) vec(x, x^2, x^3)) & "if" |x| >= 1.
    )
  $

  Expanding the adjoint commutator $[cal(H)_#sm, cal(D)_x]$ yields the coupled norm estimate
  $
    norm([cal(H)_#sm, cal(D)_x] u)_(L^2(Omega)) <= C_#sm ( integral_Omega |nabla^2 u(xi)|^2 (1 + |xi|^2)^#sm dif xi )^(1/2)
    + sup_(t in [0, 1]) abs( lim_(N -> infinity) 1/N sum_(r=1)^N sin((2 pi r t) / #sn) cos((pi r x) / (#sm + 1)) ).
  $
]

= Multi-Script Unicode, Combining Diacritics, IPA, and Box-Drawing Stress

To stress UAX\#14 line breaking, UAX\#29 grapheme clustering, OpenType `GSUB`/`GPOS` mark positioning, kerning, and fallback font selection across our 17 bundled fonts without missing-glyph tofu, the following dense matrix mixes Extended Latin (diacritics, ligatures, Vietnamese/Polish/Czech/Icelandic), Polytonic & Modern Greek, Cyrillic, International Phonetic Alphabet (IPA), mathematical Unicode symbols, currency, typographic punctuation, and monospace box-drawing charts.

#let unicode-samples = (
  ("Extended Latin & Ligatures", "ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖØÙÚÛÜÝÞß · āăąćĉċčďđēĕėęěĝğġģĥħĩīĭįıĳĵķĺļľŀłńņňŋōŏőœŕŗřśŝşšţťŧũūŭůűųŵŷźżž · efficient offline waffles & fluffy fjord ligatures (fi fl ffi ffl)"),
  ("Combining Marks & Diacritics", "e\u{0301} a\u{0300} o\u{0308} n\u{0303} u\u{0302} c\u{0327} s\u{030c} z\u{0307} A\u{030a} O\u{0304}\u{0301} · Résumé, naïve, façade, Zürich, Łódź, Štěpán, Þórhallur, São Paulo, Reykjavík, Crème brûlée"),
  ("Greek (Modern & Mathematical)", "ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ · αβγδεζηθικλμνξοπρςστυφχψω · ΆΈΉΊΌΎΏ · άέήίόύώ · Η τυπογραφία είναι η τέχνη της οπτικής αρμονίας και της μαθηματικής ακρίβειας."),
  ("Cyrillic (Russian, Serbian, Ukrainian)", "АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ · абвгдеёжзийклмнопрстуфхцчшщъыьэюя · Її Єє Ґґ Ђђ Љљ Њњ · Алгоритм разбиения абзацев Кнута—Пласса минимизирует штраф за растяжение пробелов."),
  ("IPA & Phonetic Transcription", "[ˈtaɪp.sɛt.ɪŋ] · [kɒm.pjuːˈteɪ.ʃə.nəl] · [ˈlɪn.i.ər ˈmɛm.ə.ri] · ɑɒɓɔɕɖɗɘəɚɛɜɝɞɟɠɡɢɣɤɥɦɧɨɩɪɫɬɭɮɯɰɱɲɳɴɵɶɷɸɹɺɻɼɽɾɿʀʁʂʃʄʅʆʇʈʉʊʋʌʍʎʏʐʑʒʓ"),
  ("Typographic Punctuation & Currency", "“Smart double quotes” & ‘single quotes’ · «guillemets» · „German quotes“ · em—dash, en–dash, figure‒dash, ellipsis… · § ¶ † ‡ • ‰ ‱ № © ® ™ · $ € £ ¥ ¢ ₩ ₽ ₹ ₿"),
  ("Set Theory, Logic & Arrows", "∀ ∃ ∄ ∅ ∆ ∇ ∈ ∉ ∋ ∏ ∑ − ∓ ∔ √ ∛ ∜ ∝ ∞ ∧ ∨ ∩ ∪ ∫ ∬ ∭ ∮ ∴ ∵ ∼ ≅ ≈ ≠ ≡ ≤ ≥ ≪ ≫ ⊂ ⊃ ⊄ ⊆ ⊇ ⊕ ⊗ ⊥ ⊢ ⊨ · ← ↑ → ↓ ↔ ↕ ↖ ↗ ↘ ↙ ⇐ ⇑ ⇒ ⇓ ⇔ ↦ ⟶ ⟹ ⟺"),
)

#for rep in range(1, 6) [
  == Multi-Script Shaping Pass #rep

  #table(
    columns: (1.5fr, 3.8fr),
    stroke: 0.4pt + gridline,
    inset: (x: 5pt, y: 4pt),
    fill: (_, y) => if calc.odd(y) { stripe } else { none },
    table.header(
      repeat: true,
      strong[Script / Unicode Category],
      strong[Dense Shaping & Line-Breaking Specimen (Pass #rep)],
    ),
    ..unicode-samples.map(((cat, sample)) => (
      strong(cat),
      sample,
    )).flatten(),
  )

  #block(
    width: 100%,
    fill: rgb("#0f172a"),
    inset: 7pt,
    radius: 2pt,
  )[
    #set text(font: "DejaVu Sans Mono", size: 7.4pt, fill: rgb("#e2e8f0"))
    #set par(justify: false, leading: 0.45em)
    ```
    ┌────────────────────────────────────────────────────────────────────────────┐
    │ BOX-DRAWING & MONOSPACE ALIGNMENT STRESS                                   │
    ├──────────────────────┬──────────────┬──────────────┬───────────────────────┤
    │ Engine / Target      │ Gzipped WASM │ Peak Memory  │ Unicode + Math Check  │
    ├──────────────────────┼──────────────┼──────────────┼───────────────────────┤
    │ Rust Typst (e58a63a) │ ████████░░   │ █████░░░░░   │ ✓ αβγ · ДЖЗ · ∑∫∮∞   │
    │ MoonBit typst.mbt    │ ██████░░░░   │ ███████░░░   │ ✓ αβγ · ДЖЗ · ∑∫∮∞   │
    └──────────────────────┴──────────────┴──────────────┴───────────────────────┘
    ```
  ]
]

= Final Spanning Summary Matrix (90-Row Table)

To push repeating-header table pagination and row splitting one notch further, this closing 90-row data table mixes inline math, monospace identifiers, and footnotes across multiple pages.

#table(
  columns: (0.5fr, 1.3fr, 1.2fr, 1.2fr, 1.6fr),
  align: (right, left, right, right, left),
  stroke: (x, y) => if y == 0 { (bottom: 1pt + slate, top: 1pt + slate) } else { (bottom: 0.3pt + gridline) },
  inset: (x: 4pt, y: 3.2pt),
  fill: (_, y) => if y > 0 and calc.even(y) { stripe } else { none },
  table.header(
    repeat: true,
    strong[\#],
    strong[Trial Vector],
    strong[$hat(q)_(0.50)$],
    strong[$hat(q)_(0.95)$],
    strong[Error Bound],
  ),
  ..range(1, 91).map(r => {
    let sr = str(r)
    let smed = str(calc.rem(r * 17, 90) + 10) + "." + str(calc.rem(r * 3, 10))
    let sp95 = str(calc.rem(r * 23, 120) + 25) + "." + str(calc.rem(r * 7, 10))
    let sr10 = str(r * 10)
    (
      sr,
      raw("vec_" + sr + "_wasm"),
      [$#smed "ms"$],
      [$#sp95 "ms"$],
      [$epsilon_#sr <= (1 + #sr / 100) / sqrt(#sr10)$ #if calc.rem(r, 15) == 0 [#footnote[Checkpoint row #r verifies footnote release across spanning tables.]]],
    )
  }).flatten(),
)


#pagebreak()
= Multi-Page Spanning Table with Nested Grids & Math

The table below spans multiple pages with repeating headers (`table.header(repeat: true)`), nested `2 x 2` mini-grids inside metric cells, inline mathematical expressions, and footnotes attached directly to table rows—stressing speculative width measurement, cell splitting, and bottom footnote synchronization simultaneously.

#let row-groups = range(1, 49)

#table(
  columns: (0.45fr, 1.35fr, 1.55fr, 1.75fr, 1.25fr),
  align: (center, left, left, left, left),
  stroke: 0.4pt + gridline,
  inset: (x: 4pt, y: 3.5pt),
  fill: (_, y) => if calc.odd(y) and y > 1 { stripe } else { none },
  table.header(
    repeat: true,
    table.cell(fill: rgb("#0f766e"), text(fill: white, weight: "bold")[ID]),
    table.cell(fill: rgb("#0f766e"), text(fill: white, weight: "bold")[Operator & Domain]),
    table.cell(fill: rgb("#0f766e"), text(fill: white, weight: "bold")[Nested Metric Sub-Grid]),
    table.cell(fill: rgb("#0f766e"), text(fill: white, weight: "bold")[Closed-Form Formula]),
    table.cell(fill: rgb("#0f766e"), text(fill: white, weight: "bold")[Notes & Unicode]),
  ),
  ..row-groups.map(i => {
    let alpha = calc.rem(i * 7, 13) + 1
    let beta = calc.rem(i * 5, 11) + 2
    let gamma = calc.rem(i * 3, 9) + 1
    let has-fn = calc.rem(i, 6) == 0
    let sa = str(alpha)
    let sb = str(beta)
    let sg = str(gamma)
    let si = str(i)
    let sab = str(alpha + beta)
    (
      strong("M-" + si),
      [
        *Kernel #i* ($cal(L)_#si$) \
        #text(size: 7.6pt, fill: subtle)[Order $(p=#sa, q=#sb)$, rank $r=#sg$]
        #if has-fn [ #footnote[Row M-#i triggers footnote allocation inside a multi-page repeating-header table, forcing vertical region re-negotiation.] ]
      ],
      grid(
        columns: (1fr, 1fr),
        inset: 2pt,
        stroke: 0.3pt + rgb("#94a3b8"),
        fill: (gx, gy) => if gx == 0 and gy == 0 { rgb("#f1f5f9") } else { white },
        text(size: 7.2pt)[$mu = #sa\.#sb$],
        text(size: 7.2pt)[$sigma = 0.#sg 4$],
        text(size: 7.2pt)[$kappa = #sab$],
        text(size: 7.2pt)[$rho < 0.9#sg$],
      ),
      [
        $sum_(k=1)^#sb (x_k^#sg) / (k! + #sa) + integral_0^1 t^(#sg - 1) (1 - t)^#sa dif t$
      ],
      [
        #text(size: 7.6pt)[
          αβγδ · ДЖЗЙ · «№#i» · ±∞≈≠≤≥
        ]
      ],
    )
  }).flatten(),
)

= Deeply Nested 3-Level Recursive Grids with Span Merging

Deeply nested grids force recursive box sizing across auto and fractional tracks. Each block below nests a 3-column outer grid containing a `colspan: 3` header banner, a `rowspan: 2` matrix pane, a nested 2-column sub-grid, and a Level-3 micro-table of diagnostics.

#for g in range(1, 21) [
  #let k = g + 2
  #let sg = str(g)
  #let sg1 = str(g + 1)
  #let sg2 = str(g + 2)
  #let sk = str(k)
  #let sdet = str(g * (g + 1) * (g + 2) - g - (g + 2))
  #block(breakable: true, below: 0.7em)[
    #grid(
      columns: (1.1fr, 1.5fr, 1.4fr),
      gutter: 4pt,
      grid.cell(
        colspan: 3,
        fill: rgb("#e2e8f0"),
        inset: 4.5pt,
        stroke: 0.5pt + gridline,
        strong[Composite Grid Cluster \# #g — Coupling Tensor $bold(T)^((#sg)) in RR^(#sk times #sk)$],
      ),
      grid.cell(
        rowspan: 2,
        inset: 4pt,
        stroke: 0.5pt + gridline,
        fill: stripe,
        [
          *Block Matrix*
          $
            M_#sg = mat(
              #sg, -1, 0;
              -1, #sg1, -1;
              0, -1, #sg2
            )
          $
          #text(size: 7.5pt, fill: subtle)[$det(M_#sg) = #sdet$]
        ],
      ),
      grid.cell(
        inset: 3.5pt,
        stroke: 0.5pt + gridline,
        grid(
          columns: (1fr, 1fr),
          inset: 2.5pt,
          stroke: 0.35pt + rgb("#cbd5e1"),
          [*Pass*], [*Residual*],
          [Iter 1], [$10^(-#sg)$],
          [Iter 2], [$10^(-#sg2)$],
          [Iter 3], [$< 10^(-12)$],
        ),
      ),
      grid.cell(
        inset: 3.5pt,
        stroke: 0.5pt + gridline,
        grid(
          columns: (1fr,),
          gutter: 2pt,
          text(size: 7.5pt, weight: "semibold")[Nested Level-3 Diagnostics],
          grid(
            columns: (auto, 1fr, auto),
            inset: 2pt,
            stroke: 0.3pt + rgb("#94a3b8"),
            [A], [$lambda_1 = #sg\.5$], [OK],
            [B], [$lambda_2 = #sg1\.2$], [OK],
          ),
        ),
      ),
      grid.cell(
        colspan: 2,
        inset: 4pt,
        stroke: 0.5pt + gridline,
        text(size: 7.8pt)[
          *Convergence Summary:* For cluster \# #g, $norm(bold(r)_#sg)_2 <= (1 / (#sg + 1)) sum_(j=1)^#sk (|a_(i j)|) / (1 + j^2)$ with verified spectral gap $Delta_#sg > 0$.#if calc.rem(g, 4) == 0 [#footnote[Cluster \# #g includes an embedded footnote inside a `colspan: 2` cell of a multi-level grid.]]
        ],
      ),
    )
  ]
]

= Heavy Symbolic Mathematics Stress Matrix

This section packs dense display equations—large block matrices, nested continued fractions, multi-index summations, contour integrals, piecewise cases, and extensible delimiters—to heavily exercise OpenType `MATH` table lookups, radical/delimiter assembly, and glyph subsetting over `NewCMMath-Regular.otf` and `NewCMMath-Bold.otf`.

#for m in range(1, 37) [
  #let n = m + 3
  #let sm = str(m)
  #let sm1 = str(m + 1)
  #let sn = str(n)
  == Symbolic Identity Family #m

  Consider the parameterized operator family $cal(H)_#sm$ acting on the weighted Sobolev space $H^(#sm)(Omega, dif mu)$:
  $
    cal(H)_#sm [u](x) &= 1 / (2 pi i) integral.cont_(Gamma_#sm) (z^#sm e^(x z)) / (product_(j=1)^4 (z - lambda_(#sm, j))) dif z
    + sum_(k=0)^infinity sum_(j=0)^k binom(k, j) ((-1)^j x^(k + #sm)) / ((k + #sm)! (j + 1)^2) \
    &= cases(
      display(1 / (1 + display(#sm / (2 + display(#sm1 / (3 + x^2)))))) & "if" |x| < 1,
      display(sqrt(1 + (x^2) / (#sn^2)) dot mat(a_(#sm 1), b_(#sm 1), c_(#sm 1); a_(#sm 2), b_(#sm 2), c_(#sm 2); a_(#sm 3), b_(#sm 3), c_(#sm 3)) vec(x, x^2, x^3)) & "if" |x| >= 1.
    )
  $

  Expanding the adjoint commutator $[cal(H)_#sm, cal(D)_x]$ yields the coupled norm estimate
  $
    norm([cal(H)_#sm, cal(D)_x] u)_(L^2(Omega)) <= C_#sm ( integral_Omega |nabla^2 u(xi)|^2 (1 + |xi|^2)^#sm dif xi )^(1/2)
    + sup_(t in [0, 1]) abs( lim_(N -> infinity) 1/N sum_(r=1)^N sin((2 pi r t) / #sn) cos((pi r x) / (#sm + 1)) ).
  $
]

= Multi-Script Unicode, Combining Diacritics, IPA, and Box-Drawing Stress

To stress UAX\#14 line breaking, UAX\#29 grapheme clustering, OpenType `GSUB`/`GPOS` mark positioning, kerning, and fallback font selection across our 17 bundled fonts without missing-glyph tofu, the following dense matrix mixes Extended Latin (diacritics, ligatures, Vietnamese/Polish/Czech/Icelandic), Polytonic & Modern Greek, Cyrillic, International Phonetic Alphabet (IPA), mathematical Unicode symbols, currency, typographic punctuation, and monospace box-drawing charts.

#let unicode-samples = (
  ("Extended Latin & Ligatures", "ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖØÙÚÛÜÝÞß · āăąćĉċčďđēĕėęěĝğġģĥħĩīĭįıĳĵķĺļľŀłńņňŋōŏőœŕŗřśŝşšţťŧũūŭůűųŵŷźżž · efficient offline waffles & fluffy fjord ligatures (fi fl ffi ffl)"),
  ("Combining Marks & Diacritics", "e\u{0301} a\u{0300} o\u{0308} n\u{0303} u\u{0302} c\u{0327} s\u{030c} z\u{0307} A\u{030a} O\u{0304}\u{0301} · Résumé, naïve, façade, Zürich, Łódź, Štěpán, Þórhallur, São Paulo, Reykjavík, Crème brûlée"),
  ("Greek (Modern & Mathematical)", "ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ · αβγδεζηθικλμνξοπρςστυφχψω · ΆΈΉΊΌΎΏ · άέήίόύώ · Η τυπογραφία είναι η τέχνη της οπτικής αρμονίας και της μαθηματικής ακρίβειας."),
  ("Cyrillic (Russian, Serbian, Ukrainian)", "АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ · абвгдеёжзийклмнопрстуфхцчшщъыьэюя · Її Єє Ґґ Ђђ Љљ Њњ · Алгоритм разбиения абзацев Кнута—Пласса минимизирует штраф за растяжение пробелов."),
  ("IPA & Phonetic Transcription", "[ˈtaɪp.sɛt.ɪŋ] · [kɒm.pjuːˈteɪ.ʃə.nəl] · [ˈlɪn.i.ər ˈmɛm.ə.ri] · ɑɒɓɔɕɖɗɘəɚɛɜɝɞɟɠɡɢɣɤɥɦɧɨɩɪɫɬɭɮɯɰɱɲɳɴɵɶɷɸɹɺɻɼɽɾɿʀʁʂʃʄʅʆʇʈʉʊʋʌʍʎʏʐʑʒʓ"),
  ("Typographic Punctuation & Currency", "“Smart double quotes” & ‘single quotes’ · «guillemets» · „German quotes“ · em—dash, en–dash, figure‒dash, ellipsis… · § ¶ † ‡ • ‰ ‱ № © ® ™ · $ € £ ¥ ¢ ₩ ₽ ₹ ₿"),
  ("Set Theory, Logic & Arrows", "∀ ∃ ∄ ∅ ∆ ∇ ∈ ∉ ∋ ∏ ∑ − ∓ ∔ √ ∛ ∜ ∝ ∞ ∧ ∨ ∩ ∪ ∫ ∬ ∭ ∮ ∴ ∵ ∼ ≅ ≈ ≠ ≡ ≤ ≥ ≪ ≫ ⊂ ⊃ ⊄ ⊆ ⊇ ⊕ ⊗ ⊥ ⊢ ⊨ · ← ↑ → ↓ ↔ ↕ ↖ ↗ ↘ ↙ ⇐ ⇑ ⇒ ⇓ ⇔ ↦ ⟶ ⟹ ⟺"),
)

#for rep in range(1, 6) [
  == Multi-Script Shaping Pass #rep

  #table(
    columns: (1.5fr, 3.8fr),
    stroke: 0.4pt + gridline,
    inset: (x: 5pt, y: 4pt),
    fill: (_, y) => if calc.odd(y) { stripe } else { none },
    table.header(
      repeat: true,
      strong[Script / Unicode Category],
      strong[Dense Shaping & Line-Breaking Specimen (Pass #rep)],
    ),
    ..unicode-samples.map(((cat, sample)) => (
      strong(cat),
      sample,
    )).flatten(),
  )

  #block(
    width: 100%,
    fill: rgb("#0f172a"),
    inset: 7pt,
    radius: 2pt,
  )[
    #set text(font: "DejaVu Sans Mono", size: 7.4pt, fill: rgb("#e2e8f0"))
    #set par(justify: false, leading: 0.45em)
    ```
    ┌────────────────────────────────────────────────────────────────────────────┐
    │ BOX-DRAWING & MONOSPACE ALIGNMENT STRESS                                   │
    ├──────────────────────┬──────────────┬──────────────┬───────────────────────┤
    │ Engine / Target      │ Gzipped WASM │ Peak Memory  │ Unicode + Math Check  │
    ├──────────────────────┼──────────────┼──────────────┼───────────────────────┤
    │ Rust Typst (e58a63a) │ ████████░░   │ █████░░░░░   │ ✓ αβγ · ДЖЗ · ∑∫∮∞   │
    │ MoonBit typst.mbt    │ ██████░░░░   │ ███████░░░   │ ✓ αβγ · ДЖЗ · ∑∫∮∞   │
    └──────────────────────┴──────────────┴──────────────┴───────────────────────┘
    ```
  ]
]

= Final Spanning Summary Matrix (90-Row Table)

To push repeating-header table pagination and row splitting one notch further, this closing 90-row data table mixes inline math, monospace identifiers, and footnotes across multiple pages.

#table(
  columns: (0.5fr, 1.3fr, 1.2fr, 1.2fr, 1.6fr),
  align: (right, left, right, right, left),
  stroke: (x, y) => if y == 0 { (bottom: 1pt + slate, top: 1pt + slate) } else { (bottom: 0.3pt + gridline) },
  inset: (x: 4pt, y: 3.2pt),
  fill: (_, y) => if y > 0 and calc.even(y) { stripe } else { none },
  table.header(
    repeat: true,
    strong[\#],
    strong[Trial Vector],
    strong[$hat(q)_(0.50)$],
    strong[$hat(q)_(0.95)$],
    strong[Error Bound],
  ),
  ..range(1, 91).map(r => {
    let sr = str(r)
    let smed = str(calc.rem(r * 17, 90) + 10) + "." + str(calc.rem(r * 3, 10))
    let sp95 = str(calc.rem(r * 23, 120) + 25) + "." + str(calc.rem(r * 7, 10))
    let sr10 = str(r * 10)
    (
      sr,
      raw("vec_" + sr + "_wasm"),
      [$#smed "ms"$],
      [$#sp95 "ms"$],
      [$epsilon_#sr <= (1 + #sr / 100) / sqrt(#sr10)$ #if calc.rem(r, 15) == 0 [#footnote[Checkpoint row #r verifies footnote release across spanning tables.]]],
    )
  }).flatten(),
)


#pagebreak()
= Multi-Page Spanning Table with Nested Grids & Math

The table below spans multiple pages with repeating headers (`table.header(repeat: true)`), nested `2 x 2` mini-grids inside metric cells, inline mathematical expressions, and footnotes attached directly to table rows—stressing speculative width measurement, cell splitting, and bottom footnote synchronization simultaneously.

#let row-groups = range(1, 49)

#table(
  columns: (0.45fr, 1.35fr, 1.55fr, 1.75fr, 1.25fr),
  align: (center, left, left, left, left),
  stroke: 0.4pt + gridline,
  inset: (x: 4pt, y: 3.5pt),
  fill: (_, y) => if calc.odd(y) and y > 1 { stripe } else { none },
  table.header(
    repeat: true,
    table.cell(fill: rgb("#0f766e"), text(fill: white, weight: "bold")[ID]),
    table.cell(fill: rgb("#0f766e"), text(fill: white, weight: "bold")[Operator & Domain]),
    table.cell(fill: rgb("#0f766e"), text(fill: white, weight: "bold")[Nested Metric Sub-Grid]),
    table.cell(fill: rgb("#0f766e"), text(fill: white, weight: "bold")[Closed-Form Formula]),
    table.cell(fill: rgb("#0f766e"), text(fill: white, weight: "bold")[Notes & Unicode]),
  ),
  ..row-groups.map(i => {
    let alpha = calc.rem(i * 7, 13) + 1
    let beta = calc.rem(i * 5, 11) + 2
    let gamma = calc.rem(i * 3, 9) + 1
    let has-fn = calc.rem(i, 6) == 0
    let sa = str(alpha)
    let sb = str(beta)
    let sg = str(gamma)
    let si = str(i)
    let sab = str(alpha + beta)
    (
      strong("M-" + si),
      [
        *Kernel #i* ($cal(L)_#si$) \
        #text(size: 7.6pt, fill: subtle)[Order $(p=#sa, q=#sb)$, rank $r=#sg$]
        #if has-fn [ #footnote[Row M-#i triggers footnote allocation inside a multi-page repeating-header table, forcing vertical region re-negotiation.] ]
      ],
      grid(
        columns: (1fr, 1fr),
        inset: 2pt,
        stroke: 0.3pt + rgb("#94a3b8"),
        fill: (gx, gy) => if gx == 0 and gy == 0 { rgb("#f1f5f9") } else { white },
        text(size: 7.2pt)[$mu = #sa\.#sb$],
        text(size: 7.2pt)[$sigma = 0.#sg 4$],
        text(size: 7.2pt)[$kappa = #sab$],
        text(size: 7.2pt)[$rho < 0.9#sg$],
      ),
      [
        $sum_(k=1)^#sb (x_k^#sg) / (k! + #sa) + integral_0^1 t^(#sg - 1) (1 - t)^#sa dif t$
      ],
      [
        #text(size: 7.6pt)[
          αβγδ · ДЖЗЙ · «№#i» · ±∞≈≠≤≥
        ]
      ],
    )
  }).flatten(),
)

= Deeply Nested 3-Level Recursive Grids with Span Merging

Deeply nested grids force recursive box sizing across auto and fractional tracks. Each block below nests a 3-column outer grid containing a `colspan: 3` header banner, a `rowspan: 2` matrix pane, a nested 2-column sub-grid, and a Level-3 micro-table of diagnostics.

#for g in range(1, 21) [
  #let k = g + 2
  #let sg = str(g)
  #let sg1 = str(g + 1)
  #let sg2 = str(g + 2)
  #let sk = str(k)
  #let sdet = str(g * (g + 1) * (g + 2) - g - (g + 2))
  #block(breakable: true, below: 0.7em)[
    #grid(
      columns: (1.1fr, 1.5fr, 1.4fr),
      gutter: 4pt,
      grid.cell(
        colspan: 3,
        fill: rgb("#e2e8f0"),
        inset: 4.5pt,
        stroke: 0.5pt + gridline,
        strong[Composite Grid Cluster \# #g — Coupling Tensor $bold(T)^((#sg)) in RR^(#sk times #sk)$],
      ),
      grid.cell(
        rowspan: 2,
        inset: 4pt,
        stroke: 0.5pt + gridline,
        fill: stripe,
        [
          *Block Matrix*
          $
            M_#sg = mat(
              #sg, -1, 0;
              -1, #sg1, -1;
              0, -1, #sg2
            )
          $
          #text(size: 7.5pt, fill: subtle)[$det(M_#sg) = #sdet$]
        ],
      ),
      grid.cell(
        inset: 3.5pt,
        stroke: 0.5pt + gridline,
        grid(
          columns: (1fr, 1fr),
          inset: 2.5pt,
          stroke: 0.35pt + rgb("#cbd5e1"),
          [*Pass*], [*Residual*],
          [Iter 1], [$10^(-#sg)$],
          [Iter 2], [$10^(-#sg2)$],
          [Iter 3], [$< 10^(-12)$],
        ),
      ),
      grid.cell(
        inset: 3.5pt,
        stroke: 0.5pt + gridline,
        grid(
          columns: (1fr,),
          gutter: 2pt,
          text(size: 7.5pt, weight: "semibold")[Nested Level-3 Diagnostics],
          grid(
            columns: (auto, 1fr, auto),
            inset: 2pt,
            stroke: 0.3pt + rgb("#94a3b8"),
            [A], [$lambda_1 = #sg\.5$], [OK],
            [B], [$lambda_2 = #sg1\.2$], [OK],
          ),
        ),
      ),
      grid.cell(
        colspan: 2,
        inset: 4pt,
        stroke: 0.5pt + gridline,
        text(size: 7.8pt)[
          *Convergence Summary:* For cluster \# #g, $norm(bold(r)_#sg)_2 <= (1 / (#sg + 1)) sum_(j=1)^#sk (|a_(i j)|) / (1 + j^2)$ with verified spectral gap $Delta_#sg > 0$.#if calc.rem(g, 4) == 0 [#footnote[Cluster \# #g includes an embedded footnote inside a `colspan: 2` cell of a multi-level grid.]]
        ],
      ),
    )
  ]
]

= Heavy Symbolic Mathematics Stress Matrix

This section packs dense display equations—large block matrices, nested continued fractions, multi-index summations, contour integrals, piecewise cases, and extensible delimiters—to heavily exercise OpenType `MATH` table lookups, radical/delimiter assembly, and glyph subsetting over `NewCMMath-Regular.otf` and `NewCMMath-Bold.otf`.

#for m in range(1, 37) [
  #let n = m + 3
  #let sm = str(m)
  #let sm1 = str(m + 1)
  #let sn = str(n)
  == Symbolic Identity Family #m

  Consider the parameterized operator family $cal(H)_#sm$ acting on the weighted Sobolev space $H^(#sm)(Omega, dif mu)$:
  $
    cal(H)_#sm [u](x) &= 1 / (2 pi i) integral.cont_(Gamma_#sm) (z^#sm e^(x z)) / (product_(j=1)^4 (z - lambda_(#sm, j))) dif z
    + sum_(k=0)^infinity sum_(j=0)^k binom(k, j) ((-1)^j x^(k + #sm)) / ((k + #sm)! (j + 1)^2) \
    &= cases(
      display(1 / (1 + display(#sm / (2 + display(#sm1 / (3 + x^2)))))) & "if" |x| < 1,
      display(sqrt(1 + (x^2) / (#sn^2)) dot mat(a_(#sm 1), b_(#sm 1), c_(#sm 1); a_(#sm 2), b_(#sm 2), c_(#sm 2); a_(#sm 3), b_(#sm 3), c_(#sm 3)) vec(x, x^2, x^3)) & "if" |x| >= 1.
    )
  $

  Expanding the adjoint commutator $[cal(H)_#sm, cal(D)_x]$ yields the coupled norm estimate
  $
    norm([cal(H)_#sm, cal(D)_x] u)_(L^2(Omega)) <= C_#sm ( integral_Omega |nabla^2 u(xi)|^2 (1 + |xi|^2)^#sm dif xi )^(1/2)
    + sup_(t in [0, 1]) abs( lim_(N -> infinity) 1/N sum_(r=1)^N sin((2 pi r t) / #sn) cos((pi r x) / (#sm + 1)) ).
  $
]

= Multi-Script Unicode, Combining Diacritics, IPA, and Box-Drawing Stress

To stress UAX\#14 line breaking, UAX\#29 grapheme clustering, OpenType `GSUB`/`GPOS` mark positioning, kerning, and fallback font selection across our 17 bundled fonts without missing-glyph tofu, the following dense matrix mixes Extended Latin (diacritics, ligatures, Vietnamese/Polish/Czech/Icelandic), Polytonic & Modern Greek, Cyrillic, International Phonetic Alphabet (IPA), mathematical Unicode symbols, currency, typographic punctuation, and monospace box-drawing charts.

#let unicode-samples = (
  ("Extended Latin & Ligatures", "ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖØÙÚÛÜÝÞß · āăąćĉċčďđēĕėęěĝğġģĥħĩīĭįıĳĵķĺļľŀłńņňŋōŏőœŕŗřśŝşšţťŧũūŭůűųŵŷźżž · efficient offline waffles & fluffy fjord ligatures (fi fl ffi ffl)"),
  ("Combining Marks & Diacritics", "e\u{0301} a\u{0300} o\u{0308} n\u{0303} u\u{0302} c\u{0327} s\u{030c} z\u{0307} A\u{030a} O\u{0304}\u{0301} · Résumé, naïve, façade, Zürich, Łódź, Štěpán, Þórhallur, São Paulo, Reykjavík, Crème brûlée"),
  ("Greek (Modern & Mathematical)", "ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ · αβγδεζηθικλμνξοπρςστυφχψω · ΆΈΉΊΌΎΏ · άέήίόύώ · Η τυπογραφία είναι η τέχνη της οπτικής αρμονίας και της μαθηματικής ακρίβειας."),
  ("Cyrillic (Russian, Serbian, Ukrainian)", "АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ · абвгдеёжзийклмнопрстуфхцчшщъыьэюя · Її Єє Ґґ Ђђ Љљ Њњ · Алгоритм разбиения абзацев Кнута—Пласса минимизирует штраф за растяжение пробелов."),
  ("IPA & Phonetic Transcription", "[ˈtaɪp.sɛt.ɪŋ] · [kɒm.pjuːˈteɪ.ʃə.nəl] · [ˈlɪn.i.ər ˈmɛm.ə.ri] · ɑɒɓɔɕɖɗɘəɚɛɜɝɞɟɠɡɢɣɤɥɦɧɨɩɪɫɬɭɮɯɰɱɲɳɴɵɶɷɸɹɺɻɼɽɾɿʀʁʂʃʄʅʆʇʈʉʊʋʌʍʎʏʐʑʒʓ"),
  ("Typographic Punctuation & Currency", "“Smart double quotes” & ‘single quotes’ · «guillemets» · „German quotes“ · em—dash, en–dash, figure‒dash, ellipsis… · § ¶ † ‡ • ‰ ‱ № © ® ™ · $ € £ ¥ ¢ ₩ ₽ ₹ ₿"),
  ("Set Theory, Logic & Arrows", "∀ ∃ ∄ ∅ ∆ ∇ ∈ ∉ ∋ ∏ ∑ − ∓ ∔ √ ∛ ∜ ∝ ∞ ∧ ∨ ∩ ∪ ∫ ∬ ∭ ∮ ∴ ∵ ∼ ≅ ≈ ≠ ≡ ≤ ≥ ≪ ≫ ⊂ ⊃ ⊄ ⊆ ⊇ ⊕ ⊗ ⊥ ⊢ ⊨ · ← ↑ → ↓ ↔ ↕ ↖ ↗ ↘ ↙ ⇐ ⇑ ⇒ ⇓ ⇔ ↦ ⟶ ⟹ ⟺"),
)

#for rep in range(1, 6) [
  == Multi-Script Shaping Pass #rep

  #table(
    columns: (1.5fr, 3.8fr),
    stroke: 0.4pt + gridline,
    inset: (x: 5pt, y: 4pt),
    fill: (_, y) => if calc.odd(y) { stripe } else { none },
    table.header(
      repeat: true,
      strong[Script / Unicode Category],
      strong[Dense Shaping & Line-Breaking Specimen (Pass #rep)],
    ),
    ..unicode-samples.map(((cat, sample)) => (
      strong(cat),
      sample,
    )).flatten(),
  )

  #block(
    width: 100%,
    fill: rgb("#0f172a"),
    inset: 7pt,
    radius: 2pt,
  )[
    #set text(font: "DejaVu Sans Mono", size: 7.4pt, fill: rgb("#e2e8f0"))
    #set par(justify: false, leading: 0.45em)
    ```
    ┌────────────────────────────────────────────────────────────────────────────┐
    │ BOX-DRAWING & MONOSPACE ALIGNMENT STRESS                                   │
    ├──────────────────────┬──────────────┬──────────────┬───────────────────────┤
    │ Engine / Target      │ Gzipped WASM │ Peak Memory  │ Unicode + Math Check  │
    ├──────────────────────┼──────────────┼──────────────┼───────────────────────┤
    │ Rust Typst (e58a63a) │ ████████░░   │ █████░░░░░   │ ✓ αβγ · ДЖЗ · ∑∫∮∞   │
    │ MoonBit typst.mbt    │ ██████░░░░   │ ███████░░░   │ ✓ αβγ · ДЖЗ · ∑∫∮∞   │
    └──────────────────────┴──────────────┴──────────────┴───────────────────────┘
    ```
  ]
]

= Final Spanning Summary Matrix (90-Row Table)

To push repeating-header table pagination and row splitting one notch further, this closing 90-row data table mixes inline math, monospace identifiers, and footnotes across multiple pages.

#table(
  columns: (0.5fr, 1.3fr, 1.2fr, 1.2fr, 1.6fr),
  align: (right, left, right, right, left),
  stroke: (x, y) => if y == 0 { (bottom: 1pt + slate, top: 1pt + slate) } else { (bottom: 0.3pt + gridline) },
  inset: (x: 4pt, y: 3.2pt),
  fill: (_, y) => if y > 0 and calc.even(y) { stripe } else { none },
  table.header(
    repeat: true,
    strong[\#],
    strong[Trial Vector],
    strong[$hat(q)_(0.50)$],
    strong[$hat(q)_(0.95)$],
    strong[Error Bound],
  ),
  ..range(1, 91).map(r => {
    let sr = str(r)
    let smed = str(calc.rem(r * 17, 90) + 10) + "." + str(calc.rem(r * 3, 10))
    let sp95 = str(calc.rem(r * 23, 120) + 25) + "." + str(calc.rem(r * 7, 10))
    let sr10 = str(r * 10)
    (
      sr,
      raw("vec_" + sr + "_wasm"),
      [$#smed "ms"$],
      [$#sp95 "ms"$],
      [$epsilon_#sr <= (1 + #sr / 100) / sqrt(#sr10)$ #if calc.rem(r, 15) == 0 [#footnote[Checkpoint row #r verifies footnote release across spanning tables.]]],
    )
  }).flatten(),
)

priv struct EngineState {
  mut output : Bytes
  fonts : Array[@library.Font]
  mut book : @library.FontBook?
  mut library : @library.Library?
  assets : Map[String, Bytes]
  mut main : @syntax.Source?
  mut doc : @layout.PagedDocument?
  mut pending_evict_max_age : Int?
}

let state : EngineState = {
  output: b"",
  fonts: [],
  book: None,
  library: None,
  assets: Map([]),
  main: None,
  doc: None,
  pending_evict_max_age: None,
}

priv struct BenchWorld {
  library : @library.Library
  book : @library.FontBook
  fonts : Array[@library.Font]
  main : @syntax.Source
  assets : Map[String, Bytes]
}

impl @library.World for BenchWorld with fn library(self) {
  self.library
}

impl @library.World for BenchWorld with fn book(self) {
  self.book
}

impl @library.World for BenchWorld with fn main(self) {
  self.main.id()
}

impl @library.World for BenchWorld with fn source(self, id) {
  if id == self.main.id() {
    return self.main
  }
  let path = id.vpath().get_without_slash()
  guard self.assets.get(path) is Some(bytes) else {
    raise @library.FileError::NotFound(path)
  }
  let text = @utf8.decode(bytes[:]) catch {
    _ => raise @library.FileError::InvalidUtf8
  }
  @syntax.Source::new(id, text)
}

impl @library.World for BenchWorld with fn file(self, id) {
  if id == self.main.id() {
    return @utf8.encode(self.main.text())
  }
  let path = id.vpath().get_without_slash()
  guard self.assets.get(path) is Some(bytes) else {
    raise @library.FileError::NotFound(path)
  }
  bytes
}

impl @library.World for BenchWorld with fn font(self, index) {
  self.fonts.get(index)
}

impl @library.World for BenchWorld with fn today(_self, _offset) {
  @library.Datetime::from_ymd(2026, 12, 17)
}

fn add_font_bytes(bytes : Bytes) -> Int {
  for font in @library.Font::iter(bytes) {
    state.fonts.push(font)
  }
  state.fonts.length()
}

fn finalize_fonts_impl() -> Int {
  state.book = Some(@library.FontBook::from_fonts(state.fonts))
  if state.library is None {
    let lib = @typst.library([@library.pdf_format(), @library.svg_format()])
    state.library = Some(lib)
  }
  state.fonts.length()
}

fn clear_assets_impl() -> Int {
  state.assets.clear()
  state.output = b""
  0
}

fn add_asset_bytes(name : String, content : Bytes) -> Int {
  let clean = if name.has_prefix("/") {
    name[1:].to_owned()
  } else {
    name
  }
  state.assets[clean] = content
  state.assets.length()
}

fn compile_doc_impl(src_text : String, evict_max_age : Int) -> Int {
  state.output = b""
  state.doc = None
  state.pending_evict_max_age = None
  guard state.library is Some(library) && state.book is Some(book) else {
    state.output = @utf8.encode("fonts not initialized; call finalize_fonts first")
    return -2
  }
  let main_source = if evict_max_age > 0 {
    match state.main {
      Some(prev) => {
        // Keep `state.main` pointing at the last valid `Source` until `compile`
        // succeeds, so unclosed mid-typing syntax errors cannot renumber spans
        // and invalidate cached AST/layout identity.
        let (updated, _) = prev.replace(src_text)
        updated
      }
      None => {
        let vpath = @syntax.VirtualPath::new("main.typ") catch {
          e => {
            state.output = @utf8.encode("invalid vpath: \{e}")
            return -2
          }
        }
        let main_id = @syntax.RootedPath::new(Project, vpath).intern()
        @syntax.Source::new(main_id, src_text)
      }
    }
  } else {
    state.main = None
    let vpath = @syntax.VirtualPath::new("main.typ") catch {
      e => {
        state.output = @utf8.encode("invalid vpath: \{e}")
        return -2
      }
    }
    let main_id = @syntax.RootedPath::new(Project, vpath).intern()
    @syntax.Source::new(main_id, src_text)
  }
  let world : BenchWorld = {
    library,
    book,
    fonts: state.fonts,
    main: main_source,
    assets: state.assets,
  }
  let warned : @library.Warned[
    Result[@layout.PagedDocument, Array[@library.SourceDiagnostic]],
  ] = @typst.compile(world)
  match warned.output {
    Err(errs) => {
      let buf = StringBuilder()
      for err in errs {
        buf.write_string(err.message)
        buf.write_char('\n')
      }
      state.output = @utf8.encode(buf.to_string())
      state.pending_evict_max_age = None
      if evict_max_age <= 0 {
        state.main = None
        @library.evict(0)
      }
      // When `evict_max_age > 0` (stateful DO session), skip `evict` and keep
      // `state.main` at the last valid `Source` so mid-typing syntax errors do
      // not age out warm entries (e.g. `age = 1 -> 2` under `evict(1)`).
      -3
    }
    Ok(doc) => {
      let page_count = doc.pages().length()
      if evict_max_age > 0 {
        state.main = Some(main_source)
        state.pending_evict_max_age = Some(evict_max_age)
      } else {
        // Stateless compile: evict compile-time memo stores immediately before
        // SVG/PDF export so peak live heap does not stack layout_store on top
        // of rendered SVG/PDF buffers.
        state.main = None
        @library.evict(0)
        state.pending_evict_max_age = Some(0)
      }
      state.doc = Some(doc)
      page_count
    }
  }
}

fn render_svg_page_impl(page_index : Int) -> Int {
  state.output = b""
  guard state.doc is Some(doc) else {
    state.output = @utf8.encode("no compiled document held; call compile_doc first")
    return -2
  }
  let pages = doc.pages()
  if page_index < 0 || page_index >= pages.length() {
    state.output = @utf8.encode(
      "page index \{page_index} out of range (0..\{pages.length()})",
    )
    return -6
  }
  let opts = @svg.SvgOptions::default().resolve(
    @svg.SvgFormatOptions::get(doc.options()),
  )
  state.output = @svg.svg_bytes(pages[page_index], opts)
  state.output.length()
}

fn render_svg_merged_impl() -> Int {
  state.output = b""
  guard state.doc is Some(doc) else {
    state.output = @utf8.encode("no compiled document held; call compile_doc first")
    return -2
  }
  state.output = @svg.svg_merged_bytes(
    doc,
    @svg.SvgOptions::default(),
    @library.Abs::pt(12.0),
  )
  state.output.length()
}

fn render_pdf_impl() -> Int {
  state.output = b""
  guard state.doc is Some(doc) else {
    state.output = @utf8.encode("no compiled document held; call compile_doc first")
    return -2
  }
  let pdf_res = @pdf.pdf(doc, @pdf.PdfOptions::default())
  match pdf_res.output {
    Ok(pdf_bytes) => {
      state.output = pdf_bytes
      state.output.length()
    }
    Err(errs) => {
      let buf = StringBuilder()
      for err in errs {
        buf.write_string(err.message)
        buf.write_char('\n')
      }
      state.output = @utf8.encode(buf.to_string())
      -4
    }
  }
}

fn drop_doc_impl() -> Int {
  state.doc = None
  state.output = b""
  let pending = state.pending_evict_max_age
  state.pending_evict_max_age = None
  match pending {
    None => ()
    Some(max_age) =>
      if max_age <= 0 {
        state.main = None
        @library.evict(0)
      } else {
        @library.evict(max_age)
      }
  }
  0
}

fn reset_session_impl() -> Int {
  state.doc = None
  state.main = None
  state.output = b""
  state.assets.clear()
  state.pending_evict_max_age = None
  @library.evict(0)
  0
}

fn compile_source_impl(src_text : String, format : Int) -> Int {
  let page_count = compile_doc_impl(src_text, 0)
  if page_count < 0 {
    return page_count
  }
  let result = if format == 0 {
    let rc = render_pdf_impl()
    if rc < 0 { rc } else { page_count }
  } else if format == 1 {
    let rc = render_svg_merged_impl()
    if rc < 0 { rc } else { page_count }
  } else {
    state.output = @utf8.encode("unsupported format: \{format}")
    -5
  }
  // Evict memoization caches after every stateless compile so warm runs compile fresh
  // and stateless multi-tenant Workers do not accumulate memory across requests.
  state.doc = None
  state.main = None
  state.pending_evict_max_age = None
  @library.evict(0)
  result
}

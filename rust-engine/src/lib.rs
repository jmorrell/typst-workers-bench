use std::cell::RefCell;
use std::collections::HashMap;

use typst::diag::{FileError, FileResult};
use typst::foundations::{Bytes, Datetime, Duration};
use typst::layout::Abs;
use typst::syntax::{FileId, RootedPath, Source, VirtualPath, VirtualRoot};
use typst::text::{Font, FontBook};
use typst::utils::LazyHash;
use typst::Library;
use typst::LibraryExt;
use typst::World;
use typst_layout::PagedDocument;
use typst_library::model::Document;
use typst_pdf::PdfOptions;
use typst_svg::{SvgFormat, SvgOptions};

struct EngineState {
    staging: Vec<u8>,
    output: Vec<u8>,
    fonts: Vec<Font>,
    book: Option<LazyHash<FontBook>>,
    library: Option<LazyHash<Library>>,
    assets: HashMap<String, Bytes>,
    main: Option<Source>,
    doc: Option<PagedDocument>,
    pending_evict_max_age: Option<i32>,
}

impl EngineState {
    fn new() -> Self {
        Self {
            staging: Vec::new(),
            output: Vec::new(),
            fonts: Vec::new(),
            book: None,
            library: None,
            assets: HashMap::new(),
            main: None,
            doc: None,
            pending_evict_max_age: None,
        }
    }
}

thread_local! {
    static STATE: RefCell<EngineState> = RefCell::new(EngineState::new());
}

struct BenchWorld<'a> {
    library: &'a LazyHash<Library>,
    book: &'a LazyHash<FontBook>,
    fonts: &'a [Font],
    main: Source,
    assets: &'a HashMap<String, Bytes>,
}

// Single-threaded WASM isolate; BenchWorld lives strictly within a single compile call.
unsafe impl Sync for BenchWorld<'_> {}
unsafe impl Send for BenchWorld<'_> {}

impl World for BenchWorld<'_> {
    fn library(&self) -> &LazyHash<Library> {
        self.library
    }

    fn book(&self) -> &LazyHash<FontBook> {
        self.book
    }

    fn main(&self) -> FileId {
        self.main.id()
    }

    fn source(&self, id: FileId) -> FileResult<Source> {
        if id == self.main.id() {
            return Ok(self.main.clone());
        }
        let path = id.vpath().get_without_slash();
        let bytes = self
            .assets
            .get(path)
            .ok_or_else(|| FileError::NotFound(path.into()))?;
        let text = std::str::from_utf8(bytes.as_slice()).map_err(|_| FileError::InvalidUtf8)?;
        Ok(Source::new(id, text.to_owned()))
    }

    fn file(&self, id: FileId) -> FileResult<Bytes> {
        if id == self.main.id() {
            return Ok(Bytes::from_string(self.main.text().to_owned()));
        }
        let path = id.vpath().get_without_slash();
        self.assets
            .get(path)
            .cloned()
            .ok_or_else(|| FileError::NotFound(path.into()))
    }

    fn font(&self, index: usize) -> Option<Font> {
        self.fonts.get(index).cloned()
    }

    fn today(&self, _offset: Option<Duration>) -> Option<Datetime> {
        Datetime::from_ymd(2026, 12, 17)
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn stage_alloc(len: i32) -> i32 {
    if len < 0 {
        return 0;
    }
    STATE.with(|s| {
        let mut s = s.borrow_mut();
        s.staging = vec![0u8; len as usize];
        s.staging.as_mut_ptr() as i32
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn add_font() -> i32 {
    STATE.with(|s| {
        let mut s = s.borrow_mut();
        let data = std::mem::take(&mut s.staging);
        let bytes = Bytes::new(data);
        for font in Font::iter(bytes) {
            s.fonts.push(font);
        }
        s.fonts.len() as i32
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn finalize_fonts() -> i32 {
    STATE.with(|s| {
        let mut s = s.borrow_mut();
        let book = FontBook::from_fonts(&s.fonts);
        s.book = Some(LazyHash::new(book));
        if s.library.is_none() {
            let lib = Library::new([typst_pdf::FORMAT, typst_svg::FORMAT]);
            s.library = Some(LazyHash::new(lib));
        }
        s.fonts.len() as i32
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn clear_assets() -> i32 {
    STATE.with(|s| {
        let mut s = s.borrow_mut();
        s.assets.clear();
        s.output = Vec::new();
        0
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn add_asset(name_len: i32) -> i32 {
    STATE.with(|s| {
        let mut s = s.borrow_mut();
        let data = std::mem::take(&mut s.staging);
        let n = name_len.max(0) as usize;
        if n > data.len() {
            return -1;
        }
        let name = match std::str::from_utf8(&data[..n]) {
            Ok(v) => v.trim_start_matches('/').to_owned(),
            Err(_) => return -2,
        };
        let content = Bytes::new(data[n..].to_vec());
        s.assets.insert(name, content);
        s.assets.len() as i32
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn compile_doc(evict_max_age: i32) -> i32 {
    let mut evict_zero_on_err = false;
    let result = STATE.with(|s| {
        let mut s = s.borrow_mut();
        let src_bytes = std::mem::take(&mut s.staging);
        s.output = Vec::new();
        s.doc = None;
        s.pending_evict_max_age = None;

        let src_text = match String::from_utf8(src_bytes) {
            Ok(t) => t,
            Err(e) => {
                s.output = format!("invalid UTF-8 source: {e}").into_bytes();
                if evict_max_age <= 0 {
                    s.main = None;
                    evict_zero_on_err = true;
                }
                return -1;
            }
        };

        if s.library.is_none() || s.book.is_none() {
            s.output = b"fonts not initialized; call finalize_fonts first".to_vec();
            return -2;
        }

        let main_source = if evict_max_age > 0 {
            if let Some(prev) = s.main.as_ref() {
                // Keep `s.main` pointing at the last valid `Source` until `compile`
                // succeeds, so unclosed mid-typing syntax errors cannot renumber spans
                // and invalidate `comemo` AST/layout identity.
                let mut updated = prev.clone();
                updated.replace(&src_text);
                updated
            } else {
                let vpath = VirtualPath::new("main.typ").expect("valid main.typ vpath");
                let main_id = FileId::new(RootedPath::new(VirtualRoot::Project, vpath));
                Source::new(main_id, src_text)
            }
        } else {
            s.main = None;
            let vpath = VirtualPath::new("main.typ").expect("valid main.typ vpath");
            let main_id = FileId::new(RootedPath::new(VirtualRoot::Project, vpath));
            Source::new(main_id, src_text)
        };

        let (Some(library), Some(book)) = (s.library.as_ref(), s.book.as_ref()) else {
            unreachable!();
        };

        let world = BenchWorld {
            library,
            book,
            fonts: &s.fonts,
            main: main_source.clone(),
            assets: &s.assets,
        };

        let warned = typst::compile::<PagedDocument>(&world);
        drop(world);
        match warned.output {
            Ok(doc) => {
                let page_count = doc.pages().len() as i32;
                if evict_max_age > 0 {
                    s.main = Some(main_source);
                }
                s.doc = Some(doc);
                s.pending_evict_max_age = Some(evict_max_age);
                page_count
            }
            Err(errs) => {
                let mut msg = String::new();
                for err in errs {
                    msg.push_str(&err.message);
                    msg.push('\n');
                }
                s.output = msg.into_bytes();
                if evict_max_age <= 0 {
                    s.main = None;
                    evict_zero_on_err = true;
                }
                // When `evict_max_age > 0` (stateful DO session), skip `comemo::evict`
                // and keep `s.main` at the last valid `Source` so mid-typing syntax
                // errors do not age out warm entries (e.g. `age = 1 -> 2` under `evict(1)`).
                -3
            }
        }
    });

    if evict_zero_on_err {
        comemo::evict(0);
    }
    result
}

#[unsafe(no_mangle)]
pub extern "C" fn render_svg_page(page_index: i32) -> i32 {
    STATE.with(|s| {
        let mut s = s.borrow_mut();
        s.output = Vec::new();
        let Some(doc) = s.doc.as_ref() else {
            s.output = b"no compiled document held; call compile_doc first".to_vec();
            return -2;
        };
        let pages = doc.pages();
        if page_index < 0 || (page_index as usize) >= pages.len() {
            s.output = format!("page index {page_index} out of range (0..{})", pages.len())
                .into_bytes();
            return -6;
        }
        let opts = SvgOptions::default().resolve(doc.options().get::<SvgFormat>());
        let svg_str = typst_svg::svg(&pages[page_index as usize], &opts);
        let bytes = svg_str.into_bytes();
        let len = bytes.len() as i32;
        s.output = bytes;
        len
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn render_svg_merged() -> i32 {
    STATE.with(|s| {
        let mut s = s.borrow_mut();
        s.output = Vec::new();
        let Some(doc) = s.doc.as_ref() else {
            s.output = b"no compiled document held; call compile_doc first".to_vec();
            return -2;
        };
        let svg_str = typst_svg::svg_merged(doc, &SvgOptions::default(), Abs::pt(12.0));
        let bytes = svg_str.into_bytes();
        let len = bytes.len() as i32;
        s.output = bytes;
        len
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn render_pdf() -> i32 {
    STATE.with(|s| {
        let mut s = s.borrow_mut();
        s.output = Vec::new();
        let Some(doc) = s.doc.as_ref() else {
            s.output = b"no compiled document held; call compile_doc first".to_vec();
            return -2;
        };
        let pdf_res = typst_pdf::pdf(doc, &PdfOptions::default());
        match pdf_res.output {
            Ok(pdf_bytes) => {
                let len = pdf_bytes.len() as i32;
                s.output = pdf_bytes;
                len
            }
            Err(errs) => {
                let mut msg = String::new();
                for err in errs {
                    msg.push_str(&err.message);
                    msg.push('\n');
                }
                s.output = msg.into_bytes();
                -4
            }
        }
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn drop_doc() -> i32 {
    let pending = STATE.with(|s| {
        let mut s = s.borrow_mut();
        s.doc = None;
        s.output = Vec::new();
        let age = s.pending_evict_max_age.take();
        if matches!(age, Some(a) if a <= 0) {
            s.main = None;
        }
        age
    });
    if let Some(max_age) = pending {
        comemo::evict(max_age.max(0) as usize);
    }
    0
}

#[unsafe(no_mangle)]
pub extern "C" fn reset_session() -> i32 {
    STATE.with(|s| {
        let mut s = s.borrow_mut();
        s.doc = None;
        s.main = None;
        s.output = Vec::new();
        s.assets.clear();
        s.pending_evict_max_age = None;
    });
    comemo::evict(0);
    0
}

#[unsafe(no_mangle)]
pub extern "C" fn compile(format: i32) -> i32 {
    let page_count = compile_doc(0);
    if page_count < 0 {
        return page_count;
    }
    let result = match format {
        0 => {
            let rc = render_pdf();
            if rc < 0 { rc } else { page_count }
        }
        1 => {
            let rc = render_svg_merged();
            if rc < 0 { rc } else { page_count }
        }
        _ => {
            STATE.with(|s| {
                s.borrow_mut().output = format!("unsupported format: {format}").into_bytes();
            });
            -5
        }
    };
    STATE.with(|s| {
        let mut s = s.borrow_mut();
        s.doc = None;
        s.main = None;
        s.pending_evict_max_age = None;
    });
    // Clear comemo memoization caches after every stateless compile so warm runs compile fresh
    // and stateless multi-tenant Workers do not accumulate memory across requests.
    comemo::evict(0);
    result
}

#[unsafe(no_mangle)]
pub extern "C" fn output_ptr() -> i32 {
    STATE.with(|s| s.borrow().output.as_ptr() as i32)
}

#[unsafe(no_mangle)]
pub extern "C" fn output_len() -> i32 {
    STATE.with(|s| s.borrow().output.len() as i32)
}

#[unsafe(no_mangle)]
pub extern "C" fn output_clear() -> i32 {
    STATE.with(|s| {
        s.borrow_mut().output = Vec::new();
        0
    })
}

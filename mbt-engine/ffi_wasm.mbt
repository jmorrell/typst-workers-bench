#borrow(x)
extern "wasm" fn fixed_bytes_addr(x : FixedArray[Byte]) -> Int =
  #|(func (param i32) (result i32) (local.get 0))

#borrow(x)
extern "wasm" fn bytes_addr(x : Bytes) -> Int =
  #|(func (param i32) (result i32) (local.get 0))

let staging : Ref[FixedArray[Byte]] = { val: FixedArray::make(0, b'\x00') }

#export_name("stage_alloc")
pub fn stage_alloc(len : Int) -> Int {
  if len < 0 {
    return 0
  }
  let buf = FixedArray::make(len, b'\x00')
  staging.val = buf
  fixed_bytes_addr(buf)
}

#export_name("add_font")
pub fn add_font() -> Int {
  let bytes = Bytes::from_array(staging.val)
  staging.val = FixedArray::make(0, b'\x00')
  add_font_bytes(bytes)
}

#export_name("finalize_fonts")
pub fn finalize_fonts() -> Int {
  finalize_fonts_impl()
}

#export_name("clear_assets")
pub fn clear_assets() -> Int {
  clear_assets_impl()
}

#export_name("add_asset")
pub fn add_asset(name_len : Int) -> Int {
  let raw = Bytes::from_array(staging.val)
  staging.val = FixedArray::make(0, b'\x00')
  if name_len < 0 || name_len > raw.length() {
    return -1
  }
  let name = @utf8.decode(raw[:name_len]) catch { _ => return -2 }
  let content = raw[name_len:].to_owned()
  add_asset_bytes(name, content)
}

#export_name("compile")
pub fn compile(format : Int) -> Int {
  let raw = Bytes::from_array(staging.val)
  staging.val = FixedArray::make(0, b'\x00')
  let src_text = @utf8.decode(raw[:]) catch {
    _ => {
      state.output = @utf8.encode("invalid UTF-8 source")
      return -1
    }
  }
  compile_source_impl(src_text, format)
}

#export_name("compile_doc")
pub fn compile_doc(evict_max_age : Int) -> Int {
  let raw = Bytes::from_array(staging.val)
  staging.val = FixedArray::make(0, b'\x00')
  let src_text = @utf8.decode(raw[:]) catch {
    _ => {
      state.output = @utf8.encode("invalid UTF-8 source")
      return -1
    }
  }
  compile_doc_impl(src_text, evict_max_age)
}

#export_name("render_svg_page")
pub fn render_svg_page(page_index : Int) -> Int {
  render_svg_page_impl(page_index)
}

#export_name("render_svg_merged")
pub fn render_svg_merged() -> Int {
  render_svg_merged_impl()
}

#export_name("render_pdf")
pub fn render_pdf() -> Int {
  render_pdf_impl()
}

#export_name("drop_doc")
pub fn drop_doc() -> Int {
  drop_doc_impl()
}

#export_name("reset_session")
pub fn reset_session() -> Int {
  reset_session_impl()
}

#export_name("output_ptr")
pub fn output_ptr() -> Int {
  bytes_addr(state.output)
}

#export_name("output_len")
pub fn output_len() -> Int {
  state.output.length()
}

#export_name("output_clear")
pub fn output_clear() -> Int {
  state.output = b""
  0
}

#export_name("add_font_js")
pub fn add_font_js(bytes : Bytes) -> Int {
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

#export_name("add_asset_js")
pub fn add_asset_js(name : String, content : Bytes) -> Int {
  add_asset_bytes(name, content)
}

#export_name("compile_js")
pub fn compile_js(src_text : String, format : Int) -> Int {
  compile_source_impl(src_text, format)
}

#export_name("get_output_js")
pub fn get_output_js() -> Bytes {
  state.output
}

#export_name("output_clear")
pub fn output_clear() -> Int {
  state.output = b""
  0
}

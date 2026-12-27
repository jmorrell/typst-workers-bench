extern "wasm" fn mem_size() -> Int =
  #|(func (result i32) (memory.size))

extern "wasm" fn mem_grow(pages : Int) -> Int =
  #|(func (param $p i32) (result i32) (memory.grow (local.get $p)))

extern "wasm" fn mem_load8(addr : Int) -> Int =
  #|(func (param $a i32) (result i32) (i32.load8_u (local.get $a)))

extern "wasm" fn mem_load64(addr : Int) -> UInt64 =
  #|(func (param $a i32) (result i64) (i64.load (local.get $a)))

extern "wasm" fn mem_store8(addr : Int, val : Int) -> Unit =
  #|(func (param $a i32) (param $v i32) (i32.store8 (local.get $a) (local.get $v)))

extern "wasm" fn mem_store64(addr : Int, val : UInt64) -> Unit =
  #|(func (param $a i32) (param $v i64) (i64.store (local.get $a) (local.get $v)))

let scratch_initialized : Ref[Bool] = { val: false }

let scratch_base : Ref[Int] = { val: 0 }

let scratch_cap : Ref[Int] = { val: 0 }

let staging_len : Ref[Int] = { val: 0 }

fn ensure_scratch(needed : Int) -> Int {
  let req = if needed < 64 { 64 } else { needed }
  if scratch_initialized.val && req <= scratch_cap.val {
    return scratch_base.val
  }
  if scratch_initialized.val &&
    mem_size() * 65536 == scratch_base.val + scratch_cap.val {
    let extra_bytes = req - scratch_cap.val
    let extra_pages = (extra_bytes + 65535) / 65536
    let prev = mem_grow(extra_pages)
    if prev < 0 {
      return -1
    }
    scratch_cap.val = scratch_cap.val + extra_pages * 65536
    return scratch_base.val
  }
  let pages = (req + 65535) / 65536
  let prev = mem_grow(pages)
  if prev < 0 {
    return -1
  }
  scratch_initialized.val = true
  scratch_base.val = prev * 65536
  scratch_cap.val = pages * 65536
  scratch_base.val
}

fn read_bytes_from_mem(ptr : Int, len : Int) -> Bytes {
  if len <= 0 {
    return b""
  }
  let buf = FixedArray::make(len, b'\x00')
  let mut i = 0
  let limit = len - 7
  while i < limit {
    let w = mem_load64(ptr + i)
    buf.unsafe_set(i, (w & 0xFFUL).to_byte())
    buf.unsafe_set(i + 1, ((w >> 8) & 0xFFUL).to_byte())
    buf.unsafe_set(i + 2, ((w >> 16) & 0xFFUL).to_byte())
    buf.unsafe_set(i + 3, ((w >> 24) & 0xFFUL).to_byte())
    buf.unsafe_set(i + 4, ((w >> 32) & 0xFFUL).to_byte())
    buf.unsafe_set(i + 5, ((w >> 40) & 0xFFUL).to_byte())
    buf.unsafe_set(i + 6, ((w >> 48) & 0xFFUL).to_byte())
    buf.unsafe_set(i + 7, ((w >> 56) & 0xFFUL).to_byte())
    i = i + 8
  }
  while i < len {
    buf.unsafe_set(i, mem_load8(ptr + i).to_byte())
    i = i + 1
  }
  buf.unsafe_reinterpret_as_bytes()
}

fn write_bytes_to_mem(ptr : Int, bytes : Bytes) -> Unit {
  let len = bytes.length()
  let mut i = 0
  let limit = len - 7
  while i < limit {
    let lo = bytes.unsafe_get(i).to_int() |
      (bytes.unsafe_get(i + 1).to_int() << 8) |
      (bytes.unsafe_get(i + 2).to_int() << 16) |
      (bytes.unsafe_get(i + 3).to_int() << 24)
    let hi = bytes.unsafe_get(i + 4).to_int() |
      (bytes.unsafe_get(i + 5).to_int() << 8) |
      (bytes.unsafe_get(i + 6).to_int() << 16) |
      (bytes.unsafe_get(i + 7).to_int() << 24)
    let w = lo.reinterpret_as_uint().to_uint64() |
      (hi.reinterpret_as_uint().to_uint64() << 32)
    mem_store64(ptr + i, w)
    i = i + 8
  }
  while i < len {
    mem_store8(ptr + i, bytes.unsafe_get(i).to_int())
    i = i + 1
  }
}

#export_name("stage_alloc")
pub fn stage_alloc(len : Int) -> Int {
  if len < 0 {
    staging_len.val = 0
    return 0
  }
  staging_len.val = len
  if len == 0 {
    return 0
  }
  ensure_scratch(len)
}

#export_name("add_font")
pub fn add_font() -> Int {
  let len = staging_len.val
  staging_len.val = 0
  let bytes = if len > 0 {
    read_bytes_from_mem(scratch_base.val, len)
  } else {
    b""
  }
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
  let len = staging_len.val
  staging_len.val = 0
  let raw = if len > 0 {
    read_bytes_from_mem(scratch_base.val, len)
  } else {
    b""
  }
  if name_len < 0 || name_len > raw.length() {
    return -1
  }
  let name = @utf8.decode(raw[:name_len]) catch { _ => return -2 }
  let content = raw[name_len:].to_owned()
  add_asset_bytes(name, content)
}

#export_name("compile")
pub fn compile(format : Int) -> Int {
  let len = staging_len.val
  staging_len.val = 0
  let raw = if len > 0 {
    read_bytes_from_mem(scratch_base.val, len)
  } else {
    b""
  }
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
  let len = staging_len.val
  staging_len.val = 0
  let raw = if len > 0 {
    read_bytes_from_mem(scratch_base.val, len)
  } else {
    b""
  }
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
  let len = state.output.length()
  if len == 0 {
    return 0
  }
  let base = ensure_scratch(len)
  if base < 0 {
    return -1
  }
  write_bytes_to_mem(base, state.output)
  base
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

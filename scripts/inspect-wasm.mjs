import fs from "node:fs";
import zlib from "node:zlib";

// Minimal WebAssembly binary section parser to inspect exact code/data/memory sizes.
function readUleb(buf, pos) {
  let val = 0, shift = 0;
  while (true) {
    const b = buf[pos++];
    val |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) break;
    shift += 7;
  }
  return [val, pos];
}

const SECTION_NAMES = {
  0: "custom",
  1: "type",
  2: "import",
  3: "function",
  4: "table",
  5: "memory",
  6: "global",
  7: "export",
  8: "start",
  9: "element",
  10: "code",
  11: "data",
  12: "datacount",
  13: "tag",
};

function inspectWasm(label, filePath) {
  if (!fs.existsSync(filePath)) {
    return { label, filePath, missing: true };
  }
  const buf = fs.readFileSync(filePath);
  const gzipLen = zlib.gzipSync(buf, { level: 9 }).length;
  let pos = 8; // skip magic + version
  const sections = {};
  let memLimits = null;

  while (pos < buf.length) {
    const id = buf[pos++];
    const [size, next] = readUleb(buf, pos);
    const body = buf.subarray(next, next + size);
    const name = SECTION_NAMES[id] ?? `sec_${id}`;
    if (!sections[name]) sections[name] = { raw: 0, gzip: 0, count: 0 };
    sections[name].raw += size;
    sections[name].gzip += zlib.gzipSync(body, { level: 9 }).length;
    sections[name].count += 1;

    if (id === 5) {
      let p = 0;
      const [cnt, p1] = readUleb(body, p);
      p = p1;
      memLimits = [];
      for (let i = 0; i < cnt; i++) {
        const flags = body[p++];
        const [min, p2] = readUleb(body, p);
        p = p2;
        let max = null;
        if (flags & 1) {
          const [mx, p3] = readUleb(body, p);
          max = mx;
          p = p3;
        }
        memLimits.push({ minPages: min, minMB: +(min * 64 / 1024).toFixed(2), maxPages: max });
      }
    }
    pos = next + size;
  }

  return {
    label,
    filePath,
    kind: "wasm",
    rawBytes: buf.length,
    rawMB: +(buf.length / 1048576).toFixed(2),
    gzipBytes: gzipLen,
    gzipMB: +(gzipLen / 1048576).toFixed(2),
    memLimits,
    sections,
  };
}

function inspectJs(label, filePath) {
  if (!fs.existsSync(filePath)) {
    return { label, filePath, missing: true };
  }
  const buf = fs.readFileSync(filePath);
  const gzipLen = zlib.gzipSync(buf, { level: 9 }).length;
  return {
    label,
    filePath,
    kind: "js",
    rawBytes: buf.length,
    rawMB: +(buf.length / 1048576).toFixed(2),
    gzipBytes: gzipLen,
    gzipMB: +(gzipLen / 1048576).toFixed(2),
  };
}

const rawArgs = process.argv.slice(2);
let outPath = "results/wasm-sections.json";
let bloodOnly = false;
for (let i = 0; i < rawArgs.length; i++) {
  if (rawArgs[i] === "--out" && rawArgs[i + 1]) {
    outPath = rawArgs[++i];
  } else if (rawArgs[i] === "--blood-only") {
    bloodOnly = true;
  }
}

const bloodWasmFiles = [
  ["blood-raw", process.env.BLOOD_WASM || "../typst-blood/_build/typst_blood.wasm"],
  ["blood-opt", "_opt/typst_blood.opt.wasm"],
];

const wasmFiles = bloodOnly
  ? bloodWasmFiles
  : [
      ["rust-raw", "rust-engine/target/wasm32-unknown-unknown/release/typst_bench_rust.wasm"],
      ["rust-opt", "_opt/typst_rust.opt.wasm"],
      ["mbt-wasm-raw", "_build/wasm/release/build/bench/typst_mbt_worker/typst_mbt_worker.wasm"],
      ["mbt-wasm-opt", "_opt/typst_mbt.opt.wasm"],
      ["mbt-wasm-gc-raw", "_build/wasm-gc/release/build/bench/typst_mbt_worker/typst_mbt_worker.wasm"],
      ["mbt-wasm-gc-opt", "_opt/typst_mbt_wasm_gc.opt.wasm"],
      ...bloodWasmFiles,
    ];

const jsFiles = bloodOnly
  ? []
  : [
      ["mbt-js-raw", "_build/js/release/build/bench/typst_mbt_worker/typst_mbt_worker.js"],
      ["mbt-js-bundle", "worker-mbt-js/.cloudflare/output/v1/workers/default/bundle/index.js"],
    ];

const out = [
  ...wasmFiles.map(([lbl, fp]) => inspectWasm(lbl, fp)),
  ...jsFiles.map(([lbl, fp]) => inspectJs(lbl, fp)),
];
console.log(JSON.stringify(out, null, 2));
fs.writeFileSync(outPath, JSON.stringify(out, null, 2));

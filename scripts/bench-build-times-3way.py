#!/usr/bin/env python3
"""
3-Way Toolchain Build-Time Benchmark (Wasm Release + Native arm64 Release)
for Rust vs. Blood vs. MoonBit.

All timed builds execute strictly sequentially inside temporary detached git
worktrees under /tmp/ (never touching ../typst-blood, ../typst-mbt, or
vendor/typst working trees), with all dependencies pre-fetched prior to
starting timers and guaranteed cleanup via try/finally + signal handlers.

Measures:
  Part A — Wasm Release (clean + 1-line incremental, pre-wasm-opt, + wasm-opt):
    - rust-wasm-o3  (`cargo build --target wasm32-unknown-unknown --release`, opt-level=3 + wasm-opt -O3)
    - rust-wasm     (`cargo build --target wasm32-unknown-unknown --release`, opt-level="z" + wasm-opt -Oz)
    - blood-wasm    (`BLOOD_OBJ_CACHE=0 blood build --release --target wasm32-unknown-unknown --emit cdylib wasm.root`)
    - mbt-wasm-gc   (`moon build --target wasm-gc --release mbt-engine`)
  Part B — Native arm64 Release (clean + 1-line incremental):
    - rust-native        (`cargo build --release -p typst-cli`, thin LTO)
    - blood-native-thin  (`BLOOD_OBJ_CACHE=0 blood build --release cli.main`)
    - blood-native-full  (`BLOOD_OBJ_CACHE=0 blood build --release --lto full cli.main`)
    - mbt-native         (`moon build --target native --release cmd` with exact MOON_CC_WRAPPER moonc vs clang split)

Outputs:
  - results/toolchain-build-times-3way.json
  - results/toolchain-build-times-native.json (kept updated for compatibility)
"""

from __future__ import annotations

import argparse
import json
import os
import platform
import shutil
import signal
import stat
import subprocess
import sys
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RUST_REPO = ROOT / "vendor" / "typst"
BLOOD_REPO = Path(os.environ.get("BLOOD_REPO", str(ROOT.parent / "typst-blood")))
MBT_REPO = Path(os.environ.get("MBT_REPO", str(ROOT.parent / "typst-mbt")))

OUT_3WAY = ROOT / "results" / "toolchain-build-times-3way.json"
OUT_NATIVE = ROOT / "results" / "toolchain-build-times-native.json"

WASM_OPT_BASE = [
    "-Oz",
    "--strip-debug",
    "--strip-producers",
    "--enable-bulk-memory",
    "--enable-sign-ext",
    "--enable-nontrapping-float-to-int",
    "--enable-mutable-globals",
    "--enable-multivalue",
    "--enable-reference-types",
    "--enable-simd",
    "--enable-tail-call",
    "--enable-extended-const",
]

WASM_OPT_BASE_O3 = [
    "-O3",
    *WASM_OPT_BASE[1:],
]

WASM_OPT_GC = [
    *WASM_OPT_BASE,
    "--enable-gc",
    "--enable-exception-handling",
]

WASM_OPT_BLOOD = [
    "-Oz",
    "--strip-debug",
    "--strip-producers",
    "--enable-simd",
    "--enable-bulk-memory",
    "--enable-sign-ext",
    "--enable-mutable-globals",
    "--enable-nontrapping-float-to-int",
]

ACTIVE_WORKTREES: list[tuple[Path, Path]] = []
TMP_ROOT: Path | None = None


def cleanup_all() -> None:
    while ACTIVE_WORKTREES:
        repo, wt = ACTIVE_WORKTREES.pop()
        subprocess.run(
            ["git", "-C", str(repo), "worktree", "remove", "--force", str(wt)],
            capture_output=True,
            text=True,
        )
        subprocess.run(
            ["git", "-C", str(repo), "worktree", "prune"],
            capture_output=True,
            text=True,
        )
    if TMP_ROOT is not None and TMP_ROOT.exists():
        shutil.rmtree(TMP_ROOT, ignore_errors=True)


def _sig_handler(signum, _frame):
    cleanup_all()
    sys.exit(128 + signum)


signal.signal(signal.SIGINT, _sig_handler)
signal.signal(signal.SIGTERM, _sig_handler)


def add_worktree(repo: Path, dst: Path) -> Path:
    dst.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        ["git", "-C", str(repo), "worktree", "add", "--detach", str(dst), "HEAD"],
        check=True,
        capture_output=True,
        text=True,
    )
    ACTIVE_WORKTREES.append((repo, dst))
    return dst


def remove_worktree(repo: Path, dst: Path) -> None:
    try:
        ACTIVE_WORKTREES.remove((repo, dst))
    except ValueError:
        pass
    subprocess.run(
        ["git", "-C", str(repo), "worktree", "remove", "--force", str(dst)],
        capture_output=True,
        text=True,
    )
    subprocess.run(
        ["git", "-C", str(repo), "worktree", "prune"],
        capture_output=True,
        text=True,
    )


def cmd_out(cmd: list[str], cwd: Path | None = None) -> str:
    res = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True)
    return (res.stdout or res.stderr).strip() if res.returncode == 0 else "unknown"


def run_timed(label: str, cmd: list[str], cwd: Path, env: dict[str, str] | None = None) -> float:
    print(f"  > [{label}] {' '.join(cmd)}", flush=True)
    t0 = time.perf_counter()
    res = subprocess.run(cmd, cwd=cwd, env=env, capture_output=True, text=True)
    elapsed_s = time.perf_counter() - t0
    if res.returncode != 0:
        print(f"FAILED [{label}] ({elapsed_s:.2f}s):", file=sys.stderr)
        print(res.stdout[-1500:], file=sys.stderr)
        print(res.stderr[-1500:], file=sys.stderr)
        raise RuntimeError(f"Command failed for {label} (exit {res.returncode})")
    print(f"    done in {elapsed_s:.2f}s", flush=True)
    return elapsed_s


def replace_once(file_path: Path, old: str, new: str) -> None:
    text = file_path.read_text(encoding="utf-8")
    if old not in text:
        raise RuntimeError(f"Expected marker not found in {file_path}: {old!r}")
    file_path.write_text(text.replace(old, new, 1), encoding="utf-8")


def write_executable(path: Path, content: str) -> Path:
    path.write_text(content, encoding="utf-8")
    path.chmod(path.stat().st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)
    return path


def bench_rust_wasm(tmp: Path, opt_level: str = "z", step_label: str = "2/4") -> dict:
    is_o3 = opt_level == "3"
    tag = "rust-wasm-o3" if is_o3 else "rust-wasm"
    opt_flag = "-O3" if is_o3 else "-Oz"
    wasm_opt_flags = WASM_OPT_BASE_O3 if is_o3 else WASM_OPT_BASE
    print(f"\n=== [Wasm {step_label}] Rust Wasm Release ({opt_flag}, wasm32-unknown-unknown) ===", flush=True)
    work = tmp / tag
    wt_typst = add_worktree(RUST_REPO, work / "vendor" / "typst")
    eng_dir = work / "rust-engine"
    eng_dir.mkdir(parents=True, exist_ok=True)
    shutil.copy2(ROOT / "rust-engine" / "Cargo.toml", eng_dir / "Cargo.toml")
    shutil.copy2(ROOT / "rust-engine" / "Cargo.lock", eng_dir / "Cargo.lock")
    shutil.copytree(ROOT / "rust-engine" / "src", eng_dir / "src")

    if is_o3:
        replace_once(
            eng_dir / "Cargo.toml",
            'opt-level = "z"',
            "opt-level = 3",
        )

    target_dir = work / "target"
    env = {**os.environ, "CARGO_TARGET_DIR": str(target_dir)}

    try:
        # Pre-fetch deps before timer
        subprocess.run(["cargo", "fetch"], cwd=eng_dir, env=env, check=True, capture_output=True)

        clean_s = run_timed(
            f"{tag} clean",
            ["cargo", "build", "--target", "wasm32-unknown-unknown", "--release"],
            cwd=eng_dir,
            env=env,
        )

        # 1-line live edit in isolated /tmp copy
        replace_once(
            eng_dir / "src" / "lib.rs",
            "    let result = match format {",
            "    let _ = std::hint::black_box(1u32);\n    let result = match format {",
        )
        inc_s = run_timed(
            f"{tag} 1-line inc",
            ["cargo", "build", "--target", "wasm32-unknown-unknown", "--release"],
            cwd=eng_dir,
            env=env,
        )

        raw_wasm = target_dir / "wasm32-unknown-unknown" / "release" / "typst_bench_rust.wasm"
        opt_wasm = work / f"typst_rust_{opt_level}.opt.wasm"
        opt_s = run_timed(
            f"{tag} wasm-opt {opt_flag}",
            ["wasm-opt", *wasm_opt_flags, str(raw_wasm), "-o", str(opt_wasm)],
            cwd=work,
            env=env,
        )
        raw_bytes = raw_wasm.stat().st_size
        opt_bytes = opt_wasm.stat().st_size
        prof_str = (
            'opt-level=3, lto=true, codegen-units=1, panic="abort", strip=true'
            if is_o3
            else 'opt-level="z", lto=true, codegen-units=1, panic="abort", strip=true'
        )
        return {
            "command": "CARGO_TARGET_DIR=<empty> cargo build --target wasm32-unknown-unknown --release",
            "profile": prof_str,
            "wasmOptFlag": opt_flag,
            "cleanFullMs": round(clean_s * 1000, 1),
            "cleanFullSec": round(clean_s, 2),
            "incremental1LineMs": round(inc_s * 1000, 1),
            "incremental1LineSec": round(inc_s, 2),
            "wasmOptMs": round(opt_s * 1000, 1),
            "wasmOptSec": round(opt_s, 2),
            "totalCleanPlusOptSec": round(clean_s + opt_s, 2),
            "totalIncPlusOptSec": round(inc_s + opt_s, 2),
            "rawBytes": raw_bytes,
            "optBytes": opt_bytes,
            "note": f"Isolated /tmp worktree of vendor/typst + copy of rust-engine ({prof_str}) with empty CARGO_TARGET_DIR (crates cached via cargo fetch).",
        }
    finally:
        remove_worktree(RUST_REPO, wt_typst)
        shutil.rmtree(work, ignore_errors=True)


def bench_blood_wasm(tmp: Path, wasm_ld_wrapper: Path) -> dict:
    print("\n=== [Wasm 3/4] Blood Wasm Release (wasm32-unknown-unknown cdylib) ===", flush=True)
    wt = add_worktree(BLOOD_REPO, tmp / "blood-wasm")
    try:
        out_raw = wt / "typst_blood.wasm"
        out_opt = wt / "typst_blood.opt.wasm"

        env_clean = {
            **os.environ,
            "BLOOD_OBJ_CACHE": "0",
            "BLOOD_WASM_LD": str(wasm_ld_wrapper),
        }
        clean_s = run_timed(
            "blood-wasm clean (BLOOD_OBJ_CACHE=0)",
            [
                "blood", "build", "--release",
                "--target", "wasm32-unknown-unknown",
                "--emit", "cdylib",
                "wasm.root",
                "-o", str(out_raw),
            ],
            cwd=wt,
            env=env_clean,
        )

        # Warm incremental 1-line edit inside exported typst_render_svg_full
        replace_once(
            wt / "pkg" / "wasm" / "src" / "wasm.blood",
            "    let faces_buf = match parse_fonts_pack(fonts_pack) {",
            "    if src.len() == 999999999u64 { return -99 }\n    let faces_buf = match parse_fonts_pack(fonts_pack) {",
        )
        env_inc = {k: v for k, v in os.environ.items() if k != "BLOOD_OBJ_CACHE"}
        env_inc["BLOOD_WASM_LD"] = str(wasm_ld_wrapper)
        inc_s = run_timed(
            "blood-wasm 1-line inc",
            [
                "blood", "build", "--release",
                "--target", "wasm32-unknown-unknown",
                "--emit", "cdylib",
                "wasm.root",
                "-o", str(out_raw),
            ],
            cwd=wt,
            env=env_inc,
        )

        opt_s = run_timed(
            "blood-wasm wasm-opt -Oz",
            ["wasm-opt", *WASM_OPT_BLOOD, str(out_raw), "-o", str(out_opt)],
            cwd=wt,
        )
        raw_bytes = out_raw.stat().st_size
        opt_bytes = out_opt.stat().st_size
        return {
            "command": "BLOOD_OBJ_CACHE=0 blood build --release --target wasm32-unknown-unknown --emit cdylib wasm.root",
            "cleanFullMs": round(clean_s * 1000, 1),
            "cleanFullSec": round(clean_s, 2),
            "incremental1LineMs": round(inc_s * 1000, 1),
            "incremental1LineSec": round(inc_s, 2),
            "wasmOptMs": round(opt_s * 1000, 1),
            "wasmOptSec": round(opt_s, 2),
            "totalCleanPlusOptSec": round(clean_s + opt_s, 2),
            "totalIncPlusOptSec": round(inc_s + opt_s, 2),
            "rawBytes": raw_bytes,
            "optBytes": opt_bytes,
            "note": "Isolated /tmp detached worktree of typst-blood with empty .blood/ store and BLOOD_OBJ_CACHE=0 for clean build (+ 4 MiB shadow stack wrapper).",
        }
    finally:
        remove_worktree(BLOOD_REPO, wt)


def bench_mbt_wasm_gc(tmp: Path) -> dict:
    print("\n=== [Wasm 4/4] MoonBit WasmGC Release ===", flush=True)
    work = tmp / "mbt-wasm"
    wt_mbt = add_worktree(MBT_REPO, work / "typst-mbt")
    bench_dir = work / "bench"
    bench_dir.mkdir(parents=True, exist_ok=True)
    shutil.copy2(ROOT / "moon.work", bench_dir / "moon.work")
    shutil.copytree(ROOT / "mbt-engine", bench_dir / "mbt-engine")

    # Pre-copy .mooncakes via APFS clonefile so zero network fetch occurs
    if (MBT_REPO / ".mooncakes").exists():
        subprocess.run(["cp", "-cR", str(MBT_REPO / ".mooncakes"), str(wt_mbt / ".mooncakes")], check=True)
    if (ROOT / ".mooncakes").exists():
        subprocess.run(["cp", "-cR", str(ROOT / ".mooncakes"), str(bench_dir / ".mooncakes")], check=True)

    try:
        clean_s = run_timed(
            "mbt-wasm-gc clean",
            ["moon", "build", "--target", "wasm-gc", "--release", "mbt-engine"],
            cwd=bench_dir,
        )

        replace_once(
            bench_dir / "mbt-engine" / "engine.mbt",
            "fn compile_source_impl(src_text : String, format : Int) -> Int {\n  let page_count = compile_doc_impl(src_text, 0)",
            "fn compile_source_impl(src_text : String, format : Int) -> Int {\n  if src_text.length() == -1 { return -99 }\n  let page_count = compile_doc_impl(src_text, 0)",
        )
        inc_s = run_timed(
            "mbt-wasm-gc 1-line inc",
            ["moon", "build", "--target", "wasm-gc", "--release", "mbt-engine"],
            cwd=bench_dir,
        )

        raw_wasm = (
            bench_dir
            / "_build"
            / "wasm-gc"
            / "release"
            / "build"
            / "bench"
            / "typst_mbt_worker"
            / "typst_mbt_worker.wasm"
        )
        opt_wasm = work / "typst_mbt_wasm_gc.opt.wasm"
        opt_s = run_timed(
            "mbt-wasm-gc wasm-opt -Oz",
            ["wasm-opt", *WASM_OPT_GC, str(raw_wasm), "-o", str(opt_wasm)],
            cwd=work,
        )
        raw_bytes = raw_wasm.stat().st_size
        opt_bytes = opt_wasm.stat().st_size
        return {
            "command": "moon build --target wasm-gc --release mbt-engine",
            "cleanFullMs": round(clean_s * 1000, 1),
            "cleanFullSec": round(clean_s, 2),
            "incremental1LineMs": round(inc_s * 1000, 1),
            "incremental1LineSec": round(inc_s, 2),
            "wasmOptMs": round(opt_s * 1000, 1),
            "wasmOptSec": round(opt_s, 2),
            "totalCleanPlusOptSec": round(clean_s + opt_s, 2),
            "totalIncPlusOptSec": round(inc_s + opt_s, 2),
            "rawBytes": raw_bytes,
            "optBytes": opt_bytes,
            "note": "Isolated /tmp detached worktree of typst-mbt + copy of mbt-engine with empty _build (.mooncakes pre-copied).",
        }
    finally:
        remove_worktree(MBT_REPO, wt_mbt)
        shutil.rmtree(work, ignore_errors=True)


def bench_rust_native(tmp: Path) -> dict:
    print("\n=== [Native 1/4] Rust Native arm64 Release (thin LTO) ===", flush=True)
    wt = add_worktree(RUST_REPO, tmp / "rust-native" / "typst")
    target_dir = tmp / "rust-native" / "target"
    env = {**os.environ, "CARGO_TARGET_DIR": str(target_dir)}
    try:
        subprocess.run(["cargo", "fetch"], cwd=wt, env=env, check=True, capture_output=True)

        clean_s = run_timed(
            "rust-native clean",
            ["cargo", "build", "--release", "-p", "typst-cli"],
            cwd=wt,
            env=env,
        )
        bin_path = target_dir / "release" / "typst"
        clean_bytes = bin_path.stat().st_size

        replace_once(
            wt / "crates" / "typst-cli" / "src" / "main.rs",
            "    sigpipe::reset();",
            "    sigpipe::reset();\n    let _ = std::hint::black_box(1usize);",
        )
        inc_s = run_timed(
            "rust-native 1-line inc",
            ["cargo", "build", "--release", "-p", "typst-cli"],
            cwd=wt,
            env=env,
        )
        inc_bytes = bin_path.stat().st_size
        return {
            "command": "CARGO_TARGET_DIR=<empty> cargo build --release -p typst-cli",
            "profile": "lto = \"thin\", codegen-units = 1; [profile.release.package.\"typst-cli\"] strip = true",
            "cleanFullMs": round(clean_s * 1000, 1),
            "cleanFullSec": round(clean_s, 2),
            "incremental1LineMs": round(inc_s * 1000, 1),
            "incremental1LineSec": round(inc_s, 2),
            "binaryBytes": clean_bytes,
            "binaryMiB": round(clean_bytes / 1048576, 2),
            "incrementalBinaryBytes": inc_bytes,
            "note": "Isolated /tmp detached worktree of vendor/typst with empty CARGO_TARGET_DIR (crates pre-fetched via cargo fetch).",
        }
    finally:
        remove_worktree(RUST_REPO, wt)
        shutil.rmtree(tmp / "rust-native", ignore_errors=True)


def bench_blood_native(tmp: Path, mode: str) -> dict:
    is_full = mode == "full"
    label = "blood-native-full" if is_full else "blood-native-thin"
    print(f"\n=== [Native {'3/4' if is_full else '2/4'}] Blood Native arm64 Release ({'full' if is_full else 'thin'} LTO) ===", flush=True)
    wt = add_worktree(BLOOD_REPO, tmp / label)
    try:
        out_bin = wt / f"typst-blood-{mode}"
        extra = ["--lto", "full"] if is_full else []
        env_clean = {**os.environ, "BLOOD_OBJ_CACHE": "0"}
        clean_s = run_timed(
            f"{label} clean (BLOOD_OBJ_CACHE=0)",
            ["blood", "build", "--release", *extra, "cli.main", "-o", str(out_bin)],
            cwd=wt,
            env=env_clean,
        )
        clean_bytes = out_bin.stat().st_size

        replace_once(
            wt / "cli" / "src" / "main.blood",
            "pub fn main() -> u8 {\n    provide { std.sys.Host, std.tasks.PoolTasks } {\n        run_main()\n    }\n}",
            "pub fn main() -> u8 {\n    provide { std.sys.Host, std.tasks.PoolTasks } {\n        let code = run_main()\n        if code == 254u8 { emit_err(\"\\n\"); 254u8 } else { code }\n    }\n}",
        )
        env_inc = {k: v for k, v in os.environ.items() if k != "BLOOD_OBJ_CACHE"}
        inc_s = run_timed(
            f"{label} 1-line inc",
            ["blood", "build", "--release", *extra, "cli.main", "-o", str(out_bin)],
            cwd=wt,
            env=env_inc,
        )
        inc_bytes = out_bin.stat().st_size
        return {
            "command": f"BLOOD_OBJ_CACHE=0 blood build --release {'--lto full ' if is_full else ''}cli.main -o typst-blood-{mode}",
            "incrementalCommand": f"blood build --release {'--lto full ' if is_full else ''}cli.main -o typst-blood-{mode}",
            "lto": "full (--lto full)" if is_full else "thin (default --release)",
            "cleanFullMs": round(clean_s * 1000, 1),
            "cleanFullSec": round(clean_s, 2),
            "incremental1LineMs": round(inc_s * 1000, 1),
            "incremental1LineSec": round(inc_s, 2),
            "binaryBytes": clean_bytes,
            "binaryMiB": round(clean_bytes / 1048576, 2),
            "incrementalBinaryBytes": inc_bytes,
            "note": "Isolated /tmp detached worktree of typst-blood with empty .blood/ store and BLOOD_OBJ_CACHE=0 for clean build; warm store for 1-line incremental.",
        }
    finally:
        remove_worktree(BLOOD_REPO, wt)


def parse_cc_log(log_path: Path, cmd_o: Path, cmd_exe: Path) -> dict:
    entries = []
    if log_path.is_file():
        for line in log_path.read_text(encoding="utf-8").splitlines():
            if line.strip():
                entries.append(json.loads(line))
    compile_cmd_c = 0.0
    link_cmd_exe = 0.0
    other_cc_count = 0
    other_cc_sum = 0.0
    for e in entries:
        argv = e.get("argv", [])
        dur = float(e.get("elapsed_s", 0.0))
        joined = " ".join(argv)
        if any(a.endswith("/cmd.c") or a == "cmd.c" for a in argv):
            compile_cmd_c += dur
        elif any(a.endswith("/cmd.exe") or a == "cmd.exe" for a in argv) or ("-o" in argv and "cmd.exe" in joined):
            link_cmd_exe += dur
        else:
            other_cc_count += 1
            other_cc_sum += dur

    # If moon invoked the linker directly without MOON_CC_WRAPPER, measure exact cmd.o -> cmd.exe mtime delta
    if link_cmd_exe <= 0.0 and cmd_o.is_file() and cmd_exe.is_file():
        delta = cmd_exe.stat().st_mtime - cmd_o.stat().st_mtime
        if delta > 0:
            link_cmd_exe = delta

    return {
        "compile_cmd_c_s": compile_cmd_c,
        "link_cmd_exe_s": link_cmd_exe,
        "clang_total_s": compile_cmd_c + link_cmd_exe,
        "other_cc_count": other_cc_count,
        "other_cc_sum_s": other_cc_sum,
    }


def bench_mbt_native(tmp: Path) -> dict:
    print("\n=== [Native 4/4] MoonBit Native arm64 Release (with MOON_CC_WRAPPER split) ===", flush=True)
    wt = add_worktree(MBT_REPO, tmp / "mbt-native")
    if (MBT_REPO / ".mooncakes").exists():
        subprocess.run(["cp", "-cR", str(MBT_REPO / ".mooncakes"), str(wt / ".mooncakes")], check=True)

    wrapper_path = write_executable(
        tmp / "moon_cc_wrapper.py",
        """#!/usr/bin/env python3
import argparse
import json, os, subprocess, sys, time
t0 = time.perf_counter()
res = subprocess.run(sys.argv[1:])
dt = time.perf_counter() - t0
log_path = os.environ.get("MOON_CC_LOG")
if log_path:
    with open(log_path, "a", encoding="utf-8") as f:
        f.write(json.dumps({"elapsed_s": dt, "argv": sys.argv[1:]}) + "\\n")
sys.exit(res.returncode)
""",
    )

    try:
        cmd_c = wt / "_build" / "native" / "release" / "build" / "cmd" / "cmd.c"
        cmd_o = wt / "_build" / "native" / "release" / "build" / "cmd" / "__moonbit_link_core__" / "cmd.o"
        cmd_exe = wt / "_build" / "native" / "release" / "build" / "cmd" / "cmd.exe"

        clean_log = tmp / "mbt_cc_clean.jsonl"
        env_clean = {
            **os.environ,
            "MOON_CC_WRAPPER": str(wrapper_path),
            "MOON_CC_LOG": str(clean_log),
        }
        clean_s = run_timed(
            "mbt-native clean",
            ["moon", "build", "--target", "native", "--release", "cmd"],
            cwd=wt,
            env=env_clean,
        )
        clean_cc = parse_cc_log(clean_log, cmd_o, cmd_exe)
        clean_clang_s = clean_cc["clang_total_s"]
        clean_moonc_s = max(0.0, clean_s - clean_clang_s)
        gen_c_bytes = cmd_c.stat().st_size if cmd_c.is_file() else 0
        bin_bytes = cmd_exe.stat().st_size if cmd_exe.is_file() else 0

        replace_once(
            wt / "cmd" / "main.mbt",
            "  @platform.exit(@typst_cli.run())",
            "  let code = @typst_cli.run()\n  @platform.exit(if code == 254 { 254 } else { code })",
        )
        inc_log = tmp / "mbt_cc_inc.jsonl"
        env_inc = {
            **os.environ,
            "MOON_CC_WRAPPER": str(wrapper_path),
            "MOON_CC_LOG": str(inc_log),
        }
        inc_s = run_timed(
            "mbt-native 1-line inc",
            ["moon", "build", "--target", "native", "--release", "cmd"],
            cwd=wt,
            env=env_inc,
        )
        inc_cc = parse_cc_log(inc_log, cmd_o, cmd_exe)
        inc_clang_s = inc_cc["clang_total_s"]
        inc_moonc_s = max(0.0, inc_s - inc_clang_s)
        inc_gen_c_bytes = cmd_c.stat().st_size if cmd_c.is_file() else 0
        inc_bin_bytes = cmd_exe.stat().st_size if cmd_exe.is_file() else 0

        print(
            f"    MoonBit split clean: moonc={clean_moonc_s:.2f}s + clang={clean_clang_s:.2f}s = {clean_s:.2f}s "
            f"(cmd.c = {gen_c_bytes / 1e6:.1f} MB)"
        )
        print(
            f"    MoonBit split inc:   moonc={inc_moonc_s:.2f}s + clang={inc_clang_s:.2f}s = {inc_s:.2f}s"
        )

        return {
            "command": "moon build --target native --release cmd",
            "cleanFullMs": round(clean_s * 1000, 1),
            "cleanFullSec": round(clean_s, 2),
            "incremental1LineMs": round(inc_s * 1000, 1),
            "incremental1LineSec": round(inc_s, 2),
            "generatedCBytes": gen_c_bytes,
            "generatedCMiB": round(gen_c_bytes / 1048576, 2),
            "generatedCMB": round(gen_c_bytes / 1_000_000, 2),
            "incrementalGeneratedCBytes": inc_gen_c_bytes,
            "binaryBytes": bin_bytes,
            "binaryMiB": round(bin_bytes / 1048576, 2),
            "incrementalBinaryBytes": inc_bin_bytes,
            "split": {
                "method": "MOON_CC_WRAPPER Python perf_counter() wrapper around /usr/bin/cc in isolated /tmp detached worktree",
                "cleanTotalSec": round(clean_s, 2),
                "cleanMooncSec": round(clean_moonc_s, 2),
                "cleanClangSec": round(clean_clang_s, 2),
                "cleanClangCompileCmdCSec": round(clean_cc["compile_cmd_c_s"], 2),
                "cleanClangLinkSec": round(clean_cc["link_cmd_exe_s"], 2),
                "cleanMooncPct": round((clean_moonc_s / clean_s) * 100, 1) if clean_s > 0 else 0.0,
                "cleanClangPct": round((clean_clang_s / clean_s) * 100, 1) if clean_s > 0 else 0.0,
                "incTotalSec": round(inc_s, 2),
                "incMooncSec": round(inc_moonc_s, 2),
                "incClangSec": round(inc_clang_s, 2),
                "incClangCompileCmdCSec": round(inc_cc["compile_cmd_c_s"], 2),
                "incClangLinkSec": round(inc_cc["link_cmd_exe_s"], 2),
                "incMooncPct": round((inc_moonc_s / inc_s) * 100, 1) if inc_s > 0 else 0.0,
                "incClangPct": round((inc_clang_s / inc_s) * 100, 1) if inc_s > 0 else 0.0,
                "cleanOtherCcCount": clean_cc["other_cc_count"],
                "cleanOtherCcSumSec": round(clean_cc["other_cc_sum_s"], 2),
                "incOtherCcCount": inc_cc["other_cc_count"],
            },
            "note": "Isolated /tmp detached worktree of typst-mbt with empty _build/native (.mooncakes pre-copied via cp -cR).",
        }
    finally:
        remove_worktree(MBT_REPO, wt)


def main() -> None:
    parser = argparse.ArgumentParser(description="3-Way Toolchain Build-Time Benchmark (Wasm + Native arm64)")
    parser.add_argument(
        "--wasm-only",
        action="store_true",
        help="Run all 4 Wasm builds (rust-wasm-o3, rust-wasm, blood-wasm, mbt-wasm-gc) and preserve existing native results.",
    )
    args = parser.parse_args()

    global TMP_ROOT
    TMP_ROOT = Path(tempfile.mkdtemp(prefix="typst-build-3way-"))
    try:
        real_wasm_ld = os.environ.get("BLOOD_WASM_LD", "/opt/homebrew/opt/lld/bin/wasm-ld")
        wasm_ld_wrapper = write_executable(
            TMP_ROOT / "wasm-ld-4m.sh",
            f'#!/bin/sh\nexec "{real_wasm_ld}" "$@" -z stack-size=4194304\n',
        )

        system_info = {
            "chip": cmd_out(["sysctl", "-n", "machdep.cpu.brand_string"]),
            "logical_cores": int(cmd_out(["sysctl", "-n", "hw.logicalcpu"])),
            "ram_bytes": int(cmd_out(["sysctl", "-n", "hw.memsize"])),
            "macos_version": cmd_out(["sw_vers", "-productVersion"]),
            "arch": platform.machine(),
        }
        revisions = {
            "rust": f"{cmd_out(['git', '-C', str(RUST_REPO), 'rev-parse', '--short', 'HEAD'])} (v0.15.1)",
            "blood": cmd_out(["git", "-C", str(BLOOD_REPO), "rev-parse", "--short", "HEAD"]),
            "mbt": cmd_out(["git", "-C", str(MBT_REPO), "rev-parse", "--short", "HEAD"]),
        }
        clang_line = cmd_out(["clang", "--version"]).splitlines()[0]
        toolchain_versions = {
            "rustc": cmd_out(["rustc", "--version"]),
            "cargo": cmd_out(["cargo", "--version"]),
            "blood": cmd_out(["blood", "--version"]),
            "moon": cmd_out(["moon", "version"]),
            "moonc": cmd_out(["moonc", "-v"]),
            "wasmOpt": cmd_out(["wasm-opt", "--version"]),
            "clang": clang_line,
        }

        wasm_targets = {
            "rust-wasm-o3": bench_rust_wasm(TMP_ROOT, opt_level="3", step_label="1/4"),
            "rust-wasm": bench_rust_wasm(TMP_ROOT, opt_level="z", step_label="2/4"),
            "blood-wasm": bench_blood_wasm(TMP_ROOT, wasm_ld_wrapper),
            "mbt-wasm-gc": bench_mbt_wasm_gc(TMP_ROOT),
        }

        if args.wasm_only and OUT_3WAY.is_file():
            prev = json.loads(OUT_3WAY.read_text(encoding="utf-8"))
            native_targets = prev["native"]
            print("\n[--wasm-only] Preserved existing native build timings from results/toolchain-build-times-3way.json.", flush=True)
        else:
            native_targets = {
                "rust-native": bench_rust_native(TMP_ROOT),
                "blood-native-thin": bench_blood_native(TMP_ROOT, "thin"),
                "blood-native-full": bench_blood_native(TMP_ROOT, "full"),
                "mbt-native": bench_mbt_native(TMP_ROOT),
            }

        now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        out_3way = {
            "timestamp": now_iso,
            "system": system_info,
            "toolchainVersions": toolchain_versions,
            "revisions": revisions,
            "methodology": "All Wasm & Native arm64 builds executed strictly sequentially inside isolated detached git worktrees under /tmp/ (cleaned up on exit). Dependencies pre-fetched prior to timing; BLOOD_OBJ_CACHE=0 for cold Blood clean builds; MOON_CC_WRAPPER for exact MoonBit moonc vs. clang split.",
            "wasm": wasm_targets,
            "native": native_targets,
        }

        OUT_3WAY.parent.mkdir(parents=True, exist_ok=True)
        tmp_f = OUT_3WAY.with_suffix(".json.tmp")
        tmp_f.write_text(json.dumps(out_3way, indent=2) + "\n", encoding="utf-8")
        tmp_f.replace(OUT_3WAY)
        print(f"\nSaved {OUT_3WAY}")

        if not args.wasm_only:
            out_native = {
                "timestamp": now_iso,
                "system": system_info,
                "toolchainVersions": toolchain_versions,
                "revisions": revisions,
                "notes": {
                    "methodology": out_3way["methodology"],
                },
                "targets": native_targets,
            }
            tmp_n = OUT_NATIVE.with_suffix(".json.tmp")
            tmp_n.write_text(json.dumps(out_native, indent=2) + "\n", encoding="utf-8")
            tmp_n.replace(OUT_NATIVE)
            print(f"Saved {OUT_NATIVE}")
        print("\nSummary — Wasm Release (clean / 1-line inc, pre-wasm-opt):")
        for k, v in wasm_targets.items():
            print(f"  {k.ljust(14)}: {v['cleanFullSec']:6.2f}s clean / {v['incremental1LineSec']:6.2f}s inc (+wasm-opt {v['wasmOptSec']:.2f}s)")
        print("Summary — Native arm64 Release (clean / 1-line inc):")
        for k, v in native_targets.items():
            print(f"  {k.ljust(18)}: {v['cleanFullSec']:6.2f}s clean / {v['incremental1LineSec']:6.2f}s inc")
    finally:
        cleanup_all()


if __name__ == "__main__":
    main()

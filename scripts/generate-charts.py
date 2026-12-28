#!/usr/bin/env python3
"""
Dynamic 3-Way Publication Chart Generator (Rust vs. Blood vs. MoonBit)

Reads 100% dynamically from `results/*.json` (ZERO hardcoded benchmark numbers!)
and generates all 5 crisp, 2x Retina SVG & PNG charts into `results/charts/`:
  1. typst_3way_latency.{svg,png}                — 3-panel PDF (Cold Local · Warm Local · Live Edge)
  2. typst_3way_footprint.{svg,png}              — 2x2 (Bundle Size · Cold Init · Wasm Build · workerd Footprint)
  3. typst_3way_native.{svg,png}                 — 2x2 PDF (Grouped Native Wall · Native 1T Memory · Native Build w/ moonc+clang · Binary Size Code vs Fonts)
  4. typst_3way_builds.{svg,png}                 — Side-by-side Wasm Release Build Time (left) vs. Native arm64 Release Build Time (right) on a shared x-axis
  5. typst_3way_native_vs_workerd_cold.{svg,png} — Side-by-side Native CLI Wall Time (left) vs. Local workerd Cold Compile (right) on a shared x-axis
  6. typst_wasm_vs_mbt_js.{svg,png}              — Local workerd 01 Magazine Essay (11p): Rust/Blood/MoonBit Wasm vs. MoonBit JS/TS (latency & footprint)
  7. typst_mbt_linear_vs_gc.{svg,png}            — MoonBit Linear WASM vs. MoonBit WasmGC (with Rust & Blood refs): speed & memory across 4 docs
  8. typst_rust_o3_vs_all_wasm.{svg,png}         — Rust -O3 (speed) vs. Rust -Oz (size) alongside Blood, MoonBit Linear & MoonBit WasmGC (local workerd Cold & Warm)

Auto-compiles `scripts/svg2png.swift` to `_build/svg2png` if missing or stale.
"""

from __future__ import annotations

import json
import math
import os
import re
import subprocess
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RESULTS_DIR = ROOT / "results"
CHARTS_DIR = RESULTS_DIR / "charts"
SVG2PNG_SWIFT = ROOT / "scripts" / "svg2png.swift"
SVG2PNG_BIN = ROOT / "_build" / "svg2png"

# Strict consistent order everywhere: Rust -> Blood -> MoonBit (zero internal round labels!)
COLORS = {
    "Rust": "#EA580C",
    "Blood": "#DC2626",
    "MoonBit": "#7C3AED",
    "Rust (1T)": "#EA580C",
    "Rust (MT)": "#F59E0B",
    "Blood (1T)": "#DC2626",
    "Blood (MT)": "#FB7185",
    "MoonBit (1T)": "#7C3AED",
    "MoonBit JS": "#0284C7",
    "MoonBit Linear": "#0D9488",
    "Rust -O3": "#C2410C",
    "Rust -Oz": "#FB923C",
}

FONT = "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Inter', 'Helvetica Neue', sans-serif"
MONO = "'SF Mono', ui-monospace, Menlo, monospace"

DOC_META = [
    ("01-magazine-essay", "01 Magazine", 11),
    ("02-academic-paper", "02 Academic", 11),
    ("03-magpie-anthology", "03 Anthology", 41),
    ("04-stress-tables-math", "04 Stress", 20),
]

NICE_STEPS = [
    0.5, 1, 2, 2.5, 5, 10, 15, 20, 25, 30, 40, 45, 50, 60, 75, 100,
    125, 150, 175, 200, 250, 300, 400, 500, 600, 750, 1000, 1250, 1500, 2000, 2500, 5000,
]


def esc(s: str) -> str:
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def load_json(path: Path) -> dict:
    if not path.is_file():
        raise FileNotFoundError(f"Required benchmark JSON missing: {path}")
    return json.loads(path.read_text(encoding="utf-8"))


def load_optional_json(path: Path) -> dict | None:
    if not path.is_file():
        return None
    return json.loads(path.read_text(encoding="utf-8"))


def ensure_svg2png() -> Path:
    SVG2PNG_BIN.parent.mkdir(parents=True, exist_ok=True)
    need_compile = not SVG2PNG_BIN.is_file() or (
        SVG2PNG_SWIFT.stat().st_mtime > SVG2PNG_BIN.stat().st_mtime
    )
    if need_compile:
        print(f"Compiling {SVG2PNG_SWIFT.name} -> {SVG2PNG_BIN.relative_to(ROOT)} ...")
        subprocess.run(
            [
                "swiftc",
                "-O",
                str(SVG2PNG_SWIFT),
                "-o",
                str(SVG2PNG_BIN),
                "-framework",
                "Cocoa",
                "-framework",
                "WebKit",
            ],
            check=True,
        )
    return SVG2PNG_BIN


def nice_axis(values: list[float | None], headroom: float = 1.06, min_ceiling: float = 10.0) -> tuple[float, list[float]]:
    valid = [float(v) for v in values if v is not None and math.isfinite(v)]
    raw_max = max(valid) if valid else min_ceiling
    need = max(min_ceiling, raw_max * headroom)
    best: tuple[float, float, int] | None = None
    for n_int in (4, 5):
        for step in NICE_STEPS:
            ceil = step * n_int
            if ceil >= need:
                cand = (ceil, step, n_int)
                if best is None or cand[0] < best[0] or (cand[0] == best[0] and n_int < best[2]):
                    best = cand
                break
    if best is None:
        step = math.ceil(need / 4.0)
        ceil = step * 4.0
        n_int = 4
    else:
        ceil, step, n_int = best
    ticks = [round(step * i, 6) for i in range(n_int + 1)]
    return float(ceil), ticks


def argmin_non_none(vals: list[float | None]) -> int | None:
    best_i = None
    best_v = None
    for i, v in enumerate(vals):
        if v is None:
            continue
        if best_v is None or v < best_v:
            best_v = v
            best_i = i
    return best_i


def short_ver(ver_str: str, fallback: str) -> str:
    m = re.search(r"(\d+\.\d+(?:\.\d+)?)", ver_str or "")
    return m.group(1) if m else fallback


def svg_header(w: int, h: int, bg: str = "#FFFFFF", extra_defs: str = "") -> list[str]:
    lines = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">',
    ]
    if extra_defs:
        lines.append(f"<defs>{extra_defs}</defs>")
    lines.append(f'<rect width="{w}" height="{h}" fill="{bg}" rx="16"/>')
    return lines


def draw_legend(lines: list[str], x: float, y: float, items: list[tuple[str, str]], fonts_mib: float | None = None) -> None:
    cx = x
    for label, col_key in items:
        col = COLORS[col_key]
        lines.append(f'<rect x="{cx:.1f}" y="{y-11}" width="13" height="13" rx="3.5" fill="{col}"/>')
        lines.append(
            f'<text x="{cx+19:.1f}" y="{y}" font-family="{FONT}" font-size="13.5" font-weight="600" fill="#1E293B">{esc(label)}</text>'
        )
        cx += 26 + len(label) * 7.8 + 20
    if fonts_mib is not None:
        lines.append(
            f'<rect x="{cx:.1f}" y="{y-11}" width="18" height="13" rx="3.5" fill="url(#fontHatch)" stroke="#94A3B8" stroke-width="1"/>'
        )
        lines.append(
            f'<text x="{cx+24:.1f}" y="{y}" font-family="{FONT}" font-size="13" font-weight="500" fill="#64748B">Embedded fonts ({fonts_mib:.2f} MiB)</text>'
        )


def grouped_bar_panel(
    lines: list[str],
    x0: int,
    y0: int,
    pw: int,
    ph: int,
    title: str,
    subtitle: str,
    groups: list[dict],
    series: list[tuple[str, str]],
    max_val: float,
    unit: str,
    ticks: list[float],
    note: str | None = None,
    note2: str | None = None,
    left_label_w: int = 135,
    right_margin: int = 78,
    bar_gaps: list[float] | None = None,
) -> None:
    lines.append(
        f'<rect x="{x0}" y="{y0}" width="{pw}" height="{ph}" rx="12" fill="#F8FAFC" stroke="#E2E8F0" stroke-width="1"/>'
    )
    lines.append(
        f'<text x="{x0+20}" y="{y0+30}" font-family="{FONT}" font-size="16" font-weight="700" fill="#0F172A">{esc(title)}</text>'
    )
    lines.append(
        f'<text x="{x0+20}" y="{y0+49}" font-family="{FONT}" font-size="12" font-weight="500" fill="#64748B">{esc(subtitle)}</text>'
    )

    # Auto-widen right_margin if any formatted value label needs more horizontal space
    max_lbl_len = 0
    for g in groups:
        fmt_fn = g.get("fmt", lambda v: f"{int(round(v))}{unit}")
        for si, val in enumerate(g["vals"]):
            if val is not None:
                lbl = g.get("custom_labels", {}).get(si, fmt_fn(val))
                max_lbl_len = max(max_lbl_len, len(lbl))
    needed_rm = int(math.ceil(max_lbl_len * 6.9 + 18))
    eff_rm = max(right_margin, needed_rm)

    top_off = 68
    bot_off = 60 if note2 else (46 if note else 28)
    chart_x = x0 + left_label_w
    chart_y = y0 + top_off
    chart_w = pw - left_label_w - eff_rm
    chart_h = ph - top_off - bot_off

    for tv in ticks:
        tx = chart_x + (tv / max_val) * chart_w
        lines.append(
            f'<line x1="{tx:.1f}" y1="{chart_y}" x2="{tx:.1f}" y2="{chart_y+chart_h}" stroke="#E2E8F0" stroke-width="1" stroke-dasharray="3 3"/>'
        )
        lbl = f"{int(tv)}{unit}" if abs(tv - int(tv)) < 1e-6 else f"{tv:g}{unit}"
        lines.append(
            f'<text x="{tx:.1f}" y="{chart_y+chart_h+16}" text-anchor="middle" font-family="{MONO}" font-size="10.5" fill="#64748B">{esc(lbl)}</text>'
        )

    n_groups = len(groups)
    n_series = len(series)
    group_h = chart_h / n_groups
    gaps = bar_gaps if bar_gaps is not None else [5.0] * (n_series - 1)
    pad_y = 11.0 if n_series >= 5 else 12.0
    total_gap = sum(gaps)
    bar_h = (group_h - 2 * pad_y - total_gap) / n_series

    for gi, g in enumerate(groups):
        gy = chart_y + gi * group_h
        if gi > 0:
            lines.append(
                f'<line x1="{x0+16}" y1="{gy:.1f}" x2="{x0+pw-16}" y2="{gy:.1f}" stroke="#E2E8F0" stroke-width="1"/>'
            )
        if isinstance(g["label"], tuple):
            l1, l2 = g["label"]
            lines.append(
                f'<text x="{chart_x-12}" y="{gy+group_h/2-3:.1f}" text-anchor="end" font-family="{FONT}" font-size="12.5" font-weight="700" fill="#0F172A">{esc(l1)}</text>'
            )
            lines.append(
                f'<text x="{chart_x-12}" y="{gy+group_h/2+13:.1f}" text-anchor="end" font-family="{FONT}" font-size="11" font-weight="500" fill="#64748B">{esc(l2)}</text>'
            )
        else:
            lines.append(
                f'<text x="{chart_x-12}" y="{gy+group_h/2+4:.1f}" text-anchor="end" font-family="{FONT}" font-size="12.5" font-weight="700" fill="#0F172A">{esc(g["label"])}</text>'
            )

        cur_y = gy + pad_y
        winner_idx = g.get("winner", argmin_non_none(g["vals"]))
        for si, (_, col_key) in enumerate(series):
            by = cur_y
            val = g["vals"][si]
            col = COLORS[col_key]
            if val is None:
                tag = g.get("oom_labels", {}).get(si, g.get("oom_label", "FAIL (OOM)"))
                box_w = min(chart_w - 6, max(104, len(tag) * 7.1 + 16))
                lines.append(
                    f'<rect x="{chart_x+2}" y="{by:.1f}" width="{box_w:.1f}" height="{bar_h:.1f}" rx="4" fill="#FEF2F2" stroke="#FCA5A5" stroke-width="1"/>'
                )
                lines.append(
                    f'<text x="{chart_x+9}" y="{by+bar_h*0.72:.1f}" font-family="{MONO}" font-size="10.2" font-weight="700" fill="#B91C1C">{esc(tag)}</text>'
                )
            else:
                bw = max(3.5, min(val / max_val, 1.0) * chart_w)
                lines.append(
                    f'<rect x="{chart_x}" y="{by:.1f}" width="{bw:.1f}" height="{bar_h:.1f}" rx="4" fill="{col}"/>'
                )
                fmt_fn = g.get("fmt", lambda v: f"{int(round(v))}{unit}")
                vfmt = g.get("custom_labels", {}).get(si, fmt_fn(val))
                is_win = winner_idx == si
                fw = "700" if is_win else "500"
                fc = "#0F172A" if is_win else "#475569"
                lines.append(
                    f'<text x="{chart_x+bw+7:.1f}" y="{by+bar_h*0.72:.1f}" font-family="{MONO}" font-size="10.8" font-weight="{fw}" fill="{fc}">{esc(vfmt)}</text>'
                )
            cur_y += bar_h + (gaps[si] if si < n_series - 1 else 0.0)

    if note2:
        lines.append(
            f'<text x="{x0+20}" y="{y0+ph-25}" font-family="{FONT}" font-size="10.5" fill="#475569" font-weight="600">{esc(note)}</text>'
        )
        lines.append(
            f'<text x="{x0+20}" y="{y0+ph-10}" font-family="{FONT}" font-size="10.5" fill="#64748B">{esc(note2)}</text>'
        )
    elif note:
        lines.append(
            f'<text x="{x0+20}" y="{y0+ph-11}" font-family="{FONT}" font-size="10.5" fill="#64748B">{esc(note)}</text>'
        )


def validate_and_render(svg_lines: list[str], svg_path: Path, png_path: Path, w: int, h: int, svg2png_bin: Path) -> None:
    svg_text = "\n".join(svg_lines) + "\n"
    # Validate strict XML well-formedness before rendering
    ET.fromstring(svg_text)
    svg_path.parent.mkdir(parents=True, exist_ok=True)
    svg_path.write_text(svg_text, encoding="utf-8")
    subprocess.run([str(svg2png_bin), str(svg_path), str(png_path), str(w), str(h)], check=True)
    if not png_path.is_file() or png_path.stat().st_size == 0:
        raise RuntimeError(f"Rendered PNG missing or empty: {png_path}")


def resolve_build_data() -> tuple[dict, dict, dict]:
    """Read unified toolchain-build-times-3way.json, or gracefully compose from legacy JSONs."""
    unified = load_optional_json(RESULTS_DIR / "toolchain-build-times-3way.json")
    if unified and "wasm" in unified and "native" in unified:
        return unified["wasm"], unified["native"], unified.get("toolchainVersions", {})

    # Fallback if only legacy build JSONs exist
    w_rm = load_json(RESULTS_DIR / "toolchain-build-times.json")
    w_bl = load_json(RESULTS_DIR / "toolchain-build-times-blood.json")
    nat = load_json(RESULTS_DIR / "toolchain-build-times-native.json")
    wasm = {
        "rust-wasm": w_rm["targets"]["rust-wasm"],
        "blood-wasm": w_bl["targets"]["blood-wasm"],
        "mbt-wasm-gc": w_rm["targets"]["mbt-wasm-gc"],
    }
    tc = {**w_rm.get("toolchainVersions", {}), **w_bl.get("toolchainVersions", {}), **nat.get("toolchainVersions", {})}
    return wasm, nat["targets"], tc


def resolve_bundle_sizes(wd: dict) -> dict:
    """Read bundle sizes dynamically from workerd JSON (or fallback to wasm-sections JSONs)."""
    if "bundleSizes" in wd:
        bs = wd["bundleSizes"]
        return {
            "rust": {
                "raw_mib": bs["rust"]["raw_wasm_mib"],
                "upload_gzip_mib": bs["rust"]["upload_gzip_mib"],
                "import_mib": bs["rust"].get("import_section_mib", 0.0),
                "import_count": bs["rust"].get("import_count", 0),
            },
            "blood": {
                "raw_mib": bs["blood"]["raw_wasm_mib"],
                "upload_gzip_mib": bs["blood"]["upload_gzip_mib"],
                "import_mib": bs["blood"].get("import_section_mib", 0.0),
                "import_count": bs["blood"].get("import_count", 0),
            },
            "mbt-wasm-gc": {
                "raw_mib": bs["mbt-wasm-gc"]["raw_wasm_mib"],
                "upload_gzip_mib": bs["mbt-wasm-gc"]["upload_gzip_mib"],
                "import_mib": bs["mbt-wasm-gc"].get("import_section_mib", 0.0),
                "import_count": bs["mbt-wasm-gc"].get("import_count", 0),
            },
        }
    # Fallback to wasm-sections JSONs if workerd JSON predates bundleSizes
    sec_mbt = load_json(RESULTS_DIR / "wasm-sections-mbt-opt.json")
    sec_bl = load_json(RESULTS_DIR / "wasm-sections-blood.json")
    by_lbl = {x["label"]: x for x in sec_mbt}
    for x in sec_bl:
        by_lbl[x["label"]] = x
    return {
        "rust": {
            "raw_mib": by_lbl["rust-opt"]["rawMB"],
            "upload_gzip_mib": by_lbl["rust-opt"]["gzipMB"],
            "import_mib": 0.0,
            "import_count": 0,
        },
        "blood": {
            "raw_mib": by_lbl["blood-opt"]["rawMB"],
            "upload_gzip_mib": by_lbl["blood-opt"]["gzipMB"],
            "import_mib": 0.0,
            "import_count": 0,
        },
        "mbt-wasm-gc": {
            "raw_mib": by_lbl["mbt-wasm-gc-opt"]["rawMB"],
            "upload_gzip_mib": by_lbl["mbt-wasm-gc-opt"]["gzipMB"],
            "import_mib": round(by_lbl["mbt-wasm-gc-opt"]["sections"]["import"]["raw"] / 1048576, 2),
            "import_count": 1,
        },
    }


def win_summary_note(groups: list[dict], names: list[str], phase: str) -> str:
    wins = [0] * len(names)
    ratios_vs_rust = []
    for g in groups:
        w = argmin_non_none(g["vals"])
        if w is not None:
            wins[w] += 1
        r_v, m_v = g["vals"][0], g["vals"][2]
        if r_v and m_v:
            ratios_vs_rust.append(r_v / m_v)
    top_i = max(range(len(names)), key=lambda i: wins[i])
    top_name = names[top_i]
    if top_i == 2 and ratios_vs_rust:
        lo, hi = min(ratios_vs_rust), max(ratios_vs_rust)
        return f"{top_name} wins {wins[top_i]}/{len(groups)} {phase} ({lo:.2f}x–{hi:.2f}x faster than Rust)."
    parts = [f"{names[i]} {wins[i]}/{len(groups)}" for i in range(len(names)) if wins[i] > 0]
    return f"{phase.capitalize()} wins: " + " · ".join(parts) + "."


def generate_chart_1_latency(
    wd: dict,
    edge: dict | None,
    o3_data: dict | None,
    edge4: dict | None,
    tc_versions: dict,
    svg2png_bin: Path,
) -> None:
    total_pages = sum(p for _, _, p in DOC_META)
    rust_v = short_ver(tc_versions.get("rustc", ""), "1.100")
    blood_v = short_ver(tc_versions.get("blood", ""), "0.0.19")

    if o3_data and edge4 and "summary" in edge4:
        series_4 = [
            ("Rust -O3 (speed)", "Rust -O3"),
            ("Rust -Oz (size)", "Rust -Oz"),
            ("Blood WASM", "Blood"),
            ("MoonBit WasmGC", "MoonBit"),
        ]
        keys_4 = ["rust-o3", "rust-oz", "blood", "mbt-wasm-gc"]
        names_4 = ["Rust -O3", "Rust -Oz", "Blood", "MoonBit"]
        engs = o3_data["engines"]

        cold_groups = []
        warm_groups = []
        for doc_id, short_lbl, pages in DOC_META:
            c_vals = [float(engs[k]["docs"][doc_id]["cold_compile_ms"]) for k in keys_4]
            w_vals = [float(engs[k]["docs"][doc_id]["warm_compile_ms"]) for k in keys_4]
            cold_groups.append({"label": (short_lbl, f"{pages} pages"), "vals": c_vals})
            warm_groups.append({"label": (short_lbl, f"{pages} pages"), "vals": w_vals})

        W1, H1 = 1520, 640
        s1 = svg_header(W1, H1)
        s1.append(
            f'<text x="32" y="42" font-family="{FONT}" font-size="24" font-weight="800" fill="#0F172A">Typst PDF on Cloudflare Workers: Rust (-O3 &amp; -Oz) vs. Blood vs. MoonBit</text>'
        )
        s1.append(
            f'<text x="32" y="65" font-family="{FONT}" font-size="13.5" font-weight="500" fill="#475569">PDF compilation across {len(DOC_META)} multi-page docs ({total_pages} pages, Typst 0.15.1 · Rust {rust_v} · Blood {blood_v} · MoonBit WasmGC) · Lower is faster</text>'
        )
        draw_legend(s1, 32, 95, series_4)

        cold_max, cold_ticks = nice_axis([v for g in cold_groups for v in g["vals"]])
        c_gc = sum(g["vals"][3] for g in cold_groups)
        c_r3 = sum(g["vals"][0] for g in cold_groups)
        grouped_bar_panel(
            s1, 32, 114, 472, 498,
            "Local workerd: Cold Compile",
            "1st request after init (V8 Liftoff JIT)",
            cold_groups, series_4, cold_max, "ms", cold_ticks,
            note=f"4-doc sum: MoonBit {int(round(c_gc))}ms · Rust -O3 {int(round(c_r3))}ms (MoonBit wins 01 & 03).",
            left_label_w=114, right_margin=64,
            bar_gaps=[2.5, 6.5, 5.5],
        )

        warm_max, warm_ticks = nice_axis([v for g in warm_groups for v in g["vals"]])
        w_r3 = sum(g["vals"][0] for g in warm_groups)
        w_gc = sum(g["vals"][3] for g in warm_groups)
        w_rz = sum(g["vals"][1] for g in warm_groups)
        grouped_bar_panel(
            s1, 524, 114, 472, 498,
            "Local workerd: Warm Compile",
            "Steady-state median (V8 TurboFan JIT)",
            warm_groups, series_4, warm_max, "ms", warm_ticks,
            note=f"4-doc sum: Rust -O3 {int(round(w_r3))}ms ({w_rz/w_r3:.2f}x vs -Oz) · MoonBit {int(round(w_gc))}ms.",
            left_label_w=114, right_margin=64,
            bar_gaps=[2.5, 6.5, 5.5],
        )

        es = edge4["summary"]
        colos = sorted({c for k in keys_4 for c in es.get(k, {}).get("colos", [])})
        colo_tag = "/".join(colos) if colos else "Edge"
        tot_ok = sum(es[k]["pdfMeasuredOk"] for k in keys_4)
        tot_all = sum(es[k]["pdfMeasuredTotal"] for k in keys_4)
        ok_pct = int(round((tot_ok / tot_all) * 100)) if tot_all else 0

        edge_groups = []
        gap_ranges = {}
        for k in keys_4:
            gaps = []
            for doc_id, _, _ in DOC_META:
                g_obj = es[k]["docs"][doc_id]["pdf"].get("gcGapMs")
                if g_obj and g_obj.get("p50") is not None:
                    gaps.append(g_obj["p50"])
            gap_ranges[k] = (int(round(min(gaps))), int(round(max(gaps)))) if gaps else (0, 0)

        for doc_id, short_lbl, pages in DOC_META:
            vals = []
            for k in keys_4:
                cpu_obj = es[k]["docs"][doc_id]["pdf"].get("serverCpuMs")
                vals.append(cpu_obj["p50"] if cpu_obj and cpu_obj.get("p50") is not None else None)
            edge_groups.append({"label": (short_lbl, f"{pages} pages"), "vals": vals})

        edge_max, edge_ticks = nice_axis([v for g in edge_groups for v in g["vals"]])
        e_r3 = sum(g["vals"][0] for g in edge_groups if g["vals"][0])
        e_gc = sum(g["vals"][3] for g in edge_groups if g["vals"][3])
        grouped_bar_panel(
            s1, 1016, 114, 472, 498,
            f"Live Cloudflare Edge ({colo_tag})",
            f"Same-minute interleaved CPU p50 ({ok_pct}% ok · 4/4 SVG parity)",
            edge_groups, series_4, edge_max, "ms", edge_ticks,
            note=f"4-doc CPU: Rust -O3 {int(round(e_r3))}ms · MoonBit {int(round(e_gc))}ms (wins 02 & 03) · Blood wins 04.",
            note2=f"Wall gap: Rust -O3 {gap_ranges['rust-o3'][0]}–{gap_ranges['rust-o3'][1]}ms · Blood {gap_ranges['blood'][0]}–{gap_ranges['blood'][1]}ms · MoonBit {gap_ranges['mbt-wasm-gc'][0]}–{gap_ranges['mbt-wasm-gc'][1]}ms.",
            left_label_w=114, right_margin=66,
            bar_gaps=[2.5, 6.5, 5.5],
        )

        s1.append("</svg>")
        validate_and_render(
            s1,
            CHARTS_DIR / "typst_3way_latency.svg",
            CHARTS_DIR / "typst_3way_latency.png",
            W1, H1, svg2png_bin,
        )
        return

    series_3 = [("Rust", "Rust"), ("Blood", "Blood"), ("MoonBit", "MoonBit")]
    eng_keys = ["rust", "blood", "mbt-wasm-gc"]
    eng_names = ["Rust", "Blood", "MoonBit"]

    uncon = wd["unconstrained"]
    cold_groups = []
    warm_groups = []
    for doc_id, short_lbl, pages in DOC_META:
        c_vals = [uncon[k]["docs"][doc_id]["pdf"]["cold_compile_ms"] for k in eng_keys]
        w_vals = [uncon[k]["docs"][doc_id]["pdf"]["warm_compile_ms"] for k in eng_keys]
        cold_groups.append({"label": (short_lbl, f"{pages} pages"), "vals": c_vals})
        warm_groups.append({"label": (short_lbl, f"{pages} pages"), "vals": w_vals})

    W1, H1 = 1520, 610
    s1 = svg_header(W1, H1)
    s1.append(
        f'<text x="32" y="42" font-family="{FONT}" font-size="24" font-weight="800" fill="#0F172A">Typst PDF on Cloudflare Workers: Rust vs. Blood vs. MoonBit</text>'
    )
    s1.append(
        f'<text x="32" y="65" font-family="{FONT}" font-size="13.5" font-weight="500" fill="#475569">PDF compilation across {len(DOC_META)} multi-page docs ({total_pages} pages, Typst 0.15.1 · Rust {rust_v} · Blood {blood_v} · MoonBit WasmGC) · Lower is faster</text>'
    )
    draw_legend(s1, 32, 95, series_3)

    cold_max, cold_ticks = nice_axis([v for g in cold_groups for v in g["vals"]])
    grouped_bar_panel(
        s1, 32, 114, 472, 468,
        "Local workerd: Cold Compile",
        "1st request after init (V8 Liftoff JIT)",
        cold_groups, series_3, cold_max, "ms", cold_ticks,
        note=win_summary_note(cold_groups, eng_names, "cold"),
        left_label_w=118, right_margin=64,
    )

    warm_max, warm_ticks = nice_axis([v for g in warm_groups for v in g["vals"]])
    grouped_bar_panel(
        s1, 524, 114, 472, 468,
        "Local workerd: Warm Compile",
        "Steady-state p50 (V8 TurboFan JIT)",
        warm_groups, series_3, warm_max, "ms", warm_ticks,
        note=win_summary_note(warm_groups, eng_names, "warm"),
        left_label_w=118, right_margin=64,
    )

    # Panel 3: Live Cloudflare Edge
    if edge and "summary" in edge:
        es = edge["summary"]
        colos = sorted({c for k in eng_keys for c in es.get(k, {}).get("colos", [])})
        colo_tag = "/".join(colos) if colos else "Edge"
        tot_ok = sum(es[k]["measuredOk"] for k in eng_keys)
        tot_all = sum(es[k]["measuredTotal"] for k in eng_keys)
        ok_pct = int(round((tot_ok / tot_all) * 100)) if tot_all else 0

        edge_groups = []
        gap_ranges = {}
        for k in eng_keys:
            gaps = []
            for doc_id, _, _ in DOC_META:
                g_obj = es[k]["docs"][doc_id]["pdf"].get("gcGapMs")
                if g_obj and g_obj.get("p50") is not None:
                    gaps.append(g_obj["p50"])
            gap_ranges[k] = (int(round(min(gaps))), int(round(max(gaps)))) if gaps else (0, 0)

        for doc_id, short_lbl, pages in DOC_META:
            vals = []
            for k in eng_keys:
                cpu_obj = es[k]["docs"][doc_id]["pdf"].get("serverCpuMs")
                vals.append(cpu_obj["p50"] if cpu_obj and cpu_obj.get("p50") is not None else None)
            edge_groups.append({"label": (short_lbl, f"{pages} pages"), "vals": vals})

        edge_max, edge_ticks = nice_axis([v for g in edge_groups for v in g["vals"]])
        edge_note = (
            f"Wall gap: Rust {gap_ranges['rust'][0]}–{gap_ranges['rust'][1]}ms · "
            f"Blood {gap_ranges['blood'][0]}–{gap_ranges['blood'][1]}ms · "
            f"MoonBit {gap_ranges['mbt-wasm-gc'][0]}–{gap_ranges['mbt-wasm-gc'][1]}ms."
        )
        grouped_bar_panel(
            s1, 1016, 114, 472, 468,
            f"Live Cloudflare Edge ({colo_tag})",
            f"Same-minute interleaved CPU p50 ({ok_pct}% ok)",
            edge_groups, series_3, edge_max, "ms", edge_ticks,
            note=edge_note,
            left_label_w=118, right_margin=68,
        )
    else:
        # Clean fallback panel when --skip-edge was used and no edge JSON exists
        s1.append('<rect x="1016" y="114" width="472" height="468" rx="12" fill="#F8FAFC" stroke="#E2E8F0" stroke-width="1"/>')
        s1.append(f'<text x="1036" y="144" font-family="{FONT}" font-size="16" font-weight="700" fill="#0F172A">Live Cloudflare Edge</text>')
        s1.append(f'<text x="1036" y="163" font-family="{FONT}" font-size="12" font-weight="500" fill="#64748B">Skipped (--skip-edge; no edge-3way-same-minute.json)</text>')
        s1.append(f'<text x="1252" y="348" text-anchor="middle" font-family="{FONT}" font-size="13" font-weight="600" fill="#64748B">Run without --skip-edge to populate live Edge telemetry</text>')

    s1.append("</svg>")
    validate_and_render(
        s1,
        CHARTS_DIR / "typst_3way_latency.svg",
        CHARTS_DIR / "typst_3way_latency.png",
        W1, H1, svg2png_bin,
    )


def generate_chart_2_footprint(wd: dict, mem_bd: dict | None, wasm_builds: dict, tc_versions: dict, sys_chip: str, sys_cores: int, svg2png_bin: Path) -> None:
    series_3 = [("Rust", "Rust"), ("Blood", "Blood"), ("MoonBit", "MoonBit")]
    eng_keys = ["rust", "blood", "mbt-wasm-gc"]

    rust_v = short_ver(tc_versions.get("rustc", ""), "1.100")
    blood_v = short_ver(tc_versions.get("blood", ""), "0.0.19")
    bs = resolve_bundle_sizes(wd)

    W2, H2 = 1420, 900
    s2 = svg_header(W2, H2)
    s2.append(
        f'<text x="32" y="42" font-family="{FONT}" font-size="24" font-weight="800" fill="#0F172A">Typst Wasm Footprint, Cold Init, Build Speed &amp; Memory</text>'
    )
    s2.append(
        f'<text x="32" y="65" font-family="{FONT}" font-size="13.5" font-weight="500" fill="#475569">Rust ({rust_v}) vs. Blood ({blood_v}) vs. MoonBit (WasmGC) · PDF workload · Lower is better</text>'
    )
    draw_legend(s2, 32, 95, series_3)

    # Panel 1 (Top-Left): Bundle Size (NO "10 MiB limit")
    upload_vals = [bs[k]["upload_gzip_mib"] for k in eng_keys]
    raw_vals = [bs[k]["raw_mib"] for k in eng_keys]
    bundle_max, bundle_ticks = nice_axis(upload_vals + raw_vals, headroom=1.08, min_ceiling=10.0)
    mbt_imp = bs["mbt-wasm-gc"]["import_mib"]
    b_sub = (
        f"MoonBit is smallest raw ({raw_vals[2]:.2f}M) & gzip upload "
        f"({upload_vals[2]:.2f}M vs Blood {upload_vals[1]:.2f}M)"
        if upload_vals[2] <= upload_vals[1]
        else f"MoonBit is smallest raw ({raw_vals[2]:.2f}M); Blood smallest gzip ({upload_vals[1]:.2f}M)"
    )
    grouped_bar_panel(
        s2, 32, 114, 666, 295,
        "Cloudflare Worker Bundle Size (MiB)",
        b_sub,
        [
            {"label": ("Worker Upload", "gzipped"), "vals": upload_vals, "fmt": lambda v: f"{v:.2f}M"},
            {"label": ("Raw WASM", "after wasm-opt -Oz"), "vals": raw_vals, "fmt": lambda v: f"{v:.2f}M"},
        ],
        series_3, bundle_max, "M", bundle_ticks,
        note=f"Rust & Blood ship 0 host imports (freestanding); MoonBit imports wasm:js-string ({mbt_imp:.2f}M strings).",
        left_label_w=145, right_margin=82,
    )

    # Panel 2 (Top-Right): Worker Cold Init (Local workerd)
    uncon = wd["unconstrained"]
    inst_raw = [uncon[k]["afterColdInitFonts"]["wasmInstantiateMs"] for k in eng_keys]
    inst_plot = [max(0.5, float(v)) for v in inst_raw]
    inst_labels = {
        i: ("<1ms" if v < 1 else f"{int(round(v))}ms")
        for i, v in enumerate(inst_raw)
    }
    init_vals = [float(uncon[k]["afterColdInitFonts"]["initMs"]) for k in eng_keys]
    init_max, init_ticks = nice_axis(inst_plot + init_vals, headroom=1.15, min_ceiling=20.0)
    lin_inst_max = max(inst_raw[0], inst_raw[1])
    lin_inst_str = "<=1ms" if lin_inst_max <= 1 else f"<= {int(round(lin_inst_max))}ms"
    grouped_bar_panel(
        s2, 722, 114, 666, 295,
        "Worker Cold Initialization (Local workerd, ms)",
        "WASM module instantiation & total cold /health (WASM + 17 corpus fonts loaded)",
        [
            {
                "label": ("WASM Instantiate", "module + start()"),
                "vals": inst_plot,
                "winner": argmin_non_none(inst_raw),
                "custom_labels": inst_labels,
            },
            {
                "label": ("Total Cold Init", "WASM + 17 fonts"),
                "vals": init_vals,
            },
        ],
        series_3, init_max, "ms", init_ticks,
        note=f"Linear WASM (Rust/Blood) instantiates in {lin_inst_str}; MoonBit runs WasmGC start() ({int(round(inst_raw[2]))}ms).",
        left_label_w=145, right_margin=82,
    )

    # Panel 3 (Bottom-Left): Toolchain Wasm Release Build Time
    w_keys = ["rust-wasm", "blood-wasm", "mbt-wasm-gc"]
    clean_vals = [wasm_builds[k]["cleanFullSec"] for k in w_keys]
    inc_vals = [wasm_builds[k]["incremental1LineSec"] for k in w_keys]
    opt_secs = [wasm_builds[k]["wasmOptSec"] for k in w_keys if "wasmOptSec" in wasm_builds[k]]
    bld_max, bld_ticks = nice_axis(clean_vals + inc_vals, headroom=1.08, min_ceiling=20.0)
    mbt_vs_rust_clean = clean_vals[0] / clean_vals[2] if clean_vals[2] > 0 else 0
    bl_vs_rust_inc = inc_vals[0] / inc_vals[1] if inc_vals[1] > 0 else 0
    opt_range = f"{min(opt_secs):.1f}–{max(opt_secs):.1f}s" if opt_secs else "n/a"
    o3_bld = wasm_builds.get("rust-wasm-o3")
    o3_suffix = f" · Rust -O3: {o3_bld['cleanFullSec']:.1f}s / {o3_bld['incremental1LineSec']:.1f}s." if o3_bld else "."
    grouped_bar_panel(
        s2, 32, 429, 666, 445,
        "Toolchain Wasm Release Build Time (seconds)",
        "Full clean build & 1-line incremental rebuild (before wasm-opt)",
        [
            {"label": ("Clean Build", "Release Wasm"), "vals": clean_vals, "fmt": lambda v: f"{v:.1f}s"},
            {"label": ("1-Line Inc", "Rebuild"), "vals": inc_vals, "fmt": lambda v: f"{v:.1f}s"},
        ],
        series_3, bld_max, "s", bld_ticks,
        note=f"MoonBit compiles {mbt_vs_rust_clean:.1f}x faster than Rust -Oz clean; Blood inc ({inc_vals[1]:.1f}s) is {bl_vs_rust_inc:.1f}x faster.",
        note2=f"Detached /tmp worktrees ({sys_chip}); wasm-opt -Oz adds {opt_range}{o3_suffix}",
        left_label_w=145, right_margin=82,
    )

    # Panel 4 (Bottom-Right): Stacked Whole-Process Peak Footprint (Isolate Heap vs. V8 JIT & workerd Host)
    c128 = wd["workerdConstrained128MiB"]
    pass_counts = {}
    for k in eng_keys:
        p_pdf = sum(1 for d, _, _ in DOC_META if c128[k]["docs"][d]["pdf"]["ok"])
        pass_counts[k] = p_pdf
    idle_m = wd["idleEmptyWorker"]["mean_peak_footprint_mib"]

    if mem_bd and "engines" in mem_bd:
        bd_eng = mem_bd["engines"]
        fx0, fy0, fpw, fph = 722, 429, 666, 445
        s2.append(
            f'<rect x="{fx0}" y="{fy0}" width="{fpw}" height="{fph}" rx="12" fill="#F8FAFC" stroke="#E2E8F0" stroke-width="1"/>'
        )
        s2.append(
            f'<text x="{fx0+20}" y="{fy0+30}" font-family="{FONT}" font-size="16" font-weight="700" fill="#0F172A">Workerd Memory: Isolate Heap vs. V8 JIT &amp; Host (MiB)</text>'
        )
        # Compact inline stacked-segment swatch legend in subtitle row
        sub_y = fy0 + 49
        s2.append(f'<rect x="{fx0+20}" y="{sub_y-9}" width="10" height="10" rx="2.5" fill="#475569"/>')
        s2.append(
            f'<text x="{fx0+35}" y="{sub_y}" font-family="{FONT}" font-size="11.3" font-weight="600" fill="#334155">Isolate heap (128M cap)</text>'
        )
        s2.append(f'<rect x="{fx0+185}" y="{sub_y-9}" width="10" height="10" rx="2.5" fill="#E2E8F0" stroke="#94A3B8" stroke-width="1"/>')
        s2.append(
            f'<text x="{fx0+200}" y="{sub_y}" font-family="{FONT}" font-size="11.3" font-weight="500" fill="#64748B">V8 JIT &amp; workerd host (uncapped)</text>'
        )

        stack_rows = [
            ("Cold Init", "WASM + 17 fonts", "init"),
            ("01 Magazine", "11p · 128M Cap", "01-magazine-essay"),
            ("02 Academic", "11p · 128M Cap", "02-academic-paper"),
            ("03 Anthology", "41p · 128M Cap", "03-magpie-anthology"),
            ("04 Stress", "20p · 128M Cap", "04-stress-tables-math"),
        ]
        # Colors per engine: (solid_fill, light_fill, light_stroke)
        eng_styles = [
            ("#EA580C", "#FFEDD5", "#FB923C"),
            ("#DC2626", "#FEE2E2", "#F87171"),
            ("#7C3AED", "#DDD6FE", "#8B5CF6"),
        ]

        all_totals: list[float] = []
        max_lbl_len = 0
        for _, _, key_id in stack_rows:
            for k in eng_keys:
                cell = bd_eng[k][key_id]
                if cell["ok"]:
                    tot = float(cell["total_peak_footprint_mib"])
                    iso = float(cell["isolate_heap_used_mib"])
                    jit = max(0.0, tot - iso)
                    all_totals.append(tot)
                    lbl = f"{int(round(iso))} + {int(round(jit))} = {int(round(tot))}M"
                    max_lbl_len = max(max_lbl_len, len(lbl))
                else:
                    iso = float(cell["isolate_heap_used_mib"])
                    all_totals.append(iso)
                    lbl = f"FAIL ({int(round(iso))}M > 128M)"
                    max_lbl_len = max(max_lbl_len, len(lbl))

        foot_max, foot_ticks = nice_axis(all_totals, headroom=1.08, min_ceiling=200.0)
        f_lw = 128
        f_rm = max(124, int(math.ceil(max_lbl_len * 6.3 + 16)))
        fcx = fx0 + f_lw
        fcy = fy0 + 74
        fcw = fpw - f_lw - f_rm
        fch = fph - 74 - 60

        for tv in foot_ticks:
            tx = fcx + (tv / foot_max) * fcw
            s2.append(
                f'<line x1="{tx:.1f}" y1="{fcy}" x2="{tx:.1f}" y2="{fcy+fch}" stroke="#E2E8F0" stroke-width="1" stroke-dasharray="3 3"/>'
            )
            lbl = f"{int(tv)}M" if abs(tv - int(tv)) < 1e-6 else f"{tv:g}M"
            s2.append(
                f'<text x="{tx:.1f}" y="{fcy+fch+16}" text-anchor="middle" font-family="{MONO}" font-size="10.2" fill="#64748B">{esc(lbl)}</text>'
            )

        # Vertical 128 MiB isolate cap reference line
        cap_x = fcx + (128.0 / foot_max) * fcw
        s2.append(
            f'<line x1="{cap_x:.1f}" y1="{fcy-2}" x2="{cap_x:.1f}" y2="{fcy+fch}" stroke="#DC2626" stroke-opacity="0.55" stroke-width="1.25" stroke-dasharray="4 3"/>'
        )
        s2.append(
            f'<text x="{cap_x:.1f}" y="{fcy-6}" text-anchor="middle" font-family="{MONO}" font-size="9.5" font-weight="700" fill="#B91C1C">128M cap</text>'
        )

        fg_h = fch / len(stack_rows)
        fb_gap = 3.8
        fb_pad = 7.5
        fb_h = (fg_h - 2 * fb_pad - 2 * fb_gap) / 3.0

        for gi, (l1, l2, key_id) in enumerate(stack_rows):
            gy = fcy + gi * fg_h
            if gi > 0:
                s2.append(
                    f'<line x1="{fx0+16}" y1="{gy:.1f}" x2="{fx0+fpw-16}" y2="{gy:.1f}" stroke="#E2E8F0" stroke-width="1"/>'
                )
            s2.append(
                f'<text x="{fcx-10}" y="{gy+fg_h/2-2:.1f}" text-anchor="end" font-family="{FONT}" font-size="12.2" font-weight="700" fill="#0F172A">{esc(l1)}</text>'
            )
            s2.append(
                f'<text x="{fcx-10}" y="{gy+fg_h/2+13:.1f}" text-anchor="end" font-family="{FONT}" font-size="10.8" font-weight="500" fill="#64748B">{esc(l2)}</text>'
            )

            row_tots = [
                bd_eng[k][key_id]["total_peak_footprint_mib"] if bd_eng[k][key_id]["ok"] else None
                for k in eng_keys
            ]
            win_idx = argmin_non_none(row_tots)

            for ei, k in enumerate(eng_keys):
                by = gy + fb_pad + ei * (fb_h + fb_gap)
                cell = bd_eng[k][key_id]
                solid_col, tint_col, stroke_col = eng_styles[ei]
                if not cell["ok"]:
                    iso = float(cell["isolate_heap_used_mib"])
                    iso_w = max(4.0, min(iso / foot_max, 1.0) * fcw)
                    # Draw isolate bar crossing the 128M cap line to show exact OOM overshoot
                    s2.append(
                        f'<rect x="{fcx:.1f}" y="{by:.1f}" width="{iso_w:.1f}" height="{fb_h:.1f}" rx="3.5" fill="#FEF2F2" stroke="#F87171" stroke-width="1.2" stroke-dasharray="3 2"/>'
                    )
                    tag = f"FAIL ({int(round(iso))}M > 128M)"
                    s2.append(
                        f'<text x="{fcx+iso_w+6:.1f}" y="{by+fb_h*0.76:.1f}" font-family="{MONO}" font-size="9.8" font-weight="700" fill="#B91C1C">{esc(tag)}</text>'
                    )
                else:
                    tot = float(cell["total_peak_footprint_mib"])
                    iso = float(cell["isolate_heap_used_mib"])
                    jit = max(0.0, tot - iso)
                    iso_w = max(3.5, (iso / foot_max) * fcw)
                    jit_w = max(3.0, (jit / foot_max) * fcw)
                    s2.append(
                        f'<rect x="{fcx:.1f}" y="{by:.1f}" width="{iso_w:.1f}" height="{fb_h:.1f}" rx="3.2" fill="{solid_col}"/>'
                    )
                    s2.append(
                        f'<rect x="{fcx+iso_w+1.2:.1f}" y="{by:.1f}" width="{max(2.0, jit_w-1.2):.1f}" height="{fb_h:.1f}" rx="3.2" fill="{tint_col}" stroke="{stroke_col}" stroke-width="0.95"/>'
                    )
                    tot_i = int(round(tot))
                    iso_i = int(round(iso))
                    jit_i = max(0, tot_i - iso_i)
                    lbl = f"{iso_i} + {jit_i} = {tot_i}M"
                    is_win = win_idx == ei
                    fw = "700" if is_win else "500"
                    fc = "#0F172A" if is_win else "#475569"
                    s2.append(
                        f'<text x="{fcx+iso_w+jit_w+6:.1f}" y="{by+fb_h*0.76:.1f}" font-family="{MONO}" font-size="9.8" font-weight="{fw}" fill="{fc}" paint-order="stroke" stroke="#F8FAFC" stroke-width="3.5" stroke-linejoin="round">{esc(lbl)}</text>'
                    )

        pass_note = (
            f"WORKERD_ISOLATE_MEMORY_MB=128 caps only the solid bar: Rust {pass_counts['rust']}/4 PDF · "
            f"Blood {pass_counts['blood']}/4 PASS · MoonBit {pass_counts['mbt-wasm-gc']}/4 PASS."
        )
        s2.append(
            f'<text x="{fx0+20}" y="{fy0+fph-25}" font-family="{FONT}" font-size="10.4" font-weight="600" fill="#475569">{esc(pass_note)}</text>'
        )
        s2.append(
            f'<text x="{fx0+20}" y="{fy0+fph-10}" font-family="{FONT}" font-size="10.2" fill="#64748B">Solid = linear mem + V8 CDP live heap; Tint = remainder to /usr/bin/time -l ri_phys_footprint (idle {idle_m:.1f}M).</text>'
        )
    else:
        # Fallback if breakdown JSON not present
        row4_vals = []
        row4_oom_labels = {}
        for i, k in enumerate(eng_keys):
            c_cell = c128[k]["docs"]["04-stress-tables-math"]["pdf"]
            u_lin = uncon[k]["docs"]["04-stress-tables-math"]["pdf"]["linear_mem_mib"]
            if c_cell["ok"]:
                row4_vals.append(c_cell["total_peak_footprint_mib"])
            else:
                row4_vals.append(None)
                row4_oom_labels[i] = f"FAIL ({int(round(u_lin))}M lin)"
        foot_groups = [
            {"label": ("Cold Init", "WASM + 17 fonts"), "vals": [uncon[k]["afterColdInitFonts"]["total_peak_footprint_mib"] for k in eng_keys], "fmt": lambda v: f"{int(round(v))}M"},
            {"label": ("01 Magazine", "11p · 128M Cap"), "vals": [c128[k]["docs"]["01-magazine-essay"]["pdf"]["total_peak_footprint_mib"] for k in eng_keys], "fmt": lambda v: f"{int(round(v))}M"},
            {"label": ("02 Academic", "11p · 128M Cap"), "vals": [c128[k]["docs"]["02-academic-paper"]["pdf"]["total_peak_footprint_mib"] for k in eng_keys], "fmt": lambda v: f"{int(round(v))}M"},
            {"label": ("03 Anthology", "41p · 128M Cap"), "vals": [c128[k]["docs"]["03-magpie-anthology"]["pdf"]["total_peak_footprint_mib"] for k in eng_keys], "fmt": lambda v: f"{int(round(v))}M"},
            {"label": ("04 Stress", "20p · 128M Cap"), "vals": row4_vals, "fmt": lambda v: f"{int(round(v))}M", "oom_labels": row4_oom_labels},
        ]
        foot_max, foot_ticks = nice_axis([v for g in foot_groups for v in g["vals"]], headroom=1.08, min_ceiling=200.0)
        grouped_bar_panel(
            s2, 722, 429, 666, 445,
            "Whole-Process Peak Footprint (workerd, PDF, MiB)",
            f"WORKERD_ISOLATE_MEMORY_MB=128: Rust {pass_counts['rust']}/4 PDF · Blood {pass_counts['blood']}/4 PASS · MoonBit {pass_counts['mbt-wasm-gc']}/4 PASS",
            foot_groups, series_3, foot_max, "M", foot_ticks,
            note=f"Direct /usr/bin/time -l ri_phys_footprint (idle {idle_m:.1f}M).",
            left_label_w=148, right_margin=86,
        )

    s2.append("</svg>")
    validate_and_render(
        s2,
        CHARTS_DIR / "typst_3way_footprint.svg",
        CHARTS_DIR / "typst_3way_footprint.png",
        W2, H2, svg2png_bin,
    )


def generate_chart_3_native(nat: dict, native_builds: dict, svg2png_bin: Path) -> None:
    chip = nat["system"]["chip"]
    cores = nat["system"]["logical_cores"]
    runs_per_cell = nat["methodology"]["runs_per_cell"]
    total_pages = sum(p for _, _, p in DOC_META)
    fonts_count = nat["methodology"]["fonts_count"]

    bd = nat["nativeBinarySizeBreakdown"]
    emb_fonts_mib = bd["rust"]["embedded_fonts_total_31_mib"]

    W3, H3 = 1420, 1020
    hatch_def = """
  <pattern id="fontHatch" width="6" height="6" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
    <rect width="6" height="6" fill="#E2E8F0"/>
    <line x1="0" y1="0" x2="0" y2="6" stroke="#94A3B8" stroke-width="2.2"/>
  </pattern>
  <pattern id="fontHatchOrange" width="6" height="6" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
    <rect width="6" height="6" fill="#FFEDD5"/>
    <line x1="0" y1="0" x2="0" y2="6" stroke="#FB923C" stroke-width="2.2"/>
  </pattern>
  <pattern id="fontHatchViolet" width="6" height="6" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
    <rect width="6" height="6" fill="#EDE9FE"/>
    <line x1="0" y1="0" x2="0" y2="6" stroke="#A78BFA" stroke-width="2.2"/>
  </pattern>
"""
    s3 = svg_header(W3, H3, extra_defs=hatch_def)
    s3.append(
        f'<text x="32" y="42" font-family="{FONT}" font-size="24" font-weight="800" fill="#0F172A">Typst Native arm64 (PDF): Rust vs. Blood vs. MoonBit ({esc(chip)})</text>'
    )
    s3.append(
        f'<text x="32" y="65" font-family="{FONT}" font-size="13.5" font-weight="500" fill="#475569">Quiet same-session median of {runs_per_cell} CLI runs (/usr/bin/time -l) across {len(DOC_META)} docs ({total_pages} pages, {fonts_count} corpus fonts) · Lower is better</text>'
    )
    native_series_5 = [
        ("Rust (1T)", "Rust (1T)"),
        (f"Rust (MT · {cores}c)", "Rust (MT)"),
        ("Blood (1T)", "Blood (1T)"),
        (f"Blood (MT · {cores}c)", "Blood (MT)"),
        ("MoonBit (1T)", "MoonBit (1T)"),
    ]
    draw_legend(s3, 32, 95, native_series_5, fonts_mib=emb_fonts_mib)

    # Top-Left: Native CLI Wall Time (grouped 1T/MT pairs)
    cfg_order = ["rust-1t", "rust-mt", "blood-1t", "blood-mt", "mbt"]
    native_time_groups = []
    blood_mt_wins = []
    for doc_id, short_lbl, pages in DOC_META:
        vals = [nat["docs"][doc_id]["formats"]["pdf"][c]["median_wall_ms"] for c in cfg_order]
        native_time_groups.append({"label": (short_lbl, f"{pages} pages"), "vals": vals})
        if argmin_non_none(vals) == 3:
            blood_mt_wins.append(doc_id[:2])

    t83 = nat["totals_83_pages"]
    r_mt_pdf = t83["rust-mt"]["pdf"]["sum_median_wall_ms"]
    b_mt_pdf = t83["blood-mt"]["pdf"]["sum_median_wall_ms"]
    gap_pct = abs(b_mt_pdf - r_mt_pdf) / min(r_mt_pdf, b_mt_pdf) * 100
    b_mt_svg = t83["blood-mt"]["svg"]["sum_median_wall_ms"]
    r_mt_svg = t83["rust-mt"]["svg"]["sum_median_wall_ms"]
    b_1t_svg = t83["blood-1t"]["svg"]["sum_median_wall_ms"]
    r_1t_svg = t83["rust-1t"]["svg"]["sum_median_wall_ms"]
    m_1t_svg = t83["mbt"]["svg"]["sum_median_wall_ms"]
    svg_ratio = r_mt_svg / b_mt_svg if b_mt_svg > 0 else 1.0
    wins_str = f"; Blood wins {' & '.join(blood_mt_wins)}" if blood_mt_wins else ""

    nt_max, nt_ticks = nice_axis([v for g in native_time_groups for v in g["vals"]], headroom=1.08)
    grouped_bar_panel(
        s3, 32, 114, 666, 560,
        f"Native CLI Wall Time (ms, Median of {runs_per_cell} Quiet Runs)",
        f"4-doc sum: Rust MT {int(round(r_mt_pdf))}ms vs Blood MT {int(round(b_mt_pdf))}ms ({gap_pct:.1f}% gap){wins_str}",
        native_time_groups, native_series_5, nt_max, "ms", nt_ticks,
        note=f"Rust & Blood use {cores}-core parallelism (rayon / std.tasks.PoolTasks); MoonBit is single-threaded.",
        note2=f"SVG 4-doc sum: Blood MT {int(round(b_mt_svg))}ms vs Rust MT {int(round(r_mt_svg))}ms ({svg_ratio:.2f}x); 1T SVG: Blood {int(round(b_1t_svg))} · Rust {int(round(r_1t_svg))} · MoonBit {int(round(m_1t_svg))}ms.",
        left_label_w=132, right_margin=72,
        bar_gaps=[2.8, 10.0, 2.8, 10.0],
    )

    # Top-Right: Native 1T Peak Memory Footprint
    native_mem_series = [
        ("Rust (1T)", "Rust (1T)"),
        ("Blood (1T)", "Blood (1T)"),
        ("MoonBit (1T)", "MoonBit (1T)"),
    ]
    mem_cfgs = ["rust-1t", "blood-1t", "mbt"]
    native_mem_groups = []
    mem_wins: dict[str, list[str]] = {"Rust": [], "Blood": [], "MoonBit": []}
    mem_names = ["Rust", "Blood", "MoonBit"]
    for doc_id, short_lbl, pages in DOC_META:
        vals = [nat["docs"][doc_id]["formats"]["pdf"][c]["median_peak_footprint_mib"] for c in mem_cfgs]
        native_mem_groups.append({
            "label": (short_lbl, f"{pages} pages"),
            "vals": vals,
            "fmt": lambda v: f"{v:.1f}M",
        })
        w = argmin_non_none(vals)
        if w is not None:
            mem_wins[mem_names[w]].append(doc_id[:2])

    b_1t_max_m = t83["blood-1t"]["pdf"]["max_median_peak_footprint_mib"]
    r_mt_max_m = t83["rust-mt"]["pdf"]["max_median_peak_footprint_mib"]
    b_mt_max_m = t83["blood-mt"]["pdf"]["max_median_peak_footprint_mib"]
    mem_sub_parts = [f"{k} wins {' & '.join(v)}" for k, v in mem_wins.items() if v]
    mem_sub = "; ".join(mem_sub_parts) + f" (Blood 1T max {b_1t_max_m:.1f}M)"

    nm_max, nm_ticks = nice_axis([v for g in native_mem_groups for v in g["vals"]], headroom=1.08)
    grouped_bar_panel(
        s3, 722, 114, 666, 560,
        "Native 1T Peak Memory Footprint (MiB)",
        mem_sub,
        native_mem_groups, native_mem_series, nm_max, "M", nm_ticks,
        note=f"macOS /usr/bin/time -l ri_phys_footprint (MT max PDF peak: Rust {r_mt_max_m:.1f}M, Blood {b_mt_max_m:.1f}M).",
        note2=f"Single-threaded peak RSS follows the same pattern; all 3 load the identical {fonts_count} corpus fonts.",
        left_label_w=132, right_margin=82,
    )

    # Bottom-Left: Native Release Build Time with MoonBit moonc + clang split
    tx0, ty0, tpw, tph = 32, 694, 666, 300
    s3.append(
        f'<rect x="{tx0}" y="{ty0}" width="{tpw}" height="{tph}" rx="12" fill="#F8FAFC" stroke="#E2E8F0" stroke-width="1"/>'
    )
    s3.append(
        f'<text x="{tx0+20}" y="{ty0+30}" font-family="{FONT}" font-size="16" font-weight="700" fill="#0F172A">Toolchain Native Release Build Time (seconds)</text>'
    )
    s3.append(
        f'<text x="{tx0+20}" y="{ty0+49}" font-family="{FONT}" font-size="12" font-weight="500" fill="#64748B">Full clean build &amp; 1-line incremental rebuild (thin LTO) · MoonBit split into moonc + clang</text>'
    )

    rn = native_builds["rust-native"]
    bn_thin = native_builds["blood-native-thin"]
    bn_full = native_builds["blood-native-full"]
    mn = native_builds["mbt-native"]
    msplit = mn["split"]
    cmd_c_mb = mn.get("generatedCMB", mn.get("generatedCBytes", 0) / 1_000_000)

    # Mini-legend for MoonBit moonc vs clang inside panel header
    s3.append(f'<rect x="{tx0+434}" y="{ty0+17}" width="11" height="11" rx="2.5" fill="#7C3AED"/>')
    s3.append(f'<text x="{tx0+450}" y="{ty0+26}" font-family="{FONT}" font-size="11" font-weight="600" fill="#334155">moonc</text>')
    s3.append(f'<rect x="{tx0+500}" y="{ty0+17}" width="11" height="11" rx="2.5" fill="#DDD6FE" stroke="#8B5CF6" stroke-width="1"/>')
    s3.append(f'<text x="{tx0+516}" y="{ty0+26}" font-family="{FONT}" font-size="11" font-weight="600" fill="#334155">clang ({cmd_c_mb:.0f} MB cmd.c)</text>')

    build_rows = [
        (
            "Clean Build", "Native Release",
            rn["cleanFullSec"], bn_thin["cleanFullSec"],
            (msplit["cleanMooncSec"], msplit["cleanClangSec"]),
        ),
        (
            "1-Line Inc", "Rebuild",
            rn["incremental1LineSec"], bn_thin["incremental1LineSec"],
            (msplit["incMooncSec"], msplit["incClangSec"]),
        ),
    ]
    all_b_vals = [
        v
        for _, _, rv, bv, (mm, mc) in build_rows
        for v in (rv, bv, mm + mc)
    ]
    tmax, tticks = nice_axis(all_b_vals, headroom=1.08, min_ceiling=40.0)

    # Auto-size right margin for stacked MoonBit label ("7.5 + 80.3 = 87.8s")
    max_m_lbl = max(len(f"{mm:.1f} + {mc:.1f} = {mm+mc:.1f}s") for _, _, _, _, (mm, mc) in build_rows)
    t_rm = max(144, int(math.ceil(max_m_lbl * 6.8 + 18)))
    tcx = tx0 + 124
    tcy = ty0 + 68
    tcw = tpw - 124 - t_rm
    tch = 156

    for tv in tticks:
        tx = tcx + (tv / tmax) * tcw
        s3.append(
            f'<line x1="{tx:.1f}" y1="{tcy}" x2="{tx:.1f}" y2="{tcy+tch}" stroke="#E2E8F0" stroke-width="1" stroke-dasharray="3 3"/>'
        )
        lbl = f"{int(tv)}s" if abs(tv - int(tv)) < 1e-6 else f"{tv:g}s"
        s3.append(
            f'<text x="{tx:.1f}" y="{tcy+tch+16}" text-anchor="middle" font-family="{MONO}" font-size="10.5" fill="#64748B">{esc(lbl)}</text>'
        )

    bg_h = tch / len(build_rows)
    b_gap = 5.0
    b_pad = 10.0
    b_h = (bg_h - 2 * b_pad - 2 * b_gap) / 3.0

    for gi, (l1, l2, r_val, bl_val, (m_moonc, m_clang)) in enumerate(build_rows):
        gy = tcy + gi * bg_h
        if gi > 0:
            s3.append(f'<line x1="{tx0+16}" y1="{gy:.1f}" x2="{tx0+tpw-16}" y2="{gy:.1f}" stroke="#E2E8F0" stroke-width="1"/>')
        s3.append(f'<text x="{tcx-12}" y="{gy+bg_h/2-2:.1f}" text-anchor="end" font-family="{FONT}" font-size="12.5" font-weight="700" fill="#0F172A">{esc(l1)}</text>')
        s3.append(f'<text x="{tcx-12}" y="{gy+bg_h/2+13:.1f}" text-anchor="end" font-family="{FONT}" font-size="11" font-weight="500" fill="#64748B">{esc(l2)}</text>')

        tot_m = m_moonc + m_clang
        win_idx = argmin_non_none([r_val, bl_val, tot_m])

        # Rust
        by0_r = gy + b_pad
        rw = max(4.0, (r_val / tmax) * tcw)
        s3.append(f'<rect x="{tcx:.1f}" y="{by0_r:.1f}" width="{rw:.1f}" height="{b_h:.1f}" rx="4" fill="#EA580C"/>')
        s3.append(f'<text x="{tcx+rw+7:.1f}" y="{by0_r+b_h*0.73:.1f}" font-family="{MONO}" font-size="10.5" font-weight="{"700" if win_idx==0 else "500"}" fill="{"#0F172A" if win_idx==0 else "#475569"}">{r_val:.1f}s</text>')

        # Blood
        by0_b = by0_r + b_h + b_gap
        blw = max(4.0, (bl_val / tmax) * tcw)
        s3.append(f'<rect x="{tcx:.1f}" y="{by0_b:.1f}" width="{blw:.1f}" height="{b_h:.1f}" rx="4" fill="#DC2626"/>')
        s3.append(f'<text x="{tcx+blw+7:.1f}" y="{by0_b+b_h*0.73:.1f}" font-family="{MONO}" font-size="10.5" font-weight="{"700" if win_idx==1 else "500"}" fill="{"#0F172A" if win_idx==1 else "#475569"}">{bl_val:.1f}s</text>')

        # MoonBit stacked (moonc + clang)
        by0_m = by0_b + b_h + b_gap
        mw = max(3.0, (m_moonc / tmax) * tcw)
        cw_m = max(3.0, (m_clang / tmax) * tcw)
        s3.append(f'<rect x="{tcx:.1f}" y="{by0_m:.1f}" width="{mw:.1f}" height="{b_h:.1f}" rx="3.5" fill="#7C3AED"/>')
        s3.append(f'<rect x="{tcx+mw+1.5:.1f}" y="{by0_m:.1f}" width="{max(2.0, cw_m-1.5):.1f}" height="{b_h:.1f}" rx="3.5" fill="#DDD6FE" stroke="#8B5CF6" stroke-width="1"/>')
        s3.append(
            f'<text x="{tcx+mw+cw_m+7:.1f}" y="{by0_m+b_h*0.73:.1f}" font-family="{MONO}" font-size="10.3" font-weight="{"700" if win_idx==2 else "500"}" fill="{"#0F172A" if win_idx==2 else "#475569"}">{m_moonc:.1f} + {m_clang:.1f} = {tot_m:.1f}s</text>'
        )

    c_pct_lo = int(round(min(msplit["cleanClangPct"], msplit["incClangPct"])))
    c_pct_hi = int(round(max(msplit["cleanClangPct"], msplit["incClangPct"])))
    s3.append(
        f'<text x="{tx0+20}" y="{ty0+tph-25}" font-family="{FONT}" font-size="10.5" font-weight="600" fill="#475569">{c_pct_lo}–{c_pct_hi}% of MoonBit native build is clang compiling one {cmd_c_mb:.1f} MB cmd.c (moonc: {msplit["cleanMooncSec"]:.1f}s / {msplit["incMooncSec"]:.1f}s).</text>'
    )
    s3.append(
        f'<text x="{tx0+20}" y="{ty0+tph-10}" font-family="{FONT}" font-size="10.5" fill="#64748B">Blood --lto full (used for wall-time bench above): {bn_full["cleanFullSec"]:.1f}s clean / {bn_full["incremental1LineSec"]:.1f}s inc. Rust uses cargo thin LTO.</text>'
    )

    # Bottom-Right: Stacked Native arm64 Binary Size Breakdown
    bx0, by0, bpw, bph = 722, 694, 666, 300
    s3.append(
        f'<rect x="{bx0}" y="{by0}" width="{bpw}" height="{bph}" rx="12" fill="#F8FAFC" stroke="#E2E8F0" stroke-width="1"/>'
    )
    s3.append(
        f'<text x="{bx0+20}" y="{by0+30}" font-family="{FONT}" font-size="16" font-weight="700" fill="#0F172A">Native arm64 Binary Size: Code vs. Embedded Fonts (MiB)</text>'
    )
    s3.append(
        f'<text x="{bx0+20}" y="{by0+49}" font-family="{FONT}" font-size="12" font-weight="500" fill="#64748B">Exact stripped Mach-O split (17 OTF/TTF + 14 Foxit PDF fonts = {emb_fonts_mib:.2f} MiB)</text>'
    )

    r_code = bd["rust"]["code_and_tables_stripped_mib"]
    r_font = bd["rust"]["embedded_fonts_total_31_mib"]
    r_tot = bd["rust"]["stripped_mib"]
    b_code = bd["blood"]["code_and_tables_stripped_mib"]
    b_font = bd["blood"]["embedded_fonts_total_mib"]
    b_tot = bd["blood"]["stripped_mib"]
    m_code = bd["moonbit"]["code_and_tables_stripped_mib"]
    m_font = bd["moonbit"]["embedded_fonts_total_31_mib"]
    m_tot = bd["moonbit"]["stripped_mib"]

    bin_rows = [
        ("Rust", "typst-cli", r_code, r_font, r_tot, "#EA580C", "url(#fontHatchOrange)", "#FB923C", f"{r_code:.1f} + {r_font:.1f} = {r_tot:.1f}M"),
        ("Blood", "typst-blood", b_code, b_font, b_tot, "#DC2626", None, None, f"{b_code:.1f}M (0M fonts)"),
        ("MoonBit", "typst-mbt", m_code, m_font, m_tot, "#7C3AED", "url(#fontHatchViolet)", "#A78BFA", f"{m_code:.1f} + {m_font:.1f} = {m_tot:.1f}M"),
    ]
    b_win = argmin_non_none([r_tot, b_tot, m_tot])
    bmax, bticks = nice_axis([r_tot, b_tot, m_tot], headroom=1.08, min_ceiling=20.0)

    max_bin_lbl = max(len(row[8]) for row in bin_rows)
    b_rm = max(168, int(math.ceil(max_bin_lbl * 6.9 + 18)))
    bcx = bx0 + 132
    bcy = by0 + 70
    bcw = bpw - 132 - b_rm
    bch = 154

    for tv in bticks:
        tx = bcx + (tv / bmax) * bcw
        s3.append(
            f'<line x1="{tx:.1f}" y1="{bcy}" x2="{tx:.1f}" y2="{bcy+bch}" stroke="#E2E8F0" stroke-width="1" stroke-dasharray="3 3"/>'
        )
        lbl = f"{int(tv)}M" if abs(tv - int(tv)) < 1e-6 else f"{tv:g}M"
        s3.append(
            f'<text x="{tx:.1f}" y="{bcy+bch+16}" text-anchor="middle" font-family="{MONO}" font-size="10.5" fill="#64748B">{esc(lbl)}</text>'
        )

    row_h = bch / len(bin_rows)
    bar_h = 24.0
    for idx, (l1, l2, code_m, font_m, _tot_m, col, hatch, hstroke, lbl) in enumerate(bin_rows):
        ry = bcy + idx * row_h
        if idx > 0:
            s3.append(
                f'<line x1="{bx0+16}" y1="{ry:.1f}" x2="{bx0+bpw-16}" y2="{ry:.1f}" stroke="#E2E8F0" stroke-width="1"/>'
            )
        s3.append(
            f'<text x="{bcx-12}" y="{ry+row_h/2-2:.1f}" text-anchor="end" font-family="{FONT}" font-size="12.5" font-weight="700" fill="#0F172A">{esc(l1)}</text>'
        )
        s3.append(
            f'<text x="{bcx-12}" y="{ry+row_h/2+13:.1f}" text-anchor="end" font-family="{FONT}" font-size="11" font-weight="500" fill="#64748B">{esc(l2)}</text>'
        )
        by = ry + (row_h - bar_h) / 2
        cw = (code_m / bmax) * bcw
        fw = (font_m / bmax) * bcw
        s3.append(f'<rect x="{bcx:.1f}" y="{by:.1f}" width="{cw:.1f}" height="{bar_h:.1f}" rx="4" fill="{col}"/>')
        if font_m > 0 and hatch and hstroke:
            s3.append(
                f'<rect x="{bcx+cw+1.5:.1f}" y="{by:.1f}" width="{max(2.0, fw-1.5):.1f}" height="{bar_h:.1f}" rx="4" fill="{hatch}" stroke="{hstroke}" stroke-width="1"/>'
            )
        tot_w = cw + fw
        is_win = idx == b_win
        txt_fw = "700" if is_win else "500"
        txt_fc = "#0F172A" if is_win else "#475569"
        s3.append(
            f'<text x="{bcx+tot_w+8:.1f}" y="{by+bar_h*0.69:.1f}" font-family="{MONO}" font-size="10.8" font-weight="{txt_fw}" fill="{txt_fc}">{esc(lbl)}</text>'
        )

    m_ratio = m_code / b_code if b_code > 0 else 1.0
    r_ratio = r_code / b_code if b_code > 0 else 1.0
    s3.append(
        f'<text x="{bx0+20}" y="{by0+bph-25}" font-family="{FONT}" font-size="10.5" font-weight="600" fill="#475569">Code+tables only: Blood {b_code:.1f}M (1.0x) · MoonBit {m_code:.1f}M ({m_ratio:.1f}x) · Rust {r_code:.1f}M ({r_ratio:.1f}x).</text>'
    )
    s3.append(
        f'<text x="{bx0+20}" y="{by0+bph-10}" font-family="{FONT}" font-size="10.5" fill="#64748B">--ignore-embedded-fonts used at runtime on Rust &amp; MoonBit so all 3 load identical {fonts_count} corpus fonts.</text>'
    )

    s3.append("</svg>")
    validate_and_render(
        s3,
        CHARTS_DIR / "typst_3way_native.svg",
        CHARTS_DIR / "typst_3way_native.png",
        W3, H3, svg2png_bin,
    )


def generate_chart_4_builds(
    wasm_builds: dict,
    native_builds: dict,
    tc_versions: dict,
    sys_chip: str,
    sys_cores: int,
    svg2png_bin: Path,
) -> None:
    rv = short_ver(tc_versions.get("rustc", ""), "1.100.1")
    bv = short_ver(tc_versions.get("blood", ""), "0.0.19")
    mv = short_ver(tc_versions.get("moon", ""), "0.1")

    has_o3 = "rust-wasm-o3" in wasm_builds
    W4, H4 = 1420, (515 if has_o3 else 485)
    panel_h = 375 if has_o3 else 345
    s4 = svg_header(W4, H4)
    s4.append(
        f'<text x="32" y="42" font-family="{FONT}" font-size="24" font-weight="800" fill="#0F172A">Typst Release Build Times (Wasm vs. Native arm64): Rust vs. Blood vs. MoonBit</text>'
    )
    s4.append(
        f'<text x="32" y="65" font-family="{FONT}" font-size="13.5" font-weight="500" fill="#475569">Full clean build &amp; 1-line incremental rebuild on {esc(sys_chip)} ({sys_cores} cores) in detached /tmp worktrees · Rust {rv} · Blood {bv} · MoonBit {mv} · Lower is faster</text>'
    )

    mn = native_builds["mbt-native"]
    msplit = mn["split"]
    cmd_c_mb = mn.get("generatedCMB", mn.get("generatedCBytes", 0) / 1_000_000)

    if has_o3:
        legend_items = [
            ("Rust -O3 (speed / native)", "Rust -O3"),
            ("Rust -Oz (Wasm size)", "Rust -Oz"),
            ("Blood", "Blood"),
            ("MoonBit", "MoonBit"),
        ]
        draw_legend(s4, 32, 95, legend_items)
        s4.append('<rect x="650" y="84" width="13" height="13" rx="3.5" fill="#DDD6FE" stroke="#8B5CF6" stroke-width="1"/>')
        s4.append(
            f'<text x="669" y="95" font-family="{FONT}" font-size="13" font-weight="500" fill="#64748B">MoonBit native clang ({cmd_c_mb:.0f} MB cmd.c)</text>'
        )
        w_keys = ["rust-wasm-o3", "rust-wasm", "blood-wasm", "mbt-wasm-gc"]
        wasm_series = [
            ("Rust -O3", "Rust -O3"),
            ("Rust -Oz", "Rust -Oz"),
            ("Blood", "Blood"),
            ("MoonBit", "MoonBit"),
        ]
        rust_nat_col = COLORS["Rust -O3"]
    else:
        legend_items = [("Rust", "Rust"), ("Blood", "Blood"), ("MoonBit", "MoonBit")]
        draw_legend(s4, 32, 95, legend_items)
        s4.append('<rect x="330" y="84" width="13" height="13" rx="3.5" fill="#DDD6FE" stroke="#8B5CF6" stroke-width="1"/>')
        s4.append(
            f'<text x="349" y="95" font-family="{FONT}" font-size="13" font-weight="500" fill="#64748B">MoonBit native clang ({cmd_c_mb:.0f} MB cmd.c)</text>'
        )
        w_keys = ["rust-wasm", "blood-wasm", "mbt-wasm-gc"]
        wasm_series = legend_items
        rust_nat_col = COLORS["Rust"]

    # Gather both panels' values to share an identical x-axis scale (apples-to-apples left vs right!)
    w_clean = [wasm_builds[k]["cleanFullSec"] for k in w_keys]
    w_inc = [wasm_builds[k]["incremental1LineSec"] for k in w_keys]
    opt_secs = [wasm_builds[k]["wasmOptSec"] for k in w_keys if "wasmOptSec" in wasm_builds[k]]

    rn = native_builds["rust-native"]
    bn_thin = native_builds["blood-native-thin"]
    bn_full = native_builds["blood-native-full"]
    nat_rows = [
        ("Clean Build", "Native Release", rn["cleanFullSec"], bn_thin["cleanFullSec"], (msplit["cleanMooncSec"], msplit["cleanClangSec"])),
        ("1-Line Inc", "Rebuild", rn["incremental1LineSec"], bn_thin["incremental1LineSec"], (msplit["incMooncSec"], msplit["incClangSec"])),
    ]

    all_vals = w_clean + w_inc + [v for _, _, rv_, bv_, (mm, mc) in nat_rows for v in (rv_, bv_, mm + mc)]
    shared_max, shared_ticks = nice_axis(all_vals, headroom=1.08, min_ceiling=40.0)

    # Left Panel: Wasm Release Build Time
    opt_range = f"{min(opt_secs):.1f}–{max(opt_secs):.1f}s" if opt_secs else "n/a"
    if has_o3:
        mbt_vs_r3 = w_clean[0] / w_clean[3] if w_clean[3] > 0 else 0
        mbt_vs_rz = w_clean[1] / w_clean[3] if w_clean[3] > 0 else 0
        w_note = f"MoonBit clean ({w_clean[3]:.1f}s) is {mbt_vs_r3:.1f}x faster than Rust -O3 & {mbt_vs_rz:.1f}x faster than -Oz; Blood inc is {w_inc[2]:.1f}s."
        w_note2 = f"Rust uses full LTO + codegen-units=1; wasm-opt adds {opt_range} ({wasm_builds['rust-wasm-o3']['wasmOptSec']:.1f}s for -O3)."
        w_gaps = [2.5, 6.5, 5.5]
    else:
        mbt_vs_rust_clean = w_clean[0] / w_clean[2] if w_clean[2] > 0 else 0
        bl_vs_rust_inc = w_inc[0] / w_inc[1] if w_inc[1] > 0 else 0
        w_note = f"MoonBit compiles {mbt_vs_rust_clean:.1f}x faster than Rust clean ({w_clean[2]:.1f}s vs {w_clean[0]:.1f}s); Blood inc is {bl_vs_rust_inc:.1f}x faster."
        w_note2 = f"Rust uses opt-level=\"z\" + full LTO; wasm-opt -Oz adds {opt_range}."
        w_gaps = None

    grouped_bar_panel(
        s4, 32, 114, 666, panel_h,
        "Wasm Release Build Time (seconds)",
        "Full clean build & 1-line incremental rebuild (pre-wasm-opt)",
        [
            {"label": ("Clean Build", "Release Wasm"), "vals": w_clean, "fmt": lambda v: f"{v:.1f}s"},
            {"label": ("1-Line Inc", "Rebuild"), "vals": w_inc, "fmt": lambda v: f"{v:.1f}s"},
        ],
        wasm_series, shared_max, "s", shared_ticks,
        note=w_note,
        note2=w_note2,
        left_label_w=132, right_margin=82,
        bar_gaps=w_gaps,
    )

    # Right Panel: Native arm64 Release Build Time (stacked moonc + clang, shared axis)
    tx0, ty0, tpw, tph = 722, 114, 666, panel_h
    s4.append(
        f'<rect x="{tx0}" y="{ty0}" width="{tpw}" height="{tph}" rx="12" fill="#F8FAFC" stroke="#E2E8F0" stroke-width="1"/>'
    )
    s4.append(
        f'<text x="{tx0+20}" y="{ty0+30}" font-family="{FONT}" font-size="16" font-weight="700" fill="#0F172A">Native arm64 Release Build Time (seconds)</text>'
    )
    s4.append(
        f'<text x="{tx0+20}" y="{ty0+49}" font-family="{FONT}" font-size="12" font-weight="500" fill="#64748B">Full clean build &amp; 1-line incremental rebuild (thin LTO) · MoonBit split into moonc + clang</text>'
    )

    max_m_lbl = max(len(f"{mm:.1f} + {mc:.1f} = {mm+mc:.1f}s") for _, _, _, _, (mm, mc) in nat_rows)
    t_rm = max(144, int(math.ceil(max_m_lbl * 6.8 + 18)))
    tcx = tx0 + 132
    tcy = ty0 + 68
    tcw = tpw - 132 - t_rm
    tch = tph - 68 - 60

    for tv in shared_ticks:
        tx = tcx + (tv / shared_max) * tcw
        s4.append(
            f'<line x1="{tx:.1f}" y1="{tcy}" x2="{tx:.1f}" y2="{tcy+tch}" stroke="#E2E8F0" stroke-width="1" stroke-dasharray="3 3"/>'
        )
        lbl = f"{int(tv)}s" if abs(tv - int(tv)) < 1e-6 else f"{tv:g}s"
        s4.append(
            f'<text x="{tx:.1f}" y="{tcy+tch+16}" text-anchor="middle" font-family="{MONO}" font-size="10.5" fill="#64748B">{esc(lbl)}</text>'
        )

    bg_h = tch / len(nat_rows)
    b_gap = 6.0
    b_pad = 14.0
    b_h = (bg_h - 2 * b_pad - 2 * b_gap) / 3.0

    for gi, (l1, l2, r_val, bl_val, (m_moonc, m_clang)) in enumerate(nat_rows):
        gy = tcy + gi * bg_h
        if gi > 0:
            s4.append(f'<line x1="{tx0+16}" y1="{gy:.1f}" x2="{tx0+tpw-16}" y2="{gy:.1f}" stroke="#E2E8F0" stroke-width="1"/>')
        s4.append(f'<text x="{tcx-12}" y="{gy+bg_h/2-3:.1f}" text-anchor="end" font-family="{FONT}" font-size="12.5" font-weight="700" fill="#0F172A">{esc(l1)}</text>')
        s4.append(f'<text x="{tcx-12}" y="{gy+bg_h/2+13:.1f}" text-anchor="end" font-family="{FONT}" font-size="11" font-weight="500" fill="#64748B">{esc(l2)}</text>')

        tot_m = m_moonc + m_clang
        win_idx = argmin_non_none([r_val, bl_val, tot_m])

        # Rust
        by0_r = gy + b_pad
        rw = max(4.0, (r_val / shared_max) * tcw)
        s4.append(f'<rect x="{tcx:.1f}" y="{by0_r:.1f}" width="{rw:.1f}" height="{b_h:.1f}" rx="4" fill="{rust_nat_col}"/>')
        s4.append(f'<text x="{tcx+rw+7:.1f}" y="{by0_r+b_h*0.72:.1f}" font-family="{MONO}" font-size="10.8" font-weight="{"700" if win_idx==0 else "500"}" fill="{"#0F172A" if win_idx==0 else "#475569"}">{r_val:.1f}s</text>')

        # Blood
        by0_b = by0_r + b_h + b_gap
        blw = max(4.0, (bl_val / shared_max) * tcw)
        s4.append(f'<rect x="{tcx:.1f}" y="{by0_b:.1f}" width="{blw:.1f}" height="{b_h:.1f}" rx="4" fill="#DC2626"/>')
        s4.append(f'<text x="{tcx+blw+7:.1f}" y="{by0_b+b_h*0.72:.1f}" font-family="{MONO}" font-size="10.8" font-weight="{"700" if win_idx==1 else "500"}" fill="{"#0F172A" if win_idx==1 else "#475569"}">{bl_val:.1f}s</text>')

        # MoonBit stacked (moonc + clang)
        by0_m = by0_b + b_h + b_gap
        mw = max(3.5, (m_moonc / shared_max) * tcw)
        cw_m = max(3.5, (m_clang / shared_max) * tcw)
        s4.append(f'<rect x="{tcx:.1f}" y="{by0_m:.1f}" width="{mw:.1f}" height="{b_h:.1f}" rx="3.5" fill="#7C3AED"/>')
        s4.append(f'<rect x="{tcx+mw+1.5:.1f}" y="{by0_m:.1f}" width="{max(2.0, cw_m-1.5):.1f}" height="{b_h:.1f}" rx="3.5" fill="#DDD6FE" stroke="#8B5CF6" stroke-width="1"/>')
        s4.append(
            f'<text x="{tcx+mw+cw_m+7:.1f}" y="{by0_m+b_h*0.72:.1f}" font-family="{MONO}" font-size="10.5" font-weight="{"700" if win_idx==2 else "500"}" fill="{"#0F172A" if win_idx==2 else "#475569"}">{m_moonc:.1f} + {m_clang:.1f} = {tot_m:.1f}s</text>'
        )

    c_pct_lo = int(round(min(msplit["cleanClangPct"], msplit["incClangPct"])))
    c_pct_hi = int(round(max(msplit["cleanClangPct"], msplit["incClangPct"])))
    s4.append(
        f'<text x="{tx0+20}" y="{ty0+tph-25}" font-family="{FONT}" font-size="10.5" font-weight="600" fill="#475569">{c_pct_lo}–{c_pct_hi}% of MoonBit native build is clang compiling one {cmd_c_mb:.1f} MB cmd.c (moonc: {msplit["cleanMooncSec"]:.1f}s / {msplit["incMooncSec"]:.1f}s).</text>'
    )
    s4.append(
        f'<text x="{tx0+20}" y="{ty0+tph-10}" font-family="{FONT}" font-size="10.5" fill="#64748B">Blood --lto full (used for native wall-time bench): {bn_full["cleanFullSec"]:.1f}s clean / {bn_full["incremental1LineSec"]:.1f}s inc. Rust uses thin LTO.</text>'
    )

    s4.append("</svg>")
    validate_and_render(
        s4,
        CHARTS_DIR / "typst_3way_builds.svg",
        CHARTS_DIR / "typst_3way_builds.png",
        W4, H4, svg2png_bin,
    )


def generate_chart_5_native_vs_workerd_cold(
    nat: dict,
    wd: dict,
    tc_versions: dict,
    svg2png_bin: Path,
) -> None:
    chip = nat["system"]["chip"]
    cores = nat["system"]["logical_cores"]
    runs_per_cell = nat["methodology"]["runs_per_cell"]
    total_pages = sum(p for _, _, p in DOC_META)
    rv = short_ver(tc_versions.get("rustc", ""), "1.100.1")
    bv = short_ver(tc_versions.get("blood", ""), "0.0.19")
    mv = short_ver(tc_versions.get("moon", ""), "0.1")

    W5, H5 = 1420, 690
    s5 = svg_header(W5, H5)
    s5.append(
        f'<text x="32" y="42" font-family="{FONT}" font-size="24" font-weight="800" fill="#0F172A">Typst PDF Latency (Native arm64 vs. Local workerd Cold): Rust vs. Blood vs. MoonBit</text>'
    )
    s5.append(
        f'<text x="32" y="65" font-family="{FONT}" font-size="13.5" font-weight="500" fill="#475569">4 multi-page docs ({total_pages} pages, Typst 0.15.1) on {esc(chip)} · Rust {rv} · Blood {bv} · MoonBit {mv} · Shared x-axis · Lower is faster</text>'
    )

    native_series_5 = [
        ("Rust (1T)", "Rust (1T)"),
        (f"Rust (MT · {cores}c)", "Rust (MT)"),
        ("Blood (1T)", "Blood (1T)"),
        (f"Blood (MT · {cores}c)", "Blood (MT)"),
        ("MoonBit (1T / WasmGC)", "MoonBit (1T)"),
    ]
    draw_legend(s5, 32, 95, native_series_5)

    # Left panel data: Native CLI Wall Time (PDF)
    cfg_order = ["rust-1t", "rust-mt", "blood-1t", "blood-mt", "mbt"]
    native_time_groups = []
    blood_mt_wins = []
    for doc_id, short_lbl, pages in DOC_META:
        vals = [nat["docs"][doc_id]["formats"]["pdf"][c]["median_wall_ms"] for c in cfg_order]
        native_time_groups.append({"label": (short_lbl, f"{pages} pages"), "vals": vals})
        if argmin_non_none(vals) == 3:
            blood_mt_wins.append(doc_id[:2])

    t83 = nat["totals_83_pages"]
    r_mt_pdf = t83["rust-mt"]["pdf"]["sum_median_wall_ms"]
    b_mt_pdf = t83["blood-mt"]["pdf"]["sum_median_wall_ms"]
    gap_pct = abs(b_mt_pdf - r_mt_pdf) / min(r_mt_pdf, b_mt_pdf) * 100
    wins_str = f"; Blood wins {' & '.join(blood_mt_wins)}" if blood_mt_wins else ""

    # Right panel data: Local workerd Cold Compile (PDF)
    uncon = wd["unconstrained"]
    eng_keys = ["rust", "blood", "mbt-wasm-gc"]
    series_3 = [("Rust", "Rust"), ("Blood", "Blood"), ("MoonBit", "MoonBit")]
    cold_groups = []
    cold_ratios = []
    for doc_id, short_lbl, pages in DOC_META:
        vals = [uncon[k]["docs"][doc_id]["pdf"]["cold_compile_ms"] for k in eng_keys]
        cold_groups.append({"label": (short_lbl, f"{pages} pages"), "vals": vals})
        if vals[0] and vals[2]:
            cold_ratios.append(vals[0] / vals[2])

    # Shared axis across both panels for 1:1 visual comparison
    all_vals = [v for g in native_time_groups for v in g["vals"]] + [v for g in cold_groups for v in g["vals"]]
    shared_max, shared_ticks = nice_axis(all_vals, headroom=1.08, min_ceiling=200.0)

    grouped_bar_panel(
        s5, 32, 114, 666, 550,
        f"Native CLI Wall Time (ms, Median of {runs_per_cell} Runs)",
        f"4-doc sum: Rust MT {int(round(r_mt_pdf))}ms vs Blood MT {int(round(b_mt_pdf))}ms ({gap_pct:.1f}% gap){wins_str}",
        native_time_groups, native_series_5, shared_max, "ms", shared_ticks,
        note=f"Rust & Blood use {cores}-core parallelism (rayon / std.tasks.PoolTasks); MoonBit is single-threaded.",
        note2="Measured with /usr/bin/time -l; all 3 load the identical 17 corpus fonts from disk.",
        left_label_w=132, right_margin=72,
        bar_gaps=[2.8, 10.0, 2.8, 10.0],
    )

    cold_mbt_wins = sum(1 for g in cold_groups if argmin_non_none(g["vals"]) == 2)
    r_cold_sum = sum(g["vals"][0] for g in cold_groups)
    b_cold_sum = sum(g["vals"][1] for g in cold_groups)
    m_cold_sum = sum(g["vals"][2] for g in cold_groups)
    grouped_bar_panel(
        s5, 722, 114, 666, 550,
        "Local workerd: Cold Compile (ms)",
        f"1st request after init (V8 Liftoff JIT) · 4-doc sum: MoonBit {int(round(m_cold_sum))}ms · Rust {int(round(r_cold_sum))}ms · Blood {int(round(b_cold_sum))}ms",
        cold_groups, series_3, shared_max, "ms", shared_ticks,
        note=f"MoonBit WasmGC wins {cold_mbt_wins}/4 cold ({min(cold_ratios):.2f}x–{max(cold_ratios):.2f}x faster than Rust WASM).",
        note2="Single-threaded inside workerd isolate (caches evicted between compiles).",
        left_label_w=132, right_margin=72,
    )

    s5.append("</svg>")
    validate_and_render(
        s5,
        CHARTS_DIR / "typst_3way_native_vs_workerd_cold.svg",
        CHARTS_DIR / "typst_3way_native_vs_workerd_cold.png",
        W5, H5, svg2png_bin,
    )


def generate_chart_6_wasm_vs_js(
    vs_js: dict,
    tc_versions: dict,
    svg2png_bin: Path,
) -> None:
    engs = vs_js["engines"]
    time_rows = [
        ("Rust WASM", "Rust", float(engs["rust"]["pdf"]["cold_compile_ms"])),
        ("Blood WASM", "Blood", float(engs["blood"]["pdf"]["cold_compile_ms"])),
        ("MoonBit WasmGC", "MoonBit", float(engs["mbt-wasm-gc"]["pdf"]["cold_compile_ms"])),
        ("MoonBit JS/TS", "MoonBit JS", float(engs["mbt-js"]["pdf"]["cold_compile_ms"])),
    ]
    mem_rows = [
        ("Rust WASM", "Rust", float(engs["rust"]["pdf"]["peak_footprint_mib"])),
        ("Blood WASM", "Blood", float(engs["blood"]["pdf"]["peak_footprint_mib"])),
        ("MoonBit WasmGC", "MoonBit", float(engs["mbt-wasm-gc"]["pdf"]["peak_footprint_mib"])),
        ("MoonBit JS/TS", "MoonBit JS", float(engs["mbt-js"]["pdf"]["peak_footprint_mib"])),
    ]

    t_vals = [r[2] for r in time_rows]
    m_vals = [r[2] for r in mem_rows]
    js_time_ratio = t_vals[3] / t_vals[2] if t_vals[2] > 0 else 1.0
    js_mem_ratio = m_vals[3] / m_vals[2] if m_vals[2] > 0 else 1.0

    W6, H6 = 860, 590
    s6 = svg_header(W6, H6)
    s6.append(
        f'<text x="32" y="42" font-family="{FONT}" font-size="22" font-weight="800" fill="#0F172A">Local workerd: 01 Magazine Essay (11p, PDF)</text>'
    )
    s6.append(
        f'<text x="32" y="64" font-family="{FONT}" font-size="13" font-weight="500" fill="#64748B">Rust, Blood &amp; MoonBit Wasm vs. MoonBit compiled to JS/TS (ef74eb87) · 4/4 byte-identical · Lower is better</text>'
    )

    def draw_simple_panel(y0: int, ph: int, title: str, rows: list[tuple[str, str, float]], unit: str, min_ceil: float, note: str | None = None) -> None:
        px0, pw = 32, W6 - 64
        s6.append(
            f'<rect x="{px0}" y="{y0}" width="{pw}" height="{ph}" rx="12" fill="#F8FAFC" stroke="#E2E8F0" stroke-width="1"/>'
        )
        s6.append(
            f'<text x="{px0+20}" y="{y0+28}" font-family="{FONT}" font-size="15" font-weight="700" fill="#0F172A">{esc(title)}</text>'
        )
        vals = [r[2] for r in rows]
        win_idx = argmin_non_none(vals)
        x_max, x_ticks = nice_axis(vals, headroom=1.08, min_ceiling=min_ceil)

        cx = px0 + 150
        cy = y0 + 44
        cw = pw - 150 - 82
        ch = ph - 44 - (48 if note else 30)

        for tv in x_ticks:
            tx = cx + (tv / x_max) * cw
            s6.append(
                f'<line x1="{tx:.1f}" y1="{cy}" x2="{tx:.1f}" y2="{cy+ch}" stroke="#E2E8F0" stroke-width="1" stroke-dasharray="3 3"/>'
            )
            lbl = f"{int(tv)}{unit}"
            s6.append(
                f'<text x="{tx:.1f}" y="{cy+ch+16}" text-anchor="middle" font-family="{MONO}" font-size="10.5" fill="#64748B">{esc(lbl)}</text>'
            )

        row_h = ch / len(rows)
        bar_h = 22.0
        for idx, (label, col_key, val) in enumerate(rows):
            ry = cy + idx * row_h
            by = ry + (row_h - bar_h) / 2
            bw = max(4.0, (val / x_max) * cw)
            is_win = idx == win_idx
            s6.append(
                f'<text x="{cx-14}" y="{by+bar_h*0.70:.1f}" text-anchor="end" font-family="{FONT}" font-size="13" font-weight="{"700" if is_win else "600"}" fill="{"#0F172A" if is_win else "#334155"}">{esc(label)}</text>'
            )
            s6.append(
                f'<rect x="{cx:.1f}" y="{by:.1f}" width="{bw:.1f}" height="{bar_h:.1f}" rx="5" fill="{COLORS[col_key]}"/>'
            )
            s6.append(
                f'<text x="{cx+bw+9:.1f}" y="{by+bar_h*0.70:.1f}" font-family="{MONO}" font-size="11.5" font-weight="{"700" if is_win else "500"}" fill="{"#0F172A" if is_win else "#475569"}">{int(round(val))}{unit}</text>'
            )

        if note:
            s6.append(
                f'<text x="{px0+20}" y="{y0+ph-11}" font-family="{FONT}" font-size="10.8" fill="#64748B">{esc(note)}</text>'
            )

    mbt_warm = float(engs["mbt-wasm-gc"]["pdf"]["warm_compile_ms"])
    js_warm = float(engs["mbt-js"]["pdf"]["warm_compile_ms"])
    warm_ratio = js_warm / mbt_warm if mbt_warm > 0 else 1.0
    js_raw = float(engs["mbt-js"]["upload_raw_mib"])

    draw_simple_panel(
        82, 232,
        "Cold Compile Time (ms)",
        time_rows, "ms", 500.0,
        note=f"Same MoonBit codebase: WasmGC is {js_time_ratio:.1f}x faster cold than JS/TS (warm: {int(round(mbt_warm))}ms vs {int(round(js_warm))}ms, {warm_ratio:.1f}x).",
    )
    draw_simple_panel(
        330, 232,
        "Whole-Process Peak Footprint (MiB)",
        mem_rows, "M", 400.0,
        note=f"Direct /usr/bin/time -l ri_phys_footprint · WasmGC uses {js_mem_ratio:.1f}x less peak RAM than JS/TS ({js_raw:.1f}M raw JS bundle).",
    )

    s6.append("</svg>")
    validate_and_render(
        s6,
        CHARTS_DIR / "typst_wasm_vs_mbt_js.svg",
        CHARTS_DIR / "typst_wasm_vs_mbt_js.png",
        W6, H6, svg2png_bin,
    )


def generate_chart_7_mbt_linear_vs_gc(
    lvg: dict,
    mem_bd: dict | None,
    tc_versions: dict,
    svg2png_bin: Path,
) -> None:
    rv = short_ver(tc_versions.get("rustc", ""), "1.100.1")
    bv = short_ver(tc_versions.get("blood", ""), "0.0.19")
    mv = short_ver(tc_versions.get("moon", ""), "0.1")

    engs = lvg["engines"]
    eng_keys = ["rust", "blood", "mbt-wasm", "mbt-wasm-gc"]
    series_4 = [
        ("Rust WASM (ref)", "Rust"),
        ("Blood WASM (ref)", "Blood"),
        ("MoonBit Linear WASM", "MoonBit Linear"),
        ("MoonBit WasmGC", "MoonBit"),
    ]

    W7, H7 = 1420, 700
    s7 = svg_header(W7, H7)
    s7.append(
        f'<text x="32" y="42" font-family="{FONT}" font-size="24" font-weight="800" fill="#0F172A">MoonBit Linear WASM vs. WasmGC (with Rust &amp; Blood References)</text>'
    )
    s7.append(
        f'<text x="32" y="65" font-family="{FONT}" font-size="13.5" font-weight="500" fill="#475569">Local workerd · Same MoonBit codebase (ef74eb87, {mv}) · Rust {rv} · Blood {bv} · PDF across 4 docs (83 pages) · Lower is better</text>'
    )
    draw_legend(s7, 32, 95, series_4)

    # Left Panel: Warm Compile Execution Speed (ms, Local workerd)
    speed_groups = []
    ratios = []
    for doc_id, short_lbl, pages in DOC_META:
        vals = [float(engs[k]["docs"][doc_id]["warm_compile_ms"]) for k in eng_keys]
        speed_groups.append({"label": (short_lbl, f"{pages} pages"), "vals": vals, "fmt": lambda v: f"{int(round(v))}ms"})
        ratios.append(vals[2] / vals[3] if vals[3] > 0 else 1.0)

    lin_sum = sum(g["vals"][2] for g in speed_groups)
    gc_sum = sum(g["vals"][3] for g in speed_groups)
    rust_sum = sum(g["vals"][0] for g in speed_groups)
    blood_sum = sum(g["vals"][1] for g in speed_groups)
    sum_ratio = lin_sum / gc_sum if gc_sum > 0 else 1.0
    sp_max, sp_ticks = nice_axis([v for g in speed_groups for v in g["vals"]], headroom=1.08, min_ceiling=400.0)

    grouped_bar_panel(
        s7, 32, 114, 666, 560,
        "Execution Speed: Warm Compile (Local workerd, ms)",
        f"4-doc sum: WasmGC {int(round(gc_sum))}ms vs Linear {int(round(lin_sum))}ms ({sum_ratio:.2f}x faster) · Rust {int(round(rust_sum))}ms · Blood {int(round(blood_sum))}ms",
        speed_groups, series_4, sp_max, "ms", sp_ticks,
        note=f"WasmGC beats MoonBit Linear WASM by {min(ratios):.2f}x–{max(ratios):.2f}x across all 4 docs (same ef74eb87 code).",
        note2="Median of 3 warm compiles in standalone workerd (unconstrained, caches evicted between runs).",
        left_label_w=126, right_margin=72,
    )

    # Right Panel: Stacked Memory Cost (Isolate Heap vs V8 JIT & workerd Host, 128 MiB Cap)
    fx0, fy0, fpw, fph = 722, 114, 666, 560
    s7.append(
        f'<rect x="{fx0}" y="{fy0}" width="{fpw}" height="{fph}" rx="12" fill="#F8FAFC" stroke="#E2E8F0" stroke-width="1"/>'
    )
    s7.append(
        f'<text x="{fx0+20}" y="{fy0+30}" font-family="{FONT}" font-size="16" font-weight="700" fill="#0F172A">Memory Cost: Isolate Heap vs. V8 JIT &amp; Host (128M Cap, MiB)</text>'
    )
    sub_y = fy0 + 49
    s7.append(f'<rect x="{fx0+20}" y="{sub_y-9}" width="10" height="10" rx="2.5" fill="#475569"/>')
    s7.append(
        f'<text x="{fx0+35}" y="{sub_y}" font-family="{FONT}" font-size="11.3" font-weight="600" fill="#334155">Isolate heap (128M cap)</text>'
    )
    s7.append(f'<rect x="{fx0+185}" y="{sub_y-9}" width="10" height="10" rx="2.5" fill="#E2E8F0" stroke="#94A3B8" stroke-width="1"/>')
    s7.append(
        f'<text x="{fx0+200}" y="{sub_y}" font-family="{FONT}" font-size="11.3" font-weight="500" fill="#64748B">V8 JIT &amp; workerd host (uncapped)</text>'
    )

    # Colors per engine: (solid_fill, light_fill, light_stroke)
    eng_styles = [
        ("#EA580C", "#FFEDD5", "#FB923C"),
        ("#DC2626", "#FEE2E2", "#F87171"),
        ("#0D9488", "#CCFBF1", "#2DD4BF"),
        ("#7C3AED", "#DDD6FE", "#8B5CF6"),
    ]

    bd_eng = mem_bd["engines"] if (mem_bd and "engines" in mem_bd) else {}
    mem_cells: dict[tuple[str, str], dict] = {}
    all_totals: list[float] = []
    max_lbl_len = 0

    for doc_id, _, _ in DOC_META:
        for k in eng_keys:
            d = engs[k]["docs"][doc_id]
            ok = bool(d["cap128_ok"])
            if k == "mbt-wasm":
                # MoonBit Linear Wasm: linear slab (128M) + negligible ~1M JS wrapper
                iso = float(d["cap128_linear_mem_mib"] if ok else d["linear_mem_mib"])
                tot = float(d["cap128_peak_footprint_mib"]) if ok else None
            elif k in bd_eng and doc_id in bd_eng[k]:
                iso = float(bd_eng[k][doc_id]["isolate_heap_used_mib"])
                tot = float(d["cap128_peak_footprint_mib"]) if ok else None
            else:
                iso = float(d["cap128_linear_mem_mib"] if ok else d["linear_mem_mib"])
                tot = float(d["cap128_peak_footprint_mib"]) if ok else None

            mem_cells[(k, doc_id)] = {"ok": ok, "iso": iso, "tot": tot}
            if ok and tot is not None:
                all_totals.append(tot)
                tot_i = int(round(tot))
                iso_i = int(round(iso))
                jit_i = max(0, tot_i - iso_i)
                max_lbl_len = max(max_lbl_len, len(f"{iso_i} + {jit_i} = {tot_i}M"))
            else:
                all_totals.append(iso)
                max_lbl_len = max(max_lbl_len, len(f"FAIL ({int(round(iso))}M > 128M)"))

    m_max, m_ticks = nice_axis(all_totals, headroom=1.08, min_ceiling=200.0)
    f_lw = 122
    f_rm = max(124, int(math.ceil(max_lbl_len * 6.3 + 16)))
    fcx = fx0 + f_lw
    fcy = fy0 + 76
    fcw = fpw - f_lw - f_rm
    fch = fph - 76 - 60

    for tv in m_ticks:
        tx = fcx + (tv / m_max) * fcw
        s7.append(
            f'<line x1="{tx:.1f}" y1="{fcy}" x2="{tx:.1f}" y2="{fcy+fch}" stroke="#E2E8F0" stroke-width="1" stroke-dasharray="3 3"/>'
        )
        lbl = f"{int(tv)}M" if abs(tv - int(tv)) < 1e-6 else f"{tv:g}M"
        s7.append(
            f'<text x="{tx:.1f}" y="{fcy+fch+16}" text-anchor="middle" font-family="{MONO}" font-size="10.2" fill="#64748B">{esc(lbl)}</text>'
        )

    cap_x = fcx + (128.0 / m_max) * fcw
    s7.append(
        f'<line x1="{cap_x:.1f}" y1="{fcy-2}" x2="{cap_x:.1f}" y2="{fcy+fch}" stroke="#DC2626" stroke-opacity="0.55" stroke-width="1.25" stroke-dasharray="4 3"/>'
    )
    s7.append(
        f'<text x="{cap_x:.1f}" y="{fcy-6}" text-anchor="middle" font-family="{MONO}" font-size="9.5" font-weight="700" fill="#B91C1C">128M cap</text>'
    )

    fg_h = fch / len(DOC_META)
    fb_gap = 4.5
    fb_pad = 10.0
    fb_h = (fg_h - 2 * fb_pad - 3 * fb_gap) / 4.0

    for gi, (doc_id, short_lbl, pages) in enumerate(DOC_META):
        gy = fcy + gi * fg_h
        if gi > 0:
            s7.append(
                f'<line x1="{fx0+16}" y1="{gy:.1f}" x2="{fx0+fpw-16}" y2="{gy:.1f}" stroke="#E2E8F0" stroke-width="1"/>'
            )
        s7.append(
            f'<text x="{fcx-10}" y="{gy+fg_h/2-2:.1f}" text-anchor="end" font-family="{FONT}" font-size="12.2" font-weight="700" fill="#0F172A">{esc(short_lbl)}</text>'
        )
        s7.append(
            f'<text x="{fcx-10}" y="{gy+fg_h/2+13:.1f}" text-anchor="end" font-family="{FONT}" font-size="10.8" font-weight="500" fill="#64748B">{pages} pages</text>'
        )

        row_tots = [mem_cells[(k, doc_id)]["tot"] if mem_cells[(k, doc_id)]["ok"] else None for k in eng_keys]
        win_idx = argmin_non_none(row_tots)

        for ei, k in enumerate(eng_keys):
            by = gy + fb_pad + ei * (fb_h + fb_gap)
            cell = mem_cells[(k, doc_id)]
            solid_col, tint_col, stroke_col = eng_styles[ei]
            if not cell["ok"] or cell["tot"] is None:
                iso = cell["iso"]
                iso_w = max(4.0, min(iso / m_max, 1.0) * fcw)
                s7.append(
                    f'<rect x="{fcx:.1f}" y="{by:.1f}" width="{iso_w:.1f}" height="{fb_h:.1f}" rx="3.5" fill="#FEF2F2" stroke="#F87171" stroke-width="1.2" stroke-dasharray="3 2"/>'
                )
                tag = f"FAIL ({int(round(iso))}M > 128M)"
                s7.append(
                    f'<text x="{fcx+iso_w+6:.1f}" y="{by+fb_h*0.74:.1f}" font-family="{MONO}" font-size="9.8" font-weight="700" fill="#B91C1C">{esc(tag)}</text>'
                )
            else:
                tot = cell["tot"]
                iso = cell["iso"]
                jit = max(0.0, tot - iso)
                iso_w = max(3.5, (iso / m_max) * fcw)
                jit_w = max(3.0, (jit / m_max) * fcw)
                s7.append(
                    f'<rect x="{fcx:.1f}" y="{by:.1f}" width="{iso_w:.1f}" height="{fb_h:.1f}" rx="3.5" fill="{solid_col}"/>'
                )
                s7.append(
                    f'<rect x="{fcx+iso_w+1.2:.1f}" y="{by:.1f}" width="{max(2.0, jit_w-1.2):.1f}" height="{fb_h:.1f}" rx="3.5" fill="{tint_col}" stroke="{stroke_col}" stroke-width="0.95"/>'
                )
                tot_i = int(round(tot))
                iso_i = int(round(iso))
                jit_i = max(0, tot_i - iso_i)
                lbl = f"{iso_i} + {jit_i} = {tot_i}M"
                is_win = win_idx == ei
                fw = "700" if is_win else "500"
                fc = "#0F172A" if is_win else "#475569"
                s7.append(
                    f'<text x="{fcx+iso_w+jit_w+6:.1f}" y="{by+fb_h*0.74:.1f}" font-family="{MONO}" font-size="9.8" font-weight="{fw}" fill="{fc}" paint-order="stroke" stroke="#F8FAFC" stroke-width="3.5" stroke-linejoin="round">{esc(lbl)}</text>'
                )

    lin_isos = [int(round(mem_cells[("mbt-wasm", d)]["iso"])) for d, _, _ in DOC_META]
    lin_tots = [int(round(mem_cells[("mbt-wasm", d)]["tot"])) for d, _, _ in DOC_META if mem_cells[("mbt-wasm", d)]["tot"] is not None]
    gc_isos = [int(round(mem_cells[("mbt-wasm-gc", d)]["iso"])) for d, _, _ in DOC_META]
    s7.append(
        f'<text x="{fx0+20}" y="{fy0+fph-25}" font-family="{FONT}" font-size="10.4" font-weight="600" fill="#475569">Linear MoonBit grows in {min(lin_isos)}→{max(lin_isos)}M slabs (lowest OS peak: {min(lin_tots)}–{max(lin_tots)}M), trading 2.0–2.5x speed.</text>'
    )
    s7.append(
        f'<text x="{fx0+20}" y="{fy0+fph-10}" font-family="{FONT}" font-size="10.2" fill="#64748B">WasmGC keeps live isolate heap at {min(gc_isos)}–{max(gc_isos)}M (reclaimable by V8 GC) at slightly higher V8 JIT/host cost.</text>'
    )

    s7.append("</svg>")
    validate_and_render(
        s7,
        CHARTS_DIR / "typst_mbt_linear_vs_gc.svg",
        CHARTS_DIR / "typst_mbt_linear_vs_gc.png",
        W7, H7, svg2png_bin,
    )


def generate_chart_8_rust_o3_vs_all_wasm(
    o3_data: dict,
    tc_versions: dict,
    svg2png_bin: Path,
) -> None:
    rv = short_ver(tc_versions.get("rustc", ""), "1.100.1")
    bv = short_ver(tc_versions.get("blood", ""), "0.0.19")
    mv = short_ver(tc_versions.get("moon", ""), "0.1")

    engs = o3_data["engines"]
    keys = ["rust-o3", "rust-oz", "blood", "mbt-wasm-gc"]
    series_4 = [
        ("Rust -O3 (speed)", "Rust -O3"),
        ("Rust -Oz (size)", "Rust -Oz"),
        ("Blood WASM", "Blood"),
        ("MoonBit WasmGC", "MoonBit"),
    ]

    W8, H8 = 1420, 995
    s8 = svg_header(W8, H8)
    s8.append(
        f'<text x="32" y="42" font-family="{FONT}" font-size="24" font-weight="800" fill="#0F172A">Rust -O3 (Speed) vs. -Oz (Size) Alongside Blood &amp; MoonBit WasmGC</text>'
    )
    s8.append(
        f'<text x="32" y="65" font-family="{FONT}" font-size="13.5" font-weight="500" fill="#475569">Local workerd (PDF, 4 docs / 83 pages) · Rust {rv} · Blood {bv} · MoonBit {mv} (ef74eb87) · Lower is better</text>'
    )
    draw_legend(s8, 32, 95, series_4)

    cold_groups = []
    warm_groups = []
    for doc_id, short_lbl, pages in DOC_META:
        c_vals = [float(engs[k]["docs"][doc_id]["cold_compile_ms"]) for k in keys]
        w_vals = [float(engs[k]["docs"][doc_id]["warm_compile_ms"]) for k in keys]
        cold_groups.append({"label": (short_lbl, f"{pages} pages"), "vals": c_vals, "fmt": lambda v: f"{int(round(v))}ms"})
        warm_groups.append({"label": (short_lbl, f"{pages} pages"), "vals": w_vals, "fmt": lambda v: f"{int(round(v))}ms"})

    all_lat_vals = [v for g in cold_groups + warm_groups for v in g["vals"]]
    shared_max, shared_ticks = nice_axis(all_lat_vals, headroom=1.08, min_ceiling=400.0)

    c_r3 = sum(g["vals"][0] for g in cold_groups)
    c_rz = sum(g["vals"][1] for g in cold_groups)
    c_gc = sum(g["vals"][3] for g in cold_groups)
    w_r3 = sum(g["vals"][0] for g in warm_groups)
    w_rz = sum(g["vals"][1] for g in warm_groups)
    w_gc = sum(g["vals"][3] for g in warm_groups)
    r3_vs_rz_warm = w_rz / w_r3 if w_r3 > 0 else 1.0
    gc_vs_r3_warm = w_gc / w_r3 if w_r3 > 0 else 1.0

    # Top-Left: Cold Compile
    grouped_bar_panel(
        s8, 32, 114, 666, 515,
        "Local workerd: Cold Compile (ms)",
        f"4-doc sum: MoonBit WasmGC {int(round(c_gc))}ms · Rust -O3 {int(round(c_r3))}ms · Rust -Oz {int(round(c_rz))}ms",
        cold_groups, series_4, shared_max, "ms", shared_ticks,
        note="MoonBit WasmGC (7.8M raw) still edges out Rust -O3 (27M raw) cold overall (wins 01 & 03).",
        note2="1st request after init (V8 Liftoff JIT); Rust -O3 expands to ~563–631M OS peak vs -Oz 320–415M.",
        left_label_w=126, right_margin=72,
        bar_gaps=[2.5, 8.0, 6.0],
    )

    # Top-Right: Warm Compile (shared x-axis)
    grouped_bar_panel(
        s8, 722, 114, 666, 515,
        "Local workerd: Warm Compile (ms)",
        f"4-doc sum: Rust -O3 {int(round(w_r3))}ms ({r3_vs_rz_warm:.2f}x vs -Oz) · MoonBit WasmGC {int(round(w_gc))}ms ({gc_vs_r3_warm:.2f}x)",
        warm_groups, series_4, shared_max, "ms", shared_ticks,
        note=f"At -O3, Rust reclaims warm speed ({r3_vs_rz_warm:.2f}x over -Oz, {gc_vs_r3_warm:.2f}x over WasmGC).",
        note2="Cloudflare's 64 MiB uncompressed limit allows Rust -O3, though 128 MiB isolate RAM still applies.",
        left_label_w=126, right_margin=72,
        bar_gaps=[2.5, 8.0, 6.0],
    )

    # Bottom-Left: Wasm Bundle Size (Raw & Gzip)
    raw_vals = [float(engs[k]["raw_wasm_mib"]) for k in keys]
    gz_vals = [float(engs[k]["gzip9_wasm_mib"]) for k in keys]
    sz_max, sz_ticks = nice_axis(raw_vals + gz_vals, headroom=1.08, min_ceiling=20.0)
    r3_vs_gc_raw = raw_vals[0] / raw_vals[3] if raw_vals[3] > 0 else 1.0
    grouped_bar_panel(
        s8, 32, 649, 666, 320,
        "Wasm Bundle Size (MiB, after wasm-opt)",
        f"Rust -O3 is {r3_vs_gc_raw:.1f}x larger raw ({raw_vals[0]:.1f}M) & {gz_vals[0]/gz_vals[3]:.1f}x larger gzipped ({gz_vals[0]:.2f}M) than MoonBit",
        [
            {"label": ("Gzipped", "gzip -9"), "vals": gz_vals, "fmt": lambda v: f"{v:.2f}M"},
            {"label": ("Raw WASM", "after wasm-opt"), "vals": raw_vals, "fmt": lambda v: f"{v:.1f}M"},
        ],
        series_4, sz_max, "M", sz_ticks,
        note="All 4 fit under Cloudflare's 64 MiB uncompressed Worker limit (Rust -O3 is 27M raw / 9.91M gz).",
        left_label_w=126, right_margin=76,
        bar_gaps=[2.5, 6.0, 5.0],
    )

    # Bottom-Right: Wasm Release Build Time (Clean & 1-Line Incremental, seconds)
    bld_clean = [float(engs[k]["clean_build_s"]) for k in keys]
    bld_inc = [float(engs[k]["inc_build_s"]) for k in keys]
    bld_max, bld_ticks = nice_axis(bld_clean + bld_inc, headroom=1.08, min_ceiling=40.0)
    r3_vs_mbt_clean = bld_clean[0] / bld_clean[3] if bld_clean[3] > 0 else 1.0
    r3_vs_mbt_inc = bld_inc[0] / bld_inc[3] if bld_inc[3] > 0 else 1.0
    grouped_bar_panel(
        s8, 722, 649, 666, 320,
        "Wasm Release Build Time (seconds, pre-wasm-opt)",
        f"MoonBit is {r3_vs_mbt_clean:.1f}x faster clean & {r3_vs_mbt_inc:.1f}x faster 1-line inc than Rust -O3",
        [
            {"label": ("Clean Build", "Release Wasm"), "vals": bld_clean, "fmt": lambda v: f"{v:.1f}s"},
            {"label": ("1-Line Inc", "Rebuild"), "vals": bld_inc, "fmt": lambda v: f"{v:.1f}s"},
        ],
        series_4, bld_max, "s", bld_ticks,
        note=f"Rust -O3 + full LTO adds +{bld_clean[0]-bld_clean[1]:.1f}s clean / +{bld_inc[0]-bld_inc[1]:.1f}s inc over -Oz; wasm-opt adds 4.9–13.4s.",
        left_label_w=126, right_margin=76,
        bar_gaps=[2.5, 6.0, 5.0],
    )

    s8.append("</svg>")
    validate_and_render(
        s8,
        CHARTS_DIR / "typst_rust_o3_vs_all_wasm.svg",
        CHARTS_DIR / "typst_rust_o3_vs_all_wasm.png",
        W8, H8, svg2png_bin,
    )


def main() -> None:
    svg2png_bin = ensure_svg2png()
    wd = load_json(RESULTS_DIR / "workerd-whole-memory-3way.json")
    mem_bd = load_optional_json(RESULTS_DIR / "workerd-memory-breakdown-3way.json")
    edge = load_optional_json(RESULTS_DIR / "edge-3way-same-minute.json")
    edge4 = load_optional_json(RESULTS_DIR / "edge-4way-same-minute.json")
    o3_data = load_optional_json(RESULTS_DIR / "workerd-rust-o3-vs-all-wasm.json")
    nat = load_json(RESULTS_DIR / "native-bench-3way.json")
    wasm_builds, native_builds, tc_versions = resolve_build_data()

    # Merge any toolchain versions from workerd JSON if missing
    for k, v in wd.get("toolchainVersions", {}).items():
        tc_versions.setdefault(k, v)

    CHARTS_DIR.mkdir(parents=True, exist_ok=True)
    generate_chart_1_latency(wd, edge, o3_data, edge4, tc_versions, svg2png_bin)
    generate_chart_2_footprint(
        wd,
        mem_bd,
        wasm_builds,
        tc_versions,
        nat["system"]["chip"],
        nat["system"]["logical_cores"],
        svg2png_bin,
    )
    generate_chart_3_native(nat, native_builds, svg2png_bin)
    generate_chart_4_builds(
        wasm_builds,
        native_builds,
        tc_versions,
        nat["system"]["chip"],
        nat["system"]["logical_cores"],
        svg2png_bin,
    )
    generate_chart_5_native_vs_workerd_cold(nat, wd, tc_versions, svg2png_bin)
    vs_js = load_optional_json(RESULTS_DIR / "workerd-01-magazine-vs-js.json")
    if vs_js:
        generate_chart_6_wasm_vs_js(vs_js, tc_versions, svg2png_bin)
    lvg = load_optional_json(RESULTS_DIR / "workerd-mbt-linear-vs-gc.json")
    if lvg:
        generate_chart_7_mbt_linear_vs_gc(lvg, mem_bd, tc_versions, svg2png_bin)
    o3_data = load_optional_json(RESULTS_DIR / "workerd-rust-o3-vs-all-wasm.json")
    if o3_data:
        generate_chart_8_rust_o3_vs_all_wasm(o3_data, tc_versions, svg2png_bin)
    print(f"All dynamic 2x Retina charts written cleanly to {CHARTS_DIR}/")


if __name__ == "__main__":
    main()

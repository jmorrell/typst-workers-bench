#!/usr/bin/env bash
set -euo pipefail

# ------------------------------------------------------------------------------
# 3-Way Typst Benchmark Reproduction Suite (Rust vs. Blood vs. MoonBit)
#
# Usage:
#   ./scripts/reproduce-3way.sh [--all]
#   ./scripts/reproduce-3way.sh --skip-edge
#   ./scripts/reproduce-3way.sh --only workerd,native,charts
#   ./scripts/reproduce-3way.sh --charts-only
# ------------------------------------------------------------------------------

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "${ROOT_DIR}"

export PATH="$HOME/.blood/bin:$HOME/.blood/toolchains/v0.0.19:$HOME/.blood/toolchains/v0.0.19/bin:$HOME/.rustup/toolchains/stable-aarch64-apple-darwin/bin:$HOME/.moon/bin:$HOME/.cargo/bin:/opt/homebrew/bin:$PATH"
export BLOOD_WASM_LD="${BLOOD_WASM_LD:-/opt/homebrew/opt/lld/bin/wasm-ld}"

WORKERD_BIN="${ROOT_DIR}/node_modules/@cloudflare/workerd-darwin-arm64/bin/workerd"
CF_BIN="${ROOT_DIR}/node_modules/.bin/cf"

usage() {
  cat <<'EOF'
Usage: ./scripts/reproduce-3way.sh [OPTIONS]

Reproduces all 3-way Typst benchmarks (Rust vs. Blood vs. MoonBit) and
dynamically generates all 3 publication-ready 2x Retina charts from results/*.json.

Options:
  --all            Run all 5 stages: workerd -> edge -> native -> builds -> charts (default)
  --skip-edge      Run workerd -> native -> builds -> charts (offline / no CF auth)
  --only <stages>  Comma-separated subset of: workerd,edge,native,builds,charts
  --charts-only    Shorthand for --only charts (~2s)
  -h, --help       Show this help message
EOF
}

STAGES="workerd,edge,native,builds,charts"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --all)
      STAGES="workerd,edge,native,builds,charts"
      shift
      ;;
    --skip-edge)
      STAGES="workerd,native,builds,charts"
      shift
      ;;
    --charts-only)
      STAGES="charts"
      shift
      ;;
    --only)
      if [[ $# -lt 2 ]]; then
        echo "Error: --only requires a comma-separated list of stages." >&2
        exit 2
      fi
      STAGES="$2"
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Error: unknown option '$1'" >&2
      usage >&2
      exit 2
      ;;
  esac
done

IFS=',' read -r -a STAGE_LIST <<< "${STAGES}"
for st in "${STAGE_LIST[@]}"; do
  case "${st}" in
    workerd|edge|native|builds|charts) ;;
    *)
      echo "Error: invalid stage '${st}'. Valid stages: workerd,edge,native,builds,charts" >&2
      exit 2
      ;;
  esac
done

has_stage() {
  local needle="$1"
  for st in "${STAGE_LIST[@]}"; do
    [[ "${st}" == "${needle}" ]] && return 0
  done
  return 1
}

# --- Upfront Toolchain Verification ---
echo "================================================================================"
echo "Typst 3-Way Reproduction Suite — Checking Toolchains"
echo "================================================================================"
MISSING=0
check_cmd() {
  local name="$1"
  local hint="$2"
  if command -v "${name}" >/dev/null 2>&1; then
    printf "  [ok] %-10s %s\n" "${name}" "$(command -v "${name}")"
  else
    printf "  [MISSING] %-10s (%s)\n" "${name}" "${hint}" >&2
    MISSING=1
  fi
}

check_cmd node     "install Node.js (e.g. brew install node)"
check_cmd python3  "install Python 3 (e.g. brew install python)"
check_cmd blood    "install Blood v0.0.19 under \$HOME/.blood/toolchains/v0.0.19"
check_cmd moon     "install MoonBit CLI under \$HOME/.moon/bin"
check_cmd cargo    "install Rust toolchain (rustup with wasm32-unknown-unknown target)"
check_cmd wasm-opt "install Binaryen (brew install binaryen)"
check_cmd swiftc   "install Xcode Command Line Tools (xcode-select --install)"

if [[ -x "${WORKERD_BIN}" ]]; then
  printf "  [ok] %-10s %s\n" "workerd" "${WORKERD_BIN}"
else
  printf "  [MISSING] %-10s (run npm install inside %s)\n" "workerd" "${ROOT_DIR}" >&2
  MISSING=1
fi

if has_stage builds; then
  if [[ -x "${BLOOD_WASM_LD}" ]]; then
    printf "  [ok] %-10s %s\n" "wasm-ld" "${BLOOD_WASM_LD}"
  else
    printf "  [MISSING] %-10s (brew install lld; BLOOD_WASM_LD=%s)\n" "wasm-ld" "${BLOOD_WASM_LD}" >&2
    MISSING=1
  fi
fi

if has_stage edge; then
  if [[ -x "${CF_BIN}" ]]; then
    printf "  [ok] %-10s %s\n" "cf" "${CF_BIN}"
  else
    printf "  [MISSING] %-10s (run npm install inside %s)\n" "cf" "${ROOT_DIR}" >&2
    MISSING=1
  fi
fi

if [[ "${MISSING}" -ne 0 ]]; then
  echo "Error: one or more required toolchains are missing. Aborting." >&2
  exit 1
fi

echo ""
echo "Selected stages (${#STAGE_LIST[@]}): ${STAGES}"
echo "--------------------------------------------------------------------------------"

SUITE_T0=$(python3 -c 'import time; print(f"{time.perf_counter():.3f}")')
STAGE_TIMES=()
STEP_NUM=0
TOTAL_STEPS="${#STAGE_LIST[@]}"

run_stage() {
  local name="$1"
  shift
  STEP_NUM=$((STEP_NUM + 1))
  echo ""
  echo "================================================================================"
  echo "[${STEP_NUM}/${TOTAL_STEPS}] Stage: ${name}"
  echo "================================================================================"
  local t0 t1 dt
  t0=$(python3 -c 'import time; print(f"{time.perf_counter():.3f}")')
  "$@"
  t1=$(python3 -c 'import time; print(f"{time.perf_counter():.3f}")')
  dt=$(python3 -c "print(f'{${t1} - ${t0}:.2f}')")
  STAGE_TIMES+=("${name}:${dt}s")
  echo "--- Stage '${name}' completed cleanly in ${dt}s ---"
}

for st in "${STAGE_LIST[@]}"; do
  case "${st}" in
    workerd) run_stage workerd node "${SCRIPT_DIR}/bench-workerd-3way.mjs" ;;
    edge)    run_stage edge    node "${SCRIPT_DIR}/bench-edge-3way.mjs" ;;
    native)  run_stage native  python3 "${SCRIPT_DIR}/bench-native-3way.py" ;;
    builds)  run_stage builds  python3 "${SCRIPT_DIR}/bench-build-times-3way.py" ;;
    charts)  run_stage charts  python3 "${SCRIPT_DIR}/generate-charts.py" ;;
  esac
done

SUITE_T1=$(python3 -c 'import time; print(f"{time.perf_counter():.3f}")')
SUITE_DT=$(python3 -c "print(f'{${SUITE_T1} - ${SUITE_T0}:.2f}')")

echo ""
echo "================================================================================"
echo "3-Way Reproduction Complete in ${SUITE_DT}s"
echo "================================================================================"
for entry in "${STAGE_TIMES[@]}"; do
  printf "  Stage %-10s %s\n" "${entry%%:*}" "${entry#*:}"
done

# Print dynamic parity & headline summary from the generated JSONs
python3 - <<'PY'
import json
from pathlib import Path

root = Path.cwd()
res = root / "results"

def maybe_load(name):
    p = res / name
    return json.loads(p.read_text()) if p.is_file() else None

wd = maybe_load("workerd-whole-memory-3way.json")
ed = maybe_load("edge-3way-same-minute.json")
na = maybe_load("native-bench-3way.json")
bd = maybe_load("toolchain-build-times-3way.json")

print("\nParity & Artifact Summary:")
if wd:
    ps = wd.get("paritySummary", {}).get("perEngine", {})
    c128 = wd.get("workerdConstrained128MiB", {})
    print(f"  workerd SVG parity: Rust {ps.get('rust','?')} | Blood {ps.get('blood','?')} | MoonBit {ps.get('mbt-wasm-gc','?')}")
    print(
        f"  workerd 128MiB PDF: Rust {c128.get('rust',{}).get('passedPdf','?')}/4 | "
        f"Blood {c128.get('blood',{}).get('passedPdf','?')}/4 | "
        f"MoonBit {c128.get('mbt-wasm-gc',{}).get('passedPdf','?')}/4"
    )
if ed:
    s = ed.get("summary", {})
    print(
        f"  live edge parity:   Rust {s.get('rust',{}).get('svgParity','?')} | "
        f"Blood {s.get('blood',{}).get('svgParity','?')} | "
        f"MoonBit {s.get('mbt-wasm-gc',{}).get('svgParity','?')} "
        f"(cfLogs matched {ed.get('matchedCfLogs')}/{ed.get('totalRequests')})"
    )
if na:
    t = na.get("totals_83_pages", {})
    print(
        f"  native 83p PDF:     Rust MT {t.get('rust-mt',{}).get('pdf',{}).get('sum_median_wall_ms','?')}ms | "
        f"Blood MT {t.get('blood-mt',{}).get('pdf',{}).get('sum_median_wall_ms','?')}ms | "
        f"MoonBit 1T {t.get('mbt',{}).get('pdf',{}).get('sum_median_wall_ms','?')}ms "
        f"(parity all_ok={na.get('parity',{}).get('all_ok')})"
    )
if bd:
    w = bd.get("wasm", {})
    n = bd.get("native", {})
    print(
        f"  wasm clean/inc:     Rust {w['rust-wasm']['cleanFullSec']}s/{w['rust-wasm']['incremental1LineSec']}s | "
        f"Blood {w['blood-wasm']['cleanFullSec']}s/{w['blood-wasm']['incremental1LineSec']}s | "
        f"MoonBit {w['mbt-wasm-gc']['cleanFullSec']}s/{w['mbt-wasm-gc']['incremental1LineSec']}s"
    )
    print(
        f"  native clean/inc:   Rust {n['rust-native']['cleanFullSec']}s/{n['rust-native']['incremental1LineSec']}s | "
        f"Blood(thin) {n['blood-native-thin']['cleanFullSec']}s/{n['blood-native-thin']['incremental1LineSec']}s | "
        f"MoonBit {n['mbt-native']['cleanFullSec']}s/{n['mbt-native']['incremental1LineSec']}s"
    )

charts_dir = res / "charts"
if charts_dir.is_dir():
    print("\nGenerated 2x Retina Charts:")
    for name in ("typst_3way_latency.png", "typst_3way_footprint.png", "typst_3way_native.png"):
        p = charts_dir / name
        if p.is_file():
            print(f"  [ok] {p} ({p.stat().st_size:,} bytes)")
PY

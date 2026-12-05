#!/usr/bin/env bash
# Antigravity Orchestrator x agent-trunk Sequence v2 benchmark runner.
# Runs `bench/run-agy-sequence-v2.sh` sequentially across profiles (and an optional
# single-model baseline), snapshots `agy --version` & `agy models`, preserves all
# raw stream-json logs, and generates a combined report including actual observed
# models (e.g., Neon/Carbon vs. Hydrogen handoffs & subagent/audit model dispatches).
# Compatible with macOS Bash 3.2+ under `set -euo pipefail`.
#
# Usage:
#   bash bench/run-agy-orchestrator-bench.sh [options]
#
# Options:
#   --suite <name>             Benchmark suite: "sequence-v2" (default) or "track-d"
#   --model <slug>             Orchestrator or fixed model slug from `agy models`
#                              (default: "gemini-pro-orchestrator-neon";
#                              also "gemini-pro-orchestrator" for Carbon)
#   --compare-baseline <slug>  Optional second model to run in the same session
#                              (e.g., "gemini-4-neon-high")
#   --profiles <csv>           Comma-separated profiles (default: "vanilla,agent-trunk")
#   --trials <N>               Trials per condition (default: 3; use 1 for quick smoke test)
#   --effort <level>           Optional --effort passed to agy
#   --swarm                    Invoke Antigravity native /swarm (prepends "/swarm " and
#                              defaults --print-timeout 0 unless overridden)
#   --print-timeout <dur>      Optional --print-timeout passed to agy (e.g. 0, 25m, 45m)
#   --base-ref <ref>           Git base ref (default: main)
#   --out-dir <dir>            Output root (default: /tmp/bench-<suite>-orchestrator[-swarm]-<stamp>)
#   --clean-gemini-dup         Temporarily move ~/.gemini/GEMINI.md and ~/.gemini/skills
#                              aside during agent-trunk runs (auto-restored via trap)
#                              to eliminate --target gemini duplicate rule loading
#   --dry-run                  Print environment diagnostics & planned commands and exit
#   -h, --help                 Show this help
set -euo pipefail

SUITE="sequence-v2"
ORCH_MODEL="gemini-pro-orchestrator-neon"
BASELINE_MODEL=""
PROFILES_CSV="vanilla,agent-trunk"
TRIALS=3
EFFORT=""
SWARM=0
PRINT_TIMEOUT=""
BASE_REF="main"
OUT_ROOT=""
CLEAN_GEMINI_DUP=0
DRY_RUN=0

usage() {
  sed -n '2,31p' "$0" | sed 's/^# \{0,1\}//'
}

require_val() {
  if [ "$#" -lt 2 ] || [ -z "${2:-}" ] || [[ "${2:-}" == --* ]]; then
    echo "Error: $1 requires a non-empty value." >&2
    exit 2
  fi
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --suite)
      require_val "$@"
      SUITE="$2"
      shift 2
      ;;
    --model)
      require_val "$@"
      ORCH_MODEL="$2"
      shift 2
      ;;
    --compare-baseline)
      require_val "$@"
      BASELINE_MODEL="$2"
      shift 2
      ;;
    --profiles)
      require_val "$@"
      PROFILES_CSV="$2"
      shift 2
      ;;
    --trials)
      require_val "$@"
      TRIALS="$2"
      shift 2
      ;;
    --effort)
      require_val "$@"
      EFFORT="$2"
      shift 2
      ;;
    --swarm)
      SWARM=1
      shift
      ;;
    --print-timeout)
      require_val "$@"
      PRINT_TIMEOUT="$2"
      shift 2
      ;;
    --base-ref)
      require_val "$@"
      BASE_REF="$2"
      shift 2
      ;;
    --out-dir)
      require_val "$@"
      OUT_ROOT="$2"
      shift 2
      ;;
    --clean-gemini-dup)
      CLEAN_GEMINI_DUP=1
      shift
      ;;
    --dry-run)
      DRY_RUN=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
done

case "$SUITE" in
  suite-1|sequence-v2) SUITE="sequence-v2" ;;
  suite-2|track-d)     SUITE="track-d" ;;
  *)
    echo "Error: invalid --suite '$SUITE' (expected suite-1 / sequence-v2 or suite-2 / track-d)." >&2
    exit 2
    ;;
esac

if [ -z "$ORCH_MODEL" ]; then
  echo "Error: --model must not be empty." >&2
  exit 2
fi
if ! [[ "$TRIALS" =~ ^[1-9][0-9]*$ ]]; then
  echo "Error: --trials must be a positive integer (got '$TRIALS')." >&2
  exit 2
fi

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
RUN_STAMP="$(date +%Y%m%d-%H%M%S)"
SUITE_SLUG="v2"
SUB_JSONL_NAME="runs-v2.jsonl"
MODE_TITLE="Orchestrator"
OUT_MODE_SLUG="orchestrator"
if [ "$SWARM" -eq 1 ]; then
  MODE_TITLE="Swarm"
  OUT_MODE_SLUG="swarm"
fi
REPORT_TITLE="Antigravity ${MODE_TITLE} × agent-trunk Sequence v2 Report"
if [ "$SUITE" = "track-d" ]; then
  SUITE_SLUG="track-d"
  SUB_JSONL_NAME="runs-track-d.jsonl"
  REPORT_TITLE="Antigravity ${MODE_TITLE} × agent-trunk Track D (Legacy Cohort Migration) Report"
fi

if [ -z "$OUT_ROOT" ]; then
  OUT_ROOT="/tmp/bench-${SUITE_SLUG}-${OUT_MODE_SLUG}-${RUN_STAMP}"
fi
mkdir -p "$OUT_ROOT"

ENV_SNAPSHOT="${OUT_ROOT}/env-snapshot.txt"
COMBINED_JSONL="${OUT_ROOT}/combined-${SUB_JSONL_NAME}"
REPORT_MD="${OUT_ROOT}/report.md"

# Parse comma-separated profiles (Bash 3.2 compatible)
PROFILES=()
IFS=',' read -r -a PROFILES <<< "$PROFILES_CSV"
for p in "${PROFILES[@]}"; do
  case "$p" in
    vanilla|heavy|agent-trunk) ;;
    *)
      echo "Error: invalid profile '$p' in --profiles (expected vanilla, heavy, or agent-trunk)." >&2
      exit 2
      ;;
  esac
done

MODELS_TO_RUN=("$ORCH_MODEL")
if [ -n "$BASELINE_MODEL" ]; then
  MODELS_TO_RUN+=("$BASELINE_MODEL")
fi

# Capture environment & CLI model catalog snapshot
{
  echo "# Antigravity ${MODE_TITLE} Benchmark Environment Snapshot"
  echo "Timestamp: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "Suite:     $SUITE"
  echo "Repo:      $REPO_ROOT (base-ref: $BASE_REF, HEAD: $(git -C "$REPO_ROOT" rev-parse --short HEAD))"
  echo "Models:    ${MODELS_TO_RUN[*]}"
  echo "Profiles:  ${PROFILES[*]}"
  echo "Trials:    $TRIALS"
  echo "Swarm:     $SWARM"
  echo "Timeout:   ${PRINT_TIMEOUT:-<default>}"
  echo "Effort:    ${EFFORT:-<default>}"
  echo "CleanDup:  $CLEAN_GEMINI_DUP"
  echo ""
  echo "## agy --version"
  if command -v agy >/dev/null 2>&1; then
    agy --version 2>&1 || true
  else
    echo "(agy not found on PATH)"
  fi
  echo ""
  echo "## agy models"
  if command -v agy >/dev/null 2>&1; then
    agy models 2>&1 || true
  else
    echo "(skipped: agy not found)"
  fi
  echo ""
  echo "## ~/.gemini global paths present before run"
  for rel in AGENTS.md GEMINI.md skills config/AGENTS.md config/GEMINI.md config/rules config/skills antigravity-cli/skills; do
    if [ -e "$HOME/.gemini/$rel" ] || [ -L "$HOME/.gemini/$rel" ]; then
      echo "  - ~/.gemini/$rel"
    fi
  done
  echo ""
  echo "## ~/.agent-trunk/config.json"
  if [ -f "${AGENT_TRUNK_HOME:-$HOME/.agent-trunk}/config.json" ]; then
    cat "${AGENT_TRUNK_HOME:-$HOME/.agent-trunk}/config.json"
  else
    echo "(not present)"
  fi
} > "$ENV_SNAPSHOT"

echo "[orchestrator-bench] Environment snapshot saved: $ENV_SNAPSHOT"

# Optional cleanup of ~/.gemini/{GEMINI.md,skills} to avoid duplicate loading with ~/.gemini/config/
DUP_BAK=""
DUP_MOVED=()
restore_gemini_dup() {
  if [ -n "$DUP_BAK" ] && [ -d "$DUP_BAK" ]; then
    echo "[orchestrator-bench] Restoring ~/.gemini duplicate paths from $DUP_BAK ..." >&2
    local rel
    for rel in ${DUP_MOVED[@]+"${DUP_MOVED[@]}"}; do
      if [ -e "$DUP_BAK/$rel" ] || [ -L "$DUP_BAK/$rel" ]; then
        rm -rf "${HOME}/.gemini/${rel}"
        mv "$DUP_BAK/$rel" "${HOME}/.gemini/${rel}"
      fi
    done
    rm -rf "$DUP_BAK" 2>/dev/null || true
    DUP_BAK=""
    DUP_MOVED=()
  fi
}

if [ "$CLEAN_GEMINI_DUP" -eq 1 ] && [ "$DRY_RUN" -eq 0 ]; then
  found_dup=()
  for rel in AGENTS.md GEMINI.md skills; do
    if [ -e "$HOME/.gemini/$rel" ] || [ -L "$HOME/.gemini/$rel" ]; then
      found_dup+=("$rel")
    fi
  done
  if [ "${#found_dup[@]}" -gt 0 ]; then
    DUP_BAK="$HOME/.gemini/.bench-dup-bak-${RUN_STAMP}-$$"
    mkdir -p "$DUP_BAK"
    trap restore_gemini_dup EXIT INT TERM HUP
    for rel in "${found_dup[@]}"; do
      mv "$HOME/.gemini/$rel" "$DUP_BAK/$rel"
      DUP_MOVED+=("$rel")
    done
    echo "[orchestrator-bench] Temporarily moved ~/.gemini/{${DUP_MOVED[*]}} -> $DUP_BAK (auto-restored on exit)."
  fi
fi

if [ "$DRY_RUN" -eq 0 ]; then
  if ! command -v agy >/dev/null 2>&1; then
    echo "Error: 'agy' (Antigravity CLI) not found on PATH." >&2
    exit 1
  fi
  if ! command -v jq >/dev/null 2>&1; then
    echo "Error: 'jq' not found on PATH." >&2
    exit 1
  fi
fi

JSONL_FILES=()
SWARM_PREFIX=""
if [ "$SWARM" -eq 1 ]; then
  SWARM_PREFIX="swarm-"
fi
for model in "${MODELS_TO_RUN[@]}"; do
  model_slug="$(printf '%s' "$model" | tr -cs 'A-Za-z0-9._-' '-' | sed 's/^-//;s/-$//')"
  for profile in "${PROFILES[@]}"; do
    sub_dir="${OUT_ROOT}/${SWARM_PREFIX}${profile}-${model_slug}"
    cmd=(bash "$REPO_ROOT/bench/run-agy-sequence-v2.sh" "$profile" "$model" "$BASE_REF" --suite "$SUITE" --trials "$TRIALS" --out-dir "$sub_dir")
    if [ -n "$EFFORT" ]; then
      cmd+=(--effort "$EFFORT")
    fi
    if [ "$SWARM" -eq 1 ]; then
      cmd+=(--swarm)
    fi
    if [ -n "$PRINT_TIMEOUT" ]; then
      cmd+=(--print-timeout "$PRINT_TIMEOUT")
    fi
    if [ "$profile" != "agent-trunk" ]; then
      cmd+=(--isolate-global)
    elif [ "$CLEAN_GEMINI_DUP" -eq 1 ]; then
      cmd+=(--clean-gemini-dup)
    fi

    echo ""
    echo "=== [${OUT_MODE_SLUG}-bench] suite=${SUITE} | profile=${profile} | model=${model} | swarm=${SWARM} | trials=${TRIALS} ==="
    printf '[cmd] '
    printf '%q ' "${cmd[@]}"
    printf '\n'

    if [ "$DRY_RUN" -eq 0 ]; then
      "${cmd[@]}"
      if [ -f "${sub_dir}/${SUB_JSONL_NAME}" ]; then
        JSONL_FILES+=("${sub_dir}/${SUB_JSONL_NAME}")
      fi
    fi
  done
done

if [ "$DRY_RUN" -eq 1 ]; then
  echo ""
  echo "[${OUT_MODE_SLUG}-bench] --dry-run complete. No benchmark trials executed."
  echo "Snapshot: $ENV_SNAPSHOT"
  exit 0
fi

: > "$COMBINED_JSONL"
for jf in ${JSONL_FILES[@]+"${JSONL_FILES[@]}"}; do
  cat "$jf" >> "$COMBINED_JSONL"
done

{
  echo "# ${REPORT_TITLE}"
  echo ""
  echo "- Suite: \`${SUITE}\`"
  echo "- Run Stamp: \`${RUN_STAMP}\`"
  echo "- Models: \`${MODELS_TO_RUN[*]}\`"
  echo "- Profiles: \`${PROFILES[*]}\`"
  echo "- Swarm Mode: \`${SWARM}\`"
  echo "- Trials per condition: \`${TRIALS}\`"
  echo "- Clean Gemini Duplicate Rules: \`${CLEAN_GEMINI_DUP}\`"
  echo "- Environment Snapshot: \`${ENV_SNAPSHOT}\`"
  echo "- Combined JSONL: \`${COMBINED_JSONL}\`"
  echo ""
  node "$REPO_ROOT/bench/summarize-runs.mjs" "$COMBINED_JSONL"
} > "$REPORT_MD"

echo ""
echo "========================================================================"
cat "$REPORT_MD"
echo "========================================================================"
echo ""
echo "Saved report:    $REPORT_MD"
echo "Combined JSONL:  $COMBINED_JSONL"
echo "Raw streams dir: ${OUT_ROOT}/*/streams/"
echo "Inspect single stream timeline:"
echo "  node bench/agy-stream-parser.mjs ${OUT_ROOT}/*/streams/*.ndjson"

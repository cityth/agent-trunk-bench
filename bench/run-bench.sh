#!/usr/bin/env bash
# Unified benchmark entry point for agent-trunk-bench.
# Routes cleanly across Suite 1 (Greenfield CRUD) and Suite 2 (Legacy System Migration)
# and across Claude Code CLI (`claude`) and Antigravity CLI (`agy`), with strict
# global-config isolation (`--setting-sources project`, `--isolate-global`, `--clean-gemini-dup`).
#
# Usage:
#   bash bench/run-bench.sh --host <claude|agy|agy-orchestrator> --suite <suite-1|suite-2> [options]
#
# Options:
#   --host <name>        Target CLI:
#                          claude            Claude Code CLI (`claude -p --output-format json`)
#                          agy               Antigravity CLI single profile (`agy -p --output-format stream-json`)
#                          agy-orchestrator  Antigravity paired runner (`vanilla,agent-trunk` + transcript routing breakdown)
#   --suite <name>       Benchmark suite:
#                          suite-1 (or sequence-v2)  Root Expense HTTP API (3 sequential PRs)
#                          suite-2 (or track-d)      track-d/ Legacy/New System Migration (3 sequential PRs, frozen contract)
#   --profile <name>     Profile for --host claude|agy: vanilla | agent-trunk | heavy (default: agent-trunk)
#   --profiles <csv>     Profiles for --host agy-orchestrator (default: vanilla,agent-trunk)
#   --model <slug>       Model name/slug (default: host default, or gemini-pro-orchestrator-neon for agy-orchestrator)
#   --trials <N>         Independent isolated trials per condition (default: 3)
#   --base-ref <ref>     Git base ref (default: main)
#   --out-dir <dir>      Custom output directory for logs & summary
#   --clean-gemini-dup   (agy | agy-orchestrator) Temporarily move ~/.gemini/{AGENTS.md,GEMINI.md,skills} aside during
#                        agent-trunk runs so Gemini CLI (`--target gemini`) rules are not double-loaded
#   --dry-run            Print resolved runner command (or run agy-orchestrator diagnostics) without executing PRs
#   -h, --help           Show this help
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"

HOST=""
SUITE="suite-1"
PROFILE="agent-trunk"
PROFILE_SET=0
PROFILES_CSV="vanilla,agent-trunk"
PROFILES_SET=0
MODEL=""
TRIALS=3
BASE_REF="main"
OUT_DIR=""
CLEAN_GEMINI_DUP=0
DRY_RUN=0

usage() {
  sed -n '2,27p' "$0" | sed 's/^# \{0,1\}//'
}

require_val() {
  if [ "$#" -lt 2 ] || [ -z "${2:-}" ]; then
    echo "Error: $1 requires a non-empty value." >&2
    exit 2
  fi
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --host)             require_val "$@"; HOST="$2"; shift 2 ;;
    --suite)            require_val "$@"; SUITE="$2"; shift 2 ;;
    --profile)          require_val "$@"; PROFILE="$2"; PROFILE_SET=1; shift 2 ;;
    --profiles)         require_val "$@"; PROFILES_CSV="$2"; PROFILES_SET=1; shift 2 ;;
    --model)            require_val "$@"; MODEL="$2"; shift 2 ;;
    --trials)           require_val "$@"; TRIALS="$2"; shift 2 ;;
    --base-ref)         require_val "$@"; BASE_REF="$2"; shift 2 ;;
    --out-dir)          require_val "$@"; OUT_DIR="$2"; shift 2 ;;
    --clean-gemini-dup) CLEAN_GEMINI_DUP=1; shift ;;
    --dry-run)          DRY_RUN=1; shift ;;
    -h|--help)          usage; exit 0 ;;
    *)
      echo "Unknown option: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
done

case "$SUITE" in
  suite-1|sequence-v2) CANON_SUITE="sequence-v2" ;;
  suite-2|track-d)     CANON_SUITE="track-d" ;;
  *)
    echo "Error: invalid --suite '$SUITE' (expected suite-1 or suite-2)." >&2
    exit 2
    ;;
esac

case "$HOST" in
  claude)
    if [ "$PROFILES_SET" -eq 1 ]; then
      echo "Error: --profiles is only supported with --host agy-orchestrator (use --profile <name> for --host claude)." >&2
      exit 2
    fi
    if [ "$CLEAN_GEMINI_DUP" -eq 1 ]; then
      echo "Error: --clean-gemini-dup applies only to Antigravity hosts (agy or agy-orchestrator)." >&2
      exit 2
    fi
    RESOLVED_MODEL="${MODEL:-default}"
    CMD=(bash "$REPO_ROOT/bench/run-claude-sequence-v2.sh" "$PROFILE" "$RESOLVED_MODEL" "$BASE_REF" --suite "$CANON_SUITE" --trials "$TRIALS")
    if [ -n "$OUT_DIR" ]; then
      CMD+=(--out-dir "$OUT_DIR")
    fi
    ;;
  agy)
    if [ "$PROFILES_SET" -eq 1 ]; then
      echo "Error: --profiles is only supported with --host agy-orchestrator (use --profile <name> for --host agy)." >&2
      exit 2
    fi
    RESOLVED_MODEL="${MODEL:-default}"
    CMD=(bash "$REPO_ROOT/bench/run-agy-sequence-v2.sh" "$PROFILE" "$RESOLVED_MODEL" "$BASE_REF" --suite "$CANON_SUITE" --trials "$TRIALS")
    if [ "$PROFILE" != "agent-trunk" ]; then
      CMD+=(--isolate-global)
    elif [ "$CLEAN_GEMINI_DUP" -eq 1 ]; then
      CMD+=(--clean-gemini-dup)
    fi
    if [ -n "$OUT_DIR" ]; then
      CMD+=(--out-dir "$OUT_DIR")
    fi
    ;;
  agy-orchestrator)
    if [ "$PROFILE_SET" -eq 1 ]; then
      echo "Error: --profile is not supported with --host agy-orchestrator (use --profiles <csv>, e.g. --profiles agent-trunk)." >&2
      exit 2
    fi
    RESOLVED_MODEL="${MODEL:-gemini-pro-orchestrator-neon}"
    CMD=(bash "$REPO_ROOT/bench/run-agy-orchestrator-bench.sh" --suite "$CANON_SUITE" --model "$RESOLVED_MODEL" --profiles "$PROFILES_CSV" --trials "$TRIALS" --base-ref "$BASE_REF")
    if [ "$CLEAN_GEMINI_DUP" -eq 1 ]; then
      CMD+=(--clean-gemini-dup)
    fi
    if [ -n "$OUT_DIR" ]; then
      CMD+=(--out-dir "$OUT_DIR")
    fi
    if [ "$DRY_RUN" -eq 1 ]; then
      exec "${CMD[@]}" --dry-run
    fi
    ;;
  *)
    echo "Error: --host is required (expected claude, agy, or agy-orchestrator)." >&2
    usage >&2
    exit 2
    ;;
esac

if [ "$DRY_RUN" -eq 1 ]; then
  printf '[dry-run] '
  printf '%q ' "${CMD[@]}"
  printf '\n'
  exit 0
fi

exec "${CMD[@]}"

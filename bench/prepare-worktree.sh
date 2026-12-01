#!/usr/bin/env bash
# Prepare a 100% isolated git worktree from HEAD (or a specified base ref) for one benchmark profile:
#   vanilla | heavy | agent-trunk
# Usage:
#   bash bench/prepare-worktree.sh <profile> [worktree-dir] [base-ref] [--suite sequence-v2|track-d]
set -euo pipefail

PROFILE=""
WORKTREE_DIR=""
BASE_REF=""
SUITE="sequence-v2"

while [ "$#" -gt 0 ]; do
  case "$1" in
    --suite)
      SUITE="${2:-}"
      shift 2
      ;;
    -*)
      echo "Unknown option: $1" >&2
      exit 2
      ;;
    *)
      if [ -z "$PROFILE" ]; then
        PROFILE="$1"
      elif [ -z "$WORKTREE_DIR" ]; then
        WORKTREE_DIR="$1"
      elif [ -z "$BASE_REF" ]; then
        BASE_REF="$1"
      else
        echo "Unexpected positional argument: $1" >&2
        exit 2
      fi
      shift
      ;;
  esac
done

WORKTREE_DIR="${WORKTREE_DIR:-../bench-${PROFILE}}"
BASE_REF="${BASE_REF:-HEAD}"

case "$PROFILE" in
  vanilla|heavy|agent-trunk) ;;
  *)
    echo "Usage: bash bench/prepare-worktree.sh <vanilla|heavy|agent-trunk> [worktree-dir] [base-ref] [--suite sequence-v2|track-d]" >&2
    exit 2
    ;;
esac

case "$SUITE" in
  suite-1|sequence-v2) SUITE="sequence-v2" ;;
  suite-2|track-d)     SUITE="track-d" ;;
  *)
    echo "Error: invalid --suite '$SUITE' (expected suite-1 / sequence-v2 or suite-2 / track-d)." >&2
    exit 2
    ;;
esac

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
git -C "$REPO_ROOT" rev-parse --verify "$BASE_REF" >/dev/null 2>&1 || {
  echo "Error: base ref '$BASE_REF' not found." >&2
  exit 1
}

BRANCH="bench/${SUITE}-${PROFILE}-$(date +%Y%m%d-%H%M%S)-$$-${RANDOM}"
git -C "$REPO_ROOT" worktree add -b "$BRANCH" "$WORKTREE_DIR" "$BASE_REF"

ABS_WT="$(cd "$WORKTREE_DIR" && pwd -P)"
TARGET_DIR="$ABS_WT"
AGENTS_SRC="$ABS_WT/bench/profiles/agent-trunk/AGENTS.md"
if [ "$SUITE" = "track-d" ]; then
  TARGET_DIR="$ABS_WT/track-d"
  AGENTS_SRC="$ABS_WT/bench/profiles/agent-trunk/track-d-AGENTS.md"
fi

case "$PROFILE" in
  vanilla)
    echo "[bench] Profile 'vanilla' (suite=${SUITE}): pure app baseline (zero AGENTS.md, zero CLAUDE.md, zero skills)."
    ;;
  heavy)
    mkdir -p "$TARGET_DIR/.claude"
    cp "$ABS_WT/bench/profiles/heavy/CLAUDE.md" "$TARGET_DIR/.claude/CLAUDE.md"
    cp "$ABS_WT/bench/profiles/heavy/CLAUDE.md" "$TARGET_DIR/AGENTS.md"
    echo "[bench] Profile 'heavy' (suite=${SUITE}): installed bloated always-on multi-agent rules into ${TARGET_DIR}."
    ;;
  agent-trunk)
    cp "$AGENTS_SRC" "$TARGET_DIR/AGENTS.md"
    cp "$ABS_WT/bench/profiles/agent-trunk/AUDIT.md" "$TARGET_DIR/AUDIT.md"
    echo "[bench] Profile 'agent-trunk' (suite=${SUITE}): placed AGENTS.md and AUDIT.md in ${TARGET_DIR}."
    ;;
esac

cat <<EOF

Next steps:
  1. Install dependencies once at worktree root:
       cd "$ABS_WT" && npm ci
  2. Launch your coding agent inside the suite working directory (IMPORTANT for Suite 2):
       cd "$TARGET_DIR"

Host isolation checklist (CRITICAL to prevent global config leakage or double-loading):
  - Claude Code:
      * vanilla / heavy:  claude --setting-sources project
      * agent-trunk:      claude   (loads ~/.claude/CLAUDE.md & ~/.claude/skills/lamp)
  - Antigravity CLI (agy) — reads ALL 8 paths under ~/.gemini/ (including Gemini CLI's ~/.gemini/GEMINI.md & ~/.gemini/skills!):
      * vanilla / heavy:  use bench/run-bench.sh (auto --isolate-global across all 8 paths)
      * agent-trunk:      if Gemini CLI (--target gemini) is also installed, pass --clean-gemini-dup so ~/.gemini/GEMINI.md is not double-loaded alongside ~/.gemini/config/rules/*.md
EOF

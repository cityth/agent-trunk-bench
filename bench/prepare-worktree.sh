#!/usr/bin/env bash
# Prepare a 100% isolated git worktree from HEAD (or a specified base ref) for one benchmark profile:
#   vanilla | heavy | agent-trunk
# Usage:
#   bash bench/prepare-worktree.sh <profile> [worktree-dir] [base-ref]
set -euo pipefail

PROFILE="${1:-}"
WORKTREE_DIR="${2:-../bench-${PROFILE}}"
BASE_REF="${3:-HEAD}"

case "$PROFILE" in
  vanilla|heavy|agent-trunk) ;;
  *)
    echo "Usage: bash bench/prepare-worktree.sh <vanilla|heavy|agent-trunk> [worktree-dir] [base-ref]" >&2
    exit 2
    ;;
esac

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
git -C "$REPO_ROOT" rev-parse --verify "$BASE_REF" >/dev/null 2>&1 || {
  echo "Error: base ref '$BASE_REF' not found." >&2
  exit 1
}

BRANCH="bench/${PROFILE}-$(date +%Y%m%d-%H%M%S)-$$-${RANDOM}"
git -C "$REPO_ROOT" worktree add -b "$BRANCH" "$WORKTREE_DIR" "$BASE_REF"

ABS_WT="$(cd "$WORKTREE_DIR" && pwd -P)"

case "$PROFILE" in
  vanilla)
    echo "[bench] Profile 'vanilla': pure app baseline (zero AGENTS.md, zero CLAUDE.md, zero skills)."
    ;;
  heavy)
    mkdir -p "$ABS_WT/.claude"
    cp "$ABS_WT/bench/profiles/heavy/CLAUDE.md" "$ABS_WT/.claude/CLAUDE.md"
    cp "$ABS_WT/bench/profiles/heavy/CLAUDE.md" "$ABS_WT/AGENTS.md"
    echo "[bench] Profile 'heavy': installed bloated always-on multi-agent rules into .claude/CLAUDE.md and AGENTS.md."
    ;;
  agent-trunk)
    cp "$ABS_WT/bench/profiles/agent-trunk/AGENTS.md" "$ABS_WT/AGENTS.md"
    cp "$ABS_WT/bench/profiles/agent-trunk/AUDIT.md" "$ABS_WT/AUDIT.md"
    echo "[bench] Profile 'agent-trunk': placed AGENTS.md (26 lines + Fast Path) and AUDIT.md."
    ;;
esac

cat <<EOF

Next steps inside $ABS_WT:
  cd "$ABS_WT" && npm ci

Host isolation checklist (CRITICAL so global ~/.claude or ~/.gemini never contaminates vanilla/heavy):
  - Claude Code:
      * vanilla / heavy:  claude --setting-sources project
      * agent-trunk:      claude   (uses your installed ~/.claude/ agent-trunk trunk & /lamp)
  - Google Antigravity / Cursor / Copilot:
      * For vanilla / heavy, temporarily disable or move global agent-trunk rules/skills
        (or use a clean OS profile / container) so global rules & lamp are NOT loaded.
      * For agent-trunk, run with your normal agent-trunk global setup enabled.
EOF

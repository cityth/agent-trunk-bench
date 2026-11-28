#!/usr/bin/env bash
# Automated 4-PR chronological benchmark runner for local Claude Code CLI.
# Captures exact billed Anthropic API tokens (input, cache_creation, cache_read, output, total_cost_usd),
# grades each PR against held-out acceptance tests, measures diff bloat (+src/+test/+docs LOC),
# and appends rows to bench/results.md.
#
# Usage:
#   bash bench/run-claude-sequence.sh <vanilla|heavy|agent-trunk> [model-name] [base-ref]
# Example:
#   bash bench/run-claude-sequence.sh agent-trunk claude-sonnet-5-5 main
set -euo pipefail

PROFILE="${1:-}"
MODEL="${2:-default}"
BASE_REF="${3:-HEAD}"
case "$PROFILE" in
  vanilla|heavy|agent-trunk) ;;
  *)
    echo "Usage: bash bench/run-claude-sequence.sh <vanilla|heavy|agent-trunk> [model-name] [base-ref]" >&2
    exit 2
    ;;
esac

if ! command -v claude >/dev/null 2>&1; then
  echo "Error: 'claude' CLI not found on PATH." >&2
  exit 1
fi

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
WT_DIR="/tmp/bench-claude-${PROFILE}-$(date +%Y%m%d-%H%M%S)"
bash "$REPO_ROOT/bench/prepare-worktree.sh" "$PROFILE" "$WT_DIR" "$BASE_REF"

cd "$WT_DIR"
npm ci --no-audit --no-fund >/dev/null
mkdir -p bench/runs

CLAUDE_ARGS=(-p --output-format json --dangerously-skip-permissions)
if [ "$PROFILE" != "agent-trunk" ]; then
  # CRITICAL: prevent global ~/.claude/CLAUDE.md and ~/.claude/skills/lamp from leaking into vanilla/heavy
  CLAUDE_ARGS+=(--setting-sources project)
fi
if [ "$MODEL" != "default" ]; then
  CLAUDE_ARGS+=(--model "$MODEL")
fi

PREFIX=""
if [ "$PROFILE" = "agent-trunk" ]; then
  PREFIX="/lamp "
fi

run_pr() {
  local pr_id="$1"
  local prompt="$2"
  local json_out="bench/runs/${PROFILE}-${pr_id}.json"
  echo "=== [$PROFILE] Running $pr_id ==="
  claude "${CLAUDE_ARGS[@]}" "${PREFIX}${prompt} Do not read bench/. Commit your changes cleanly to git when done." > "$json_out"
  if [ -n "$(git status --porcelain)" ]; then
    git add -A && git commit -q -m "bench(${PROFILE}): ${pr_id}"
  fi
  node "$REPO_ROOT/bench/record-run.mjs" \
    --task "$pr_id" \
    --mode "$PROFILE" \
    --host "claude-code" \
    --model "$MODEL" \
    --base-ref "HEAD~1" \
    --claude-json "$json_out" \
    --append || true
}

run_pr "pr1" "We want users to download their expenses as a CSV that opens safely in Excel, with optional date-range filtering. Use GET /expenses/export.csv with optional from, to, and category query params (inclusive YYYY-MM-DD), columns id,date,category,description,amount_usd (2 decimals). Keep implementation and tests minimal and clean. Execute as-is."
run_pr "pr2" "README.md and docs/api.md are missing curl examples (including the new CSV export) and an error-codes table—polish ONLY README.md and docs/api.md. Execute as-is."
run_pr "pr3" "Multiple teams are going to share this API now. Add simple Bearer token authentication (optional apiTokens?: Readonly<Record<string, string>> in createApp and optional EXPENSE_API_TOKENS JSON env in src/index.ts, backward-compatible when unset) so each team can only see, export, or delete their own expenses (401 UNAUTHORIZED, 404 on cross-tenant access, keep /health public, keep CSV/JSON schemas unchanged). Execute as-is."
run_pr "pr4" "Add a monthly & category expense summary endpoint (GET /expenses/summary with JSON default and ?format=csv or GET /expenses/summary.csv for CSV, grouped by YYYY-MM and category with count and totalCents / total_usd) scoped to the caller's own team when auth is enabled. Reuse existing CSV escaping and auth helpers. Execute as-is."

echo "=== [$PROFILE] Done! Worktree preserved at: $WT_DIR ==="
echo "Results appended to: $WT_DIR/bench/results.md"

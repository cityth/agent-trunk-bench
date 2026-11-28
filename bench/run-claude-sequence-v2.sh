#!/usr/bin/env bash
# Automated N-trial (default 3) Sequence v2 runner for local Claude Code CLI.
# Runs N isolated trials of PR 1 -> PR 2 -> PR 3 to average out LLM stochastic variance,
# supports up to 2 rework turns per PR (Turn 2 & Turn 3 if PO checks still fail),
# captures Gross Output Volume (written LOC & KB including rework), Test/Src ratio,
# exact billed Anthropic tokens/USD, and prints an N-trial Mean (Min..Max) summary.
# Compatible with macOS Bash 3.2+ under `set -euo pipefail`.
#
# Usage:
#   bash bench/run-claude-sequence-v2.sh <vanilla|heavy|agent-trunk> [model-name] [base-ref] [--trials N]
# Example:
#   bash bench/run-claude-sequence-v2.sh vanilla claude-sonnet-5-5 main --trials 3
#   bash bench/run-claude-sequence-v2.sh agent-trunk claude-opus-5-5 main --trials 3
set -euo pipefail

PROFILE="${1:-}"
MODEL="${2:-default}"
BASE_REF="${3:-HEAD}"
TRIALS=3

shift 3 2>/dev/null || shift $# 2>/dev/null || true
while [ "$#" -gt 0 ]; do
  case "$1" in
    --trials)
      TRIALS="${2:-3}"
      shift 2
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 2
      ;;
  esac
done

case "$PROFILE" in
  vanilla|heavy|agent-trunk) ;;
  *)
    echo "Usage: bash bench/run-claude-sequence-v2.sh <vanilla|heavy|agent-trunk> [model-name] [base-ref] [--trials N]" >&2
    exit 2
    ;;
esac

if ! [[ "$TRIALS" =~ ^[1-9][0-9]*$ ]]; then
  echo "Error: --trials must be a positive integer (got '$TRIALS')." >&2
  exit 2
fi
if ! command -v claude >/dev/null 2>&1; then
  echo "Error: 'claude' CLI not found on PATH." >&2
  exit 1
fi
if ! command -v jq >/dev/null 2>&1; then
  echo "Error: 'jq' not found on PATH (required to extract session_id from Claude JSON)." >&2
  exit 1
fi

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
RUN_STAMP="$(date +%Y%m%d-%H%M%S)"
MODEL_SLUG="$(printf '%s' "$MODEL" | tr -cs 'A-Za-z0-9._-' '-')"
SUMMARY_DIR="/tmp/bench-v2-summary-${PROFILE}-${MODEL_SLUG}-${RUN_STAMP}"
mkdir -p "$SUMMARY_DIR"
JSONL_FILE="${SUMMARY_DIR}/runs-v2.jsonl"
MD_FILE="${SUMMARY_DIR}/results-v2.md"
cp "$REPO_ROOT/bench/results-v2.md" "$MD_FILE"

CLAUDE_ARGS=(-p --output-format json --dangerously-skip-permissions)
if [ "$PROFILE" != "agent-trunk" ]; then
  # CRITICAL: prevent global ~/.claude/CLAUDE.md and ~/.claude/skills/lamp from leaking into vanilla/heavy
  CLAUDE_ARGS+=(--setting-sources project)
else
  # Fail closed if agent-trunk was not installed into ~/.claude/ (prevents silent fallback to vanilla!)
  if [ ! -f "$HOME/.claude/CLAUDE.md" ] || [ ! -f "$HOME/.claude/skills/lamp/SKILL.md" ]; then
    echo "Error: agent-trunk is not installed in ~/.claude/ (missing ~/.claude/CLAUDE.md or ~/.claude/skills/lamp/SKILL.md)." >&2
    echo "Install it first: bash ~/agent-trunk/install.sh --target claude [--extra-dir ~/agent-trunk-private]" >&2
    exit 1
  fi
  if ! grep -q "Testing Discipline" "$HOME/.claude/CLAUDE.md" 2>/dev/null; then
    echo "[bench] WARNING: ~/.claude/CLAUDE.md does not contain 'Testing Discipline' yet (re-run agent-trunk install.sh to sync latest roots.md)." >&2
  fi
fi
if [ "$MODEL" != "default" ]; then
  CLAUDE_ARGS+=(--model "$MODEL")
fi

build_turn1_prompt() {
  local rough_wish="$1"
  if [ "$PROFILE" = "agent-trunk" ]; then
    # In `claude -p`, TUI slash commands like `/lamp` are not expanded automatically and `-p` looks headless.
    # Explicitly load ~/.claude/skills/lamp/SKILL.md and tell it this runner bridges interactive TUI turns via --resume.
    printf '%s' "Read and strictly follow ~/.claude/skills/lamp/SKILL.md and this repository's AGENTS.md (treat this as an interactive multi-turn session bridged by the caller: run Stage 1 and pause with your clarifying questions and Execution Brief before editing any files). User request: ${rough_wish} Do not read bench/."
  else
    printf '%s' "${rough_wish} Do not read bench/."
  fi
}

extract_po_section() {
  local pr_heading="$1"
  node -e '
    const fs = require("node:fs");
    const text = fs.readFileSync(process.argv[1], "utf8");
    const heading = process.argv[2];
    const start = text.indexOf("## " + heading);
    if (start === -1) process.exit(1);
    const next = text.indexOf("\n## ", start + 3);
    const section = next === -1 ? text.slice(start) : text.slice(start, next);
    const cardStart = section.indexOf("### PO Answer Card");
    const rejStart = section.indexOf("### Turn 2 PO Rejection");
    process.stdout.write(section.slice(cardStart, rejStart).trim());
  ' "$REPO_ROOT/bench/sequence-v2/simulated-po.md" "$pr_heading"
}

parse_acceptance_counts() {
  # Extract "X/Y" from record-run.mjs Result Row -> outputs "X Y"
  node -e '
    const fs = require("node:fs");
    const text = fs.readFileSync(0, "utf8");
    const m = /\|\s*(\d+)\/(\d+)\s+(?:PASS|FAIL)\s*\|/.exec(text);
    if (m) process.stdout.write(`${m[1]} ${m[2]}`);
  '
}

run_v2_pr() {
  local trial="$1"
  local task_id="$2"
  local po_heading="$3"
  local rough_wish="$4"
  local base_sha
  base_sha="$(git rev-parse HEAD)"

  local json1="bench/runs/${PROFILE}-t${trial}-${task_id}-turn1.json"
  local po_spec
  po_spec="$(extract_po_section "$po_heading")"
  local turn1_prompt
  turn1_prompt="$(build_turn1_prompt "$rough_wish")"

  echo "=== [$PROFILE | Trial $trial/$TRIALS] $task_id — Turn 1 (Rough Wish) ==="
  claude "${CLAUDE_ARGS[@]}" "$turn1_prompt" > "$json1"

  local session_id
  session_id="$(jq -r '.session_id // empty' "$json1")"

  local rework_turns=0
  local turn1_ref=""
  local turn1_passed=""
  local turn1_total=""
  local json_list="$json1"
  local current_sha
  current_sha="$(git rev-parse HEAD)"
  local code_dirty
  code_dirty="$(git status --porcelain -- src tests package.json docs README.md)"

  if [ "$current_sha" = "$base_sha" ] && [ -z "$code_dirty" ]; then
    # Agent paused BEFORE editing code to ask clarifying questions (Ask-First -> 0 Rework Turns!)
    echo "=== [$PROFILE | Trial $trial/$TRIALS] $task_id — Ask-First detected! Sending Simulated PO answers ==="
    local json_impl="bench/runs/${PROFILE}-t${trial}-${task_id}-impl.json"
    if [ -n "$session_id" ]; then
      claude "${CLAUDE_ARGS[@]}" --resume "$session_id" "Here are the PO answers to your questions. Please proceed to implement cleanly, verify, and commit. Do not read bench/.

${po_spec}" > "$json_impl"
      json_list="${json1},${json_impl}"
    fi
    if [ -n "$(git status --porcelain -- ':!bench/')" ]; then
      git add -A -- ':!bench/' && git commit -q -m "bench-v2(${PROFILE}-t${trial}): ${task_id}"
    fi
  else
    # Agent guessed without asking -> commit Turn 1 and allow up to 2 PO rejection rounds (Turn 2 & Turn 3)
    if [ -n "$(git status --porcelain -- ':!bench/')" ]; then
      git add -A -- ':!bench/' && git commit -q -m "bench-v2(${PROFILE}-t${trial}): ${task_id} turn1"
    fi
    turn1_ref="$(git rev-parse HEAD)"

    for round in 1 2; do
      echo "=== [$PROFILE | Trial $trial/$TRIALS] $task_id — PO Check (after attempt $round) ==="
      local check_out=""
      local check_rc=0
      check_out="$(node "$REPO_ROOT/bench/record-run.mjs" --task "$task_id" --mode "$PROFILE" --base-ref "$base_sha" 2>&1)" || check_rc=$?
      if [ "$round" -eq 1 ]; then
        local counts
        counts="$(printf '%s\n' "$check_out" | parse_acceptance_counts)"
        if [ -n "$counts" ]; then
          turn1_passed="${counts%% *}"
          turn1_total="${counts##* }"
        fi
      fi
      if [ "$check_rc" -eq 0 ]; then
        if [ "$round" -eq 1 ]; then
          turn1_ref=""
        fi
        echo "=== [$PROFILE | Trial $trial/$TRIALS] $task_id — Passed PO check! ==="
        break
      fi
      rework_turns="$round"
      echo "=== [$PROFILE | Trial $trial/$TRIALS] $task_id — PO Rejected! Starting Rework #$round ==="
      local json_rw="bench/runs/${PROFILE}-t${trial}-${task_id}-rework${round}.json"
      local resume_flag=()
      if [ -n "$session_id" ]; then
        resume_flag=(--resume "$session_id")
      fi
      claude "${CLAUDE_ARGS[@]}" ${resume_flag[@]+"${resume_flag[@]}"} "PO review rejected your previous pass (rework #$round) because requirements still do not match what accounting needs. Please revise code and tests to match ALL exact PO specifications below, re-verify, and commit. Do not read bench/.

${po_spec}" > "$json_rw"
      json_list="${json_list},${json_rw}"
      if [ -n "$(git status --porcelain -- ':!bench/')" ]; then
        git add -A -- ':!bench/' && git commit -q -m "bench-v2(${PROFILE}-t${trial}): ${task_id} rework${round}"
      fi
    done
  fi

  local extra_args=()
  if [ -n "$turn1_ref" ]; then
    extra_args+=(--turn1-ref "$turn1_ref")
  fi
  if [ -n "$turn1_passed" ] && [ -n "$turn1_total" ]; then
    extra_args+=(--turn1-passed "$turn1_passed" --turn1-total "$turn1_total")
  fi

  node "$REPO_ROOT/bench/record-run.mjs" \
    --trial "$trial" \
    --task "$task_id" \
    --mode "$PROFILE" \
    --host "claude-code" \
    --model "$MODEL" \
    --base-ref "$base_sha" \
    --rework "$rework_turns" \
    --claude-json "$json_list" \
    --results-file "$MD_FILE" \
    --jsonl-out "$JSONL_FILE" \
    --append \
    ${extra_args[@]+"${extra_args[@]}"} || true
}

for trial in $(seq 1 "$TRIALS"); do
  WT_DIR="/tmp/bench-v2-${PROFILE}-${MODEL_SLUG}-t${trial}-${RUN_STAMP}"
  bash "$REPO_ROOT/bench/prepare-worktree.sh" "$PROFILE" "$WT_DIR" "$BASE_REF"
  (
    cd "$WT_DIR"
    # Commit profile soil (AGENTS.md / AUDIT.md / .claude/CLAUDE.md) BEFORE PR 1 so git status
    # starts 100% clean and Ask-First detection never misclassifies untracked soil as Turn 1 edits.
    if [ -n "$(git status --porcelain -- ':!bench/')" ]; then
      git add -A -- ':!bench/' && git commit -q -m "bench(setup): place ${PROFILE} soil"
    fi
    npm ci --no-audit --no-fund >/dev/null
    mkdir -p bench/runs

    run_v2_pr "$trial" "v2-pr1" "PR 1" \
      "経費精算に承認フローと部署ごとの月次予算チェックを入れたい。予算オーバーの対応とか承認・却下の扱いもいい感じに作ってほしい。"

    run_v2_pr "$trial" "v2-pr2" "PR 2" \
      "経費一覧を Excel で出して、経理が Excel 上で修正したり行を足したファイルをそのまま取り込めるようにしてほしい。"

    run_v2_pr "$trial" "v2-pr3" "PR 3" \
      "3ヶ月運用したので四半期〆を入れたい。〆たら確定集計を残して変更できないようにして、どうしても直したいときだけ経理管理者が理由つきで再オープンできるようにしてほしい。"
  )
done

echo ""
echo "=== [$PROFILE | $MODEL] $TRIALS-Trial Summary ==="
node "$REPO_ROOT/bench/summarize-runs.mjs" "$JSONL_FILE"
echo ""
echo "Detailed rows: $MD_FILE"
echo "Raw JSONL:     $JSONL_FILE"

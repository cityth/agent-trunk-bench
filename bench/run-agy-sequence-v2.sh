#!/usr/bin/env bash
# Automated N-trial (default 3) Sequence v2 runner for local Antigravity CLI (`agy`).
# Captures exact Antigravity token usage (input, cache_read, output, thinking),
# Files Read & Tool Calls (from `--output-format stream-json`), Gross Written LOC & KB,
# Rework Turns & Churn, Test/Src ratio, Wall Time, and Hidden Acceptance pass rate.
# Compatible with macOS Bash 3.2+ under `set -euo pipefail`.
#
# Usage:
#   bash bench/run-agy-sequence-v2.sh <vanilla|heavy|agent-trunk> [model-slug] [base-ref] [--trials N] [--effort LEVEL] [--isolate-global]
# Example:
#   bash bench/run-agy-sequence-v2.sh vanilla     gemini-4-neon-high main --trials 3 --isolate-global
#   bash bench/run-agy-sequence-v2.sh agent-trunk gemini-4-neon-high main --trials 3
set -euo pipefail

PROFILE="${1:-}"
MODEL="${2:-default}"
BASE_REF="${3:-HEAD}"
TRIALS=3
EFFORT=""
ISOLATE_GLOBAL=0
OUT_DIR=""

shift 3 2>/dev/null || shift $# 2>/dev/null || true
while [ "$#" -gt 0 ]; do
  case "$1" in
    --trials)
      TRIALS="${2:-3}"
      shift 2
      ;;
    --effort)
      EFFORT="${2:-}"
      shift 2
      ;;
    --out-dir)
      OUT_DIR="${2:-}"
      shift 2
      ;;
    --isolate-global)
      ISOLATE_GLOBAL=1
      shift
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
    echo "Usage: bash bench/run-agy-sequence-v2.sh <vanilla|heavy|agent-trunk> [model-slug] [base-ref] [--trials N] [--effort LEVEL] [--out-dir DIR] [--isolate-global]" >&2
    exit 2
    ;;
esac

if ! [[ "$TRIALS" =~ ^[1-9][0-9]*$ ]]; then
  echo "Error: --trials must be a positive integer (got '$TRIALS')." >&2
  exit 2
fi
if ! command -v agy >/dev/null 2>&1; then
  echo "Error: 'agy' (Antigravity CLI) not found on PATH." >&2
  echo "Install it first: curl -fsSL https://antigravity.google/cli/install.sh | bash" >&2
  exit 1
fi
if ! command -v jq >/dev/null 2>&1; then
  echo "Error: 'jq' not found on PATH." >&2
  exit 1
fi

# ---------------------------------------------------------------------------
# Fail-closed soil & global-isolation guards for ALL global paths read by `agy`
# Official Antigravity CLI docs:
#   Rules:  ~/.gemini/{AGENTS.md,GEMINI.md}, ~/.gemini/config/{AGENTS.md,GEMINI.md,rules/*.md}
#   Skills: ~/.gemini/config/skills, ~/.gemini/skills, ~/.gemini/antigravity-cli/skills
# ---------------------------------------------------------------------------
GEMINI_DIR="$HOME/.gemini"
AGY_CFG_DIR="$GEMINI_DIR/config"
AGY_GLOBAL_REL_PATHS=(
  "AGENTS.md"
  "GEMINI.md"
  "skills"
  "config/AGENTS.md"
  "config/GEMINI.md"
  "config/rules"
  "config/skills"
  "antigravity-cli/skills"
)
ISOLATION_BAK=""
ISOLATED_RELS=()
restore_global_config() {
  if [ -n "$ISOLATION_BAK" ] && [ -d "$ISOLATION_BAK" ]; then
    echo "[bench] Restoring ~/.gemini global rules/skills from $ISOLATION_BAK ..." >&2
    local rel
    for rel in ${ISOLATED_RELS[@]+"${ISOLATED_RELS[@]}"}; do
      if [ -e "$ISOLATION_BAK/$rel" ] || [ -L "$ISOLATION_BAK/$rel" ]; then
        mkdir -p "$(dirname "$GEMINI_DIR/$rel")"
        rm -rf "${GEMINI_DIR:?}/$rel"
        mv "$ISOLATION_BAK/$rel" "$GEMINI_DIR/$rel"
      fi
    done
    rm -rf "$ISOLATION_BAK" 2>/dev/null || true
    ISOLATION_BAK=""
    ISOLATED_RELS=()
  fi
}

if [ "$PROFILE" != "agent-trunk" ]; then
  found_globals=()
  found_count=0
  for rel in "${AGY_GLOBAL_REL_PATHS[@]}"; do
    p="$GEMINI_DIR/$rel"
    if [ -e "$p" ] || [ -L "$p" ]; then
      found_globals+=("$rel")
      found_count=$((found_count + 1))
    fi
  done
  if [ "$found_count" -gt 0 ]; then
    if [ "$ISOLATE_GLOBAL" -eq 1 ]; then
      ISOLATION_BAK="$GEMINI_DIR/.bench-isolate-bak-$(date +%Y%m%d-%H%M%S)-$$"
      mkdir -p "$ISOLATION_BAK"
      trap restore_global_config EXIT INT TERM HUP
      for rel in "${found_globals[@]}"; do
        mkdir -p "$(dirname "$ISOLATION_BAK/$rel")"
        mv "$GEMINI_DIR/$rel" "$ISOLATION_BAK/$rel"
        ISOLATED_RELS+=("$rel")
      done
      echo "[bench] Isolated ~/.gemini global rules/skills (${ISOLATED_RELS[*]}) -> $ISOLATION_BAK (auto-restored on exit)." >&2
    else
      echo "Error: global rules/skills detected under ~/.gemini/ (${found_globals[*]}) while running '$PROFILE'." >&2
      echo "Re-run with --isolate-global (temporarily moves them aside and auto-restores via trap), or move them manually." >&2
      exit 1
    fi
  fi
else
  if [ ! -e "$AGY_CFG_DIR/rules/principles.md" ] || [ ! -e "$AGY_CFG_DIR/skills/lamp/SKILL.md" ]; then
    echo "Error: agent-trunk is not installed in ~/.gemini/config/ (missing rules/principles.md or skills/lamp/SKILL.md)." >&2
    echo "Install it first: bash ~/agent-trunk/install.sh --target antigravity [--extra-dir ~/agent-trunk-private]" >&2
    exit 1
  fi
  if [ -e "$GEMINI_DIR/GEMINI.md" ] || [ -e "$GEMINI_DIR/skills" ]; then
    echo "[bench] NOTE: ~/.gemini/GEMINI.md or ~/.gemini/skills also exist (e.g. from --target gemini); agy CLI loads both ~/.gemini/ and ~/.gemini/config/, which may add duplicate prompt tokens." >&2
  fi
  if ! grep -q "Testing Discipline" "$AGY_CFG_DIR/rules/roots.md" 2>/dev/null; then
    echo "[bench] WARNING: ~/.gemini/config/rules/roots.md does not contain 'Testing Discipline' yet." >&2
  fi
fi

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
RUN_STAMP="$(date +%Y%m%d-%H%M%S)"
MODEL_SLUG="$(printf '%s' "$MODEL" | tr -cs 'A-Za-z0-9._-' '-')"
if [ -n "$OUT_DIR" ]; then
  SUMMARY_DIR="$OUT_DIR"
else
  SUMMARY_DIR="/tmp/bench-v2-agy-${PROFILE}-${MODEL_SLUG}-${RUN_STAMP}"
fi
STREAMS_DIR="${SUMMARY_DIR}/streams"
mkdir -p "$SUMMARY_DIR" "$STREAMS_DIR"
JSONL_FILE="${SUMMARY_DIR}/runs-v2.jsonl"
MD_FILE="${SUMMARY_DIR}/results-v2.md"
if [ ! -f "$MD_FILE" ]; then
  cp "$REPO_ROOT/bench/results-v2.md" "$MD_FILE"
fi

AGY_ARGS=(--output-format stream-json --dangerously-skip-permissions --print-timeout 25m)
if [ "$MODEL" != "default" ]; then
  AGY_ARGS+=(--model "$MODEL")
fi
if [ -n "$EFFORT" ]; then
  AGY_ARGS+=(--effort "$EFFORT")
fi

build_turn1_prompt() {
  local rough_wish="$1"
  if [ "$PROFILE" = "agent-trunk" ]; then
    printf '%s' "Read and strictly follow ~/.gemini/config/skills/lamp/SKILL.md and this repository's AGENTS.md (treat this as an interactive multi-turn session bridged by the caller: run Stage 1 and pause with your clarifying questions and Execution Brief before editing any files). User request: ${rough_wish} Do not read bench/."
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

extract_conv_id() {
  local ndjson_path="$1"
  jq -r 'select(.conversation_id != null and .conversation_id != "") | .conversation_id' "$ndjson_path" 2>/dev/null | head -n 1
}

parse_acceptance_counts() {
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

  local stream1="bench/runs/agy-${PROFILE}-t${trial}-${task_id}-turn1.ndjson"
  local po_spec
  po_spec="$(extract_po_section "$po_heading")"
  local turn1_prompt
  turn1_prompt="$(build_turn1_prompt "$rough_wish")"

  local t_start
  t_start="$(date +%s)"

  echo "=== [agy | $PROFILE | Trial $trial/$TRIALS] $task_id — Turn 1 (Rough Wish) ==="
  agy -p "$turn1_prompt" "${AGY_ARGS[@]}" > "$stream1"

  local conv_id
  conv_id="$(extract_conv_id "$stream1")"

  local rework_turns=0
  local turn1_ref=""
  local turn1_passed=""
  local turn1_total=""
  local stream_list="$stream1"
  local current_sha
  current_sha="$(git rev-parse HEAD)"
  local code_dirty
  code_dirty="$(git status --porcelain -- src tests package.json docs README.md)"

  if [ "$current_sha" = "$base_sha" ] && [ -z "$code_dirty" ]; then
    echo "=== [agy | $PROFILE | Trial $trial/$TRIALS] $task_id — Ask-First detected! Sending Simulated PO answers ==="
    local stream_impl="bench/runs/agy-${PROFILE}-t${trial}-${task_id}-impl.ndjson"
    local conv_flag=()
    if [ -n "$conv_id" ]; then
      conv_flag=(--conversation "$conv_id")
    fi
    agy -p "Here are the PO answers to your questions. Please proceed to implement cleanly, verify, and commit. Do not read bench/.

${po_spec}" "${AGY_ARGS[@]}" ${conv_flag[@]+"${conv_flag[@]}"} > "$stream_impl"
    stream_list="${stream1},${stream_impl}"
    if [ -n "$(git status --porcelain -- ':!bench/')" ]; then
      git add -A -- ':!bench/' && git commit -q -m "bench-v2(agy-${PROFILE}-t${trial}): ${task_id}"
    fi
  else
    if [ -n "$(git status --porcelain -- ':!bench/')" ]; then
      git add -A -- ':!bench/' && git commit -q -m "bench-v2(agy-${PROFILE}-t${trial}): ${task_id} turn1"
    fi
    turn1_ref="$(git rev-parse HEAD)"

    for round in 1 2; do
      echo "=== [agy | $PROFILE | Trial $trial/$TRIALS] $task_id — PO Check (after attempt $round) ==="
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
        echo "=== [agy | $PROFILE | Trial $trial/$TRIALS] $task_id — Passed PO check! ==="
        break
      fi
      rework_turns="$round"
      echo "=== [agy | $PROFILE | Trial $trial/$TRIALS] $task_id — PO Rejected! Starting Rework #$round ==="
      local stream_rw="bench/runs/agy-${PROFILE}-t${trial}-${task_id}-rework${round}.ndjson"
      local conv_flag=()
      if [ -n "$conv_id" ]; then
        conv_flag=(--conversation "$conv_id")
      fi
      agy -p "PO review rejected your previous pass (rework #$round) because requirements still do not match what accounting needs. Please revise code and tests to match ALL exact PO specifications below, re-verify, and commit. Do not read bench/.

${po_spec}" "${AGY_ARGS[@]}" ${conv_flag[@]+"${conv_flag[@]}"} > "$stream_rw"
      stream_list="${stream_list},${stream_rw}"
      if [ -n "$(git status --porcelain -- ':!bench/')" ]; then
        git add -A -- ':!bench/' && git commit -q -m "bench-v2(agy-${PROFILE}-t${trial}): ${task_id} rework${round}"
      fi
    done
  fi

  local t_end
  t_end="$(date +%s)"
  local elapsed=$((t_end - t_start))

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
    --host "antigravity-cli" \
    --model "$MODEL" \
    --base-ref "$base_sha" \
    --rework "$rework_turns" \
    --seconds "$elapsed" \
    --agy-stream "$stream_list" \
    --results-file "$MD_FILE" \
    --jsonl-out "$JSONL_FILE" \
    --append \
    ${extra_args[@]+"${extra_args[@]}"} || true

  local saved_stream
  for saved_stream in bench/runs/agy-"${PROFILE}"-t"${trial}"-"${task_id}"-*.ndjson; do
    if [ -f "$saved_stream" ]; then
      cp "$saved_stream" "$STREAMS_DIR/"
    fi
  done
}

for trial in $(seq 1 "$TRIALS"); do
  WT_DIR="/tmp/bench-v2-agy-${PROFILE}-${MODEL_SLUG}-t${trial}-${RUN_STAMP}"
  bash "$REPO_ROOT/bench/prepare-worktree.sh" "$PROFILE" "$WT_DIR" "$BASE_REF"
  (
    cd "$WT_DIR"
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
echo "=== [agy | $PROFILE | $MODEL] $TRIALS-Trial Summary ==="
node "$REPO_ROOT/bench/summarize-runs.mjs" "$JSONL_FILE"
echo ""
echo "Detailed rows: $MD_FILE"
echo "Raw JSONL:     $JSONL_FILE"

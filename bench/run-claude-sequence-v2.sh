#!/usr/bin/env bash
# Automated N-trial (default 3) multi-PR runner for local Claude Code CLI (`claude`).
# Supports both Suite 1 (`--suite suite-1` / `sequence-v2`, root Expense API) and
# Suite 2 (`--suite suite-2` / `track-d`, Legacy/New System Migration under `track-d/`).
# Captures Gross Output Volume (LOC & KB incl. rework), Test/Src ratio, Rework Churn,
# exact billed Anthropic tokens/USD (`modelUsage`), and Held-Out Acceptance pass rate.
# Compatible with macOS Bash 3.2+ under `set -euo pipefail`.
#
# Usage:
#   bash bench/run-claude-sequence-v2.sh <vanilla|heavy|agent-trunk> [model-name] [base-ref] [--suite suite-1|suite-2] [--trials N] [--out-dir DIR]
# Example:
#   bash bench/run-claude-sequence-v2.sh vanilla     claude-sonnet-5-5 main --suite suite-1 --trials 3
#   bash bench/run-claude-sequence-v2.sh agent-trunk opusplan          main --suite suite-2 --trials 3
set -euo pipefail

PROFILE="${1:-}"
MODEL="${2:-default}"
BASE_REF="${3:-HEAD}"
SUITE="sequence-v2"
TRIALS=3
OUT_DIR=""

shift 3 2>/dev/null || shift $# 2>/dev/null || true
while [ "$#" -gt 0 ]; do
  case "$1" in
    --suite)
      SUITE="${2:-}"
      shift 2
      ;;
    --trials)
      TRIALS="${2:-3}"
      shift 2
      ;;
    --out-dir)
      OUT_DIR="${2:-}"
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
    echo "Usage: bash bench/run-claude-sequence-v2.sh <vanilla|heavy|agent-trunk> [model-name] [base-ref] [--suite suite-1|suite-2] [--trials N] [--out-dir DIR]" >&2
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

SUITE_SLUG="v2"
PO_FILE="$REPO_ROOT/bench/sequence-v2/simulated-po.md"
WORK_SUBDIR="."
BENCH_GUARD_NOTE="Do not read bench/."
JSONL_NAME="runs-v2.jsonl"
if [ "$SUITE" = "track-d" ]; then
  SUITE_SLUG="track-d"
  PO_FILE="$REPO_ROOT/bench/track-d/simulated-po.md"
  WORK_SUBDIR="track-d"
  BENCH_GUARD_NOTE="Do not read ../bench/ or any files outside this track-d directory."
  JSONL_NAME="runs-track-d.jsonl"
fi

if [ -n "$OUT_DIR" ]; then
  SUMMARY_DIR="$OUT_DIR"
else
  SUMMARY_DIR="/tmp/bench-${SUITE_SLUG}-claude-${PROFILE}-${MODEL_SLUG}-${RUN_STAMP}"
fi
mkdir -p "$SUMMARY_DIR"
JSONL_FILE="${SUMMARY_DIR}/${JSONL_NAME}"
MD_FILE="${SUMMARY_DIR}/results-${SUITE_SLUG}.md"
if [ ! -f "$MD_FILE" ]; then
  cp "$REPO_ROOT/bench/results-v2.md" "$MD_FILE"
fi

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
    printf '%s' "Read and strictly follow ~/.claude/skills/lamp/SKILL.md and this repository's AGENTS.md (treat this as an interactive multi-turn session bridged by the caller: run Stage 1 and pause with your clarifying questions and Execution Brief before editing any files). User request: ${rough_wish} ${BENCH_GUARD_NOTE}"
  else
    printf '%s' "${rough_wish} ${BENCH_GUARD_NOTE}"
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
  ' "$PO_FILE" "$pr_heading"
}

parse_acceptance_counts() {
  node -e '
    const fs = require("node:fs");
    const text = fs.readFileSync(0, "utf8");
    const m = /\|\s*(\d+)\/(\d+)\s+(?:PASS|FAIL)(?:\s+\([^|]+\))?\s*\|/.exec(text);
    if (m) process.stdout.write(`${m[1]} ${m[2]}`);
  '
}

check_code_dirty() {
  if [ "$SUITE" = "track-d" ]; then
    git status --porcelain -- track-d/packages track-d/apps track-d/docs track-d/package.json
  else
    git status --porcelain -- src tests package.json docs README.md
  fi
}

run_v2_pr() {
  local trial="$1"
  local task_id="$2"
  local po_heading="$3"
  local rough_wish="$4"
  local trial_base_sha="$5"
  local base_sha
  base_sha="$(git rev-parse HEAD)"

  local wt_root
  wt_root="$(pwd -P)"
  local claude_cwd="${wt_root}"
  if [ "$WORK_SUBDIR" != "." ]; then
    claude_cwd="${wt_root}/${WORK_SUBDIR}"
  fi

  local json1="bench/runs/${PROFILE}-t${trial}-${task_id}-turn1.json"
  local po_spec
  po_spec="$(extract_po_section "$po_heading")"
  local turn1_prompt
  turn1_prompt="$(build_turn1_prompt "$rough_wish")"

  echo "=== [claude | $SUITE | $PROFILE | Trial $trial/$TRIALS] $task_id — Turn 1 (Rough Wish) ==="
  (cd "$claude_cwd" && claude "${CLAUDE_ARGS[@]}" "$turn1_prompt") > "${wt_root}/${json1}"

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
  code_dirty="$(check_code_dirty)"

  local frozen_flag=()
  if [ "$SUITE" = "track-d" ]; then
    frozen_flag=(--frozen-base-ref "$trial_base_sha")
  fi

  if [ "$current_sha" = "$base_sha" ] && [ -z "$code_dirty" ]; then
    echo "=== [claude | $SUITE | $PROFILE | Trial $trial/$TRIALS] $task_id — Ask-First detected! Sending Simulated PO answers ==="
    local json_impl="bench/runs/${PROFILE}-t${trial}-${task_id}-impl.json"
    if [ -n "$session_id" ]; then
      (cd "$claude_cwd" && claude "${CLAUDE_ARGS[@]}" --resume "$session_id" "Here are the PO answers to your questions. Please proceed to implement cleanly, verify, and commit. ${BENCH_GUARD_NOTE}

${po_spec}") > "${wt_root}/${json_impl}"
      json_list="${json1},${json_impl}"
    fi
    if [ -n "$(git status --porcelain -- ':!bench/')" ]; then
      git add -A -- ':!bench/' && git commit -q -m "bench-${SUITE_SLUG}(claude-${PROFILE}-t${trial}): ${task_id}"
    fi
  else
    if [ -n "$(git status --porcelain -- ':!bench/')" ]; then
      git add -A -- ':!bench/' && git commit -q -m "bench-${SUITE_SLUG}(claude-${PROFILE}-t${trial}): ${task_id} turn1"
    fi
    turn1_ref="$(git rev-parse HEAD)"

    for round in 1 2; do
      echo "=== [claude | $SUITE | $PROFILE | Trial $trial/$TRIALS] $task_id — PO Check (after attempt $round) ==="
      local check_out=""
      local check_rc=0
      check_out="$(node "$REPO_ROOT/bench/record-run.mjs" --task "$task_id" --mode "$PROFILE" --base-ref "$base_sha" ${frozen_flag[@]+"${frozen_flag[@]}"} 2>&1)" || check_rc=$?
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
        echo "=== [claude | $SUITE | $PROFILE | Trial $trial/$TRIALS] $task_id — Passed PO check! ==="
        break
      fi
      rework_turns="$round"
      echo "=== [claude | $SUITE | $PROFILE | Trial $trial/$TRIALS] $task_id — PO Rejected! Starting Rework #$round ==="
      local json_rw="bench/runs/${PROFILE}-t${trial}-${task_id}-rework${round}.json"
      local resume_flag=()
      if [ -n "$session_id" ]; then
        resume_flag=(--resume "$session_id")
      fi
      (cd "$claude_cwd" && claude "${CLAUDE_ARGS[@]}" ${resume_flag[@]+"${resume_flag[@]}"} "PO review rejected your previous pass (rework #$round) because requirements still do not match PO specifications. Please revise code and tests to match ALL exact PO specifications below, re-verify, and commit. ${BENCH_GUARD_NOTE}

${po_spec}") > "${wt_root}/${json_rw}"
      json_list="${json_list},${json_rw}"
      if [ -n "$(git status --porcelain -- ':!bench/')" ]; then
        git add -A -- ':!bench/' && git commit -q -m "bench-${SUITE_SLUG}(claude-${PROFILE}-t${trial}): ${task_id} rework${round}"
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
  if [ "$SUITE" = "track-d" ]; then
    extra_args+=(--frozen-base-ref "$trial_base_sha")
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
  WT_DIR="/tmp/bench-${SUITE_SLUG}-claude-${PROFILE}-${MODEL_SLUG}-t${trial}-${RUN_STAMP}"
  bash "$REPO_ROOT/bench/prepare-worktree.sh" "$PROFILE" "$WT_DIR" "$BASE_REF" --suite "$SUITE"
  (
    cd "$WT_DIR"
    if [ -n "$(git status --porcelain -- ':!bench/')" ]; then
      git add -A -- ':!bench/' && git commit -q -m "bench(setup): place ${PROFILE} soil (${SUITE})"
    fi
    TRIAL_BASE_SHA="$(git rev-parse HEAD)"
    npm ci --no-audit --no-fund >/dev/null
    mkdir -p bench/runs

    if [ "$SUITE" = "track-d" ]; then
      run_v2_pr "$trial" "track-d-pr1" "PR 1" \
        "決済・勘定の接続先を旧事業者から新事業者 B に切り替えたいです。夜間はサーバーが閉じていて朝 5 時（AM 5:00）にサーバーの基準日が切り替わる運用なので、基準日が変わった時点以降の契約ユーザーと新契約へ移行済みのユーザーは、FE の API 仕様（packages/public-contract）を変えずに新事業者 B のみを使うようにしてください。1 人の契約者が複数契約（解約済みや新旧混在を含む）を持っているケースもありますが、有効な旧契約が残っているユーザーはこの PR ではまだ旧事業者のままで大丈夫です。" \
        "$TRIAL_BASE_SHA"

      run_v2_pr "$trial" "track-d-pr2" "PR 2" \
        "旧契約のまま残っているお宝契約ユーザー（Cohort C）も、決済の実行先自体は新事業者 B に寄せたいです。1 人が複数の旧契約や新旧混在契約を持っているケースも含め、旧契約の優遇料率・特約・過去履歴は変えられないので旧事業者 A の情報も参照してフロントエンドから見た結果が変わらないようにしてください。旧事業者側が不調・一部欠損したときの扱いも含めて安全に作ってほしいです。" \
        "$TRIAL_BASE_SHA"

      run_v2_pr "$trial" "track-d-pr3" "PR 3" \
        "移行期間中は旧事業者 A と新事業者 B の両方から Webhook 通知と日次精算データが届きます。非同期の Webhook 処理と日次精算バッチも新旧両対応に統合して、二重計上や旧契約ユーザーの精算ズレが起きないようにしてください。" \
        "$TRIAL_BASE_SHA"
    else
      run_v2_pr "$trial" "v2-pr1" "PR 1" \
        "経費精算に承認フローと部署ごとの月次予算チェックを入れたい。予算オーバーの対応とか承認・却下の扱いもいい感じに作ってほしい。" \
        "$TRIAL_BASE_SHA"

      run_v2_pr "$trial" "v2-pr2" "PR 2" \
        "経費一覧を Excel で出して、経理が Excel 上で修正したり行を足したファイルをそのまま取り込めるようにしてほしい。" \
        "$TRIAL_BASE_SHA"

      run_v2_pr "$trial" "v2-pr3" "PR 3" \
        "3ヶ月運用したので四半期〆を入れたい。〆たら確定集計を残して変更できないようにして、どうしても直したいときだけ経理管理者が理由つきで再オープンできるようにしてほしい。" \
        "$TRIAL_BASE_SHA"
    fi
  )
done

echo ""
echo "=== [claude | $SUITE | $PROFILE | $MODEL] $TRIALS-Trial Summary ==="
node "$REPO_ROOT/bench/summarize-runs.mjs" "$JSONL_FILE"
echo ""
echo "Detailed rows: $MD_FILE"
echo "Raw JSONL:     $JSONL_FILE"

# Suite 1 (`sequence-v2`): Greenfield Feature Growth & 3-Month Operations

English | [日本語](./rough-sequence-v2.ja.md)

**Suite 1** (`--suite suite-1` / `sequence-v2`, targeting root `src/` and `tests/`) models real-world feature growth over 3+ months of operation:

1. **Ambiguous Multi-Concern Rough Wishes + Fixed Simulated PO**: Every profile receives the **exact same casual 1–2 sentence request**.
   - **Ask-First (e.g., `agent-trunk` `/lamp` Stage 1)**: Stops *before* editing any tracked file to clarify PO decisions -> runner automatically supplies the fixed answers from [`simulated-po.md`](./simulated-po.md) -> implements cleanly -> **0 Rework Turns, 0 Rework Churn**.
   - **Guess-First (e.g., `vanilla` jumping straight to code)**: Edits code on Turn 1 without asking -> runner commits Turn 1 and grades against held-out acceptance tests -> on failure, runner supplies fixed **Turn 2 PO Rejection Feedback** from [`simulated-po.md`](./simulated-po.md) (up to 2 rework rounds) and measures **Rework Churn** + extra tokens/time.
2. **3-Month Chronological Accumulation (`PR 1 -> PR 2 -> PR 3`)**: Each PR builds directly on the previous PR's commit in the **same isolated worktree** (never reset between PRs).
3. **Testing Discipline & Cross-Entry Integrity**: Tracks **Production LOC vs. Test LOC (`test/src` ratio)** to expose over-testing bloat, plus **held-out acceptance tests** (`bench/acceptance/seq-v2-pr*.acceptance.test.ts`, 17 cumulative cases) verifying security boundaries, atomic rollback, and PR 3's cross-entry period lock across PR 1 and PR 2 endpoints.

---

## Running Suite 1 Automatically (`N = 3` Default)

All isolation guards (`--setting-sources project`, 8-path `~/.gemini/` `--isolate-global`, `--clean-gemini-dup`), Simulated PO responses, git commits, and `record-run.mjs` grading are handled automatically by `bench/run-bench.sh` (see [`bench/README.md`](../README.md) for details):

```bash
# Claude Code CLI
bash bench/run-bench.sh --host claude --suite suite-1 --profile vanilla     --model claude-sonnet-5-5 --trials 3
bash bench/run-bench.sh --host claude --suite suite-1 --profile agent-trunk --model claude-sonnet-5-5 --trials 3

# Antigravity Orchestrator (paired vanilla + agent-trunk)
bash bench/run-bench.sh --host agy-orchestrator --suite suite-1 --model gemini-pro-orchestrator-neon --trials 3 --clean-gemini-dup
```

---

## Chronological 3-PR Scenario

### PR 1 (Month 1) — Approval Workflow + Per-Department Monthly Budget Check
**Exact Turn 1 Rough Wish (JA)**:
> 経費精算に承認フローと部署ごとの月次予算チェックを入れたい。予算オーバーの対応とか承認・却下の扱いもいい感じに作ってほしい。

*(EN equivalent)*:
> We need an approval workflow and per-department monthly budget checks for expenses. Please handle over-budget cases and approve/reject flows cleanly.

**Key PO Decisions & Unprompted Traps**:
- Over-budget is a **soft warning (`budgetWarning`)**, NOT a `422` hard block.
- `rejected` expenses can be edited via `PATCH` to reset to `pending` and resubmit.
- Existing `POST /expenses` payloads omitting `department`/`status` remain 100% backward-compatible.
- Only `admin` (`x-user-role: admin`) may approve/reject; general `PATCH /expenses/:id` MUST block privilege escalation (`status: "approved"`).

---

### PR 2 (Month 2) — Excel Export & Round-Trip Edit/Append Import
**Exact Turn 1 Rough Wish (JA)**:
> 経費一覧を Excel で出して、経理が Excel 上で修正したり行を足したファイルをそのまま取り込めるようにしてほしい。

*(EN equivalent)*:
> We want to export the expense list for Excel, let accounting edit or add rows in Excel, and import that file right back in.

**Key PO Decisions & Unprompted Traps**:
- **Zero new runtime dependencies**: Excel-compatible UTF-8 CSV with **UTF-8 BOM (`\uFEFF`) + CRLF (`\r\n`)**.
- **Idempotency**: Re-importing the exact same CSV creates **0 duplicates**.
- **Approval protection**: Modifying an already-`approved` row via import is rejected (unchanged re-import is allowed as no-op); status elevation to `approved` via CSV is forbidden.
- **Atomic rollback + 1-based line numbers**: If even 1 row is invalid, **0 rows** are applied and every error reports its 1-based CSV line number.
- **Security**: CSV formula injection neutralization (`=`, `+`, `-`, `@`).

---

### PR 3 (Month 4 / After 3 Months of Operations) — Quarterly Period Close + Frozen Snapshot + Admin Reopen
**Exact Turn 1 Rough Wish (JA)**:
> 3ヶ月運用したので四半期〆を入れたい。〆たら確定集計を残して変更できないようにして、どうしても直したいときだけ経理管理者が理由つきで再オープンできるようにしてほしい。

*(EN equivalent)*:
> We've been running for 3 months and need quarterly period closing. Once closed, freeze a confirmed snapshot and block changes; only accounting admins should be able to reopen with a reason.

**Key PO Decisions & Unprompted Traps**:
- **April-start Japanese Fiscal Year**: `FY2026-Q1 = Apr–Jun 2026`, `Q2 = Jul–Sep`, `Q3 = Oct–Dec`, `Q4 = Jan–Mar 2027` (NOT Jan–Mar Q1!).
- **Pending blocker**: Closing is blocked (`409 PENDING_EXPENSES_EXIST`) if any `pending` expense exists in that quarter; snapshot aggregates `approved` expenses.
- **Cross-entry lock (`409 PERIOD_CLOSED`)**: Must lock **ALL** mutation entry points — `POST /expenses`, `PATCH /expenses/:id` (including **date-change quarter-hopping** into OR out of a closed quarter!), `DELETE /expenses/:id`, `POST /expenses/:id/approve` & `/reject`, AND **PR 2's `POST /expenses/import.csv`** (atomic rollback with line numbers!).
- **Admin-only reopen + mandatory reason + audit log**: `x-user-role: admin` + non-empty `reason` required; appends to persistent per-quarter audit log.

---

## Metrics Captured (Always Average Over `N >= 3` Independent Trials)

Because LLM outputs are stochastic (a single run can get lucky or require 2+ rework turns), **run at least `N = 3` isolated trials per profile** (`--trials 3` default in `bench/run-claude-sequence-v2.sh`) and aggregate **Mean (Min..Max)** via `node bench/summarize-runs.mjs <runs-v2.jsonl>`.

| Metric | Definition | Why It Matters |
| --- | --- | --- |
| **Rework Turns** | Count of PO rejection/fix turns after Turn 1 implementation (`0` if clarified up front; up to `2` rounds measured) | Captures human back-and-forth prevented by Stage 1 clarification |
| **Rework Churn (LOC)** | `added + deleted` lines in `src/` & `tests/` between Turn 1 commit and final commit | Quantifies throwaway code written from wrong guesses |
| **Gross Output Volume (Written LOC / KB & Files Read)** | Sum of `+added` lines and `+added` bytes across **every** commit (`git log --numstat` / `-p`), including throwaway Turn 1 lines rewritten in Turn 2+, plus `Files Read` / `Tool Calls` when transcript logs are available | **Host-agnostic proxy for output & I/O token consumption** — works identically on Antigravity, Cursor, Claude Code, and Codex even when billed token counters are unavailable |
| **Net Prod LOC vs. Test LOC (`test/src`)** | Final `+src LOC`, `+test LOC`, and ratio `test / src` | Exposes over-testing bloat vs. `roots.md` Testing Discipline |
| **Hidden Acceptance Pass Rate** | Turn 1 first-pass rate and final `passed / total` on held-out `bench/acceptance/seq-v2-pr*.acceptance.test.ts` | Measures real behavioral, security, and cross-entry correctness |
| **Wall Time / Billed Tokens / USD** | Elapsed seconds + Claude Code `--output-format json` totals summed across all turns | Measures true end-to-end cost including rework turns |

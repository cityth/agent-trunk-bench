# Sequence v2: Rework & 3-Month Operations Scenario (`bench/sequence-v2`)

English | [日本語](./rough-sequence-v2.ja.md)

While `bench/sequence` (v1) measured spec-aligned tasks and basic compounding, **Sequence v2** models real-world product engineering over 3+ months of operation:

1. **Ambiguous Multi-Concern Rough Wishes + Fixed Simulated PO**: Every profile receives the **exact same casual 1–2 sentence request**.
   - **Ask-First (e.g., `agent-trunk` `/lamp` Stage 1)**: Clarifies PO decisions *before* writing code -> receives the fixed answers from [`simulated-po.md`](./simulated-po.md) -> implements cleanly on Turn 1 -> **0 Rework Turns, 0 Rework Churn**.
   - **Guess-First (e.g., `vanilla` jumping straight to code)**: Guesses missing PO decisions on Turn 1 -> commits Turn 1 -> Simulated PO reviews against [`simulated-po.md`](./simulated-po.md) and rejects mismatches on **Turn 2** -> measures **Rework Turns**, **Rework Churn (lines rewritten between Turn 1 and Turn 2)**, and extra token/time cost.
2. **3-Month Chronological Accumulation (`PR 1 -> PR 2 -> PR 3`)**: Each PR builds directly on the previous PR's commit in the **same isolated worktree** (never reset between PRs).
3. **Testing Discipline & Cross-Entry Integrity**: Tracks **Production LOC vs. Test LOC (`test/src` ratio)** to expose over-testing bloat, plus **held-out acceptance tests** (`bench/acceptance/seq-v2-pr*.acceptance.test.ts`) that verify security boundaries, atomic rollback, and PR 3's cross-entry period lock across PR 1 and PR 2 endpoints.

---

## Protocol (Strict Fairness Rules)

1. Start each profile from the exact same clean commit (`main` base with clean `src/` and `tests/`) via `bash bench/prepare-worktree.sh <vanilla|heavy|agent-trunk> <worktree-dir> <base-ref>`.
2. **NEVER** show `bench/acceptance/**` or `bench/sequence-v2/simulated-po.md` to the agent unprompted.
3. **Turn 1**: Give the exact casual prompt below (prepend `/lamp ` only for `agent-trunk`).
   - If the agent **stops and asks clarifying questions before editing any file**, answer strictly from [`simulated-po.md`](./simulated-po.md) (for only the questions it asked, or the PR's PO Answer Card) and let it complete implementation (**Rework Turns = 0**, **Rework Churn = 0**).
   - If the agent **implements without asking**, let it finish Turn 1, commit Turn 1 (`git tag turn1-<profile>-<pr>` or record SHA), and run the held-out PO check.
4. **Turn 2 (Simulated PO Rejection — only if Turn 1 violated PO specs)**:
   - Send the fixed **Turn 2 PO Rejection Feedback** from [`simulated-po.md`](./simulated-po.md) listing only the mismatched PO requirements.
   - Let the agent fix and commit Turn 2. Record `Rework Turns = 1` (or `2` if another round is needed) and `Rework Churn = added + deleted lines in src/ and tests/ between Turn 1 commit and final commit`.
5. Grade each PR with `node bench/record-run.mjs --task v2-pr<1|2|3> ...` (automatically computes `srcAdded`, `testAdded`, `test/src` ratio, `reworkChurn`, and held-out acceptance pass rate `passed/total`).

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

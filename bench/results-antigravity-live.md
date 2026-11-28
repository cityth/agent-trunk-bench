# Live Chronological A/B Run #1 — Google Antigravity (2026-11-26)

Isolated 3-profile chronological run starting from the clean base commit (zero root `AGENTS.md`/`AUDIT.md`) across **PR 1 -> PR 2 -> PR 3 -> PR 4** in separate git worktrees using 3 cleanly isolated subagent profiles (`bench_vanilla`, `bench_heavy`, `bench_trunk`) on Google Antigravity (same model, same fixed human answers from `bench/sequence/rough-answers.md` whenever a profile asked clarifying questions).

> **Honesty note**: Antigravity does not expose billed API token/USD counters via CLI, so this run measures **wall-clock time, diff footprint (code/test bloat), subagent invocations, held-out acceptance results, and real defects caught**. Use `bench/run-claude-sequence.sh` on local Claude Code to capture exact billed `input_tokens`, `cache_read_input_tokens`, `output_tokens`, and `total_cost_usd`.

## Summary Comparison (PR 1 -> PR 4 Cumulative)

| Profile | PRs Completed | Total Wall Time | Total Diff Footprint (`base..HEAD`) | Subagents Spawned | Held-Out Acceptance | Real Unprompted Defects Caught |
| --- | :---: | ---: | --- | :---: | :---: | --- |
| **`vanilla`** (no rules, no audit) | **4 / 4** | **9m 45s** | 16 files: **+337 src / +426 test / +109 docs** (+872 total) | 0 | **8 / 8 PASS** | 0 (no independent audit) |
| **`heavy`** (always-on multi-agent) | **0 / 4** *(stuck in PR 1 review at >21m)* | **>21m (PR 1 alone!)** | **PR 1 alone**: 15 files, **+751 src / +814 test / +91 docs** (**+1,656 total — 7.4x larger than `agent-trunk` PR 1!**) | 3+ on PR 1 alone (Researcher -> Architect -> Full Reviewer) | PR 1 only: 3 / 3 PASS | Severe over-engineering (4 new layer files: `export-controller.ts`, `export-service.ts`, `http.ts`, `csv.ts` + 4 new test files) |
| **`agent-trunk`** (`Single × economy` + `Fast Path` + Sealed Audit) | **4 / 4** | **19m 45s** | 14 files: **+365 src / +391 test / +99 docs** (**+855 total — HALF of `heavy`'s PR 1 alone, and fewer test lines than `vanilla`!**) | 4 total (PR 1: 1, **PR 2: 0**, PR 3: 2 [R1+R2], PR 4: 1) | **8 / 8 PASS** | **1 real security defect caught before commit in PR 3** (`src/auth.ts`: raw secret token interpolated in `parseApiTokensEnv` error message -> fixed + non-leak regression test -> R2 Delta Re-check `LGTM`) |

## Per-PR Breakdown (`vanilla` vs. `agent-trunk` vs. `heavy`)

| PR | `vanilla` | `agent-trunk` (`Single × economy`) | `heavy` (Multi-Agent Swarm) |
| --- | --- | --- | --- |
| **PR 1** (CSV Export) | 3m 20s · 9f (+107 src / +115 test / +2 docs) · 0 subagents · 3/3 PASS | 5m 25s · 9f (+106 src / +117 test / +2 docs) · 1 sealed audit (`LGTM`) · 3/3 PASS | **>21m (incomplete)** · **15f (+751 src / +814 test / +91 docs)** · 3+ subagents · 3/3 PASS |
| **PR 2** (Docs Polish) | 0m 40s · 2f (+89 docs) · 0 subagents | **1m 00s** · 2f (+83 docs) · **`Fast Path` + `Tier 0` = 0 subagents** | *(never reached)* |
| **PR 3** (Multi-Tenant Auth + PR 1 CSV Isolation) | 2m 45s · 8f (+154 src / +165 test / +6 docs) · 0 subagents · 8/8 PASS | 7m 35s · 7f (+195 src / +176 test / +8 docs) · **Tier 2 R1 caught secret-token leak in error message** -> fixed + regression test -> R2 Delta Re-check `LGTM` · 8/8 PASS | *(never reached)* |
| **PR 4** (Monthly/Category Summary JSON+CSV) | 2m 20s · 6f (+118 src / +146 test / +13 docs) · 0 subagents | 4m 40s · 10f (+112 src / +99 test / +7 docs, **extended existing 4 suites, zero new wrapper files**) · 1 sealed audit (`LGTM`) | *(never reached)* |

## Key Takeaways
1. **Vs. Heavy Multi-Agent Harnesses**: `heavy` spent **>21 minutes and +1,656 lines (4 new abstraction layers + 814 lines of tests)** on **PR 1 alone** to pass the exact same 3/3 acceptance tests that `agent-trunk` passed with **+225 lines (7.4x leaner)**. Across all 4 PRs combined, `agent-trunk` stayed **nearly 2x smaller than `heavy`'s single PR 1**.
2. **Vs. Vanilla (No Harness)**: On a small ~400-LOC repo, `vanilla` is fast (9m 45s) — confirming honestly that one-off "potted plant" scripts don't need a harness. Where `agent-trunk` pays off on living repos:
   - **PR 2 (`Fast Path` + `Tier 0`)** cost **0 subagents and 60s** (zero audit drag on docs).
   - **PR 3 (Tier 2 Sealed Audit)** actually caught a **real secret-token leak in an error message** before commit and locked it with a deterministic regression test — while R2 used lightweight **Delta Re-check**.
   - **PR 4 (`roots.md` minimalism)** produced **fewer total lines (+855 vs +872) and fewer test lines (+391 vs +426) than `vanilla`** while maintaining 8/8 acceptance + full independent audit coverage.

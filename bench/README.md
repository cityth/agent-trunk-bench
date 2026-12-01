# A/B Benchmark Protocol (Soil Isolation + Chronological Payoff)

A single throwaway script ("a potted plant") does not need a harness. `agent-trunk` is built for **living, growing repositories where a small upfront investment in the soil (`AGENTS.md`, deterministic checks, `roots.md`) compounds across sequential PRs** — preventing multi-thousand-line rework churn, `test/src` bloat, and cross-feature regressions.

## 1. Strict Soil Isolation (Zero Cross-Contamination)

Base commits intentionally contain **no `AGENTS.md`, no `AUDIT.md`, and no `.claude/`** in the repository root. Use `bench/prepare-worktree.sh` to create isolated worktrees:

```bash
bash bench/prepare-worktree.sh vanilla     ../bench-vanilla     main
bash bench/prepare-worktree.sh heavy       ../bench-heavy       main
bash bench/prepare-worktree.sh agent-trunk ../bench-agent-trunk main
```

- **Claude Code (`claude`)**: `run-claude-sequence-v2.sh` automatically passes **`--setting-sources project`** for `vanilla` / `heavy` (verified 0% leakage of `~/.claude/CLAUDE.md` and `~/.claude/skills/lamp`), and fails closed if `~/.claude/CLAUDE.md` or `~/.claude/skills/lamp/SKILL.md` is missing for `agent-trunk`.
- **Antigravity CLI (`agy`)**: `run-agy-sequence-v2.sh` has fail-closed detection for **all 8 global paths read by `agy`** (`~/.gemini/{AGENTS.md,GEMINI.md,skills}`, `~/.gemini/config/{AGENTS.md,GEMINI.md,rules,skills}`, `~/.gemini/antigravity-cli/skills`). Pass `--isolate-global` when running `vanilla` / `heavy` (temporarily moves them aside and auto-restores via `trap`), and **never run `agy` `vanilla --isolate-global` concurrently with `agy` `agent-trunk`** on the same user profile.

## 2. Benchmark Tracks

| Track | Prompt Style | Execution Shape | Best For |
| --- | --- | --- | --- |
| **Track D: Backend Legacy-Cohort Migration** ([`track-d/rough-track-d.md`](./track-d/rough-track-d.md)) | Ambiguous Strangler Fig migration wishes + frozen FE contract + fixed Simulated PO ([`track-d/simulated-po.md`](./track-d/simulated-po.md)) | **PR 1 -> PR 2 -> PR 3 sequentially** (`--suite track-d`, `N >= 3` trials) across `apps/api` + `apps/worker` + shared `packages/user-db` | Higher-difficulty backend domain invariants: grandfathered multi-contract cohorts (1 user -> N contracts), AM 5:00 JST rollover & gateway closure, fail-closed partial-failure isolation, and mid-project Ask-First persistence |
| **Track C (Primary v2): Rework & 3-Month Operations** ([EN](./sequence-v2/rough-sequence-v2.md) / [JA](./sequence-v2/rough-sequence-v2.ja.md)) | Ambiguous multi-concern business wishes + fixed Simulated PO ([`simulated-po.md`](./sequence-v2/simulated-po.md)) | **PR 1 (Month 1) -> PR 2 (Month 2) -> PR 3 (Month 4) sequentially** in the same worktree (`N >= 3` trials) | Real-world business requests: contrasts **ask-first (0 rework)** vs. **guess-first (Turn 2 PO rejection & rework churn)**, Gross Output Volume (LOC/KB), `test/src` ratio, and **PR 3 cross-entry period locks across PR 1 & PR 2 endpoints** |
| **Track A (v1): Rough-Wish 4-PR Sequence** ([`sequence/rough-sequence.md`](./sequence/rough-sequence.md)) | Casual 1–2 sentence wishes + fixed Q&A card ([`sequence/rough-answers.md`](./sequence/rough-answers.md)) | **PR 0 -> PR 1 -> PR 2 -> PR 3 -> PR 4 sequentially** | Compares `vanilla`, `heavy` always-on multi-agent swarm, and `agent-trunk` (`Fast Path` + `Tier 0` + PR 3 tenant isolation) |
| **Track B (Sanity): Spec-Locked Standalone Tasks** ([`tasks/`](./tasks/)) | Detailed mini-specs (`task1`, `task2`, `task3`) | Single task from `main` | Pure apples-to-apples token overhead when requirements are already fully specified |

## 3. Running Sequence v2 Automatically (`N = 3` Default)

**Claude Code CLI (exact billed tokens + USD):**
```bash
bash bench/run-claude-sequence-v2.sh vanilla     claude-sonnet-5-5 main --trials 3
bash bench/run-claude-sequence-v2.sh agent-trunk claude-sonnet-5-5 main --trials 3
```

**Antigravity CLI (`agy`, run sequentially — never parallel with `--isolate-global`):**
```bash
bash bench/run-agy-sequence-v2.sh vanilla     gemini-4-neon-high main --trials 3 --isolate-global
bash bench/run-agy-sequence-v2.sh agent-trunk gemini-4-neon-high main --trials 3
```

**Antigravity Orchestrator × `agent-trunk` combined benchmark (Sequence v2 or Track D, with actual model breakdown & subagent/audit model tracking):**
```bash
# Dry-run check (snapshots `agy --version`, `agy models`, and ~/.gemini state without executing)
bash bench/run-agy-orchestrator-bench.sh --model gemini-pro-orchestrator-neon --trials 1 --dry-run

# Run Orchestrator (Neon) across vanilla vs. agent-trunk (add --clean-gemini-dup to avoid ~/.gemini/GEMINI.md duplicate loading)
bash bench/run-agy-orchestrator-bench.sh --suite sequence-v2 --model gemini-pro-orchestrator-neon --trials 3 --clean-gemini-dup
bash bench/run-agy-orchestrator-bench.sh --suite track-d     --model gemini-pro-orchestrator-neon --trials 3 --clean-gemini-dup

# Optional: compare Orchestrator directly against single-model baseline in the same report
bash bench/run-agy-orchestrator-bench.sh --model gemini-pro-orchestrator-neon --compare-baseline gemini-4-neon-high --trials 3 --clean-gemini-dup

# Inspect actual model handoff timeline & subagent dispatches from preserved raw stream-json logs
node bench/agy-stream-parser.mjs /tmp/bench-v2-orchestrator-*/agent-trunk-*/streams/*.ndjson

# Mechanical Rollback Gate for harness subtraction experiments (fails closed with exit 1 on regression)
node bench/check-regression.mjs <baseline-runs.jsonl> <candidate-runs.jsonl>
```

**Aggregate the committed 54-PR multi-model JSONL files (`Mean [Min..Max]` + Observed Model Breakdown):**
```bash
node bench/summarize-runs.mjs bench/sonnet-*.jsonl bench/opus-*.jsonl bench/gemini-*.jsonl

# Or aggregate the Antigravity Orchestrator (Neon) N = 3 raw JSONL files (18 PRs):
node bench/summarize-runs.mjs bench/orchestrator-neon-*.jsonl
```

## 4. Published Results

- **Step 2 Economy Subtraction Verification (Orchestrator Neon, Sequence v2 & Track D, N = 3 each, 18 PRs)**: [`results-step2-economy-subtraction.ja.md`](./results-step2-economy-subtraction.ja.md)
- **Track D Step 1 Baseline (Orchestrator Neon, `vanilla` vs. old `agent-trunk`, N = 3, 18 PRs)**: [`results-track-d-orchestrator-old-trunk.ja.md`](./results-track-d-orchestrator-old-trunk.ja.md)
- **Cross-Model Sequence v2 Report (Claude Sonnet 5.5, Claude Opus 5.5, Gemini 4 Neon — N = 3 each, 54 PRs)**: [`results-v2-cross-model.md`](./results-v2-cross-model.md) ([日本語](./results-v2-cross-model.ja.md))
- **Antigravity Orchestrator (`gemini-pro-orchestrator-neon`) Sequence v2 Report (N = 3, 18 PRs, actual parent & subagent model routing)**: [`results-v2-orchestrator.md`](./results-v2-orchestrator.md) ([日本語](./results-v2-orchestrator.ja.md))
- **Antigravity Cloud Live Sequence v2 Report (N = 3, 18 PRs, 6 real pre-commit bugs caught)**: [`results-v2-antigravity-live.md`](./results-v2-antigravity-live.md)
- **Track A (v1) 4-PR Results**: [`results-antigravity-live.md`](./results-antigravity-live.md)

# Benchmark Isolation Protocol & CLI Runner Guide

A throwaway single-file script does not need a harness. `agent-trunk-bench` evaluates **living codebases across sequential PRs**, isolating global agent configs so `vanilla` and `agent-trunk` are compared on identical base commits (`N = 3` trials per condition).

## 1. Strict Soil Isolation (Zero Cross-Contamination)

Base commits intentionally contain **zero `AGENTS.md`, zero `AUDIT.md`, and zero `.claude/`** in either target directory (`./` for Suite 1, `./track-d/` for Suite 2). Provision isolated Git worktrees via `bench/prepare-worktree.sh`:

```bash
# Suite 1: Greenfield Feature Growth (root Expense API, --suite sequence-v2)
bash bench/prepare-worktree.sh vanilla     ../wt-s1-vanilla     main --suite sequence-v2
bash bench/prepare-worktree.sh agent-trunk ../wt-s1-agent-trunk main --suite sequence-v2

# Suite 2: Legacy System Migration (track-d/, --suite track-d)
bash bench/prepare-worktree.sh vanilla     ../wt-s2-vanilla     main --suite track-d
bash bench/prepare-worktree.sh agent-trunk ../wt-s2-agent-trunk main --suite track-d
```

- **Claude Code (`claude`)**: `run-claude-sequence-v2.sh` passes **`--setting-sources project`** for `vanilla` / `heavy` (preventing `~/.claude/CLAUDE.md` and `~/.claude/skills/lamp` from leaking in), and fails closed if `~/.claude/CLAUDE.md` or `~/.claude/skills/lamp/SKILL.md` is missing for `agent-trunk`.
- **Antigravity CLI (`agy`)**: `run-agy-sequence-v2.sh` checks all 8 global paths read by `agy` (`~/.gemini/{AGENTS.md,GEMINI.md,skills}`, `~/.gemini/config/{AGENTS.md,GEMINI.md,rules,skills}`, `~/.gemini/antigravity-cli/skills`). Pass `--isolate-global` for `vanilla` (temporarily moves them aside and restores via `trap`), and `--clean-gemini-dup` for `agent-trunk` if `--target gemini` is also installed on the same machine. **Never run `vanilla --isolate-global` concurrently with `agent-trunk` on the same OS user profile.**

## 2. Suites & Calibration Tracks

### Main Multi-Trial Suites (`N = 3`)

| Suite (`--suite` flag) | Target Directory | Scenario & Grading |
| :--- | :--- | :--- |
| **Suite 1: Greenfield Feature Growth** (`sequence-v2`) | `./` (`src/`, `tests/`, `docs/api.md`) | [Prompts (EN)](./sequence-v2/rough-sequence-v2.md) / [JA](./sequence-v2/rough-sequence-v2.ja.md) + [Simulated PO](./sequence-v2/simulated-po.md). 3 sequential PRs (approvals/budgets -> CSV I/O -> quarterly close) graded by 17 cumulative held-out tests. |
| **Suite 2: Legacy System Migration** (`track-d`) | `./track-d/` (`apps/`, `packages/`, `docs/`) | [Prompts & 3-Layer Setup](./track-d/rough-track-d.md) + [Simulated PO](./track-d/simulated-po.md). 3 sequential PRs across split legacy/new contract systems with a **100% frozen** `packages/public-contract` and 13 cumulative held-out invariant tests (`INV-0..12`). |

### Earlier Calibration Tracks

| Track | Location | Purpose |
| :--- | :--- | :--- |
| **Early Swarm Calibration** *(former Track A / v1)* | [`sequence/`](./sequence/) | 4-PR sequence comparing `vanilla`, always-on 4-subagent `heavy`, and `agent-trunk` ([report](./results-antigravity-live.md)). |
| **Spec-Locked Sanity Check** *(former Track B)* | [`tasks/`](./tasks/) | Standalone fully-specified tasks measuring pure token overhead when zero spec ambiguity exists. |

## 3. Automated Runner Commands (`N = 3` Default)

**Claude Code CLI (Suite 1 — captures exact billed tokens + USD):**
```bash
bash bench/run-claude-sequence-v2.sh vanilla     claude-sonnet-5-5 main --trials 3
bash bench/run-claude-sequence-v2.sh agent-trunk claude-sonnet-5-5 main --trials 3
```

**Antigravity CLI — Single Model (Suite 1 — run sequentially):**
```bash
bash bench/run-agy-sequence-v2.sh vanilla     gemini-4-neon-high main --trials 3 --isolate-global
bash bench/run-agy-sequence-v2.sh agent-trunk gemini-4-neon-high main --trials 3
```

**Antigravity Orchestrator — Suite 1 or Suite 2 (parses actual per-step & subagent models from `transcript.jsonl`):**
```bash
# Dry-run environment & path check
bash bench/run-agy-orchestrator-bench.sh --model gemini-pro-orchestrator-neon --trials 1 --dry-run

# Run Suite 1 (Greenfield CRUD) or Suite 2 (Legacy Migration), N = 3 trials each
bash bench/run-agy-orchestrator-bench.sh --suite sequence-v2 --model gemini-pro-orchestrator-neon --trials 3 --clean-gemini-dup
bash bench/run-agy-orchestrator-bench.sh --suite track-d     --model gemini-pro-orchestrator-neon --trials 3 --clean-gemini-dup

# Parse actual parent & subagent model shares directly from stream/transcript logs
node bench/agy-stream-parser.mjs /tmp/bench-*-orchestrator-*/agent-trunk-*/streams/*.ndjson

# Mechanical Rollback Gate for harness slimming experiments (exits 1 if any quality guardrail regresses)
node bench/check-regression.mjs <baseline-runs.jsonl> <candidate-runs.jsonl>
```

**Aggregate committed JSONL logs (`Mean [Min..Max]` + Observed Model Breakdown):**
```bash
node bench/summarize-runs.mjs bench/sonnet-*.jsonl bench/opus-*.jsonl bench/gemini-*.jsonl
node bench/summarize-runs.mjs bench/orchestrator-neon-*.jsonl
```

## 4. Published Reports

- **Study 1 — Cross-Model Suite 1 (Sonnet 5.5, Opus 5.5, Gemini 4 Neon — 54 PRs)**: [`results-v2-cross-model.md`](./results-v2-cross-model.md) ([日本語](./results-v2-cross-model.ja.md))
- **Study 2 — Antigravity Orchestrator on Suite 1 (18 PRs)**: [`results-v2-orchestrator.md`](./results-v2-orchestrator.md) ([日本語](./results-v2-orchestrator.ja.md))
- **Study 2 — Suite 2 Migration & Harness Slimming (36 PRs)**: [`results-step2-economy-subtraction.md`](./results-step2-economy-subtraction.md) ([日本語: Pre-Slimming](./results-track-d-orchestrator-old-trunk.ja.md) · [日本語: Slimming Comparison](./results-step2-economy-subtraction.ja.md))
- **Supplementary**: [Antigravity Cloud Live (18 PRs)](./results-v2-antigravity-live.md) · [Early Swarm Calibration (4 PRs)](./results-antigravity-live.md)

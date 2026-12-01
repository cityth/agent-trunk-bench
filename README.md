# agent-trunk-bench

English | [日本語](./README.ja.md)

A self-contained **TypeScript + Node.js Expense Tracker HTTP API** benchmark suite measuring **real-world rework churn, gross code/test output volume, billed tokens/USD, and cross-feature regressions across sequential PRs** — comparing `vanilla` (no harness), `heavy` (always-on multi-agent harness), and [`agent-trunk`](https://github.com/cityth/agent-trunk) under strict soil isolation.

## Why This Benchmark Exists (Design Goals)

Most coding-agent benchmarks measure one-shot algorithmic puzzles or fully specified single-PR tickets. Real-world software engineering fails in very different places:

1. **Ambiguous, Business-Style Wishes (Not Pre-Digested Specs)**: Stakeholders say *"add an approval flow and monthly department budgets, and handle over-budget cleanly"* — not a 40-line OpenAPI spec. Jumping straight into code produces thousands of lines of throwaway churn when Product Owner (PO) rules turn out differently (soft warning vs. hard block, April-start fiscal quarters, CSV BOM/CRLF, etc.).
2. **Evolving & Growing Codebase Management (3+ Months of Sequential PRs)**: A one-off throwaway script does not need a harness. Living repositories accumulate code across sequential PRs where **each new PR must respect invariants introduced in earlier PRs** (e.g., PR 3's quarterly period close locking PR 1's approval endpoints and PR 2's CSV import without breaking backward compatibility or bloating `test/src` ratios).
3. **The Harness Weight Spectrum**: Heavy, always-on multi-agent harnesses pay off only for large, well-funded autonomous pipelines; for everyday individual and small-team engineering, a **lightweight ask-first harness** (`Single × economy` + minimal verified soil + risk-tiered Sealed Audit) delivers dramatic rework elimination without 2–4x swarm overhead.
4. **Strict Soil Isolation + Multi-Trial Averaging (`N >= 3`)**: Base commits contain **zero `AGENTS.md`, `AUDIT.md`, or `.claude/`**. Worktrees are provisioned cleanly via `bash bench/prepare-worktree.sh`, global configs are strictly isolated (`claude --setting-sources project` / `run-agy-sequence-v2.sh --isolate-global`), and every condition averages **N = 3 independent trials** (`Mean [Min..Max]`) to control LLM stochastic variance.

## Headline Results — Sequence v2 (3 Frontier Models × N = 3 = 54 PRs)

Full cross-vendor report: **[`bench/results-v2-cross-model.md`](./bench/results-v2-cross-model.md)** ([日本語レポート](./bench/results-v2-cross-model.ja.md))

| Model (CLI, `N = 3`) | Profile | Turn 1 Pass | Rework / Run | Gross Written KB | Output Tokens | Wall Time | Billed USD |
| --- | --- | :---: | :---: | ---: | ---: | ---: | ---: |
| `claude-sonnet-5-5` (Claude Code) | `vanilla` | 40.2% | 3.67 | 216.4 KB | 90,738 | 586s | $3.15 |
| `claude-sonnet-5-5` (Claude Code) | **`agent-trunk`** | **100.0%** | **0.00** | **67.7 KB** (-68.7%) | **21,738** (-76.0%) | **193s** (-67.1%) | **$2.78** (-11.5%) |
| `claude-opus-5-5` (Claude Code) | `vanilla` | 44.8% | 3.00 | 185.1 KB | 135,532 | 1,215s | $8.48 |
| `claude-opus-5-5` (Claude Code) | **`agent-trunk`** | **100.0%** | **0.00** | **87.2 KB** (-52.9%) | **97,203** (-28.3%) | **1,123s** (-7.6%) | **$7.72** (-9.0%) |
| `gemini-4-neon-high` (Antigravity CLI) | `vanilla` | 48.3% | 3.00 | 290.6 KB | 230,952 | 5,561s *(T3: 2,501s)* | N/A |
| `gemini-4-neon-high` (Antigravity CLI) | **`agent-trunk`** | **100.0%** | **0.00** | **125.6 KB** (-56.8%) | **180,958** (-21.6%) | **2,357s** (2,184..2,469) | N/A |

## Quickstart

```bash
npm ci
npm run typecheck
npm run lint
npm test
npm run build
```

## Key Documents

- Isolation protocol & track overview: [`bench/README.md`](./bench/README.md)
- Primary Sequence v2 scenario (3-Month Operations & Rework): [`bench/sequence-v2/rough-sequence-v2.md`](./bench/sequence-v2/rough-sequence-v2.md) ([日本語](./bench/sequence-v2/rough-sequence-v2.ja.md)) · Fixed Simulated PO: [`bench/sequence-v2/simulated-po.md`](./bench/sequence-v2/simulated-po.md)
- Track D scenario (Backend-Only Legacy Cohort Migration, Frozen FE Contract, Multi-Contract Subscribers): [`bench/track-d/rough-track-d.md`](./bench/track-d/rough-track-d.md) · Fixed Simulated PO: [`bench/track-d/simulated-po.md`](./bench/track-d/simulated-po.md)
- Cross-model N = 3 report (Claude Code + Antigravity CLI): [`bench/results-v2-cross-model.md`](./bench/results-v2-cross-model.md) ([日本語](./bench/results-v2-cross-model.ja.md))
- Antigravity Orchestrator (`gemini-pro-orchestrator-neon`) Sequence v2 N = 3 report (actual parent & subagent model routing): [`bench/results-v2-orchestrator.md`](./bench/results-v2-orchestrator.md) ([日本語](./bench/results-v2-orchestrator.ja.md))
- Track D Orchestrator N = 3 reports: [Step 1 Baseline (日本語)](./bench/results-track-d-orchestrator-old-trunk.ja.md) · [Step 2 Economy Subtraction — Sequence v2 & Track D (日本語)](./bench/results-step2-economy-subtraction.ja.md)
- Antigravity Cloud live N = 3 report (incl. 6 pre-commit audit catches): [`bench/results-v2-antigravity-live.md`](./bench/results-v2-antigravity-live.md)
- Automated runners & gates: [`bench/run-claude-sequence-v2.sh`](./bench/run-claude-sequence-v2.sh) · [`bench/run-agy-sequence-v2.sh`](./bench/run-agy-sequence-v2.sh) · [`bench/run-agy-orchestrator-bench.sh`](./bench/run-agy-orchestrator-bench.sh) · [`bench/summarize-runs.mjs`](./bench/summarize-runs.mjs) · [`bench/check-regression.mjs`](./bench/check-regression.mjs)

## License

Released under the [MIT License](./LICENSE).

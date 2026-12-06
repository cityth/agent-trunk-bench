# agent-trunk-bench

English | [日本語](./README.ja.md)

Multi-PR coding-agent benchmark suite for [`agent-trunk`](https://github.com/cityth/agent-trunk). Instead of one-shot algorithmic puzzles, this repository measures **what actually breaks on living codebases across sequential PRs**: spec-misalignment rework, test bloat (`test/src` ratio), cross-PR regressions, token/cost efficiency, and hidden model routing under strict global-config isolation (`N = 3` independent trials per condition).

---

## 1. Repository Layout & The Two Benchmark Suites

Why two suites? Because an agent that looks great on a clean 400-line CRUD app can still collapse on a legacy-constrained backend migration. Both apps live in this repository under isolated paths:

```text
agent-trunk-bench/
├── src/ , tests/ , docs/api.md   # Suite 1 app: Single-service Expense HTTP API (--suite suite-1)
├── track-d/                      # Suite 2 app: Multi-package Legacy/New System Migration (--suite suite-2)
│   ├── apps/{api,worker}/        #   API server & webhook/reconciliation worker
│   ├── packages/public-contract/ #   100% FROZEN frontend contract (any diff = instant FAIL)
│   ├── packages/{legacy-provider,new-provider,user-db}/
│   └── docs/                     #   Architecture & legacy contract docs (shared across all profiles)
├── bench/                        # Isolation scripts, held-out acceptance suites, parsers, raw JSONL & reports
└── docs/assets/                  # Visual benchmark summary diagrams (.drawio.png)
```

| Suite (`--suite` CLI flag) | Target Codebase & Scenario (3 Sequential PRs) | What It Stress-Tests |
| :--- | :--- | :--- |
| **Suite 1: Greenfield Feature Growth**<br>(`--suite suite-1`, root `src/`) | Add (1) approvals & monthly department budgets, (2) CSV import/export, and (3) quarterly period close to a clean single-service TypeScript API. | Whether the agent asks 2–3 ambiguous business rules up front instead of guessing, and avoids `test/src` bloat or cross-endpoint regressions. |
| **Suite 2: Legacy System Migration**<br>(`--suite suite-2`, `track-d/`) | Migrate a backend from a legacy system to a new system while **split contract records** remain in both systems (common in insurance/finance) and `packages/public-contract` is **100% frozen**: (1) AM 5:00 cutover, (2) grandfathered multi-contract hybrid routing + fail-closed partial outage, (3) dual-system webhooks & daily reconciliation. | **Mid-project discipline ("PR 2+ complacency")**: whether the agent keeps verifying specs on PR 2 & PR 3 *after* getting familiar with the repository on PR 1. |

<details>
<summary><strong>Historical folder names (<code>sequence-v2</code>, <code>track-d</code>) &amp; early swarm calibration (<code>heavy</code>)</strong></summary>

- **Early Swarm Calibration (`bench/sequence/` — 4-PR prototype)**: Tested `vanilla` vs. an always-on 4-subagent swarm (`heavy`) vs. `agent-trunk`. Because `heavy` burned >21 min and `+1,656` LOC on PR 1 alone (7.4x bloat), main multi-trial benchmarks focus on `vanilla` vs. lightweight `agent-trunk` (`Single × economy`). Report: [`bench/results-antigravity-live.md`](./bench/results-antigravity-live.md).
- **Spec-Locked Sanity Check (`bench/tasks/`)**: Standalone fully-specified tasks measuring pure prompt overhead when zero ambiguity exists.
- Internal paths `bench/sequence-v2/` (Suite 1) and `track-d/` (Suite 2) are retained for git history and report link stability; `bench/run-bench.sh` accepts `--suite suite-1` and `--suite suite-2`.
</details>

---

## 2. Study 1 — Single Frontier Models on Suite 1 (54 PRs)

3 models × 2 profiles (`vanilla` vs. `agent-trunk`) × `N = 3` trials × 3 sequential PRs = **54 PRs**.
Full report: **[`bench/results-v2-cross-model.md`](./bench/results-v2-cross-model.md)** ([日本語](./bench/results-v2-cross-model.ja.md))

- In `vanilla`, single frontier models asked clarifying questions on **0 out of 27 PRs**, guessing business rules and triggering rework on every trial (`3.0–3.7` reworks/run).
- With `agent-trunk`, all 3 models hit **27/27 first-pass acceptance (0 rework)**, cutting gross code written by **53%–69%** — allowing **Sonnet 5.5 + `agent-trunk` ($2.78 / 193s)** to beat **vanilla Opus 5.5 ($8.48 / 1,215s)** at **~1/3 the cost and 6.3x the speed**.

| Model (CLI, `N = 3` Mean Across 3 PRs) | Profile | Turn-1 Pass | Rework / Run | Gross Written KB | Output Tokens | Wall Time | Billed USD |
| :--- | :--- | :---: | :---: | ---: | ---: | ---: | ---: |
| `claude-sonnet-5-5` (Claude Code) | `vanilla` | 40.2% | 3.67 | 216.4 KB | 90,738 | 586s | $3.15 |
| `claude-sonnet-5-5` (Claude Code) | **`agent-trunk`** | **100.0%** | **0.00** | **67.7 KB** (-68.7%) | **21,738** (-76.0%) | **193s** (-67.1%) | **$2.78** (-11.5%) |
| `claude-opus-5-5` (Claude Code) | `vanilla` | 44.8% | 3.00 | 185.1 KB | 135,532 | 1,215s | $8.48 |
| `claude-opus-5-5` (Claude Code) | **`agent-trunk`** | **100.0%** | **0.00** | **87.2 KB** (-52.9%) | **97,203** (-28.3%) | **1,123s** (-7.6%) | **$7.72** (-9.0%) |
| `gemini-4-neon-high` (Antigravity CLI) | `vanilla` | 48.3% | 3.00 | 290.6 KB | 230,952 | 5,561s *(clean: 2,501s)* | N/A |
| `gemini-4-neon-high` (Antigravity CLI) | **`agent-trunk`** | **100.0%** | **0.00** | **125.6 KB** (-56.8%) | **180,958** (-21.6%) | **2,357s** (2,184..2,469) | N/A |

---

## 3. Study 2 — Host Auto-Router (`Antigravity Orchestrator`) Across Suite 1 & Suite 2 + Harness Slimming (54 PRs)

Next, we tested Antigravity's dynamic router (`gemini-pro-orchestrator-neon`) across **both Suite 1 and Suite 2**, parsing local `transcript.jsonl` logs to expose actual per-step model routing, and verified a slimmed `agent-trunk` (`Pre-Slimming -> Slimmed`) with an automated rollback gate ([`bench/check-regression.mjs`](./bench/check-regression.mjs)).

Full reports: **[`bench/results-v2-orchestrator.md`](./bench/results-v2-orchestrator.md)** (Suite 1) & **[`bench/results-step2-economy-subtraction.md`](./bench/results-step2-economy-subtraction.md)** (Suite 2 + Slimming; [日本語](./bench/results-step2-economy-subtraction.ja.md)).

![Antigravity Orchestrator Hidden Model Routing & CRUD Benchmark](./docs/assets/01-orchestrator-routing.drawio.png)

![Legacy System Migration Reversal & Harness Slimming Benchmark](./docs/assets/02-track-d-and-slimming.drawio.png)

### Four Empirical Takeaways (54 PRs)
1. **Hidden Model Routing Measured**: Parent sessions consistently ran **~59%–67% `gemini-4-hydrogen-high`** and **~33%–41% `gemini-4-neon-high`** (with Neon generating ~47%–57% of output tokens), while **100% of subagent dispatches (0% Neon)** ran on Hydrogen (`hydrogen-tiered-xhigh`).
2. **Suite 1 (Greenfield CRUD)**: `vanilla` Orchestrator spontaneously asked first on **8/9 PRs (88.9%)** and finished in `1,252s` — exposing an unnecessary separate `consistency` subagent in pre-slimming `agent-trunk`.
3. **Suite 2 (Legacy Migration — "PR 2+ Complacency Collapse")**: `vanilla` asked questions on **3/3 PR 1 runs (unfamiliar repo), then dropped to 0/6 on PR 2 & PR 3** once the codebase felt familiar, failing acceptance on every subsequent PR (`2.00` reworks/run, test bloat spiking up to `14.61x`). Slimmed `agent-trunk` held **9/9 Ask-First and 0 rework**, reversing every metric (**`-40.5%` gross LOC, `-48.9%` test LOC, `-26.3%` input tokens, `-39.6%` clean wall time**).
4. **Harness Slimming Improved SNR**: Removing the separate `consistency` subagent and trimming ~20% of redundant always-on prose kept **100% Turn-1 pass** and cut Suite 2 test bloat another **13.6% (`2.42x -> 2.04x`)** without changing a single word of `roots.md`.

| Suite (`N = 3` Mean Across 3 PRs) | Profile | Ask-First | Turn-1 Pass (PRs / Cases) | Rework / Run | Gross LOC | Net `test/src` | Parent Input | Wall Time (Clean) |
| :--- | :--- | :---: | :---: | :---: | ---: | :---: | ---: | ---: |
| **Suite 1** *(Greenfield CRUD)* | `vanilla` | 8/9 (88.9%) | 8/9 PR (94.3%) | 0.33 (380 LOC) | 3,758 | `0.84x` | **3.46M** | **1,252s** |
| **Suite 1** *(Greenfield CRUD)* | **`agent-trunk` (Slimmed)** | **9/9 (100%)** | **9/9 PR (100%)** | **0.00** | **2,996** (-20.3%) | **`0.56x`** (-33.9% test) | 4.60M | 1,912s *(~200s/PR audit)* |
| **Suite 2** *(Legacy Migration)* | `vanilla` | 3/9 (**33.3%**) | **3/9 PR** (92.3%: 24/26) | 2.00 (815 LOC) | 3,784 | `3.96x` *(max 14.6x)* | 6.25M | 2,957s |
| **Suite 2** *(Legacy Migration)* | **`agent-trunk` (Slimmed)** | **9/9 (100%)** | **9/9 PR (100%: 26/26)** | **0.00** | **2,250** (**-40.5%**) | **`2.04x`** (**-48.9% test**) | **4.60M** (**-26.3%**) | **1,786s** (**-39.6%**) |

> **Why Keep a Lightweight Harness? (Not an All-Powerful Framework—Just Thin, Reliable Coverage)**
> `agent-trunk` is intentionally minimal—just **three thin rules** (resolve unknowns before coding, run 0-token checks, and audit diffs in a fresh session with concrete counterexamples; trivial Tier-0 tweaks skip subagents entirely):
> - **Simple CRUD / isolated tweaks**: Modern `vanilla` auto-routers already handle these fine (`1,252s`, `8/9` spontaneous Ask-First).
> - **Everyday multi-PR / legacy-constrained changes (the majority of real work)**: Once complexity rises even slightly, repo familiarity breeds complacency on PR 2+ (`0/6` questions; `3/9` first-pass PRs despite `92.3%` of test items passing). Keeping a lightweight guardrail like `agent-trunk` in place covers the vast majority of day-to-day maintenance traps (`-39.6%` wall time, `-48.9%` test bloat) without heavy multi-agent overhead.

---

## 4. Study 3 — Antigravity Orchestrator vs. `/swarm` on Suite 2 (39 PRs)

Next, we ran a controlled `2 × 2 × N = 3` comparison on **Suite 2 (Legacy System Migration)** pitting execution-side routing (`Orchestrator`) against coordination-side parallelism (`/swarm`), plus a fixed-`Neon` `/swarm` control (`N = 1`).
Full report: **[`bench/results-track-d-swarm.md`](./bench/results-track-d-swarm.md)** ([日本語](./bench/results-track-d-swarm.ja.md))

| Condition (Suite 2, Mean per 3-PR Trial) | `N` | Turn-1 Pass (PRs / Cases) | Rework | Gross LOC | Net `test/src` | Grand Total Input (Parent + Workers/Audit) | Wall Time |
| :--- | :---: | :---: | :---: | ---: | :---: | ---: | ---: |
| **Orchestrator (`vanilla`)** | 3 | 3/9 (`92.3%`) | 2.00 | 3,784 | `3.96x` | 6.25M | 6,536s *(clean: 2,957s)* |
| **Orchestrator + `agent-trunk`** | 3 | **9/9 (`100%`)** | **0.00** | **2,250** | **`2.04x`** | **7.44M** *(parent 4.60M)* | **1,786s (29.8 min)** |
| **Orchestrator + `/swarm` (`vanilla`)** | 3 | **2/9 (`87.2%`)** | **2.67** | **7,221** | **`5.38x`** | **27.48M** *(parent 7.06M + workers 20.42M)* | **3,436s (57.3 min)** |
| **Orchestrator + `/swarm` + `agent-trunk`** | 3 | **9/9 (`100%`)** | **0.00** | 3,022 | `2.97x` | **13.11M** *(parent 5.92M + workers/audit 7.19M)* | **2,001s (33.4 min)** |
| **Fixed `Neon` + `/swarm` + `agent-trunk`** *(ctrl)* | 1 | **3/3 (`100%`)** | **0.00** | 3,168 | `3.74x` | 13.96M *(parent 5.91M + workers 8.06M)* | 2,568s (42.8 min) |

- **Vanilla `/swarm` regressed across every metric** on sequential constrained work (`2/9` first-pass PRs, `5.38x` test bloat, `27.48M` total input, `57.3 min`), whereas adding `agent-trunk` restored **`9/9 (100%)` first-pass** while cutting gross LOC **`-58.1%`**, grand-total input **`-52.3%`**, and wall time **`-41.8%`**.
- **18/18 PR exact handoff mechanism**: When `vanilla` Orchestrator stayed on `Neon` without handing off (6/9 PRs), **70.7% of worker steps burned `Neon`**; under `agent-trunk`, Stage 1 clarification triggered a clean `Neon -> Hydrogen` handoff on 9/9 PRs so **100% of `inherit` workers ran on `Hydrogen`** (plus autonomous `claude-opus-5-5-high` cross-vendor auditing in Trial 3 and the Neon control).
- **Single `Orchestrator + agent-trunk` remains fastest, leanest, and cheapest** (`29.8 min`, `2.04x`, `7.44M` total input) for day-to-day sequential PRs.

---

## 5. Quickstart & Global-Config Isolation (`~/.gemini/` Collision Trap)

```bash
npm ci

# Verify Suite 1 base app (root: Expense HTTP API)
npm run typecheck && npm run lint && npm test && npm run build

# Verify Suite 2 base app (track-d/: Legacy/New System Migration)
npm --prefix track-d run typecheck && npm --prefix track-d run lint && npm --prefix track-d test

# Run automated benchmarks via the unified entry point (dry-run preview)
bash bench/run-bench.sh --host agy-orchestrator --suite suite-2 --clean-gemini-dup --dry-run
bash bench/run-bench.sh --host agy-swarm --suite suite-2 --trials 1 --clean-gemini-dup --dry-run
```

> **Critical Finding — Asymmetric `~/.gemini/` Contamination Between Gemini CLI & Antigravity**:
> While Gemini CLI reads only `~/.gemini/`, **Antigravity CLI (`agy`) loads BOTH `~/.gemini/{GEMINI.md,AGENTS.md,skills}` (Gemini CLI's root) AND `~/.gemini/config/{AGENTS.md,GEMINI.md,rules/*.md,skills}` + `~/.gemini/antigravity-cli/skills` (all 8 paths) simultaneously.** That asymmetry creates three concrete failure patterns when both tools exist on the same machine:
> 1. **Stale / Conflicting Rule Bleed-Through (Everyday Dev Trap)**: Old personal prompts, outdated harness versions, or conflicting rules left in `~/.gemini/GEMINI.md` from earlier Gemini CLI usage are silently injected into Antigravity—even when `~/.gemini/config/` looks clean (Gemini CLI itself seems unaffected, making the bug hard to spot).
> 2. **Same-Harness Double-Loading (`--clean-gemini-dup`)**: Installing the same harness for both `--target gemini` and `--target antigravity` injects identical always-on rules and duplicate `skills/` **twice per turn** in Antigravity, inflating input tokens and degrading prompt signal-to-noise ratio (the exact inverse of our slimming win).
> 3. **Broken `vanilla` Baselines & Troubleshooting (`--isolate-global`)**: Temporarily hiding only `~/.gemini/config/` to test `vanilla` or debug behavior still leaks `~/.gemini/{GEMINI.md,AGENTS.md,skills}` into the session (we caught this in early logs, discarded the contaminated batch, and enforced 8-path `--isolate-global` + `--clean-gemini-dup` in `bench/run-bench.sh`; see **[`bench/README.md`](./bench/README.md)**).

---

## 6. Document & Tooling Index

### Scenarios & Held-Out Rubrics
- **Suite 1 — Greenfield Feature Growth**: [Prompts (EN)](./bench/sequence-v2/rough-sequence-v2.md) · [Prompts (日本語)](./bench/sequence-v2/rough-sequence-v2.ja.md) · [Simulated PO Card](./bench/sequence-v2/simulated-po.md)
- **Suite 2 — Legacy System Migration**: [Prompts & 3-Layer Setup](./bench/track-d/rough-track-d.md) · [Simulated PO Card](./bench/track-d/simulated-po.md) · [Target App Docs](./track-d/docs/architecture.md)

### Benchmark Reports
- **Study 1 — 3 Frontier Models on Suite 1 (54 PRs)**: [English](./bench/results-v2-cross-model.md) · [日本語](./bench/results-v2-cross-model.ja.md)
- **Study 2 — Antigravity Orchestrator on Suite 1 (18 PRs)**: [English](./bench/results-v2-orchestrator.md) · [日本語](./bench/results-v2-orchestrator.ja.md)
- **Study 2 — Suite 2 Migration & Harness Slimming (36 PRs)**: [English Combined](./bench/results-step2-economy-subtraction.md) · [日本語 (Pre-Slimming)](./bench/results-track-d-orchestrator-old-trunk.ja.md) · [日本語 (Slimming Comparison)](./bench/results-step2-economy-subtraction.ja.md)
- **Study 3 — Antigravity Orchestrator vs. `/swarm` (Suite 2, 39 PRs)**: [English](./bench/results-track-d-swarm.md) · [日本語](./bench/results-track-d-swarm.ja.md)
- **Supplementary / Calibration**: [Antigravity Cloud Live (Suite 1, 18 PRs)](./bench/results-v2-antigravity-live.md) · [Early Swarm Calibration (4 PRs)](./bench/results-antigravity-live.md)

### Runners, Parsers & Regression Gates
- Experimental protocol, `~/.gemini/` collision matrix & data inventory: [`bench/README.md`](./bench/README.md) · Soil profiles: [`bench/profiles/`](./bench/profiles/README.md)
- Unified CLI & runners: [`bench/run-bench.sh`](./bench/run-bench.sh) · [`bench/run-claude-sequence-v2.sh`](./bench/run-claude-sequence-v2.sh) · [`bench/run-agy-sequence-v2.sh`](./bench/run-agy-sequence-v2.sh) · [`bench/run-agy-orchestrator-bench.sh`](./bench/run-agy-orchestrator-bench.sh)
- Raw JSONL importer, parsers & rollback gate: [`bench/import-local-runs.sh`](./bench/import-local-runs.sh) · [`bench/agy-stream-parser.mjs`](./bench/agy-stream-parser.mjs) · [`bench/summarize-runs.mjs`](./bench/summarize-runs.mjs) · [`bench/check-regression.mjs`](./bench/check-regression.mjs) · [`bench/verify-harness.mjs`](./bench/verify-harness.mjs)

## License

Released under the [MIT License](./LICENSE).

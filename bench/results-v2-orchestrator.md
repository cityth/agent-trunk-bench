# Sequence v2 Antigravity Orchestrator Report (`gemini-pro-orchestrator-neon` × N = 3 = 18 PRs)

English | [日本語](./results-v2-orchestrator.ja.md)

## 1. Benchmark Intent & Experimental Conditions

Antigravity's **Orchestrator** mode (`gemini-pro-orchestrator-neon`) dynamically routes steps inside a single session between heavier reasoning models (`gemini-4-neon-high`) and faster execution models (`gemini-4-hydrogen-high`). This report evaluates **Orchestrator `vanilla` vs. Orchestrator `agent-trunk`** on Sequence v2 (`N = 3` trials × 3 cumulative PRs = 18 PRs) and inspects local `agy` `transcript.jsonl` logs to measure **actual per-step and per-subagent models** rather than relying on the wrapper slug alone.

- **Host CLI / Model**: `agy 1.5.19`, `--model gemini-pro-orchestrator-neon` (run via `bench/run-agy-orchestrator-bench.sh --trials 3 --clean-gemini-dup`).
- **Base Commit & Isolation**: Started from clean `main` (`70c7826`, zero root `AGENTS.md`/`AUDIT.md`), identical rough wishes ([`rough-sequence-v2.md`](./sequence-v2/rough-sequence-v2.md)) and fixed Simulated PO answers ([`simulated-po.md`](./sequence-v2/simulated-po.md)).
  - `vanilla`: strict `--isolate-global` (all 8 `~/.gemini/` rule/skill paths temporarily moved aside).
  - `agent-trunk`: latest `agent-trunk` `main` (including global `Testing Discipline` in `roots.md`) with `--clean-gemini-dup` temporarily moving `~/.gemini/{GEMINI.md,skills}` aside to eliminate `--target gemini` duplicate rule loading.
- **Comparison Note vs. Prior 54-PR Report**: Because this run uses both `--clean-gemini-dup` and the newer global `roots.md` (`Testing Discipline`), it is reported as an independent Orchestrator pair comparison rather than merged into the earlier single-model 54-PR table ([`results-v2-cross-model.md`](./results-v2-cross-model.md)).
- **Raw Data**: [`orchestrator-neon-vanilla.jsonl`](./orchestrator-neon-vanilla.jsonl) and [`orchestrator-neon-agent-trunk.jsonl`](./orchestrator-neon-agent-trunk.jsonl) (reproducible via `node bench/summarize-runs.mjs bench/orchestrator-neon-*.jsonl`).

---

## 2. N = 3 Results Summary (`Mean (Min..Max)`, Summed Across PR 1 + PR 2 + PR 3)

All 18 PRs passed **100% of held-out acceptance tests** (`6/6`, `6/6`, `17/17` cumulative) at completion.

| Profile (`N = 3`) | Ask-First Rate | Turn 1 First-Pass Rate | Rework / Run | Rework Churn (LOC) | Gross Written LOC | Gross Written KB | Net Prod / Test (`test/src`) | Parent Input Tokens (Fresh / Cache) | Parent Output Tokens (Thinking) | Subagent Output / Calls | Files Read / Tools | Wall Time (s) |
| :--- | :---: | :---: | :---: | ---: | ---: | ---: | --- | ---: | ---: | ---: | :---: | ---: |
| **`vanilla`** | 8/9 (88.9%) | 94.3% (82.8..100.0) | 0.33 (0..1) | 380 (0..1,139) | 3,758 (3,448..4,289) | 130.6 (118.6..152.4) | +1,889 / +1,585 (`0.84x` [0.81..0.87]) | **3,456,846** (474k / 2.98M) | **159,612** (think 62.7k) | 0 (0 calls) | **R:46 / T:139** | **1,252** (1,141..1,456) |
| **`agent-trunk`** | **9/9 (100%)** | **100.0%** (100..100) | **0.00** (0..0) | **0** (0..0) | **3,026** (2,853..3,155) | **107.7** (101.5..112.5) | +1,887 / **+1,060** (**`0.56x`** [0.51..0.63]) | 4,729,036 (723k / 4.01M) | 187,985 (think 85.9k) | 106,658 (5.7 calls) | R:50 / T:151 | 2,011 (1,903..2,117) |
| **Delta (`agent-trunk` vs. `vanilla`)** | **+11.1 pt** | **+5.7 pt** | **-100%** | **-100%** | **-19.5%** | **-17.5%** | **Test LOC -33.1%** | +36.8% (+52.6% fresh) | +17.8% | +106.7k / +5.7 | +8.6% tools | +60.6% (+759s) |

*(Note: `agy` CLI does not emit USD cost fields and public API list prices for Antigravity subscription models are unpublished, so cost is evaluated via token volumes, tool calls, and actual model routing shares.)*

### Per-Trial Totals

| Profile | Trial | Rework / Churn | Gross LOC (KB) | Net Prod / Test (`test/src`) | Parent Input (Fresh / Cache) | Parent Output (Think) | Subagent Calls (Steps / Output) | Wall Time |
| :--- | :---: | :---: | ---: | --- | ---: | ---: | :---: | ---: |
| `vanilla` | T1 | 1 / 1,139 | 4,289 (152.4) | +1,941 / +1,688 (`0.87x`) | 4,946,738 (547k / 4.40M) | 185,249 (69.9k) | 0 (0 / 0) | 1,456s |
| `vanilla` | T2 | 0 / 0 | 3,448 (118.6) | +1,812 / +1,522 (`0.84x`) | 2,572,600 (413k / 2.16M) | 148,325 (60.7k) | 0 (0 / 0) | 1,141s |
| `vanilla` | T3 | 0 / 0 | 3,538 (120.9) | +1,914 / +1,544 (`0.81x`) | 2,851,200 (462k / 2.39M) | 145,263 (57.5k) | 0 (0 / 0) | 1,160s |
| `agent-trunk` | T1 | 0 / 0 | 2,853 (101.5) | +1,793 / +985 (`0.55x`) | 4,773,138 (739k / 4.03M) | 179,628 (85.1k) | 5 (41 / 86,337) | 1,903s |
| `agent-trunk` | T2 | 0 / 0 | 3,155 (112.5) | +2,032 / +1,032 (`0.51x`) | 5,016,766 (724k / 4.29M) | 191,004 (82.9k) | 7 (56 / 126,161) | 2,117s |
| `agent-trunk` | T3 | 0 / 0 | 3,071 (109.1) | +1,835 / +1,163 (`0.63x`) | 4,397,204 (706k / 3.69M) | 193,324 (89.7k) | 5 (44 / 107,476) | 2,012s |

---

## 3. Actual Model Routing Breakdown (From Local `transcript.jsonl`)

### Parent Sessions (Totals Across All 3 Trials / 9 PRs per Profile)

| Profile | Requested Model | Actual Model Used | Steps (% share) | Fresh Input | Cache Read | Output Tokens (% share) |
| :--- | :--- | :--- | ---: | ---: | ---: | ---: |
| **`vanilla`** | `gemini-pro-orchestrator-neon` | `gemini-4-hydrogen-high` | **105 (61.4%)** | 1,000,638 | 7,219,376 | 252,207 (52.7%) |
| **`vanilla`** | `gemini-pro-orchestrator-neon` | `gemini-4-neon-high` | **66 (38.6%)** | 421,677 | 1,728,847 | 226,630 (47.3%) |
| **`agent-trunk`** | `gemini-pro-orchestrator-neon` | `gemini-4-hydrogen-high` | **125 (62.5%)** | 1,561,636 | 9,206,215 | 273,823 (48.6%) |
| **`agent-trunk`** | `gemini-pro-orchestrator-neon` | `gemini-4-neon-high` | **75 (37.5%)** | 608,166 | 2,811,091 | 290,133 (51.4%) |

Across both profiles (371 total parent steps), Orchestrator routed **~62% of parent steps to `gemini-4-hydrogen-high`** and **~38% to `gemini-4-neon-high`**, while Neon accounted for **47%–51% of parent output tokens** (heavier planning/implementation turns on Neon, exploration/routine tool turns on Hydrogen).

### Subagent / Audit Dispatches (`agent-trunk` Only — 17 Calls Across 9 PRs)

| Subagent Role | Requested Model | Observed Model (`transcript.jsonl`) | Calls | Steps | Output Tokens |
| :--- | :--- | :--- | ---: | ---: | ---: |
| Sealed External Auditor | `inherit` | `gemini-4-hydrogen-tiered-xhigh` | 7 | 73 | 221,657 |
| Sealed External Auditor R2 *(T2 PR2, T3 PR2)* | `inherit` | `gemini-4-hydrogen-tiered-xhigh` | 2 | 21 | 24,180 |
| Sealed Independent Auditor | `inherit` | `gemini-4-hydrogen-tiered-xhigh` | 1 | 13 | 27,147 |
| Sealed External Auditor | `inherit` | `gemini-4-hydrogen-high` | 1 | 9 | 10,062 |
| Cross-Cutting Consistency Auditor | `inherit` | `gemini-4-hydrogen-high` | 2 | 8 | 10,090 |
| Consistency Auditor | `inherit` | `gemini-4-hydrogen-high` | 1 | 3 | 7,038 |
| Cross-Cutting / Docs / Consistency Checker | `inherit` | `gemini-4-hydrogen-tiered-high` | 3 | 14 | 19,800 |
| **Total (`17/17 = 100% Hydrogen family`, `0/17 Neon`)** | | | **17** | **141** | **319,974** |

---

## 4. Key Findings (Balanced & Honest)

1. **Orchestrator `vanilla` Natively Asked First on 8/9 PRs (88.9%)**:
   Unlike single-model `vanilla` runs across Sonnet 5.5, Opus 5.5, and `gemini-4-neon-high` (0/27 Ask-First, 27/27 reworks), Antigravity Orchestrator's own planning loop paused to clarify requirements on **8 out of 9 `vanilla` PRs** even with all global `agent-trunk` rules isolated. Turn 1 first-pass rate jumped to **94.3%** and wall time averaged **1,252s** (~21 min). However, Ask-First remained **probabilistic**: the single missed PR (**T1 PR 3**) immediately triggered PO rejection, **1,139 LOC churn**, **3.31M input tokens**, and **685s** on that PR alone.
2. **Real Model Routing Confirmed Empirically**:
   Parent sessions consistently ran **~62% `gemini-4-hydrogen-high` / ~38% `gemini-4-neon-high`** regardless of profile. Every single subagent dispatch (**17/17 = 100%**) was routed by Orchestrator to the Hydrogen family (`gemini-4-hydrogen-tiered-xhigh` for 10/11 Sealed Audits, `gemini-4-hydrogen-high` / `tiered-high` for Consistency Checkers).
3. **Where `agent-trunk` Still Wins Decisively (Non-Overlapping)**:
   - **Deterministic 100% Ask-First (9/9 PRs, 0 rework, 0 churn)**.
   - **Local Confirmation of `Testing Discipline`**: Production code volume was virtually identical (**`+1,889`** vs. **`+1,887`** src LOC), yet `agent-trunk` reduced test code by **`-33.1%`** (**`+1,585 -> +1,060`** test LOC, `test/src` **`0.84x -> 0.56x`**, zero Min..Max range overlap) and Gross written LOC by **`-19.5%`** (**`3,758 -> 3,026`**, zero overlap).
   - **Pre-Commit Independent Audit**: `agent-trunk` ran Sealed Audit on all 9 PRs and triggered **R2 Delta Re-check twice** on PR 2 (T2 PR2, T3 PR2 — the approval workflow & monthly budget cap PR) after R1 surfaced findings before commit.
4. **Honest Tradeoff & Actionable Subtraction Target for `agent-trunk`**:
   When the host itself avoids 8/9 rework loops, `agent-trunk`'s audit cost is no longer masked by rework savings: `agent-trunk` ran **`+60.6%` slower** (`2,011s` vs. `1,252s`) with **`+36.8%` more parent input** and **`+106.7k/run` subagent output**. Notably, even under `economy`, `agent-trunk` spawned **6 separate Consistency Checker subagents** across 9 PRs in addition to the 9 R1 + 2 R2 Sealed Auditors (17 subagents total). Folding outer-doc consistency into the single Sealed Audit pass under `economy` is a clear subtraction optimization for `agent-trunk` itself.

---

## 5. Why It Is Too Early to Draw Final Conclusions

If a host orchestrator can offload ~62% of parent steps and 100% of subagent steps to lighter/cheaper models while preserving quality and speed, **that is strictly good for developers**. However, concluding from this benchmark alone that *"Orchestrator `vanilla` is sufficient"* or *"100% Hydrogen subagent routing has no quality ceiling"* would be premature:

- **Task Complexity Ceiling**: Sequence v2 grows a single-service TypeScript app from ~400 to ~3,000 LOC. More demanding workloads — multi-module repositories, subtle permission/tenant boundaries, concurrency/idempotency races, non-CRUD state machines, and deeper implicit invariants — are needed to see where an 11% probabilistic Ask-First slip rate and 100% Hydrogen audit routing begin to fail.
- **Designing the Next Stress Test**: Choosing realistic, representative higher-complexity scenarios (without turning into artificial puzzle benchmarks) requires careful design before running the next track.

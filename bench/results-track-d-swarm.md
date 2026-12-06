# Study 3 — Antigravity Orchestrator vs. `/swarm` Benchmark Report (Suite 2: Legacy Migration, 39 PRs)

English | [日本語](./results-track-d-swarm.ja.md)

- **Measured**: 2026-12-05 to 2026-12-06 (local macOS, Antigravity CLI `agy`)
- **Suite**: Suite 2 (`track-d`: 3 sequential PRs migrating legacy/new payment providers under a strictly frozen `packages/public-contract`)
- **Experimental Matrix (`2 × 2 × N = 3` + fixed-model control `N = 1` = 39 PRs total)**:
  - **Single Orchestrator (existing baseline, `N = 3` each / 18 PRs)**:
    - `vanilla`: [`orchestrator-neon-track-d-vanilla.jsonl`](./orchestrator-neon-track-d-vanilla.jsonl)
    - `agent-trunk` (slimmed): [`orchestrator-neon-track-d-slimmed.jsonl`](./orchestrator-neon-track-d-slimmed.jsonl)
  - **Orchestrator + `/swarm` (new, `N = 3` each / 18 PRs)**:
    - `vanilla`: [`orchestrator-neon-track-d-swarm-vanilla.jsonl`](./orchestrator-neon-track-d-swarm-vanilla.jsonl)
    - `agent-trunk`: [`orchestrator-neon-track-d-swarm-agent-trunk.jsonl`](./orchestrator-neon-track-d-swarm-agent-trunk.jsonl)
  - **Fixed `gemini-4-neon-high` + `/swarm` + `agent-trunk` (control, `N = 1` / 3 PRs)**:
    - [`gemini-4-neon-high-track-d-swarm-agent-trunk.jsonl`](./gemini-4-neon-high-track-d-swarm-agent-trunk.jsonl)
- **Isolation**: `vanilla` runs isolate all 8 `~/.gemini/` global paths (`--isolate-global`); `agent-trunk` runs deduplicate Gemini CLI overlap (`--clean-gemini-dup`). All `/swarm` runs use `--print-timeout 0` so headless execution waits until all workers finish.

---

## 1. Executive Summary (Five Empirical Findings)

1. **Vanilla `/swarm` regressed across every metric on sequential, constraint-heavy work (reproduced in 3/3 trials)**
   - Compared to single-session `vanilla` Orchestrator, first-pass PR rate dropped from **`3/9 (33.3%)` to `2/9 (22.2%)`** (test-case pass rate `92.3% -> 87.2%`; even PR 1 failed Turn 1 in Trial 2 at `2/4`).
   - Rework turns rose `2.00 -> 2.67`, rework churn jumped `2.34x` (`815 -> 1,908 LOC`), gross written code jumped `1.91x` (`3,784 -> 7,221 LOC`), and test bloat climbed to **`5.38x`** (`+5,866` test LOC per run).
   - Spawning `6.33` workers/PR (57 workers / 931 worker steps across 9 PRs) pushed combined parent + worker input to **27.48M tokens/run** and wall time to **57.3 min (3,436s)**.
2. **Adding a thin guardrail (`agent-trunk`) transformed `/swarm` performance**
   - Comparing `vanilla (+/swarm)` vs. `agent-trunk (+/swarm)` (`N = 3` each):
     - First-pass PR rate: `2/9 (22.2%)` -> **`9/9 (100.0%)`** (`0.00` rework)
     - Gross written LOC: `7,221` -> **`3,022 LOC` (`-58.1%`)**
     - Net test LOC: `+5,866` -> **`+2,259 LOC` (`-61.5%`, `test/src` `5.38x -> 2.97x`)**
     - Grand total input tokens (parent + workers + audits): `27.48M` -> **`13.11M` (`-52.3%`; worker input `-67.0%`)**
     - Wall time: `3,436s` (57.3 min) -> **`2,001s` (33.4 min, `-41.8%`)**
3. **18/18 PR Exact Mechanism Discovery: Orchestrator's handoff timing determines which model Swarm workers inherit**
   - Across all 18 `Orchestrator + /swarm` PRs, `inherit` Swarm workers ran on **whichever concrete model the parent coordinator was currently executing on when `swarm(action: "add")` fired** (100% correlation, 18/18 PRs).
   - In `vanilla (+/swarm)`, the coordinator stayed on `gemini-4-neon-high` without handing off to `Hydrogen` on **6/9 PRs**, causing **82.0% of parent steps** and **70.7% of worker steps (658 steps / 78.9% of worker output)** to burn flagship `Neon`.
   - In `agent-trunk (+/swarm)`, pausing at Stage 1 (Neon) to clarify specs before coding resulted in a clean `Neon -> Hydrogen` handoff on **9/9 PRs** before worker spawn — routing **100% of `inherit` workers to `gemini-4-hydrogen-high`** (376 steps) and beating the fixed-`Neon` `/swarm` control on speed (**33.4 min vs. 42.8 min, `-22%`**) and test conciseness (`2.97x` vs. `3.74x`) at the same 100% first-pass accuracy.
4. **Autonomous Cross-Vendor Audit (`claude-opus-5-5-high`) vs. Shared-Board Seal Tension**
   - Unlike `invoke_subagent` (abstract tiers only, which fell back to same-vendor Hydrogen in Study 2), `/swarm` lets the coordinator pin concrete cross-vendor models. Without extra prompting, `agent-trunk` autonomously summoned **`claude-opus-5-5-high`** for independent code auditing inside Google Antigravity (Trial 3 of `Orchestrator + /swarm`, plus the fixed-`Neon` control).
   - At the same time, logs confirmed a real harness-composition tension: `agent-trunk` mixed non-swarm audit subagents (`Sealed Independent Auditor`, 4 calls) with Swarm-board auditors (`sealed-auditor` / `external-auditor` / `auditor`, 8 calls), where the shared board weakens strict context sealing.
5. **Bottom Line: Single Orchestrator + Thin Guardrail still wins day-to-day sequential work**
   - Single `Orchestrator + agent-trunk` (**29.8 min, 2,250 LOC, `2.04x` test/src, 7.44M grand-total input**) outperformed `Orchestrator + /swarm + agent-trunk` (33.4 min, 3,022 LOC, `2.97x`, 13.11M grand-total input) on every efficiency metric.
   - Better orchestration gives you platform shoes, not double height: regardless of whether you run a dynamic router or a multi-agent swarm, **clarifying ambiguous requirements before coding** and **verifying outputs deterministically + independently** remain the primary lever.

---

## 2. Headline Comparison Table (Suite 2: Mean per 3-PR Trial)

> **Grand Total Input / Output** below sums **parent + all Swarm workers + all non-Swarm audit subagents** parsed directly from local `transcript.jsonl` logs.

| Condition (Model × Mode) | `N` | Turn-1 Pass<br>(PRs / Cases) | Rework / Run<br>(Churn) | Gross LOC<br>(KB) | Net Prod / Test<br>(`test/src`) | Parent Input<br>(+Workers / +Audit = **Total**) | Grand Total Output<br>(Parent + Child) | Wall Time |
| :--- | :---: | :---: | :---: | ---: | --- | ---: | ---: | ---: |
| **1. Orchestrator (`vanilla`)** | 3 | 3/9 (33.3%)<br>*(92.3%)* | 2.00<br>*(815)* | 3,784<br>*(130.3 KB)* | +747 / +2,947<br>(`3.96x`) | 6.25M<br>(+0 / +0 = **6.25M**) | 203.9k | 6,536s<br>*(clean: 2,957s)* |
| **2. Orchestrator + `agent-trunk`** | 3 | **9/9 (100%)**<br>*(100.0%)* | **0.00**<br>*(0)* | **2,250**<br>*(77.3 KB)* | +743 / +1,507<br>(**`2.04x`**) | **4.60M**<br>(+0 / +2.83M = **7.44M**) | **247.5k**<br>*(166.9k + 80.6k)* | **1,786s**<br>(**29.8 min**) |
| **3. Orchestrator + `/swarm` (`vanilla`)** | 3 | **2/9 (22.2%)**<br>*(87.2%)* | **2.67**<br>*(1,908)* | **7,221**<br>*(243.6 KB)* | +1,105 / +5,866<br>(**`5.38x`**) | 7.06M<br>(+**20.42M** / +0 = **27.48M**) | **519.9k**<br>*(150.9k + 369.1k)* | **3,436s**<br>(**57.3 min**) |
| **4. Orchestrator + `/swarm` + `agent-trunk`** | 3 | **9/9 (100%)**<br>*(100.0%)* | **0.00**<br>*(0)* | 3,022<br>*(99.6 KB)* | +763 / +2,259<br>(`2.97x`) | 5.92M<br>(+6.74M / +0.45M = **13.11M**) | 291.4k<br>*(143.1k + 148.2k)* | 2,001s<br>(33.4 min) |
| **5. Fixed `Neon` + `/swarm` + `agent-trunk`** *(ctrl)* | 1 | **3/3 (100%)**<br>*(100.0%)* | **0.00**<br>*(0)* | 3,168<br>*(108.6 KB)* | +665 / +2,484<br>(`3.74x`) | 5.91M<br>(+8.06M / +0 = **13.96M**) | 286.1k<br>*(109.6k + 176.6k)* | 2,568s<br>(42.8 min) |

---

## 3. Hidden Model Routing Breakdown (Parent vs. Swarm Workers)

### 3.1 Parent Coordinator Sessions (Summed Across Trials)

| Condition | `gemini-4-neon-high` | `gemini-4-hydrogen-high` | Parent Output Share (Neon : Hydrogen) |
| :--- | :---: | :---: | :---: |
| 1. Orchestrator (`vanilla`, `N=3`) | 104 steps (`41.1%`) | 149 steps (`58.9%`) | `56.2% : 43.8%` |
| 2. Orchestrator + `agent-trunk` (`N=3`) | 73 steps (`41.0%`) | 105 steps (`59.0%`) | `57.3% : 42.7%` |
| 3. Orchestrator + `/swarm` (`vanilla`, `N=3`) | **228 steps (`82.0%`)** | 50 steps (`18.0%`) | **`91.8% : 8.2%`** |
| 4. Orchestrator + `/swarm` + `agent-trunk` (`N=3`) | 78 steps (`36.3%`) | 137 steps (`63.7%`) | `70.7% : 29.3%` |
| 5. Fixed `Neon` + `/swarm` + `agent-trunk` (`N=1`) | 68 steps (`100.0%`) | 0 steps (`0.0%`) | `100.0% : 0.0%` |

### 3.2 Swarm Workers (Summed Across Trials)

| Condition | Workers Spawned<br>(Avg / PR) | `gemini-4-neon-high` | `gemini-4-hydrogen-high` | `claude-opus-5-5-high` |
| :--- | :---: | :---: | :---: | :---: |
| 3. Orchestrator + `/swarm` (`vanilla`, `N=3`) | 57 (`6.33`/PR) | **658 steps (`70.7%`)**<br>*Out: 873.3k (`78.9%`)* | 273 steps (`29.3%`)<br>*Out: 233.9k (`21.1%`)* | 0 |
| 4. Orchestrator + `/swarm` + `agent-trunk` (`N=3`) | 30 (`3.33`/PR) | **0 steps (`0.0%`)** | **376 steps (`96.2%`)**<br>*Out: 390.3k (`97.3%`)* | **15 steps (`3.8%`)**<br>*Auto cross-vendor audit* |
| 5. Fixed `Neon` + `/swarm` + `agent-trunk` (`N=1`) | 11 (`3.67`/PR) | 142 steps (`91.6%`)<br>*Out: 169.7k (`96.1%`)* | 0 steps (`0.0%`) | **13 steps (`8.4%`)**<br>*Auto cross-vendor audit* |

### 3.3 Exact Per-PR Correlation (18/18 PRs = 100%)

Inspecting all 18 `Orchestrator + /swarm` PRs reveals zero exceptions:
- **Parent remained on `Neon` (0 Hydrogen steps)** in **6/9 `vanilla` PRs** (`T1-PR1`, `T2-PR1/2/3`, `T3-PR2/3`) -> **100% of spawned workers ran on `gemini-4-neon-high`**.
- **Parent handed off `Neon -> Hydrogen`** in **3/9 `vanilla` PRs** (`T1-PR2/3`, `T3-PR1`) and **9/9 `agent-trunk` PRs** -> **100% of `inherit` workers ran on `gemini-4-hydrogen-high`** (with explicit cross-vendor `claude-opus-5-5-high` audit added on `agent-trunk` T3-PR1).

Clarifying requirements in Stage 1 (`Neon`) before spawning workers cleanly demarcates Orchestrator's planning-to-execution boundary, preventing flagship `Neon` from sticking across the entire worker fleet.

---

## 4. Reproduce From Committed Raw Logs

```bash
node bench/summarize-runs.mjs \
  bench/orchestrator-neon-track-d-vanilla.jsonl \
  bench/orchestrator-neon-track-d-slimmed.jsonl \
  bench/orchestrator-neon-track-d-swarm-vanilla.jsonl \
  bench/orchestrator-neon-track-d-swarm-agent-trunk.jsonl \
  bench/gemini-4-neon-high-track-d-swarm-agent-trunk.jsonl
```

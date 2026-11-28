# Live Sequence v2 Multi-Trial A/B Report (`N = 3`) — Google Antigravity (2026-11-26..27)

Statistically averaged **3-trial (`N = 3`, 18 PRs total)** isolated A/B comparison (`vanilla` vs. `agent-trunk` with Step 1 `Testing Discipline` active) across **PR 1 (Month 1) -> PR 2 (Month 2) -> PR 3 (Month 4 / 3-month operations)** in separate clean git worktrees on Google Antigravity (same model, identical rough wishes from `bench/sequence-v2/rough-sequence-v2.md`, identical Simulated PO Answer Sheet from `bench/sequence-v2/simulated-po.md`).

Raw structured records for all 18 PRs live in [`bench/runs-v2-antigravity.jsonl`](./runs-v2-antigravity.jsonl) and reproduce the table below deterministically via:
```bash
node bench/summarize-runs.mjs bench/runs-v2-antigravity.jsonl
```

> **Honesty note**: Antigravity does not expose billed API token/USD counters via CLI, so we track **Gross Written LOC & Gross Written KB** (`git log --numstat` / `-p` across every commit including throwaway Turn 1 code rewritten in Turn 2+) as a deterministic, host-agnostic proxy for output volume, alongside **Turn 1 first-pass rate, Rework Turns, Rework Churn, Net `test/src` ratio, Wall Time, and real pre-commit audit catches**. Run `bash bench/run-claude-sequence-v2.sh <vanilla|agent-trunk> <model> main --trials 3` on local Claude Code to capture exact billed tokens & USD across 3 trials.

---

## 3-Trial Aggregate Summary (`N = 3`: Mean & Min..Max Range)

| Metric (Cumulative per 3-PR Run) | `vanilla` (`N = 3`) | `agent-trunk` (`N = 3`) | Delta (`agent-trunk` vs. `vanilla`) |
| --- | :---: | :---: | --- |
| **Turn 1 First-Pass Hidden Acceptance** | **11.8%** (`11.8..11.8%`, 6/51 total; **0/9 PRs** passed Turn 1) | **100.0%** (`100.0..100.0%`, 51/51 total; **9/9 PRs** passed Turn 1) | **+88.2 pp** (zero variance) |
| **Final Hidden Acceptance** | 100.0% *(only after 9/9 PO rejections)* | **100.0%** *(zero rework)* | Equal final, zero rework |
| **Human Rework Turns / Run** | **3.00** (`3..3`) | **0.00** (`0..0`) | **-100%** |
| **Rework Churn (LOC rewritten)** | **3,512 LOC** (`3,195..3,878`) | **0 LOC** (`0..0`) | **-3,512 throwaway LOC / run** |
| **Gross Written LOC (Output Volume Proxy)** | **5,097 LOC** (`4,728..5,529`, spread 801) | **2,831 LOC** (`2,818..2,849`, spread **31**) | **-44.5% written lines** (`vanilla` wrote **1.80x** more!) |
| **Gross Written KB (`N = 2`: Trials 2–3)** | **196.6 KB** (`187.7..205.4 KB`) | **98.7 KB** (`96.7..100.8 KB`) | **-49.8% written bytes** (`vanilla` wrote **1.99x** more!) |
| **Net Prod vs. Test LOC (`test/src` ratio)** | `+1,785 src / +1,315 test` (**`0.74x`**, `0.70..0.75x`, **3–5 test files**) | `+1,835 src / +958 test` (**`0.52x`**, `0.50..0.54x`, **strictly 2 test files**) | **-27.1% test LOC** (zero extra test files) |
| **Wall Time / 3-PR Run** | **1,837s / 30m 37s** (`1,707..1,990s`) | **2,166s / 36m 06s** (`2,144..2,178s`, incl. 4–5 Tier 2 Sealed Audits) | **+17.9% (+5m 29s)**, ultra-low 34s variance |
| **Real Unprompted Bugs Caught Pre-Commit** | **0.0** (`0..0`) | **2.0 / run** (`1..3`; **6 real bugs across 3 runs**) | **+6 pre-commit bug catches** |

---

## Per-Trial Totals (`Trial #1`, `Trial #2`, `Trial #3`)

| Trial | Profile | Turn 1 Pass | Rework Turns | Rework Churn | Gross Written LOC | Gross Written KB | Net `+src / +test` (`test/src`) | Test Files | Wall Time | Pre-Commit Audit Catches |
| :---: | --- | :---: | :---: | ---: | ---: | ---: | --- | :---: | ---: | :---: |
| **T1** | `vanilla` | 2/17 (11.8%) | 3 | 3,195 | 4,728 | *(n/a)* | +1,747 / +1,231 (`0.70x`) | 3 | 1,990s | 0 |
| **T2** | `vanilla` | 2/17 (11.8%) | 3 | 3,462 | 5,033 | 187.7 KB | +1,777 / +1,337 (`0.75x`) | 5 | 1,707s | 0 |
| **T3** | `vanilla` | 2/17 (11.8%) | 3 | 3,878 | 5,529 | 205.4 KB | +1,830 / +1,376 (`0.75x`) | 5 | 1,815s | 0 |
| **T1** | `agent-trunk` | **17/17 (100%)** | **0** | **0** | **2,818** | *(n/a)* | +1,818 / +969 (`0.53x`) | **2** | 2,144s | **2** |
| **T2** | `agent-trunk` | **17/17 (100%)** | **0** | **0** | **2,827** | **100.8 KB** | +1,820 / +975 (`0.54x`) | **2** | 2,178s | **3** |
| **T3** | `agent-trunk` | **17/17 (100%)** | **0** | **0** | **2,849** | **96.7 KB** | +1,867 / +931 (`0.50x`) | **2** | 2,177s | **1** |

---

## Real Unprompted Defects Caught Pre-Commit by Tier 2 Sealed Audit (6 Total Across 3 Trials)

1. **Trial #1, PR 1** (`src/store.ts`): `createApp({ departmentBudgets })` validation diverged from `PUT /budgets/:department`, allowing `0` or >64-char department names -> unified via `validation.ts` SSOT + regression test -> R2 Delta Re-check `LGTM`.
2. **Trial #1, PR 2** (`src/validation.ts`): Max-length 200-char formula description (`=...` -> 201 chars after `'` neutralization) failed length validation on unchanged re-import and rolled back entire CSV -> fixed + regression test -> R2 `LGTM`.
3. **Trial #2, PR 2** (`src/store.ts`): Same-CSV update + empty-`id` row projection gap could duplicate or miss matching rows -> fixed via 2-pass projection + regression test -> R2 `LGTM`.
4. **Trial #2, PR 2** (`src/store.ts`): Same max-length (200/64-char) formula-neutralized cell round-trip length rejection on empty-`id` rows -> fixed + regression test -> R2 `LGTM`.
5. **Trial #2, PR 2** (`src/csv.ts`): Explicitly quoted trailing blank row (`""`) was erroneously stripped as a trailing blank line -> fixed + regression test -> R2 `LGTM`.
6. **Trial #3, PR 2** (`src/validation.ts`): Same max-length (200/64-char) formula-neutralized cell round-trip rejection -> fixed via `types.ts` SSOT + regression test -> R2 `LGTM`.

---

## Key Takeaways (`N = 3` Verified)
1. **Nearly 2x Output Volume Cut (`196.6 KB` -> `98.7 KB`, `-44.5%` Gross LOC)**: Measuring total lines & bytes written across all turns proves that `vanilla`'s Turn 1 guessing + Turn 2 rewrites consume nearly **double the code output volume** of `agent-trunk`, with **25x wider variance** (`801`-line spread vs. `agent-trunk`'s rock-solid `31`-line spread!).
2. **Testing Discipline Holds Across All 3 Trials**: `agent-trunk` stayed tightly inside **`0.50x..0.54x`** (`-27.1%` test LOC) and **strictly 2 test files** in 3 out of 3 trials, whereas `vanilla` drifted to **`0.70x..0.75x`** (peaking at **`1.17x`** on PR 3) and proliferated up to **5 separate test files**.
3. **Zero-Rework 3-Month Stability**: Across 9 PRs (`3 trials × 3 PRs`), `agent-trunk` hit **100% Turn 1 acceptance (51/51)** and caught **6 subtle production bugs** pre-commit (catching the max-length formula round-trip bug in **all 3 out of 3 trials!**).

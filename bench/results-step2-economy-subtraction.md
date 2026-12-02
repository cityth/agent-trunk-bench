# Suite 2 (Legacy System Migration) & Harness Slimming Report (`gemini-pro-orchestrator-neon` × 54 PRs)

English | [日本語 (Pre-Slimming Baseline)](./results-track-d-orchestrator-old-trunk.ja.md) | [日本語 (Slimming Comparison)](./results-step2-economy-subtraction.ja.md)

## 1. Overview & Experimental Matrix (54 PRs Across 2 Suites)

While Antigravity Orchestrator (`gemini-pro-orchestrator-neon`) spontaneously asked clarifying questions on **8/9 PRs (88.9%)** in **Suite 1: Greenfield Feature Growth** (`--suite suite-1`, [`results-v2-orchestrator.md`](./results-v2-orchestrator.md)), two questions remained:

1. **Does `vanilla` Orchestrator maintain high Ask-First reliability on complex, legacy-constrained backend migrations?**
2. **Can we slim down `agent-trunk` (eliminating redundant subagent dispatches and trimming always-on prose) without losing a single bit of quality?**

To answer both empirically, we ran **Suite 2: Legacy System Migration** (`--suite suite-2`, [`bench/track-d/rough-track-d.md`](./track-d/rough-track-d.md) — a 3-PR backend migration across split legacy/new contract systems with a 100% frozen frontend API contract, multi-contract grandfathered subscribers, AM 5:00 JST business-day cutover, partial-outage fail-closed handling, and dual-system webhook/daily reconciliation) and then re-ran both **Suite 1** and **Suite 2** after slimming `agent-trunk`, guarded by the mechanical rollback gate ([`bench/check-regression.mjs`](./check-regression.mjs)).

| Phase | Suite | Profiles Compared (`N = 3` isolated trials × 3 PRs) | PRs |
| :--- | :--- | :--- | :---: |
| **Phase 1** | **Suite 1: Greenfield CRUD** (`--suite suite-1`) | `vanilla` vs. `agent-trunk` (Pre-Slimming) — see [`results-v2-orchestrator.md`](./results-v2-orchestrator.md) | 18 PRs |
| **Phase 2** | **Suite 2: Legacy System Migration** (`--suite suite-2`) | `vanilla` vs. `agent-trunk` (Pre-Slimming) | 18 PRs |
| **Phase 3** | **Suite 1 + Suite 2** | **`agent-trunk` (Slimmed)** verified via `check-regression.mjs` | 18 PRs |

- **Host CLI / Model**: `agy` / `--model gemini-pro-orchestrator-neon` (actual per-step & subagent models parsed from local `transcript.jsonl` via [`bench/agy-stream-parser.mjs`](./agy-stream-parser.mjs)).
- **Strict Isolation & The `~/.gemini/` Collision Trap**: Because Antigravity CLI (`agy`) loads **both** `~/.gemini/config/` (Antigravity's namespace) **and** `~/.gemini/{AGENTS.md,GEMINI.md,skills}` (Gemini CLI's namespace) simultaneously, co-installing both tools causes three concrete bugs: **(1) stale or conflicting rules** from an old `~/.gemini/GEMINI.md` silently bleeding into Antigravity, **(2) double-loaded always-on rules & skills** when the same harness is installed for both targets (inflating tokens and hurting SNR), and **(3) contaminated `vanilla` baselines** when only `~/.gemini/config/` is hidden. Every `vanilla` trial therefore ran with 8-path `--isolate-global`, and every `agent-trunk` trial ran with `--clean-gemini-dup` (see [`bench/README.md`](./README.md)). Repository `docs/` were identical across all conditions.

---

## 2. Suite 2 (Legacy System Migration) Results (`N = 3`, Summed Across PR 1 + PR 2 + PR 3) — "PR 2+ Complacency Collapse"

![Legacy System Migration Reversal & Harness Slimming Benchmark](../docs/assets/02-track-d-and-slimming.drawio.png)

All PRs were graded against the frozen `packages/public-contract` check and held-out cumulative invariant tests (`4/4`, `9/9`, `13/13`).

| Metric (3-PR Cumulative Mean, `N = 3`) | `vanilla` (Orchestrator) | `agent-trunk` (Pre-Slimming) | **`agent-trunk` (Slimmed)** | Slimmed vs. `vanilla` |
| :--- | :---: | :---: | :---: | :---: |
| **Ask-First Rate (All 9 PRs)** | `3/9` (**`33.3%`**: PR1 3/3, PR2 **0/3**, PR3 **0/3**) | `9/9` (`100.0%`) | **`9/9` (`100.0%`)** | **+66.7 pt** |
| **Turn 1 First-Pass (PRs / Cases)** | **`3/9 PR`** (`92.3%`: `24/26` cases) | `9/9 PR` (`100.0%`: `26/26`) | **`9/9 PR` (`100.0%`: `26/26`)** | **+6 PRs (0 rejections)** |
| **Rework Turns / Churn** | `2.00` / `815 LOC` | `0.00` / `0 LOC` | **`0.00` / `0 LOC`** | **-100%** |
| **Gross Written LOC** | `3,784` (`3,536..4,011`) | `2,468` (`2,340..2,587`) | **`2,250`** (`2,036..2,413`) | **-40.5%** |
| **Gross Written KB** | `130.3 KB` (`122.3..136.3`) | `85.2 KB` (`79.5..88.4`) | **`77.3 KB`** (`71.7..83.1`) | **-40.7%** |
| **Net Prod / Test (`test/src`)** | `+747 / +2,947` (**`3.96x`**, max **`14.61x`**) | `+723 / +1,745` (`2.42x`) | **`+743 / +1,507`** (**`2.04x`** [`1.93..2.21`]) | **Test LOC -48.9%** |
| **Parent Input Tokens** | `6,246,184` (`5.48M..7.22M`) | `4,823,152` (`4.44M..5.32M`) | **`4,602,804`** (`4.09M..5.45M`) | **-26.3%** |
| **Parent Output (Thinking)** | `203,883` (think `101.0k`) | `168,561` (think `81.7k`) | **`166,922`** (think `79.6k`) | **-18.1%** |
| **Parent Steps (`Neon / Hydrogen`, 9 PRs)** | `104 / 149` (`253` total) | `77 / 111` (`188` total) | **`73 / 105`** (`178` total) | **Neon steps -29.8%** |
| **Files Read / Tool Calls** | `R:74 / T:167` | `R:68 / T:128` | **`R:70 / T:136`** | **Tools -18.6%** |
| **Wall Time (Clean Trials / All)** | `2,957s` *(all-trial mean `6,536s`\*)* | `1,926s` *(all-trial mean `3,793s`\*)* | **`1,786s`** (`1,719..1,861s`, all clean) | **-39.6%** *(clean)* |

*\*One pre-slimming trial per profile experienced laptop sleep / rate-limit wait; hardware-independent primary metrics (tokens, LOC, churn, steps, tools) include all 3 trials, and clean-trial wall times are reported alongside.*

### Key Phenomenon: PR 2+ Complacency Collapse
- **`vanilla` asked questions on 3/3 PR 1 runs (unfamiliar repo), then dropped to 0/6 on PR 2 and PR 3** once the codebase felt familiar. Even though `24/26` (`92.3%`) of held-out test cases passed on Turn 1, missing just 1 critical boundary rule per PR caused PO rejection on **every single PR 2 and PR 3 across all 3 trials** (`3/9` first-pass PRs, `2.00` reworks/run, `815` LOC churn, and test bloat spiking up to **`14.61x`** [`+80` src / `+1,169` test] in T2 PR 3, with all agent-written tests passing green).
- **`agent-trunk` maintained 9/9 (100%) Ask-First and 0 rework**, while its 100%-Hydrogen Sealed Independent Auditor caught subtle pre-commit defects in R1 (2/9 PRs pre-slimming, 1/9 post-slimming) and closed them via lightweight R2 Delta Re-checks (`4–17` steps).

---

## 3. Harness Slimming & Mechanical Rollback Gate (`check-regression.mjs`)

### What Was Subtracted
1. **Omitted separate `consistency` subagent in `economy` mode**: Folded surrounding code/caller/doc alignment into `AUDIT.md` Criterion 5 (single-pass sealed audit; separate `consistency` reserved for `full`).
2. **Trimmed always-on rule & audit prompt prose by ~17%–26%**: `principles.md` (`-21.5%`), `model-routing.md` (`-17.3%`), `AUDIT.md` (`-25.8%`), while keeping `roots.md` (`Testing Discipline`) **100% unchanged**.

### Suite 1 (Greenfield CRUD) Before vs. After Slimming (`N = 3`)

| Metric (3-PR Cumulative Mean) | `vanilla` | `agent-trunk` (Pre-Slimming) | **`agent-trunk` (Slimmed)** | Pre -> Post Delta |
| :--- | :---: | :---: | :---: | :---: |
| **Turn 1 Pass (PRs / Cases) / Rework** | `8/9 PR` (`94.3%`) / `0.33` | `9/9 PR` (`100%`) / `0.00` | **`9/9 PR` (`100%`) / `0.00`** | Preserved |
| **Gross LOC / `test/src`** | `3,758` / `0.84x` | `3,026` / `0.56x` | **`2,996` / `0.56x`** (`0.50..0.58`) | Preserved (tighter spread) |
| **Parent Input / Output (Think)** | `3.46M` / `159.6k` | `4.73M` / `188.0k` | **`4.60M` / `179.9k`** (`78.0k`) | **Input -2.7% / Think -9.2%** |
| **Parent Tool Calls** | `139` | `151` | **`142`** (`137..150`) | **-6.0%** (within `+3` of `vanilla`) |
| **Parent Neon Steps (9 PRs)** | `66` (38.6%) | `75` (37.5%) | **`63` (33.3%)** | **-16.0%** |
| **Consistency Subagent Calls (9 PRs)** | `0` | `6` (`25 steps`) | **`0`** | **-100% eliminated** |
| **Audit Subagent Runs (9 PRs)** | `0` | `17` (`141 steps / 320.0k out`) | **`10`** (`102 steps / 273.3k out`) | **Runs -41.2% / Steps -27.7%** |
| **Wall Time (s)** | `1,252s` | `2,011s` | **`1,912s`** (`1,882..1,968`) | **-99s (-4.9%)** |

### Mechanical Rollback Gate Output (`node bench/check-regression.mjs` on Suite 2)

Even with `roots.md` untouched, cutting redundant always-on prose improved prompt signal-to-noise ratio and further reduced Suite 2 `test/src` bloat from **`2.42x` to `2.04x` (`-13.6%` test LOC)**:

| Guardrail / Metric | Pre-Slimming | Slimmed | Delta / Verdict |
| :--- | ---: | ---: | :--- |
| Turn 1 First-Pass Rate | `100.0%` | `100.0%` | `0.0 pt` (**PASS**) |
| Rework Turns / Run | `0.00` | `0.00` | `0.00` (**PASS**) |
| Net `test/src` Ratio | `2.42x` | `2.04x` | `-0.38x` (`-15.5%`, **PASS**) |
| Gross Written LOC / KB | `2,468` / `85.2 KB` | `2,250` / `77.3 KB` | `-8.8%` / `-9.2%` |
| Parent Input Tokens | `4,823,152` | `4,602,804` | `-4.6%` (Fresh `-11.1%`) |
| Subagent Calls (Audit / Consistency) | `11` (`11 / 0`) | `10` (`10 / 0`) | `100% Hydrogen` (**PASS**) |
| Clean-Trial Wall Time | `1,926s` | `1,786s` (`1,719..1,861s`) | `-140s` (`-7.3%`) |

---

## 4. Practical Takeaway: A Lightweight Guardrail That Covers Most Real-World Changes

`agent-trunk` is intentionally lightweight—not an all-powerful framework—consisting of just three thin rules (resolve unknowns before coding, run 0-token checks, and run a fresh-session diff audit; trivial Tier-0 tweaks skip subagents altogether):

- **Simple CRUD or isolated tweaks**: `vanilla` auto-routers already handle these well on their own (`1,252s`, `8/9` spontaneous Ask-First).
- **Everyday multi-PR / legacy-constrained maintenance**: As soon as complexity rises, "92% of tests passing + green self-written tests" still hides ship-blocking boundary bugs (`3/9` first-pass PRs in `vanilla`). Instead of heavy multi-agent roleplay chatter (which bloated PR 1 by `7.4x` in early swarm calibration), keeping this thin 3-step evidence guardrail in place—**(1) resolving unknowns up front**, **(2) unmodified 0-token type/lint/test logs**, and **(3) a zero-context diff audit requiring a 1-line concrete counterexample (`Proof`)**—quietly covers the vast majority of day-to-day maintenance traps.

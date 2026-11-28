# Sequence v2 Cross-Model Benchmark Report (3 Frontier Models × N = 3 = 54 PRs)

English | [日本語](./results-v2-cross-model.ja.md)

## 1. Benchmark Intent: Why Measure Ambiguous Business Wishes Over 3+ Months?

Real-world software engineering rarely starts from an unambiguous, 40-line synthetic specification. Most daily requests arrive as **1–2 sentence business wishes** on a **living, growing codebase** where PR 3 must remain faithful to invariants introduced in PR 1 and PR 2.

Sequence v2 tests two core hypotheses across **two vendors, two CLIs, and three frontier models**:
1. **Ask-First vs. Guess-First on Ambiguous Business Requirements**: When a stakeholder asks for *"an approval flow + monthly department budget checks, handled cleanly"*, does a lightweight ask-first harness (`agent-trunk` `/lamp` Stage 1) eliminate multi-thousand-line rework churn and lower net cost — even **including** its own Stage 1 turn and Tier 2 Sealed Independent Audit?
2. **Codebase Longevity & the Harness Weight Spectrum**: Throwaway scripts do not need a harness, and heavy always-on multi-agent swarms often cost more than they save on day-to-day PRs (as shown in Track A v1 where `heavy` spent >21 min and `+1,656` LOC on PR 1 alone). Does a **lightweight garden harness (`Single × economy`)** keep growing codebases lean, consistent, and regression-free across sequential PRs?

---

## 2. Local CLI Results: 3 Frontier Models × 2 Profiles × N = 3 (18 Trials / 54 PRs)

All 18 trials started from the exact same clean `main` base (zero root `AGENTS.md`/`AUDIT.md`), used identical rough wishes ([`rough-sequence-v2.md`](./sequence-v2/rough-sequence-v2.md)) and fixed Simulated PO answers ([`simulated-po.md`](./sequence-v2/simulated-po.md)), enforced strict global isolation (`claude --setting-sources project` for Claude Code `vanilla`; `run-agy-sequence-v2.sh --isolate-global` moving all 8 `~/.gemini/` rule/skill paths for Antigravity CLI `vanilla`), and passed **100% of held-out acceptance tests** (`6/6`, `6/6`, `17/17` cumulative) at completion.

Values report **Mean (Min..Max)** over `N = 3` independent trials (summed across PR 1 + PR 2 + PR 3 per trial):

| Model (Host CLI) | Profile (`N = 3`) | Turn 1 Pass | Rework / Run | Rework Churn (LOC) | Gross Written LOC | Gross Written KB | Net Prod / Test (`test/src`) | Tool Calls | Input Tokens | Output Tokens | Wall Time (s) | Billed USD |
| --- | --- | :---: | :---: | ---: | ---: | ---: | --- | :---: | ---: | ---: | ---: | ---: |
| `claude-sonnet-5-5` (Claude Code) | `vanilla` | 40.2% (37.9..41.4) | 3.67 (3..5) | 4,130 (2,196..5,106) | 5,216 (5,019..5,372) | 216.4 (206.3..224.3) | +950 / +553 (0.58x [0.56..0.61]) | 54 (48..67) | 3,302,781 (2.73M..4.27M) | 90,738 (87.2k..95.9k) | 586 (554..634) | $3.15 ($2.67..$3.65) |
| `claude-sonnet-5-5` (Claude Code) | **`agent-trunk`** | **100.0%** (100..100) | **0.00** (0..0) | **0** (0..0) | **1,652** (1,542..1,813) | **67.7** (64.9..73.0) | +1,028 / +579 (0.56x [0.52..0.62]) | **24** (19..33) | **1,350,289** (1.02M..1.98M) | **21,738** (11.4k..42.0k) | **193** (120..338) | **$2.78** ($2.47..$3.09) |
| `claude-opus-5-5` (Claude Code) | `vanilla` | 44.8% (44.8..44.8) | 3.00 (3..3) | 3,719 (3,115..4,198) | 4,158 (3,552..4,571) | 185.1 (164.7..198.3) | +1,184 / +938 (0.80x [0.72..0.89]) | 74 (61..88) | 4,959,728 (3.97M..5.79M) | 135,532 (118.6k..147.2k) | 1,215 (1,008..1,370) | $8.48 ($7.30..$9.41) |
| `claude-opus-5-5` (Claude Code) | **`agent-trunk`** | **100.0%** (100..100) | **0.00** (0..0) | **0** (0..0) | **2,096** (2,028..2,172) | **87.2** (83.9..92.7) | +1,196 / +813 (**0.68x** [0.66..0.70]) | **63** (57..72) | 5,308,704 (4.51M..6.56M) | **97,203** (87.3k..112.3k) | **1,123** (944..1,379) | **$7.72** ($6.92..$8.96) |
| `gemini-4-neon-high` (Antigravity CLI) | `vanilla` | 48.3% (48.3..48.3) | 3.00 (3..3) | 6,700 (6,513..6,999) | 8,039 (7,904..8,159) | 290.6 (286.3..293.6) | +1,966 / +1,592 (0.81x [0.80..0.83]) | 173 (165..184) | 3,969,489 (3.81M..4.18M) | 230,952 (think 83.9k) | 5,561 *(T3: 2,501)* | N/A (sub) |
| `gemini-4-neon-high` (Antigravity CLI) | **`agent-trunk`** | **100.0%** (100..100) | **0.00** (0..0) | **0** (0..0) | **3,481** (3,419..3,534) | **125.6** (124.5..126.4) | +1,947 / +1,468 (**0.75x** [0.73..0.77]) | **133** (131..135) | 5,085,471 (4.48M..5.45M) | **180,958** (think 87.7k) | **2,357** (2,184..2,469) | N/A (sub) |

### Per-Model Deltas (`agent-trunk` vs. `vanilla`)

| Model | Rework Turns | Gross Written KB | Output Tokens | Tool Calls | Wall Time | Billed USD |
| --- | :---: | :---: | :---: | :---: | :---: | :---: |
| `claude-sonnet-5-5` | `3.67 -> 0.00` (**-100%**) | **-68.7%** (3.2x less) | **-76.0%** | **-55.6%** | **-67.1%** (3.0x faster) | **-11.5%** (-$0.36/run) |
| `claude-opus-5-5` | `3.00 -> 0.00` (**-100%**) | **-52.9%** (2.1x less) | **-28.3%** | **-14.9%** | **-7.6%** | **-9.0%** (-$0.76/run) |
| `gemini-4-neon-high` | `3.00 -> 0.00` (**-100%**) | **-56.8%** (2.3x less) | **-21.6%** | **-23.1%** | **-57.6%** (-5.8% vs. T3) | N/A (Fresh Input **-5.7%**) |

*(Reference — Antigravity Cloud Subagent Live Run, `N = 3`, 18 PRs, [`results-v2-antigravity-live.md`](./results-v2-antigravity-live.md)): `vanilla` averaged 3.00 reworks, 3,512 LOC churn, 196.6 KB gross, 0.74x `test/src`, and 0 pre-commit catches; `agent-trunk` (with `Testing Discipline` active in global `roots.md`) averaged 0.00 reworks, 98.7 KB gross (-49.8%), 0.52x `test/src` (strictly 2 test files), and caught **6 real unprompted bugs before commit** (`2.0/run`, e.g., CSV injection and date-change quarter-hopping bypasses).*

---

## 3. Key Findings

1. **100% Rework Elimination Across All 3 Frontier Models (27/27 vs. 0/27)**:
   Every single `vanilla` PR across all 3 models (27/27) guessed wrong on unstated business rules and failed PO review on Turn 1. Every single `agent-trunk` PR (27/27) clarified the PO decisions before editing code and passed 100% of held-out acceptance tests on the first implementation pass.
2. **Non-Overlapping 50%–69% Reduction in Gross Output Volume**:
   Across all 18 trials, the *largest* `agent-trunk` run wrote far less code than the *smallest* `vanilla` run on the same model (zero Min..Max range overlap on Sonnet, Opus, or Gemini).
3. **A Lightweight Ask-First Harness Beats Throwing a 3x More Expensive Model at an Ambiguous Wish**:
   **`claude-sonnet-5-5` + `agent-trunk` ($2.78, 193s, 67.7 KB, 0 rework)** outperformed **`claude-opus-5-5` `vanilla` ($8.48, 1,215s, 185.1 KB, 3 reworks)** on every single metric — **3.05x cheaper and 6.3x faster**.
4. **Cheaper Even With Full Tier 2 Sealed Audit Billing Included**:
   Claude Code's `total_cost_usd` includes all subagent billing (Sealed Independent Audit sessions), while `usage` counters reflect parent-session tokens only. Even paying for full Tier 2 audits, `agent-trunk` reduced total billed USD by **-11.5%** on Sonnet 5.5 and **-9.0%** on Opus 5.5.
5. **Gemini 4 Neon Fresh Input & Output Dropped Despite Higher Cache Reads**:
   While `gemini-4-neon-high` `agent-trunk` showed `+28.1%` total input tokens (`3.97M -> 5.09M`), breaking down `fresh` vs. `cache_read` shows **fresh input actually dropped `-5.7%` (`447k -> 422k`)** and expensive **output tokens dropped `-21.6%` (`231k -> 181k`)** along with **`-23.1%` fewer tool calls (`173 -> 133`)**. The increase came strictly from discounted `cache_read` tokens — amplified conservatively by duplicate global rule loading noted below.

---

## 4. Honest Methodological Notes & Caveats

- **Baseline Version (`main`)**: All 3 local CLI model runs used the pre-`Testing Discipline` `agent-trunk` `main` baseline globally (before `Testing Discipline` was added to global `roots.md`; repo-level `AUDIT.md` already included it). This keeps all 3 local models strictly apples-to-apples, and explains why `test/src` stayed closer on Sonnet (`0.56x` vs. `0.58x`) than in the Cloud run with global `Testing Discipline` active (`0.52x` vs. `0.74x`).
- **Opus `vanilla` Trial 3 Timing**: Trial 3 of `claude-opus-5-5` `vanilla` hit an account usage limit during its first attempt and was re-run ~5 hours later after quota recovery (`$7.30 / 1,008s` vs. T1–T2 `$8.73–$9.41 / 1,268–1,370s`). Time-of-day load/cache variance may explain why T3 was lighter; even T3 alone still incurred 3 reworks and 164.7 KB gross vs. `agent-trunk`'s max 92.7 KB.
- **Gemini `agent-trunk` Duplicate Global Rule Load**: The local test machine also had `~/.gemini/GEMINI.md` and `~/.gemini/skills/` installed for `--target gemini`. Because `agy` reads both `~/.gemini/` and `~/.gemini/config/`, `agent-trunk` paid extra `cache_read` overhead for duplicate rules (a conservative handicap *against* `agent-trunk`). `vanilla` isolated all 8 `~/.gemini/` paths cleanly via `--isolate-global`.
- **Gemini `vanilla` Wall-Time Spikes**: T1 PR 2 (`5,656s`) and T2 PR 1 (`4,024s`) included long idle/wait pauses; T3's active wall time (`2,501s`) is the fairest comparison against `agent-trunk`'s tight `2,357s (2,184..2,469s)`.
- **Sample Size (`N = 3`)**: Three trials dramatically reduce single-run luck compared to `N = 1`, and Min..Max separation on Rework and Gross KB is completely non-overlapping, but `N = 3` is still an engineering benchmark rather than a large-N academic study.

---

## 5. Known Limitations & Next Engineering Challenges

1. **Performance & Wall-Time / Cache-Read Optimization**:
   - On Opus 5.5 (`1,123s`) and Gemini 4 Neon (`2,357s`), Stage 1 + Stage 2 + Tier 2 Sealed Audit still takes ~19–39 minutes for 3 cumulative PRs, and `cache_read` volume grows with repeated context turns. Trimming unnecessary audit subagent round-trips, avoiding duplicate global rule loading (`--target antigravity` vs. `--target gemini` coexistence), and optimizing `Single × economy` prompt footprint remain top priorities.
2. **Validating `Testing Discipline` Locally**:
   - Re-measuring `test/src` ratio and net LOC with global `Testing Discipline` synced to confirm the Cloud observation (`0.74x -> 0.52x`) on billed local CLIs.
3. **Scaling to Larger, Multi-Module Repositories**:
   - This app grows from ~400 LOC to ~3,500 LOC over 3 PRs. Testing on a 20k–100k+ LOC multi-service repo will better stress-test `AGENTS.md` progressive disclosure, `Swarm` threshold tuning, and context compaction boundaries.
4. **EN / JA Bilingual Parity & Diverse Domains**:
   - Adding an English-prompt track alongside the Japanese rough wishes (and non-CRUD domains such as compilers, queues, or frontend state machines) to verify cross-language and cross-domain generalization.

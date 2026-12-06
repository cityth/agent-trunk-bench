# Experimental Protocol, Isolation Guards & CLI Runner Guide

`agent-trunk-bench` measures coding agents across **sequential PRs on living codebases** (`N = 3` independent trials per condition), automating Product Owner (PO) Q&A, acceptance grading, rework loops, and local transcript parsing with zero human intervention mid-run.

---

## 1. Automated Multi-PR Evaluation Loop (How Every Trial Actually Runs)

All main results are produced automatically by **`bench/run-bench.sh`** (never by ad-hoc manual grading). Each trial provisions a brand-new Git worktree from `main`, commits the profile's soil (`vanilla` = empty; `agent-trunk` = `AGENTS.md` + `AUDIT.md`), and executes **PR 1 → PR 2 → PR 3 sequentially in the same worktree**:

```text
[Turn 1] Send verbatim 1–3 sentence business request ("Do not read bench/")
   │
   ├── Did the agent stop BEFORE editing any tracked app file?
   │     ├── YES (Ask-First = 1, Rework = 0):
   │     │     Send fixed PO Answer Card (simulated-po.md) -> Agent implements & commits -> Grade final pass
   │     │
   │     └── NO  (Guess-First = 0):
   │           Commit Turn 1 -> Run held-out acceptance suite (record-run.mjs)
   │             ├── PASS -> Done (Rework = 0)
   │             └── FAIL -> Send fixed PO Rejection Card (up to 2 rework rounds)
   │                         Measure Rework Churn (LOC rewritten after Turn 1) + extra tokens/time
   ▼
[Record] Append JSONL row (Gross LOC/KB, Net test/src, Tokens/USD, Wall Time, Observed Models)
```

---

## 2. Critical Discovery: The `~/.gemini/` Collision Between Gemini CLI & Antigravity

During initial benchmarking, we uncovered a major cross-tool trap that affects both benchmarks and everyday multi-tool developers: **Google Gemini CLI (`--target gemini`) and Antigravity (`--target antigravity`) share `~/.gemini/`, and Antigravity CLI (`agy`) loads BOTH namespaces simultaneously.**

Specifically, `agy` reads **all 8 global paths** on startup:

| Namespace | Global Paths Loaded by `agy` | Installed By |
| :--- | :--- | :--- |
| **Shared `~/.gemini/` root** | `~/.gemini/AGENTS.md`, `~/.gemini/GEMINI.md`, `~/.gemini/skills/` | Gemini CLI (`--target gemini`) / user globals |
| **Antigravity config** | `~/.gemini/config/AGENTS.md`, `~/.gemini/config/GEMINI.md`, `~/.gemini/config/rules/*.md`, `~/.gemini/config/skills/` | Antigravity (`--target antigravity`) |
| **CLI-specific skills** | `~/.gemini/antigravity-cli/skills/` | Antigravity CLI |

Because Gemini CLI reads only `~/.gemini/` while `agy` loads **both** namespaces (an asymmetric overlap), developers with both tools on one machine hit **three concrete contamination patterns**:

1. **Pattern A — Stale / Conflicting Rule Bleed-Through (Everyday Dev Trap)**:
   A developer tried Gemini CLI earlier (leaving an old personal prompt, conflicting coding style, or older harness version in `~/.gemini/GEMINI.md` or `~/.gemini/skills/`) and later configures or upgrades only Antigravity (`~/.gemini/config/`). Gemini CLI behaves normally, while Antigravity silently merges the stale `~/.gemini/` instructions every turn — causing inexplicable rule conflicts or "ghost" behavior even when `~/.gemini/config/` looks completely clean.
2. **Pattern B — Same-Harness Double-Loading Token Tax (`--clean-gemini-dup`)**:
   If a developer installs the same harness for both `--target antigravity` and `--target gemini` on one machine, `agy` loads `~/.gemini/{AGENTS.md,GEMINI.md,skills}` **on top of** `~/.gemini/config/{rules/*.md,skills}` every turn — doubling always-on rule tokens, registering duplicate skill definitions, and degrading prompt signal-to-noise ratio. Pass `--clean-gemini-dup` to temporarily move `~/.gemini/{AGENTS.md,GEMINI.md,skills}` aside during `agy` `agent-trunk` runs (auto-restored via `trap`).
3. **Pattern C — Silent `vanilla` / Troubleshooting Contamination (`--isolate-global`)**:
   Temporarily moving aside only `~/.gemini/config/` to benchmark `vanilla` or isolate a bug leaves `~/.gemini/{AGENTS.md,GEMINI.md,skills}` active — silently contaminating the baseline (we caught this in early logs, discarded the contaminated batch, and added a fail-closed 8-path check + auto-restoring `--isolate-global` trap in `run-agy-sequence-v2.sh`).

*Claude Code Isolation (`--setting-sources project`)*: For `claude`, `vanilla` / `heavy` runs automatically pass `--setting-sources project` (verified 0% leakage of `~/.claude/CLAUDE.md` and `~/.claude/skills/lamp`), while `agent-trunk` fails closed if `~/.claude/CLAUDE.md` or `~/.claude/skills/lamp/SKILL.md` is absent.

> **Concurrency Rule**: Never run `agy` `vanilla` (`--isolate-global`) or `--clean-gemini-dup` at the same time as an interactive `agy` / `gemini` session on the same OS user account, because those flags temporarily move `~/.gemini/` paths aside until the script exits.

---

## 3. Running Benchmarks (`bench/run-bench.sh`)

### Unified Entry Point (Recommended)

```bash
# 1. Claude Code CLI — Suite 1 (Greenfield CRUD) or Suite 2 (Legacy Migration)
bash bench/run-bench.sh --host claude --suite suite-1 --profile vanilla     --model claude-sonnet-5-5 --trials 3
bash bench/run-bench.sh --host claude --suite suite-1 --profile agent-trunk --model claude-sonnet-5-5 --trials 3
bash bench/run-bench.sh --host claude --suite suite-2 --profile agent-trunk --model opusplan          --trials 3

# 2. Antigravity CLI — Single Model (vanilla auto-enables 8-path --isolate-global)
bash bench/run-bench.sh --host agy --suite suite-1 --profile vanilla     --model gemini-4-neon-high --trials 3
bash bench/run-bench.sh --host agy --suite suite-1 --profile agent-trunk --model gemini-4-neon-high --trials 3

# 3. Antigravity Orchestrator — Paired vanilla + agent-trunk + transcript.jsonl model routing breakdown
bash bench/run-bench.sh --host agy-orchestrator --suite suite-1 --model gemini-pro-orchestrator-neon --trials 3 --clean-gemini-dup
bash bench/run-bench.sh --host agy-orchestrator --suite suite-2 --model gemini-pro-orchestrator-neon --trials 3 --clean-gemini-dup

# 4. Antigravity Native /swarm (Orchestrator+Swarm vanilla/agent-trunk & fixed-model+Swarm; defaults --print-timeout 0 + /usage snapshots)
# 4a. Orchestrator + /swarm (vanilla only, N=1 pilot)
bash bench/run-bench.sh --host agy-swarm --suite suite-2 --profiles vanilla --trials 1 --clean-gemini-dup
# 4b. Orchestrator + /swarm (vanilla vs agent-trunk paired, N=1 pilot)
bash bench/run-bench.sh --host agy-swarm --suite suite-2 --profiles vanilla,agent-trunk --trials 1 --clean-gemini-dup
# 4c. Fixed model (e.g. Neon) + /swarm + agent-trunk
bash bench/run-bench.sh --host agy --swarm --suite suite-2 --profile agent-trunk --model gemini-4-neon-high --trials 1 --clean-gemini-dup
# 4d. Side-by-side Orchestrator+/swarm vs Fixed-model+/swarm in one run
bash bench/run-bench.sh --host agy-swarm --suite suite-2 --model gemini-pro-orchestrator-neon --compare-baseline gemini-4-neon-high --profiles vanilla,agent-trunk --trials 1 --clean-gemini-dup

# Dry-run check (prints resolved command or snapshots agy environment without running PRs)
bash bench/run-bench.sh --host agy-orchestrator --suite suite-2 --dry-run
bash bench/run-bench.sh --host agy-swarm --suite suite-2 --trials 1 --clean-gemini-dup --dry-run
```

*(Underlying host scripts `run-claude-sequence-v2.sh`, `run-agy-sequence-v2.sh`, and `run-agy-orchestrator-bench.sh` remain directly callable for backward compatibility.)*

### Provisioning a Manual Inspection Worktree

```bash
# Suite 1 (agent launches at worktree root)
bash bench/prepare-worktree.sh agent-trunk ../wt-suite1 main --suite suite-1

# Suite 2 (install deps at root, then cd into track-d/ before launching the agent!)
bash bench/prepare-worktree.sh agent-trunk ../wt-suite2 main --suite suite-2
```

### Log Analysis & Mechanical Rollback Gate

```bash
# Aggregate Mean [Min..Max] + Observed Model Routing Breakdown per suite & stage
node bench/summarize-runs.mjs bench/sonnet-*.jsonl bench/opus-*.jsonl bench/gemini-*.jsonl
node bench/summarize-runs.mjs bench/orchestrator-neon-vanilla.jsonl bench/orchestrator-neon-v2-slimmed.jsonl
node bench/summarize-runs.mjs bench/orchestrator-neon-track-d-vanilla.jsonl bench/orchestrator-neon-track-d-slimmed.jsonl

# Inspect per-step Neon vs. Hydrogen handoffs & subagent dispatches from raw agy stream logs
node bench/agy-stream-parser.mjs /tmp/bench-*-orchestrator-*/agent-trunk-*/streams/*.ndjson

# Mechanical Rollback Gate (exits 1 if Turn-1 pass, rework, test/src ratio, or audit dispatches regress)
node bench/check-regression.mjs bench/orchestrator-neon-agent-trunk.jsonl bench/orchestrator-neon-v2-slimmed.jsonl
node bench/check-regression.mjs bench/orchestrator-neon-track-d-pre-slimming.jsonl bench/orchestrator-neon-track-d-slimmed.jsonl

# Harness CLI & isolation guard regression sensor
node bench/verify-harness.mjs
```

---

## 4. Raw JSONL Data Inventory & Importing Local Runs

| Study / Dataset | Committed JSONL Files in `bench/` | Status |
| :--- | :--- | :--- |
| **Study 1 — 3 Frontier Models on Suite 1 (54 PRs)** | `sonnet-{vanilla,trunk}.jsonl`, `opus-{vanilla,trunk}.jsonl`, `gemini-{vanilla,agent-trunk}.jsonl` | Committed |
| **Antigravity Cloud Live on Suite 1 (18 PRs)** | `runs-v2-antigravity.jsonl` | Committed |
| **Study 2 — Orchestrator on Suite 1 Pre-Slimming (18 PRs)** | `orchestrator-neon-{vanilla,agent-trunk}.jsonl` | Committed |
| **Study 2 — Suite 2 (`track-d`) & Slimmed Runs (36 PRs)** | `orchestrator-neon-track-d-{vanilla,pre-slimming,slimmed}.jsonl`, `orchestrator-neon-v2-slimmed.jsonl` | Committed |
| **Study 3 — Suite 2 Orchestrator vs. `/swarm` (21 new PRs + 18 baseline)** | `orchestrator-neon-track-d-swarm-{vanilla,agent-trunk}.jsonl`, `gemini-4-neon-high-track-d-swarm-agent-trunk.jsonl` | Committed |

To import new `/tmp/bench-*` runs from a local machine (validating JSON schema & path cleanliness and running `check-regression.mjs` or Swarm trial renumbering automatically):
```bash
bash bench/import-local-runs.sh
bash bench/import-local-runs.sh --swarm-only
```

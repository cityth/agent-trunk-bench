# Sequence v2 Benchmark Results Log (Rework, Output Volume & 3-Month Operations)

All isolated profiles start from the exact same pure codebase (`main`, zero root `AGENTS.md`/`AUDIT.md`) via `bash bench/prepare-worktree.sh <vanilla|heavy|agent-trunk> <dir> main`, and run **N = 3 independent trials** of **PR 1 -> PR 2 -> PR 3** sequentially using identical rough wishes and fixed Simulated PO (`bench/sequence-v2/simulated-po.md`) to average out LLM stochastic variance.

| Date | Trial | Step | Profile | Host | Model | Input Tokens (Fresh / Cache) | Output Tokens | Cost (USD) | Wall Time | Rework Turns | Rework Churn (LOC) | Gross Output Volume (Written LOC/KB & R/T) | Net Prod vs. Test (`test/src`) | Hidden Acceptance |
| --- | :---: | --- | --- | --- | --- | ---: | ---: | ---: | ---: | :---: | ---: | --- | --- | :---: |

# Benchmark Results Log

All isolated profiles start from the exact same pure codebase (`main`, with zero repo-level `AGENTS.md`/`AUDIT.md` in root) via `bash bench/prepare-worktree.sh <vanilla|heavy|agent-trunk>`, and run **PR 1 -> PR 2 -> PR 3 -> PR 4 sequentially** to measure both upfront soil investment and compounding payoff.

| Date | Step / Task | Profile | Host | Model | Total Input Tokens (Fresh / Cache Read) | Output Tokens | Est. Cost (USD) | Wall Time | Human Rework Turns | Diff Footprint (Bloat Check) | Acceptance |
| --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | :---: | --- | :---: |

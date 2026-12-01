# Benchmark Soil Profiles

Each benchmark run starts from the exact same clean base commit (`main`, with zero `AGENTS.md`, `AUDIT.md`, or `.claude/` in either `./` or `./track-d/`):

- **`vanilla/`**: Empty soil — zero repo rules, zero global rules, zero skills.
- **`agent-trunk/`**: Suite-specific `AGENTS.md` (`AGENTS.md` for Suite 1 `./`; `track-d-AGENTS.md` copied as `track-d/AGENTS.md` for Suite 2) + `AUDIT.md` + `agent-trunk` global trunk rules & on-demand skills (`host-default`, `economy`).
- **`heavy/`** *(used in early 4-PR swarm calibration only)*: Always-on handbook + mandatory 4-subagent swarm workflow (`CLAUDE.md` / `AGENTS.md`).

Use `bash bench/prepare-worktree.sh <vanilla|heavy|agent-trunk> <target-dir> main --suite <sequence-v2|track-d>` to provision an isolated worktree.

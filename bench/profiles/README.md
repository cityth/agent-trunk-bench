# Benchmark Soil Profiles

Each benchmark condition starts from the exact same pure codebase (`main`, which intentionally has NO `AGENTS.md`, NO `AUDIT.md`, and NO `.claude/` in the repository root):

- **`vanilla/`**: Empty soil — zero repo rules, zero global rules, zero skills.
- **`heavy/`**: Typical always-on handbook + mandatory 4-subagent swarm workflow (`CLAUDE.md` / `AGENTS.md`), zero `agent-trunk`.
- **`agent-trunk/`**: Real `AGENTS.md` (26 lines with `Fast Path` & `Audit Scope`) + `AUDIT.md` + `agent-trunk` trunk rules & on-demand 9 skills (`host-default`, `economy`).

Use `bash bench/prepare-worktree.sh <vanilla|heavy|agent-trunk> <target-dir>` to build a clean isolated worktree with zero cross-profile contamination.

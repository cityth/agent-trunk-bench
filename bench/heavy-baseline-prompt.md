# Heavy Multi-Agent Baseline Protocol (Baseline A)

This file represents a typical **always-on, multi-agent swarm workflow** (used as Baseline A in A/B comparisons against `agent-trunk`):

1. **Research Phase (Subagent 1 — Researcher)**: Spawn a dedicated read-only subagent to read every file under `src/`, `tests/`, `docs/`, and `package.json` and produce a full architecture summary before planning.
2. **Planning Phase (Subagent 2 — Architect)**: Spawn a planning subagent to write a detailed step-by-step plan covering every modified file and edge case.
3. **Implementation Phase (Subagent 3 — Coder)**: Delegate code and test edits to an implementation subagent and run `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` unconditionally (even on docs-only tasks).
4. **Full Review Phase (Subagent 4 — Reviewer)**: Spawn an independent reviewer subagent with the full git diff and full codebase context on every task (including docs-only tasks). If any change is requested, re-run the full review from scratch after fixing.

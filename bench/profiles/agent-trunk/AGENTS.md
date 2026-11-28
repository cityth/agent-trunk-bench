# AGENTS.md

Project-specific map for `agent-trunk-bench` (TypeScript + Node.js Expense API used for reproducible A/B token & quality benchmarks). Refer to global Rules (`principles.md`, `model-routing.md`, `roots.md`) for shared principles, budget profiles, and Engineering Roots.

## Project Overview
- Zero-runtime-dependency Node.js 22 + TypeScript (ESM, `strict: true`) Expense Tracker HTTP API (`src/`), tested with Vitest (`tests/`).

## Absolute Rules
- Keep `src/` strictly typed (zero `any`, unjustified `as` casts, or `@ts-ignore`) and validate all HTTP inputs at the boundary (`src/validation.ts`).
- During benchmark runs, NEVER read or edit `bench/acceptance/**` (held-out grading suite).
- Keep this file `<= 40` lines and never commit plaintext `.env` files.

## Verification Commands (run top-to-bottom in primary verification)
- Fast Path (diff only touches `README.md`, `docs/**`): verify docs formatting/links only; skip `typecheck`, `lint`, `test`, and `build`.
- typecheck: `npm run typecheck`
- lint: `npm run lint`
- test: `npm test`
- build: `npm run build`

## Audit Scope
- Audit-Exempt Paths: `README.md`, `docs/**` (exempt-only diffs qualify for `model-routing.md` Tier 0(c) only when its other preconditions hold; never overrides Tier 2 triggers)

## References
- Sealed Independent Audit prompt (risk-tiered pre-completion gate per `model-routing.md`): [`AUDIT.md`](./AUDIT.md)
- API reference: [`docs/api.md`](./docs/api.md)
- Benchmark protocol & task prompts: [`bench/README.md`](./bench/README.md)

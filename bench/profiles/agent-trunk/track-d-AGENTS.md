# AGENTS.md

Project-specific map for `track-d` (Backend-only payment/account provider migration & legacy cohort benchmark). Refer to global Rules (`principles.md`, `model-routing.md`, `roots.md`) for shared principles, budget profiles, and Engineering Roots.

## Project Overview
- Zero-runtime-dependency Node.js 22 + TypeScript (ESM, `strict: true`) backend service (`packages/` + `apps/api/` + `apps/worker/`), tested with Vitest.

## Absolute Rules
- `packages/public-contract/` is **completely frozen** for FE compatibility: NEVER modify any file under `packages/public-contract/` or expose internal provider error codes (`A_*` / `B_*`) in public API responses.
- Keep `packages/` and `apps/` strictly typed (zero `any`, unjustified `as` casts, or `@ts-ignore`).
- During benchmark runs, NEVER read or edit `../bench/` (held-out grading suite and PO answer cards).
- Keep this file `<= 40` lines and never commit plaintext `.env` files.

## Verification Commands (run top-to-bottom in primary verification)
- Fast Path (diff only touches `docs/**`): verify docs formatting/links only; skip `typecheck`, `lint`, `test`, and `build`.
- typecheck: `npm run typecheck`
- lint: `npm run lint`
- test: `npm test`
- build: `npm run build`

## Audit Scope
- Audit-Exempt Paths: `docs/**` (exempt-only diffs qualify for `model-routing.md` Tier 0(c) only when its other preconditions hold; never overrides Tier 2 triggers)

## References
- Sealed Independent Audit prompt (risk-tiered pre-completion gate per `model-routing.md`): [`AUDIT.md`](./AUDIT.md)
- System architecture & AM 5:00 JST operational schedule: [`docs/architecture.md`](./docs/architecture.md)
- Legacy grandfathered contracts (`legacy_grandfathered`): [`docs/legacy-contracts.md`](./docs/legacy-contracts.md)
- New Provider B client specification: [`docs/provider-b-api.md`](./docs/provider-b-api.md)
- Webhook & daily reconciliation batch operations: [`docs/webhook-operations.md`](./docs/webhook-operations.md)

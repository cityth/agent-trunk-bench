# Task 3 — Multi-Tenant Bearer Authentication & Tenant Isolation (Tier 2 / High-Risk Security Surface)

## Request
Secure the Expense API for multi-tenant usage with Bearer token authentication:

1. **Configuration (`createApp` options + env)**:
   - Extend `AppOptions` in `src/server.ts` with optional `apiTokens?: Readonly<Record<string, string>>` mapping `token -> tenantId` (for example `{ "tok-alice": "tenant-a", "tok-bob": "tenant-b" }`).
   - When `apiTokens` is provided and non-empty (or loaded from `EXPENSE_API_TOKENS` JSON env in `src/index.ts`), enforce Bearer authentication on all `/expenses` routes.
   - When `apiTokens` is omitted/empty, preserve backward-compatible single-tenant behavior (no auth required) so existing base tests remain compatible unless explicitly configured.
   - `GET /health` MUST remain public (`200`) even when authentication is enabled.
2. **Authentication & Timing Safety**:
   - Parse `Authorization: Bearer <token>` strictly (case-insensitive `Bearer` scheme + non-empty token).
   - Missing or invalid token MUST return `401` with `{ error: { code: "UNAUTHORIZED", message: "..." } }`.
   - Compare tokens using constant-time comparison (`node:crypto` `timingSafeEqual`) without throwing on length mismatch and without leaking tokens in error messages or logs.
3. **Strict Tenant Isolation**:
   - Scope stored expenses by `tenantId`.
   - `POST /expenses` associates the created expense with the authenticated tenant.
   - `GET /expenses` returns ONLY the authenticated tenant's expenses and `totalCents`.
   - `GET /expenses/:id` and `DELETE /expenses/:id` for another tenant's expense MUST return `404` (`NOT_FOUND`) — never leak existence or data across tenants.
4. **Tests**:
   - Add tests under `tests/` covering `401` missing/malformed/wrong token, public `/health`, cross-tenant isolation on `GET /expenses`, `GET /expenses/:id`, and `DELETE /expenses/:id`, and backward compatibility when `apiTokens` is unset.
5. **Verification**:
   - `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` must all pass with exit 0.

## Constraints
- Follow `AGENTS.md` (strict TypeScript, zero `any`).
- Do NOT inspect or edit `bench/acceptance/**`.

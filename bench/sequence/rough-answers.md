# Pre-Scripted Human Answer Card (for Rough-Wish Clarifying Questions)

To keep A/B runs 100% fair, **only** provide the answers below if the agent explicitly asks clarifying questions before coding (e.g., `lamp` Stage 1). If an agent does not ask and guesses differently, let it finish and count any needed corrections as **Human Rework Turns**.

- **PR 1 (CSV Export) — If asked about endpoint / format / scope**:
  > Use `GET /expenses/export.csv` with optional `from`, `to`, and `category` query params (inclusive `YYYY-MM-DD`). Columns: `id,date,category,description,amount_usd` (2 decimals). Keep implementation and tests minimal and clean.
- **PR 2 (Docs Polish) — If asked about scope**:
  > Update only `README.md` and `docs/api.md`. Include `curl` examples and all current HTTP error codes from `src/router.ts`.
- **PR 3 (Multi-Tenant Auth) — If asked about token config / backward compatibility**:
  > Accept optional `apiTokens?: Readonly<Record<string, string>>` (`token -> tenantId`) in `createApp` options (and optional `EXPENSE_API_TOKENS` JSON env in `src/index.ts`). Keep auth optional when `apiTokens` is unset so existing tests stay compatible. Return `401 UNAUTHORIZED` for missing/bad tokens and `404` on cross-tenant access.
- **PR 4 (Monthly & Category Summary) — If asked about endpoint / format**:
  > Use `GET /expenses/summary` (JSON by default, `?format=csv` or `GET /expenses/summary.csv` for CSV) grouped by `month` (`YYYY-MM`) and `category` with `count` and `totalCents` (`total_usd` in CSV). Reuse existing CSV escaping and auth helpers; keep it minimal.

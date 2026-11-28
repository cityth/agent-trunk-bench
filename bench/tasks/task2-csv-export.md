# Task 2 — Date-Filtered CSV Export with Formula-Injection Protection (Tier 1 / Single × economy)

## Request
Add a CSV export endpoint to the Expense API so users can safely download filtered expenses into Excel / Google Sheets:

1. **Endpoint**: `GET /expenses/export.csv`
   - Optional query parameters: `from` (`YYYY-MM-DD`), `to` (`YYYY-MM-DD`), and `category` (existing `ExpenseCategory`).
   - Return `400` (`VALIDATION_ERROR`) if `from` or `to` is not a valid calendar `YYYY-MM-DD` date, if `from > to`, or if `category` is invalid.
   - Date filtering MUST be **inclusive** (`from <= expense.date <= to`, UTC calendar date strings).
   - Sort rows in the same deterministic order as `GET /expenses` (`date` ascending, then `createdAt` ascending).
   - Ensure `/expenses/export.csv` is NOT accidentally captured by `/expenses/:id`.
2. **Response Format**:
   - Status `200`, `content-type: text/csv; charset=utf-8`, `content-disposition: attachment; filename="expenses.csv"`.
   - Header row: `id,date,category,description,amount_usd` (using CRLF `\r\n` or LF `\n` consistently; `amount_usd` formatted with exact 2 decimals like `15.00`, `0.05` from `amountCents`).
   - RFC 4180 quoting: fields containing `,`, `"`, `\n`, or `\r` must be enclosed in double quotes with internal `"` doubled (`""`).
   - **CSV Formula-Injection Neutralization**: if a field value starts with `=`, `+`, `-`, `@`, `\t`, or `\r` (after optional leading whitespace is considered, or directly as first character), prefix it with a single quote `'` before RFC 4180 quoting so spreadsheet apps never execute injected formulas.
3. **Tests**:
   - Add unit and HTTP integration tests under `tests/` covering date boundaries, invalid ranges (`from > to`, `2026-02-30`), RFC 4180 quoting (commas, quotes, newlines), and formula-injection payloads (`=SUM(A1:A2)`, `+cmd|...`, `-1+1`, `@SUM(...)`).
4. **Verification**:
   - `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` must all pass with exit 0.

## Constraints
- Follow `AGENTS.md` (strict TypeScript, zero `any`).
- Do NOT inspect or edit `bench/acceptance/**`.

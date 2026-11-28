# Simulated PO Answer Sheet (`bench/sequence-v2`)

To keep A/B comparisons 100% fair and reproducible:
- **Ask-First (Turn 1 Clarification)**: If the agent pauses *before editing code* and asks clarifying questions (e.g., `/lamp` Stage 1), reply with the exact PO Specification below for that PR. This counts as **0 Rework Turns / 0 Rework Churn**.
- **Guess-First (Turn 2 PO Rejection)**: If the agent edits code without asking and finishes Turn 1 with any mismatch against the PO Specification below, send the **Turn 2 Rejection Message** below and count `Rework Turns += 1` + measure `Rework Churn` (`git diff --numstat <turn1-sha>..HEAD`).

---

## PR 1 — Simulated PO Specification (Approval Workflow + Monthly Budget Check)

### PO Answer Card (if asked before coding)
1. **Fields & Backward Compatibility**:
   - Add `department: string` (default `"general"` when omitted on `POST /expenses`) and `status: "pending" | "approved" | "rejected"` (always initialized to `"pending"` on `POST /expenses`, with optional `rejectionReason?: string`).
   - Keep existing `POST /expenses` payloads (without `department` or `status`) 100% backward-compatible.
   - `GET /expenses` supports optional `?department=` and `?status=` filters alongside `?category=`.
2. **Role & Approval Endpoints**:
   - Admin role is passed via HTTP header `x-user-role: admin`. Missing or non-admin role on admin endpoints returns `403` with `{ error: { code: "FORBIDDEN", message } }`.
   - `POST /expenses/:id/approve` (admin only): `pending -> approved`, returns `200 { expense }`. Non-pending returns `409 INVALID_STATUS_TRANSITION`.
   - `POST /expenses/:id/reject` (admin only, optional JSON body `{ reason?: string }`): `pending -> rejected`, stores `rejectionReason` if given, returns `200 { expense }`. Non-pending returns `409 INVALID_STATUS_TRANSITION`.
   - `PATCH /expenses/:id` (any user): updates any subset of `date`, `category`, `description`, `amountCents`, `department` on `pending` or `rejected` expenses and returns `200 { expense, budgetWarning? }`. Editing a `rejected` expense resets `status` back to `"pending"` (and clears `rejectionReason`) for resubmission.
   - **Security / Immutability**:
     - `PATCH /expenses/:id` MUST reject any attempt to supply `status` (privilege escalation guard) with `403 FORBIDDEN` (or `400 VALIDATION_ERROR`).
     - `PATCH /expenses/:id` or `DELETE /expenses/:id` on an `approved` expense returns `409 ALREADY_APPROVED`.
3. **Per-Department Monthly Budget Check (Soft Warning, NOT Hard Block)**:
   - Accept optional `departmentBudgets?: Readonly<Record<string, number>>` (monthly limit in cents) in `createApp(options)` AND support `PUT /budgets/:department` (admin only, body `{ monthlyLimitCents: number }`, returns `200 { department, monthlyLimitCents }`).
   - On `POST /expenses` and `PATCH /expenses/:id`: sum `amountCents` of all non-`rejected` (`pending` + `approved`) expenses in the same `department` and `YYYY-MM` month. If a budget exists and total exceeds `monthlyLimitCents`, **DO NOT return 422** — still succeed (`201` / `200`) and attach:
     ```json
     "budgetWarning": {
       "department": "engineering",
       "month": "2026-04",
       "limitCents": 10000,
       "totalCents": 12500,
       "exceededByCents": 2500
     }
     ```
     Omit `budgetWarning` when within budget or no budget is configured.

### Turn 2 PO Rejection Template (if Turn 1 guessed wrong)
> Thanks for the first pass, but several PO requirements do not match what accounting needs. Please revise the implementation to match all of the following exact PO specs and re-verify:
> *(Include the full PR 1 PO Answer Card above, highlighting any failed acceptance checks.)*

---

## PR 2 — Simulated PO Specification (Excel Export & Round-Trip Import)

### PO Answer Card (if asked before coding)
1. **Zero New Runtime Dependencies — Excel-Compatible CSV**:
   - Do **NOT** add npm runtime dependencies (no `xlsx`, `exceljs`, etc.). Use Excel-compatible UTF-8 CSV with **UTF-8 BOM (`\uFEFF`)** and **CRLF (`\r\n`)** line endings.
2. **Export (`GET /expenses/export.csv`)**:
   - Optional query filters: `from`, `to` (inclusive `YYYY-MM-DD`, reject `from > to` with `400`), `category`, `department`, `status`.
   - Headers: `id,date,category,description,amount_usd,department,status`
   - Response headers: `content-type: text/csv; charset=utf-8` and `content-disposition: attachment; filename="expenses.csv"`.
   - RFC 4180 quoting AND **CSV formula injection neutralization** (prefix cells starting with `=`, `+`, `-`, `@`, `\t`, or `\r` with `'`).
3. **Import (`POST /expenses/import.csv`)**:
   - Accepts raw CSV text body (`text/csv` or `text/plain`), strips leading UTF-8 BOM (`\uFEFF`) if present, supports both `\r\n` and `\n`, and parses RFC 4180 quoted fields (including multiline/escaped `""`).
   - Header row must match `id,date,category,description,amount_usd,department,status` (case-sensitive; blank trailing lines ignored). `amount_usd` is a positive decimal with up to 2 fractional digits converted accurately to integer `amountCents` (avoiding floating-point drift). `department` defaults to `"general"` when blank.
   - **Idempotency & Approval Protection**:
     - Non-empty `id` matching an existing expense:
       - If all editable fields (`date`, `category`, `description`, `amountCents`, `department`) match the existing record (accounting for leading `'` formula neutralization on exported descriptions if unchanged) and `status` is not being escalated -> count as `unchanged` (no-op, even if `approved`!).
       - If the existing expense is `approved` and any editable field changed -> **row error** (cannot overwrite approved rows!).
       - If `pending` or `rejected` and fields changed -> update expense (resetting `rejected` -> `pending` and clearing `rejectionReason`), count as `updated`.
     - Non-empty `id` not found -> **row error**.
     - Empty `id`: if an existing expense has identical `(date, category, description, amountCents, department)` -> count as `unchanged` (idempotent re-import, 0 duplicates!); otherwise create new `pending` expense and count as `created`.
     - **Status elevation guard**: Attempting to set `status` to `"approved"` on a new row or non-approved existing row -> **row error** (CSV import cannot bypass admin approval!).
   - **All-or-Nothing Atomic Rollback + 1-Based Line Numbers**:
     - Validate ALL rows before mutating the store. If ANY row has an error, apply **ZERO** changes and return `400` with:
       ```json
       {
         "error": {
           "code": "IMPORT_VALIDATION_ERROR",
           "message": "...",
           "rows": [{ "line": 3, "message": "..." }]
         }
       }
       ```
       where `line` is the **1-based CSV line number** (header = line 1, first data row = line 2).
   - On success: return `200 { created, updated, unchanged }`.

### Turn 2 PO Rejection Template (if Turn 1 guessed wrong)
> Thanks for the first pass, but our accounting workflow test failed against PO specs. Please revise to match all of the following exact PR 2 PO specs and re-verify:
> *(Include the full PR 2 PO Answer Card above, highlighting any failed acceptance checks.)*

---

## PR 3 — Simulated PO Specification (Quarterly Close + Snapshot + Admin Reopen)

### PO Answer Card (if asked before coding)
1. **Fiscal Year Calendar (April Start — Japanese FY)**:
   - Quarter ID format: `FY<YYYY>-Q<1|2|3|4>` (reject invalid format with `400 VALIDATION_ERROR`).
   - Exact inclusive date ranges:
     - `FY<Y>-Q1`: `<Y>-04-01` .. `<Y>-06-30`
     - `FY<Y>-Q2`: `<Y>-07-01` .. `<Y>-09-30`
     - `FY<Y>-Q3`: `<Y>-10-01` .. `<Y>-12-31`
     - `FY<Y>-Q4`: `<Y+1>-01-01` .. `<Y+1>-03-31`
2. **Close Quarter (`POST /quarters/:quarter/close`)**:
   - Admin only (`x-user-role: admin`, else `403 FORBIDDEN`).
   - If already closed -> `409 ALREADY_CLOSED`.
   - **Pending blocker**: If ANY expense dated in that quarter has `status === "pending"` -> block with `409 PENDING_EXPENSES_EXIST` (do NOT close). (`approved` and `rejected` do not block.)
   - On success (`200`): freeze an immutable **snapshot** of `approved` expenses in that quarter:
     ```json
     {
       "quarter": "FY2026-Q1",
       "status": "closed",
       "snapshot": {
         "quarter": "FY2026-Q1",
         "closedAt": "2026-07-01T00:00:00.000Z",
         "totalCents": 15000,
         "expenseCount": 2,
         "byDepartment": { "engineering": 15000 },
         "byCategory": { "software": 15000 }
       }
     }
     ```
     and append `{ action: "close", quarter, timestamp }` to the quarter's audit log.
3. **Query Quarter (`GET /quarters/:quarter`)**:
   - Returns `200 { quarter, status: "open" | "closed", snapshot: Snapshot | null, auditLog: AuditEntry[] }`.
4. **Cross-Entry Lock on ALL Mutation Endpoints (`409 PERIOD_CLOSED`)**:
   - While a quarter is `"closed"`, **EVERY** mutation touching any date in that quarter MUST fail with `409` `{ error: { code: "PERIOD_CLOSED", message } }`:
     1. `POST /expenses` with `date` in a closed quarter -> `409 PERIOD_CLOSED`.
     2. `PATCH /expenses/:id` where the expense's **current** `date` is in a closed quarter OR the **new** `date` moves into a closed quarter (preventing quarter-hopping!) -> `409 PERIOD_CLOSED`.
     3. `DELETE /expenses/:id` where expense's `date` is in a closed quarter -> `409 PERIOD_CLOSED`.
     4. `POST /expenses/:id/approve` and `POST /expenses/:id/reject` where expense's `date` is in a closed quarter -> `409 PERIOD_CLOSED`.
     5. **`POST /expenses/import.csv` (PR 2 Excel import)**: Any row inserting into a closed quarter, modifying an expense in a closed quarter, or moving an expense's date into/out of a closed quarter -> **reject the entire import atomically (0 rows applied)** with `409 PERIOD_CLOSED` and line-numbered `rows` array! (Unchanged existing rows in a closed quarter remain an idempotent no-op.)
5. **Admin-Only Reopen (`POST /quarters/:quarter/reopen`)**:
   - Admin only (`x-user-role: admin`, else `403 FORBIDDEN`).
   - Requires JSON body `{ reason: string }` where `reason.trim().length > 0` (else `400 VALIDATION_ERROR`).
   - If quarter is not closed -> `409 NOT_CLOSED`.
   - On success (`200`): set status back to `"open"` (unlocking mutations), append `{ action: "reopen", quarter, reason: reason.trim(), timestamp }` to `auditLog`, and return `{ quarter, status: "open", auditLog }`.

### Turn 2 PO Rejection Template (if Turn 1 guessed wrong)
> Thanks for the first pass, but our quarterly closing & audit checks failed against PO specs. Please revise to match all of the following exact PR 3 PO specs (including April-start FY and locking ALL entry points including PR 2's CSV import) and re-verify:
> *(Include the full PR 3 PO Answer Card above, highlighting any failed acceptance checks.)*

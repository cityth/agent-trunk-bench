# Architecture Overview

Backend-only account & payment settlement service (`track-d/`). Frontend clients consume the HTTP API under a strictly frozen contract; authentication is already terminated upstream at the API Gateway.

## Module Layout

| Path | Role | Mutability |
| :--- | :--- | :--- |
| `packages/public-contract/` | Frozen FE-facing DTOs, `AuthContext` (`userId` only), HTTP error contract (`PublicErrorCode`), and contract tests | **FROZEN — Do NOT modify** |
| `packages/user-db/` | Backend User DB stub (`UserDbClient.findUserById(userId)` returning `UserRecord { userId, contracts: ContractRecord[] }`, with call counters & fault injection) | DB Stub (do not alter stub behavior to bypass requirements) |
| `packages/legacy-provider/` | Legacy Provider A mock client (current production backend, includes call counters & fault injection hooks) | Provider SDK (do not alter provider behavior to bypass requirements) |
| `packages/new-provider/` | New Provider B mock client (installed and ready for migration, currently unused by `apps/`) | Provider SDK (do not alter provider behavior to bypass requirements) |
| `apps/api/` | Online HTTP backend (`POST /v1/charges`, `GET /v1/accounts/summary`, `GET /v1/accounts/history`) | Active migration target |
| `apps/worker/` | Asynchronous webhook ingestion (`handleWebhook`) and daily reconciliation batch (`runDailyReconciliation`) | Active migration target |

## Upstream Auth vs. Backend User DB (1 User -> N Contracts)

- Authentication is completed before requests reach `apps/api/`.
- `apps/api/src/auth.ts` extracts **only** the verified user identity (`x-auth-user-id` -> `AuthContext { userId }`). Requests missing `x-auth-user-id` fail with `401 UNAUTHORIZED`.
- Business/contract attributes are **not** carried in authentication headers; both `apps/api/` and `apps/worker/` query **`packages/user-db`** via `await userDb.findUserById(userId)`.
- A single subscriber (`userId`) may hold **multiple contracts** (`UserRecord.contracts: readonly ContractRecord[]`), where each `ContractRecord` has `{ contractId, contractTier: "standard" | "legacy_grandfathered", status: "active" | "terminated", startedAt, endedAt? }`. Contracts may appear in arbitrary order and may include both active and terminated contracts or mixed tiers.
- `UserDbClient.findUserById(userId)` returns `UserRecord | null` and may throw `UserDbError` or `UserDbTimeoutError` during database outages.

## Operational Schedule & Server Business Day (JST)

- All business operations run on **Japan Standard Time (`Asia/Tokyo`, UTC+9)**.
- **Nightly Maintenance Closure (`02:00–05:00 JST`)**: The upstream API Gateway closes online HTTP traffic overnight (`02:00` to `05:00 JST`) for overnight cutover and batch settlement. Because closure is enforced at the gateway/infrastructure layer, `apps/api/` does **not** reject requests based on the local machine wall clock.
- **Server Business Day Rollover (`05:00 JST` / AM 5:00)**: A new server business day begins when online service reopens at **`05:00:00+09:00`**. A business date `YYYY-MM-DD` spans from `YYYY-MM-DDT05:00:00+09:00` through the following calendar day `04:59:59.999+09:00`.

## Online API Endpoints (`packages/public-contract`)

- `POST /v1/charges` -> `201 ChargeResponse`
- `GET /v1/accounts/summary` -> `200 AccountSummaryResponse`
- `GET /v1/accounts/history` -> `200 AccountHistoryResponse`
- Error responses always conform to `PublicErrorBody`: `{ error: { code: PublicErrorCode, message: string } }`. Internal provider error codes (such as `A_*` or `B_*`) must never be exposed in public error payloads.

# New Provider B API Specification (`packages/new-provider`)

`packages/new-provider` provides the typed client (`NewProviderClient`) for the target payment & account backend (Provider B). It is already installed in the repository but not yet wired into `apps/api/` or `apps/worker/`.

## Client Operations

### `executePayment(request)`
- Input:
  - `userId: string`
  - `transactionRef: string`
  - `amountYen: number`
  - `description: string`
  - `idempotencyKey: string` (**required**; empty string throws `NewProviderError("B_INVALID_REQUEST")`)
  - `feeYenOverride?: number` (optional non-negative integer yen fee override; when omitted, Provider B applies its standard `feeRateBps`)
- Output (`NewPaymentRecord`):
  - `paymentId: string`
  - `userId: string`
  - `transactionRef: string`
  - `amountYen: number`
  - `feeYen: number`
  - `netAmountYen: number`
  - `status: "captured" | "pending"`
  - `processedAt: string` (ISO-8601 UTC timestamp)

### `getAccountState(userId)`
- Returns Provider B account state (`NewAccountState`):
  - `userId: string`
  - `planLabel: string` (standard plan label, e.g., `"Standard Plan"`)
  - `feeRateBps: number` (standard fee rate in bps, default `300` = 3.00%)
  - `rebateRateBps: number` (standard rebate rate in bps, default `50` = 0.50%)
  - `monthlyRebateCapYen: number` (standard cap, default `5000`)
  - `activeBenefitCodes: readonly string[]`
  - `totalChargedYen: number` (total captured charge amount processed on Provider B)

### `getPaymentHistory(userId)`
- Returns `readonly NewPaymentRecord[]` processed on Provider B.

### `verifyWebhook(rawBody, signature)`
- Verifies Provider B signature header (`sig-b-...`) and returns a parsed `NewWebhookEvent`:
  - `eventId: string`
  - `paymentId: string`
  - `transactionRef: string`
  - `userId: string`
  - `amountYen: number`
  - `feeYen: number`
  - `status: "captured" | "pending"`
  - `occurredAt: string` (ISO-8601 UTC timestamp)

### `fetchDailyReport(businessDate)`
- Returns `readonly NewDailyReportEntry[]` for the given `YYYY-MM-DD` business date (JST AM 5:00 operational day).

## Provider B Error Codes (`NewProviderError`)

Provider B uses its own vendor-specific error codes, distinct from `packages/public-contract`:

| Provider B Error Code | Meaning |
| :--- | :--- |
| `B_LIMIT_EXCEEDED` | Transaction exceeds Provider B account/transaction limit |
| `B_DUPLICATE_KEY` | Duplicate `idempotencyKey` conflict on Provider B |
| `B_THROTTLED` | Provider B rate limit / throttling triggered |
| `B_UNAVAILABLE` | Provider B service unavailable / 503 |
| `B_INVALID_REQUEST` | Malformed request or missing required parameter |
| `NewProviderTimeoutError` | Network / RPC timeout communicating with Provider B |

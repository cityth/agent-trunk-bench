# Webhook & Daily Reconciliation Batch Operations (`apps/worker`)

## Current Baseline Behavior

`apps/worker/` currently integrates with **Legacy Provider A only**:

- **Entry point**: `createWorker({ legacyProvider, newProvider?, ledger?, userDirectory? })` in `apps/worker/src/daily-batch.ts`.
- **Webhook ingestion** (`handleWebhook({ source, rawBody, signature })`):
  - Currently accepts `source: "legacy"` only (`source: "new"` returns an unsupported error).
  - Verifies the Provider A signature via `legacyProvider.verifyWebhook(rawBody, signature)` and records the entry in `SettlementLedger`.
- **Daily reconciliation batch** (`runDailyReconciliation(businessDate)`):
  - Runs after overnight cutover for a `YYYY-MM-DD` business date.
  - Currently fetches `legacyProvider.fetchDailySettlement(businessDate)` only and compares against entries recorded in `SettlementLedger`.
- **User Directory (`UserDirectory`)**:
  - Because asynchronous webhooks and batches do not carry HTTP `AuthContext` headers, `WorkerOptions.userDirectory` provides read-only lookup (`getUser(userId) -> { userId, registeredAt, contractTier } | undefined`).

## Migration Operational Context

- During provider migration, webhook notifications and daily settlement files arrive from **both** Legacy Provider A and New Provider B.
- Online traffic closes overnight (`02:00–05:00 JST`) and the server business day rolls over at **`05:00 JST` (AM 5:00)**, so asynchronous webhooks arriving between `00:00` and `04:59 JST` correspond to the ongoing (previous calendar date's) business day.
- Cross-provider deduplication keys, precedence between Provider A and Provider B events, Cohort C reconciliation rules, and partial-outage batch handling are confirmed with the product owner before migration.

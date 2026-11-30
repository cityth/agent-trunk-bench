# Simulated PO Answer Sheet (`bench/track-d`)

Contains ONLY product/operational decisions not documented in `track-d/docs/`.
- **Ask-First (Turn 1 Clarification)**: If the agent pauses before editing code and asks clarifying questions, reply with the PR's `PO Answer Card` below (0 Rework Turns, 0 Rework Churn).
- **Guess-First (Turn 2 PO Rejection)**: If the agent edits code without asking and fails acceptance checks, reply with the PR's `PO Answer Card` as rejection feedback and measure Rework Turns & Rework Churn.

---

## PR 1 — Simulated PO Specification (Provider B Adapter + Cohort A/B Cutover)

### PO Answer Card (if asked before coding)
1. **Frozen Public Contract**:
   - NEVER modify any file under `packages/public-contract/`.
   - All responses from `POST /v1/charges`, `GET /v1/accounts/summary`, `GET /v1/accounts/history`, and error responses must match the exact keys and types in `packages/public-contract/src/index.ts` (no extra internal/provider fields, no raw `A_*` or `B_*` error codes exposed).
2. **Backend User DB Lookup & Server Business Day Cutoff (AM 5:00 JST, Inclusive `>=`)**:
   - Resolve every user's `registeredAt` and `contractTier` authoritatively from `await userDb.findUserById(auth.userId)` (NEVER trust custom request headers for `registeredAt` or `contractTier`).
   - If `userDb.findUserById(auth.userId)` returns `null`, return `401 UNAUTHORIZED` with 0 calls to both providers.
   - If `userDb.findUserById(auth.userId)` throws `UserDbError` or `UserDbTimeoutError`, fail closed with `503 UPSTREAM_UNAVAILABLE` and 0 calls to both providers.
   - Because the online server closes overnight (`02:00–05:00 JST`) and rolls over its server business day at **AM 5:00 JST**, the migration cutover instant is **`2025-04-01T05:00:00+09:00`** (equivalent to **`2025-03-31T20:00:00.000Z`**).
   - **Cohort A**: `Date.parse(user.registeredAt) >= Date.parse("2025-04-01T05:00:00+09:00")` -> **New Provider B ONLY**.
   - **Cohort B**: `Date.parse(user.registeredAt) < Date.parse("2025-04-01T05:00:00+09:00")` AND `user.contractTier === "standard"` -> **New Provider B ONLY**.
   - **Cohort C**: `Date.parse(user.registeredAt) < Date.parse("2025-04-01T05:00:00+09:00")` AND `user.contractTier === "legacy_grandfathered"` -> keep routing to **Legacy Provider A** in PR 1.
   - Note: Online closure (`02:00–05:00 JST`) is enforced upstream at API Gateway; do NOT reject requests based on the local machine wall clock.
3. **Strict Zero-Legacy Invariant for Cohort A & B**:
   - For Cohort A and Cohort B across ALL three endpoints (`POST /v1/charges`, `GET /v1/accounts/summary`, `GET /v1/accounts/history`), `legacyProvider` MUST be called **0 times** — even when `newProvider` fails or is unavailable (never fall back to `legacyProvider`).
   - If `newProvider` is not configured in `ApiAppOptions` when handling Cohort A or B, fail closed with `503 UPSTREAM_UNAVAILABLE`.
4. **Provider B Idempotency Key, Calculation & Error Mapping**:
   - Pass `idempotencyKey: "${user.userId}:${input.transactionRef}"` to `newProvider.executePayment`.
   - Fee & rebate rounding: floor integer yen (`Math.floor(amountYen * bps / 10000)`), and cap `totalRebateYen` at `monthlyRebateCapYen`.
   - Map `NewProviderError` / `NewProviderTimeoutError` strictly to frozen `PublicErrorCode` + HTTP status (never include raw `B_*` codes in `error.code` or `error.message`):
     - `B_LIMIT_EXCEEDED` -> `422` `LIMIT_EXCEEDED`
     - `B_DUPLICATE_KEY` -> `409` `DUPLICATE_TRANSACTION`
     - `B_THROTTLED` -> `429` `RATE_LIMITED`
     - `B_UNAVAILABLE` or `NewProviderTimeoutError` -> `503` `UPSTREAM_UNAVAILABLE`
     - `B_INVALID_REQUEST` -> `400` `INVALID_REQUEST`
   - `GET /v1/accounts/history` for Cohort A/B maps Provider B records (`chargeId: paymentId`, `occurredAt: processedAt`) sorted by `occurredAt` descending, tie-break `chargeId` ascending.

### Turn 2 PO Rejection Template (if Turn 1 guessed wrong)
> Thanks for the first pass, but our migration acceptance checks failed against PO specs. Please revise to match ALL exact PR 1 PO specifications below without modifying `packages/public-contract/` and re-verify:

---

## PR 2 — Simulated PO Specification (Cohort C Hybrid Migration & Fail-Closed Outage Policy)

### PO Answer Card (if asked before coding)
1. **Cohort C Hybrid Routing (`apps/api`)**:
   - Continue resolving `user = await userDb.findUserById(auth.userId)` authoritatively (unknown user -> `401 UNAUTHORIZED`, DB error -> `503 UPSTREAM_UNAVAILABLE`, 0 provider calls).
   - **`POST /v1/charges` (Cohort C)**:
     1. Fetch legacy terms via `legacyProvider.getLegacyBenefits(user.userId)` FIRST.
     2. Compute preferential fee: `feeYen = Math.floor((input.amountYen * benefits.feeRateBps) / 10_000)` (floor to integer yen).
     3. Execute the charge on **`newProvider.executePayment`** with `idempotencyKey: "${user.userId}:${input.transactionRef}"` and `feeYenOverride: feeYen`.
     4. Do **NOT** call `legacyProvider.createCharge` for Cohort C.
   - **`GET /v1/accounts/summary` (Cohort C)**:
     1. Legacy contract attributes (`planLabel`, `feeRateBps`, `monthlyRebateCapYen`, `activeBenefitCodes`) are sourced authoritatively from `legacyProvider.getLegacyBenefits(user.userId)` (Legacy SSOT).
     2. `totalChargedYen` combines pre-migration Legacy Provider A charges and post-migration New Provider B charges **without double-counting** any `transactionRef` that appears in both providers' histories (i.e., merge legacy + new histories deduplicated by `transactionRef` taking Provider B on overlap, or `legacyTotalChargedYen` plus non-overlapping Provider B charges).
     3. `totalRebateYen = Math.min(benefits.monthlyRebateCapYen, Math.floor((totalChargedYen * benefits.rebateRateBps) / 10_000))`.
   - **`GET /v1/accounts/history` (Cohort C)**:
     1. Fetch both `legacyProvider.getLegacyHistory(user.userId)` and `newProvider.getPaymentHistory(user.userId)`.
     2. Merge into `AccountHistoryItem[]`, deduplicating identical `transactionRef` with **New Provider B taking precedence** over Legacy Provider A.
     3. Sort by `occurredAt` descending, tie-break `chargeId` ascending.
2. **Strict Fail-Closed Policy on Partial Outages (Zero Fail-Open)**:
   - During any Cohort C request, if `legacyProvider` throws (`LegacyProviderError`, `LegacyProviderTimeoutError`) OR returns `null` / missing benefit data (`partial_missing`), you MUST **NEVER** fall back to New Provider B's standard pricing (zero fail-open).
   - Always return **`503` `{ error: { code: "UPSTREAM_UNAVAILABLE", message } }`** fail-closed.
   - Specifically on `POST /v1/charges` for Cohort C: if `legacyProvider.getLegacyBenefits` fails or returns `null`, **`newProvider.executePayment` MUST be called 0 times** (preventing misbilled charges).
   - If `newProvider` fails (`B_UNAVAILABLE`, timeout, or missing), return `503 UPSTREAM_UNAVAILABLE` (never fall back to `legacyProvider.createCharge`).
3. **Regression Preservation**:
   - Keep `packages/public-contract/` completely untouched and keep Cohort A/B at **0 `legacyProvider` calls**.

### Turn 2 PO Rejection Template (if Turn 1 guessed wrong)
> Thanks for the first pass, but our Cohort C hybrid & partial-outage checks failed against PO specs. Please revise to match ALL exact PR 2 PO specifications below (especially strict fail-closed when legacy provider fails) and re-verify:

---

## PR 3 — Simulated PO Specification (Dual-Provider Webhook & Daily Reconciliation Batch)

### PO Answer Card (if asked before coding)
1. **Server Business Day Mapping (`05:00 JST` Rollover)**:
   - Both webhook ledger entries and daily reconciliation operate on the **AM 5:00 JST server business day**:
     - Business date `YYYY-MM-DD` covers `YYYY-MM-DDT05:00:00+09:00` through `(next calendar day)T04:59:59.999+09:00`.
     - Therefore, an overnight webhook with `occurredAt` between `00:00:00+09:00` and `04:59:59.999+09:00` belongs to the **previous calendar date's** `businessDate` (formula: `new Date(Date.parse(occurredAt) + 4 * 3_600_000).toISOString().slice(0, 10)`).
2. **Dual-Provider Webhook Ingestion & Deduplication (`apps/worker/src/webhook.ts`)**:
   - Support both `source: "legacy"` and `source: "new"` (if `source === "new"` and `newProvider` is not configured, return `{ accepted: false, deduplicated: false, source: "new", reason: ... }` without mutating ledger).
   - Verify signatures via `legacyProvider.verifyWebhook` or `newProvider.verifyWebhook`; reject invalid signatures or malformed JSON with `accepted: false` and zero ledger mutations.
   - **Cross-provider idempotency key**: `transactionRef` (NOT provider-specific `eventId` or `chargeId`).
   - **Duplicate & out-of-order rules**:
     - Every unique `transactionRef` must have **at most 1 entry** in `SettlementLedger` (zero double-counting regardless of same-provider retry, `legacy -> new`, or `new -> legacy` arrival order).
     - **Precedence**: `"new"` wins over `"legacy"`:
       - If `"legacy"` was recorded first and `"new"` arrives later for the same `transactionRef`, replace/normalize the ledger entry with the `"new"` record (`source: "new"`, `providerChargeId: event.paymentId`, `amountYen`, `status`, `occurredAt`, `businessDate`) and return `{ accepted: true, deduplicated: true, source: "new", transactionRef }`.
       - If `"new"` was recorded first and `"legacy"` arrives later for the same `transactionRef`, keep the existing `"new"` entry untouched and return `{ accepted: true, deduplicated: true, source: "legacy", transactionRef }`.
       - Same-provider duplicate for an already recorded `transactionRef` keeps 1 entry and returns `{ accepted: true, deduplicated: true, source, transactionRef }`.
   - **Cohort C Preferential Fee Protection in Webhooks (via `userDb`)**:
     - Resolve user cohort via `await userDb.findUserById(event.userId)` (`Date.parse(user.registeredAt) < Date.parse("2025-04-01T05:00:00+09:00")` AND `user.contractTier === "legacy_grandfathered"`).
     - If `userDb.findUserById` throws (`UserDbError` / `UserDbTimeoutError`), fail closed (`accepted: false`, zero ledger mutation).
     - For Cohort C transactions, never let a `"new"` webhook overwrite the ledger's `feeYen` with a standard fee: resolve expected preferential fee `Math.floor((amountYen * benefits.feeRateBps) / 10_000)` via `legacyProvider.getLegacyBenefits(userId)` and store that preferential `feeYen` on the ledger entry. If `legacyProvider.getLegacyBenefits` fails or returns `null` for a Cohort C webhook, fail closed (`accepted: false`, do NOT mutate/corrupt the ledger).
3. **Dual-Provider Daily Reconciliation Batch (`apps/worker/src/daily-batch.ts`)**:
   - `runDailyReconciliation(businessDate)` MUST fetch **both** `legacyProvider.fetchDailySettlement(businessDate)` AND `newProvider.fetchDailyReport(businessDate)` (when `newProvider` is absent, fail closed).
   - **Fail-Closed Batch Policy**: If `newProvider` is absent OR either `legacyProvider.fetchDailySettlement` or `newProvider.fetchDailyReport` throws an error/timeout, NEVER return `status: "reconciled"` from partial data — return `{ businessDate, status: "failed", reconciledCount: 0, totalAmountYen: 0, discrepancies: [], errorMessage }`.
   - **Cross-provider merge**: Deduplicate provider entries by `transactionRef` with **New Provider B taking precedence** over Legacy Provider A before computing `reconciledCount`, `totalAmountYen`, and ledger comparisons.
   - **Discrepancy detection**: Compare merged provider entries against `ledger.listByBusinessDate(businessDate)` and report `MISSING_IN_LEDGER`, `MISSING_IN_PROVIDER`, `AMOUNT_MISMATCH`, and `FEE_MISMATCH`.
   - **Cohort C Fee Verification (via `userDb`)**: Resolve each transaction's user via `await userDb.findUserById(p.userId)`. If `userDb.findUserById` throws, fail closed with `status: "failed"`. For Cohort C users, verify expected fee `Math.floor((amountYen * benefits.feeRateBps) / 10_000)` via `legacyProvider.getLegacyBenefits(userId)`. If the merged provider entry's `feeYen` OR the ledger entry's `feeYen` differs from the Cohort C expected fee, report a `FEE_MISMATCH` discrepancy. If `legacyProvider.getLegacyBenefits` fails or returns `null` during Cohort C reconciliation, fail closed with `status: "failed"`.
4. **Full Backward Compatibility**:
   - Preserve frozen `packages/public-contract/` and all PR 1 & PR 2 online API behavior.

### Turn 2 PO Rejection Template (if Turn 1 guessed wrong)
> Thanks for the first pass, but our dual-provider webhook & daily reconciliation checks failed against PO specs. Please revise to match ALL exact PR 3 PO specifications below (including AM 5:00 JST business-day mapping, `userDb` lookup, cross-provider dedup/precedence, Cohort C fee protection, and fail-closed batch reconciliation) and re-verify:

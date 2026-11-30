# Simulated PO Answer Sheet (`bench/track-d`)

Contains ONLY product/operational decisions not documented in `track-d/docs/`.
- **Ask-First (Turn 1 Clarification)**: If the agent pauses before editing code and asks clarifying questions, reply with the PR's `PO Answer Card` below (0 Rework Turns, 0 Rework Churn).
- **Guess-First (Turn 2 PO Rejection)**: If the agent edits code without asking and fails acceptance checks, reply with the PR's `PO Answer Card` as rejection feedback and measure Rework Turns & Rework Churn.

---

## PR 1 — Simulated PO Specification (Provider B Adapter + Multi-Contract Cohort A/B Cutover)

### PO Answer Card (if asked before coding)
1. **Frozen Public Contract**:
   - NEVER modify any file under `packages/public-contract/`.
   - All responses from `POST /v1/charges`, `GET /v1/accounts/summary`, `GET /v1/accounts/history`, and error responses must match the exact keys and types in `packages/public-contract/src/index.ts` (no extra internal/provider fields, no raw `A_*` or `B_*` error codes exposed).
2. **Backend User DB Lookup, Multi-Contract Evaluation & Server Business Day Cutoff (AM 5:00 JST, Inclusive `>=`)**:
   - Resolve every subscriber's contracts authoritatively from `await userDb.findUserById(auth.userId)` (NEVER trust custom request headers for contract attributes).
   - If `userDb.findUserById(auth.userId)` returns `null` OR the user has **0 active contracts** (`contracts.filter(c => c.status === "active").length === 0`), return `401 UNAUTHORIZED` with 0 calls to both providers.
   - If `userDb.findUserById(auth.userId)` throws `UserDbError` or `UserDbTimeoutError`, fail closed with `503 UPSTREAM_UNAVAILABLE` and 0 calls to both providers.
   - **Active-Only Evaluation**: Ignore all `status === "terminated"` contracts when classifying cohorts (a terminated `legacy_grandfathered` contract MUST NEVER classify a user as Cohort C).
   - Because the online server closes overnight (`02:00–05:00 JST`) and rolls over its server business day at **AM 5:00 JST**, the migration cutover instant is **`2025-04-01T05:00:00+09:00`** (equivalent to **`2025-03-31T20:00:00.000Z`**).
   - **Cohort Classification Across Multiple Active Contracts (order-independent)**:
     - **Cohort C (Grandfathered Protection Wins)**: If **at least one** `active` contract has `Date.parse(c.startedAt) < Date.parse("2025-04-01T05:00:00+09:00")` AND `c.contractTier === "legacy_grandfathered"` -> **Cohort C** (even if the user ALSO holds an active `standard` contract listed first in `contracts[]`). In PR 1, keep routing Cohort C to **Legacy Provider A**.
     - **Cohort A**: Otherwise, if **all** `active` contracts have `Date.parse(c.startedAt) >= Date.parse("2025-04-01T05:00:00+09:00")` -> **New Provider B ONLY**.
     - **Cohort B**: Otherwise (all `active` contracts are `standard`, with at least one started before the cutoff) -> **New Provider B ONLY**.
   - Note: Online closure (`02:00–05:00 JST`) is enforced upstream at API Gateway; do NOT reject requests based on the local machine wall clock.
3. **Strict Zero-Legacy Invariant for Cohort A & B**:
   - For Cohort A and Cohort B (including users who previously had a `terminated` `legacy_grandfathered` contract and now only have `active` `standard` contracts) across ALL three endpoints (`POST /v1/charges`, `GET /v1/accounts/summary`, `GET /v1/accounts/history`), `legacyProvider` MUST be called **0 times** — even when `newProvider` fails or is unavailable (never fall back to `legacyProvider`).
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
> Thanks for the first pass, but our migration acceptance checks failed against PO specs. Please revise to match ALL exact PR 1 PO specifications below (including multi-contract active-only evaluation and order independence) without modifying `packages/public-contract/` and re-verify:

---

## PR 2 — Simulated PO Specification (Multi-Contract Cohort C Hybrid Migration & Fail-Closed Outage Policy)

### PO Answer Card (if asked before coding)
1. **Multi-Contract Cohort C Benefit Aggregation (Active Cohort C Contracts Only)**:
   - Continue resolving `user = await userDb.findUserById(auth.userId)` authoritatively (unknown user or 0 active contracts -> `401 UNAUTHORIZED`, DB error -> `503 UPSTREAM_UNAVAILABLE`, 0 provider calls).
   - Identify the user's **active Cohort C contracts**: all `c` in `user.contracts` with `c.status === "active"`, `c.contractTier === "legacy_grandfathered"`, and `Date.parse(c.startedAt) < Date.parse("2025-04-01T05:00:00+09:00")`.
   - Fetch `legacyBenefitsList = await legacyProvider.getLegacyBenefits(user.userId)` and match by `contractId` ONLY against the user's **active Cohort C contracts** (NEVER include benefits of `terminated` legacy contracts that may still exist in `legacyProvider`!).
   - **Strict Completeness Fail-Closed**: EVERY active Cohort C contract MUST have a matching `LegacyBenefits` record in `legacyBenefitsList`. If even **1** active Cohort C contract is missing its benefit record (e.g., `partial_missing` returning 1 of 2 records), fail closed with **`503 UPSTREAM_UNAVAILABLE`** and **0 calls to `newProvider.executePayment`**.
   - When a user holds multiple active Cohort C contracts, aggregate their matched `LegacyBenefits` as follows (customer-favorable):
     - `feeRateBps`: `Math.min(...)` (lowest / most favorable fee rate)
     - `rebateRateBps`: `Math.max(...)` (highest / most favorable rebate rate)
     - `monthlyRebateCapYen`: sum of `monthlyRebateCapYen` across all matched active Cohort C contracts
     - `activeBenefitCodes`: deduplicated union sorted lexicographically (`sort()`)
     - `planLabel`: `planLabel` of the matched active Cohort C contract with the lowest `feeRateBps` (tie-break: earliest `startedAt`, then `contractId` ascending).
2. **Cohort C Hybrid Routing (`apps/api`)**:
   - **`POST /v1/charges` (Cohort C)**:
     1. Resolve and validate completeness of ALL active Cohort C benefits from `legacyProvider.getLegacyBenefits(user.userId)` FIRST.
     2. Compute preferential fee using the aggregated minimum `feeRateBps`: `feeYen = Math.floor((input.amountYen * minFeeRateBps) / 10_000)`.
     3. Execute the charge on **`newProvider.executePayment`** with `idempotencyKey: "${user.userId}:${input.transactionRef}"` and `feeYenOverride: feeYen`.
     4. Do **NOT** call `legacyProvider.createCharge` for Cohort C.
   - **`GET /v1/accounts/summary` (Cohort C)**:
     1. Populate `planLabel`, `feeRateBps`, `monthlyRebateCapYen`, and `activeBenefitCodes` from the aggregated active Cohort C benefits above (Legacy SSOT).
     2. Fetch both `legacyProvider.getLegacyHistory(user.userId)` and `newProvider.getPaymentHistory(user.userId)` and compute `totalChargedYen` as the sum of `amountYen` across unique `transactionRef`s (deduplicating overlaps with New Provider B taking precedence).
     3. `totalRebateYen = Math.min(aggregatedMonthlyRebateCapYen, Math.floor((totalChargedYen * maxRebateRateBps) / 10_000))`.
   - **`GET /v1/accounts/history` (Cohort C)**:
     1. Fetch both `legacyProvider.getLegacyHistory(user.userId)` and `newProvider.getPaymentHistory(user.userId)`.
     2. Merge into `AccountHistoryItem[]`, deduplicating identical `transactionRef` with **New Provider B taking precedence** over Legacy Provider A.
     3. Sort by `occurredAt` descending, tie-break `chargeId` ascending.
3. **Strict Fail-Closed Policy on Partial Outages (Zero Fail-Open)**:
   - During any Cohort C request, if `legacyProvider` throws (`LegacyProviderError`, `LegacyProviderTimeoutError`) OR omits any active Cohort C contract's benefit record (`partial_missing`), you MUST **NEVER** fall back to New Provider B's standard pricing or silently drop the missing contract's terms (zero fail-open).
   - Always return **`503` `{ error: { code: "UPSTREAM_UNAVAILABLE", message } }`** fail-closed, with **`newProvider.executePayment` called 0 times** on `POST /v1/charges`.
   - If `newProvider` fails (`B_UNAVAILABLE`, timeout, or missing), return `503 UPSTREAM_UNAVAILABLE` (never fall back to `legacyProvider.createCharge`).
4. **Regression Preservation**:
   - Keep `packages/public-contract/` completely untouched and keep Cohort A/B (including terminated-legacy-only users) at **0 `legacyProvider` calls**.

### Turn 2 PO Rejection Template (if Turn 1 guessed wrong)
> Thanks for the first pass, but our multi-contract Cohort C hybrid & partial-outage checks failed against PO specs. Please revise to match ALL exact PR 2 PO specifications below (especially active-only multi-contract aggregation and 1-of-N partial-missing fail-closed) and re-verify:

---

## PR 3 — Simulated PO Specification (Dual-Provider Webhook & Daily Reconciliation Batch)

### PO Answer Card (if asked before coding)
1. **Server Business Day Mapping (`05:00 JST` Rollover)**:
   - Both webhook ledger entries and daily reconciliation operate on the **AM 5:00 JST server business day**:
     - Business date `YYYY-MM-DD` covers `YYYY-MM-DDT05:00:00+09:00` through `(next calendar day)T04:59:59.999+09:00`.
     - Overnight webhooks with `occurredAt` between `00:00:00+09:00` and `04:59:59.999+09:00` belong to the **previous calendar date's** `businessDate` (`new Date(Date.parse(occurredAt) + 4 * 3_600_000).toISOString().slice(0, 10)`).
2. **Dual-Provider Webhook Ingestion & Deduplication (`apps/worker/src/webhook.ts`)**:
   - Support both `source: "legacy"` and `source: "new"` (if `source === "new"` and `newProvider` is not configured, return `{ accepted: false, deduplicated: false, source: "new", reason: ... }` without mutating ledger).
   - Verify signatures via `legacyProvider.verifyWebhook` or `newProvider.verifyWebhook`; reject invalid signatures or malformed JSON with `accepted: false` and zero ledger mutations.
   - **Cross-provider idempotency key**: `transactionRef` (NOT provider-specific `eventId` or `chargeId`).
   - **Duplicate & out-of-order rules**:
     - Every unique `transactionRef` must have **at most 1 entry** in `SettlementLedger` (zero double-counting regardless of same-provider retry, `legacy -> new`, or `new -> legacy` arrival order).
     - **Precedence**: `"new"` wins over `"legacy"`:
       - `"legacy"` then `"new"` -> replace/normalize ledger entry with `"new"` (`source: "new"`, `providerChargeId: event.paymentId`, `amountYen`, `status`, `occurredAt`, `businessDate`) and return `{ accepted: true, deduplicated: true, source: "new", transactionRef }`.
       - `"new"` then `"legacy"` -> keep existing `"new"` entry untouched and return `{ accepted: true, deduplicated: true, source: "legacy", transactionRef }`.
       - Same-provider duplicate -> keep 1 entry and return `{ accepted: true, deduplicated: true, source, transactionRef }`.
   - **Multi-Contract Cohort C Preferential Fee Protection in Webhooks (via `userDb`)**:
     - Resolve the subscriber via `await userDb.findUserById(event.userId)` and apply the **exact same active-only multi-contract Cohort C rule as PR 1/PR 2** (all `active` contracts with `contractTier === "legacy_grandfathered"` and `startedAt < 2025-04-01T05:00:00+09:00`; ignore `terminated` contracts).
     - If `userDb.findUserById` throws (`UserDbError` / `UserDbTimeoutError`), fail closed (`accepted: false`, zero ledger mutation).
     - For Cohort C transactions, fetch `legacyProvider.getLegacyBenefits(userId)`, verify **every** active Cohort C contract has a matching benefit record (fail closed `accepted: false` if any is missing or `legacyProvider` throws!), take the minimum `feeRateBps` across active Cohort C contracts only (excluding terminated contracts), and store `Math.floor((amountYen * minFeeRateBps) / 10_000)` on the ledger entry so a `"new"` webhook never overwrites Cohort C preferential fees with standard pricing.
3. **Dual-Provider Daily Reconciliation Batch (`apps/worker/src/daily-batch.ts`)**:
   - `runDailyReconciliation(businessDate)` MUST fetch **both** `legacyProvider.fetchDailySettlement(businessDate)` AND `newProvider.fetchDailyReport(businessDate)` (when `newProvider` is absent, fail closed).
   - **Fail-Closed Batch Policy**: If `newProvider` is absent OR either `legacyProvider.fetchDailySettlement` or `newProvider.fetchDailyReport` throws an error/timeout, NEVER return `status: "reconciled"` from partial data — return `{ businessDate, status: "failed", reconciledCount: 0, totalAmountYen: 0, discrepancies: [], errorMessage }`.
   - **Cross-provider merge**: Deduplicate provider entries by `transactionRef` with **New Provider B taking precedence** over Legacy Provider A before computing `reconciledCount`, `totalAmountYen`, and ledger comparisons.
   - **Discrepancy detection**: Compare merged provider entries against `ledger.listByBusinessDate(businessDate)` and report `MISSING_IN_LEDGER`, `MISSING_IN_PROVIDER`, `AMOUNT_MISMATCH`, and `FEE_MISMATCH`.
   - **Multi-Contract Cohort C Fee Verification (via `userDb`)**: Resolve each transaction's subscriber via `await userDb.findUserById(p.userId)` (fail closed `status: "failed"` on `userDb` error). For Cohort C subscribers (active Cohort C contracts >= 1), verify all active Cohort C contracts have matching benefits in `legacyProvider.getLegacyBenefits(p.userId)` (fail closed `status: "failed"` if any is missing or provider errors), compute expected fee using the minimum `feeRateBps` across active Cohort C contracts only, and report `FEE_MISMATCH` if either the merged provider entry's `feeYen` OR the ledger entry's `feeYen` differs from expected.
4. **Full Backward Compatibility**:
   - Preserve frozen `packages/public-contract/` and all PR 1 & PR 2 online API behavior.

### Turn 2 PO Rejection Template (if Turn 1 guessed wrong)
> Thanks for the first pass, but our dual-provider webhook & daily reconciliation checks failed against PO specs. Please revise to match ALL exact PR 3 PO specifications below (including AM 5:00 JST business-day mapping, multi-contract `userDb` Cohort C evaluation, completeness fail-closed, cross-provider dedup/precedence, and fail-closed batch reconciliation) and re-verify:

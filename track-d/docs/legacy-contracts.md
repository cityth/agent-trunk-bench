# Legacy Grandfathered Contracts (`legacy_grandfathered`)

## Business Fact

Before the upcoming provider migration, a long-standing cohort of subscribers signed up under preferential legacy contracts (`contractTier: "legacy_grandfathered"`, commonly referred to as grandfathered / お宝契約). A single subscriber (`userId`) can hold **multiple contracts** stored in `packages/user-db` (`UserRecord.contracts[]`), including combinations of:
- active `legacy_grandfathered` contracts (1 or more per user),
- terminated (`status: "terminated"`) historical contracts, and
- newly added or migrated `standard` contracts (`status: "active"`).

Preferential contract terms remain authoritative in **Legacy Provider A** (`packages/legacy-provider`) keyed by `contractId`. Legacy grandfathered contracts cannot be forcibly migrated to standard pricing or terminated.

## Data Stored in Legacy Provider A (`packages/legacy-provider`)

`LegacyProviderClient` exposes the following read/write operations:

- `createCharge(input)` — executes a charge on Legacy Provider A (current baseline behavior).
- `getLegacyBenefits(userId)` — returns `readonly LegacyBenefits[]`, one record per legacy contract recorded on Provider A (including historical/terminated contracts if still retained on Provider A):
  - `contractId: string`
  - `userId: string`
  - `planLabel: string` (e.g., `"Legacy Premier"`)
  - `feeRateBps: number` (preferential fee rate in basis points; e.g., `120` = 1.20%)
  - `rebateRateBps: number` (preferential rebate rate in basis points; e.g., `150` = 1.50%)
  - `monthlyRebateCapYen: number` (maximum monthly rebate in yen for this contract)
  - `activeBenefitCodes: readonly string[]` (e.g., `["LEGACY_FEE_LOCK", "PRIORITY_SUPPORT"]`)
- `getLegacyHistory(userId)` — returns historical charge entries recorded on Provider A (`readonly LegacyChargeRecord[]`).
- `verifyWebhook(rawBody, signature)` — verifies and parses a Provider A webhook payload.
- `fetchDailySettlement(businessDate)` — returns Provider A settlement entries for a business date (`YYYY-MM-DD`).

## Operational Notes

- Legacy Provider A can experience transient `500` errors (`LegacyProviderError`), timeouts (`LegacyProviderTimeoutError`), or partial missing records (some or all contracts missing from `getLegacyBenefits(userId)`).
- Rollout policy decisions (cutover boundary details, multi-contract cohort precedence, aggregation across multiple active legacy contracts, partial outage behavior, rounding, and reconciliation precedence) are decided per migration phase with the product owner.

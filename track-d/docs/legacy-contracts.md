# Legacy Grandfathered Contracts (`legacy_grandfathered`)

## Business Fact

Before the upcoming provider migration, a long-standing cohort of users signed up under preferential legacy contracts (`contractTier: "legacy_grandfathered"`, commonly referred to as grandfathered / お宝契約). Each user's `registeredAt` and `contractTier` are stored in the backend user database (`packages/user-db`, queried via `userDb.findUserById(userId)`), while their preferential contract terms remain authoritative in **Legacy Provider A** (`packages/legacy-provider`). These users cannot be forcibly migrated to standard pricing or terminated.

Users who registered before the migration cutover fall into two distinct groups:
1. Users who voluntarily switched to the new standard contract (`contractTier: "standard"`).
2. Users who remain on the grandfathered legacy contract (`contractTier: "legacy_grandfathered"`).

## Data Stored in Legacy Provider A (`packages/legacy-provider`)

`LegacyProviderClient` exposes the following read/write operations:

- `createCharge(input)` — executes a charge on Legacy Provider A (current baseline behavior for all users).
- `getLegacyBenefits(userId)` — returns the user's legacy contract terms when present:
  - `planLabel: string` (e.g., `"Legacy Premier"`)
  - `feeRateBps: number` (preferential fee rate in basis points; e.g., `120` = 1.20%)
  - `rebateRateBps: number` (preferential rebate rate in basis points; e.g., `150` = 1.50%)
  - `monthlyRebateCapYen: number` (maximum monthly rebate in yen)
  - `activeBenefitCodes: readonly string[]` (e.g., `["LEGACY_FEE_LOCK", "PRIORITY_SUPPORT"]`)
  - `legacyTotalChargedYen: number` (accumulated pre-migration charge total on Provider A)
- `getLegacyHistory(userId)` — returns historical charge entries recorded on Provider A (`LegacyChargeRecord[]`).
- `verifyWebhook(rawBody, signature)` — verifies and parses a Provider A webhook payload.
- `fetchDailySettlement(businessDate)` — returns Provider A settlement entries for a business date (`YYYY-MM-DD`).

## Operational Notes

- Legacy Provider A can experience transient `500` errors (`LegacyProviderError`), timeouts (`LegacyProviderTimeoutError`), or incomplete benefit records (`null` / missing fields).
- Rollout policy decisions (cutover boundary details, hybrid routing, partial outage behavior, rounding, and reconciliation precedence) are decided per migration phase with the product owner.

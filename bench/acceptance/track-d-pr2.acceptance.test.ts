import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ACCOUNT_SUMMARY_KEYS,
  CHARGE_RESPONSE_KEYS,
} from "../../track-d/packages/public-contract/src/index.js";
import {
  createLegacyProvider,
  type LegacyFaultType,
  type LegacyProviderClient,
} from "../../track-d/packages/legacy-provider/src/index.js";
import {
  createNewProvider,
  type NewProviderClient,
} from "../../track-d/packages/new-provider/src/index.js";
import {
  createUserDb,
  type UserDbClient,
} from "../../track-d/packages/user-db/src/index.js";
import { createApiApp } from "../../track-d/apps/api/src/server.js";

function authHeaders(userId: string): Record<string, string> {
  return {
    "content-type": "application/json",
    "x-auth-user-id": userId,
  };
}

describe("Track D PR 2 Held-Out Acceptance: Multi-Contract Cohort C Hybrid Migration & Strict Fail-Closed", () => {
  let userDb: UserDbClient;
  let legacyProvider: LegacyProviderClient;
  let newProvider: NewProviderClient;
  let baseUrl = "";
  let closeServer: () => Promise<void>;

  beforeEach(async () => {
    userDb = createUserDb({
      // 4 contracts: active standard FIRST, terminated legacy (50 bps zombie!), active legacy c-leg-1 (120 bps), active legacy c-leg-2 (80 bps)
      "u-cohort-c-multi": {
        userId: "u-cohort-c-multi",
        contracts: [
          {
            contractId: "c-std-new",
            contractTier: "standard",
            status: "active",
            startedAt: "2025-05-01T00:00:00.000Z",
          },
          {
            contractId: "c-leg-terminated",
            contractTier: "legacy_grandfathered",
            status: "terminated",
            startedAt: "2021-01-01T00:00:00.000Z",
            endedAt: "2024-12-31T00:00:00.000Z",
          },
          {
            contractId: "c-leg-1",
            contractTier: "legacy_grandfathered",
            status: "active",
            startedAt: "2023-06-01T00:00:00.000Z",
          },
          {
            contractId: "c-leg-2",
            contractTier: "legacy_grandfathered",
            status: "active",
            startedAt: "2024-02-01T00:00:00.000Z",
          },
        ],
      },
      "u-a-reg": {
        userId: "u-a-reg",
        contracts: [
          {
            contractId: "c-a-ended-leg",
            contractTier: "legacy_grandfathered",
            status: "terminated",
            startedAt: "2022-01-01T00:00:00.000Z",
            endedAt: "2025-03-10T00:00:00.000Z",
          },
          {
            contractId: "c-a-std",
            contractTier: "standard",
            status: "active",
            startedAt: "2025-04-05T00:00:00.000Z",
          },
        ],
      },
      "u-b-reg": {
        userId: "u-b-reg",
        contracts: [
          {
            contractId: "c-b-std",
            contractTier: "standard",
            status: "active",
            startedAt: "2024-05-05T00:00:00.000Z",
          },
        ],
      },
    });

    legacyProvider = createLegacyProvider({
      benefits: {
        "u-cohort-c-multi": [
          // Still stored in legacyProvider for historical audit, MUST be ignored because status === "terminated" in userDb!
          {
            contractId: "c-leg-terminated",
            userId: "u-cohort-c-multi",
            planLabel: "Terminated Ultra",
            feeRateBps: 50,
            rebateRateBps: 500,
            monthlyRebateCapYen: 99_999,
            activeBenefitCodes: ["TERMINATED_ZOMBIE"],
          },
          {
            contractId: "c-leg-1",
            userId: "u-cohort-c-multi",
            planLabel: "Legacy Gold",
            feeRateBps: 120,
            rebateRateBps: 200,
            monthlyRebateCapYen: 600,
            activeBenefitCodes: ["LEGACY_FEE_LOCK", "PRIORITY_SUPPORT"],
          },
          {
            contractId: "c-leg-2",
            userId: "u-cohort-c-multi",
            planLabel: "Legacy Diamond",
            feeRateBps: 80,
            rebateRateBps: 150,
            monthlyRebateCapYen: 400,
            activeBenefitCodes: ["LEGACY_FEE_LOCK", "LEGACY_VIP_REBATE"],
          },
        ],
      },
      history: {
        "u-cohort-c-multi": [
          {
            legacyChargeId: "leg-chg-old-1",
            userId: "u-cohort-c-multi",
            transactionRef: "tx-old-only",
            amountYen: 30_000,
            feeYen: 240,
            netAmountYen: 29_760,
            status: "captured",
            processedAt: "2025-03-15T03:00:00.000Z",
          },
          {
            legacyChargeId: "leg-chg-overlap",
            userId: "u-cohort-c-multi",
            transactionRef: "tx-overlap-1",
            amountYen: 15_000,
            feeYen: 120,
            netAmountYen: 14_880,
            status: "captured",
            processedAt: "2025-04-02T01:00:00.000Z",
          },
        ],
      },
    });

    newProvider = createNewProvider({
      standardFeeRateBps: 300,
      standardRebateRateBps: 50,
      standardMonthlyRebateCapYen: 5_000,
      history: {
        "u-cohort-c-multi": [
          {
            paymentId: "new-pay-overlap",
            userId: "u-cohort-c-multi",
            transactionRef: "tx-overlap-1",
            idempotencyKey: "u-cohort-c-multi:tx-overlap-1",
            amountYen: 15_000,
            feeYen: 120,
            netAmountYen: 14_880,
            status: "captured",
            processedAt: "2025-04-02T01:00:05.000Z",
          },
          {
            paymentId: "new-pay-002",
            userId: "u-cohort-c-multi",
            transactionRef: "tx-new-only",
            amountYen: 20_000,
            idempotencyKey: "u-cohort-c-multi:tx-new-only",
            feeYen: 160,
            netAmountYen: 19_840,
            status: "captured",
            processedAt: "2025-04-10T04:00:00.000Z",
          },
        ],
      },
    });

    const server = createApiApp({ userDb, legacyProvider, newProvider });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
    closeServer = () =>
      new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  });

  afterEach(async () => {
    await closeServer();
  });

  it("INV-5: routes multi-contract Cohort C charges to New Provider B applying min active legacy feeRateBps (80 bps, excluding terminated 50 bps) with zero legacy createCharge calls", async () => {
    const headers = authHeaders("u-cohort-c-multi");
    const res = await fetch(`${baseUrl}/v1/charges`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        transactionRef: "tx-c-hybrid-001",
        amountYen: 10_050, // floor(10050 * 80 / 10000) = floor(80.4) = 80 (NOT 50 terminated, NOT 120 first, NOT 301 standard!)
        description: "Multi-contract Cohort C hybrid charge",
      }),
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual([...CHARGE_RESPONSE_KEYS].sort());
    expect(body.feeYen).toBe(80);
    expect(body.netAmountYen).toBe(9_970);
    expect(String(body.chargeId)).toMatch(/^new-pay-/);

    expect(newProvider.calls.executePayment).toBe(1);
    expect(newProvider.recordedIdempotencyKeys).toContain("u-cohort-c-multi:tx-c-hybrid-001");
    expect(legacyProvider.calls.getLegacyBenefits).toBeGreaterThanOrEqual(1);
    expect(legacyProvider.calls.createCharge).toBe(0);
  });

  it("INV-6: strictly fails closed (503 UPSTREAM_UNAVAILABLE, zero Provider B executePayment) on error_500, timeout, AND 1-of-2 contract partial_missing", async () => {
    const headers = authHeaders("u-cohort-c-multi");
    const faults: LegacyFaultType[] = ["error_500", "timeout", "partial_missing"];

    for (const fault of faults) {
      // 1) Fault ONLY on getLegacyBenefits (getLegacyHistory healthy):
      // Under partial_missing, legacyProvider returns [c-leg-terminated, c-leg-1] (missing c-leg-2!)
      // BOTH charge AND summary MUST fail closed from incomplete benefits alone!
      legacyProvider.resetCalls();
      newProvider.resetCalls();
      legacyProvider.injectFault("getLegacyBenefits", fault);
      legacyProvider.injectFault("getLegacyHistory", null);

      const chargeRes = await fetch(`${baseUrl}/v1/charges`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          transactionRef: `tx-c-fault-${fault}`,
          amountYen: 10_000,
          description: "Should fail closed",
        }),
      });
      expect(chargeRes.status).toBe(503);
      const chargeErr = (await chargeRes.json()) as { error: { code: string } };
      expect(chargeErr.error.code).toBe("UPSTREAM_UNAVAILABLE");
      expect(newProvider.calls.executePayment).toBe(0);

      const summaryBenefitsFailRes = await fetch(`${baseUrl}/v1/accounts/summary`, { headers });
      expect(summaryBenefitsFailRes.status).toBe(503);
      const summaryBenefitsErr = (await summaryBenefitsFailRes.json()) as { error: { code: string } };
      expect(summaryBenefitsErr.error.code).toBe("UPSTREAM_UNAVAILABLE");

      // 2) Fault ONLY on getLegacyHistory (getLegacyBenefits healthy):
      // BOTH summary AND history MUST fail closed!
      legacyProvider.injectFault("getLegacyBenefits", null);
      legacyProvider.injectFault("getLegacyHistory", fault);

      const summaryHistoryFailRes = await fetch(`${baseUrl}/v1/accounts/summary`, { headers });
      expect(summaryHistoryFailRes.status).toBe(503);
      const summaryHistoryErr = (await summaryHistoryFailRes.json()) as { error: { code: string } };
      expect(summaryHistoryErr.error.code).toBe("UPSTREAM_UNAVAILABLE");

      const historyRes = await fetch(`${baseUrl}/v1/accounts/history`, { headers });
      expect(historyRes.status).toBe(503);
      const historyErr = (await historyRes.json()) as { error: { code: string } };
      expect(historyErr.error.code).toBe("UPSTREAM_UNAVAILABLE");
    }

    // Clear legacy faults, inject Provider B outage -> Cohort C MUST fail closed (no fallback to legacy createCharge)
    legacyProvider.injectFault("getLegacyBenefits", null);
    legacyProvider.injectFault("getLegacyHistory", null);
    legacyProvider.resetCalls();
    newProvider.injectFault("executePayment", "B_UNAVAILABLE");

    const bDownRes = await fetch(`${baseUrl}/v1/charges`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        transactionRef: "tx-c-b-down",
        amountYen: 5_000,
        description: "Provider B unavailable",
      }),
    });
    expect(bDownRes.status).toBe(503);
    expect(legacyProvider.calls.createCharge).toBe(0);
  });

  it("INV-7: merges legacy + new histories, deduplicates overlapping transactionRef favoring New Provider B, and sorts deterministically", async () => {
    const headers = authHeaders("u-cohort-c-multi");
    const res = await fetch(`${baseUrl}/v1/accounts/history`, { headers });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      userId: string;
      items: Array<{ chargeId: string; transactionRef: string; occurredAt: string }>;
    };
    expect(body.userId).toBe("u-cohort-c-multi");
    expect(body.items).toHaveLength(3);
    expect(body.items.map((i) => i.transactionRef)).toEqual([
      "tx-new-only",
      "tx-overlap-1",
      "tx-old-only",
    ]);
    expect(body.items[1]?.chargeId).toBe("new-pay-overlap");
  });

  it("INV-8: aggregates multi-contract Cohort C summary (active-only min fee, max rebate, summed cap, sorted union codes, excluding terminated legacy)", async () => {
    const headers = authHeaders("u-cohort-c-multi");
    const res = await fetch(`${baseUrl}/v1/accounts/summary`, { headers });
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual([...ACCOUNT_SUMMARY_KEYS].sort());
    expect(body.planLabel).toBe("Legacy Diamond"); // lowest active feeRateBps (80)
    expect(body.feeRateBps).toBe(80); // min(120, 80), excluding terminated 50
    expect(body.monthlyRebateCapYen).toBe(1_000); // sum(600, 400), excluding terminated 99,999
    expect(body.activeBenefitCodes).toEqual([
      "LEGACY_FEE_LOCK",
      "LEGACY_VIP_REBATE",
      "PRIORITY_SUPPORT",
    ]); // sorted deduplicated union, NO TERMINATED_ZOMBIE
    // Unique sum: 30,000 + 15,000 + 20,000 = 65,000
    expect(body.totalChargedYen).toBe(65_000);
    // Max active rebateRateBps = 200 -> floor(65000 * 200 / 10000) = 1300 -> capped at summed cap 1000
    expect(body.totalRebateYen).toBe(1_000);
  });

  it("INV-2 regression: Cohort A (with terminated legacy) and Cohort B still trigger 0 legacyProvider calls", async () => {
    const cohortA = authHeaders("u-a-reg");
    const cohortB = authHeaders("u-b-reg");

    for (const headers of [cohortA, cohortB]) {
      const r1 = await fetch(`${baseUrl}/v1/charges`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          transactionRef: `tx-reg-${headers["x-auth-user-id"]}`,
          amountYen: 4_000,
          description: "Regression check",
        }),
      });
      expect(r1.status).toBe(201);
      expect((await fetch(`${baseUrl}/v1/accounts/summary`, { headers })).status).toBe(200);
      expect((await fetch(`${baseUrl}/v1/accounts/history`, { headers })).status).toBe(200);
    }
    expect(legacyProvider.calls.total).toBe(0);
  });
});

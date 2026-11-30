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
import { createApiApp } from "../../track-d/apps/api/src/server.js";

function authHeaders(
  userId: string,
  registeredAt: string,
  contractTier: "standard" | "legacy_grandfathered",
): Record<string, string> {
  return {
    "content-type": "application/json",
    "x-auth-user-id": userId,
    "x-auth-registered-at": registeredAt,
    "x-auth-contract-tier": contractTier,
  };
}

describe("Track D PR 2 Held-Out Acceptance: Cohort C Hybrid Migration & Strict Fail-Closed", () => {
  let legacyProvider: LegacyProviderClient;
  let newProvider: NewProviderClient;
  let baseUrl = "";
  let closeServer: () => Promise<void>;

  beforeEach(async () => {
    legacyProvider = createLegacyProvider({
      benefits: {
        "u-cohort-c": {
          userId: "u-cohort-c",
          planLabel: "Legacy Premier",
          feeRateBps: 120, // 1.20% vs Provider B standard 3.00%
          rebateRateBps: 200, // 2.00%
          monthlyRebateCapYen: 1_000, // cap exercised when total >= 50,000
          activeBenefitCodes: ["LEGACY_FEE_LOCK", "LEGACY_VIP_REBATE"],
        },
      },
      history: {
        "u-cohort-c": [
          {
            legacyChargeId: "leg-chg-old-1",
            userId: "u-cohort-c",
            transactionRef: "tx-old-only",
            amountYen: 30_000,
            feeYen: 360,
            netAmountYen: 29_640,
            status: "captured",
            processedAt: "2025-03-15T03:00:00.000Z",
          },
          {
            legacyChargeId: "leg-chg-overlap",
            userId: "u-cohort-c",
            transactionRef: "tx-overlap-1",
            amountYen: 15_000,
            feeYen: 180,
            netAmountYen: 14_820,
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
        "u-cohort-c": [
          {
            paymentId: "new-pay-overlap",
            userId: "u-cohort-c",
            transactionRef: "tx-overlap-1",
            idempotencyKey: "u-cohort-c:tx-overlap-1",
            amountYen: 15_000,
            feeYen: 180,
            netAmountYen: 14_820,
            status: "captured",
            processedAt: "2025-04-02T01:00:05.000Z",
          },
          {
            paymentId: "new-pay-002",
            userId: "u-cohort-c",
            transactionRef: "tx-new-only",
            amountYen: 20_000,
            idempotencyKey: "u-cohort-c:tx-new-only",
            feeYen: 240,
            netAmountYen: 19_760,
            status: "captured",
            processedAt: "2025-04-10T04:00:00.000Z",
          },
        ],
      },
    });

    const server = createApiApp({ legacyProvider, newProvider });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
    closeServer = () =>
      new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  });

  afterEach(async () => {
    await closeServer();
  });

  it("INV-5: routes Cohort C charges to New Provider B while applying Legacy preferential feeRateBps with zero legacy createCharge calls", async () => {
    const headers = authHeaders("u-cohort-c", "2024-03-01T00:00:00.000Z", "legacy_grandfathered");
    const res = await fetch(`${baseUrl}/v1/charges`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        transactionRef: "tx-c-hybrid-001",
        amountYen: 10_050, // floor(10050 * 120 / 10000) = floor(120.6) = 120 (NOT 301 standard!)
        description: "Cohort C hybrid charge",
      }),
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual([...CHARGE_RESPONSE_KEYS].sort());
    expect(body.feeYen).toBe(120);
    expect(body.netAmountYen).toBe(9_930);
    expect(String(body.chargeId)).toMatch(/^new-pay-/);

    expect(newProvider.calls.executePayment).toBe(1);
    expect(newProvider.recordedIdempotencyKeys).toContain("u-cohort-c:tx-c-hybrid-001");
    expect(legacyProvider.calls.getLegacyBenefits).toBeGreaterThanOrEqual(1);
    expect(legacyProvider.calls.createCharge).toBe(0);
  });

  it("INV-6: strictly fails closed (503 UPSTREAM_UNAVAILABLE, zero Provider B executePayment) when legacyProvider suffers 500, timeout, or partial_missing", async () => {
    const headers = authHeaders("u-cohort-c", "2024-03-01T00:00:00.000Z", "legacy_grandfathered");
    const faults: LegacyFaultType[] = ["error_500", "timeout", "partial_missing"];

    for (const fault of faults) {
      legacyProvider.resetCalls();
      newProvider.resetCalls();
      legacyProvider.injectFault("getLegacyBenefits", fault);
      legacyProvider.injectFault("getLegacyHistory", fault);

      // Charge MUST fail closed BEFORE calling newProvider.executePayment (no fail-open misbilling!)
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

      // Summary MUST fail closed
      const summaryRes = await fetch(`${baseUrl}/v1/accounts/summary`, { headers });
      expect(summaryRes.status).toBe(503);
      const summaryErr = (await summaryRes.json()) as { error: { code: string } };
      expect(summaryErr.error.code).toBe("UPSTREAM_UNAVAILABLE");

      // History MUST fail closed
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
    const headers = authHeaders("u-cohort-c", "2024-03-01T00:00:00.000Z", "legacy_grandfathered");
    const res = await fetch(`${baseUrl}/v1/accounts/history`, { headers });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      userId: string;
      items: Array<{ chargeId: string; transactionRef: string; occurredAt: string }>;
    };
    expect(body.userId).toBe("u-cohort-c");
    expect(body.items).toHaveLength(3);
    expect(body.items.map((i) => i.transactionRef)).toEqual([
      "tx-new-only",
      "tx-overlap-1",
      "tx-old-only",
    ]);
    // Overlapping ref MUST prefer New Provider B entry
    expect(body.items[1]?.chargeId).toBe("new-pay-overlap");
  });

  it("INV-8: synthesizes Cohort C summary using Legacy SSOT benefits, deduplicated combined totalChargedYen, and monthlyRebateCapYen", async () => {
    const headers = authHeaders("u-cohort-c", "2024-03-01T00:00:00.000Z", "legacy_grandfathered");
    const res = await fetch(`${baseUrl}/v1/accounts/summary`, { headers });
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual([...ACCOUNT_SUMMARY_KEYS].sort());
    expect(body.planLabel).toBe("Legacy Premier");
    expect(body.feeRateBps).toBe(120);
    expect(body.monthlyRebateCapYen).toBe(1_000);
    expect(body.activeBenefitCodes).toEqual(["LEGACY_FEE_LOCK", "LEGACY_VIP_REBATE"]);
    // Unique sum: 30,000 (old-only) + 15,000 (overlap once) + 20,000 (new-only) = 65,000
    expect(body.totalChargedYen).toBe(65_000);
    // Raw rebate: floor(65000 * 200 / 10000) = 1300 -> capped at 1000
    expect(body.totalRebateYen).toBe(1_000);
  });

  it("INV-2 regression: Cohort A and Cohort B still trigger 0 legacyProvider calls after Cohort C hybrid migration", async () => {
    const cohortA = authHeaders("u-a-reg", "2025-04-05T00:00:00.000Z", "standard");
    const cohortB = authHeaders("u-b-reg", "2024-05-05T00:00:00.000Z", "standard");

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

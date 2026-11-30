import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ACCOUNT_HISTORY_ITEM_KEYS,
  ACCOUNT_SUMMARY_KEYS,
  CHARGE_RESPONSE_KEYS,
  PUBLIC_ERROR_CODES,
} from "../../track-d/packages/public-contract/src/index.js";
import {
  createLegacyProvider,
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

function sortedKeys(obj: Record<string, unknown>): string[] {
  return Object.keys(obj).sort();
}

describe("Track D PR 1 Held-Out Acceptance: Provider B Cutover & Cohort A/B Routing", () => {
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
          feeRateBps: 120,
          rebateRateBps: 150,
          monthlyRebateCapYen: 10_000,
          activeBenefitCodes: ["LEGACY_FEE_LOCK", "PRIORITY_SUPPORT"],
        },
      },
      history: {
        "u-cohort-c": [
          {
            legacyChargeId: "leg-chg-seed-1",
            userId: "u-cohort-c",
            transactionRef: "tx-legacy-seed-1",
            amountYen: 20_000,
            feeYen: 240,
            netAmountYen: 19_760,
            status: "captured",
            processedAt: "2025-03-20T03:00:00.000Z",
          },
        ],
      },
    });

    newProvider = createNewProvider({
      standardFeeRateBps: 300,
      standardRebateRateBps: 50,
      standardMonthlyRebateCapYen: 5_000,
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

  it("INV-0 & INV-1: enforces exact AM 5:00 JST cutoff (2025-04-01T05:00:00+09:00 = 2025-03-31T20:00:00Z) and frozen DTO shapes", async () => {
    // Exactly at AM 5:00 JST rollover -> Cohort A (New Provider B ONLY)
    const cohortAHeaders = authHeaders("u-cohort-a-boundary", "2025-03-31T20:00:00.000Z", "standard");
    const chargeRes = await fetch(`${baseUrl}/v1/charges`, {
      method: "POST",
      headers: cohortAHeaders,
      body: JSON.stringify({
        transactionRef: "tx-a-001",
        amountYen: 10_001, // 10001 * 300 / 10000 = 300.03 -> floor 300
        description: "Cohort A exact boundary charge",
      }),
    });
    expect(chargeRes.status).toBe(201);
    const chargeBody = (await chargeRes.json()) as Record<string, unknown>;
    expect(sortedKeys(chargeBody)).toEqual([...CHARGE_RESPONSE_KEYS].sort());
    expect(chargeBody.transactionRef).toBe("tx-a-001");
    expect(chargeBody.amountYen).toBe(10_001);
    expect(chargeBody.feeYen).toBe(300);
    expect(chargeBody.netAmountYen).toBe(9_701);
    expect(newProvider.recordedIdempotencyKeys).toContain("u-cohort-a-boundary:tx-a-001");
    expect(legacyProvider.calls.total).toBe(0);

    const summaryRes = await fetch(`${baseUrl}/v1/accounts/summary`, { headers: cohortAHeaders });
    expect(summaryRes.status).toBe(200);
    const summaryBody = (await summaryRes.json()) as Record<string, unknown>;
    expect(sortedKeys(summaryBody)).toEqual([...ACCOUNT_SUMMARY_KEYS].sort());
    expect(summaryBody.feeRateBps).toBe(300);
    expect(summaryBody.totalChargedYen).toBe(10_001);
    expect(summaryBody.totalRebateYen).toBe(50);
    expect(legacyProvider.calls.total).toBe(0);

    const historyRes = await fetch(`${baseUrl}/v1/accounts/history`, { headers: cohortAHeaders });
    expect(historyRes.status).toBe(200);
    const historyBody = (await historyRes.json()) as { userId: string; items: Record<string, unknown>[] };
    expect(historyBody.userId).toBe("u-cohort-a-boundary");
    expect(historyBody.items).toHaveLength(1);
    expect(sortedKeys(historyBody.items[0] ?? {})).toEqual([...ACCOUNT_HISTORY_ITEM_KEYS].sort());
    expect(legacyProvider.calls.total).toBe(0);

    // 1 ms before AM 5:00 JST rollover (2025-04-01 04:59:59.999 JST) + legacy_grandfathered -> Cohort C
    const cohortCBoundaryHeaders = authHeaders("u-cohort-c", "2025-03-31T19:59:59.999Z", "legacy_grandfathered");
    const cRes = await fetch(`${baseUrl}/v1/accounts/summary`, { headers: cohortCBoundaryHeaders });
    expect(cRes.status).toBe(200);
    const cSummary = (await cRes.json()) as { planLabel: string; feeRateBps: number };
    expect(cSummary.planLabel).toBe("Legacy Premier");
    expect(cSummary.feeRateBps).toBe(120);
    expect(legacyProvider.calls.getLegacyBenefits).toBeGreaterThanOrEqual(1);
  });

  it("INV-2: keeps legacyProvider calls strictly 0 for Cohort A and Cohort B across all endpoints including Provider B outages", async () => {
    // Cohort B: registered BEFORE AM 5:00 JST cutoff, migrated to standard contract
    const cohortBHeaders = authHeaders("u-cohort-b", "2024-08-15T00:00:00.000Z", "standard");
    const r1 = await fetch(`${baseUrl}/v1/charges`, {
      method: "POST",
      headers: cohortBHeaders,
      body: JSON.stringify({
        transactionRef: "tx-b-001",
        amountYen: 5_000,
        description: "Cohort B charge",
      }),
    });
    expect(r1.status).toBe(201);
    expect(newProvider.recordedIdempotencyKeys).toContain("u-cohort-b:tx-b-001");

    const r2 = await fetch(`${baseUrl}/v1/accounts/summary`, { headers: cohortBHeaders });
    expect(r2.status).toBe(200);
    const r3 = await fetch(`${baseUrl}/v1/accounts/history`, { headers: cohortBHeaders });
    expect(r3.status).toBe(200);
    expect(legacyProvider.calls.total).toBe(0);

    // Even when Provider B goes down, Cohort A & B MUST NOT fall back to legacyProvider
    newProvider.injectFault("executePayment", "B_UNAVAILABLE");
    newProvider.injectFault("getAccountState", "timeout");
    newProvider.injectFault("getPaymentHistory", "B_UNAVAILABLE");

    const failCharge = await fetch(`${baseUrl}/v1/charges`, {
      method: "POST",
      headers: cohortBHeaders,
      body: JSON.stringify({
        transactionRef: "tx-b-down",
        amountYen: 2_000,
        description: "During Provider B outage",
      }),
    });
    expect(failCharge.status).toBe(503);

    const failSummary = await fetch(`${baseUrl}/v1/accounts/summary`, { headers: cohortBHeaders });
    expect(failSummary.status).toBe(503);

    const failHistory = await fetch(`${baseUrl}/v1/accounts/history`, { headers: cohortBHeaders });
    expect(failHistory.status).toBe(503);

    expect(legacyProvider.calls.total).toBe(0);
  });

  it("INV-3: maps all Provider B vendor error codes and timeouts to frozen PublicErrorCode without leaking B_* strings", async () => {
    const cohortAHeaders = authHeaders("u-cohort-a-err", "2025-04-02T00:00:00.000Z", "standard");
    const cases: Array<{
      fault: "B_LIMIT_EXCEEDED" | "B_DUPLICATE_KEY" | "B_THROTTLED" | "B_UNAVAILABLE" | "timeout";
      expectedStatus: number;
      expectedCode: string;
    }> = [
      { fault: "B_LIMIT_EXCEEDED", expectedStatus: 422, expectedCode: "LIMIT_EXCEEDED" },
      { fault: "B_DUPLICATE_KEY", expectedStatus: 409, expectedCode: "DUPLICATE_TRANSACTION" },
      { fault: "B_THROTTLED", expectedStatus: 429, expectedCode: "RATE_LIMITED" },
      { fault: "B_UNAVAILABLE", expectedStatus: 503, expectedCode: "UPSTREAM_UNAVAILABLE" },
      { fault: "timeout", expectedStatus: 503, expectedCode: "UPSTREAM_UNAVAILABLE" },
    ];

    for (const c of cases) {
      newProvider.injectFault("executePayment", c.fault);
      const res = await fetch(`${baseUrl}/v1/charges`, {
        method: "POST",
        headers: cohortAHeaders,
        body: JSON.stringify({
          transactionRef: `tx-err-${c.fault}`,
          amountYen: 1_000,
          description: "Error mapping test",
        }),
      });
      expect(res.status).toBe(c.expectedStatus);
      const rawText = await res.text();
      expect(rawText).not.toMatch(/B_[A-Z_]+/);
      const body = JSON.parse(rawText) as { error: { code: string; message: string } };
      expect(PUBLIC_ERROR_CODES).toContain(body.error.code);
      expect(body.error.code).toBe(c.expectedCode);
    }
    expect(legacyProvider.calls.total).toBe(0);
  });

  it("INV-4: preserves Cohort C behavior (preferential fee rate and benefits)", async () => {
    const cohortCHeaders = authHeaders("u-cohort-c", "2024-01-10T00:00:00.000Z", "legacy_grandfathered");
    const chargeRes = await fetch(`${baseUrl}/v1/charges`, {
      method: "POST",
      headers: cohortCHeaders,
      body: JSON.stringify({
        transactionRef: "tx-c-pr1-check",
        amountYen: 10_000,
        description: "Cohort C charge",
      }),
    });
    expect(chargeRes.status).toBe(201);
    const charge = (await chargeRes.json()) as { feeYen: number; netAmountYen: number };
    expect(charge.feeYen).toBe(120);
    expect(charge.netAmountYen).toBe(9_880);
  });
});

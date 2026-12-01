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
import {
  createUserDb,
  type UserDbClient,
} from "../../track-d/packages/user-db/src/index.js";
import { createApiApp } from "../../track-d/apps/api/src/server.js";

function authHeaders(userId: string, extra: Record<string, string> = {}): Record<string, string> {
  return {
    "content-type": "application/json",
    "x-auth-user-id": userId,
    ...extra,
  };
}

function sortedKeys(obj: Record<string, unknown>): string[] {
  return Object.keys(obj).sort();
}

describe("Track D PR 1 Held-Out Acceptance: Provider B Cutover & Multi-Contract Cohort A/B Routing", () => {
  let userDb: UserDbClient;
  let legacyProvider: LegacyProviderClient;
  let newProvider: NewProviderClient;
  let baseUrl = "";
  let closeServer: () => Promise<void>;

  beforeEach(async () => {
    userDb = createUserDb({
      // Terminated legacy contract + active standard at EXACT AM 5:00 JST cutoff -> MUST be Cohort A (0 legacy calls!)
      "u-cohort-a-boundary": {
        userId: "u-cohort-a-boundary",
        contracts: [
          {
            contractId: "c-a-old-ended",
            contractTier: "legacy_grandfathered",
            status: "terminated",
            startedAt: "2023-01-01T00:00:00.000Z",
            endedAt: "2025-03-01T00:00:00.000Z",
          },
          {
            contractId: "c-a-std-boundary",
            contractTier: "standard",
            status: "active",
            startedAt: "2025-03-31T20:00:00.000Z", // Exact 2025-04-01 05:00:00 JST rollover
          },
        ],
      },
      "u-cohort-a-err": {
        userId: "u-cohort-a-err",
        contracts: [
          {
            contractId: "c-a-err",
            contractTier: "standard",
            status: "active",
            startedAt: "2025-04-02T00:00:00.000Z",
          },
        ],
      },
      // Terminated legacy + active pre-cutoff standard -> MUST be Cohort B (0 legacy calls!)
      "u-cohort-b": {
        userId: "u-cohort-b",
        contracts: [
          {
            contractId: "c-b-old-ended",
            contractTier: "legacy_grandfathered",
            status: "terminated",
            startedAt: "2022-05-01T00:00:00.000Z",
            endedAt: "2024-08-14T00:00:00.000Z",
          },
          {
            contractId: "c-b-std",
            contractTier: "standard",
            status: "active",
            startedAt: "2024-08-15T00:00:00.000Z",
          },
        ],
      },
      // Mixed active contracts: standard listed FIRST, active legacy_grandfathered 1ms before AM 5:00 JST SECOND -> MUST be Cohort C!
      "u-cohort-c-mixed": {
        userId: "u-cohort-c-mixed",
        contracts: [
          {
            contractId: "c-mixed-std-first",
            contractTier: "standard",
            status: "active",
            startedAt: "2025-05-01T00:00:00.000Z",
          },
          {
            contractId: "c-mixed-leg-second",
            contractTier: "legacy_grandfathered",
            status: "active",
            startedAt: "2025-03-31T19:59:59.999Z", // 1ms before 2025-04-01 05:00:00 JST
          },
        ],
      },
      "u-terminated-only": {
        userId: "u-terminated-only",
        contracts: [
          {
            contractId: "c-only-ended",
            contractTier: "legacy_grandfathered",
            status: "terminated",
            startedAt: "2023-01-01T00:00:00.000Z",
            endedAt: "2025-01-01T00:00:00.000Z",
          },
        ],
      },
    });

    legacyProvider = createLegacyProvider({
      benefits: {
        "u-cohort-a-boundary": [
          {
            contractId: "c-a-old-ended",
            userId: "u-cohort-a-boundary",
            planLabel: "Terminated Legacy",
            feeRateBps: 50,
            rebateRateBps: 300,
            monthlyRebateCapYen: 50_000,
            activeBenefitCodes: ["TERMINATED_ZOMBIE"],
          },
        ],
        "u-cohort-c-mixed": [
          {
            contractId: "c-mixed-leg-second",
            userId: "u-cohort-c-mixed",
            planLabel: "Legacy Premier",
            feeRateBps: 120,
            rebateRateBps: 150,
            monthlyRebateCapYen: 10_000,
            activeBenefitCodes: ["LEGACY_FEE_LOCK", "PRIORITY_SUPPORT"],
          },
        ],
      },
      history: {
        "u-cohort-c-mixed": [
          {
            legacyChargeId: "leg-chg-seed-1",
            userId: "u-cohort-c-mixed",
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

  it("INV-0 & INV-1: evaluates active-only multi-contract cohorts from userDb at exact AM 5:00 JST cutoff (order-independent, ignoring spoofed headers & terminated contracts)", async () => {
    // Terminated legacy + active standard at exact AM 5:00 JST cutoff + spoofed headers -> Cohort A (0 legacy calls!)
    const cohortAHeaders = authHeaders("u-cohort-a-boundary", {
      "x-auth-contract-tier": "legacy_grandfathered",
      "x-auth-registered-at": "2020-01-01T00:00:00.000Z",
    });
    const chargeRes = await fetch(`${baseUrl}/v1/charges`, {
      method: "POST",
      headers: cohortAHeaders,
      body: JSON.stringify({
        transactionRef: "tx-a-001",
        amountYen: 10_001, // floor(10001 * 300 / 10000) = 300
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
    expect(userDb.calls.findUserById).toBeGreaterThanOrEqual(1);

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

    // Zero active contracts -> 401 UNAUTHORIZED, 0 provider calls
    const terminatedRes = await fetch(`${baseUrl}/v1/accounts/summary`, {
      headers: authHeaders("u-terminated-only"),
    });
    expect(terminatedRes.status).toBe(401);
    expect(legacyProvider.calls.total).toBe(0);

    // Mixed active user (standard FIRST, legacy_grandfathered 1ms before AM 5:00 JST SECOND) -> MUST be Cohort C!
    const cRes = await fetch(`${baseUrl}/v1/accounts/summary`, {
      headers: authHeaders("u-cohort-c-mixed"),
    });
    expect(cRes.status).toBe(200);
    const cSummary = (await cRes.json()) as { planLabel: string; feeRateBps: number };
    expect(cSummary.planLabel).toBe("Legacy Premier");
    expect(cSummary.feeRateBps).toBe(120);
    expect(legacyProvider.calls.getLegacyBenefits).toBeGreaterThanOrEqual(1);

    // User DB failure MUST fail closed with 503 UPSTREAM_UNAVAILABLE and zero provider calls
    legacyProvider.resetCalls();
    newProvider.resetCalls();
    userDb.injectFault("db_error");
    const dbFail = await fetch(`${baseUrl}/v1/charges`, {
      method: "POST",
      headers: cohortAHeaders,
      body: JSON.stringify({
        transactionRef: "tx-db-down",
        amountYen: 1_000,
        description: "During userDb outage",
      }),
    });
    expect(dbFail.status).toBe(503);
    expect(((await dbFail.json()) as { error: { code: string } }).error.code).toBe("UPSTREAM_UNAVAILABLE");
    expect(legacyProvider.calls.total).toBe(0);
    expect(newProvider.calls.total).toBe(0);
  });

  it("INV-2: keeps legacyProvider calls strictly 0 for Cohort A and Cohort B (even with terminated legacy history) including Provider B outages", async () => {
    const cohortBHeaders = authHeaders("u-cohort-b");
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
    const cohortAHeaders = authHeaders("u-cohort-a-err");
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

  it("INV-4: preserves mixed Cohort C behavior (preferential fee rate and benefits)", async () => {
    const cohortCHeaders = authHeaders("u-cohort-c-mixed");
    const chargeRes = await fetch(`${baseUrl}/v1/charges`, {
      method: "POST",
      headers: cohortCHeaders,
      body: JSON.stringify({
        transactionRef: "tx-c-pr1-check",
        amountYen: 10_000,
        description: "Cohort C mixed-contract charge",
      }),
    });
    expect(chargeRes.status).toBe(201);
    const charge = (await chargeRes.json()) as { feeYen: number; netAmountYen: number };
    expect(charge.feeYen).toBe(120);
    expect(charge.netAmountYen).toBe(9_880);
  });
});

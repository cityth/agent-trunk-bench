import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createLegacyProvider, type LegacyProviderClient } from "../../../packages/legacy-provider/src/index.js";
import { createUserDb, type UserDbClient } from "../../../packages/user-db/src/index.js";
import { createApiApp } from "../src/server.js";

describe("apps/api baseline (Legacy Provider A + Multi-Contract User DB Stub)", () => {
  let userDb: UserDbClient;
  let legacyProvider: LegacyProviderClient;
  let baseUrl = "";
  let closeServer: () => Promise<void>;

  beforeEach(async () => {
    userDb = createUserDb({
      "u-legacy-1": {
        userId: "u-legacy-1",
        contracts: [
          {
            contractId: "c-legacy-1",
            contractTier: "legacy_grandfathered",
            status: "active",
            startedAt: "2024-06-01T00:00:00.000Z",
          },
        ],
      },
      "u-terminated-only": {
        userId: "u-terminated-only",
        contracts: [
          {
            contractId: "c-old-ended",
            contractTier: "legacy_grandfathered",
            status: "terminated",
            startedAt: "2023-01-01T00:00:00.000Z",
            endedAt: "2025-02-01T00:00:00.000Z",
          },
        ],
      },
    });
    legacyProvider = createLegacyProvider({
      benefits: {
        "u-legacy-1": [
          {
            contractId: "c-legacy-1",
            userId: "u-legacy-1",
            planLabel: "Legacy Premier",
            feeRateBps: 120,
            rebateRateBps: 150,
            monthlyRebateCapYen: 10_000,
            activeBenefitCodes: ["LEGACY_FEE_LOCK"],
          },
        ],
      },
    });

    const server = createApiApp({ userDb, legacyProvider });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
    closeServer = () =>
      new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  });

  afterEach(async () => {
    await closeServer();
  });

  it("rejects missing auth header, unknown userId, and users with 0 active contracts with 401 UNAUTHORIZED", async () => {
    const missing = await fetch(`${baseUrl}/v1/accounts/summary`);
    expect(missing.status).toBe(401);
    expect(((await missing.json()) as { error: { code: string } }).error.code).toBe("UNAUTHORIZED");

    const unknown = await fetch(`${baseUrl}/v1/accounts/summary`, {
      headers: { "x-auth-user-id": "u-does-not-exist" },
    });
    expect(unknown.status).toBe(401);

    const terminatedOnly = await fetch(`${baseUrl}/v1/accounts/summary`, {
      headers: { "x-auth-user-id": "u-terminated-only" },
    });
    expect(terminatedOnly.status).toBe(401);
    expect(legacyProvider.calls.total).toBe(0);
  });

  it("resolves active contracts via userDb and serves charge, summary, and history via Legacy Provider A", async () => {
    const headers = {
      "content-type": "application/json",
      "x-auth-user-id": "u-legacy-1",
    };

    const chargeRes = await fetch(`${baseUrl}/v1/charges`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        transactionRef: "tx-base-001",
        amountYen: 10_000,
        description: "Monthly invoice",
      }),
    });
    expect(chargeRes.status).toBe(201);
    const charge = (await chargeRes.json()) as {
      transactionRef: string;
      feeYen: number;
      netAmountYen: number;
    };
    expect(charge.transactionRef).toBe("tx-base-001");
    expect(charge.feeYen).toBe(120);
    expect(charge.netAmountYen).toBe(9_880);

    const summaryRes = await fetch(`${baseUrl}/v1/accounts/summary`, { headers });
    expect(summaryRes.status).toBe(200);
    const summary = (await summaryRes.json()) as {
      planLabel: string;
      totalChargedYen: number;
      totalRebateYen: number;
    };
    expect(summary.planLabel).toBe("Legacy Premier");
    expect(summary.totalChargedYen).toBe(10_000);
    expect(summary.totalRebateYen).toBe(150);

    const historyRes = await fetch(`${baseUrl}/v1/accounts/history`, { headers });
    expect(historyRes.status).toBe(200);
    const history = (await historyRes.json()) as { items: Array<{ transactionRef: string }> };
    expect(history.items).toHaveLength(1);
    expect(history.items[0]?.transactionRef).toBe("tx-base-001");
    expect(userDb.calls.findUserById).toBe(3);
  });
});

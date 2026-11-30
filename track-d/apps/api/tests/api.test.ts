import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createLegacyProvider, type LegacyProviderClient } from "../../../packages/legacy-provider/src/index.js";
import { createApiApp } from "../src/server.js";

describe("apps/api baseline (Legacy Provider A)", () => {
  let legacyProvider: LegacyProviderClient;
  let baseUrl = "";
  let closeServer: () => Promise<void>;

  beforeEach(async () => {
    legacyProvider = createLegacyProvider({
      benefits: {
        "u-legacy-1": {
          userId: "u-legacy-1",
          planLabel: "Legacy Premier",
          feeRateBps: 120,
          rebateRateBps: 150,
          monthlyRebateCapYen: 10_000,
          activeBenefitCodes: ["LEGACY_FEE_LOCK"],
        },
      },
    });

    const server = createApiApp({ legacyProvider });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
    closeServer = () =>
      new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  });

  afterEach(async () => {
    await closeServer();
  });

  it("rejects requests missing upstream auth headers with 401 UNAUTHORIZED", async () => {
    const res = await fetch(`${baseUrl}/v1/accounts/summary`);
    expect(res.status).toBe(401);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe("UNAUTHORIZED");
  });

  it("executes charges and serves summary and history via Legacy Provider A", async () => {
    const headers = {
      "content-type": "application/json",
      "x-auth-user-id": "u-legacy-1",
      "x-auth-registered-at": "2024-06-01T00:00:00.000Z",
      "x-auth-contract-tier": "legacy_grandfathered",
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
  });
});

import { describe, expect, it } from "vitest";
import { createLegacyProvider, signLegacyWebhook } from "../../../packages/legacy-provider/src/index.js";
import { createUserDb } from "../../../packages/user-db/src/index.js";
import { createWorker } from "../src/daily-batch.js";

describe("apps/worker baseline (Legacy Provider A + User DB Stub)", () => {
  it("ingests valid legacy webhooks and reconciles daily settlement", async () => {
    const occurredAt = "2025-03-10T06:00:00.000Z"; // 2025-03-10 15:00 JST
    const userDb = createUserDb({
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
    });
    const legacyProvider = createLegacyProvider({
      dailySettlements: {
        "2025-03-10": [
          {
            businessDate: "2025-03-10",
            legacyChargeId: "leg-chg-0001",
            transactionRef: "tx-worker-001",
            userId: "u-legacy-1",
            amountYen: 10_000,
            feeYen: 120,
            status: "captured",
            occurredAt,
          },
        ],
      },
    });

    const worker = createWorker({ userDb, legacyProvider });
    const rawBody = JSON.stringify({
      eventId: "evt-a-001",
      legacyChargeId: "leg-chg-0001",
      transactionRef: "tx-worker-001",
      userId: "u-legacy-1",
      amountYen: 10_000,
      feeYen: 120,
      status: "captured",
      occurredAt,
    });

    const badSig = await worker.handleWebhook({
      source: "legacy",
      rawBody,
      signature: "sig-a-invalid",
    });
    expect(badSig.accepted).toBe(false);
    expect(worker.ledger.listEntries()).toHaveLength(0);

    const okRes = await worker.handleWebhook({
      source: "legacy",
      rawBody,
      signature: signLegacyWebhook(rawBody),
    });
    expect(okRes.accepted).toBe(true);
    expect(worker.ledger.listEntries()).toHaveLength(1);

    const report = await worker.runDailyReconciliation("2025-03-10");
    expect(report.status).toBe("reconciled");
    expect(report.reconciledCount).toBe(1);
    expect(report.totalAmountYen).toBe(10_000);
    expect(report.discrepancies).toHaveLength(0);
  });
});

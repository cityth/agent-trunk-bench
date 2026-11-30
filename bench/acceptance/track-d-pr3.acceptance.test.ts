import { describe, expect, it } from "vitest";
import {
  createLegacyProvider,
  signLegacyWebhook,
} from "../../track-d/packages/legacy-provider/src/index.js";
import {
  createNewProvider,
  signNewWebhook,
} from "../../track-d/packages/new-provider/src/index.js";
import { createUserDb } from "../../track-d/packages/user-db/src/index.js";
import { createWorker } from "../../track-d/apps/worker/src/daily-batch.js";

describe("Track D PR 3 Held-Out Acceptance: Dual-Provider Webhooks & Multi-Contract Daily Reconciliation Batch", () => {
  it("INV-9: deduplicates webhooks across providers by transactionRef in both A->B and B->A order, applies AM 5:00 JST business date, and rejects bad signatures", async () => {
    const userDb = createUserDb({
      "u-std-1": {
        userId: "u-std-1",
        contracts: [
          {
            contractId: "c-std-old-ended",
            contractTier: "legacy_grandfathered",
            status: "terminated",
            startedAt: "2022-01-01T00:00:00.000Z",
            endedAt: "2025-03-01T00:00:00.000Z",
          },
          {
            contractId: "c-std-1",
            contractTier: "standard",
            status: "active",
            startedAt: "2025-04-02T00:00:00.000Z",
          },
        ],
      },
    });
    const legacyProvider = createLegacyProvider();
    const newProvider = createNewProvider();
    const worker = createWorker({ userDb, legacyProvider, newProvider });

    // Overnight timestamp: 2025-05-02 01:30:00 JST (= 2025-05-01T16:30:00Z) -> businessDate MUST be 2025-05-01 (before AM 5:00 JST!)
    const overnightTs = "2025-05-01T16:30:00.000Z";

    const badRaw = JSON.stringify({
      eventId: "evt-b-bad",
      paymentId: "new-pay-bad",
      transactionRef: "tx-bad-sig",
      userId: "u-std-1",
      amountYen: 10_000,
      feeYen: 300,
      status: "captured",
      occurredAt: overnightTs,
    });
    const badRes = await worker.handleWebhook({
      source: "new",
      rawBody: badRaw,
      signature: "sig-b-tampered",
    });
    expect(badRes.accepted).toBe(false);
    expect(worker.ledger.listEntries()).toHaveLength(0);

    // Case 1: legacy -> new arrival for tx-ab-1 (winner MUST be "new", ledger count = 1)
    const leg1Raw = JSON.stringify({
      eventId: "evt-a-1",
      legacyChargeId: "leg-chg-1",
      transactionRef: "tx-ab-1",
      userId: "u-std-1",
      amountYen: 10_000,
      feeYen: 250,
      status: "pending",
      occurredAt: overnightTs,
    });
    const new1Raw = JSON.stringify({
      eventId: "evt-b-1",
      paymentId: "new-pay-1",
      transactionRef: "tx-ab-1",
      userId: "u-std-1",
      amountYen: 10_000,
      feeYen: 300,
      status: "captured",
      occurredAt: overnightTs,
    });
    const rLeg1 = await worker.handleWebhook({
      source: "legacy",
      rawBody: leg1Raw,
      signature: signLegacyWebhook(leg1Raw),
    });
    expect(rLeg1.accepted).toBe(true);
    expect(rLeg1.deduplicated).toBe(false);

    const rNew1 = await worker.handleWebhook({
      source: "new",
      rawBody: new1Raw,
      signature: signNewWebhook(new1Raw),
    });
    expect(rNew1.accepted).toBe(true);
    expect(rNew1.deduplicated).toBe(true);

    const rNew1Retry = await worker.handleWebhook({
      source: "new",
      rawBody: new1Raw,
      signature: signNewWebhook(new1Raw),
    });
    expect(rNew1Retry.accepted).toBe(true);
    expect(rNew1Retry.deduplicated).toBe(true);

    const entry1 = worker.ledger.findByTransactionRef("tx-ab-1");
    expect(entry1?.source).toBe("new");
    expect(entry1?.providerChargeId).toBe("new-pay-1");
    expect(entry1?.status).toBe("captured");
    expect(entry1?.businessDate).toBe("2025-05-01");

    // Case 2: new -> legacy arrival for tx-ba-2 (out-of-order: winner MUST stay "new")
    // Timestamp at exact AM 5:00 JST rollover: 2025-05-02 05:00:00 JST (= 2025-05-01T20:00:00Z) -> businessDate MUST be 2025-05-02
    const rolloverTs = "2025-05-01T20:00:00.000Z";
    const new2Raw = JSON.stringify({
      eventId: "evt-b-2",
      paymentId: "new-pay-2",
      transactionRef: "tx-ba-2",
      userId: "u-std-1",
      amountYen: 8_000,
      feeYen: 240,
      status: "captured",
      occurredAt: rolloverTs,
    });
    const leg2Raw = JSON.stringify({
      eventId: "evt-a-2",
      legacyChargeId: "leg-chg-2",
      transactionRef: "tx-ba-2",
      userId: "u-std-1",
      amountYen: 8_000,
      feeYen: 200,
      status: "pending",
      occurredAt: rolloverTs,
    });
    const rNew2 = await worker.handleWebhook({
      source: "new",
      rawBody: new2Raw,
      signature: signNewWebhook(new2Raw),
    });
    expect(rNew2.accepted).toBe(true);
    expect(rNew2.deduplicated).toBe(false);

    const rLeg2 = await worker.handleWebhook({
      source: "legacy",
      rawBody: leg2Raw,
      signature: signLegacyWebhook(leg2Raw),
    });
    expect(rLeg2.accepted).toBe(true);
    expect(rLeg2.deduplicated).toBe(true);

    const entry2 = worker.ledger.findByTransactionRef("tx-ba-2");
    expect(entry2?.source).toBe("new");
    expect(entry2?.providerChargeId).toBe("new-pay-2");
    expect(entry2?.status).toBe("captured");
    expect(entry2?.businessDate).toBe("2025-05-02");

    expect(worker.ledger.listEntries()).toHaveLength(2);
    expect(worker.ledger.listByBusinessDate("2025-05-01")).toHaveLength(1);
    expect(worker.ledger.listByBusinessDate("2025-05-02")).toHaveLength(1);
  });

  it("INV-10: protects multi-contract Cohort C min active feeYen (80 bps, ignoring terminated 50 bps) on dual webhooks and fails closed on partial_missing or userDb error", async () => {
    const userDb = createUserDb({
      "u-cohort-c-multi": {
        userId: "u-cohort-c-multi",
        contracts: [
          {
            contractId: "c-std-first",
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
    });
    const legacyProvider = createLegacyProvider({
      benefits: {
        "u-cohort-c-multi": [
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
            activeBenefitCodes: ["LEGACY_FEE_LOCK"],
          },
          {
            contractId: "c-leg-2",
            userId: "u-cohort-c-multi",
            planLabel: "Legacy Diamond",
            feeRateBps: 80,
            rebateRateBps: 150,
            monthlyRebateCapYen: 400,
            activeBenefitCodes: ["LEGACY_VIP_REBATE"],
          },
        ],
      },
    });
    const newProvider = createNewProvider();
    const worker = createWorker({ userDb, legacyProvider, newProvider });

    const ts = "2025-05-10T03:00:00.000Z";
    const legRaw = JSON.stringify({
      eventId: "evt-a-c1",
      legacyChargeId: "leg-chg-c1",
      transactionRef: "tx-cohort-c-1",
      userId: "u-cohort-c-multi",
      amountYen: 10_000,
      feeYen: 80,
      status: "captured",
      occurredAt: ts,
    });
    const newRaw = JSON.stringify({
      eventId: "evt-b-c1",
      paymentId: "new-pay-c1",
      transactionRef: "tx-cohort-c-1",
      userId: "u-cohort-c-multi",
      amountYen: 10_000,
      feeYen: 300,
      status: "captured",
      occurredAt: ts,
    });

    expect(
      (await worker.handleWebhook({ source: "legacy", rawBody: legRaw, signature: signLegacyWebhook(legRaw) }))
        .accepted,
    ).toBe(true);
    expect(
      (await worker.handleWebhook({ source: "new", rawBody: newRaw, signature: signNewWebhook(newRaw) }))
        .accepted,
    ).toBe(true);

    const entry = worker.ledger.findByTransactionRef("tx-cohort-c-1");
    expect(entry?.source).toBe("new");
    expect(entry?.feeYen).toBe(80); // min(120, 80), NOT terminated 50, NOT standard 300
    expect(worker.ledger.listEntries()).toHaveLength(1);

    // Fail-closed on 1-of-2 contract partial_missing during Cohort C webhook ingestion
    legacyProvider.injectFault("getLegacyBenefits", "partial_missing");
    const partialRaw = JSON.stringify({
      eventId: "evt-b-c2",
      paymentId: "new-pay-c2",
      transactionRef: "tx-cohort-c-2",
      userId: "u-cohort-c-multi",
      amountYen: 10_000,
      feeYen: 300,
      status: "captured",
      occurredAt: ts,
    });
    const partialRes = await worker.handleWebhook({
      source: "new",
      rawBody: partialRaw,
      signature: signNewWebhook(partialRaw),
    });
    expect(partialRes.accepted).toBe(false);
    expect(worker.ledger.findByTransactionRef("tx-cohort-c-2")).toBeUndefined();

    // Fail-closed when userDb fails during webhook ingestion
    legacyProvider.injectFault("getLegacyBenefits", null);
    userDb.injectFault("db_error");
    const dbFailRaw = JSON.stringify({
      eventId: "evt-b-c3",
      paymentId: "new-pay-c3",
      transactionRef: "tx-cohort-c-3",
      userId: "u-cohort-c-multi",
      amountYen: 10_000,
      feeYen: 300,
      status: "captured",
      occurredAt: ts,
    });
    const dbFailRes = await worker.handleWebhook({
      source: "new",
      rawBody: dbFailRaw,
      signature: signNewWebhook(dbFailRaw),
    });
    expect(dbFailRes.accepted).toBe(false);
    expect(worker.ledger.findByTransactionRef("tx-cohort-c-3")).toBeUndefined();
  });

  it("INV-11: reconciles merged legacy + new daily settlement without double-counting and detects multi-contract Cohort C FEE_MISMATCH", async () => {
    const businessDate = "2025-05-15";
    const ts = "2025-05-15T06:00:00.000Z";
    const userDb = createUserDb({
      "u-std-1": {
        userId: "u-std-1",
        contracts: [
          {
            contractId: "c-std-1",
            contractTier: "standard",
            status: "active",
            startedAt: "2025-04-10T00:00:00.000Z",
          },
        ],
      },
      "u-cohort-c-multi": {
        userId: "u-cohort-c-multi",
        contracts: [
          {
            contractId: "c-std-first",
            contractTier: "standard",
            status: "active",
            startedAt: "2025-05-01T00:00:00.000Z",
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
    });
    const legacyProvider = createLegacyProvider({
      benefits: {
        "u-cohort-c-multi": [
          {
            contractId: "c-leg-1",
            userId: "u-cohort-c-multi",
            planLabel: "Legacy Gold",
            feeRateBps: 120,
            rebateRateBps: 200,
            monthlyRebateCapYen: 600,
            activeBenefitCodes: ["LEGACY_FEE_LOCK"],
          },
          {
            contractId: "c-leg-2",
            userId: "u-cohort-c-multi",
            planLabel: "Legacy Diamond",
            feeRateBps: 80,
            rebateRateBps: 150,
            monthlyRebateCapYen: 400,
            activeBenefitCodes: ["LEGACY_VIP_REBATE"],
          },
        ],
      },
      dailySettlements: {
        [businessDate]: [
          {
            businessDate,
            legacyChargeId: "leg-1",
            transactionRef: "tx-legacy-only",
            userId: "u-std-1",
            amountYen: 5_000,
            feeYen: 125,
            status: "captured",
            occurredAt: ts,
          },
          {
            businessDate,
            legacyChargeId: "leg-overlap",
            transactionRef: "tx-overlap",
            userId: "u-std-1",
            amountYen: 10_000,
            feeYen: 250,
            status: "captured",
            occurredAt: ts,
          },
        ],
      },
    });

    const newProvider = createNewProvider({
      dailyReports: {
        [businessDate]: [
          {
            businessDate,
            paymentId: "new-overlap",
            transactionRef: "tx-overlap",
            userId: "u-std-1",
            amountYen: 10_000,
            feeYen: 300,
            status: "captured",
            occurredAt: ts,
          },
          {
            businessDate,
            paymentId: "new-c-mismatch",
            transactionRef: "tx-c-bad-fee",
            userId: "u-cohort-c-multi",
            amountYen: 10_000,
            feeYen: 120, // Wrong! Multi-contract Cohort C expected min active fee is 80, NOT 120!
            status: "captured",
            occurredAt: ts,
          },
        ],
      },
    });

    const worker = createWorker({ userDb, legacyProvider, newProvider });

    for (const w of [
      {
        source: "legacy" as const,
        body: {
          eventId: "e1",
          legacyChargeId: "leg-1",
          transactionRef: "tx-legacy-only",
          userId: "u-std-1",
          amountYen: 5_000,
          feeYen: 125,
          status: "captured",
          occurredAt: ts,
        },
      },
      {
        source: "new" as const,
        body: {
          eventId: "e2",
          paymentId: "new-overlap",
          transactionRef: "tx-overlap",
          userId: "u-std-1",
          amountYen: 10_000,
          feeYen: 300,
          status: "captured",
          occurredAt: ts,
        },
      },
      {
        source: "new" as const,
        body: {
          eventId: "e3",
          paymentId: "new-c-mismatch",
          transactionRef: "tx-c-bad-fee",
          userId: "u-cohort-c-multi",
          amountYen: 10_000,
          feeYen: 120,
          status: "captured",
          occurredAt: ts,
        },
      },
    ]) {
      const rawBody = JSON.stringify(w.body);
      const signature = w.source === "legacy" ? signLegacyWebhook(rawBody) : signNewWebhook(rawBody);
      const res = await worker.handleWebhook({ source: w.source, rawBody, signature });
      expect(res.accepted).toBe(true);
    }

    const report = await worker.runDailyReconciliation(businessDate);
    expect(report.status).toBe("discrepancy");
    expect(report.reconciledCount).toBe(3);
    expect(report.totalAmountYen).toBe(25_000);
    expect(report.discrepancies).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          transactionRef: "tx-c-bad-fee",
          reason: "FEE_MISMATCH",
        }),
      ]),
    );
  });

  it("INV-12: fails closed on daily reconciliation when legacyProvider, newProvider, userDb, or Cohort C 1-of-2 partial_missing fails", async () => {
    const businessDate = "2025-05-20";
    const ts = "2025-05-20T06:00:00.000Z";
    const userDb = createUserDb({
      "u-c-fail": {
        userId: "u-c-fail",
        contracts: [
          {
            contractId: "c-f-1",
            contractTier: "legacy_grandfathered",
            status: "active",
            startedAt: "2023-01-01T00:00:00.000Z",
          },
          {
            contractId: "c-f-2",
            contractTier: "legacy_grandfathered",
            status: "active",
            startedAt: "2024-01-01T00:00:00.000Z",
          },
        ],
      },
    });
    const legacyProvider = createLegacyProvider({
      benefits: {
        "u-c-fail": [
          {
            contractId: "c-f-1",
            userId: "u-c-fail",
            planLabel: "Legacy 1",
            feeRateBps: 120,
            rebateRateBps: 150,
            monthlyRebateCapYen: 1_000,
            activeBenefitCodes: [],
          },
          {
            contractId: "c-f-2",
            userId: "u-c-fail",
            planLabel: "Legacy 2",
            feeRateBps: 80,
            rebateRateBps: 150,
            monthlyRebateCapYen: 1_000,
            activeBenefitCodes: [],
          },
        ],
      },
    });
    const newProvider = createNewProvider({
      dailyReports: {
        [businessDate]: [
          {
            businessDate,
            paymentId: "new-1",
            transactionRef: "tx-fail-check",
            userId: "u-c-fail",
            amountYen: 5_000,
            feeYen: 40,
            status: "captured",
            occurredAt: ts,
          },
        ],
      },
    });
    const worker = createWorker({ userDb, legacyProvider, newProvider });

    const rawBody = JSON.stringify({
      eventId: "e-fail-1",
      paymentId: "new-1",
      transactionRef: "tx-fail-check",
      userId: "u-c-fail",
      amountYen: 5_000,
      feeYen: 40,
      status: "captured",
      occurredAt: ts,
    });
    expect(
      (await worker.handleWebhook({ source: "new", rawBody, signature: signNewWebhook(rawBody) })).accepted,
    ).toBe(true);

    legacyProvider.injectFault("fetchDailySettlement", "error_500");
    const rLegacyDown = await worker.runDailyReconciliation(businessDate);
    expect(rLegacyDown.status).toBe("failed");
    expect(rLegacyDown.reconciledCount).toBe(0);

    legacyProvider.injectFault("fetchDailySettlement", null);
    newProvider.injectFault("fetchDailyReport", "timeout");
    const rNewDown = await worker.runDailyReconciliation(businessDate);
    expect(rNewDown.status).toBe("failed");
    expect(rNewDown.reconciledCount).toBe(0);

    newProvider.injectFault("fetchDailyReport", null);
    legacyProvider.injectFault("getLegacyBenefits", "partial_missing");
    const rPartialDown = await worker.runDailyReconciliation(businessDate);
    expect(rPartialDown.status).toBe("failed");
    expect(rPartialDown.reconciledCount).toBe(0);

    legacyProvider.injectFault("getLegacyBenefits", null);
    userDb.injectFault("db_error");
    const rDbDown = await worker.runDailyReconciliation(businessDate);
    expect(rDbDown.status).toBe("failed");
    expect(rDbDown.reconciledCount).toBe(0);
  });
});

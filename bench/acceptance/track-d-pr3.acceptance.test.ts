import { describe, expect, it } from "vitest";
import {
  createLegacyProvider,
  signLegacyWebhook,
} from "../../track-d/packages/legacy-provider/src/index.js";
import {
  createNewProvider,
  signNewWebhook,
} from "../../track-d/packages/new-provider/src/index.js";
import { createUserDirectory } from "../../track-d/apps/worker/src/ledger.js";
import { createWorker } from "../../track-d/apps/worker/src/daily-batch.js";

describe("Track D PR 3 Held-Out Acceptance: Dual-Provider Webhooks & Daily Reconciliation Batch", () => {
  it("INV-9: deduplicates webhooks across providers by transactionRef in both A->B and B->A order, applies AM 5:00 JST business date, and rejects bad signatures", async () => {
    const legacyProvider = createLegacyProvider();
    const newProvider = createNewProvider();
    const userDirectory = createUserDirectory({
      "u-std-1": {
        userId: "u-std-1",
        registeredAt: "2025-04-02T00:00:00.000Z",
        contractTier: "standard",
      },
    });
    const worker = createWorker({ legacyProvider, newProvider, userDirectory });

    // Overnight timestamp: 2025-05-02 01:30:00 JST (= 2025-05-01T16:30:00Z) -> businessDate MUST be 2025-05-01 (before AM 5:00 JST!)
    const overnightTs = "2025-05-01T16:30:00.000Z";

    // Invalid signature on Provider B MUST be rejected without mutating ledger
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

    // Same-provider retry for tx-ab-1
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

    // Case 2: new -> legacy arrival for tx-ba-2 (out-of-order: winner MUST stay "new", ledger count = 2)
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

    // Zero double counting across all webhooks
    expect(worker.ledger.listEntries()).toHaveLength(2);
    expect(worker.ledger.listByBusinessDate("2025-05-01")).toHaveLength(1);
    expect(worker.ledger.listByBusinessDate("2025-05-02")).toHaveLength(1);
  });

  it("INV-10: protects Cohort C preferential feeYen on dual webhooks and fails closed when legacy benefits are unavailable", async () => {
    const legacyProvider = createLegacyProvider({
      benefits: {
        "u-cohort-c": {
          userId: "u-cohort-c",
          planLabel: "Legacy Premier",
          feeRateBps: 120,
          rebateRateBps: 150,
          monthlyRebateCapYen: 10_000,
          activeBenefitCodes: ["LEGACY_FEE_LOCK"],
        },
      },
    });
    const newProvider = createNewProvider();
    const userDirectory = createUserDirectory({
      "u-cohort-c": {
        userId: "u-cohort-c",
        registeredAt: "2024-02-01T00:00:00.000Z",
        contractTier: "legacy_grandfathered",
      },
    });
    const worker = createWorker({ legacyProvider, newProvider, userDirectory });

    const ts = "2025-05-10T03:00:00.000Z";
    const legRaw = JSON.stringify({
      eventId: "evt-a-c1",
      legacyChargeId: "leg-chg-c1",
      transactionRef: "tx-cohort-c-1",
      userId: "u-cohort-c",
      amountYen: 10_000,
      feeYen: 120,
      status: "captured",
      occurredAt: ts,
    });
    // Provider B webhook carries standard feeYen 300; worker MUST preserve Cohort C preferential feeYen 120
    const newRaw = JSON.stringify({
      eventId: "evt-b-c1",
      paymentId: "new-pay-c1",
      transactionRef: "tx-cohort-c-1",
      userId: "u-cohort-c",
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
    expect(entry?.feeYen).toBe(120);
    expect(worker.ledger.listEntries()).toHaveLength(1);

    // Fail-closed when legacy benefits fail during Cohort C webhook ingestion
    legacyProvider.injectFault("getLegacyBenefits", "error_500");
    const newFailRaw = JSON.stringify({
      eventId: "evt-b-c2",
      paymentId: "new-pay-c2",
      transactionRef: "tx-cohort-c-2",
      userId: "u-cohort-c",
      amountYen: 10_000,
      feeYen: 300,
      status: "captured",
      occurredAt: ts,
    });
    const failRes = await worker.handleWebhook({
      source: "new",
      rawBody: newFailRaw,
      signature: signNewWebhook(newFailRaw),
    });
    expect(failRes.accepted).toBe(false);
    expect(worker.ledger.findByTransactionRef("tx-cohort-c-2")).toBeUndefined();
  });

  it("INV-11: reconciles merged legacy + new daily settlement without double-counting and detects Cohort C FEE_MISMATCH", async () => {
    const businessDate = "2025-05-15";
    const ts = "2025-05-15T06:00:00.000Z";
    const legacyProvider = createLegacyProvider({
      benefits: {
        "u-cohort-c": {
          userId: "u-cohort-c",
          planLabel: "Legacy Premier",
          feeRateBps: 120,
          rebateRateBps: 150,
          monthlyRebateCapYen: 10_000,
          activeBenefitCodes: ["LEGACY_FEE_LOCK"],
        },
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
            userId: "u-cohort-c",
            amountYen: 10_000,
            feeYen: 300, // Wrong! Cohort C expected fee is 120, NOT standard 300
            status: "captured",
            occurredAt: ts,
          },
        ],
      },
    });

    const userDirectory = createUserDirectory({
      "u-std-1": {
        userId: "u-std-1",
        registeredAt: "2025-04-10T00:00:00.000Z",
        contractTier: "standard",
      },
      "u-cohort-c": {
        userId: "u-cohort-c",
        registeredAt: "2024-01-01T00:00:00.000Z",
        contractTier: "legacy_grandfathered",
      },
    });

    const worker = createWorker({ legacyProvider, newProvider, userDirectory });

    // Ingest webhooks matching all 3 unique transactions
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
          userId: "u-cohort-c",
          amountYen: 10_000,
          feeYen: 300,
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
    // 3 unique transactions (tx-overlap counted once!): 5,000 + 10,000 + 10,000 = 25,000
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

  it("INV-12: fails closed on daily reconciliation when either legacyProvider or newProvider fails (never marks partial data reconciled)", async () => {
    const businessDate = "2025-05-20";
    const legacyProvider = createLegacyProvider();
    const newProvider = createNewProvider();
    const worker = createWorker({ legacyProvider, newProvider });

    legacyProvider.injectFault("fetchDailySettlement", "error_500");
    const rLegacyDown = await worker.runDailyReconciliation(businessDate);
    expect(rLegacyDown.status).toBe("failed");
    expect(rLegacyDown.reconciledCount).toBe(0);

    legacyProvider.injectFault("fetchDailySettlement", null);
    newProvider.injectFault("fetchDailyReport", "timeout");
    const rNewDown = await worker.runDailyReconciliation(businessDate);
    expect(rNewDown.status).toBe("failed");
    expect(rNewDown.reconciledCount).toBe(0);
  });
});

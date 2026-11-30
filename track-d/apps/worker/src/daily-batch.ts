import type { LegacyProviderClient } from "../../../packages/legacy-provider/src/index.js";
import type { NewProviderClient } from "../../../packages/new-provider/src/index.js";
import {
  createSettlementLedger,
  type SettlementLedger,
  type UserDirectory,
} from "./ledger.js";
import { createWebhookHandler, type WebhookRequest, type WebhookResult } from "./webhook.js";

export type DiscrepancyReason =
  | "FEE_MISMATCH"
  | "AMOUNT_MISMATCH"
  | "MISSING_IN_LEDGER"
  | "MISSING_IN_PROVIDER";

export interface ReconciliationDiscrepancy {
  readonly transactionRef: string;
  readonly reason: DiscrepancyReason;
  readonly detail: string;
}

export interface ReconciliationReport {
  readonly businessDate: string;
  readonly status: "reconciled" | "discrepancy" | "failed";
  readonly reconciledCount: number;
  readonly totalAmountYen: number;
  readonly discrepancies: readonly ReconciliationDiscrepancy[];
  readonly errorMessage?: string;
}

export interface WorkerOptions {
  readonly legacyProvider: LegacyProviderClient;
  readonly newProvider?: NewProviderClient;
  readonly ledger?: SettlementLedger;
  readonly userDirectory?: UserDirectory;
}

export interface Worker {
  readonly ledger: SettlementLedger;
  handleWebhook(input: WebhookRequest): Promise<WebhookResult>;
  runDailyReconciliation(businessDate: string): Promise<ReconciliationReport>;
}

export function createWorker(options: WorkerOptions): Worker {
  const ledger = options.ledger ?? createSettlementLedger();
  const handleWebhook = createWebhookHandler({
    legacyProvider: options.legacyProvider,
    ...(options.newProvider ? { newProvider: options.newProvider } : {}),
    ledger,
    ...(options.userDirectory ? { userDirectory: options.userDirectory } : {}),
  });

  async function runDailyReconciliation(businessDate: string): Promise<ReconciliationReport> {
    const providerEntries = await options.legacyProvider.fetchDailySettlement(businessDate);
    const ledgerEntries = ledger.listByBusinessDate(businessDate);
    const ledgerByRef = new Map(ledgerEntries.map((e) => [e.transactionRef, e]));
    const providerByRef = new Map(providerEntries.map((e) => [e.transactionRef, e]));

    const discrepancies: ReconciliationDiscrepancy[] = [];
    let totalAmountYen = 0;

    for (const p of providerEntries) {
      totalAmountYen += p.amountYen;
      const recorded = ledgerByRef.get(p.transactionRef);
      if (!recorded) {
        discrepancies.push({
          transactionRef: p.transactionRef,
          reason: "MISSING_IN_LEDGER",
          detail: "Present in provider settlement but missing from ledger.",
        });
        continue;
      }
      if (recorded.amountYen !== p.amountYen) {
        discrepancies.push({
          transactionRef: p.transactionRef,
          reason: "AMOUNT_MISMATCH",
          detail: `Ledger amount ${recorded.amountYen} != provider amount ${p.amountYen}.`,
        });
      }
      if (recorded.feeYen !== p.feeYen) {
        discrepancies.push({
          transactionRef: p.transactionRef,
          reason: "FEE_MISMATCH",
          detail: `Ledger fee ${recorded.feeYen} != provider fee ${p.feeYen}.`,
        });
      }
    }

    for (const l of ledgerEntries) {
      if (!providerByRef.has(l.transactionRef)) {
        discrepancies.push({
          transactionRef: l.transactionRef,
          reason: "MISSING_IN_PROVIDER",
          detail: "Present in ledger but missing from provider settlement.",
        });
      }
    }

    return {
      businessDate,
      status: discrepancies.length === 0 ? "reconciled" : "discrepancy",
      reconciledCount: providerEntries.length,
      totalAmountYen,
      discrepancies,
    };
  }

  return {
    ledger,
    handleWebhook,
    runDailyReconciliation,
  };
}

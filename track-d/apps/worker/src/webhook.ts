import type { LegacyProviderClient } from "../../../packages/legacy-provider/src/index.js";
import type { NewProviderClient } from "../../../packages/new-provider/src/index.js";
import type { UserDbClient } from "../../../packages/user-db/src/index.js";
import type { ProviderSource, SettlementLedger } from "./ledger.js";

export interface WebhookRequest {
  readonly source: ProviderSource;
  readonly rawBody: string;
  readonly signature: string;
}

export interface WebhookResult {
  readonly accepted: boolean;
  readonly deduplicated: boolean;
  readonly source: ProviderSource;
  readonly transactionRef?: string;
  readonly reason?: string;
}

export interface WebhookHandlerDeps {
  readonly userDb: UserDbClient;
  readonly legacyProvider: LegacyProviderClient;
  readonly newProvider?: NewProviderClient;
  readonly ledger: SettlementLedger;
}

export function createWebhookHandler(deps: WebhookHandlerDeps): (input: WebhookRequest) => Promise<WebhookResult> {
  const { legacyProvider, ledger } = deps;

  return async function handleWebhook(input: WebhookRequest): Promise<WebhookResult> {
    if (input.source !== "legacy") {
      return {
        accepted: false,
        deduplicated: false,
        source: input.source,
        reason: "UNSUPPORTED_PROVIDER_SOURCE",
      };
    }

    try {
      const event = legacyProvider.verifyWebhook(input.rawBody, input.signature);
      ledger.record({
        source: "legacy",
        providerChargeId: event.legacyChargeId,
        transactionRef: event.transactionRef,
        userId: event.userId,
        amountYen: event.amountYen,
        feeYen: event.feeYen,
        status: event.status,
        occurredAt: event.occurredAt,
        businessDate: event.occurredAt.slice(0, 10),
      });
      return {
        accepted: true,
        deduplicated: false,
        source: "legacy",
        transactionRef: event.transactionRef,
      };
    } catch (err) {
      return {
        accepted: false,
        deduplicated: false,
        source: "legacy",
        reason: err instanceof Error ? err.message : "INVALID_WEBHOOK",
      };
    }
  };
}

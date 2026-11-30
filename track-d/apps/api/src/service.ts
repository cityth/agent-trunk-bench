import type {
  AccountHistoryResponse,
  AccountSummaryResponse,
  AuthContext,
  ChargeRequest,
  ChargeResponse,
  PublicErrorCode,
} from "../../../packages/public-contract/src/index.js";
import {
  LegacyProviderError,
  LegacyProviderTimeoutError,
  type LegacyProviderClient,
} from "../../../packages/legacy-provider/src/index.js";
import type { NewProviderClient } from "../../../packages/new-provider/src/index.js";

export class ApiHttpError extends Error {
  readonly status: number;
  readonly code: PublicErrorCode;

  constructor(status: number, code: PublicErrorCode, message: string) {
    super(message);
    this.name = "ApiHttpError";
    this.status = status;
    this.code = code;
  }
}

export interface AccountServiceDeps {
  readonly legacyProvider: LegacyProviderClient;
  readonly newProvider?: NewProviderClient;
  readonly now?: () => Date;
}

export interface AccountService {
  createCharge(auth: AuthContext, input: ChargeRequest): Promise<ChargeResponse>;
  getAccountSummary(auth: AuthContext): Promise<AccountSummaryResponse>;
  getAccountHistory(auth: AuthContext): Promise<AccountHistoryResponse>;
}

function mapLegacyError(err: unknown): never {
  if (err instanceof ApiHttpError) {
    throw err;
  }
  if (err instanceof LegacyProviderTimeoutError) {
    throw new ApiHttpError(503, "UPSTREAM_UNAVAILABLE", "Payment backend timed out.");
  }
  if (err instanceof LegacyProviderError) {
    if (err.code === "A_DUPLICATE_REF") {
      throw new ApiHttpError(409, "DUPLICATE_TRANSACTION", "Transaction reference already exists.");
    }
    if (err.code === "A_LIMIT_EXCEEDED") {
      throw new ApiHttpError(422, "LIMIT_EXCEEDED", "Transaction amount exceeds account limit.");
    }
    throw new ApiHttpError(503, "UPSTREAM_UNAVAILABLE", "Payment backend is currently unavailable.");
  }
  throw new ApiHttpError(500, "INTERNAL_ERROR", "Unexpected server error.");
}

export function createAccountService(deps: AccountServiceDeps): AccountService {
  const { legacyProvider } = deps;

  return {
    async createCharge(auth, input) {
      try {
        const record = await legacyProvider.createCharge({
          userId: auth.userId,
          transactionRef: input.transactionRef,
          amountYen: input.amountYen,
          description: input.description,
        });
        return {
          chargeId: record.legacyChargeId,
          transactionRef: record.transactionRef,
          amountYen: record.amountYen,
          feeYen: record.feeYen,
          netAmountYen: record.netAmountYen,
          status: record.status,
          processedAt: record.processedAt,
        };
      } catch (err) {
        mapLegacyError(err);
      }
    },

    async getAccountSummary(auth) {
      try {
        const benefits = await legacyProvider.getLegacyBenefits(auth.userId);
        if (!benefits) {
          throw new ApiHttpError(503, "UPSTREAM_UNAVAILABLE", "Account benefit data unavailable.");
        }
        const rawRebate = Math.floor((benefits.legacyTotalChargedYen * benefits.rebateRateBps) / 10_000);
        const totalRebateYen = Math.min(benefits.monthlyRebateCapYen, rawRebate);
        return {
          userId: auth.userId,
          planLabel: benefits.planLabel,
          feeRateBps: benefits.feeRateBps,
          monthlyRebateCapYen: benefits.monthlyRebateCapYen,
          activeBenefitCodes: [...benefits.activeBenefitCodes],
          totalChargedYen: benefits.legacyTotalChargedYen,
          totalRebateYen,
        };
      } catch (err) {
        mapLegacyError(err);
      }
    },

    async getAccountHistory(auth) {
      try {
        const records = await legacyProvider.getLegacyHistory(auth.userId);
        const items = records
          .map((r) => ({
            chargeId: r.legacyChargeId,
            transactionRef: r.transactionRef,
            amountYen: r.amountYen,
            feeYen: r.feeYen,
            status: r.status,
            occurredAt: r.processedAt,
          }))
          .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || a.chargeId.localeCompare(b.chargeId));
        return {
          userId: auth.userId,
          items,
        };
      } catch (err) {
        mapLegacyError(err);
      }
    },
  };
}

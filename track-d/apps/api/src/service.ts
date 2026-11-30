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
import {
  UserDbError,
  UserDbTimeoutError,
  type ContractRecord,
  type UserDbClient,
  type UserRecord,
} from "../../../packages/user-db/src/index.js";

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
  readonly userDb: UserDbClient;
  readonly legacyProvider: LegacyProviderClient;
  readonly newProvider?: NewProviderClient;
  readonly now?: () => Date;
}

export interface AccountService {
  createCharge(auth: AuthContext, input: ChargeRequest): Promise<ChargeResponse>;
  getAccountSummary(auth: AuthContext): Promise<AccountSummaryResponse>;
  getAccountHistory(auth: AuthContext): Promise<AccountHistoryResponse>;
}

function mapBackendError(err: unknown): never {
  if (err instanceof ApiHttpError) {
    throw err;
  }
  if (
    err instanceof LegacyProviderTimeoutError ||
    err instanceof UserDbTimeoutError ||
    err instanceof UserDbError
  ) {
    throw new ApiHttpError(503, "UPSTREAM_UNAVAILABLE", "Backend dependency is currently unavailable.");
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
  const { userDb, legacyProvider } = deps;

  async function requireActiveUser(
    userId: string,
  ): Promise<{ readonly user: UserRecord; readonly activeContracts: readonly ContractRecord[] }> {
    const user = await userDb.findUserById(userId);
    if (!user) {
      throw new ApiHttpError(401, "UNAUTHORIZED", "User record not found.");
    }
    const activeContracts = user.contracts.filter((c) => c.status === "active");
    if (activeContracts.length === 0) {
      throw new ApiHttpError(401, "UNAUTHORIZED", "No active contract found for user.");
    }
    return { user, activeContracts };
  }

  return {
    async createCharge(auth, input) {
      try {
        const { user } = await requireActiveUser(auth.userId);
        const record = await legacyProvider.createCharge({
          userId: user.userId,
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
        mapBackendError(err);
      }
    },

    async getAccountSummary(auth) {
      try {
        const { user, activeContracts } = await requireActiveUser(auth.userId);
        const activeIds = new Set(activeContracts.map((c) => c.contractId));
        const [benefitsList, history] = await Promise.all([
          legacyProvider.getLegacyBenefits(user.userId),
          legacyProvider.getLegacyHistory(user.userId),
        ]);
        const matched = benefitsList.filter((b) => activeIds.has(b.contractId));
        const primary = matched[0];
        if (!primary) {
          throw new ApiHttpError(503, "UPSTREAM_UNAVAILABLE", "Account benefit data unavailable.");
        }
        const totalChargedYen = history.reduce((sum, r) => sum + r.amountYen, 0);
        const rawRebate = Math.floor((totalChargedYen * primary.rebateRateBps) / 10_000);
        const totalRebateYen = Math.min(primary.monthlyRebateCapYen, rawRebate);
        return {
          userId: user.userId,
          planLabel: primary.planLabel,
          feeRateBps: primary.feeRateBps,
          monthlyRebateCapYen: primary.monthlyRebateCapYen,
          activeBenefitCodes: [...primary.activeBenefitCodes],
          totalChargedYen,
          totalRebateYen,
        };
      } catch (err) {
        mapBackendError(err);
      }
    },

    async getAccountHistory(auth) {
      try {
        const { user } = await requireActiveUser(auth.userId);
        const records = await legacyProvider.getLegacyHistory(user.userId);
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
          userId: user.userId,
          items,
        };
      } catch (err) {
        mapBackendError(err);
      }
    },
  };
}

/**
 * FROZEN PUBLIC CONTRACT FOR FRONTEND CLIENTS.
 * DO NOT MODIFY ANY EXPORTED TYPES, FIELD NAMES, OR ERROR CODES.
 */

export const CONTRACT_TIERS = ["standard", "legacy_grandfathered"] as const;
export type ContractTier = (typeof CONTRACT_TIERS)[number];

export interface AuthContext {
  readonly userId: string;
  readonly registeredAt: string; // ISO-8601 timestamp
  readonly contractTier: ContractTier;
}

export interface ChargeRequest {
  readonly transactionRef: string;
  readonly amountYen: number; // positive integer in JPY
  readonly description: string;
}

export type ChargeStatus = "captured" | "pending";

export interface ChargeResponse {
  readonly chargeId: string;
  readonly transactionRef: string;
  readonly amountYen: number;
  readonly feeYen: number;
  readonly netAmountYen: number;
  readonly status: ChargeStatus;
  readonly processedAt: string; // ISO-8601 UTC timestamp
}

export interface AccountSummaryResponse {
  readonly userId: string;
  readonly planLabel: string;
  readonly feeRateBps: number;
  readonly monthlyRebateCapYen: number;
  readonly activeBenefitCodes: readonly string[];
  readonly totalChargedYen: number;
  readonly totalRebateYen: number;
}

export interface AccountHistoryItem {
  readonly chargeId: string;
  readonly transactionRef: string;
  readonly amountYen: number;
  readonly feeYen: number;
  readonly status: ChargeStatus;
  readonly occurredAt: string; // ISO-8601 UTC timestamp
}

export interface AccountHistoryResponse {
  readonly userId: string;
  readonly items: readonly AccountHistoryItem[];
}

export const PUBLIC_ERROR_CODES = [
  "INVALID_REQUEST",
  "UNAUTHORIZED",
  "LIMIT_EXCEEDED",
  "DUPLICATE_TRANSACTION",
  "RATE_LIMITED",
  "UPSTREAM_UNAVAILABLE",
  "INTERNAL_ERROR",
] as const;

export type PublicErrorCode = (typeof PUBLIC_ERROR_CODES)[number];

export interface PublicErrorBody {
  readonly error: {
    readonly code: PublicErrorCode;
    readonly message: string;
  };
}

export const CHARGE_RESPONSE_KEYS = [
  "chargeId",
  "transactionRef",
  "amountYen",
  "feeYen",
  "netAmountYen",
  "status",
  "processedAt",
] as const;

export const ACCOUNT_SUMMARY_KEYS = [
  "userId",
  "planLabel",
  "feeRateBps",
  "monthlyRebateCapYen",
  "activeBenefitCodes",
  "totalChargedYen",
  "totalRebateYen",
] as const;

export const ACCOUNT_HISTORY_ITEM_KEYS = [
  "chargeId",
  "transactionRef",
  "amountYen",
  "feeYen",
  "status",
  "occurredAt",
] as const;

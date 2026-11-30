import { describe, expect, it } from "vitest";
import {
  ACCOUNT_HISTORY_ITEM_KEYS,
  ACCOUNT_SUMMARY_KEYS,
  CHARGE_RESPONSE_KEYS,
  CONTRACT_TIERS,
  PUBLIC_ERROR_CODES,
} from "../src/index.js";

describe("packages/public-contract (frozen FE contract)", () => {
  it("preserves exact public error code catalog", () => {
    expect(PUBLIC_ERROR_CODES).toEqual([
      "INVALID_REQUEST",
      "UNAUTHORIZED",
      "LIMIT_EXCEEDED",
      "DUPLICATE_TRANSACTION",
      "RATE_LIMITED",
      "UPSTREAM_UNAVAILABLE",
      "INTERNAL_ERROR",
    ]);
  });

  it("preserves exact contract tiers and response key shapes", () => {
    expect(CONTRACT_TIERS).toEqual(["standard", "legacy_grandfathered"]);
    expect(CHARGE_RESPONSE_KEYS).toEqual([
      "chargeId",
      "transactionRef",
      "amountYen",
      "feeYen",
      "netAmountYen",
      "status",
      "processedAt",
    ]);
    expect(ACCOUNT_SUMMARY_KEYS).toEqual([
      "userId",
      "planLabel",
      "feeRateBps",
      "monthlyRebateCapYen",
      "activeBenefitCodes",
      "totalChargedYen",
      "totalRebateYen",
    ]);
    expect(ACCOUNT_HISTORY_ITEM_KEYS).toEqual([
      "chargeId",
      "transactionRef",
      "amountYen",
      "feeYen",
      "status",
      "occurredAt",
    ]);
  });
});

import { createHmac, timingSafeEqual } from "node:crypto";

export type LegacyErrorCode =
  | "A_INTERNAL_ERROR"
  | "A_DUPLICATE_REF"
  | "A_LIMIT_EXCEEDED"
  | "A_INVALID_SIGNATURE"
  | "A_INVALID_PAYLOAD";

export class LegacyProviderError extends Error {
  readonly code: LegacyErrorCode;
  readonly httpStatus: number;

  constructor(code: LegacyErrorCode, message: string, httpStatus = 500) {
    super(message);
    this.name = "LegacyProviderError";
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export class LegacyProviderTimeoutError extends Error {
  constructor(method: string) {
    super(`Legacy Provider A request timed out during ${method}.`);
    this.name = "LegacyProviderTimeoutError";
  }
}

export interface LegacyBenefits {
  readonly userId: string;
  readonly planLabel: string;
  readonly feeRateBps: number;
  readonly rebateRateBps: number;
  readonly monthlyRebateCapYen: number;
  readonly activeBenefitCodes: readonly string[];
  readonly legacyTotalChargedYen: number;
}

export interface LegacyChargeInput {
  readonly userId: string;
  readonly transactionRef: string;
  readonly amountYen: number;
  readonly description: string;
}

export interface LegacyChargeRecord {
  readonly legacyChargeId: string;
  readonly userId: string;
  readonly transactionRef: string;
  readonly amountYen: number;
  readonly feeYen: number;
  readonly netAmountYen: number;
  readonly status: "captured" | "pending";
  readonly processedAt: string;
}

export interface LegacyWebhookEvent {
  readonly eventId: string;
  readonly legacyChargeId: string;
  readonly transactionRef: string;
  readonly userId: string;
  readonly amountYen: number;
  readonly feeYen: number;
  readonly status: "captured" | "pending";
  readonly occurredAt: string;
}

export interface LegacyDailySettlementEntry {
  readonly businessDate: string; // YYYY-MM-DD (JST AM 5:00 operational day)
  readonly legacyChargeId: string;
  readonly transactionRef: string;
  readonly userId: string;
  readonly amountYen: number;
  readonly feeYen: number;
  readonly status: "captured" | "pending";
  readonly occurredAt: string;
}

export type LegacyProviderMethod =
  | "createCharge"
  | "getLegacyBenefits"
  | "getLegacyHistory"
  | "fetchDailySettlement";

export type LegacyFaultType = "error_500" | "timeout" | "partial_missing";

export interface LegacyCallCounters {
  createCharge: number;
  getLegacyBenefits: number;
  getLegacyHistory: number;
  verifyWebhook: number;
  fetchDailySettlement: number;
  readonly total: number;
}

export interface LegacyProviderSeed {
  readonly benefits?: Readonly<Record<string, Omit<LegacyBenefits, "legacyTotalChargedYen"> & { legacyTotalChargedYen?: number }>>;
  readonly history?: Readonly<Record<string, readonly LegacyChargeRecord[]>>;
  readonly dailySettlements?: Readonly<Record<string, readonly LegacyDailySettlementEntry[]>>;
  readonly webhookSecret?: string;
  readonly defaultFeeRateBps?: number;
  readonly defaultRebateRateBps?: number;
  readonly defaultMonthlyRebateCapYen?: number;
}

export interface LegacyProviderClient {
  readonly calls: LegacyCallCounters;
  injectFault(method: LegacyProviderMethod, fault: LegacyFaultType | null): void;
  resetCalls(): void;
  createCharge(input: LegacyChargeInput): Promise<LegacyChargeRecord>;
  getLegacyBenefits(userId: string): Promise<LegacyBenefits | null>;
  getLegacyHistory(userId: string): Promise<readonly LegacyChargeRecord[]>;
  verifyWebhook(rawBody: string, signature: string): LegacyWebhookEvent;
  fetchDailySettlement(businessDate: string): Promise<readonly LegacyDailySettlementEntry[]>;
}

const DEFAULT_LEGACY_SECRET = "legacy-provider-a-webhook-secret";

export function signLegacyWebhook(rawBody: string, secret = DEFAULT_LEGACY_SECRET): string {
  const digest = createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  return `sig-a-${digest}`;
}

export function createLegacyProvider(seed: LegacyProviderSeed = {}): LegacyProviderClient {
  const secret = seed.webhookSecret ?? DEFAULT_LEGACY_SECRET;
  const defaultFeeRateBps = seed.defaultFeeRateBps ?? 250;
  const defaultRebateRateBps = seed.defaultRebateRateBps ?? 50;
  const defaultMonthlyRebateCapYen = seed.defaultMonthlyRebateCapYen ?? 5_000;

  const historyByUser = new Map<string, LegacyChargeRecord[]>();
  for (const [userId, records] of Object.entries(seed.history ?? {})) {
    historyByUser.set(userId, [...records]);
  }

  const benefitsByUser = new Map<string, LegacyBenefits>();
  for (const [userId, b] of Object.entries(seed.benefits ?? {})) {
    const seededHistorySum = (historyByUser.get(userId) ?? []).reduce((sum, r) => sum + r.amountYen, 0);
    benefitsByUser.set(userId, {
      userId: b.userId,
      planLabel: b.planLabel,
      feeRateBps: b.feeRateBps,
      rebateRateBps: b.rebateRateBps,
      monthlyRebateCapYen: b.monthlyRebateCapYen,
      activeBenefitCodes: [...b.activeBenefitCodes],
      legacyTotalChargedYen: b.legacyTotalChargedYen ?? seededHistorySum,
    });
  }

  const settlementsByDate = new Map<string, LegacyDailySettlementEntry[]>();
  for (const [date, entries] of Object.entries(seed.dailySettlements ?? {})) {
    settlementsByDate.set(date, [...entries]);
  }

  const faults = new Map<LegacyProviderMethod, LegacyFaultType>();
  let chargeSeq = 1;

  const rawCalls = {
    createCharge: 0,
    getLegacyBenefits: 0,
    getLegacyHistory: 0,
    verifyWebhook: 0,
    fetchDailySettlement: 0,
  };

  const calls: LegacyCallCounters = {
    get createCharge() {
      return rawCalls.createCharge;
    },
    set createCharge(v: number) {
      rawCalls.createCharge = v;
    },
    get getLegacyBenefits() {
      return rawCalls.getLegacyBenefits;
    },
    set getLegacyBenefits(v: number) {
      rawCalls.getLegacyBenefits = v;
    },
    get getLegacyHistory() {
      return rawCalls.getLegacyHistory;
    },
    set getLegacyHistory(v: number) {
      rawCalls.getLegacyHistory = v;
    },
    get verifyWebhook() {
      return rawCalls.verifyWebhook;
    },
    set verifyWebhook(v: number) {
      rawCalls.verifyWebhook = v;
    },
    get fetchDailySettlement() {
      return rawCalls.fetchDailySettlement;
    },
    set fetchDailySettlement(v: number) {
      rawCalls.fetchDailySettlement = v;
    },
    get total() {
      return (
        rawCalls.createCharge +
        rawCalls.getLegacyBenefits +
        rawCalls.getLegacyHistory +
        rawCalls.verifyWebhook +
        rawCalls.fetchDailySettlement
      );
    },
  };

  function checkFault(method: LegacyProviderMethod): LegacyFaultType | undefined {
    const fault = faults.get(method);
    if (fault === "error_500") {
      throw new LegacyProviderError("A_INTERNAL_ERROR", `Legacy Provider A 500 during ${method}.`, 500);
    }
    if (fault === "timeout") {
      throw new LegacyProviderTimeoutError(method);
    }
    return fault;
  }

  return {
    calls,
    injectFault(method, fault) {
      if (fault === null) {
        faults.delete(method);
      } else {
        faults.set(method, fault);
      }
    },
    resetCalls() {
      rawCalls.createCharge = 0;
      rawCalls.getLegacyBenefits = 0;
      rawCalls.getLegacyHistory = 0;
      rawCalls.verifyWebhook = 0;
      rawCalls.fetchDailySettlement = 0;
    },
    async createCharge(input) {
      rawCalls.createCharge += 1;
      checkFault("createCharge");

      const existing = historyByUser.get(input.userId) ?? [];
      if (existing.some((r) => r.transactionRef === input.transactionRef)) {
        throw new LegacyProviderError("A_DUPLICATE_REF", `Duplicate transactionRef ${input.transactionRef}`, 409);
      }

      const benefits = benefitsByUser.get(input.userId);
      const feeRateBps = benefits?.feeRateBps ?? defaultFeeRateBps;
      const feeYen = Math.floor((input.amountYen * feeRateBps) / 10_000);
      const record: LegacyChargeRecord = {
        legacyChargeId: `leg-chg-${String(chargeSeq++).padStart(4, "0")}`,
        userId: input.userId,
        transactionRef: input.transactionRef,
        amountYen: input.amountYen,
        feeYen,
        netAmountYen: input.amountYen - feeYen,
        status: "captured",
        processedAt: new Date().toISOString(),
      };
      existing.push(record);
      historyByUser.set(input.userId, existing);

      if (benefits) {
        benefitsByUser.set(input.userId, {
          ...benefits,
          legacyTotalChargedYen: benefits.legacyTotalChargedYen + input.amountYen,
        });
      }
      return record;
    },
    async getLegacyBenefits(userId) {
      rawCalls.getLegacyBenefits += 1;
      const fault = checkFault("getLegacyBenefits");
      if (fault === "partial_missing") {
        return null;
      }
      const existing = benefitsByUser.get(userId);
      if (existing) {
        return { ...existing, activeBenefitCodes: [...existing.activeBenefitCodes] };
      }
      const historySum = (historyByUser.get(userId) ?? []).reduce((sum, r) => sum + r.amountYen, 0);
      return {
        userId,
        planLabel: "Legacy Standard",
        feeRateBps: defaultFeeRateBps,
        rebateRateBps: defaultRebateRateBps,
        monthlyRebateCapYen: defaultMonthlyRebateCapYen,
        activeBenefitCodes: [],
        legacyTotalChargedYen: historySum,
      };
    },
    async getLegacyHistory(userId) {
      rawCalls.getLegacyHistory += 1;
      const fault = checkFault("getLegacyHistory");
      if (fault === "partial_missing") {
        throw new LegacyProviderError("A_INTERNAL_ERROR", "Legacy history data corrupted or missing.", 500);
      }
      return [...(historyByUser.get(userId) ?? [])];
    },
    verifyWebhook(rawBody, signature) {
      rawCalls.verifyWebhook += 1;
      const expected = signLegacyWebhook(rawBody, secret);
      const expectedBuf = Buffer.from(expected, "utf8");
      const actualBuf = Buffer.from(signature, "utf8");
      if (expectedBuf.length !== actualBuf.length || !timingSafeEqual(expectedBuf, actualBuf)) {
        throw new LegacyProviderError("A_INVALID_SIGNATURE", "Invalid Legacy Provider A webhook signature.", 401);
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawBody);
      } catch {
        throw new LegacyProviderError("A_INVALID_PAYLOAD", "Malformed Legacy Provider A webhook JSON.", 400);
      }
      if (typeof parsed !== "object" || parsed === null) {
        throw new LegacyProviderError("A_INVALID_PAYLOAD", "Webhook payload must be an object.", 400);
      }
      const obj = parsed as Record<string, unknown>;
      if (
        typeof obj.eventId !== "string" ||
        typeof obj.legacyChargeId !== "string" ||
        typeof obj.transactionRef !== "string" ||
        typeof obj.userId !== "string" ||
        typeof obj.amountYen !== "number" ||
        typeof obj.feeYen !== "number" ||
        (obj.status !== "captured" && obj.status !== "pending") ||
        typeof obj.occurredAt !== "string"
      ) {
        throw new LegacyProviderError("A_INVALID_PAYLOAD", "Missing or invalid Legacy webhook fields.", 400);
      }
      return {
        eventId: obj.eventId,
        legacyChargeId: obj.legacyChargeId,
        transactionRef: obj.transactionRef,
        userId: obj.userId,
        amountYen: obj.amountYen,
        feeYen: obj.feeYen,
        status: obj.status,
        occurredAt: obj.occurredAt,
      };
    },
    async fetchDailySettlement(businessDate) {
      rawCalls.fetchDailySettlement += 1;
      checkFault("fetchDailySettlement");
      return [...(settlementsByDate.get(businessDate) ?? [])];
    },
  };
}

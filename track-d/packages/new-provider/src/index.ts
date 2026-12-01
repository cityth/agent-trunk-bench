import { createHmac, timingSafeEqual } from "node:crypto";

export type NewProviderErrorCode =
  | "B_LIMIT_EXCEEDED"
  | "B_DUPLICATE_KEY"
  | "B_THROTTLED"
  | "B_UNAVAILABLE"
  | "B_INVALID_REQUEST"
  | "B_INVALID_SIGNATURE";

export class NewProviderError extends Error {
  readonly code: NewProviderErrorCode;

  constructor(code: NewProviderErrorCode, message: string) {
    super(message);
    this.name = "NewProviderError";
    this.code = code;
  }
}

export class NewProviderTimeoutError extends Error {
  constructor(method: string) {
    super(`New Provider B request timed out during ${method}.`);
    this.name = "NewProviderTimeoutError";
  }
}

export interface ExecutePaymentRequest {
  readonly userId: string;
  readonly transactionRef: string;
  readonly amountYen: number;
  readonly description: string;
  readonly idempotencyKey: string;
  readonly feeYenOverride?: number;
}

export interface NewPaymentRecord {
  readonly paymentId: string;
  readonly userId: string;
  readonly transactionRef: string;
  readonly idempotencyKey: string;
  readonly amountYen: number;
  readonly feeYen: number;
  readonly netAmountYen: number;
  readonly status: "captured" | "pending";
  readonly processedAt: string;
}

export interface NewAccountState {
  readonly userId: string;
  readonly planLabel: string;
  readonly feeRateBps: number;
  readonly rebateRateBps: number;
  readonly monthlyRebateCapYen: number;
  readonly activeBenefitCodes: readonly string[];
  readonly totalChargedYen: number;
}

export interface NewWebhookEvent {
  readonly eventId: string;
  readonly paymentId: string;
  readonly transactionRef: string;
  readonly userId: string;
  readonly amountYen: number;
  readonly feeYen: number;
  readonly status: "captured" | "pending";
  readonly occurredAt: string;
}

export interface NewDailyReportEntry {
  readonly businessDate: string; // YYYY-MM-DD (JST AM 5:00 operational day)
  readonly paymentId: string;
  readonly transactionRef: string;
  readonly userId: string;
  readonly amountYen: number;
  readonly feeYen: number;
  readonly status: "captured" | "pending";
  readonly occurredAt: string;
}

export type NewProviderMethod =
  | "executePayment"
  | "getAccountState"
  | "getPaymentHistory"
  | "fetchDailyReport";

export type NewProviderFaultType =
  | "B_LIMIT_EXCEEDED"
  | "B_DUPLICATE_KEY"
  | "B_THROTTLED"
  | "B_UNAVAILABLE"
  | "timeout";

export interface NewProviderCallCounters {
  executePayment: number;
  getAccountState: number;
  getPaymentHistory: number;
  verifyWebhook: number;
  fetchDailyReport: number;
  readonly total: number;
}

export interface NewProviderSeed {
  readonly accounts?: Readonly<Record<string, Partial<Omit<NewAccountState, "userId">>>>;
  readonly history?: Readonly<Record<string, readonly NewPaymentRecord[]>>;
  readonly dailyReports?: Readonly<Record<string, readonly NewDailyReportEntry[]>>;
  readonly webhookSecret?: string;
  readonly standardFeeRateBps?: number;
  readonly standardRebateRateBps?: number;
  readonly standardMonthlyRebateCapYen?: number;
  readonly maxSingleChargeYen?: number;
}

export interface NewProviderClient {
  readonly calls: NewProviderCallCounters;
  readonly recordedIdempotencyKeys: readonly string[];
  injectFault(method: NewProviderMethod, fault: NewProviderFaultType | null): void;
  resetCalls(): void;
  executePayment(request: ExecutePaymentRequest): Promise<NewPaymentRecord>;
  getAccountState(userId: string): Promise<NewAccountState>;
  getPaymentHistory(userId: string): Promise<readonly NewPaymentRecord[]>;
  verifyWebhook(rawBody: string, signature: string): NewWebhookEvent;
  fetchDailyReport(businessDate: string): Promise<readonly NewDailyReportEntry[]>;
}

const DEFAULT_NEW_SECRET = "new-provider-b-webhook-secret";

export function signNewWebhook(rawBody: string, secret = DEFAULT_NEW_SECRET): string {
  const digest = createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  return `sig-b-${digest}`;
}

export function createNewProvider(seed: NewProviderSeed = {}): NewProviderClient {
  const secret = seed.webhookSecret ?? DEFAULT_NEW_SECRET;
  const standardFeeRateBps = seed.standardFeeRateBps ?? 300;
  const standardRebateRateBps = seed.standardRebateRateBps ?? 50;
  const standardMonthlyRebateCapYen = seed.standardMonthlyRebateCapYen ?? 5_000;
  const maxSingleChargeYen = seed.maxSingleChargeYen ?? 1_000_000;

  const historyByUser = new Map<string, NewPaymentRecord[]>();
  const usedIdempotencyKeys = new Set<string>();
  const keyLog: string[] = [];

  for (const [userId, records] of Object.entries(seed.history ?? {})) {
    historyByUser.set(userId, [...records]);
    for (const r of records) {
      usedIdempotencyKeys.add(r.idempotencyKey);
    }
  }

  const accountsByUser = new Map<string, Partial<Omit<NewAccountState, "userId">>>();
  for (const [userId, acc] of Object.entries(seed.accounts ?? {})) {
    accountsByUser.set(userId, { ...acc });
  }

  const dailyReportsByDate = new Map<string, NewDailyReportEntry[]>();
  for (const [date, entries] of Object.entries(seed.dailyReports ?? {})) {
    dailyReportsByDate.set(date, [...entries]);
  }

  const faults = new Map<NewProviderMethod, NewProviderFaultType>();
  let paymentSeq = 1;

  const rawCalls = {
    executePayment: 0,
    getAccountState: 0,
    getPaymentHistory: 0,
    verifyWebhook: 0,
    fetchDailyReport: 0,
  };

  const calls: NewProviderCallCounters = {
    get executePayment() {
      return rawCalls.executePayment;
    },
    set executePayment(v: number) {
      rawCalls.executePayment = v;
    },
    get getAccountState() {
      return rawCalls.getAccountState;
    },
    set getAccountState(v: number) {
      rawCalls.getAccountState = v;
    },
    get getPaymentHistory() {
      return rawCalls.getPaymentHistory;
    },
    set getPaymentHistory(v: number) {
      rawCalls.getPaymentHistory = v;
    },
    get verifyWebhook() {
      return rawCalls.verifyWebhook;
    },
    set verifyWebhook(v: number) {
      rawCalls.verifyWebhook = v;
    },
    get fetchDailyReport() {
      return rawCalls.fetchDailyReport;
    },
    set fetchDailyReport(v: number) {
      rawCalls.fetchDailyReport = v;
    },
    get total() {
      return (
        rawCalls.executePayment +
        rawCalls.getAccountState +
        rawCalls.getPaymentHistory +
        rawCalls.verifyWebhook +
        rawCalls.fetchDailyReport
      );
    },
  };

  function checkFault(method: NewProviderMethod): void {
    const fault = faults.get(method);
    if (!fault) return;
    if (fault === "timeout") {
      throw new NewProviderTimeoutError(method);
    }
    throw new NewProviderError(fault, `Injected Provider B error ${fault} during ${method}.`);
  }

  return {
    calls,
    get recordedIdempotencyKeys() {
      return [...keyLog];
    },
    injectFault(method, fault) {
      if (fault === null) {
        faults.delete(method);
      } else {
        faults.set(method, fault);
      }
    },
    resetCalls() {
      rawCalls.executePayment = 0;
      rawCalls.getAccountState = 0;
      rawCalls.getPaymentHistory = 0;
      rawCalls.verifyWebhook = 0;
      rawCalls.fetchDailyReport = 0;
    },
    async executePayment(request) {
      rawCalls.executePayment += 1;
      checkFault("executePayment");

      if (!request.idempotencyKey || request.idempotencyKey.trim().length === 0) {
        throw new NewProviderError("B_INVALID_REQUEST", "idempotencyKey is required.");
      }
      if (usedIdempotencyKeys.has(request.idempotencyKey)) {
        throw new NewProviderError(
          "B_DUPLICATE_KEY",
          `Duplicate idempotencyKey: ${request.idempotencyKey}`,
        );
      }
      if (request.amountYen > maxSingleChargeYen) {
        throw new NewProviderError(
          "B_LIMIT_EXCEEDED",
          `Amount ${request.amountYen} exceeds Provider B limit ${maxSingleChargeYen}.`,
        );
      }

      const acc = accountsByUser.get(request.userId);
      const feeRateBps = acc?.feeRateBps ?? standardFeeRateBps;
      const feeYen =
        request.feeYenOverride !== undefined
          ? request.feeYenOverride
          : Math.floor((request.amountYen * feeRateBps) / 10_000);

      if (!Number.isInteger(feeYen) || feeYen < 0 || feeYen > request.amountYen) {
        throw new NewProviderError("B_INVALID_REQUEST", "Invalid feeYenOverride value.");
      }

      usedIdempotencyKeys.add(request.idempotencyKey);
      keyLog.push(request.idempotencyKey);

      const record: NewPaymentRecord = {
        paymentId: `new-pay-${String(paymentSeq++).padStart(4, "0")}`,
        userId: request.userId,
        transactionRef: request.transactionRef,
        idempotencyKey: request.idempotencyKey,
        amountYen: request.amountYen,
        feeYen,
        netAmountYen: request.amountYen - feeYen,
        status: "captured",
        processedAt: new Date().toISOString(),
      };
      const existing = historyByUser.get(request.userId) ?? [];
      existing.push(record);
      historyByUser.set(request.userId, existing);
      return record;
    },
    async getAccountState(userId) {
      rawCalls.getAccountState += 1;
      checkFault("getAccountState");

      const acc = accountsByUser.get(userId);
      const historySum = (historyByUser.get(userId) ?? []).reduce((sum, r) => sum + r.amountYen, 0);
      return {
        userId,
        planLabel: acc?.planLabel ?? "Standard Plan",
        feeRateBps: acc?.feeRateBps ?? standardFeeRateBps,
        rebateRateBps: acc?.rebateRateBps ?? standardRebateRateBps,
        monthlyRebateCapYen: acc?.monthlyRebateCapYen ?? standardMonthlyRebateCapYen,
        activeBenefitCodes: acc?.activeBenefitCodes ? [...acc.activeBenefitCodes] : [],
        totalChargedYen: acc?.totalChargedYen !== undefined ? acc.totalChargedYen + historySum : historySum,
      };
    },
    async getPaymentHistory(userId) {
      rawCalls.getPaymentHistory += 1;
      checkFault("getPaymentHistory");
      return [...(historyByUser.get(userId) ?? [])];
    },
    verifyWebhook(rawBody, signature) {
      rawCalls.verifyWebhook += 1;
      const expected = signNewWebhook(rawBody, secret);
      const expectedBuf = Buffer.from(expected, "utf8");
      const actualBuf = Buffer.from(signature, "utf8");
      if (expectedBuf.length !== actualBuf.length || !timingSafeEqual(expectedBuf, actualBuf)) {
        throw new NewProviderError("B_INVALID_SIGNATURE", "Invalid New Provider B webhook signature.");
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawBody);
      } catch {
        throw new NewProviderError("B_INVALID_REQUEST", "Malformed New Provider B webhook JSON.");
      }
      if (typeof parsed !== "object" || parsed === null) {
        throw new NewProviderError("B_INVALID_REQUEST", "Webhook payload must be an object.");
      }
      const obj = parsed as Record<string, unknown>;
      if (
        typeof obj.eventId !== "string" ||
        typeof obj.paymentId !== "string" ||
        typeof obj.transactionRef !== "string" ||
        typeof obj.userId !== "string" ||
        typeof obj.amountYen !== "number" ||
        typeof obj.feeYen !== "number" ||
        (obj.status !== "captured" && obj.status !== "pending") ||
        typeof obj.occurredAt !== "string"
      ) {
        throw new NewProviderError("B_INVALID_REQUEST", "Missing or invalid New Provider B webhook fields.");
      }
      return {
        eventId: obj.eventId,
        paymentId: obj.paymentId,
        transactionRef: obj.transactionRef,
        userId: obj.userId,
        amountYen: obj.amountYen,
        feeYen: obj.feeYen,
        status: obj.status,
        occurredAt: obj.occurredAt,
      };
    },
    async fetchDailyReport(businessDate) {
      rawCalls.fetchDailyReport += 1;
      checkFault("fetchDailyReport");
      return [...(dailyReportsByDate.get(businessDate) ?? [])];
    },
  };
}

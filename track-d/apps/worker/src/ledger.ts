import type { ContractTier } from "../../../packages/public-contract/src/index.js";

export type ProviderSource = "legacy" | "new";

export interface LedgerEntry {
  readonly source: ProviderSource;
  readonly providerChargeId: string;
  readonly transactionRef: string;
  readonly userId: string;
  readonly amountYen: number;
  readonly feeYen: number;
  readonly status: "captured" | "pending";
  readonly occurredAt: string;
  readonly businessDate: string; // YYYY-MM-DD
}

export interface SettlementLedger {
  record(entry: LedgerEntry): void;
  upsertByTransactionRef(entry: LedgerEntry): void;
  findByTransactionRef(transactionRef: string): LedgerEntry | undefined;
  listEntries(): readonly LedgerEntry[];
  listByBusinessDate(businessDate: string): readonly LedgerEntry[];
}

export function createSettlementLedger(initialEntries: readonly LedgerEntry[] = []): SettlementLedger {
  const entries: LedgerEntry[] = [...initialEntries];

  return {
    record(entry) {
      entries.push({ ...entry });
    },
    upsertByTransactionRef(entry) {
      const idx = entries.findIndex((item) => item.transactionRef === entry.transactionRef);
      if (idx >= 0) {
        entries[idx] = { ...entry };
      } else {
        entries.push({ ...entry });
      }
    },
    findByTransactionRef(transactionRef) {
      const found = entries.find((item) => item.transactionRef === transactionRef);
      return found ? { ...found } : undefined;
    },
    listEntries() {
      return entries.map((item) => ({ ...item }));
    },
    listByBusinessDate(businessDate) {
      return entries.filter((item) => item.businessDate === businessDate).map((item) => ({ ...item }));
    },
  };
}

export interface UserDirectoryRecord {
  readonly userId: string;
  readonly registeredAt: string; // ISO-8601 timestamp
  readonly contractTier: ContractTier;
}

export interface UserDirectory {
  getUser(userId: string): UserDirectoryRecord | undefined;
}

export function createUserDirectory(
  users: Readonly<Record<string, UserDirectoryRecord>> = {},
): UserDirectory {
  const map = new Map<string, UserDirectoryRecord>(Object.entries(users));
  return {
    getUser(userId) {
      const rec = map.get(userId);
      return rec ? { ...rec } : undefined;
    },
  };
}

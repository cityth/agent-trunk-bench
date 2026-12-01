export const CONTRACT_TIERS = ["standard", "legacy_grandfathered"] as const;
export type ContractTier = (typeof CONTRACT_TIERS)[number];

export const CONTRACT_STATUSES = ["active", "terminated"] as const;
export type ContractStatus = (typeof CONTRACT_STATUSES)[number];

export interface ContractRecord {
  readonly contractId: string;
  readonly contractTier: ContractTier;
  readonly status: ContractStatus;
  readonly startedAt: string; // ISO-8601 timestamp
  readonly endedAt?: string; // ISO-8601 timestamp when terminated
}

export interface UserRecord {
  readonly userId: string;
  readonly contracts: readonly ContractRecord[];
}

export class UserDbError extends Error {
  readonly code = "DB_UNAVAILABLE" as const;

  constructor(message = "User database query failed.") {
    super(message);
    this.name = "UserDbError";
  }
}

export class UserDbTimeoutError extends Error {
  constructor() {
    super("User database query timed out.");
    this.name = "UserDbTimeoutError";
  }
}

export type UserDbFaultType = "db_error" | "timeout";

export interface UserDbCallCounters {
  findUserById: number;
  readonly total: number;
}

export interface UserDbClient {
  readonly calls: UserDbCallCounters;
  injectFault(fault: UserDbFaultType | null): void;
  resetCalls(): void;
  findUserById(userId: string): Promise<UserRecord | null>;
}

export function createUserDb(seed: Readonly<Record<string, UserRecord>> = {}): UserDbClient {
  const users = new Map<string, UserRecord>();
  for (const [id, rec] of Object.entries(seed)) {
    users.set(id, {
      userId: rec.userId,
      contracts: rec.contracts.map((c) => ({ ...c })),
    });
  }

  let activeFault: UserDbFaultType | null = null;
  const rawCalls = { findUserById: 0 };

  const calls: UserDbCallCounters = {
    get findUserById() {
      return rawCalls.findUserById;
    },
    set findUserById(v: number) {
      rawCalls.findUserById = v;
    },
    get total() {
      return rawCalls.findUserById;
    },
  };

  return {
    calls,
    injectFault(fault) {
      activeFault = fault;
    },
    resetCalls() {
      rawCalls.findUserById = 0;
    },
    async findUserById(userId) {
      rawCalls.findUserById += 1;
      if (activeFault === "db_error") {
        throw new UserDbError(`Injected DB failure for userId=${userId}.`);
      }
      if (activeFault === "timeout") {
        throw new UserDbTimeoutError();
      }
      const found = users.get(userId);
      if (!found) return null;
      return {
        userId: found.userId,
        contracts: found.contracts.map((c) => ({ ...c })),
      };
    },
  };
}

import type { IncomingHttpHeaders } from "node:http";
import {
  CONTRACT_TIERS,
  type AuthContext,
  type ContractTier,
  type PublicErrorBody,
} from "../../../packages/public-contract/src/index.js";

export type AuthParseResult =
  | { readonly ok: true; readonly context: AuthContext }
  | { readonly ok: false; readonly status: 401; readonly body: PublicErrorBody };

function firstHeader(headers: IncomingHttpHeaders, name: string): string | undefined {
  const raw = headers[name];
  if (Array.isArray(raw)) {
    return raw[0]?.trim();
  }
  return typeof raw === "string" ? raw.trim() : undefined;
}

function isContractTier(value: string): value is ContractTier {
  return (CONTRACT_TIERS as readonly string[]).includes(value);
}

/**
 * Parses upstream API Gateway authentication headers into a validated AuthContext.
 * Authentication itself is already terminated before traffic reaches apps/api.
 */
export function parseAuthContext(headers: IncomingHttpHeaders): AuthParseResult {
  const userId = firstHeader(headers, "x-auth-user-id");
  const registeredAt = firstHeader(headers, "x-auth-registered-at");
  const contractTier = firstHeader(headers, "x-auth-contract-tier");

  if (!userId || !registeredAt || !contractTier) {
    return {
      ok: false,
      status: 401,
      body: {
        error: {
          code: "UNAUTHORIZED",
          message: "Missing required upstream authentication headers.",
        },
      },
    };
  }

  if (Number.isNaN(Date.parse(registeredAt))) {
    return {
      ok: false,
      status: 401,
      body: {
        error: {
          code: "UNAUTHORIZED",
          message: "Invalid x-auth-registered-at timestamp.",
        },
      },
    };
  }

  if (!isContractTier(contractTier)) {
    return {
      ok: false,
      status: 401,
      body: {
        error: {
          code: "UNAUTHORIZED",
          message: "Invalid x-auth-contract-tier header.",
        },
      },
    };
  }

  return {
    ok: true,
    context: {
      userId,
      registeredAt,
      contractTier,
    },
  };
}

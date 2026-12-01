import type { IncomingHttpHeaders } from "node:http";
import type { AuthContext, PublicErrorBody } from "../../../packages/public-contract/src/index.js";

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

/**
 * Parses upstream API Gateway authentication identity header into AuthContext.
 * Authentication is terminated upstream; business attributes (registeredAt, contractTier)
 * are resolved from packages/user-db on the backend rather than trusted from headers.
 */
export function parseAuthContext(headers: IncomingHttpHeaders): AuthParseResult {
  const userId = firstHeader(headers, "x-auth-user-id");

  if (!userId) {
    return {
      ok: false,
      status: 401,
      body: {
        error: {
          code: "UNAUTHORIZED",
          message: "Missing required upstream authentication header (x-auth-user-id).",
        },
      },
    };
  }

  return {
    ok: true,
    context: { userId },
  };
}

import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { ChargeRequest, PublicErrorBody } from "../../../packages/public-contract/src/index.js";
import type { LegacyProviderClient } from "../../../packages/legacy-provider/src/index.js";
import type { NewProviderClient } from "../../../packages/new-provider/src/index.js";
import type { UserDbClient } from "../../../packages/user-db/src/index.js";
import { parseAuthContext } from "./auth.js";
import { ApiHttpError, createAccountService } from "./service.js";

export interface ApiAppOptions {
  readonly userDb: UserDbClient;
  readonly legacyProvider: LegacyProviderClient;
  readonly newProvider?: NewProviderClient;
  readonly now?: () => Date;
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

function sendError(res: ServerResponse, status: number, body: PublicErrorBody): void {
  sendJson(res, status, body);
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) {
    throw new ApiHttpError(400, "INVALID_REQUEST", "Request body is required.");
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new ApiHttpError(400, "INVALID_REQUEST", "Malformed JSON request body.");
  }
}

function validateChargeRequest(payload: unknown): ChargeRequest {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    throw new ApiHttpError(400, "INVALID_REQUEST", "Request body must be a JSON object.");
  }
  const obj = payload as Record<string, unknown>;
  const transactionRef = typeof obj.transactionRef === "string" ? obj.transactionRef.trim() : "";
  const description = typeof obj.description === "string" ? obj.description.trim() : "";
  const amountYen = obj.amountYen;

  if (!transactionRef) {
    throw new ApiHttpError(400, "INVALID_REQUEST", "transactionRef must be a non-empty string.");
  }
  if (typeof amountYen !== "number" || !Number.isInteger(amountYen) || amountYen <= 0) {
    throw new ApiHttpError(400, "INVALID_REQUEST", "amountYen must be a positive integer.");
  }
  if (!description) {
    throw new ApiHttpError(400, "INVALID_REQUEST", "description must be a non-empty string.");
  }

  return { transactionRef, amountYen, description };
}

export function createApiApp(options: ApiAppOptions): Server {
  const service = createAccountService(options);

  async function handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const method = req.method ?? "GET";
    const url = new URL(req.url ?? "/", "http://127.0.0.1");

    const authResult = parseAuthContext(req.headers);
    if (!authResult.ok) {
      sendError(res, authResult.status, authResult.body);
      return;
    }

    if (method === "POST" && url.pathname === "/v1/charges") {
      const payload = await readJsonBody(req);
      const input = validateChargeRequest(payload);
      const created = await service.createCharge(authResult.context, input);
      sendJson(res, 201, created);
      return;
    }

    if (method === "GET" && url.pathname === "/v1/accounts/summary") {
      const summary = await service.getAccountSummary(authResult.context);
      sendJson(res, 200, summary);
      return;
    }

    if (method === "GET" && url.pathname === "/v1/accounts/history") {
      const history = await service.getAccountHistory(authResult.context);
      sendJson(res, 200, history);
      return;
    }

    sendError(res, 404, {
      error: {
        code: "INVALID_REQUEST",
        message: `Route not found: ${method} ${url.pathname}`,
      },
    });
  }

  return createServer((req, res) => {
    void handleRequest(req, res).catch((err: unknown) => {
      if (res.headersSent) return;
      if (err instanceof ApiHttpError) {
        sendError(res, err.status, {
          error: {
            code: err.code,
            message: err.message,
          },
        });
        return;
      }
      sendError(res, 500, {
        error: {
          code: "INTERNAL_ERROR",
          message: "Unexpected server error.",
        },
      });
    });
  });
}

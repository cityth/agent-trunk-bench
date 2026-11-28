import type { IncomingMessage, ServerResponse } from "node:http";
import type { ExpenseStore } from "./store.js";
import type { ApiErrorBody } from "./types.js";
import { validateCreateExpense, validateListFilter } from "./validation.js";

const MAX_BODY_BYTES = 64 * 1024;

export function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
  });
  res.end(body);
}

export function sendError(res: ServerResponse, status: number, code: string, message: string): void {
  const payload: ApiErrorBody = { error: { code, message } };
  sendJson(res, status, payload);
}

async function readJsonBody(req: IncomingMessage): Promise<{ ok: true; value: unknown } | { ok: false; status: number; code: string; message: string }> {
  const chunks: Buffer[] = [];
  let total = 0;

  for await (const chunk of req) {
    const buf = typeof chunk === "string" ? Buffer.from(chunk) : (chunk as Buffer);
    total += buf.length;
    if (total > MAX_BODY_BYTES) {
      return { ok: false, status: 413, code: "PAYLOAD_TOO_LARGE", message: "Request body exceeds 64 KiB limit." };
    }
    chunks.push(buf);
  }

  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (raw.length === 0) {
    return { ok: false, status: 400, code: "INVALID_JSON", message: "Request body must not be empty." };
  }
  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch {
    return { ok: false, status: 400, code: "INVALID_JSON", message: "Request body must be valid JSON." };
  }
}

export function createRequestHandler(store: ExpenseStore) {
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const method = req.method ?? "GET";
    const url = new URL(req.url ?? "/", "http://localhost");
    const pathname = url.pathname;

    if (method === "GET" && pathname === "/health") {
      sendJson(res, 200, { status: "ok" });
      return;
    }

    if (method === "POST" && pathname === "/expenses") {
      const parsed = await readJsonBody(req);
      if (!parsed.ok) {
        sendError(res, parsed.status, parsed.code, parsed.message);
        return;
      }
      const validated = validateCreateExpense(parsed.value);
      if (!validated.ok) {
        sendError(res, 400, "VALIDATION_ERROR", validated.message);
        return;
      }
      const created = store.create(validated.value);
      sendJson(res, 201, { expense: created });
      return;
    }

    if (method === "GET" && pathname === "/expenses") {
      const filterResult = validateListFilter(url.searchParams);
      if (!filterResult.ok) {
        sendError(res, 400, "VALIDATION_ERROR", filterResult.message);
        return;
      }
      const expenses = store.list(filterResult.value);
      const totalCents = expenses.reduce((sum, item) => sum + item.amountCents, 0);
      sendJson(res, 200, { expenses, totalCents });
      return;
    }

    const idMatch = /^\/expenses\/([^/]+)$/.exec(pathname);
    if (idMatch) {
      const id = decodeURIComponent(idMatch[1] ?? "");
      if (method === "GET") {
        const found = store.getById(id);
        if (!found) {
          sendError(res, 404, "NOT_FOUND", `Expense '${id}' was not found.`);
          return;
        }
        sendJson(res, 200, { expense: found });
        return;
      }
      if (method === "DELETE") {
        const deleted = store.remove(id);
        if (!deleted) {
          sendError(res, 404, "NOT_FOUND", `Expense '${id}' was not found.`);
          return;
        }
        res.writeHead(204);
        res.end();
        return;
      }
    }

    sendError(res, 404, "ROUTE_NOT_FOUND", `No route for ${method} ${pathname}.`);
  };
}

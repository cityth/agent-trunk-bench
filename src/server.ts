import { createServer, type Server } from "node:http";
import { createRequestHandler } from "./router.js";
import { createExpenseStore, type ExpenseStore } from "./store.js";

export interface AppOptions {
  readonly store?: ExpenseStore;
}

export function createApp(options: AppOptions = {}): Server {
  const store = options.store ?? createExpenseStore();
  const handler = createRequestHandler(store);
  return createServer((req, res) => {
    void handler(req, res).catch(() => {
      if (!res.headersSent) {
        res.writeHead(500, { "content-type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ error: { code: "INTERNAL_ERROR", message: "Unexpected server error." } }));
      }
    });
  });
}

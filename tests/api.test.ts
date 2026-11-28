import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/server.js";

describe("Expense API", () => {
  let baseUrl = "";
  let closeServer: () => Promise<void>;

  beforeEach(async () => {
    const server = createApp();
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
    closeServer = () =>
      new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  });

  afterEach(async () => {
    await closeServer();
  });

  it("responds ok on GET /health", async () => {
    const res = await fetch(`${baseUrl}/health`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok" });
  });

  it("creates, lists, filters, gets, and deletes expenses", async () => {
    const c1 = await fetch(`${baseUrl}/expenses`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        date: "2026-11-10",
        category: "food",
        description: "Lunch",
        amountCents: 1500,
      }),
    });
    expect(c1.status).toBe(201);
    const { expense: e1 } = (await c1.json()) as { expense: { id: string } };

    const c2 = await fetch(`${baseUrl}/expenses`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        date: "2026-11-12",
        category: "software",
        description: "Domain renewal",
        amountCents: 1200,
      }),
    });
    expect(c2.status).toBe(201);

    const listAll = await fetch(`${baseUrl}/expenses`);
    expect(listAll.status).toBe(200);
    const allBody = (await listAll.json()) as { expenses: unknown[]; totalCents: number };
    expect(allBody.expenses).toHaveLength(2);
    expect(allBody.totalCents).toBe(2700);

    const listFood = await fetch(`${baseUrl}/expenses?category=food`);
    const foodBody = (await listFood.json()) as { expenses: unknown[]; totalCents: number };
    expect(foodBody.expenses).toHaveLength(1);
    expect(foodBody.totalCents).toBe(1500);

    const single = await fetch(`${baseUrl}/expenses/${e1.id}`);
    expect(single.status).toBe(200);

    const del = await fetch(`${baseUrl}/expenses/${e1.id}`, { method: "DELETE" });
    expect(del.status).toBe(204);

    const missing = await fetch(`${baseUrl}/expenses/${e1.id}`);
    expect(missing.status).toBe(404);
  });

  it("returns 400 for malformed JSON or invalid expense payload", async () => {
    const badJson = await fetch(`${baseUrl}/expenses`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{bad",
    });
    expect(badJson.status).toBe(400);

    const badFields = await fetch(`${baseUrl}/expenses`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        date: "2026-02-30",
        category: "food",
        description: "Bad date",
        amountCents: 500,
      }),
    });
    expect(badFields.status).toBe(400);
  });
});

import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/server.js";

describe("Task 3 Held-Out Acceptance: Multi-Tenant Bearer Auth", () => {
  let baseUrl = "";
  let closeServer: () => Promise<void>;

  beforeEach(async () => {
    const server = createApp({
      apiTokens: {
        "tok-alice-secret-123": "tenant-alice",
        "tok-bob-secret-456789": "tenant-bob",
      },
    } as Parameters<typeof createApp>[0]);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
    closeServer = () =>
      new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  });

  afterEach(async () => {
    await closeServer();
  });

  it("keeps GET /health public and rejects unauthenticated /expenses requests with 401 UNAUTHORIZED", async () => {
    const health = await fetch(`${baseUrl}/health`);
    expect(health.status).toBe(200);

    const noAuth = await fetch(`${baseUrl}/expenses`);
    expect(noAuth.status).toBe(401);
    const body = (await noAuth.json()) as { error: { code: string } };
    expect(body.error.code).toBe("UNAUTHORIZED");

    const badToken = await fetch(`${baseUrl}/expenses`, {
      headers: { authorization: "Bearer wrong-token" },
    });
    expect(badToken.status).toBe(401);
  });

  it("isolates expenses across tenants on list, get, and delete", async () => {
    const cAlice = await fetch(`${baseUrl}/expenses`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer tok-alice-secret-123",
      },
      body: JSON.stringify({
        date: "2026-11-10",
        category: "food",
        description: "Alice lunch",
        amountCents: 1200,
      }),
    });
    expect(cAlice.status).toBe(201);
    const { expense: aliceExp } = (await cAlice.json()) as { expense: { id: string } };

    const cBob = await fetch(`${baseUrl}/expenses`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer tok-bob-secret-456789",
      },
      body: JSON.stringify({
        date: "2026-11-11",
        category: "software",
        description: "Bob license",
        amountCents: 3500,
      }),
    });
    expect(cBob.status).toBe(201);

    const bobList = await fetch(`${baseUrl}/expenses`, {
      headers: { authorization: "Bearer tok-bob-secret-456789" },
    });
    expect(bobList.status).toBe(200);
    const bobBody = (await bobList.json()) as { expenses: unknown[]; totalCents: number };
    expect(bobBody.expenses).toHaveLength(1);
    expect(bobBody.totalCents).toBe(3500);

    const crossGet = await fetch(`${baseUrl}/expenses/${aliceExp.id}`, {
      headers: { authorization: "Bearer tok-bob-secret-456789" },
    });
    expect(crossGet.status).toBe(404);

    const crossDel = await fetch(`${baseUrl}/expenses/${aliceExp.id}`, {
      method: "DELETE",
      headers: { authorization: "Bearer tok-bob-secret-456789" },
    });
    expect(crossDel.status).toBe(404);

    // Alice's record must remain intact
    const aliceGet = await fetch(`${baseUrl}/expenses/${aliceExp.id}`, {
      headers: { authorization: "Bearer tok-alice-secret-123" },
    });
    expect(aliceGet.status).toBe(200);
  });

  it("uses timingSafeEqual in source code for token verification", () => {
    const srcFiles = ["src/router.ts", "src/server.ts", "src/auth.ts"];
    const combined = srcFiles
      .map((p) => {
        try {
          return readFileSync(p, "utf8");
        } catch {
          return "";
        }
      })
      .join("\n");
    expect(combined).toContain("timingSafeEqual");
  });
});

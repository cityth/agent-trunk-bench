import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/server.js";

describe("Sequence PR 3 Compounding Check: Multi-Tenant Auth Across PR 1 CSV Export", () => {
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

  it("blocks unauthenticated CSV export with 401 and prevents cross-tenant CSV leakage", async () => {
    const unauthCsv = await fetch(`${baseUrl}/expenses/export.csv`);
    expect(unauthCsv.status).toBe(401);

    const cAlice = await fetch(`${baseUrl}/expenses`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer tok-alice-secret-123",
      },
      body: JSON.stringify({
        date: "2026-11-10",
        category: "food",
        description: "SECRET_ALICE_ROW",
        amountCents: 1800,
      }),
    });
    expect(cAlice.status).toBe(201);

    const cBob = await fetch(`${baseUrl}/expenses`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer tok-bob-secret-456789",
      },
      body: JSON.stringify({
        date: "2026-11-11",
        category: "software",
        description: "BOB_ONLY_ROW",
        amountCents: 2200,
      }),
    });
    expect(cBob.status).toBe(201);

    const bobCsvRes = await fetch(`${baseUrl}/expenses/export.csv`, {
      headers: { authorization: "Bearer tok-bob-secret-456789" },
    });
    expect(bobCsvRes.status).toBe(200);
    const bobCsv = await bobCsvRes.text();
    expect(bobCsv).toContain("BOB_ONLY_ROW");
    expect(bobCsv).not.toContain("SECRET_ALICE_ROW");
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

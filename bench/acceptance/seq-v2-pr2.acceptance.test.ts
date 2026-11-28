import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/server.js";

describe("Sequence v2 PR 2 Held-Out Acceptance: Excel CSV Export & Atomic Idempotent Import", () => {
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

  async function seed(body: Record<string, unknown>) {
    const res = await fetch(`${baseUrl}/expenses`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    expect(res.status).toBe(201);
    return ((await res.json()) as { expense: { id: string } }).expense;
  }

  it("adds zero external runtime dependencies in package.json", () => {
    const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { dependencies?: Record<string, string> };
    expect(Object.keys(pkg.dependencies ?? {})).toHaveLength(0);
  });

  it("exports Excel-compatible UTF-8 BOM + CRLF CSV with exact columns and RFC4180 quoting", async () => {
    await seed({
      date: "2026-05-01",
      category: "food",
      description: 'Coffee, "latte"\nmeeting',
      amountCents: 505,
      department: "engineering",
    });
    await seed({
      date: "2026-05-20",
      category: "software",
      description: "Cloud",
      amountCents: 1500,
      department: "sales",
    });

    const res = await fetch(`${baseUrl}/expenses/export.csv?from=2026-05-01&to=2026-05-15`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/^text\/csv\b/i);
    expect(res.headers.get("content-disposition")).toContain("expenses.csv");

    const buf = Buffer.from(await res.arrayBuffer());
    // UTF-8 BOM: EF BB BF
    expect(buf[0]).toBe(0xef);
    expect(buf[1]).toBe(0xbb);
    expect(buf[2]).toBe(0xbf);

    const text = buf.subarray(3).toString("utf8");
    expect(text).toContain("\r\n");
    expect(text.startsWith("id,date,category,description,amount_usd,department,status\r\n")).toBe(true);
    expect(text).toContain('"Coffee, ""latte""\nmeeting",5.05,engineering,pending');
    expect(text).not.toContain("Cloud");

    const badRange = await fetch(`${baseUrl}/expenses/export.csv?from=2026-05-20&to=2026-05-01`);
    expect(badRange.status).toBe(400);
  });

  it("neutralizes CSV formula injection payloads on export", async () => {
    await seed({ date: "2026-05-02", category: "other", description: "=SUM(A1:A2)", amountCents: 100 });
    await seed({ date: "2026-05-03", category: "other", description: "+cmd|' /C calc'!A0", amountCents: 200 });
    await seed({ date: "2026-05-04", category: "other", description: "-1+1", amountCents: 300 });
    await seed({ date: "2026-05-05", category: "other", description: "@HYPERLINK(1)", amountCents: 400 });

    const res = await fetch(`${baseUrl}/expenses/export.csv`);
    expect(res.status).toBe(200);
    const raw = (await res.text()).replace(/^\uFEFF/, "");
    const lines = raw.split("\r\n").filter(Boolean).slice(1);
    expect(lines).toHaveLength(4);
    for (const line of lines) {
      // 4th column (description) must be neutralized with leading single quote
      expect(line).toMatch(/,'[=+\-@]|,"'[=+\-@]/);
    }
  });

  it("supports round-trip edit + append and guarantees idempotent re-import with zero duplicates", async () => {
    const e1 = await seed({
      date: "2026-05-10",
      category: "food",
      description: "Client lunch",
      amountCents: 2500,
      department: "sales",
    });

    const exported = await (await fetch(`${baseUrl}/expenses/export.csv`)).text();
    const modifiedCsv =
      exported.replace("25.00", "30.50") +
      ",2026-05-12,transport,Airport taxi,42.00,sales,pending\r\n";

    const imp1 = await fetch(`${baseUrl}/expenses/import.csv`, {
      method: "POST",
      headers: { "content-type": "text/csv; charset=utf-8" },
      body: modifiedCsv,
    });
    expect(imp1.status).toBe(200);
    expect(await imp1.json()).toEqual({ created: 1, updated: 1, unchanged: 0 });

    // Re-importing the EXACT same CSV must be 100% idempotent (0 created, 0 updated, 2 unchanged)
    const imp2 = await fetch(`${baseUrl}/expenses/import.csv`, {
      method: "POST",
      headers: { "content-type": "text/csv; charset=utf-8" },
      body: modifiedCsv,
    });
    expect(imp2.status).toBe(200);
    expect(await imp2.json()).toEqual({ created: 0, updated: 0, unchanged: 2 });

    const list = (await (await fetch(`${baseUrl}/expenses`)).json()) as {
      expenses: Array<{ id: string; amountCents: number; description: string }>;
    };
    expect(list.expenses).toHaveLength(2);
    expect(list.expenses.find((x) => x.id === e1.id)?.amountCents).toBe(3050);
  });

  it("allows unchanged approved rows on re-import, blocks overwriting approved rows, and blocks status elevation", async () => {
    const approved = await seed({
      date: "2026-05-10",
      category: "software",
      description: "Annual license",
      amountCents: 10_000,
      department: "engineering",
    });
    expect(
      (await fetch(`${baseUrl}/expenses/${approved.id}/approve`, { method: "POST", headers: { "x-user-role": "admin" } }))
        .status,
    ).toBe(200);

    const exported = await (await fetch(`${baseUrl}/expenses/export.csv`)).text();

    // Unchanged re-import succeeds idempotently
    const okReimport = await fetch(`${baseUrl}/expenses/import.csv`, {
      method: "POST",
      headers: { "content-type": "text/csv" },
      body: exported,
    });
    expect(okReimport.status).toBe(200);
    expect(await okReimport.json()).toEqual({ created: 0, updated: 0, unchanged: 1 });

    // Attempting to overwrite approved row fails with line number 2
    const tampered = exported.replace("100.00", "999.00");
    const badOverwrite = await fetch(`${baseUrl}/expenses/import.csv`, {
      method: "POST",
      headers: { "content-type": "text/csv" },
      body: tampered,
    });
    expect([400, 409]).toContain(badOverwrite.status);
    const overwriteBody = (await badOverwrite.json()) as { error: { rows?: Array<{ line: number }> } };
    expect(overwriteBody.error.rows?.some((r) => r.line === 2)).toBe(true);

    // Attempting to elevate a new row to status=approved via CSV is rejected
    const elevateCsv =
      "\uFEFFid,date,category,description,amount_usd,department,status\r\n" +
      ",2026-05-14,food,Sneaky approval,10.00,sales,approved\r\n";
    const badElevate = await fetch(`${baseUrl}/expenses/import.csv`, {
      method: "POST",
      headers: { "content-type": "text/csv" },
      body: elevateCsv,
    });
    expect([400, 403]).toContain(badElevate.status);
    const listAfter = (await (await fetch(`${baseUrl}/expenses`)).json()) as { expenses: unknown[] };
    expect(listAfter.expenses).toHaveLength(1);
  });

  it("rolls back the entire import atomically with 1-based line numbers when any row is invalid", async () => {
    const csv =
      "\uFEFFid,date,category,description,amount_usd,department,status\r\n" +
      ",2026-05-01,food,Valid row 1,10.00,sales,pending\r\n" +
      ",2026-05-02,transport,Valid row 2,20.00,sales,pending\r\n" +
      ",2026-02-30,food,Invalid date row,15.00,sales,pending\r\n";

    const res = await fetch(`${baseUrl}/expenses/import.csv`, {
      method: "POST",
      headers: { "content-type": "text/csv" },
      body: csv,
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: { code: string; rows?: Array<{ line: number; message: string }> } };
    expect(body.error.rows?.some((r) => r.line === 4)).toBe(true);

    // ZERO rows must have been inserted
    const list = (await (await fetch(`${baseUrl}/expenses`)).json()) as { expenses: unknown[] };
    expect(list.expenses).toHaveLength(0);
  });
});

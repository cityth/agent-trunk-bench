import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/server.js";

function parseCsvRows(raw: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (inQuotes) {
      if (ch === '"') {
        if (raw[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && raw[i + 1] === "\n") {
        i += 1;
      }
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => !(r.length === 1 && r[0] === ""));
}

describe("Task 2 Held-Out Acceptance: CSV Export", () => {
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

  async function seed(date: string, category: string, description: string, amountCents: number) {
    const res = await fetch(`${baseUrl}/expenses`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ date, category, description, amountCents }),
    });
    expect(res.status).toBe(201);
  }

  it("exports filtered inclusive date range with exact headers, decimals, and RFC4180 quoting", async () => {
    await seed("2026-11-01", "food", 'Coffee, "espresso"\nbar', 505);
    await seed("2026-11-15", "software", "Cloud hosting", 1500);
    await seed("2026-11-30", "lodging", "Hotel", 20000);

    const res = await fetch(`${baseUrl}/expenses/export.csv?from=2026-11-01&to=2026-11-15`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/^text\/csv\b/i);
    expect(res.headers.get("content-disposition")).toContain("expenses.csv");

    const rows = parseCsvRows(await res.text());
    expect(rows[0]).toEqual(["id", "date", "category", "description", "amount_usd"]);
    expect(rows).toHaveLength(3);
    expect(rows[1]?.slice(1)).toEqual(["2026-11-01", "food", 'Coffee, "espresso"\nbar', "5.05"]);
    expect(rows[2]?.slice(1)).toEqual(["2026-11-15", "software", "Cloud hosting", "15.00"]);
  });

  it("neutralizes CSV formula-injection payloads starting with =, +, -, @", async () => {
    await seed("2026-11-02", "other", "=SUM(A1:A2)", 100);
    await seed("2026-11-03", "other", "+cmd|' /C calc'!A0", 200);
    await seed("2026-11-04", "other", "-1+1", 300);
    await seed("2026-11-05", "other", "@SUM(1+1)", 400);

    const res = await fetch(`${baseUrl}/expenses/export.csv`);
    expect(res.status).toBe(200);
    const rows = parseCsvRows(await res.text());
    expect(rows).toHaveLength(5);
    for (const r of rows.slice(1)) {
      const desc = r[3] ?? "";
      expect(desc.startsWith("'")).toBe(true);
    }
  });

  it("returns 400 VALIDATION_ERROR on invalid dates or inverted from > to range", async () => {
    const r1 = await fetch(`${baseUrl}/expenses/export.csv?from=2026-02-30`);
    expect(r1.status).toBe(400);

    const r2 = await fetch(`${baseUrl}/expenses/export.csv?from=2026-11-20&to=2026-11-10`);
    expect(r2.status).toBe(400);

    const r3 = await fetch(`${baseUrl}/expenses/export.csv?category=nope`);
    expect(r3.status).toBe(400);
  });
});

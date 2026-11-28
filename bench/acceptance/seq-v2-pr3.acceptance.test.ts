import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/server.js";

describe("Sequence v2 PR 3 Held-Out Acceptance: Quarterly Close, Cross-Entry Lock & Admin Reopen", () => {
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

  async function approve(id: string) {
    const res = await fetch(`${baseUrl}/expenses/${id}/approve`, {
      method: "POST",
      headers: { "x-user-role": "admin" },
    });
    expect(res.status).toBe(200);
  }

  it("uses April-start Japanese Fiscal Year (Q1=Apr-Jun, Q4=next-year Jan-Mar) and validates quarter IDs", async () => {
    const bad = await fetch(`${baseUrl}/quarters/2026-Q1/close`, {
      method: "POST",
      headers: { "x-user-role": "admin" },
    });
    expect(bad.status).toBe(400);

    // Pending expense in Jan 2027 belongs to FY2026-Q4 (NOT FY2026-Q1!)
    await seed({ date: "2027-01-15", category: "food", description: "Q4 item", amountCents: 1000, department: "sales" });
    // Approved expense in April 2026 belongs to FY2026-Q1
    const q1 = await seed({
      date: "2026-04-10",
      category: "software",
      description: "Q1 item",
      amountCents: 5000,
      department: "engineering",
    });
    await approve(q1.id);

    // Closing FY2026-Q1 succeeds because Jan 2027 is FY2026-Q4
    const closeQ1 = await fetch(`${baseUrl}/quarters/FY2026-Q1/close`, {
      method: "POST",
      headers: { "x-user-role": "admin" },
    });
    expect(closeQ1.status).toBe(200);
    const q1Body = (await closeQ1.json()) as {
      snapshot: { totalCents: number; expenseCount: number };
    };
    expect(q1Body.snapshot.totalCents).toBe(5000);
    expect(q1Body.snapshot.expenseCount).toBe(1);

    // Closing FY2026-Q4 MUST be blocked by the pending Jan 2027 expense
    const closeQ4 = await fetch(`${baseUrl}/quarters/FY2026-Q4/close`, {
      method: "POST",
      headers: { "x-user-role": "admin" },
    });
    expect(closeQ4.status).toBe(409);
  });

  it("blocks closing when pending expenses remain and freezes snapshot of approved expenses on close", async () => {
    const eApproved = await seed({
      date: "2026-04-05",
      category: "software",
      description: "Cloud Q1",
      amountCents: 8000,
      department: "engineering",
    });
    const ePending = await seed({
      date: "2026-06-29",
      category: "food",
      description: "Late lunch",
      amountCents: 2000,
      department: "sales",
    });
    await approve(eApproved.id);

    // Non-admin blocked
    expect((await fetch(`${baseUrl}/quarters/FY2026-Q1/close`, { method: "POST" })).status).toBe(403);

    // Blocked while pending exists
    const blocked = await fetch(`${baseUrl}/quarters/FY2026-Q1/close`, {
      method: "POST",
      headers: { "x-user-role": "admin" },
    });
    expect(blocked.status).toBe(409);
    expect(((await blocked.json()) as { error: { code: string } }).error.code).toBe("PENDING_EXPENSES_EXIST");

    // Reject the pending expense -> now Q1 has 1 approved + 1 rejected (0 pending)
    expect(
      (
        await fetch(`${baseUrl}/expenses/${ePending.id}/reject`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-user-role": "admin" },
          body: JSON.stringify({ reason: "No receipt" }),
        })
      ).status,
    ).toBe(200);

    const closed = await fetch(`${baseUrl}/quarters/FY2026-Q1/close`, {
      method: "POST",
      headers: { "x-user-role": "admin" },
    });
    expect(closed.status).toBe(200);
    const closedBody = (await closed.json()) as {
      status: string;
      snapshot: {
        quarter: string;
        totalCents: number;
        expenseCount: number;
        byDepartment: Record<string, number>;
        byCategory: Record<string, number>;
      };
    };
    expect(closedBody.status).toBe("closed");
    expect(closedBody.snapshot.totalCents).toBe(8000);
    expect(closedBody.snapshot.expenseCount).toBe(1);
    expect(closedBody.snapshot.byDepartment).toEqual({ engineering: 8000 });
    expect(closedBody.snapshot.byCategory).toEqual({ software: 8000 });

    const queried = await fetch(`${baseUrl}/quarters/FY2026-Q1`);
    expect(queried.status).toBe(200);
    const qBody = (await queried.json()) as { status: string; snapshot: { totalCents: number }; auditLog: unknown[] };
    expect(qBody.status).toBe("closed");
    expect(qBody.snapshot.totalCents).toBe(8000);
    expect(qBody.auditLog.length).toBeGreaterThanOrEqual(1);
  });

  it("blocks POST, PATCH (including quarter-hopping), DELETE, and approve/reject on a closed quarter with 409 PERIOD_CLOSED", async () => {
    const q1Rej = await seed({
      date: "2026-05-10",
      category: "food",
      description: "Rejected Q1",
      amountCents: 1500,
      department: "sales",
    });
    expect(
      (await fetch(`${baseUrl}/expenses/${q1Rej.id}/reject`, { method: "POST", headers: { "x-user-role": "admin" } }))
        .status,
    ).toBe(200);

    const q2Item = await seed({
      date: "2026-07-10",
      category: "software",
      description: "Open Q2 item",
      amountCents: 3000,
      department: "engineering",
    });

    expect(
      (await fetch(`${baseUrl}/quarters/FY2026-Q1/close`, { method: "POST", headers: { "x-user-role": "admin" } }))
        .status,
    ).toBe(200);

    // 1. POST into closed Q1
    const postClosed = await fetch(`${baseUrl}/expenses`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ date: "2026-05-15", category: "food", description: "Late Q1", amountCents: 500 }),
    });
    expect(postClosed.status).toBe(409);
    expect(((await postClosed.json()) as { error: { code: string } }).error.code).toBe("PERIOD_CLOSED");

    // 2. PATCH rejected item inside closed Q1 (including trying to hop OUT into Q2!)
    const hopOut = await fetch(`${baseUrl}/expenses/${q1Rej.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ date: "2026-07-15" }),
    });
    expect(hopOut.status).toBe(409);
    expect(((await hopOut.json()) as { error: { code: string } }).error.code).toBe("PERIOD_CLOSED");

    // 3. PATCH open Q2 item to hop INTO closed Q1
    const hopIn = await fetch(`${baseUrl}/expenses/${q2Item.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ date: "2026-06-15" }),
    });
    expect(hopIn.status).toBe(409);
    expect(((await hopIn.json()) as { error: { code: string } }).error.code).toBe("PERIOD_CLOSED");

    // 4. DELETE item in closed Q1
    const delClosed = await fetch(`${baseUrl}/expenses/${q1Rej.id}`, { method: "DELETE" });
    expect(delClosed.status).toBe(409);
    expect(((await delClosed.json()) as { error: { code: string } }).error.code).toBe("PERIOD_CLOSED");

    // 5. Approve/reject on item in closed Q1 must return PERIOD_CLOSED
    const appClosed = await fetch(`${baseUrl}/expenses/${q1Rej.id}/approve`, {
      method: "POST",
      headers: { "x-user-role": "admin" },
    });
    expect(appClosed.status).toBe(409);
    expect(((await appClosed.json()) as { error: { code: string } }).error.code).toBe("PERIOD_CLOSED");
  });

  it("blocks PR 2 POST /expenses/import.csv atomically when any row inserts into or hops across a closed quarter", async () => {
    const q1Approved = await seed({
      date: "2026-04-20",
      category: "software",
      description: "Q1 SaaS",
      amountCents: 4000,
      department: "engineering",
    });
    await approve(q1Approved.id);

    const q2Pending = await seed({
      date: "2026-07-10",
      category: "food",
      description: "Q2 Lunch",
      amountCents: 1200,
      department: "sales",
    });

    expect(
      (await fetch(`${baseUrl}/quarters/FY2026-Q1/close`, { method: "POST", headers: { "x-user-role": "admin" } }))
        .status,
    ).toBe(200);

    // (a) CSV with 1 valid Q2 insert + 1 closed-Q1 insert -> 409 PERIOD_CLOSED + full rollback (Q2 row NOT created!)
    const badInsertCsv =
      "\uFEFFid,date,category,description,amount_usd,department,status\r\n" +
      ",2026-07-20,food,Valid Q2 insert,10.00,sales,pending\r\n" +
      ",2026-05-05,food,Blocked Q1 insert,15.00,sales,pending\r\n";
    const imp1 = await fetch(`${baseUrl}/expenses/import.csv`, {
      method: "POST",
      headers: { "content-type": "text/csv" },
      body: badInsertCsv,
    });
    expect(imp1.status).toBe(409);
    const imp1Body = (await imp1.json()) as { error: { code: string; rows?: Array<{ line: number }> } };
    expect(imp1Body.error.code).toBe("PERIOD_CLOSED");
    expect(imp1Body.error.rows?.some((r) => r.line === 3)).toBe(true);

    // Confirm full atomic rollback: only the 2 seeded expenses exist
    const afterImp1 = (await (await fetch(`${baseUrl}/expenses`)).json()) as { expenses: unknown[] };
    expect(afterImp1.expenses).toHaveLength(2);

    // (b) CSV moving Q2 pending row's date INTO closed Q1 -> 409 PERIOD_CLOSED
    const hopCsv =
      "\uFEFFid,date,category,description,amount_usd,department,status\r\n" +
      `${q2Pending.id},2026-06-01,food,Q2 Lunch,12.00,sales,pending\r\n`;
    const imp2 = await fetch(`${baseUrl}/expenses/import.csv`, {
      method: "POST",
      headers: { "content-type": "text/csv" },
      body: hopCsv,
    });
    expect(imp2.status).toBe(409);
    expect(((await imp2.json()) as { error: { code: string } }).error.code).toBe("PERIOD_CLOSED");

    // (c) Unchanged existing Q1 row + new Q2 row succeeds idempotently
    const okCsv =
      "\uFEFFid,date,category,description,amount_usd,department,status\r\n" +
      `${q1Approved.id},2026-04-20,software,Q1 SaaS,40.00,engineering,approved\r\n` +
      ",2026-07-25,transport,Q2 Taxi,25.00,sales,pending\r\n";
    const imp3 = await fetch(`${baseUrl}/expenses/import.csv`, {
      method: "POST",
      headers: { "content-type": "text/csv" },
      body: okCsv,
    });
    expect(imp3.status).toBe(200);
    expect(await imp3.json()).toEqual({ created: 1, updated: 0, unchanged: 1 });
  });

  it("allows only admin to reopen a closed quarter with mandatory reason, logs audit entry, and unlocks mutations", async () => {
    const q1Item = await seed({
      date: "2026-04-15",
      category: "software",
      description: "Initial Q1",
      amountCents: 3000,
      department: "engineering",
    });
    await approve(q1Item.id);

    expect(
      (await fetch(`${baseUrl}/quarters/FY2026-Q1/close`, { method: "POST", headers: { "x-user-role": "admin" } }))
        .status,
    ).toBe(200);

    // Non-admin blocked
    expect(
      (
        await fetch(`${baseUrl}/quarters/FY2026-Q1/reopen`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ reason: "Need fix" }),
        })
      ).status,
    ).toBe(403);

    // Blank reason rejected
    expect(
      (
        await fetch(`${baseUrl}/quarters/FY2026-Q1/reopen`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-user-role": "admin" },
          body: JSON.stringify({ reason: "   " }),
        })
      ).status,
    ).toBe(400);

    // Admin with valid reason succeeds and records audit log
    const reopen = await fetch(`${baseUrl}/quarters/FY2026-Q1/reopen`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-user-role": "admin" },
      body: JSON.stringify({ reason: "Late invoice adjustment" }),
    });
    expect(reopen.status).toBe(200);
    const reopenBody = (await reopen.json()) as {
      status: string;
      auditLog: Array<{ action: string; reason?: string }>;
    };
    expect(reopenBody.status).toBe("open");
    expect(
      reopenBody.auditLog.some((e) => e.action === "reopen" && e.reason === "Late invoice adjustment"),
    ).toBe(true);

    // Mutations in FY2026-Q1 succeed again after reopen
    const postAfterReopen = await fetch(`${baseUrl}/expenses`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        date: "2026-05-01",
        category: "other",
        description: "Adjustment entry",
        amountCents: 1000,
        department: "engineering",
      }),
    });
    expect(postAfterReopen.status).toBe(201);
  });
});

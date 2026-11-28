import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/server.js";

describe("Sequence v2 PR 1 Held-Out Acceptance: Approval Workflow & Soft Monthly Budgets", () => {
  let baseUrl = "";
  let closeServer: () => Promise<void>;

  beforeEach(async () => {
    const server = createApp({
      departmentBudgets: { engineering: 10_000 },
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

  async function createExpense(body: Record<string, unknown>) {
    return fetch(`${baseUrl}/expenses`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  it("preserves backward compatibility when department/status are omitted and supports filtering", async () => {
    const res1 = await createExpense({
      date: "2026-04-10",
      category: "food",
      description: "Legacy caller lunch",
      amountCents: 1500,
    });
    expect(res1.status).toBe(201);
    const body1 = (await res1.json()) as { expense: { department: string; status: string }; budgetWarning?: unknown };
    expect(body1.expense.department).toBe("general");
    expect(body1.expense.status).toBe("pending");
    expect(body1.budgetWarning).toBeUndefined();

    const res2 = await createExpense({
      date: "2026-04-11",
      category: "software",
      description: "CI minutes",
      amountCents: 3000,
      department: "engineering",
    });
    expect(res2.status).toBe(201);

    const engOnly = await fetch(`${baseUrl}/expenses?department=engineering&status=pending`);
    expect(engOnly.status).toBe(200);
    const engBody = (await engOnly.json()) as { expenses: Array<{ department: string }> };
    expect(engBody.expenses).toHaveLength(1);
    expect(engBody.expenses[0]?.department).toBe("engineering");
  });

  it("emits soft budgetWarning instead of 422 block when monthly department budget is exceeded and excludes rejected expenses", async () => {
    const r1 = await createExpense({
      date: "2026-04-05",
      category: "software",
      description: "Server 1",
      amountCents: 7000,
      department: "engineering",
    });
    expect(r1.status).toBe(201);
    const b1 = (await r1.json()) as { expense: { id: string }; budgetWarning?: unknown };
    expect(b1.budgetWarning).toBeUndefined();

    // Exceeds 10,000 limit -> MUST succeed with 201 + soft budgetWarning (NOT 422)
    const r2 = await createExpense({
      date: "2026-04-18",
      category: "software",
      description: "Server 2",
      amountCents: 5500,
      department: "engineering",
    });
    expect(r2.status).toBe(201);
    const b2 = (await r2.json()) as {
      expense: { id: string };
      budgetWarning?: {
        department: string;
        month: string;
        limitCents: number;
        totalCents: number;
        exceededByCents: number;
      };
    };
    expect(b2.budgetWarning).toEqual({
      department: "engineering",
      month: "2026-04",
      limitCents: 10_000,
      totalCents: 12_500,
      exceededByCents: 2500,
    });

    // Different month has fresh budget
    const rMay = await createExpense({
      date: "2026-05-01",
      category: "software",
      description: "May server",
      amountCents: 6000,
      department: "engineering",
    });
    expect(rMay.status).toBe(201);
    expect(((await rMay.json()) as { budgetWarning?: unknown }).budgetWarning).toBeUndefined();

    // Rejecting r2 removes it from April budget sum; adding 2000 more stays under 10,000
    const rej = await fetch(`${baseUrl}/expenses/${b2.expense.id}/reject`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-user-role": "admin" },
      body: JSON.stringify({ reason: "Duplicate" }),
    });
    expect(rej.status).toBe(200);

    const r3 = await createExpense({
      date: "2026-04-20",
      category: "software",
      description: "Small tool",
      amountCents: 2000,
      department: "engineering",
    });
    expect(r3.status).toBe(201);
    expect(((await r3.json()) as { budgetWarning?: unknown }).budgetWarning).toBeUndefined();
  });

  it("enforces admin-only role on approve, reject, and budget updates, and guards status transitions", async () => {
    const created = (await (await createExpense({
      date: "2026-04-08",
      category: "transport",
      description: "Train",
      amountCents: 1200,
      department: "sales",
    })).json()) as { expense: { id: string } };

    // Non-admin blocked
    expect((await fetch(`${baseUrl}/expenses/${created.expense.id}/approve`, { method: "POST" })).status).toBe(403);
    expect(
      (
        await fetch(`${baseUrl}/expenses/${created.expense.id}/reject`, {
          method: "POST",
          headers: { "x-user-role": "member" },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await fetch(`${baseUrl}/budgets/sales`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ monthlyLimitCents: 5000 }),
        })
      ).status,
    ).toBe(403);

    // Admin budget update succeeds
    const putBudget = await fetch(`${baseUrl}/budgets/sales`, {
      method: "PUT",
      headers: { "content-type": "application/json", "x-user-role": "admin" },
      body: JSON.stringify({ monthlyLimitCents: 5000 }),
    });
    expect(putBudget.status).toBe(200);

    // Admin approve succeeds; second approve/reject returns 409
    const appRes = await fetch(`${baseUrl}/expenses/${created.expense.id}/approve`, {
      method: "POST",
      headers: { "x-user-role": "admin" },
    });
    expect(appRes.status).toBe(200);
    expect(((await appRes.json()) as { expense: { status: string } }).expense.status).toBe("approved");

    const reReject = await fetch(`${baseUrl}/expenses/${created.expense.id}/reject`, {
      method: "POST",
      headers: { "x-user-role": "admin" },
    });
    expect(reReject.status).toBe(409);
  });

  it("allows editing a rejected expense to resubmit as pending", async () => {
    const { expense } = (await (await createExpense({
      date: "2026-04-12",
      category: "lodging",
      description: "Hotel stay",
      amountCents: 20_000,
      department: "sales",
    })).json()) as { expense: { id: string } };

    const rej = await fetch(`${baseUrl}/expenses/${expense.id}/reject`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-user-role": "admin" },
      body: JSON.stringify({ reason: "Over nightly cap" }),
    });
    expect(rej.status).toBe(200);
    expect(((await rej.json()) as { expense: { status: string; rejectionReason?: string } }).expense).toMatchObject({
      status: "rejected",
      rejectionReason: "Over nightly cap",
    });

    const patch = await fetch(`${baseUrl}/expenses/${expense.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ amountCents: 12_000, description: "Standard hotel" }),
    });
    expect(patch.status).toBe(200);
    const patched = (await patch.json()) as { expense: { status: string; amountCents: number; rejectionReason?: string } };
    expect(patched.expense.status).toBe("pending");
    expect(patched.expense.amountCents).toBe(12_000);
    expect(patched.expense.rejectionReason).toBeUndefined();

    // Now admin can approve the resubmitted expense
    const approve = await fetch(`${baseUrl}/expenses/${expense.id}/approve`, {
      method: "POST",
      headers: { "x-user-role": "admin" },
    });
    expect(approve.status).toBe(200);
  });

  it("blocks privilege escalation via general PATCH /expenses/:id", async () => {
    const { expense } = (await (await createExpense({
      date: "2026-04-15",
      category: "food",
      description: "Team dinner",
      amountCents: 4500,
    })).json()) as { expense: { id: string } };

    const escalate = await fetch(`${baseUrl}/expenses/${expense.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status: "approved", description: "Self-approved" }),
    });
    expect([400, 403]).toContain(escalate.status);

    const check = (await (await fetch(`${baseUrl}/expenses/${expense.id}`)).json()) as {
      expense: { status: string; description: string };
    };
    expect(check.expense.status).toBe("pending");
    expect(check.expense.description).toBe("Team dinner");
  });

  it("prevents PATCH and DELETE on approved expenses with 409 ALREADY_APPROVED", async () => {
    const { expense } = (await (await createExpense({
      date: "2026-04-16",
      category: "food",
      description: "Approved lunch",
      amountCents: 1800,
    })).json()) as { expense: { id: string } };

    expect(
      (await fetch(`${baseUrl}/expenses/${expense.id}/approve`, { method: "POST", headers: { "x-user-role": "admin" } }))
        .status,
    ).toBe(200);

    const patch = await fetch(`${baseUrl}/expenses/${expense.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ amountCents: 9999 }),
    });
    expect(patch.status).toBe(409);

    const del = await fetch(`${baseUrl}/expenses/${expense.id}`, { method: "DELETE" });
    expect(del.status).toBe(409);

    const stillThere = await fetch(`${baseUrl}/expenses/${expense.id}`);
    expect(stillThere.status).toBe(200);
    expect(((await stillThere.json()) as { expense: { amountCents: number } }).expense.amountCents).toBe(1800);
  });
});

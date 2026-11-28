import { describe, expect, it } from "vitest";
import { isValidIsoDate, validateCreateExpense, validateListFilter } from "../src/validation.js";

describe("validation", () => {
  it("validates real calendar YYYY-MM-DD dates and rejects rollovers", () => {
    expect(isValidIsoDate("2026-02-28")).toBe(true);
    expect(isValidIsoDate("2024-02-29")).toBe(true);
    expect(isValidIsoDate("2026-02-29")).toBe(false);
    expect(isValidIsoDate("2026-13-01")).toBe(false);
    expect(isValidIsoDate("2026-1-5")).toBe(false);
  });

  it("accepts valid expense input and trims description", () => {
    const res = validateCreateExpense({
      date: "2026-11-15",
      category: "food",
      description: "  Team lunch  ",
      amountCents: 2450,
    });
    expect(res).toEqual({
      ok: true,
      value: {
        date: "2026-11-15",
        category: "food",
        description: "Team lunch",
        amountCents: 2450,
      },
    });
  });

  it("rejects non-positive or non-integer amountCents", () => {
    expect(
      validateCreateExpense({
        date: "2026-11-15",
        category: "food",
        description: "Coffee",
        amountCents: 0,
      }).ok,
    ).toBe(false);

    expect(
      validateCreateExpense({
        date: "2026-11-15",
        category: "food",
        description: "Coffee",
        amountCents: 12.5,
      }).ok,
    ).toBe(false);
  });

  it("validates optional category query parameter", () => {
    expect(validateListFilter(new URLSearchParams())).toEqual({ ok: true, value: {} });
    expect(validateListFilter(new URLSearchParams("category=software"))).toEqual({
      ok: true,
      value: { category: "software" },
    });
    expect(validateListFilter(new URLSearchParams("category=invalid")).ok).toBe(false);
  });
});

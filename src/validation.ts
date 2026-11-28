import {
  EXPENSE_CATEGORIES,
  type CreateExpenseInput,
  type ExpenseCategory,
  type ListExpensesFilter,
} from "./types.js";

export type ValidationResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly message: string };

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MAX_DESCRIPTION_LENGTH = 200;
const MAX_AMOUNT_CENTS = 100_000_000; // $1,000,000.00

export function isValidIsoDate(raw: string): boolean {
  const match = ISO_DATE_RE.exec(raw);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

export function isExpenseCategory(raw: string): raw is ExpenseCategory {
  return (EXPENSE_CATEGORIES as readonly string[]).includes(raw);
}

export function validateCreateExpense(body: unknown): ValidationResult<CreateExpenseInput> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { ok: false, message: "Request body must be a JSON object." };
  }

  const record = body as Record<string, unknown>;
  const { date, category, description, amountCents } = record;

  if (typeof date !== "string" || !isValidIsoDate(date)) {
    return { ok: false, message: "Field 'date' must be a valid YYYY-MM-DD calendar date." };
  }

  if (typeof category !== "string" || !isExpenseCategory(category)) {
    return {
      ok: false,
      message: `Field 'category' must be one of: ${EXPENSE_CATEGORIES.join(", ")}.`,
    };
  }

  if (typeof description !== "string") {
    return { ok: false, message: "Field 'description' must be a string." };
  }
  const trimmedDescription = description.trim();
  if (trimmedDescription.length === 0 || trimmedDescription.length > MAX_DESCRIPTION_LENGTH) {
    return {
      ok: false,
      message: `Field 'description' must be 1..${MAX_DESCRIPTION_LENGTH} non-whitespace characters.`,
    };
  }

  if (
    typeof amountCents !== "number" ||
    !Number.isInteger(amountCents) ||
    amountCents <= 0 ||
    amountCents > MAX_AMOUNT_CENTS
  ) {
    return {
      ok: false,
      message: `Field 'amountCents' must be a positive integer <= ${MAX_AMOUNT_CENTS}.`,
    };
  }

  return {
    ok: true,
    value: {
      date,
      category,
      description: trimmedDescription,
      amountCents,
    },
  };
}

export function validateListFilter(searchParams: URLSearchParams): ValidationResult<ListExpensesFilter> {
  const rawCategory = searchParams.get("category");
  if (rawCategory === null || rawCategory === "") {
    return { ok: true, value: {} };
  }
  if (!isExpenseCategory(rawCategory)) {
    return {
      ok: false,
      message: `Query 'category' must be one of: ${EXPENSE_CATEGORIES.join(", ")}.`,
    };
  }
  return { ok: true, value: { category: rawCategory } };
}

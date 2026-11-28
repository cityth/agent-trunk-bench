export const EXPENSE_CATEGORIES = [
  "food",
  "transport",
  "lodging",
  "software",
  "other",
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export interface Expense {
  readonly id: string;
  readonly date: string; // YYYY-MM-DD (UTC calendar date)
  readonly category: ExpenseCategory;
  readonly description: string;
  readonly amountCents: number; // positive integer in USD cents
  readonly createdAt: string; // ISO-8601 UTC timestamp
}

export interface CreateExpenseInput {
  readonly date: string;
  readonly category: ExpenseCategory;
  readonly description: string;
  readonly amountCents: number;
}

export interface ListExpensesFilter {
  readonly category?: ExpenseCategory;
}

export interface ApiErrorBody {
  readonly error: {
    readonly code: string;
    readonly message: string;
  };
}

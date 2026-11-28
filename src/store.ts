import { randomUUID } from "node:crypto";
import type { CreateExpenseInput, Expense, ListExpensesFilter } from "./types.js";

export interface ExpenseStore {
  create(input: CreateExpenseInput): Expense;
  list(filter?: ListExpensesFilter): readonly Expense[];
  getById(id: string): Expense | undefined;
  remove(id: string): boolean;
}

export function createExpenseStore(now: () => Date = () => new Date()): ExpenseStore {
  const items = new Map<string, Expense>();

  return {
    create(input: CreateExpenseInput): Expense {
      const expense: Expense = {
        id: randomUUID(),
        date: input.date,
        category: input.category,
        description: input.description,
        amountCents: input.amountCents,
        createdAt: now().toISOString(),
      };
      items.set(expense.id, expense);
      return expense;
    },

    list(filter: ListExpensesFilter = {}): readonly Expense[] {
      const all = Array.from(items.values());
      const filtered = filter.category
        ? all.filter((e) => e.category === filter.category)
        : all;
      return filtered.sort((a, b) =>
        a.date === b.date ? a.createdAt.localeCompare(b.createdAt) : a.date.localeCompare(b.date),
      );
    },

    getById(id: string): Expense | undefined {
      return items.get(id);
    },

    remove(id: string): boolean {
      return items.delete(id);
    },
  };
}

import type { UsageBreakdownRow } from "../turso";

export type UsageTotals = { requests: number; tokens: number; credits: number };

export type UsageView = {
  today: UsageTotals;
  week: UsageTotals;
  categories: Array<{ category: string } & UsageTotals>;
  days: Array<{ day: string } & UsageTotals>;
};

const empty = (): UsageTotals => ({ requests: 0, tokens: 0, credits: 0 });

const add = (total: UsageTotals, row: UsageBreakdownRow): UsageTotals => ({
  requests: total.requests + row.requests,
  tokens: total.tokens + row.tokens,
  credits: total.credits + row.credits,
});

/**
 * Shapes the raw usage rows for a member page: totals for today and the week, plus one line per
 * category and per day. Model names stay out of this view.
 */
export function summarizeUsage(rows: UsageBreakdownRow[], today: string): UsageView {
  const usable = rows.filter(row => row.category !== "upload");
  const categories = new Map<string, UsageTotals>();
  const days = new Map<string, UsageTotals>();
  let week = empty();
  let todayTotals = empty();

  for (const row of usable) {
    week = add(week, row);
    if (row.day === today) todayTotals = add(todayTotals, row);
    categories.set(row.category, add(categories.get(row.category) ?? empty(), row));
    days.set(row.day, add(days.get(row.day) ?? empty(), row));
  }

  return {
    today: todayTotals,
    week,
    categories: [...categories.entries()]
      .map(([category, totals]) => ({ category, ...totals }))
      .sort((a, b) => b.tokens - a.tokens),
    days: [...days.entries()]
      .map(([day, totals]) => ({ day, ...totals }))
      .sort((a, b) => (a.day < b.day ? 1 : -1))
      .slice(0, 7),
  };
}

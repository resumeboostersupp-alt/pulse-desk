import { createServerFn } from "@tanstack/react-start";
import type { Account } from "@/lib/challenge";
import { plainUnavailable } from "./plain-unavailable.ts";

export type ChallengeResult = {
  account: Account | null;
  /** Each holding with its latest stored close, largest first. */
  holdings: Array<{ symbol: string; name: string; shares: number; paid: number; price: number; value: number }>;
  /** What the holdings are worth at the newest prices below. This can be a session newer than the last marked value in `account.history`. */
  value: number | null;
  /** The close those prices are from. null when no price was read. */
  pricedAt: string | null;
  updatedAt: string | null;
  unavailable: string | null;
};

export const loadChallenge = createServerFn({ method: "GET" }).handler(async (): Promise<ChallengeResult> => {
  try {
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    const rows = await sql<{ value: Account | string; at: string }>`select value, to_char(at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') as at from kv where key = 'challenge'`;
    const value = rows[0]?.value;
    const account = value ? (typeof value === "string" ? (JSON.parse(value) as Account) : value) : null;
    if (!account) return { account: null, holdings: [], value: null, pricedAt: null, updatedAt: null, unavailable: null };
    const [meta] = await sql<{ day: string | null }>`select max(day)::text as day from screen_days`;
    const closes = meta?.day ? await sql<{ symbol: string; close: number }>`select symbol, close from screen_days where day = ${meta.day}::date` : [];
    const prices = new Map(closes.map((row) => [row.symbol, Number(row.close)]));
    let pricedAt: string | null = meta?.day ?? null;
    if (account.rule === "funds") {
      const { portfolioNow } = await import("@/lib/portfolio.functions");
      const now = await portfolioNow().catch(() => null);
      for (const fund of now?.funds ?? []) prices.set(fund.symbol, fund.price);
      // The funds are priced from their own series; without it they fall back to the last marked price.
      pricedAt = now?.asOf ?? account.history.at(-1)?.day ?? null;
    }
    const holdings = account.positions
      .map((p) => {
        const price = prices.get(p.symbol) ?? p.last ?? p.paid;
        return { symbol: p.symbol, name: p.name, shares: p.shares, paid: p.paid, price, value: p.shares * price };
      })
      .sort((a, b) => b.value - a.value);
    return { account, holdings, value: holdings.reduce((sum, h) => sum + h.value, account.cash), pricedAt, updatedAt: rows[0]?.at ?? null, unavailable: null };
  } catch (error) {
    return { account: null, holdings: [], value: null, pricedAt: null, updatedAt: null, unavailable: plainUnavailable(error, "The database did not answer.", "challenge.functions.ts") };
  }
});

import { createServerFn } from "@tanstack/react-start";

// The Marketstack explorer's loaders (msx1; queries in ms-explorer.server.ts). The store only: none of these asks
// Marketstack anything. Each answers null when the store cannot be read, and the page says so.
/** Every handler goes through this: a store that cannot be read answers null (db-health.test.ts counts `safe(`). */
const safe = async <T,>(f: (sql: import("@/lib/db").Sql, m: typeof import("@/lib/ms-explorer.server")) => Promise<T>): Promise<T | null> => {
  try {
    const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/ms-explorer.server")]);
    return await f(await getSql(), m);
  } catch {
    return null;
  }
};
const text = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
type Q = Record<string, unknown>;

/** One page of the ticker directory, filtered by text, exchange, country, type, has price and has history. */
export const loadMsxSearch = createServerFn({ method: "POST" })
  .validator((input: Q) => (input && typeof input === "object" ? input : {}))
  .handler(({ data }) => safe((sql, m) => m.searchTickers(sql, data)));

/** Everything stored for one listing. */
export const loadMsxTicker = createServerFn({ method: "POST" })
  .validator((input: { symbol: string; mic?: string | null }) => ({ symbol: text(input?.symbol, 24), mic: text(input?.mic, 8) || null }))
  .handler(({ data }) => safe((sql, m) => m.tickerPage(sql, data)));

export const loadMsxExchanges = createServerFn({ method: "GET" }).handler(() => safe((sql, m) => m.exchangesPage(sql)));

export const loadMsxMarkets = createServerFn({ method: "POST" })
  .validator((input: { kind: string }) => ({ kind: (input?.kind === "bond" || input?.kind === "commodity" ? input.kind : "index") as "index" | "bond" | "commodity" }))
  .handler(({ data }) => safe((sql, m) => m.marketsPage(sql, data.kind)));

export const loadMsxSeries = createServerFn({ method: "POST" })
  .validator((input: { kind: string; id: string }) => ({ kind: (input?.kind === "bond" || input?.kind === "commodity" ? input.kind : "index") as "index" | "bond" | "commodity", id: text(input?.id, 80) }))
  .handler(({ data }) => safe((sql, m) => m.marketSeries(sql, data.kind, data.id)));

export const loadMsxFunds = createServerFn({ method: "GET" }).handler(() => safe((sql, m) => m.fundsPage(sql)));

export const loadMsxCoverage = createServerFn({ method: "GET" }).handler(() => safe((sql, m) => m.coveragePage(sql)));

/**
 * One CSV file of an explorer table or series (at most 20,000 rows; `part` for the next 20,000). Made only for the
 * family (the lock on) or off production: the plan's terms grant use, not passing rows on (ms-explorer.server.ts csvAllowed).
 */
export const loadMsxCsv = createServerFn({ method: "POST" })
  .validator((input: Q) => ({
    what: text(input?.what, 20), symbol: text(input?.symbol, 24), mic: text(input?.mic, 8), kind: text(input?.kind, 12), id: text(input?.id, 80),
    part: Math.max(1, Math.min(500, Math.floor(Number(input?.part) || 1))), query: input?.query && typeof input.query === "object" ? (input.query as Q) : {},
  }))
  .handler(async ({ data }) => {
    try {
      const { readAccessConfig } = await import("@/lib/family/access.server");
      const { csvAllowed } = await import("@/lib/ms-explorer.server");
      const allowed = csvAllowed(process.env, !!readAccessConfig(process.env).people);
      if (!allowed.ok) return { ok: false as const, why: allowed.why ?? "not allowed" };
    } catch {
      return { ok: false as const, why: "Downloads could not be checked just now." };
    }
    return (await safe((sql, m) => m.explorerCsv(sql, data))) ?? { ok: false as const, why: "The store could not be read just now." };
  });

/** Whether this visitor may download (the button says why not before it is pressed). */
export const loadMsxCsvAllowed = createServerFn({ method: "GET" }).handler(async () => {
  try {
    const { readAccessConfig } = await import("@/lib/family/access.server");
    const { csvAllowed } = await import("@/lib/ms-explorer.server");
    return csvAllowed(process.env, !!readAccessConfig(process.env).people);
  } catch {
    return { ok: false, why: "Downloads could not be checked just now." };
  }
});

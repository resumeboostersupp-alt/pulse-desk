// fund2: the server functions of the tab "Hedge funds and other big investors". Store only; no outside host is asked. The
// first page is one shared answer for ten minutes: the lists change once a quarter.
import { createServerFn } from "@tanstack/react-start";
import { plainUnavailable } from "../plain-unavailable.ts";
import { sharedAnswer } from "../shared-answer.ts";
import type { Found, Home, ManagerView, StockLineView, StockView } from "./view.ts";

const store = async () => ({ sql: await (await import("@/lib/db")).getSql(), v: await import("@/lib/funds/view.server") });
const home = sharedAnswer(async (): Promise<Home> => { const { sql, v } = await store(); return v.loadHome(sql); }, 10 * 60_000);
const text = (x: unknown, most: number) => String(x ?? "").trim().slice(0, most);

export type FundsHome = { home: Home | null; unavailable: string | null };
export const loadFunds = createServerFn({ method: "GET" }).handler(async (): Promise<FundsHome> => {
  try { return { home: await home(), unavailable: null }; } catch (error) { return { home: null, unavailable: plainUnavailable(error, "The database did not answer.", "funds.functions.ts") }; }
});
/** view null: no such manager in the newest quarter. failed: the store did not answer. */
export const loadFundManager = createServerFn({ method: "POST" }).validator((i: { cik: string }) => ({ cik: text(i?.cik, 10) })).handler(async ({ data }): Promise<{ view: ManagerView | null; failed: boolean }> => {
  try { const { sql, v } = await store(); return { view: await v.loadManager(sql, data.cik), failed: false }; } catch { return { view: null, failed: true }; }
});
export const loadFundStock = createServerFn({ method: "POST" }).validator((i: { key: string }) => ({ key: text(i?.key, 20) })).handler(async ({ data }): Promise<{ view: StockView | null; failed: boolean }> => {
  try { const { sql, v } = await store(); return { view: await v.loadStock(sql, data.key), failed: false }; } catch { return { view: null, failed: true }; }
});
export const searchFunds = createServerFn({ method: "POST" }).validator((i: { q: string }) => ({ q: text(i?.q, 60) })).handler(async ({ data }): Promise<Found | null> => {
  try { const { sql, v } = await store(); return await v.search(sql, data.q); } catch { return null; }
});
/** For a stock's own page. Asks the store nothing more while nothing has been read. */
export const loadFundLine = createServerFn({ method: "POST" }).validator((i: { symbol: string }) => ({ symbol: text(i?.symbol, 20).toUpperCase() })).handler(async ({ data }): Promise<StockLineView | null> => {
  try { if (!(await home()).ready) return null; const { sql, v } = await store(); return await v.loadStockLine(sql, data.symbol); } catch { return null; }
});

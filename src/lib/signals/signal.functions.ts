import { createServerFn } from "@tanstack/react-start";
import type { AssetSignalLoad } from "@/lib/signals/asset-signal.server";
import type { ShownToday } from "@/lib/buys6/shown-views";
import type { StrictDays } from "@/lib/buys6/shown";
import { plainUnavailable } from "../plain-unavailable.ts";

/**
 * signals1: a market page's Signal card (stored closes, today's board, each rule's record) and the "Signals today" view
 * (one kv read, precomputed after each stored session by the collector step "signals today"). No outside host is asked
 * on a page view.
 */
/** buys6: the kept sessions' stricter answers cut to this stock, and its listing kind; the card's shown verdict reads them. */
export type StrictForCard = { days: StrictDays; kind: string | null };
export type AssetSignalAnswer = AssetSignalLoad & { strict?: StrictForCard | null; unavailable: string | null };
export type SignalsTodayAnswer = { view: ShownToday | null; unavailable: string | null };

const kept = new Map<string, { until: number; value: AssetSignalAnswer }>();
const KEEP_MS = 5 * 60_000;
/** buys9: while the newest close is still being checked an answer is kept only seconds, so two pages' copies cannot differ for minutes. */
const CHECKING_MS = 15_000;
const keepFor = async (days: StrictDays): Promise<number> => {
  const [{ lastClosedSession }, { finishedDay }] = await Promise.all([import("@/lib/nyse-calendar"), import("@/lib/buys6/shown")]);
  return finishedDay(days)?.day === lastClosedSession(Date.now(), 15) ? KEEP_MS : CHECKING_MS;
};

export const loadAssetSignal = createServerFn({ method: "POST" })
  .validator((input: { kind: "equity" | "crypto" | "futures" | "fx"; id: string }) => ({ kind: input.kind, id: String(input.id ?? "").slice(0, 24) }))
  .handler(async ({ data }): Promise<AssetSignalAnswer> => {
    const key = `${data.kind}|${data.id.toUpperCase()}`;
    const hit = kept.get(key);
    if (hit && Date.now() < hit.until) return hit.value;
    try {
      const [{ getSql }, { assetSignalFor }] = await Promise.all([import("@/lib/db"), import("@/lib/signals/asset-signal.server")]);
      const sql = await getSql();
      const strict = async (): Promise<StrictForCard | null> => {
        if (data.kind !== "equity") return null;
        const [{ readStrictDays }, { strictForSymbol }, { screenerSymbol }] = await Promise.all([import("@/lib/buys6/shown.server"), import("@/lib/buys6/shown-views"), import("@/lib/signals/wide-cells")]);
        const [days, rows] = await Promise.all([readStrictDays(sql), sql<{ kind: string | null }>`select kind from screener_rows where symbol = ${screenerSymbol(data.id)}`.catch(() => [])]);
        return { days: strictForSymbol(days, data.id), kind: rows[0]?.kind ?? null };
      };
      const [load, strictPart] = await Promise.all([assetSignalFor(sql, data), strict()]);
      const value: AssetSignalAnswer = { ...load, strict: strictPart, unavailable: null };
      if (kept.size > 500) kept.clear();
      kept.set(key, { until: Date.now() + (strictPart ? await keepFor(strictPart.days) : KEEP_MS), value });
      return value;
    } catch (e) {
      const { COMPOSITE_ID, untested } = await import("@/lib/signals/asset-signal");
      return { bars: null, barsSource: null, bench: [], firing: [], boardAt: null, ruleRecord: untested(COMPOSITE_ID, "20 trading days"), chipRecords: {}, stored: null, context: [], unavailable: plainUnavailable(e, "The store could not be read.", "signal.functions.ts") };
    }
  });

/**
 * tabs10: the Screener's BUY / NOT A BUY for stocks a list shows that the stored view does not read (every US stock
 * outside the nightly scan), from screener_rows: one reading per stock site-wide (wide-cells.ts).
 */
export const loadWideReadings = createServerFn({ method: "POST" })
  .validator((input: { symbols: string[] }) => ({ symbols: (Array.isArray(input?.symbols) ? input.symbols : []).slice(0, 4000).map((s) => String(s ?? "").slice(0, 16)) }))
  .handler(async ({ data }): Promise<import("@/lib/signals/wide-cells").WideAnswer> => {
    try {
      const [{ getSql }, { wideReadings }, { readStrictDays }] = await Promise.all([import("@/lib/db"), import("@/lib/signals/wide-cells.server"), import("@/lib/buys6/shown.server")]);
      const sql = await getSql();
      return await wideReadings(sql, data.symbols, await readStrictDays(sql));
    } catch (e) {
      return { rows: {}, notRead: {}, unavailable: plainUnavailable(e, "The Screener's readings could not be read.", "signal.functions.ts") };
    }
  });

let today: { until: number; value: SignalsTodayAnswer } | null = null;

export const loadSignalsToday = createServerFn({ method: "GET" }).handler(async (): Promise<SignalsTodayAnswer> => {
  if (today && Date.now() < today.until) return today.value;
  try {
    const [{ getSql }, { readSignalsToday }, { readStrictDays }, { shownToday }] = await Promise.all([import("@/lib/db"), import("@/lib/signals/today.server"), import("@/lib/buys6/shown.server"), import("@/lib/buys6/shown-views")]);
    const sql = await getSql();
    const [view, days] = await Promise.all([readSignalsToday(sql), readStrictDays(sql)]);
    // buys6: the stocks' codes as the pages draw them; the stored view keeps the indicator rule's own.
    const value: SignalsTodayAnswer = { view: view && shownToday(view, days), unavailable: null };
    today = { until: Date.now() + (await keepFor(days)), value };
    return value;
  } catch (e) {
    return { view: null, unavailable: plainUnavailable(e, "The stored view could not be read.", "signal.functions.ts") };
  }
});

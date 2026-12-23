import { createServerFn } from "@tanstack/react-start";
import type { AssetSignalLoad } from "@/lib/signals/asset-signal.server";
import type { TodayView } from "@/lib/signals/today.server";
import { plainUnavailable } from "../plain-unavailable.ts";

/**
 * signals1: a market page's Signal card (stored closes, today's board, each rule's record) and the "Signals today" view
 * (one kv read, precomputed after each stored session by the collector step "signals today"). No outside host is asked
 * on a page view.
 */
export type AssetSignalAnswer = AssetSignalLoad & { unavailable: string | null };
export type SignalsTodayAnswer = { view: TodayView | null; unavailable: string | null };

const kept = new Map<string, { at: number; value: AssetSignalAnswer }>();
const KEEP_MS = 5 * 60_000;

export const loadAssetSignal = createServerFn({ method: "POST" })
  .validator((input: { kind: "equity" | "crypto" | "futures" | "fx"; id: string }) => ({ kind: input.kind, id: String(input.id ?? "").slice(0, 24) }))
  .handler(async ({ data }): Promise<AssetSignalAnswer> => {
    const key = `${data.kind}|${data.id.toUpperCase()}`;
    const hit = kept.get(key);
    if (hit && Date.now() - hit.at < KEEP_MS) return hit.value;
    try {
      const [{ getSql }, { assetSignalFor }] = await Promise.all([import("@/lib/db"), import("@/lib/signals/asset-signal.server")]);
      const value: AssetSignalAnswer = { ...(await assetSignalFor(await getSql(), data)), unavailable: null };
      if (kept.size > 500) kept.clear();
      kept.set(key, { at: Date.now(), value });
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
      const [{ getSql }, { wideReadings }] = await Promise.all([import("@/lib/db"), import("@/lib/signals/wide-cells.server")]);
      return await wideReadings(await getSql(), data.symbols);
    } catch (e) {
      return { rows: {}, notRead: {}, unavailable: plainUnavailable(e, "The Screener's readings could not be read.", "signal.functions.ts") };
    }
  });

let today: { at: number; value: SignalsTodayAnswer } | null = null;

export const loadSignalsToday = createServerFn({ method: "GET" }).handler(async (): Promise<SignalsTodayAnswer> => {
  if (today && Date.now() - today.at < KEEP_MS) return today.value;
  try {
    const [{ getSql }, { readSignalsToday }] = await Promise.all([import("@/lib/db"), import("@/lib/signals/today.server")]);
    const value: SignalsTodayAnswer = { view: await readSignalsToday(await getSql()), unavailable: null };
    today = { at: Date.now(), value };
    return value;
  } catch (e) {
    return { view: null, unavailable: plainUnavailable(e, "The stored view could not be read.", "signal.functions.ts") };
  }
});

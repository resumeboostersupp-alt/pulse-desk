// rise5: reads one stock's and SPY's stored daily history for the stock page's "past market falls". Two small reads of
// the site's own store when a visitor opens the part; no outside request, nothing written. The rows stay on the server:
// only the falls' own figures go to the page.
import { gunzipSync } from "node:zlib";
import type { Sql } from "../db.ts";
import type { Pack } from "../marketstack.ts";
import { checkedBars } from "./bars.ts";
import { joined } from "./bars.server.ts";
import { inFalls, type Closes } from "./in-falls.ts";
import type { InFall } from "./in-falls-words.ts";
import { OWN_FROM } from "./own-from.ts";

export type PastFalls = { symbol: string; rows: InFall[]; from: string; to: string };
type EodRow = Parameters<typeof joined>[1][number];
const KEEP_MS = 3 * 3_600_000;
let spyKept: { at: number; x: Closes } | null = null;

export async function closesOf(sql: Sql, symbol: string): Promise<Closes | null> {
  const [pack] = await sql<{ body: unknown; last: string }>`select body, last_day::text as last from marketstack_bars where symbol = ${symbol}`;
  if (!pack) return null;
  const eod = await sql<EodRow>`select symbol, day::text as day, open, high, low, close, volume, split_factor from marketstack_eod where symbol = ${symbol} and day > ${pack.last}::date order by day`;
  const b = checkedBars(symbol, joined(JSON.parse(gunzipSync(Buffer.from(pack.body as Uint8Array)).toString("utf8")) as Pack, eod));
  return b.d.length ? { d: b.d, c: b.c, doubts: b.doubts } : null;
}

/** Null when the store holds no history of the stock or of SPY. */
export async function pastFalls(sql: Sql, symbol: string, now = Date.now()): Promise<PastFalls | null> {
  const s = symbol.toUpperCase().replace(/[-/]/g, ".");
  if (!spyKept || now - spyKept.at > KEEP_MS) { const x = await closesOf(sql, "SPY"); if (!x) return null; spyKept = { at: now, x }; }
  const stock = s === "SPY" ? null : await closesOf(sql, s);
  return stock ? { symbol: s, rows: inFalls(stock, spyKept.x, OWN_FROM.get(s) ?? null), from: spyKept.x.d[0], to: spyKept.x.d[spyKept.x.d.length - 1] } : null;
}
/** Tests only. */
export const forgetSpy = (): void => { spyKept = null; };

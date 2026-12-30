// rise6: one company's figures as it filed them, for the stock page's "beside those of past long winners". A few small
// reads of the site's own store when a visitor opens the part; no outside request, nothing written.
import { gunzipSync } from "node:zlib";
import type { Sql } from "../db.ts";
import { cleanHistory } from "../filings/history.ts";
import type { Pack } from "../marketstack.ts";
import { figuresAt, MARKS, splitsOf, type Figures } from "./accounts.ts";
import { checkedBars } from "./bars.ts";
import { joined } from "./bars.server.ts";

export type OwnAccounts = { symbol: string; figures: Figures | null; marks: Record<string, boolean | null>; /** The newest day any figure was filed, also when it is too old to use. */ newest: string | null };
const asJson = (v: unknown): unknown => (typeof v === "string" ? JSON.parse(v) : v);

/** Null when no filed figures of the company are kept. */
export async function ownAccounts(sql: Sql, symbol: string, today: string = new Date().toISOString().slice(0, 10)): Promise<OwnAccounts | null> {
  const s = symbol.toUpperCase(), dot = s.replace(/[-/]/g, ".");
  const [row] = await sql<{ rows: unknown }>`select h.rows from filing_companies c join filing_history h on h.cik = c.cik where c.symbol = any(${[...new Set([s, dot, dot.replaceAll(".", "-")])]}::text[]) and h.days > 0 limit 1`;
  const rows = row ? cleanHistory(asJson(row.rows)) : null;
  if (!rows?.length) return null;
  // The prices only tell a share split from an issue of shares. Without them the change in shares is not known.
  const [pack] = await sql<{ body: unknown; last: string }>`select body, last_day::text as last from marketstack_bars where symbol = ${dot}`;
  const eod = pack ? await sql<Parameters<typeof joined>[1][number]>`select symbol, day::text as day, open, high, low, close, volume, split_factor from marketstack_eod where symbol = ${dot} and day > ${pack.last}::date order by day` : [];
  const b = pack ? checkedBars(dot, joined(JSON.parse(gunzipSync(Buffer.from(pack.body as Uint8Array)).toString("utf8")) as Pack, eod)) : null;
  const figures = figuresAt(rows, today, b?.d.length ? splitsOf(b.d, b.c, b.traded) : () => Number.NaN);
  return { symbol: dot, figures, marks: figures ? Object.fromEntries(MARKS.map((m) => [m.id, m.of(figures)])) : {}, newest: rows[rows.length - 1][0] };
}

// audit24: the stored Under $10 charts' missing sessions (bar-gaps.ts), judged by the second price store. Selects only:
// kv "cheap-context" (one row) and closes_daily for the missing (symbol, session) pairs. Database window only (the route).
import type { Sql } from "../db.ts";
import type { StoredContext } from "../cheap-context.ts";
import { FED_RECORDS, judgePairs, tallyGaps, type DayList } from "./bar-gaps.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

/** The day lists the context store keeps per stock: the breakout digest's 30 bars and the chart digest's 50 volumes. */
export function dayListsOf(ctx: StoredContext | null): DayList[] {
  const out: DayList[] = [];
  for (const [symbol, p] of Object.entries(ctx?.symbols ?? {})) {
    const b = p.breakout?.data;
    if (b && Array.isArray(b.daily) && b.daily.length) out.push({ symbol, store: "breakout", days: b.daily.map((x) => x[0]), at: p.breakout?.at ?? null, newest: b.day ?? null });
    const v = p.chart?.data?.volumes;
    if (Array.isArray(v) && v.length) out.push({ symbol, store: "volumes", days: v.map((x) => x[0]), at: p.chart?.at ?? null, newest: p.chart?.data?.lastDay ?? null });
  }
  return out;
}

export async function readBarGaps(sql: Sql): Promise<Record<string, unknown>> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = 'cheap-context'`;
  const ctx = row ? asJson<StoredContext>(row.value) : null;
  if (!ctx) return { ok: false, why: "no stored Under $10 context (kv cheap-context)" };
  const lists = dayListsOf(ctx);
  const { byStore, pairs } = tallyGaps(lists);
  const uniq = [...new Map(pairs.map((p) => [`${p.symbol}|${p.day}`, p])).values()];
  const closes = new Map<string, string>();
  for (let i = 0; i < uniq.length; i += 500) {
    const part = uniq.slice(i, i + 500);
    const rows = await sql.query<{ symbol: string; day: string; source: string }>(
      "select c.symbol, c.day::text as day, c.source from unnest($1::text[], $2::date[]) as t(s, d) join closes_daily c on c.symbol = t.s and c.day = t.d",
      [part.map((p) => p.symbol), part.map((p) => p.day)],
    );
    for (const r of rows) closes.set(`${r.symbol}|${String(r.day).slice(0, 10)}`, String(r.source));
  }
  const span = judgePairs(uniq.filter((p) => p.where === "span"), closes);
  const newest = judgePairs(uniq.filter((p) => p.where === "newest"), closes);
  return {
    ok: true,
    symbols: Object.keys(ctx.symbols ?? {}).length,
    byStore,
    secondStore: { span, newest },
    fedRecords: FED_RECORDS,
    note: "Sessions an NYSE calendar holds inside each stored list's span that the list lacks, and lists whose newest bar is older than the read's last closed session. withClose: closes_daily holds a close for the stock that session (it traded, and Yahoo's daily chart left that bar out or without a volume); noClose: no stored close (perhaps no trade). Descriptive (register 2026-12-25-audit24-bar-volume-gaps); nothing is changed.",
  };
}

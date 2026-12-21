// The store side of prev-close.ts: the stored closes a gap is settled from. Store reads only; no outside request.
import type { Sql } from "./db.ts";
import { gapOf, settleGap, type Gap, type PrevNote, type StoreCloses } from "./prev-close.ts";

/** Each gap settled from closes_daily (close x adj_factor), then from the every-stock store's packs. Never throws. */
export async function settleGaps(sql: Sql, gaps: ReadonlyMap<string, Gap>): Promise<Map<string, { prev: number | null; note: PrevNote }>> {
  const out = new Map<string, { prev: number | null; note: PrevNote }>();
  const symbols = [...gaps.keys()];
  for (let i = 0; i < symbols.length; i += 1000) {
    const part = symbols.slice(i, i + 1000);
    try {
      const days = [...new Set(part.flatMap((s) => [gaps.get(s)!.want, gaps.get(s)!.had.day]))];
      const rows = await sql.query<{ symbol: string; day: string; close: number }>("select symbol, day::text as day, close * adj_factor as close from closes_daily where symbol = any($1::text[]) and day = any($2::date[])", [part, days]);
      const by = new Map<string, Map<string, number>>();
      for (const r of rows) {
        const m = by.get(String(r.symbol)) ?? new Map<string, number>();
        m.set(String(r.day).slice(0, 10), Number(r.close));
        by.set(String(r.symbol), m);
      }
      const settle = (s: string, more: StoreCloses[]) => settleGap(gaps.get(s)!, [{ store: "closes_daily", closes: by.get(s) ?? new Map() }, ...more]);
      const left: string[] = [];
      for (const s of part) {
        const got = settle(s, []);
        out.set(s, got);
        if (got.prev == null) left.push(s);
      }
      if (!left.length) continue;
      const packs = await (await import("./screener-every.server.ts")).readPacks(sql, left);
      for (const s of left) {
        const p = packs.get(s)?.pack;
        if (p) out.set(s, settle(s, [{ store: "universe_bars", closes: new Map(p.d.map((d, k) => [d, p.c[k]])) }]));
      }
    } catch {
      for (const s of part) if (out.get(s)?.prev == null) out.set(s, { prev: null, note: `unread:${gaps.get(s)!.want}` });
    }
  }
  return out;
}

/** Rows whose note is an unsettled gap, settled; every other row is returned as it is. */
export async function settleRows<T>(sql: Sql, rows: readonly T[], view: { symbol: (r: T) => string; note: (r: T) => PrevNote | null | undefined; put: (r: T, prev: number | null, note: PrevNote) => T }): Promise<T[]> {
  const gaps = new Map<string, Gap>();
  for (const r of rows) {
    const g = gapOf(view.note(r));
    if (g) gaps.set(view.symbol(r), g);
  }
  if (!gaps.size) return [...rows];
  const got = await settleGaps(sql, gaps);
  return rows.map((r) => {
    const s = gapOf(view.note(r)) ? got.get(view.symbol(r)) : undefined;
    return s ? view.put(r, s.prev, s.note) : r;
  });
}

// sig2 (register 2026-12-23-sig2-pack-label-splits): the splits stored for a set of listings between two days, from
// both stores the site keeps: Marketstack's (marketstack_splits, matched by the queue's Marketstack symbol or the
// symbol's Marketstack spelling) and Yahoo's list (dividend_profiles.splits). Store only; no outside host. A store that
// cannot be read gives no splits (the other is still read).
import type { Sql } from "../db.ts";
import { toMs } from "../marketstack.ts";
import type { SplitEvent } from "./pack-splits.ts";

const asJson = <T,>(v: unknown, fallback: T): T => {
  if (v == null) return fallback;
  if (typeof v !== "string") return v as T;
  try {
    return JSON.parse(v) as T;
  } catch {
    return fallback;
  }
};

/** symbol (the site's spelling) -> splits with an effective day after `from` and on or before `to`. */
export async function storedSplits(sql: Sql, symbols: readonly string[], from: string, to: string): Promise<Map<string, SplitEvent[]>> {
  const out = new Map<string, SplitEvent[]>();
  if (!symbols.length) return out;
  const add = (s: string, e: SplitEvent) => {
    const d = String(e.day).slice(0, 10);
    if (!(d > from && d <= to)) return;
    const a = out.get(s);
    if (a) a.push({ day: d, factor: e.factor });
    else out.set(s, [{ day: d, factor: e.factor }]);
  };
  const back = new Map<string, string>();
  for (const s of symbols) back.set(toMs(s), s);
  try {
    const rows = await sql<{ symbol: string; day: string; factor: number }>`
      select coalesce(q.symbol, s.symbol) as symbol, s.day::text as day, s.factor::float8 as factor
      from marketstack_splits s left join marketstack_queue q on q.ms_symbol = s.symbol and q.scope = 'us'
      where s.day > ${from}::date and s.day <= ${to}::date
        and (s.symbol = any(${[...back.keys()]}::text[]) or q.symbol = any(${[...back.keys(), ...symbols]}::text[]))`;
    const want = new Set(symbols);
    for (const r of rows) {
      const raw = String(r.symbol);
      const s = want.has(raw) ? raw : back.get(toMs(raw));
      if (s) add(s, { day: String(r.day), factor: Number(r.factor) });
    }
  } catch {
    /* no Marketstack split store: Yahoo's list is still read */
  }
  try {
    const rows = await sql<{ symbol: string; splits: unknown }>`select symbol, splits from dividend_profiles where symbol = any(${[...symbols]}::text[])`;
    for (const r of rows) for (const x of asJson<Array<{ day?: string; ratio?: number }>>(r.splits, [])) if (x?.day && Number.isFinite(Number(x.ratio))) add(String(r.symbol), { day: String(x.day), factor: Number(x.ratio) });
  } catch {
    /* no Yahoo list stored */
  }
  return out;
}

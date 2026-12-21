// pipeline9: the stored copies of a wrong previous close, found and (only when asked) put right. Reached only by hand:
//   GET /api/collect?only=pipeline7&step=prev-close[&apply=1]   (without apply=1 nothing is written)
// Two stores hold one: kv "day-quotes" (the nightly scans' listing) and universe_names (every stock). Store reads only,
// no outside request. The Explosive board's stored listing for a session is never changed (its registered entry says a
// built row stays); `alsoShown` lists where the old change still stands until the next session replaces it.
import type { Sql } from "../db.ts";
import type { DayQuote } from "../day-listing.ts";
import { addVerdict, emptyTally, judgePrev, olderSessions, type PrevRow, type PrevTally, type StoreBars } from "./prev-repair.ts";

const asJson = <T,>(v: unknown): T | null => (v == null ? null : typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

async function judge(sql: Sql, rows: readonly PrevRow[], until: number, now: () => number): Promise<PrevTally & { stoppedEarly: boolean }> {
  const { readPacks } = await import("../screener-every.server.ts");
  const t = { ...emptyTally(), stoppedEarly: false };
  for (let i = 0; i < rows.length; i += 1000) {
    if (now() > until) {
      t.stoppedEarly = true;
      break;
    }
    const part = rows.slice(i, i + 1000);
    const days = [...new Set(part.map((r) => r.day))].flatMap((d) => { const o = olderSessions(d); return [o.want, ...o.older]; });
    const got = await sql.query<{ symbol: string; day: string; close: number }>("select symbol, day::text as day, close * adj_factor as close from closes_daily where symbol = any($1::text[]) and day = any($2::date[])", [part.map((r) => r.symbol), [...new Set(days)]]);
    const by = new Map<string, Map<string, number>>();
    for (const r of got) {
      const m = by.get(String(r.symbol)) ?? new Map<string, number>();
      m.set(String(r.day).slice(0, 10), Number(r.close));
      by.set(String(r.symbol), m);
    }
    const first = new Map(part.map((r) => [r.symbol, { store: "closes_daily", closes: by.get(r.symbol) ?? new Map<string, number>() } satisfies StoreBars]));
    const more = part.filter((r) => !first.get(r.symbol)!.closes.has(olderSessions(r.day).want)).map((r) => r.symbol);
    const packs = more.length ? await readPacks(sql, more) : new Map();
    for (const r of part) {
      const p = packs.get(r.symbol)?.pack;
      const stores: StoreBars[] = [first.get(r.symbol)!];
      if (p) stores.push({ store: "universe_bars", closes: new Map(p.d.map((d: string, k: number) => [d, p.c[k]] as const)) });
      addVerdict(t, r, judgePrev(r, stores));
    }
  }
  return t;
}

/** Where the wrong change was copied to and stays until the next session's build. */
async function alsoShown(sql: Sql, symbols: readonly string[], from: string): Promise<Record<string, unknown>> {
  if (!symbols.length) return {};
  const one = async (q: string, p: unknown[]) => sql.query(q, p).catch((e: unknown) => ({ error: e instanceof Error ? e.message.slice(0, 160) : "failed" }));
  return {
    boardListing: await one("select s.symbol, k.value->>'day' as day, k.value->'rows'->s.symbol->1 as change from kv k, unnest($1::text[]) as s(symbol) where k.key = 'explosive-board-listing' and k.value->'rows' ? s.symbol", [symbols]),
    board: await one("select r->>'s' as symbol, k.value->>'day' as day, r->'chg' as change, r->'charted' as charted from kv k, jsonb_array_elements(k.value->'rows') r where k.key = 'explosive-board' and r->>'s' = any($1::text[])", [symbols]),
    under10: await one("select s.symbol, k.value->'members'->s.symbol->>'day' as day, k.value->'members'->s.symbol->'chg' as change from kv k, unnest($1::text[]) as s(symbol) where k.key = 'under10-wide' and k.value->'members' ? s.symbol", [symbols]),
    // What the nightly scan first wrote for the row, kept when pipeline7 measured it again by session: a day return
    // equal to the wrong one says the scan's own answer had no close for the session before.
    scanBefore: await one("select c->>'symbol' as symbol, c->>'day' as day, c->'old'->'ret1' as ret1_first, c->'now'->'ret1' as ret1_now, c->>'why' as why from kv k, jsonb_array_elements(k.value->'changes') c where k.key = 'pipeline7-scan-repair' and c->>'symbol' = any($1::text[]) and c->>'day' > $2", [symbols, from]),
  };
}

export async function repairPrevCloses(sql: Sql, opts: { apply: boolean; until?: number; now?: () => number }): Promise<Record<string, unknown>> {
  const now = opts.now ?? Date.now;
  const until = opts.until ?? now() + 200_000;
  // Rows older than ten days are of listings no longer read.
  const from = new Date(now() - 10 * 86_400_000).toISOString().slice(0, 10);
  const [kvRow] = await sql.query<{ value: unknown }>("select value from kv where key = 'day-quotes'", []);
  const quotes = asJson<{ day?: string; rows?: Record<string, DayQuote> }>(kvRow?.value);
  const day = quotes?.day ?? null;
  const quoteRows: PrevRow[] = [];
  if (day) for (const [symbol, q] of Object.entries(quotes?.rows ?? {})) if (Array.isArray(q) && q[0] > 0 && q[1] != null && q[1] > 0) quoteRows.push({ symbol, day, close: q[0], prev: q[1] });
  const uni = (await sql.query<{ symbol: string; day: string; price: number; prev: number }>(
    "select symbol, price_day::text as day, price, prev_close as prev from universe_names where venue <> 'foreign' and price_source in ('yahoo-scan', 'yahoo-wide') and price > 0 and prev_close > 0 and price_day > $1::date order by symbol", [from]))
    .map((r): PrevRow => ({ symbol: String(r.symbol), day: String(r.day).slice(0, 10), close: Number(r.price), prev: Number(r.prev) }));
  const dayQuotes = await judge(sql, quoteRows, until, now);
  const everyStock = await judge(sql, uni, until, now);
  const symbols = [...new Set([...dayQuotes.fixes, ...everyStock.fixes].map((f) => f.symbol))];
  const wrote = { dayQuotes: 0, everyStock: 0 };
  if (opts.apply && day && dayQuotes.fixes.length) {
    const patch = Object.fromEntries(dayQuotes.fixes.map((f) => [f.symbol, [f.close, f.now, quotes!.rows![f.symbol][2], `${f.store}:${f.nowOf}`]]));
    const got = await sql.query<{ key: string }>("update kv set value = jsonb_build_object('day', value->'day', 'at', $2::text, 'rows', (value->'rows') || $3::jsonb), at = now() where key = 'day-quotes' and value->>'day' = $1 returning key", [day, new Date(now()).toISOString(), JSON.stringify(patch)]);
    if (got.length) wrote.dayQuotes = dayQuotes.fixes.length;
  }
  if (opts.apply && everyStock.fixes.length) {
    const got = await sql.query<{ symbol: string }>(
      `update universe_names u set prev_close = r.now, prev_note = r.note from jsonb_to_recordset($1::jsonb) as r(symbol text, day date, prev float8, now float8, note text)
       where u.symbol = r.symbol and u.price_day = r.day and u.prev_close = r.prev returning u.symbol`,
      [JSON.stringify(everyStock.fixes.map((f) => ({ symbol: f.symbol, day: f.day, prev: f.prev, now: f.now, note: `${f.store}:${f.nowOf}` })))]);
    wrote.everyStock = got.length;
  }
  return { at: new Date(now()).toISOString(), day, dayQuotes, everyStock, wrote, alsoShown: await alsoShown(sql, symbols, from) };
}

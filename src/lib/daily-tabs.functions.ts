import { createServerFn } from "@tanstack/react-start";
import type { Follow } from "@/lib/daily-tabs";
import { newYorkNow } from "@/lib/nyse-calendar";
import { plainUnavailable } from "./plain-unavailable.ts";

// Server reads for the Screener table, Volume spikes follow-through, Patterns thumbnails and Holdings at a glance.
// The first two read the site's own store only (kv + screen_days); thumbnails read Yahoo's spark feed, the same
// endpoint and host the board and the trend lines already read (lines.functions.ts), batched 20 a request and kept
// 30 minutes per market on the server. On a 403/418/429/451 or an HTML answer the reader pauses Yahoo spark for the
// day on this server and never switches hosts.

const SYMBOL = /^[A-Z][A-Z0-9.-]{0,9}$/;

export type StockExtra = {
  pile: "growing" | "shrinking" | "flat" | null;
  pilePct: number | null;
  pileEnd: string | null;
  quarterEnd: string | null;
  newerReported: string | null;
  figuresReadAt: string | null;
  dtc: number | null;
  dtcDate: string | null;
};
export type StockExtras = { rows: Record<string, StockExtra>; at: string };

/** Cash pile, financials freshness and FINRA days to cover for up to 300 stocks, from the site's store. Never throws. */
export const loadStockExtras = createServerFn({ method: "POST" })
  .validator((input: { symbols: string[] }) => ({
    symbols: [...new Set((Array.isArray(input?.symbols) ? input.symbols : []).map((s) => String(s ?? "").trim().toUpperCase()).filter((s) => SYMBOL.test(s)))].slice(0, 300),
  }))
  .handler(async ({ data }): Promise<StockExtras> => {
    const rows: Record<string, StockExtra> = {};
    // The New York day (formulas1): the UTC date shows tomorrow's reports as out in US evenings.
    const today = newYorkNow(Date.now()).day;
    const blank = (): StockExtra => ({ pile: null, pilePct: null, pileEnd: null, quarterEnd: null, newerReported: null, figuresReadAt: null, dtc: null, dtcDate: null });
    if (!data.symbols.length) return { rows, at: new Date().toISOString() };
    try {
      const [{ getSql }, { figuresFor }, { cashPile, pileDirection }, { newerReported, reportedOf }, { loadReported }] = await Promise.all([
        import("@/lib/db"),
        import("@/lib/growth-any.server"),
        import("@/lib/cash-pile"),
        import("@/lib/financials-fresh"),
        import("@/lib/financials-fresh.server"),
      ]);
      const sql = await getSql();
      const [figs, reported] = await Promise.all([figuresFor(sql, data.symbols), loadReported(sql)]);
      for (const [s, got] of figs) {
        const f = got.stored.figures;
        if (!f) continue;
        const pile = cashPile(f.flows ?? (f.balance ? [f.balance] : null), today);
        const quarterEnd = [f.quarters?.[f.quarters.length - 1]?.end, f.balance?.end].filter((x): x is string => !!x).sort().pop() ?? null;
        rows[s] = { ...blank(), pile: pileDirection(pile), pilePct: pile?.prior?.pct ?? null, pileEnd: pile?.end ?? null, quarterEnd, newerReported: newerReported(quarterEnd, reportedOf(reported, s), today), figuresReadAt: got.stored.readAt ?? null };
      }
    } catch { /* figures are optional */ }
    try {
      const { readingsFor } = await import("@/lib/short-interest.server");
      for (const [s, r] of await readingsFor(data.symbols)) {
        const row = (rows[s] ??= blank());
        row.dtc = r.daysToCover != null && Number.isFinite(r.daysToCover) && r.daysToCover < 999.99 ? r.daysToCover : null;
        row.dtcDate = r.date;
      }
    } catch { /* short interest is optional */ }
    return { rows, at: new Date().toISOString() };
  });

export type SpikeFollowLoad = { follow: Record<string, Follow>; days: number; first: string | null; last: string | null; unavailable: string | null };

let followKept: { at: number; value: SpikeFollowLoad } | null = null;

/** Follow-through of the stored spike lists (kv "spikes-history", with "spikes-prev" and "spikes"), graded on screen_days. */
export const loadSpikeFollow = createServerFn({ method: "GET" }).handler(async (): Promise<SpikeFollowLoad> => {
  if (followKept && Date.now() - followKept.at < 30 * 60_000) return followKept.value;
  try {
    const [{ getSql }, { appendSpikeHistory, followThrough, forwardReturn }] = await Promise.all([import("@/lib/db"), import("@/lib/daily-tabs")]);
    const sql = await getSql();
    const kv = await sql<{ key: string; value: unknown }>`select key, value from kv where key in ('spikes-history', 'spikes-prev', 'spikes')`;
    const as = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
    const by = new Map(kv.map((r) => [r.key, r.value]));
    let hist = by.has("spikes-history") ? as<import("@/lib/daily-tabs").SpikeHistory>(by.get("spikes-history")) : { days: {} };
    for (const k of ["spikes-prev", "spikes"]) {
      const v = by.has(k) ? as<{ day?: string; rows?: Array<{ symbol: string; kinds: string[] }> }>(by.get(k)) : null;
      if (v?.day && Array.isArray(v.rows) && !hist.days[v.day]) hist = appendSpikeHistory(hist, v.day, v.rows);
    }
    const days = Object.keys(hist.days).sort();
    if (!days.length) return { follow: {}, days: 0, first: null, last: null, unavailable: null };
    const symbols = [...new Set(days.flatMap((d) => hist.days[d].map(([s]) => s)))];
    const rows = await sql<{ symbol: string; day: string; ret1: number }>`select symbol, day::text as day, ret1 from screen_days where day > ${days[0]}::date and symbol = any(${symbols}::text[]) and ret1 is not null`;
    const per = new Map<string, Array<{ day: string; ret1: number }>>();
    for (const r of rows) {
      const list = per.get(String(r.symbol)) ?? [];
      list.push({ day: String(r.day).slice(0, 10), ret1: Number(r.ret1) });
      per.set(String(r.symbol), list);
    }
    const entries = days.flatMap((d) => hist.days[d].map(([s, kinds]) => ({ day: d, kinds, fwd: forwardReturn(per.get(s) ?? [], d, 5) })));
    const value: SpikeFollowLoad = { follow: followThrough(entries), days: days.length, first: days[0], last: days[days.length - 1], unavailable: null };
    followKept = { at: Date.now(), value };
    return value;
  } catch (error) {
    return { follow: {}, days: 0, first: null, last: null, unavailable: plainUnavailable(error, "The database did not answer.", "daily-tabs.functions.ts") };
  }
});

export type Thumbs = { closes: Record<string, number[]>; at: string; paused: string | null };

const thumbKept = new Map<string, { at: number; closes: number[] }>();
let sparkPausedDay: string | null = null;

/** Three months of daily closes per market, for chart thumbnails. At most 60 ids a call. */
export const loadThumbs = createServerFn({ method: "POST" })
  .validator((input: { ids: string[] }) => ({ ids: [...new Set((Array.isArray(input?.ids) ? input.ids : []).map((id) => String(id ?? "").replace(/[^A-Za-z0-9.=^-]/g, "")).filter(Boolean))].slice(0, 60) }))
  .handler(async ({ data }): Promise<Thumbs> => {
    const now = Date.now();
    const today = new Date(now).toISOString().slice(0, 10);
    const closes: Record<string, number[]> = {};
    const want: string[] = [];
    for (const id of data.ids) {
      const hit = thumbKept.get(id);
      if (hit && now - hit.at < 30 * 60_000) closes[id] = hit.closes;
      else want.push(id);
    }
    if (sparkPausedDay === today) return { closes, at: new Date(now).toISOString(), paused: "Yahoo refused this site today; thumbnails pause until tomorrow." };
    // A board id is not always Yahoo's symbol (a few coins carry a number on Yahoo); the answer is keyed back by board id.
    const { yahooCoin } = await import("@/lib/market.functions");
    const yahooOf = new Map(want.map((id) => [yahooCoin(id), id]));
    const { sparkCloses } = await import("@/lib/daily-tabs");
    // The batches of 20 are asked together (they used to wait on one another, up to 12 s each: 11.5 s in the
    // 2026-12-07 sweep), from the same reader and host, with an 8-second limit each.
    const symbols = [...yahooOf.keys()];
    const chunks: string[][] = [];
    for (let i = 0; i < symbols.length; i += 20) chunks.push(symbols.slice(i, i + 20));
    let refused: number | null = null;
    await Promise.all(chunks.map(async (chunk) => {
      try {
        const res = await fetch(`https://query1.finance.yahoo.com/v7/finance/spark?symbols=${chunk.map(encodeURIComponent).join(",")}&range=3mo&interval=1d`, {
          headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" },
          signal: AbortSignal.timeout(8000),
        });
        const type = res.headers.get("content-type") ?? "";
        if ([403, 418, 429, 451].includes(res.status) || /text\/html/i.test(type)) {
          refused = res.status;
          await res.body?.cancel().catch(() => undefined);
          return;
        }
        if (!res.ok) return;
        for (const [sym, list] of sparkCloses(await res.json())) {
          const id = yahooOf.get(sym) ?? sym;
          closes[id] = list;
          thumbKept.set(id, { at: now, closes: list });
        }
      } catch { /* one batch can fail; its markets show "–" */ }
    }));
    if (refused != null) {
      sparkPausedDay = today;
      return { closes, at: new Date(now).toISOString(), paused: `Yahoo answered ${refused}; thumbnails pause until tomorrow.` };
    }
    return { closes, at: new Date(now).toISOString(), paused: null };
  });

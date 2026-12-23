import { createServerFn } from "@tanstack/react-start";
import { plainUnavailable } from "./plain-unavailable.ts";

// The Stocks page's 5- and 20-day change columns and its sector groups. Both come from what the site already stores:
// the daily scan's `screen_days` rows (ret5, ret20, measured at that day's close) and the stock universe's sector.
// One read of the newest stored day, kept in this server's memory for ten minutes, so a page view makes no outside
// request and the table is not read again on every 15-second board poll.

export type BoardTrend = { ret5: number | null; ret20: number | null; sec: string | null; /** "yahoo" when the figures are from Yahoo's daily closes (a row the scan does not cover). */ from?: "yahoo" };
export type BoardTrends = {
  day: string | null;
  rows: Record<string, BoardTrend>;
  unavailable: string | null;
  /** The rows the scan does not cover (mostly funds), filled from Yahoo's daily closes: how many, to which close, and a note (a pause, or how many start from a stored close). */
  others?: { count: number; day: string | null; paused: string | null };
  /** tabs29: rows still to be read from Yahoo: the page shows what is stored first and asks once more for these. */
  toRead?: number;
};

// Rows the scan does not cover (tabs upgrade 2026-12-07): Yahoo's batched spark answer (query1.finance.yahoo.com, the
// host the site already reads for charts and thumbnails), three months of daily closes, 20 symbols a request, four
// requests at a time, kept six hours per symbol on this server. A 403/418/429/451 or an HTML answer pauses this reader
// for the day on this server; it never switches hosts.
const OTHER_KEEP_MS = 6 * 3600_000;
// stocks6: 1,200 (was 600). The page sends its rows largest day move first, so the cap and the 8-second budget fall on the rows least likely to be on screen.
const OTHER_MAX = 1200;
const otherKept = new Map<string, { at: number; trend: import("@/lib/fund-trends").FundTrend }>();
let otherPausedDay: string | null = null;

async function otherTrends(symbols: string[], now: number, keptOnly = false): Promise<{ trends: Map<string, import("@/lib/fund-trends").FundTrend>; paused: string | null; toRead?: number }> {
  const { sparkDaily, fundTrend, usTrend } = await import("@/lib/fund-trends");
  const { closesOf, usListing } = await import("@/lib/pipeline10/dropped");
  const { fillDropped } = await import("@/lib/pipeline10/dropped.server");
  const us = new Map<string, import("@/lib/pipeline10/dropped").Closes>();
  const { lastClosedSession } = await import("@/lib/nyse-calendar");
  const through = lastClosedSession(now);
  const today = new Date(now).toISOString().slice(0, 10);
  const trends = new Map<string, import("@/lib/fund-trends").FundTrend>();
  const want: string[] = [];
  for (const s of symbols.slice(0, OTHER_MAX)) {
    const hit = otherKept.get(s);
    if (hit && now - hit.at < OTHER_KEEP_MS) trends.set(s, hit.trend);
    else want.push(s);
  }
  if (keptOnly) return { trends, paused: null, toRead: otherPausedDay === today ? 0 : want.length };
  if (otherPausedDay === today) return { trends, paused: "Yahoo refused this read today; the rest show – until tomorrow." };
  const chunks: string[][] = [];
  for (let i = 0; i < want.length; i += 20) chunks.push(want.slice(i, i + 20));
  let refused: number | null = null;
  // At most about eight seconds of reading a call; a symbol not reached is read on the next call.
  const until = Date.now() + 8000;
  for (let i = 0; i < chunks.length && refused == null && Date.now() < until; i += 4) {
    await Promise.all(chunks.slice(i, i + 4).map(async (chunk) => {
      try {
        const res = await fetch(`https://query1.finance.yahoo.com/v7/finance/spark?symbols=${chunk.map(encodeURIComponent).join(",")}&range=3mo&interval=1d`, {
          headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" },
          signal: AbortSignal.timeout(6000),
        });
        const type = res.headers.get("content-type") ?? "";
        if ([403, 418, 429, 451].includes(res.status) || /text\/html/i.test(type)) {
          refused = res.status;
          await res.body?.cancel().catch(() => undefined);
          return;
        }
        if (!res.ok) return;
        for (const [sym, closes] of sparkDaily(await res.json())) {
          if (usListing(sym)) {
            us.set(sym, closesOf(closes));
            continue;
          }
          const trend = fundTrend(closes, through);
          trends.set(sym, trend);
          otherKept.set(sym, { at: now, trend });
        }
      } catch { /* one batch can fail; its rows show "–" */ }
    }));
  }
  // pipeline10: US rows are counted in sessions, a session Yahoo's answer left out taken from the site's stored closes.
  for (const [sym, s] of (await fillDropped(us, { sessions: 21 })).series) {
    const trend = usTrend(s, through);
    trends.set(sym, trend);
    otherKept.set(sym, { at: now, trend });
  }
  const stored = [...trends.values()].filter((t) => t.stored).length;
  const storedNote = stored ? `${stored} of them start from the site's own stored close, for a session Yahoo's answer left out.` : null;
  if (refused != null) {
    otherPausedDay = today;
    return { trends, paused: `Yahoo answered ${refused}; the rest show – until tomorrow.` };
  }
  return { trends, paused: storedNote };
}

const KEEP_MS = 10 * 60_000;
let kept: { at: number; day: string | null; rows: Map<string, { ret5: number | null; ret20: number | null }> } | null = null;
const numOrNull = (v: unknown): number | null => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));

export const loadBoardTrends = createServerFn({ method: "POST" })
  .validator((input: { symbols: string[]; /** tabs29: answer at once from what is stored, saying how many are left (toRead). */ stored?: boolean }) => ({
    symbols: (Array.isArray(input?.symbols) ? input.symbols : []).map((s) => String(s).trim().toUpperCase().replace(/[^A-Z0-9.^=-]/g, "").slice(0, 16)).filter(Boolean).slice(0, 2000),
    stored: input?.stored === true,
  }))
  .handler(async ({ data }): Promise<BoardTrends> => {
    try {
      if (!kept || Date.now() - kept.at > KEEP_MS) {
        const { getSql } = await import("@/lib/db");
        const sql = await getSql();
        const [meta] = await sql<{ day: string | null }>`select max(day)::text as day from screen_days`;
        const rows = meta?.day ? await sql<{ symbol: string; ret5: unknown; ret20: unknown }>`select symbol, ret5, ret20 from screen_days where day = ${meta.day}::date` : [];
        kept = { at: Date.now(), day: meta?.day ?? null, rows: new Map(rows.map((r) => [String(r.symbol), { ret5: numOrNull(r.ret5), ret20: numOrNull(r.ret20) }])) };
      }
      const { universe } = await import("@/lib/universe-data");
      const wanted = new Set(data.symbols);
      const sectors = new Map<string, string>();
      for (const market of universe.markets) if (wanted.has(market.s)) sectors.set(market.s, market.sec);
      const out: Record<string, BoardTrend> = {};
      const uncovered: string[] = [];
      for (const symbol of data.symbols) {
        const r = kept.rows.get(symbol);
        const sec = sectors.get(symbol) ?? null;
        if (r || sec) out[symbol] = { ret5: r?.ret5 ?? null, ret20: r?.ret20 ?? null, sec };
        if (!r || (r.ret5 == null && r.ret20 == null)) uncovered.push(symbol);
      }
      let others: BoardTrends["others"] = undefined;
      let toRead = 0;
      if (uncovered.length) {
        const { newestDay } = await import("@/lib/fund-trends");
        const got = await otherTrends(uncovered, Date.now(), data.stored).catch(() => ({ trends: new Map(), paused: "The Yahoo read failed.", toRead: undefined }));
        toRead = got.toRead ?? 0;
        let count = 0;
        for (const [symbol, t] of got.trends) {
          if (t.ret5 == null && t.ret20 == null) continue;
          out[symbol] = { ret5: t.ret5, ret20: t.ret20, sec: out[symbol]?.sec ?? sectors.get(symbol) ?? null, from: "yahoo" };
          count++;
        }
        others = { count, day: newestDay(got.trends.values()), paused: got.paused };
      }
      return { day: kept.day, rows: out, unavailable: null, others, ...(toRead ? { toRead } : {}) };
    } catch (error) {
      return { day: null, rows: {}, unavailable: plainUnavailable(error, "The database did not answer.", "board-trends.functions.ts") };
    }
  });

export type SinceDay = { day: string | null; rows: Record<string, { change: number; sessions: number }>; unavailable: string | null };

/**
 * Each symbol's change from the `after` close to the newest stored close, compounded from the scan's stored one-day
 * moves (ret1), so a split inside the window does not read as a crash (audit C4). Only sessions after `after` count.
 */
export const loadSinceDay = createServerFn({ method: "POST" })
  .validator((input: { symbols: string[]; after: string }) => ({
    symbols: (Array.isArray(input?.symbols) ? input.symbols : []).map((s) => String(s).trim().toUpperCase().replace(/[^A-Z0-9.^=-]/g, "").slice(0, 16)).filter(Boolean).slice(0, 500),
    after: /^\d{4}-\d{2}-\d{2}$/.test(String(input?.after ?? "")) ? String(input.after) : "",
  }))
  .handler(async ({ data }): Promise<SinceDay> => {
    if (!data.after || !data.symbols.length) return { day: null, rows: {}, unavailable: null };
    try {
      const { getSql } = await import("@/lib/db");
      const sql = await getSql();
      const rows = await sql<{ symbol: string; growth: unknown; n: unknown; last: string | null }>`
        select symbol, exp(sum(ln(greatest(1 + ret1, 0.0001)))) as growth, count(*)::int as n, max(day)::text as last
        from screen_days where day > ${data.after}::date and symbol = any(${data.symbols}::text[]) and ret1 is not null
        group by symbol`;
      const out: Record<string, { change: number; sessions: number }> = {};
      let last: string | null = null;
      for (const r of rows) {
        const g = Number(r.growth);
        if (!Number.isFinite(g)) continue;
        out[String(r.symbol)] = { change: g - 1, sessions: Number(r.n) };
        if (r.last && (!last || r.last > last)) last = r.last;
      }
      return { day: last, rows: out, unavailable: null };
    } catch (error) {
      return { day: null, rows: {}, unavailable: plainUnavailable(error, "The database did not answer.", "board-trends.functions.ts") };
    }
  });

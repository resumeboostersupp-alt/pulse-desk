// "My day" (nextlevel bet 3): one stored read for Today's first section, the MCP my_day tool and nothing else. For the
// person's watched stocks: next company events within 7 days, the passed conformal range of the newest weekly row and
// the last stored close against it, the last session's move. For their tracked bets: the price of the side they hold
// now, its change since the last daily mark, when it settles and the stored result. Market-wide releases today. The
// person's newest alerts. Every figure is read from this site's own tables; no outside host is asked.
import type { Sql } from "../db.ts";
import { macroCatalysts, marketCatalysts, type Lite, type StoredRelease } from "../catalysts.ts";
import { newYorkNow, nextSession } from "../nyse-calendar.ts";
import { RANGE_TEST_ID, betLine, nextEventsFor, type BetLine, type DayEvent } from "./rules.ts";
import { readTracked, readWatchList, recentAlerts, type AlertRow, type TrackedRow } from "./store.server.ts";

export type MyDayStock = {
  symbol: string;
  events: DayEvent[];
  last: { day: string; close: number; move: number | null } | null;
  range: { slot: string; horizon: 5 | 20; through: string; lo: number; hi: number; side: "inside" | "above" | "below" | null } | null;
};
export type MyDayBet = TrackedRow & { line: BetLine; settlesInHours: number | null };
export type MyDayView = {
  at: string;
  today: string;
  person: string | null;
  stocks: MyDayStock[];
  bets: MyDayBet[];
  releases: Array<{ title: string; time: string | null; kind: string }>;
  alerts: AlertRow[];
  rangeTest: { id: string; words: string };
  unavailable: string[];
};

const num = (x: unknown) => (x == null ? null : Number.isFinite(Number(x)) ? Number(x) : null);
const json = <T>(v: unknown): T | null => (v == null ? null : ((typeof v === "string" ? JSON.parse(v) : v) as T));
const sessionsAfter = (day: string, n: number) => {
  let d = day;
  for (let i = 0; i < n; i++) d = nextSession(d);
  return d;
};

/** My day for a signed-in person (their server copy), or for a list a browser sent when no one is signed in. */
export async function loadMyDay(sql: Sql, who: { person: string | null; symbols?: readonly string[] }, nowMs = Date.now()): Promise<MyDayView> {
  const today = newYorkNow(nowMs).day;
  const unavailable: string[] = [];
  const symbols = who.person ? await readWatchList(sql, who.person) : [...(who.symbols ?? [])];
  const tracked = who.person ? await readTracked(sql, who.person) : [];
  const stocks: MyDayStock[] = symbols.map((symbol) => ({ symbol, events: [], last: null, range: null }));
  const bySymbol = new Map(stocks.map((s) => [s.symbol, s]));

  const [nextKv, macroKv] = await Promise.all([
    sql<{ value: unknown }>`select value from kv where key = 'catalysts-next'`.catch(() => (unavailable.push("company calendar"), [])),
    sql<{ value: unknown }>`select value from kv where key = 'catalysts-macro'`.catch(() => (unavailable.push("market calendar"), [])),
  ]);
  const recs = json<{ recs?: Record<string, Lite> }>(nextKv[0]?.value)?.recs ?? {};
  for (const s of stocks) s.events = nextEventsFor(recs[s.symbol], today, 7);

  if (symbols.length) {
    try {
      const closes = await sql<{ symbol: string; d: string[]; c: number[] }>`select symbol, array_agg(day::text order by day desc) as d, array_agg((close * adj_factor)::float8 order by day desc) as c from (select symbol, day, close, adj_factor, row_number() over (partition by symbol order by day desc) as n from closes_daily where symbol = any(${symbols as string[]}::text[]) and day > ${today}::date - 14) t where n <= 2 group by symbol`; // by the view's own day, not the database's (ops1)
      for (const r of closes) {
        const s = bySymbol.get(r.symbol);
        if (!s || !r.d?.length) continue;
        const c0 = Number(r.c[0]), c1 = r.c.length > 1 ? Number(r.c[1]) : NaN;
        s.last = { day: String(r.d[0]).slice(0, 10), close: c0, move: c1 > 0 ? c0 / c1 - 1 : null };
      }
      const [latest] = await sql<{ id: number; slot: string }>`select id, slot from estimates where kind = 'm5-stock-ranges-day' and subject = 'stocks' order by slot desc limit 1`;
      if (latest) {
        const slot = String(latest.slot).slice(0, 10);
        const h5End = sessionsAfter(slot, 5), h20End = sessionsAfter(slot, 20);
        const rows = await sql<{ r: unknown }>`select r from estimates e cross join lateral jsonb_array_elements(e.detail->'rows') as r where e.id = ${latest.id} and r->>0 = any(${symbols as string[]}::text[])`;
        for (const { r } of rows) {
          const a = json<unknown[]>(r) ?? [];
          const s = bySymbol.get(String(a[0]));
          if (!s) continue;
          const onDay = s.last?.day ?? today;
          const horizon: 5 | 20 = onDay <= h5End ? 5 : 20;
          const lo = num(horizon === 5 ? a[3] : a[6]), hi = num(horizon === 5 ? a[4] : a[7]);
          if (lo == null || hi == null || onDay > h20End) continue;
          const after = s.last && s.last.day > slot;
          s.range = { slot, horizon, through: horizon === 5 ? h5End : h20End, lo, hi, side: after ? (s.last!.close > hi ? "above" : s.last!.close < lo ? "below" : "inside") : null };
        }
      }
    } catch {
      unavailable.push("stored closes and ranges");
    }
  }

  let bets: MyDayBet[] = [];
  if (tracked.length) {
    try {
      const keys = tracked.map((t) => `${t.venue}|${t.id}`);
      const live = await sql<{ venue: string; id: string; price: number | null; bid: number | null; ask: number | null; closes_at: unknown }>`select venue, id, price, bid, ask, closes_at from bets where venue || '|' || id = any(${keys}::text[])`;
      const marks = await sql<{ venue: string; id: string; price: number }>`select distinct on (venue, id) venue, id, price from bet_marks where venue || '|' || id = any(${keys}::text[]) and day < ${today}::date order by venue, id, day desc`;
      const results = await sql<{ venue: string; id: string; yes: boolean | null }>`select venue, id, yes from bet_results where venue || '|' || id = any(${keys}::text[])`;
      const L = new Map(live.map((r) => [`${r.venue}|${r.id}`, r]));
      const M = new Map(marks.map((r) => [`${r.venue}|${r.id}`, Number(r.price)]));
      const R = new Map(results.map((r) => [`${r.venue}|${r.id}`, r.yes]));
      bets = tracked.map((t) => {
        const k = `${t.venue}|${t.id}`;
        const l = L.get(k);
        const closes = l?.closes_at ? new Date(l.closes_at as string).toISOString() : t.closes_at;
        const line = betLine(t, l ? { price: num(l.price), bid: num(l.bid), ask: num(l.ask) } : null, M.get(k) ?? null, R.has(k) ? R.get(k) : undefined);
        return { ...t, closes_at: closes, line, settlesInHours: closes ? Math.round((Date.parse(closes) - nowMs) / 3600_000) : null };
      });
    } catch {
      unavailable.push("tracked bets' prices");
      bets = tracked.map((t) => ({ ...t, line: { state: "unknown", now: null, change: null, perContract: null }, settlesInHours: null }));
    }
  }

  const macro = json<{ releases?: StoredRelease[] }>(macroKv[0]?.value);
  const releases = [...macroCatalysts(today, 1, macro?.releases ?? []), ...marketCatalysts(today, 1)]
    .filter((c) => c.date === today)
    .map((c) => ({ title: c.title, time: c.time, kind: c.kind }));

  const alerts = who.person ? await recentAlerts(sql, who.person, { days: 3, limit: 8 }).catch(() => (unavailable.push("your alerts"), [])) : [];
  return {
    at: new Date(nowMs).toISOString(),
    today,
    person: who.person,
    stocks,
    bets,
    releases,
    alerts,
    rangeTest: { id: RANGE_TEST_ID, words: "Passed on history: about 80 in 100 closes landed inside the range (survivors only). Its live record is on Track record." },
    unavailable,
  };
}

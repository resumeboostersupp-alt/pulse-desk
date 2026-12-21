// pipeline10, read only: do the sessions closes_daily lacks lie on the line between their neighbours, are such sessions
// always missing, and what does a missing session do to a move counted by position. Replaces pipeline9's count of halfway
// closes, which joined every stock's rows and hit the statement time limit: only stocks with a missing session are read.
//   GET /api/collect?only=audit1&family=dropped-days[&history=1]   history=1 adds Marketstack's stored history (slower)
import { gunzipSync } from "node:zlib";
import type { Sql } from "../db.ts";
import { onLineToTheCent } from "./dropped.ts";

type Row = { day: string; close: number; source: string };
export type Judged = { symbol: string; day: string; close: number; before: number; after: number; run: number; onLine: boolean };

const day10 = (x: unknown) => String(x).slice(0, 10);

/** Marketstack's stored history packs (raw closes) from a day on, a few stocks a read: each pack is about 150 kB. */
export async function msHistory(sql: Sql, symbols: readonly string[], from: string, until: () => boolean = () => false): Promise<{ closes: Map<string, Map<string, number>>; read: number }> {
  const closes = new Map<string, Map<string, number>>();
  let read = 0;
  for (let i = 0; i < symbols.length && !until(); i += 25) {
    const part = symbols.slice(i, i + 25);
    const rows = await sql.query<{ symbol: string; body: Uint8Array }>("select t.s as symbol, m.body from unnest($1::text[]) as t(s) join marketstack_bars m on m.symbol = replace(t.s, '-', '.')", [part]);
    read += part.length;
    for (const r of rows) {
      try {
        const p = JSON.parse(gunzipSync(Buffer.from(r.body)).toString("utf8")) as { d: string[]; c: number[] };
        closes.set(String(r.symbol), new Map(p.d.flatMap((d, k) => (d > from && p.c[k] > 0 ? [[d, p.c[k]] as const] : []))));
      } catch {
        /* an unreadable pack holds nothing */
      }
    }
  }
  return { closes, read };
}

/** Each missing (or since filled) session of one stock set against the line between the answer's own closes either side. Pure. */
export function judgeMissing(symbol: string, rows: readonly Row[], sessions: readonly string[], second: ReadonlyMap<string, number>): { judged: Judged[]; noClose: number; apart: number } {
  const own = rows.filter((r) => r.source === "yahoo-spark");
  const at = new Map(own.map((r) => [r.day, r.close]));
  const stored = new Map(rows.map((r) => [r.day, r.close]));
  const out = { judged: [] as Judged[], noClose: 0, apart: 0 };
  if (own.length < 2) return out;
  const span = sessions.filter((d) => d >= own[0].day && d <= own[own.length - 1].day);
  for (let i = 1; i < span.length - 1; i++) {
    if (at.has(span[i])) continue;
    let a = i;
    let b = i;
    while (a > 0 && !at.has(span[a])) a--;
    while (b < span.length - 1 && !at.has(span[b])) b++;
    const close = second.get(span[i]) ?? stored.get(span[i]);
    const [before, after] = [at.get(span[a])!, at.get(span[b])!];
    if (close == null) out.noClose++;
    // Another listing or share basis: the second source must agree on both sides, where it holds them.
    else if ([a, b].some((k) => second.has(span[k]) && Math.abs(second.get(span[k])! / at.get(span[k])! - 1) > 0.005)) out.apart++;
    else out.judged.push({ symbol, day: span[i], close, before, after, run: b - a - 1, onLine: onLineToTheCent({ day: span[a], close: before }, { day: span[i], close }, { day: span[b], close: after }) });
  }
  return out;
}

/** 5- and 20-session moves by position in the answer against the same by session, on the sessions after a missing one. Pure. */
export function positionErrors(rows: readonly Row[], judged: readonly Judged[], sessions: readonly string[]): Array<{ day: string; n: 5 | 20; byPosition: number; bySession: number }> {
  const answer = rows.filter((r) => r.source === "yahoo-spark");
  const full = new Map([...answer.map((r) => [r.day, r.close] as const), ...judged.map((j) => [j.day, j.close] as const)]);
  const lost = new Set(judged.map((j) => j.day));
  const at = new Map(sessions.map((d, i) => [d, i]));
  const out: Array<{ day: string; n: 5 | 20; byPosition: number; bySession: number }> = [];
  answer.forEach((r, i) => {
    const s = at.get(r.day);
    if (s == null) return;
    for (const n of [5, 20] as const) {
      if (i < n || s < n || !sessions.slice(s - n, s).some((d) => lost.has(d))) continue;
      const base = full.get(sessions[s - n]);
      if (base != null) out.push({ day: r.day, n, byPosition: r.close / answer[i - n].close - 1, bySession: r.close / base - 1 });
    }
  });
  return out;
}

/** Closes on the line that the answers of the first two-year read still hold (before `lastDay`), over every stock. One window over the primary key. */
const HELD_SQL = `
  with r as (select symbol, day, source, close::float4::float8 as b, lag(close::float4::float8) over w as a, lead(close::float4::float8) over w as c, lag(day) over w as da, lead(day) over w as dc
    from closes_daily where day > $1::date and day <= $2::date window w as (partition by symbol order by day))
  select count(*)::int as rows, count(*) filter (where a + (c - a) * ((day - da)::float8 / (dc - da)) = b)::int as held,
    count(*) filter (where abs(a + (c - a) * ((day - da)::float8 / (dc - da)) - b) <= 0.0001)::int as held_to_the_cent
  from r where a is not null and c is not null and source = 'yahoo-spark'`;

export async function readDroppedDays(sql: Sql, opts: { history?: boolean; minStocks?: number; windowDays?: number; firstRead?: string; now?: () => number; until?: number } = {}): Promise<Record<string, unknown>> {
  const now = opts.now ?? Date.now;
  const until = opts.until ?? now() + 200_000;
  const from = new Date(now() - (opts.windowDays ?? 120) * 86_400_000).toISOString().slice(0, 10);
  const sessions = (await sql.query<{ day: string }>("select day::text as day from closes_daily where day > $1::date group by day having count(*) > $2::int order by day", [from, opts.minStocks ?? 500])).map((r) => day10(r.day));
  const lacking = (await sql.query<{ symbol: string }>(
    `with r as (select symbol, min(day) as a, max(day) as b, count(*) filter (where source = 'yahoo-spark')::int as n from closes_daily where day = any($1::date[]) group by symbol),
       s as (select day, row_number() over (order by day)::int as k from unnest($1::date[]) as t(day))
     select r.symbol from r join s x on x.day = r.a join s y on y.day = r.b where r.n < y.k - x.k + 1 order by 1`, [sessions])).map((r) => String(r.symbol));
  const series = new Map<string, Row[]>();
  const second = new Map<string, Map<string, number>>();
  for (let i = 0; i < lacking.length; i += 200) {
    const part = lacking.slice(i, i + 200);
    for (const r of await sql.query<{ symbol: string; day: string; close: number; source: string }>("select symbol, day::text as day, close, source from closes_daily where symbol = any($1::text[]) and day > $2::date order by symbol, day", [part, from])) {
      const list = series.get(String(r.symbol)) ?? [];
      list.push({ day: day10(r.day), close: Number(r.close), source: String(r.source) });
      series.set(String(r.symbol), list);
    }
    for (const r of await sql.query<{ symbol: string; day: string; close: number }>(
      "select replace(q.symbol, '.', '-') as symbol, e.day::text as day, e.close from marketstack_queue q join marketstack_eod e on e.symbol = q.ms_symbol where q.scope = 'us' and q.symbol = any($1::text[]) and e.day > $2::date and e.close > 0",
      [[...new Set(part.flatMap((s) => [s, s.replace(/-/g, ".")]))], from])) {
      const m = second.get(String(r.symbol)) ?? new Map<string, number>();
      m.set(day10(r.day), Number(r.close));
      second.set(String(r.symbol), m);
    }
  }
  let historyRead = 0;
  if (opts.history) {
    const h = await msHistory(sql, lacking, from, () => now() > until);
    historyRead = h.read;
    for (const [s, m] of h.closes) second.set(s, new Map([...m, ...(second.get(s) ?? [])]));
  }
  const judged: Judged[] = [];
  const count = { noClose: 0, apart: 0 };
  const errors: Array<{ symbol: string; day: string; n: 5 | 20; byPosition: number; bySession: number }> = [];
  let base = 0;
  let baseOn = 0;
  for (const s of lacking) {
    const ms = second.get(s) ?? new Map<string, number>();
    const j = judgeMissing(s, series.get(s) ?? [], sessions, ms);
    judged.push(...j.judged);
    count.noClose += j.noClose;
    count.apart += j.apart;
    for (const e of positionErrors(series.get(s) ?? [], j.judged, sessions)) errors.push({ symbol: s, ...e });
    // What chance gives: every session of the same stocks in Marketstack's own bars.
    for (let i = 1; i < sessions.length - 1; i++) {
      const [a, b, c] = [ms.get(sessions[i - 1]), ms.get(sessions[i]), ms.get(sessions[i + 1])];
      if (a == null || b == null || c == null) continue;
      base++;
      if (onLineToTheCent({ day: sessions[i - 1], close: a }, { day: sessions[i], close: b }, { day: sessions[i + 1], close: c })) baseOn++;
    }
  }
  const [held] = await sql.query<{ rows: number; held: number; held_to_the_cent: number }>(HELD_SQL, [from, opts.firstRead ?? "2026-12-07"]);
  const size = (n: 5 | 20) => {
    const x = errors.filter((e) => e.n === n).map((e) => Math.abs(e.byPosition - e.bySession)).sort((p, q) => p - q);
    return { rows: x.length, median: x[x.length >> 1] ?? null, over1pct: x.filter((v) => v > 0.01).length, most: x[x.length - 1] ?? null, signFlips: errors.filter((e) => e.n === n && e.byPosition * e.bySession < 0).length };
  };
  const weekday = (d: string) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(`${d}T12:00:00Z`).getUTCDay()];
  const byWeekday: Record<string, [number, number]> = {};
  for (const j of judged) {
    const w = (byWeekday[weekday(j.day)] ??= [0, 0]);
    w[0]++;
    if (j.onLine) w[1]++;
  }
  return {
    from, sessions: sessions.length, stocksLacking: lacking.length, historyRead,
    missing: { judged: judged.length, onLine: judged.filter((j) => j.onLine).length, inRuns: judged.filter((j) => j.run > 1).length, inRunsOnLine: judged.filter((j) => j.run > 1 && j.onLine).length, ...count, byWeekday },
    chance: { sessions: base, onLine: baseOn },
    heldOnLine: { through: opts.firstRead ?? "2026-12-07", ...held },
    offLine: judged.filter((j) => !j.onLine).slice(0, 40),
    examples: judged.filter((j) => j.onLine).slice(0, 20),
    movesByPosition: { five: size(5), twenty: size(20), largest: [...errors].sort((a, b) => Math.abs(b.byPosition - b.bySession) - Math.abs(a.byPosition - a.bySession)).slice(0, 10) },
  };
}

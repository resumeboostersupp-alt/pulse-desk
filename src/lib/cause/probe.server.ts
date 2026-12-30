// cause1: the dry probe (/api/jobs?cause=probe). Without go=1 it asks nothing and says what it would ask. With it: eighteen
// requests, once: the feed's very first stories, one page of each year since 2015, two newer pages, one by ticker, and two
// days of a fund's minute prices from all exchanges (are they there, from when to when; no price is read).
// Its answer is times, numbers, lengths, tickers and the names of the sources. No headline is kept, logged or returned.
import type { Sql } from "../db.ts";
import { asker, heldNow, keysOf, noteRefusal, readKv, refused, writeKv, type Ask, type Deps } from "./feed.server.ts";
import { CHANGED_AFTER_S, isStock, readPage, type Page } from "./stories.ts";

export const PROBE_KEY = "cause-news-probe";
const WEDNESDAYS = ["2015-03-11", "2016-03-09", "2017-03-08", "2018-03-14", "2019-03-13", "2020-03-11", "2021-03-10", "2022-03-09", "2023-03-08", "2024-03-13", "2025-03-12", "2026-03-11"];
export type Seen = { what: string; year: string | null; from: string; status: number | null; stories: number; more: boolean; bad: number; firstMade: string | null; lastMade: string | null; firstChanged: string | null; lastChanged: string | null; hoursCovered: number | null; storiesAnHour: number | null; madeBeforeTheWindow: number; changedLater: number; middleChangeMinutes: number | null; tickersMiddle: number | null; withoutStock: number; headlineLetters: number | null; sources: Record<string, number>; tickers: string[]; left: number | null; limit: number | null; bytes: number };
export type Probe = { at: string; requests: number; complete: boolean; stopped: string | null; earliest: string | null; emptyYears: string[]; pages: Seen[]; minutes: Minutes[] };
/** Minute prices of SPY on one day, all exchanges: whether they answer, how many minutes and from when to when. Never a price. */
export type Minutes = { day: string; status: number | null; minutes: number; first: string | null; last: string | null };
const MINUTE_DAYS = ["2016-01-05", "2026-11-03"];
const minutesPath = (d: string): string => `/v2/stocks/bars?${new URLSearchParams({ symbols: "SPY", timeframe: "1Min", start: `${d}T05:00:00Z`, end: `${d}T23:59:59Z`, limit: "2000", feed: "sip", adjustment: "raw", sort: "asc" })}`;

/** What is asked: from a Wednesday in March at 14:00 UTC to the end of that year, oldest first, so an empty year shows as one, and a feed that begins later shows where. */
export function plan(now: number): Array<{ what: string; year: string | null; ask: Ask }> {
  const day = (n: number) => new Date(now - n * 86_400_000).toISOString().slice(0, 10), end = new Date(now - 3_600_000).toISOString().slice(0, 19) + "Z";
  return [
    { what: "the very first stories", year: null, ask: { start: "2015-01-01T00:00:00Z", end } },
    ...WEDNESDAYS.map((d) => ({ what: "one page of the year", year: d.slice(0, 4), ask: { start: `${d}T14:00:00Z`, end: d < "2026" ? `${d.slice(0, 4)}-12-31T23:59:59Z` : end } })),
    { what: "an autumn morning of 2026", year: null, ask: { start: "2026-10-14T13:00:00Z", end: "2026-10-14T23:59:59Z" } },
    { what: "a day this week", year: null, ask: { start: `${day(2)}T13:00:00Z`, end: `${day(2)}T23:59:59Z` } },
    { what: "two tickers in results week", year: null, ask: { start: "2026-10-28T00:00:00Z", end: "2026-10-31T00:00:00Z", symbols: ["AAPL", "MSFT"] } },
  ];
}
const iso = (s: number | undefined): string | null => (s == null ? null : new Date(s * 1000).toISOString());
const mid = (x: number[]): number | null => (x.length ? [...x].sort((a, b) => a - b)[x.length >> 1] : null);

export function lookAt(q: { what: string; year: string | null; ask: Ask }, page: Page | null, a: { status: number | null; left: number | null; limit: number | null; bytes: number }): Seen {
  const s = page?.stories ?? [], made = s.map((x) => x.made).sort((x, y) => x - y), changed = s.map((x) => x.changed).sort((x, y) => x - y), late = s.filter((x) => x.changed - x.made > CHANGED_AFTER_S), span = s.length > 1 ? (changed[changed.length - 1] - changed[0]) / 3600 : null, sources: Record<string, number> = {}, count = new Map<string, number>();
  for (const x of s) { sources[x.src] = (sources[x.src] ?? 0) + 1; for (const t of x.t.filter(isStock)) count.set(t, (count.get(t) ?? 0) + 1); }
  return {
    what: q.what, year: q.year, from: q.ask.start, status: a.status, stories: s.length, more: page?.next != null, bad: page?.bad ?? 0,
    firstMade: iso(made[0]), lastMade: iso(made.at(-1)), firstChanged: iso(changed[0]), lastChanged: iso(changed.at(-1)),
    hoursCovered: span == null ? null : Math.round(span * 100) / 100, storiesAnHour: span ? Math.round((s.length / span) * 10) / 10 : null,
    madeBeforeTheWindow: s.filter((x) => x.made * 1000 < Date.parse(q.ask.start)).length, changedLater: late.length, middleChangeMinutes: late.length ? Math.round((mid(late.map((x) => x.changed - x.made)) as number) / 6) / 10 : null,
    tickersMiddle: mid(s.map((x) => x.n)), withoutStock: s.filter((x) => !x.n).length, headlineLetters: mid(s.map((x) => x.h.length)), sources, tickers: [...count].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1)).slice(0, 12).map(([t]) => t),
    left: a.left, limit: a.limit, bytes: a.bytes,
  };
}

/** What the live reader has stored of the same feed: numbers a day, the sites its links point to, and how late the site first saw a story. No headline. */
export async function liveReader(sql: Sql) {
  const days = await sql.query<{ day: string; n: number }>(`select (fetched at time zone 'UTC')::date::text as day, count(*)::int as n from bet_news where source = 'alpaca-news' group by 1 order by 1 desc limit 30`, []);
  const sites = await sql.query<{ month: string; site: string; n: number }>(`select to_char(fetched at time zone 'UTC', 'YYYY-MM') as month, substring(url from '^https?://(?:www\\.)?([^/:?#]+)') as site, count(*)::int as n from bet_news where source = 'alpaca-news' group by 1, 2 order by 3 desc limit 25`, []);
  const [late] = await sql.query<Record<string, number | null>>(`select count(*)::int as n, percentile_cont(0.5) within group (order by m)::float8 as middle, percentile_cont(0.9) within group (order by m)::float8 as ninetieth, avg((m > 60)::int)::float8 as "overAnHour" from (select extract(epoch from fetched - published) / 60 as m from bet_news where source = 'alpaca-news' and published is not null) x`, []);
  return { storedADay: days, sites, minutesFromMadeToFirstSeen: late };
}

export async function runProbe(sql: Sql, o: { go: boolean; again?: boolean; until: number; deps?: Deps }): Promise<Record<string, unknown>> {
  const deps = o.deps ?? {}, now = deps.now ?? Date.now, kept = await readKv<Probe>(sql, PROBE_KEY), asks = plan(now());
  if (!o.go) return { dry: true, wouldAsk: asks.map((x) => ({ what: x.what, year: x.year, start: x.ask.start, end: x.ask.end })), andMinutesOfSpyOn: MINUTE_DAYS, held: await heldNow(sql, now()), keys: keysOf(deps) != null, kept, live: await liveReader(sql) };
  if (kept?.complete && !o.again) return { asked: 0, note: "already done; again=1 asks once more", ...kept };
  const why = await heldNow(sql, now()), keys = keysOf(deps);
  if (why || !keys) return { asked: 0, note: why ?? "the site has no key for this feed" };
  const f = asker(keys, deps), pages: Seen[] = [];
  let stopped: string | null = null;
  for (const q of asks) {
    if (o.until - now() < 20_000) { stopped = "out of time"; break; }
    const a = await f.ask(q.ask), page = a.status === 200 ? readPage(a.body, q.ask.symbols) : null;
    pages.push(lookAt(q, page, a));
    if (refused(a.status)) { await noteRefusal(sql, a.status, now()); stopped = `refused (${a.status}); nothing is asked for six hours`; break; }
    if (a.status !== 200 || !page) { stopped = a.status === 200 ? "an answer of another shape" : `answered ${a.status ?? "nothing"}`; break; }
    if (a.left != null && a.left < 100) { stopped = "less than half of the minute's allowance was left"; break; }
  }
  // the plan's own pages disagree on whether past prices from all exchanges are free: the feed says. A 403 here is about those prices alone, so nobody's pause is set.
  const minutes: Minutes[] = [];
  if (!stopped) for (const day of MINUTE_DAYS) {
    if (o.until - now() < 20_000) break;
    const a = await f.get(minutesPath(day)), bars = (a.body as { bars?: { SPY?: Array<{ t?: unknown }> } } | null)?.bars?.SPY ?? [];
    minutes.push({ day, status: a.status, minutes: bars.length, first: bars.length ? String(bars[0].t) : null, last: bars.length ? String(bars[bars.length - 1].t) : null });
    if (a.status === 401 || a.status === 429) await noteRefusal(sql, a.status, now());
    if (a.status !== 200) break;
  }
  const made = pages.flatMap((p) => (p.firstMade ? [p.firstMade] : [])).sort(), probe: Probe = { at: new Date(now()).toISOString(), requests: f.count(), complete: stopped === null, stopped, earliest: made[0] ?? null, emptyYears: pages.filter((p) => p.year && p.status === 200 && !p.stories && !p.bad).map((p) => p.year as string), pages, minutes };
  await writeKv(sql, PROBE_KEY, probe);
  return { asked: probe.requests, ...probe };
}
/** Whether the feed can hold anything of a window, by the probe: before its first story, or inside an empty year after that year's page began. */
export const mayHold = (p: Pick<Probe, "earliest" | "emptyYears">, from: string, to: string): boolean => p.earliest != null && to >= p.earliest && !p.emptyYears.some((y) => from >= WEDNESDAYS.find((d) => d.startsWith(y))! + "T14" && to.slice(0, 4) === y);

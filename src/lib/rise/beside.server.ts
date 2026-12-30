// rise7: one stock's big one-day rises since 2019 and what was found beside each, for its page. To the last day of the study
// the found part is the study's own; for newer days the same rule is worked out from the site's stores when a visitor opens
// the part. Store reads only, nothing written, no outside request. Prices stay on the server: only the size of a rise goes out.
import { eventDays } from "../catalysts5/export.server.ts";
import { lastResults } from "../cause/last-results.server.ts";
import type { LastResults } from "../cause/state-words.ts";
import { resultsSaid } from "../cause/content.server.ts";
import type { SaidDay } from "../cause/content-words.ts";
import type { Sql } from "../db.ts";
import { sessionNumber, windowDoubt } from "./bars.ts";
import { LIST } from "./beside-days.ts";
import { BEFORE_LIST } from "./before-days.ts";
import type { Before } from "./before-words.ts";
import { ALIKE, DAY0, DRUG_TO, FOREIGN, LETTER, type BigRise } from "./beside-words.ts";
import { trueAcceptedSql } from "../filings/clock.ts";
import { reactionSession } from "../history/digest.ts";
import { FOREIGN_DAYS } from "./foreign-days.ts";
import { DRUG_DAYS } from "../cause/drug-days.ts";
import { pageOf } from "../cause/drug-news.ts";
import { type DrugFound, drugText, isMaker } from "../cause/drug-words.ts";
import { CAUSE, COIN_FUND, COIN_STOCKS, GOODS } from "./causes.ts";
import { FROM_EXPORT, NEWS } from "./events.ts";
import { closesToNewest, type Newest } from "./newest.server.ts";
import { type DayMove, listBefore, movesBetween, studiedMoved, together } from "./movers.server.ts";
import type { Closes } from "./in-falls.ts";
import { LINE, middle, touchesHeldBack } from "./rises.ts";

export type BesideRises = { symbol: string; rows: BigRise[]; to: string; /** rise9: what stood at the close before the study's own rises of this stock; null: none of its rises is in it. */ before: Before | null; /** cause6: a company that makes drugs, devices or tests. */ maker: boolean; /** rise8c: the newest day of the study's list; a later rise was looked up when the part was opened. */ studyTo: string; /** Later days that rose as much whose price is in doubt, so they are not in the list. */ doubted: string[]; /** Newer closes are stored and do not fit the long history. */ apart: boolean; /** cause9: how far it moved on its last results days; null: fewer than two can be read. */ results: LastResults | null; /** cause5: what the results said on its newest big results days. */ said: SaidDay[] };
/** FDA decisions and first postings of trial results the study found beside this rise. */
export const studiedDrug = (symbol: string, day: string): DrugFound[] | undefined => DRUG_DAYS[symbol]?.[day]?.map(([kind, id, d, what]) => ({ text: drugText(kind, what), day: d, url: pageOf(kind, id), source: kind === "results-posted" ? "ClinicalTrials.gov" : "FDA" }));
async function makes(symbol: string): Promise<boolean> {
  const [{ universe }, { cheapUniverse }] = await Promise.all([import("../universe-data.ts"), import("../cheap-universe-data.ts")]), is = (m: { s: string }) => m.s.toUpperCase().replace(/[-/]/g, ".") === symbol, m = universe.markets.find(is) ?? cheapUniverse.markets.find(is);
  return isMaker(m?.sec, m?.ind);
}
let days: Map<string, Map<string, string>> | null = null;
/** The study's list: a ticker's days, and the letters of each. */
export function studied(): Map<string, Map<string, string>> {
  if (days) return days;
  const zero = Date.parse(DAY0);
  return (days = new Map(LIST.trim().split("\n").map((l) => { const [s, x] = l.split(":"); return [s, new Map(x.split(",").map((z) => [new Date(zero + parseInt(z.slice(0, 3), 36) * 86_400_000).toISOString().slice(0, 10), z.slice(3)]))]; })));
}
let before: Map<string, Before> | null = null;
/** What stood at the close before each of a stock's rises (rise9), counted. */
export function beforeOf(symbol: string): Before | null {
  before ??= new Map(BEFORE_LIST.trim().split("\n").map((l) => { const [s, x] = l.split(":"), rows = x.split(","), there: Record<string, number> = {}; for (const r of rows) for (const k of r.slice(3)) there[k] = (there[k] ?? 0) + 1; return [s, { rises: rows.length, there }]; }));
  return before.get(symbol) ?? null;
}
let foreign: Set<string> | null = null;
/** Whether the study found a foreign company's 6-K beside this rise. */
export function studiedForeign(symbol: string, day: string): boolean {
  foreign ??= new Set(FOREIGN_DAYS.trim().split("\n").flatMap((l) => { const [s, x] = l.split(":"); return x.split(",").map((z) => `${s}|${new Date(Date.parse(DAY0) + parseInt(z, 36) * 86_400_000).toISOString().slice(0, 10)}`); }));
  return foreign.has(`${symbol}|${day}`);
}
/** A 6-K that could first move the price on the day of the rise or the session before (papers.server.ts gives the same day). */
export async function foreignPaper(sql: Sql, symbol: string, a: string, t: string): Promise<boolean> {
  const rows = await sql.query<{ filed: string; ms: number | null }>(`select f.filed::text as filed, (extract(epoch from ${trueAcceptedSql("f")}) * 1000)::float8 as ms from sec_filings f where f.form = '6-K' and f.filed between $2::date - 7 and $3::date and f.cik in (select s.cik from securities s join security_ids i on i.security_id = s.security_id and i.scheme = 'yahoo' and i.valid_to is null where s.cik is not null and s.kind in ('s', 'a') and upper(i.value) = any($1::text[]))`, [[symbol, symbol.replace(/\./g, "-")], a, t]);
  return rows.some((r) => { const day = r.ms == null ? r.filed.slice(0, 10) : reactionSession(Number(r.ms)); return day >= a && day <= t; });
}
const dayNo = (d: string) => Math.round(Date.parse(`${d}T00:00:00Z`) / 86_400_000);
/** One-day gains, only between two sessions in a row and with no doubt about either price. */
const gainAt = (x: Closes, day: string): { a: string; g: number } | null => { const t = x.d.indexOf(day); return t > 0 && sessionNumber(day) - sessionNumber(x.d[t - 1]) === 1 ? { a: x.d[t - 1], g: x.c[t] / x.c[t - 1] - 1 } : null; };

/** Fewer listed stocks with a move than this and the industry and the crowd of jumps cannot be judged. */
const MARKET_LEAST = 2_000;
const others = (moved: readonly DayMove[], s: string, all: ReadonlyMap<string, unknown>): DayMove[] => moved.filter((m) => m.symbol !== s && all.has(m.symbol));
/** How far this company's filings have been read: its own list, and the SEC's whole index of a day, which names every company that filed. */
async function filingsRead(sql: Sql, s: string): Promise<{ list: string | null; index: string | null }> {
  const [[co], [st]] = await Promise.all([
    sql<{ cik: string; at: string | null }>`select c.cik, (c.lists1_at at time zone 'America/New_York')::date::text as at from filing_companies c where c.cik in (select ltrim(x.cik, '0') from securities x join security_ids i on i.security_id = x.security_id and i.scheme = 'yahoo' and i.valid_to is null where x.cik is not null and upper(i.value) = any(${[s, s.replace(/\./g, "-")]}::text[])) order by c.lists1_at desc nulls last limit 1`,
    sql<{ value: unknown }>`select value from kv where key = 'filings-new'`,
  ]), v = (typeof st?.value === "string" ? JSON.parse(st.value) : st?.value) as { lastDay?: string; due?: Array<{ c: string }> } | undefined;
  // a paper of this company the index named and the store does not hold yet: the index says nothing for it
  return { list: co?.at ?? null, index: co && v?.lastDay && !v.due?.some((d) => d.c === co.cik) ? v.lastDay : null };
}

/** What stood beside a rise on a day after the study's last, by the study's rule. */
async function beside(sql: Sql, s: string, a: string, t: string, spyGain: number, news: ReadonlyArray<readonly [number, string]>): Promise<{ found: string; not: string }> {
  const out = new Set<string>(), from = dayNo(a), to = dayNo(t);
  let not = "";
  for (const [n, k] of news) { const kind = FROM_EXPORT[k]; if (n > from - 1 && n <= to && kind && (NEWS as readonly string[]).includes(kind)) out.add(LETTER[kind] as string); }
  const [{ universe }, { cheapUniverse }] = await Promise.all([import("../universe-data.ts"), import("../cheap-universe-data.ts")]), dot = (x: string) => x.toUpperCase().replace(/[-/]/g, ".");
  const all = new Map([...cheapUniverse.markets, ...universe.markets].map((m) => [dot(m.s), m.ind?.trim() || null])), ind = all.get(s) ?? null;
  const moved = await movesBetween(sql, a, t);
  if (others(moved, s, all).length < MARKET_LEAST) not += "m";
  const over = (g: number) => (1 + g) / (1 + spyGain) - 1;
  const peers = ind ? others(moved, s, all).filter((m) => all.get(m.symbol) === ind).map((m) => over(m.g)).sort((p, q) => p - q) : [];
  if (peers.length >= CAUSE.peers && middle(peers) >= CAUSE.group) out.add(LETTER.group as string);
  if (others(moved, s, all).filter((m) => m.p >= 5 && m.usd >= 1e6 && over(m.g) >= CAUSE.crowdMove).length >= CAUSE.crowd) out.add(LETTER.crowd as string);
  if (spyGain >= CAUSE.market) out.add(LETTER.market as string);
  for (const f of [...(ind ? GOODS[ind] ?? [] : []), ...(COIN_STOCKS.has(s) ? [COIN_FUND] : [])]) { const m = moved.find((z) => z.symbol === f); if (m && m.g >= CAUSE.goods) out.add(LETTER.goods as string); }
  if (await foreignPaper(sql, s, a, t)) out.add(FOREIGN);
  const list = await listBefore(sql, t);
  // SPY's move from the same read, as the "Which stocks?" answer and the Spikes list take it (movedWith)
  const alike = list ? together(list.body, s, moved, moved.find((m) => m.symbol === "SPY")?.g ?? spyGain) : null;
  if (alike?.up) out.add(ALIKE);
  return { found: [...out].join(""), not: alike ? not : `${not}t` };
}

/** The newest day the study's own list holds a rise on, of any stock: its last sessions to TO hold none, so later days are looked up here. */
let listedTo = "";
export const studyListTo = (): string => (listedTo ||= [...studied().values()].reduce((z, m) => [...m.keys()].reduce((p, d) => (d > p ? d : p), z), ""));

let spyKept: { at: number; x: Newest } | null = null;
/** Null when no long price history of the stock is stored. Newest rise first. */
export async function besideRises(sql: Sql, symbol: string, now = Date.now()): Promise<BesideRises | null> {
  const s = symbol.toUpperCase().replace(/[-/]/g, ".");
  if (!spyKept || now - spyKept.at > 1_800_000) { const x = await closesToNewest(sql, "SPY"); if (!x) return null; spyKept = { at: now, x }; }
  const spy = spyKept.x, x = await closesToNewest(sql, s);
  if (!x || !x.d.length) return null;
  const rows: BigRise[] = [], doubted: string[] = [], maker = await makes(s), late = (day: string) => (maker && day > DRUG_TO ? "d" : ""), spyAt = new Map(spy.d.map((d, i) => [d, i]));
  for (const [day, found] of studied().get(s) ?? []) { const g = gainAt(x, day); if (g) rows.push({ day, gain: g.g, found: found === "Q" ? found : `${found}${studiedForeign(s, day) ? FOREIGN : ""}${studiedMoved(s, day) ? ALIKE : ""}`, drug: studiedDrug(s, day), not: studiedDrug(s, day) ? "" : late(day) }); }
  const newer: Array<{ a: string; t: string; g: number; spy: number }> = [];
  for (let t = x.d.length - 1; t > 0 && x.d[t] > studyListTo(); t--) {
    const g = gainAt(x, x.d[t]), j = spyAt.get(x.d[t]), k = g ? spyAt.get(g.a) : undefined;
    if (!g || j === undefined || k === undefined || touchesHeldBack(g.a, x.d[t])) continue;
    const m = spy.c[j] / spy.c[k] - 1;
    if ((1 + g.g) / (1 + m) - 1 >= LINE[1]) { if (windowDoubt(x, g.a, x.d[t])) doubted.push(x.d[t]); else newer.push({ a: g.a, t: x.d[t], g: g.g, spy: m }); }
  }
  if (newer.length) {
    const [{ ev, f4 }, read] = await Promise.all([eventDays(sql, [s]), filingsRead(sql, s)]), news = ev.get(s) ?? [], first = Math.min(...news.map((e) => e[0]), ...(f4.get(s) ?? []), Infinity);
    for (const n of newer.slice(0, 10)) {
      if (first > dayNo(n.a)) { rows.push({ day: n.t, gain: n.g, found: "Q", not: late(n.t) }); continue; }
      // a list read on a later day holds that day's papers; the index of the day names every company that filed the looked-for forms
      const got = await beside(sql, s, n.a, n.t, n.spy, news), whole = read.list != null && read.list > n.t;
      rows.push({ day: n.t, gain: n.g, found: got.found, not: `${whole ? "" : read.index != null && read.index >= n.t ? "h" : "f"}${got.not}${late(n.t)}` });
    }
  }
  rows.sort((p, q) => (p.day < q.day ? 1 : -1));
  const ends = [x.d[x.d.length - 1], spy.d[spy.d.length - 1]].sort();
  return { symbol: s, rows, to: ends[0], before: beforeOf(s), maker, studyTo: studyListTo(), doubted, apart: x.apart, results: await lastResults(sql, s, x, spy).catch(() => null), said: resultsSaid(s) };
}
/** Tests only. */
export const forgetKept = (): void => { spyKept = null; };

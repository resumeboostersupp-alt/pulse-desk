// rise7: one stock's big one-day rises since 2019 and what was found beside each, for its page. To the last day of the study
// the found part is the study's own; for newer days the same rule is worked out from the site's stores when a visitor opens
// the part. Store reads only, nothing written, no outside request. Prices stay on the server: only the size of a rise goes out.
import { eventDays } from "../catalysts5/export.server.ts";
import type { Sql } from "../db.ts";
import { sessionNumber, windowDoubt } from "./bars.ts";
import { LIST, TO } from "./beside-days.ts";
import { DAY0, LETTER, type BigRise } from "./beside-words.ts";
import { CAUSE, COIN_FUND, COIN_STOCKS, GOODS } from "./causes.ts";
import { FROM_EXPORT, NEWS } from "./events.ts";
import { closesOf } from "./in-falls.server.ts";
import type { Closes } from "./in-falls.ts";
import { LINE, middle, touchesHeldBack } from "./rises.ts";

export type BesideRises = { symbol: string; rows: BigRise[]; to: string };
let days: Map<string, Map<string, string>> | null = null;
/** The study's list: a ticker's days, and the letters of each. */
export function studied(): Map<string, Map<string, string>> {
  if (days) return days;
  const zero = Date.parse(DAY0);
  return (days = new Map(LIST.trim().split("\n").map((l) => { const [s, x] = l.split(":"); return [s, new Map(x.split(",").map((z) => [new Date(zero + parseInt(z.slice(0, 3), 36) * 86_400_000).toISOString().slice(0, 10), z.slice(3)]))]; })));
}
const dayNo = (d: string) => Math.round(Date.parse(`${d}T00:00:00Z`) / 86_400_000);
/** One-day gains, only between two sessions in a row and with no doubt about either price. */
const gainAt = (x: Closes, day: string): { a: string; g: number } | null => { const t = x.d.indexOf(day); return t > 0 && sessionNumber(day) - sessionNumber(x.d[t - 1]) === 1 ? { a: x.d[t - 1], g: x.c[t] / x.c[t - 1] - 1 } : null; };

type Moved = { symbol: string; g: number };
/** What stood beside a rise on a day after the study's last, by the study's rule. */
async function beside(sql: Sql, s: string, a: string, t: string, spyGain: number, news: ReadonlyArray<readonly [number, string]>): Promise<string> {
  const out = new Set<string>(), from = dayNo(a), to = dayNo(t);
  for (const [n, k] of news) { const kind = FROM_EXPORT[k]; if (n > from - 1 && n <= to && kind && (NEWS as readonly string[]).includes(kind)) out.add(LETTER[kind] as string); }
  const [{ universe }, { cheapUniverse }] = await Promise.all([import("../universe-data.ts"), import("../cheap-universe-data.ts")]), dot = (x: string) => x.toUpperCase().replace(/[-/]/g, ".");
  const all = new Map([...cheapUniverse.markets, ...universe.markets].map((m) => [dot(m.s), m.ind?.trim() || null])), ind = all.get(s) ?? null;
  // both days' stored closes, a split of the second day taken out; $1M or more traded the day before
  const moved = await sql<{ symbol: string; g: number; p: number; usd: number }>`select y.symbol, (y.close * coalesce(nullif(y.split_factor, 0), 1) / x.close - 1)::float8 as g, x.close::float8 as p, (x.close * coalesce(x.volume, 0))::float8 as usd from marketstack_eod x join marketstack_eod y on y.symbol = x.symbol and y.day = ${t}::date where x.day = ${a}::date and x.close > 0 and y.close > 0`;
  const over = (g: number) => (1 + g) / (1 + spyGain) - 1, others: Moved[] = moved.filter((m) => m.symbol !== s && all.has(m.symbol));
  const peers = ind ? others.filter((m) => all.get(m.symbol) === ind).map((m) => over(m.g)).sort((p, q) => p - q) : [];
  if (peers.length >= CAUSE.peers && middle(peers) >= CAUSE.group) out.add(LETTER.group as string);
  if (moved.filter((m) => m.symbol !== s && all.has(m.symbol) && m.p >= 5 && m.usd >= 1e6 && over(m.g) >= CAUSE.crowdMove).length >= CAUSE.crowd) out.add(LETTER.crowd as string);
  if (spyGain >= CAUSE.market) out.add(LETTER.market as string);
  for (const f of [...(ind ? GOODS[ind] ?? [] : []), ...(COIN_STOCKS.has(s) ? [COIN_FUND] : [])]) { const m = moved.find((z) => z.symbol === f); if (m && m.g >= CAUSE.goods) out.add(LETTER.goods as string); }
  return [...out].join("");
}

let spyKept: { at: number; x: Closes } | null = null;
/** Null when no long price history of the stock is stored. Newest rise first. */
export async function besideRises(sql: Sql, symbol: string, now = Date.now()): Promise<BesideRises | null> {
  const s = symbol.toUpperCase().replace(/[-/]/g, ".");
  if (!spyKept || now - spyKept.at > 3 * 3_600_000) { const x = await closesOf(sql, "SPY"); if (!x) return null; spyKept = { at: now, x }; }
  const spy = spyKept.x, x = await closesOf(sql, s);
  if (!x || !x.d.length) return null;
  const rows: BigRise[] = [], spyAt = new Map(spy.d.map((d, i) => [d, i]));
  for (const [day, found] of studied().get(s) ?? []) { const g = gainAt(x, day); if (g) rows.push({ day, gain: g.g, found }); }
  const newer: Array<{ a: string; t: string; g: number; spy: number }> = [];
  for (let t = x.d.length - 1; t > 0 && x.d[t] > TO; t--) {
    const g = gainAt(x, x.d[t]), j = spyAt.get(x.d[t]), k = g ? spyAt.get(g.a) : undefined;
    if (!g || j === undefined || k === undefined || touchesHeldBack(g.a, x.d[t]) || windowDoubt(x, g.a, x.d[t])) continue;
    const m = spy.c[j] / spy.c[k] - 1;
    if ((1 + g.g) / (1 + m) - 1 >= LINE[1]) newer.push({ a: g.a, t: x.d[t], g: g.g, spy: m });
  }
  if (newer.length) {
    const { ev, f4 } = await eventDays(sql, [s]), news = ev.get(s) ?? [], first = Math.min(...news.map((e) => e[0]), ...(f4.get(s) ?? []), Infinity);
    for (const n of newer.slice(0, 10)) rows.push({ day: n.t, gain: n.g, found: first <= dayNo(n.a) ? await beside(sql, s, n.a, n.t, n.spy, news) : "Q" });
  }
  rows.sort((p, q) => (p.day < q.day ? 1 : -1));
  return { symbol: s, rows, to: x.d[x.d.length - 1] };
}
/** Tests only. */
export const forgetKept = (): void => { spyKept = null; };

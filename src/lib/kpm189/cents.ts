// kpm189 (register 2027-01-01-kpm189-cents-missing): how many cents a bet with a chance of ours lacks for a card, split into half the
// gap between the two prices, the fee, the rule's room, our safety range and, against them, our lead over the middle of the price.
// It decides nothing and no chance learns from it: the card's own rule is asked and never changed. Pure.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { feeOf, type CardIn, type Maker, type Why } from "../kpm157/card.ts";
import { COIN_KIND, LINE_KIND, openKind, RULE } from "../kpm157/kinds.ts";
import { asIfReady } from "../kpm186/places.ts";

const MIN = 60_000, EPS = 1e-9;
/** In dollars a share, for the side with the most room at the near end: missing = half + fee + room + range - lead. */
export type Split = { side: "yes" | "no"; price: number; missing: number; half: number; fee: number; room: number; range: number; lead: number; /** our chance of yes less the middle of the price */ yes: number; /** how much nearer to one half our chance is than the price */ shy: number };
export type Out = "oneSided" | "wide" | "extreme";
type Priced = Pick<CardIn, "venue" | "chance" | "low" | "high" | "bid" | "ask" | "feeRate">;

export function splitOf(x: Priced): Split | Out {
  const { bid, ask } = x;
  if (bid == null || ask == null || !(bid > 0) || !(ask < 1) || ask < bid) return "oneSided";
  if (ask - bid > RULE.spread + EPS) return "wide";
  const mid = (bid + ask) / 2;
  const [a, b] = (["yes", "no"] as const).map((side): Split => {
    const yes = side === "yes", price = Math.round((yes ? ask : 1 - bid) * 1e6) / 1e6, chance = yes ? x.chance : 1 - x.chance, near = yes ? x.low : 1 - x.high, fee = feeOf(x.venue, price, x.feeRate);
    return { side, price, missing: price + fee + RULE.room - near, half: (ask - bid) / 2, fee, room: RULE.room, range: chance - near, lead: chance - (yes ? mid : 1 - mid), yes: x.chance - mid, shy: Math.abs(mid - 0.5) - Math.abs(x.chance - 0.5) };
  });
  const s = a.missing <= b.missing ? a : b;
  return s.price < RULE.lowest - EPS || s.price > RULE.highest + EPS ? "extreme" : s;
}

/** Upper ends in cents; the last group is above them all. Zero or less: inside the limit. */
export const MISSING_BINS = [0, 1, 2, 4, 6, 8, 12] as const;
export type Sums = { bets: number; missing: number; half: number; fee: number; room: number; range: number; lead: number; yes: number; /** the lead without its direction */ apart: number; shy: number; /** would clear the costs with no range at all */ bare: number; bins: number[] };
export const noSums = (): Sums => ({ bets: 0, missing: 0, half: 0, fee: 0, room: 0, range: 0, lead: 0, yes: 0, apart: 0, shy: 0, bare: 0, bins: Array(MISSING_BINS.length + 1).fill(0) as number[] });
const r5 = (x: number) => Math.round(x * 1e5) / 1e5;
export function addSplit(t: Sums, s: Split): void {
  t.bets += 1;
  for (const k of ["missing", "half", "fee", "room", "range", "lead", "yes", "shy"] as const) t[k] = r5(t[k] + s[k]);
  t.apart = r5(t.apart + Math.abs(s.yes));
  if (s.missing - s.range <= EPS) t.bare += 1;
  const n = MISSING_BINS.findIndex((b) => s.missing * 100 <= b + 1e-7);
  t.bins[n < 0 ? MISSING_BINS.length : n] += 1;
}
const cents = (sum: number, n: number) => (n ? Math.round((sum / n) * 1000) / 10 : null);
/** As it is told: means in cents. */
export const told = (t: Sums) => ({
  bets: t.bets, missingCents: cents(t.missing, t.bets),
  parts: { halfTheGap: cents(t.half, t.bets), fee: cents(t.fee, t.bets), roomOfTheRule: cents(t.room, t.bets), safetyRange: cents(t.range, t.bets), lessOurLead: cents(t.lead, t.bets) },
  ourChanceOfYesLessThePrice: cents(t.yes, t.bets), apartEitherWay: cents(t.apart, t.bets), nearerToOneHalfThanThePrice: cents(t.shy, t.bets),
  clearsTheCostsWithNoRange: t.bare, missingUpTo: Object.fromEntries([...MISSING_BINS.map((b) => `${b}`), "more"].map((b, i) => [b, t.bins[i]])),
});

/** Said by a rule before it looks at a price: such a bet is not counted here. */
const NOT_IN_TIME: readonly Why[] = ["kind", "chance", "oldScore", "late", "notYet", "hours", "early", "oldLine", "evening", "boardBuy"];
/** The price would be young enough for this kind's card, and read close enough to the coin's price, the odds or the score. */
export function freshFor(x: Pick<CardIn, "kind" | "priceAt" | "scoreAt" | "coin" | "line">, now: number): boolean {
  const at = Date.parse(x.priceAt ?? ""), live = openKind(x.kind)?.live === true, beside = x.coin?.at ?? x.line?.said ?? (live ? x.scoreAt : null);
  const most = x.kind === COIN_KIND.kind || x.kind === LINE_KIND.kind ? 15 : live ? RULE.livePriceMin : RULE.priceMin, apart = live ? RULE.apartMin : 10;
  return now - at <= most * MIN && (beside == null || Math.abs(at - Date.parse(beside)) <= apart * MIN);
}

export type Row = Sums & { looks: number; /** different games, or settling times of a coin, that day */ events: number; out: Record<Out, number> };
/** `open`: the events counted for the newest day, so that one seen at every look counts once. */
export type Kept = { v: 1; days: Record<string, Record<string, Row>>; open: Record<string, string[]> };
export const KEEP_DAYS = 14, EVENTS = 80;
/** One look of a card step put to the day's sums, by kind, exchange and whether the price was fresh. */
export function addLook(had: Kept | null, list: readonly CardIn[], make: Maker, now: number): Kept {
  const day = new Date(now).toISOString().slice(0, 10), same = had?.days[day] != null, today = structuredClone(had?.days[day] ?? {}), open = same ? structuredClone(had!.open) : {}, seen = new Set<string>();
  for (const x of list) {
    const ready = { ...asIfReady(x, now), ...(x.coin || x.line ? { priceAt: x.coin?.at ?? x.line!.said } : {}) }, r = make(ready, now);
    if ("why" in r && NOT_IN_TIME.includes(r.why)) continue;
    const key = `${x.kind}|${x.venue}|${freshFor(x, now) ? "fresh" : "old"}`, row = (today[key] ??= { ...noSums(), looks: 0, events: 0, out: { oneSided: 0, wide: 0, extreme: 0 } }), s = splitOf(x);
    if (!seen.has(key)) { seen.add(key); row.looks += 1; }
    if (typeof s === "string") { row.out[s] += 1; continue; }
    addSplit(row, s);
    const ev = (open[key] ??= []);
    if (!ev.includes(x.eventKey) && ev.length < EVENTS) { ev.push(x.eventKey); row.events = ev.length; }
  }
  if (!seen.size) return had ?? { v: 1, days: {}, open: {} };
  return { v: 1, days: Object.fromEntries(Object.entries({ ...had?.days, [day]: today }).sort(([a], [b]) => (a < b ? 1 : -1)).slice(0, KEEP_DAYS)), open };
}

// ------------------------------------------------------------------ what the running records hold: one stored look a bet

/** One stored look: our chance with the card's range for its kind beside the price held then. `toHome`: 1 when "yes" is good for the home team, -1 for the away team. */
export type Look = Priced & { group: string; event: string; /** how old the price was, minutes */ age: number | null; toHome?: 1 | -1 | null; /** a second grouping, such as who played the day before */ cause?: string | null };
type Cause = { bets: number; events: number; /** of the bets */ insideTheLimit: number; missing: number | null; /** mean over events of the mean over its bets, cents */ towardHome: number | null; apart: number | null };
const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
export function sumUp(looks: readonly Look[]) {
  const groups = new Map<string, { t: Sums; out: Record<Out, number>; events: Set<string>; ages: number[] }>(), causes = new Map<string, Map<string, { home: number[]; apart: number[]; missing: number[] }>>();
  for (const x of looks) {
    const g = groups.get(x.group) ?? { t: noSums(), out: { oneSided: 0, wide: 0, extreme: 0 }, events: new Set<string>(), ages: [] }, s = splitOf(x);
    groups.set(x.group, g);
    if (typeof s === "string") { g.out[s] += 1; continue; }
    addSplit(g.t, s);
    g.events.add(x.event);
    if (x.age != null) g.ages.push(x.age);
    if (!x.cause) continue;
    const key = `${x.group}: ${x.cause}`, by = causes.get(key) ?? new Map<string, { home: number[]; apart: number[]; missing: number[] }>(), e = by.get(x.event) ?? { home: [], apart: [], missing: [] };
    causes.set(key, by);
    by.set(x.event, e);
    e.apart.push(Math.abs(s.yes));
    e.missing.push(s.missing);
    if (x.toHome) e.home.push(s.yes * x.toHome);
  }
  const c1 = (xs: number[]) => (xs.length ? Math.round(mean(xs) * 1000) / 10 : null);
  return {
    groups: Object.fromEntries([...groups].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, g]) => [k, { ...told(g.t), events: g.events.size, meanPriceAgeMinutes: g.ages.length ? Math.round(mean(g.ages)) : null, leftOut: g.out }])),
    causes: Object.fromEntries([...causes].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, by]): [string, Cause] => { const es = [...by.values()], home = es.filter((e) => e.home.length).map((e) => mean(e.home)); return [k, { bets: es.reduce((a, e) => a + e.apart.length, 0), events: es.length, insideTheLimit: es.reduce((a, e) => a + e.missing.filter((m) => m <= EPS).length, 0), missing: c1(es.map((e) => mean(e.missing))), towardHome: c1(home), apart: c1(es.map((e) => mean(e.apart))) }]; })),
  };
}

/** Who of the two played the day before, from the days of the games alone; null when one of them has no earlier game here. */
export function restWords(g: { day: string; home: string; away: string }, games: ReadonlyArray<{ day: string; home: string; away: string }>): string | null {
  const before = new Date(Date.parse(`${g.day}T12:00:00Z`) - 24 * 60 * MIN).toISOString().slice(0, 10);
  const of = (t: string) => { const days = games.filter((x) => x.day < g.day && (x.home === t || x.away === t)).map((x) => x.day); return days.length ? days.includes(before) : null; };
  const h = of(g.home), a = of(g.away);
  if (h == null || a == null) return null;
  return h && a ? "both played the day before" : h ? "only the home team played the day before" : a ? "only the away team played the day before" : "neither played the day before";
}

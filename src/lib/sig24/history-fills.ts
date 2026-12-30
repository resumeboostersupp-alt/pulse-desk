// sig24 (2026-12-30, register 2026-12-30-sig24-price-history-missing-sessions): sessions missing from the stored long
// price history, and the closes the site already holds for them. Pure: the store side is history-fills.server.ts.
//
// WHY THEY WERE NOT NOTICED. A history is read once and packed (marketstack.server.ts readHistory, storePack). The answer
// was stored as it came: nothing compared its days with the exchange calendar, so a session the provider's answer left
// out, or sent without a close (parseEod skips such a row), was lost without a word. The export then adds daily rows
// only after the pack's last day (withNewerRows), so a hole inside a pack could never fill.
//
// A FILL IS A STORED CLOSE, NEVER A WORKED-OUT ONE. Only when the other store's closes on both sides of the hole agree
// with the pack's own within 0.2%, both on today's share basis (another listing, or a split only one side knows, never
// enters). It is kept in the pack's terms, the close as traded, so a later split moves it with its neighbours.
import { isSession, nextSession } from "../nyse-calendar.ts";
import { PREV_AGREE, SPECIAL_CLOSURES } from "../prev-close.ts";
import { splitAdjusted, type Bar } from "../marketstack.ts";
import { TRUST_AGREE } from "./trusted.ts";

/** The first of these that holds the session and agrees around it gives the close. */
export const FILL_STORES = ["marketstack_eod", "closes_daily", "universe_bars"] as const;
export type FillStore = (typeof FILL_STORES)[number];
/** A longer run of missing sessions is a halt or a listing that did not trade, not a hole in the store. */
export const MAX_HOLE = 5;
/**
 * Longer stretches that many listings lack from the same day to the same day, so no halt: the provider's answer left them
 * out (counted 2026-12-30 on 10,087 US listings: 1,724, 220, 207, 36 and 35 of them). Last day held, next day held.
 */
export const SHARED_GAPS: ReadonlyArray<readonly [string, string]> = [["2026-05-22", "2026-06-09"], ["2021-04-09", "2022-10-18"], ["2021-02-19", "2021-03-26"], ["2025-05-05", "2025-05-15"], ["2025-06-18", "2025-07-28"]];
const sharedGap = (from: string, to: string) => SHARED_GAPS.some(([a, b]) => a === from && b === to);
/** The sessions missing for 1% or more of the listings, counted on every listing's export on 2026-12-30 (research/sig24/audit.md). */
export const BAD_SESSIONS: readonly string[] = [
  "2018-11-23", "2020-02-05", "2020-06-04", "2020-06-05", "2020-06-17", "2020-06-18", "2020-06-19", "2020-06-22", "2020-06-23", "2020-07-29", "2020-07-30", "2020-07-31",
  "2020-08-03", "2020-08-05", "2020-08-06", "2020-08-07", "2020-08-10", "2020-09-10", "2026-04-07", "2026-04-08", "2026-06-04", "2026-06-09", "2026-06-10", "2026-06-15",
];

/** A day the exchange traded: the calendar, less the closures it cannot know (storms, days of mourning). */
export const traded = (day: string): boolean => isSession(day) && !SPECIAL_CLOSURES.has(day);
const after = new Map<string, string>();
function sessionAfter(day: string): string {
  let d = after.get(day);
  if (!d) {
    d = nextSession(day);
    while (SPECIAL_CLOSURES.has(d)) d = nextSession(d);
    after.set(day, d);
  }
  return d;
}

export type Hole = { day: string; before: string; after: string; shared?: true };
/** The sessions missing between two stored days, in runs of at most MAX_HOLE or a SHARED_GAPS stretch. `days` oldest first. */
export function holesOf(days: readonly string[]): Hole[] {
  const own = days.filter(traded);
  const out: Hole[] = [];
  for (let i = 1; i < own.length; i++) {
    const run: string[] = [];
    let d = sessionAfter(own[i - 1]);
    const shared = sharedGap(own[i - 1], own[i]);
    while (d < own[i] && (shared || run.length <= MAX_HOLE)) {
      run.push(d);
      d = sessionAfter(d);
    }
    if (run.length && (shared || run.length <= MAX_HOLE)) for (const day of run) out.push({ day, before: own[i - 1], after: own[i], ...(shared ? { shared: true as const } : {}) });
  }
  return out;
}

export type RawPack = { d: string[]; c: number[]; vol: Array<number | null>; sf: number[] };
export type Fill = { day: string; close: number; volume: number | null; splitFactor: number; source: FillStore; /** Set when the pack holds another listing's price that day: the row this one stands in for. */ was?: { close: number; volume: number | null } };
/** A store's closes for one listing: on today's share basis, or (the same provider's daily rows) as traded. */
export type Held = { closes: ReadonlyMap<string, number>; volumes?: ReadonlyMap<string, number | null>; factors?: ReadonlyMap<string, number>; /** Holds copies of the same provider's closes, so it cannot judge them. */ copied?: boolean };
export type Left = { day: string; why: "not held" | "sides disagree" };

/** The closes to add to one pack, and why each other hole stays. `only`: fill these sessions and the shared stretches, no other. */
export function planFills(pack: RawPack, held: Partial<Record<FillStore, Held>>, only?: ReadonlySet<string>): { fills: Fill[]; left: Left[] } {
  const holes = holesOf(pack.d).filter((h) => !only || only.has(h.day) || h.shared);
  const fills: Fill[] = [];
  const left: Left[] = [];
  if (!holes.length) return { fills, left };
  const raw = new Map(pack.d.map((d, i) => [d, pack.c[i]]));
  const adj = new Map(splitAdjusted(pack.d.map((day, i) => ({ day, close: pack.c[i], splitFactor: pack.sf[i] ?? 1 }))).map((r) => [r.day, r.close]));
  const near = (a: number | undefined, b: number | undefined) => a != null && b != null && a > 0 && b > 0 && Math.abs(a / b - 1) <= PREV_AGREE;
  for (const h of holes) {
    let had = false;
    let got: Fill | null = null;
    for (const source of FILL_STORES) {
      const s = held[source];
      const close = s?.closes.get(h.day);
      if (!s || close == null || !(close > 0) || !Number.isFinite(close)) continue;
      had = true;
      if (source === "marketstack_eod") {
        // The same provider's own row of that session, as traded, with its own split factor.
        got = { day: h.day, close, volume: s.volumes?.get(h.day) ?? null, splitFactor: s.factors?.get(h.day) ?? 1, source };
        break;
      }
      if (!near(adj.get(h.before), s.closes.get(h.before)) || !near(adj.get(h.after), s.closes.get(h.after))) continue;
      const k = (raw.get(h.before) as number) / (adj.get(h.before) as number);
      const v = s.volumes?.get(h.day);
      got = { day: h.day, close: Number((close * k).toPrecision(9)), volume: v == null ? null : v / k, splitFactor: 1, source };
      break;
    }
    if (got) fills.push(got);
    else left.push({ day: h.day, why: had ? "sides disagree" : "not held" });
  }
  return { fills, left };
}

/** Two agreeing days further apart than this do not say what lies between them. */
export const WRONG_SPAN_DAYS = 90;
export type WrongDay = { day: string; close: number; other: number };
/**
 * Stored closes that are not this listing's (sig24 2026-12-30). A day is wrong when the site's own stores hold it over 2%
 * apart. It is replaced by that stored close only when the two histories agree within 0.2% on a day before and a day
 * after it (at most WRONG_SPAN_DAYS apart, no split between): then the share basis is the same and only the days
 * between are another listing's. Two sources cannot say which of them is wrong, so the pack's closes must also be the
 * rougher path between those two days: a wrong stretch steps out and back in, a right one does not. A stretch with no agreeing day on one side is a share-basis difference: counted, left.
 */
export function planWrong(pack: RawPack, held: Partial<Record<FillStore, Held>>): { fixes: Fill[]; wrong: WrongDay[] } {
  const stores = (["closes_daily", "universe_bars"] as const).filter((s) => held[s] && !held[s]!.copied);
  const adj = splitAdjusted(pack.d.map((day, i) => ({ day, close: pack.c[i], splitFactor: pack.sf[i] ?? 1 })));
  const other = pack.d.map((d) => {
    const got = stores.flatMap((source) => { const c = held[source]!.closes.get(d); return c != null && c > 0 && Number.isFinite(c) ? [{ source, c }] : []; });
    return got.length && got.every((g) => Math.abs(g.c / got[0].c - 1) <= TRUST_AGREE) ? got[0] : null;
  });
  const apart = (i: number) => (other[i] ? Math.abs(adj[i].close / other[i]!.c - 1) : null);
  const wrong: WrongDay[] = [], fixes: Fill[] = [];
  const good = (i: number, step: 1 | -1): number => {
    for (let j = i + step; j >= 0 && j < pack.d.length; j += step) {
      if (Math.abs(Date.parse(pack.d[j]) - Date.parse(pack.d[i])) > WRONG_SPAN_DAYS * 86_400_000) return -1;
      if ((apart(j) ?? 1) <= PREV_AGREE) return j;
    }
    return -1;
  };
  const rougher = (p: number, q: number): boolean => {
    let mine = 0, theirs = 0, last = p;
    for (let j = p + 1; j <= q; j++) {
      if (!other[j] || !other[last]) continue;
      mine += Math.abs(Math.log(adj[j].close / adj[last].close));
      theirs += Math.abs(Math.log(other[j]!.c / other[last]!.c));
      last = j;
    }
    return mine > theirs;
  };
  for (let i = 0; i < pack.d.length; i++) {
    const a = apart(i);
    if (a == null || a <= TRUST_AGREE) continue;
    wrong.push({ day: pack.d[i], close: adj[i].close, other: other[i]!.c });
    const p = good(i, -1), q = good(i, 1);
    if (p < 0 || q < 0 || pack.sf.slice(p + 1, q + 1).some((f) => (f ?? 1) !== 1) || !rougher(p, q)) continue;
    const k = pack.c[p] / adj[p].close;
    const v = held[other[i]!.source]!.volumes?.get(pack.d[i]);
    fixes.push({ day: pack.d[i], close: Number((other[i]!.c * k).toPrecision(9)), volume: v == null ? null : v / k, splitFactor: 1, source: other[i]!.source, was: { close: pack.c[i], volume: pack.vol[i] ?? null } });
  }
  return { fixes, wrong };
}

/**
 * One US ticker's history rows without another market's: a row priced in a currency other than the dollar is left out,
 * and of two rows for one day the one on the exchange most rows name is kept. Before 2026-12-30 the last row of a day won.
 */
export function ownRows(rows: readonly Bar[]): { rows: Bar[]; refused: Bar[] } {
  const refused = rows.filter((b) => b.currency != null && b.currency.toUpperCase() !== "USD");
  const dollar = rows.filter((b) => !refused.includes(b));
  const count = new Map<string, number>();
  for (const b of dollar) if (b.exchange) count.set(b.exchange, (count.get(b.exchange) ?? 0) + 1);
  const n = (b: Bar) => (b.exchange ? count.get(b.exchange) ?? 0 : 0);
  const best = new Map<string, Bar>();
  for (const b of dollar) {
    const a = best.get(b.day);
    if (!a) { best.set(b.day, b); continue; }
    const keep = n(b) >= n(a) ? b : a, drop = keep === b ? a : b;
    best.set(b.day, keep);
    if (Math.abs(drop.close / keep.close - 1) > TRUST_AGREE) refused.push(drop);
  }
  return { rows: [...best.values()].sort((a, b) => (a.day < b.day ? -1 : 1)), refused };
}

/** A pack with its fills in place, by day; the pack given is not changed. A day the pack holds is touched only by a fill that names the very close it stands in for. */
export function withFills<P extends RawPack>(p: P, fills: readonly Fill[]): { pack: P; added: Fill[] } {
  const have = new Map(p.d.map((d, i) => [d, p.c[i]]));
  const free = (f: Fill) => (f.was ? have.has(f.day) && Math.abs((have.get(f.day) as number) / f.was.close - 1) < 1e-9 : !have.has(f.day));
  const added = fills.filter((f) => free(f) && f.close > 0 && f.day >= (p.d[0] ?? "9999") && f.day <= (p.d.at(-1) ?? ""));
  if (!added.length) return { pack: p, added: [] };
  const swap = new Set(added.filter((f) => f.was).map((f) => f.day));
  const rows = [...p.d.map((d, i) => ({ d, c: p.c[i], v: p.vol[i] ?? null, s: p.sf[i] ?? 1 })).filter((r) => !swap.has(r.d)), ...added.map((f) => ({ d: f.day, c: f.close, v: f.volume, s: f.splitFactor }))].sort((a, b) => (a.d < b.d ? -1 : 1));
  return { pack: { ...p, d: rows.map((r) => r.d), c: rows.map((r) => r.c), vol: rows.map((r) => r.v), sf: rows.map((r) => r.s) }, added };
}

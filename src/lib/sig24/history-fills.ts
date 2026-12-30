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
import { splitAdjusted } from "../marketstack.ts";

/** The first of these that holds the session and agrees around it gives the close. */
export const FILL_STORES = ["marketstack_eod", "closes_daily", "universe_bars"] as const;
export type FillStore = (typeof FILL_STORES)[number];
/** A longer run of missing sessions is a halt or a listing that did not trade, not a hole in the store. */
export const MAX_HOLE = 5;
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

export type Hole = { day: string; before: string; after: string };
/** The sessions missing between two stored days, in runs of at most MAX_HOLE. `days` oldest first. */
export function holesOf(days: readonly string[]): Hole[] {
  const own = days.filter(traded);
  const out: Hole[] = [];
  for (let i = 1; i < own.length; i++) {
    const run: string[] = [];
    let d = sessionAfter(own[i - 1]);
    while (d < own[i] && run.length <= MAX_HOLE) {
      run.push(d);
      d = sessionAfter(d);
    }
    if (run.length && run.length <= MAX_HOLE) for (const day of run) out.push({ day, before: own[i - 1], after: own[i] });
  }
  return out;
}

export type RawPack = { d: string[]; c: number[]; vol: Array<number | null>; sf: number[] };
export type Fill = { day: string; close: number; volume: number | null; splitFactor: number; source: FillStore };
/** A store's closes for one listing: on today's share basis, or (the same provider's daily rows) as traded. */
export type Held = { closes: ReadonlyMap<string, number>; volumes?: ReadonlyMap<string, number | null>; factors?: ReadonlyMap<string, number> };
export type Left = { day: string; why: "not held" | "sides disagree" };

/** The closes to add to one pack, and why each other hole stays. `only`: fill these sessions and no other. */
export function planFills(pack: RawPack, held: Partial<Record<FillStore, Held>>, only?: ReadonlySet<string>): { fills: Fill[]; left: Left[] } {
  const holes = holesOf(pack.d).filter((h) => !only || only.has(h.day));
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

/** A pack with its fills in place, by day. A day the pack holds is never touched; the pack given is not changed. */
export function withFills<P extends RawPack>(p: P, fills: readonly Fill[]): { pack: P; added: Fill[] } {
  const have = new Set(p.d);
  const added = fills.filter((f) => !have.has(f.day) && f.close > 0 && f.day > (p.d[0] ?? "9999") && f.day < (p.d.at(-1) ?? ""));
  if (!added.length) return { pack: p, added: [] };
  const rows = [...p.d.map((d, i) => ({ d, c: p.c[i], v: p.vol[i] ?? null, s: p.sf[i] ?? 1 })), ...added.map((f) => ({ d: f.day, c: f.close, v: f.volume, s: f.splitFactor }))].sort((a, b) => (a.d < b.d ? -1 : 1));
  return { pack: { ...p, d: rows.map((r) => r.d), c: rows.map((r) => r.c), vol: rows.map((r) => r.v), sf: rows.map((r) => r.s) }, added };
}

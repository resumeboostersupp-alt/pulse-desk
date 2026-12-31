// audit35: the cells of nine tests of news about bets, each read once on 2027-06-30 (media-judge.server.ts reads the rows):
//   2026-12-08-bet-media-forward and its five later versions, one for each version of the headline matcher
//   2026-12-14-sentiment4-bet-leadlag, -bet-gap      does the news mood move before the price; does a gap between them pay?
//   2026-12-14-sentiment4-mood-calibration           does "leans toward" settle Yes more often than the price said?
// Pure. media-b.ts works the same cells out a second time in another way; where the two part, nothing is kept.
// Where an entry's words leave a choice, the harder one was taken (research/audit35/audit.md lists them).
import { feePerShare } from "../bet-value.ts";
import { nwT } from "../bets13/coverage-grade.ts";
import { clustered, upperTail } from "../bets14/stance-edge.ts";

export const MEDIA_RULE = { on: "2027-06-30", writtenBy: "2027-06-15", tone: 0.34, point: 0.01, lean: 3, spikeMin: 3, spikeTimes: 3, earlierDays: 7, flagged: 3, unflagged: 30, days: 60, events: 100, settledEvents: 200, calibrationEvents: 150, buzz: 3, quiet: 1.5, k: 0.05, t: 2, q: 0.1, entryHours: 24 } as const;
const R = MEDIA_RULE, EPS = 1e-9;

export type Side = 1 | -1;
export type Later = { bid: number | null; ask: number | null };
export type MediaRow = {
  venue: string; event: string; day: string; subject: string; id: string; price: number | null; bid: number | null; ask: number | null; fee: number | null;
  n1: number; usual: number | null; tone: number | null; tiers: Record<string, number> | null;
  later: { 1: (Later & { price: number }) | null; 7: (Later & { price: number }) | null }; yes: boolean | null;
  /** for the second program only: the same three things, found by the database */ asked: { tone7: number | null; price7: number | null; before: number };
};
export type At = { at: number; bid: number; ask: number };
export type MoodRow = {
  venue: string; event: string; id: string; day: string; at: number; category: string; source: string; n: number; score: number | null; word: string; ratio: number | null;
  /** quotes at or before the mark: the tracked list's, the one kept with the mark, the day's own */ quotes: { tick: At | null; kept: At | null; daily: At | null };
  later: { 1: Later | null; 7: Later | null }; price7: number | null; fee: number | null; yes: boolean | null;
  /** for the second program only */ asked: { score1: number | null };
};
export type Unit = { g: string; day: string; x: number };
export type CellRead = { id: string; n: number; events: number; days: number; mean: number | null; t: number | null; halves: Array<{ n: number; events: number; mean: number | null; t: number | null }>; p: number; enough: boolean; verdict: "passes" | "does not pass" | "too few to tell"; by: Record<string, { n: number; mean: number }> };
type Draft = CellRead & { own: boolean };

const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
/** A Kalshi order pays the entry's 7%; Polymarket the market's own rate, 5% where none is stored. */
export const feeOf = (venue: string, cost: number, rate: number | null) => feePerShare(venue, cost, venue === "kalshi" ? null : rate);
const ask = (q: { bid: number; ask: number }, side: Side) => (side === 1 ? q.ask : 1 - q.bid);
/** What the side fetches later. No bid left is nothing, not a missing price. */
const fetches = (q: Later, side: Side) => (side === 1 ? (q.bid ?? 0) : 1 - (q.ask ?? 1));
const twoSided = (q: Later | null): q is { bid: number; ask: number } => q != null && q.bid != null && q.ask != null && q.bid > 0 && q.ask < 1 && q.ask >= q.bid;

export function tradeCell(id: string, xs: ReadonlyArray<Unit & { group: string }>, need: number): Draft {
  const all = clustered(xs), days = xs.map((x) => x.day).sort(), cut = days[Math.floor((days.length - 1) / 2)] ?? "";
  const halves = [xs.filter((x) => x.day <= cut), xs.filter((x) => x.day > cut)].map((h) => { const c = clustered(h); return { n: c.n, events: c.groups, mean: c.mean, t: c.t }; });
  const over = (c: { mean: number | null; t: number | null }) => c.mean != null && c.mean > 0 && c.t != null && c.t >= R.t;
  const enough = halves.every((h) => h.events >= need);
  return { id, n: all.n, events: all.groups, days: new Set(days).size, mean: all.mean, t: all.t, halves, p: enough && all.t != null ? upperTail(all.t) : 1, enough, own: enough && over(all) && halves.every(over), verdict: "too few to tell", by: groupsOf(xs) };
}
function groupsOf(xs: ReadonlyArray<{ group: string; x: number }>) {
  const m = new Map<string, number[]>();
  for (const x of xs) { const v = m.get(x.group); if (v) v.push(x.x); else m.set(x.group, [x.x]); }
  return Object.fromEntries([...m].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, { n: v.length, mean: Math.round((mean(v) ?? 0) * 1e5) / 1e5 }]));
}
/** One value a day, in order; the wait between two marks is the lag, as in the coverage test of 2026-12-22. */
export function dayCell(id: string, byDay: ReadonlyMap<string, number>, lag: number, events: number): Draft {
  const xs = [...byDay].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, v]) => v), r = nwT(xs, lag), h = Math.floor(xs.length / 2);
  const halves = [xs.slice(0, h), xs.slice(h)].map((v) => ({ n: v.length, events: 0, mean: mean(v), t: null }));
  const enough = xs.length >= R.days;
  return { id, n: xs.length, events, days: xs.length, mean: r.mean, t: r.t, halves, p: enough && r.t != null ? upperTail(r.t) : 1, enough, own: enough && (r.mean ?? 0) > 0 && r.t != null && r.t >= R.t && halves.every((x) => (x.mean ?? 0) > 0), verdict: "too few to tell", by: {} };
}
/** Benjamini-Hochberg over every cell of the family; one with too few rows counts as p = 1. */
export function decide(cells: readonly Draft[]): CellRead[] {
  const ps = cells.map((c) => c.p).sort((a, b) => a - b), bar = ps.reduce((b, p, i) => (p <= ((i + 1) / ps.length) * R.q ? p : b), -1);
  return cells.map(({ own, ...c }) => ({ ...c, verdict: !c.enough ? "too few to tell" : own && c.p <= bar ? "passes" : "does not pass" }));
}

// ------------------------------------------------------------------ the six versions of the headline record
const dayBefore = (day: string, n: number) => new Date(Date.parse(day) - n * 86_400_000).toISOString().slice(0, 10);
export function mediaCells(rows: readonly MediaRow[]): CellRead[] {
  const byEvent = new Map<string, MediaRow[]>();
  for (const r of rows) { const k = `${r.venue}|${r.event}`, v = byEvent.get(k); if (v) v.push(r); else byEvent.set(k, [r]); }
  const units: Record<"S1" | "S3", Record<"1" | "7" | "settle", Array<Unit & { group: string }>>> = { S1: { 1: [], 7: [], settle: [] }, S3: { 1: [], 7: [], settle: [] } };
  type Seen = { flagged: number[]; plain: number[] };
  const moves: Record<1 | 7, Map<string, Map<string, Seen>>> = { 1: new Map(), 7: new Map() };
  for (const [g, list] of byEvent) {
    list.sort((a, b) => (a.day < b.day ? -1 : 1));
    list.forEach((r, i) => {
      const q = { bid: r.bid, ask: r.ask }, week = list.find((x) => x.day === dayBefore(r.day, 7) && x.id === r.id), seventh = list[i - 7];
      if (twoSided(q)) {
        const change = r.tone != null && week?.tone != null ? r.tone - week.tone : null;
        const moved = seventh && seventh.id === r.id && seventh.price != null && r.price != null ? r.price - seventh.price : null;
        const sides: Record<"S1" | "S3", Side | 0> = {
          S1: change == null ? 0 : change >= R.tone - EPS ? 1 : change <= -R.tone + EPS ? -1 : 0,
          S3: r.tone == null || moved == null ? 0 : r.tone >= R.tone - EPS && moved <= R.point + EPS ? 1 : r.tone <= -R.tone + EPS && moved >= -R.point - EPS ? -1 : 0,
        };
        for (const s of ["S1", "S3"] as const) {
          const side = sides[s];
          if (side === 0) continue;
          const paid = ask(q, side), cost = paid + feeOf(r.venue, paid, r.fee), unit = { g, day: r.day, group: `${r.venue}, ${r.subject || "no subject"}` };
          for (const h of [1, 7] as const) { const l = r.later[h]; if (l) { const got = fetches(l, side); units[s][h].push({ ...unit, x: got - feeOf(r.venue, got, r.fee) - cost }); } }
          if (r.yes != null) units[s].settle.push({ ...unit, x: (r.yes === (side === 1) ? 1 : 0) - cost });
        }
      }
      // A spike with fewer than seven earlier marked days is neither flagged nor plain.
      const spike = r.n1 >= R.spikeMin && r.usual != null && r.n1 >= R.spikeTimes * r.usual;
      if (spike && i < R.earlierDays) return;
      for (const h of [1, 7] as const) {
        const l = r.later[h];
        if (!l || r.price == null) continue;
        const day = moves[h].get(r.day) ?? new Map<string, Seen>(), s = day.get(r.subject) ?? { flagged: [], plain: [] };
        (spike ? s.flagged : s.plain).push(Math.abs(l.price - r.price));
        moves[h].set(r.day, day.set(r.subject, s));
      }
    });
  }
  const spikes = (h: 1 | 7) => {
    const out = new Map<string, number>();
    let flagged = 0;
    for (const [day, subjects] of moves[h]) {
      const both = [...subjects.values()].filter((s) => s.flagged.length && s.plain.length), n = both.reduce((a, s) => a + s.flagged.length, 0);
      if (n < R.flagged || both.reduce((a, s) => a + s.plain.length, 0) < R.unflagged) continue;
      out.set(day, both.reduce((a, s) => { const usual = mean(s.plain)!; return a + s.flagged.reduce((b, x) => b + x - usual, 0); }, 0) / n);
      flagged += n;
    }
    return dayCell(`S2 more stories than usual, ${h === 1 ? "24 hours" : "7 days"}`, out, h, flagged);
  };
  const name = { S1: "S1 tone change", S3: "S3 tone against price" }, till = { 1: "24 hours", 7: "7 days", settle: "to the end" };
  return decide([...(["S1", "S3"] as const).flatMap((s) => (["1", "7", "settle"] as const).map((h) => tradeCell(`${name[s]}, ${till[h]}`, units[s][h], R.events))), spikes(1), spikes(7)]);
}

// ------------------------------------------------------------------ the three tests of the news mood
/** The newest stored quote at or before the mark, two-sided and at most a day old. */
export function entryOf(r: MoodRow): (At & { from: "tick" | "kept" | "daily" }) | null {
  let best: (At & { from: "tick" | "kept" | "daily" }) | null = null;
  for (const from of ["tick", "kept", "daily"] as const) {
    const q = r.quotes[from];
    if (q && twoSided(q) && q.at <= r.at && r.at - q.at <= R.entryHours * 3_600_000 && (!best || q.at > best.at)) best = { ...q, from };
  }
  return best;
}
const mid = (q: { bid: number; ask: number }) => (q.bid + q.ask) / 2;
/** The seven cells of the two entries, in one family; one set for each reader of the headlines, never pooled. */
export function moodCells(rows: readonly MoodRow[]): CellRead[] {
  const sources = [...new Set(rows.map((r) => r.source))].sort();
  if (!sources.length) sources.push("rules-v1");
  return decide(sources.flatMap((s) => moodDrafts(rows.filter((r) => r.source === s), sources.length > 1 ? ` (${s})` : "")));
}
function moodDrafts(rows: readonly MoodRow[], tail: string): Draft[] {
  const score = new Map(rows.filter((r) => r.n >= R.lean && r.score != null).map((r) => [`${r.venue}|${r.event}|${r.id}|${r.day}`, r.score!]));
  const lead: Record<1 | 7, Array<Unit & { group: string }>> = { 1: [], 7: [] }, gap: Record<1 | 7 | "settle" | "brier", Array<Unit & { group: string }>> = { 1: [], 7: [], settle: [], brier: [] };
  const buzz = new Map<string, { loud: Array<{ day: string; x: number }>; quiet: number[] }>();
  for (const r of rows) {
    const q = entryOf(r);
    if (!q) continue;
    const g = `${r.venue}|${r.event}`, unit = { g, day: r.day, group: `${r.venue}, ${r.category || "no category"}` }, p = mid(q);
    const trade = (side: Side, to: Record<1 | 7, Array<Unit & { group: string }>>) => {
      const paid = ask(q, side), cost = paid + feeOf(r.venue, paid, r.fee);
      for (const h of [1, 7] as const) { const l = r.later[h]; if (l) to[h].push({ ...unit, x: fetches(l, side) - cost }); }
      return cost;
    };
    const now = score.get(`${g}|${r.id}|${r.day}`), before = score.get(`${g}|${r.id}|${dayBefore(r.day, 1)}`), d = now != null && before != null ? now - before : 0;
    if (Math.abs(d) >= R.tone - EPS) trade(d > 0 ? 1 : -1, lead);
    const move = r.price7 == null ? null : p - r.price7;
    const side: Side | 0 = move == null ? 0 : r.word === "leans yes" && move <= R.point + EPS ? 1 : r.word === "leans no" && move >= -R.point - EPS ? -1 : 0;
    if (side !== 0) { const cost = trade(side, gap); if (r.yes != null) gap.settle.push({ ...unit, x: (r.yes === (side === 1) ? 1 : 0) - cost }); }
    if (now != null && r.yes != null) { const y = r.yes ? 1 : 0, ours = Math.min(0.99, Math.max(0.01, p + R.k * now)); gap.brier.push({ ...unit, x: (p - y) ** 2 - (ours - y) ** 2 }); }
    const l = r.later[1];
    if (l && r.ratio != null) {
      const e = buzz.get(g) ?? { loud: [], quiet: [] }, x = Math.abs(mid({ bid: l.bid ?? 0, ask: l.ask ?? 1 }) - p);
      if (r.ratio >= R.buzz) e.loud.push({ day: r.day, x }); else if (r.ratio < R.quiet) e.quiet.push(x);
      buzz.set(g, e);
    }
  }
  const byDay = new Map<string, number[]>();
  let events = 0;
  for (const e of buzz.values()) {
    const usual = mean(e.quiet);
    if (usual == null || !e.loud.length) continue;
    events++;
    for (const f of e.loud) byDay.set(f.day, [...(byDay.get(f.day) ?? []), f.x - usual]);
  }
  return [
    tradeCell(`L1 mood change, 24 hours${tail}`, lead[1], R.events), tradeCell(`L2 mood change, 7 days${tail}`, lead[7], R.events),
    dayCell(`L3 more stories than usual, 24 hours${tail}`, new Map([...byDay].map(([d, v]) => [d, mean(v)!])), 1, events),
    tradeCell(`G1 mood against price, 24 hours${tail}`, gap[1], R.events), tradeCell(`G2 mood against price, 7 days${tail}`, gap[7], R.events), tradeCell(`G3 mood against price, to the end${tail}`, gap.settle, R.events),
    tradeCell(`G4 price nudged by the mood, closer than the price${tail}`, gap.brier, R.settledEvents),
  ];
}

export type LeanRead = { id: string; n: number; events: number; mean: number | null; t: number | null; verdict: CellRead["verdict"]; bands: Array<{ band: string; n: number; said: number; came: number }>; by: CellRead["by"] };
/** The first mark of each outcome that leaned either way, against how it ended. */
export function leanCells(rows: readonly MoodRow[]): LeanRead[] {
  const first = new Map<string, MoodRow>();
  for (const r of rows) {
    if (r.word !== "leans yes" && r.word !== "leans no") continue;
    const k = `${r.venue}|${r.event}|${r.id}`, had = first.get(k);
    if (!had || r.day < had.day) first.set(k, r);
  }
  return (["leans yes", "leans no"] as const).map((word) => {
    const xs = [...first.values()].filter((r) => r.word === word).flatMap((r) => { const q = entryOf(r); return q && r.yes != null ? [{ g: `${r.venue}|${r.event}`, p: mid(q), y: r.yes ? 1 : 0, group: `${r.venue}, ${r.category || "no category"}` }] : []; });
    const units = xs.map((x) => ({ g: x.g, group: x.group, x: word === "leans yes" ? x.y - x.p : x.p - x.y })), c = clustered(units), enough = c.groups >= R.calibrationEvents;
    const bands = Array.from({ length: 10 }, (_, i) => ({ i, in: xs.filter((x) => Math.min(9, Math.floor(x.p * 10 + EPS)) === i) })).filter((b) => b.in.length).map((b) => ({ band: `${b.i * 10} to ${b.i * 10 + 10}%`, n: b.in.length, said: Math.round(mean(b.in.map((x) => x.p))! * 1e4) / 1e4, came: Math.round(mean(b.in.map((x) => x.y))! * 1e4) / 1e4 }));
    return { id: word === "leans yes" ? "leans toward" : "leans against", n: c.n, events: c.groups, mean: c.mean, t: c.t, verdict: !enough ? "too few to tell" : c.mean != null && c.mean > 0 && c.t != null && c.t >= R.t ? "passes" : "does not pass", bands, by: groupsOf(units) };
  });
}

// The options round 2 forward tests (registered 2026-12-07 before any row was written): their ids, numbers and pure
// tallies. Rows: estimates kind "options-card-day" (one per stock per session, from a chain read after that session's
// close), graded 21 sessions later into one "options-card-grade" row per session (per-session aggregates only, so a
// tally reads one row per session); and "unusual-cluster-day" / "unusual-cluster-grade" for the clusters test.
// Writer and grader: options-unusual.server.ts. Every verdict here is "collecting" until its own rule decides.
import { neweyWestT } from "./options-flow.ts";
import { CLUSTER_TEST, jumpShare, sessionSpreads, type ClusterOutcome } from "./options-unusual.ts";

export const TEST_IDS = {
  ivRank: "2026-12-07-options-ivrank-forward",
  strikes: "2026-12-07-options-unusual-strikes-forward",
  skew: "2026-12-07-options-skew-forward",
  gex: "2026-12-07-options-gex-range-forward",
  clusters: "2026-12-07-unusual-clusters-forward",
} as const;

export const CARD_TESTS = {
  firstDay: "2026-12-07",
  endDate: "2027-12-31",
  /** (a) IV rank arms. */
  ivHigh: 0.8,
  ivLow: 0.2,
  /** (a), (c) at least this many stocks in each arm for a session to count. */
  minArm: 5,
  /** (c) the skew-change arms are the bottom and top tenth of the session's changes, with at least this many changes. */
  skewMinDay: 50,
  /** Sessions needed before (a) and (c) are judged, and the decision count. */
  minSessions: 60,
  decideSessions: 120,
  /** (b) events needed, and the decision count. */
  minEvents: 300,
  decideEvents: 600,
  /** (d) index-days needed in EACH arm (positive, negative dealer gamma). */
  gexMinArm: 20,
  gexDecide: 200,
  bar: 2,
  nwLags: 5,
  cost: 0.005,
} as const;

export type Verdict = "collecting" | "PASS" | "NO EDGE" | "TOO FEW TO TELL";

const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** Per-session aggregates of the card tests (the "options-card-grade" row's detail). */
export type CardGradeDay = {
  day: string;
  n: number;
  base: { r1: number | null; r5: number | null; r20: number | null; up5: number; dn5: number; n5: number };
  a: { hi: { n: number; r20: number | null; rvIv: number | null }; lo: { n: number; r20: number | null; rvIv: number | null } };
  b: { n: number; r1: number | null; r5: number | null; r20: number | null; up5: number; dn5: number; n5: number };
  c: { fell: { n: number; r5: number | null }; rose: { n: number; r5: number | null } };
  d: Array<{ symbol: string; gex: number; ratio: number | null; abs1: number | null }>;
};

export type CardRow = { symbol: string; ivr: number | null; iv: number | null; skc: number | null; ucs: number; gex: number | null };
export type CardOutcome = { r1: number | null; r5: number | null; r20: number | null; rv20: number | null; abs1: number | null };

/** One session's aggregates from its card rows and their outcomes. Pure. */
export function gradeCardDay(day: string, rows: readonly CardRow[], out: ReadonlyMap<string, CardOutcome>): CardGradeDay {
  const T = CARD_TESTS;
  const got = rows.map((r) => ({ r, o: out.get(r.symbol) })).filter((x): x is { r: CardRow; o: CardOutcome } => !!x.o);
  const m = (xs: Array<number | null>) => mean(xs.filter((x): x is number => x != null));
  const jumps = (xs: Array<number | null>) => {
    const v = xs.filter((x): x is number => x != null);
    return { up5: v.filter((x) => x >= CLUSTER_TEST.jump[5]).length, dn5: v.filter((x) => x <= -CLUSTER_TEST.jump[5]).length, n5: v.length };
  };
  // algo12: the minimum is of stocks WITH the outcome; one without a close was counted towards it.
  const arm = (list: typeof got) => ({ n: list.filter((x) => x.o.r20 != null).length, r20: m(list.map((x) => x.o.r20)), rvIv: m(list.map((x) => (x.o.rv20 != null && x.r.iv != null && x.r.iv > 0 ? x.o.rv20 / x.r.iv : null))) });
  const hi = got.filter((x) => x.r.ivr != null && x.r.ivr >= T.ivHigh);
  const lo = got.filter((x) => x.r.ivr != null && x.r.ivr <= T.ivLow);
  const ev = got.filter((x) => x.r.ucs > 0);
  const sk = got.filter((x) => x.r.skc != null).sort((a, b) => (a.r.skc as number) - (b.r.skc as number));
  const tenth = sk.length >= T.skewMinDay ? Math.floor(sk.length / 10) : 0;
  const fell = tenth ? sk.slice(0, tenth) : [];
  const rose = tenth ? sk.slice(-tenth) : [];
  return {
    day,
    n: got.length,
    base: { r1: m(got.map((x) => x.o.r1)), r5: m(got.map((x) => x.o.r5)), r20: m(got.map((x) => x.o.r20)), ...jumps(got.map((x) => x.o.r5)) },
    a: { hi: arm(hi), lo: arm(lo) },
    b: { n: ev.length, r1: m(ev.map((x) => x.o.r1)), r5: m(ev.map((x) => x.o.r5)), r20: m(ev.map((x) => x.o.r20)), ...jumps(ev.map((x) => x.o.r5)) },
    c: { fell: { n: fell.filter((x) => x.o.r5 != null).length, r5: m(fell.map((x) => x.o.r5)) }, rose: { n: rose.filter((x) => x.o.r5 != null).length, r5: m(rose.map((x) => x.o.r5)) } },
    d: got
      .filter((x) => (x.r.symbol === "SPY" || x.r.symbol === "QQQ") && x.r.gex != null && x.r.gex !== 0)
      .map((x) => ({ symbol: x.r.symbol, gex: x.r.gex as number, abs1: x.o.abs1, ratio: x.o.abs1 != null && x.r.iv != null && x.r.iv > 0 ? x.o.abs1 / (x.r.iv / Math.sqrt(252)) : null })),
  };
}

export type SeriesTally = { verdict: Verdict; sessions: number; mean: number | null; t: number | null; halves: [number | null, number | null]; afterCost: number | null; note: string };

function seriesTally(xs: number[], need: number, decide: number, today: string, endDate: string, what: string, costed: boolean): SeriesTally {
  const nw = neweyWestT(xs, CARD_TESTS.nwLags);
  const h = Math.floor(xs.length / 2);
  const halves: [number | null, number | null] = [mean(xs.slice(0, h)), mean(xs.slice(h))];
  const base = { sessions: xs.length, mean: nw?.mean ?? null, t: nw?.t ?? null, halves, afterCost: costed && nw ? nw.mean - CARD_TESTS.cost : null };
  if (xs.length < decide && today < endDate) return { ...base, verdict: "collecting", note: `${xs.length} of ${decide} ${what} counted; judged at ${decide} or on ${endDate}.` };
  if (xs.length < need) return { ...base, verdict: "TOO FEW TO TELL", note: `Only ${xs.length} ${what} by ${endDate}; ${need} were needed.` };
  const pass = nw != null && nw.t != null && Math.abs(nw.t) >= CARD_TESTS.bar && (halves[0] ?? 0) * (halves[1] ?? 0) > 0 && Math.sign(halves[0] ?? 0) === Math.sign(nw.mean);
  return { ...base, verdict: pass ? "PASS" : "NO EDGE", note: pass ? `The spread held in both halves with t ${nw!.t!.toFixed(2)}.` : "The spread did not clear the bar in both halves." };
}

/** (a) high IV rank minus low IV rank, 20-session return; also the realised-to-implied ratio by arm. */
export function tallyIvRank(days: readonly CardGradeDay[], today: string) {
  const T = CARD_TESTS;
  const ok = days.filter((d) => d.a.hi.n >= T.minArm && d.a.lo.n >= T.minArm && d.a.hi.r20 != null && d.a.lo.r20 != null);
  const xs = ok.map((d) => (d.a.hi.r20 as number) - (d.a.lo.r20 as number));
  return { ...seriesTally(xs, T.minSessions, T.decideSessions, today, T.endDate, "sessions", false), rvIvHigh: mean(ok.map((d) => d.a.hi.rvIv).filter((x): x is number => x != null)), rvIvLow: mean(ok.map((d) => d.a.lo.rvIv).filter((x): x is number => x != null)) };
}

/** (b) stocks with an unusual OTM call strike minus the session's read stocks, 5-session return; jump shares. */
export function tallyStrikes(days: readonly CardGradeDay[], today: string) {
  const T = CARD_TESTS;
  const ok = [...days].sort((a, b) => (a.day < b.day ? -1 : 1)).filter((d) => d.b.n > 0 && d.b.r5 != null && d.base.r5 != null);
  const events = ok.reduce((a, d) => a + d.b.n, 0);
  const xs = ok.map((d) => (d.b.r5 as number) - (d.base.r5 as number));
  const decided = events >= T.decideEvents || today >= T.endDate;
  const t = seriesTally(xs, 0, 0, today, T.endDate, "sessions", true);
  const verdict: Verdict = !decided ? "collecting" : events < T.minEvents ? "TOO FEW TO TELL" : t.verdict === "PASS" && (t.mean ?? 0) > 0 ? "PASS" : "NO EDGE";
  const sum = (f: (d: CardGradeDay) => number) => ok.reduce((a, d) => a + f(d), 0);
  const share = (n: number, d: number) => (d > 0 ? n / d : null);
  return {
    ...t,
    verdict,
    events,
    note: verdict === "collecting" ? `${events} of ${T.decideEvents} stock-days counted; judged at ${T.decideEvents} or on ${T.endDate}.` : t.note,
    jumps: { up: share(sum((d) => d.b.up5), sum((d) => d.b.n5)), down: share(sum((d) => d.b.dn5), sum((d) => d.b.n5)), baseUp: share(sum((d) => d.base.up5), sum((d) => d.base.n5)), baseDown: share(sum((d) => d.base.dn5), sum((d) => d.base.n5)) },
  };
}

/** (c) the tenth whose skew fell most minus the tenth whose skew rose most, 5-session return. */
export function tallySkew(days: readonly CardGradeDay[], today: string) {
  const T = CARD_TESTS;
  const ok = days.filter((d) => d.c.fell.n >= T.minArm && d.c.rose.n >= T.minArm && d.c.fell.r5 != null && d.c.rose.r5 != null);
  return seriesTally(ok.map((d) => (d.c.fell.r5 as number) - (d.c.rose.r5 as number)), T.minSessions, T.decideSessions, today, T.endDate, "sessions", true);
}

/** Welch t of a - b. */
export function welch(a: readonly number[], b: readonly number[]): { diff: number; t: number | null } | null {
  if (a.length < 2 || b.length < 2) return null;
  const ma = mean(a)!;
  const mb = mean(b)!;
  const va = a.reduce((s, x) => s + (x - ma) ** 2, 0) / (a.length - 1);
  const vb = b.reduce((s, x) => s + (x - mb) ** 2, 0) / (b.length - 1);
  const se = Math.sqrt(va / a.length + vb / b.length);
  return { diff: ma - mb, t: se > 0 ? (ma - mb) / se : null };
}

/** (d) SPY and QQQ: next-session move over the 1-day implied move, negative-gamma days minus positive-gamma days. */
export function tallyGex(days: readonly CardGradeDay[], today: string) {
  const T = CARD_TESTS;
  const pts = days.flatMap((d) => d.d).filter((p) => p.ratio != null);
  const neg = pts.filter((p) => p.gex < 0).map((p) => p.ratio as number);
  const pos = pts.filter((p) => p.gex > 0).map((p) => p.ratio as number);
  const w = welch(neg, pos);
  const enough = neg.length >= T.gexMinArm && pos.length >= T.gexMinArm;
  const decided = neg.length + pos.length >= T.gexDecide || today >= T.endDate;
  const verdict: Verdict = !decided ? "collecting" : !enough ? "TOO FEW TO TELL" : w && w.t != null && w.diff > 0 && w.t >= T.bar ? "PASS" : "NO EDGE";
  return {
    verdict,
    negative: neg.length,
    positive: pos.length,
    meanNegative: mean(neg),
    meanPositive: mean(pos),
    diff: w?.diff ?? null,
    t: w?.t ?? null,
    note: verdict === "collecting" ? `${neg.length + pos.length} of ${T.gexDecide} index-days counted (${neg.length} negative, ${pos.length} positive dealer gamma).` : verdict === "PASS" ? "Negative-gamma days moved more against their implied move than positive-gamma days." : verdict === "NO EDGE" ? "No clear difference in the stated direction." : `Fewer than ${T.gexMinArm} days in one arm by ${T.endDate}.`,
  };
}

/** The clusters test: top-20 bought-side call clusters, 5-session return minus SPY's (primary), also vs own base rate. */
export function tallyClusters(days: ReadonlyArray<{ day: string; events: ClusterOutcome[] }>, today: string) {
  const T = CLUSTER_TEST;
  const events = days.reduce((a, d) => a + d.events.filter((e) => e.r[T.primary] != null).length, 0);
  const spy5 = sessionSpreads(days, T.primary, "spy");
  const base = seriesTally(spy5, 0, 0, today, T.endDate, "sessions", true);
  const decided = events >= T.decideAt || today >= T.endDate;
  const verdict: Verdict = !decided ? "collecting" : events < T.minEvents ? "TOO FEW TO TELL" : base.verdict === "PASS" && (base.mean ?? 0) > 0 ? "PASS" : "NO EDGE";
  const all = days.flatMap((d) => d.events);
  const by = (h: number, vs: "spy" | "own") => {
    const xs = sessionSpreads(days, h, vs);
    const nw = neweyWestT(xs, T.nwLags);
    return { sessions: xs.length, mean: nw?.mean ?? null, t: nw?.t ?? null };
  };
  return {
    ...base,
    verdict,
    events,
    note: verdict === "collecting" ? `${events} of ${T.decideAt} graded events; judged at ${T.decideAt} or on ${T.endDate}.` : base.note,
    vsSpy: { 1: by(1, "spy"), 5: by(5, "spy"), 20: by(20, "spy") },
    vsOwn: { 1: by(1, "own"), 5: by(5, "own"), 20: by(20, "own") },
    jumps: Object.fromEntries(
      T.horizons.map((h) => {
        const own = (k: "up" | "down") => mean(all.map((e) => e.ownJump?.[h]?.[k] ?? null).filter((x): x is number => x != null));
        return [h, { up: jumpShare(all, h, "up").share, down: jumpShare(all, h, "down").share, n: jumpShare(all, h, "up").n, ownUp: own("up"), ownDown: own("down") }];
      }),
    ) as Record<number, { up: number | null; down: number | null; n: number; ownUp: number | null; ownDown: number | null }>,
  };
}

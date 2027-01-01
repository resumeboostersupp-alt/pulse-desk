// audit37: the five "explosive moves" forward tests (2026-12-06-explosive-h2, -h3, -h4, -h5, -h8), judged together
// because they share one correction. Pure. Every figure is worked out twice: explosiveRead, and explosiveAgain another
// way; where the two part nothing is kept. The numbers are the entries' own; explosive.test.ts holds them to the
// register's words.
//
// Choices where the words leave room, fixed here before any look:
//   - A test's rows end with the day that brings its count (that whole day is in), or, without the count, with the rows
//     whose own reading was over before its last day. Later rows are never read, so a figure does not move afterwards.
//   - One correction over the tests that had reached their decision point by the day this one reached its own. One that
//     got there with under 30 firings, or was never collected, counts as p = 1.
//   - A test decided earlier keeps its verdict when a later one joins. Its p then counts for the later one, and its
//     adjusted p with the newcomer is printed without a verdict.
//   - Halves: cut at the day of the middle firing; each half's firings against all rows of that half, as the history
//     test did. "The same direction" = above the base in both.
//   - h5: both groups need the count. The t test is Welch's, two-sided, the harder reading; a gap-up whose cost is not
//     known has no after-cost return and is left out and counted.
//   - Fisher's p is exact at any size. (fisherGreater turns to an approximation above 20,000 rows, which h2 will reach.)
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { FORWARD_IDS, H2_RVOL, H3, H5, type CoinDay, type StockSession } from "../explosive-forward.ts";
import { bhAdjust, CRYPTO_ROUND_TRIP, holmAdjust, median, worstDrawdown } from "../explosive-rules.ts";
import { studentUpper } from "../learn/buys2.ts";
import { addDays, nextSession, previousSession } from "../nyse-calendar.ts";
import { sessionAfter } from "../signals/forward.ts";
import { bh, holm, mean } from "../audit36/sums.ts";

export const MEMBERS = ["h2", "h3", "h4", "h5", "h8"] as const;
export type Member = (typeof MEMBERS)[number];
/** `at`: firings (h5: gap-ups in each group) at which it is decided; `on`: its last day; `times`: how often the base rate the firings must reach. */
export const RULES = {
  h2: { at: 100, on: "2027-12-31", times: 2 }, h3: { at: 60, on: "2027-12-31", times: 1.5 }, h4: { at: 30, on: "2027-12-31", times: 1 },
  h5: { at: 60, on: "2027-12-31", times: 1 }, h8: { at: 30, on: "2028-06-30", times: 1 },
} as const satisfies Record<Member, { at: number; on: string; times: number }>;
export const FEWEST = 30, LEVEL = 0.05;
export const WORDS = { few: "too few to tell", yes: "passes", no: "does not pass" } as const;

export type DayRec = { day: string; rows: readonly StockSession[]; chains?: Record<string, { otm: number; dealer: number | null; hasOi: boolean }>; skipped: string | null; catalystNote?: string | null };
export type CallRow = { s: string; day: string; firing: boolean; hit: boolean | null };
export type CoinStore = { days: Record<string, Record<string, CoinDay>>; grades: Record<string, Record<string, { hit: boolean; ret: number | null }>> };
export type Store = { days: readonly DayRec[]; calls: readonly CallRow[]; coins: CoinStore };

/** The last day whose own reading was over before the test's last day, so a look read late reads no more than one read at once. */
export const lastRow = (() => {
  const on = RULES.h2.on;
  let stock = previousSession(on);
  while (nextSession(stock) >= on) stock = previousSession(stock);
  let call = stock;
  while (sessionAfter(call, H3.horizon) > stock) call = previousSession(call);
  return { h2: stock, h3: call, h4: stock, h5: stock, h8: addDays(RULES.h8.on, -9) } as Record<Member, string>;
})();
/** The day a test's count was reached: a stock-session's own day, or the day its last outcome was known. */
const knownOn = (m: Member, day: string) => (m === "h3" ? sessionAfter(day, H3.horizon) : m === "h8" ? addDays(day, 7) : day);

export type Read = {
  /** the day it reached its decision point; null while it has not */ reached: string | null;
  through: string | null; firings: number; rest: number; hitRate: number | null; baseRate: number | null;
  /** firings' rate less the base rate; h5: mean after costs of the high group less the low one */ effect: number | null;
  halves: [number | null, number | null]; t: number | null; p: number | null;
};

// ------------------------------------------------------------------ the first program
type Row = { day: string; fire: boolean; hit: boolean };
const rate = (xs: readonly Row[]) => (xs.length ? xs.filter((x) => x.hit).length / xs.length : null);
const less = (a: number | null, b: number | null) => (a == null || b == null ? null : a - b);
const byDay = <T extends { day: string }>(xs: readonly T[]) => [...xs].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));

export const h2Fires = (r: StockSession) => r.catalyst === true && r.rvol5 != null && r.rvol5 > H2_RVOL;
/** h5's group of a stock-session: a gap-up of 4% or more with an after-cost return, on high or on low volume; else null. */
export const h5Group = (r: StockSession): "high" | "low" | null => (r.gap == null || r.gap < H5.gap || r.rvol5 == null || r.ret935 == null || r.cost == null ? null : r.rvol5 >= H5.high ? "high" : r.rvol5 < H5.low ? "low" : null);

/** Fisher's exact one-sided p from log factorials. */
export function exactUpper(hits: number, n: number, restHits: number, rest: number): number | null {
  if (n <= 0 || rest <= 0) return null;
  const N = n + rest, K = hits + restHits, lf = new Float64Array(N + 1);
  for (let i = 2; i <= N; i++) lf[i] = lf[i - 1]! + Math.log(i);
  const lc = (a: number, b: number) => lf[a]! - lf[b]! - lf[a - b]!;
  let p = 0;
  for (let x = Math.max(hits, n - (N - K)); x <= Math.min(n, K); x++) p += Math.exp(lc(K, x) + lc(N - K, n - x) - lc(N, n));
  return Math.min(1, p);
}
function rowsOf(s: Store, m: "h2" | "h3" | "h8"): Row[] {
  const all = m === "h2" ? s.days.flatMap((d) => d.rows.filter((r) => r.ex != null).map((r): Row => ({ day: d.day, fire: h2Fires(r), hit: r.ex === true })))
    : m === "h3" ? s.calls.filter((r) => r.hit != null).map((r): Row => ({ day: r.day, fire: r.firing, hit: r.hit === true }))
    : Object.entries(s.coins.grades).flatMap(([day, g]) => Object.entries(g).flatMap(([coin, x]): Row[] => { const on = s.coins.days[day]?.[coin]?.onset; return on == null ? [] : [{ day, fire: on, hit: x.hit }]; }));
  return byDay(all.filter((r) => r.day <= lastRow[m]));
}
function ratesRead(all: readonly Row[], m: "h2" | "h3" | "h8", ended: boolean): Read {
  const nth = all.filter((r) => r.fire)[RULES[m].at - 1]?.day ?? null, rows = nth ? all.filter((r) => r.day <= nth) : all;
  const fire = rows.filter((r) => r.fire), rest = rows.filter((r) => !r.fire), mid = fire[Math.floor(fire.length / 2)]?.day ?? "9999";
  const half = (keep: (r: Row) => boolean) => less(rate(fire.filter(keep)), rate(rows.filter(keep)));
  return {
    reached: nth ? knownOn(m, nth) : ended ? RULES[m].on : null, through: rows.at(-1)?.day ?? null, firings: fire.length, rest: rest.length, hitRate: rate(fire), baseRate: rate(rows), effect: less(rate(fire), rate(rows)),
    halves: [half((r) => r.day < mid), half((r) => r.day >= mid)], t: null, p: exactUpper(fire.filter((r) => r.hit).length, fire.length, rest.filter((r) => r.hit).length, rest.length),
  };
}
type Gap = { day: string; high: boolean; net: number };
function welch(a: readonly number[], b: readonly number[]): { t: number; df: number } | null {
  if (a.length < 2 || b.length < 2) return null;
  const v = (xs: readonly number[]) => { const m = mean(xs)!; return xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1) / xs.length; }, [va, vb] = [v(a), v(b)];
  return va + vb > 1e-18 ? { t: (mean(a)! - mean(b)!) / Math.sqrt(va + vb), df: (va + vb) ** 2 / (va ** 2 / (a.length - 1) + vb ** 2 / (b.length - 1)) } : null;
}
function gapsRead(s: Store, ended: boolean): Read {
  const all = byDay(s.days.flatMap((d) => d.rows.flatMap((r): Gap[] => { const g = h5Group(r); return g ? [{ day: d.day, high: g === "high", net: r.ret935! - r.cost! }] : []; }))).filter((g) => g.day <= lastRow.h5);
  const nth = (high: boolean) => all.filter((g) => g.high === high)[RULES.h5.at - 1]?.day ?? null, [h, l] = [nth(true), nth(false)], full = h && l ? (h > l ? h : l) : null;
  const rows = full ? all.filter((g) => g.day <= full) : all, nets = (high: boolean, keep: (g: Gap) => boolean = () => true) => rows.filter((g) => g.high === high && keep(g)).map((g) => g.net);
  const diff = (keep?: (g: Gap) => boolean) => less(mean(nets(true, keep)), mean(nets(false, keep))), mid = rows[Math.floor(rows.length / 2)]?.day ?? "9999", w = welch(nets(true), nets(false));
  const up = (high: boolean) => { const xs = nets(high); return xs.length ? xs.filter((x) => x > 0).length / xs.length : null; };
  return { reached: full ?? (ended ? RULES.h5.on : null), through: rows.at(-1)?.day ?? null, firings: nets(true).length, rest: nets(false).length, hitRate: up(true), baseRate: up(false), effect: diff(), halves: [diff((g) => g.day < mid), diff((g) => g.day >= mid)], t: w?.t ?? null, p: w ? Math.min(1, 2 * studentUpper(Math.abs(w.t), w.df)) : null };
}
/** All five on one day. h4 has no row: the chains the site can read carry no open interest, so its share was never worked out. */
export function explosiveRead(s: Store, today: string): Record<Member, Read> {
  const ended = (m: Member) => today >= RULES[m].on;
  return {
    h2: ratesRead(rowsOf(s, "h2"), "h2", ended("h2")), h3: ratesRead(rowsOf(s, "h3"), "h3", ended("h3")),
    h4: { reached: ended("h4") ? RULES.h4.on : null, through: null, firings: 0, rest: 0, hitRate: null, baseRate: null, effect: null, halves: [null, null], t: null, p: null },
    h5: gapsRead(s, ended("h5")), h8: ratesRead(rowsOf(s, "h8"), "h8", ended("h8")),
  };
}

export const enough = (m: Member, r: Read) => r.firings >= FEWEST && (m !== "h5" || r.rest >= FEWEST);
export type Family = { members: Partial<Record<Member, { reached: string; p: number; bh: number; holm: number }>>; verdict: string };
/** The verdict of `me` and its correction. `kept`: the p a test decided earlier was given then; it stands. */
export function familyOf(me: Member, reads: Record<Member, Read>, kept: Partial<Record<Member, number>> = {}): Family | null {
  const on = reads[me].reached;
  if (on == null) return null;
  const list = MEMBERS.filter((m) => reads[m].reached != null && reads[m].reached! <= on), ps = list.map((m) => (m !== me && kept[m] != null ? kept[m]! : enough(m, reads[m]) ? (reads[m].p ?? 1) : 1)), [b, h] = [bh(ps), holm(ps)];
  const r = reads[me], i = list.indexOf(me), far = me === "h5" || (r.hitRate ?? 0) >= RULES[me].times * (r.baseRate ?? 1);
  const good = far && r.effect != null && r.effect > 0 && b[i]! < LEVEL && r.halves.every((x) => x != null && x > 0);
  return { members: Object.fromEntries(list.map((m, k) => [m, { reached: reads[m].reached!, p: ps[k]!, bh: b[k]!, holm: h[k]! }])), verdict: !enough(me, r) ? WORDS.few : good ? WORDS.yes : WORDS.no };
}

// ------------------------------------------------------------------ the second program
/** Fisher again: the chance of each count follows from the one before it, and the whole adds up to one. */
function upperAgain(hits: number, n: number, K: number, N: number): number | null {
  if (!(n > 0 && N > n)) return null;
  const lo = Math.max(0, n + K - N), hi = Math.min(n, K), top = Math.min(hi, Math.max(lo, Math.round((n * K) / N)));
  let all = 1, tail = top >= hits ? 1 : 0;
  for (let x = top, w = 1; x < hi; x++) { w *= ((K - x) * (n - x)) / ((x + 1) * (N - K - n + x + 1)); all += w; if (x + 1 >= hits) tail += w; }
  for (let x = top, w = 1; x > lo; x--) { w *= (x * (N - K - n + x)) / ((K - x + 1) * (n - x + 1)); all += w; if (x - 1 >= hits) tail += w; }
  return Math.min(1, tail / all);
}
/** Student's two-sided tail again: the area under cos^(df - 1), by Simpson, as a share of the whole. */
function tailAgain(t: number, df: number): number {
  const area = (from: number) => { const n = 20_000, h = (Math.PI / 2 - from) / n, f = (x: number) => Math.max(0, Math.cos(x)) ** (df - 1); let s = f(from) + f(Math.PI / 2); for (let i = 1; i < n; i++) s += (i % 2 ? 4 : 2) * f(from + i * h); return (s * h) / 3; };
  return Math.min(1, area(Math.atan(Math.abs(t) / Math.sqrt(df))) / area(0));
}
type Sum = { n: number; k: number; N: number; K: number };
const gapOf = (z: Sum): number | null => (z.n && z.N ? z.k / z.n - z.K / z.N : null);
/** Day by day: each day's own counts are added up, and the walk stops after the day that fills the count. */
function walk(m: "h2" | "h3" | "h8", perDay: Map<string, Sum>, ended: boolean): Read {
  const z: Sum = { n: 0, k: 0, N: 0, K: 0 }, used: Array<[string, Sum]> = [];
  let full: string | null = null;
  for (const day of [...perDay.keys()].sort()) {
    if (full || day > lastRow[m]) break;
    const d = perDay.get(day)!;
    used.push([day, d]);
    z.n += d.n; z.k += d.k; z.N += d.N; z.K += d.K;
    if (z.n >= RULES[m].at) full = day;
  }
  // The middle firing's day: the first whose running count passes half of them.
  const h: [Sum, Sum] = [{ n: 0, k: 0, N: 0, K: 0 }, { n: 0, k: 0, N: 0, K: 0 }];
  let late = false, run = 0;
  for (const [, d] of used) { run += d.n; if (!late && z.n > 0 && run > Math.floor(z.n / 2)) late = true; const g = h[late ? 1 : 0]; g.n += d.n; g.k += d.k; g.N += d.N; g.K += d.K; }
  const reached = full ? (m === "h2" ? full : m === "h8" ? new Date(Date.parse(full) + 7 * 86_400_000).toISOString().slice(0, 10) : Array.from({ length: 21 }).reduce<string>((d) => nextSession(d), full)) : ended ? RULES[m].on : null;
  return { reached, through: used.at(-1)?.[0] ?? null, firings: z.n, rest: z.N - z.n, hitRate: z.n ? z.k / z.n : null, baseRate: z.N ? z.K / z.N : null, effect: gapOf(z), halves: [gapOf(h[0]), gapOf(h[1])], t: null, p: upperAgain(z.k, z.n, z.K, z.N) };
}
export function explosiveAgain(s: Store, today: string): Record<Member, Read> {
  const sums = { h2: new Map<string, Sum>(), h3: new Map<string, Sum>(), h8: new Map<string, Sum>() };
  const add = (m: keyof typeof sums, day: string, fire: boolean, hit: boolean) => { const z = sums[m].get(day) ?? { n: 0, k: 0, N: 0, K: 0 }; z.N++; if (hit) z.K++; if (fire) { z.n++; if (hit) z.k++; } sums[m].set(day, z); };
  const gaps: Array<{ day: string; hi: number[]; lo: number[] }> = [];
  for (const d of [...s.days].sort((a, b) => a.day.localeCompare(b.day))) {
    const g = { day: d.day, hi: [] as number[], lo: [] as number[] };
    for (const r of d.rows) {
      if (typeof r.ex === "boolean") add("h2", d.day, r.catalyst === true && (r.rvol5 ?? 0) > 2, r.ex);
      if ((r.gap ?? 0) >= 0.04 && typeof r.rvol5 === "number" && typeof r.ret935 === "number" && typeof r.cost === "number") (r.rvol5 >= 3 ? g.hi : r.rvol5 < 1.5 ? g.lo : []).push(r.ret935 - r.cost);
    }
    if (d.day <= lastRow.h5 && g.hi.length + g.lo.length) gaps.push(g);
  }
  for (const c of s.calls) if (typeof c.hit === "boolean") add("h3", c.day, c.firing, c.hit);
  for (const [day, coins] of Object.entries(s.coins.days)) for (const [coin, c] of Object.entries(coins)) { const g = s.coins.grades[day]?.[coin]; if (g && typeof c.onset === "boolean") add("h8", day, c.onset, g.hit); }
  // h5: running totals, both groups at once.
  const hi: number[] = [], lo: number[] = [], use: typeof gaps = [];
  let full: string | null = null;
  for (const g of gaps) { if (full) break; use.push(g); hi.push(...g.hi); lo.push(...g.lo); if (Math.min(hi.length, lo.length) >= 60) full = g.day; }
  const size = hi.length + lo.length, avg = (xs: readonly number[]) => { let m = 0; xs.forEach((x, i) => { m += (x - m) / (i + 1); }); return xs.length ? m : null; };
  const early = { hi: [] as number[], lo: [] as number[] }, later = { hi: [] as number[], lo: [] as number[] };
  let run = 0;
  for (const g of use) { run += g.hi.length + g.lo.length; const h = run > Math.floor(size / 2) ? later : early; h.hi.push(...g.hi); h.lo.push(...g.lo); }
  const gap = (x: { hi: number[]; lo: number[] }) => { const [a, b] = [avg(x.hi), avg(x.lo)]; return a == null || b == null ? null : a - b; };
  const se2 = (xs: readonly number[]) => { let a = 0, q = 0; for (const x of xs) { a += x; q += x * x; } return (q - (a * a) / xs.length) / (xs.length * (xs.length - 1)); };
  let t: number | null = null, p: number | null = null;
  if (hi.length > 1 && lo.length > 1) { const [u, v] = [se2(hi), se2(lo)]; if (u + v > 1e-18) { t = gap({ hi, lo })! / Math.sqrt(u + v); p = tailAgain(t, (u + v) ** 2 / (u ** 2 / (hi.length - 1) + v ** 2 / (lo.length - 1))); } }
  const share = (xs: readonly number[]) => (xs.length ? 1 - xs.filter((x) => x <= 0).length / xs.length : null);
  return {
    h2: walk("h2", sums.h2, today >= "2027-12-31"), h3: walk("h3", sums.h3, today >= "2027-12-31"),
    h4: { reached: today >= "2027-12-31" ? "2027-12-31" : null, through: null, firings: 0, rest: 0, hitRate: null, baseRate: null, effect: null, halves: [null, null], t: null, p: null },
    h5: { reached: full ?? (today >= "2027-12-31" ? "2027-12-31" : null), through: use.at(-1)?.day ?? null, firings: hi.length, rest: lo.length, hitRate: share(hi), baseRate: share(lo), effect: gap({ hi, lo }), halves: [gap(early), gap(later)], t, p },
    h8: walk("h8", sums.h8, today >= "2028-06-30"),
  };
}
export function familyAgain(me: Member, reads: Record<Member, Read>, kept: Partial<Record<Member, number>> = {}): Family | null {
  const mine = reads[me];
  if (!mine.reached) return null;
  const many = (m: Member) => (m === "h5" ? Math.min(reads[m].firings, reads[m].rest) : reads[m].firings) >= 30;
  const list = MEMBERS.filter((m) => { const r = reads[m].reached; return !!r && !(r > mine.reached!); }), ps = list.map((m) => (m !== me ? kept[m] : undefined) ?? (many(m) && reads[m].p != null ? reads[m].p! : 1));
  const [b, h] = [bhAdjust(ps), holmAdjust(ps)], members: Family["members"] = {};
  list.forEach((m, k) => { members[m] = { reached: reads[m].reached!, p: ps[k]!, bh: b[k]!, holm: h[k]! }; });
  if (!many(me)) return { members, verdict: "too few to tell" };
  const bar = me === "h2" ? 2 : me === "h3" ? 1.5 : 0, fails = mine.effect == null || mine.effect <= 0 || (bar > 0 && mine.hitRate! < bar * mine.baseRate!) || members[me]!.bh >= 0.05 || mine.halves.some((x) => x == null || x <= 0);
  return { members, verdict: fails ? "does not pass" : "passes" };
}

// ------------------------------------------------------------------ what the entries ask to be printed beside it
const money = (xs: readonly number[]) => {
  let run = 0, worst = 0;
  for (const x of xs) { run = x < 0 ? run + 1 : 0; worst = Math.max(worst, run); }
  return { rows: xs.length, mean: mean(xs), median: median(xs), lossesInARow: worst, worstFall: xs.length ? worstDrawdown(xs) : null };
};
export function explosiveAlso(me: Member, s: Store, r: Read): Record<string, unknown> {
  const upTo = r.through ?? "", days = byDay(s.days).filter((d) => d.day <= (upTo || lastRow[me])), written = days.filter((d) => !d.skipped), rows = written.flatMap((d) => d.rows);
  const sessions = { sessionsWritten: written.length, sessionsSkipped: days.length - written.length };
  if (me === "h2") {
    const read = rows.filter((x) => x.ex != null), cat = read.filter((x) => x.catalyst === true), sizes = written.map((d) => d.rows.length);
    return { ...sessions, watched: { fewest: sizes.length ? Math.min(...sizes) : null, most: sizes.length ? Math.max(...sizes) : null }, sessionsWithoutACalendar: written.filter((d) => d.catalystNote).length, catalystDays: cat.length, catalystDaysRate: cat.length ? cat.filter((x) => x.ex).length / cat.length : null, longFrom0935AfterCosts: money(read.filter((x) => h2Fires(x) && x.ret935 != null && x.cost != null).map((x) => x.ret935! - x.cost!)), note: "the watch list is heavily shorted stocks only" };
  }
  if (me === "h3" || me === "h4") {
    const chains = written.map((d) => Object.values(d.chains ?? {})), read = chains.filter((c) => c.length);
    if (chains.some((c) => c.some((x) => x.dealer != null))) throw new Error("h4: a dealer share is stored now, and this judge has no reading of it");
    return me === "h3"
      ? { ...sessions, sessionsWithChains: read.length, chainsASession: read.length ? mean(read.map((c) => c.length)) : null, noResultYet: s.calls.filter((c) => c.hit == null && c.day <= (upTo || lastRow.h3)).length, return21Sessions: "not kept: the record stores whether a jump came, not the return", note: "indicative quotes, on heavily shorted stocks only" }
      : { ...sessions, chainsWithOpenInterest: chains.reduce((a, c) => a + c.filter((x) => x.hasOi).length, 0), chainsWithout: chains.reduce((a, c) => a + c.filter((x) => !x.hasOi).length, 0), sharesOutstanding: "never joined", note: "never collected: the free chains carry no open interest. That dealers are short every open call is assumed, not observed" };
  }
  if (me === "h5") {
    const of = (g: "high" | "low") => money(rows.filter((x) => h5Group(x) === g).map((x) => x.ret935! - x.cost!));
    return { ...sessions, high: of("high"), low: of("low"), gapUpsWithoutACost: rows.filter((x) => x.gap != null && x.gap >= H5.gap && x.rvol5 != null && x.ret935 != null && x.cost == null).length, note: "from the close of the first five minutes to the day's close, after costs; heavily shorted stocks only" };
  }
  const list = Object.keys(s.coins.days).filter((d) => d <= (upTo || lastRow.h8)).sort(), on: number[] = [], coins: Record<string, { onsets: number; flushDays: number; unread: number }> = {};
  for (const d of list) for (const [coin, c] of Object.entries(s.coins.days[d]!)) {
    const z = (coins[coin] ??= { onsets: 0, flushDays: 0, unread: 0 }), ret = s.coins.grades[d]?.[coin]?.ret;
    if (c.onset) { z.onsets++; if (ret != null) on.push(-ret - CRYPTO_ROUND_TRIP); }
    if (c.flush) z.flushDays++;
    if (c.onset == null) z.unread++;
  }
  const span = list.length ? Math.round((Date.parse(list.at(-1)!) - Date.parse(list[0]!)) / 86_400_000) + 1 : 0;
  return { daysWritten: list.length, daysMissed: span - list.length, coins, sevenDayShortAfterCosts: money(on), note: "funding from Deribit, open interest from Kraken; funding paid while holding is not in the return" };
}
export const ID_OF: Record<Member, string> = FORWARD_IDS;

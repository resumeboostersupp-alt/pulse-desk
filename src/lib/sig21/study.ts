// sig21: twenty published rules on whole groups of funds (register 2026-12-29-sig21-empty-cells-batch). Pure: no I/O.
// A rule gives each fund a weight at a day's close; it is held from the NEXT close, so nothing is bought at the price
// that made the signal. Settings are the published ones, or the site's own, and are fixed in the register entry.
import { factsOf, indicatorRule } from "../signals/asset-signal.ts";
import { nw } from "../learn/learn2.ts";
import { normCdf } from "../multiple-testing.ts";

export const BATCH_ID = "2026-12-29-sig21-empty-cells-batch";
/** K, the coins, came with sig22 (2026-12-30-sig22-coin-cells-batch); the twenty cells of this batch are unchanged. */
export type Group = "F" | "C" | "X" | "B" | "K";
export type RuleId = "SQ" | "REV" | "VM" | "XM" | "LV" | "LEAD" | "BUY" | "DIP" | "FLOW";
export const CELLS: ReadonlyArray<readonly [RuleId, Group]> = [
  ["BUY", "F"], ["BUY", "C"], ["BUY", "X"], ["BUY", "B"], ["SQ", "F"], ["SQ", "C"], ["SQ", "X"], ["SQ", "B"], ["REV", "F"], ["REV", "C"], ["REV", "X"],
  ["VM", "C"], ["VM", "X"], ["VM", "B"], ["XM", "C"], ["XM", "X"], ["LV", "F"], ["LEAD", "B"], ["DIP", "X"], ["FLOW", "F"],
];
export const SET = {
  /** Round-trip cost by group, as a share of the amount traded; half is charged on each side. */
  roundTrip: { F: 0.001, C: 0.002, X: 0.001, B: 0.0005, K: 0.01 } as Record<Group, number>,
  /** Yearly cost of borrowing a fund sold short. */
  borrow: 0.005,
  /** Fewest funds that must be ready before a cell starts. */
  minFunds: { F: 10, C: 5, X: 4, B: 3, K: 8 } as Record<Group, number>,
  /** Sessions of a timing rule's own past weights needed before its average weight is used as the control. */
  settle: 252, end: "2026-12-01", minCloses: 1000, maxMove: 0.6, maxMoveCoins: 10, minMonths: 60, minEntriesPerHalf: 40, nwLag: 2, draws: 1000, seed: 20261229, controlShare: 0.95,
  bb: { n: 20, k: 2, look: 125, within: 5 }, rsi2: { n: 2, below: 10, up: 200, out: 5 }, flow: { look: 50, top: 5, hold: 20 }, buy: { hold: 20, bars: 800 },
  vm: { minMonths: 24, cap: 1.5 }, mom: 252, rev: 21, vol: 756,
} as const;
/** The rules traded on events, against the ones that pick from the group once a month. */
export const PICKS: readonly RuleId[] = ["REV", "XM", "LV"];
export const EVENTS: readonly RuleId[] = ["SQ", "DIP", "BUY", "FLOW"];

export type Panel = { group: Group; days: string[]; ids: string[]; c: number[][]; v: Array<number[] | null>; spy: number[]; cash: number[]; dropped: number };
export type Fund = { d: readonly string[]; c: readonly number[]; v?: ReadonlyArray<number | null> | null };

/** Funds on one calendar (the benchmark's own days, from the first day a cash return is known to the end date). A missing close repeats the last one; before a fund's first close it is NaN. */
export function panelOf(group: Group, funds: Record<string, Fund>, spy: Fund, cash: Fund | null): Panel {
  const days = spy.d.filter((d) => d <= SET.end && (!cash || d >= cash.d[0]));
  const lay = (f: Fund, xs: ReadonlyArray<number | null | undefined>, carry: boolean): number[] => {
    const at = new Map(f.d.map((d, i) => [d, xs[i]]));
    let last = NaN;
    return days.map((d) => { const x = at.get(d); if (x != null && x > 0) { last = x; return x; } return carry ? last : NaN; });
  };
  const ids = Object.keys(funds).sort();
  let dropped = 0;
  const c = ids.map((id) => {
    const x = lay(funds[id], funds[id].c, true);
    // A one-day move beyond maxMove is taken as a bad print or an unmarked split: the fund's return that day is nothing.
    let k = 1;
    const most = group === "K" ? SET.maxMoveCoins : SET.maxMove;
    const out = x.slice();
    for (let i = 1; i < x.length; i++) { if (Number.isFinite(x[i - 1]) && Math.abs(x[i] / x[i - 1] - 1) > most) { k *= x[i - 1] / x[i]; dropped++; } out[i] = x[i] * k; }
    return out;
  });
  const s = lay(spy, spy.c, true);
  const cashC = cash ? lay(cash, cash.c, true) : days.map(() => NaN);
  const cashR = cashC.map((x, i) => (i && Number.isFinite(cashC[i - 1]) ? x / cashC[i - 1] - 1 : 0));
  return { group, days, ids, c, v: ids.map((id) => (funds[id].v ? lay(funds[id], funds[id].v!, false) : null)), spy: s, cash: cashR, dropped };
}

const avg = (c: readonly number[], t: number, n: number): number => { if (t - n + 1 < 0) return NaN; let s = 0; for (let i = t - n + 1; i <= t; i++) s += c[i]; return s / n; };
const sdOf = (xs: readonly number[]): number => { const m = xs.reduce((a, b) => a + b, 0) / xs.length; return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length); };
const retsOf = (c: readonly number[], from: number, to: number): number[] => { const o: number[] = []; for (let i = from + 1; i <= to; i++) o.push(c[i] / c[i - 1] - 1); return o; };

/** 1 while the squeeze rule is in: bands at their tightest of 125 days within the last 5, then a close above the upper band; out on a close below the 20-day average. NaN before it can be read. */
export function squeezeState(c: readonly number[]): number[] {
  const { n, k, look, within } = SET.bb, up: number[] = [], mid: number[] = [], bw: number[] = [];
  for (let t = 0; t < c.length; t++) { const m = avg(c, t, n), s = Number.isFinite(m) ? sdOf(c.slice(t - n + 1, t + 1)) : NaN; mid.push(m); up.push(m + k * s); bw.push((2 * k * s) / m); }
  let on = 0, tight = -Infinity;
  return c.map((x, t) => {
    if (t < n + look - 1 || !Number.isFinite(bw[t - look + 1])) return NaN;
    let lo = Infinity;
    for (let i = t - look + 1; i <= t; i++) lo = Math.min(lo, bw[i]);
    if (bw[t] <= lo) tight = t;
    if (on && x < mid[t]) on = 0;
    else if (!on && x > up[t] && c[t - 1] <= up[t - 1] && t - tight <= within) on = 1;
    return on;
  });
}
/** Wilder's RSI over n closes. */
export function rsiOf(c: readonly number[], n: number): number[] {
  const out = c.map(() => NaN);
  let s = 0;
  while (s < c.length && !Number.isFinite(c[s])) s++;
  let u = 0, d = 0;
  for (let t = s + 1; t < c.length; t++) {
    const x = c[t] - c[t - 1], k = t - s;
    if (k <= n) { u += Math.max(x, 0) / n; d += Math.max(-x, 0) / n; } else { u = (u * (n - 1) + Math.max(x, 0)) / n; d = (d * (n - 1) + Math.max(-x, 0)) / n; }
    if (k >= n) out[t] = u + d === 0 ? 50 : (100 * u) / (u + d);
  }
  return out;
}
export function dipState(c: readonly number[]): number[] {
  const { n, below, up, out } = SET.rsi2, r = rsiOf(c, n);
  let on = 0;
  return c.map((x, t) => { const long = avg(c, t, up); if (!Number.isFinite(long)) return NaN; if (on && x > avg(c, t, out)) on = 0; else if (!on && x > long && r[t] < below) on = 1; return on; });
}
/** 1 for `hold` sessions from each signal, counted again from the newest one. */
export const holdFor = (sig: readonly (boolean | null)[], hold: number): number[] => { let left = 0; return sig.map((s) => { if (s == null) { left = 0; return NaN; } if (s) left = hold; else if (left) left--; return left ? 1 : 0; }); };
export function flowState(v: readonly number[]): number[] {
  const { look, top, hold } = SET.flow;
  return holdFor(v.map((x, t) => { if (t < look - 1) return null; const w = v.slice(t - look + 1, t + 1); if (!w.every((y) => y > 0)) return null; return w.filter((y) => y > x).length < top; }), hold);
}
/** The site's Signal rule (asset-signal.ts, unchanged) read at every close from the last 800 closes. */
export function buyState(days: readonly string[], c: readonly number[], spy: readonly number[]): number[] {
  const { hold, bars } = SET.buy;
  const mk = (xs: readonly number[], t: number) => { const o: { day: string; close: number }[] = []; for (let i = Math.max(0, t - bars + 1); i <= t; i++) if (Number.isFinite(xs[i])) o.push({ day: days[i], close: xs[i] }); return o as unknown as Parameters<typeof factsOf>[0]; };
  return holdFor(c.map((_, t) => {
    const own = mk(c, t);
    if (own.length < 210 || !Number.isFinite(spy[Math.max(0, t - 63)])) return null;
    const f = factsOf(own, "equity", mk(spy, t)), r = f ? indicatorRule(f, own.length) : null;
    return r ? r.reading === "buy" : false;
  }), hold);
}

/** Index of each calendar month's last session in the panel, the unfinished last month left out. */
export function monthEndsOf(days: readonly string[]): number[] { const o: number[] = []; for (let i = 0; i + 1 < days.length; i++) if (days[i].slice(0, 7) !== days[i + 1].slice(0, 7)) o.push(i); return o; }

export type Weights = { w: number[][]; hedge: number[]; start: number; picks: Array<{ t: number; pool: number[]; k: number }> };
/** Weights decided at each close. w[i][t] is NaN while fund i cannot be read. hedge[t]: how much of the equal-weighted group is set against a monthly pick. */
export function weightsOf(rule: RuleId, p: Panel): Weights {
  const T = p.days.length, N = p.ids.length, w = p.ids.map(() => new Array<number>(T).fill(NaN)), hedge = new Array<number>(T).fill(0), picks: Weights["picks"] = [];
  const ends = monthEndsOf(p.days);
  if (EVENTS.includes(rule)) {
    p.ids.forEach((_, i) => { w[i] = rule === "SQ" ? squeezeState(p.c[i]) : rule === "DIP" ? dipState(p.c[i]) : rule === "BUY" ? buyState(p.days, p.c[i], p.spy) : p.v[i] ? flowState(p.v[i]!) : w[i]; });
  } else {
    const past: number[][] = p.ids.map(() => []);
    ends.forEach((t, e) => {
      const until = ends[e + 1] ?? T, set = (i: number, x: number) => { for (let u = t; u < until; u++) w[i][u] = x; };
      const back = rule === "REV" ? SET.rev : rule === "LV" ? SET.vol : SET.mom;
      if (rule === "VM") {
        p.ids.forEach((_, i) => {
          const from = e ? ends[e - 1] : -1;
          if (from < 0 || !Number.isFinite(p.c[i][from])) return;
          const v = sdOf(retsOf(p.c[i], from, t)) ** 2;
          past[i].push(v);
          if (past[i].length >= SET.vm.minMonths && v > 0) set(i, Math.min(SET.vm.cap, past[i].reduce((a, b) => a + b, 0) / past[i].length / v));
        });
        return;
      }
      const ready = p.ids.map((_, i) => i).filter((i) => t - back >= 0 && Number.isFinite(p.c[i][t - back]));
      if (rule === "LEAD") {
        const cash = p.cash.slice(t - back + 1, t + 1).reduce((a, r) => a * (1 + r), 1) - 1;
        const s = p.spy[t] / p.spy[t - back] - 1 - cash;
        for (const i of ready) { const b = p.c[i][t] / p.c[i][t - back] - 1 - cash; set(i, b > 0 && s < 0 ? 1 : b < 0 && s > 0 ? -1 : 0); }
        return;
      }
      if (ready.length < SET.minFunds[p.group]) return;
      const score = new Map(ready.map((i) => [i, rule === "LV" ? -sdOf(retsOf(p.c[i], t - back, t)) : (rule === "REV" ? -1 : 1) * (p.c[i][t] / p.c[i][t - back] - 1)]));
      const k = Math.round(ready.length / 3), top = [...ready].sort((a, b) => score.get(b)! - score.get(a)! || a - b).slice(0, k);
      let b = 1;
      if (rule === "LV") {
        const g = new Array<number>(back).fill(0), l = new Array<number>(back).fill(0);
        for (const i of ready) retsOf(p.c[i], t - back, t).forEach((x, j) => { g[j] += x / ready.length; if (top.includes(i)) l[j] += x / k; });
        const mg = g.reduce((a, x) => a + x, 0) / back, ml = l.reduce((a, x) => a + x, 0) / back;
        b = g.reduce((a, x, j) => a + (x - mg) * (l[j] - ml), 0) / g.reduce((a, x) => a + (x - mg) ** 2, 0);
      }
      for (const i of ready) set(i, top.includes(i) ? 1 / k : 0);
      for (let u = t; u < until; u++) hedge[u] = b;
      picks.push({ t, pool: ready, k });
    });
  }
  let start = -1;
  for (let t = 0; t < T; t++) {
    const live = w.filter((x) => Number.isFinite(x[t])).length;
    if (start < 0 && live >= SET.minFunds[p.group]) start = t;
    // An event rule or a monthly timing rule holds an equal share of every fund that can be read.
    if (!PICKS.includes(rule) && live) for (let i = 0; i < N; i++) w[i][t] /= live;
  }
  return { w, hedge, start, picks };
}

export function rng(seed: number): () => number { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export type Part = { months: number; monthly: number | null; t: number | null };
export type CellResult = {
  cell: string; funds: number; from: string | null; to: string | null; entries: number; entriesByHalf: [number, number]; inMarket: number | null;
  /** Return a month above the control, after costs; the same with no cost; and the cost a month. */
  whole: Part; early: Part; late: Part; beforeCosts: number | null; cost: number | null;
  /** Share of the random controls the rule beat. */
  beat: number | null; p: number | null; enough: boolean;
};
const r6 = (x: number): number | null => (Number.isFinite(x) ? Math.round(x * 1e6) / 1e6 : null);

/** Score one cell. For day t the weight decided at close t is held from close t+1 to close t+2. */
export function scoreCell(rule: RuleId, p: Panel, seed: number, draws: number = SET.draws): CellResult {
  const { w, hedge, start, picks } = weightsOf(rule, p); const T = p.days.length, N = p.ids.length, name = `${rule} ${p.group}`;
  const none: Part = { months: 0, monthly: null, t: null };
  const empty: CellResult = { cell: name, funds: N, from: null, to: null, entries: 0, entriesByHalf: [0, 0], inMarket: null, whole: none, early: none, late: none, beforeCosts: null, cost: null, beat: null, p: null, enough: false };
  if (start < 0 || T - 2 - start < 60 + SET.settle) return empty;
  const pick = PICKS.includes(rule), last = T - 3, go = pick ? start : start + SET.settle, n = last - go + 1, half = SET.roundTrip[p.group] / 2;
  const x = p.c.map((c) => c.map((_, t) => (t + 2 < T && Number.isFinite(c[t + 1]) ? c[t + 2] / c[t + 1] - 1 - p.cash[t + 2] : NaN)));
  const W = w.map((a) => a.map((z) => (Number.isFinite(z) ? z : 0)));
  const ready = w.map((a, i) => a.map((z, t) => t >= start && Number.isFinite(z) && Number.isFinite(x[i][t])));
  // A timing rule is set against holding the same fund all the time at the rule's average weight SO FAR: no later day
  // is used, so on prices with no pattern the difference is nothing on average. The first `settle` sessions only build that average.
  const base = W.map(() => new Array<number>(T).fill(0)), live = ready.map((a) => a.slice());
  if (!pick) for (let i = 0; i < N; i++) { let s = 0, k = 0; for (let t = 0; t < T; t++) { live[i][t] = ready[i][t] && k >= SET.settle; if (k) base[i][t] = s / k; if (ready[i][t]) { s += W[i][t]; k++; } } }
  const month = (t: number) => p.days[t + 2].slice(0, 7), months = [...new Set(Array.from({ length: n }, (_, k) => month(go + k)))];
  const cutMonth = months[Math.floor(months.length / 2)];
  let cut = go;
  while (month(cut) < cutMonth) cut++;
  const cost = new Array<number>(T).fill(0);
  let entries = 0, first = 0;
  for (let t = go; t <= last; t++) for (let i = 0; i < N; i++) {
    const was = t > start ? W[i][t - 1] : 0, now = W[i][t];
    // A share that only moves because another fund joined the group is not a trade; monthly timing weights are.
    const trade = pick || rule === "VM" || rule === "LEAD" ? Math.abs(now - was) : (now > 0) !== (was > 0) ? Math.max(now, was) : 0;
    cost[t] += half * trade + (now < 0 ? (-now * SET.borrow) / 252 : 0);
    if ((now !== 0 && was === 0) || (rule === "VM" && Math.abs(now - was) > 1e-9)) { entries++; if (t < cut) first++; }
  }
  const group = (t: number): number => { let s = 0, k = 0; for (let i = 0; i < N; i++) if (live[i][t]) { s += x[i][t]; k++; } return k ? s / k : 0; };
  /** The rule less what it is set against: for a monthly pick the whole group, otherwise its own average weight so far. */
  const gross = (from: number, to: number): number[] => {
    const out: number[] = [];
    for (let t = from; t <= to; t++) { let s = 0; for (let i = 0; i < N; i++) if (live[i][t]) s += (W[i][t] - base[i][t]) * x[i][t]; out.push(pick ? s - hedge[t] * group(t) : s); }
    return out;
  };
  const byMonth = (g: number[], from: number, net: boolean): number[] => { const m = new Map<string, number>(); g.forEach((v, k) => m.set(month(from + k), (m.get(month(from + k)) ?? 0) + v - (net ? cost[from + k] : 0))); return [...m.values()]; };
  const part = (from: number, to: number): Part => { const ms = byMonth(gross(from, to), from, true), r = nw(ms, SET.nwLag); return { months: ms.length, monthly: r6(r.mean), t: Number.isFinite(r.t) ? Math.round(r.t * 1e3) / 1e3 : null }; };
  const g = gross(go, last), sum = g.reduce((a, b) => a + b, 0), rand = rng(seed);
  let beaten = 0;
  for (let d = 0; d < draws; d++) {
    let s = 0;
    if (pick) {
      let q = -1, chosen: number[] = [];
      for (let t = start; t <= last; t++) {
        while (q + 1 < picks.length && picks[q + 1].t <= t) { q++; const pool = [...picks[q].pool]; for (let j = 0; j < picks[q].k; j++) { const r = j + Math.floor(rand() * (pool.length - j)); [pool[j], pool[r]] = [pool[r], pool[j]]; } chosen = pool.slice(0, picks[q].k); }
        let a = 0;
        for (const i of chosen) if (live[i][t]) a += x[i][t] / chosen.length;
        s += a - hedge[t] * group(t);
      }
    } else {
      // The rule's own path of weights, moved by one random number of days, each fund within the days it can be read.
      const u = rand();
      for (let i = 0; i < N; i++) {
        const on: number[] = [];
        for (let t = start; t <= last; t++) if (ready[i][t]) on.push(t);
        if (on.length < 43 + SET.settle) continue;
        const by = 21 + Math.floor(u * (on.length - 42));
        let m = 0;
        on.forEach((t, j) => { const a = W[i][on[(j + by) % on.length]]; if (j >= SET.settle) s += (a - m / j) * x[i][t]; m += a; });
      }
    }
    if (sum > s) beaten++;
  }
  const whole = part(go, last), before = nw(byMonth(g, go, false), SET.nwLag).mean, eBy: [number, number] = [first, entries - first];
  let inM = 0;
  for (let t = go; t <= last; t++) for (let i = 0; i < N; i++) inM += Math.abs(W[i][t]);
  return {
    cell: name, funds: w.filter((a) => a.some(Number.isFinite)).length, from: p.days[go], to: p.days[last + 2], entries, entriesByHalf: eBy, inMarket: r6(inM / n), whole, early: part(go, cut - 1), late: part(cut, last),
    beforeCosts: r6(before), cost: whole.monthly == null ? null : r6(before - whole.monthly), beat: beaten / draws, p: whole.t == null ? null : 1 - normCdf(whole.t),
    enough: whole.months >= SET.minMonths && (!EVENTS.includes(rule) || Math.min(...eBy) >= SET.minEntriesPerHalf),
  };
}

export type CellVerdict = "passed" | "did not pass" | "too few to tell";
/** The registered bar. adjusted is the p after the correction over the batch and the whole register. */
export function judge(r: CellResult, adjusted: number): { verdict: CellVerdict; why: string } {
  if (!r.enough || r.whole.monthly == null || r.whole.t == null) return { verdict: "too few to tell", why: `${r.whole.months} months, ${r.entriesByHalf.join(" and ")} entries in the halves` };
  const no: string[] = [];
  if (!(r.whole.monthly > 0)) no.push("behind its control after costs");
  else if (!(r.whole.t >= 2)) no.push("not 2 standard errors above its control");
  if (!((r.early.monthly ?? 0) > 0 && (r.late.monthly ?? 0) > 0)) no.push("not ahead in both halves");
  if (!((r.beat ?? 0) >= SET.controlShare)) no.push("does not beat 95 in 100 random controls");
  if (!(adjusted <= 0.05)) no.push("does not survive the correction over the whole register");
  return no.length ? { verdict: "did not pass", why: no.join("; ") } : { verdict: "passed", why: "cleared every bar" };
}

/** Register entries that tried several cells at once: each counts that many times in the whole-register correction (the entries in the edge ledger bring their own cells). */
export const MANY: Record<string, number> = {
  "2026-12-20-learn3-event-family": 6, "2026-12-21-learn8-edge-scan": 6, "2026-12-22-ratings5-edge-family": 6, "2026-12-22-ratings6-dividend-family": 3,
  "2026-12-22-outside1-ladder-history": 6, "2026-12-22-outside2-class-history": 6, "2026-12-22-outside3-edge-check": 6,
  "2026-12-20-bets7-history-v2-backtest": 5, "2026-12-20-bets7-time-decay-backtest": 60, "2026-12-27-buys1-signal-buy-why": 47,
  "2026-12-27-buys2-revenue-acceleration-buy": 3, "2026-12-27-buys3-long-hold-liquid": 4, "2026-12-27-buys4-laggard-veto-history": 2,
  "2026-12-28-buys5-filing-day-shift": 6, "2026-12-28-algo15-which-contracts-mispriced-history": 12,
  // Added by sig22, after sig21 was scored (its own count, 919, stands as printed).
  "2026-12-29-sig21-empty-cells-batch": 20, "2026-12-30-sig22-pages-buy-coins-history": 4, "2026-12-30-sig22-pages-buy-commodities-history": 4, "2026-12-30-sig22-pages-buy-currencies-history": 4,
  // Added by rise4: rise3's own 56 cells and its own 196.
  "2026-12-30-rise3-after-results": 56, "2026-12-30-rise4-after-company-news": 196,
  // Added by sig25, after it was scored.
  "2026-12-30-sig25-faulty-ones-again": 10,
  // Added by rise5: two ways, seven groups, three horizons, both questions; and four cells of the crash study.
  "2026-12-30-rise5-sector-waves": 84, "2026-12-30-rise5-crash-rebounds": 4,
  // earn3: both once more on the right clock, one family.
  "2026-12-30-earn3-company-news-right-clock": 252,
  "2026-12-30-earn3-sector-waves-right-clock": 84,
  // rise7: one group, three holds, both questions.
  "2026-12-30-rise7-after-rises-with-no-cause": 6,
  // Added by strat2, after it was scored.
  "2026-12-30-strat2-bond-batch": 4,
  // cause6: one group (all first postings of trial results), three holds, both questions.
  "2026-12-30-cause6-drug-and-device-news": 6,
  // Added by cause9, after it was scored: 26 states and pairs, rises, falls and the one against the other.
  "2026-12-30-cause9-state-when-news-lands": 78,
  // Added by cause5, after it was scored: 15 features and pairs by three readings, and the one rule.
  "2026-12-30-cause5-what-the-results-said": 75,
  // Added by card3, after earn7 was scored: the main question, and eight groups, three holds, both questions.
  "2026-12-31-earn7-do-turns-pay": 49,
  // Added by cause11, when it was scored: twelve times and sizes after the open and eight after a paper, both questions.
  "2026-12-30-cause2-what-was-left": 40,
};

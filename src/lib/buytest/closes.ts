// strat1: THE BENCH FOR COINS, CURRENCIES AND COMMODITIES, where the site holds one close a day. The rules, step by step:
// research/strat1/closes-rules.md. A second program written from that page alone (research/strat1/second/closes.py) must
// agree with this one on the stored charts (register 2026-12-30-strat1-closes-bench-check). It takes the place of
// priceCloses in bench-other.ts, which counted rows and not days across a hole in a chart, took faulty prints for prices,
// left a call open for ever when its contract stopped, and had no opponents. Pure.
import { statOf, type Against, type Stat } from "./bench.ts";

export const CLOSES = {
  coin: { wait: 60 * 60_000, bad: 1, up: 5 }, currency: { wait: 1, bad: 0.05, up: 1.25 }, commodity: { wait: 1, bad: 0.25, up: 1.5 },
  patience: 5, pad: 2, still: 5, least: 3, usualDays: 30, cost: { coin: 0.01, "small coin": 0.02, currency: 0.0005, commodity: 0.001 },
} as const;
export type ClosesKind = "coin" | "currency" | "commodity";
export type Doubt = readonly [t: number, kind: string];
export type ClosesName = {
  cost: number; ended: boolean; rows: ReadonlyArray<readonly [number, number]>; doubts: readonly Doubt[];
  windows?: ReadonlyArray<readonly [number, number]> | null; front?: ReadonlyArray<readonly [number, string]> | null;
  contracts?: Readonly<Record<string, ReadonlyArray<readonly [number, number]>>> | null;
};
export type ClosesWorld = { kind: ClosesKind; days: readonly number[]; asOf: number; cash: ReadonlyArray<number | null> | null; names: Readonly<Record<string, ClosesName>> };
export type ClosesCall = { id: string; name: string; seenAt: number; hold: number; writtenAt?: number | null };
export type ClosesState = "bought" | "could not be bought" | "refused" | "open";
export type ClosesExit = "time" | "sold late" | "ended";
export type ClosesPriced = {
  id: string; state: ClosesState; why: string | null; a: number | null; e: number | null; last: number | null; exit: ClosesExit | null; p: number | null; q: number | null;
  changes: number | null; before: number | null; after: number | null; cash: number | null; own: number | null; group: number | null;
};

const FOUND = ["a print that did not hold", "a rise too large for a day", "the price stands still"] as const;
/** What the bench finds wrong with a line of closes by itself, in the order a tie is settled. */
export function doubtsFound(kind: ClosesKind, rows: ReadonlyArray<readonly [number, number]>): Doubt[] {
  const { bad, up } = CLOSES[kind], out: Array<[number, number]> = [];
  let p = 0;
  rows.forEach(([t, c], i) => {
    const n = rows[i + 1]?.[1];
    if (p && n && Math.max(c / p, p / c) - 1 > bad && Math.abs(Math.log(n / p)) < Math.abs(Math.log(c / p)) / 4) out.push([t, 0]);
    else { if (p && c / p > up) out.push([t, 1]); p = c; }
    if (i >= CLOSES.still - 1 && rows.slice(i - CLOSES.still + 1, i).every((r) => r[1] === c)) out.push([t, 2]);
  });
  return out.sort((x, y) => x[0] - y[0] || x[1] - y[1]).map(([t, k]) => [t, FOUND[k]] as const);
}

type Laid = { n: ClosesName; at: Map<number, number>; days: number[]; closes: number[]; doubts: Doubt[]; front: Map<number, string> | null; own: Map<string, Map<number, number>>; windows: ReadonlyArray<readonly [number, number]> | null };
/** First place in sorted x whose value is at least v. */
function from(x: readonly number[], v: number): number { let lo = 0, hi = x.length; while (lo < hi) { const m = (lo + hi) >> 1; if (x[m] < v) lo = m + 1; else hi = m; } return lo; }
function lay(w: ClosesWorld, n: ClosesName): Laid {
  const rows = n.rows.filter((r) => r[0] <= w.asOf), found = doubtsFound(w.kind, rows), front = w.kind === "commodity" && n.front && n.contracts ? new Map(n.front.filter((r) => r[0] <= w.asOf)) : null;
  // a sort keeps equal days in this order: the caller's doubts first
  const doubts = [...n.doubts, ...found].sort((x, y) => x[0] - y[0]);
  return { n, at: new Map(rows), days: rows.map((r) => r[0]), closes: rows.map((r) => r[1]), doubts, front, own: new Map(front ? Object.entries(n.contracts ?? {}).map(([k, v]) => [k, new Map(v.filter((r) => r[0] <= w.asOf))]) : []), windows: w.kind === "commodity" ? (n.windows ?? null) : [] };
}
const doubtIn = (l: Laid, lo: number, hi: number): string | null => { const d = l.doubts.find((z) => z[0] >= lo && z[0] <= hi); return d ? d[1] : null; };
/** Two neighbouring rows from day lo to day hi more than five days apart. */
function hole(l: Laid, lo: number, hi: number): boolean { for (let i = from(l.days, lo) + 1; i < l.days.length && l.days[i] <= hi; i++) if (l.days[i] - l.days[i - 1] > CLOSES.patience) return true; return false; }

type Pieces = { why: string } | { why: null; p: number; q: number; before: number; changes: number };
/** Step 9: from day e to day z, inside one contract at a time. */
function pieces(l: Laid, e: number, z: number): Pieces {
  if (!l.front) {
    if (!l.windows) return { why: "no contract" };
    if (l.windows.some(([a, b]) => Math.max(a, e + 1) <= Math.min(b, z))) return { why: "may hold a change of contract" };
    const p = l.at.get(e) as number, q = l.at.get(z) as number;
    return { why: null, p, q, before: q / p, changes: 0 };
  }
  const i = from(l.days, e), S: number[] = [];
  for (let k = i; k < l.days.length && l.days[k] <= z; k++) S.push(l.days[k]);
  if (S.some((t) => !l.front?.get(t))) return { why: "no contract" };
  const close = (k: string, t: number) => l.own.get(k)?.get(t);
  let held = l.front.get(e) as string, p = close(held, e), g = 1, changes = 0;
  if (!p) return { why: "no price for the front contract" };
  const first = p;
  for (const t of S.slice(1, -1)) {
    const front = l.front.get(t) as string;
    if (front === held) continue;
    const old = close(held, t), fresh = close(front, t);
    if (old && fresh) { g *= old / p; p = fresh; held = front; changes++; }
  }
  const q = close(held, z);
  return q ? { why: null, p: first, q, before: (g * q) / p, changes } : { why: "no price for the contract held" };
}

export type ClosesWhole = {
  counts: Record<ClosesState, number>; refused: Record<string, number>; open: Record<string, number>; exits: Record<ClosesExit, number>; changes: number; greatFalls: number;
  cash: Against; own: Against; group: Against; cashIfNothing: Stat | null;
};
export function runCloses(w: ClosesWorld, calls: readonly ClosesCall[]): { calls: ClosesPriced[]; whole: ClosesWhole } {
  const K = CLOSES[w.kind], laid = new Map(Object.entries(w.names).map(([s, n]) => [s, lay(w, n)])), T = w.days.length;
  const aOf = (ms: number) => from(w.days, ms + 1) - 1, as = calls.map((c) => aOf(c.seenAt)).filter((a) => a >= 0);
  let A0 = Infinity, A1 = -Infinity; for (const a of as) { A0 = Math.min(A0, a); A1 = Math.max(A1, a); }
  const usual = new Map<string, number | null>();
  const ownMove = (name: string, l: Laid, hold: number): number | null => {
    const key = `${hold} ${name}`;
    let v = usual.get(key);
    if (v === undefined) {
      let sum = 0, days = 0;
      for (const s of l.days) {
        const z = s + hold;
        if (s < A0 || s > A1 || z > w.asOf || !l.at.has(z) || doubtIn(l, s - CLOSES.pad, z + CLOSES.pad) || hole(l, s, z)) continue;
        const x = pieces(l, s, z);
        if (x.why === null) { sum += x.before - 1; days++; }
      }
      usual.set(key, (v = days < CLOSES.usualDays ? null : sum / days));
    }
    return v;
  };
  let changes = 0, greatFalls = 0;
  const priced = calls.map((c): ClosesPriced => {
    const r: ClosesPriced = { id: c.id, state: "refused", why: null, a: null, e: null, last: null, exit: null, p: null, q: null, changes: null, before: null, after: null, cash: null, own: null, group: null };
    const end = (state: ClosesState, why: string): ClosesPriced => ({ ...r, state, why });
    // 1 and 2
    const a = aOf(c.seenAt), l = laid.get(c.name);
    if (a < 0) return end("refused", "before the calendar starts");
    r.a = a;
    if (!l) return end("refused", "no such name");
    if (c.writtenAt != null && c.writtenAt > c.seenAt) return end("refused", "written after it says it was seen");
    const known = from(l.days, a + 1) - 1;
    if (known < 0) return end("refused", "no price before it");
    if (l.days[known] < a - CLOSES.patience) return end("refused", "not trading when it was seen");
    // 3, 4 and 5
    const f = from(w.days, c.seenAt + K.wait);
    if (f >= T || f > w.asOf) return end("open", "not started");
    const i = from(l.days, f), e = l.days[i];
    if (e === undefined || e > f + CLOSES.patience) return f + CLOSES.patience > w.asOf && !l.n.ended ? end("open", "not started") : { ...r, state: "could not be bought", before: 0, after: 0 };
    const x = e + c.hold;
    if (x > w.asOf || x >= T) return end("open", "not over");
    // 6
    const j = from(l.days, x);
    let last = x, sold = x, exit: ClosesExit = "time";
    if (l.days[j] !== x) {
      if (j < l.days.length) { if (l.days[j] > x + CLOSES.patience) return end("refused", "hole in the prices"); last = sold = l.days[j]; exit = "sold late"; }
      else {
        const g = l.days[j - 1];
        if (!l.n.ended && (w.asOf < g + CLOSES.patience || w.asOf < x + CLOSES.patience)) return end("open", "no price yet");
        sold = g; exit = "ended";
      }
    }
    // 7, 8 and 9
    if (hole(l, e, sold)) return end("refused", "hole in the prices");
    const bad = doubtIn(l, a - CLOSES.pad, last + CLOSES.pad);
    if (bad) return end("refused", `doubt: ${bad}`);
    const got = pieces(l, e, sold);
    if (got.why !== null) return end("refused", got.why);
    // 10
    const once = (1 - l.n.cost / 2) / (1 + l.n.cost / 2);
    changes += got.changes;
    for (let k = i + 1; k < l.days.length && l.days[k] <= sold; k++) if (l.closes[k] / l.closes[k - 1] <= 0.2) { greatFalls++; break; }
    // 11
    const c0 = w.cash?.[e], c1 = w.cash?.[last], group: number[] = [];
    for (const [s, m] of laid) {
      if (s === c.name || !m.at.has(e)) continue;
      let to = last;
      if (!m.at.has(last)) { const g = m.days[m.days.length - 1]; if (!m.n.ended || g >= last || g <= e) continue; to = g; }
      if (doubtIn(m, a - CLOSES.pad, last + CLOSES.pad) || hole(m, e, to)) continue;
      const z = pieces(m, e, to);
      if (z.why === null) group.push(z.before - 1);
    }
    return {
      ...r, state: "bought", e, last, exit, p: got.p, q: got.q, changes: got.changes, before: got.before - 1, after: got.before * once ** (got.changes + 1) - 1,
      cash: w.cash === null ? 0 : c0 && c1 ? c1 / c0 - 1 : null, own: ownMove(c.name, l, c.hold), group: group.length < CLOSES.least ? null : group.reduce((p, q) => p + q, 0) / group.length,
    };
  });
  // the whole
  const counts: Record<ClosesState, number> = { bought: 0, "could not be bought": 0, refused: 0, open: 0 }, refused: Record<string, number> = {}, open: Record<string, number> = {}, exits: Record<ClosesExit, number> = { time: 0, "sold late": 0, ended: 0 };
  for (const r of priced) { counts[r.state]++; if (r.why) { const o = r.state === "open" ? open : refused; o[r.why] = (o[r.why] ?? 0) + 1; } if (r.exit) exits[r.exit]++; }
  const lead = (of: (r: ClosesPriced) => number | null, over: "cash" | "own" | "group"): Stat | null => {
    const rows: Array<{ a: number; x: number }> = [];
    let H = 0;
    priced.forEach((r, i) => {
      if (r.state !== "bought" && r.state !== "could not be bought") return;
      const y = r.state === "bought" ? r[over] : 0;
      if (y === null) return;
      rows.push({ a: r.a as number, x: (of(r) as number) - y }); H = Math.max(H, calls[i].hold);
    });
    return statOf(rows, H);
  };
  const against = (over: "cash" | "own" | "group"): Against => ({ before: lead((r) => r.before, over), after: lead((r) => r.after, over) });
  return { calls: priced, whole: { counts, refused, open, exits, changes, greatFalls, cash: against("cash"), own: against("own"), group: against("group"), cashIfNothing: lead((r) => (r.exit === "ended" ? -1 : r.after), "cash") } };
}

// ---- a strategy sees only what was public
export type ClosesView = { t: number; seenAt: number; names: readonly string[]; /** The closes of the newest `n` days to today, NaN where there is none. A copy. */ past: (name: string, n: number) => Float64Array };
export type ClosesStrategy = (v: ClosesView) => Array<{ name: string; hold: number }>;
/** Runs a strategy on each given day; the bench stamps the time, `delay` after that day's close was known. */
export function closesCallsOf(w: ClosesWorld, strategy: ClosesStrategy, days: readonly number[], delay = 0): ClosesCall[] {
  const at = new Map(Object.entries(w.names).map(([s, n]) => [s, new Map(n.rows)])), firsts = Object.entries(w.names).map(([s, n]) => [s, n.rows[0]?.[0] ?? Infinity] as const);
  return days.flatMap((t) => strategy({
    t, seenAt: w.days[t] + delay, names: firsts.filter((x) => x[1] <= t).map((x) => x[0]),
    past: (name, n) => Float64Array.from({ length: n }, (_, i) => at.get(name)?.get(t - n + 1 + i) ?? Number.NaN),
  }).map((q, i) => ({ id: `${t} ${q.name} ${i}`, name: q.name, hold: q.hold, seenAt: w.days[t] + delay, writtenAt: w.days[t] + delay })));
}

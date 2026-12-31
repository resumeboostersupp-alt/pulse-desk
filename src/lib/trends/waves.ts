// earn9: when a trend in company reports has become clearly more common among the companies of one industry (register
// 2026-12-31-earn9-trends-across-companies). Always a share of the companies READ, against the same industry a year before and
// against all other companies in the same months, corrected for every industry and kind looked at. Pure: no price, no store, no clock.
import { addDays, quarterBefore, quarterEnd, quarterOf } from "./across.ts";
import { knownDay, readAt, type Kind, type Q } from "./numbers.ts";
import { SHOWN, type Shown } from "./numbers-page.ts";
import { openYear } from "./rule.ts";

export const WAVE = Object.freeze({ asOf: 75, least: 15, filed: 0.5, shows: 5, share: 0.2, rise: 0.1, beyond: 0.1, risebeyond: 0.1, level: 0.05 });
const EPS = 1e-9;
export const yearBefore = (q: string): string => `${Number(q.slice(0, 4)) - 1}${q.slice(4)}`;

/** One company at its last quarter-end of a quarter: for each kind that can be read, the day it was known and whether it is there. */
export type Reading = { quarter: string; end: string; kinds: Partial<Record<Shown, { day: string; shows: boolean }>> };
export function readingsOf(qs: readonly Q[]): Map<string, Reading> {
  const out = new Map<string, Reading>();
  for (let t = 0; t < qs.length; t++) {
    const quarter = quarterOf(qs[t].end), one: Reading = { quarter, end: qs[t].end, kinds: {} }, known = t >= 8 ? knownDay(qs, t) : null;
    out.set(quarter, one); // a later quarter-end of the same quarter stands in its place
    if (!known) continue;
    const r = readAt(qs, t);
    for (const k of SHOWN) {
      if (!(r.readable as readonly Kind[]).includes(k)) continue;
      const f = r.found.find((x) => x.kind === k);
      let day = known;
      if (k === "cash-low") {
        const burns = [0, 1, 2, 3].every((i) => qs[t - i].cfo![0] < 0), months = qs[t].months, then = qs[t - 4].months;
        // It burns cash and nobody knows how long it lasts: that is not a "no".
        if (burns && (!months || (months[0] < 12 && qs[t - 4].cfo![0] < 0 && !then))) continue;
        if (burns && months![1] > day) day = months![1];
      }
      for (const m of f ? [f.from, f.to] : []) if (m.day > day) day = m.day;
      one.kinds[k] = { day, shows: !!f };
    }
  }
  return out;
}

const LF: number[] = [0];
const lf = (n: number) => { while (LF.length <= n) LF.push(LF[LF.length - 1] + Math.log(LF.length)); return LF[n]; };
const lc = (n: number, k: number) => (k < 0 || k > n ? -Infinity : lf(n) - lf(k) - lf(n - k));
/** P1: of `all` companies `showing` show it; `n` drawn without replacement hold at least `m` of them. */
export function luckLevel(n: number, m: number, all: number, showing: number): number {
  let p = 0;
  for (let j = m; j <= Math.min(n, showing); j++) p += Math.exp(lc(showing, j) + lc(all - showing, n - j) - lc(all, n));
  return Math.min(1, p);
}
/** P2: of `all` companies `came` are +1 and `went` are -1; `n` drawn without replacement sum to at least `sum`. */
export function luckRise(n: number, sum: number, all: number, came: number, went: number): number {
  let p = 0;
  for (let a = Math.max(0, sum); a <= Math.min(n, came); a++) for (let b = 0; b <= Math.min(n - a, went, a - sum); b++) p += Math.exp(lc(came, a) + lc(went, b) + lc(all - came - went, n - a - b) - lc(all, n));
  return Math.min(1, p);
}

type Side = { read: number; shows: number; readThen: number; showsThen: number; both: number; came: number; went: number };
export type Cell = Side & { industry: string; kind: Shown; quarter: string; others: Side; p1: number; p2: number; p: number; size: boolean; line: boolean };
const none = (): Side => ({ read: 0, shows: 0, readThen: 0, showsThen: 0, both: 0, came: 0, went: 0 });
const share = (a: number, b: number) => (b ? a / b : 0);
export const KEYS = ["read", "shows", "readThen", "showsThen", "both", "came", "went"] as const;

/** The day a quarter is read, and the same quarter a year before at the same number of days after its end; null inside a closed year. */
export function daysFor(quarter: string, today: string, lag: number = WAVE.asOf): { now: string; then: string } | null {
  const end = quarterEnd(quarter), full = addDays(end, lag), now = full > today ? today : full;
  if (now <= end) return null;
  const after = Math.round((Date.parse(now) - Date.parse(end)) / 86_400_000), then = addDays(quarterEnd(yearBefore(quarter)), after);
  return openYear(now) && openYear(then) ? { now, then } : null;
}
export type Company = { id: string; industry: string; readings: ReadonlyMap<string, Reading> };
/** Every cell looked at in one quarter. `industries` deals other industries to the companies, in their order (the check by lot). */
export function cellsAt(cos: readonly Company[], quarter: string, today: string, lag?: number, industries?: readonly string[]): Cell[] {
  const days = daysFor(quarter, today, lag);
  if (!days) return [];
  const before = quarterBefore(quarter), last = yearBefore(quarter), cells: Cell[] = [];
  for (const kind of SHOWN) {
    const by = new Map<string, Side & { due: number; came_in: number }>(), all = none();
    cos.forEach((c, i) => {
      const industry = industries ? industries[i] : c.industry, at = (q: string, day: string) => { const r = c.readings.get(q)?.kinds[kind]; return r && r.day <= day ? r : null; };
      const now = at(quarter, days.now), then = at(last, days.then), due = at(before, days.now);
      if (!now && !then && !due) return;
      let g = by.get(industry);
      if (!g) by.set(industry, (g = { ...none(), due: 0, came_in: 0 }));
      if (due) { g.due++; if (now) g.came_in++; }
      for (const s of [g, all]) {
        if (now) { s.read++; if (now.shows) s.shows++; }
        if (then) { s.readThen++; if (then.shows) s.showsThen++; }
        if (now && then) { s.both++; if (now.shows && !then.shows) s.came++; if (!now.shows && then.shows) s.went++; }
      }
    });
    for (const [industry, g] of by) {
      if (g.read < WAVE.least || g.both < WAVE.least || g.came_in < WAVE.filed * g.due - EPS) continue;
      const others = none(), own = none();
      for (const k of KEYS) { own[k] = g[k]; others[k] = all[k] - g[k]; }
      const p1 = luckLevel(g.read, g.shows, all.read, all.shows), p2 = luckRise(g.both, g.came - g.went, all.both, all.came, all.went);
      const x = share(g.shows, g.read), rise = x - share(g.showsThen, g.readThen), y = share(others.shows, others.read), riseThere = y - share(others.showsThen, others.readThen);
      const size = g.shows >= WAVE.shows && x >= WAVE.share - EPS && rise >= WAVE.rise - EPS && x - y >= WAVE.beyond - EPS && rise - riseThere >= WAVE.risebeyond - EPS;
      cells.push({ industry, kind, quarter, ...own, others, p1, p2, p: Math.max(p1, p2), size, line: false });
    }
  }
  // Holm's step-down over every industry and kind looked at in the quarter
  const inOrder = [...cells].sort((a, b) => a.p - b.p);
  for (let i = 0; i < inOrder.length && inOrder[i].p <= WAVE.level / (inOrder.length - i); i++) inOrder[i].line = inOrder[i].size;
  return cells.sort((a, b) => (a.kind === b.kind ? (a.industry < b.industry ? -1 : 1) : SHOWN.indexOf(a.kind) - SHOWN.indexOf(b.kind)));
}

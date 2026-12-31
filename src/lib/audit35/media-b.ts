// audit35: the second program for the nine tests of media.ts. It takes the earlier mark, the seventh mark back and the number
// of earlier marks from the database instead of finding them, writes each exchange's fee out, and adds the errors up from
// totals instead of from differences. It shares nothing with media.ts but the shape of a row and the entries' numbers.
import { MEDIA_RULE as R, type CellRead, type LeanRead, type MediaRow, type MoodRow } from "./media.ts";
import { normalUpper } from "../smalldeals/forward.ts";

export type Sum = { n: number; mean: number | null; t: number | null; word: CellRead["verdict"] };
type U = [event: string, day: string, x: number];

function fee(venue: string, c: number, rate: number | null): number {
  if (!(c > 0 && c < 1)) return 0;
  if (venue === "kalshi") return Math.ceil(700 * c * (1 - c) - 1e-7) / 1e4;
  const r = rate == null ? 0.05 : rate > 0 && rate < 1 ? rate : 0;
  return Math.round(r * c * (1 - c) * 1e7 + 1e-6) / 1e7;
}
/** n, mean and t from each event's count and total. */
function totals(xs: readonly U[]) {
  const by: Record<string, { k: number; s: number }> = {};
  let s = 0;
  for (const [g, , x] of xs) { const b = (by[g] ??= { k: 0, s: 0 }); b.k++; b.s += x; s += x; }
  const gs = Object.values(by), m = xs.length ? s / xs.length : 0, v = gs.reduce((a, b) => a + b.s * b.s - 2 * m * b.s * b.k + m * m * b.k * b.k, 0);
  return { n: xs.length, g: gs.length, m, t: gs.length > 1 && v > 1e-18 ? s / Math.sqrt((v * gs.length) / (gs.length - 1)) : null };
}
type Half = { n: number; m: number; t: number | null; p: number; full: boolean; good: boolean };
function trades(xs: readonly U[], need: number): Half {
  const order = [...xs].sort((a, b) => a[1].localeCompare(b[1])), last = order.length ? order[Math.ceil(order.length / 2) - 1]![1] : "", a = totals(order.filter((x) => x[1] <= last)), b = totals(order.filter((x) => x[1] > last)), w = totals(xs);
  const full = Math.min(a.g, b.g) >= need;
  return { n: w.n, m: w.m, t: w.t, full, p: full && w.t != null ? normalUpper(w.t) : 1, good: full && [w, a, b].every((x) => x.t != null && x.t >= R.t) };
}
function series(at: Record<string, number>, lag: number): Half {
  const xs = Object.keys(at).sort().map((d) => at[d]!), n = xs.length, m = n ? xs.reduce((a, b) => a + b, 0) / n : 0;
  let v = 0;
  for (let i = 0; i < n; i++) for (let j = Math.max(0, i - lag); j <= Math.min(n - 1, i + lag); j++) v += (1 - Math.abs(i - j) / (lag + 1)) * (xs[i]! - m) * (xs[j]! - m);
  const cut = Math.floor(n / 2), t = n > 1 && v > 1e-18 ? (m * n) / Math.sqrt(v) : null, full = n >= R.days, add = (a: number, b: number) => a + b;
  return { n, m, t, full, p: full && t != null ? normalUpper(t) : 1, good: full && t != null && t >= R.t && xs.slice(0, cut).reduce(add, 0) > 0 && xs.slice(cut).reduce(add, 0) > 0 };
}
function words(cells: readonly Half[]): Sum[] {
  // A cell is kept when some cut-off at or above its p leaves at least that share of the family below it.
  const kept = (p: number) => cells.some((o) => o.p >= p && o.p * cells.length <= R.q * cells.filter((x) => x.p <= o.p).length);
  return cells.map((c) => ({ n: c.n, mean: c.n ? c.m : null, t: c.t, word: !c.full ? "too few to tell" : c.good && kept(c.p) ? "passes" : "does not pass" }));
}
const open = (b: number | null, a: number | null) => b != null && a != null && b > 0 && a < 1 && b <= a;

export function mediaAgain(rows: readonly MediaRow[]): Sum[] {
  const got: Record<string, U[]> = {};
  const put = (k: string, r: MediaRow, x: number) => (got[k] ??= []).push([`${r.venue} ${r.event}`, r.day, x]);
  const trade = (s: string, r: MediaRow, buy: boolean) => {
    const c = buy ? r.ask! : 1 - r.bid!, out = c + fee(r.venue, c, r.fee);
    for (const h of [1, 7] as const) { const l = r.later[h]; if (l) { const b = buy ? (l.bid ?? 0) : 1 - (l.ask ?? 1); put(`${s}${h}`, r, b - fee(r.venue, b, r.fee) - out); } }
    if (r.yes != null) put(`${s}e`, r, (buy === r.yes ? 1 : 0) - out);
  };
  for (const r of rows) {
    if (!open(r.bid, r.ask) || r.tone == null) continue;
    const { tone7, price7 } = r.asked;
    if (tone7 != null && Math.abs(r.tone - tone7) > R.tone - 1e-9) trade("a", r, r.tone > tone7);
    if (price7 != null && r.price != null && Math.abs(r.tone) > R.tone - 1e-9 && Math.sign(r.tone) * (r.price - price7) < R.point + 1e-9) trade("b", r, r.tone > 0);
  }
  const spikes = (h: 1 | 7) => {
    const out: Record<string, number> = {}, cell: Record<string, Record<string, { f: number[]; u: number[] }>> = {};
    for (const r of rows) {
      const l = r.later[h], hot = r.n1 >= R.spikeMin && r.usual != null && r.n1 / R.spikeTimes >= r.usual;
      if (!l || r.price == null || (hot && r.asked.before < R.earlierDays)) continue;
      const c = ((cell[r.day] ??= {})[r.subject] ??= { f: [], u: [] });
      c[hot ? "f" : "u"].push(Math.abs(l.price - r.price));
    }
    for (const [day, by] of Object.entries(cell)) {
      let f = 0, u = 0, s = 0;
      for (const c of Object.values(by)) if (c.f.length && c.u.length) { f += c.f.length; u += c.u.length; s += c.f.reduce((a, b) => a + b, 0) - (c.f.length * c.u.reduce((a, b) => a + b, 0)) / c.u.length; }
      if (f >= R.flagged && u >= R.unflagged) out[day] = s / f;
    }
    return series(out, h);
  };
  return words([...["a1", "a7", "ae", "b1", "b7", "be"].map((k) => trades(got[k] ?? [], R.events)), spikes(1), spikes(7)]);
}

/** The entry's quote: the three stored ones by time, newest first, the first that is good. */
function quote(r: MoodRow) {
  const all = [r.quotes.tick, r.quotes.kept, r.quotes.daily].flatMap((q) => (q && open(q.bid, q.ask) && r.at >= q.at && r.at <= q.at + R.entryHours * 3.6e6 ? [q] : []));
  return all.sort((a, b) => b.at - a.at)[0] ?? null;
}
export function moodAgain(rows: readonly MoodRow[]): Sum[] {
  const sources = [...new Set(rows.map((r) => r.source))].sort(), cells: Half[] = [];
  for (const s of sources.length ? sources : [""]) {
    const got: Record<string, U[]> = {}, still: Record<string, { k: number; s: number }> = {}, loud: Array<{ e: string; day: string; x: number }> = [];
    for (const r of rows) {
      const q = r.source === s ? quote(r) : null;
      if (!q) continue;
      const e = `${r.venue} ${r.event}`, half = q.bid / 2 + q.ask / 2, put = (k: string, x: number) => (got[k] ??= []).push([e, r.day, x]);
      const trade = (k: string, buy: boolean) => {
        const c = buy ? q.ask : 1 - q.bid, out = c + fee(r.venue, c, r.fee);
        for (const h of [1, 7] as const) { const l = r.later[h]; if (l) put(`${k}${h}`, (buy ? (l.bid ?? 0) : 1 - (l.ask ?? 1)) - out); }
        if (k === "g" && r.yes != null) put("ge", (buy === r.yes ? 1 : 0) - out);
      };
      const known = r.n >= R.lean && r.score != null;
      if (known && r.asked.score1 != null && Math.abs(r.score! - r.asked.score1) > R.tone - 1e-9) trade("l", r.score! > r.asked.score1);
      const way = r.word === "leans yes" ? 1 : r.word === "leans no" ? -1 : 0;
      if (way && r.price7 != null && way * (half - r.price7) < R.point + 1e-9) trade("g", way === 1);
      if (known && r.yes != null) { const o = Math.max(0.01, Math.min(half + r.score! * R.k, 0.99)), y = Number(r.yes); put("gb", (half - o) * (half + o - 2 * y)); }
      const l = r.later[1];
      if (l && r.ratio != null) {
        const x = Math.abs((l.bid ?? 0) / 2 + (l.ask ?? 1) / 2 - half);
        if (r.ratio >= R.buzz) loud.push({ e, day: r.day, x });
        else if (r.ratio < R.quiet) { const c = (still[e] ??= { k: 0, s: 0 }); c.k++; c.s += x; }
      }
    }
    const day: Record<string, { k: number; s: number }> = {};
    for (const f of loud) { const c = still[f.e]; if (!c) continue; const d = (day[f.day] ??= { k: 0, s: 0 }); d.k++; d.s += f.x - c.s / c.k; }
    const t = (k: string, need: number) => trades(got[k] ?? [], need);
    cells.push(t("l1", R.events), t("l7", R.events), series(Object.fromEntries(Object.entries(day).map(([d, v]) => [d, v.s / v.k])), 1), t("g1", R.events), t("g7", R.events), t("ge", R.events), t("gb", R.settledEvents));
  }
  return words(cells);
}
export function leanAgain(rows: readonly MoodRow[]): Sum[] {
  const done = new Set<string>(), xs: Record<string, U[]> = { "leans yes": [], "leans no": [] };
  for (const r of [...rows].sort((a, b) => a.day.localeCompare(b.day))) {
    const list = xs[r.word], k = `${r.venue} ${r.event} ${r.id}`;
    if (!list || done.has(k)) continue;
    done.add(k);
    const q = quote(r);
    if (q && r.yes != null) list.push([`${r.venue} ${r.event}`, r.day, (r.word === "leans yes" ? 1 : -1) * (Number(r.yes) - q.bid / 2 - q.ask / 2)]);
  }
  return [xs["leans yes"]!, xs["leans no"]!].map((u) => { const w = totals(u); return { n: w.n, mean: w.n ? w.m : null, t: w.t, word: w.g < R.calibrationEvents ? "too few to tell" : w.t != null && w.t >= R.t ? "passes" : "does not pass" }; });
}

const near = (a: number | null, b: number | null, by: number) => (a == null || b == null ? a === b : Math.abs(a - b) <= by * Math.max(1, Math.abs(a)));
/** The cells the two programs do not agree on, by name, never by how much. */
export const parted = (a: ReadonlyArray<Pick<CellRead | LeanRead, "id" | "n" | "mean" | "t" | "verdict">>, b: readonly Sum[]): string[] =>
  a.length !== b.length ? ["the number of cells"] : a.filter((x, i) => { const y = b[i]!; return x.n !== y.n || x.verdict !== y.word || !near(x.mean, y.mean, 1e-9) || !near(x.t, y.t, 1e-6); }).map((x) => x.id);

// kpm151, the second program: the same map from the same registered words by another road. It keeps running sums per
// unit and cell in one pass, never lists of values, and works the normal tail out by adding up the curve. It shares
// only the row's type with map-a.ts.
import type { BuyRow, CellOut, KindOut, MapOut } from "./row.ts";

const EDGES = {
  price: { cuts: [0.1, 0.25, 0.5, 0.75, 0.9], names: ["under 10 cents", "10 to 25 cents", "25 to 50 cents", "50 to 75 cents", "75 to 90 cents", "90 cents and over"] },
  left: { cuts: [6, 24, 72, 168], names: ["under 6 hours", "6 to 24 hours", "1 to 3 days", "3 to 7 days", "7 days and over"] },
  age: { cuts: [10, 30, 45], names: ["under 10 minutes", "10 to 30 minutes", "30 to 45 minutes", "45 minutes and over"] },
};
const slot = (x: number, e: { cuts: number[]; names: string[] }) => e.names[e.cuts.reduce((n, c) => (x >= c ? n + 1 : n), 0)];

/** The chance of a value at or below z: Simpson's rule on the normal curve between 0 and |z|. */
function tail(z: number): number {
  const b = Math.min(Math.abs(z), 12), n = 4000, w = b / n;
  let s = 1 + Math.exp((-b * b) / 2);
  for (let i = 1; i < n; i++) s += (i % 2 ? 4 : 2) * Math.exp((-(i * w) * (i * w)) / 2);
  const mid = ((w / 3) * s) / Math.sqrt(2 * Math.PI);
  return z < 0 ? 0.5 - mid : 0.5 + mid;
}

type Sum = { n: number; s: number };
/** Mean and day-grouped error from per-day counts and sums: a day's part is its sum less its count times the mean. */
function fromDays(perDay: Map<string, Sum>) {
  let n = 0, s = 0;
  for (const d of perDay.values()) {
    n += d.n;
    s += d.s;
  }
  if (!n) return null;
  const m = s / n, G = perDay.size;
  let q = 0;
  for (const d of perDay.values()) q += (d.s - d.n * m) ** 2;
  const se = G < 2 ? 0 : Math.sqrt((q * G) / (G - 1)) / n;
  return { units: n, days: G, mean: m, se, t: se > 1e-12 ? m / se : 0 };
}

export function mapB(input: readonly BuyRow[]): MapOut {
  const out: MapOut = { cells: [], kinds: [], faults: [] };
  type Work = { cell: CellOut; early: Map<string, Sum>; late: Map<string, Sum>; members: Map<string, Sum>; days: number };
  const work: Work[] = [];
  const unitSums = new Map<string, Map<string, Sum>>();
  const order = [...new Set(input.map((r) => r.kind))];
  for (const kind of order) {
    const closes: Record<string, string> = {};
    const k = { rows: 0, noPrice: 0, paid: 0, price: 0, got: 0, written: 0, given: 0, gap: 0 };
    const tens = Array.from({ length: 10 }, () => ({ n: 0, c: 0, p: 0 }));
    const cells = new Map<string, Map<string, Sum>>();
    const whole = new Map<string, Sum>();
    for (const r of input) {
      if (r.kind !== kind) continue;
      const day = new Date(r.closeAt).toISOString().slice(0, 10);
      if (!closes[r.unit] || day > closes[r.unit]) closes[r.unit] = day;
      k.rows++; k.paid += r.paid; k.price += r.price; k.written += r.paid - r.costWritten;
      if (r.chance != null) {
        k.given++; k.gap += r.paid - r.chance;
        const t = tens[Math.min(9, Math.trunc(r.chance * 10 + 1e-9))];
        t.n++; t.c += r.chance; t.p += r.paid;
      }
      if (r.costGot == null) { k.noPrice++; continue; }
      const gain = r.paid - r.costGot;
      k.got += gain;
      const names = ["all|all", `exchange|${r.venue}`, `subject|${r.subject}`, `price|${slot(r.price, EDGES.price)}`, `time to close|${slot((r.closeAt - r.at) / 3600e3, EDGES.left)}`, `age of the price|${r.ageMin === null ? "not known" : slot(r.ageMin, EDGES.age)}`, `start of the game|${r.start}`];
      for (const name of names) {
        let c = cells.get(name);
        if (!c) cells.set(name, (c = new Map()));
        const u = c.get(r.unit) ?? { n: 0, s: 0 };
        u.n++; u.s += gain;
        c.set(r.unit, u);
      }
      const w = whole.get(r.unit) ?? { n: 0, s: 0 };
      w.n++; w.s += gain;
      whole.set(r.unit, w);
    }
    unitSums.set(kind, whole);
    const days = [...new Set(Object.values(closes))].sort();
    const border = days[Math.floor((days.length * 2) / 3)];
    const priced = k.rows - k.noPrice;
    out.kinds.push({
      kind, rows: k.rows, noPrice: k.noPrice, units: Object.keys(closes).length, right: k.paid / k.rows, meanPrice: k.price / k.rows,
      resultGot: priced ? k.got / priced : null, resultWritten: k.written / k.rows,
      tenths: tens.flatMap((t, i) => (t.n ? [{ from: i / 10, n: t.n, chance: t.c / t.n, right: t.p / t.n }] : [])), chanceGap: k.given ? k.gap / k.given : null,
    } satisfies KindOut);
    for (const [name, members] of cells) {
      const early = new Map<string, Sum>(), late = new Map<string, Sum>();
      for (const [unit, u] of members) {
        const side = closes[unit] < border ? early : late;
        const d = side.get(closes[unit]) ?? { n: 0, s: 0 };
        d.n++; d.s += u.s / u.n;
        side.set(closes[unit], d);
      }
      const f = fromDays(early), [cut, cell] = name.split("|");
      work.push({ early, late, members, days: days.length, cell: { kind, cut, cell, units: members.size, first: f && { ...f, p: tail(f.t) }, later: null, state: f && f.units >= 60 && f.days >= 20 ? "no fault found" : "too few to tell", rank: null } });
    }
  }
  const tested = work.filter((w) => w.cell.state === "no fault found");
  // Benjamini-Hochberg as a line: the largest p that lies at or under 0.05 x (how many p are as small) / m.
  const ps = tested.map((w) => w.cell.first!.p);
  let line = -1;
  for (const p of ps) if (p > line && p <= (0.05 * ps.filter((q) => q <= p).length) / ps.length) line = p;
  for (const w of tested) {
    const c = w.cell, f = c.first!;
    if (f.p > line || f.mean > -0.02) continue;
    c.later = fromDays(w.late);
    const l = c.later, size = unitSums.get(c.kind)!.size;
    const held = l !== null && l.units >= 30 && l.days >= 8 && 2 * l.mean <= f.mean && l.t <= -1.645 && 100 * c.units >= size;
    c.state = held ? "fault" : "found, not confirmed";
  }
  const listed = work.filter((w) => w.cell.state === "fault");
  for (const w of listed) {
    let inside = 0, outside = 0, others = 0;
    for (const u of w.members.values()) inside += u.s / u.n;
    const kindListed = w.cell.cut !== "all" && listed.some((x) => x.cell.kind === w.cell.kind && x.cell.cut === "all");
    if (kindListed) for (const [unit, u] of unitSums.get(w.cell.kind)!) if (!w.members.has(unit)) {
      others++;
      outside += u.s / u.n;
    }
    const own = inside / w.members.size;
    const loss = !kindListed ? -own : others ? outside / others - own : 0;
    w.cell.rank = 100 * loss * (w.members.size / w.days);
  }
  out.cells = work.map((w) => w.cell);
  out.faults = listed.map((w) => w.cell).sort((a, b) => b.rank! - a.rank!);
  return out;
}

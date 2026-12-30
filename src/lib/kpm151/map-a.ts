// kpm151, the first program: the map worked out cell by cell from the words of register 2026-12-30-kpm151-where-buys-go-wrong.
// Written apart from map-b.ts; map.test.ts holds the two together. Pure: it reads no store.
import type { BuyRow, CellOut, KindOut, MapOut, Tenth } from "./row.ts";
import { KINDS } from "./row.ts";

const HOUR = 3600_000, DAY = 86400_000;
const dayOf = (ms: number) => Math.floor(ms / DAY);
const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** Which group of each cut a BUY falls in. */
export function groupsOf(r: BuyRow): Array<[string, string]> {
  const band = r.price < 0.1 ? "under 10 cents" : r.price < 0.25 ? "10 to 25 cents" : r.price < 0.5 ? "25 to 50 cents" : r.price < 0.75 ? "50 to 75 cents" : r.price < 0.9 ? "75 to 90 cents" : "90 cents and over";
  const h = (r.closeAt - r.at) / HOUR;
  const left = h < 6 ? "under 6 hours" : h < 24 ? "6 to 24 hours" : h < 72 ? "1 to 3 days" : h < 168 ? "3 to 7 days" : "7 days and over";
  const a = r.ageMin;
  const age = a == null ? "not known" : a < 10 ? "under 10 minutes" : a < 30 ? "10 to 30 minutes" : a < 45 ? "30 to 45 minutes" : "45 minutes and over";
  return [["all", "all"], ["exchange", r.venue], ["subject", r.subject], ["price", band], ["time to close", left], ["age of the price", age], ["start of the game", r.start]];
}

/** The normal distribution's lower tail, by the error function's series (near 0) and continued fraction (far out). */
export function lowerTail(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  let q: number;
  if (x < 2.5) {
    let term = x, sum = x;
    for (let n = 1; n < 200; n++) {
      term *= (-x * x) / n;
      sum += term / (2 * n + 1);
    }
    q = (1 - (2 / Math.sqrt(Math.PI)) * sum) / 2;
  } else {
    let f = 0;
    for (let k = 120; k >= 1; k--) f = k / 2 / (x + f);
    q = Math.exp(-x * x) / Math.sqrt(Math.PI) / (x + f) / 2;
  }
  return z < 0 ? q : 1 - q;
}

type Unit = { value: number; day: number };
function stats(units: readonly Unit[]) {
  const m = mean(units.map((u) => u.value));
  const byDay = new Map<number, number>();
  for (const u of units) byDay.set(u.day, (byDay.get(u.day) ?? 0) + (u.value - m));
  const G = byDay.size;
  const se = G > 1 ? Math.sqrt((G / (G - 1)) * [...byDay.values()].reduce((a, b) => a + b * b, 0)) / units.length : 0;
  const t = se > 1e-12 ? m / se : 0;
  return { units: units.length, days: G, mean: m, se, t };
}

function tenthsOf(rows: readonly BuyRow[]): Tenth[] {
  const out: Tenth[] = [];
  for (let d = 0; d < 10; d++) {
    const g = rows.filter((r) => r.chance != null && Math.min(9, Math.floor(r.chance * 10 + 1e-9)) === d);
    if (g.length) out.push({ from: d / 10, n: g.length, chance: mean(g.map((r) => r.chance!)), right: mean(g.map((r) => r.paid)) });
  }
  return out;
}

export function mapA(rows: readonly BuyRow[]): MapOut {
  const cells: Array<CellOut & { firstUnits: Unit[]; laterUnits: Unit[]; days: number; loss: number }> = [];
  const kinds: KindOut[] = [];
  for (const kind of KINDS) {
    const mine = rows.filter((r) => r.kind === kind);
    if (!mine.length) continue;
    // A unit closes on the last close day among all its BUYs of this kind, so it lies in one part only.
    const unitDay = new Map<string, number>();
    for (const r of mine) unitDay.set(r.unit, Math.max(unitDay.get(r.unit) ?? -Infinity, dayOf(r.closeAt)));
    const days = [...new Set(unitDay.values())].sort((a, b) => a - b);
    const early = new Set(days.slice(0, Math.floor((days.length * 2) / 3)));
    const priced = mine.filter((r) => r.costGot != null);
    const given = mine.filter((r) => r.chance != null);
    kinds.push({
      kind, rows: mine.length, noPrice: mine.length - priced.length, units: unitDay.size,
      right: mean(mine.map((r) => r.paid)), meanPrice: mean(mine.map((r) => r.price)),
      resultGot: priced.length ? mean(priced.map((r) => r.paid - r.costGot!)) : null, resultWritten: mean(mine.map((r) => r.paid - r.costWritten)),
      tenths: tenthsOf(mine), chanceGap: given.length ? mean(given.map((r) => r.paid - r.chance!)) : null,
    });
    const groups = new Map<string, { cut: string; cell: string; units: Map<string, number[]> }>();
    for (const r of priced) for (const [cut, cell] of groupsOf(r)) {
      const k = `${cut}|${cell}`;
      if (!groups.has(k)) groups.set(k, { cut, cell, units: new Map() });
      const u = groups.get(k)!.units;
      u.set(r.unit, [...(u.get(r.unit) ?? []), r.paid - r.costGot!]);
    }
    for (const g of groups.values()) {
      const all = [...g.units].map(([u, v]) => ({ value: mean(v), day: unitDay.get(u)! }));
      const firstUnits = all.filter((u) => early.has(u.day)), laterUnits = all.filter((u) => !early.has(u.day));
      const s = firstUnits.length ? stats(firstUnits) : null;
      cells.push({ kind, cut: g.cut, cell: g.cell, units: all.length, first: s ? { ...s, p: lowerTail(s.t) } : null, later: null, state: "too few to tell", rank: null, firstUnits, laterUnits, days: days.length, loss: 0 });
    }
  }
  const enough = cells.filter((c) => c.first && c.first.units >= 60 && c.first.days >= 20);
  for (const c of enough) c.state = "no fault found";
  // Benjamini-Hochberg over every cell with enough units.
  const byP = [...enough].sort((a, b) => a.first!.p - b.first!.p);
  let last = -1;
  byP.forEach((c, i) => { if (c.first!.p <= (0.05 * (i + 1)) / byP.length) last = i; });
  for (const c of byP.slice(0, last + 1)) {
    if (c.first!.mean > -0.02) continue;
    c.state = "found, not confirmed";
    if (!c.laterUnits.length) continue;
    c.later = stats(c.laterUnits);
    const kindUnits = cells.find((x) => x.kind === c.kind && x.cut === "all")!.units;
    if (c.later.units >= 30 && c.later.days >= 8 && c.later.mean <= c.first!.mean / 2 && c.later.t <= -1.645 && c.units >= kindUnits / 100) c.state = "fault";
  }
  for (const c of cells.filter((x) => x.state === "fault")) {
    const own = mean([...c.firstUnits, ...c.laterUnits].map((u) => u.value));
    const whole = cells.find((x) => x.kind === c.kind && x.cut === "all" && x.state === "fault");
    let loss = -own;
    if (whole && whole !== c) {
      // Against the kind's units that have no BUY in this cell.
      const mine = rows.filter((r) => r.kind === c.kind && r.costGot != null);
      const inCell = new Set(mine.filter((r) => groupsOf(r).some(([x, y]) => x === c.cut && y === c.cell)).map((r) => r.unit));
      const rest = new Map<string, number[]>();
      for (const r of mine) if (!inCell.has(r.unit)) rest.set(r.unit, [...(rest.get(r.unit) ?? []), r.paid - r.costGot!]);
      loss = rest.size ? mean([...rest.values()].map(mean)) - own : 0;
    }
    c.rank = (c.units / c.days) * loss * 100;
  }
  const plain = cells.map(({ firstUnits: _f, laterUnits: _l, days: _d, loss: _x, ...c }) => c);
  return { cells: plain, kinds, faults: plain.filter((c) => c.state === "fault").sort((a, b) => b.rank! - a.rank!) };
}

// kpm151: the two map programs on made-up BUYs, with a fault hidden and with none. No stored bet is read here.
import test from "node:test";
import assert from "node:assert/strict";
import { mapA, lowerTail } from "./map-a.ts";
import { mapB } from "./map-b.ts";
import { FREE_FROM, KINDS, mayRead, type BuyRow, type CellOut, type MapOut } from "./row.ts";

/** A repeatable stream of numbers between 0 and 1. */
function dice(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const SUBJECTS = ["Sports", "Politics", "Economy", "Weather", "Crypto", "Culture", "Other"];
const STARTS = ["over an hour before", "within the hour before", "after the start", "start not known", "not a game"] as const;
const T0 = Date.UTC(2030, 0, 1);

/** Fair BUYs: a side wins as often as its cost says. `hurt` lowers the chance of the BUYs it is asked about. */
function made(seed: number, games: number, hurt: (r: Omit<BuyRow, "paid">) => number = () => 0, days = 60): BuyRow[] {
  const u = dice(seed), out: BuyRow[] = [];
  for (let g = 0; g < games; g++) {
    const kind = u() < 0.7 ? ("history" as const) : ("fair" as const);
    const venue = u() < 0.6 ? ("kalshi" as const) : ("polymarket" as const);
    const closeAt = T0 + Math.floor(u() * days) * 86400e3 + Math.floor(u() * 86400e3);
    const luck = u(), subject = SUBJECTS[Math.floor(u() * 7)], n = 1 + Math.floor(u() * 4);
    // BUYs on one game share its luck, so they win and lose together.
    for (let i = 0; i < n; i++) {
      const price = 0.04 + 0.92 * u(), costWritten = price + 0.01;
      const base = { kind, venue, unit: `g${g}`, subject, price, costWritten, costGot: u() < 0.05 ? null : costWritten, chance: kind === "fair" ? Math.min(0.99, price + 0.03) : null, at: closeAt - u() * 200 * 3600e3, closeAt, ageMin: u() < 0.05 ? null : u() * 60, start: STARTS[Math.floor(u() * 5)] };
      out.push({ ...base, paid: luck < costWritten - hurt(base) ? 1 : 0 });
    }
  }
  return out;
}
const key = (c: CellOut) => `${c.kind}|${c.cut}|${c.cell}`;
const near = (a: number | null, b: number | null, what: string) => assert.ok(a === b || (a != null && b != null && Math.abs(a - b) < 1e-9), `${what}: ${a} and ${b}`);

function same(a: MapOut, b: MapOut) {
  const other = new Map(b.cells.map((c) => [key(c), c]));
  assert.equal(a.cells.length, b.cells.length);
  for (const c of a.cells) {
    const d = other.get(key(c));
    assert.ok(d, key(c));
    assert.deepEqual([c.units, c.state, c.first?.units, c.first?.days, c.later?.units, c.later?.days], [d.units, d.state, d.first?.units, d.first?.days, d.later?.units, d.later?.days], key(c));
    for (const f of ["mean", "se", "t", "p"] as const) near(c.first?.[f] ?? null, d.first?.[f] ?? null, `${key(c)} ${f}`);
    for (const f of ["mean", "se", "t"] as const) near(c.later?.[f] ?? null, d.later?.[f] ?? null, `${key(c)} later ${f}`);
    near(c.rank, d.rank, `${key(c)} rank`);
  }
  assert.deepEqual(a.faults.map(key), b.faults.map(key));
  for (const k of a.kinds) {
    const l = b.kinds.find((x) => x.kind === k.kind)!;
    assert.deepEqual([k.rows, k.noPrice, k.units, k.tenths.map((t) => [t.from, t.n])], [l.rows, l.noPrice, l.units, l.tenths.map((t) => [t.from, t.n])]);
    for (const f of ["right", "meanPrice", "resultGot", "resultWritten", "chanceGap"] as const) near(k[f], l[f], `${k.kind} ${f}`);
    k.tenths.forEach((t, i) => (near(t.chance, l.tenths[i].chance, "tenth chance"), near(t.right, l.tenths[i].right, "tenth right")));
  }
}

test("kpm151: made-up BUYs with no fault: the two programs agree, and at most 1 of 20 sets lists anything", () => {
  let listed = 0;
  for (let s = 1; s <= 20; s++) {
    const rows = made(s, 1500), a = mapA(rows);
    same(a, mapB(rows));
    if (a.faults.length) listed++;
  }
  assert.ok(listed <= 1, `${listed} of 20 sets listed a fault that is not there`);
});

test("kpm151: a fault hidden in old prices is found by both programs and ranked first", () => {
  const rows = made(101, 4000, (r) => (r.kind === "history" && (r.ageMin ?? 0) >= 45 ? 0.2 : 0)), a = mapA(rows), b = mapB(rows);
  same(a, b);
  assert.equal(key(a.faults[0]), "history|age of the price|45 minutes and over");
  assert.ok(!a.faults.some((c) => c.kind === "fair"), "the other kind has no fault");
});

test("kpm151: a whole kind that loses is listed, and its cells are ranked against the rest of it", () => {
  const rows = made(202, 4000, (r) => (r.kind === "history" ? (r.venue === "kalshi" ? 0.2 : 0.06) : 0)), a = mapA(rows);
  same(a, mapB(rows));
  assert.ok(a.faults.some((c) => c.kind === "history" && c.cut === "all"));
  const k = a.faults.find((c) => key(c) === "history|exchange|kalshi")!, whole = a.faults.find((c) => key(c) === "history|all|all")!;
  assert.ok(k.rank! > 0 && whole.rank! > 0);
});

test("kpm151: a fault gone in the days kept aside is not listed", () => {
  const cut = T0 + 40 * 86400e3, rows = made(303, 4000, (r) => (r.kind === "history" && r.closeAt < cut ? 0.12 : 0)), a = mapA(rows);
  same(a, mapB(rows));
  assert.equal(a.faults.length, 0);
  assert.ok(a.cells.some((c) => c.state === "found, not confirmed"));
});

test("kpm151: five BUYs on one game count once, and few games are too few to tell", () => {
  const one = made(404, 50, () => 0.5), five = one.flatMap((r) => Array.from({ length: 5 }, () => r));
  const a = mapA(one), b = mapA(five);
  assert.deepEqual(a.cells.map((c) => [key(c), c.units]), b.cells.map((c) => [key(c), c.units]));
  for (const c of a.cells) near(c.first?.mean ?? null, b.cells.find((d) => key(d) === key(c))!.first?.mean ?? null, key(c));
  assert.ok(b.cells.every((c) => c.state === "too few to tell"));
  same(b, mapB(five));
});

test("kpm151: a bound belongs to the group above it, in both programs", () => {
  const r = { ...made(1, 1)[0], unit: "x", costGot: 0.5 };
  const rows = [0.1, 0.25, 0.5, 0.75, 0.9].map((price, i) => ({ ...r, unit: `x${i}`, price, ageMin: [10, 30, 45, 0, 44.9][i], at: r.closeAt - [6, 24, 72, 168, 5.9][i] * 3600e3 }));
  same(mapA(rows), mapB(rows));
  assert.ok(!mapA(rows).cells.some((c) => c.cell === "under 10 cents"));
});

test("kpm151: no BUY gives an empty map, and nothing may be read before its judge has spoken", () => {
  assert.deepEqual(mapA([]), { cells: [], kinds: [], faults: [] });
  assert.deepEqual(mapB([]), { cells: [], kinds: [], faults: [] });
  const all = new Set(KINDS);
  assert.deepEqual(mayRead("2027-02-16", all), []);
  assert.deepEqual(mayRead("2027-02-17", all), ["own"]);
  assert.deepEqual(mayRead("2027-06-30", new Set()), []);
  assert.equal(mayRead("2027-06-30", all).length, KINDS.length);
  assert.ok(Object.values(FREE_FROM).every((d) => d >= "2027-02-17"));
  near(lowerTail(-1.959963984540054), 0.025, "normal tail");
});

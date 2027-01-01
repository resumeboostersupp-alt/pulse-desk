// read1: THE SECOND READER'S FRAME. Two readings of one raw answer, compared field by field. A difference comes with a guess
// at which of the ten ways it is, from its pattern over all rows (always 100 times, always one less, always a day apart).
// It sees only what differs between two readings of ONE answer: what it cannot see is in frame.test.ts, by name.
import type { Field, Row, Value, Way } from "./card.ts";

export type Difference = { way: Way | null; field: string | null; rows: number; of: number; says: string; first: { key: string; ours: Value; second: Value } | null };

const keyOf = (r: Row, key: readonly string[]) => key.map((k) => String(r[k])).join("|");
const isNum = (v: Value): v is number => typeof v === "number" && Number.isFinite(v);
const near = (a: number, b: number, rel = 1e-6) => Math.abs(a - b) <= Math.max(Math.abs(a), Math.abs(b), 1e-9) * rel;
/** A time or day as ms, else null: "2026-12-04", an ISO time. */
const timeOf = (v: Value): number | null => (typeof v === "string" && /^\d{4}-\d\d-\d\d/.test(v) && Number.isFinite(Date.parse(v)) ? Date.parse(v) : null);
const SCALES = [10, 100, 1000, 1e4, 1e6, 1e9];

export function same(a: Value, b: Value, within = 0): boolean {
  if (isNum(a) && isNum(b)) return Math.abs(a - b) <= within + Math.max(Math.abs(a), Math.abs(b)) * 1e-9;
  return a === b;
}

type Pair = { key: string; ours: Value; second: Value };

/** What kind of fault a field's differing pairs look like. null: they differ, and no pattern says how. */
function patternOf(bad: readonly Pair[]): { way: Way | null; says: string } {
  const all = (f: (p: Pair) => boolean) => bad.every(f);
  if (all((p) => p.second === null)) return { way: 5, says: "the publisher gave nothing and we show a figure" };
  if (all((p) => p.ours === null)) return { way: 9, says: "the publisher gave a figure and we show nothing" };
  const nums = bad.filter((p): p is { key: string; ours: number; second: number } => isNum(p.ours) && isNum(p.second));
  if (nums.length === bad.length) {
    for (const s of SCALES) {
      if (nums.every((p) => p.second !== 0 && near(p.ours, p.second * s))) return { way: 1, says: `ours is ${s} times theirs` };
      if (nums.every((p) => p.second !== 0 && near(p.ours * s, p.second))) return { way: 1, says: `ours is theirs over ${s}` };
    }
    if (nums.every((p) => p.second !== 0 && near(p.ours, -p.second))) return { way: 2, says: "the sign is turned round" };
    if (nums.every((p) => near(p.ours, 1 - p.second))) return { way: 2, says: "the other side of the bet" };
  }
  const times = bad.map((p) => [timeOf(p.ours), timeOf(p.second)] as const);
  if (times.every(([a, b]) => a != null && b != null)) {
    const gaps = [...new Set(times.map(([a, b]) => (a as number) - (b as number)))];
    if (gaps.length <= 2) return { way: 3, says: `ours is ${gaps.map((g) => `${g / 3600_000} hours`).join(" or ")} off` };
  }
  if (nums.length === bad.length && nums.length > 1 && nums.every((p) => p.second !== 0) && Math.abs(nums[0].ours / nums[0].second - 1) > 0.01 && nums.every((p) => near(p.ours / p.second, nums[0].ours / nums[0].second, 1e-3))) return { way: 7, says: `every row differs by the same ${(nums[0].ours / nums[0].second).toPrecision(4)} times, as across a split` };
  return { way: null, says: "the two readings differ" };
}

/** Every difference between our rows and the second reader's. Empty: the two agree on every field of every row. */
export function compare(ours: readonly Row[], second: readonly Row[], key: readonly string[], fields: readonly Field[], more = false): Difference[] {
  const out: Difference[] = [];
  const index = (rows: readonly Row[]) => {
    const by = new Map<string, Row[]>();
    for (const r of rows) (by.get(keyOf(r, key)) ?? by.set(keyOf(r, key), []).get(keyOf(r, key))!).push(r);
    return by;
  };
  const a = index(ours), b = index(second);
  const first = (keys: string[]) => (keys.length ? { key: keys[0], ours: null, second: null } : null);

  const twice = [...a].filter(([k, r]) => r.length > (b.get(k)?.length ?? 1)).map(([k]) => k);
  if (twice.length) out.push({ way: 10, field: null, rows: twice.length, of: a.size, says: "we hold the same row more than once", first: first(twice) });
  const gone = [...b.keys()].filter((k) => !a.has(k)), extra = [...a.keys()].filter((k) => !b.has(k));
  if (gone.length && extra.length) {
    // The same rows under other names: a day off, or another thing's rows.
    const t = (ks: string[]) => ks.map((k) => k.split("|").map(timeOf).find((x) => x != null) ?? null);
    const [g, e] = [t(gone), t(extra)];
    const gap = g.length === e.length && g.every((x) => x != null) && e.every((x) => x != null) ? [...new Set(g.map((x, i) => (e[i] as number) - (x as number)))] : [];
    out.push(gap.length === 1 ? { way: 3, field: null, rows: gone.length, of: b.size, says: `our rows are dated ${gap[0] / 3600_000} hours off`, first: first(extra) } : { way: 6, field: null, rows: extra.length, of: a.size, says: "we hold rows of something else", first: first(extra) });
  } else if (extra.length) out.push({ way: 6, field: null, rows: extra.length, of: a.size, says: "we hold rows the publisher's answer does not have for this", first: first(extra) });
  else if (gone.length) out.push({ way: 10, field: null, rows: gone.length, of: b.size, says: "rows of the answer are missing from ours", first: first(gone) });
  if (more) out.push({ way: 8, field: null, rows: 0, of: second.length, says: "the answer says there is more than it holds", first: null });

  for (const f of fields) {
    const bad: Pair[] = [];
    let n = 0;
    for (const [k, theirs] of b) {
      const mine = a.get(k);
      if (!mine) continue;
      n += 1;
      // A thing the publisher corrected stands twice in its answer: the second reader keeps the one that holds.
      if (!same(mine[0][f.name] ?? null, theirs[0][f.name] ?? null, f.within)) bad.push({ key: k, ours: mine[0][f.name] ?? null, second: theirs[0][f.name] ?? null });
    }
    if (bad.length) out.push({ ...patternOf(bad), field: f.name, rows: bad.length, of: n, first: bad[0] });
  }
  return out;
}

export const sayDifference = (d: Difference): string => `${d.field ?? "rows"}: ${d.says} (${d.rows} of ${d.of}${d.first ? `; first ${d.first.key}${d.field ? `: ours ${d.first.ours}, theirs ${d.first.second}` : ""}` : ""})${d.way ? ` [way ${d.way}]` : ""}`;

// algo1 (the learning engine, round 1 of 75, 2026-12-26; register 2026-12-26-algo1-learning-engine-read): the nightly
// history scan, pure. Three parts, each from the rows it is handed:
//   1. scanHistory   the gap of the site's own shown chance (detail.ours) to the stored price on the first made crowd row
//                    per subject (bp2's scoreboard rules), decomposed into cells (group x stat or station, write hour,
//                    hours left, price band, disagreement side), calibration curves, the ranked weakness cells;
//   2. driftWatch    crowd rows of the last days with NO grade: writers and challengers going silent, ours moving away
//                    from the price, the stored shape changing, inputs going stale. Flags only: nothing is paused;
//   3. searchCandidates  price-free transforms of ours fitted on the earlier due days of a cell and scored on the later
//                    ones, against ours as stored; Benjamini-Hochberg over every try ever made plus the whole register.
// Only the shown chance and the price are ever scored: no forward challenger's value reaches part 1 or 3 (JUDGE_FENCE).
// A candidate's cell is never chosen by the price (price band and disagreement side are diagnosis only), so nothing
// proposed reads the price into our chance. Not advice; nothing here changes a shown chance.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { score, murphy, clustered, statOfTicker, stationOfTicker, type BoardRow } from "../bp2/scoreboard.ts";
import { algo1Params as P, JUDGE_FENCE, REGISTERED_COVERS } from "./params.ts";
import { explainSilence } from "../algo2/silence.ts";

export type Row = { t: string; p: number; o: number; y: number; day: string; hl: number | null; hour: number; g: string };

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const rd = (x: number, k = 4) => (Number.isFinite(x) ? Math.round(x * 10 ** k) / 10 ** k : null);
const lg = (p: number) => {
  const q = Math.min(1 - 1e-4, Math.max(1e-4, p));
  return Math.log(q / (1 - q));
};
const sg = (x: number) => 1 / (1 + Math.exp(-x));
const band = (x: number | null, edges: readonly number[]) => {
  if (x == null || !Number.isFinite(x)) return null;
  for (let i = 0; i + 1 < edges.length; i++) if (x >= edges[i] && x < edges[i + 1]) return `${edges[i]}-${edges[i + 1]}`;
  return null;
};
export const subOf = (r: Pick<Row, "g" | "t">) => (r.g === "Props" ? statOfTicker(r.t) : stationOfTicker(r.t));

/** The first made row per subject that can be scored (bp2's firstRows, keeping the write hour), and the waiting count. */
export function scoredRows(rows: BoardRow[]): { rows: Row[]; waiting: Record<string, number> } {
  const first = new Map<string, BoardRow>();
  for (const r of rows) {
    const was = first.get(r.subject);
    if (!was || r.made < was.made) first.set(r.subject, r);
  }
  const out: Row[] = [];
  const waiting: Record<string, number> = {};
  for (const r of first.values()) {
    const g = r.group ?? "unknown";
    if (r.ours == null || !Number.isFinite(r.ours) || r.quoted == null || !(r.quoted > 0 && r.quoted < 1)) continue;
    if (r.hit == null) {
      waiting[g] = (waiting[g] ?? 0) + 1;
      continue;
    }
    const hour = Number(r.made.slice(11, 13));
    out.push({ t: r.subject, p: r.quoted, o: Math.min(1, Math.max(0, r.ours)), y: r.hit ? 1 : 0, day: r.due.slice(0, 10), hl: r.hoursLeft, hour: Number.isFinite(hour) ? hour : 0, g });
  }
  return { rows: out, waiting };
}

export type Cell = {
  key: string; group: string; dim: string; cell: string; n: number; days: number; brierOurs: number | null; brierPrice: number | null;
  gap: number | null; t: number | null; lost: number | null; relOurs: number | null; relPrice: number | null; resOurs: number | null; resPrice: number | null;
  calExcess: number | null; said: number | null; price: number | null; happened: number | null;
  /** (b) the uncertainty on the gap: 95% interval, clustered by due day. */
  ci95: [number | null, number | null] | null;
};

const DIMS: Array<{ dim: string; key: (r: Row) => string | null; priceFree: boolean }> = [
  { dim: "all", key: () => "all", priceFree: true },
  { dim: "sub", key: (r) => subOf(r), priceFree: true },
  { dim: "lead", key: (r) => band(r.hl, P.leadEdges), priceFree: true },
  { dim: "hour", key: (r) => band(r.hour, P.hourEdges), priceFree: true },
  { dim: "price", key: (r) => band(r.p, P.priceEdges), priceFree: false },
  { dim: "side", key: (r) => (r.p - r.o >= 0.12 ? "price above ours by 0.12+" : r.o - r.p >= 0.12 ? "ours above price by 0.12+" : "within 0.12"), priceFree: false },
];
export const PRICE_FREE_DIMS = DIMS.filter((d) => d.priceFree).map((d) => d.dim);

function cellOf(group: string, dim: string, cell: string, rs: Row[]): Cell | null {
  const s = score(rs);
  if (!s) return null;
  const lost = rs.reduce((a, r) => a + (r.o - r.y) ** 2 - (r.p - r.y) ** 2, 0);
  return {
    key: `${group}|${dim}|${cell}`, group, dim, cell, n: s.n, days: s.days, brierOurs: s.brierOurs, brierPrice: s.brierPrice, gap: s.gap, t: s.t,
    lost: rd(lost, 3), relOurs: s.relOurs, relPrice: s.relPrice, resOurs: s.resOurs, resPrice: s.resPrice,
    calExcess: s.relOurs != null && s.relPrice != null ? rd(s.relOurs - s.relPrice) : null,
    said: rd(mean(rs.map((r) => r.o)), 3), price: rd(mean(rs.map((r) => r.p)), 3), happened: rd(mean(rs.map((r) => r.y)), 3), ci95: s.ci95,
  };
}

/** Every cell with at least minCellRows rows, by group and dimension. */
export function cells(rows: Row[]): Cell[] {
  const out: Cell[] = [];
  const groups = [...new Set(rows.map((r) => r.g))].sort();
  for (const g of groups) {
    const gr = rows.filter((r) => r.g === g);
    for (const d of DIMS) {
      const by = new Map<string, Row[]>();
      for (const r of gr) {
        const k = d.key(r);
        if (k != null) by.set(k, [...(by.get(k) ?? []), r]);
      }
      for (const [k, rs] of [...by.entries()].sort()) {
        if (rs.length < P.minCellRows) continue;
        const c = cellOf(g, d.dim, k, rs);
        if (c) out.push(c);
      }
    }
  }
  return out;
}

/** Ten-band calibration curve of ours and of the price for one group's rows. */
export function calibration(rows: Row[]) {
  const curve = (pick: (r: Row) => number) => {
    const bins = new Map<number, Row[]>();
    for (const r of rows) {
      const b = Math.min(Math.floor(pick(r) * 10), 9);
      bins.set(b, [...(bins.get(b) ?? []), r]);
    }
    return [...bins.entries()].sort((a, b) => a[0] - b[0]).map(([b, rs]) => ({ band: `${b / 10}-${(b + 1) / 10}`, n: rs.length, said: rd(mean(rs.map(pick)), 3), happened: rd(mean(rs.map((r) => r.y)), 3) }));
  };
  const m = murphy(rows.map((r) => r.o), rows.map((r) => r.y));
  return { ours: curve((r) => r.o), price: curve((r) => r.p), relOurs: rd(m.rel), resOurs: rd(m.res) };
}

export type Weakness = { rank: number; kind: "gap" | "calibration" | "drift" | "stale"; key: string; what: string; evidence: Record<string, unknown> };

/**
 * The ranked weakness cells. Gap cells by Brier lost to the price (a cell below the whole group is listed only when it
 * loses at least 10% of its group's total); then the worst calibration excess; then the drift and staleness flags, each
 * as one entry. Cells overlap (a stat and a write-hour band hold the same rows), so the list is a reading order, not a sum.
 */
export function rankWeaknesses(cs: Cell[], flags: DriftFlag[] = [], topN: number = P.topN): Weakness[] {
  const groupLost = new Map(cs.filter((c) => c.dim === "all").map((c) => [c.group, c.lost ?? 0]));
  const gaps = cs
    .filter((c) => c.dim !== "all" && (c.lost ?? 0) > 0 && (c.lost ?? 0) >= 0.1 * Math.max(0, groupLost.get(c.group) ?? 0))
    .sort((a, b) => (b.lost ?? 0) - (a.lost ?? 0));
  const cal = cs.filter((c) => c.dim === "sub" && (c.calExcess ?? 0) >= 0.005).sort((a, b) => (b.calExcess ?? 0) * b.n - (a.calExcess ?? 0) * a.n);
  const out: Weakness[] = [];
  const severe = flags.filter((f) => f.level === "flag");
  const add = (w: Omit<Weakness, "rank">) => {
    if (!out.some((x) => x.key === w.key)) out.push({ ...w, rank: 0 });
  };
  const flagW = (f: DriftFlag) => add({ kind: f.kind === "input stale" ? "stale" : "drift", key: `${f.group}|${f.kind}|${f.field ?? ""}`, what: f.text, evidence: f.evidence });
  const gapW = (c: Cell) => add({ kind: "gap", key: c.key, what: `${c.group} ${c.dim} ${c.cell}: ours ${c.brierOurs} vs price ${c.brierPrice} (gap ${c.gap}, t ${c.t}, Brier lost ${c.lost} on ${c.n} rows)`, evidence: { n: c.n, days: c.days, gap: c.gap, t: c.t, lost: c.lost, said: c.said, price: c.price, happened: c.happened } });
  // Silent writers and silent registered challengers lead: a cell or a challenger that is not written cannot be scored
  // or judged at all. Then the six largest gap cells, the two worst calibration cells, the other flags, more gap cells.
  for (const f of severe.filter((x) => x.kind === "writer silent" || x.kind === "ours stopped speaking" || x.kind === "challenger silent" || x.kind === "grading stuck")) flagW(f);
  for (const c of gaps.slice(0, 6)) gapW(c);
  for (const c of cal.slice(0, 2)) if (!out.some((w) => w.key === c.key)) add({ kind: "calibration", key: `${c.key}|cal`, what: `${c.group} ${c.cell}: calibration excess ${c.calExcess} (REL ours ${c.relOurs} vs price ${c.relPrice})`, evidence: { n: c.n, relOurs: c.relOurs, relPrice: c.relPrice } });
  for (const f of severe) flagW(f);
  for (const c of gaps) gapW(c);
  return out.slice(0, topN).map((w, i) => ({ ...w, rank: i + 1 }));
}

// ------------------------------------------------------------------------------------------- 2. the drift watch
/** One crowd row of the last days, no grade: what the drift watch reads. `speaks` holds, per fence field, whether it is a number. */
export type DriftRow = { day: string; made: string; group: string; ours: number | null; quoted: number | null; keys: string[]; speaks: Record<string, boolean>; stamps: Record<string, string | null>; why?: string | null; /** algo2: the challengers' own stated reasons (detail.<field>Why text), never a value. */ whys?: Record<string, string | null> };
export type DriftFlag = { kind: "writer silent" | "ours stopped speaking" | "divergence jump" | "format change" | "challenger silent" | "input stale" | "grading stuck"; level: "flag" | "info"; group: string; field?: string; text: string; evidence: Record<string, unknown> };

const DAY_MS = 86400_000;
const median = (xs: number[]) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const h = Math.floor(s.length / 2);
  return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
};

/** Per group and write day: rows, the share where ours speaks, the mean distance of ours from the price, keys, fields speaking. */
export function driftTable(rows: DriftRow[]) {
  const by = new Map<string, Map<string, DriftRow[]>>();
  for (const r of rows) {
    const g = by.get(r.group) ?? new Map<string, DriftRow[]>();
    g.set(r.day, [...(g.get(r.day) ?? []), r]);
    by.set(r.group, g);
  }
  const out: Record<string, Array<{ day: string; rows: number; speak: number | null; dist: number | null; keys: Record<string, number>; fields: Record<string, number> }>> = {};
  for (const [g, days] of [...by.entries()].sort()) {
    out[g] = [...days.entries()].sort().map(([day, rs]) => {
      const sp = rs.filter((r) => r.ours != null && Number.isFinite(r.ours));
      const both = sp.filter((r) => r.quoted != null && r.quoted > 0 && r.quoted < 1);
      const keys: Record<string, number> = {};
      const fields: Record<string, number> = {};
      for (const r of rs) {
        for (const k of r.keys) keys[k] = (keys[k] ?? 0) + 1;
        for (const [f, s] of Object.entries(r.speaks)) if (s) fields[f] = (fields[f] ?? 0) + 1;
      }
      return { day, rows: rs.length, speak: rd(sp.length / rs.length, 3), dist: both.length ? rd(mean(both.map((r) => Math.abs((r.ours as number) - (r.quoted as number)))), 4) : null, keys, fields };
    });
  }
  return out;
}

/** The flags. `now` is handed in (no clock here). `newestOurs` per group: the newest write whose ours is a number (all time). */
export function driftWatch(rows: DriftRow[], now: number, newestOurs: Record<string, string | null> = {}, fenceFields: readonly string[] = []): { table: ReturnType<typeof driftTable>; flags: DriftFlag[]; inputs: Record<string, Record<string, { n: number; medianHours: number | null }>> } {
  const table = driftTable(rows);
  const flags: DriftFlag[] = [];
  const H = 3600_000;
  // Writer silent: the group's newest own chance is older than writerSilentHours while its rows keep coming (or not).
  for (const [g, at] of Object.entries(newestOurs)) {
    // A group that never had an own chance (Politics, the price-only cards) is not silent: it has none by design.
    if (!at) continue;
    const age = (now - Date.parse(at)) / H;
    if (age > P.writerSilentHours) {
      const recent = (table[g] ?? []).reduce((a, d) => a + d.rows, 0);
      // The site says why on the newest day's rows (detail.oursWhy, bp4/bp5): a stated reason on 90%+ of them is "info".
      const days = rows.filter((r) => r.group === g).map((r) => r.day).sort();
      const lastRows = rows.filter((r) => r.group === g && r.day === days[days.length - 1] && r.ours == null);
      const whys = new Map<string, number>();
      for (const r of lastRows) if (r.why) whys.set(r.why, (whys.get(r.why) ?? 0) + 1);
      const stated = [...whys.values()].reduce((a, b) => a + b, 0);
      const top = [...whys.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
      const byDesign = lastRows.length > 0 && stated >= 0.9 * lastRows.length;
      flags.push({ kind: "writer silent", level: byDesign ? "info" : "flag", group: g, text: `${g}: no own chance written since ${at} (${Math.round(age)} h); ${recent} rows written in the last ${P.driftDays} days without one${byDesign ? `; the rows say why: ${top}` : ""}`, evidence: { newestOurs: at, ageHours: Math.round(age), rowsWithout: recent, statedWhy: top, stated, of: lastRows.length } });
    }
  }
  for (const [g, days] of Object.entries(table)) {
    if (days.length < P.driftMinTrailing + 1) continue;
    const last = days[days.length - 1];
    const trail = days.slice(0, -1).slice(-7);
    // Ours stopped speaking.
    const tsp = median(trail.map((d) => d.speak ?? 0));
    if (tsp >= 0.5 && (last.speak ?? 0) < 0.5 * tsp) flags.push({ kind: "ours stopped speaking", level: "flag", group: g, text: `${g}: ours speaks on ${Math.round((last.speak ?? 0) * 100)}% of ${last.day}'s rows against ${Math.round(tsp * 100)}% before`, evidence: { day: last.day, speak: last.speak, trailing: rd(tsp, 3) } });
    // Divergence jump: ours moved away from the price.
    const td = trail.map((d) => d.dist).filter((x): x is number => x != null);
    if (td.length >= P.driftMinTrailing && last.dist != null) {
      const m = median(td);
      const mad = Math.max(0.01, median(td.map((x) => Math.abs(x - m))));
      if (last.dist > m + 3 * mad) flags.push({ kind: "divergence jump", level: "flag", group: g, text: `${g}: ours is ${last.dist} from the price on ${last.day}'s rows against ${rd(m, 4)} before (3 x MAD ${rd(3 * mad, 4)})`, evidence: { day: last.day, dist: last.dist, trailing: rd(m, 4), mad: rd(mad, 4) } });
    }
    // Format change: a key on nearly every trailing row is missing from the last day, or a new key on half its rows.
    const tRows = trail.reduce((a, d) => a + d.rows, 0);
    const tKeys: Record<string, number> = {};
    for (const d of trail) for (const [k, n] of Object.entries(d.keys)) tKeys[k] = (tKeys[k] ?? 0) + n;
    const gone = Object.entries(tKeys).filter(([k, n]) => n >= 0.9 * tRows && (last.keys[k] ?? 0) === 0).map(([k]) => k);
    const added = Object.entries(last.keys).filter(([k, n]) => !tKeys[k] && n >= 0.5 * last.rows).map(([k]) => k);
    if (gone.length) flags.push({ kind: "format change", level: "flag", group: g, text: `${g}: ${gone.join(", ")} missing from every row of ${last.day} (on 90%+ of the rows before)`, evidence: { day: last.day, gone } });
    if (added.length) flags.push({ kind: "format change", level: "info", group: g, text: `${g}: new on ${last.day}: ${added.join(", ")}`, evidence: { day: last.day, added } });
    // Challenger silent: a fence field that spoke before speaks on no row of the last day.
    for (const f of fenceFields) {
      const before = trail.reduce((a, d) => a + (d.fields[f] ?? 0), 0);
      if (before > 0 && (last.fields[f] ?? 0) === 0) {
        // algo2: a silence its successor or its own "switched off" reason explains is info, not a flag (algo2/silence.ts).
        const ex = explainSilence(f, rows.filter((r) => r.group === g && r.day === last.day));
        flags.push({ kind: "challenger silent", level: ex.level, group: g, field: f, text: `${g}: the registered challenger ${f} spoke on ${before} rows of the ${trail.length} days before ${last.day} and on none of its ${last.rows}${ex.reason ? `; ${ex.reason}` : ""}`, evidence: { day: last.day, before, rows: last.rows, explained: ex.share, reason: ex.reason } });
      }
    }
  }
  // Challenger never spoke: a fence field on crowd rows, registered over a day ago, on none of its group's rows written
  // since the day after its registration (at least 20 rows). A challenger that never writes can never be judged.
  const fset = new Set(fenceFields);
  for (const f of JUDGE_FENCE) {
    if (f.kind || !fset.has(f.field)) continue;
    const from = Date.parse(f.registerId.slice(0, 10)) + DAY_MS;
    if (!(from <= now)) continue;
    const after = rows.filter((r) => r.group === f.group && Date.parse(r.made) >= from);
    if (after.length < 20 || after.some((r) => r.speaks[f.field])) continue;
    const ex = explainSilence(f.field, after);
    flags.push({ kind: "challenger silent", level: ex.level, group: f.group, field: f.field, text: `${f.group}: the registered challenger ${f.field} (${f.registerId}) has spoken on none of the ${after.length} rows written since ${new Date(from).toISOString().slice(0, 10)}${ex.reason ? `; ${ex.reason}` : ""}`, evidence: { never: true, rows: after.length, since: new Date(from).toISOString().slice(0, 10), registerId: f.registerId, explained: ex.share, reason: ex.reason } });
  }
  // Input stamps on each group's newest write day: median hours from the stamp to the write.
  const inputs: Record<string, Record<string, { n: number; medianHours: number | null }>> = {};
  const groups = [...new Set(rows.map((r) => r.group))];
  for (const g of groups) {
    const gr = rows.filter((r) => r.group === g);
    const lastDay = gr.map((r) => r.day).sort().pop();
    const lr = gr.filter((r) => r.day === lastDay);
    const fields = [...new Set(lr.flatMap((r) => Object.keys(r.stamps)))].sort();
    for (const f of fields) {
      const ages = lr.map((r) => (r.stamps[f] ? (Date.parse(r.made) - Date.parse(r.stamps[f] as string)) / H : NaN)).filter((x) => Number.isFinite(x));
      if (!ages.length) continue;
      const m = median(ages);
      (inputs[g] ??= {})[f] = { n: ages.length, medianHours: rd(m, 1) };
      const lim = P.inputStaleHours[f];
      if (lim != null && m > lim) flags.push({ kind: "input stale", level: "flag", group: g, field: f, text: `${g}: ${f} is a median ${rd(m, 1)} h old at the ${lastDay} writes (limit ${lim} h)`, evidence: { day: lastDay, n: ages.length, medianHours: rd(m, 1), limit: lim } });
    }
  }
  return { table, flags, inputs };
}

/** Rows past their due time by more than stuckHours with no grade, by group and due day (counts only: no outcome). */
export type StuckRow = { group: string; due: string; rows: number; oldest: string };
export function stuckFlags(stuck: StuckRow[]): DriftFlag[] {
  const by = new Map<string, StuckRow[]>();
  for (const s of stuck) by.set(s.group, [...(by.get(s.group) ?? []), s]);
  return [...by.entries()].sort().map(([g, ss]) => {
    const n = ss.reduce((a, s) => a + s.rows, 0);
    const days = ss.map((s) => s.due).sort();
    return { kind: "grading stuck" as const, level: "flag" as const, group: g, text: `${g}: ${n} rows past due by over ${P.stuckHours} h with no grade (due ${days[0]}${days.length > 1 ? ` to ${days[days.length - 1]}` : ""})`, evidence: { rows: n, dueDays: ss.map((s) => ({ due: s.due, rows: s.rows })) } };
  });
}

// ------------------------------------------------------------------------------------------- 3. the candidate search
export type Family = "recal" | "shift" | "shrink";
export const FAMILIES: readonly Family[] = ["recal", "shift", "shrink"];

/**
 * Logistic fit of y on [1, logit(o)] (or the intercept alone with the slope fixed at 1 for "shift"): Newton's method
 * with step halving (the log-likelihood never falls), a small ridge, at most 50 steps.
 */
function fitLogit(rs: Row[], slope: boolean): { a: number; b: number } {
  const xs = rs.map((r) => lg(r.o));
  const ll = (a: number, b: number) => rs.reduce((s, r, i) => {
    const z = a + b * xs[i];
    return s + r.y * z - (z > 0 ? z + Math.log1p(Math.exp(-z)) : Math.log1p(Math.exp(z)));
  }, 0);
  let a = 0;
  let b = 1;
  let cur = ll(a, b);
  for (let it = 0; it < 50; it++) {
    let ga = 0, gb = 0, haa = 1e-6, hab = 0, hbb = 1e-6;
    rs.forEach((r, i) => {
      const x = xs[i];
      const p = sg(a + b * x);
      const w = p * (1 - p);
      ga += r.y - p;
      gb += (r.y - p) * x;
      haa += w;
      hab += w * x;
      hbb += w * x * x;
    });
    let da: number, db: number;
    if (slope) {
      const det = haa * hbb - hab * hab;
      if (!(Math.abs(det) > 1e-12)) break;
      da = (hbb * ga - hab * gb) / det;
      db = (haa * gb - hab * ga) / det;
    } else {
      da = ga / haa;
      db = 0;
    }
    let step = 1;
    let next = ll(a + da, b + db);
    while (!(next >= cur - 1e-12) && step > 1e-6) {
      step /= 2;
      next = ll(a + step * da, b + step * db);
    }
    if (!(next >= cur - 1e-12)) break;
    a += step * da;
    b += step * db;
    const moved = Math.max(Math.abs(step * da), Math.abs(step * db));
    cur = next;
    if (moved < 1e-9) break;
  }
  return { a, b };
}

export type Fitted = { family: Family; params: Record<string, number>; apply: (o: number) => number };

/** Fits one family on the training rows (outcomes of the training rows and ours only: never the price). */
export function fitFamily(family: Family, train: Row[]): Fitted {
  if (family === "recal" || family === "shift") {
    const { a, b } = fitLogit(train, family === "recal");
    return { family, params: { a: rd(a, 4) ?? 0, b: rd(b, 4) ?? 1 }, apply: (o) => sg(a + b * lg(o)) };
  }
  const base = mean(train.map((r) => r.y));
  let best = { w: 1, br: Infinity };
  for (const w of P.search.shrinkGrid) {
    const br = mean(train.map((r) => (w * r.o + (1 - w) * base - r.y) ** 2));
    if (br < best.br - 1e-12) best = { w, br };
  }
  return { family, params: { w: best.w, base: rd(base, 4) ?? 0 }, apply: (o) => best.w * o + (1 - best.w) * base };
}

/** Standard normal upper tail (Abramowitz-Stegun 7.1.26). */
export function upperTail(t: number): number {
  const z = t / Math.SQRT2;
  const x = Math.abs(z);
  const k = 1 / (1 + 0.3275911 * x);
  const erfc = k * (0.254829592 + k * (-0.284496736 + k * (1.421413741 + k * (-1.453152027 + k * 1.061405429)))) * Math.exp(-x * x);
  return z >= 0 ? erfc / 2 : 1 - erfc / 2;
}

function lnGamma(x: number): number {
  const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let y = x;
  const tmp = x + 5.5 - (x + 0.5) * Math.log(x + 5.5);
  let ser = 1.000000000190015;
  for (const k of c) ser += k / ++y;
  return -tmp + Math.log((2.5066282746310005 * ser) / x);
}

/** Regularised incomplete beta I_x(a, b) (continued fraction, Numerical Recipes betacf). */
function incBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  const cf = (xx: number, aa: number, bb: number) => {
    let c = 1, d = 1 - ((aa + bb) * xx) / (aa + 1);
    if (Math.abs(d) < 1e-300) d = 1e-300;
    d = 1 / d;
    let h = d;
    for (let m = 1; m <= 300; m++) {
      const m2 = 2 * m;
      let aa2 = (m * (bb - m) * xx) / ((aa - 1 + m2) * (aa + m2));
      d = 1 + aa2 * d; if (Math.abs(d) < 1e-300) d = 1e-300;
      c = 1 + aa2 / c; if (Math.abs(c) < 1e-300) c = 1e-300;
      d = 1 / d; h *= d * c;
      aa2 = (-(aa + m) * (aa + bb + m) * xx) / ((aa + m2) * (aa + 1 + m2));
      d = 1 + aa2 * d; if (Math.abs(d) < 1e-300) d = 1e-300;
      c = 1 + aa2 / c; if (Math.abs(c) < 1e-300) c = 1e-300;
      d = 1 / d;
      const del = d * c;
      h *= del;
      if (Math.abs(del - 1) < 3e-14) break;
    }
    return h;
  };
  return x < (a + 1) / (a + b + 2) ? (bt * cf(x, a, b)) / a : 1 - (bt * cf(1 - x, b, a)) / b;
}

/**
 * Student-t upper tail with `df` degrees of freedom. A t clustered by due day has about (days - 1) degrees of freedom;
 * with five to ten held-out days the normal tail would be far too small (t 4 on 5 days: normal 3e-5, Student 0.008).
 */
export function studentUpper(t: number, df: number): number {
  if (!Number.isFinite(df) || df <= 0) return 1;
  const x = df / (df + t * t);
  const half = 0.5 * incBeta(x, df / 2, 0.5);
  return t >= 0 ? half : 1 - half;
}

/** Benjamini-Hochberg adjusted p for `ps`, with `extra` further hypotheses at p = 1 (the register's untried cells). */
export function bhAdjust(ps: number[], extra = 0): number[] {
  const m = ps.length + extra;
  const order = ps.map((p, i) => [p, i] as const).sort((a, b) => a[0] - b[0]);
  const adj = new Array(ps.length).fill(1);
  let run = 1;
  for (let j = order.length - 1; j >= 0; j--) {
    run = Math.min(run, (order[j][0] * m) / (j + 1));
    adj[order[j][1]] = Math.min(1, run);
  }
  return adj;
}

export type Try = {
  key: string; family: Family; group: string; dim: string; cell: string; params: Record<string, number>;
  trainRows: number; trainDays: number; testRows: number; testDays: number; splitDay: string;
  trainGain: number | null; testGain: number | null; testT: number | null; testGapToPrice: number | null; p: number; bh?: number;
  coveredBy: string | null; worthALook: boolean; clearsRegisterBar?: boolean;
  /** Reported only (not part of the registered bar): the held-out gain above 0 on both halves of the held-out due days. */
  testHalvesPositive: boolean;
};

export function coveredBy(family: Family, group: string, dim: string): string | null {
  for (const c of REGISTERED_COVERS) {
    if (!c.families.includes(family)) continue;
    if (c.group !== "*" && c.group !== group) continue;
    if (c.dim === "*" || c.dim === dim) return c.registerId;
  }
  return null;
}

/**
 * algo4 (register 2026-12-27-algo4-search-skips-repeats-read): asked before a fitted candidate is scored on its held-out
 * days, with its training rows only; a returned reason skips it (algo4/search.ts). Without one the search is algo1's.
 */
export type Skip = { reason: string; kind: "registered" | "proposed" | "rule member" | "another idea"; corr: number | null };
export type RepeatCheck = (c: { key: string; fitted: Fitted; group: string; dim: string; cell: string; train: Row[]; groupTrain: Row[]; trainId: string }) => Skip | null;

/** Brier gain of the candidate over ours (ours minus candidate, positive = candidate better), clustered by due day. */
function gainOf(rs: Row[], f: (o: number) => number) {
  const byDay = new Map<string, number[]>();
  for (const r of rs) byDay.set(r.day, [...(byDay.get(r.day) ?? []), (r.o - r.y) ** 2 - (f(r.o) - r.y) ** 2]);
  return clustered(byDay);
}

/**
 * The night's tries, at most maxTriesPerNight, on price-free cells only: each group's whole rows, then its stats or
 * stations, then its hours-left and write-hour bands, largest first. The split is by due day: the earlier trainShare of
 * the cell's due days fit, the rest score. `priorPs` are the p of every try of every stored night (BH over all of them).
 */
export function searchCandidates(rows: Row[], opts: { registerCount: number; priorPs?: number[]; maxTries?: number; repeat?: RepeatCheck } ): { tries: Try[]; repeats: Array<Skip & { key: string }>; skipped: number; m: number; thin: Array<{ group: string; dim: string; cell: string; trainRows: number; testRows: number; testDays: number }> } {
  const S = P.search;
  const cap = opts.maxTries ?? S.maxTriesPerNight;
  const cand: Array<{ group: string; dim: string; cell: string; rs: Row[] }> = [];
  for (const g of [...new Set(rows.map((r) => r.g))].sort()) {
    const gr = rows.filter((r) => r.g === g);
    for (const d of DIMS.filter((x) => x.priceFree)) {
      const by = new Map<string, Row[]>();
      for (const r of gr) {
        const k = d.key(r);
        if (k != null) by.set(k, [...(by.get(k) ?? []), r]);
      }
      for (const [k, rs] of by) cand.push({ group: g, dim: d.dim, cell: k, rs });
    }
  }
  const order = ["all", "sub", "lead", "hour"];
  cand.sort((a, b) => order.indexOf(a.dim) - order.indexOf(b.dim) || b.rs.length - a.rs.length || a.group.localeCompare(b.group) || a.cell.localeCompare(b.cell));
  const tries: Try[] = [];
  const repeats: Array<Skip & { key: string }> = [];
  let skipped = 0;
  const thin: Array<{ group: string; dim: string; cell: string; trainRows: number; testRows: number; testDays: number }> = [];
  for (const c of cand) {
    const days = [...new Set(c.rs.map((r) => r.day))].sort();
    const cut = Math.max(1, Math.floor(days.length * S.trainShare));
    const trainDays = new Set(days.slice(0, cut));
    const train = c.rs.filter((r) => trainDays.has(r.day));
    const test = c.rs.filter((r) => !trainDays.has(r.day));
    const testDays = days.length - cut;
    if (train.length < S.minTrainRows || test.length < S.minTestRows || testDays < S.minTestDays) {
      skipped++;
      thin.push({ group: c.group, dim: c.dim, cell: c.cell, trainRows: train.length, testRows: test.length, testDays });
      continue;
    }
    for (const fam of FAMILIES) {
      if (tries.length >= cap) {
        skipped++;
        continue;
      }
      const f = fitFamily(fam, train);
      const key = `${fam}|${c.group}|${c.dim}|${c.cell}`;
      const again = opts.repeat?.({ key, fitted: f, group: c.group, dim: c.dim, cell: c.cell, train, groupTrain: rows.filter((r) => r.g === c.group && trainDays.has(r.day)), trainId: [...trainDays].join() });
      if (again) {
        repeats.push({ key, ...again });
        continue;
      }
      const tr = gainOf(train, f.apply);
      const te = gainOf(test, f.apply);
      const tePrice = mean(test.map((r) => (f.apply(r.o) - r.y) ** 2 - (r.p - r.y) ** 2));
      const t = te?.t ?? null;
      const p = t == null || !te ? 1 : studentUpper(t, te.days - 1);
      const cov = coveredBy(fam, c.group, c.dim);
      const tDays = days.slice(cut);
      const hh = Math.floor(tDays.length / 2);
      const h1 = new Set(tDays.slice(0, hh));
      const g1 = gainOf(test.filter((r) => h1.has(r.day)), f.apply);
      const g2 = gainOf(test.filter((r) => !h1.has(r.day)), f.apply);
      tries.push({
        key, family: fam, group: c.group, dim: c.dim, cell: c.cell, params: f.params,
        trainRows: train.length, trainDays: cut, testRows: test.length, testDays, splitDay: days[cut],
        trainGain: tr ? rd(tr.m, 5) : null, testGain: te ? rd(te.m, 5) : null, testT: t != null ? rd(t, 2) : null, testGapToPrice: rd(tePrice, 4), p: rd(p, 6) ?? 1,
        coveredBy: cov, worthALook: (te?.m ?? 0) > 0 && (t ?? 0) >= S.lookT && (tr?.m ?? 0) > 0,
        testHalvesPositive: (g1?.m ?? 0) > 0 && (g2?.m ?? 0) > 0,
      });
    }
  }
  const prior = opts.priorPs ?? [];
  const all = [...prior, ...tries.map((x) => x.p)];
  const adj = bhAdjust(all, opts.registerCount);
  tries.forEach((x, i) => {
    x.bh = rd(adj[prior.length + i], 6) ?? 1;
    x.clearsRegisterBar = x.worthALook && (x.bh ?? 1) <= S.q;
  });
  return { tries, repeats, skipped, m: all.length + opts.registerCount, thin };
}

export type Proposal = { key: string; family: Family; group: string; dim: string; cell: string; rule: string; params: Record<string, number>; evidence: Record<string, unknown>; expected: string; coveredBy: string | null; status: "proposed" };

const pct = (x: number | null) => (x == null ? "n/a" : x.toFixed(4));

/** Proposals: the tries worth a look, with a rule in words and an expected answer written before any forward row. */
export function proposals(tries: Try[]): Proposal[] {
  return tries.filter((x) => x.worthALook).map((x) => {
    const where = x.dim === "all" ? `every ${x.group} row` : `${x.group} rows with ${x.dim === "sub" ? (x.group === "Props" ? "stat" : "station") : x.dim === "lead" ? "hours left" : "write hour (UTC)"} ${x.cell}`;
    const rule = x.family === "recal" ? `on ${where}: p' = sigmoid(${x.params.a} + ${x.params.b} logit(ours))`
      : x.family === "shift" ? `on ${where}: p' = sigmoid(logit(ours) + ${x.params.a})`
      : `on ${where}: p' = ${x.params.w} ours + ${rd(1 - x.params.w, 2)} x ${x.params.base}`;
    const half = x.testGain != null ? x.testGain / 2 : null;
    const expected = x.coveredBy
      ? `Already registered as ${x.coveredBy}: not proposed again; that entry's own expected answer and judge date stand.`
      : `If registered forward with these parameters frozen: PASSES against ours (mean gain between ${pct(half)} and ${pct(x.testGain)} a row, t >= 2, both halves above 0) is the likeliest single answer, because history shrinks forward (the held-out gain was ${pct(x.testGain)}, t ${x.testT}); DID NOT PASS is close behind; against the price (reported only): THE PRICE BETTER (held-out gap to the price ${pct(x.testGapToPrice)}).`;
    return {
      key: x.key, family: x.family, group: x.group, dim: x.dim, cell: x.cell, rule, params: x.params,
      evidence: { trainRows: x.trainRows, trainDays: x.trainDays, testRows: x.testRows, testDays: x.testDays, splitDay: x.splitDay, trainGain: x.trainGain, testGain: x.testGain, testT: x.testT, p: x.p, bh: x.bh, clearsRegisterBar: x.clearsRegisterBar, testGapToPrice: x.testGapToPrice },
      expected, coveredBy: x.coveredBy, status: "proposed" as const,
    };
  });
}

// ------------------------------------------------------------------------------------------- 4. self-awareness
// Owner 12-26 (night): the engine keeps (a) a record of its own past proposals and how each fared, (b) an uncertainty on
// every estimate, (c) a model of where it is weak or blind, (d) an attention plan saying what to examine next and why.
// In the engineering sense only: these are tables and rules, read and grown round by round. It still only proposes.

/** A stored proposal as the engine kept it: its parameters frozen on the night it was first made. */
export type StoredProposal = { key: string; family: Family; group: string; dim: string; cell: string; params: Record<string, number>; firstNight: string; registeredAs?: string | null };

export function applyFrozen(family: Family, params: Record<string, number>): (o: number) => number {
  if (family === "recal") return (o) => sg(params.a + params.b * lg(o));
  if (family === "shift") return (o) => sg(lg(o) + params.a);
  return (o) => params.w * o + (1 - params.w) * params.base;
}

export function inCell(r: Row, group: string, dim: string, cell: string): boolean {
  if (r.g !== group) return false;
  const d = DIMS.find((x) => x.dim === dim);
  return !!d && d.key(r) === cell;
}

export type TrackEntry = { key: string; firstNight: string; registeredAs: string | null; n: number; days: number; gain: number | null; t: number | null; ci95: [number | null, number | null] | null; status: "too few since" | "holding" | "fading" };

/**
 * (a) The track record: each stored proposal scored with its FROZEN parameters on rows due after the night it was first
 * made (rows it could not have seen), against ours. Under 5 due days or 50 rows: "too few since". A registered
 * proposal's verdict is the register's, at its judge date; this is the engine's own early reading, never a verdict.
 */
export function trackRecord(rows: Row[], stored: StoredProposal[]): TrackEntry[] {
  return stored.map((p) => {
    const f = applyFrozen(p.family, p.params);
    const after = rows.filter((r) => r.day > p.firstNight && inCell(r, p.group, p.dim, p.cell));
    const c = gainOf(after, f);
    const days = new Set(after.map((r) => r.day)).size;
    const enough = after.length >= 50 && days >= 5 && c != null;
    return {
      key: p.key, firstNight: p.firstNight, registeredAs: p.registeredAs ?? null, n: after.length, days,
      gain: c ? rd(c.m, 5) : null, t: c?.t != null ? rd(c.t, 2) : null, ci95: c ? [rd(c.m - 1.96 * c.se, 5), rd(c.m + 1.96 * c.se, 5)] : null,
      status: !enough ? "too few since" : (c!.m > 0 ? "holding" : "fading"),
    };
  });
}

export type BlindSpot = { kind: "thin data" | "too few held-out days" | "no own chance" | "fenced until judge date" | "silent input" | "grading stuck" | "waiting for grades"; where: string; why: string; size: number };

/** (c) Where the engine cannot see, or sees too little to trust a reading. */
export function blindSpots(input: { rows: Row[]; cells: Cell[]; waiting: Record<string, number>; flags: DriftFlag[]; thin: Array<{ group: string; dim: string; cell: string; testRows: number; testDays: number }>; newestOurs: Record<string, string | null>; night: string }): BlindSpot[] {
  const out: BlindSpot[] = [];
  const scored = new Map<string, number>();
  for (const r of input.rows) scored.set(r.g, (scored.get(r.g) ?? 0) + 1);
  for (const [g, at] of Object.entries(input.newestOurs).sort()) if (!at) out.push({ kind: "no own chance", where: g, why: "the group has never carried a chance of our own: nothing to score or improve", size: 0 });
  for (const [g, n] of [...scored.entries()].sort()) if (n < 100) out.push({ kind: "thin data", where: g, why: `${n} scored rows: below the 100 a group needs for its cuts`, size: n });
  for (const c of input.cells) if (c.dim === "sub" && c.ci95 && c.ci95[0] != null && c.ci95[1] != null && c.ci95[1] - c.ci95[0] > 0.05) out.push({ kind: "thin data", where: c.key, why: `gap ${c.gap} with a 95% interval ${c.ci95[0]} to ${c.ci95[1]}: too wide to rank`, size: c.n });
  const thinBy = new Map<string, number>();
  for (const t of input.thin) thinBy.set(t.group, (thinBy.get(t.group) ?? 0) + 1);
  for (const [g, k] of [...thinBy.entries()].sort()) out.push({ kind: "too few held-out days", where: g, why: `${k} candidate cells skipped (under ${P.search.minTestDays} held-out due days or ${P.search.minTestRows} rows)`, size: k });
  for (const f of JUDGE_FENCE) if (f.judgeOn > input.night) out.push({ kind: "fenced until judge date", where: `${f.group} ${f.field}`, why: `${f.registerId}: not scored before ${f.judgeOn} by rule`, size: 0 });
  for (const f of input.flags.filter((x) => x.level === "flag")) {
    if (f.kind === "grading stuck") out.push({ kind: "grading stuck", where: f.group, why: f.text, size: Number(f.evidence.rows ?? 0) });
    else if (f.kind === "writer silent" || f.kind === "challenger silent" || f.kind === "input stale" || f.kind === "ours stopped speaking") out.push({ kind: "silent input", where: `${f.group}${f.field ? ` ${f.field}` : ""}`, why: f.text, size: 0 });
  }
  for (const [g, n] of Object.entries(input.waiting).sort()) if (n > 0) out.push({ kind: "waiting for grades", where: g, why: `${n} first rows written and not yet graded`, size: n });
  return out;
}

export type Attention = { rank: number; look: string; why: string; from: "track record" | "blind spot" | "weakness" };

/**
 * (d) The attention plan: what the next night or round should examine first, and why. Rules, in order: a proposal
 * fading on rows it never saw (the engine may be fooling itself); a silent input or stuck grading (a blind spot that
 * stops a test from being judged); the weakness with the most Brier lost whose interval excludes 0 and that no proposal
 * or registered entry covers; a thin cell with a large gap (wait for data, do not act). At most five.
 */
export function attentionPlan(track: TrackEntry[], blind: BlindSpot[], cs: Cell[], props: Proposal[]): Attention[] {
  const out: Array<Omit<Attention, "rank">> = [];
  for (const t of track.filter((x) => x.status === "fading")) out.push({ look: `proposal ${t.key}`, why: `fading on ${t.n} rows due after ${t.firstNight} (gain ${t.gain}, t ${t.t}): its history result may not hold`, from: "track record" });
  // Stuck grades first (they stop every score), then silent registered challengers (they stop a judge date), then writers.
  const pri = (x: BlindSpot) => (x.kind === "grading stuck" ? 0 : / \S+$/.test(x.where) && x.where.includes(" ours") ? 1 : 2);
  const firstOf = [0, 1, 2].map((k) => blind.filter((x) => (x.kind === "silent input" || x.kind === "grading stuck") && pri(x) === k).sort((x, y) => y.size - x.size)[0]).filter((x): x is BlindSpot => !!x);
  for (const b of firstOf.slice(0, 2)) out.push({ look: `${b.kind}: ${b.where}`, why: b.why, from: "blind spot" });
  const covered = new Set(props.map((p) => `${p.group}|${p.dim}|${p.cell}`));
  const open = cs.filter((c) => c.dim !== "all" && (c.lost ?? 0) > 0 && c.ci95?.[0] != null && (c.ci95[0] as number) > 0 && !covered.has(c.key)).sort((a, b) => (b.lost ?? 0) - (a.lost ?? 0))[0];
  if (open) out.push({ look: `cell ${open.key}`, why: `the largest loss to the price no proposal covers (Brier lost ${open.lost}, gap ${open.gap}, 95% ${open.ci95?.[0]} to ${open.ci95?.[1]})${open.dim === "price" || open.dim === "side" ? "; a price-chosen cut: look for the price-free cause" : ""}`, from: "weakness" });
  const wide = blind.find((b) => b.kind === "thin data" && b.where.includes("|"));
  if (wide) out.push({ look: `wait: ${wide.where}`, why: `${wide.why}; more graded rows before any reading`, from: "blind spot" });
  return out.slice(0, 5).map((a, i) => ({ ...a, rank: i + 1 }));
}

/** The whole night's summary, from the graded first rows and the drift rows. Pure: `now` and the counts are handed in. */
export function nightSummary(input: { board: BoardRow[]; drift: DriftRow[]; newestOurs: Record<string, string | null>; now: number; registerCount: number; priorPs?: number[]; fenceFields: readonly string[]; stuck?: StuckRow[]; stored?: StoredProposal[]; repeat?: RepeatCheck }) {
  const { rows, waiting } = scoredRows(input.board);
  const cs = cells(rows);
  const dw = driftWatch(input.drift, input.now, input.newestOurs, input.fenceFields);
  dw.flags.push(...stuckFlags(input.stuck ?? []));
  const search = searchCandidates(rows, { registerCount: input.registerCount, priorPs: input.priorPs, repeat: input.repeat });
  const props = proposals(search.tries);
  const groups = [...new Set(rows.map((r) => r.g))].sort();
  const calib: Record<string, ReturnType<typeof calibration>> = {};
  for (const g of groups) {
    const gr = rows.filter((r) => r.g === g);
    if (gr.length >= 100) calib[g] = calibration(gr);
  }
  return {
    version: P.version,
    registerId: P.registerId,
    night: new Date(input.now).toISOString().slice(0, 10),
    at: new Date(input.now).toISOString(),
    rule: "first made crowd row per subject, graded yes or no, 0 < price < 1; ours = the shown chance only; t clustered by due UTC day; candidates price-free, split by due day",
    scored: Object.fromEntries(groups.map((g) => [g, rows.filter((r) => r.g === g).length])),
    waiting,
    gapTable: cs.filter((c) => c.dim === "all" || c.dim === "sub" || c.n >= 100),
    calibration: calib,
    weaknesses: rankWeaknesses(cs, dw.flags),
    drift: { flags: dw.flags, inputs: dw.inputs, days: Object.fromEntries(Object.entries(dw.table).map(([g, ds]) => [g, ds.map((d) => ({ day: d.day, rows: d.rows, speak: d.speak, dist: d.dist, fields: d.fields }))])) },
    search: { tries: search.tries.length, repeats: search.repeats, skipped: search.skipped, m: search.m, worthALook: search.tries.filter((x) => x.worthALook).length, clearsRegisterBar: search.tries.filter((x) => x.clearsRegisterBar).length, list: search.tries },
    proposals: props,
    self: (() => {
      const night = new Date(input.now).toISOString().slice(0, 10);
      const track = trackRecord(rows, input.stored ?? []);
      const blind = blindSpots({ rows, cells: cs, waiting, flags: dw.flags, thin: search.thin, newestOurs: input.newestOurs, night });
      return { trackRecord: track, blindSpots: blind, attention: attentionPlan(track, blind, cs, props) };
    })(),
  };
}

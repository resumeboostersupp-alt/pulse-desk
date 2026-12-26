// audit27 (register 2026-12-26-audit27-weather-trace, focus G4 and G1): the Weather board and its ledger rows traced
// end to end, each figure re-derived from its own stated definition. Pure; weather-trace.server.ts reads the store.
//
//   (A) a written row's chances: oursRaw is bucketChance(range, [ensemble], 2.5) and ours bucketChance(range, [centre],
//       spread) (weather.functions.ts readCity), one ensemble, one centre and one spread for every row of a city's station
//       day in one write. Neither the centre nor the spread is written, so each is solved from the group's own rows; a
//       row agrees when its stored figure is within ROW_TOL of the re-derived one. Per city and write, the shift (centre
//       minus ensemble) and the spread are compared across its station days: the board has one of each a city.
//   (B) a graded row's hit against the settled reading Kalshi gave (outcome.value) and the row's own range (strikeHolds).
//   (C) the Weather pair the Record page shows (ledger-sql.ts crowdPaired) recomputed from the rows, and the same pair
//       over each contract's last write only (the page counts a contract once a write day).
//   (D) the stored board (kv page:weather) against its kept inputs (kv weather-board-inputs): shift, spread, sample and
//       within2 from the kept misses, each day's ensemble and centre from the kept forecast, compared only where the kept
//       copy's read time equals the time the board says it used; every shown row's chances from those.
import { brier, bucketChance, DAY_AHEAD_SPREAD, strikeHolds, type Strike } from "../events.ts";

/** A stored figure agrees with its re-derived one within this (the board's chances are written unrounded). */
export const ROW_TOL = 0.0005;
/** The board's own figures, recomputed from the same inputs, must match to this. */
export const BOARD_TOL = 1e-9;
/** Shift and spread compared across a city's station days in one write, in °F. */
export const DAY_TOL = 0.01;

/**
 * A Kalshi temperature range from its label: "A° to B°" covers whole degrees A to B; "X° or above" X and up; "X° or
 * below" X and down. The strike is written the exchange's way (greater: reading > floor; less: reading < cap), so
 * bucketChance and strikeHolds read it as the board does. null for anything else.
 */
export function strikeOfLabel(label: unknown): Strike | null {
  const s = String(label ?? "").replace(/\*\*/g, "").trim();
  let m = /^(-?\d+)°?\s*(?:to|-)\s*(-?\d+)°?$/.exec(s);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    return a <= b ? { type: "between", floor: a, cap: b } : null;
  }
  m = /^(-?\d+)°?\s*or (above|higher|more)$/i.exec(s);
  if (m) return { type: "greater", floor: Number(m[1]) - 1, cap: null };
  m = /^(-?\d+)°?\s*or (below|lower|less)$/i.exec(s);
  if (m) return { type: "less", floor: null, cap: Number(m[1]) + 1 };
  return null;
}

/** The same range as a strike the board stored, when both say the same whole degrees. */
export function sameRange(a: Strike | null, b: Strike | null): boolean {
  if (!a || !b) return false;
  const holds = (s: Strike) => [-200, ...Array.from({ length: 301 }, (_, i) => i - 100), 200].map((r) => strikeHolds(s, r));
  const x = holds(a);
  const y = holds(b);
  return x.every((v, i) => v != null && v === y[i]);
}

type Pt = { strike: Strike; p: number };

const worst = (pts: Pt[], centre: number, spread: number) => Math.max(...pts.map((x) => Math.abs((bucketChance(x.strike, [centre], spread) ?? NaN) - x.p)));
const sse = (pts: Pt[], centre: number, spread: number) => pts.reduce((a, x) => a + ((bucketChance(x.strike, [centre], spread) ?? 9) - x.p) ** 2, 0);

/**
 * The centre (and, unless `spread` is given, the spread, at least 1) that best re-derive the points, by a grid and then
 * Levenberg-Marquardt on the squared misses. Returns the fit and its largest miss.
 */
export function fitNormal(pts: Pt[], spread?: number, around?: number): { centre: number; spread: number; worst: number } | null {
  if (!pts.length) return null;
  const fixed = spread != null;
  let best = { c: 50, s: fixed ? spread! : 3, e: Infinity };
  // A corrected centre is searched within 20 °F of the group's own ensemble (station shifts are a few degrees).
  const [lo, hi] = around != null && Number.isFinite(around) ? [Math.floor(around) - 20, Math.ceil(around) + 20] : [-60, 130];
  for (let c = lo; c <= hi; c += 0.5) {
    for (let s = fixed ? spread! : 1; s <= (fixed ? spread! : 12); s += 0.25) {
      const e = sse(pts, c, s);
      if (e < best.e) best = { c, s, e };
    }
  }
  // Then Levenberg-Marquardt on the squared misses, from the grid's best (numerical derivatives; the spread kept >= 1).
  const res = (c: number, sp: number) => pts.map((x) => (bucketChance(x.strike, [c], sp) ?? 9) - x.p);
  let lambda = 1e-3;
  for (let it = 0; it < 100 && best.e > 1e-24; it++) {
    const r = res(best.c, best.s);
    const h = 1e-6;
    const rc = res(best.c + h, best.s).map((v, i) => (v - r[i]) / h);
    const rs = fixed ? null : res(best.c, best.s + h).map((v, i) => (v - r[i]) / h);
    const a11 = rc.reduce((a, v) => a + v * v, 0);
    const g1 = rc.reduce((a, v, i) => a + v * r[i], 0);
    let dc: number;
    let ds = 0;
    if (!rs) dc = -g1 / (a11 * (1 + lambda) || 1);
    else {
      const a22 = rs.reduce((a, v) => a + v * v, 0);
      const a12 = rc.reduce((a, v, i) => a + v * rs[i], 0);
      const g2 = rs.reduce((a, v, i) => a + v * r[i], 0);
      const m11 = a11 * (1 + lambda);
      const m22 = a22 * (1 + lambda);
      const det = m11 * m22 - a12 * a12;
      if (!(Math.abs(det) > 0)) break;
      dc = (-g1 * m22 + g2 * a12) / det;
      ds = (-g2 * m11 + g1 * a12) / det;
    }
    const c = best.c + dc;
    const sp = fixed ? best.s : Math.max(1, best.s + ds);
    const e = sse(pts, c, sp);
    if (e < best.e) {
      const small = Math.abs(dc) < 1e-12 && Math.abs(ds) < 1e-12;
      best = { c, s: sp, e };
      lambda = Math.max(1e-9, lambda / 10);
      if (small) break;
    } else {
      lambda *= 10;
      if (lambda > 1e12) break;
    }
  }
  return { centre: best.c, spread: best.s, worst: worst(pts, best.c, best.s) };
}

export type LedgerRow = { subject: string; madeAt: string; title: string; label: string; quoted: number | null; ours: number | null; oursRaw: number | null; correctedBy: string | null; hit: boolean | null; value: number | null; graded: boolean };

/** "Chicago Midway high, 2026-12-27" -> city "Chicago Midway high", day "2026-12-27". */
export function cityDay(title: string): { city: string; day: string } | null {
  const m = /^(.*), (\d{4}-\d{2}-\d{2})$/.exec(title);
  return m ? { city: m[1], day: m[2] } : null;
}

export type GroupFit = { write: string; city: string; day: string; rows: number; corrected: boolean; ensemble: number | null; centre: number | null; spread: number | null; rawWorst: number | null; oursWorst: number | null; identifiable: boolean; /** The settled reading, when a row of the group holds one. */ value: number | null; /** The centre a normal curve fitted to the written prices puts the day at (descriptive), when settled. */ crowdCentre: number | null };

/** (A) Every write's city-day groups, fitted. Groups of one row cannot pin a centre: counted, not judged. */
export function ledgerFits(rows: readonly LedgerRow[]) {
  const groups = new Map<string, LedgerRow[]>();
  let unparsed = 0;
  for (const r of rows) {
    const cd = cityDay(r.title);
    if (!cd || !strikeOfLabel(r.label)) {
      unparsed += 1;
      continue;
    }
    const k = `${r.madeAt.slice(0, 19)}|${r.title}`;
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(r);
  }
  const fits: GroupFit[] = [];
  const misses: Array<{ subject: string; write: string; label: string; field: "ours" | "oursRaw"; stored: number; derived: number }> = [];
  let rawAgree = 0, rawJudged = 0, oursAgree = 0, oursJudged = 0;
  for (const [k, g] of groups) {
    const [write, title] = k.split("|");
    const cd = cityDay(title)!;
    const raw = g.filter((r) => r.oursRaw != null).map((r) => ({ r, strike: strikeOfLabel(r.label)!, p: r.oursRaw! }));
    const corrected = g.some((r) => r.correctedBy != null);
    const ours = g.filter((r) => r.ours != null).map((r) => ({ r, strike: strikeOfLabel(r.label)!, p: r.ours! }));
    const identifiable = raw.length >= 2 && ours.length >= 2;
    const rf = raw.length ? fitNormal(raw, DAY_AHEAD_SPREAD) : null;
    // Uncorrected rows: ours is the raw chance (the scored model needs a station record).
    const of = corrected ? (ours.length ? fitNormal(ours, undefined, rf?.centre) : null) : rf;
    const value = g.find((r) => r.value != null && Number.isFinite(r.value))?.value ?? null;
    const priced = g.filter((r) => r.quoted != null).map((r) => ({ strike: strikeOfLabel(r.label)!, p: r.quoted! }));
    const cf = value != null && priced.length >= 2 ? fitNormal(priced, undefined, rf?.centre) : null;
    fits.push({ write, city: cd.city, day: cd.day, rows: g.length, corrected, ensemble: rf?.centre ?? null, centre: of?.centre ?? null, spread: of?.spread ?? null, rawWorst: rf?.worst ?? null, oursWorst: of ? worst(ours, of.centre, of.spread) : null, identifiable, value, crowdCentre: cf?.centre ?? null });
    if (!identifiable) continue;
    for (const x of raw) {
      rawJudged += 1;
      const d = bucketChance(x.strike, [rf!.centre], DAY_AHEAD_SPREAD)!;
      if (Math.abs(d - x.p) <= ROW_TOL) rawAgree += 1;
      else misses.push({ subject: x.r.subject, write, label: x.r.label, field: "oursRaw", stored: x.p, derived: d });
    }
    for (const x of ours) {
      oursJudged += 1;
      const d = bucketChance(x.strike, [of!.centre], of!.spread)!;
      if (Math.abs(d - x.p) <= ROW_TOL) oursAgree += 1;
      else misses.push({ subject: x.r.subject, write, label: x.r.label, field: "ours", stored: x.p, derived: d });
    }
  }
  // Per city and write: one shift and one spread across its station days.
  const byCity = new Map<string, GroupFit[]>();
  for (const f of fits) if (f.identifiable && f.corrected) (byCity.get(`${f.write}|${f.city}`) ?? byCity.set(`${f.write}|${f.city}`, []).get(`${f.write}|${f.city}`)!).push(f);
  let cityWrites = 0, cityAgree = 0;
  const cityMisses: Array<{ write: string; city: string; shifts: number[]; spreads: number[] }> = [];
  for (const [k, fs] of byCity) {
    if (fs.length < 2) continue;
    cityWrites += 1;
    const shifts = fs.map((f) => f.centre! - f.ensemble!);
    const spreads = fs.map((f) => f.spread!);
    const spanOf = (xs: number[]) => Math.max(...xs) - Math.min(...xs);
    if (spanOf(shifts) <= DAY_TOL && spanOf(spreads) <= DAY_TOL) cityAgree += 1;
    else cityMisses.push({ write: k.split("|")[0], city: k.split("|")[1], shifts: shifts.map((x) => Math.round(x * 1000) / 1000), spreads: spreads.map((x) => Math.round(x * 1000) / 1000) });
  }
  // Beside the registered checks (descriptive, G1): on settled city-days, the reading against our centre, the raw
  // ensemble and the centre the written prices imply, each city-day's last write only.
  const lastOf = new Map<string, GroupFit>();
  for (const f of fits) if (f.identifiable && f.value != null && f.centre != null && (!lastOf.has(`${f.city}|${f.day}`) || lastOf.get(`${f.city}|${f.day}`)!.write < f.write)) lastOf.set(`${f.city}|${f.day}`, f);
  const settled = [...lastOf.values()];
  const missOf = (pick: (f: GroupFit) => number | null) => {
    const xs = settled.map((f) => (pick(f) == null ? null : f.value! - pick(f)!)).filter((x): x is number => x != null);
    return xs.length ? { n: xs.length, meanSigned: xs.reduce((a, b) => a + b, 0) / xs.length, meanAbs: xs.reduce((a, b) => a + Math.abs(b), 0) / xs.length } : { n: 0, meanSigned: null, meanAbs: null };
  };
  const centreMiss = { cityDays: settled.length, ours: missOf((f) => f.centre), ensemble: missOf((f) => f.ensemble), price: missOf((f) => f.crowdCentre), note: "reading minus centre, °F, each settled city-day's last write; price = a normal curve fitted to the written prices (descriptive, not registered)" };
  const largest = (field: "ours" | "oursRaw") => misses.filter((m) => m.field === field).reduce((a, m) => Math.max(a, Math.abs(m.stored - m.derived)), 0);
  return {
    rows: rows.length,
    unparsed,
    groups: groups.size,
    notIdentifiable: fits.filter((f) => !f.identifiable).length,
    oursRaw: { judged: rawJudged, agree: rawAgree, largestMiss: largest("oursRaw") },
    ours: { judged: oursJudged, agree: oursAgree, largestMiss: largest("ours") },
    cityDays: { compared: cityWrites, agree: cityAgree, differ: cityMisses.slice(0, 20) },
    centreMiss,
    misses: misses.slice(0, 20),
    fits,
  };
}

/** (B) A graded row's hit against its own range and the settled reading. */
export function gradeCheck(rows: readonly LedgerRow[]) {
  const graded = rows.filter((r) => r.graded);
  const decided = graded.filter((r) => r.hit != null);
  const withValue = decided.filter((r) => r.value != null && Number.isFinite(r.value));
  const wrong: Array<{ subject: string; label: string; value: number; hit: boolean; rule: boolean | null }> = [];
  let agree = 0;
  for (const r of withValue) {
    const rule = strikeHolds(strikeOfLabel(r.label) ?? { type: null, floor: null, cap: null }, r.value!);
    if (rule === r.hit) agree += 1;
    else wrong.push({ subject: r.subject, label: r.label, value: r.value!, hit: r.hit!, rule });
  }
  return { graded: graded.length, voided: graded.length - decided.length, decided: decided.length, withValue: withValue.length, withoutValue: decided.length - withValue.length, agree, disagree: wrong.length, wrong: wrong.slice(0, 20) };
}

/** (C) The Brier pair over the scored rows, all writes and each contract's last write only. */
export function scorePair(rows: readonly LedgerRow[]) {
  const scored = rows.filter((r) => r.hit != null && r.quoted != null && r.ours != null);
  const pair = (xs: readonly LedgerRow[]) => (xs.length ? { n: xs.length, crowd: xs.reduce((a, r) => a + brier(r.quoted!, r.hit!), 0) / xs.length, ours: xs.reduce((a, r) => a + brier(r.ours!, r.hit!), 0) / xs.length } : { n: 0, crowd: null, ours: null });
  const last = new Map<string, LedgerRow>();
  for (const r of scored) {
    const had = last.get(r.subject);
    if (!had || r.madeAt > had.madeAt) last.set(r.subject, r);
  }
  return { all: pair(scored), lastWrite: pair([...last.values()]), contracts: last.size };
}

// ------------------------------------------------------------------ (D) the board

type BoardRow = { label?: string; crowd?: number; ours?: number | null; oursRaw?: number | null; strike?: Strike | null };
type BoardDay = { day?: string; center?: number | null; ensemble?: number | null; members?: number; rows?: BoardRow[] };
export type BoardCity = { series?: string; place?: string; kind?: string; shift?: number | null; spread?: number | null; sample?: number; within2?: number; days?: BoardDay[]; inputs?: { forecastAt?: string | null; correctionAt?: string | null } };
type Kept<T> = { at: number; value: T };
export type BoardInputs = { cities?: Record<string, { forecast?: Kept<Record<string, number[]>>; misses?: Kept<number[]> }> };

const close = (a: number | null | undefined, b: number | null | undefined, tol = BOARD_TOL) => (a == null || b == null ? a == null && b == null : Math.abs(a - b) <= tol);

/** The station record's correction from its misses, as readCity makes it. */
export function correctionOf(misses: readonly number[]) {
  const sample = misses.length;
  const shift = sample >= 7 ? misses.reduce((a, b) => a + b, 0) / sample : null;
  const spread = shift != null ? Math.max(1, Math.sqrt(misses.reduce((a, b) => a + (b - shift) ** 2, 0) / (sample - 1))) : null;
  return { sample, shift, spread, within2: misses.filter((m) => Math.abs(m) <= 2).length };
}

export function boardCheck(cities: readonly BoardCity[], inputs: BoardInputs | null) {
  const out = { cities: cities.length, correction: { compared: 0, agree: 0, skipped: [] as string[] }, forecast: { compared: 0, agree: 0, skipped: [] as string[] }, rows: { shown: 0, agree: 0, labelAgree: 0, crowdInRange: 0 }, differ: [] as Array<Record<string, unknown>> };
  for (const c of cities) {
    const name = `${c.place ?? c.series} ${c.kind ?? ""}`.trim();
    const kept = c.series ? inputs?.cities?.[c.series] : undefined;
    const corrAt = c.inputs?.correctionAt ? Date.parse(c.inputs.correctionAt) : NaN;
    if (kept?.misses && kept.misses.at === corrAt) {
      out.correction.compared += 1;
      const k = correctionOf(kept.misses.value);
      if (k.sample === c.sample && k.within2 === c.within2 && close(k.shift, c.shift) && close(k.spread, c.spread)) out.correction.agree += 1;
      else out.differ.push({ city: name, what: "correction", stored: { sample: c.sample, shift: c.shift, spread: c.spread, within2: c.within2 }, derived: k });
    } else out.correction.skipped.push(`${name}: ${kept?.misses ? "the kept misses were read after the board" : "no kept misses"}`);
    const fAt = c.inputs?.forecastAt ? Date.parse(c.inputs.forecastAt) : NaN;
    const fOk = !!kept?.forecast && kept.forecast.at === fAt;
    if (!fOk) out.forecast.skipped.push(`${name}: ${kept?.forecast ? "the kept forecast was read after the board" : "no kept forecast"}`);
    for (const d of c.days ?? []) {
      if (fOk) {
        out.forecast.compared += 1;
        const vals = kept!.forecast!.value[d.day ?? ""] ?? [];
        const ens = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
        const centre = ens != null && c.shift != null ? ens + c.shift : ens;
        if (vals.length === (d.members ?? 0) && close(ens, d.ensemble) && close(centre, d.center)) out.forecast.agree += 1;
        else out.differ.push({ city: name, day: d.day, what: "forecast", stored: { members: d.members, ensemble: d.ensemble, center: d.center }, derived: { members: vals.length, ensemble: ens, center: centre } });
      }
      for (const r of d.rows ?? []) {
        out.rows.shown += 1;
        const s = r.strike ?? null;
        const raw = d.ensemble != null && s ? bucketChance(s, [d.ensemble], DAY_AHEAD_SPREAD) : null;
        const ours = d.center != null && c.shift != null && c.spread != null && s ? bucketChance(s, [d.center], c.spread) : raw;
        const ok = close(raw, r.oursRaw ?? null) && close(ours, r.ours ?? null);
        if (ok) out.rows.agree += 1;
        else out.differ.push({ city: name, day: d.day, label: r.label, what: "row", stored: { ours: r.ours, oursRaw: r.oursRaw }, derived: { ours, oursRaw: raw } });
        if (sameRange(strikeOfLabel(r.label), s)) out.rows.labelAgree += 1;
        else out.differ.push({ city: name, day: d.day, label: r.label, what: "label", strike: s });
        if (typeof r.crowd === "number" && r.crowd >= 0 && r.crowd <= 1) out.rows.crowdInRange += 1;
      }
    }
  }
  return { ...out, differ: out.differ.slice(0, 30) };
}

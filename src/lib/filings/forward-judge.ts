// earn5: the scoring of a filings forward record (register 2026-12-14-filings-d1-forward and
// 2026-12-30-earn-filings-readings-forward-right-clock), pure. Statistics, costs, bars and floors are the registered
// scorer's own functions (scripts/filings-score-lib.mjs), imported and not copied. How the rows are read where the entries
// are silent is register entry 2026-12-30-earn5-filings-forward-judge-rows; "rule n" below is its rule.
//
// IMPORTS: relative ".ts" and ".mjs" paths, so the node test runs this file.
import { ARMS, MEASURES, cells, clusteredT, costAt, eventVerdict, holm, legMonth, marketValue, matchedExcess, mean, monthlyVerdict, nwT, oneSidedP, sizeBand, T_BAR, type Verdict } from "../../../scripts/filings-score-lib.mjs";
import { rd, type OnceCell } from "../algo11/cells.ts";

export const PARTS = ["similarity", "flags", "guidance", "figures"] as const;
export type Part = (typeof PARTS)[number];
/** The horizon each part is judged on; the others are reported. */
export const JUDGED: Readonly<Record<Part, number>> = { similarity: 20, flags: 60, guidance: 20, figures: 20 };
export const HORIZONS = [20, 60, 120] as const;
/** The floors of the history entries: months of a monthly reading, events of a flag, events a side of guidance. */
export const FLOOR = { similarity: 36, flags: 100, guidance: 100, figures: 60 } as const;
/** Rule 7: under this share of stored prices the judge gives no answer. */
export const STORED_SHARE = 0.9;
const MOMENTUM = 252, SKIP = 21, REPEAT_DAYS = 365, GUIDANCE_COST = 0.01;

/** The check B2 asks for before any price is read: 300 releases labelled by hand. Null: it has not been made (rule 13). */
export type GuidanceCheck = { pass: boolean; said: string };
export const guidanceCheck: GuidanceCheck | null = null;

export type Readings = Partial<Record<string, number | string | string[]>>;
export type Row = { day: string; cik: string; readings: Readings };
/** One company by session: closes on the judging day's basis, opens on the same basis, opens as they were paid. */
export type Stock = { close: Array<number | null>; open: Array<number | null>; paid: Array<number | null>; shares: Array<{ at: string; shares: number }>; splits: Array<{ at: string; ratio: number }> };
/** `days`: exchange sessions through the last close read (rule 3). */
export type Book = { days: readonly string[]; stocks: ReadonlyMap<string, Stock> };
type Ex = { ex: Map<string, number>; price: Map<string, number>; ret: Map<string, number> };
export type Market = ReturnType<typeof market>;

/** Cells and matched excess returns by decision session, each worked out once. */
export function market(book: Book) {
  const at = new Map(book.days.map((d, i) => [d, i])), last = book.days.length - 1;
  const cellMemo = new Map<number, Map<string, string>>(), exMemo = new Map<string, Ex>();
  const size = (cik: string, t: number): number | null => {
    const s = book.stocks.get(cik), c = s?.close[t];
    return s && c != null ? marketValue(c, s.shares, s.splits, book.days[t]) : null;
  };
  const cellsAt = (t: number) => {
    let m = cellMemo.get(t);
    if (!m) {
      const rows: Array<{ key: string; size: number | null; mom: number }> = [];
      if (t >= MOMENTUM) for (const [key, s] of book.stocks) {
        const near = s.close[t - SKIP], far = s.close[t - MOMENTUM];
        if (s.close[t] != null && near != null && far != null) rows.push({ key, size: size(key, t), mom: near / far - 1 });
      }
      cellMemo.set(t, (m = cells(rows)));
    }
    return m;
  };
  /** `held`: a stock with no close at the horizon stands at its last stored one (rule 8, reported only). */
  const exAt = (t: number, h: number, held = false): Ex => {
    const k = `${t}|${h}|${held}`;
    let out = exMemo.get(k);
    if (!out) {
      const ret = new Map<string, number>(), price = new Map<string, number>(), cellOf = cellsAt(t);
      for (const key of cellOf.keys()) {
        const s = book.stocks.get(key)!, o = s.open[t + 1];
        let j = t + h;
        if (held) while (j > t && s.close[j] == null) j--;
        const c = j > t ? s.close[j] : null;
        if (!(o! > 0) || c == null) continue;
        ret.set(key, c / o! - 1);
        price.set(key, s.paid[t + 1] ?? o!);
      }
      exMemo.set(k, (out = { ret, price, ex: matchedExcess(cellOf, ret) }));
    }
    return out;
  };
  return { book, at, last, size, cellsAt, exAt, over: (t: number, h: number) => t + h <= last };
}

/** The decision session of a row: a month-end reading is decided on the row's session, an event on the one before (rules 1 and 2). */
export const decision = (m: Market, part: Part, day: string): number => (m.at.get(day) ?? NaN) - (part === "flags" || part === "guidance" ? 1 : 0);
const has = (part: Part, r: Readings): boolean => (part === "similarity" ? r.sim_q != null : part === "flags" ? Array.isArray(r.events) && r.events.length > 0 : part === "guidance" ? r.guidance != null : MEASURES.some(([f]) => r[`${f}_q`] != null));
export const rowsOf = (part: Part, rows: readonly Row[]) => rows.filter((r) => has(part, r.readings));

/** Rule 7: of the stocks with a cell on each entry session a part needs, the share with a stored open. */
export function openShare(m: Market, part: Part, rows: readonly Row[]): { celled: number; opened: number; sessions: number } {
  let celled = 0, opened = 0, sessions = 0;
  for (const day of new Set(rowsOf(part, rows).map((r) => r.day))) {
    const t = decision(m, part, day);
    if (!(t >= 0) || !m.over(t, JUDGED[part])) continue;
    sessions++;
    for (const key of m.cellsAt(t).keys()) { celled++; if (m.book.stocks.get(key)!.open[t + 1]! > 0) opened++; }
  }
  return { celled, opened, sessions };
}

const WORD: Record<string, string> = { passed: "PASSED", "did not pass": "DID NOT PASS", "too few to tell": "TOO FEW TO TELL" };
const BANDS = ["<$300M", "$300M-$2B", ">$2B"] as const;
type Reading = { verdict: string; n: number; floor: number; meanNet: number | null; meanGross: number | null; t: number | null; p: number | null; halves: Array<number | null>; holm?: boolean } & Record<string, unknown>;
const reading = (v: Verdict, floor: number, more: Record<string, unknown> = {}): Reading => ({
  verdict: WORD[v.verdict ?? ""] ?? "DID NOT PASS", n: v.months ?? v.n ?? 0, floor, meanNet: rd(v.meanNet), meanGross: rd(v.meanGross), t: rd(v.t, 3), p: v.p ?? null, halves: (v.halves ?? []).map((x) => rd(x)), ...more,
});
export type Scored = { cell: OnceCell; readings: Record<string, Reading>; counted: Record<string, unknown> };
/** A part's readings as one kept cell. Each reading keeps its own word; nothing is corrected across parts. */
function scored(readings: Record<string, Reading>, rows: number, dueDays: number, counted: Record<string, unknown>): Scored {
  const all = Object.values(readings), one = all.length === 1 ? all[0] : null;
  return { readings, counted, cell: { rows, dueDays, meanD: one?.meanNet ?? null, t: one?.t ?? null, z: null, p: one?.p ?? null, halves: one?.halves ?? [], enough: all.some((r) => r.verdict !== "TOO FEW TO TELL"), barsOk: all.some((r) => r.verdict === "PASSED"), own: Object.fromEntries(Object.entries(readings).map(([k, r]) => [k, r.verdict])) } };
}

// ---------------------------------------------------------------- A1 and C1: the monthly sorts
type Month = { month: string; companies: number; gross: number; net: number; longRet: number; shortRet: number; long: string[]; short: string[] };
function sortMonths(m: Market, part: Part, rows: readonly Row[], key: string, longQ: 1 | 5, h: number, o: { held?: boolean; band?: string } = {}) {
  const months: Month[] = [], left = { notOver: 0, noCell: 0, noOpen: 0, noCloseAtHorizon: 0, inALeg: 0 };
  let prev: Month | null = null;
  for (const day of [...new Set(rows.map((r) => r.day))].sort()) {
    const t = decision(m, part, day), q = new Map<string, number>();
    for (const r of rows) if (r.day === day && typeof r.readings[key] === "number" && (!o.band || sizeBand(m.size(r.cik, t)) === o.band)) q.set(r.cik, r.readings[key] as number);
    if (!q.size) continue;
    if (!m.over(t, h)) { left.notOver += q.size; continue; }
    const { ex, price } = m.exAt(t, h, o.held), celled = m.cellsAt(t);
    for (const k of q.keys()) {
      if (ex.has(k)) left.inALeg++;
      else if (!celled.has(k)) left.noCell++;
      else if (!(m.book.stocks.get(k)!.open[t + 1]! > 0)) left.noOpen++;
      else left.noCloseAtHorizon++;
    }
    const leg = legMonth(q, ex, price, longQ, prev);
    if (!leg) continue;
    prev = { month: day.slice(0, 7), companies: q.size, ...leg };
    months.push(prev);
  }
  return { months, left };
}
function monthly(m: Market, part: "similarity" | "figures", rows: readonly Row[], key: string, longQ: 1 | 5, lag: number | null): Reading {
  const at = (h: number, o?: { held?: boolean; band?: string }) => sortMonths(m, part, rows, key, longQ, h, o), h = JUDGED[part], main = at(h), floor = FLOOR[part];
  const nets = (x: { months: Month[] }) => x.months.map((y) => y.net), brief = (x: { months: Month[] }, l: number | null) => ({ months: x.months.length, meanNet: rd(mean(nets(x))), t: rd(l == null ? monthlyVerdict(x.months, 1, null).t : nwT(nets(x), l), 3) });
  const turned = main.months.slice(1).map((x, i) => { const was = main.months[i], fresh = (now: string[], b: string[]) => { const s = new Set(b); return now.filter((k) => !s.has(k)).length / now.length; }; return (fresh(x.long, was.long) + fresh(x.short, was.short)) / 2; });
  return reading(monthlyVerdict(main.months, floor, lag), floor, {
    unit: "months", soFar: brief(main, lag), h60: brief(at(60), 2), h120: brief(at(120), 5), goneHeldAtLastClose: brief(at(h, { held: true }), lag),
    legs: { long: rd(mean(main.months.map((x) => x.longRet))), short: rd(mean(main.months.map((x) => x.shortRet))) }, turnover: rd(mean(turned), 3), companiesAMonth: rd(mean(main.months.map((x) => x.companies)), 1),
    bands: Object.fromEntries(BANDS.map((b) => [b, brief(at(h, { band: b }), lag)])), left: main.left,
  });
}
/** The Holm step of an entry with several arms: one with too few counts as p = 1 (rule 16). */
function holmOver(readings: Record<string, Reading>, passes: (k: string) => boolean): void {
  const names = Object.keys(readings), keep = holm(names.map((k) => (readings[k].verdict === "TOO FEW TO TELL" ? 1 : (readings[k].p ?? 1))));
  names.forEach((k, i) => { const r = readings[k]; if (r.verdict === "TOO FEW TO TELL") return; r.holm = keep[i]; r.verdict = passes(k) && keep[i] ? "PASSED" : "DID NOT PASS"; });
}
const perDay = (rows: readonly Row[]) => new Set(rows.map((r) => r.day)).size;

export function scoreSimilarity(m: Market, all: readonly Row[]): Scored {
  const rows = rowsOf("similarity", all);
  return scored({ "A1 similarity": monthly(m, "similarity", rows, "sim_q", 5, null) }, rows.length, perDay(rows), {});
}
export function scoreFigures(m: Market, all: readonly Row[]): Scored {
  const rows = rowsOf("figures", all), out: Record<string, Reading> = {};
  for (const [f, dir] of MEASURES) out[f] = monthly(m, "figures", rows, `${f}_q`, dir > 0 ? 5 : 1, 1);
  const before = Object.fromEntries(Object.entries(out).map(([k, r]) => [k, r.verdict]));
  holmOver(out, (k) => before[k] === "PASSED");
  return scored(out, rows.length, perDay(rows), {});
}

// ---------------------------------------------------------------- B1 and B2: the events
type Event = { day: string; cik: string; arm: string };
type Priced = { day: string; ex: number; cost: number; ex20: number | null; ex60: number | null; ex120: number | null; band: string | null; first: number | null };
const NONE = () => ({ notOver: 0, noCell: 0, noOpen: 0, noCloseAtHorizon: 0 });
/** The events with a matched return at `h`, and why each of the others has none. */
function priced(m: Market, part: Part, evs: readonly Event[], h: number, held = false) {
  const got: Priced[] = [], left = NONE();
  for (const e of evs) {
    const t = decision(m, part, e.day);
    if (!(t >= 0) || !m.over(t, h)) { left.notOver++; continue; }
    const { ex, price } = m.exAt(t, h, held), x = ex.get(e.cik), s = m.book.stocks.get(e.cik);
    if (x == null) { if (!m.cellsAt(t).has(e.cik)) left.noCell++; else if (!(s!.open[t + 1]! > 0)) left.noOpen++; else left.noCloseAtHorizon++; continue; }
    const other = (k: number) => (m.over(t, k) ? (m.exAt(t, k, held).ex.get(e.cik) ?? null) : null);
    got.push({ day: e.day, ex: x, cost: costAt(price.get(e.cik)!), ex20: other(20), ex60: other(60), ex120: other(120), band: sizeBand(m.size(e.cik, t)), first: s!.close[t + 1] != null ? s!.close[t + 1]! / s!.close[t]! - 1 : null });
  }
  return { got, left };
}
const avg = (xs: readonly Priced[], of: (x: Priced) => number | null) => { const v = xs.map(of).filter((x): x is number => x != null); return { n: v.length, mean: rd(mean(v)) }; };
const byBand = (xs: readonly Priced[]) => Object.fromEntries(BANDS.map((b) => [b, avg(xs.filter((x) => x.band === b), (x) => x.ex)]));
const daysApart = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000;
/** Rule 11. `earlier`: the stored events from before the record. */
export function newEvents(rows: readonly Event[], earlier: readonly Event[]): { fresh: Event[]; repeats: number } {
  const last = new Map<string, string>(), fresh: Event[] = [];
  let repeats = 0;
  const all = [...earlier.map((e) => ({ e, own: false })), ...rows.map((e) => ({ e, own: true }))].sort((a, b) => (a.e.day < b.e.day ? -1 : a.e.day > b.e.day ? 1 : 0));
  for (const { e, own } of all) {
    const k = `${e.cik}|${e.arm}`, was = last.get(k);
    if (was != null && daysApart(was, e.day) <= REPEAT_DAYS) { if (own) repeats++; continue; }
    last.set(k, e.day);
    if (own) fresh.push(e);
  }
  return { fresh, repeats };
}
export function scoreFlags(m: Market, all: readonly Row[], earlier: readonly Event[]): Scored {
  const rows = rowsOf("flags", all), out: Record<string, Reading> = {}, pre = new Map<string, boolean>();
  for (const arm of ARMS) {
    const mine = rows.flatMap((r) => (r.readings.events as string[]).filter((a) => a === arm).map(() => ({ day: r.day, cik: r.cik, arm })));
    const { fresh, repeats } = newEvents(mine, earlier.filter((e) => e.arm === arm)), main = priced(m, "flags", fresh, JUDGED.flags), held = priced(m, "flags", fresh, JUDGED.flags, true).got;
    const v = eventVerdict(main.got, FLOOR.flags), w = eventVerdict(held, 1);
    pre.set(arm, v.pre === true);
    out[arm] = reading(v, FLOOR.flags, {
      unit: "events", events: mine.length, repeats, left: main.left, withPrices: fresh.length ? rd(main.got.length / fresh.length, 3) : null, meanSoFar: avg(main.got, (x) => x.ex), h20: avg(main.got, (x) => x.ex20), h120: avg(main.got, (x) => x.ex120),
      firstSession: avg(main.got, (x) => x.first), bands: byBand(main.got), goneHeldAtLastClose: { n: held.length, meanNet: rd(w.meanNet), t: rd(w.t, 3) },
    });
  }
  holmOver(out, (k) => pre.get(k) === true);
  return scored(out, rows.length, perDay(rows), { handCheckOf30EventsAnArm: "not made: a reporting duty of the entry, no bar" });
}

/** B2's difference: RAISED less CUT less 1%, its t clustered by month through each event's part in the difference (rule 13). */
export function guidanceVerdict(raised: readonly Priced[], cut: readonly Priced[]): Verdict {
  if (raised.length < FLOOR.guidance || cut.length < FLOOR.guidance) return { verdict: "too few to tell", n: Math.min(raised.length, cut.length) };
  const all = [...raised.map((e) => ({ e, up: true })), ...cut.map((e) => ({ e, up: false }))].sort((a, b) => (a.e.day < b.e.day ? -1 : a.e.day > b.e.day ? 1 : 0));
  const gap = (xs: typeof all): number | null => { const u = mean(xs.filter((x) => x.up).map((x) => x.e.ex)), d = mean(xs.filter((x) => !x.up).map((x) => x.e.ex)); return u == null || d == null ? null : u - d - GUIDANCE_COST; };
  const net = gap(all)!, n = all.length, mu = mean(raised.map((x) => x.ex))!, md = mean(cut.map((x) => x.ex))!;
  const t = clusteredT(all, (x: (typeof all)[number]) => net + (x.up ? (n * (x.e.ex - mu)) / raised.length : (-n * (x.e.ex - md)) / cut.length), (x: (typeof all)[number]) => x.e.day.slice(0, 7));
  const half = Math.floor(n / 2), halves = [gap(all.slice(0, half)), gap(all.slice(half))];
  const pass = net > 0 && t != null && t >= T_BAR && halves.every((x) => x != null && x > 0);
  return { verdict: pass ? "passed" : "did not pass", n: Math.min(raised.length, cut.length), meanNet: net, meanGross: mu - md, t, halves, p: oneSidedP(t, 1) };
}
/** B2 when the check by hand failed: no price is asked for (rule 13). */
export function voidGuidance(all: readonly Row[], check: GuidanceCheck): Scored {
  const rows = rowsOf("guidance", all);
  return scored({ "B2 guidance": { ...reading({}, FLOOR.guidance), verdict: "VOID", check: check.said } }, rows.length, perDay(rows), {});
}
export function scoreGuidance(m: Market, all: readonly Row[], check: GuidanceCheck): Scored {
  const rows = rowsOf("guidance", all), of = (arm: string) => rows.filter((r) => r.readings.guidance === arm).map((r) => ({ day: r.day, cik: r.cik, arm }));
  const side = (arm: string, h: number, held = false) => priced(m, "guidance", of(arm), h, held), up = side("RAISED", 20), down = side("CUT", 20);
  const h60 = [side("RAISED", 60).got, side("CUT", 60).got].map((x) => avg(x, (y) => y.ex)), v = guidanceVerdict(side("RAISED", 20, true).got, side("CUT", 20, true).got);
  return scored({ "B2 guidance": reading(guidanceVerdict(up.got, down.got), FLOOR.guidance, {
    unit: "events on the smaller side", check: check.said, raised: { events: of("RAISED").length, ...avg(up.got, (x) => x.ex), left: up.left, bands: byBand(up.got) }, cut: { events: of("CUT").length, ...avg(down.got, (x) => x.ex), left: down.left, bands: byBand(down.got) },
    h60: { raised: h60[0], cut: h60[1] }, goneHeldAtLastClose: { verdictIsNotRead: true, meanNet: rd(v.meanNet), t: rd(v.t, 3) }, notInTheRows: "REAFFIRMED and NONE: the record holds no row for them",
  }) }, rows.length, perDay(rows), {});
}

/** Rule 17: what the second record's answer says of the first's, reading by reading. */
export function besideFirst(mine: Record<string, string>, first: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.keys(mine).map((k) => {
    const a = first[k] === "PASSED", b = mine[k] === "PASSED";
    return [k, a && b ? "passed in both records: one finding, not two, since they hold mostly the same papers" : a || b ? `passed in the ${b ? "second" : "first"} record alone; the other says ${b ? (first[k] ?? "nothing") : mine[k]}` : `first record: ${first[k] ?? "nothing"}`];
  }));
}

// outside1 (owner 2026-12-22, a photo of the bets board where nearly every row read "no outside evidence": "Can we
// come up with a better way to come up with logical and accurate outside views and display them"). Pure: no database.
//
// An OUTSIDE VIEW is a chance for the SAME outcome that does not come from this market's own price. The ladder below
// lists every kind the site can give, best first, each with its mapping rule written here; registered in
// research/register.json (2026-12-22-outside1-ladder-history, 2026-12-22-outside1-ladder-forward) before any outcome
// was read, and never re-tuned after it was scored:
//   a  "venue"      the same question on another venue (the other exchange, PredictIt, Manifold), paired word for word
//                   by the existing matchers (unchanged: a matcher change needs a labelled corpus first)
//   b  "forecast"   an official or model forecast already stored for this outcome (NWS and the weather models, the
//                   sports models and bookmaker lines, the Fed futures read, the nowcasts): bet_refs, as the cards use
//   c  "base rate"  a reference class from the site's own settled questions: of the settled sides priced in the same
//                   ten-cent band, in the same Kalshi series (else the same exchange and family), the share that won
//   d  "even split" 1 / N for a one-winner field of N listed outcomes, labelled as a floor, never as a forecast
// Rungs a and b are worked out by outside-view.ts (OUTSIDE_VIEW_VERSION 1) and stored per event by the bets run; this
// file only names them. Rung c is worked out here from the graded marks the value board already reads. Rung d is
// arithmetic on the card.
//
// ACCURACY BEFORE AUTHORITY: a rung's figure is shown as a number to compare with the market (its gap in points) only
// where its own registered record on settled questions matches or beats the market (LADDER_RULE.pass); every other
// figure is shown muted as "context", never as a gap or a pick. The best rung is the first in the order a, b, c, d
// that has a figure; rungs are never combined (registered: no combination rule).
import { subjectOf } from "../bets-board.ts";

export const LADDER_VERSION = 1;
export const LADDER_IDS = Object.freeze({ history: "2026-12-22-outside1-ladder-history", forward: "2026-12-22-outside1-ladder-forward" });

/** The eight families the brief counts by. */
export const FAMILIES = ["politics", "economy", "weather", "sports", "ai-tech", "crypto", "entertainment", "other"] as const;
export type Family = (typeof FAMILIES)[number];
export const FAMILY_WORD: Record<Family, string> = { politics: "Politics", economy: "Fed and economy", weather: "Weather", sports: "Sports", "ai-tech": "AI and tech", crypto: "Crypto", entertainment: "Entertainment", other: "Other" };

export const LADDER_RULE = Object.freeze({
  /** The ten-cent bands: a side priced p is in band floor(10 p) (0 to 9), only from 2 to 98 cents. */
  priceLow: 0.02,
  priceHigh: 0.98,
  /** A class gives a figure with at least this many settled sides from at least this many questions; below it "few settled". */
  minSides: 30,
  minQuestions: 10,
  /** The scorer's bars (history and forward): a cell needs this many settled bets from this many questions. */
  minBets: 300,
  minCellQuestions: 50,
  /** Non-inferiority margin in Brier points: "matches" means no worse than the market by more than this. */
  delta: 0.001,
  q: 0.05,
  /** Log loss is taken on chances clipped to this range (a base rate can be 0 or 1). */
  clip: 0.01,
});

/** The family of a stored market, from its exchange category (the subject the boards use, with AI and tech split out). */
export function familyOf(category: string, title = ""): Family {
  const c = (category ?? "").toLowerCase();
  if (/\b(tech|technology|science|ai|artificial intelligence)\b/.test(c)) return "ai-tech";
  const s = subjectOf(category ?? "", title);
  if (s === "Economy") return /\b(ai|openai|gpt|gemini|claude|anthropic|llm|chatbot)\b/i.test(title) ? "ai-tech" : "economy";
  if (s === "Culture") return "entertainment";
  return s.toLowerCase() as Family;
}

/** A Kalshi market's series: its ticker up to the first dash (KXHIGHNY-25DEC22-B45 is KXHIGHNY). Polymarket has none. */
export function seriesOf(venue: string, id: string): string | null {
  if (venue !== "kalshi") return null;
  const i = id.indexOf("-");
  return i > 0 ? id.slice(0, i).toUpperCase() : null;
}

/** The ten-cent band of a side's price; -1 outside 2 to 98 cents. */
export function bandOf(p: number | null | undefined): number {
  if (p == null || !Number.isFinite(p) || p < LADDER_RULE.priceLow - 1e-9 || p > LADDER_RULE.priceHigh + 1e-9) return -1;
  return Math.min(9, Math.floor(p * 10 + 1e-9));
}
export const bandWords = (b: number) => `${b * 10}-${b * 10 + 10}¢`;

/** One settled bet as the value board reads it (bet-value.server.ts RECORD_SQL: its last mark from a day before its close's day). */
export type LadderMark = { venue: string; id: string; question: string; category: string; day: string; closesAt: string; price: number; yes: boolean };

export type RateCell = { n: number; won: number; q: number };
/** The base-rate classes: "venue|s|SERIES|band" and "venue|f|family|band" -> sides, sides won, questions. */
export type BaseRates = { v: 1; at: string; from: string | null; to: string | null; settled: number; cells: Record<string, RateCell> };

const keyS = (venue: string, series: string, band: number) => `${venue}|s|${series}|${band}`;
const keyF = (venue: string, family: Family, band: number) => `${venue}|f|${family}|${band}`;

/** Both sides of a settled bet, as recordCells counts them: Yes at p, No at 1 - p; each its own band. */
function sides(m: Pick<LadderMark, "price" | "yes">): Array<{ band: number; won: boolean }> {
  const out: Array<{ band: number; won: boolean }> = [];
  const a = bandOf(m.price);
  if (a >= 0) out.push({ band: a, won: m.yes });
  const b = bandOf(1 - m.price);
  if (b >= 0) out.push({ band: b, won: !m.yes });
  return out;
}

/** The sides of a settled bet priced under 2 cents ("lo") or over 98 ("hi"). */
function extremeSides(m: Pick<LadderMark, "price" | "yes">): Array<{ end: "lo" | "hi"; won: boolean }> {
  const out: Array<{ end: "lo" | "hi"; won: boolean }> = [];
  for (const [p, won] of [[m.price, m.yes], [1 - m.price, !m.yes]] as const) {
    if (!Number.isFinite(p)) continue;
    if (p < LADDER_RULE.priceLow - 1e-9) out.push({ end: "lo", won });
    else if (p > LADDER_RULE.priceHigh + 1e-9) out.push({ end: "hi", won });
  }
  return out;
}

/** Counts with questions as sets while building; frozen into RateCell. */
class Acc {
  m = new Map<string, { n: number; won: number; qs: Set<string> }>();
  add(m: LadderMark) {
    const s = seriesOf(m.venue, m.id);
    const f = familyOf(m.category);
    // outside2 (register 2026-12-22-outside2-class-history, display rules c and d): the kept table also counts the
    // sides priced under 2 or over 98 cents, and two pooled classes for where a coarse class is under the bar. The
    // version 1 lookup never reads these keys.
    for (const x of extremeSides(m)) for (const k of [s ? `${m.venue}|xs|${s}|${x.end}` : null, `${m.venue}|xf|${f}|${x.end}`]) if (k) this.put(k, x.won, m.question);
    for (const x of sides(m)) for (const k of [`*|f|${f}|${x.band}`, `${m.venue}|a|${x.band}`]) this.put(k, x.won, m.question);
    for (const x of sides(m)) {
      for (const k of [s ? keyS(m.venue, s, x.band) : null, keyF(m.venue, f, x.band)]) {
        if (!k) continue;
        const c = this.m.get(k) ?? { n: 0, won: 0, qs: new Set<string>() };
        c.n++;
        if (x.won) c.won++;
        c.qs.add(m.question);
        this.m.set(k, c);
      }
    }
  }
  put(k: string, won: boolean, q: string) {
    const c = this.m.get(k) ?? { n: 0, won: 0, qs: new Set<string>() };
    c.n++;
    if (won) c.won++;
    c.qs.add(q);
    this.m.set(k, c);
  }
  get(k: string): RateCell | null {
    const c = this.m.get(k);
    return c ? { n: c.n, won: c.won, q: c.qs.size } : null;
  }
}

/** The base-rate table from settled marks (every mark given counts; the caller cuts by time). */
export function buildBaseRates(marks: readonly LadderMark[], at: string): BaseRates {
  const acc = new Acc();
  for (const m of marks) acc.add(m);
  const cells: Record<string, RateCell> = {};
  for (const k of acc.m.keys()) cells[k] = acc.get(k)!;
  const days = marks.map((m) => m.day).sort();
  return { v: 1, at, from: days[0] ?? null, to: days[days.length - 1] ?? null, settled: marks.length, cells };
}

export type BaseRate = {
  /** The share of the class's sides that won; null when the class is under the bar ("few settled"). */
  chance: number | null;
  n: number;
  questions: number;
  level: "series" | "family" | "extreme" | "pooled";
  /** The series ticker or the family word. */
  name: string;
  band: number;
  /** The rule in one line, with the class named. */
  rule: string;
};

const enough = (c: RateCell | null | undefined) => !!c && c.n >= LADDER_RULE.minSides && c.q >= LADDER_RULE.minQuestions;

/** Looks a class up: the series first, else the family; a class under the bar is returned with no chance. */
export function lookupRate(get: (k: string) => RateCell | null | undefined, venue: string, id: string, category: string, price: number | null): BaseRate | null {
  const band = bandOf(price);
  if (band < 0) return null;
  const series = seriesOf(venue, id);
  const family = familyOf(category);
  const venueWord = venue === "kalshi" ? "Kalshi" : venue === "polymarket" ? "Polymarket" : venue;
  const s = series ? get(keyS(venue, series, band)) : null;
  const f = get(keyF(venue, family, band));
  const pick = enough(s) ? { c: s!, level: "series" as const, name: series! } : enough(f) ? { c: f!, level: "family" as const, name: FAMILY_WORD[family] } : s && s.n ? { c: s, level: "series" as const, name: series! } : f && f.n ? { c: f, level: "family" as const, name: FAMILY_WORD[family] } : null;
  if (!pick) return null;
  const ok = enough(pick.c);
  const cls = pick.level === "series" ? `settled ${venueWord} ${pick.name} sides priced ${bandWords(band)}` : `settled ${venueWord} ${pick.name} sides priced ${bandWords(band)}`;
  return {
    chance: ok ? pick.c.won / pick.c.n : null,
    n: pick.c.n,
    questions: pick.c.q,
    level: pick.level,
    name: pick.name,
    band,
    rule: ok ? `Of ${pick.c.n.toLocaleString("en-US")} ${cls} (${pick.c.q.toLocaleString("en-US")} questions), ${pick.c.won.toLocaleString("en-US")} won.` : `Few settled: ${pick.c.n} ${cls} (${pick.c.q} questions), under the ${LADDER_RULE.minSides} sides from ${LADDER_RULE.minQuestions} questions a figure needs.`,
  };
}

export const rateOf = (t: BaseRates | null | undefined, venue: string, id: string, category: string, price: number | null) => (t ? lookupRate((k) => t.cells[k], venue, id, category, price) : null);

/**
 * outside2 (register 2026-12-22-outside2-class-history, display rules c and d; context whatever the verdicts): where the
 * version 1 class gives no figure, (c) a side priced under 2 or over 98 cents gets the share won of the settled sides
 * priced like it (the series at the bar, else the family), and (d) a class under the bar gets the pooled class (both
 * exchanges' same family and band at the bar, else this exchange's every family in that band). Null when neither holds.
 */
export function extendedRate(t: BaseRates | null | undefined, venue: string, id: string, category: string, price: number | null): BaseRate | null {
  if (!t || price == null || !Number.isFinite(price)) return null;
  const get = (k: string) => t.cells[k];
  const series = seriesOf(venue, id);
  const family = familyOf(category);
  const venueWord = venue === "kalshi" ? "Kalshi" : venue === "polymarket" ? "Polymarket" : venue;
  const n = (x: number) => x.toLocaleString("en-US");
  const say = (c: RateCell, cls: string) => `Of ${n(c.n)} ${cls} (${n(c.q)} questions), ${n(c.won)} won.`;
  const band = bandOf(price);
  if (band < 0) {
    const end = price < LADDER_RULE.priceLow ? "lo" : "hi";
    const words = end === "lo" ? "under 2¢" : "over 98¢";
    const s = series ? get(`${venue}|xs|${series}|${end}`) : undefined;
    const f = get(`${venue}|xf|${family}|${end}`);
    const pick = enough(s) ? { c: s!, name: series! } : enough(f) ? { c: f!, name: FAMILY_WORD[family] } : null;
    if (!pick) return null;
    return { chance: pick.c.won / pick.c.n, n: pick.c.n, questions: pick.c.q, level: "extreme", name: pick.name, band, rule: say(pick.c, `settled ${venueWord} ${pick.name} sides priced ${words}`) };
  }
  const v1 = lookupRate(get, venue, id, category, price);
  if (v1 && v1.chance != null) return null;
  const both = get(`*|f|${family}|${band}`);
  const all = get(`${venue}|a|${band}`);
  const pick = enough(both) ? { c: both!, cls: `settled ${FAMILY_WORD[family]} sides on either exchange priced ${bandWords(band)}`, name: `${FAMILY_WORD[family]}, both exchanges` } : enough(all) ? { c: all!, cls: `settled ${venueWord} sides of every kind priced ${bandWords(band)}`, name: `every ${venueWord} family` } : null;
  if (!pick) return null;
  return { chance: pick.c.won / pick.c.n, n: pick.c.n, questions: pick.c.q, level: "pooled", name: pick.name, band, rule: `${v1 ? `This class has too few settled sides (${v1.n}), so a pooled one: ` : ""}${say(pick.c, pick.cls)}` };
}

/** Benjamini-Hochberg adjusted p values (step-up, monotone), same order as given. */
export function bhAdjust(ps: readonly number[]): number[] {
  const m = ps.length;
  const idx = ps.map((p, i) => [Number.isFinite(p) ? p : 1, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(m).fill(1);
  let run = 1;
  for (let r = m - 1; r >= 0; r--) {
    const [p, i] = idx[r];
    run = Math.min(run, (p * m) / (r + 1));
    out[i] = Math.min(1, run);
  }
  return out;
}

// ------------------------------------------------------------------ the scorer (registered: 2026-12-22-outside1-ladder-history)

export type Unit = { family: Family; question: string; day: string; market: number; rung: number; y: 0 | 1 };

/**
 * Walk-forward units of rung c: each settled bet once, at its graded mark (price 2 to 98 cents); the class is built
 * only from bets whose close came before the mark's UTC day began; a bet whose class is under the bar is not a unit.
 */
export function baseRateUnits(marks: readonly LadderMark[]): { units: Unit[]; skipped: { band: number; few: number } } {
  const byClose = [...marks].filter((m) => Number.isFinite(Date.parse(m.closesAt))).sort((a, b) => Date.parse(a.closesAt) - Date.parse(b.closesAt));
  const byDay = [...marks].sort((a, b) => a.day.localeCompare(b.day) || a.venue.localeCompare(b.venue) || a.id.localeCompare(b.id));
  const acc = new Acc();
  let j = 0;
  const units: Unit[] = [];
  const skipped = { band: 0, few: 0 };
  for (const m of byDay) {
    const cut = Date.parse(`${m.day}T00:00:00Z`);
    while (j < byClose.length && Date.parse(byClose[j].closesAt) < cut) acc.add(byClose[j++]);
    if (bandOf(m.price) < 0) {
      skipped.band++;
      continue;
    }
    const r = lookupRate((k) => acc.get(k), m.venue, m.id, m.category, m.price);
    if (!r || r.chance == null) {
      skipped.few++;
      continue;
    }
    units.push({ family: familyOf(m.category), question: m.question, day: m.day, market: m.price, rung: r.chance, y: m.yes ? 1 : 0 });
  }
  return { units, skipped };
}

const brier = (p: number, y: number) => (p - y) ** 2;
const clipP = (p: number) => Math.min(1 - LADDER_RULE.clip, Math.max(LADDER_RULE.clip, p));
const logLoss = (p: number, y: number) => -(y ? Math.log(clipP(p)) : Math.log(1 - clipP(p)));

/** Mean and CR1 standard error clustered by question. */
export function clustered(xs: ReadonlyArray<{ v: number; q: string }>): { n: number; groups: number; mean: number | null; se: number | null } {
  const n = xs.length;
  if (!n) return { n: 0, groups: 0, mean: null, se: null };
  const mean = xs.reduce((s, x) => s + x.v, 0) / n;
  const sums = new Map<string, number>();
  for (const x of xs) sums.set(x.q, (sums.get(x.q) ?? 0) + (x.v - mean));
  const g = sums.size;
  if (g < 2) return { n, groups: g, mean, se: null };
  let ss = 0;
  for (const v of sums.values()) ss += v * v;
  return { n, groups: g, mean, se: Math.sqrt((ss * g) / (g - 1)) / n };
}

/** P(Z >= z) for a standard normal (erfc by Abramowitz and Stegun 7.1.26). */
export function upperTail(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erfc = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) * Math.exp(-x * x);
  return z >= 0 ? erfc / 2 : 1 - erfc / 2;
}

export type Decile = { decile: number; n: number; rung: number; market: number; won: number };
export type LadderCell = {
  rung: "c";
  family: Family | "all";
  n: number;
  questions: number;
  brierMarket: number | null;
  brierRung: number | null;
  logMarket: number | null;
  logRung: number | null;
  /** Mean of Brier(market) - Brier(rung): positive = the rung was closer. */
  diff: number | null;
  se: number | null;
  /** Non-inferiority (H0: diff <= -delta) and superiority (H0: diff <= 0), one-sided, before and after the whole-register step. */
  pMatch: number | null;
  pBeat: number | null;
  bhMatch: number | null;
  bhBeat: number | null;
  halves: [number | null, number | null];
  calibration: Decile[];
  verdict: "beats the market" | "matches the market" | "does not match the market" | "too few to tell";
};

const r6 = (x: number | null) => (x == null ? null : Math.round(x * 1e6) / 1e6);

function cellOf(family: LadderCell["family"], us: readonly Unit[]): LadderCell {
  const R = LADDER_RULE;
  const d = clustered(us.map((u) => ({ v: brier(u.market, u.y) - brier(u.rung, u.y), q: u.question })));
  const mean = (f: (u: Unit) => number) => (us.length ? us.reduce((s, u) => s + f(u), 0) / us.length : null);
  const days = us.map((u) => u.day).sort();
  const median = days.length ? days[Math.floor((days.length - 1) / 2)] : "";
  const half = (xs: Unit[]) => (xs.length ? xs.reduce((s, u) => s + brier(u.market, u.y) - brier(u.rung, u.y), 0) / xs.length : null);
  const halves: [number | null, number | null] = [half(us.filter((u) => u.day <= median)), half(us.filter((u) => u.day > median))];
  const pMatch = d.mean != null && d.se != null && d.se > 0 ? upperTail((d.mean + R.delta) / d.se) : null;
  const pBeat = d.mean != null && d.se != null && d.se > 0 ? upperTail(d.mean / d.se) : null;
  const cal: Decile[] = [];
  for (let k = 0; k < 10; k++) {
    const xs = us.filter((u) => Math.min(9, Math.floor(u.rung * 10)) === k);
    if (!xs.length) continue;
    cal.push({ decile: k, n: xs.length, rung: r6(xs.reduce((s, u) => s + u.rung, 0) / xs.length)!, market: r6(xs.reduce((s, u) => s + u.market, 0) / xs.length)!, won: r6(xs.reduce((s, u) => s + u.y, 0) / xs.length)! });
  }
  return { rung: "c", family, n: us.length, questions: d.groups, brierMarket: r6(mean((u) => brier(u.market, u.y))), brierRung: r6(mean((u) => brier(u.rung, u.y))), logMarket: r6(mean((u) => logLoss(u.market, u.y))), logRung: r6(mean((u) => logLoss(u.rung, u.y))), diff: r6(d.mean), se: r6(d.se), pMatch, pBeat, bhMatch: null, bhBeat: null, halves: [r6(halves[0]), r6(halves[1])], calibration: cal, verdict: "too few to tell" };
}

/**
 * The registered cells (rung c by family and for all families), each judged once. `others` are the rest of the
 * register's p values for the whole-register Benjamini-Hochberg step (the registered rule: every other cell at 1,
 * except the m6 register-wide survivors at 0).
 */
export function scoreCells(units: readonly Unit[], others: readonly number[]): LadderCell[] {
  const R = LADDER_RULE;
  const cells = [cellOf("all", units), ...FAMILIES.map((f) => cellOf(f, units.filter((u) => u.family === f)))];
  const own = cells.flatMap((c) => [c.pMatch ?? 1, c.pBeat ?? 1]);
  const adj = bhAdjust([...others, ...own]).slice(others.length);
  cells.forEach((c, i) => {
    c.bhMatch = r6(adj[2 * i]);
    c.bhBeat = r6(adj[2 * i + 1]);
    const big = c.n >= R.minBets && c.questions >= R.minCellQuestions;
    const later = c.halves[1];
    if (!big || c.diff == null) c.verdict = "too few to tell";
    else if (c.bhBeat! <= R.q && (later ?? -1) > 0) c.verdict = "beats the market";
    else if (c.bhMatch! <= R.q && (later ?? -1) > -R.delta) c.verdict = "matches the market";
    else c.verdict = "does not match the market";
  });
  return cells;
}

/** The whole-register family the registered rule counts against: m6's cells (survivors at 0, the rest at 1) and one cell at 1 for each later entry. */
export function registerFamily(m: number, survivors: number, laterEntries: number): number[] {
  return [...Array.from({ length: survivors }, () => 0), ...Array.from({ length: Math.max(0, m - survivors) + laterEntries }, () => 1)];
}

// ------------------------------------------------------------------ the ladder on one card (display)

/** outside2 display rule e: a kept base-rate table older than this is marked stale (it is rebuilt at least every six hours). */
export const STALE_RATES_HOURS = 24;

/** The record line of the registered additions (outside2 display rules c and d): context, with what their test said. */
export function addedRecord(level: "extreme" | "pooled"): string {
  return level === "extreme" ? "A base rate for nearly decided bets (registered 2026-12-22-outside2-class-history, Q4): context, never a gap unless its test beats the market." : "A pooled class where this one has too few settled sides (registered 2026-12-22-outside2-class-history, Q5): context, never a gap unless its test passes.";
}

export type Rung = {
  id: "a" | "b" | "c" | "d";
  /** "Polymarket", "NWS forecast", "base rate", "even split". */
  name: string;
  chance: number | null;
  /** Settled sides or sources behind the figure. */
  n: number | null;
  asOf: string | null;
  ageHours: number | null;
  rule: string;
  /** Its registered record: "passes" lets the gap be shown; anything else is context. */
  record: "passes" | "context";
  recordLine: string;
  /** outside2: the figure is past its age rule (base rates: the kept table over 24 hours old; another venue or forecast: every same-question source over the card's 72 hours). */
  stale?: boolean;
  /** outside2: rung c's class kind: the version 1 class, or the registered additions (extreme bands, pooled class). */
  level?: BaseRate["level"];
  /** outside3: the rung's live forward record in its family (outside3/record.ts liveLine), when it was read. */
  liveLine?: string;
};

export type Ladder = {
  v: 1;
  outcomeId: string | null;
  label: string;
  market: number | null;
  rungs: Rung[];
  best: Rung | null;
  /** The gap of the best rung in chance units, only when its record passes and the gap is larger than the cost to act. */
  gap: number | null;
  /** Why there is no figure, when no rung has one. */
  none: string | null;
  /** outside3: the card's family (ladder-card.ts). */
  family?: Family;
  /** outside3 (register 2026-12-22-outside3-disagreement): the plain sentence when rungs a/b and c disagree by more than their own error. */
  disagree?: string;
};

export type LadderInputs = {
  venue: string;
  family: Family;
  outcome: { id: string; label: string; price: number | null; category: string } | null;
  /** The stored outside view (rungs a and b together, outside-view.ts) when one prices this outcome. */
  view: { chance: number | null; sources: number; at: string | null; cost: number | null; beyond: boolean; proxies: number; stale?: number } | null;
  rates: BaseRates | null;
  /** A one-winner field and how many outcomes it lists. */
  field: { n: number } | null;
  /** The registered records: which (rung, family) cells pass. Absent: nothing has been scored, so every rung is context. */
  passes: (rung: Rung["id"], family: Family) => { passes: boolean; line: string };
  /** outside2: the record line of an added base rate (ladder-record.ts addedRecordLine); without it a fixed line. */
  added?: (level: "extreme" | "pooled") => string;
  /** What it costs to act on a gap of this sign here (outside-view.ts costOf); without it no gap is shown. */
  cost?: (sign: 1 | -1) => number | null;
  now: number;
};

const age = (at: string | null, now: number) => {
  const t = at ? Date.parse(at) : NaN;
  return Number.isFinite(t) ? Math.max(0, Math.round(((now - t) / 3600_000) * 100) / 100) : null;
};

export function ladderOf(x: LadderInputs): Ladder {
  const rungs: Rung[] = [];
  const o = x.outcome;
  const rec = (id: Rung["id"]) => x.passes(id, x.family);
  if (x.view && x.view.chance != null && x.view.sources > 0) {
    const r = rec("a");
    const stale = (x.view.stale ?? 0) >= x.view.sources;
    rungs.push({ id: "a", name: x.view.sources === 1 ? "another venue or forecast" : `${x.view.sources} venues and forecasts`, chance: x.view.chance, n: x.view.sources, asOf: x.view.at, ageHours: age(x.view.at, x.now), rule: `The same question priced elsewhere (paired word for word) or a forecast worked out for this outcome, weighted by kind, recency and liquidity (outside-view.ts, version 1).${stale ? ` Stale: ${x.view.sources === 1 ? "its source is" : "every source is"} more than 72 hours old.` : ""}`, record: r.passes ? "passes" : "context", recordLine: r.line, stale });
  }
  if (o) {
    const v1 = rateOf(x.rates, x.venue, o.id, o.category, o.price);
    const b = v1 && v1.chance != null ? v1 : (extendedRate(x.rates, x.venue, o.id, o.category, o.price) ?? v1);
    if (b) {
      const r = rec("c");
      const ageHours = age(x.rates?.at ?? null, x.now);
      const stale = ageHours != null && ageHours > STALE_RATES_HOURS;
      const extra = b.level === "extreme" || b.level === "pooled";
      // The registered additions are context whatever their verdicts (display rules c and d); version 1 keeps its record.
      const line = b.chance == null ? "Under the bar: no figure to lean on." : extra ? (x.added ?? addedRecord)(b.level as "extreme" | "pooled") : r.line;
      rungs.push({ id: "c", name: "base rate", chance: b.chance, n: b.n, asOf: x.rates?.at ?? null, ageHours, rule: `${b.rule}${stale ? ` Stale: the table was worked out ${Math.round(ageHours! / 24) >= 2 ? `${Math.round(ageHours! / 24)} days` : `${Math.round(ageHours!)} hours`} ago (it is rebuilt at least every six hours).` : ""}`, record: b.chance != null && !extra && r.passes ? "passes" : "context", recordLine: line, stale, level: b.level });
    }
  }
  if (x.field && x.field.n >= 2 && !rungs.some((r) => r.chance != null)) {
    rungs.push({ id: "d", name: "even split", chance: 1 / x.field.n, n: x.field.n, asOf: null, ageHours: null, rule: `If one of the ${x.field.n} listed outcomes wins, an even split is 1 in ${x.field.n} each: a floor shown only when nothing else exists, not a forecast.`, record: "context", recordLine: "Never scored as a forecast: a floor only." });
  }
  const best = rungs.find((r) => r.chance != null) ?? null;
  const market = o?.price ?? null;
  let gap: number | null = null;
  if (best && best.record === "passes" && market != null && best.chance != null) {
    const g = best.chance - market;
    // Rung a's gap is shown only where the card's own rule says it is larger than fees and the sources' spread; any
    // other rung's only where it is larger than what it costs to act on it here (fee plus the distance to the quote).
    const cost = best.id === "a" ? null : x.cost ? x.cost(g >= 0 ? 1 : -1) : null;
    if (best.id === "a" ? x.view?.beyond === true : cost != null && Math.abs(g) > cost) gap = Math.round(g * 10000) / 10000;
  }
  let none: string | null = null;
  if (!best) {
    const few = rungs.find((r) => r.id === "c");
    none = few ? `few settled, n=${few.n}` : !o || o.price == null ? "no stored price for this outcome" : bandOf(o.price) < 0 ? "priced under 2¢ or over 98¢: all but decided" : x.rates ? "no settled history for this series or family yet" : "the base rates have not been worked out yet";
  }
  return { v: 1, outcomeId: o?.id ?? null, label: o?.label ?? "", market, rungs, best, gap, none };
}

/** The board cell's short text: "base rate 27% · n 412", "2 venues 23% · 2 h", "even split 10%", "few settled, n=12". */
export function ladderChip(l: Pick<Ladder, "best" | "none" | "gap">): string {
  const b = l.best;
  if (!b || b.chance == null) return l.none ?? "no outside evidence";
  const pct = `${Math.round(b.chance * 100)}%`;
  const tail = b.id === "c" ? `n ${b.n?.toLocaleString("en-US")}` : b.id === "d" ? "floor" : b.ageHours == null ? `${b.n} src` : b.ageHours < 1 ? `${Math.max(1, Math.round(b.ageHours * 60))} min` : b.ageHours < 48 ? `${Math.round(b.ageHours)} h` : `${Math.round(b.ageHours / 24)} d`;
  const head = b.id === "a" ? (b.n === 1 ? "elsewhere" : `${b.n} sources`) : b.name;
  return `${head} ${pct} · ${tail}${b.stale ? " · stale" : ""}`;
}

const ageWords = (h: number | null) => (h == null ? null : h < 1 ? `${Math.max(1, Math.round(h * 60))} min old` : h < 48 ? `${Math.round(h)} h old` : `${Math.round(h / 24)} days old`);

/** One rung in one line, for the hover and the panel's list: figure, source, age, n, rule, record. */
export function rungLine(r: Rung): string {
  const fig = r.chance == null ? "no figure" : `${Math.round(r.chance * 100)}%`;
  const age = ageWords(r.ageHours);
  const n = r.id === "c" ? `n ${r.n?.toLocaleString("en-US")} sides` : r.id === "a" ? `${r.n} ${r.n === 1 ? "source" : "sources"}` : `${r.n} outcomes`;
  return `${r.name[0].toUpperCase()}${r.name.slice(1)}: ${fig} (${[n, age].filter(Boolean).join(", ")}). ${r.rule} ${r.recordLine}${r.liveLine ? ` ${r.liveLine}` : ""}`;
}

/** The hover of the board cell: every rung, then what the cell's wording means. */
export function ladderTitle(l: Ladder): string {
  const head = l.label ? `Outside views of "${l.label}"${l.market != null ? ` (the market: ${Math.round(l.market * 100)}%)` : ""}:` : "Outside views:";
  if (!l.rungs.length) return `${head} none. ${l.none ?? ""}`.trim();
  const tail = l.gap != null ? "The gap is shown because this view's own record matches or beats the market and the gap is larger than the cost to act." : "Shown as context: no view here has a record on settled questions that matches or beats the market, so no gap is drawn and none is a pick.";
  return `${head}\n${l.rungs.map(rungLine).join("\n")}${l.disagree ? `\n${l.disagree}` : ""}\n${tail}`;
}

export type LadderCounts = { a: number; c: number; d: number; few: number; none: number; passing: number };

/** The board header's one sentence on the ladder across every event in scope. */
export function ladderCountsLine(lc: LadderCounts): string {
  const n = (x: number) => x.toLocaleString("en-US");
  const total = lc.a + lc.c + lc.d + lc.few + lc.none;
  const have = lc.a + lc.c + lc.d;
  return `Outside views: ${n(have)} of ${n(total)} open events have one (${n(lc.a)} another venue or forecast, ${n(lc.c)} a base rate, ${n(lc.d)} an even split); ${n(lc.few)} have too few settled questions to give one and ${n(lc.none)} have none. ${lc.passing ? `${n(lc.passing)} rest on a record that matches or beats the market.` : "All are context: none rests on a record that matches the market."}`;
}

// kpm196 (register 2027-01-01-kpm196-outside-view-v3-forward): version 3 of the outside view. A source's lowest price says "this or
// less" and its highest "this or more", so such a figure is a range; a Yes must hold at the low end of what the sources say and a No
// at the high end. A source known to ask another question is not counted, and where its words are not stored the row says so.
// Everything else is version 2's (kpm156/newest.ts), which this file calls and does not change. Pure; the second program for the same
// two ends is range-b.ts.
import { outsideView, VIEW_WORDS, type OutsideView, type ViewFocus, type ViewVerdict } from "../bet-outside/outside-view.ts";
import type { OutsideRow } from "../bet-outside/outside-read.ts";
import { newestRows, type Newest, type Picked, type PredictItField } from "../kpm156/newest.ts";
import { pairPoints, pointSide, type PointDiff } from "../pair-points.ts";

export { V3_ID } from "./words.ts";
export type Range = readonly [low: number, high: number];

/** The lowest and highest price a source can show. Absent: a figure that is worked out and has neither. */
export const ENDS: Readonly<Record<string, Range>> = { predictit: [0.01, 0.99], manifold: [0.01, 0.99], kalshi: [0.01, 0.99], polymarket: [0.001, 0.999] };
const EPS = 1e-9;
/** Kalshi lists some questions in tenths of a cent: a figure past its usual end shows that this one is. */
const endsOf = (source: string, p: number): Range | undefined => (source === "kalshi" && (p < 0.01 - EPS || p > 0.99 + EPS) ? [0.001, 0.999] : ENDS[source]);

/** What one shown figure can mean. */
export function rangeOf(source: string, p: number): Range {
  const e = endsOf(source, p);
  return !e ? [p, p] : p <= e[0] + EPS ? [0, e[0]] : p >= e[1] - EPS ? [e[1], 1] : [p, p];
}
const wide = (r: Range) => r[1] - r[0] > EPS;

/** PredictIt's figure for one choice of a field, scaled so that the field adds to 100%, with the other choices' own ranges. */
export function fieldRange(field: PredictItField, choice: string): { range: Range; own: Range; atEnd: number } | null {
  const at = field.choices.length === 1 ? 0 : field.choices.findIndex((c) => c.name === choice), mine = field.choices[at];
  if (!mine || mine.chance == null) return null;
  const own = rangeOf("predictit", mine.chance);
  if (field.choices.length === 1) return { range: own, own, atEnd: 0 };
  let low = 0, high = 0, atEnd = 0;
  field.choices.forEach((c, i) => {
    if (i === at || c.chance == null) return;
    const r = rangeOf("predictit", c.chance);
    low += r[0]; high += r[1];
    if (wide(r)) atEnd++;
  });
  return { range: [own[0] + high > 0 ? own[0] / (own[0] + high) : 0, own[1] / (own[1] + low)], own, atEnd };
}

// ------------------------------------------------------------------ is it the same question

/** same: both rules held and every point alike. open: a point is left open. not stored: we hold no words of the source's rule. ours: worked out for this bet. */
export type Known = "same" | "open" | "not stored" | "ours" | "different";
/** What is held of a source's own words, by its address (words-kept.ts). */
export type SourceWords = Readonly<Record<string, { rule?: string }>>;
export type Here = { venue: string; id: string; at: string | null; event: string; outcome: string; rule: string };

const VENUE: Record<string, string> = { kalshi: "Kalshi", polymarket: "Polymarket" };
/** pairPoints names its two sides Kalshi and Polymarket; here they are this exchange and the source. Quoted words stay as they are. */
const named = (words: string, here: string, source: string) => words.split(/(".*")/).map((t, i) => (i % 2 ? t : t.replace(/Kalshi|Polymarket/g, (w) => (w === "Kalshi" ? here : source)))).join("");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// With its capital: "may" and "march" are also verbs.
const MONTH = "(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\b";
/** The years and months some words name. "Before 2027" and "before January 2027" end where "in 2026" and "by December" do, so both are taken. */
export function datesIn(s: string): { years: Set<string>; months: Set<string> } {
  const years = new Set(s.match(/\b20\d\d\b/g) ?? []), months = new Set([...s.matchAll(new RegExp(`\\b${MONTH}`, "g"))].map((m) => m[1].slice(0, 3)));
  for (const m of s.matchAll(new RegExp(`\\b(?:before|by) (?:${MONTH}(?: 1(?:st)?\\b)?,? ?)?(20\\d\\d)?`, "gi"))) {
    const before = /^before/i.test(m[0]) || / 1(?:st)?\b/.test(m[0]), at = m[1] ? MONTHS.findIndex((x) => x.toLowerCase() === m[1].slice(0, 3).toLowerCase()) : -1;
    if (!before) continue;
    if (at >= 0) months.add(MONTHS[(at + 11) % 12]);
    if (m[2] && at <= 0) years.add(String(Number(m[2]) - 1));
  }
  return { years, months };
}
const apart = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size > 0 && b.size > 0 && ![...a].some((x) => b.has(x));

const side = (rule: string, event: string, outcome: string) => pointSide({ terms: null, closesAt: null, rule, event, outcome });
/** One source row against the bet here. `points`: the rule check of the two exchanges' listings, where the row is the other exchange's. */
export function sameQuestion(r: OutsideRow, here: Here, words: SourceWords, points: readonly PointDiff[] | undefined): { known: Known; said: string | null } {
  const name = r.sourceName, site = VENUE[here.venue] ?? here.venue;
  if (r.kind === "reference") return r.source === "sports" ? { known: "not stored", said: "The bookmakers' own rules on overtime and on games called off are not stored, so we have not shown that they settle as this bet does." } : { known: "ours", said: null };
  const judge = (d: readonly PointDiff[], say: (w: string) => string): { known: Known; said: string | null } => {
    const pays = d.find((x) => x.kind === "pays"), open = d[0];
    return pays ? { known: "different", said: `Not counted: ${name}'s question pays on something else. ${say(pays.words)}` } : open ? { known: "open", said: `Not shown to be the same question as ${name}'s. ${say(open.words)}` } : { known: "same", said: null };
  };
  if (r.kind === "exchange") return points ? judge(points, (w) => w) : { known: "not stored", said: `The two sites' rules are not both stored, so ${name}'s is not shown to be the same question.` };
  const theirs = `${r.question} ${r.pairs.find((p) => p.outcomeId === here.id)?.theirs ?? ""}`, ours = `${here.event} ${here.outcome}`;
  if (apart(datesIn(theirs).years, datesIn(`${ours} ${here.rule}`).years) || apart(datesIn(theirs).months, datesIn(`${ours} ${here.rule}`).months)) return { known: "different", said: `Not counted: ${name}'s question names another month or year.` };
  const rule = words[r.url]?.rule;
  if (!rule || !here.rule) return { known: "not stored", said: `${rule ? `${site}'s` : `${name}'s`} own rule is not stored. The two questions are worded alike, but that does not show they are the same.` };
  return judge(pairPoints(side(here.rule, here.event, here.outcome), side(rule, r.question, theirs.slice(r.question.length + 1))), (w) => named(w, site, name));
}

// ------------------------------------------------------------------ the rows, each end apart

/** Version 2's pick with two ends: `rows` hold each source's low end, `high` its high end. */
export type Ranged = Picked & { high: OutsideRow[]; known: Record<string, Known>; /** a counted source is not shown to ask the same question */ unsure: boolean };
const pct = (x: number) => `${Math.round(x * 1000) / 10}%`;
const whole = (x: number) => (x < 0.005 ? "under 1%" : x > 0.995 ? "over 99%" : `${Math.round(x * 100)}%`);
const cent = (x: number) => `${Math.round(x * 1000) / 10}¢`;

export function rangedRows(rows: readonly OutsideRow[], here: Here, other: { price: number | null; at: string | null } | null, n: Newest, words: SourceWords, points?: readonly PointDiff[]): Ranged {
  const known: Record<string, Known> = {}, asked: string[] = [], keep: OutsideRow[] = [];
  for (const r of rows) {
    if (r.relation !== "same" || !r.pairs.some((p) => p.outcomeId === here.id)) continue;
    const q = sameQuestion(r, here, words, points);
    // Two markets of one source: the one that is counted speaks for it.
    if (!(r.source in known) || known[r.source] === "different") known[r.source] = q.known;
    if (q.said) asked.push(q.said);
    if (q.known !== "different") keep.push(r);
  }
  const picked = newestRows(keep, here, other, n), ends: string[] = [], low: OutsideRow[] = [], high: OutsideRow[] = [];
  for (const r of picked.rows) {
    const pair = r.pairs[0], field = r.source === "predictit" ? n.fields[r.url] : undefined, f = field ? fieldRange(field, pair.theirs) : null;
    const range = f?.range ?? rangeOf(r.source, pair.chance), own = f?.own ?? range;
    if (wide(own)) {
      const e = endsOf(r.source, pair.chance) ?? ENDS[r.source];
      ends.push(own[0] === 0 ? `${r.sourceName} has no price under ${cent(e[0])}, so its figure means ${pct(e[0])} or less. It can back a No, never a Yes.` : `${r.sourceName} has no price over ${cent(e[1])}, so its figure means ${pct(e[1])} or more. It can back a Yes, never a No.`);
    }
    if (f?.atEnd) ends.push(`${f.atEnd} other ${f.atEnd === 1 ? "choice is" : "choices are"} at the lowest or highest price ${r.sourceName} has. Those prices can mean less or more than they show, so its chance of Yes here is anything from ${pct(range[0])} to ${pct(range[1])}. We use the end that makes our bet look worse: the lower for a Yes, the higher for a No.`);
    low.push({ ...r, pairs: [{ ...pair, chance: range[0] }] });
    high.push({ ...r, pairs: [{ ...pair, chance: range[1] }] });
  }
  return { rows: low, high, noFresh: picked.noFresh, said: [...new Set([...picked.said.filter((s) => !(ends.length && / choices add up to /.test(s))), ...ends, ...asked])], known, unsure: picked.rows.some((r) => known[r.source] === "open" || known[r.source] === "not stored") };
}

// ------------------------------------------------------------------ the joined view

export type JoinedView = OutsideView & { /** the joined low and high end; absent when every source is one figure */ range?: Range };

/** Both ends joined with version 1's weights. `chance` is the end that has to carry the lean: the low one for a Yes, the high one for a No. */
export function joinView(venue: string, focus: ViewFocus, low: readonly OutsideRow[], high: readonly OutsideRow[], now: number): JoinedView {
  const view = (rows: readonly OutsideRow[]) => outsideView(venue, focus, { rows: [...rows], state: "same" }, null, now);
  const L = view(low), H = view(high);
  if (L.chance == null || H.chance == null || low.every((r, i) => r.pairs.every((p, k) => Math.abs(p.chance - high[i].pairs[k].chance) < EPS))) return L;
  const range: Range = [L.chance, H.chance], both = { range, low: L.low, high: H.high };
  if (L.verdict === "thin" || L.market == null || L.gap == null || H.gap == null || L.cost == null || H.cost == null) return { ...L, ...both };
  const spread = L.n >= 2 ? Math.round((H.high! - L.low!) * 1e4) / 1e4 : null, m = L.market;
  const split = spread != null && spread >= 0.1 && L.low! < m && H.high! > m;
  const up = !split && L.gap > L.cost && L.gap > (spread ?? 0), down = !split && -H.gap > H.cost && -H.gap > (spread ?? 0);
  const verdict: ViewVerdict = split ? "disagree" : up ? "higher" : down ? "lower" : "agree", base = down ? H : L;
  const bar = Math.max(base.cost!, spread ?? 0), names = L.sources.map((s) => s.name).join(", ");
  return {
    ...base, ...both, spread, verdict, beyond: up || down, words: VIEW_WORDS[verdict],
    line: `Outside view of "${focus.label}": between ${pct(range[0])} and ${pct(range[1])} from ${names}, because a source's lowest price means "this or less"; the market says ${pct(m)}. ${VIEW_WORDS[verdict][0].toUpperCase()}${VIEW_WORDS[verdict].slice(1)}.`,
    change: up || down ? `It would read "agree" if the market moved to within ${cent(bar)} of ${whole(base.chance!)}, or if the outside figures moved toward the price.` : `It would lean only if the market stood more than ${cent(bar)} below ${pct(range[0])} or above ${pct(range[1])}.`,
  };
}

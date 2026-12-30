// kpm156, part 2 (register 2026-12-30-kpm156-outside-view-v2-forward): the outside view, version 2. The same sources and
// weights as version 1 (bet-outside/outside-view.ts), read at their newest: the newest reference kept, the other
// exchange's newest price, PredictIt only as the middle of a two-sided quote and with a field of candidates scaled to add
// to 100%. A source counts only when its figure and the price here were read within an hour of each other. Version 1 and
// its records do not read this file. Pure; the second program for the same chance is newest-b.ts.
import type { OutsideRow } from "../bet-outside/outside-read.ts";
import { FIELD_WHOLE } from "../bet-value.ts";

export const V2_ID = "2026-12-30-kpm156-outside-view-v2-forward";
/** A chance and a price further apart than this are not set against each other. */
export const TOGETHER_MIN = 60;

/** kv: every PredictIt market as last read, by its address: each choice's figure and how it was made. */
export const PREDICTIT_KEY = "predictit-fields";
export type PredictItField = { at: string; choices: Array<{ name: string; chance: number | null; how: "mid" | "last" | null }> };
export type PredictItFields = Record<string, PredictItField>;

export type LiveRef = { venue: string; id: string; family: string; p: number; asOf: string | null };
export type Newest = { refs: ReadonlyMap<string, LiveRef>; fields: PredictItFields };
export const refKey = (venue: string, id: string, family: string) => `${venue}|${id}|${family}`;

export type Picked = {
  /** One row per source figure, this outcome's own chance in it. */
  rows: OutsideRow[];
  /** Set when no figure is within an hour of the price: the sentence to show. The rows are then the older ones. */
  noFresh: string | null;
  /** What was done to a figure or left out, in sentences. */
  said: string[];
};

const pct = (x: number) => `${Math.round(x * 100)}%`;
const apart = (a: string | null, b: string | null): number | null => {
  const m = Math.abs(Date.parse(a ?? "") - Date.parse(b ?? "")) / 60_000;
  return Number.isFinite(m) ? m : null;
};
const span = (min: number) => (min < 120 ? `${Math.round(min)} minutes` : min < 2880 ? `${Math.round(min / 60)} hours` : `${Math.round(min / 1440)} days`);

/** PredictIt's figure for one choice, or why it is not counted. */
export function predictItFigure(field: PredictItField | undefined, choice: string): { chance: number; at: string; said: string | null } | { chance: null; said: string } {
  const c = field?.choices.length === 1 ? field.choices[0] : field?.choices.find((x) => x.name === choice);
  if (!field || !c || c.chance == null) return { chance: null, said: "PredictIt's figure is not counted: how it was made is not stored." };
  if (c.how !== "mid") return { chance: null, said: `PredictIt has no two-sided quote on this now. Its last trade was at ${pct(c.chance)}; a last trade can be days old, so it is not counted.` };
  if (field.choices.length === 1) return { chance: c.chance, at: field.at, said: null };
  const sum = field.choices.reduce((s, x) => s + (x.chance ?? 0), 0);
  if (field.choices.some((x) => x.chance == null) || sum < FIELD_WHOLE) return { chance: null, said: `PredictIt's figure is not counted: its ${field.choices.length} choices do not all have a price, so they cannot be made to add up to 100%.` };
  return { chance: c.chance / sum, at: field.at, said: `PredictIt's ${field.choices.length} choices add up to ${pct(sum)}, so its ${pct(c.chance)} here counts as ${pct(c.chance / sum)}.` };
}

/** The rows version 2 counts for one outcome. `rows` are the stored same-question rows version 1 would use; `price` the listing's newest price time; `other` the same bet on the other exchange. */
export function newestRows(rows: readonly OutsideRow[], here: { venue: string; id: string; at: string | null }, other: { price: number | null; at: string | null } | null, n: Newest): Picked {
  const got: OutsideRow[] = [], said: string[] = [];
  for (const r of rows) {
    if (r.relation !== "same") continue;
    const pair = r.pairs.find((p) => p.outcomeId === here.id);
    if (!pair) continue;
    let chance: number | null = pair.chance, asOf = r.asOf;
    if (r.kind === "exchange") {
      if (other?.price != null) [chance, asOf] = [other.price, other.at];
    } else if (r.kind === "reference") {
      const ref = n.refs.get(refKey(here.venue, here.id, r.source));
      if (ref) [chance, asOf] = [ref.p, ref.asOf];
    } else if (r.source === "predictit") {
      const f = predictItFigure(n.fields[r.url], pair.theirs);
      if (f.said) said.push(f.said);
      if (f.chance == null) continue;
      [chance, asOf] = [f.chance, f.at];
    }
    got.push({ ...r, asOf, pairs: [{ ...pair, chance }] });
  }
  const near = (r: OutsideRow) => (apart(r.asOf, here.at) ?? Infinity) <= TOGETHER_MIN;
  const fresh = got.filter(near), old = got.filter((r) => !near(r));
  const ages = (xs: readonly OutsideRow[]) => [...new Set(xs.map((r) => { const m = apart(r.asOf, here.at); return `${r.sourceName}'s figure and the price here ${m == null ? "have no known time between them" : `were read ${span(m)} apart`}`; }))].join("; ");
  if (fresh.length) return { rows: fresh, noFresh: null, said: [...new Set([...said, ...(old.length ? [`Not counted: ${ages(old)}.`] : [])])] };
  return { rows: old, noFresh: old.length ? `No fresh chance: ${ages(old)}. What happened in between is in only one of them.` : null, said: [...new Set(said)] };
}

/** The outside contract a listing is set against, so two listings with the same one can stand in one row. Crowds only: a reference is worked out for each listing apart. */
export function sameContract(rows: readonly OutsideRow[], id: string): string | null {
  for (const r of rows) if (r.relation === "same" && r.kind === "crowd" && r.url) { const p = r.pairs.find((x) => x.outcomeId === id); if (p) return `${r.url}|${p.theirs}`; }
  return null;
}

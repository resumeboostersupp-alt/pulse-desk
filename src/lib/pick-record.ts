// How the two picks on the events pages have done against each other: the crowd's pick and this site's, on events
// that have since settled. Counted from the site's own forward ledger (rows written before the outcome existed).
// Pure arithmetic, kept apart from the database so it can be tested.
import { rungOf } from "./bets.ts";

export type PickRow = {
  group: string;
  title: string;
  slot: string;
  label: string;
  crowd: number;
  ours: number | null;
  hit: boolean;
  /** The weight the model had when the row was written; null on rows from before the pick rule (2026-12-02). */
  b?: number | null;
  /**
   * Whether the row's event is one where exactly one outcome can win, as written by the collector. A ladder of
   * "above X" rungs, or a set of separate yes/no questions, is not: its "likeliest outcome" is not a pick the page
   * shows (audit C4). null or missing on rows written before 2026-12-05; then it is worked out from the rows.
   */
  oneWinner?: boolean | null;
};

export type PickTally = {
  group: string;
  /** Settled events where both picks could be named. */
  events: number;
  crowdRight: number;
  oursRight: number;
  /** Events written under the pick rule, where the pick shown was the crowd's because the model had no earned say. */
  deferred: number;
  /** How often the pick actually shown as "Our pick" was right: the model's before the rule, the crowd's while deferring. */
  shownRight: number;
  /** Events where the two picked differently, and who was right on those. */
  differed: number;
  crowdRightWhenDiffered: number;
  oursRightWhenDiffered: number;
  /** Mean squared miss of each side's chances on the same rows (lower is better). */
  rows: number;
  crowdMiss: number | null;
  oursMiss: number | null;
};

/** Yes-or-no lines (a player reaching a total) are one pick each; everything else is one pick per event: its likeliest outcome. */
const perLine = (group: string) => group === "Props";

/**
 * Whether an event's rows can be scored as "the crowd's likeliest outcome against ours" (audit C4). Only an event
 * where exactly one outcome can win can be. The collector's own flag decides when it wrote one. For older rows:
 * more than one outcome came true (so they were not exclusive), or every label reads as a rung of a ladder ("Above
 * 3.1%", "250 or more", "By March 31"). An Economy ladder's card shows the crowd's MIDDLE, not its surest rung, and
 * a set of separate yes/no questions has no single pick at all, so scoring their top-priced row measured a pick the
 * page never showed.
 */
export function scorablePick(list: PickRow[]): boolean {
  const flags = list.map((r) => r.oneWinner).filter((x): x is boolean => typeof x === "boolean");
  if (flags.length) return flags.every((x) => x);
  if (list.filter((r) => r.hit).length > 1) return false;
  // A ladder is every row a rung. A set of ranges with an open-ended bucket at each end ("39° or below", "40° to
  // 41°", ..., "50° or above") is one-winner and stays scorable.
  return !(list.length >= 2 && list.every((r) => isRung(r.label)));
}

/** "Above 3.1%", "At least 40", "By March 31", and the figure-first forms "250 or more", "3% or below". */
function isRung(label: string): boolean {
  if (rungOf(label) != null) return true;
  const s = label.trim();
  return (s.match(/\d[\d,]*\.?\d*/g) ?? []).length === 1 && /\bor (more|above|higher|greater|over|below|less|fewer|lower|under)$/i.test(s);
}

export function pickRecord(rows: PickRow[]): PickTally[] {
  const out = new Map<string, PickTally>();
  const cell = (group: string) => {
    let c = out.get(group);
    if (!c) out.set(group, (c = { group, events: 0, crowdRight: 0, oursRight: 0, deferred: 0, shownRight: 0, differed: 0, crowdRightWhenDiffered: 0, oursRightWhenDiffered: 0, rows: 0, crowdMiss: null, oursMiss: null }));
    return c;
  };
  const miss = new Map<string, { crowd: number; ours: number }>();
  const score = (group: string, crowdRight: boolean, oursRight: boolean, differ: boolean, deferred: boolean) => {
    const c = cell(group);
    c.events += 1;
    if (deferred) c.deferred += 1;
    if (deferred ? crowdRight : oursRight) c.shownRight += 1;
    if (crowdRight) c.crowdRight += 1;
    if (oursRight) c.oursRight += 1;
    if (differ) {
      c.differed += 1;
      if (crowdRight) c.crowdRightWhenDiffered += 1;
      if (oursRight) c.oursRightWhenDiffered += 1;
    }
  };
  // Only the first day an event was written down counts: one forecast per event, made as early as the ledger has it.
  const events = new Map<string, PickRow[]>();
  for (const r of rows) {
    if (r.ours == null || !(r.crowd > 0 && r.crowd < 1)) continue;
    const group = r.group === "Climate" ? "Weather" : r.group;
    const key = perLine(group) ? `${group}|${r.title}|${r.label}` : `${group}|${r.title}`;
    const list = events.get(key);
    if (!list) events.set(key, [{ ...r, group }]);
    else if (r.slot < list[0].slot) events.set(key, [{ ...r, group }]);
    else if (r.slot === list[0].slot) list.push({ ...r, group });
  }
  for (const list of events.values()) {
    const group = list[0].group;
    // A one-winner field whose prices add up to more than 1 (the exchange's margin) is scaled to 1 before the crowd's
    // miss is worked out, as our own chances are (dataaudit3 B7: four ranges at 0.27 each scored the crowd as if it
    // gave 108 in 100). Fields adding to less are left as they are (an outcome may be missing from the ledger).
    const total = !perLine(group) && list.length >= 2 && scorablePick(list) ? list.reduce((t, r) => t + r.crowd, 0) : 1;
    const scale = total > 1 ? 1 / total : 1;
    for (const r of list) {
      const m = miss.get(group) ?? { crowd: 0, ours: 0 };
      const y = r.hit ? 1 : 0;
      m.crowd += (r.crowd * scale - y) ** 2;
      m.ours += ((r.ours as number) - y) ** 2;
      miss.set(group, m);
      cell(group).rows += 1;
    }
    if (perLine(group)) {
      const r = list[0];
      const crowdYes = r.crowd >= 0.5;
      const oursYes = (r.ours as number) >= 0.5;
      score(group, crowdYes === r.hit, oursYes === r.hit, crowdYes !== oursYes, r.b === 0);
      continue;
    }
    if (list.length < 2) continue;
    // Brier rows above still count every contract (each is its own yes/no); only the named pick needs one winner.
    if (!scorablePick(list)) continue;
    const crowdTop = [...list].sort((a, b) => b.crowd - a.crowd)[0];
    const oursTop = [...list].sort((a, b) => (b.ours as number) - (a.ours as number))[0];
    score(group, crowdTop.hit, oursTop.hit, crowdTop.label !== oursTop.label, list[0].b === 0);
  }
  for (const [group, m] of miss) {
    const c = cell(group);
    c.crowdMiss = c.rows ? m.crowd / c.rows : null;
    c.oursMiss = c.rows ? m.ours / c.rows : null;
  }
  return [...out.values()].sort((a, b) => b.events - a.events);
}

/**
 * One plain sentence for a page: who has been right more often, and how much there is to go on. The 620 to 780 is the
 * sign-test sample for 80% power to tell 55% from 50% (one-sided 5%: 615; two-sided: 782), counted on decisive
 * disagreements only: where both picks were wrong the event says nothing about which is better.
 */
export function pickLine(t: PickTally | undefined): string {
  if (!t || t.events === 0) return "No event with both picks has settled yet, so there is no score to show.";
  const unit = t.group === "Props" ? "lines" : "events";
  const base = `On ${t.events.toLocaleString()} settled ${unit} the crowd's pick was right ${t.crowdRight.toLocaleString()} times and ours ${t.oursRight.toLocaleString()}.`;
  const rule = t.deferred > 0 ? ` On ${t.deferred.toLocaleString()} of them the pick shown as ours at the time was the crowd's; those are scored here by what our own forecast said.` : "";
  if (t.differed === 0) return `${base} The two never picked differently.${rule}`;
  const lead = t.oursRightWhenDiffered > t.crowdRightWhenDiffered ? "ours has been right more often" : t.oursRightWhenDiffered < t.crowdRightWhenDiffered ? "the crowd has been right more often" : "they are level";
  return `${base} They picked differently ${t.differed.toLocaleString()} times: the crowd was right on ${t.crowdRightWhenDiffered.toLocaleString()} of those and ours on ${t.oursRightWhenDiffered.toLocaleString()}, so where they disagree ${lead}. About 620 to 780 disagreements where exactly one of the two was right are needed to tell a 55-to-45 edge from luck.${rule}`;
}

/** Disagreements needed on a page before our own call can be named the pick with the better record (register: 2026-12-02-our-pick-rule, amendment 2). */
export const MIN_DIFFERED = 20;
/** Pages whose own call has lost a registered test against the crowd; the entry named stands until a later test passes. */
export const LOST_TESTS: Record<string, string> = { Weather: "2026-12-02-weather-corrected-pick-hit" };

export type Better = { side: "ours" | "crowd"; why: string };

/** Which of the two picks has the better record on a page so far. A statement about the record, never a promise. */
/** The line said once above a page's cards (tabs1 stage A): the pick the cards name and the reason, in one sentence. */
export function betterPickRuleLine(b: Better): string {
  return `On every card below, "Pick with the better record" names ${b.side === "ours" ? "our own pick" : "the crowd's pick"}: ${b.why}.`;
}

export function betterPick(group: string, t: PickTally | undefined): Better {
  const n = t?.differed ?? 0;
  const c = t?.crowdRightWhenDiffered ?? 0;
  const o = t?.oursRightWhenDiffered ?? 0;
  if (LOST_TESTS[group]) return { side: "crowd", why: "our own call lost its test against the crowd on past events here" };
  if (n === 0) return { side: "crowd", why: "the two have not yet differed on a settled event here, and the price is the default until our call has a record" };
  if (n < MIN_DIFFERED) return { side: "crowd", why: `the two have differed on only ${n} settled ${n === 1 ? "event" : "events"} here (crowd right ${c}, ours ${o}); ${MIN_DIFFERED} are needed before our call can lead` };
  if (o >= c) return { side: "ours", why: `where the two differed, ours was right ${o} times and the crowd's ${c}. A lead this small can be luck` };
  return { side: "crowd", why: `where the two differed, the crowd's was right ${c} times and ours ${o}` };
}

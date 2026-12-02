// How the two picks on the events pages have done against each other: the crowd's pick and this site's, on events
// that have since settled. Counted from the site's own forward ledger (rows written before the outcome existed).
// Pure arithmetic, kept apart from the database so it can be tested.

export type PickRow = { group: string; title: string; slot: string; label: string; crowd: number; ours: number | null; hit: boolean };

export type PickTally = {
  group: string;
  /** Settled events where both picks could be named. */
  events: number;
  crowdRight: number;
  oursRight: number;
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

export function pickRecord(rows: PickRow[]): PickTally[] {
  const out = new Map<string, PickTally>();
  const cell = (group: string) => {
    let c = out.get(group);
    if (!c) out.set(group, (c = { group, events: 0, crowdRight: 0, oursRight: 0, differed: 0, crowdRightWhenDiffered: 0, oursRightWhenDiffered: 0, rows: 0, crowdMiss: null, oursMiss: null }));
    return c;
  };
  const miss = new Map<string, { crowd: number; ours: number }>();
  const score = (group: string, crowdRight: boolean, oursRight: boolean, differ: boolean) => {
    const c = cell(group);
    c.events += 1;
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
    for (const r of list) {
      const m = miss.get(group) ?? { crowd: 0, ours: 0 };
      const y = r.hit ? 1 : 0;
      m.crowd += (r.crowd - y) ** 2;
      m.ours += ((r.ours as number) - y) ** 2;
      miss.set(group, m);
      cell(group).rows += 1;
    }
    if (perLine(group)) {
      const r = list[0];
      const crowdYes = r.crowd >= 0.5;
      const oursYes = (r.ours as number) >= 0.5;
      score(group, crowdYes === r.hit, oursYes === r.hit, crowdYes !== oursYes);
      continue;
    }
    if (list.length < 2) continue;
    const crowdTop = [...list].sort((a, b) => b.crowd - a.crowd)[0];
    const oursTop = [...list].sort((a, b) => (b.ours as number) - (a.ours as number))[0];
    score(group, crowdTop.hit, oursTop.hit, crowdTop.label !== oursTop.label);
  }
  for (const [group, m] of miss) {
    const c = cell(group);
    c.crowdMiss = c.rows ? m.crowd / c.rows : null;
    c.oursMiss = c.rows ? m.ours / c.rows : null;
  }
  return [...out.values()].sort((a, b) => b.events - a.events);
}

/** One plain sentence for a page: who has been right more often, and how much there is to go on. */
export function pickLine(t: PickTally | undefined): string {
  if (!t || t.events === 0) return "No event with both picks has settled yet, so there is no score to show.";
  const base = `On ${t.events.toLocaleString()} settled ${t.group === "Props" ? "lines" : "events"} the crowd's pick was right ${t.crowdRight.toLocaleString()} times and ours ${t.oursRight.toLocaleString()}.`;
  if (t.differed === 0) return `${base} The two never picked differently.`;
  const lead = t.oursRightWhenDiffered > t.crowdRightWhenDiffered ? "ours has been right more often" : t.oursRightWhenDiffered < t.crowdRightWhenDiffered ? "the crowd has been right more often" : "they are level";
  const few = t.differed < 30 ? " Too few to tell them apart yet." : "";
  return `${base} They picked differently ${t.differed.toLocaleString()} times: the crowd was right on ${t.crowdRightWhenDiffered.toLocaleString()} of those and ours on ${t.oursRightWhenDiffered.toLocaleString()}, so where they disagree ${lead}.${few}`;
}

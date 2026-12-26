// audit23 (register 2026-12-25-audit23-gap-reading-by-rule): how the 2027-03-06 reading of the gap sightings record
// (2026-12-06-h10-gap-sightings) separates the spells logged under each of its rules. The registered reading itself is
// unchanged and is written over every spell, as registered; this gives the same reading per rule beside it.
//
// No row says which rule logged it, so a spell belongs to the rule in force at its first sighting. A rule starts at the
// time its code reached main (the commit time below, fixed facts of the repository); spells first seen in the
// TRANSITION_MS after that, while the deploy may not yet have carried it, are counted apart and in neither rule.
// A spell still open when a later rule starts stays with the rule it began under and is counted in `spans`.

/** A rule change of the gap record: which spells it touched and when its code reached main. */
export type GapRule = { id: string; at: string; source: "gaps" | "related"; kinds: readonly string[] | "all"; transitionMs?: number };

/** Every amendment that changed which spells are logged or the dollars written for them, oldest first. */
export const GAP_RULES: readonly GapRule[] = [
  { id: "2026-12-23-audit16-gap-sightings-field-fee", at: "2026-12-23T14:20:35Z", source: "gaps", kinds: ["field"] },
  { id: "2026-12-24-audit20-gap-sightings-at-size", at: "2026-12-24T17:10:56Z", source: "gaps", kinds: ["cross", "ladder"] },
  { id: "2026-12-24-audit20-gap-sightings-at-size", at: "2026-12-24T17:10:56Z", source: "related", kinds: "all" },
  { id: "2026-12-24-audit21-gap-books-walked", at: "2026-12-25T01:10:30Z", source: "gaps", kinds: ["cross"] },
  { id: "2026-12-25-audit22-gap-record-at-100", at: "2026-12-25T10:31:48Z", source: "gaps", kinds: ["cross", "ladder"] },
  { id: "2026-12-25-audit22-gap-fields-at-sets", at: "2026-12-25T10:31:48Z", source: "gaps", kinds: ["field"] },
];

/** Spells first seen this long after a rule's commit are in transition: the deploy may not have carried it yet. */
export const TRANSITION_MS = 3 * 3600_000;
/** The registered reading's bar (2026-12-06-h10-gap-sightings passRule): median spell of 30 minutes over 30 spells. */
export const LASTING = { medianMinutes: 30, minSpells: 30 } as const;

export type Spell = { source: string; kind: string; firstSeen: number; lastSeen: number; checks: number; bestProfit: number };

const touches = (r: GapRule, s: Pick<Spell, "source" | "kind">) => r.source === s.source && (r.kinds === "all" || r.kinds.includes(s.kind));

/** The rules that touched one source and kind, oldest first, as start times (ms). */
export function rulesFor(source: string, kind: string, rules: readonly GapRule[] = GAP_RULES): Array<{ id: string; at: number; transitionMs: number }> {
  // e2e8: a rule whose start is its first deployed check (not a commit time) has no transition (transitionMs 0).
  return rules.filter((r) => touches(r, { source, kind })).map((r) => ({ id: r.id, at: Date.parse(r.at), transitionMs: r.transitionMs ?? TRANSITION_MS })).filter((r) => Number.isFinite(r.at)).sort((a, b) => a.at - b.at);
}

/**
 * The rule a spell was logged under: "original" before the first rule that touched its kind, else that rule's id;
 * "in transition" when first seen within TRANSITION_MS after a rule's commit. `spans` when it was still open at the
 * start of a later rule of its kind.
 */
export function ruleOf(s: Spell, rules: readonly GapRule[] = GAP_RULES): { rule: string; spans: boolean } {
  const rs = rulesFor(s.source, s.kind, rules);
  let rule = "original";
  let next: number | null = rs.length ? rs[0].at : null;
  for (let i = 0; i < rs.length; i++) {
    if (s.firstSeen >= rs[i].at) {
      rule = s.firstSeen < rs[i].at + rs[i].transitionMs ? "in transition" : rs[i].id;
      next = i + 1 < rs.length ? rs[i + 1].at : null;
    }
  }
  return { rule, spans: next != null && s.lastSeen >= next };
}

const quantile = (xs: number[], q: number): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
};

/** The registered reading's word for a set of spells: "lasting" at a median of 30 minutes over 30 spells, else "fleeting". */
export function readingOf(spells: ReadonlyArray<Pick<Spell, "firstSeen" | "lastSeen">>): { spells: number; medianMinutes: number | null; word: "lasting" | "fleeting"; tooFew: boolean } {
  const minutes = spells.map((s) => Math.max(0, (s.lastSeen - s.firstSeen) / 60000));
  const median = quantile(minutes, 0.5);
  const lasting = spells.length >= LASTING.minSpells && median != null && median >= LASTING.medianMinutes;
  return { spells: spells.length, medianMinutes: median == null ? null : Math.round(median * 10) / 10, word: lasting ? "lasting" : "fleeting", tooFew: spells.length < LASTING.minSpells };
}

export type EraRow = { source: string; kind: string; rule: string; spells: number; spans: number; seenOnce: number; medianMinutes: number | null; word: "lasting" | "fleeting"; tooFew: boolean; totalProfit: number };
export type EraTable = {
  /** The registered reading over every spell of a kind (both sources pooled by kind, as h10Table does). */
  pooled: Array<{ kind: string; spells: number; medianMinutes: number | null; word: "lasting" | "fleeting"; tooFew: boolean }>;
  /** The same reading per source, kind and rule. */
  byRule: EraRow[];
  /** The newest rule of each source and kind, whose reading is the one for the record as it is logged now. */
  current: Array<{ source: string; kind: string; rule: string }>;
};

/** The pooled reading as registered, and the same reading per rule beside it. */
export function eraTable(spells: readonly Spell[], rules: readonly GapRule[] = GAP_RULES): EraTable {
  const kinds = [...new Set(spells.map((s) => s.kind))].sort();
  const pooled = kinds.map((kind) => ({ kind, ...readingOf(spells.filter((s) => s.kind === kind)) }));
  const groups = new Map<string, { source: string; kind: string; rule: string; xs: Spell[]; spans: number }>();
  for (const s of spells) {
    const { rule, spans } = ruleOf(s, rules);
    const k = `${s.source}|${s.kind}|${rule}`;
    const g = groups.get(k) ?? { source: s.source, kind: s.kind, rule, xs: [], spans: 0 };
    g.xs.push(s);
    if (spans) g.spans += 1;
    groups.set(k, g);
  }
  const order = (g: { source: string; kind: string; rule: string }) => {
    if (g.rule === "original") return -1;
    if (g.rule === "in transition") return 1e15;
    const r = rulesFor(g.source, g.kind, rules).find((x) => x.id === g.rule);
    return r ? r.at : 1e15;
  };
  const byRule = [...groups.values()]
    .sort((a, b) => a.source.localeCompare(b.source) || a.kind.localeCompare(b.kind) || order(a) - order(b))
    .map((g) => ({ source: g.source, kind: g.kind, rule: g.rule, spans: g.spans, seenOnce: g.xs.filter((s) => s.checks <= 1).length, totalProfit: Math.round(g.xs.reduce((a, s) => a + (Number.isFinite(s.bestProfit) ? s.bestProfit : 0), 0) * 100) / 100, ...readingOf(g.xs) }));
  const pairs = [...new Map(spells.map((s) => [`${s.source}|${s.kind}`, { source: s.source, kind: s.kind }])).values()];
  const current = pairs.map((p) => {
    const rs = rulesFor(p.source, p.kind, rules);
    return { ...p, rule: rs.length ? rs[rs.length - 1].id : "original" };
  });
  return { pooled, byRule, current };
}

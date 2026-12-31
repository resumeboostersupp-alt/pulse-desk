// algo34: several answers of /api/jobs?mode=price-after-buy-counts put together. One call sees only the showings whose first price
// is still kept, so the spread of the moves needs a call every few hours. A showing seen twice counts once. Pure.
import { daysNeeded, decide, KINDS, RULE, spreadOf, type Group } from "./counts.ts";
import type { priceAfterCounts } from "./counts.server.ts";

export type Answer = Extract<Awaited<ReturnType<typeof priceAfterCounts>>, { ok: true }>;
export function pooled(answers: readonly Answer[]) {
  const last = [...answers].sort((a, b) => (a.at < b.at ? -1 : 1)).at(-1);
  if (!last) return [];
  const groups = [...new Map(answers.flatMap((a) => a.groups).map((g: Group) => [`${g.kind}|${g.wait}|${g.unit}|${g.shownAt}`, g])).values()];
  return KINDS.map(({ kind, name, main }) => {
    const of = (a: Answer) => a.kinds.find((k) => k.kind === kind)!, at = main === "day" ? "oneDay" : "oneHour", now = of(last);
    const s = spreadOf(groups.filter((g) => g.kind === kind && g.wait === main)), days = s.ofACase == null ? null : daysNeeded(now.newADay, s.ofACase, RULE.effect);
    const sum = (f: (a: Answer) => number) => answers.reduce((n, a) => n + f(a), 0);
    const kept = sum((a) => of(a).laterPrice[at].stored), gone = sum((a) => of(a).laterPrice[at].notStored), tried = sum((a) => of(a).controls[at]?.cases ?? 0), two = sum((a) => of(a).controls[at]?.with2 ?? 0);
    const stored = kept + gone ? kept / (kept + gone) : null, controlled = tried ? two / tried : null;
    return { kind, name, newADay: now.newADay, daysOfRows: now.daysOfRows, showings: s.groups, aCase: s.ofACase, stored, controlled, days, decision: decide({ today: last.at.slice(0, 10), daysOfRows: now.daysOfRows, groups: s.groups, stored, controlled, days }) };
  });
}

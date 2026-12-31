// audit34: does the second program say what the first says? Names what differs, never by how much: a difference found on the
// site is printed before anything is kept, and must not show a figure.
import type { BOut } from "./combination-b.ts";
import type { Scored, Unit } from "./combination.ts";
import { countsOf } from "./combination.ts";

/** 1e-9 on every figure; the two tails are worked out in different ways, one of them good to 2e-7. */
const near = (a: number | null, b: number | null, by: number) => a === b || (a != null && b != null && Math.abs(a - b) <= by);

export function differences(units: readonly Unit[], a: Scored, b: BOut): string[] {
  const out: string[] = [], c = countsOf(units);
  const say = (ok: boolean, what: string) => { if (!ok) out.push(what); };
  say(c.events === b.events, "events");
  say(c.earlierWithBoth === b.both[0] && c.laterWithBoth === b.both[1], "events with both figures");
  say((c.splitDay ?? "") === b.splitDay, "the split day");
  say(near(a.weight?.w ?? null, b.w, 1e-9), "the weight");
  say((a.weight?.best ?? null) === b.best, "the best rung");
  for (const x of a.cells) {
    const y = b.cells[x.id];
    say(x.n === y.n, `${x.id} count`);
    say(near(x.mean, y.mean, 1e-9), `${x.id} mean`);
    say(near(x.se, y.se, 1e-9), `${x.id} error`);
    say(near(x.subHalves[0], y.first, 1e-9) && near(x.subHalves[1], y.second, 1e-9), `${x.id} halves`);
    say(near(x.p, y.p, 1e-6), `${x.id} p`);
    // A p is multiplied by up to the family's size before it is compared with the bar.
    say(near(x.adjusted, y.adjusted, 1e-6 * a.familySize), `${x.id} corrected p`);
    say(x.verdict === y.verdict, `${x.id} verdict`);
    if (x.id === "C1") say(near(x.pMatch, b.match.p, 1e-6) && near(x.adjustedMatch, b.match.adjusted, 1e-6 * a.familySize), "C1 match");
  }
  a.ages.forEach((g, i) => say(g.events === b.ages[i] && near(g.mean, b.ageMeans[i] ?? null, 1e-9) && near(g.se, b.ageErrors[i] ?? null, 1e-9), `age group ${i + 1}`));
  return out;
}

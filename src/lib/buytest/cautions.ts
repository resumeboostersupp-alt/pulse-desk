// buytest2: one plain line for each of the 19 open tests whose way of pricing could decide its answer. Every figure is
// read from the stored run (research/buytest/round2-cautions.json); the tests themselves are not touched. Pure.
import run from "../../../research/buytest/round2-cautions.json" with { type: "json" };

export type Difference = { hold: number; points: number; fromTheStart: number; fromTheCost: number; fromTheWayOut: number };
export type Caution = { standIn?: string; differences?: Difference[]; alsoMissing?: string; cannot?: string };
export const CAUTIONS = run.tests as Record<string, Caution>;

const REASON = { fromTheWayOut: "it counts the best price in the window, which nobody can know to sell at", fromTheStart: "it starts from a price from before the news was out", fromTheCost: "it counts too little for the cost of trading" } as const;
const words = (x: number) => (x < 1 ? "under 1 point" : `about ${Math.round(x)} ${Math.round(x) === 1 ? "point" : "points"}`);

export function cautionLine(c: Caution): string {
  if (c.cannot) return `Read this test with care: its prices may differ from what a person could have had, and by how much cannot be measured yet. ${c.cannot}`;
  const d = [...(c.differences ?? [])].sort((a, b) => a.points - b.points), low = words(d[0].points), top = d[d.length - 1], high = words(top.points);
  const why = (Object.keys(REASON) as Array<keyof typeof REASON>).reduce((a, k) => (top[k] > top[a] ? k : a));
  return `Read this test with care: on similar past trades its way of counting looks ${low === high ? high : `${low.replace(/ points?$/, "")} to ${high.replace("about ", "")}`} better than a person could have done, mostly because ${REASON[why]}.${why === "fromTheStart" ? " That is the high side." : ""}`;
}
export const cautionFor = (id: string): string | null => (Object.hasOwn(CAUTIONS, id) ? cautionLine(CAUTIONS[id]) : null);

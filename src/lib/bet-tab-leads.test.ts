import assert from "node:assert/strict";
import { test } from "node:test";
import { biggestGaps, weatherDisagreements } from "./bet-tab-leads.ts";
import type { Field, FieldMatch } from "./odds.ts";

const city = (place: string, days: Array<{ day: string; settled?: boolean; rows: Array<[string, number, number | null, boolean?]> }>, today = "2026-12-07") => ({
  place,
  kind: "high" as const,
  today,
  days: days.map((d) => ({ day: d.day, settled: !!d.settled, rows: d.rows.map(([label, crowd, ours, loose]) => ({ label, crowd, ours, loose })) })),
});

test("weather lead: the next open day only, a decided day skipped, same favourite left out, largest gap first", () => {
  const out = weatherDisagreements([
    city("Chicago", [
      { day: "2026-12-07", settled: true, rows: [["41-42", 0.99, 0.23], ["43-44", 0.01, 0.59]] },
      { day: "2026-12-08", rows: [["43-44", 0.02, 0.4], ["45-46", 0.24, 0.5], ["47-48", 0.57, 0.07]] },
    ]),
    city("Miami", [{ day: "2026-12-08", rows: [["85-86", 0.75, 0.46], ["83-84", 0.12, 0.33]] }]),
    city("Austin", [{ day: "2026-12-08", rows: [["55-", 0.55, 0.23], ["56-57", 0.22, 0.36]] }]),
    // A loose quote is never the crowd's favourite.
    city("Boston", [{ day: "2026-12-08", rows: [["48-49", 0.9, 0.1, true], ["46-47", 0.12, 0.6]] }]),
  ]);
  assert.deepEqual(out.map((g) => g.place), ["Chicago", "Austin"]);
  assert.equal(out[0].crowdLabel, "47-48");
  assert.equal(out[0].oursLabel, "45-46");
  assert.equal(out[0].gapPts, 50);
  assert.equal(out[1].gapPts, 32);
});

const field = (venue: Field["venue"], title: string): Field => ({ venue, id: title, title, volume: 0, closes: null, outcomes: [] });

test("politics lead: widest shown gap first, names under 2% on both left out", () => {
  const m: FieldMatch[] = [
    { kalshi: field("Kalshi", "Israel PM"), poly: field("Polymarket", "Israel PM after"), shared: [
      { name: "Gadi Eizenkot", kalshi: 0.94, poly: 0.92, gap: 0.02 },
      { name: "Israel Katz", kalshi: 0.03, poly: 0.004, gap: 0.026 },
      { name: "Yossi Cohen", kalshi: 0.01, poly: 0.004, gap: 0.006 },
    ] },
    { kalshi: field("Kalshi", "2028"), poly: field("Polymarket", "2028 winner"), shared: [{ name: "Jon Ossoff", kalshi: 0.2, poly: 0.16, gap: 0.04 }] },
  ];
  const out = biggestGaps(m);
  assert.deepEqual(out.map((g) => g.name), ["Jon Ossoff", "Israel Katz", "Gadi Eizenkot"]);
  assert.equal(out[0].gapPts, 4);
  assert.equal(out[1].gapPts, 3);
});

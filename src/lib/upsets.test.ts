import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { atlasRates, auditRates, bandBounds, favouriteOf, perHundred, upsetTally, type GradedLastMark } from "./upsets.ts";
import { accuracy } from "./accuracy-results.ts";
import { archiveAtlas } from "./archive-atlas-results.ts";

const near = (a: number, b: number, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} is not ${b}`);
const mark = (price: number, yes: boolean, closes: string, venue = "polymarket"): GradedLastMark => ({ venue, id: `${price}-${closes}-${yes}`, price, day: closes, closes, yes });

describe("favouriteOf", () => {
  it("flips a cheap yes into the no it implies", () => {
    assert.deepEqual(favouriteOf(0.92), { side: "yes", chance: 0.92 });
    const f = favouriteOf(0.08);
    assert.equal(f.side, "no");
    near(f.chance, 0.92);
  });
});

describe("upsetTally", () => {
  it("counts both sure sides, and only the ones that lost are upsets", () => {
    const t = upsetTally([
      mark(0.95, true, "2026-11-01"), // yes at 95 won
      mark(0.93, false, "2026-11-03"), // yes at 93 lost: upset
      mark(0.05, true, "2026-11-05"), // no at 95 lost (yes at 5 won): upset
      mark(0.04, false, "2026-11-02"), // no at 96 won
      mark(0.5, false, "2026-11-04"), // not sure either way: not counted
      mark(0.85, false, "2026-11-06"), // under the floor
    ]);
    assert.equal(t.total, 4);
    assert.equal(t.lost, 2);
    assert.deepEqual(t.upsets.map((u) => [u.side, u.closes]), [["no", "2026-11-05"], ["yes", "2026-11-03"]]);
    near(t.upsets[0].chance, 0.95);
    assert.equal(t.since, "2026-11-01");
    assert.equal(t.until, "2026-11-05");
  });

  it("counts a mark at exactly 90 or exactly 10, keeps venues apart, and stops at the limit, newest first", () => {
    const rows = [mark(0.9, false, "2026-10-01", "kalshi"), mark(0.1, true, "2026-10-02", "kalshi"), ...Array.from({ length: 30 }, (_, i) => mark(0.97, false, `2026-09-${String(i + 1).padStart(2, "0")}`))];
    const t = upsetTally(rows, 0.9, 20);
    assert.equal(t.total, 32);
    assert.equal(t.lost, 32);
    assert.deepEqual(t.byVenue.kalshi, { total: 2, lost: 2 });
    assert.equal(t.upsets.length, 20);
    assert.equal(t.upsets[0].closes, "2026-10-02");
    assert.equal(t.upsets[19].closes, "2026-09-13");
  });

  it("returns an empty tally for no rows, and ignores a price out of range", () => {
    assert.deepEqual(upsetTally([mark(1.2, true, "2026-01-01")]), { total: 0, lost: 0, byVenue: {}, since: null, until: null, upsets: [] });
  });
});

describe("the rates in the results files", () => {
  it("reads the Polymarket audit's top and bottom bands", () => {
    const r = auditRates("polymarket", accuracy.polymarket);
    const top = accuracy.polymarket.bands.find((b) => b.from === 0.9)!;
    const bottom = accuracy.polymarket.bands.find((b) => b.to === 0.1)!;
    assert.equal(r.sure!.n, top.n);
    near(r.sure!.lost, 1 - top.came);
    assert.equal(r.long!.n, bottom.n);
    near(r.long!.won, bottom.came);
    assert.equal(r.from, accuracy.polymarket.from);
    assert.equal(r.note, null);
  });

  it("does not use the Kalshi audit, which read too few bets", () => {
    const r = auditRates("kalshi", accuracy.kalshi);
    assert.equal(r.sure, null);
    assert.ok(r.note);
  });

  it("pools the archive atlas's Kalshi cells a day before the close into tens", () => {
    assert.deepEqual(bandBounds("[90,95)"), [0.9, 0.95]);
    assert.deepEqual(bandBounds("[98,100]"), [0.98, 1]);
    const r = atlasRates(archiveAtlas.cells, "kalshi", "2021-07-13", "2025-12-19");
    const top = archiveAtlas.cells.filter((c) => c.exchange === "kalshi" && c.horizon === "1d" && ["[90,95)", "[95,98)", "[98,100]"].includes(c.band) && c.cameTrue != null && c.avgPrice != null);
    const n = top.reduce((s, c) => s + c.markets, 0);
    assert.equal(r.sure!.n, n);
    near(r.sure!.lost, 1 - top.reduce((s, c) => s + c.markets * (c.cameTrue as number), 0) / n);
    assert.equal(r.bands.length, 10);
    assert.equal(r.bets, r.bands.reduce((s, b) => s + b.n, 0));
    // Nothing for an exchange the archive did not score.
    assert.equal(atlasRates(archiveAtlas.cells, "polymarket", null, null).sure, null);
  });

  it("perHundred keeps a decimal under ten", () => {
    assert.equal(perHundred(0.0355), "3.5");
    assert.equal(perHundred(0.123), "12");
  });
});

describe("review: the Kalshi archive pool says what it leaves out", () => {
  it("names the shown cells only, and the top of the pooled bands", async () => {
    const { archiveAtlas } = await import("./archive-atlas-results.ts");
    const r = atlasRates(archiveAtlas.cells, "kalshi", "2021-07-13", "2025-12-19");
    assert.match(r.scope ?? "", /large enough to be shown/);
    assert.match(r.scope ?? "", /none of those cells is priced 98 or more/);
  });
});

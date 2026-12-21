// tabs20 item 3 (register 2026-12-21-tabs20-history-price-screen): the price screen on the real worst rows of the
// catalysts5 export read 2026-12-20 (price-screen-fixture.json: short windows of BKNG, KLAC, AKTS, TOVX, HUBC and ABVX as
// the export served them, body version 3), and on the export and the Screener's Marketstack merge.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { SCREEN, SCREEN_VERSION, screenSeries } from "./price-screen.ts";
import { EXPORT_VERSION, msSeries } from "../catalysts5/export.server.ts";
import { msScreened } from "../screener-scan.ts";

type S = { d: string[]; c: number[]; v: Array<number | null>; sf: number[] };
const fx = JSON.parse(readFileSync(new URL("./price-screen-fixture.json", import.meta.url), "utf8")) as { series: Record<string, S> };
const run = (s: S) => screenSeries(s.d, s.c, s.v, s.sf);
const worstStep = (c: readonly number[], keep?: readonly boolean[]) => {
  const xs = c.filter((_, i) => !keep || keep[i]);
  return Math.max(...xs.slice(1).map((x, i) => Math.max(x / xs[i], xs[i] / x)));
};
const at = (s: S, day: string) => s.d.indexOf(day);

test("the constants are the registered ones", () => {
  assert.equal(SCREEN_VERSION, 1);
  assert.deepEqual(SCREEN, { step: 3, dollarVolume: 3, match: 0.06, window: 2, maxStretch: 260, tiny: 0.001 });
});

test("R1 on BKNG's real rows: the 25:1 split of 2026-04-06 applied twice from 2026-01-02 is multiplied back", () => {
  const s = fx.series.BKNG;
  // as served: 214.21 on 2025-12-31, 8.52 on 2026-01-02 (a 96% fall that never happened), 176.19 on the split day
  assert.ok(worstStep(s.c) > 20, "the export's step is there");
  const r = run(s);
  const h = r.hits.filter((x) => x.kind === "split applied twice");
  assert.equal(h.length, 1);
  assert.equal(h[0].day, "2026-01-02");
  assert.equal(h[0].factor, 25);
  assert.ok(r.keep.every(Boolean), "nothing is left out");
  assert.ok(worstStep(r.c) < 1.2, `worst day after the repair ${worstStep(r.c)}`);
  // the closes before the stretch and from the split on are untouched
  assert.equal(r.c[at(s, "2025-12-31")], s.c[at(s, "2025-12-31")]);
  assert.equal(r.c[at(s, "2026-04-06")], s.c[at(s, "2026-04-06")]);
});

test("R1 on KLAC's real rows: the 10:1 split of 2026-06-12, the same shape", () => {
  const s = fx.series.KLAC;
  const r = run(s);
  const h = r.hits.filter((x) => x.kind === "split applied twice");
  assert.equal(h.length, 1);
  assert.equal(h[0].factor, 10);
  assert.ok(worstStep(r.c) < 1.3, `worst day after the repair ${worstStep(r.c)}`);
});

test("R2 on AKTS's real rows: closes of $0.0001 are not prices and are left out", () => {
  const s = fx.series.AKTS;
  assert.ok(s.c.some((c) => c <= 0.001));
  const r = run(s);
  assert.ok(r.hits.some((x) => x.kind === "placeholder close"));
  s.c.forEach((c, i) => assert.equal(r.keep[i], c > 0.001 ? r.keep[i] : false, s.d[i]));
  assert.ok(r.c.every((c, i) => !r.keep[i] || c > 0.001));
});

test("R4 on TOVX's real rows: the step to 85,098.81 on no volume and the no-volume sessions after it are left out", () => {
  const s = fx.series.TOVX;
  const r = run(s);
  const h = r.hits.find((x) => x.kind === "step onto no volume");
  assert.ok(h, JSON.stringify(r.hits));
  assert.equal(h.day, "2026-02-25");
  const kept = s.c.filter((_, i) => r.keep[i]);
  assert.ok(Math.max(...kept) < 100, `largest kept close ${Math.max(...kept)}`);
});

test("R3 on HUBC's real rows: the 15,889x step of 2026-01-02 on flat dollar volume is a share-basis change, and the stretch before it is left out", () => {
  const s = fx.series.HUBC;
  const r = run(s);
  const h = r.hits.find((x) => x.kind === "share-basis step");
  assert.ok(h, JSON.stringify(r.hits));
  assert.equal(h.day, "2026-01-02");
  assert.ok(!r.keep[at(s, "2025-12-31")] && r.keep[at(s, "2026-01-02")]);
  assert.ok(worstStep(r.c, r.keep) < 3);
});

test("a real move stays: ABVX 10.00 to 68.60 on 2025-07-23 on five times the volume is not touched", () => {
  const s = fx.series.ABVX;
  const i = at(s, "2025-07-23");
  assert.ok(s.c[i] / s.c[i - 1] > 6);
  const r = run(s);
  assert.deepEqual(r.hits, []);
  assert.ok(r.keep.every(Boolean));
  assert.deepEqual(r.c, s.c);
});

test("the export (body version 4) applies the screen after the split repair and logs it in sc", () => {
  assert.equal(EXPORT_VERSION, 4);
  // BKNG's shape on raw traded closes: the pack's rows to 2025-12-31 are traded closes (5,355), the rows appended after
  // it are already divided by 25 (213), and the stored factor 25 on 2026-04-06 divides every earlier row again.
  // 64 appended sessions, as BKNG's: longer than the 60 sessions dataaudit11's bad-run rule (badRunDays) would drop.
  const mid = Array.from({ length: 64 }, (_, i) => new Date(Date.UTC(2026, 0, 2) + i * 86_400_000).toISOString().slice(0, 10));
  const d = ["2025-12-30", "2025-12-31", ...mid, "2026-04-06", "2026-04-07"];
  // the appended rows end at 167.77 (6.7109 after the second division), so the split day's step is 26.25x, as BKNG's
  // real one: more than the split repair's 5% match, within the screen's 6%
  const c = [5350, 5355, ...mid.map((_, i) => 212.9 - (i * (212.9 - 167.772)) / 63), 176.19, 177.0];
  const vol = [110000, 112000, ...mid.map(() => 2.8e6), 8.2e6, 8.0e6];
  const sf = [1, 1, ...mid.map(() => 1), 25, 1];
  const s = msSeries({ d, c, vol, sf });
  assert.ok(s.sc?.some((h) => h.kind === "split applied twice" && h.factor === 25), JSON.stringify(s.sc));
  assert.ok(worstStep(s.c) < 1.3, `worst ${worstStep(s.c)}`);
  // a clean series carries no sc
  const ok = msSeries({ d: ["2024-07-11", "2024-07-12", "2024-07-15"], c: [1700, 1706, 171.4], vol: [1000, 1000, 9000], sf: [1, 1, 10] });
  assert.equal(ok.sc, undefined);
  assert.deepEqual(ok.c, [170, 170.6, 171.4]);
});

test("the Screener's Marketstack merge reads the screened series (msScreened)", () => {
  const rows = [
    { day: "2026-02-20", close: 6.06, volume: 140000, splitFactor: 1 },
    { day: "2026-02-23", close: 6.0, volume: 150000, splitFactor: 1 },
    { day: "2026-02-24", close: 6.1, volume: 141870, splitFactor: 1 },
    { day: "2026-02-25", close: 85098.81, volume: 0, splitFactor: 1 },
    { day: "2026-02-26", close: 85000, volume: 0, splitFactor: 1 },
    { day: "2026-02-27", close: 6.2, volume: 120000, splitFactor: 1 },
  ];
  const r = msScreened(rows);
  assert.equal(r.hits, 1);
  assert.deepEqual(r.days.map((x) => x.day), ["2026-02-20", "2026-02-23", "2026-02-24", "2026-02-27"]);
  assert.match(readFileSync(new URL("../screener-scan.server.ts", import.meta.url), "utf8"), /const scr = msScreened\(\[\.\.\.byDay\.values\(\)\]\);\n\s+rows = scr\.days;/);
});

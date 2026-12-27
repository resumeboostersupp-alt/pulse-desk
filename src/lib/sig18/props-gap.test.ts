// sig18: the NFL props table's Gap column says what a gap of that size has meant on graded lines (register
// 2026-12-27-sig18-props-wide-gap-label): bp2's own bands, copied from one scoreboard read, never typed by hand.
//   node --experimental-strip-types --test src/lib/sig18/props-gap.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bandOfGap, gapNote, gapReading, gapTitle, propsLead, type GapBand, type PropsGapResults } from "./props-gap.ts";
import { propsGapResults } from "./props-gap-results.ts";
import { scoreboard, type BoardRow } from "../bp2/scoreboard.ts";
import { shownGapPts } from "../desk-figures.ts";
import { propsGapOf } from "../../../scripts/sig18-props-gap.mjs";

const band = (from: number, to: number, o: Partial<GapBand> = {}): GapBand => ({ from, to, n: 300, days: 10, brierOurs: 0.2, brierPrice: 0.2, gap: 0, t: 0, ...o });
const results = (o: Partial<PropsGapResults> = {}): PropsGapResults => ({ registerId: "x", readAt: "2026-01-05T01:30:00.000Z", rows: 1500, days: 12, brierOurs: 0.22, brierPrice: 0.21, t: 2.4, bands: [band(0, 0.03), band(0.03, 0.07), band(0.07, 0.12), band(0.12, 0.2, { t: 1.99 }), band(0.2, 1.01, { t: 5, brierOurs: 0.33, brierPrice: 0.25 })], ...o });

test("a band reads by its clustered t on 30 rows over two days, and says nothing it cannot", () => {
  assert.equal(gapReading({ n: 30, days: 2, t: 2 }), "price was closer");
  assert.equal(gapReading({ n: 300, days: 9, t: -2 }), "ours was closer");
  assert.equal(gapReading({ n: 300, days: 9, t: 1.99 }), "no clear difference");
  for (const b of [{ n: 29, days: 9, t: 6 }, { n: 300, days: 1, t: 6 }, { n: 300, days: 9, t: null }, { n: 300, days: 9, t: Number.NaN }]) assert.equal(gapReading(b), "too few to read");
});

test("a row is labelled by the gap the reader sees, either way round, and only when its band has a direction", () => {
  const r = results();
  assert.equal(gapNote(r, 0.3, 0.5), "price was closer");
  assert.equal(gapNote(r, 0.7, 0.5), "price was closer");
  // 0.304 and 0.496 show as 30% and 50%: the gap printed beside the label is 20, so the row is in the 20-point band.
  assert.equal(shownGapPts(0.304, 0.496), "−20");
  assert.equal(gapNote(r, 0.304, 0.496), "price was closer");
  assert.equal(gapNote(r, 0.31, 0.5), null, "19 points: no clear difference is not printed on the row");
  assert.equal(bandOfGap(r, 0.5, 0.5)?.from, 0);
  assert.equal(bandOfGap(r, 0, 1)?.from, 0.2, "100 points still has a band");
  for (const x of [null, undefined, Number.NaN]) assert.equal(gapNote(r, x, 0.5), null);
});

test("the lead follows the read: it stops saying our miss when the read stops saying it", () => {
  assert.match(propsLead(results()), /further from the result than the price on 1,500 settled lines to 2026-01-05 \(0\.220 against 0\.210, lower is closer\)\. A wide gap has been our miss, not a mispriced line: where the two were 20 points or more apart, ours scored 0\.330 and the price 0\.250 on 300 lines\.$/);
  const flat = propsLead(results({ t: 1, bands: [band(0, 0.2), band(0.2, 1.01, { t: 1 })] }));
  assert.match(flat, /cannot be told apart yet/);
  assert.doesNotMatch(flat, /our miss/);
  const ours = propsLead(results({ t: -3 }));
  assert.match(ours, /closer to the result than the price .* a description and not a passed test/);
  for (const s of [propsLead(results()), flat, ours, gapTitle(results())]) assert.doesNotMatch(s, /NaN|undefined|Infinity|\bbuy\b|\bsell\b/i);
});

test("the script copies the scoreboard's own Props bands and refuses an answer that does not add up", () => {
  const rows: BoardRow[] = Array.from({ length: 240 }, (_, i) => ({ subject: `KXNFLREC-${i}`, made: "2026-01-01T00:00:00.000Z", due: `2026-01-${String(2 + (i % 6)).padStart(2, "0")}T00:00:00Z`, quoted: 0.5, hit: i % 2 === 0, group: "Props", ours: [0.51, 0.55, 0.6, 0.65, 0.2][i % 5], hoursLeft: 50 }));
  const board = { ok: true, readAt: "2026-01-09T00:00:00.000Z", ...scoreboard(rows) } as { ok: boolean; groups: Record<string, { all: { n: number }; disagreement: { bySize: Record<string, { n: number }> } }> };
  const got = propsGapOf(board) as PropsGapResults;
  assert.deepEqual(got.bands.map((b) => [b.from, b.to, b.n]), [[0, 0.03, 48], [0.03, 0.07, 48], [0.07, 0.12, 48], [0.12, 0.2, 48], [0.2, 1.01, 48]]);
  assert.equal(got.rows, 240);
  board.groups.Props.disagreement.bySize["0-0.03"].n = 47;
  assert.throws(() => propsGapOf(board), /do not add up/);
  assert.throws(() => propsGapOf({ ok: false }), /not a scoreboard answer/);
});

test("the stored read is whole, dated, and is what the table and its lead print", () => {
  const r = propsGapResults;
  assert.equal(r.bands.reduce((s, b) => s + b.n, 0), r.rows);
  assert.equal(r.registerId, "2026-12-27-sig18-props-wide-gap-label");
  assert.ok(Number.isFinite(Date.parse(r.readAt)));
  const page = readFileSync(new URL("../../components/props-week.tsx", import.meta.url), "utf8");
  assert.match(page, /sentence=\{propsLead\(propsGapResults\)\}/);
  assert.match(page, /head\("gap", "Gap", gapTitle\(propsGapResults\)\)/);
  assert.match(page, /shownGapPts\(r\.ours, r\.crowd\)\}\{gapNote\(propsGapResults, r\.ours, r\.crowd\)/);
});

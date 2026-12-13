// The daily sentiment record (sentiment3 stages B and C): rows, board flags, the market summary and the test cells.
//   node --experimental-strip-types --test src/lib/sentiment3-day.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { boardRows, excess, FLAG, isSpike, marketSummary, PART_KEYS, pricedInVerdict, rowOf, S3_RULE, S3_TESTS, tallyS3, type S3Day, type S3Outcome, type S3Row } from "./sentiment3-day.ts";
import { buildView, optionsPart, shortPart, type RawHeadline } from "./sentiment3.ts";

const NOW = Date.parse("2026-12-15T22:00:00Z");
const iso = (daysAgo: number) => new Date(NOW - daysAgo * 86_400_000).toISOString();
const h = (title: string, outlet: string, source: string, daysAgo: number): RawHeadline => ({ title, snippet: "", url: `https://n.test/${encodeURIComponent(title)}`, at: iso(daysAgo), outlet, source });

test("every test the record feeds is registered, with a ledger line", () => {
  const reg = JSON.parse(readFileSync(new URL("../../research/register.json", import.meta.url), "utf8")) as { entries: Array<{ id: string; data: string }> };
  const ledger = readFileSync(new URL("./test-ledger.ts", import.meta.url), "utf8");
  for (const id of Object.values(S3_TESTS)) {
    const e = reg.entries.find((x) => x.id === id);
    assert.ok(e, `${id} registered`);
    assert.match(e!.data, /sentiment3-day/, `${id} names the record it is graded from`);
    assert.ok(ledger.includes(`"${id}"`), `${id} has a ledger line`);
  }
});

test("a row keeps the raw scores, the parts in a fixed order, fresh stance since the last close, and the flags", () => {
  const raw = [
    h("Acme Robotics beats estimates and raises full-year guidance", "Reuters", "board:reuters", 0.2),
    h("Acme Robotics wins large Army contract", "CNBC", "cnbc", 3),
    h("Acme Robotics shares climb after upbeat outlook", "Barron's", "barrons", 9),
    h("Acme Robotics Announces Quarterly Dividend", "PR Newswire (all releases)", "prnewswire", 1),
  ];
  const v = buildView({ symbol: "ACME", kind: "equity", name: "Acme Robotics Inc.", raw, experts: [optionsPart({ calls: 900, puts: 100, pct: 0.9 }, "2026-12-15", NOW), shortPart({ date: "2026-12-01", change: -0.2, daysToCover: 2, daysToCoverBefore: 4, split: false }, NOW)], notRead: [], readers: [], lookedFor: "x", now: NOW });
  const r = rowOf(v, FLAG.graded, NOW - 86_400_000);
  assert.equal(r[0], "ACME");
  assert.equal(r[1], "e");
  assert.equal(r[3], v.media.counts.independent);
  assert.equal(r[4], v.media.counts.last7);
  assert.equal(r[5], Math.round(v.experts.blend.score!));
  assert.equal(r[7].length, PART_KEYS.length);
  assert.equal(r[7][0], 80, "options at the 90th percentile reads +80");
  assert.equal(r[7][1], 50, "days to cover halved reads +50");
  assert.equal(r[10], 1, "one counted story since the last close");
  assert.ok((r[11] & FLAG.graded) !== 0);
  assert.equal((r[11] & FLAG.gate) !== 0, v.media.gate.shown, "the gate flag follows the class's measured stance rule");
});

const row = (s: string, cls: S3Row[1], media: number | null, counted: number, last7: number, blend: number | null, flags: number = FLAG.graded, extra: Partial<{ an: number; fresh: number; freshN: number }> = {}): S3Row => [s, cls, media, counted, last7, blend, blend == null ? 0 : 2, [null, null, null, null, null, null, null], extra.an ?? 0, extra.fresh ?? 0, extra.freshN ?? 0, flags];

test("coverage spike: 3 or more in 7 days and 3 times the usual weekly rate", () => {
  assert.equal(isSpike(3, 3), true);
  assert.equal(isSpike(10, 3), false, "7 stories in the 30 days before is 1.6 a week; 3 is under 3 times that");
  assert.equal(isSpike(2, 2), false, "under 3 is never a spike");
});

test("board rows: turning positive needs a level and a change; disagreement is not judged while the media lean is not worded", () => {
  const latest: S3Day = { day: "2026-12-15", writtenAt: iso(0), version: 1, rows: [row("UP", "e", 40, 5, 2, 30), row("FLAT", "e", null, 0, 0, 25), row("DIS", "e", -40, 6, 1, 30, FLAG.graded | FLAG.gate), row("U10", "e", null, 0, 0, null, FLAG.under10)] };
  const earlier: S3Day = { day: "2026-12-08", writtenAt: iso(7), version: 1, rows: [row("UP", "e", 0, 1, 0, -10), row("FLAT", "e", null, 0, 0, 20)] };
  const b = new Map(boardRows(latest, earlier).map((r) => [r.symbol, r]));
  assert.equal(b.get("UP")!.expertChange, 40);
  assert.equal(b.get("UP")!.turningPositive, true);
  assert.equal(b.get("FLAT")!.turningPositive, false, "+25 but only up 5");
  assert.equal(b.get("UP")!.disagree, null, "media lean not worded: not judged");
  assert.equal(b.get("DIS")!.disagree, true);
  assert.equal(b.get("U10")!.under10, true);
});

test("market summary: shares by class and by sector against five sessions earlier", () => {
  const rows = Array.from({ length: 12 }, (_, i) => row(`S${i}`, "e", null, 0, 0, i < 6 ? 30 : i < 9 ? -30 : 0));
  const s = marketSummary({ day: "2026-12-15", writtenAt: "", version: 1, rows: [...rows, row("BTC-USD", "c", null, 2, 1, 50)] }, null, (sym) => (sym.startsWith("S") ? "Technology" : null));
  const e = s.byClass.find((c) => c.cls === "e")!;
  assert.deepEqual([e.experts.scored, e.experts.positive, e.experts.negative, e.experts.mixed], [12, 6, 3, 3]);
  assert.equal(s.byClass.find((c) => c.cls === "c")!.mediaCounted, 1);
  assert.equal(s.bySector[0].sector, "Technology");
  assert.equal(s.bySector[0].expertsBefore, null);
});

test("excess return: against the benchmark, raw without one, a split-like jump dropped", () => {
  assert.equal(excess(100, 110, 100, 105)!.toFixed(4), "0.0500");
  assert.equal(excess(100, 90, null, null)!.toFixed(4), "-0.1000");
  assert.equal(excess(100, 250, 100, 100), null);
});

/** A synthetic run of sessions where high scores beat low ones by 2% over every horizon. */
function sessions(n: number, edge: number, startDay = "2027-01-01"): Array<{ rec: S3Day; out: S3Outcome | null }> {
  const out: Array<{ rec: S3Day; out: S3Outcome | null }> = [];
  for (let k = 0; k < n; k++) {
    const day = new Date(Date.parse(`${startDay}T00:00:00Z`) + k * 86_400_000).toISOString().slice(0, 10);
    const rows: S3Row[] = [];
    const r5: Record<string, number> = {};
    for (let i = 0; i < 30; i++) {
      // Fresh names every session so the holding-period rule never bites in this sketch.
      const s = `K${k}N${i}`;
      const score = i < 10 ? 50 : i < 20 ? -50 : 0;
      rows.push(row(s, "e", score, 4, 2, score));
      r5[s] = (score > 0 ? edge : score < 0 ? -edge : 0) + (i % 2 ? 0.01 : -0.01) * ((k % 3) - 1);
    }
    out.push({ rec: { day, writtenAt: "", version: 1, rows }, out: { gradedAt: "", r5, r20: r5, pre5: r5, dropped: [] } });
  }
  return out;
}

test("tally: a real 2% edge passes once judged; before the judging day every cell says collecting", () => {
  const days = sessions(70, 0.02);
  const before = tallyS3(days, "2027-03-01");
  assert.equal(before.status, "collecting");
  assert.equal(before.cells.M5.verdict, "collecting");
  assert.equal(before.cells.M5.sessions, 70);
  const judged = tallyS3(days, S3_RULE.judgeOn, { placeboFor: "all" });
  assert.equal(judged.cells.M5.verdict, "PASS");
  assert.equal(judged.cells.E20.verdict, "PASS");
  assert.ok(judged.cells.M5.mean! > 0.03 && judged.cells.M5.mean! < 0.04, "4% spread less two round trips of 0.2%");
});

test("tally: no edge fails, too few sessions says so, and the placebo shuffles only scored rows", () => {
  assert.equal(tallyS3(sessions(70, 0), S3_RULE.judgeOn, { placeboFor: "all" }).cells.M20.verdict, "FAIL");
  assert.equal(tallyS3(sessions(20, 0.02), S3_RULE.judgeOn).cells.M20.verdict, "TOO FEW TO TELL");
  const pending = tallyS3(sessions(62, 0.02), S3_RULE.judgeOn);
  assert.equal(pending.status, "judging", "on the judging day a primary cell waits for its placebo");
  assert.equal(pending.cells.M5.verdict, "collecting");
  const one = tallyS3(sessions(62, 0.02), S3_RULE.judgeOn, { placeboFor: new Set(["M5"]) });
  assert.ok("M5" in one.placebo && !("E5" in one.placebo), "one cell's placebo a run");
  const withPlacebo = tallyS3(sessions(62, 0.02), S3_RULE.judgeOn, { placeboFor: "all" });
  assert.equal(withPlacebo.status, "judged");
  assert.ok(withPlacebo.cells.M5.placeboPass != null && withPlacebo.cells.M5.placeboPass <= S3_RULE.voidShare, "shuffled scores rarely pass");
  assert.equal(withPlacebo.cells.M5.verdict, "PASS");
});

test("every graded session counts, the same names day after day included; overlap is left to the Newey-West lags", () => {
  const days = sessions(70, 0.02).map((d) => ({ ...d, rec: { ...d.rec, rows: d.rec.rows.map((r) => [r[0].replace(/^K\d+/, "K"), ...r.slice(1)] as S3Row) }, out: d.out && { ...d.out, r5: Object.fromEntries(Object.entries(d.out.r5).map(([k, v]) => [k.replace(/^K\d+/, "K"), v])), r20: Object.fromEntries(Object.entries(d.out.r20).map(([k, v]) => [k.replace(/^K\d+/, "K"), v])) } }));
  const t = tallyS3(days, "2027-03-01");
  assert.equal(t.cells.M20.sessions, 70);
  assert.equal(t.cells.M5.sessions, 70);
});

test("priced-in reading: collecting until judged", () => {
  const t = tallyS3(sessions(70, 0.02), "2027-03-01");
  assert.equal(pricedInVerdict(t), "collecting");
});

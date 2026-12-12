// The second swing forward record (register 2026-12-12-sw2-ensemble-forward-v2): the first record's sessions re-read
// without narrow-range stocks. The first record's own tally must not move.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { R2 } from "./swing2.ts";
import { tally2, type Day2, type Graded2, type Outcome2, type Rec2Row } from "./swing2-live.ts";
import { NARROW_ATR_PCT } from "./swing2-lines.ts";
import { ENSEMBLE_FORWARD_V2_ID, FIRST_RECORD_DAY_V2, droppedFromTop, regrade, reselect, tally2v2, wideEnough } from "./swing2-v2.ts";

/** A written session: `narrow` pinned stocks ranked first (ATR 0.2% of the price), then `wide` ordinary ones (3%). */
function session(day: string, narrow: number, wide: number): Day2 {
  const rows: Rec2Row[] = [];
  for (let i = 0; i < narrow + wide; i++) {
    const pinned = i < narrow;
    rows.push([`${pinned ? "PIN" : "ORD"}${String(i).padStart(2, "0")}`, i < R2.top ? 1 : 0, 0.3 - i * 0.001, 100, pinned ? 0.2 : 3, "Technology", 50, 0.25]);
  }
  return { day, version: 1, writtenAt: `${day}T23:00:00.000Z`, model: "2026-10-29", rows, notRead: 0 };
}
/** Every row graded: pinned rows end on their target (+0.1% after costs), ordinary ones make `net`; SPY made `spy`. */
function graded(rec: Day2, net: number, spy: number): Outcome2 {
  const trades = rec.rows.map((r): Graded2 => [r[0], r[1], "e", "x", r[4] / r[3] < 0.01 ? "T" : "W", r[4] / r[3] < 0.01 ? 0.001 : net, spy]);
  return { gradedAt: "2027-02-01T00:00:00.000Z", trades, missing: 0, ungraded: [] };
}

test("the floor is the narrow-range line of the registered trade: ATR at least 1% of the written close", () => {
  assert.equal(NARROW_ATR_PCT, 0.01);
  assert.equal(wideEnough(["A", 1, 0.3, 100, 1, "", 0, 0]), true, "exactly 1% stays");
  assert.equal(wideEnough(["A", 1, 0.3, 100, 0.99, "", 0, 0]), false);
  assert.equal(wideEnough(["MKTX", 1, 0.2694, 165.87, 0.327465, "Finance", 65, 0.3292]), false, "the row that prompted it");
  assert.equal(wideEnough(["A", 1, 0.3, 0, 1, "", 0, 0]), false);
});

test("reselect: narrow rows leave, the next ordinary stocks in the written order move up, and the list is 20 again", () => {
  const rec = session("2026-12-14", 7, 44);
  assert.equal(droppedFromTop(rec), 7);
  const v2 = reselect(rec);
  assert.equal(v2.rows.length, 44);
  assert.ok(v2.rows.every((r) => r[0].startsWith("ORD")));
  assert.equal(v2.rows.filter((r) => r[1] === 1).length, R2.top);
  assert.deepEqual(v2.rows.slice(0, 3).map((r) => r[0]), ["ORD07", "ORD08", "ORD09"], "written order kept");
  assert.equal(v2.rows[R2.top - 1][1], 1);
  assert.equal(v2.rows[R2.top][1], 0);
  // The first record's rows are untouched.
  assert.equal(rec.rows.length, 51);
  assert.equal(rec.rows.filter((r) => r[1] === 1).length, R2.top);
  assert.equal(rec.rows[0][0], "PIN00");
  // With fewer than 20 ordinary stocks read, the list is what there is.
  assert.equal(reselect(session("2026-12-14", 7, 5)).rows.filter((r) => r[1] === 1).length, 5);
});

test("regrade: the same graded trades, relabelled; nothing is graded twice or differently", () => {
  const rec = session("2026-12-14", 7, 44);
  const out = graded(rec, 0.02, 0.01);
  const v2 = regrade(rec, out)!;
  assert.equal(v2.trades.length, 44);
  assert.equal(v2.trades.filter((t) => t[1] === 1).length, R2.top);
  for (const t of v2.trades) {
    const was = out.trades.find((x) => x[0] === t[0])!;
    assert.deepEqual([t[2], t[3], t[4], t[5], t[6]], [was[2], was[3], was[4], was[5], was[6]], "entry, exit, how, net and SPY are the first record's");
  }
  assert.equal(out.trades.length, 51, "the first record's outcome is not mutated");
  assert.equal(regrade(rec, null), null);
});

test("the tally: the first record's own rule on the reselected sessions, forward from 2026-12-14 only", () => {
  const days: string[] = [];
  for (let d = Date.parse("2026-12-09T00:00:00Z"); days.length < 64; d += 86400_000) {
    const dow = new Date(d).getUTCDay();
    if (dow !== 0 && dow !== 6) days.push(new Date(d).toISOString().slice(0, 10));
  }
  const records = days.map((day, i) => {
    const rec = session(day, 9, 42);
    return { rec, out: graded(rec, 0.03 + (i % 3) * 0.004, 0.0) };
  });
  const before = JSON.stringify(records);
  const v1 = tally2(records, "2027-04-01");
  const v2 = tally2v2(records, "2027-04-01");
  assert.equal(JSON.stringify(records), before, "the written sessions and their outcomes are not changed");
  const counted = days.filter((d) => d >= FIRST_RECORD_DAY_V2).length;
  assert.equal(v2.sessions, counted, "sessions written before the entry are not in the second record");
  assert.equal(v1.sessions, days.length);
  assert.equal(v2.firstDay, FIRST_RECORD_DAY_V2);
  assert.equal(v2.picks, counted * R2.top);
  assert.equal(v2.hitRate, 0, "no pinned stock reaching a 0.6% target counts as a hit in the second record");
  assert.ok(v1.hitRate! > 0.4, "the first record's list was nine-twentieths pinned stocks ending on their targets");
  assert.ok(v2.meanNet! > v1.meanNet!);
  // Same rule: 60 graded sessions, t at least 2 against SPY, both halves above 0, above the other read stocks.
  assert.equal(v2.judged, true);
  assert.equal(v2.verdict, "no edge", "the list equals the other ordinary stocks here, so it does not beat them");
  const few = tally2v2(records.slice(0, 12), "2027-01-10");
  assert.equal(few.verdict, "running");
});

test("the entry is in the register with the first record's pass bar, and names what it does not change", () => {
  const reg = JSON.parse(readFileSync(new URL("../../research/register.json", import.meta.url), "utf8")) as { entries: Array<Record<string, string>> };
  const e = reg.entries.find((x) => x.id === ENSEMBLE_FORWARD_V2_ID);
  assert.ok(e, "registered");
  const v1 = reg.entries.find((x) => x.id === "2026-12-08-sw2-ensemble-forward")!;
  assert.equal(e.passRule.includes("t >= 2.0"), true);
  assert.equal(e.passRule.includes("60 graded sessions"), true);
  assert.equal(e.passRule.includes("2027-12-31"), true);
  assert.match(e.test, /ATR.*at least 1%/);
  assert.match(e.data, new RegExp(FIRST_RECORD_DAY_V2));
  assert.ok(reg.entries.indexOf(e) > reg.entries.indexOf(v1), "appended after the first record's entry");
  assert.equal(v1.passRule.startsWith("Judged at 60 graded sessions or on 2027-12-31"), true, "the first entry's bar is as registered");
});

test("the line on the page: a count until judged, never a call", async () => {
  const { v2Line } = await import("./swing2-v2.ts");
  assert.match(v2Line(null), /none written yet/);
  const rec = session("2026-12-14", 7, 44);
  const running = v2Line(tally2v2([{ rec, out: null }], "2026-12-15"));
  assert.match(running, /1 session since 2026-12-14, 0 graded\. Running; judged at 60 graded sessions\./);
  assert.doesNotMatch(running, /\bbuy\b|will rise/i);
});

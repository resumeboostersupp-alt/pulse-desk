// The chart's catalysts filter, pure half: selection text, the two moves read from the bars, big-move days, stacking,
// sorting and the CSV. No network, no database.
//
//   node --experimental-strip-types --test src/lib/chart-catalysts.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { BIG_MOVE_MIN, GROUPS, TONE_VAR, barOnOrAfter, bigMoveDays, catalystSessions, chipStates, csvRows, defaultGroups, groupsFor, initialSelection, mergeEvents, moveText, moveTone, parseSelection, selectionText, sortRows, stackRows, stackTone, visibleRows, withMoves, type CatalystAsset, type ChartEvent } from "./chart-catalysts.ts";

const T = (day: string) => Date.parse(`${day}T14:30:00Z`);
const bars = (closes: Array<[string, number]>) => closes.map(([d, c]) => ({ t: T(d), c }));
const ev = (over: Partial<ChartEvent> & { date: string }): ChartEvent => ({ id: `x:${over.date}`, group: "earnings", type: "earnings", title: "Reported", source: "test", own: true, ...over });

test("every asset type has its chips; every group has a label, a glyph and a theme-token colour", () => {
  for (const kind of ["equity", "crypto", "fx", "futures", "bet"] as CatalystAsset[]) {
    const groups = groupsFor(kind);
    assert.ok(groups.length >= 4, kind);
    assert.ok(groups.includes("macro"), kind);
    assert.equal(groups.includes("bigmove"), kind !== "bet", `${kind}: a bet's price is a chance, so no "twice its usual swing" layer`);
    for (const g of defaultGroups(kind)) assert.ok(groups.includes(g), `${kind} default ${g}`);
    for (const g of groups) {
      assert.ok(GROUPS[g].label && GROUPS[g].glyph.length <= 2);
      assert.match(TONE_VAR[GROUPS[g].tone], /^var\(--color-(primary|info|warn|muted|fg|up|down)\)$/);
    }
  }
  assert.deepEqual(groupsFor("equity").slice(0, 3), ["earnings", "filings", "shares"]);
  assert.ok(groupsFor("crypto").includes("unlocks") && !groupsFor("crypto").includes("earnings"), "a coin has no earnings chip");
  assert.ok(groupsFor("futures").includes("inventory") && groupsFor("fx").includes("banks"));
});

test("selection: all, none, a list; unknown ids dropped; the address beats the stored choice beats the default", () => {
  assert.deepEqual(parseSelection("all", "fx"), groupsFor("fx"));
  assert.deepEqual(parseSelection("none", "equity"), []);
  assert.deepEqual(parseSelection("macro,earnings,bogus", "equity"), ["earnings", "macro"]);
  assert.equal(parseSelection("bogus", "equity"), null);
  assert.equal(parseSelection("", "equity"), null);
  assert.equal(parseSelection("earnings", "crypto"), null, "a stock's chip means nothing on a coin");
  assert.equal(selectionText(groupsFor("crypto"), "crypto"), "all");
  assert.equal(selectionText([], "crypto"), "none");
  assert.equal(selectionText(["macro", "network"], "crypto"), "network,macro");
  assert.deepEqual(initialSelection("halts", "all", "equity"), ["halts"]);
  assert.deepEqual(initialSelection(null, "none", "equity"), []);
  assert.deepEqual(initialSelection(null, null, "equity"), defaultGroups("equity"));
  assert.deepEqual(initialSelection("junk", "junk", "equity"), defaultGroups("equity"));
});

test("moves: the day's move and the next five sessions come from the bars passed in, to the digit", () => {
  const b = bars([["2026-11-02", 100], ["2026-11-03", 110], ["2026-11-04", 99], ["2026-11-05", 99], ["2026-11-06", 100], ["2026-11-09", 101], ["2026-11-10", 121], ["2026-11-11", 120]]);
  const [a, late, weekend, tail, ahead] = withMoves([ev({ date: "2026-11-03" }), ev({ date: "2026-11-03", id: "late", afterClose: true }), ev({ date: "2026-11-07", id: "sat" }), ev({ date: "2026-11-10", id: "tail" }), ev({ date: "2026-12-01", id: "ahead" })], b);
  assert.equal(a.session, "2026-11-03");
  assert.equal(a.t, T("2026-11-03"), "the flag sits on its day's bar");
  assert.ok(Math.abs((a.dayMove as number) - 0.1) < 1e-12);
  assert.ok(Math.abs((a.next5 as number) - (121 / 110 - 1)) < 1e-12);
  assert.equal(late.session, "2026-11-04", "after-close news is measured on the next session");
  assert.ok(Math.abs((late.dayMove as number) - (99 / 110 - 1)) < 1e-12);
  assert.ok(Math.abs((late.next5 as number) - (120 / 99 - 1)) < 1e-12);
  assert.equal(late.t, T("2026-11-03"), "but it is drawn on the day it happened");
  assert.equal(weekend.session, "2026-11-09", "a Saturday event reacts on Monday");
  assert.ok(Math.abs((weekend.dayMove as number) - 0.01) < 1e-12);
  assert.equal(weekend.next5, null, "fewer than five later sessions: no figure, not a shorter one");
  assert.equal(tail.next5, null);
  assert.deepEqual([ahead.future, ahead.session, ahead.dayMove, ahead.next5], [true, null, null, null]);
  assert.equal(barOnOrAfter(b, "2026-11-12"), -1);
  assert.deepEqual(withMoves([ev({ date: "2026-11-03" })], []).map((r) => [r.future, r.dayMove]), [[true, null]], "no bars: nothing is measured");
  const first = withMoves([ev({ date: "2026-11-02" })], b)[0];
  assert.equal(first.dayMove, null, "the first bar has no close before it");
  const bad = withMoves([ev({ date: "2026-11-03" })], bars([["2026-11-02", 0], ["2026-11-03", 5]]))[0];
  assert.equal(bad.dayMove, null, "a zero close is not a base");
});

test("a bet's moves are points of chance, not a percent of the price", () => {
  const b = bars([["2026-12-01", 0.5], ["2026-12-02", 0.62], ["2026-12-03", 0.6], ["2026-12-04", 0.6], ["2026-12-05", 0.61], ["2026-12-06", 0.6], ["2026-12-07", 0.66], ["2026-12-08", 0]]);
  const [r, toZero] = withMoves([ev({ date: "2026-12-02", group: "betnews" }), ev({ date: "2026-12-08", id: "z", group: "betnews" })], b, "points");
  assert.ok(Math.abs((r.dayMove as number) - 0.12) < 1e-12);
  assert.ok(Math.abs((r.next5 as number) - 0.04) < 1e-12);
  assert.equal(moveText(r.dayMove, "points"), "+12.0 pts");
  assert.equal(moveText(-0.004, "points"), "−0.4 pts");
  assert.ok(Math.abs((toZero.dayMove as number) + 0.66) < 1e-12, "a chance can fall to zero; that is a move, not a missing figure");
  assert.ok(Math.abs((withMoves([ev({ date: "2026-12-02" })], b)[0].dayMove as number) - 0.24) < 1e-12, "the same bars as a price: +24%");
});

test("big-move days: twice the root-mean-square of the prior moves, measured before the day itself", () => {
  const closes: Array<[string, number]> = [];
  let c = 100;
  let d = Date.parse("2026-01-05T00:00:00Z");
  for (let i = 0; i < 40; i++) {
    c *= i % 2 ? 1.01 : 0.99;
    closes.push([new Date(d).toISOString().slice(0, 10), c]);
    d += 86_400_000;
  }
  const quiet = bigMoveDays(bars(closes), "ABC");
  assert.deepEqual(quiet, [], "a steady 1% a day never doubles its own swing");
  closes.push([new Date(d).toISOString().slice(0, 10), c * 1.05]);
  const jump = bigMoveDays(bars(closes), "ABC");
  assert.equal(jump.length, 1);
  assert.equal(jump[0].sign, 1);
  assert.match(jump[0].title, /ABC closed up 5\.0%, 5\.0 times its usual daily swing/);
  assert.equal(jump[0].group, "bigmove");
  assert.deepEqual(bigMoveDays(bars(closes.slice(0, BIG_MOVE_MIN)), "ABC"), [], "too little history: no flag");
  const withGap = bars(closes).map((b, i) => (i === 10 ? { ...b, c: Number.NaN } : b));
  assert.ok(bigMoveDays(withGap, "ABC").length >= 1, "a missing close is skipped, not a crash");
  assert.deepEqual(bigMoveDays(bars(closes.map(([day]) => [day, 50])), "ABC"), [], "a flat series has no usual swing to double");
});

test("merge keeps one row per id; the filter keeps switched-on groups inside the window; stacks never overlap", () => {
  const merged = mergeEvents([ev({ date: "2026-11-03", id: "earnings:2026-11-03", title: "from the page" })], [ev({ date: "2026-11-03", id: "earnings:2026-11-03", title: "from the store" }), ev({ date: "2026-11-01", id: "fomc:2026-11-01", group: "macro", own: false })]);
  assert.deepEqual(merged.map((e) => [e.id, e.title]), [["fomc:2026-11-01", "Reported"], ["earnings:2026-11-03", "from the page"]]);
  const b = bars([["2026-11-02", 100], ["2026-11-03", 110], ["2026-11-04", 99]]);
  const rows = withMoves([...merged, ev({ date: "2026-11-04", id: "halt", group: "halts" }), ev({ date: "2026-11-04", id: "split", group: "shares" })], b);
  const shown = visibleRows(rows, new Set(["earnings", "halts", "shares"]), T("2026-11-03"), T("2026-11-04"));
  assert.deepEqual(shown.map((r) => r.id), ["earnings:2026-11-03", "halt", "split"]);
  const wide = stackRows(shown, (t) => (t - T("2026-11-02")) / 86_400_000 * 100);
  assert.deepEqual(wide.map((s) => s.rows.length), [1, 2], "two events on one day share a flag");
  const narrow = stackRows(shown, (t) => (t - T("2026-11-02")) / 86_400_000 * 5);
  assert.deepEqual(narrow.map((s) => s.rows.length), [3], "days closer than the gap share a flag");
  assert.equal(stackTone(wide[0]), "primary");
  assert.equal(stackTone(wide[1]), "fg", "mixed groups take the neutral ink");
  assert.equal(stackTone({ rows: withMoves([ev({ date: "2026-11-03", group: "macro", own: false })], b) }), "muted");
  assert.equal(stackTone({ rows: withMoves([ev({ date: "2026-11-03", group: "bigmove", sign: -1 })], b) }), "down");
  assert.deepEqual([...catalystSessions(shown)].sort(), ["2026-11-03", "2026-11-04"]);
  assert.deepEqual(stackRows(shown, () => Number.NaN), [], "a place off the scale draws nothing");
});

test("the table sorts by date or by either move with missing figures last; the CSV carries the same figures", () => {
  const b = bars([["2026-11-02", 100], ["2026-11-03", 110], ["2026-11-04", 99], ["2026-11-05", 99], ["2026-11-06", 100], ["2026-11-09", 101], ["2026-11-10", 121], ["2026-11-11", 120]]);
  const rows = withMoves([ev({ date: "2026-11-03", id: "a" }), ev({ date: "2026-11-04", id: "b" }), ev({ date: "2026-11-10", id: "c" }), ev({ date: "2026-12-20", id: "d", time: "after the close", url: "https://example.test/x", detail: "confirmed" })], b);
  assert.deepEqual(sortRows(rows, "date", "desc").map((r) => r.id), ["d", "c", "b", "a"]);
  assert.deepEqual(sortRows(rows, "dayMove", "desc").map((r) => r.id), ["c", "a", "b", "d"]);
  assert.deepEqual(sortRows(rows, "dayMove", "asc").map((r) => r.id), ["b", "a", "c", "d"]);
  assert.deepEqual(sortRows(rows, "next5", "desc").map((r) => r.id), ["b", "a", "d", "c"]);
  const csv = csvRows(rows);
  assert.deepEqual(csv[0], ["2026-11-03", "", "Earnings", "earnings", "Reported", "own", "test", "", "2026-11-03", "10.00", "10.00"]);
  assert.deepEqual(csv[3].slice(0, 2).concat(csv[3].slice(4, 5), csv[3].slice(7)), ["2026-12-20", "after the close", "Reported. confirmed", "https://example.test/x", "", "", ""]);
  assert.equal(moveText(0.0312), "+3.1%");
  assert.equal(moveText(-0.004), "−0.4%");
  assert.equal(moveText(null), "–");
  assert.equal(moveText(Number.NaN), "–");
  // data-audit C1: a move that rounds to zero carries no sign (it read "−0.0%" and was coloured as a fall).
  assert.equal(moveText(-0.0004), "0.0%");
  assert.equal(moveText(0.0004), "0.0%");
  assert.equal(moveText(-0.0002, "points"), "0.0 pts");
  assert.equal(moveTone(-0.0004), "flat");
  assert.equal(moveTone(-0.004), "down");
  assert.equal(moveTone(0.02), "up");
  assert.equal(moveTone(null), "none");
});

test("chips: a group with no stored event is disabled with a reason; client-side groups count from their own events", () => {
  const loaded = [{ group: "halts" as const, count: 0, reason: "No halt of ABC is stored (the store keeps the last 60 days of the exchange feed).", covers: null }, { group: "earnings" as const, count: 2, reason: null, covers: "the next date" }];
  const states = chipStates("equity", loaded, [ev({ date: "2026-11-03" }), ev({ date: "2026-11-04", group: "bigmove", id: "bm" })], false, null);
  const by = Object.fromEntries(states.map((s) => [s.group, s]));
  assert.deepEqual(states.map((s) => s.group), groupsFor("equity"));
  assert.deepEqual([by.earnings.count, by.earnings.reason, by.earnings.covers], [1, null, "the next date"]);
  assert.equal(by.bigmove.count, 1);
  assert.match(by.halts.reason ?? "", /last 60 days/);
  assert.match(by.dividends.reason ?? "", /lists no dividend/);
  assert.ok(states.filter((s) => s.count === 0).every((s) => s.reason && s.reason.length > 10), "every disabled chip says why");
  assert.match(chipStates("crypto", null, [], true, null).find((s) => s.group === "network")?.reason ?? "", /Reading/);
  assert.match(chipStates("crypto", null, [], false, null).find((s) => s.group === "unlocks")?.reason ?? "", /paid data only/);
  assert.match(chipStates("crypto", null, [], false, "db down").find((s) => s.group === "network")?.reason ?? "", /could not be read \(db down\)/);
});

// Under $10 setup parts, flags, screens and the forward record's arithmetic (register 2026-12-13-under10-setup-forward).
import { test } from "node:test";
import type { CardStatus } from "./growth-card.ts";
import assert from "node:assert/strict";
import {
  PART_KEYS, SCREENS, armGroups, avoidGroups, businessPart, compactOf, countLine, dilutionPart, dilutionWord, gradeH20, gradeH60,
  inputsOf, insiderPart, labelOf, reportPart, riskFlags, screenCounts, setupOf, setupRecord, setupTally, setupTallyLine, squeezePart,
  setupLine, setupNoteLine, summaryOf, trendFacts, trendPart, type NameLabel, type SetupInputs,
} from "./under10-setup.ts";
import { longestSentence, readingGrade } from "./plain/readability.ts";

const row = (o: Partial<{ st: CardStatus; yoy: number | null; hasRev: boolean; runway: number | null; noBurn: boolean; shares: number | null; sharesOdd: boolean; above: string | null }> = {}) => ({
  st: "ok" as CardStatus, yoy: 0.2 as number | null, hasRev: true, runway: 6 as number | null, noBurn: false, shares: 0.01 as number | null, sharesOdd: undefined as boolean | undefined, above: null as string | null, ...o,
});
const NONE: SetupInputs = { trend: null, squeeze: undefined, report: null, reportRead: false, insider: null, filings: null };
const D = "2026-12-14";

test("business: for, against and neutral by the register's rule; unread without figures", () => {
  assert.equal(businessPart(row()).state, "for");
  assert.equal(businessPart(row({ runway: 3 })).state, "against", "cash for under 4 quarters is against even when growing");
  assert.equal(businessPart(row({ runway: 3, noBurn: true })).state, "for");
  assert.equal(businessPart(row({ yoy: -0.1 })).state, "against");
  assert.equal(businessPart(row({ yoy: 0.05 })).state, "neutral");
  assert.equal(businessPart(row({ yoy: 0.1 })).state, "for", "10% exactly is for");
  assert.equal(businessPart(row({ st: "unread" })).state, "unread");
  assert.equal(businessPart(row({ yoy: null, runway: null })).state, "unread");
  assert.equal(businessPart(row({ yoy: null, runway: 2 })).state, "against");
  assert.match(businessPart(row()).fact, /revenue \+20% on a year ago, cash for about 6 quarters/);
});

test("share count: +2% or less for, +20% or more against, impossible counts unread", () => {
  assert.equal(dilutionPart(row({ shares: 0.02 })).state, "for");
  assert.equal(dilutionPart(row({ shares: -0.3 })).state, "for");
  assert.equal(dilutionPart(row({ shares: 0.1 })).state, "neutral");
  assert.equal(dilutionPart(row({ shares: 0.2 })).state, "against");
  assert.equal(dilutionPart(row({ shares: 50 })).state, "unread", "over +1,000% is a split or a unit change");
  assert.equal(dilutionPart(row({ shares: null, sharesOdd: true })).fact, "share counts not comparable (a split or a change of units)");
  assert.deepEqual([-0.1, 0, 0.1, 0.3, 0.8, 20].map(dilutionWord), ["buys back", "rare", "occasional", "regular", "serial", null]);
});

const days = (n: number) => Array.from({ length: n }, (_, i) => new Date(Date.parse("2026-01-02T00:00:00Z") + i * 86400_000).toISOString().slice(0, 10));

test("trend facts from stored closes: averages, year high, the 60 before, and sessions under $1 as traded", () => {
  assert.equal(trendFacts(days(199), Array(199).fill(1), Array(199).fill(1)), null, "under 200 closes: not read");
  const n = 260;
  const adj = Array.from({ length: n }, (_, i) => 1 + i / 100);
  const raw = adj.map((x, i) => (i >= n - 3 ? 0.9 : x));
  const t = trendFacts(days(n), adj, raw)!;
  assert.equal(t.n, 252);
  assert.equal(t.last, adj[n - 1]);
  assert.equal(t.hi252, adj[n - 1]);
  assert.equal(t.hi60, adj[n - 2]);
  assert.equal(t.under1, 3);
  assert.ok(Math.abs(t.m50! - adj.slice(-50).reduce((a, b) => a + b, 0) / 50) < 1e-12);
  assert.equal(trendPart(t).state, "for");
  assert.equal(trendPart({ ...t, last: 0.5 }).state, "against");
  assert.equal(trendPart({ ...t, last: (t.m50! + t.m200!) / 2 }).state, "neutral");
  assert.equal(trendPart(null).state, "unread");
});

test("squeeze, report and insider parts are never against", () => {
  assert.equal(squeezePart(undefined).state, "unread");
  assert.equal(squeezePart(2.5).state, "for");
  assert.equal(squeezePart(0.5).state, "neutral");
  assert.equal(reportPart({ report: null, reportRead: false }, D).state, "unread");
  assert.equal(reportPart({ report: { date: "2027-01-05", basis: "stored", late: false }, reportRead: true }, D).state, "for");
  assert.equal(reportPart({ report: { date: "2027-01-12", basis: "usual", late: false }, reportRead: true }, D).state, "neutral", "29 days out");
  assert.equal(reportPart({ report: { date: "2026-11-01", basis: "usual", late: true }, reportRead: true }, D).state, "neutral");
  assert.equal(insiderPart(null).state, "unread");
  assert.equal(insiderPart({ buys: 2, sells: 0 }).state, "for");
  assert.equal(insiderPart({ buys: 0, sells: 5 }).state, "neutral");
});

test("flags, the avoid flag, the count line and the drawer summary", () => {
  const x: SetupInputs = { ...NONE, filings: { concern: "2026-11-10", listingNotice: null, offerings365: 2, reverseSplit: "1-for-10 on 2026-06-01" } };
  const s = setupOf(row({ shares: 0.8, runway: 1.5 }), x, D);
  assert.equal(s.avoid, true);
  assert.deepEqual(s.flags.map((f) => [f.key, f.avoid]), [["dilution", true], ["runway", true], ["concern", true], ["offerings", false], ["reverse", false]]);
  assert.equal(countLine(s), "0 for, 2 against, 4 not read");
  const sum = summaryOf(s);
  assert.equal(sum.strong.length, 0);
  assert.equal(sum.risks.length, 3);
  assert.match(sum.risks[0], /serial diluter/);
  const clean = setupOf(row(), NONE, D);
  assert.equal(clean.avoid, false);
  assert.equal(clean.net, 2);
  assert.equal(setupOf(row({ st: "unread", shares: null }), NONE, D).avoid, null, "nothing read: cannot judge");
});

test("the compact form round-trips", () => {
  const x: SetupInputs = { trend: { n: 252, day: D, last: 1.23456789, m50: 1.1, m200: null, hi252: 2, hi60: 1.5, under1: 0 }, squeeze: 3.14159, report: { date: "2027-01-01", basis: "usual", late: false }, reportRead: true, insider: { buys: 1, sells: 2 }, filings: { concern: null, listingNotice: "2026-10-01", offerings365: 0, reverseSplit: null } };
  const back = inputsOf(JSON.parse(JSON.stringify(compactOf(x))));
  assert.equal(back.trend!.last, 1.2346);
  assert.equal(back.squeeze, 3.14);
  assert.deepEqual(back.report, x.report);
  assert.deepEqual(back.insider, x.insider);
  assert.deepEqual(back.filings, x.filings);
  assert.deepEqual(inputsOf(compactOf(NONE)), NONE);
});

test("screens count matches and the rows they cannot judge", () => {
  const t = { n: 252, day: D, last: 0.5, m50: 0.45, m200: 0.6, hi252: 1.5, hi60: 0.49, under1: 3 };
  const rows = [
    { row: row(), setup: setupOf(row(), NONE, D), inputs: NONE },
    { row: row({ st: "unread", yoy: null, shares: null }), setup: setupOf(row({ st: "unread", yoy: null, shares: null }), NONE, D), inputs: NONE },
    { row: row({ yoy: -0.5 }), setup: setupOf(row({ yoy: -0.5 }), { ...NONE, trend: t, insider: { buys: 1, sells: 0 } }, D), inputs: { ...NONE, trend: t, insider: { buys: 1, sells: 0 } } },
  ];
  const c = Object.fromEntries(screenCounts(rows).map((x) => [x.key, [x.match, x.unjudged]]));
  assert.deepEqual(c.funded, [1, 1]);
  assert.deepEqual(c.breakout, [1, 2]);
  assert.deepEqual(c.beaten, [1, 2]);
  assert.deepEqual(c.squeeze, [0, 3]);
  assert.equal(SCREENS.length, 6);
});

test("the record: under $10 only, eligible at 3 parts read, the top fifth by net with a fixed tie-break, the avoid groups", () => {
  const mk = (s: string, net: number, read: number, avoid: boolean | null, close = 3, above = false) => {
    const states = PART_KEYS.map((_, i) => (i < read ? "n" : "u"));
    return { s, close, above, setup: { parts: PART_KEYS.map((key, i) => ({ key, state: (states[i] === "n" ? "neutral" : "unread") as "neutral" | "unread", fact: "" })), nFor: 0, nAgainst: 0, nRead: read, net, flags: [], avoid } };
  };
  const rows = [mk("A", 3, 4, false), mk("B", 2, 4, true), mk("C", 1, 3, false), mk("D", 1, 3, false), mk("E", 0, 2, false), mk("F", -1, 5, true), mk("G", 4, 6, false, 12), mk("H", 4, 6, false, 3, true), mk("I", 0, 3, null), mk("J", 0, 4, false), mk("K", -2, 4, false)];
  const rec = setupRecord(D, rows);
  assert.equal(rec.members, 11);
  assert.deepEqual(rec.rows.map((r) => r[0]), ["A", "B", "C", "D", "E", "F", "I", "J", "K"], "over $10 and now-above left out");
  const g = armGroups(rec);
  assert.equal(g.top.length + g.rest.length, 8, "E has only 2 parts read");
  assert.deepEqual(g.top, ["A", "B"]);
  assert.equal(g.random.length, 2);
  const b = avoidGroups(rec);
  assert.deepEqual(b.avoid.sort(), ["B", "F"]);
  assert.ok(!b.other.includes("I"));
});

test("labels: exact session close, stopped early, unlabelled, the 25% fall, costs by price", () => {
  const sess = Array.from({ length: 60 }, (_, i) => `s${String(i + 1).padStart(2, "0")}`);
  const closes = new Map(sess.map((d, i) => [d, 10 + (i === 4 ? -2 : 0) + i / 10]));
  const l = labelOf(10, closes, sess, 3);
  assert.ok(Math.abs(l.r20! - (11.9 / 10 - 1 - 0.005)) < 1e-12);
  assert.equal(l.fell25, 0, "the lowest close, 8.4, is above 0.75 of 10");
  const l2 = labelOf(10, new Map([...closes].map(([d, c]) => [d, d === "s05" ? 7.5 : c])), sess, 1.5);
  assert.equal(l2.fell25, 1);
  assert.ok(Math.abs(l2.r20! - (11.9 / 10 - 1 - 0.01)) < 1e-12, "1% under $2");
  const cut = new Map([...closes].filter(([d]) => d <= "s10"));
  const l3 = labelOf(10, cut, sess, 3);
  assert.equal(l3.stopped20, true);
  assert.ok(Math.abs(l3.r20! - (cut.get("s10")! / 10 - 1 - 0.005)) < 1e-12);
  assert.equal(labelOf(null, closes, sess, 3).r20, null);
  assert.equal(labelOf(10, closes, sess.slice(0, 19), 3).r20, null, "window not closed");
});

test("grades and the tally: no rate before 30 graded sessions", () => {
  const rows = ["A", "B", "C", "D", "E"].map((s, i) => [s, 3, "nnnuuu", 5 - i, i === 4 ? 1 : 0] as [string, number, string, number, 0 | 1]);
  const rec = { day: D, v: 1 as const, members: 5, rows };
  const lab = new Map<string, NameLabel>(rows.map(([s], i) => [s, { r20: i === 0 ? 0.1 : 0, r60: i === 0 ? 0.2 : 0, fell25: i === 4 ? 1 : 0, stopped20: false, stopped60: false }]));
  const g20 = gradeH20(rec, lab, "t");
  assert.deepEqual([g20.top.n, g20.top.mean, g20.rest.n], [1, 0.1, 4]);
  const g60 = gradeH60(rec, lab, "t");
  assert.equal(g60.top.mean, 0.2);
  const t = setupTally([{ rec, grade: { h20: g20, h60: g60 } }], "now");
  assert.equal(t.a20.sessions, 1);
  assert.ok(Math.abs(t.a20.d! - 0.1) < 1e-12);
  assert.equal(t.b20.sessions, 0, "under 10 avoid names: the session does not count for arm B");
  assert.match(setupTallyLine(t), /Too few to tell/);
  assert.match(setupTallyLine(null), /starts with the 2026-12-14 session/);
});

test("risk flags say under $1 runs from closes as traded", () => {
  const f = riskFlags(row(), { ...NONE, trend: { n: 252, day: D, last: 0.8, m50: 1, m200: 1, hi252: 2, hi60: 1, under1: 12 } });
  assert.deepEqual(f.map((x) => x.text), ["closed under $1 for 12 sessions in a row"]);
});

test("the plain lines: three parts, untested, short sentences at about grade 8", () => {
  const x: SetupInputs = { ...NONE, filings: { concern: "2026-11-10", listingNotice: null, offerings365: 2, reverseSplit: null } };
  const s = setupOf(row({ shares: 0.8, runway: 1.5 }), x, D);
  const l = setupLine("ABCD", s, null, "reg-id");
  assert.match(l.says, /^ABCD: 0 of 6 parts read in its favour and 2 against; 4 not read\.$/);
  assert.match(l.means, /not a score\. Biggest risk: .*serial diluter.*avoid flag/);
  assert.equal(l.trust.kind, "untested");
  assert.equal(l.trust.testId, "reg-id");
  assert.match(l.trust.line, /record starts with the 2026-12-14 close/);
  const note = setupNoteLine({ day: D, read: { trend: 10, squeeze: 1, report: 2, insider: 3, filings: 4, members: 20 }, tally: null }, "reg-id");
  for (const t of [l.says, l.means, note.says, note.means]) assert.ok(longestSentence(t).words <= 25, t);
  assert.ok(readingGrade(`${note.says} ${note.means}`) <= 8.5, String(readingGrade(`${note.says} ${note.means}`)));
});

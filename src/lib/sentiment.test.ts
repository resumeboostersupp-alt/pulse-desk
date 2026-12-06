// Sentiment factors and the agreement test's arithmetic. Pure.
//   node --experimental-strip-types --test src/lib/sentiment.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import {
  addSeen,
  agreementOf,
  attentionOf,
  cellText,
  entryExit,
  gradeDay,
  judge,
  leansGood,
  mediaFactor,
  newestRecord,
  nwSe,
  optionsEvidenceFrom,
  optionsFactor,
  optionsStatus,
  rankDay,
  sentimentRow,
  sentimentTally,
  SENTIMENT_RULE,
  shortFactor,
  todayLists,
  UNTESTED,
  windowReturn,
  type BEntry,
  type MediaRecord,
  type SentimentDay,
} from "./sentiment.ts";
import { optionsLeanResults } from "./options-lean-results.ts";

const at = "2026-12-08T02:00:00.000Z";
const item = (title: string, hoursAgo: number) => ({ title, url: `https://x.test/${encodeURIComponent(title)}`, date: new Date(Date.parse(at) - hoursAgo * 3600_000).toISOString() });

test("ranking: average ranks for ties, fifths at 0.8 and 0.2, BRK-B read as BRKB, thin and unlisted left out", () => {
  const v: Record<string, unknown> = { A: [90, 10], B: [80, 20], C: [80, 20], D: [50, 50], E: [10, 90], BRKB: [70, 30], THIN: [5, 5], OTHER: [99, 1], BAD: ["x", 1] };
  const r = rankDay(v, ["A", "B", "C", "D", "E", "BRK-B", "THIN", "BAD", "NONE"]);
  assert.equal(r.size, 6);
  assert.equal(r.get("E")!.pct, 0.5 / 6);
  assert.equal(r.get("E")!.fifth, "bottom");
  assert.equal(r.get("B")!.pct, r.get("C")!.pct);
  assert.equal(r.get("B")!.pct, (4.5 - 0.5) / 6);
  assert.equal(r.get("A")!.fifth, "top");
  assert.equal(r.get("BRK-B")!.share, 0.7);
  assert.ok(!r.has("THIN") && !r.has("OTHER") && !r.has("BAD"));
  assert.equal(rankDay(null, ["A"]).size, 0);
});

test("options factor: labels follow the fifths; missing reads as a dash with a reason", () => {
  const r = rankDay({ A: [90, 10], B: [50, 50], C: [10, 90], D: [60, 40], E: [55, 45] }, ["A", "B", "C", "D", "E"]);
  assert.equal(optionsFactor(r.get("A"), "2026-12-07").label, "calls-heavy");
  assert.equal(optionsFactor(r.get("A"), "2026-12-07").topFifth, true);
  assert.equal(optionsFactor(r.get("C"), "2026-12-07").label, "puts-heavy");
  assert.equal(optionsFactor(r.get("D"), "2026-12-07").label, "balanced");
  assert.equal(optionsFactor(undefined, "2026-12-07").label, "–");
  assert.match(optionsFactor(undefined, "2026-12-07").why ?? "", /100 standard contracts/);
  assert.equal(optionsFactor(undefined, null).label, "–");
});

test("options evidence is read from the history test's file, and says calls side only", () => {
  const ev = optionsEvidenceFrom(optionsLeanResults);
  assert.ok(ev);
  const cell = optionsLeanResults.cells.find((c) => c.id === "calls-20")!;
  assert.equal(ev!.passed20, cell.pass && !optionsLeanResults.void && !optionsLeanResults.tooFew);
  assert.equal(ev!.mean, cell.whole.mean);
  assert.equal(ev!.t, cell.whole.t);
  assert.equal(ev!.others.length, optionsLeanResults.cells.length - 1);
  assert.equal(optionsStatus(ev), ev!.passed20 ? "Tested: passed on history (20 sessions, calls side only)." : "Tested on history: no edge found.");
  assert.equal(optionsStatus(null), UNTESTED);
});

test("media tone: three headlines needed; net words decide; frozen lists", () => {
  const good: MediaRecord = { readAt: at, items: [item("Acme beats estimates", 2), item("Acme wins contract", 30), item("Acme shares a dividend note", 50)] };
  assert.equal(mediaFactor(good).tone, "leaning good");
  assert.equal(leansGood(good), true);
  const bad: MediaRecord = { readAt: at, items: [item("Acme misses", 2), item("Acme faces probe", 3), item("Acme holds meeting", 4)] };
  assert.equal(mediaFactor(bad).tone, "leaning bad");
  assert.equal(leansGood(bad), false);
  const even: MediaRecord = { readAt: at, items: [item("Acme beats", 2), item("Acme misses", 3), item("Acme holds meeting", 4)] };
  assert.equal(mediaFactor(even).tone, "mixed");
  const few: MediaRecord = { readAt: at, items: [item("Acme beats", 2), item("Acme surges", 3)] };
  assert.equal(mediaFactor(few).tone, "–");
  assert.equal(leansGood(few), false);
  // Older than 14 days does not count.
  const old: MediaRecord = { readAt: at, items: [item("Acme beats", 2), item("Acme surges", 3), item("Acme soars", 24 * 15)] };
  assert.equal(mediaFactor(old).count, 2);
  assert.equal(mediaFactor(null).tone, "–");
  assert.equal(mediaFactor({ readAt: "nonsense", items: [] }).tone, "–");
});

test("coverage against the stock's own usual needs five earlier days", () => {
  let seen = addSeen(undefined, "2026-12-01T03:00:00Z", 2);
  seen = addSeen(seen, "2026-12-01T09:00:00Z", 3);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].n24, 3);
  for (const d of ["02", "03", "04", "05"]) seen = addSeen(seen, `2026-12-${d}T03:00:00Z`, 3);
  assert.equal(attentionOf(seen, 9, "2026-12-05").label, "–");
  assert.equal(attentionOf(seen, 9, "2026-12-08").label, "more coverage than usual");
  assert.equal(attentionOf(seen, 1, "2026-12-08").label, "less coverage than usual");
  assert.equal(attentionOf(seen, 3, "2026-12-08").label, "about usual coverage");
  assert.equal(attentionOf(seen, 3, "2026-12-08").usual, 3);
  for (let i = 0; i < 40; i++) seen = addSeen(seen, new Date(Date.parse("2027-01-01T00:00:00Z") + i * 86400_000).toISOString(), 1);
  assert.equal(seen.length, 30);
});

test("short interest labels by days to cover; 999.99 is unknown", () => {
  assert.equal(shortFactor({ daysToCover: 6, date: "2026-11-14", change: 0.1 }).label, "heavily shorted");
  assert.equal(shortFactor({ daysToCover: 3, date: "2026-11-14", change: null }).label, "moderately shorted");
  assert.equal(shortFactor({ daysToCover: 1, date: "2026-11-14", change: null }).label, "lightly shorted");
  assert.equal(shortFactor({ daysToCover: 999.99, date: "2026-11-14", change: null }).label, "–");
  assert.equal(shortFactor(null).label, "–");
});

test("agreement: only options and media, and never a score", () => {
  assert.equal(agreementOf({ label: "calls-heavy" }, { tone: "leaning good" }), "Factors agree bullish");
  assert.equal(agreementOf({ label: "puts-heavy" }, { tone: "leaning bad" }), "Factors agree bearish");
  assert.equal(agreementOf({ label: "calls-heavy" }, { tone: "leaning bad" }), "Mixed");
  assert.equal(agreementOf({ label: "balanced" }, { tone: "mixed" }), "Mixed");
  assert.equal(agreementOf({ label: "–" }, { tone: "leaning good" }), "–");
  assert.equal(agreementOf({ label: "calls-heavy" }, { tone: "–" }), "–");
  const r = rankDay({ A: [90, 10], B: [1, 99], C: [50, 50], D: [50, 50], E: [50, 50] }, ["A", "B", "C", "D", "E"]);
  const row = sentimentRow("A", r.get("A"), "2026-12-07", { readAt: at, items: [item("A beats", 1), item("A wins", 2), item("A soars", 3)] }, { daysToCover: 1, date: "2026-11-14", change: null });
  assert.equal(row.agreement, "Factors agree bullish");
  assert.equal(cellText(row), "Calls-heavy · news good");
  assert.equal(cellText(sentimentRow("Z", undefined, null, null, null)), "– · news –");
});

test("the newer of two stored reads is used; this module's coverage history is kept", () => {
  const own: MediaRecord = { readAt: "2026-12-01T00:00:00Z", items: [], seen: [{ day: "2026-12-01", n24: 2 }] };
  const other: MediaRecord = { readAt: "2026-12-05T00:00:00Z", items: [item("x", 1)] };
  assert.equal(newestRecord(own, other)!.readAt, other.readAt);
  assert.deepEqual(newestRecord(own, other)!.seen, own.seen);
  assert.equal(newestRecord(own, { readAt: "2026-12-01T12:00:00Z", items: [] })!.readAt, own.readAt);
  assert.equal(newestRecord(null, null), null);
});

test("entry is the next session; exit is 20 sessions after it (holidays skipped)", () => {
  const { entry, exit } = entryExit("2026-12-07");
  assert.equal(entry, "2026-12-08");
  // Dec 25 and Jan 1 are holidays: 20 sessions after Dec 8 is Jan 7, 2027.
  assert.equal(exit, "2027-01-07");
});

test("window return: missing ends and split-sized jumps are dropped", () => {
  assert.equal(windowReturn([["a", 10], ["b", 11], ["c", 12]], "a", "c"), 0.19999999999999996);
  assert.equal(windowReturn([["a", 10], ["c", 12]], "a", "b"), "missing");
  assert.equal(windowReturn([["a", 10], ["b", 4], ["c", 4.2]], "a", "c"), "split");
  assert.equal(windowReturn([["a", 10], ["b", 21], ["c", 22]], "a", "c"), "split");
});

test("Newey-West: no lags gives the plain standard error; lags widen it for runs", () => {
  const xs = [1, 2, 3, 4, 5, 6, 7, 8];
  const m = 4.5;
  const plain = Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / xs.length / xs.length);
  assert.ok(Math.abs(nwSe(xs, 0)! - plain) < 1e-12);
  assert.ok(nwSe(xs, 3)! > plain);
  assert.equal(nwSe([1], 2), null);
  const j = judge([0.01, 0.02, 0.01, 0.02]);
  assert.ok(j.pass && j.t! > 2);
  assert.equal(judge([0.01, 0.02, -0.05, -0.01]).pass, false);
});

// A synthetic record: 40 members, B = 32 top-fifth stocks, the first `good` with good headlines.
function synth(day: string, good: number, aRet: number, bRet: number, opts: { read?: number } = {}): { rec: SentimentDay; out: ReturnType<typeof gradeDay> } {
  const members = Array.from({ length: 40 }, (_, i) => `S${i}`);
  const b: BEntry[] = members.slice(0, opts.read ?? 32).map((s, i) => [s, 0.95, 0.9, 5, i < good ? 2 : -1]);
  const rec: SentimentDay = { day, writtenAt: `${day}T22:00:00Z`, occFetchedAt: `${day}T21:30:00Z`, members, candidates: 32, b };
  const { entry, exit } = entryExit(day);
  const closes = new Map(members.map((s, i) => [s, [[entry, 10], [exit, 10 * (1 + (i < good ? aRet : i < 32 ? bRet : 0))]] as Array<[string, number]>]));
  return { rec, out: gradeDay(rec, closes, "2027-01-01T00:00:00Z") };
}

test("grading a day: base over every member, returns kept for B only", () => {
  const { rec, out } = synth("2026-12-07", 8, 0.1, 0.02);
  assert.equal(out.nBase, 40);
  assert.equal(Object.keys(out.rets).length, 32);
  assert.ok(Math.abs(out.base! - (8 * 0.1 + 24 * 0.02) / 40) < 1e-9);
  assert.equal(rec.b.length, 32);
});

test("the tally collects until 120 counted sessions, then judges once; placebo and coverage gates hold", () => {
  const days: string[] = [];
  let d = "2026-12-07";
  for (let i = 0; i < 125; i++) {
    days.push(d);
    d = entryExit(d).entry;
  }
  // Too few so far.
  const early = sentimentTally(days.slice(0, 30).map((x, i) => synth(x, 8, 0.05 + (i % 3) * 0.01, 0.01)), "2027-03-01");
  assert.equal(early.status, "collecting");
  assert.equal(early.decided, false);
  assert.equal(early.counted, 30);
  // Good headlines add a steady, varying edge: passes, placebo quiet (shuffling the marks removes it).
  const passing = sentimentTally(days.slice(0, 120).map((x, i) => synth(x, 8, 0.05 + (i % 5) * 0.01, 0.01)), "2027-07-01");
  assert.equal(passing.decided, true);
  assert.equal(passing.counted, 120);
  assert.equal(passing.status, "PASS");
  assert.ok(passing.placeboShare != null && passing.placeboShare <= SENTIMENT_RULE.voidShare);
  // No difference at all: no edge.
  const flat = sentimentTally(days.slice(0, 120).map((x) => synth(x, 8, 0.01, 0.01)), "2027-07-01");
  assert.equal(flat.status, "NO EDGE");
  // A session with poor coverage or too few good stocks does not count.
  const thin = sentimentTally([synth(days[0], 3, 0.1, 0.01), synth(days[1], 8, 0.1, 0.01, { read: 20 })], "2027-03-01");
  assert.equal(thin.counted, 0);
  // The end date with too few counted sessions: too few to tell.
  const ended = sentimentTally(days.slice(0, 10).map((x) => synth(x, 8, 0.05, 0.01)), SENTIMENT_RULE.endDay);
  assert.equal(ended.status, "TOO FEW TO TELL");
  // Skipped sessions count as written and graded, never counted.
  const skipped = sentimentTally([{ rec: { day: days[0], writtenAt: "", occFetchedAt: null, members: [], candidates: 0, b: [], skipped: "no run" }, out: null }], "2027-01-01");
  assert.equal(skipped.skipped, 1);
  assert.equal(skipped.graded, 1);
  assert.equal(skipped.counted, 0);
});

test("today's lists: calls-heavy with good headlines, puts-heavy with bad", () => {
  const listed = Array.from({ length: 10 }, (_, i) => `S${i}`);
  const v = Object.fromEntries(listed.map((s, i) => [s, [i * 10 + 5, 100 - i * 10 - 5]]));
  const ranks = rankDay(v, listed);
  const good: MediaRecord = { readAt: at, items: [item("beats", 1), item("wins", 2), item("soars", 3)] };
  const bad: MediaRecord = { readAt: at, items: [item("misses", 1), item("probe", 2), item("plunges", 3)] };
  const media = new Map<string, MediaRecord>([["S9", good], ["S8", bad], ["S0", bad], ["S1", good]]);
  const t = todayLists("2026-12-07", ranks, media, new Map([["S9", "Nine"]]), at);
  assert.deepEqual(t.bullish.map((x) => x.symbol), ["S9"]);
  assert.equal(t.bullish[0].name, "Nine");
  assert.deepEqual(t.bearish.map((x) => x.symbol), ["S0"]);
  assert.equal(t.top, 2);
  assert.equal(t.readTop, 2);
});

import { test } from "node:test";
import { resetHosts, SHARED_FETCH } from "../polite-fetch.ts";
import assert from "node:assert/strict";
import {
  averageChoices,
  buildReads,
  latestPerPollster,
  matchPollQuestion,
  parsePolls,
  parseRange,
  rangesHolding,
  readPolls,
  resetCache,
  settlesOn,
} from "./polls-api.ts";
import type { OutsideQuestion } from "./types.ts";

// Trimmed from https://api.votehub.com/polls (2026-12-02).
const APPROVAL = [
  { id: "appdonverd846e0e2", poll_type: "approval", sample_size: 1403, population: "rv", url: "https://example.org/v", created_at: "2026-11-14", start_date: "2026-11-11", end_date: "2026-11-13", pollster: "Verasight", answers: [{ choice: "Approve", pct: 32.0 }, { choice: "Disapprove", pct: 66.0 }], seat_name: null, sponsors: [], internal: false, partisan: null, subject: "Donald Trump" },
  { id: "appdonmor5d540bf2", poll_type: "approval", sample_size: 2203, population: "rv", end_date: "2026-11-15", start_date: "2026-11-13", pollster: "Morning Consult", answers: [{ choice: "Approve", pct: 40.0 }, { choice: "Disapprove", pct: 58.0 }], internal: false, partisan: null, subject: "Donald Trump" },
  { id: "appdonips45a4215e", poll_type: "approval", sample_size: 1521, population: "a", end_date: "2026-11-16", start_date: "2026-11-13", pollster: "Ipsos", answers: [{ choice: "Approve", pct: 32.0 }, { choice: "Disapprove", pct: 66.0 }], internal: false, partisan: null, subject: "Donald Trump" },
  { id: "appdonech181be440", poll_type: "approval", sample_size: 1027, population: "lv", end_date: "2026-11-16", start_date: "2026-11-12", pollster: "Echelon Insights", answers: [{ choice: "Approve", pct: 36.0 }, { choice: "Disapprove", pct: 63.0 }], internal: false, partisan: null, subject: "Donald Trump" },
  { id: "appdoneme80339688", poll_type: "approval", sample_size: 1000, population: "rv", end_date: "2026-11-16", start_date: "2026-11-14", pollster: "Emerson College", answers: [{ choice: "Approve", pct: 37.3 }, { choice: "Disapprove", pct: 54.1 }], internal: false, partisan: null, subject: "Donald Trump" },
  { id: "appdonrmgbb354cbc", poll_type: "approval", sample_size: 2000, population: "rv", end_date: "2026-11-16", start_date: "2026-11-09", pollster: "RMG Research", answers: [{ choice: "Approve", pct: 39.0 }, { choice: "Disapprove", pct: 58.0 }], internal: false, partisan: null, subject: "Donald Trump" },
  { id: "appdoname6dda3669", poll_type: "approval", sample_size: 1001, population: "rv", end_date: "2026-11-21", start_date: "2026-11-16", pollster: "American Research Group", answers: [{ choice: "Approve", pct: 30.0 }, { choice: "Disapprove", pct: 70.0 }], internal: false, partisan: null, subject: "Donald Trump" },
  { id: "appdoname2ee0c27a", poll_type: "approval", sample_size: 1100, population: "a", end_date: "2026-11-21", start_date: "2026-11-16", pollster: "American Research Group", answers: [{ choice: "Approve", pct: 29.0 }, { choice: "Disapprove", pct: 68.0 }], internal: false, partisan: null, subject: "Donald Trump" },
  { id: "appdonmor6b7cbfe9", poll_type: "approval", sample_size: 2201, population: "rv", end_date: "2026-11-22", start_date: "2026-11-20", pollster: "Morning Consult", answers: [{ choice: "Approve", pct: 40.0 }, { choice: "Disapprove", pct: 57.0 }], internal: false, partisan: null, subject: "Donald Trump" },
  { id: "appdonyoue3cb5b62", poll_type: "approval", sample_size: 1360, population: "rv", end_date: "2026-11-23", start_date: "2026-11-20", pollster: "YouGov", answers: [{ choice: "Approve", pct: 35.0 }, { choice: "Disapprove", pct: 63.0 }], internal: false, partisan: null, subject: "Donald Trump" },
  { id: "appdonyouac048b90", poll_type: "approval", sample_size: 1623, population: "a", end_date: "2026-11-23", start_date: "2026-11-20", pollster: "YouGov", answers: [{ choice: "Approve", pct: 33.0 }, { choice: "Disapprove", pct: 63.0 }], internal: false, partisan: null, subject: "Donald Trump" },
  { id: "internal1", poll_type: "approval", sample_size: 600, population: "lv", end_date: "2026-11-23", start_date: "2026-11-20", pollster: "Campaign Pollster", answers: [{ choice: "Approve", pct: 55.0 }, { choice: "Disapprove", pct: 40.0 }], internal: true, partisan: "REP", subject: "Donald Trump" },
  { id: "bad", poll_type: "approval", end_date: "Nov 23", pollster: "X", answers: [] },
];

const PRIMARY = [
  { id: "pre202ver35548ce8", poll_type: "presidential-primary", sample_size: 726, population: "a", end_date: "2026-11-13", start_date: "2026-11-11", pollster: "Verasight ", internal: false, partisan: null, subject: "2028 Democratic", answers: [{ choice: "Pete Buttigieg", pct: 15 }, { choice: "Kamala Harris", pct: 18 }, { choice: "Gavin Newsom", pct: 10 }, { choice: "Alexandria Ocasio-Cortez", pct: 17 }, { choice: "Jon Ossoff", pct: 12 }] },
  { id: "pre202ech90b929c4", poll_type: "presidential-primary", sample_size: 531, population: "lv", end_date: "2026-11-16", start_date: "2026-11-12", pollster: "Echelon Insights", internal: false, partisan: null, subject: "2028 Democratic", answers: [{ choice: "Pete Buttigieg", pct: 15 }, { choice: "Kamala Harris", pct: 19 }, { choice: "Gavin Newsom", pct: 11 }, { choice: "Alexandria Ocasio-Cortez", pct: 10 }, { choice: "Jon Ossoff", pct: 10 }] },
  { id: "pre202emec8a9c2b3", poll_type: "presidential-primary", sample_size: 499, population: "rv", end_date: "2026-11-16", start_date: "2026-11-14", pollster: "Emerson College", internal: false, partisan: null, subject: "2028 Democratic", answers: [{ choice: "Pete Buttigieg", pct: 6 }, { choice: "Kamala Harris", pct: 6 }, { choice: "Gavin Newsom", pct: 8 }, { choice: "Alexandria Ocasio-Cortez", pct: 12 }, { choice: "Jon Ossoff", pct: 17 }] },
];

const RCP_RULES =
  "This market will resolve according to Donald Trump's approval rating as reported by RealClearPolling at 5:00 PM ET on December 4, 2026. This market's resolution source will be RealClearPolling's presidential job approval poll average.";

const q = (title: string, labels: string[], rules = "", closesAt: string | null = "2026-12-05T04:59:00Z"): OutsideQuestion => ({
  venue: "polymarket",
  title,
  category: "Politics",
  closesAt,
  rules,
  outcomes: labels.map((label) => ({ label, price: null })),
});

const NOW = Date.parse("2026-12-02T15:00:00Z");

test("parses polls, dropping internal and odd entries", () => {
  const polls = parsePolls(APPROVAL);
  assert.equal(polls.length, 11);
  assert.equal(polls[0].pollster, "Verasight");
  assert.equal(parsePolls(PRIMARY)[0].pollster, "Verasight");
  assert.deepEqual(parsePolls({ error: "x" }), []);
  assert.deepEqual(parsePolls("<html>"), []);
  // green1 (2026-12-19): the relocated API (polling.votehub.com) wraps the list as {"items": [...], "total": n}.
  assert.equal(parsePolls({ items: APPROVAL, total: 3243 }).length, 11);
  assert.deepEqual(parsePolls({ items: "x" }), []);
});

test("matches the four kinds of question", () => {
  assert.deepEqual(matchPollQuestion(q("Trump approval rating on December 4?", ["38.0–38.4"], RCP_RULES)), { kind: "approval", type: "approval", subject: "Donald Trump", choice: "Approve", deadline: false });
  assert.equal((matchPollQuestion(q("How low will Trump's approval rating go in 2026?", ["35"])) as { deadline: boolean }).deadline, true);
  assert.deepEqual(matchPollQuestion(q("Generic ballot 2028: Democrats lead?", ["Yes"])), { kind: "generic", type: "generic-ballot", subject: "2028" });
  assert.deepEqual(matchPollQuestion(q("Democratic Presidential Nominee 2028", ["Gavin Newsom"])), { kind: "primary", type: "presidential-primary", subject: "2028 Democratic" });
  assert.deepEqual(matchPollQuestion(q("Kentucky Governor Election Winner 2027", ["Daniel Cameron"])), { kind: "race", type: "governor", subject: "2027 Kentucky" });
  // Must NOT match.
  assert.equal(matchPollQuestion(q("JD Vance approval rating on December 4?", ["40+"])), null);
  assert.equal(matchPollQuestion(q("Trump favorability on December 4?", ["40+"])), null);
  assert.equal(matchPollQuestion(q("Starmer approval rating UK", ["20+"])), null);
  assert.equal(matchPollQuestion(q("Which party will control the Senate after 2028?", ["Republican"])), null);
  assert.equal(matchPollQuestion(q("Democratic VP nominee 2028", ["Josh Shapiro"])), null);
  assert.equal(matchPollQuestion(q("Fed Decision in December?", ["No change"])), null);
  assert.equal(matchPollQuestion(q("West Virginia Senate Republican primary 2026", ["X"])), null);
  assert.equal(matchPollQuestion(q("Republican nominee for Texas Senate 2028", ["Ted Cruz"])), null);
  assert.equal(matchPollQuestion(q("Will the 2028 Democratic Presidential nominee be a woman?", ["Yes"])), null);
  assert.equal(matchPollQuestion(q("Age of 2028 Democratic Presidential Nominee?", ["Under 50"])), null);
  assert.equal(matchPollQuestion(q("Texas State Senate District 9 winner 2026", ["X"])), null);
  assert.equal(matchPollQuestion(q("Will Melania Trump's approval rating exceed 50%?", ["Yes"])), null);
  assert.equal(matchPollQuestion(q("Trump approval rating in Pennsylvania on December 31?", ["40+"])), null);
  assert.equal(matchPollQuestion(q("Trump approval rating higher than Obama's at the same point?", ["Yes"])), null);
  // The generic ballot after the 2026 election is about 2028; a title naming another cycle is refused.
  assert.deepEqual(matchPollQuestion(q("Generic Congressional Ballot on Dec 31?", ["Democrats +5 or more"], "", "2026-12-31T23:59:00Z")), { kind: "generic", type: "generic-ballot", subject: "2028" });
  assert.equal(matchPollQuestion(q("Generic ballot leader on Dec 31, 2026?", ["Democrats"], "", "2026-12-31T23:59:00Z")), null);
});

test("ranges, aggregator names and averages", () => {
  assert.deepEqual(parseRange("<36.5"), { lo: -Infinity, hi: 36.5 - 1e-9 });
  assert.deepEqual(parseRange("36.5–36.9"), { lo: 36.5, hi: 36.9 });
  assert.deepEqual(parseRange("38.5+"), { lo: 38.5, hi: Infinity });
  assert.deepEqual(parseRange("at least 38"), { lo: 38, hi: Infinity });
  assert.equal(parseRange("Yes"), null);
  const labels = ["<36.5", "36.5–36.9", "37.0–37.4", "37.5–37.9", "38.0–38.4", "38.5+"];
  assert.deepEqual(rangesHolding(labels, 35.4), ["<36.5"]);
  assert.deepEqual(rangesHolding(labels, 36.96), ["37.0–37.4"]);
  assert.deepEqual(rangesHolding(labels, 38.5), ["38.5+"]);
  assert.equal(settlesOn(RCP_RULES), "RealClearPolling's average");
  assert.equal(settlesOn("no source named"), null);
  const recent = latestPerPollster(parsePolls(APPROVAL), { kind: "approval", type: "approval", subject: "Donald Trump", choice: "Approve", deadline: false }, NOW);
  // One per pollster, newest first; registered voters chosen over adults for the same poll; the internal poll is out.
  assert.equal(recent.length, 8);
  assert.equal(recent[0].pollster, "YouGov");
  assert.equal(recent[0].answers[0].pct, 35);
  assert.equal(recent.find((p) => p.pollster === "Morning Consult")!.end, "2026-11-22");
  const avg = averageChoices(recent).find((a) => a.choice === "Approve")!;
  // (35 + 40 + 30 + 39 + 37.3 + 36 + 32 + 32) / 8 = 35.16
  assert.equal(avg.avg, 35.2);
  assert.equal(avg.n, 8);
});

test("approval read is context only and names the settlement source", () => {
  const question = q("Trump approval rating on December 4?", ["38.0–38.4", "37.5–37.9", "<36.5", "38.5+"], RCP_RULES);
  const reads = buildReads(question, matchPollQuestion(question)!, parsePolls(APPROVAL), NOW);
  assert.equal(reads.length, 1);
  const r = reads[0];
  assert.equal(r.chance, undefined);
  assert.equal(r.chanceFor, undefined);
  assert.match(r.value, /^35\.2% approve \(8 polls, newest 2026-11-23\)$/);
  assert.match(r.detail, /would fall in "<36\.5"/);
  assert.match(r.detail, /settles on RealClearPolling's average/);
  assert.ok(!/api\./.test(r.url));
  // A "how low will it go" question gets no range.
  const low = q("How low will Trump's approval rating go in 2026?", ["<36.5"], RCP_RULES, "2027-01-04T17:00:00Z");
  const lowRead = buildReads(low, matchPollQuestion(low)!, parsePolls(APPROVAL), NOW)[0];
  assert.ok(!/would fall in/.test(lowRead.detail));
  assert.match(lowRead.detail, /at any point/);
  // Too few polls: nothing.
  assert.deepEqual(buildReads(question, matchPollQuestion(question)!, parsePolls(APPROVAL.slice(0, 1)), NOW), []);
});

test("primary read pairs our names with the poll's", () => {
  const question = q("Democratic Presidential Nominee 2028", ["Gavin Newsom", "Alexandria Ocasio-Cortez", "Jon Ossoff", "Michelle Obama"], "", "2028-08-31T00:00:00Z");
  const reads = buildReads(question, matchPollQuestion(question)!, parsePolls(PRIMARY), NOW);
  assert.equal(reads.length, 1);
  assert.equal(reads[0].chance, undefined);
  assert.match(reads[0].value, /Gavin Newsom 9\.7%, Alexandria Ocasio-Cortez 13%, Jon Ossoff 13%/);
  assert.ok(!/Obama/.test(reads[0].value));
  assert.match(reads[0].detail, /not a chance of winning the nomination/);
});

test("reader: [] without fetching for other questions; [] on failure; one request then kept", async () => {
  const real = globalThis.fetch;
  let calls = 0;
  try {
    resetCache();
    globalThis.fetch = (async () => { calls++; throw new Error("offline"); }) as typeof fetch;
    assert.deepEqual(await readPolls(q("Will it snow in Denver?", ["Yes"]), NOW), []);
    assert.equal(calls, 0);
    const question = q("Trump approval rating on December 4?", ["38.0–38.4", "<36.5"], RCP_RULES);
    assert.deepEqual(await readPolls(question, NOW), []);
    globalThis.fetch = (async () => { calls++; return new Response("<html>blocked</html>", { status: 403, headers: { "content-type": "text/html" } }); }) as typeof fetch;
    assert.deepEqual(await readPolls(question, NOW), []);
    // The refusal above holds the host when this file runs outside the test runner (the pre-filter proof does).
    resetHosts(SHARED_FETCH);
    calls = 0;
    globalThis.fetch = (async (url: string) => {
      calls++;
      assert.match(String(url), /^https:\/\/polling\.votehub\.com\/polls\?poll_type=approval&from_date=2026-10-28&limit=200$/);
      return new Response(JSON.stringify({ items: APPROVAL, total: APPROVAL.length }), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    assert.equal((await readPolls(question, NOW)).length, 1);
    assert.equal((await readPolls(question, NOW + 60_000)).length, 1);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = real;
    resetCache();
  }
});

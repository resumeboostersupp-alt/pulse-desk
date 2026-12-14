// Senate roll-call votes (sources2, 2026-12-14): the parser on a stored excerpt of the real session file, the question
// matcher, the read's wording, and the loader through the reader framework with a fake fetch. No network.
//   node --experimental-strip-types --test src/lib/outside/senate-votes.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeFetch, memory } from "../__fixtures__/free-feeds/kit.ts";
import { matchSenateQuestion, mergeVotes, nameKey, nomineeOf, parseSenateMenu, senateMenuUrl, senateRead, senateVotePage, sessionsToRead, voteLine } from "./senate-votes.ts";
import { loadSenateVotes, keptSenateVotes, SENATE_KEY } from "../sources2.server.ts";
import { refusedHost } from "../ingest/refused-hosts.ts";
import { ruleFor } from "../feed-classes.ts";
import { feedMaxAgeHours } from "../source-watch.ts";
import { CONNECTIONS, fillProbe } from "../connections.ts";
import { DATASETS } from "../data-status/registry.ts";
import { READERS } from "./readers.ts";
import senateVotesReader from "./senate-votes.ts";

const XML = readFileSync(new URL("../__fixtures__/sources2/senate-vote-menu-119-2.xml", import.meta.url), "utf8");
const NOW = Date.parse("2026-12-14T15:00:00Z");
const VOTES = parseSenateMenu(XML);
const q = (title: string, outcomes: string[] = ["Yes"], rules = "") => ({ venue: "kalshi", title, category: "Politics", closesAt: null, rules, outcomes: outcomes.map((label) => ({ label, price: null })) });

test("parse: every vote in the stored excerpt, with its year, tally and nominee", () => {
  assert.equal(VOTES.length, 32);
  const top = VOTES[0];
  assert.deepEqual([top.congress, top.session, top.number, top.date, top.issue, top.result, top.yeas, top.nays], [119, 2, "00306", "2026-12-11", "PN1478", "Agreed to", 51, 41]);
  assert.equal(top.nominee, "James Cody Hiland");
  const warsh = VOTES.find((v) => v.number === "00120")!;
  assert.deepEqual([warsh.question, warsh.result, warsh.yeas, warsh.nays, warsh.nominee], ["On the Nomination", "Confirmed", 54, 45, "Kevin Warsh"]);
  const amdt = VOTES.find((v) => v.number === "00267")!;
  assert.equal(amdt.question, "On the Amendment", "the amendment number inside the question is dropped");
  assert.equal(VOTES.filter((v) => /En Bloc/i.test(v.title)).every((v) => v.nominee === null), true, "an en bloc vote names no one person");
  assert.deepEqual(parseSenateMenu("<html>moved</html>"), []);
  assert.deepEqual(parseSenateMenu("<vote_summary><congress>x</congress></vote_summary>"), []);
});

test("nominee names: titles, ranks and suffixes", () => {
  assert.equal(nomineeOf("Confirmation: Robert E. Long, Jr., of Florida, to be U.S. District Judge for the Middle District of Florida"), "Robert E. Long, Jr.");
  assert.deepEqual(nameKey("Robert E. Long, Jr."), ["robert", "long"], "the suffix and the initial are not part of the match");
  assert.equal(nomineeOf("Confirmation: Lt. Gen. Joshua M. Rudd to be General in the United States Army"), "Joshua M. Rudd");
  assert.equal(nomineeOf("Confirmation: Daniel Mack Traynor, of North Dakota, to United States Circuit Judge for the Eighth Circuit"), "Daniel Mack Traynor");
  assert.equal(nomineeOf("Motion to proceed to Legislative session"), null);
});

test("match: a confirmation question finds its nominee's votes; near misses find nothing", () => {
  const m = matchSenateQuestion(q("Will Kevin Warsh be confirmed as Fed Chair?"), VOTES, NOW);
  assert.equal(m?.kind, "nominee");
  assert.equal(m?.votes[0].number, "00120");
  assert.ok(m!.votes.every((v) => v.nominee === "Kevin Warsh"));
  const multi = matchSenateQuestion(q("Who will the Senate confirm as Attorney General?", ["Todd Blanche", "Pam Bondi"]), VOTES, NOW);
  assert.equal(multi?.kind === "nominee" && multi.name, "Todd Blanche");
  assert.equal(matchSenateQuestion(q("Will Kevin Hassett be confirmed as Fed Chair?"), VOTES, NOW), null, "same first name, other person");
  assert.equal(matchSenateQuestion(q("Will Kevin Warsh cut rates in January?"), VOTES, NOW), null, "not a confirmation question");
  assert.equal(matchSenateQuestion(q("Will the Texas State Senate confirm Kevin Warsh?"), VOTES, NOW), null, "not the U.S. Senate");
});

test("match: a bill question finds the votes on that bill number in this Congress", () => {
  const m = matchSenateQuestion(q("Will H.R. 2347 pass the Senate?"), VOTES, NOW);
  assert.equal(m?.kind, "bill");
  assert.deepEqual(m!.votes.map((v) => v.number), ["00270", "00267", "00264"]);
  assert.equal(matchSenateQuestion(q("Will H.R. 9999 pass the Senate?"), VOTES, NOW), null);
  assert.equal(matchSenateQuestion(q("Will H.R. 2347 pass in the 118th Congress?"), VOTES, NOW), null, "another Congress");
});

test("read: plain words, the vote's own page, procedural votes said to be procedural, no chance", () => {
  const warsh = senateRead(matchSenateQuestion(q("Will Kevin Warsh be confirmed as Fed Chair?"), VOTES, NOW)!, "2026-12-14T12:00:00.000Z");
  assert.equal(warsh.id, "senate-votes");
  assert.equal(warsh.url, "https://www.senate.gov/legislative/LIS/roll_call_votes/vote1192/vote_119_2_00120.htm");
  assert.match(warsh.value, /^Confirmed 54-45 on May 13, 2026 \(on the Nomination\)/);
  assert.match(warsh.detail, /a vote on the nomination itself \(confirmed\)/);
  assert.equal(warsh.chance, undefined);
  assert.equal(warsh.asOf, "2026-05-13T12:00:00.000Z");
  const hiland = senateRead(matchSenateQuestion(q("Will James Cody Hiland be confirmed by Dec 31?"), VOTES, NOW)!, "2026-12-14T12:00:00.000Z");
  assert.match(hiland.detail, /procedural votes only/);
  const bill = senateRead(matchSenateQuestion(q("Will H.R. 2347 pass the Senate?"), VOTES, NOW)!, "x");
  assert.match(bill.detail, /shows a passage vote/);
  assert.equal(voteLine(VOTES[0]), "Agreed to 51-41 on Dec 11, 2026 (on the Cloture Motion)");
});

test("sessions and addresses: this year's file, and last year's too in January", () => {
  assert.deepEqual(sessionsToRead(NOW), [{ congress: 119, session: 2 }]);
  assert.deepEqual(sessionsToRead(Date.parse("2027-01-05T00:00:00Z")), [{ congress: 120, session: 1 }, { congress: 119, session: 2 }]);
  assert.equal(senateMenuUrl(119, 2), "https://www.senate.gov/legislative/LIS/roll_call_lists/vote_menu_119_2.xml");
  assert.equal(senateVotePage({ congress: 120, session: 1, number: "00007" }), "https://www.senate.gov/legislative/LIS/roll_call_votes/vote1201/vote_120_1_00007.htm");
  assert.equal(mergeVotes(VOTES, VOTES).length, VOTES.length, "a vote is kept once");
});

test("loader: one request through the framework, kept copy read by question pages, a refusal keeps the copy and is not retried", async () => {
  const sql = await memory();
  const ok = fakeFetch([[/vote_menu_119_2\.xml$/, XML]]);
  const v = await loadSenateVotes({ fetch: ok.fetch, sql, now: NOW });
  assert.equal(v.data?.rows.length, 32);
  assert.deepEqual(ok.calls.map((c) => c.url), ["https://www.senate.gov/legislative/LIS/roll_call_lists/vote_menu_119_2.xml"]);
  const kept = await keptSenateVotes({ sql, now: NOW });
  assert.equal(kept.votes.length, 32);
  const again = fakeFetch([[/senate/, XML]]);
  await loadSenateVotes({ fetch: again.fetch, sql, now: NOW + 3600_000 });
  assert.equal(again.calls.length, 0, "fresh copy: nothing asked inside 12 hours");
  const refuse = fakeFetch([[/senate/, () => new Response("no", { status: 403 })]]);
  const r = await loadSenateVotes({ fetch: refuse.fetch, sql, now: NOW + 13 * 3600_000 });
  assert.equal(r.data?.rows.length, 32, "the last good copy stays");
  const later = fakeFetch([[/senate/, XML]]);
  await loadSenateVotes({ fetch: later.fetch, sql, now: NOW + 20 * 3600_000 });
  assert.equal(later.calls.length, 0, "paused after the refusal");
  const sql2 = await memory();
  const bad = await loadSenateVotes({ fetch: fakeFetch([[/senate/, "<html>moved</html>"]]).fetch, sql: sql2, now: NOW });
  assert.equal(bad.data, null, "a page that is not the vote file is not kept");
});

test("wiring: allowed host, feed rule and age, connection probe, data-status row, reader listed", async () => {
  assert.equal(refusedHost("www.senate.gov", "any"), null);
  assert.ok(ruleFor(SENATE_KEY), "the feed check knows the kept copy");
  assert.equal(feedMaxAgeHours(SENATE_KEY), 72);
  const c = CONNECTIONS.find((x) => x.id === "senate-votes")!;
  assert.equal(fillProbe(c.probe, NOW), "https://www.senate.gov/legislative/LIS/roll_call_lists/vote_menu_119_2.xml");
  assert.equal(fillProbe(c.probe, Date.parse("2027-03-01T00:00:00Z")), "https://www.senate.gov/legislative/LIS/roll_call_lists/vote_menu_120_1.xml");
  assert.ok(DATASETS.some((d) => d.id === "senate-votes" && d.kv?.includes(SENATE_KEY)));
  assert.ok(READERS.includes(senateVotesReader));
  assert.deepEqual(await senateVotesReader(q("Will it rain in NYC tomorrow?"), NOW), [], "an unrelated question reads nothing");
});

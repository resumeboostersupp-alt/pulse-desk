// House roll-call votes (sources2 round 2, 2026-12-19): the parser on two stored real vote files (members removed),
// the bill-number reading, the walk (first read looks for the newest number; later reads go forward then back), the
// question matcher and the read's wording, and the loader with a fake fetch. No network.
//   node --experimental-strip-types --test src/lib/outside/house-votes.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeFetch, memory } from "../__fixtures__/free-feeds/kit.ts";
import { findNewest, HOUSE_HOST, HOUSE_READS_PER_RUN, houseBill, houseRead, houseRollUrl, houseVoteLine, houseWalk, matchHouseQuestion, mergeHouse, parseHouseRoll, type HouseVote } from "./house-votes.ts";
import { HOUSE_KEY, keptHouseVotes, loadHouseVotes } from "../sources2.server.ts";
import { ruleFor } from "../feed-classes.ts";
import { feedMaxAgeHours } from "../source-watch.ts";
import { CONNECTIONS, fillProbe } from "../connections.ts";
import { DATASETS } from "../data-status/registry.ts";
import { READERS } from "./readers.ts";
import houseVotesReader from "./house-votes.ts";
import { STEP_PLAN } from "../jobs/lanes.ts";
import { S3_JOBS } from "../sources3.server.ts";
import { refusedHost } from "../ingest/refused-hosts.ts";

const R001 = readFileSync(new URL("../__fixtures__/sources2/house-roll-2026-001.xml", import.meta.url), "utf8");
const R020 = readFileSync(new URL("../__fixtures__/sources2/house-roll-2026-020.xml", import.meta.url), "utf8");
const NOW = Date.parse("2026-12-19T15:00:00Z");
/** A made-up passage vote on the same bill (the real file is a motion to recommit), for the matcher's wording. */
const PASS = R020.replace("<rollcall-num>20</rollcall-num>", "<rollcall-num>21</rollcall-num>").replace("On Motion to Recommit", "On Passage").replace("<vote-result>Failed</vote-result>", "<vote-result>Passed</vote-result>").replace(/<totals-by-vote>[\s\S]*?<\/totals-by-vote>/, "<totals-by-vote><yea-total>221</yea-total><nay-total>201</nay-total></totals-by-vote>");
const q = (title: string, rules = "") => ({ venue: "kalshi", title, category: "Politics", closesAt: null, rules, outcomes: [{ label: "Yes", price: null }] });

test("parse: the two real files, with day, question, result, tally and bill", () => {
  const a = parseHouseRoll(R001)!;
  assert.deepEqual([a.year, a.congress, a.session, a.number, a.date, a.legis, a.bill, a.question, a.result], [2026, 119, 2, 1, "2026-01-06", "QUORUM", null, "Call of the House", "Passed"]);
  const b = parseHouseRoll(R020)!;
  assert.deepEqual([b.number, b.date, b.legis, b.bill, b.question, b.result, b.yeas, b.nays], [20, "2026-01-13", "H R 2270", { type: "hr", number: 2270 }, "On Motion to Recommit", "Failed", 209, 213]);
  assert.match(b.desc, /Child and Elder Care/);
  assert.equal(parseHouseRoll("<html>not found</html>"), null);
  assert.equal(parseHouseRoll(null as unknown as string), null);
});

test("bill numbers as the Clerk writes them", () => {
  assert.deepEqual(houseBill("H R 1"), { type: "hr", number: 1 });
  assert.deepEqual(houseBill("H RES 12"), { type: "hres", number: 12 });
  assert.deepEqual(houseBill("H J RES 5"), { type: "hjres", number: 5 });
  assert.deepEqual(houseBill("H CON RES 3"), { type: "hconres", number: 3 });
  assert.deepEqual(houseBill("S 1582"), { type: "s", number: 1582 });
  assert.deepEqual(houseBill("S J RES 7"), { type: "sjres", number: 7 });
  assert.equal(houseBill("QUORUM"), null);
  assert.equal(houseBill("ADJOURN"), null);
});

const v = (number: number, year = 2026): HouseVote => ({ ...parseHouseRoll(R020)!, number, year });

test("walk: forward after the newest; back below the run held without a gap", () => {
  assert.deepEqual(houseWalk([], 2026), { forwardFrom: 1, backFrom: null });
  assert.deepEqual(houseWalk([v(300), v(299), v(298), v(256), v(128), v(1)], 2026), { forwardFrom: 301, backFrom: 297 });
  assert.deepEqual(houseWalk([v(3), v(2), v(1)], 2026), { forwardFrom: 4, backFrom: null });
  assert.deepEqual(houseWalk([v(5, 2025)], 2026), { forwardFrom: 1, backFrom: null });
});

test("findNewest: doubling then halving finds the newest number in about 2 log2 N asks", async () => {
  for (const newest of [0, 1, 2, 3, 37, 300, 512, 699]) {
    const asked: number[] = [];
    const r = await findNewest(async (n) => (asked.push(n), n <= newest ? v(n) : null));
    assert.equal(r.newest, newest, `newest ${newest}`);
    assert.ok(asked.length <= 2 * Math.ceil(Math.log2(Math.max(2, newest + 1))) + 2, `${asked.length} asks for ${newest}`);
  }
});

test("matcher: a bill question finds the House's votes on that bill; others find none", () => {
  const votes = mergeHouse([parseHouseRoll(R001)!, parseHouseRoll(R020)!, parseHouseRoll(PASS)!]);
  const m = matchHouseQuestion(q("Will the House pass H.R. 2270 before Feb 1?"), votes, NOW)!;
  assert.equal(m.votes.length, 2);
  assert.equal(m.votes[0].number, 21);
  const read = houseRead(m, new Date(NOW).toISOString());
  assert.match(read.value, /^Passed 221-201 on Jan 13, 2026 \(on Passage\); Failed 209-213/);
  assert.match(read.detail, /passage vote \(passed\)/);
  assert.match(read.detail, /Context, not a chance/);
  assert.equal(read.url, houseRollUrl(2026, 21));
  assert.equal(matchHouseQuestion(q("Will the House pass H.R. 9999?"), votes, NOW), null);
  assert.equal(matchHouseQuestion(q("Will the UK parliament pass H.R. 2270?"), votes, NOW), null);
  assert.equal(matchHouseQuestion(q("Bitcoin above $100k?"), votes, NOW), null);
  // Procedural only: says so.
  const proc = houseRead(matchHouseQuestion(q("Will the House pass H.R. 2270?"), [parseHouseRoll(R020)!], NOW)!, new Date(NOW).toISOString());
  assert.match(proc.detail, /procedural votes only/);
  assert.equal(houseVoteLine(parseHouseRoll(R001)!), "Passed on Jan 6, 2026 (Call of the House)");
});

test("loader: first read looks for the newest vote, keeps what it read; the next read walks on; a refusal pauses", async () => {
  const sql = await memory();
  const held = new Map<number, string>();
  for (let n = 1; n <= 40; n++) held.set(n, R020.replace("<rollcall-num>20</rollcall-num>", `<rollcall-num>${n}</rollcall-num>`));
  const route = (max: () => number) => fakeFetch([[/clerk\.house\.gov\/evs\/2026\/roll(\d+)\.xml$/, (url: string) => {
    const n = Number(/roll(\d+)\.xml$/.exec(url)![1]);
    return n <= max() && held.has(n) ? new Response(held.get(n), { status: 200 }) : new Response("not found", { status: 404 });
  }]]);
  let max = 40;
  const first = route(() => max);
  const a = await loadHouseVotes({ fetch: first.fetch, sql, now: NOW });
  assert.ok(first.calls.length <= HOUSE_READS_PER_RUN);
  assert.ok(first.calls.every((c) => new URL(c.url).host === HOUSE_HOST));
  const nums = a.data!.rows.map((r) => r.number);
  assert.equal(Math.max(...nums), 40, "found the newest");
  max = 42;
  held.set(41, held.get(40)!.replace("<rollcall-num>40</rollcall-num>", "<rollcall-num>41</rollcall-num>"));
  held.set(42, held.get(40)!.replace("<rollcall-num>40</rollcall-num>", "<rollcall-num>42</rollcall-num>"));
  const second = route(() => max);
  const b = await loadHouseVotes({ fetch: second.fetch, sql, now: NOW + 7 * 3600_000 });
  const urls = second.calls.map((c) => Number(/roll(\d+)/.exec(c.url)![1]));
  assert.deepEqual(urls.slice(0, 3), [41, 42, 43], "forward first, stopping at the first missing number");
  assert.ok(b.data!.rows.length > a.data!.rows.length);
  assert.ok(urls.slice(3).every((n) => n < 40), "then back");
  const kept = await keptHouseVotes({ sql, now: NOW + 8 * 3600_000, fetch: fakeFetch([]).fetch });
  assert.equal(kept.votes[0].number, 42);
  const refuse = fakeFetch([[/clerk/, () => new Response("no", { status: 403 })]]);
  const r = await loadHouseVotes({ fetch: refuse.fetch, sql, now: NOW + 14 * 3600_000 });
  assert.equal(r.data!.rows.length, b.data!.rows.length, "the last good copy stays");
  const after = route(() => max);
  await loadHouseVotes({ fetch: after.fetch, sql, now: NOW + 21 * 3600_000 });
  assert.equal(after.calls.length, 0, "paused a day after the refusal");
});

test("reader: reads the kept copy only and never throws", async () => {
  const out = await houseVotesReader(q("Bitcoin above $100k?"), NOW);
  assert.deepEqual(out, []);
});

test("wiring: feed rule, age limit, connection, Data status row, lane host, collector job, outside reader", () => {
  assert.ok(ruleFor(HOUSE_KEY));
  assert.equal(feedMaxAgeHours(HOUSE_KEY), 48);
  const c = CONNECTIONS.find((x) => x.host === HOUSE_HOST)!;
  assert.equal(fillProbe(c.probe, NOW), "https://clerk.house.gov/evs/2026/roll001.xml");
  assert.ok(DATASETS.some((d) => d.id === "house-votes"));
  assert.ok(STEP_PLAN["more keyless feeds"].hosts.includes(HOUSE_HOST));
  assert.ok(S3_JOBS.some((j) => j.name === "House roll-call votes"));
  assert.ok(READERS.includes(houseVotesReader));
  assert.equal(refusedHost(HOUSE_HOST), null);
});

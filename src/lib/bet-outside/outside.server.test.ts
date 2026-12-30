// "What outside sources say": the step against an in-memory Postgres with every migration applied and a fake fetch. No network.
//   node --experimental-strip-types --test src/lib/bet-outside/outside.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { migratedDb } from "../test-pglite.ts";
import { CROWD_STATE_KEY, OUTSIDE_SUMMARY_KEY, collectCrowds, inTurn, matchBetOutside, outsideForEvents, outsideHealth, storedCrowds, type OutsideEvent } from "./outside.server.ts";

const NOW = Date.parse("2026-12-09T13:00:00Z");
const MANIFOLD = [
  { id: "m1", question: "Who will be the Democratic nominee for president in 2028?", url: "https://manifold.markets/u/dem-2028", outcomeType: "MULTIPLE_CHOICE", uniqueBettorCount: 900, closeTime: Date.parse("2028-09-01T00:00:00Z"), lastBetTime: NOW - 3600_000, token: "MANA" },
  { id: "m2", question: "Will Jon Ossoff announce a run for President before 2028?", url: "https://manifold.markets/u/ossoff", outcomeType: "BINARY", probability: 0.6, uniqueBettorCount: 80, closeTime: Date.parse("2028-01-01T08:00:00Z"), lastBetTime: NOW - 7200_000, token: "MANA" },
  { id: "m3", question: "Thin market nobody trades", url: "https://manifold.markets/u/thin", outcomeType: "BINARY", probability: 0.5, uniqueBettorCount: 2 },
];
const ANSWERS = { answers: [{ text: "Jon Ossoff", probability: 0.26 }, { text: "Gavin Newsom", probability: 0.12 }] };
const PREDICTIT = { markets: [{ id: 9, name: "Who will win the 2028 Democratic presidential nomination?", url: "https://www.predictit.org/markets/detail/9/x", status: "Open", contracts: [{ name: "Jon Ossoff", shortName: "Ossoff", status: "Open", bestBuyYesCost: 0.22, bestSellYesCost: 0.2, lastTradePrice: 0.21 }, { name: "Gavin Newsom", shortName: "Newsom", status: "Open", bestBuyYesCost: 0.12, bestSellYesCost: 0.1, lastTradePrice: 0.11 }] }] };

function fakeFetch(answer: (url: string) => { status: number; body: unknown; headers?: Record<string, string> }) {
  const asked: string[] = [];
  const f = (async (input: RequestInfo | URL) => {
    const url = String(input);
    asked.push(url);
    const a = answer(url);
    return new Response(typeof a.body === "string" ? a.body : JSON.stringify(a.body), { status: a.status, headers: { "content-type": "application/json", ...(a.headers ?? {}) } });
  }) as typeof fetch;
  return { f, asked };
}
const ok = () => fakeFetch((url) => (url.includes("predictit") ? { status: 200, body: PREDICTIT } : url.includes("/v0/market/") ? { status: 200, body: ANSWERS } : { status: 200, body: MANIFOLD }));

const EVENTS: OutsideEvent[] = [
  { venue: "kalshi", eventId: "KXDEM", title: "2028 Democratic presidential nominee (In 2028)", subject: "Politics", closesAt: "2028-11-08T00:00:00Z", outcomes: [{ id: "D-OSS", label: "Jon Ossoff" }, { id: "D-NEW", label: "Gavin Newsom" }], lead: [{ id: "D-OSS", label: "Jon Ossoff" }], exchange: [{ venue: "polymarket", outcomeId: "D-OSS", label: "Jon Ossoff", price: 0.25, url: "https://polymarket.com/event/dem", at: "2026-12-09T12:30:00.000Z" }], dollarsDay: 90_000 },
  { venue: "kalshi", eventId: "KXOSS", title: "Will Jon Ossoff announce a presidential run? (2028 race)", subject: "Politics", closesAt: "2027-10-01T00:00:00Z", outcomes: [{ id: "O-JUN", label: "Before Jun 1, 2027" }], lead: [{ id: "O-JUN", label: "Before Jun 1, 2027" }], exchange: [], dollarsDay: 5000 },
  { venue: "polymarket", eventId: "pm-tweets", title: "Elon Musk # tweets in December 2026?", subject: "Culture", closesAt: "2027-01-01T00:00:00Z", outcomes: [{ id: "t1", label: "1400+" }], lead: [{ id: "t1", label: "1400+" }], exchange: [], dollarsDay: 100 },
];
const open = async () => EVENTS;

test("the crowd lists: one request a run, each list on its own interval, a refusal pauses only that host", async () => {
  const sql = await migratedDb();
  const a = ok();
  assert.match(await collectCrowds(sql, { fetch: a.f, now: NOW }), /^crowds: manifold:liquidity 2 markets$/);
  assert.match(await collectCrowds(sql, { fetch: a.f, now: NOW + 60_000 }), /manifold:24-hour-vol 2 markets/);
  assert.match(await collectCrowds(sql, { fetch: a.f, now: NOW + 120_000 }), /manifold:most-popular 2 markets/);
  assert.match(await collectCrowds(sql, { fetch: a.f, now: NOW + 180_000 }), /predictit 1 markets/);
  assert.match(await collectCrowds(sql, { fetch: a.f, now: NOW + 240_000 }), /nothing due/);
  assert.equal(a.asked.length, 4, "one request a run");
  assert.ok(a.asked.every((u) => /^https:\/\/(api\.manifold\.markets|www\.predictit\.org)\//.test(u)));
  const { markets } = await storedCrowds(sql, NOW + 240_000);
  assert.deepEqual(markets.map((m) => `${m.source}:${m.id}:${m.type}`).sort(), ["manifold:m1:multi", "manifold:m2:binary", "predictit:9:multi"], "the thin market is not kept");
  // an hour later PredictIt is due; it refuses with Retry-After, and Manifold is still read when its turn comes
  const refuse = fakeFetch((url) => (url.includes("predictit") ? { status: 429, body: "slow down", headers: { "retry-after": "90000" } } : { status: 200, body: MANIFOLD }));
  assert.match(await collectCrowds(sql, { fetch: refuse.f, now: NOW + 3900_000 }), /predictit refused \(429\); www\.predictit\.org left alone until 2026-12-10T15:0/);
  assert.match(await collectCrowds(sql, { fetch: refuse.f, now: NOW + 3 * 3600_000 }), /nothing due/, "the held host is not asked");
  assert.match(await collectCrowds(sql, { fetch: refuse.f, now: NOW + 6.1 * 3600_000 }), /manifold:liquidity 2 markets/);
  assert.equal(refuse.asked.filter((u) => u.includes("predictit")).length, 1);
  const [kv] = (await sql.query(`select value from kv where key = $1`, [CROWD_STATE_KEY])) as Array<{ value: unknown }>;
  const state = (typeof kv.value === "string" ? JSON.parse(kv.value) : kv.value) as { held: Record<string, { status: number }> };
  assert.equal(state.held["www.predictit.org"].status, 429);
});

test("matching: answers are read for a market whose wording agrees, then the event carries its same-question rows, proxies and consensus", async () => {
  const sql = await migratedDb();
  const a = ok();
  for (let i = 0; i < 4; i++) await collectCrowds(sql, { fetch: a.f, now: NOW + i * 60_000 });
  // First pass: the Manifold multiple-choice market's answers are not stored yet, so only PredictIt and the other exchange price it.
  const first = await matchBetOutside(sql, { fetch: a.f, now: NOW + 300_000, force: true, open });
  assert.match(first, /^bet outside: 1 of 3 events with a same-question outside figure, 1 more with a labelled proxy \(3 crowd markets; 1 of 1 answer reads\)$/);
  assert.equal(a.asked.filter((u) => u.includes("/v0/market/m1")).length, 1);
  assert.match(await matchBetOutside(sql, { fetch: a.f, now: NOW + 360_000, open }), /matched recently/);
  const second = await matchBetOutside(sql, { fetch: a.f, now: NOW + 400_000, force: true, open });
  assert.match(second, /1 of 3 events with a same-question outside figure, 1 more with a labelled proxy \(3 crowd markets\)$/);
  assert.equal(a.asked.filter((u) => u.includes("/v0/market/")).length, 1, "answers already stored are not read again");
  const reads = await outsideForEvents(sql, EVENTS, NOW + 500_000);
  const dem = reads["kalshi|KXDEM"];
  assert.equal(dem.state, "same");
  assert.deepEqual(dem.rows.map((r) => [r.sourceName, r.relation, r.pairs.map((p) => `${p.label} ${p.chance}`)]), [
    ["Polymarket", "same", ["Jon Ossoff 0.25"]],
    ["Manifold", "same", ["Jon Ossoff 0.26", "Gavin Newsom 0.12"]],
    ["PredictIt", "same", ["Jon Ossoff 0.21", "Gavin Newsom 0.11"]],
  ]);
  assert.match(dem.consensus?.line ?? "", /^3 outside sources on the same question put "Jon Ossoff" between 21% and 26% \(Polymarket, Manifold, PredictIt\)/);
  const oss = reads["kalshi|KXOSS"];
  assert.equal(oss.state, "proxy");
  assert.equal(oss.consensus, null);
  assert.match(oss.line, /Nearest: Manifold's "Will Jon Ossoff announce a run for President before 2028\?" at 60%, a proxy \(a different deadline/);
  const tweets = reads["polymarket|pm-tweets"];
  assert.equal(tweets.state, "none");
  assert.match(tweets.line, /Nobody outside the two exchanges prices a count like this/);
  assert.match(tweets.whyNone ?? "", /3 open markets on Manifold and PredictIt/);
  const [kv] = (await sql.query(`select value from kv where key = $1`, [OUTSIDE_SUMMARY_KEY])) as Array<{ value: unknown }>;
  const sum = (typeof kv.value === "string" ? JSON.parse(kv.value) : kv.value) as { same: number; proxy: number; none: number; consensus: number; byFamily: Record<string, { events: number; same: number }>; bySource: Record<string, number> };
  assert.deepEqual([sum.same, sum.proxy, sum.none, sum.consensus], [1, 1, 1, 1]);
  assert.deepEqual(sum.byFamily.race, { events: 2, same: 1, proxy: 1, none: 0 });
  assert.deepEqual(sum.bySource, { Polymarket: 1, Manifold: 1, PredictIt: 1 });
  const stored = (await sql.query(`select venue, event_id from bet_outside order by event_id`)) as Array<{ event_id: string }>;
  assert.deepEqual(stored.map((r) => r.event_id), ["KXDEM", "KXOSS"], "an event nothing prices is not stored: its reason comes from its kind of question");
  const health = await outsideHealth(sql, NOW + 500_000);
  assert.deepEqual(health.quiet, []);
  assert.equal(health.families.find((f) => f.id === "race")?.label, "Elections and nominations");
  // an event that closes drops out on the next complete pass
  await matchBetOutside(sql, { fetch: a.f, now: NOW + 3 * 3600_000, force: true, open: async () => EVENTS.slice(1) });
  assert.deepEqual(((await sql.query(`select event_id from bet_outside`)) as Array<{ event_id: string }>).map((r) => r.event_id), ["KXOSS"]);
});

test("a stored reference for one of the event's bets is a same-question row with its test named", async () => {
  const sql = await migratedDb();
  await sql.query(`insert into bet_refs (venue, id, family, day, at, event_id, event, outcome, p, low, high, source_as_of, test_id) values ('kalshi', 'F-HOLD', 'fed', '2026-12-09', now(), 'KXFED', 'Fed decision in Dec 2026?', 'Fed maintains rate', 0.08, 0.05, 0.11, '2026-12-09T12:00:00Z', '2026-12-08-bm-flags-fed-forward')`);
  const fed: OutsideEvent = { venue: "kalshi", eventId: "KXFED", title: "Fed decision in Dec 2026? (On Dec 9, 2026)", subject: "Economy", closesAt: "2026-12-09T19:00:00Z", outcomes: [{ id: "F-HOLD", label: "Fed maintains rate" }], lead: [{ id: "F-HOLD", label: "Fed maintains rate" }], exchange: [], dollarsDay: 1 };
  await matchBetOutside(sql, { fetch: ok().f, now: Date.now(), force: true, open: async () => [fed] });
  const read = (await outsideForEvents(sql, [fed]))["kalshi|KXFED"];
  assert.equal(read.family, "rates");
  assert.deepEqual(read.rows.map((r) => [r.kind, r.sourceName, r.pairs[0].chance]), [["reference", "Fed funds futures", 0.08]]);
  assert.match(read.rows[0].note, /untested reference \(test 2026-12-08-bm-flags-fed-forward\)/);
  assert.match(read.line, /One outside source, so no consensus is stated/);
});

test("kpm156: a run takes events with a figure first and goes on through the others from where the last one stopped", () => {
  const e = (id: string) => ({ venue: "kalshi", eventId: id });
  const all = ["d", "a", "c", "b", "x"].map(e), has = (v: { eventId: string }) => v.eventId === "x";
  const ids = (after: string) => inTurn(all, has, after).map((v) => v.eventId).join("");
  assert.deepEqual([ids(""), ids("kalshi|b"), ids("kalshi|d"), ids("kalshi|x")], ["xabcd", "xcdab", "xabcd", "xabcd"]);
});

test("kpm156: a run cut short keeps the rows it did not reach, and drops a closed event's", async () => {
  const sql = await migratedDb();
  const e = (id: string): OutsideEvent => ({ venue: "kalshi", eventId: id, title: id, subject: "Other", closesAt: null, outcomes: [{ id, label: id }], lead: [], exchange: [], dollarsDay: 1 }) as unknown as OutsideEvent;
  for (const id of ["open", "closed"]) await sql.query(`insert into bet_outside (venue, event_id, at, read) values ('kalshi', $1, now() - interval '2 days', '{}'::jsonb)`, [id]);
  const none = (async () => new Response("[]")) as unknown as typeof fetch;
  const left = async () => ((await sql.query(`select event_id from bet_outside order by 1`)) as Array<{ event_id: string }>).map((r) => r.event_id);
  await matchBetOutside(sql, { fetch: none, force: true, deadline: 1, open: async () => [e("open"), e("other")] });
  assert.deepEqual(await left(), ["open"], "no event was reached: only the closed one goes");
  await matchBetOutside(sql, { fetch: none, force: true, open: async () => [e("open"), e("other")] });
  assert.deepEqual(await left(), [], "reached, and nothing found");
});

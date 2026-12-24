// weak7 W2: story markets' free places. (1) The exit is timed from the entry, as bets14's scorer times it, and a market
// stays a candidate until 26 h after its entry (weak6 timed it from the story and dropped every market 26 h after its
// story, so an entry made late had its exit left to the daily marks). (2) A market that rides and comes back without a
// two-sided quote gives its place to the next one: the 16:00Z dry read gave all 30 places to "late entry" markets while
// the 15Z hour stored 13 story ticks in two runs (4 two-sided). In-memory Postgres and fake answers; no network.
import assert from "node:assert/strict";
import { test } from "node:test";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { MISSES_KEY, STANCE_TICK_HOURS, fillFreePlaces, inWindow, needOf, nextMisses, placesNote, type StanceMarket } from "../weak3/stance-ticks.ts";

aliasImports();
globalThis.fetch = (async (input: unknown) => {
  throw new Error(`no network in this test (asked ${String(input)})`);
}) as typeof fetch;
const { readStanceMarkets } = await import("../weak3/stance-ticks.server.ts");
const { collectStrategy } = await import("../bets-strategy.server.ts");
const { MODEL } = await import("../bets14/stance-edge.ts");

const H = 3_600_000;
const now = Date.now();
const iso = (ms: number) => new Date(ms).toISOString();
const mk = (id: string, storyH: number, o: Partial<StanceMarket> = {}): StanceMarket => ({ venue: "kalshi", id, known: now - storyH * H, ticked: false, exitQuoted: false, ...o });

/** weak6's needOf and window, copied as the "before". */
const weak6Need = (c: StanceMarket) => {
  const age = now - c.known;
  const entry = age <= H;
  if (!c.ticked) return entry ? 0 : age < 24 * H ? 2 : 4;
  if (age >= 24 * H && c.exitQuoted === false) return 1;
  return entry ? 3 : 4;
};
const weak6In = (c: StanceMarket) => c.known >= now - STANCE_TICK_HOURS * H;

test("the exit is due 24 h after the entry, and a late entry keeps its place in the window for its exit", () => {
  // Story 40 h ago, entry 20 h after it (20 h ago): bets14's exit is due in 4 h, 44 h after the story.
  const late = mk("LATE-ENTRY", 40, { ticked: true, entryAt: now - 20 * H });
  // Story 30 h ago, entry 25 h ago: the exit has been due for an hour.
  const due = mk("EXIT-DUE", 30, { ticked: true, entryAt: now - 25 * H });
  // Story 25 h ago, entry 3 h ago: weak6 called it due (24 h from the story), but bets14 reads its exit 21 h from now.
  const early = mk("EARLY", 25, { ticked: true, entryAt: now - 3 * H });
  assert.deepEqual([late, due, early].map(weak6In), [false, false, true], "weak6: two of the three out of the window");
  assert.deepEqual([late, due, early].map(weak6Need), [1, 1, 1], "weak6: all three 'due' by the story's clock");
  assert.deepEqual([late, due, early].map((c) => inWindow(c, now)), [true, true, true]);
  assert.deepEqual([late, due, early].map((c) => needOf(c, now)), [4, 1, 4]);
  // One free place: the market whose exit is due takes it.
  const existing = Array.from({ length: 99 }, (_, i) => `P${i}`);
  assert.deepEqual(fillFreePlaces(existing, [late, due, early], now), ["EXIT-DUE"]);
  // Out at 26 h after the entry, and at 50 h after the story.
  assert.equal(inWindow(mk("GONE", 49, { ticked: true, entryAt: now - 27 * H }), now), false);
  assert.equal(inWindow(mk("OLD-STORY", 51, { ticked: true, entryAt: now - 25 * H }), now), false);
  // Without the entry's time (an older reader), weak6's rule stands.
  assert.equal(needOf(mk("NO-ENTRY", 25, { ticked: true }), now), 1);
});

test("a market that keeps coming back without a two-sided quote gives its place up; the places rotate", () => {
  // 40 unquoted markets in the late-entry need, newest first; 30 free places a run. The newest 30 never answer.
  const cands = Array.from({ length: 40 }, (_, i) => mk(`M${String(i).padStart(2, "0")}`, 2 + i * 0.1));
  const existing = Array.from({ length: 70 }, (_, i) => `P${i}`);
  const dead = new Set(cands.slice(0, 30).map((c) => c.id));
  // weak6 (misses unknown): the same 30 newest every run, so the 10 older ones never ride.
  const run1 = fillFreePlaces(existing, cands, now);
  assert.equal(run1.length, 30);
  assert.ok(run1.every((id) => dead.has(id)));
  assert.deepEqual(fillFreePlaces(existing, cands, now + 600_000), run1, "weak6: run 2 asks the same 30");
  // weak7: the step records the 30 misses; run 2 asks the 10 never asked first.
  const misses = nextMisses(null, "kalshi", run1, new Set(), now);
  const withMisses = cands.map((c) => ({ ...c, misses: misses.kalshi[c.id]?.[0] }));
  const run2 = fillFreePlaces(existing, withMisses, now + 600_000);
  assert.deepEqual(run2.slice(0, 10), cands.slice(30).map((c) => c.id));
  assert.match(placesNote("kalshi", 70, withMisses, run2, now), /; 30 came back without a two-sided quote before \(20 of them added again\)$/);
  // An entry-hour market with no miss still goes before a missed one in the same need, and need order is kept.
  const entryMissed = mk("ENTRY-MISSED", 0.2, { misses: 2 });
  const entryNew = mk("ENTRY-NEW", 0.5);
  const lateNew = mk("LATE-NEW", 3);
  assert.deepEqual(fillFreePlaces(Array.from({ length: 98 }, (_, i) => `P${i}`), [lateNew, entryMissed, entryNew], now), ["ENTRY-NEW", "ENTRY-MISSED"]);
});

test("the miss record: a miss per ride, cleared by a two-sided answer, dropped after 50 h", () => {
  let m = nextMisses(null, "kalshi", ["A", "B"], new Set(["B"]), now);
  assert.deepEqual(m.kalshi, { A: [1, now] });
  m = nextMisses(m, "kalshi", ["A"], new Set(), now + 1);
  assert.deepEqual(m.kalshi.A, [2, now + 1]);
  m = nextMisses(m, "kalshi", ["A"], new Set(["A"]), now + 2);
  assert.deepEqual(m.kalshi, {});
  m = nextMisses({ kalshi: { OLD: [3, now - 51 * H] }, polymarket: { P: [1, now] } }, "polymarket", [], new Set(), now);
  assert.deepEqual(m, { kalshi: {}, polymarket: { P: [1, now] } });
});

async function storyDb() {
  const sql = await migratedDb();
  const story = async (id: string, agoMs: number) => {
    await sql.query(`insert into sent_links (venue, event_id, news_id, first_seen) values ('kalshi', $1, 'n1', $2::timestamptz)`, [`${id}-E`, iso(now - agoMs)]);
    await sql.query(`insert into sent_bet_stance (venue, event_id, outcome_id, news_id, model, claim_version, stance, run_id, scored_at) values ('kalshi', $1, $2, 'n1', $3, 1, 'yes', 'r', $4::timestamptz)`, [`${id}-E`, id, MODEL, iso(now - agoMs)]);
  };
  const tick = (id: string, agoMs: number, bid: number | null) => sql.query(`insert into bet_ticks (venue, id, at, bid, ask, bid_size, ask_size) values ('kalshi', $1, $2::timestamptz, $3, 0.5, 1, 1)`, [id, iso(now - agoMs), bid]);
  return { sql, story, tick };
}

test("the store read: the entry's time, the exit from 24 h after it, stories up to 50 h kept only for an exit", async () => {
  const { sql, story, tick } = await storyDb();
  await story("K-LATE", 40 * H);
  await tick("K-LATE", 20 * H, 0.3); // entry 20 h after the story
  await tick("K-LATE", 1 * H, 0.3); // 19 h after the entry: not yet the exit
  await story("K-EXITED", 45 * H);
  await tick("K-EXITED", 25 * H, 0.3);
  await tick("K-EXITED", 0.5 * H, 0.3); // 24.5 h after the entry: the exit
  await story("K-OLD-UNQUOTED", 40 * H); // no entry, story past 26 h: out
  await story("K-NEW", 2 * H);
  await sql.query(`insert into kv (key, value) values ($1, $2::jsonb)`, [MISSES_KEY, JSON.stringify({ kalshi: { "K-NEW": [2, now] }, polymarket: {} })]);
  const read = await readStanceMarkets(sql, now);
  const by = Object.fromEntries(read.kalshi.map((c) => [c.id, [c.ticked, c.exitQuoted, Math.round((now - (c.entryAt ?? now)) / H), c.misses ?? 0, needOf(c, now)]]));
  assert.deepEqual(by, { "K-NEW": [false, false, 0, 2, 2], "K-LATE": [true, false, 20, 0, 4], "K-EXITED": [true, true, 25, 0, 4] });
  assert.match(placesNote("kalshi", 70, read.kalshi, [], now), /^kalshi: 70 of 100 places used by pairs and tracked markets; 1 story markets in the last 26 h .*; 2 past 26 h kept for an exit from their entry; 1 came back without a two-sided quote before \(0 of them added again\)$/);
});

test("the step: a story market that rides and comes back without a two-sided quote gets a miss; no answer, no miss", async () => {
  const run = async (answer: "none" | "error") => {
    const { sql, story } = await storyDb();
    await sql.query(`insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, url, exclusive, other, match_key) values ('kalshi', 'KXTRACK-1', 'KXTRACK-1-E', 'Q', 'Yes', 'Economics', 0.42, 0.4, 0.45, 100, 0, $1, 'https://x', false, '', '')`, [iso(now + 72 * H)]);
    await story("KXDEAD-1", 2 * H);
    await story("KXONE-1", 3 * H);
    let t = Date.now();
    const deps = {
      get: async (url: string) => {
        if (!url.includes("/markets?limit=100&tickers=")) return { status: 404, body: null };
        if (answer === "error") return { status: 500, body: null };
        // KXDEAD-1 is not returned (closed); KXONE-1 comes back one-sided.
        return { status: 200, body: { markets: [{ ticker: "KXTRACK-1", status: "active", yes_bid_dollars: "0.40", yes_ask_dollars: "0.45" }, { ticker: "KXONE-1", status: "active", yes_bid_dollars: "0.30" }] } };
      },
      related: async () => ({ rows: [], note: "" }),
      now: () => (t += 1),
      stanceTicks: true,
    };
    await collectStrategy(sql, Date.now() + 60000, deps);
    const [row] = (await sql.query(`select value from kv where key = $1`, [MISSES_KEY])) as Array<{ value: unknown }>;
    return row ? ((typeof row.value === "string" ? JSON.parse(row.value) : row.value) as { kalshi: Record<string, [number, number]> }) : null;
  };
  const answered = await run("none");
  assert.deepEqual(Object.keys(answered!.kalshi).sort(), ["KXDEAD-1", "KXONE-1"]);
  assert.equal(answered!.kalshi["KXDEAD-1"][0], 1);
  assert.equal(await run("error"), null);
});

test("the story-ticks read counts exits, inside and past the 26 h story window", async () => {
  const { sql, story, tick } = await storyDb();
  const { storyTicksDry, freeOf } = await import("../weak5/story-ticks.server.ts");
  await story("K-IN", 30 * H);
  await tick("K-IN", 29.5 * H, 0.3); // entry within 2 h: exit due inside the window
  await tick("K-IN", 5 * H, 0.3); // 24.5 h after the entry: exited
  await story("K-PAST", 40 * H);
  await tick("K-PAST", 30 * H, 0.3); // entry 10 h after the story: exit due 34 h after it, past the window
  await story("K-PAST-DONE", 45 * H);
  await tick("K-PAST-DONE", 35 * H, 0.3);
  await tick("K-PAST-DONE", 10 * H, 0.3); // 25 h after the entry
  await story("K-YOUNG", 10 * H);
  await tick("K-YOUNG", 9 * H, 0.3); // entered, exit not yet due
  const r = await storyTicksDry(sql, { kalshi: freeOf(70), polymarket: freeOf(70) }, now);
  assert.deepEqual(r.exits, [{ venue: "kalshi", entered: 4, due: 3, exited: 2, duePast: 2, exitedPast: 1 }]);
  assert.match(r.note, /exits \(last 50 h, the tick store\): kalshi: 4 entered, 3 due an exit, 2 with one; 2 of the due exits fall past the 26 h story window, 1 of them with one\.$/);
});

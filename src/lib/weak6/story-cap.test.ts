// weak6 W2: the story markets are read with a cap per venue, so Kalshi's newest 400 no longer decide whether a
// Polymarket story market is read at all (the 10:37Z dry read: Kalshi exactly 400, Polymarket 0, while Polymarket's
// request had 30 free places). Before and after on the same in-memory Postgres (no network).
import assert from "node:assert/strict";
import { test } from "node:test";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { STANCE_MARKETS_COUNT_SQL, STANCE_MARKETS_SQL, STORY_MARKETS_PER_VENUE, fillFreePlaces, needOf, placesNote } from "../weak3/stance-ticks.ts";

aliasImports();
globalThis.fetch = (async (input: unknown) => {
  throw new Error(`no network in this test (asked ${String(input)})`);
}) as typeof fetch;
const { readStanceMarkets } = await import("../weak3/stance-ticks.server.ts");
const { MODEL } = await import("../bets14/stance-edge.ts");

/** weak5's read, kept here as the "before": one `limit 400` across both venues. */
const BEFORE_SQL = `select m.venue, m.id, extract(epoch from m.k) * 1000 as known
  from (select s.venue, s.outcome_id as id, max(greatest(l.first_seen, s.scored_at)) as k
    from sent_bet_stance s
    join sent_links l on l.venue = s.venue and l.event_id = s.event_id and l.news_id = s.news_id
    left join bets b on b.venue = s.venue and b.id = s.outcome_id
    where s.model = $1 and s.claim_version = $2 and s.stance in ('yes', 'no') and s.outcome_id <> ''
      and greatest(l.first_seen, s.scored_at) >= $3::timestamptz
      and (b.closes_at is null or b.closes_at > now())
    group by s.venue, s.outcome_id
    order by k desc
    limit 400) m
  order by known desc`;

const now = Date.now();
const iso = (ms: number) => new Date(ms).toISOString();

async function seeded() {
  const sql = await migratedDb();
  // The cap + 10 Kalshi story markets in the last hour (newest), then 3 Polymarket ones two hours ago.
  const stories = async (venue: string, n: number, agoMinFrom: number) => {
    await sql.query(
      `insert into sent_links (venue, event_id, news_id, first_seen)
       select $1, $1 || '-E' || g, 'n1', $2::timestamptz - (g || ' seconds')::interval from generate_series(1, $3::int) g`,
      [venue, iso(now - agoMinFrom * 60_000), n],
    );
    await sql.query(
      `insert into sent_bet_stance (venue, event_id, outcome_id, news_id, model, claim_version, stance, run_id, scored_at)
       select $1, $1 || '-E' || g, $1 || '-M' || g, 'n1', $2, 1, 'yes', 'r', $3::timestamptz - (g || ' seconds')::interval from generate_series(1, $4::int) g`,
      [venue, MODEL, iso(now - agoMinFrom * 60_000), n],
    );
  };
  await stories("kalshi", STORY_MARKETS_PER_VENUE + 10, 5);
  await stories("polymarket", 3, 120);
  return sql;
}

test("before: one cap of 400 across both venues read 400 Kalshi and 0 Polymarket; after: each venue its own newest 1,000", async () => {
  const sql = await seeded();
  const from = iso(now - 26 * 3_600_000);
  const before = (await sql.query(BEFORE_SQL, [MODEL, 1, from])) as unknown as Array<{ venue: string }>;
  assert.equal(before.filter((r) => r.venue === "kalshi").length, 400);
  assert.equal(before.filter((r) => r.venue === "polymarket").length, 0);
  const after = await readStanceMarkets(sql, now);
  assert.equal(after.kalshi.length, STORY_MARKETS_PER_VENUE);
  assert.equal(after.polymarket.length, 3);
  // Kalshi's newest 400 are all still read; the oldest 10 are the ones the cap leaves out.
  const beforeK = before.filter((r) => r.venue === "kalshi").map((r) => (r as unknown as { id: string }).id);
  const afterK = new Set(after.kalshi.map((c) => c.id));
  assert.ok(beforeK.every((id) => afterK.has(id)));
  assert.equal(afterK.has(`kalshi-M${STORY_MARKETS_PER_VENUE + 10}`), false);
  assert.equal(afterK.has(`kalshi-M${STORY_MARKETS_PER_VENUE}`), true);
  const sqlText = STANCE_MARKETS_SQL;
  assert.match(sqlText, /partition by g\.venue/);
});

test("the uncapped count and the note: 'the newest 400 of 410' when the cap cut the list, the old words when it did not", async () => {
  const sql = await seeded();
  const counts = (await sql.query(STANCE_MARKETS_COUNT_SQL, [MODEL, 1, iso(now - 26 * 3_600_000)])) as unknown as Array<{ venue: string; n: number }>;
  assert.deepEqual(Object.fromEntries(counts.map((r) => [r.venue, Number(r.n)])), { kalshi: STORY_MARKETS_PER_VENUE + 10, polymarket: 3 });
  const cands = Array.from({ length: 400 }, (_, i) => ({ venue: "kalshi", id: `K${i}`, known: now - 60_000, ticked: false }));
  assert.match(placesNote("kalshi", 70, cands, [], now, 410), /; the newest 400 of 410 story markets in the last 26 h/);
  assert.match(placesNote("kalshi", 70, cands, [], now, 400), /; 400 story markets in the last 26 h/);
  assert.match(placesNote("kalshi", 70, cands, [], now), /; 400 story markets in the last 26 h/);
  assert.equal(((await sql.query(`select count(*)::int as n from bet_ticks`)) as Array<{ n: number }>)[0].n, 0, "the reads write nothing");
});

const H = 3_600_000;
const mk = (id: string, agoMin: number, ticked?: boolean, exitQuoted?: boolean) => ({ venue: "kalshi", id, known: now - agoMin * 60_000, ...(ticked === undefined ? {} : { ticked }), ...(exitQuoted === undefined ? {} : { exitQuoted }) });

test("by need: entry first, then exits due (oldest first), then late entries; markets already quoted wait", () => {
  const cands = [
    mk("ENTRY-QUOTED", 10, true, false),
    mk("ENTRY-NONE", 20, false, false),
    mk("EXIT-DUE-NEW", 24 * 60 + 30, true, false),
    mk("EXIT-DUE-OLD", 25 * 60 + 30, true, false),
    mk("EXIT-DONE", 25 * 60, true, true),
    mk("LATE-NONE", 6 * 60, false, false),
    mk("HOLD-QUOTED", 3 * 60, true, false),
    mk("DEAD", 24 * 60 + 10, false, false),
  ];
  const existing = Array.from({ length: 96 }, (_, i) => `P${i}`);
  // Before (weak5's sort, copied): the entry hour first, quoted or not, then the rest newest first.
  const entry = (c: { known: number }) => now - c.known <= 60 * 60_000;
  const needs = (c: { known: number; ticked?: boolean }) => entry(c) && !c.ticked;
  const weak5 = [...cands].sort((a, b) => Number(entry(b)) - Number(entry(a)) || Number(needs(b)) - Number(needs(a)) || b.known - a.known).slice(0, 4).map((c) => c.id);
  assert.deepEqual(weak5, ["ENTRY-NONE", "ENTRY-QUOTED", "HOLD-QUOTED", "LATE-NONE"], "weak5: no exit rode, and a quoted market took a place");
  assert.deepEqual(fillFreePlaces(existing, cands, now), ["ENTRY-NONE", "EXIT-DUE-OLD", "EXIT-DUE-NEW", "LATE-NONE"]);
  assert.deepEqual(cands.map((c) => needOf(c, now)), [3, 0, 1, 1, 4, 2, 4, 4]);
  // A reader without the store's flags keeps weak4's order: entry hour first, then newest first.
  assert.deepEqual(fillFreePlaces(existing, cands.map(({ venue, id, known }) => ({ venue, id, known })), now), ["ENTRY-QUOTED", "ENTRY-NONE", "HOLD-QUOTED", "LATE-NONE"]);
  const note = placesNote("kalshi", 96, cands, fillFreePlaces(existing, cands, now), now);
  assert.match(note, /; 2 due an exit quote; added by need: 1 entry, 2 exit, 1 late entry, 0 already quoted$/);
});

test("the store read flags an exit quote only from 24 h after the story, two-sided", async () => {
  const sql = await migratedDb();
  const story = async (id: string, agoMs: number) => {
    await sql.query(`insert into sent_links (venue, event_id, news_id, first_seen) values ('kalshi', $1, 'n1', $2::timestamptz)`, [`${id}-E`, iso(now - agoMs)]);
    await sql.query(`insert into sent_bet_stance (venue, event_id, outcome_id, news_id, model, claim_version, stance, run_id, scored_at) values ('kalshi', $1, $2, 'n1', $3, 1, 'yes', 'r', $4::timestamptz)`, [`${id}-E`, id, MODEL, iso(now - agoMs)]);
  };
  const tick = (id: string, agoMs: number, bid: number | null) => sql.query(`insert into bet_ticks (venue, id, at, bid, ask, bid_size, ask_size) values ('kalshi', $1, $2::timestamptz, $3, 0.5, 1, 1)`, [id, iso(now - agoMs), bid]);
  await story("K-EXITED", 25 * H);
  await tick("K-EXITED", 24.5 * H, 0.3); // entry
  await tick("K-EXITED", 0.5 * H, 0.3); // 24.5 h after the story
  await story("K-DUE", 25 * H);
  await tick("K-DUE", 24.5 * H, 0.3);
  await tick("K-DUE", 0.5 * H, null); // one-sided: no exit
  const read = await readStanceMarkets(sql, now);
  const by = Object.fromEntries(read.kalshi.map((c) => [c.id, [c.ticked, c.exitQuoted, needOf(c, now)]]));
  assert.deepEqual(by, { "K-EXITED": [true, true, 4], "K-DUE": [true, false, 1] });
});

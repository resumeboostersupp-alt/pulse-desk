// weak8 W2: a story market that came back closed or settled gives its free place up for good. weak7's 04:00Z 12-25 dry
// read: "119 came back without a two-sided quote before (31 of them added again)": every one of the 31 free places went
// to a market that had missed before, and the 00Z to 03Z hours stored 5 to 20 story quotes a run. weak7 only reordered
// by the count of misses, so a closed market kept coming back every few runs. Now the strategy step keeps why each miss
// happened, from the same answer (no new request), and a closed one, or one absent from three answers, rides no more.
// In-memory Postgres and fake answers; no network.
import assert from "node:assert/strict";
import { test } from "node:test";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { ABSENT_GIVE_UP, MISSES_KEY, fillFreePlaces, gaveUp, missWhyOf, nextMisses, placesNote, type MissStore, type StanceMarket } from "../weak3/stance-ticks.ts";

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

test("the reason of a miss, from the exchange's own answer", () => {
  assert.equal(missWhyOf("kalshi", undefined), "absent");
  for (const st of ["closed", "determined", "disputed", "amended", "finalized", "settled"]) assert.equal(missWhyOf("kalshi", { status: st }), "ended", st);
  assert.equal(missWhyOf("kalshi", { status: "active" }), "one-sided");
  assert.equal(missWhyOf("kalshi", { status: "open" }), "one-sided");
  assert.equal(missWhyOf("kalshi", { status: "initialized" }), "not open");
  assert.equal(missWhyOf("kalshi", { status: "inactive" }), "not open");
  assert.equal(missWhyOf("polymarket", { closed: true }), "ended");
  assert.equal(missWhyOf("polymarket", { active: false }), "not open");
  assert.equal(missWhyOf("polymarket", { active: true, closed: false }), "one-sided");
});

test("the record keeps the reason; ended stays; three absent answers in a row give up; weak7's entries unchanged without one", () => {
  // Without reasons: weak7's two-element entries, exactly.
  assert.deepEqual(nextMisses(null, "kalshi", ["A"], new Set(), now).kalshi, { A: [1, now] });
  let m: MissStore = nextMisses(null, "kalshi", ["C", "N", "X"], new Set(), now, new Map([["C", "ended"], ["N", "not open"], ["X", "absent"]]));
  const firstRun: MissStore["kalshi"] = { C: [1, now, "ended"], N: [1, now, "not open"], X: [1, now, "absent"] };
  assert.deepEqual(m.kalshi, firstRun);
  assert.equal(gaveUp(m.kalshi.C), true, "closed: given up at once");
  assert.equal(gaveUp(m.kalshi.N), false);
  // Ended stays ended even if a later answer reads otherwise (a closed market does not reopen).
  m = nextMisses(m, "kalshi", ["C"], new Set(), now + 1, new Map([["C", "absent"]]));
  const stays: MissStore["kalshi"][string] = [2, now + 1, "ended"];
  assert.deepEqual(m.kalshi.C, stays);
  m = nextMisses(m, "kalshi", ["X"], new Set(), now + 2, new Map([["X", "absent"]]));
  assert.equal(gaveUp(m.kalshi.X), false, "absent twice: still rides");
  m = nextMisses(m, "kalshi", ["X"], new Set(), now + 3, new Map([["X", "absent"]]));
  assert.equal(m.kalshi.X[0], ABSENT_GIVE_UP);
  assert.equal(gaveUp(m.kalshi.X), true, "absent three times in a row: given up");
  // An answer in between starts the absent count again.
  let y = nextMisses(null, "kalshi", ["Y"], new Set(), now, new Map([["Y", "absent"]]));
  y = nextMisses(y, "kalshi", ["Y"], new Set(), now, new Map([["Y", "one-sided"]]));
  y = nextMisses(y, "kalshi", ["Y"], new Set(), now, new Map([["Y", "absent"]]));
  const restarted: MissStore["kalshi"][string] = [1, now, "absent"];
  assert.deepEqual(y.kalshi.Y, restarted);
  // A two-sided answer clears it, as before.
  assert.deepEqual(nextMisses(m, "kalshi", ["N"], new Set(["N"]), now).kalshi.N, undefined);
});

test("closed markets no longer take the places: the open ones ride every run", () => {
  // 50 late-entry markets, 31 free places. 25 are closed (they never quote again), 25 are open but one-sided.
  const cands = Array.from({ length: 50 }, (_, i) => mk(`M${String(i).padStart(2, "0")}`, 2 + i * 0.1));
  const closed = new Set(cands.filter((_, i) => i % 2 === 0).map((c) => c.id));
  const existing = Array.from({ length: 69 }, (_, i) => `P${i}`);
  const sim = (withWhy: boolean) => {
    let store: MissStore | null = null;
    const openRides: number[] = [];
    for (let run = 0; run < 6; run++) {
      const withMisses = cands.map((c) => {
        const e = store?.kalshi[c.id];
        return { ...c, ...(e ? { misses: e[0] } : {}), ...(gaveUp(e) ? { gaveUp: true } : {}) };
      });
      const asked = fillFreePlaces(existing, withMisses, now);
      openRides.push(asked.filter((id) => !closed.has(id)).length);
      const why = new Map(asked.map((id) => [id, closed.has(id) ? ("ended" as const) : ("one-sided" as const)]));
      store = nextMisses(store, "kalshi", asked, new Set(), now, withWhy ? why : undefined);
    }
    return openRides;
  };
  // weak7 (count only): the closed half keeps taking about half the places every run.
  const before = sim(false);
  assert.deepEqual(before, [15, 16, 15, 16, 15, 16], "weak7: about half the places go to closed markets every run");
  // weak8: the closed ones asked in run 1 ride no more; from the third run every open market rides every run.
  const after = sim(true);
  assert.deepEqual(after, [15, 22, 25, 25, 25, 25]);
  // The dry note says why, and how many gave up.
  const withWhy = cands.map((c) => ({ ...c, misses: 1, missWhy: closed.has(c.id) ? ("ended" as const) : ("one-sided" as const), ...(closed.has(c.id) ? { gaveUp: true } : {}) }));
  const added = fillFreePlaces(existing, withWhy, now);
  assert.match(placesNote("kalshi", 69, withWhy, added, now), /50 came back without a two-sided quote before \(25 of them added again\) \(last answer: 25 closed or settled, 25 one-sided; 25 given up for good\)$/);
});

async function storyDb() {
  const sql = await migratedDb();
  const story = async (id: string, agoMs: number) => {
    await sql.query(`insert into sent_links (venue, event_id, news_id, first_seen) values ('kalshi', $1, 'n1', $2::timestamptz)`, [`${id}-E`, iso(now - agoMs)]);
    await sql.query(`insert into sent_bet_stance (venue, event_id, outcome_id, news_id, model, claim_version, stance, run_id, scored_at) values ('kalshi', $1, $2, 'n1', $3, 1, 'yes', 'r', $4::timestamptz)`, [`${id}-E`, id, MODEL, iso(now - agoMs)]);
  };
  return { sql, story };
}

test("the step records why from the same answer, and the next run leaves the closed market out", async () => {
  const { sql, story } = await storyDb();
  await sql.query(`insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, url, exclusive, other, match_key) values ('kalshi', 'KXTRACK-1', 'KXTRACK-1-E', 'Q', 'Yes', 'Economics', 0.42, 0.4, 0.45, 100, 0, $1, 'https://x', false, '', '')`, [iso(now + 72 * H)]);
  await story("KXCLOSED-1", 2 * H);
  await story("KXONE-1", 3 * H);
  await story("KXGONE-1", 4 * H);
  await story("KXSOON-1", 5 * H);
  const urls: string[] = [];
  let t = Date.now();
  const deps = {
    get: async (url: string) => {
      if (!url.includes("/markets?limit=100&tickers=")) return { status: 404, body: null };
      urls.push(url);
      // KXGONE-1 is not in the answer; KXCLOSED-1 is closed; KXONE-1 one-sided; KXSOON-1 not yet open.
      return { status: 200, body: { markets: [{ ticker: "KXTRACK-1", status: "active", yes_bid_dollars: "0.40", yes_ask_dollars: "0.45" }, { ticker: "KXCLOSED-1", status: "closed", yes_bid_dollars: "0.99", yes_ask_dollars: "1.00" }, { ticker: "KXONE-1", status: "active", yes_bid_dollars: "0.30" }, { ticker: "KXSOON-1", status: "initialized" }] } };
    },
    related: async () => ({ rows: [], note: "" }),
    now: () => (t += 1),
    stanceTicks: true,
  };
  await collectStrategy(sql, Date.now() + 60000, deps);
  const [row] = (await sql.query(`select value from kv where key = $1`, [MISSES_KEY])) as Array<{ value: unknown }>;
  const kept = (typeof row.value === "string" ? JSON.parse(row.value) : row.value) as MissStore;
  assert.deepEqual(Object.fromEntries(Object.entries(kept.kalshi).map(([id, e]) => [id, [e[0], e[2]]])), { "KXCLOSED-1": [1, "ended"], "KXONE-1": [1, "one-sided"], "KXGONE-1": [1, "absent"], "KXSOON-1": [1, "not open"] });
  const read = await readStanceMarkets(sql, now);
  assert.deepEqual(read.kalshi.filter((c) => c.gaveUp).map((c) => c.id), ["KXCLOSED-1"]);
  // The next run's request (the run's turn record moved back, as ten minutes later): one request, without the closed one.
  await sql.query(`update kv set at = now() - interval '1 hour' where key = 'strategy-run'`);
  await collectStrategy(sql, Date.now() + 120000, deps);
  assert.equal(urls.length, 2, "one quote request a run, as before");
  assert.ok(urls[0].includes("KXCLOSED-1") && !urls[1].includes("KXCLOSED-1"));
  assert.ok(["KXONE-1", "KXGONE-1", "KXSOON-1"].every((id) => urls[1].includes(id)));
});

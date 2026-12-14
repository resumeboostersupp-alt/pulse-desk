// bets4: the wider hot pick, the settling line's reads and the board's mood map, against an in-memory Postgres
// (PGLite) with every migration applied and a fake exchange.
//   node --experimental-strip-types --test src/lib/bets4.server.test.ts
import test from "node:test";
import assert from "node:assert/strict";

async function db() {
  const { aliasImports, migratedDb } = await import("./test-pglite.ts");
  aliasImports();
  const sql = await migratedDb();
  const server = await import("./bets.server.ts");
  const guard = await import("./bets-guard.ts");
  guard.forgetTurns();
  guard.forgetRefusals();
  server.forgetLiveQuotes();
  return { sql, server };
}

const at = (min: number) => Date.UTC(2026, 11, 14, 5, min, 0);

test("C: the hot pick takes the 150 most traded, then a traded bet closing within a day, and says which in the note", async () => {
  const { sql, server } = await db();
  const id = (i: number) => `K-${String(i).padStart(3, "0")}`;
  // 151 busy bets closing in two days; one quiet bet closing in three hours.
  await sql.query(
    `insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, closes_at, url, exclusive, seen_at)
     select 'kalshi', 'K-' || lpad(g::text, 3, '0'), 'E', 'Event', 'Yes', 'Sports', 0.5, 0.49, 0.51, 10000 - g, now() + interval '48 hours', '', false, now() - interval '1 hour'
     from generate_series(1, 151) g`,
  );
  await sql.query(
    `insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, closes_at, url, exclusive, seen_at)
     values ('kalshi', 'K-SOON', 'S', 'Soon', 'Yes', 'Sports', 0.5, 0.49, 0.51, 3, now() + interval '3 hours', '', false, now() - interval '1 hour')`,
  );
  const asked: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL) => {
    const url = decodeURIComponent(String(input));
    asked.push(url);
    if (url.includes("kalshi.com")) {
      const tickers = (/tickers=([^&]*)/.exec(url)?.[1] ?? "").split(",").filter(Boolean);
      return Response.json({ markets: tickers.map((ticker) => ({ ticker, status: "active", yes_bid_dollars: "0.6", yes_ask_dollars: "0.62", last_price_dollars: "0.61" })) });
    }
    throw new Error(`no network in this test (${url})`);
  }) as typeof fetch;
  try {
    const run = await server.runBetsHotJob(sql, at(3));
    assert.equal(run.ran, true, run.note);
    assert.equal(run.written, 151);
    assert.match(run.note, /Kalshi 151 of 151/);
    assert.match(run.note, /closing within a day 1 of 1/);
    const all = asked.filter((u) => u.includes("kalshi.com")).join(" ");
    assert.ok(all.includes("K-SOON"), "the bet closing within a day is asked");
    assert.ok(all.includes(id(150)), "the 150th most traded is asked");
    assert.ok(!all.includes(id(151)), "the 151st most traded is not");
    assert.equal(asked.filter((u) => u.includes("kalshi.com")).length, 2, "two requests of at most 100");
  } finally {
    globalThis.fetch = real;
  }
  const [stamp] = await sql<{ value: { closing?: { written: number; asked: number } } }>`select value from kv where key = 'bets-hot-job'`;
  assert.deepEqual(stamp.value.closing, { written: 1, asked: 1 });
});

test("D: the resolved view carries the settling picture from the grading pass's records", async () => {
  const { sql } = await db();
  // Waiting: asked, pending, closed a day ago; and one closed an hour ago (inside the two-hour grace: not counted).
  await sql.query(`insert into bet_grade_checks (venue, id, asked_at, verdict, closes_at) values
    ('kalshi', 'W1', now(), 'pending', now() - interval '1 day'),
    ('kalshi', 'W2', now(), 'open', now() - interval '1 hour'),
    ('kalshi', 'R1', now(), 'yes', now() - interval '10 hours'),
    ('kalshi', 'R2', now(), 'no', now() - interval '6 hours'),
    ('kalshi', 'V1', now(), 'void', now() - interval '20 days'),
    ('polymarket', 'P1', now(), 'pending', now() - interval '3 days')`);
  await sql.query(`insert into bet_results (venue, id, yes, checked_at) values
    ('kalshi', 'R1', true, now() - interval '8 hours'),
    ('kalshi', 'R2', false, now() - interval '2 hours'),
    ('kalshi', 'V1', null, now() - interval '1 hour')`);
  const { resolvedRecent } = await import("./bets-board.server.ts");
  const v = await resolvedRecent(sql as never, "kalshi", Date.now());
  assert.ok(v.settle);
  assert.equal(v.settle.waiting, 1);
  assert.equal(v.settle.found, 3);
  assert.equal(v.settle.voided, 1);
  assert.equal(v.settle.medianHours, 2);
  assert.equal(v.settle.p90Hours, 4);
});

test("B: the board's mood map reads each event's first mood once, and a missing table gives none", async () => {
  const { sql } = await db();
  const mood = (word: string, n: number, label: string) => JSON.stringify({ v: 1, source: "rules-v1", moods: [{ v: 1, outcomeId: null, label, word, n }] });
  await sql.query(`insert into bet_mood (venue, event_id, at, mood) values ('kalshi', 'E1', now(), $1::jsonb), ('polymarket', 'E2', now() - interval '2 days', $2::jsonb)`, [mood("leans yes", 7, "Yes"), mood("leans no", 3, "Chiefs")]);
  const { moodMap } = await import("./bets-board.server.ts");
  const m = await moodMap(sql as never, Date.now());
  assert.deepEqual(m.get("kalshi|E1"), { word: "leans yes", n: 7, label: "Yes" });
  assert.equal(m.has("polymarket|E2"), false, "older than a day: not shown");
  const broken = { query: async () => { throw new Error("no such table"); } };
  assert.equal((await moodMap(broken as never, Date.now())).size, 0);
});

test("B2: the question list's rows get their event's mood, for a field (e:) and a single bet (b:)", async () => {
  const { sql } = await db();
  const mood = (word: string, n: number, label: string) => JSON.stringify({ v: 1, source: "rules-v1", moods: [{ v: 1, outcomeId: null, label, word, n }] });
  await sql.query(`insert into bet_mood (venue, event_id, at, mood) values ('kalshi', 'FIELD', now(), $1::jsonb), ('polymarket', 'EV9', now(), $2::jsonb)`, [mood("leans yes", 5, "Smith"), mood("split", 4, "Yes")]);
  await sql.query(`insert into bets (venue, id, event_id, event, outcome, category, price, volume_day, closes_at, url, exclusive, seen_at) values ('polymarket', '777', 'EV9', 'Q', 'Yes', 'Politics', 0.4, 10, now() + interval '2 days', '', false, now())`);
  const { attachQuestionMoods } = await import("./bets-board.server.ts");
  const rows: Array<{ venue: string; key: string; mood?: { word: string; n: number; label: string } | null }> = [{ venue: "kalshi", key: "e:FIELD" }, { venue: "polymarket", key: "b:777" }, { venue: "kalshi", key: "b:NONE" }];
  await attachQuestionMoods(sql as never, rows, Date.now() + 10 * 60_000);
  assert.deepEqual(rows.map((r) => r.mood), [{ word: "leans yes", n: 5, label: "Smith" }, { word: "split", n: 4, label: "Yes" }, null]);
});

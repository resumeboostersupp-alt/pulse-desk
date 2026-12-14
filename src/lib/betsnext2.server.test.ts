// betsnext2 stage E: the hot job (runBetsHotJob, /api/jobs?mode=bets-hot, the first step of bets-grade.yml) and the
// board's display of its reads. Against an in-memory Postgres (PGLite) with every migration applied and a fake exchange.
//   node --experimental-strip-types --test src/lib/betsnext2.server.test.ts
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
  const bet = (venue: string, id: string, volumeDay: number, opts: { closesHours?: number; seenHoursAgo?: number; price?: number } = {}) =>
    sql.query(
      `insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, closes_at, url, exclusive, seen_at)
       values ($1, $2, $2, 'Event ' || $2, 'Yes', 'Sports', $3::float8, $3::float8 - 0.01, $3::float8 + 0.01, $4::float8, now() + make_interval(hours => $5::int), '', false, now() - make_interval(hours => $6::int))`,
      [venue, id, opts.price ?? 0.5, volumeDay, opts.closesHours ?? 24, opts.seenHoursAgo ?? 3],
    );
  return { sql, server, bet };
}

function fakeExchange(asked: string[], kalshi: Record<string, Record<string, unknown>>, poly: Record<string, Record<string, unknown>> = {}) {
  return (async (input: string | URL) => {
    const url = decodeURIComponent(String(input));
    asked.push(url);
    if (url.includes("kalshi.com")) return Response.json({ markets: Object.entries(kalshi).filter(([t]) => url.includes(t)).map(([ticker, m]) => ({ ticker, ...m })) });
    if (url.includes("polymarket.com")) return Response.json(Object.entries(poly).filter(([id]) => url.includes(`id=${id}`)).map(([id, m]) => ({ id, ...m })));
    throw new Error(`no network in this test (${url})`);
  }) as typeof fetch;
}

const at = (min: number) => Date.UTC(2026, 11, 14, 5, min, 0);

test("bets-hot: nothing outside the window; inside it asks for the most traded open bets once per exchange and writes the priced answers as hot snaps", async () => {
  const { sql, server, bet } = await db();
  await bet("kalshi", "K-TOP", 9000);
  await bet("kalshi", "K-HALT", 8000);
  await bet("kalshi", "K-QUIET", 0);
  await bet("kalshi", "K-CLOSED", 7000, { closesHours: -2 });
  await bet("polymarket", "501", 50000);
  const asked: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = fakeExchange(
    asked,
    { "K-TOP": { status: "active", yes_bid_dollars: "0.61", yes_ask_dollars: "0.63", last_price_dollars: "0.62" }, "K-HALT": { status: "paused", yes_bid_dollars: "0.4", yes_ask_dollars: "0.5" } },
    { "501": { closed: false, active: true, bestBid: 0.3, bestAsk: 0.32, lastTradePrice: 0.31 } },
  );
  try {
    const off = await server.runBetsHotJob(sql, at(15));
    assert.equal(off.ran, false);
    assert.equal(asked.length, 0);
    const on = await server.runBetsHotJob(sql, at(2));
    assert.equal(on.ran, true, on.note);
    assert.equal(on.written, 2);
    assert.equal(on.shut, 1);
    assert.match(on.note, /Kalshi 1 of 2, Polymarket 1 of 1; 1 answered as not trading/);
    // One request per exchange; the quiet and the past-close bets were never asked about.
    assert.equal(asked.filter((u) => u.includes("kalshi.com")).length, 1);
    assert.equal(asked.filter((u) => u.includes("polymarket.com")).length, 1);
    assert.ok(!asked.some((u) => u.includes("K-QUIET") || u.includes("K-CLOSED")));
  } finally {
    globalThis.fetch = real;
  }
  const snaps = await sql<{ venue: string; id: string; src: string; price: number }>`select venue, id, src, price from bet_snaps order by venue, id`;
  assert.deepEqual(snaps.map((s) => [s.venue, s.id, s.src, Math.round(Number(s.price) * 100)]), [["kalshi", "K-TOP", "hot", 62], ["polymarket", "501", "hot", 31]]);
  // The stored list is not touched (registered recorders read it).
  const [top] = await sql<{ price: number }>`select price from bets where id = 'K-TOP'`;
  assert.equal(Number(top.price), 0.5);
  const [stamp] = await sql<{ value: { written?: number; shut?: string[] } }>`select value from kv where key = 'bets-hot-job'`;
  assert.equal(stamp.value.written, 2);
  assert.deepEqual(stamp.value.shut, ["kalshi|K-HALT"]);
  // The list's own snaps keep src 'list' (the column default), so the two can be told apart.
  await sql.query(`insert into bet_snaps (venue, id, at, price) values ('kalshi', 'K-TOP', now() - interval '1 hour', 0.5)`);
  const [list] = await sql<{ src: string }>`select src from bet_snaps where at < now() - interval '30 minutes'`;
  assert.equal(list.src, "list");
});

test("bets-hot: the board shows the newer hot read of a most-traded bet, with its read time; the stored list is unchanged", async () => {
  const { sql, server, bet } = await db();
  await bet("kalshi", "K-OLD", 9000, { seenHoursAgo: 3, price: 0.4 });
  const real = globalThis.fetch;
  globalThis.fetch = fakeExchange([], { "K-OLD": { status: "active", yes_bid_dollars: "0.70", yes_ask_dollars: "0.72" } });
  try {
    await server.runBetsHotJob(sql, at(3));
  } finally {
    globalThis.fetch = real;
  }
  const { marketBoard, displayBoard } = await import("./bets-board.server.ts");
  const shown = await displayBoard(sql);
  const row = shown.rows.find((r) => r.id === "K-OLD")!;
  assert.equal(Math.round((row.price ?? 0) * 100), 71);
  assert.ok(Date.now() - Date.parse(row.seenAt!) < 5 * 60_000);
  const board = await marketBoard(sql, { venue: "kalshi" });
  const onBoard = [...board.rows, ...board.lead.volume].find((r) => r.id === "K-OLD")!;
  assert.equal(Math.round((onBoard.bid ?? 0) * 100), 70);
  const [stored] = await sql<{ price: number }>`select price from bets where id = 'K-OLD'`;
  assert.equal(Number(stored.price), 0.4);
});

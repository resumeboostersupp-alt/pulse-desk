// audit15 (grading and the exchange's request budget): the collector's outside-record reads of a Kalshi question ask
// Kalshi once (the live quotes), not three times; a person opening the question still gets the month of candles and
// the book. In-memory Postgres (PGLite); no network: fetch is a fake installed before anything runs, and any request
// to a host other than Kalshi fails the test.
//   node --experimental-strip-types --test src/lib/audit15/grading.test.ts
import test from "node:test";
import assert from "node:assert/strict";

const asked: string[] = [];
globalThis.fetch = (async (input: string | URL) => {
  const url = String(input);
  if (!url.startsWith("https://api.elections.kalshi.com/")) throw new Error(`no real network in this test: ${url.slice(0, 80)}`);
  asked.push(new URL(url).pathname.replace("/trade-api/v2", ""));
  const body = url.includes("/markets?") ? { markets: [{ ticker: "KXCPI-26DEC-T3", yes_bid_dollars: "0.40", yes_ask_dollars: "0.42", last_price_dollars: "0.41", status: "active", close_time: new Date(Date.now() + 5 * 86400_000).toISOString(), rules_primary: "If CPI is above 3%." }] } : url.includes("/candlesticks") ? { candlesticks: [] } : { orderbook_fp: { yes_dollars: [], no_dollars: [] } };
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
}) as typeof fetch;

test("the collector's read of a Kalshi question asks for its quotes only; a page open also reads its candles and book", async () => {
  const { aliasImports, migratedDb } = await import("../test-pglite.ts");
  aliasImports();
  const sql = await migratedDb();
  const closes = new Date(Date.now() + 5 * 86400_000).toISOString();
  await sql.query(`insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, closes_at, seen_at) values ('kalshi', 'KXCPI-26DEC-T3', 'KXCPI-26DEC', 'CPI in December', 'Above 3%', 'Economics', 0.41, 0.4, 0.42, 100, $1, now())`, [closes]);
  const { betDetail } = await import("../bet-detail.server.ts");
  const { forgetTurns } = await import("../bets-guard.ts");
  forgetTurns();
  // The collector passes its own deadline (outside-ledger markOutside).
  const collected = await betDetail(sql, "kalshi", "b:KXCPI-26DEC-T3", Date.now() + 8000);
  assert.ok(collected?.live, `the live quotes were read: ${collected?.note}`);
  assert.equal(collected?.outcomes[0].bid, 0.4);
  assert.match(collected?.rules ?? "", /CPI is above 3%/, "the rules the outside record reads are still read");
  assert.deepEqual(asked, ["/markets"], "one request: the quotes");
  asked.length = 0;
  forgetTurns();
  // A person opening the question (no deadline) still gets the extras.
  await betDetail(sql, "kalshi", "b:KXCPI-26DEC-T3");
  assert.deepEqual([...asked].sort(), ["/markets", "/markets/KXCPI-26DEC-T3/orderbook", "/series/KXCPI/markets/KXCPI-26DEC-T3/candlesticks"]);
});

test("the backlog route reads health's own 'on us' figure beside its rows and says whether the two agree", async () => {
  const { aliasImports, migratedDb } = await import("../test-pglite.ts");
  aliasImports();
  const sql = await migratedDb();
  const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
  const mark = (id: string, closes: string, daysBack = 1) => sql.query(`insert into bet_marks (venue, id, day, price, bid, ask, closes_at) values ('kalshi', $1, current_date - $3::int, 0.5, 0.49, 0.51, $2)`, [id, closes, daysBack]);
  await mark("K-NEVER", hoursAgo(30)); // never asked: on us
  await mark("K-MOVED", hoursAgo(48), 3); // an earlier mark's close passed ...
  await mark("K-MOVED", new Date(Date.now() + 5 * 86400_000).toISOString()); // ... the latest is ahead: not on us by health's rule
  await mark("K-ALSO", hoursAgo(10));
  const { readBacklog, withHealth } = await import("../audit13/grading-backlog.server.ts");
  const b = await readBacklog(sql, { venue: "kalshi" });
  assert.equal(b.counts[0].onUs, 3);
  assert.deepEqual(b.counts[0].health, { waitingOnUs: 2, expected: 2, agrees: true });
  // A rule the two stop sharing shows as agrees: false, with both figures.
  const off = withHealth({ ...b, counts: b.counts.map((c) => ({ ...c, health: undefined })) }, [{ venue: "kalshi", on_us: 3 }, { venue: "polymarket", on_us: 4 }]);
  assert.deepEqual(off.counts.find((c) => c.venue === "kalshi")?.health, { waitingOnUs: 3, expected: 2, agrees: false });
  assert.deepEqual(off.counts.find((c) => c.venue === "polymarket")?.health, { waitingOnUs: 4, expected: 0, agrees: false }, "an exchange only health counts gets a row");
});

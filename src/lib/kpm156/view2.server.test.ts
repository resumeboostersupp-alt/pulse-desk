// kpm156 against an in-memory Postgres with every migration: version 2 is made beside version 1 and leaves it as it was,
// the page shows it only while its switch is on, the day's rows are written once, and the free places of the matched
// re-read are filled without another request.
import test from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import type { Sql } from "../db.ts";
import { buildBest } from "../best-bets.server.ts";

aliasImports();
const v2 = await import("./view2.server.ts");
const reading = await import("./reading.server.ts");
const { funnelNow } = await import("./funnel.server.ts");
const { CHANCE_SWITCH_KEY } = await import("./reading.ts");

const NOW = Date.now();
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const later = (days: number) => new Date(NOW + days * 86400_000).toISOString();
const kv = (sql: Sql, key: string, value: unknown) => sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [key, JSON.stringify(value)]);
async function bet(sql: Sql, venue: string, id: string, o: Record<string, unknown> = {}) {
  await sql.query(
    `insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, url, match_key, fee_rate, settles, bid_size, ask_size, change_day, exclusive, seen_at)
     values ($1, $2, $3, $4, $5, 'Crypto', $6, $7, $8, 5000, 5000, $9, '', $10, 0, 'CF Benchmarks', 300, 300, null, true, $11)`,
    [venue, id, o.eventId ?? `E-${id}`, o.event ?? "Bitcoin above on Friday", o.outcome ?? "48,000", o.price ?? 0.3, o.bid ?? 0.29, o.ask ?? 0.31, later(5), o.key ?? "", o.seenAt ?? ago(100)],
  );
}
const outside = (sql: Sql, venue: string, eventId: string, rows: object[]) =>
  sql.query(`insert into bet_outside (venue, event_id, read) values ($1, $2, $3::jsonb)`, [venue, eventId, JSON.stringify({ v: 1, at: ago(1), family: "crypto", familyLabel: "Crypto", where: [], state: "same", consensus: null, whyNone: null, checked: { crowdMarkets: 0, crowdSources: [], crowdAt: null }, line: "", rows })]);
const row = (source: string, kind: string, id: string, chance: number, asOf: string, o: object = {}) => ({ source, sourceName: source, kind, relation: "same", why: "", question: "", url: `u/${source}`, asOf, pairs: [{ outcomeId: id, label: "", theirs: "Yes", chance }], chance: null, note: "", traders: null, ...o });

async function seeded(): Promise<Sql> {
  const sql = await migratedDb();
  // Read 100 minutes ago at 30¢ and 6 minutes ago at 36¢; the day's first chance 60%, the newest 37%.
  await bet(sql, "kalshi", "BTC-48", { eventId: "BTC" });
  await sql.query(`insert into bet_snaps (venue, id, at, price, bid, ask, src) values ('kalshi', 'BTC-48', $1::timestamptz, 0.36, 0.35, 0.37, 'hot')`, [ago(6)]);
  await outside(sql, "kalshi", "BTC", [row("crypto", "reference", "BTC-48", 0.6, ago(18 * 60))]);
  const ref = { venue: "kalshi", id: "BTC-48", eventId: "BTC", event: "Bitcoin above on Friday", outcome: "48,000", url: "", closesAt: later(5), family: "crypto", p: 0.37, low: 0.36, high: 0.38, arms: [], inputs: [], asOf: ago(10), at: ago(9), bid: 0.35, ask: 0.37, quoteAt: ago(6), flag: null };
  await kv(sql, "bet-models-live", { at: ago(9), refs: [ref], flags: [], watch: [], counts: [], records: [], crowds: [], cross: [], note: "" });
  // One question, two listings, one PredictIt contract: a two-sided quote. A third rests on a last trade.
  await bet(sql, "polymarket", "P-1", { eventId: "PE1", event: "Who wins the race?", outcome: "Ann", seenAt: ago(8) });
  await bet(sql, "kalshi", "K-1", { eventId: "KE1", event: "Race winner", outcome: "Ann", seenAt: ago(9) });
  await bet(sql, "polymarket", "P-2", { eventId: "PE2", event: "Who wins the other race?", outcome: "Bob", seenAt: ago(8) });
  await outside(sql, "polymarket", "PE1", [row("predictit", "crowd", "P-1", 0.52, ago(20), { url: "u/race" })]);
  await outside(sql, "kalshi", "KE1", [row("predictit", "crowd", "K-1", 0.52, ago(20), { url: "u/race" })]);
  await outside(sql, "polymarket", "PE2", [row("predictit", "crowd", "P-2", 0.6, ago(20), { url: "u/other" })]);
  await kv(sql, "predictit-fields", { "u/race": { at: ago(20), choices: [{ name: "Ann", chance: 0.52, how: "mid" }] }, "u/other": { at: ago(20), choices: [{ name: "Bob", chance: 0.6, how: "last" }] } });
  return sql;
}

test("version 2 reads the newest chance and price, counts no last trade, and shows one outside contract once; version 1 does not move", async () => {
  const sql = await seeded();
  const strip = (p: Awaited<ReturnType<typeof buildBest>>) => JSON.stringify(p);
  const one = await buildBest(sql, [], NOW);
  assert.ok(one.rows.some((r) => r.leg.id === "BTC-48"), "version 1 lists the old gap");
  await kv(sql, "top-picks-view", { v: 1, best: one });
  const run = await v2.makeView2(sql, NOW);
  assert.equal(strip(await buildBest(sql, [], NOW)), strip(one));
  assert.equal("view" in one, false);
  const kept = (await sql.query(`select value from kv where key = 'best-bets-2'`)) as Array<{ value: { part: typeof one } }>;
  const two = kept[0].value.part;
  assert.equal(two.rows.some((r) => r.leg.id === "BTC-48"), false, "37% beside 37¢ is no gap");
  const race = two.rows.filter((r) => ["P-1", "K-1"].includes(r.leg.id));
  assert.deepEqual([race.length, race[0].twins?.length, race[0].tested.badge, race[0].tested.testId], [1, 1, "Untested", "2026-12-30-kpm156-outside-view-v2-forward"]);
  assert.equal(two.rows.some((r) => r.leg.id === "P-2"), false);
  assert.deepEqual(two.notCounted?.map((x) => x.name), ["Who wins the other race?: Bob"]);
  assert.deepEqual([run.counts.outcomes, run.counts.together, run.counts.notCounted, run.counts.predictIt, run.counts.programs], [4, 3, 1, { mid: 2, last: 1, unknown: 0 }, { same: 3, different: 0 }]);
  assert.deepEqual([run.differs?.version1, run.differs?.only1, run.differs?.only2], [4, 3, 0]);

  assert.equal(await v2.shownView2(sql, NOW), null, "off until its switch is on");
  await reading.setSwitch(sql, v2.VIEW2_SWITCH_KEY, true);
  assert.equal((await v2.shownView2(sql, NOW))?.view, 2);
  assert.equal(await v2.shownView2(sql, NOW + 61 * 60_000), null, "an old picture is not shown");
  const status = (await v2.view2Status(sql)) as { on: boolean; version1: unknown[]; version2: unknown[] };
  assert.deepEqual([status.on, status.version1.length, status.version2.length], [true, 4, 1]);
  // card3: the cost of one pair and the dollars that fill a whole set never stand in one field.
  const row1 = two.rows[0], set = { ...row1, setLegs: ["a", "b"], cost: 55071.802, payoff: { ...row1.payoff, pct: 0.004 }, reason: { ...row1.reason, type: "lock-in" as const }, tiedUntil: new Date(NOW + 600 * 86400_000).toISOString() };
  const [single, whole] = [v2.statusLine(row1, NOW), v2.statusLine(set, NOW)] as Array<Record<string, unknown>>;
  assert.deepEqual([typeof single.cost, "fillWholeSetDollars" in single, "wait" in single], ["number", false, false]);
  assert.deepEqual(["cost" in whole, whole.fillWholeSetDollars, whole.costToGetOneDollar], [false, 55071.8, 0.996]);
  assert.match(String(whole.wait), /^\$100 becomes about \$100\.40 after fees, paid in 20\d\d: about 24 cents a year\./);
});

test("the record: one row an outcome with a fresh chance, version 1's chance beside it, never written twice", async () => {
  const sql = await seeded();
  const mark = { venue: "kalshi", eventId: "E", day: "2027-01-05", outcomeId: "a", label: "", closesAt: "2027-02-01T00:00:00Z", one: null, two: 0.4, bid: 0.3, ask: 0.32, quoteAt: ago(5), feeRate: null, leanOne: null, leanTwo: null, sources: [] };
  assert.equal(await v2.writeMarks(sql, [mark]), 1);
  assert.equal(await v2.writeMarks(sql, [{ ...mark, two: 0.9 }]), 0);
  assert.equal(await v2.writeMarks(sql, [{ ...mark, day: "2027-01-06", leanTwo: "yes" }]), 1);
  assert.equal(await v2.writeMarks(sql, [{ ...mark, day: "2027-01-07", leanTwo: "yes" }]), 0);
  assert.equal(await v2.judgeView2(sql, Date.parse("2027-06-29T23:00:00Z")), null);
  assert.match((await v2.judgeView2(sql, Date.parse("2027-06-30T01:00:00Z"))) ?? "", /^A too few to tell, B too few to tell$/);
  assert.equal(await v2.judgeView2(sql, Date.parse("2027-07-02T01:00:00Z")), null, "judged once");
});

test("the funnel route counts every board from stored rows, and an empty board carries its line", async () => {
  const sql = await seeded();
  const f = await funnelNow(sql, NOW);
  assert.deepEqual(f.boards.map((b) => [b.board, b.stored]), [["kalshi", 2], ["polymarket", 2], ["both", 0]]);
  assert.ok(f.boards.every((b) => b.buys > 0 || /^No BUY right now\./.test(b.line ?? "")));
  assert.deepEqual([f.games, f.sources], [{}, []]);
  assert.deepEqual([f.readers.kalshiListingsWithAChance, (f.readers.pairs as { on: boolean }).on], [2, false]);
});

test("the places left in the matched re-read are filled only with both switches on", async () => {
  const sql = await seeded();
  await sql.query(`update bets set seen_at = $1::timestamptz where id = 'K-1'`, [ago(70)]);
  const free = () => reading.fillFor(sql, new Set(), 50, NOW);
  assert.deepEqual(await free(), []);
  await reading.setSwitch(sql, CHANCE_SWITCH_KEY, true);
  assert.deepEqual(await free(), [], "the reading plan keeps the answers, so its switch must be on too");
  await (await import("../reading-plan.server.ts")).setPlanSwitch(sql, true);
  assert.deepEqual(await free(), ["K-1"], "BTC-48 was read 6 minutes ago");
  assert.deepEqual(await reading.fillFor(sql, new Set(["K-1"]), 50, NOW), []);
});

test("games on their way to a line, and when each source was last heard", async () => {
  const sql = await migratedDb();
  // The ticker carries the New York day of the start (26 hours on), whatever hour the test runs at.
  const day = new Date(`${new Date(NOW + 26 * 3600_000).toLocaleDateString("en-CA", { timeZone: "America/New_York" })}T12:00:00Z`), mon = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"][day.getUTCMonth()];
  const ev = `KXNHLGAME-${String(day.getUTCFullYear()).slice(2)}${mon}${String(day.getUTCDate()).padStart(2, "0")}BOSNYR`;
  await bet(sql, "kalshi", `${ev}-BOS`, { eventId: ev, event: "Boston vs New York R Winner?", outcome: "Boston", seenAt: ago(10) });
  await sql.query(`update bets set category = 'Sports'`);
  await sql.query(`insert into outside_marks (venue, id, source, day, event_id, event, outcome, url, chance, bid, ask, closes_at, rev, method, source_as_of, starts_at) values ('kalshi', $1, 'bovada-moneyline', current_date, $2, '', 'Boston', '', 0.5, 0.29, 0.31, $3, 2, '', '', $4)`, [`${ev}-BOS`, ev, later(5), new Date(NOW + 26 * 3600_000).toISOString()]);
  const f = await funnelNow(sql, NOW);
  assert.deepEqual(f.games.kalshi, { questions: 1, within14Days: 1, askedToday: 0, withLine: 1, beforeStart: 1, freshPrice: 1 });
  assert.deepEqual([f.sources[0].source, f.sources[0].countedToday], ["bovada-moneyline", 1]);
});

test("a question on both exchanges that the board's cut left out is on the visitors' board, not on the recorders'", async () => {
  const sql = await migratedDb();
  await bet(sql, "kalshi", "K-9", { key: "q | a", seenAt: ago(5) });
  await bet(sql, "polymarket", "P-9", { key: "q | a", seenAt: ago(5) });
  const board = await import("../bets-board.server.ts");
  const cut = { ...(await board.displayBoard(sql, NOW)) };
  assert.equal(cut.rows.length, 2);
  const real = await board.storedBoard(sql, NOW);
  real.rows.length = 0;
  real.matched.clear();
  const v = await board.visitorBoard(sql, NOW + 1);
  assert.deepEqual([v.rows.length, v.matched.size, real.rows.length], [2, 1, 0]);
});

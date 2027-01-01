// "Best bets right now" against an in-memory Postgres (PGLite) with every migration applied: the list is built from
// stored rows only, the rule text of matched bets is kept by the bets run, and the picks picture carries the list.
// Nothing here asks an exchange or an outside source anything.
//   node --experimental-strip-types --test src/lib/best-bets.server.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "./test-pglite.ts";
import type { Sql } from "./db.ts";
import { bestRecords, buildBest, drawerEvent, gradeBestPicks, withRecords, writeBestPicks } from "./best-bets.server.ts";
import { BEST_KIND, BEST_TESTS } from "./best-bets-record.ts";
import { putWholeRules } from "./test-whole-rules.ts";
import { RULE_EXCERPT, fromKalshi, ruleExcerpt } from "./bets.ts";
import { buildView, readTopPicks, runTopPicks, VIEW_KEY } from "./top-picks.server.ts";
import { holdClockBefore } from "./test-clock.ts";

// These tests read open records before their judge date.
holdClockBefore("2027-04-15");

aliasImports();
const { writeBetRules } = await import("./bets.server.ts");

const NOW = Date.now();
const DAY = 86400_000;
const closes = new Date(NOW + 30 * DAY).toISOString();

async function putBet(sql: Sql, venue: string, id: string, o: Record<string, unknown> = {}) {
  await sql.query(
    `insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, url, match_key, fee_rate, settles, bid_size, ask_size, change_day, exclusive, seen_at)
     values ($1, $2, $3, $4, $5, 'Culture', $6, $7, $8, 5000, 0, $9, $10, $11, $12, $13, 300, 120, $14, true, coalesce($16::timestamptz, now() - ($15 || ' minutes')::interval))`,
    [venue, id, o.eventId ?? `EV-${venue}`, o.event ?? "TIME's Person of the Year for 2027", o.outcome ?? "Sam Altman", o.price ?? 0.5, o.bid ?? 0.49, o.ask ?? 0.51, o.closes ?? closes, `https://${venue}.example/${id}`, o.key ?? "", o.fee ?? null, o.settles ?? "", o.change ?? 0, String(o.ageMin ?? 2), o.seenAt ?? null],
  );
}

const bet = putBet;

/** `at` moves the stored quotes to a chosen moment (read two minutes before it, closing 30 days after), for runs at a fixed clock. */
async function seeded(at?: number): Promise<Sql> {
  const sql = await migratedDb();
  const real = putBet;
  const bet = (db: Sql, venue: string, id: string, o: Record<string, unknown> = {}) => real(db, venue, id, at == null ? o : { seenAt: new Date(at - 120_000).toISOString(), closes: new Date(at + 30 * DAY).toISOString(), ...o });
  // A true lock-in: Yes on Kalshi 40c + No on Polymarket 50c, both naming TIME.
  await bet(sql, "kalshi", "K-ALT", { key: "time | altman", outcome: "Sam Altman", bid: 0.38, ask: 0.4, price: 0.39, settles: "TIME" });
  await bet(sql, "polymarket", "P-ALT", { key: "time | altman", outcome: "Sam Altman", bid: 0.5, ask: 0.52, price: 0.51, settles: "TIME", fee: 0 });
  await putWholeRules(sql, "Sam Altman", "K-ALT", "P-ALT");
  // The screenshot's kind of row: a paper gap, neither rule naming a source.
  await bet(sql, "kalshi", "K-HUA", { key: "time | huang", outcome: "Jensen Huang", bid: 0.05, ask: 0.061, price: 0.055 });
  await bet(sql, "polymarket", "P-HUA", { key: "time | huang", outcome: "Jensen Huang", bid: 0.093, ask: 0.14, price: 0.1, fee: 0 });
  // A dead book joined by wording (dataaudit M3).
  await bet(sql, "kalshi", "K-VIC", { key: "victoria | labor", event: "Victoria parliamentary election: 3rd place?", outcome: "Labor", eventId: "VIC", bid: 0, ask: 0.15, price: 0.02, settles: "VEC" });
  await bet(sql, "polymarket", "P-VIC", { key: "victoria | labor", event: "Victoria parliamentary election: 3rd place?", outcome: "Labor", eventId: "PVIC", bid: 0.96, ask: 0.97, price: 0.964, settles: "VEC", fee: 0 });
  return sql;
}

test("the list is built from stored rows: one true lock-in named in full, the other pairs set aside with their reasons", async () => {
  const sql = await seeded();
  const part = await buildBest(sql, [], NOW);
  assert.equal(part.note, null);
  assert.equal(part.header.pairs, 3);
  assert.equal(part.header.lockIns, 1);
  assert.equal(part.header.setAside, 2);
  const lock = part.rows[0];
  assert.equal(lock.reason.type, "lock-in");
  assert.equal(lock.name, "TIME's Person of the Year for 2027: Sam Altman");
  assert.equal(lock.leg.venue, "kalshi");
  assert.equal(lock.leg.size, 120);
  assert.equal(lock.second?.size, 300);
  assert.deepEqual(part.setAside.map((s) => [s.name, s.why]).sort(), [
    ["TIME's Person of the Year for 2027: Jensen Huang", "rules not comparable"],
    ["Victoria parliamentary election: 3rd place?: Labor", "dead book or too wide"],
  ]);
  assert.ok(part.rows.every((r) => !/Jensen Huang|Victoria/.test(r.name)), "a set-aside pair never appears in the list");
});

test("the bets run keeps the start of the rule of bets listed on both exchanges, and the list shows it", async () => {
  const sql = await seeded();
  const long = `This market will resolve to the person TIME names. ${"More words follow here. ".repeat(40)}`;
  assert.ok(ruleExcerpt(long).length <= RULE_EXCERPT + 1);
  assert.match(ruleExcerpt(long), /…$/);
  assert.equal(ruleExcerpt("  Short\n rule.  "), "Short rule.");
  assert.equal(ruleExcerpt(null), "");
  const kept = await writeBetRules(sql, [
    { venue: "kalshi", id: "K-ALT", matchKey: "time | altman", rules: "If TIME names Sam Altman Person of the Year for 2027, then the market resolves to Yes." },
    { venue: "polymarket", id: "P-ALT", matchKey: "time | altman", rules: ruleExcerpt(long) },
    { venue: "kalshi", id: "K-LONE", matchKey: "only on kalshi | x", rules: "Not on the other exchange." },
    { venue: "kalshi", id: "K-HUA", matchKey: "time | huang", rules: "" },
  ]);
  assert.equal(kept, 2);
  const part = await buildBest(sql, [], NOW);
  const lock = part.rows[0];
  assert.equal(lock.rules.length, 2);
  assert.equal(lock.rules[0].stored, "rule and source");
  assert.match(lock.rules[0].rule, /^If TIME names Sam Altman/);
  assert.match(lock.rules[1].rule, /^This market will resolve to the person TIME names/);
  // A rule of a bet that left the stored list is dropped on the next write.
  await sql.query(`delete from bets where id = 'P-ALT'`);
  await writeBetRules(sql, []);
  assert.deepEqual(((await sql.query(`select id from bet_rules order by id`)) as Array<{ id: string }>).map((r) => r.id), ["K-ALT"]);
});

test("a Kalshi listing's rule is read from the answer already fetched, only for a bet that can be matched", () => {
  const [b] = fromKalshi({ event_ticker: "KXTIME-27", series_ticker: "KXTIME", title: "TIME's Person of the Year for 2027", mutually_exclusive: true, markets: [{ ticker: "KXTIME-27-SA", yes_sub_title: "Sam Altman", yes_bid_dollars: "0.05", yes_ask_dollars: "0.07", last_price_dollars: "0.06", volume_24h_fp: "10", volume_fp: "10", status: "active", close_time: closes, rules_primary: "If Sam Altman is named TIME's Person of the Year for 2027, then the market resolves to Yes." }] } as never);
  assert.ok(b, "the fixture is read as a bet");
  assert.equal(b.rules, b.matchKey ? "If Sam Altman is named TIME's Person of the Year for 2027, then the market resolves to Yes." : "");
});

test("an outside reading stored for an event becomes an outside-view row for the outcome it prices", async () => {
  const sql = await seeded();
  await bet(sql, "kalshi", "FED-C25", { eventId: "FED", event: "Fed decision in March", outcome: "Cut 25bps", bid: 0.29, ask: 0.31, price: 0.3, settles: "Federal Reserve" });
  const row = (source: string, kind: string, chance: number) => ({ source, sourceName: source, kind, relation: "same", why: "the same question", question: "q", url: "", asOf: new Date(NOW - 30 * 60_000).toISOString(), pairs: [{ outcomeId: "FED-C25", label: "Cut 25bps", theirs: "x", chance }], chance: null, note: "real money", traders: 400 });
  await sql.query(`insert into bet_outside (venue, event_id, read) values ('kalshi', 'FED', $1::jsonb)`, [JSON.stringify({ v: 1, at: new Date(NOW).toISOString(), family: "fed", familyLabel: "Fed", where: [], state: "same", rows: [row("fed", "reference", 0.46), row("predictit", "crowd", 0.44)], consensus: null, whyNone: null, checked: { crowdMarkets: 0, crowdSources: [], crowdAt: null }, line: "" })]);
  const part = await buildBest(sql, [], NOW);
  const r = part.rows.find((x) => x.reason.type === "outside-view");
  assert.ok(r);
  assert.equal(r.name, "Fed decision in March: Cut 25bps");
  assert.equal(r.leg.side, "yes");
  assert.equal(part.header.outsideGaps, 1);
  assert.ok(part.rows.findIndex((x) => x.reason.type === "lock-in") < part.rows.indexOf(r));
  const d = await drawerEvent(sql, "kalshi", "FED-C25");
  assert.equal(d?.eventId, "FED");
  assert.deepEqual(d?.outcomes.map((o) => o.id), ["FED-C25"]);
  assert.equal(await drawerEvent(sql, "kalshi", "NOPE"), null);
});

test("kpm151: a newer price and a newer chance the site already held are said on the row, which stays as it was", async () => {
  const sql = await seeded();
  await bet(sql, "kalshi", "BTC-48", { eventId: "BTC", event: "Bitcoin above on Friday", outcome: "48,000", bid: 0.29, ask: 0.31, price: 0.3, ageMin: 100, settles: "CF Benchmarks" });
  const read = { v: 1, at: new Date(NOW).toISOString(), family: "crypto", familyLabel: "Crypto", where: [], state: "same", consensus: null, whyNone: null, checked: { crowdMarkets: 0, crowdSources: [], crowdAt: null }, line: "", rows: [{ source: "crypto", sourceName: "The options market", kind: "reference", relation: "same", why: "the same question", question: "q", url: "", asOf: new Date(NOW - 20 * 3600_000).toISOString(), pairs: [{ outcomeId: "BTC-48", label: "48,000", theirs: "x", chance: 0.6 }], chance: null, note: "", traders: null }] };
  await sql.query(`insert into bet_outside (venue, event_id, read) values ('kalshi', 'BTC', $1::jsonb)`, [JSON.stringify(read)]);
  const of = async (flags: unknown[]) => (await buildBest(sql, flags as never, NOW)).rows.find((x) => x.reason.type === "outside-view");
  const before = await of([]);
  assert.match(before?.sourceLine ?? "", /^The options market: 18 h older than the price here\./);
  assert.equal(before?.newerLine, undefined);
  await sql.query(`insert into bet_snaps (venue, id, at, price, bid, ask, src) values ('kalshi', 'BTC-48', $1::timestamptz, 0.36, 0.35, 0.37, 'hot')`, [new Date(NOW - 6 * 60_000).toISOString()]);
  const after = await of([{ venue: "kalshi", id: "BTC-48", side: "no", chance: 0.65, asOf: new Date(NOW).toISOString(), band: "none" }]);
  assert.match(after?.newerLine ?? "", /newest chance is 35%, not 60% and the price is 3[89]\.\d¢ with the fee, read 6 min before the list was made\. That leaves nothing after the fee/);
  assert.deepEqual({ ...after, newerLine: undefined, at: 0 }, { ...before, newerLine: undefined, at: 0 }, "nothing else on the row moves");
});

test("a stored price path sets what the quote's age can move: a pair whose path swung more than its gap is not a lock-in", async () => {
  const sql = await migratedDb();
  await bet(sql, "kalshi", "K1", { key: "q | a", bid: 0.44, ask: 0.46, price: 0.45, settles: "TIME", ageMin: 50 });
  await bet(sql, "polymarket", "P1", { key: "q | a", bid: 0.5, ask: 0.51, price: 0.505, settles: "TIME", fee: 0, ageMin: 50 });
  await putWholeRules(sql, "Sam Altman", "K1", "P1");
  assert.equal((await buildBest(sql, [], NOW)).header.lockIns, 1);
  for (const [min, price] of [[240, 0.45], [200, 0.52], [160, 0.45], [120, 0.46], [80, 0.45]] as const) await sql.query(`insert into bet_snaps (venue, id, at, price, bid, ask) values ('kalshi', 'K1', now() - ($1 || ' minutes')::interval, $2, $2, $2)`, [String(min), price]);
  const part = await buildBest(sql, [], NOW);
  assert.equal(part.header.lockIns, 0);
  assert.ok(part.header.belowNoise >= 1);
});

test("the picks picture carries the list, and a picture kept before it is rebuilt on a page view", async () => {
  const sql = await seeded();
  await runTopPicks(sql, NOW);
  const view = await readTopPicks(sql, NOW);
  assert.equal(view.best?.header.lockIns, 1);
  assert.equal(view.best?.rows[0].reason.type, "lock-in");
  const { view: built } = await buildView(sql, NOW);
  const { best: _best, ...old } = built;
  await sql.query(`update kv set value = $2::jsonb, at = now() where key = $1`, [VIEW_KEY, JSON.stringify(old)]);
  assert.equal((await readTopPicks(sql, NOW)).best?.header.pairs, 3);
});

test("with nothing stored the list is empty and says so plainly", async () => {
  const sql = await migratedDb();
  const part = await buildBest(sql, [], NOW);
  assert.equal(part.rows.length, 0);
  assert.equal(part.header.pairs, 0);
  assert.match(part.header.line, /^No true lock-in right now; 0 outside-view gaps beyond cost/);
});

test("Kalshi's stored series sources make a pair comparable where Kalshi's own rule names none, and the row says where the source came from", async () => {
  const sql = await migratedDb();
  // Neither Kalshi rule names a source; Polymarket names time.com. Without the series sources the pair is set aside.
  await bet(sql, "kalshi", "KXTIMEPOY-27-ALT", { eventId: "KXTIMEPOY-27", key: "time | altman", bid: 0.38, ask: 0.4, price: 0.39, settles: "" });
  await bet(sql, "polymarket", "P-ALT", { key: "time | altman", bid: 0.5, ask: 0.52, price: 0.51, settles: "time.com", fee: 0 });
  await putWholeRules(sql, "Sam Altman", "KXTIMEPOY-27-ALT", "P-ALT");
  const before = await buildBest(sql, [], NOW);
  assert.equal(before.header.lockIns, 0);
  assert.equal(before.setAside[0]?.why, "rules not comparable");
  await sql.query(`insert into kv (key, value, at) values ('kalshi-series-sources', $1::jsonb, now())`, [JSON.stringify({ KXTIMEPOY: { s: "TIME (time.com)", at: new Date(NOW).toISOString() } })]);
  const after = await buildBest(sql, [], NOW);
  assert.equal(after.header.lockIns, 1);
  assert.equal(after.header.setAside, 0);
  assert.match(after.rows[0].rules[0].words, /Kalshi settles on TIME \(time\.com\) \(the source Kalshi lists for this series of questions/);
});

// ------------------------------------------------------------------ the forward record (stage B)

// A UTC day on or after the record's start, past 14:00: tomorrow 15:00 UTC by the real clock (ops1, 2026-12-19). It was
// fixed at 2027-03-10, and the board's SQL reads "seen in the last 2 hours" by the database's own now(), so the
// stored quotes (dated two minutes before AFTER) would have aged out once the real date passed it.
const AFTER_DAY = new Date(Date.now() + DAY).toISOString().slice(0, 10);
const AFTER = Date.parse(`${AFTER_DAY}T15:00:00Z`);

test("the day's list is written once, as shown, and never edited or written twice", async () => {
  const sql = await seeded(AFTER);
  const part = await buildBest(sql, [], AFTER);
  assert.deepEqual(await writeBestPicks(sql, part, Date.parse(`${AFTER_DAY}T13:00:00Z`)), { wrote: 0, day: null }, "before 14:00 UTC nothing is written");
  const first = await writeBestPicks(sql, part, AFTER);
  assert.equal(first.day, AFTER_DAY);
  assert.equal(first.wrote, part.rows.length);
  assert.deepEqual(await writeBestPicks(sql, part, AFTER + 3600_000), { wrote: 0, day: null });
  const rows = (await sql.query(`select subject, slot, detail from estimates where kind = $1 order by (detail->>'rank')::int`, [BEST_KIND])) as Array<{ subject: string; slot: string; detail: Record<string, unknown> }>;
  assert.equal(rows[0].subject, "best:lock-in:kalshi:K-ALT:yes+polymarket:P-ALT:no");
  assert.equal(rows[0].detail.testId, BEST_TESTS["lock-in"]);
  assert.equal(rows[0].detail.first, true);
  assert.equal(rows[0].detail.name, "TIME's Person of the Year for 2027: Sam Altman");
  // The next day the same row is written again but is not a first listing.
  await writeBestPicks(sql, part, AFTER + 86400_000);
  const again = (await sql.query(`select detail->>'first' as first from estimates where kind = $1 and subject = $2 order by slot`, [BEST_KIND, rows[0].subject])) as Array<{ first: string }>;
  assert.deepEqual(again.map((r) => r.first), ["true", "false"]);
  // A list that could not be read is not a day's list.
  assert.deepEqual(await writeBestPicks(sql, { ...part, note: "could not be read" }, AFTER + 2 * 86400_000), { wrote: 0, day: null });
});

test("written rows are graded from the stored results once every leg has one, and each reason's record reaches the rows", async () => {
  const sql = await seeded(AFTER);
  const part = await buildBest(sql, [], AFTER);
  await writeBestPicks(sql, part, AFTER);
  assert.equal(await gradeBestPicks(sql), 0, "nothing has closed");
  await sql.query(`update estimates set due_at = now() - interval '3 hours' where kind = $1`, [BEST_KIND]);
  await sql.query(`insert into bet_results (venue, id, yes) values ('kalshi', 'K-ALT', true)`);
  const waiting = await gradeBestPicks(sql);
  const lockGraded = async () => ((await sql.query(`select graded_at is not null as g, hit, outcome from estimates where kind = $1 and subject like 'best:lock-in:%'`, [BEST_KIND])) as Array<{ g: boolean; hit: boolean | null; outcome: unknown }>)[0];
  assert.equal((await lockGraded()).g, false, "one leg's result is not a grade");
  await sql.query(`insert into bet_results (venue, id, yes) values ('polymarket', 'P-ALT', true)`);
  const n = await gradeBestPicks(sql);
  assert.ok(waiting + n >= 1);
  const lock = await lockGraded();
  assert.equal(lock.g, true);
  assert.equal(lock.hit, true);
  const outcome = typeof lock.outcome === "string" ? JSON.parse(lock.outcome) : (lock.outcome as { paid: number; result: number });
  assert.equal(outcome.paid, 1);
  assert.ok(outcome.result > 0 && outcome.result < 0.2);
  assert.equal(await gradeBestPicks(sql), 0, "a graded row is never graded again");
  const records = await bestRecords(sql, AFTER);
  const rec = records.find((r) => r.type === "lock-in")!;
  assert.deepEqual([rec.first, rec.graded, rec.hits, rec.state], [1, 1, 1, "collecting"]);
  const shown = withRecords(part, records);
  assert.equal(shown.rows[0].tested.badge, "Untested");
  assert.equal(shown.rows[0].tested.testId, BEST_TESTS["lock-in"]);
  assert.match(shown.rows[0].tested.record, /^Bets listed for this reason have so far: 1 written down .* 1 settled: 1 paid at least \$1 \(100%\)/);
  assert.equal(shown.rows[0].lead, "Lock-in as listed (untested)", "no firm wording before the registered test passes");
  assert.equal(shown.records?.length, 5);
});

test("the picks run writes and grades the list's record, and the page's picture carries each reason's line", async () => {
  const sql = await seeded(AFTER);
  await runTopPicks(sql, AFTER);
  const n = ((await sql.query(`select count(*)::int as n from estimates where kind = $1`, [BEST_KIND])) as Array<{ n: number }>)[0].n;
  assert.ok(n >= 1);
  const view = await readTopPicks(sql, AFTER);
  assert.equal(view.best?.records?.length, 5);
  assert.match(view.best?.rows[0].tested.record ?? "", /^Bets listed for this reason have so far: 1 written down/);
});

test("the grading queue asks about every listing a written row names", async () => {
  const sql = await seeded(AFTER);
  await writeBestPicks(sql, await buildBest(sql, [], AFTER), AFTER);
  const owed = (await sql.query(
    `select l.venue, l.id from estimates e cross join lateral jsonb_to_recordset(coalesce(e.detail->'legs', '[]'::jsonb) || case when e.detail->'other' is null or jsonb_typeof(e.detail->'other') <> 'object' then '[]'::jsonb else jsonb_build_array(e.detail->'other') end) as l(venue text, id text)
     where e.kind = 'best-bet' and e.graded_at is null and l.id <> '' order by 1, 2`,
  )) as Array<{ venue: string; id: string }>;
  assert.deepEqual([...new Set(owed.map((o) => `${o.venue}|${o.id}`))], ["kalshi|K-ALT", "polymarket|P-ALT"]);
  const src = (await import("node:fs")).readFileSync(new URL("./bets.server.ts", import.meta.url), "utf8");
  assert.ok(src.includes("where e.kind = 'best-bet' and e.graded_at is null"), "gradeBets' queue includes the written rows' listings");
});

test("the grading queue's best-bet arm runs on the real schema: both legs of a lock-in and a saving's other listing", async () => {
  const sql = await migratedDb();
  const due = new Date(NOW + DAY).toISOString();
  await sql.query(`insert into estimates (kind, subject, slot, due_at, detail) values ($1, 'a', 'd', $2, $3::jsonb), ($1, 'b', 'd', $2, $4::jsonb)`, [
    BEST_KIND,
    due,
    JSON.stringify({ v: 1, legs: [{ venue: "kalshi", id: "K1", side: "yes" }, { venue: "polymarket", id: "P1", side: "no" }], other: null }),
    JSON.stringify({ v: 1, legs: [{ venue: "kalshi", id: "K2", side: "yes" }], other: { venue: "polymarket", id: "P2", cost: 0.4 } }),
  ]);
  const src = (await import("node:fs")).readFileSync(new URL("./bets.server.ts", import.meta.url), "utf8");
  const arm = src.slice(src.indexOf("select l.venue, l.id, e.due_at from estimates e"), src.indexOf(") m\n", src.indexOf("select l.venue, l.id, e.due_at from estimates e")));
  const rows = (await sql.query(`${arm} order by 1, 2`)) as Array<{ venue: string; id: string }>;
  assert.deepEqual(rows.map((r) => `${r.venue}|${r.id}`), ["kalshi|K1", "kalshi|K2", "polymarket|P1", "polymarket|P2"]);
});

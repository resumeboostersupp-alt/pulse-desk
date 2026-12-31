// kpm164 against an in-memory Postgres with every migration: with the switch on, a visitor's list changes and the three
// records that read a Best bets list write the very same rows; the stored lists do not move; off, the page is as it was.
import test from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import type { Sql } from "../db.ts";
import type { BestBetsPart } from "../best-bets.ts";
import { buildBest, writeBestPicks } from "../best-bets.server.ts";

aliasImports();
const v2 = await import("../kpm156/view2.server.ts");
const { setSwitch } = await import("../kpm156/reading.server.ts");
const cards = await import("../kpm157/store.server.ts");
const one = await import("./one.server.ts");
const { faceOf } = await import("./words.ts");

/** The next 15:00 UTC: the hour of the day from which each daily record is due, whenever the test runs. */
const DAY = 86400_000, NOW = (Math.floor((Date.now() - 15 * 3600_000) / DAY) + 1) * DAY + 15 * 3600_000;
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const kv = (sql: Sql, key: string, value: unknown) => sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [key, JSON.stringify(value)]);
type O = { event?: string; outcome?: string; bid?: number; ask?: number; min?: number; key?: string; settles?: string };
async function bet(sql: Sql, venue: string, id: string, o: O = {}) {
  const [bid, ask] = [o.bid ?? 0.29, o.ask ?? 0.31];
  await sql.query(
    `insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, url, match_key, fee_rate, settles, bid_size, ask_size, change_day, exclusive, seen_at)
     values ($1, $2, $3, $4, $5, 'Politics', $6, $7, $8, 5000, 5000, $9, '', $10, null, $11, 300, 300, null, true, $12)`,
    [venue, id, `E-${id}`, o.event ?? `Question ${id}`, o.outcome ?? "Yes", (bid + ask) / 2, bid, ask, new Date(NOW + 20 * 86400_000).toISOString(), o.key ?? "", o.settles ?? "AP", ago(o.min ?? 60)],
  );
}
const outside = (sql: Sql, venue: string, id: string, chance: number, url: string) =>
  sql.query(`insert into bet_outside (venue, event_id, read) values ($1, $2, $3::jsonb)`, [venue, `E-${id}`, JSON.stringify({ v: 1, at: ago(1), family: "politics", familyLabel: "Politics", where: [], state: "same", consensus: null, whyNone: null, checked: { crowdMarkets: 0, crowdSources: [], crowdAt: null }, line: "",
    rows: [{ source: "manifold", sourceName: "Manifold", kind: "crowd", relation: "same", why: "", question: "", url, asOf: ago(40), pairs: [{ outcomeId: id, label: "", theirs: "Yes", chance }], chance: null, note: "", traders: 200 }] })]);
const hot = (sql: Sql, venue: string, id: string, bid: number, ask: number, min: number) => sql.query(`insert into bet_snaps (venue, id, at, price, bid, ask, src) values ($1, $2, $3::timestamptz, $4, $5, $6, 'hot')`, [venue, id, ago(min), (bid + ask) / 2, bid, ask]);

/** 24 questions with an outside figure; two listings on one figure whose rules cannot be compared; one matched pair cheaper on Polymarket. */
async function seeded(): Promise<Sql> {
  const sql = await migratedDb();
  for (let i = 0; i < 24; i++) { await bet(sql, i % 2 ? "kalshi" : "polymarket", `Q${i}`); await outside(sql, i % 2 ? "kalshi" : "polymarket", `Q${i}`, 0.55 + i / 100, `u/${i}`); }
  await bet(sql, "polymarket", "race-p", { event: "Who wins the race?", outcome: "Ann", settles: "" });
  await bet(sql, "kalshi", "RACE-K", { event: "Race winner", outcome: "Ann" });
  for (const [v, id] of [["polymarket", "race-p"], ["kalshi", "RACE-K"]]) await outside(sql, v, id, 0.9, "u/race");
  await bet(sql, "kalshi", "OAT-K", { event: "Will the Oat Bowl sell out?", key: "oat", bid: 0.33, ask: 0.35 });
  await bet(sql, "polymarket", "oat-p", { event: "Will the Oat Bowl sell out?", key: "oat", bid: 0.29, ask: 0.31 });
  await outside(sql, "kalshi", "OAT-K", 0.95, "u/oat");
  await setSwitch(sql, v2.VIEW2_SWITCH_KEY, true, NOW);
  await setSwitch(sql, cards.SWITCH_KEY, true, NOW);
  return sql;
}
const all = async (sql: Sql, q: string) => JSON.parse(JSON.stringify(await sql.query(q))) as Array<Record<string, unknown>>;
async function run(on: boolean) {
  const sql = await seeded();
  await setSwitch(sql, one.ONE_SWITCH_KEY, on, NOW);
  const first = await buildBest(sql, [], NOW);
  await kv(sql, "top-picks-view", { v: 1, best: first });
  await writeBestPicks(sql, first, NOW);
  await v2.makeView2(sql, NOW);
  const stored = (await v2.shownView2(sql, NOW))!;
  const page = await one.oneShown(sql, stored, await one.addedOn(sql), {}, NOW);
  await cards.makeCards(sql, NOW);
  return { sql, stored, page, records: {
    list: await all(sql, `select value from kv where key in ('best-bets-2', 'top-picks-view') order by key`),
    picks: await all(sql, `select subject, slot, quoted, detail from estimates where kind = 'best-bet' order by subject`),
    marks: await all(sql, `select venue, event_id, day, outcome_id, chance_one, chance_two, bid, ask, quote_at, lean_one, lean_two, sources from outside_view2_marks order by venue, event_id`),
    leans: await all(sql, `select venue, id, side, kind, rule, unit, price, fee, price_at, chance, words from bet_shown where what = 'lean' order by id`),
  } };
}
const same = (x: unknown) => JSON.stringify(x);
const off = await run(false), on = await run(true);

test("off, the page is the stored list itself; on, it is not, and it holds every listing and side", () => {
  assert.equal(off.page, off.stored);
  assert.equal(on.page.one, on.stored.at);
  assert.notDeepEqual(on.page.rows.map((r) => r.key), on.stored.rows.map((r) => r.key));
  const names = new Set(on.page.rows.flatMap((r) => [r.leg.id, r.other?.id]));
  for (const r of on.stored.rows) for (const l of [r.leg, ...(r.twins ?? [])]) assert.ok(names.has(l.id), l.id);
});

test("each record writes the same rows with the switch on as with it off, and the stored lists are the same", () => {
  for (const k of ["picks", "marks", "leans"] as const) assert.ok(off.records[k].length > 0, `nothing in ${k}: the comparison would prove nothing`);
  for (const k of ["list", "picks", "marks", "leans"] as const) assert.equal(same(on.records[k]), same(off.records[k]), k);
});

test("the leans are places 21 on of the STORED list, whatever the page shows", () => {
  const ids = (p: BestBetsPart) => p.rows.slice(20).map((r) => r.leg.id).sort();
  assert.deepEqual(on.records.leans.map((r) => r.id).sort(), ids(on.stored));
  assert.notDeepEqual(ids(on.page), ids(on.stored), "the test would see a record that read the page's list");
});

test("a question on both exchanges: the cheaper one, and the newest price held anywhere", async () => {
  const oat = on.page.rows.find((r) => [r.leg.id, r.other?.id].includes("OAT-K") && r.reason.type === "outside-view")!;
  assert.deepEqual([oat.leg.id, oat.other?.id, oat.one?.limit.is], ["oat-p", "OAT-K", "upTo"]);
  const { sql, stored } = await run(true);
  await hot(sql, "kalshi", "OAT-K", 0.24, 0.26, 2);
  await hot(sql, "polymarket", "oat-p", 0.3, 0.32, 3);
  const page = await one.oneShown(await fresh(sql), stored, await one.addedOn(sql), {}, NOW), now = page.rows.find((r) => r.key === oat.key)!;
  assert.deepEqual([now.leg.id, now.leg.price, now.leg.quoteAt, now.other?.id], ["OAT-K", 0.26, ago(2), "oat-p"]);
  assert.match(faceOf(now, NOW)!.lines[1].text, /^Kalshi\. A share of Yes costs 26¢.*2 minutes ago\. The same bet on Polymarket/);
});
/** Another name for the same database, so that a price kept for a minute is not read again. */
const fresh = async (sql: Sql): Promise<Sql> => Object.assign(((...a: Parameters<Sql>) => sql(...a)) as Sql, { query: sql.query.bind(sql) });

test("two listings on one outside figure get a row each, and say why they are apart", () => {
  assert.equal(on.stored.rows.filter((r) => ["race-p", "RACE-K"].includes(r.leg.id)).length, 1);
  const two = on.page.rows.filter((r) => ["race-p", "RACE-K"].includes(r.leg.id));
  assert.equal(two.length, 2);
  for (const r of two) assert.match(faceOf(r, NOW)!.apart[0], /We cannot see that both pay on the same thing/);
});

test("the counts route works with the switch off, loses no row, and asks no exchange", async () => {
  const s = (await one.oneStatus(off.sql, NOW)) as { on: boolean; notShownAfter: number; ownRow: number; before: { rows: number; withLimit: number }; after: { rows: number; withLimit: number; prices: { kalshi: { read: number } } } };
  assert.deepEqual([s.on, s.notShownAfter, s.ownRow, s.before.withLimit], [false, 0, 1, 0]);
  assert.ok(s.after.rows === s.before.rows + 1 && s.after.withLimit > 20 && s.after.prices.kalshi.read > 0);
  const none = (await one.oneStatus(await migratedDb(), NOW)) as { note: string };
  assert.match(none.note, /next half-hourly run/);
});

test("a picture that does not belong to the list, or a failed read, leaves the page as it was", async () => {
  const added = (await one.addedOn(on.sql))!;
  assert.equal(await one.oneShown(on.sql, on.stored, { ...added, of: "another" }, {}, NOW), on.stored);
  assert.equal(await one.oneShown(on.sql, { ...on.stored, view: undefined }, added, {}, NOW).then((p) => p.one), undefined);
  const broken = Object.assign(() => Promise.reject(new Error("no")), { query: () => Promise.reject(new Error("no")) }) as unknown as Sql;
  assert.equal(await one.addedOn(broken), null);
  assert.equal((await one.oneShown(broken, on.stored, added, {}, NOW)).rows.length, on.page.rows.length, "the prices kept with the list are used");
});

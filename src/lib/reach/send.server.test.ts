import { closeAfter } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { generateKeyPairSync } from "node:crypto";
import { addPushSub, addTracked, makeFeedToken, personForFeed, readPrefs, readTracked, readWatchList, recentAlerts, removeTracked, replaceWatchList, revokeFeed, writePrefs } from "./store.server.ts";
import { runAlertsSend } from "./send.server.ts";
import { loadMyDay } from "./myday.server.ts";

async function memory() {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`
    create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());
    create table estimates (id bigserial primary key, kind text not null, subject text not null, slot text not null, made_at timestamptz not null default now(), due_at timestamptz not null, quoted double precision, detail jsonb not null, graded_at timestamptz, hit boolean, outcome jsonb, unique (kind, subject, slot));
    create table closes_daily (symbol text not null, day date not null, close double precision not null, adj_factor double precision not null default 1, primary key (symbol, day));
    create table bets (venue text not null, id text not null, event_id text not null default '', event text not null, outcome text not null, category text not null default '', price double precision, bid double precision, ask double precision, volume_day double precision not null default 0, volume double precision not null default 0, closes_at timestamptz, url text not null default '', seen_at timestamptz not null default now(), primary key (venue, id));
    create table bet_results (venue text not null, id text not null, yes boolean, checked_at timestamptz not null default now(), reason text, primary key (venue, id));
    create table bet_marks (venue text not null, id text not null, day date not null, price double precision not null, bid double precision not null default 0, ask double precision not null default 0, category text not null default '', closes_at timestamptz not null default now(), primary key (venue, id, day));
  `);
  await pg.exec(readFileSync(new URL("../../../migrations/0135_reach.sql", import.meta.url), "utf8"));
  const sql = (async (strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += "$" + (i + 1) + strings[i + 1]));
    return (await pg.query(text, values)).rows;
  }) as unknown as import("../db.ts").Sql;
  (sql as unknown as { query: unknown }).query = async (text: string, params: unknown[] = []) => (await pg.query(text, params)).rows;
  return { sql, pg };
}

function vapidEnv() {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const j = privateKey.export({ format: "jwk" }) as { x: string; y: string; d: string };
  return { VAPID_PUBLIC_KEY: Buffer.concat([Buffer.from([4]), Buffer.from(j.x, "base64url"), Buffer.from(j.y, "base64url")]).toString("base64url"), VAPID_PRIVATE_KEY: j.d };
}

test("watchlist and tracked bets are kept per person, and one person never sees another's", async () => {
  const { sql } = await memory();
  assert.deepEqual(await replaceWatchList(sql, "pat", ["aapl", "MSFT", "bad symbol"]), ["AAPL", "MSFT"]);
  assert.deepEqual(await replaceWatchList(sql, "pat", ["MSFT", "NVDA"]), ["MSFT", "NVDA"]);
  assert.deepEqual(await readWatchList(sql, "sam"), []);
  await sql`insert into bets (venue, id, event, outcome, price, closes_at) values ('kalshi', 'KXA', 'Fed in December', 'Hold', 0.7, '2026-12-17T19:00:00Z')`;
  assert.deepEqual(await addTracked(sql, "pat", { venue: "kalshi", id: "KXA", side: "yes", paid: 0.6, contracts: 5, note: "" }), { ok: true });
  assert.equal((await addTracked(sql, "pat", { venue: "kalshi", id: "NOPE", side: "yes", paid: null, contracts: null, note: "" })).ok, false);
  const mine = await readTracked(sql, "pat");
  assert.equal(mine.length, 1);
  assert.equal(mine[0].event, "Fed in December");
  assert.equal(mine[0].paid, 0.6);
  assert.deepEqual(await readTracked(sql, "sam"), []);
  await removeTracked(sql, "sam", "kalshi", "KXA", "yes");
  assert.equal((await readTracked(sql, "pat")).length, 1);
  await removeTracked(sql, "pat", "kalshi", "KXA", "yes");
  assert.equal((await readTracked(sql, "pat")).length, 0);
});

test("settings default to the owner's brief and are changeable", async () => {
  const { sql } = await memory();
  const p = await readPrefs(sql, "pat");
  assert.deepEqual([p.immediate, p.quietFrom, p.quietTo, p.tz, p.feedOn], [["range-break", "bet-settled"], 1320, 420, "America/New_York", false]);
  const q = await writePrefs(sql, "pat", { immediate: ["bet-settled", "move"], quietFrom: 1380, quietTo: 360, tz: "America/Chicago" });
  assert.deepEqual([q.immediate, q.quietFrom, q.quietTo, q.tz], [["bet-settled", "move"], 1380, 360, "America/Chicago"]);
});

test("feed token: shown once, only its hash kept, a new one revokes the old, removal from the list cuts it off", async () => {
  const { sql } = await memory();
  const t1 = await makeFeedToken(sql, "pat");
  const [row] = await sql<{ feed_hash: string }>`select feed_hash from alert_prefs where person = 'pat'`;
  assert.notEqual(row.feed_hash, t1);
  assert.ok(!JSON.stringify(row).includes(t1));
  assert.equal(await personForFeed(sql, t1, () => true), "pat");
  assert.equal(await personForFeed(sql, t1, () => false), null);
  const t2 = await makeFeedToken(sql, "pat");
  assert.equal(await personForFeed(sql, t1, () => true), null);
  assert.equal(await personForFeed(sql, t2, () => true), "pat");
  assert.equal(await personForFeed(sql, "x'; drop table kv; --", () => true), null);
  await revokeFeed(sql, "pat");
  assert.equal(await personForFeed(sql, t2, () => true), null);
});

test("push subscriptions only for the browsers' push services", async () => {
  const { sql } = await memory();
  assert.equal(await addPushSub(sql, "pat", "https://fcm.googleapis.com/fcm/send/abc"), true);
  assert.equal(await addPushSub(sql, "pat", "https://evil.example/hook"), false);
  assert.equal(await addPushSub(sql, "pat", 42), false);
});

async function seedMarket(sql: import("../db.ts").Sql) {
  // The weekly stock-range row of Friday 2026-12-11: [symbol, close, g5, lo5, hi5, g20, lo20, hi20, ...].
  const detail = { rows: [["AAPL", 200, "plain|calm", 190, 210, "plain|calm", 180, 220, null, null, null, null, null], ["MSFT", 420, "plain|calm", 400, 440, "plain|calm", 380, 460, null, null, null, null, null]] };
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values ('m5-stock-ranges-day', 'stocks', '2026-12-11', '2027-01-13T00:00:00Z', 0.8, ${JSON.stringify(detail)}::jsonb)`;
  await sql`insert into closes_daily (symbol, day, close) values ('AAPL', '2026-12-11', 200), ('AAPL', '2026-12-14', 213), ('MSFT', '2026-12-14', 425)`;
  await sql`insert into kv (key, value) values ('alerts-today', ${JSON.stringify({ day: "2026-12-14", events: [{ id: "2026-12-14|move|MSFT", kind: "move", symbol: "MSFT", title: "MSFT rose 10%", body: "b" }, { id: "2026-12-14|move|TSLA", kind: "move", symbol: "TSLA", title: "TSLA", body: "b" }] })}::jsonb)`;
  await sql`insert into bets (venue, id, event, outcome, price, closes_at) values ('kalshi', 'KXA', 'Fed in December', 'Hold', 0.7, '2026-12-10T19:00:00Z')`;
}

test("the sender: writes each person's events once, pushes only immediate kinds outside quiet hours, answers counts only", async () => {
  const { sql } = await memory();
  await seedMarket(sql);
  await replaceWatchList(sql, "pat", ["AAPL", "MSFT"]);
  await replaceWatchList(sql, "sam", ["TSLA"]);
  await addTracked(sql, "pat", { venue: "kalshi", id: "KXA", side: "no", paid: 0.3, contracts: null, note: "" });
  await sql`insert into bet_results (venue, id, yes) values ('kalshi', 'KXA', true)`;
  await addPushSub(sql, "pat", "https://fcm.googleapis.com/fcm/send/pat1");
  await addPushSub(sql, "pat", "https://fcm.googleapis.com/fcm/send/gone");
  const pushed: string[] = [];
  const fetcher = async (url: string) => {
    pushed.push(url);
    return { status: url.endsWith("gone") ? 410 : 201 };
  };
  const env = vapidEnv();
  // 03:30Z = 22:30 New York: quiet. Events are written, nothing is pushed.
  const quiet = await runAlertsSend(sql, { now: Date.parse("2026-12-15T03:30:00Z"), env, fetcher, origin: "https://desk.example.test", listed: (n) => n !== "gone-person" });
  assert.equal(quiet.people, 2);
  assert.equal(quiet.written, 4); // pat: AAPL range break, MSFT move, KXA settled; sam: TSLA move
  assert.equal(quiet.released, 0);
  assert.equal(pushed.length, 0);
  assert.equal(quiet.emailOwed, false);
  // 12:30Z = 07:30 New York: the two immediate events (range break, settled bet) go out once.
  const day = await runAlertsSend(sql, { now: Date.parse("2026-12-15T12:30:00Z"), env, fetcher, origin: "https://desk.example.test", listed: () => true });
  assert.equal(day.written, 0);
  assert.equal(day.released, 2);
  assert.equal(day.pushed, 1);
  assert.equal(day.gone, 1);
  assert.equal(day.emailOwed, true);
  assert.deepEqual(pushed.sort(), ["https://fcm.googleapis.com/fcm/send/gone", "https://fcm.googleapis.com/fcm/send/pat1"]);
  const [{ n }] = await sql<{ n: number }>`select count(*)::int as n from push_subs`;
  assert.equal(n, 1);
  // Counts only: no person, symbol, bet or address in what the workflow logs.
  const said = JSON.stringify(day);
  for (const secret of ["pat", "sam", "AAPL", "MSFT", "TSLA", "KXA", "fcm.googleapis"]) assert.ok(!said.includes(secret), secret);
  // A third run releases nothing more.
  const again = await runAlertsSend(sql, { now: Date.parse("2026-12-15T13:00:00Z"), env, fetcher, origin: "https://desk.example.test", listed: () => true });
  assert.equal(again.released, 0);
  assert.equal(again.emailOwed, false);
  const pat = await recentAlerts(sql, "pat");
  assert.deepEqual(pat.map((a) => a.kind).sort(), ["bet-settled", "move", "range-break"]);
  assert.ok(pat.find((a) => a.kind === "range-break")!.title.includes("AAPL closed above its 5-session range"));
  assert.ok(pat.find((a) => a.kind === "bet-settled")!.body.includes("did not pay out"));
  assert.deepEqual((await recentAlerts(sql, "sam")).map((a) => a.symbol), ["TSLA"]);
  assert.equal((await recentAlerts(sql, "pat", { releasedOnly: true })).length, 2);
});

test("the sender: a person taken off the family list gets nothing; without VAPID keys it still writes and says push is off", async () => {
  const { sql } = await memory();
  await seedMarket(sql);
  await replaceWatchList(sql, "pat", ["AAPL"]);
  const off = await runAlertsSend(sql, { now: Date.parse("2026-12-15T15:00:00Z"), env: {}, origin: "https://desk.example.test", listed: () => false });
  assert.equal(off.people, 0);
  assert.equal(off.written, 0);
  const run = await runAlertsSend(sql, { now: Date.parse("2026-12-15T15:00:00Z"), env: {}, origin: "https://desk.example.test", listed: () => true });
  assert.equal(run.pushOn, false);
  assert.equal(run.released, 1);
  assert.match(run.note, /push off/);
});

test("My day: next events, the passed range and the last close against it, tracked bets with the held side's price", async () => {
  const { sql } = await memory();
  await seedMarket(sql);
  await sql`insert into kv (key, value) values ('catalysts-next', ${JSON.stringify({ recs: { AAPL: { e: ["2026-12-17", "a", 1] }, MSFT: { e: ["2027-01-20", "a", 1] } } })}::jsonb)`;
  await sql`insert into kv (key, value) values ('catalysts-macro', ${JSON.stringify({ releases: [] })}::jsonb)`;
  await sql`insert into bets (venue, id, event, outcome, price, bid, ask, closes_at) values ('polymarket', 'P1', 'Snow in NYC', 'Yes', 0.62, 0.6, 0.64, '2026-12-16T12:00:00Z')`;
  await sql`insert into bet_marks (venue, id, day, price) values ('polymarket', 'P1', '2026-12-13', 0.55), ('polymarket', 'P1', '2026-12-14', 0.9)`;
  await replaceWatchList(sql, "pat", ["AAPL", "MSFT", "ZZZZ"]);
  await addTracked(sql, "pat", { venue: "polymarket", id: "P1", side: "no", paid: 0.3, contracts: 10, note: "" });
  const now = Date.parse("2026-12-14T15:00:00Z");
  const v = await loadMyDay(sql, { person: "pat" }, now);
  assert.equal(v.today, "2026-12-14");
  const aapl = v.stocks.find((s) => s.symbol === "AAPL")!;
  assert.deepEqual(aapl.events.map((e) => e.kind), ["earnings"]);
  assert.deepEqual(aapl.last, { day: "2026-12-14", close: 213, move: 213 / 200 - 1 });
  assert.deepEqual(aapl.range, { slot: "2026-12-11", horizon: 5, through: "2026-12-18", lo: 190, hi: 210, side: "above" });
  assert.deepEqual(v.stocks.find((s) => s.symbol === "MSFT")!.events, []);
  assert.equal(v.stocks.find((s) => s.symbol === "ZZZZ")!.range, null);
  assert.equal(v.bets.length, 1);
  assert.equal(v.bets[0].line.state, "open");
  assert.ok(Math.abs(v.bets[0].line.now! - 0.38) < 1e-9);
  // The mark before today (0.55), not today's.
  assert.ok(Math.abs(v.bets[0].line.change! - (0.38 - 0.45)) < 1e-9);
  assert.equal(v.bets[0].settlesInHours, 45);
  // No one signed in: the browser's list, no bets, no alerts.
  const anon = await loadMyDay(sql, { person: null, symbols: ["AAPL"] }, now);
  assert.deepEqual(anon.stocks.map((s) => s.symbol), ["AAPL"]);
  assert.deepEqual([anon.bets, anon.alerts], [[], []]);
  assert.deepEqual(v.unavailable, []);
});

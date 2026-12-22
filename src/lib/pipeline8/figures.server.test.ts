// pipeline8 on an in-memory database: the nightly page check reads each new tab family from the stores that tab is
// built on, keeps one kind per family, finds a planted error in each, writes nothing, and says which tabs gave nothing.
import assert from "node:assert/strict";
import { test } from "node:test";
import { aliasImports, DB_STUB, migratedDb } from "../test-pglite.ts";
import type { Sql } from "../db.ts";
import { sessionsOn } from "./callmoves.ts";

aliasImports({ "@/lib/db": DB_STUB });
const { checkPages, KINDS } = await import("../pipeline7/pages.server.ts");
const { TOLERANCE } = await import("../reconcile/reconcile.ts");

const NOW = Date.now();
const DAY = 86_400_000;
const iso = (t: number) => new Date(t).toISOString();
const kv = (sql: Sql, key: string, value: unknown) => sql.query("insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value", [key, JSON.stringify(value)]);
const feed = (sql: Sql, key: string, data: unknown, at = NOW) => kv(sql, key, { at, data });

const CALL = iso(NOW - 40 * DAY).slice(0, 10);
const FROM = sessionsOn(CALL, 1);
const TO = sessionsOn(FROM, 5);

async function seed(sql: Sql, off = 0): Promise<void> {
  await kv(sql, "page:weather", { v: 1, at: NOW, refreshMs: 1, data: [{ place: "Boston Logan", kind: "high", shift: -1, spread: 2, days: [{ day: "2026-12-21", ensemble: 40, center: 39 + off, rows: [] }] }] });
  await sql.query("insert into poll_reads (source, poll_type, subject, pollster, end_date, answers, first_seen) values ('votehub', 'approval', 'X', 'A', $1::date, $2::jsonb, $3::timestamptz)", [iso(NOW - 9 * DAY), JSON.stringify([{ choice: "Approve", pct: 41 }]), iso(NOW - DAY)]);
  await sql.query("insert into poll_daily (day, source, poll_type, subject, choice, pct, polls, newest, oldest, read_at, method) values ($1::date, 'votehub', 'approval', 'X', 'Approve', $2, 1, $3::date, $3::date, $4::timestamptz, 'm')", [iso(NOW - DAY), 41 + off, iso(NOW - 9 * DAY), iso(NOW - DAY)]);
  await sql.query("insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, closes_at, seen_at) values ('kalshi', 'm1', 'E1', 'Who wins', 'Smith', 'Politics', 0.3, 0.40, 0.44, 10, now() + interval '30 days', now())");
  await kv(sql, "sports-favourites-forward", { at: NOW, rows: { g: { id: "g", day: "2026-12-10", start: 0, home: "MTL", away: "OTT", writtenAt: 0, kalshi: 0.6, kalshiAt: null, polymarket: null, polymarketAt: null } }, finals: { g: { home: 3, away: 1 } } });
  await feed(sql, "feed:macro-tsy-curve", { date: "2026-12-18", y10: 4.98, y2: 4.81, m3: 4.42, s2s10: 0.17 + off, s3m10: 0.56 });
  await kv(sql, "macro-readings", { at: NOW, rows: [{ id: "DGS10", date: "2026-12-18", value: 4.98 }] });
  await kv(sql, "macro-extra:claims", { v: 1, readAt: iso(NOW), data: { weeks: ["2026-11-21", "2026-11-14", "2026-11-07", "2026-10-31"].map((weekEnded) => ({ weekEnded, sa: 200000, sa4: 200000 })) } });
  await feed(sql, "feed:sweep2-deribit-basis", [{ coin: "BTC", index: 46855 * (1 + off) }], NOW - DAY);
  await sql.query("insert into price_points (symbol, kind, at, price) values ('BTC-USD', 'crypto', $1::timestamptz, 46900), ('EURUSD', 'fx', '2026-12-11T17:05:00Z', 1.0785)", [iso(NOW - DAY + 60_000)]);
  await feed(sql, "feed:sweep-h10", { dates: ["2026-12-07", "2026-12-11"], rates: [{ name: "EMU MEMBERS", values: [1.075, 1.079], latest: 1.079 + off, change: 0.37 }], indexes: [] });
  await feed(sql, "feed:macro-fin-curve", { "6E": { front: { date: "2026-12-18", price: 1.07245 }, next: { price: 1.0771 }, spread: 0.00434 + off } });
  await sql.query("insert into closes_daily (symbol, day, close, adj_factor, source) values ('ABC', $1::date, 10, 1, 'yahoo-spark'), ('ABC', $2::date, 11, 1, 'yahoo-spark')", [FROM, TO]);
  await sql.query("insert into estimates (kind, subject, slot, due_at, graded_at, detail, outcome) values ('sentiment-v2-day', 'day', $1, now(), now(), '{}'::jsonb, $2::jsonb)", [CALL, JSON.stringify({ entry: FROM, exit5: TO, exit20: TO, r5: { ABC: 0.1 + off }, r20: {} })]);
}
const FAMILIES = ["tab-weather", "tab-politics", "tab-sports", "tab-macro", "tab-crypto", "tab-fx", "tab-futures", "call-move"] as const;

test("every new tab family is read from its own stores and agrees; nothing is written", async () => {
  const sql = await migratedDb();
  await seed(sql);
  const size = async () => JSON.stringify(await sql.query("select (select count(*) from kv) as kv, (select count(*) from estimates) as e, (select count(*) from price_points) as p"));
  const before = await size();
  const r = await checkPages(sql, { now: NOW });
  for (const f of FAMILIES) {
    const k = r.kinds.find((x) => x.kind === f);
    assert.ok(k && k.compared > 0, `${f}: ${r.notes.join("; ")}`);
    assert.equal(k!.apart, 0, `${f}: ${JSON.stringify(k!.top)}`);
  }
  assert.equal(r.kinds.find((x) => x.kind === "tab-politics")!.compared, 2, "one polling average and one listed chance");
  assert.equal(await size(), before);
});

test("a planted error is found in each family that has a stored second answer", async () => {
  const sql = await migratedDb();
  await seed(sql, 0.5);
  const r = await checkPages(sql, { now: NOW });
  const apart = Object.fromEntries(r.kinds.map((k) => [k.kind, k.apart]));
  // The sports record is the tab's own count of the same store, so nothing can be planted there; figures.test.ts does.
  for (const f of FAMILIES.filter((x) => x !== "tab-sports")) assert.ok(apart[f] >= 1, `${f} ${JSON.stringify(apart)}`);
});

test("an empty store compares nothing and says so per tab; every kind the check fills has its tolerance and words", async () => {
  const sql = await migratedDb();
  const r = await checkPages(sql, { now: NOW });
  // pipeline11: every kind is kept with nothing compared and says so (it was dropped, so the run read as clean).
  assert.deepEqual(r.kinds.map((k) => k.kind), [...KINDS]);
  for (const k of r.kinds) assert.ok(k.compared === 0 && k.nothing, k.kind);
  for (const t of ["Weather", "Politics", "Sports", "Macro and Economy", "Crypto", "Currencies", "Futures and Commodities", "Calls since they were made"]) assert.ok(r.notes.includes(`page check: ${t} gave no figure to compare`), `${t}: ${r.notes.join("; ")}`);
  for (const k of KINDS) assert.ok(TOLERANCE[k].label && TOLERANCE[k].words, k);
});

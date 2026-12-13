// The Strategic materials collector step and the page's read against an in-memory Postgres (PGLite, every migration
// applied) with a fake spark reader and a fake USAspending. No network.
//
//   node --experimental-strip-types --test src/lib/strategic.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Sql } from "./db.ts";
import { aliasImports, DB_STUB, migratedDb } from "./test-pglite.ts";
import { allRecipients } from "./strategic.ts";

aliasImports({ "@/lib/db": DB_STUB });
const S = await import("./strategic.server.ts");
const EB = await import("./explosive-board.server.ts");

const kv = async <T,>(sql: Sql, key: string): Promise<T | null> => ((await sql<{ value: T }>`select value from kv where key = ${key}`)[0]?.value ?? null);
const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers: { "content-type": "application/json" } });
const NOW = Date.parse("2026-12-08T15:00:00Z");

/** Five years of closes for every symbol asked: 10 on the first day, rising by 0.01 a day. */
function fakeSpark(calls: string[][]) {
  return async (symbols: readonly string[]) => {
    calls.push([...symbols]);
    const days: string[] = [];
    for (let t = Date.parse("2021-12-08"); t <= Date.parse("2026-12-07"); t += 86_400_000) {
      const d = new Date(t);
      if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) days.push(d.toISOString().slice(0, 10));
    }
    return new Map(symbols.map((s) => [s, { days, closes: days.map((_, i) => 10 + i * 0.01) }]));
  };
}

/** USAspending: one new UAMY contract, one award already on its row, and a stranger the text search matched. */
function fakeUsaSpending(calls: Array<{ url: string; body: string }>, status = 200) {
  return (async (url: string | URL | Request, init?: RequestInit) => {
    const body = String(init?.body ?? "");
    calls.push({ url: String(url), body });
    if (status !== 200) return new Response("no", { status });
    const loans = JSON.parse(body).filters.award_type_codes.includes("07");
    return json({
      results: loans
        ? []
        : [
            { "Recipient Name": "UNITED STATES ANTIMONY CORPORATION", "Award Amount": 4_000_000, generated_internal_id: "CONT_AWD_TEST_NEW", "Start Date": "2026-12-08", "Awarding Agency": "Department of Defense", Description: "ANTIMONY INGOT" },
            { "Recipient Name": "UNITED STATES ANTIMONY CORPORATION", "Award Amount": 29_978_736, generated_internal_id: "CONT_AWD_SP800026F0030_9700_SP800025D0007_9700", "Start Date": "2026-06-26" },
            { "Recipient Name": "SOMEONE ELSE LLC", "Award Amount": 1, generated_internal_id: "CONT_AWD_X" },
          ],
    });
  }) as typeof fetch;
}

test("the step stores first-action closes and new awards, then says up to date on a second run the same day", async () => {
  const sql = await migratedDb();
  const sparkCalls: string[][] = [];
  const usa: Array<{ url: string; body: string }> = [];
  const note = await S.collectStrategic(sql, { now: NOW, spark: fakeSpark(sparkCalls), fetch: fakeUsaSpending(usa) });
  assert.match(note, /^strategic materials: prices for 18 of 18 tickers; awards checked/);
  assert.match(note, /1 new since 2026-12-07/);
  assert.ok(sparkCalls.every((c) => c.length <= 20), "at most 20 symbols a spark request");
  // Contracts, grants and loans, each in searches of at most 8 recipient names (a longer one answers 503: debugall A4);
  // the same award coming back from two searches is counted once ("1 new" above).
  const perGroup = Math.ceil(allRecipients().length / 8);
  assert.equal(usa.length, 3 * perGroup, "three award groups, each in name groups of at most 8");
  assert.ok(usa.every((c) => JSON.parse(c.body).filters.recipient_search_text.length <= 8));
  assert.ok(usa.every((c) => c.url === "https://api.usaspending.gov/api/v2/search/spending_by_award/"));

  const prices = await kv<{ day: string; rows: Record<string, { base: { day: string; close: number } | null; last: { close: number } | null }> }>(sql, S.PRICES_KEY);
  assert.equal(prices?.day, "2026-12-08");
  // Lithium Americas' first action is the DOE loan of 12 Mar 2024: a close inside the history.
  assert.equal(prices?.rows.LAC.base?.day, "2024-03-12");
  // MP Materials' first action (2020) is older than five years of history: no base, never a made-up one.
  assert.equal(prices?.rows.MP.base, null);
  assert.ok(prices?.rows.MP.last);

  const view = await S.loadStrategicView(sql);
  assert.deepEqual(Object.keys(view.awards.byTicker), ["UAMY"]);
  assert.equal(view.awards.byTicker.UAMY[0].id, "CONT_AWD_TEST_NEW");
  assert.equal(view.awards.note, null);
  assert.ok(view.prices?.rows.LAC);
  assert.ok(Object.keys(view.caps).length > 0, "market values from the built lists");

  const again = await S.collectStrategic(sql, { now: NOW + 60_000, spark: fakeSpark(sparkCalls), fetch: fakeUsaSpending(usa) });
  assert.match(again, /prices up to date/);
  assert.equal(usa.length, 3 * perGroup, "no second USAspending read within the day");
});

test("a Yahoo refusal pauses prices for a day without stopping the award check", async () => {
  const sql = await migratedDb();
  const usa: Array<{ url: string; body: string }> = [];
  let asked = 0;
  const refusing = async () => {
    asked++;
    throw new EB.Refused("query1.finance.yahoo.com", 429);
  };
  const first = await S.collectStrategic(sql, { now: NOW, spark: refusing, fetch: fakeUsaSpending(usa) });
  assert.match(first, /prices refused by Yahoo \(429\); paused for a day/);
  assert.match(first, /awards checked/);
  assert.equal(asked, 1, "stops at the first refusal");
  const second = await S.collectStrategic(sql, { now: NOW + 3_600_000, spark: refusing, fetch: fakeUsaSpending(usa) });
  assert.match(second, /prices paused/);
  assert.equal(asked, 1, "no new Yahoo request while paused");
});

test("a USAspending refusal is kept and the page says the check waits", async () => {
  const sql = await migratedDb();
  const usa: Array<{ url: string; body: string }> = [];
  const note = await S.collectStrategic(sql, { now: Date.now(), spark: fakeSpark([]), fetch: fakeUsaSpending(usa, 403) });
  assert.equal(usa.length, 1, "stops at the first refusal; no other host tried");
  assert.match(note, /awards: /);
  const view = await S.loadStrategicView(sql);
  assert.deepEqual(view.awards.byTicker, {});
  assert.match(view.awards.note ?? "", /turned a request down|has not run/);
});

test("an empty store reads as nothing yet, never an error", async () => {
  const sql = await migratedDb();
  const view = await S.loadStrategicView(sql);
  assert.equal(view.prices, null);
  assert.equal(view.awards.note, "The daily award check has not run yet.");
});

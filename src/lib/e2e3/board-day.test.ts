// e2e3 (e2e2's ranked item 1): the board's day on New York's date, the mail's day across that change, and "signals
// today" re-reading when the board's tested firings change. No network.
//   node --experimental-strip-types --test src/lib/e2e3/board-day.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { aliasImports, migratedDb } from "../test-pglite.ts";

aliasImports();
const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("the board's day is New York's date (before: 01:00Z on Dec 26 read 2026-12-26, the evening of Dec 25 in New York)", async () => {
  const { boardDayOf } = await import("./board-day.ts");
  assert.equal(boardDayOf(Date.parse("2026-12-26T01:00:00Z")), "2026-12-25");
  assert.equal(boardDayOf(Date.parse("2026-12-25T15:00:00Z")), "2026-12-25");
  assert.equal(boardDayOf(Date.parse("2027-07-01T03:30:00Z")), "2027-06-30", "summer: 11:30 pm New York");
  const board = src("board.server.ts");
  const compute = board.slice(board.indexOf("export async function computeBoard"), board.indexOf("/** The Sentiment builder's"));
  const collect = board.slice(board.indexOf("export async function collectBoard"), board.indexOf("// ------------------------------------------------------------------ page reads"));
  for (const part of [compute, collect]) {
    assert.match(part, /boardDayOf\(now\.getTime\(\)\)/);
    assert.doesNotMatch(part, /now\.toISOString\(\)\.slice\(0, 10\)/);
  }
});

test("alert mail across the change of day: ids mailed under the UTC date ahead still count", async () => {
  const { notifyAlerts, SENT_KEY } = await import("../alerts-notify.server.ts");
  const sql = await migratedDb();
  const env = { RESEND_API_KEY: "test-key", ALERT_EMAIL: "to@example.test", ALERT_FROM: "from@example.test", ALERT_SYMBOLS: "AAPL" };
  const id = "2026-12-25|move|AAPL";
  await sql`insert into kv (key, value, at) values (${SENT_KEY}, ${JSON.stringify({ day: "2026-12-26", ids: [id] })}::jsonb, now())`;
  let calls = 0;
  const store = { day: "2026-12-25", events: [{ id, day: "2026-12-25", kind: "move" as const, symbol: "AAPL", title: "AAPL rose +12.0% in a day", body: "x" }] };
  assert.equal(await notifyAlerts(sql, store, env, async () => (calls++, { status: 200 })), "no new alert mail");
  assert.equal(calls, 0);
});

test("signals today re-reads when the board's tested firings change, not only when its UTC date does", async () => {
  const { boardFiredKey } = await import("../signals/today.server.ts");
  const { BOARD_MARKET_RULES } = await import("../signals/records.ts");
  const rule = BOARD_MARKET_RULES[0];
  const a = boardFiredKey({ signals: [{ id: rule, firings: [{ symbol: "AAA" }] }, { id: "not-a-market-rule", firings: [{ symbol: "ZZZ" }] }] });
  const b = boardFiredKey({ signals: [{ id: rule, firings: [{ symbol: "BBB" }, { symbol: "AAA" }] }] });
  assert.equal(a, `${rule}:AAA`);
  assert.equal(b, `${rule}:AAA,${rule}:BBB`);
  assert.notEqual(a, b);
  assert.equal(boardFiredKey(null), "");
  assert.match(src("signals/today.server.ts"), /const sameBoard = had\?\.boardFired != null \? had\.boardFired === fired/);
});

test("Today's empty windows card says when the closes behind it were not read (before: 'No tested signal has an open window right now' either way)", async () => {
  const { windowsEmptyText } = await import("./windows-empty.ts");
  assert.equal(windowsEmptyText({ notes: [] }), "No tested signal has an open window right now.");
  assert.equal(windowsEmptyText({ notes: ["3 named but not opened (x)"] }), "No tested signal has an open window right now.");
  assert.match(windowsEmptyText({ notes: ["query1.finance.yahoo.com refused (429); not asked again by this step for a day"] }), /closes were not all read \(query1\.finance\.yahoo\.com refused \(429\)/);
  assert.match(windowsEmptyText({ notes: ["a batch of closes could not be read"] }), /a window may be missing/);
});

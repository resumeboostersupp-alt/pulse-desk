// The nightly reconciliation (pipeline4): the same figure across the stores and tabs that keep it, and against a second
// stored source, each within a stated tolerance. First the real disagreement it exists for (issue #5: the board and the
// overnight backdrop gave Hang Seng +0.61% and +0.23% for 2026-12-18), and the fix, then the store against PGlite.
//
//   node --experimental-strip-types --test src/lib/reconcile/reconcile.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { backdropOf } from "../after-hours.ts";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { TOLERANCE, bySubject, reconcileKind, reconcileSentence, spreadOf, symbolKey } from "./reconcile.ts";

aliasImports();

// The stored live checks: Thursday 2026-12-17 (run 50133278711) and Friday 2026-12-18 (run 50614144556), the board's
// closes after each session; the backdrop's +0.23% / +0.48% / +0.40% from issue #5.
const THU = { "^HSI": 21872.67, "^GDAXI": 25175.51, "^STOXX50E": 6051.28 };
const FRI = { "^HSI": 22006.64, "^GDAXI": 25464.88, "^STOXX50E": 6120.59 };
const BACKDROP_WAS = { "^HSI": 0.0023, "^GDAXI": 0.0048, "^STOXX50E": 0.004 };
const BOARD = { "^HSI": 0.0061, "^GDAXI": 0.0115, "^STOXX50E": 0.0115 };

test("issue #5: the board's day change is Friday's close over Thursday's stored close; the backdrop's two-day bars were not", () => {
  for (const id of Object.keys(THU) as Array<keyof typeof THU>) {
    const truth = FRI[id] / THU[id] - 1;
    assert.ok(Math.abs(truth - BOARD[id]) < 0.0001, `${id}: the board's ${BOARD[id]} is the stored closes' ${truth.toFixed(4)}`);
    assert.ok(Math.abs(truth - BACKDROP_WAS[id]) > 0.003, `${id}: the backdrop's ${BACKDROP_WAS[id]} is not`);
  }
  // The reconciliation names it: the two copies of one session's change, 0.38 points apart against a 0.3-point limit.
  const r = reconcileKind("index-day-change", [{ subject: "^HSI", day: "2026-12-18", copies: [{ where: "board", value: BOARD["^HSI"] }, { where: "overnight backdrop", value: BACKDROP_WAS["^HSI"] }] }]);
  assert.equal(r.apart, 1);
  assert.ok(Math.abs(r.top[0].spread - 0.0038) < 1e-9);
});

test("the fix: the backdrop's day change reads the one-session answer's previous close (the board's base) before the two-day bars", () => {
  const t = (iso: string) => Date.parse(iso) / 1000;
  // The two-day answer: Thursday's bars end at 21,956 (not the official 21,872.67 close), then Friday's session.
  const twoDay = {
    meta: { regularMarketPrice: FRI["^HSI"], regularMarketTime: t("2026-12-18T08:09:00Z"), chartPreviousClose: 21700 },
    timestamp: [t("2026-12-17T07:55:00Z"), t("2026-12-18T01:30:00Z"), t("2026-12-18T03:00:00Z"), t("2026-12-18T04:30:00Z"), t("2026-12-18T06:00:00Z"), t("2026-12-18T07:55:00Z")],
    indicators: { quote: [{ close: [21956, 21990, 22010, 21980, 22000, FRI["^HSI"]] }] },
  };
  const now = Date.parse("2026-12-18T13:00:00Z");
  const before = backdropOf("^HSI", "Hang Seng", "day change", twoDay, "2026-12-17", now);
  assert.ok(Math.abs(before.move! - 0.0023) < 0.0001, `the two-day bars alone: ${before.move}`);
  const oneDay = { meta: { regularMarketPrice: FRI["^HSI"], regularMarketTime: t("2026-12-18T08:09:00Z"), chartPreviousClose: THU["^HSI"] } };
  const after = backdropOf("^HSI", "Hang Seng", "day change", twoDay, "2026-12-17", now, oneDay);
  assert.equal(after.ref, THU["^HSI"]);
  assert.ok(Math.abs(after.move! - BOARD["^HSI"]) < 0.0001, `with the one-session read: ${after.move}`);
  // A one-session answer with no previous close falls back to the bars, as before.
  assert.equal(backdropOf("^HSI", "Hang Seng", "day change", twoDay, "2026-12-17", now, { meta: { regularMarketPrice: 1 } }).ref, before.ref);
  // "Since 16:00" lines never read it.
  assert.equal(backdropOf("ES=F", "S&P futures", "since 16:00", null, "2026-12-17", now, oneDay).ref, null);
});

test("tolerances: closes by share, changes by points; float noise at the limit is not a disagreement", () => {
  assert.equal(TOLERANCE.close.rel, 0.005);
  assert.ok(Math.abs(spreadOf("close", [{ where: "a", value: 100 }, { where: "b", value: 101 }]) - 1 / 101) < 1e-12);
  assert.ok(Math.abs(spreadOf("day-change", [{ where: "a", value: 0.01 }, { where: "b", value: 0.015 }]) - 0.005) < 1e-12);
  const subjects = bySubject("2026-12-18", [
    { where: "x", values: new Map([["AAA", 100], ["BBB", 50], ["CCC", 10]]) },
    { where: "y", values: new Map([["AAA", 100.4], ["BBB", 55]]) },
  ]);
  const r = reconcileKind("close", subjects);
  assert.equal(r.compared, 2, "CCC has one copy");
  assert.deepEqual(r.top.map((a) => a.subject), ["BBB"]);
  assert.equal(reconcileKind("day-change", [{ subject: "Z", day: null, copies: [{ where: "a", value: 0.01 }, { where: "b", value: 0.013 }] }]).apart, 0, "exactly 0.3 points is within");
  assert.equal(symbolKey("brk.b"), "BRK-B");
  assert.match(reconcileSentence(null), /No reconciliation stored yet/);
});

test("the store: every copy of a close and a day change across the stores, the second source, the index changes; kept in kv for Data status", async () => {
  const sql = await migratedDb();
  const { runReconcile, loadReconcile, RECONCILE_KEY } = await import("./reconcile.server.ts");
  const { KINDS: PAGE_KINDS } = await import("../pipeline7/pages.server.ts");
  const day = "2026-12-18";
  const put = (key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = now()`;
  await put("day-quotes", { day, rows: { AAPL: [250, 248, 1e7], "BRK-B": [500, 500, 1e5], KO: [70, 69.3, 1e6] } });
  await sql`insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63) values ('AAPL', ${day}::date, 250, ${250 / 248 - 1}, 0, 0, 0, false, false, false, false), ('KO', ${day}::date, 70, 0.03, 0, 0, 0, false, false, false, false)`;
  await sql`insert into closes_daily (symbol, day, close) values ('AAPL', ${day}::date, 250.2), ('BRK-B', ${day}::date, 500)`;
  // Marketstack keeps BRK.B; its close is 2% off Yahoo's: a second-source disagreement.
  await sql`insert into marketstack_eod (symbol, day, close) values ('BRK.B', ${day}::date, 510), ('AAPL', ${day}::date, 250.1)`;
  await put("board-quotes:v1:all", { at: Date.parse("2026-12-18T13:00:00Z"), rows: [{ id: "^HSI", symbol: "^HSI", price: FRI["^HSI"], change: BOARD["^HSI"], asOf: Date.parse("2026-12-18T08:09:00Z") }] });
  await put("after-hours-scan", { backdrop: [{ id: "^HSI", move: BACKDROP_WAS["^HSI"], lastAt: Date.parse("2026-12-18T08:09:00Z") }] });
  const v = await runReconcile(sql, Date.parse("2026-12-19T06:33:00Z"));
  const k = Object.fromEntries(v.kinds.map((x) => [x.kind, x]));
  assert.equal(k.close.compared, 3, "AAPL, BRK-B and KO have two or more copies");
  assert.equal(k.close.apart, 0, "250 and 250.2 agree within 0.5%");
  assert.deepEqual(k["day-change"].top.map((a) => a.subject), ["KO"], "KO: 1.01% on the day's closes, 3% on the scan");
  assert.deepEqual(k["close-second-source"].top.map((a) => [a.subject, a.copies.map((c) => c.value)]), [["BRK-B", [500, 510]]]);
  assert.deepEqual(k["index-day-change"].top.map((a) => a.subject), ["^HSI"]);
  assert.deepEqual((await loadReconcile(sql))?.kinds.map((x) => x.kind), ["close", "day-change", "close-second-source", "index-day-change", "coin-close-second-source", "fx-second-source", "futures-second-source", "dividend-amount", ...PAGE_KINDS]);
  assert.match(reconcileSentence(await loadReconcile(sql)), /apart past their tolerance/);
  assert.equal(RECONCILE_KEY, "reconcile:v1");
});

test("like with like: the backdrop's futures and coins run since 16:00, so only its day-change lines meet the board (tabs19)", async () => {
  const { indexChanges } = await import("./reconcile.server.ts");
  // The first nightly run (2026-12-20, day 2026-12-18): NQ=F +2.67% on the board (from the previous settle) against
  // -0.01% in the backdrop (since Friday's 16:00), and ^HSI +0.61% against the pre-fix +0.23%.
  const at = Date.UTC(2026, 11, 18, 21, 0);
  const board = { at, rows: [
    { id: "NQ=F", change: 0.02674748728809684, asOf: at },
    { id: "BTC-USD", change: 0.01, asOf: at },
    { id: "^HSI", change: 0.006123615282978223, asOf: at },
  ] };
  const stored = { backdrop: [
    { id: "NQ=F", move: -0.0001421969427657377, lastAt: at, basis: "since 16:00" },
    { id: "BTC-USD", move: 0.002, lastAt: at, basis: "since 16:00" },
    { id: "^HSI", move: 0.0022699118268600937, lastAt: at, basis: "day change" },
  ] };
  assert.deepEqual(indexChanges(board, stored).map((s) => s.subject), ["^HSI"]);
  // An older stored copy without its basis: the basis comes from the backdrop's own list.
  const old = { backdrop: stored.backdrop.map(({ basis: _b, ...rest }) => rest) };
  assert.deepEqual(indexChanges(board, old).map((s) => s.subject), ["^HSI"]);
  // Once the fixed after-hours step writes a backdrop on the board's base, HSI agrees.
  const fixed = { backdrop: [{ id: "^HSI", move: 22006.64 / 21872.67 - 1, lastAt: at, basis: "day change" }] };
  assert.equal(reconcileKind("index-day-change", indexChanges(board, fixed)).apart, 0);
});

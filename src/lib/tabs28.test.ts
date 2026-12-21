// tabs28: every tab, next round (run by scripts/tabs28-suite.test.mjs).
import { aliasImports, migratedDb } from "./test-pglite.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { LOOK_GAP_MS, nextLook, readLook } from "./last-look.ts";
import { pairAt, sinceView, starredChanges } from "./what-changed.ts";

aliasImports();
const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const comp = (p: string) => read(`src/components/${p}`);
const H = 3600_000;

test("last look: none on a first visit, the same look across a reload, a new one after an hour away", () => {
  const T = Date.parse("2026-12-21T12:00:00Z");
  const first = nextLook(readLook(null), T);
  assert.deepEqual(first, { prev: null, seen: T });
  const reload = nextLook(readLook(JSON.stringify(first)), T + 5 * 60_000);
  assert.deepEqual(reload, { prev: null, seen: T + 5 * 60_000 }, "a reload is not a look before this one");
  const back = nextLook(reload, T + 20 * H);
  assert.deepEqual(back, { prev: reload.seen, seen: T + 20 * H });
  assert.deepEqual(nextLook(back, T + 20 * H + LOOK_GAP_MS), { prev: reload.seen, seen: T + 20 * H + LOOK_GAP_MS }, "the comparison holds while the page stays open");
  assert.deepEqual(nextLook({ prev: 5, seen: T + H }, T), { prev: null, seen: T }, "a time in the future is dropped");
  for (const bad of ["", "x", "[]", '{"seen":"1"}', '{"seen":-4}']) assert.equal(readLook(bad), null, bad);
});

test("the pair of snapshots: the newest, and the newest written by the look", () => {
  const slots = [{ slot: "2026-12-17", madeAt: 10 }, { slot: "2026-12-18", madeAt: 20 }, { slot: "2026-12-16", madeAt: 5 }];
  assert.deepEqual(pairAt(slots, 12), { now: "2026-12-18", prev: "2026-12-17" });
  assert.deepEqual(pairAt(slots, 20), { now: "2026-12-18", prev: "2026-12-18" });
  assert.deepEqual(pairAt(slots, 4), { now: "2026-12-18", prev: null }, "nothing was written before the look");
  assert.deepEqual(pairAt([], 4), { now: null, prev: null });
});

test("starred markets: a turned reading first, then the larger move; a missing close gives no move", () => {
  const row = (symbol: string, reading: string, wasReading: string | null, close: number | null, wasClose: number | null) => ({ symbol, title: symbol, reading, wasReading, close, closeDay: "2026-12-18", wasClose, wasDay: "2026-12-16" });
  const g = starredChanges([row("UP", "watch", "watch", 11, 10), row("TURN", "leans up", "watch", null, 10), row("SAME", "watch", "watch", null, null), row("NEW", "watch", null, 5, null)], { now: "2026-12-18", prev: "2026-12-16" }, 4);
  assert.deepEqual(g.items.map((i) => [i.key, i.text]), [
    ["TURN", 'Reading now "leans up", was "watch".'],
    ["UP", 'Reading still "watch"; closed 10.00 on 2026-12-16, 11.00 on 2026-12-18 (+10.0%).'],
  ]);
  assert.match(starredChanges([], { now: null, prev: null }, 0).empty!, /^Star a market/);
});

test("changedSince reads only stored rows: each list from the look's own snapshot, and quiet lists are named", async () => {
  const W = await import("./what-changed.server.ts");
  const today = await import("./signals/today.server.ts");
  const grade = await import("./signals/grade.server.ts");
  assert.deepEqual([W.DAY_KIND, W.ASSETS_KIND], [today.DAY_KIND, grade.ASSETS_KIND]);
  const { packLeans } = await import("./evidence.ts");
  const sql = await migratedDb();
  const est = (kind: string, subject: string, slot: string, made: string, quoted: number | null, detail: unknown) => sql.query(`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail) values ($1, $2, $3, $4::timestamptz, now(), $5, $6::jsonb)`, [kind, subject, slot, made, quoted, JSON.stringify(detail)]);
  const quiet = packLeans(["up", "quiet", "quiet", "quiet", "quiet", "quiet"]);
  const loud = packLeans(["up", "up", "up", "quiet", "quiet", "quiet"]);
  // Three sessions: the look fell after the 16th was written and before the 17th was.
  for (const [day, made, close, r] of [["2026-12-15", "2026-12-15T22:00:00Z", 9, "none"], ["2026-12-16", "2026-12-16T22:00:00Z", 10, "watch"], ["2026-12-17", "2026-12-17T22:00:00Z", 11, "watch"], ["2026-12-18", "2026-12-18T22:00:00Z", 24, "buy"]] as const) {
    await est("signals1-day", "stocks", day, made, 1, { rows: [["AAA", r, 0.5, close], ["ZZZ", "none", 0, 1]] });
    await est("signals1-assets-day", "assets", day, made, null, { rows: [{ s: "BTC-USD", r: "watch", close: close * 1000, day }, { s: "GC=F", r: "none", close: 4000, day }] });
    await est("confluence-day", "stocks", day, made, 1, { rows: [["AAA", day === "2026-12-18" ? loud : quiet]] });
    await est("crowd", "KX-1", day, made, day < "2026-12-17" ? 0.3 : 0.6, { group: "Economy", title: "Fed", label: "Cut" });
    // A 2-for-1 split on the 18th: the stored factor halves the closes before it.
    await sql.query(`insert into closes_daily (symbol, day, close, adj_factor) values ('AAA', $1::date, $2, $3)`, [day, day === "2026-12-18" ? 12 : close * 2, day === "2026-12-18" ? 1 : 0.5]);
    await sql.query(`insert into screen_days (symbol, day, close, ret1, ret5, ret20, surge, plunge, high63, low63) values ('AAA', $1::date, $2, 0.1, 0, 0, $3, false, false, false)`, [day, close, day === "2026-12-18"]);
  }
  await est("pick", "stocks:AAA", "2026-12", "2026-12-01T00:00:00Z", null, { section: "stocks", rank: 1, id: "AAA" });
  await sql.query(`insert into congress_filings (doc_id, year, filer_last, filer_first, state_dst, filing_date, status, read_at) values ('d1', 2026, 'One', 'M', 'CA1', '2026-12-16', 'text', '2026-12-17T10:00:00Z'), ('d2', 2026, 'Two', 'M', 'CA2', '2026-12-16', 'text', '2026-12-16T10:00:00Z')`);
  await sql.query(`insert into congress_trades (doc_id, n, filer, state_dst, filing_date, owner, asset, ticker, asset_type, tx, amount) values ('d1', 1, 'M One', 'CA1', '2026-12-16', 'self', 'A', 'AAA', 'stock', 'buy', '$1'), ('d2', 1, 'M Two', 'CA2', '2026-12-16', 'self', 'A', 'BBB', 'stock', 'buy', '$1')`);

  const NOW = Date.parse("2026-12-19T12:00:00Z");
  const look = Date.parse("2026-12-17T08:07:00Z");
  const w = await W.changedSince(sql, look, ["aaa", "BTC-USD", "GC=F"], NOW);
  assert.deepEqual([w.notes, w.since, w.day, w.prevDay], [[], new Date(look).toISOString(), "2026-12-18", "2026-12-16"]);
  const by = Object.fromEntries(w.groups.map((g) => [g.id, g]));
  assert.deepEqual(w.groups.map((g) => g.id), ["starred", "price", "evidence", "bets", "filings"], "only the lists that changed");
  assert.deepEqual(by.starred.items.map((i) => i.text), [
    'Reading now "leans up", was "watch"; closed 10.00 on 2026-12-16, 12.00 on 2026-12-18 (+20.0%).',
    'Reading still "watch"; closed 10,000.00 on 2026-12-16, 24,000.00 on 2026-12-18 (+140.0%).',
  ], "the split is not a move, and a future's two closes are not compared");
  assert.deepEqual(by.bets.items.map((i) => i.text), ["30% to 60% (+30 points)."]);
  assert.deepEqual(by.filings.items.map((i) => i.key), ["AAA"], "a report read before the look is not new");
  assert.equal(w.quiet, "No change in the pick lists, registered tests, commodity supply levels.");
  assert.equal(w.headline, "2 in your starred markets, 1 in price flags, 1 in the evidence families, 1 in bet prices, 1 in House filings.");

  const after = await W.changedSince(sql, Date.parse("2026-12-19T08:00:00Z"), ["AAA"], NOW);
  assert.deepEqual([after.groups, after.headline, after.quiet], [[], "Nothing the site keeps has changed.", null], "nothing written since: nothing shown");
  const before = await W.changedSince(sql, Date.parse("2026-11-01T00:00:00Z"), ["AAA"], NOW);
  assert.ok(!before.groups.some((g) => ["starred", "price", "evidence", "bets"].includes(g.id)), "no snapshot from before the look: no comparison is made up");
});

test("an empty answer names no quiet list, and a first visit says what the next one will show", () => {
  assert.equal(sinceView([], 0, "2026-12-21T00:00:00Z", { day: null, prevDay: null }, []).quiet, null);
  const c = comp("what-changed.tsx");
  assert.match(c, /look == null \? "From your next visit this compares with your last look\. The time of a look is kept in this browser only\."/);
  assert.match(c, /readWithin\(readSince\(/, "the read ends under the page's deadline");
  assert.match(read("src/lib/what-changed.functions.ts"), /loadChangedSince = createServerFn\(\{ method: "POST" \}\)/, "the time and the starred list go in the body, not the address");
});

test("a stock page asks once for what two of its cards read", () => {
  for (const f of ["ticker-header.tsx", "company-fundamentals.tsx"]) assert.match(comp(f), /sharedPageRead\(`fundamentals:/, f);
  assert.equal(comp("stock-facts.tsx").match(/sharedPageRead\(`stock-facts:/g)?.length, 2);
  assert.match(comp("options-unusual.tsx"), /sharedPageRead\(`options-card:\$\{symbol\}`/);
  for (const f of ["desk.tsx", "drivers-panel.tsx"]) assert.match(comp(f), /sharedPageRead\("macro-readings"/, f);
});

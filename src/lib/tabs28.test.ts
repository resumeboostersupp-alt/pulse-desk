// tabs28: every tab, next round (run by scripts/tabs28-suite.test.mjs).
import { aliasImports, migratedDb, storeShownBuys } from "./test-pglite.ts";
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

  await storeShownBuys(sql, "2026-12-18", ["AAA"]);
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
  for (const f of ["ticker-header.tsx", "company-fundamentals-body.tsx"]) assert.match(comp(f), /sharedPageRead\(`fundamentals:/, f);
  assert.equal(comp("stock-facts.tsx").match(/sharedPageRead\(`stock-facts:/g)?.length, 2);
  assert.match(comp("options-unusual.tsx"), /sharedPageRead\(`options-card:\$\{symbol\}`/);
  for (const f of ["desk.tsx", "drivers-panel.tsx"]) assert.match(comp(f), /sharedPageRead\("macro-readings"/, f);
});

test("a phone starts a stock page's long lists with their first rows, and every cut list says how many it holds", () => {
  const saying = comp("saying-block.tsx");
  for (const [list, noun] of [["e.blend.parts", "expert readings"], ["e.analysts", "analyst actions"], ["e.company", "company releases"], ["m.picks", "stories"]]) {
    assert.ok(saying.includes(`<PhoneList first={2} total={${list}.length} noun="${noun}"`), noun);
  }
  assert.match(comp("evidence-block.tsx"), /<PhoneList first=\{3\} total=\{families\.length\} noun="kinds of evidence"/);
  assert.match(comp("evidence-block.tsx"), /filter\(\(f\) => !idle\(f\)\), \.\.\.view\.families\.filter\(idle\)/, "the families that show something are the ones a phone sees first");
  assert.match(comp("catalyst-id-chips.tsx"), /total=\{Math\.min\(ids\.events\.length, 8\)\} noun="catalysts"/, "the count is of the rows drawn");
  assert.match(comp("heading-block.tsx"), /sm:hidden">: \{regime\.state\} as of \{regime\.day\}/, "the state's word stays in view when its explanation is folded");
});

test("Dividends holds the place of its row of sections from the first paint", () => {
  assert.match(comp("ui/page-sections.tsx"), /LONG_IN_FULL[^\n]*"dividends"/);
});

test("a payer's yield against its own last five year-ends: only years with both figures, and none made up", async () => {
  const { yieldAgainstOwnYears } = await import("./dividend-own-years.ts");
  const years = [2019, 2021, 2022, 2023, 2024, 2025, 2026].map((year) => ({ year, rate: year === 2023 ? 0 : 2 }));
  const ends = [2019, 2021, 2022, 2023, 2024, 2025].map((year) => ({ year, close: year === 2019 ? 10 : year === 2022 ? 50 : 100 }));
  assert.deepEqual(yieldAgainstOwnYears(0.03, years, ends, 2026), {
    lo: 0.02, hi: 0.04, years: 4, from: 2021, to: 2025, words: "higher than at 3 of its last 4 year-ends (2.0% to 4.0%, 2021 to 2025)",
  }, "2019 is too old, 2023 paid nothing, 2026 is not over");
  assert.match(yieldAgainstOwnYears(0.05, years, ends, 2026)!.words, /^higher than at any/);
  assert.match(yieldAgainstOwnYears(0.01, years, ends, 2026)!.words, /^lower than at any/);
  assert.equal(yieldAgainstOwnYears(null, years, ends, 2026), null);
  assert.equal(yieldAgainstOwnYears(0.05, years.slice(-3), ends, 2026), null, "two years are not a range");
});

test("an index never opens as a stock, whatever its address says; a stock and an explicit other kind still do as asked", async () => {
  const { askedKind, askedMarket } = await import("./market-address.ts");
  assert.equal(askedKind("^GSPC", "equity"), "futures");
  assert.equal(askedKind("SPY", "equity"), "equity");
  assert.equal(askedKind("AAPL", null), "equity");
  assert.equal(askedKind("BTC-USD", "crypto"), "crypto");
  assert.equal(askedMarket("?tab=markets&s=%5EGSPC&k=equity")?.kind, "futures");
  assert.match(comp("desk.tsx"), /const k = askedKind\(id, kind\);/);
});

test("the question list says a verdict is being read and holds its badge's place until it lands", () => {
  const b = comp("bets.tsx");
  assert.match(b, /if \(page\.marksPending && page\.rows\.length\)/);
  assert.match(b, /data-verdict-pending>Reading the verdict…/);
  assert.match(b, /aria-hidden="true" className="invisible shrink-0/);
});

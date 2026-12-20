// Insights round, stage C (2026-12-12): "What changed" on Today and the collector's verdict snapshot.
//
//   node --experimental-strip-types --test src/lib/what-changed.test.ts
import { closeAfter } from "./test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { betChanges, changedHeadline, evidenceChanges, filingChanges, pickChanges, priceChanges, testChanges, verdictFlips, MIN_BET_MOVE, TOP_N, type FlagRow, type PickSnapRow } from "./what-changed.ts";
import { clearWhatChangedCache, runVerdictSnapshot, whatChanged, SNAPSHOT_EVERY_MS, VERDICT_FLIPS_KEY } from "./what-changed.server.ts";
import { packLeans, CONFLUENCE_ID, type Lean } from "./evidence.ts";
import { STEP_PLAN } from "./jobs/lanes.ts";
import type { RegisterEntry } from "./test-ledger.ts";

const register = (JSON.parse(readFileSync(new URL("../../research/register.json", import.meta.url), "utf8")) as { entries: RegisterEntry[] }).entries;
const L = (...l: Lean[]) => packLeans(l);
const NOW = Date.parse("2026-12-15T12:00:00Z");

test("evidence: newly three active, or newly agreeing; one session says the comparison starts next", () => {
  assert.match(evidenceChanges(null, null).empty!, /No session/);
  assert.equal(evidenceChanges({ day: "2026-12-11", rows: [] }, null).empty, "One session is written (2026-12-11). The comparison starts with the next.");
  const prev = { day: "2026-12-11", rows: [["AAA", L("up", "quiet", "quiet", "quiet", "quiet", "quiet")], ["BBB", L("up", "up", "up", "quiet", "quiet", "quiet")], ["CCC", L("up", "down", "quiet", "quiet", "quiet", "quiet")]] as Array<[string, string]> };
  const now = { day: "2026-12-14", rows: [["AAA", L("up", "up", "up", "quiet", "quiet", "quiet")], ["BBB", L("up", "up", "up", "quiet", "quiet", "quiet")], ["CCC", L("down", "down", "quiet", "quiet", "quiet", "quiet")], ["DDD", L("quiet", "quiet", "down", "quiet", "quiet", "unread")]] as Array<[string, string]> };
  const g = evidenceChanges(now, prev);
  assert.equal(g.span, "2026-12-11 to 2026-12-14");
  assert.deepEqual(g.items.map((i) => i.key), ["AAA", "CCC"], "BBB did not change; one family alone (DDD) is not an agreement");
  assert.equal(g.items[0].text, "3 families active (was 1); 3 point up, none the other way (new).");
  assert.equal(g.items[1].text, "2 families active; 2 point down, none the other way (new).");
  assert.deepEqual([g.items[0].tone, g.items[1].tone, g.items[0].link.symbol, g.testId], ["up", "down", "AAA", CONFLUENCE_ID]);
  assert.match(g.standing, /^Untested/);
});

test("price: only flags that were not there the session before, largest day move first", () => {
  const f = (o: Partial<FlagRow["now"]>) => ({ surge: false, plunge: false, high63: false, low63: false, ...o });
  const rows: FlagRow[] = [
    { symbol: "OLD", ret1: 0.2, now: f({ high63: true }), prev: f({ high63: true }) },
    { symbol: "NEWHI", ret1: 0.03, now: f({ high63: true }), prev: f({}) },
    { symbol: "CRASH", ret1: -0.31, now: f({ plunge: true, low63: true }), prev: null },
    { symbol: "BOTH", ret1: 0.01, now: f({ surge: true, low63: true }), prev: f({}) },
  ];
  const g = priceChanges(rows, "2026-12-14", "2026-12-11");
  assert.deepEqual(g.items.map((i) => [i.key, i.tone]), [["CRASH", "down"], ["NEWHI", "up"], ["BOTH", "muted"]]);
  assert.equal(g.items[0].text, "An unusually large one-day fall and a new 63-session low (−31.0% on the day).");
  assert.equal(g.total, 3);
  assert.match(g.standing, /did not pass/);
  assert.ok(register.some((e) => e.id === g.testId));
  assert.match(priceChanges([], "2026-12-14", null).empty!, /fewer than two sessions/);
});

test("picks: new names, rank moves of two or more, and names that left, per list's own two snapshots", () => {
  const p = (section: PickSnapRow["section"], slot: string, key: string, rank: number): PickSnapRow => ({ section, slot, key, rank, label: key });
  const rows = [p("movers", "2026-12-11", "AAA", 1), p("movers", "2026-12-11", "BBB", 2), p("movers", "2026-12-11", "CCC", 5), p("movers", "2026-12-14", "CCC", 1), p("movers", "2026-12-14", "AAA", 2), p("movers", "2026-12-14", "ZZZ", 3), p("stocks", "2026-11", "MSFT", 1)];
  const g = pickChanges(rows);
  assert.deepEqual(g.items.map((i) => i.text), ["New on Big movers to watch at rank 3.", "No longer on Big movers to watch (was rank 2).", "Big movers to watch: rank 5 to 1."]);
  assert.equal(g.items[0].link.symbol, "ZZZ");
  assert.match(g.span!, /Big movers to watch: 2026-12-11 to 2026-12-14/);
  assert.match(pickChanges([p("stocks", "2026-11", "MSFT", 1)]).empty!, /fewer than two written lists/);
  assert.match(g.standing, /not a recommendation/);
});

test("bets: moves of five points or more, largest first, labelled as the market's price", () => {
  const g = betChanges([
    { ticker: "A", now: 0.62, prev: 0.4, group: "Economy", title: "Fed in January", label: "Cut" },
    { ticker: "B", now: 0.5, prev: 0.52, group: "Politics", title: "x", label: "y" },
    { ticker: "C", now: 0.1, prev: 0.4, group: null, title: null, label: null },
  ], "2026-12-14", "2026-12-13");
  assert.deepEqual(g.items.map((i) => i.key), ["C", "A"]);
  assert.equal(g.items[1].title, "Fed in January: Cut");
  assert.equal(g.items[1].text, "40% to 62% (+22 points).");
  assert.deepEqual([g.items[1].link.tab, g.items[0].link.tab], ["econ", "bets"]);
  assert.equal(MIN_BET_MOVE, 0.05);
  assert.match(g.standing, /not the site's forecast/);
});

test("filings and tests: counts since the session before; a first snapshot records no change", () => {
  const g = filingChanges([{ ticker: "NVDA", trades: 4, members: 3, buys: 1, sells: 3, newest: "2026-12-12" }, { ticker: "AAPL", trades: 9, members: 1, buys: 9, sells: 0, newest: "2026-12-12" }], "2026-12-11");
  assert.deepEqual(g.items.map((i) => i.key), ["NVDA", "AAPL"], "more members first");
  assert.equal(g.items[0].text, "4 trades by 3 members (1 purchase, 3 sales), newest filed 2026-12-12.");
  assert.match(g.standing, /did not pass/);
  assert.ok(register.some((e) => e.id === g.testId));

  assert.deepEqual(verdictFlips(null, { a: "passed" }, "t"), []);
  const flips = verdictFlips({ at: "2026-12-14T00:00:00.000Z", verdicts: { a: "running", b: "passed" } }, { a: "did not pass", b: "passed", c: "not yet run" }, "2026-12-15T06:00:00.000Z");
  assert.deepEqual(flips.map((f) => [f.id, f.from, f.to]), [["a", "running", "did not pass"], ["c", null, "not yet run"]]);
  const t = testChanges([...flips, { id: "old", from: "running", to: "passed", at: "2026-11-01T00:00:00.000Z" }], "2026-12-15T06:00:00.000Z", NOW, { a: "A named test" });
  assert.deepEqual(t.items.map((i) => [i.title, i.text, i.link.test]), [["A named test", 'Verdict changed from "running" to "did not pass" (seen 2026-12-15).', "a"], ["c", "Newly registered: not yet run.", "c"]]);
  assert.match(testChanges([], null, NOW).empty!, /No snapshot/);
  assert.equal(changedHeadline([g, t], "2026-12-14", "2026-12-11"), "Since the 2026-12-11 session: 2 stocks with new House filings, 2 registered tests. The largest of each are below.");
  assert.match(changedHeadline([], "2026-12-14", null), /fewer than two sessions/);
  assert.equal(TOP_N, 6);
});

test("the read and the snapshot step, on stored rows only", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());
    create table estimates (id bigserial primary key, kind text not null, subject text not null, slot text not null, made_at timestamptz not null default now(), due_at timestamptz not null, quoted double precision, detail jsonb not null, graded_at timestamptz, hit boolean, outcome jsonb, unique (kind, subject, slot));
    create table screen_days (symbol text not null, day date not null, close float8, ret1 float8, ret5 float8, ret20 float8, z float8, surge boolean, plunge boolean, high63 boolean, low63 boolean, primary key (symbol, day));
    create table congress_trades (doc_id text not null, n int not null, filing_date date not null, ticker text, tx text not null, filer text not null);`);
  const sql = Object.assign(async () => [], { query: async (text: string, params: unknown[] = []) => (await pg.query(text, params)).rows }) as never;
  const est = (kind: string, subject: string, slot: string, quoted: number | null, detail: unknown) => pg.query(`insert into estimates (kind, subject, slot, due_at, quoted, detail) values ($1, $2, $3, now(), $4, $5)`, [kind, subject, slot, quoted, JSON.stringify(detail)]);
  await pg.exec(`insert into screen_days (symbol, day, close, ret1, ret5, ret20, surge, plunge, high63, low63) values
    ('AAA', '2026-12-11', 10, 0, 0, 0, false, false, false, false), ('AAA', '2026-12-14', 11, 0.1, 0, 0, true, false, true, false),
    ('BBB', '2026-12-11', 10, 0, 0, 0, false, false, true, false), ('BBB', '2026-12-14', 10, 0.01, 0, 0, false, false, true, false), ('CCC', '2026-12-10', 5, 0, 0, 0, false, false, false, false)`);
  await est("confluence-day", "stocks", "2026-12-11", 0, { rows: [["AAA", L("up", "quiet", "quiet", "quiet", "quiet", "quiet")]], rest: "BBB" });
  await est("confluence-day", "stocks", "2026-12-14", 1, { rows: [["AAA", L("up", "up", "up", "quiet", "quiet", "quiet")]], rest: "BBB" });
  await est("pick", "movers:AAA", "2026-12-11", null, { section: "movers", rank: 1, id: "AAA" });
  await est("pick", "movers:AAA", "2026-12-14", null, { section: "movers", rank: 2, id: "AAA" });
  await est("pick", "movers:BBB", "2026-12-14", null, { section: "movers", rank: 1, id: "BBB" });
  await est("pick", "movers:OLD", "2026-12-01", null, { section: "movers", rank: 1, id: "OLD" });
  await est("crowd", "KX-1", "2026-12-13", 0.3, { group: "Economy", title: "Fed", label: "Cut" });
  await est("crowd", "KX-1", "2026-12-14", 0.55, { group: "Economy", title: "Fed", label: "Cut" });
  await est("crowd", "KX-2", "2026-12-14", 0.9, { group: "Politics", title: "New", label: "only today" });
  await pg.exec(`insert into congress_trades (doc_id, n, filing_date, ticker, tx, filer) values ('d1', 1, '2026-12-12', 'aaa', 'buy', 'M One'), ('d2', 1, '2026-12-13', 'AAA', 'sell', 'M Two'), ('d3', 1, '2026-12-11', 'AAA', 'buy', 'M Three'), ('d4', 1, '2026-12-13', null, 'buy', 'M Four')`);

  clearWhatChangedCache();
  const w = await whatChanged(sql, NOW);
  assert.deepEqual([w.day, w.prevDay, w.notes], ["2026-12-14", "2026-12-11", []]);
  const by = Object.fromEntries(w.groups.map((g) => [g.id, g]));
  assert.deepEqual(w.groups.map((g) => g.id), ["evidence", "price", "picks", "bets", "filings", "tests", "commodities"]);
  assert.deepEqual(by.evidence.items.map((i) => i.key), ["AAA"]);
  assert.deepEqual(by.price.items.map((i) => i.key), ["AAA"], "BBB's high was already there");
  assert.deepEqual(by.picks.items.map((i) => i.text), ["New on Big movers to watch at rank 1."], "a one-place move is not listed; the 12-01 list is older than the two compared");
  assert.deepEqual(by.bets.items.map((i) => [i.key, i.text]), [["KX-1", "30% to 55% (+25 points)."]]);
  assert.deepEqual(by.filings.items.map((i) => i.text), ["2 trades by 2 members (1 purchase, 1 sale), newest filed 2026-12-13."]);
  assert.match(by.tests.empty!, /No snapshot/);
  assert.equal(w.headline, "Since the 2026-12-11 session: 1 in the evidence families, 1 new price flags, 1 on the pick lists, 1 bet prices, 1 stocks with new House filings. The largest of each are below.");
  // Cached for ten minutes: a later write does not show until the cache ages out.
  await est("crowd", "KX-9", "2026-12-15", 0.5, {});
  assert.equal((await whatChanged(sql, NOW + 60_000)).at, w.at);
  assert.notEqual((await whatChanged(sql, NOW + 11 * 60_000)).at, w.at);

  // The snapshot step: a baseline, then nothing until due, then a change and a new test are noted.
  const reg = async () => register.slice(0, 6);
  assert.match(await runVerdictSnapshot(sql, NOW, reg), /^verdict snapshot: 6 tests kept \(first snapshot: nothing to compare\)/);
  assert.match(await runVerdictSnapshot(sql, NOW + 3600_000, reg), /not due$/);
  const id = register[0].id;
  await pg.query(`update kv set value = jsonb_set(value, array['verdicts', $1::text], '"running"') where key = 'verdict-snapshot'`, [id]);
  const note = await runVerdictSnapshot(sql, NOW + SNAPSHOT_EVERY_MS + 1, async () => register.slice(0, 7));
  assert.match(note, /^verdict snapshot: 7 tests kept, 1 new, 1 changed$/);
  const flips = (await pg.query<{ value: Array<{ id: string; from: string | null }> }>(`select value from kv where key = $1`, [VERDICT_FLIPS_KEY])).rows[0].value;
  assert.deepEqual(flips.map((f) => [f.id, f.from]).sort(), [[id, "running"], [register[6].id, null]].sort());
  const after = await whatChanged(sql, NOW + SNAPSHOT_EVERY_MS + 2);
  assert.equal(after.groups.find((g) => g.id === "tests")!.total, 2, "the step clears the page's cache");
  assert.ok(STEP_PLAN["verdict snapshot"] && STEP_PLAN["verdict snapshot"].hosts.length === 0, "the step asks no outside host");
});

// Owner 2026-12-12, found live on Today: a bet line paired a question with a different strike, or kept a blank.
import { betLineTitle } from "./what-changed.ts";
test("a bet line never pairs a question with a different level, and never keeps a blank", () => {
  assert.equal(betLineTitle("Will average gas prices be above $3.4350?", "Above 3.4200"), "Will average gas prices be above $3.4200?");
  assert.equal(betLineTitle("Will average gas prices be above $3.4350?", "Above 3.4350"), "Will average gas prices be above $3.4350?");
  assert.equal(betLineTitle("Bitcoin above ___ on December 13?", "48,000"), "Bitcoin above 48,000 on December 13?");
  assert.equal(betLineTitle("Bitcoin above ___ on December 13?", "Above $48,000"), "Bitcoin above $48,000 on December 13?");
  assert.equal(betLineTitle("Bitcoin above ___ on December 13?", ""), "Bitcoin above a set level on December 13?");
  assert.equal(betLineTitle("Who wins the Super Bowl?", "Chiefs"), "Who wins the Super Bowl?: Chiefs");
  assert.equal(betLineTitle("Will the Chiefs win?", "Chiefs"), "Will the Chiefs win?");
  assert.equal(betLineTitle("", "Chiefs"), "Chiefs");
  assert.equal(betLineTitle("Fed cuts in March?", null), "Fed cuts in March?");
});

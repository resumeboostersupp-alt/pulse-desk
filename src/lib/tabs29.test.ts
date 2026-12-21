// tabs29: every tab, next round (run by scripts/tabs29-suite.test.mjs).
import { aliasImports, migratedDb } from "./test-pglite.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as L from "./tab-leads.ts";
import { pairAt } from "./what-changed.ts";

aliasImports();
const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const comp = (p: string) => read(`src/components/${p}`);

test("dividends: the highest yield with no flag leads, and the flagged ones above it are counted", () => {
  const row = (s: string, yT: number | null, tr5: number | null, traps: string[] = []) => ({ s, n: `${s} Co`, yT, tr5, traps });
  assert.equal(
    L.dividendLead([row("TRAP", 0.21, 3, ["cut"]), row("GOOD", 0.081, 0.4), row("RISE", 0.01, 1.9), row("NONE", null, null)], 0.031, "2026-12-18"),
    "At the 2026-12-18 close the highest yield with no warning flag is GOOD (GOOD Co), 8.1% of its price over the last year; 1 payer above it carries a flag. The middle payer yields 3.1%. Most made over five years, dividends included: RISE, +190%.",
  );
  assert.equal(L.dividendLead([row("TRAP", 0.2, null, ["cut"])], null, "2026-12-18"), "At the 2026-12-18 close every payer with a yield carries a warning flag.");
  assert.equal(L.dividendLead([row("NONE", null, null)], null, "2026-12-18"), null);
});

test("options: the split of prints and the largest sum in one stock", () => {
  const c = (symbol: string, premium: number, rows: number) => ({ symbol, direction: "calls" as const, premium, rows });
  assert.equal(L.optionsLead([c("AAA", 2e6, 3), c("BBB", 38.4e6, 9)], [{ type: "C" }, { type: "P" }, { type: "C" }], "Dec 18"), "Dec 18: 3 unusual prints, 2 in calls and 1 in puts. The most money in one place: BBB calls, about $38M over 9 prints.");
  assert.equal(L.optionsLead([], [], "Dec 18"), null);
  assert.deepEqual([1.24e9, 38.4e6, 640_000, 12].map(L.dollars), ["$1.2B", "$38M", "$640K", "$12"]);
});

test("bets: money that locks in first, then the widest gap; a full list says at least", () => {
  const o = (kind: string, title: string, value = 0) => ({ kind, title, value });
  assert.equal(L.betsLead([]), "Nothing locks in money right now, on one exchange or across the two. No busy question moved 5 points in the last hour.");
  assert.match(L.betsLead([o("lock-in set", "Fed in January")]), /^1 set of prices locked in money after fees at the last check: Fed in January\./);
  assert.match(L.betsLead([...Array(5)].map((_, i) => o("cross gap", `Q${i}`, 0.031))), /^No set of prices locked in money at the last check\. At least 5 questions priced on both exchanges would pay something after fees .* the widest is Q0 \(3\.1¢ a pair\)\./);
  assert.match(L.betsLead([o("moved in the hour", "Rain in Miami")]), /Biggest move in the last hour: Rain in Miami\.$/);
  // The order the lists arrive in is the board's own (largest first), and the kinds are the board's own words.
  const kinds = read("src/lib/bet-value.ts") + read("src/lib/bets-board.ts");
  for (const k of ["lock-in set", "cross gap", "moved in the hour"]) assert.ok(kinds.includes(`"${k}"`), k);
});

test("live: only priced stocks are counted, and how many have none yet is said", () => {
  const r = (id: string, change: number | null, status = "live") => ({ id, change, status });
  assert.equal(L.liveLead([r("A", 0.012), r("B", -0.094), r("C", 0), r("D", null, "waiting"), r("E", 0.5, "waiting")], false), "1 stock up and 1 down so far; the biggest move is B, −9.4%. 2 of 5 have no price yet.");
  assert.equal(L.liveLead([r("D", null, "waiting")], false), null);
  assert.match(L.liveLead([r("A", 0.012)], true)!, /^1 stock up and 0 down at their last price; the biggest move is A, \+1\.2%\.$/);
});

test("today: a yardstick with no 50-day average says only its move", () => {
  assert.equal(
    L.todayLead([{ name: "SPY", change: 0.0041, vs50: 0.021 }, { name: "Bitcoin", change: -0.012, vs50: null }], { symbol: "ABC", change: 0.31 }, null),
    "SPY is +0.41%, 2.1% above its 50-day average; Bitcoin is −1.20%. Biggest move on the board: ABC (+31.0%) among stocks and funds.",
  );
  assert.equal(L.todayLead([], null, null), null);
});

test("swing, news, undervalued, politicians and NFL: the list's own first row, and nothing when there is none", () => {
  assert.match(L.swingLead({ s: "AAA", n: "A Co" }, 212, 900, "2026-12-18", false)!, /^AAA \(A Co\) ranks first of 212 stocks that qualified at the 2026-12-18 close, out of 900 read\. The ranking did not pass its test, so first place is not a reason to buy\.$/);
  assert.equal(L.swingLead({ s: "AAA", n: "A Co" }, 1, 2, null, false), null);
  assert.equal(L.newsLead([{ symbol: "NVDA", count: 41 }, { symbol: "BTC", count: 30 }, { symbol: "TSLA", count: 9 }, { symbol: "X", count: 1 }], 1204), "NVDA was named most in the last 24 hours: 41 of 1,204 stories, then BTC (30) and TSLA (9).");
  assert.equal(L.newsLead([], 3), null);
  assert.equal(L.valueLead({ s: "AAA", n: "A Co", score: 97.84 }, { count: 212, word: "LEANS UP" }, 3900, "2026-12-18"), "First on the list at the 2026-12-18 close: AAA (A Co), value score 97.8 of 100. 212 of the 3,900 ranked stocks read LEANS UP.");
  assert.equal(L.congressLead([{ ticker: "NVDA", buyers: 9, sellers: 1 }], [{ ticker: "XOM", buyers: 0, sellers: 4 }]), "House members' trades made public in the last 90 days lean most to buying NVDA (9 buyers, 1 seller) and lean most to selling XOM (0 buyers, 4 sellers).");
  assert.equal(L.congressLead([], []), null);
  const g = (home: string, away: string, p: number | null, kickoff: number, played = false) => ({ played, kickoff, home: { team: home }, away: { team: away }, market: p == null ? null : { home: p } });
  const games = [g("KC", "LV", 0.9, 300), g("NYG", "PHI", 0.3, 200), g("DAL", "WAS", 0.99, 50), g("SF", "LA", 0.99, 400, true), g("BUF", "MIA", null, 150)];
  assert.equal(L.nflLead(games, 100, () => "Sun 1:00 PM"), "Next game with a price: the market gives PHI 70% over NYG (Sun 1:00 PM). Clearest favourite still to play: KC, 90% over LV.");
  assert.equal(L.nflLead(games, 1000, () => ""), null);
});

test("each tab shows its sentence, and a held one keeps its place while it is read", () => {
  for (const [f, fn] of [["dividends-tab.tsx", "dividendLead"], ["options-unusual.tsx", "optionsLead"], ["bet-value.tsx", "betsLead"], ["live-now.tsx", "liveLead"], ["desk.tsx", "todayLead"], ["swing2-panel.tsx", "swingLead"], ["news-stream.tsx", "newsLead"], ["undervalued-tab.tsx", "valueLead"], ["congress-trades.tsx", "congressLead"], ["nfl-desk.tsx", "nflLead"]] as const)
    assert.match(comp(f), new RegExp(`\\b${fn}\\(`), f);
  assert.match(comp("ui/tab-lead.tsx"), /hold \? "min-h-/);
});

test("the growing lists are read by their newest rows and name the same two days the whole lists do", async () => {
  const W = await import("./what-changed.server.ts");
  const sql = await migratedDb();
  const est = (kind: string, subject: string, slot: string, made: string, detail: unknown) => sql.query(`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail) values ($1, $2, $3, $4::timestamptz, now(), 0.5, $5::jsonb)`, [kind, subject, slot, made, JSON.stringify(detail)]);
  // Exchange prices are written through the day, picks once; the monthly list has its own slots.
  for (const day of ["2026-12-15", "2026-12-16", "2026-12-17"])
    for (const [i, hour] of ["02", "11", "23"].entries()) {
      await est("crowd", `KX-${i}`, day, `${day}T${hour}:00:00Z`, {});
      await est("pick", `bets:${i}`, day, `${day}T0${i}:30:00Z`, { section: "bets", rank: i + 1, id: `${i}` });
    }
  await est("pick", "stocks:A", "2026-11", "2026-11-01T12:00:00Z", { section: "stocks", rank: 1, id: "A" });
  await est("pick", "stocks:B", "2026-12", "2026-12-01T12:00:00Z", { section: "stocks", rank: 1, id: "B" });
  const all = await sql.query<{ list: string; slot: string; made: string }>(`select case when kind = 'pick' then 'pick:' || (detail->>'section') else kind end as list, slot, (extract(epoch from min(made_at)) * 1000)::bigint::text as made from estimates group by 1, 2`);
  const args = [["crowd", "pick", "pick", "pick", "pick"], [null, "bets", "movers", "stocks", "coins"]];
  for (const look of ["2026-10-01T00:00:00Z", "2026-11-20T00:00:00Z", "2026-12-15T01:00:00Z", "2026-12-15T12:00:00Z", "2026-12-16T01:59:00Z", "2026-12-16T02:00:00Z", "2026-12-17T12:00:00Z", "2026-12-18T00:00:00Z"]) {
    const got = await sql.query<{ list: string; slot: string; made: string }>(W.NEWEST_SLOTS_SQL, [...args, look]);
    for (const list of ["crowd", "pick:bets", "pick:stocks", "pick:movers"]) {
      const of = (rows: typeof got) => pairAt(rows.filter((r) => r.list === list).map((r) => ({ slot: r.slot, madeAt: Number(r.made) })), Date.parse(look));
      assert.deepEqual(of(got), of(all), `${list} at ${look}`);
    }
    assert.ok(got.length <= 8, "two rows a list at most, however long the lists grow");
  }
  const two = await sql.query<{ list: string; now: string; prev: string | null }>(W.LAST_TWO_SLOTS_SQL, args);
  assert.deepEqual(two.map((r) => [r.list, r.now, r.prev]).sort(), [["crowd", "2026-12-17", "2026-12-16"], ["pick:bets", "2026-12-17", "2026-12-16"], ["pick:stocks", "2026-12", "2026-11"]]);
  assert.deepEqual(await W.slotListRows(sql), [{ kind: "crowd", rows: 9, days: 3 }, { kind: "pick", rows: 11, days: 5 }]);
  // The plan: with whole reads priced out (the test's table is tiny), each list steps an index and sorts nothing.
  for (const how of ["seqscan", "bitmapscan"]) await sql.query(`set enable_${how} = off`);
  const plan = (await sql.query<Record<string, string>>(`explain ${W.LAST_TWO_SLOTS_SQL}`, args)).map((r) => Object.values(r)[0]).join("\n");
  assert.ok(/estimates_kind_slot_prefix/.test(plan) && !/Sort/.test(plan), plan);
  const planLook = (await sql.query<Record<string, string>>(`explain ${W.NEWEST_SLOTS_SQL}`, [...args, "2026-12-16T00:00:00Z"])).map((r) => Object.values(r)[0]).join("\n");
  assert.ok(/estimates_kind_made/.test(planLook) && /estimates_kind_slot_prefix/.test(planLook) && !/Sort/.test(planLook), planLook);
  const src = read("src/lib/what-changed.server.ts");
  assert.ok(!/where kind = \$1 or kind = 'crowd'/.test(src) && !/select distinct slot from estimates where kind = 'crowd'/.test(src), "no read groups a whole growing list");
});

test("the timing read answers for Today and the politicians' trades, and changes nothing", async () => {
  const { readTiming, TIMING_PAGES } = await import("./read-timing.server.ts");
  assert.ok(TIMING_PAGES.includes("today") && TIMING_PAGES.includes("congress"));
  const { useHistory } = await import("./congress-trades.server.ts");
  useHistory(null);
  const sql = await migratedDb();
  const today = await readTiming(sql, "today", "", Date.parse("2026-12-21T15:00:00Z"));
  assert.deepEqual(today.stages.map((s) => s.failed), [null, null, null, null], JSON.stringify(today.stages.map((s) => s.failed)));
  assert.deepEqual([today.lists, today.outsideRefused], [[], 0]);
  await sql.query(`insert into kv (key, value) values ('macro-extra:claims', $1::jsonb), ('macro-extra:auctions', $2::jsonb) on conflict (key) do update set value = excluded.value`, [JSON.stringify({ readAt: "2026-12-21T14:00:00Z", data: { weeks: [{ weekEnded: "2026-12-12" }, { weekEnded: "2026-12-05" }] } }), JSON.stringify({ readAt: "2026-12-21T14:00:00Z", data: { newest: "2026-12-17" } })]);
  const cal = await readTiming(sql, "calendar", "", Date.parse("2026-12-21T15:00:00Z"));
  assert.deepEqual(cal.sections?.filter((x) => x.newest).map((x) => [x.section, x.newest]), [["claims", "2026-12-12"], ["auctions", "2026-12-17"]], "the newest week and sale kept are said, so a stale one is seen without opening the page");
  assert.deepEqual([cal.rates, cal.stages.map((s) => s.failed)], [[], [null, null]]);
  const congress = await readTiming(sql, "congress", "", Date.parse("2026-12-21T15:00:00Z"));
  assert.deepEqual(congress.stages.map((s) => s.failed), [null, null, null, null]);
});

test("politicians' trades: only the unfiltered first answers are kept, and the collector warms them", async () => {
  const F = await import("./congress-trades.functions.ts");
  const A = await import("./congress-answers.server.ts");
  const none = { party: null, committee: null, member: null, buysOnly: false, tx: null, assetType: null, allAssets: false, who: null, lateOnly: false, fastOnly: false, overlapOnly: false, ticker: null, panel: false, amountMin: null, from: null, to: null, q: null, offset: 0, limit: 40 };
  assert.equal(F.keptCongressList(none), "page");
  assert.equal(F.keptCongressList({ ...none, buysOnly: true, limit: 5 }), "today");
  for (const f of [{ limit: 60 }, { offset: 40 }, { party: "D" }, { ticker: "NVDA" }, { buysOnly: true }, { tx: "sell" as const }, { amountMin: 0 }, { allAssets: true }]) assert.equal(F.keptCongressList({ ...none, ...f }), null, JSON.stringify(f));
  const warm = read("src/lib/page-answers.server.ts");
  for (const n of ["congressPageAnswer", "congressTodayAnswer", "congressLeanAnswer", "congressSummaryAnswer"]) assert.ok(warm.includes(`c.${n}`), n);
  assert.ok([A.congressPageAnswer, A.congressTodayAnswer, A.congressLeanAnswer, A.congressSummaryAnswer].every((a) => a.maxServeMs <= 3 * 3600_000 && a.refreshMs < a.maxServeMs));
  assert.ok(!/^import(?!\s+type)[^\n]*\.server/m.test(read("src/lib/congress-trades.functions.ts")) && !/const congressParts/.test(read("src/lib/congress-trades.functions.ts")), "the page functions' file reaches a server file only inside a handler (the client build refuses it)");
  const c = comp("congress-trades.tsx");
  assert.match(c, /useState<CongressFilters>\(\{ limit: 40, offset: 0 \}\)/, "the tab's first question is the kept one");
  assert.match(c, /data: \{ buysOnly: true, limit: 5 \}/, "Today's is the other kept one");
});

test("stocks: stored 5- and 20-day changes come first, and a row still being read says so", () => {
  const d = comp("desk.tsx");
  assert.match(d, /fetchTrends\(\{ data: \{ symbols: ordered, stored: true \} \}\)/);
  assert.match(d, /got\.toRead \|\| !got\.day\)\) return fetchTrends\(\{ data: \{ symbols: ordered \} \}\)/);
  assert.match(d, /trendWaiting\(t\) \? <span className="text-xs text-muted">reading…<\/span>/);
  assert.match(read("src/lib/board-trends.functions.ts"), /if \(keptOnly\) return \{ trends, paused: null, toRead: otherPausedDay === today \? 0 : want\.length \};/, "the first answer asks nobody");
});

test("nothing pushes in late: the companies table keeps its columns and the swing list's notes sit where its loading rows were", () => {
  const s = comp("strategic.tsx");
  for (const k of ["price", "cap"]) assert.match(s, new RegExp(`key: "${k}",\\s+head: "[^"]+",\\s+has: \\(\\) => true`), k);
  assert.match(s, /view === null \? "not read" : "reading…"/, "a read that failed is not still being read");
  const w = comp("swing2-panel.tsx");
  assert.ok(w.indexOf('data-testid="swing2-narrow"') > w.indexOf('label="Price" value={price}'), "under the filters, above the list");
  assert.ok(w.indexOf('data-testid="swing2-plain"') > w.indexOf('label="Price" value={price}'));
});

test("figures say when they are from: the record's counts, Today's proof strip, the swing list and the commodity closes", () => {
  assert.match(comp("desk.tsx"), /<ReadAt at=\{record\.at\} prefix="counted, " \/>/);
  assert.match(read("src/lib/ledger.server.ts"), /return \{\n {4}at,\n {4}persistent:/);
  assert.match(comp("holds-up.tsx"), /<ReadAt at=\{s\?\.at\} every="30 min" hold=\{!s\} \/>/);
  assert.match(comp("swing2-panel.tsx"), /<SessionAsOf day=\{view\.day\} \/>/);
  assert.ok(!comp("swing2-panel.tsx").includes('every="each close"'), "a rhythm the chip cannot read never turns amber");
  assert.match(comp("commodities-round2.tsx"), /the newest of \$\{closeDay\}/);
  assert.match(comp("desk.tsx"), /newest price \{newest \?/);
});

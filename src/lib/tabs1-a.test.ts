// node --experimental-strip-types --test src/lib/tabs1-a.test.ts
// tabs1 stage A (research/tabs1-review.md section 6): tabs that open on nothing, and the owner's own list.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { closeDayLabel, deskPrice, storedCloseSymbols, STORED_CLOSE_MAX } from "./stored-closes.ts";
import { openedByDefault, viewsOf, viewWhenDefaultEmpty } from "./page-views.ts";
import { decidedLine, leadDay, splitDecided } from "./weather-days.ts";
import { betterPick, betterPickRuleLine } from "./pick-record.ts";
import { emptyLeagueLines, inSeasonSports } from "./sports-slate.ts";
import { boardSummaryRows, namesToday } from "./board-summary.ts";
import { marketClock, marketShut } from "./live-top.ts";
import { quietCards, quietLine } from "./quiet-today.ts";

const src = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("My desk: live price first, else the stored close with its date, else a dash", () => {
  assert.deepEqual(deskPrice({ price: 12.5, change: 0.01 }, { close: 11, day: "2026-12-11", ret1: -0.02 }), { price: 12.5, change: 0.01, from: "live", day: null });
  assert.deepEqual(deskPrice(undefined, { close: 3.21, day: "2026-12-12", ret1: 0.045 }), { price: 3.21, change: 0.045, from: "close", day: "2026-12-12" });
  assert.deepEqual(deskPrice({ price: 0, change: 0 }, { close: 3.21, day: "2026-12-12", ret1: null }), { price: 3.21, change: null, from: "close", day: "2026-12-12" }, "a zero board price is no price");
  assert.deepEqual(deskPrice(null, null), { price: null, change: null, from: null, day: null });
  assert.equal(deskPrice(null, { close: -1, day: "2026-12-12", ret1: 0 }).from, null, "a bad stored close is not shown");
  assert.equal(closeDayLabel("2026-12-12"), "close Dec 12");
  assert.equal(closeDayLabel("2026-01-02"), "close Jan 2", "read as written, never shifted a day by time zone");
  assert.deepEqual(storedCloseSymbols(["aapl", "AAPL", "btc-usd", "", "^GSPC", "brk.b", 7]), ["AAPL", "BTC-USD", "BRK.B"]);
  assert.equal(storedCloseSymbols(Array.from({ length: 500 }, (_, i) => `S${i}`)).length, STORED_CLOSE_MAX);
});

test("My desk: wired to the stored closes, only for rows the board does not price", () => {
  const desk = src("../components/my-desk.tsx");
  assert.match(desk, /storedCloseSymbols\(symbols\.filter\(\(sym\) => !\(boardIdFor\(board, sym\)\?\.price \?\? 0\)\)\)/);
  assert.match(desk, /closeDayLabel\(shown\.day\)/);
  const fn = src("./stored-closes.functions.ts");
  assert.match(fn, /from screen_days where day > current_date - 10 and symbol = any\(\$\{data\.symbols\}::text\[\]\)/);
  assert.ok(!/fetch\(/.test(fn), "reads only what the site stores");
});

test("Politics opens on Busiest questions when nothing is paired, but never over an address or a memory", () => {
  assert.equal(viewsOf("politics")!.whenEmpty, "busiest");
  assert.equal(viewWhenDefaultEmpty("politics", { active: "same", byDefault: true, empty: true }), "busiest");
  assert.equal(viewWhenDefaultEmpty("politics", { active: "same", byDefault: true, empty: false }), null, "pairs today: the default stays");
  assert.equal(viewWhenDefaultEmpty("politics", { active: "same", byDefault: false, empty: true }), null, "asked for by name: stays");
  assert.equal(viewWhenDefaultEmpty("politics", { active: "questions", byDefault: true, empty: true }), null);
  assert.equal(viewWhenDefaultEmpty("econ", { active: "next", byDefault: true, empty: true }), null, "a tab without whenEmpty never moves");
  assert.equal(openedByDefault("politics", null, null), true);
  assert.equal(openedByDefault("politics", "same", null), false, "?v=same is a choice");
  assert.equal(openedByDefault("politics", null, "money"), false, "a remembered sub-tab is a choice");
  assert.equal(openedByDefault("politics", "nonsense", null), true, "an unknown ?v= is not");
  const desk = src("../components/desk.tsx");
  assert.match(desk, /<DefaultIsEmpty tab="politics" empty=\{politics \? politics\.matches\.length === 0 : null\} \/>/);
  const ui = src("../components/ui/page-views.tsx");
  assert.match(ui, /if \(empty != null && tab === of\) defaultEmpty\(empty\)/, "a page kept mounted never speaks for another");
  assert.match(ui, /Not remembered and not written into the address/);
});

test("Weather leads with the day still open; decided days fold, one line names them", () => {
  const days = [{ day: "Dec 13", settled: true }, { day: "Dec 14", settled: false }, { day: "Dec 15", settled: false }];
  assert.equal(leadDay(days)!.day, "Dec 14");
  assert.equal(leadDay([{ day: "Dec 13", settled: true }])!.day, "Dec 13", "all decided: still shows its day");
  assert.equal(leadDay([]), undefined);
  assert.deepEqual(splitDecided(days).decided.map((d) => d.day), ["Dec 13"]);
  assert.deepEqual(splitDecided(days).open.map((d) => d.day), ["Dec 14", "Dec 15"]);
  const line = decidedLine([{ place: "Chicago", days }, { place: "Miami", days }, { place: "Austin", days: days.slice(1) }]);
  assert.match(line!, /all but decided at Chicago and Miami/);
  assert.equal(decidedLine([{ place: "Austin", days: days.slice(1) }]), null);
  const desk = src("../components/desk.tsx");
  assert.match(desk, /const d = leadDay\(city\.days\)!;/);
  assert.match(desk, /summary=\{`\$\{forecast\.day\}: all but decided`\}/);
});

test("the better-record reason is said once above the cards, not on every card", () => {
  const b = betterPick("Economy", undefined);
  assert.match(betterPickRuleLine(b), /^On every card below, "Pick with the better record" names the crowd's pick: the two have not yet differed/);
  const desk = src("../components/desk.tsx");
  for (const g of ["Economy", "Weather", "Politics", "NFL"]) assert.match(desk, new RegExp(`<BetterPickRule group="${g}" />`), g);
  assert.match(desk, /why: above the cards/);
  assert.ok(!/\(\{better\.side === "ours" \? "ours" : "the crowd's"\}: \{better\.why\}\.\)/.test(desk), "the reason is no longer printed on each card");
});

test("Other sports: leagues out of season in one line of their own", () => {
  const dec = Date.parse("2026-12-13T17:00:00Z");
  assert.deepEqual(emptyLeagueLines(["WNBA", "MLB", "EPL"], dec), { offSeason: "Out of season: WNBA, MLB.", noGames: "No game markets stored in the next three days for: Premier League." });
  assert.deepEqual(emptyLeagueLines([], dec), { offSeason: null, noGames: null });
  assert.deepEqual(inSeasonSports(["nhl", "nba", "mlb"] as const, dec), { shown: ["nhl", "nba"], off: ["mlb"] });
  const jul = Date.parse("2026-07-15T17:00:00Z");
  assert.deepEqual(inSeasonSports(["nhl", "nba"] as const, jul), { shown: ["nhl", "nba"], off: [] }, "none in season: all kept, nothing hidden");
});

test("Today's board: one open line per signal above the fold", () => {
  const sig = (id: string, syms: string[], total: number | null, emptyNote: string | null = null) => ({ id, name: id.toUpperCase(), verdictWord: "Passed", total, firings: syms.map((symbol) => ({ symbol })), emptyNote });
  assert.equal(namesToday(sig("a", ["AAPL", "MSFT", "NVDA", "AMD"], 12)), "AAPL, MSFT, NVDA and 9 more");
  assert.equal(namesToday(sig("b", ["AAPL", "MSFT"], 2)), "AAPL and MSFT");
  assert.equal(namesToday(sig("c", ["SPY"], null)), "SPY");
  assert.equal(namesToday(sig("d", [], 0, "No session yet today.")), "No session yet today");
  assert.equal(namesToday(sig("e", [], 0)), "none today");
  const rows = boardSummaryRows([sig("a", ["X"], 1), sig("b", [], 0)], (id) => (id === "a" ? "No edge in price" : null));
  assert.deepEqual(rows.map((r) => [r.id, r.afterCosts]), [["a", "No edge in price"], ["b", "not judged"]]);
  assert.match(src("../components/board.tsx"), /boardSummaryRows\(\[\.\.\.picks, \.\.\.context\]/);
});

test("Live: the closed-market view on weekends, holidays and overnight; pre-market and after hours stay live", () => {
  assert.equal(marketShut({ session: "closed" }), true);
  assert.equal(marketShut({ session: "overnight" }), true);
  assert.equal(marketShut({ session: "pre" }), false);
  assert.equal(marketShut({ session: "after" }), false);
  assert.equal(marketShut({ session: "regular" }), false);
  assert.equal(marketShut(marketClock(Date.parse("2026-12-12T23:00:00Z"))), true, "a Saturday evening, when the review was walked");
  assert.equal(marketShut(marketClock(Date.parse("2026-12-14T16:00:00Z"))), false, "Monday 11:00 New York");
  assert.equal(viewsOf("live")!.whenEmpty, "movers");
  const top = src("../components/live-top.tsx");
  assert.match(top, /<DefaultIsEmpty tab="live" empty=\{shut\} \/>/);
  assert.match(top, /summary="The big markets' last prices"/);
});

test("Today: quiet cards fold into one line; a card still loading is never quiet", () => {
  assert.deepEqual(quietCards({ watch: 0, games: 0, statesOn: 0, soon: 0 }).map((c) => c.id), ["watchlist", "games", "macro", "coming"]);
  assert.deepEqual(quietCards({ watch: 2, games: null, statesOn: null, soon: null }), [], "loading is not quiet");
  assert.deepEqual(quietCards({ watch: 1, games: 3, statesOn: 0, soon: 4 }).map((c) => c.id), ["macro"]);
  assert.equal(quietLine([]), null);
  assert.equal(quietLine(quietCards({ watch: 0, games: 1, statesOn: 1, soon: 1 })), "Quiet today: Your watchlist (nothing starred yet).");
  const desk = src("../components/desk.tsx");
  for (const id of ["watchlist", "games", "macro", "coming"]) assert.match(desk, new RegExp(`<DeskCard tab="today" id="${id}" quiet=\\{isQuiet\\("${id}"\\)\\}`), id);
  assert.match(src("../components/ui/desk-grid.tsx"), /hidden=\{!inView\.shown \|\| quiet\}/, "kept mounted, not drawn");
});

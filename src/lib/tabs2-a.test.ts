// node --experimental-strip-types --test src/lib/tabs2-a.test.ts
// tabs2 stage A (research/tabs2-review.md): eight display upgrades; the rules and their wiring.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { behindLine, bookDefaultSort, dayWords, groupsInOrder, pagesNamed, PHONE_ROWS, phoneHidden, sessionsBehind, splitWeek, tagOpens, usedOn, usFirst } from "./tabs2-a.ts";
import { NAV_ITEMS } from "./nav.ts";
import { CHANGELOG } from "./changelog.ts";
import { SIGNALS_REGISTRY } from "./signals/registry.ts";

const src = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
// Sunday 2026-12-13 20:00 ET; Monday 2026-12-14 17:00 ET (after the close).
const SUN = Date.parse("2026-12-14T01:00:00Z");
const MON_AFTER = Date.parse("2026-12-14T22:00:00Z");

test("1. Options: a list is behind only when a session has closed since its day", () => {
  assert.equal(sessionsBehind("2026-12-11", SUN), 0, "Friday's list on Sunday is the newest there is");
  assert.equal(sessionsBehind("2026-12-08", SUN), 3, "Tuesday's list on Sunday: Wed, Thu, Fri closed since");
  assert.equal(sessionsBehind("2026-12-11", MON_AFTER), 1);
  assert.equal(sessionsBehind(null, SUN), 0);
  assert.equal(sessionsBehind("Dec 8", SUN), 0, "a day it cannot read is never called stale");
  assert.equal(behindLine("2026-12-11", SUN, "list"), null);
  assert.equal(behindLine("2026-12-08", SUN, "list of unusual trades"), "This list of unusual trades is from Dec 8: 3 trading sessions have closed since and no newer one is stored. Read it as history, not as today.");
  assert.match(behindLine("2026-12-11", MON_AFTER, "list")!, /1 trading session has closed/);
  assert.equal(dayWords("2026-01-02"), "Jan 2");
});

test("1. Options: the banner leads the Unusual list and the filters sit behind one button on a phone", () => {
  const ui = src("../components/options-unusual.tsx");
  assert.match(ui, /behindLine\(agg\.day, nowMs, "list of unusual trades"\)/);
  assert.match(ui, /role="status"/);
  assert.match(ui, /aria-expanded=\{filtersOpen\}/);
  assert.match(ui, /filtersOpen \? "flex" : "hidden sm:flex"/);
});

test("2. Politicians' trades: a phone shows the first rows, then the rest on request", () => {
  assert.equal(PHONE_ROWS, 8, "tabs31: 8 (was 20)");
  assert.equal(phoneHidden(7, false), false);
  assert.equal(phoneHidden(8, false), true);
  assert.equal(phoneHidden(50, true), false);
  const ui = src("../components/congress-trades.tsx");
  assert.match(ui, /phoneHidden\(i, expanded\) \? "max-sm:hidden" : ""/);
  assert.match(ui, /Show the other/);
});

test("3. What to buy: the lead paragraph sits in a fold on a phone, word for word", () => {
  const ui = src("../components/top-picks.tsx");
  assert.match(ui, /data-tabs2-lead/);
  assert.match(ui, /leadOpen \? "" : "max-sm:hidden"/);
  assert.match(ui, /<strong>How to read this page\.<\/strong> Every market is ranked by the best model the site has/, "the words are unchanged");
});

test("4. News: only a high-confidence ticker opens its page", () => {
  assert.equal(tagOpens({ symbol: "AAPL", confidence: "high" }), true);
  assert.equal(tagOpens({ symbol: "BRK.B", confidence: "high" }), true);
  assert.equal(tagOpens({ symbol: "MU", confidence: "medium" }), false);
  assert.equal(tagOpens({ symbol: "not a ticker", confidence: "high" }), false);
  const ui = src("../components/news-stream.tsx");
  assert.match(ui, /tagOpens\(t\) \? \(/);
  assert.match(ui, /marketLink\(t\.symbol\)/);
  assert.match(ui, /marketLink\(c, null, "crypto"\)/);
});

test("5. NFL: games still to play first, finished folded; nothing folded when all are one kind", () => {
  const g = (id: string, played: boolean) => ({ id, played, kickoff: 0 });
  const week = [g("thu", true), g("sun1", true), g("sun2", false), g("mon", false)];
  assert.deepEqual(splitWeek(week).toPlay.map((x) => x.id), ["sun2", "mon"]);
  assert.deepEqual(splitWeek(week).finished.map((x) => x.id), ["thu", "sun1"]);
  assert.deepEqual(splitWeek([g("a", true), g("b", true)]).finished, [], "a finished week shows as it is");
  assert.deepEqual(splitWeek([g("a", true), g("b", true)]).toPlay.map((x) => x.id), ["a", "b"]);
  assert.deepEqual(splitWeek([g("a", false)]).finished, []);
  assert.match(src("../components/nfl-desk.tsx"), /splitWeek\(core\.matchups\)/);
});

test("6. Price lists: stocks open by day move, US first; currencies and futures in their groups", () => {
  assert.deepEqual(bookDefaultSort("equity"), { key: "change", desc: true });
  assert.deepEqual(bookDefaultSort("fx"), { key: "symbol", desc: false });
  assert.deepEqual(usFirst([{ symbol: "0002.HK" }, { symbol: "AAPL" }, { symbol: "SRL.AX" }, { symbol: "BRK-B" }]).map((q) => q.symbol), ["AAPL", "BRK-B", "0002.HK", "SRL.AX"]);
  const fx = groupsInOrder([{ group: "Crosses", s: "EURGBP" }, { group: "Majors", s: "EURUSD" }, { group: "Dollar against other currencies", s: "USDMXN" }, { group: null, s: "X" }, { group: "Zeta", s: "Z" }], "fx");
  assert.deepEqual(fx.map(([g]) => g), ["Majors", "Dollar against other currencies", "Crosses", "Zeta", "Others"]);
  const fut = groupsInOrder([{ group: "Grains", s: "ZC=F" }, { group: "Energy", s: "CL=F" }, { group: "Stock indexes", s: "ES=F" }, { group: "Energy", s: "NG=F" }], "futures");
  assert.deepEqual(fut.map(([g, r]) => `${g}:${r.map((x) => x.s).join(",")}`), ["Stock indexes:ES=F", "Energy:CL=F,NG=F", "Grains:ZC=F"]);
  const desk = src("../components/desk.tsx");
  assert.match(desk, /bookDefaultSort\(kind\)/);
  assert.match(desk, /usFirst\(/);
  assert.match(desk, /groupsInOrder\(/);
});

test("7. Changelog: an update links the pages it names by their menu label", () => {
  const pages = NAV_ITEMS.map((i) => ({ tab: i.id, label: i.label }));
  assert.deepEqual(pagesNamed("Market pages, Commodities and the bet boards tidied into one layout", pages).map((p) => p.tab), ["commodities"]);
  assert.deepEqual(pagesNamed("Politicians' trades and Volume spikes get sortable columns; Weather bets lead with the next day", pages).map((p) => p.tab), ["congress", "spikes", "weather"]);
  assert.deepEqual(pagesNamed("Today's 10 and the News feed", pages), [], "common single words are not links");
  assert.deepEqual(pagesNamed("Under $10 rows", pages).map((p) => p.tab), ["cheap"]);
  assert.equal(pagesNamed("Screener, Dividends, Swing setups, Currencies", pages).length, 3, "at most three");
  // On the real log: some updates name a page, none names one twice.
  const named = CHANGELOG.map((r) => pagesNamed(`${r.title} ${r.changes.map((c) => c.text).join(" ")}`, pages));
  assert.ok(named.filter((n) => n.length).length >= 20, "the log's updates name pages");
  for (const n of named) assert.equal(new Set(n.map((p) => p.tab)).size, n.length);
  assert.match(src("../components/changelog.tsx"), /pagesNamed\(/);
});

test("8. What passed a test: each passed test says where its signal is shown", () => {
  const sigs = [{ registerIds: ["t1", "t2"], tabs: ["options", "markets", "equity"] }, { registerIds: ["t1"], tabs: ["equity", "live"] }];
  assert.deepEqual(usedOn("t1", sigs), ["options", "equity", "live"]);
  assert.deepEqual(usedOn("t3", sigs), []);
  assert.ok(SIGNALS_REGISTRY.some((s) => usedOn(s.registerIds[0], SIGNALS_REGISTRY).length > 0));
  assert.match(src("../components/passed-table.tsx"), /usedOn\(r\.id, SIGNALS_REGISTRY\)/);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { changeAnchor, flatten, marketSectionEntries, marketWords, pageEntries, pushRecentKey, rankPalette, scoreEntry, sectionEntries, sourceAnchor, splitSymbolQuery, testAnchor, type PaletteEntry } from "./palette.ts";

const pages = pageEntries();
const sections = sectionEntries({
  equity: ["How these prices update", "Dark-pool volume by stock (FINRA)", "Upcoming catalysts"],
  commodities: ["Commodities", "Live cattle"],
  exploder: ["Can anything tell the risers from the fallers? (the downside filter test)"],
  record: ["Collector"],
  crypto: ["Developers and community, per coin"],
});
const aapl: PaletteEntry = { kind: "market", key: "market:AAPL", title: "AAPL · Apple Inc.", sub: "Stock", words: "AAPL Apple", tab: "markets", market: { id: "AAPL", symbol: "AAPL", name: "Apple Inc.", kind: "equity" }, boost: 130 };
const all = [...pages, ...sections];
const top = (q: string, extra: PaletteEntry[] = []) => flatten(rankPalette([...all, ...extra], q))[0];

test("a page's own name ranks first", () => {
  assert.equal(top("buying windows").key, "page:windows");
  assert.equal(top("kalshi").key, "page:kalshi");
});

test("old page names still find the renamed page", () => {
  assert.equal(top("strongest tenth").tab, "plays");
  assert.equal(top("patterns").tab, "setups");
  assert.equal(top("picks").tab, "picks");
});

test("plain words reach the section that carries the figure", () => {
  assert.deepEqual([top("dark pool").tab, top("dark pool").kind], ["equity", "section"]);
  assert.equal(top("cash cattle").tab, "commodities");
  assert.equal(top("explosive direction test").tab, "exploder");
  assert.equal(top("collector").tab, "record");
});

test("sections and their aliases are offered even before a page has been opened", () => {
  const only = sectionEntries({});
  assert.ok(only.some((e) => e.tab === "kalshi" && /likeliest winners/.test(e.title)));
  assert.equal(flatten(rankPalette([...pages, ...only], "likeliest winner"))[0].tab, "kalshi");
});

test("a market matched by its symbol leads the list", () => {
  const groups = rankPalette([...all, aapl], "aapl");
  assert.equal(groups[0].kind, "market");
  assert.equal(groups[0].items[0].key, "market:AAPL");
});

test("a ticker and a word jump into that part of the market's page", () => {
  const split = splitSymbolQuery("AAPL dark pool", (w) => w === "AAPL");
  assert.deepEqual(split, { symbol: "AAPL", rest: "dark pool" });
  const hits = marketSectionEntries(aapl.market!, split!.rest);
  assert.equal(hits[0].section, "What outside sources say");
  assert.equal(hits[0].tab, "markets");
  assert.equal(marketSectionEntries(aapl.market!, "earnings")[0].section, "Upcoming catalysts");
  assert.equal(marketSectionEntries(aapl.market!, "congress")[0].section, "Politicians");
  assert.equal(marketSectionEntries(aapl.market!, "squeeze")[0].section, "AAPL: squeeze setup");
  // The symbol may come last, and with a possessive.
  assert.deepEqual(splitSymbolQuery("earnings PCT's", (w) => w === "PCT"), { symbol: "PCT", rest: "earnings" });
  assert.equal(splitSymbolQuery("dark pool", () => false), null);
});

test("stock-only parts are not offered for a coin or a fund", () => {
  const btc = { id: "BTC-USD", symbol: "BTC", name: "Bitcoin", kind: "crypto" as const };
  assert.equal(marketSectionEntries(btc, "earnings").length, 0);
  assert.equal(marketSectionEntries(aapl.market!, "insiders", true).length, 0);
});

test("with nothing typed: pinned, then recent, then every page", () => {
  const g = rankPalette(all, "", { pinned: ["page:kalshi"], recent: ["page:crypto", "page:kalshi", "page:gone"] });
  assert.deepEqual(g.map((x) => x.kind), ["pinned", "recent", "page"]);
  assert.equal(g[0].items[0].key, "page:kalshi");
  assert.deepEqual(g[1].items.map((e) => e.key), ["page:crypto"]);
  assert.ok(!g[2].items.some((e) => e.key === "page:kalshi" || e.key === "page:crypto"));
});

test("groups are capped and nothing matches nonsense", () => {
  const g = rankPalette(all, "s");
  for (const grp of g) assert.ok(grp.items.length <= 8);
  assert.deepEqual(rankPalette(all, "zzqqxx"), []);
});

test("scoring: name over alias over line; every word must match", () => {
  const e = { kind: "page" as const, title: "Options flow & chains", sub: "Flows · Big and unusual option trades", words: "options Options" };
  assert.ok(scoreEntry(e, "options") > scoreEntry(e, "unusual"));
  assert.equal(scoreEntry(e, "options weather"), 0);
});

test("anchors are stable and safe as element ids", () => {
  assert.equal(testAnchor("2026-11-30-published-signals"), "test-2026-11-30-published-signals");
  assert.match(sourceAnchor("FINRA OTC Transparency (ATS weekly), api.finra.org"), /^src-[a-z0-9-]+$/);
  assert.match(changeAnchor("2026-12-08", "Figures read right on every tab: no \"−0.0%\""), /^log-2026-12-08-[a-z0-9-]+$/);
});

test("recent keys: newest first, no repeats, capped", () => {
  assert.deepEqual(pushRecentKey(["a", "b", "c"], "b"), ["b", "a", "c"]);
  assert.deepEqual(pushRecentKey(["a", "b"], "c", 2), ["c", "a"]);
});

test("a currency is found by its pair as people write it: eur/usd, EURUSD=X, eur usd (debugall B3)", () => {
  // "eur/usd" and "EURUSD=X" (the id the site's own addresses use) answered "Nothing matches".
  const eur: PaletteEntry = { kind: "market", key: "market:EUR", title: "EUR · Euro", sub: "Currency", words: marketWords({ id: "EUR", symbol: "EUR", name: "Euro", kind: "fx" }), tab: "markets", market: { id: "EUR", symbol: "EUR", name: "Euro", kind: "fx" } };
  for (const q of ["eur/usd", "EURUSD=X", "eur usd", "eurusd", "euro", "EUR"]) assert.ok(scoreEntry(eur, q) > 0, `"${q}" finds the euro`);
  assert.equal(scoreEntry(eur, "gbp/usd"), 0);
  assert.equal(marketWords({ id: "AAPL", symbol: "AAPL", name: "Apple Inc.", kind: "equity" }), "AAPL AAPL Apple Inc.", "other kinds as before");
});

// debug2 (2026-12-13): live, "bitcoin" listed ARKB, BCH, BITB and BITO before Bitcoin itself.
test("debug2: a market whose own name is what was typed leads the ones that only carry the word", () => {
  const m = (symbol: string, name: string, kind: "crypto" | "equity"): PaletteEntry => ({ kind: "market", key: `market:${symbol}`, title: `${symbol} · ${name}`, sub: "", words: marketWords({ id: symbol, symbol, name, kind }), tab: "markets", market: { id: symbol, symbol, name, kind } });
  const entries = [m("ARKB", "ARK 21Shares Bitcoin ETF", "equity"), m("BCH", "Bitcoin Cash", "crypto"), m("BITB", "Bitwise Bitcoin ETF", "equity"), m("BTC", "Bitcoin", "crypto")];
  const first = rankPalette(entries, "bitcoin").flatMap((g) => g.items)[0];
  assert.equal(first?.key, "market:BTC");
  assert.ok(scoreEntry(entries[3], "bitcoin") > scoreEntry(entries[1], "bitcoin"));
  // A typed symbol still wins outright.
  assert.equal(rankPalette(entries, "bch").flatMap((g) => g.items)[0]?.key, "market:BCH");
});

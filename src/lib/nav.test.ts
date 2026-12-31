import { test } from "node:test";
import assert from "node:assert/strict";
import { NAV, NAV_ITEMS, TAB_ALIASES, TAB_IDS, isTab, recentToShow, resolveTab, suggestTabs } from "./nav.ts";

// Every id the site has ever answered to (round 3's list): none may be lost to a regrouping or a rename.
const IDS_BEFORE = "today board equity windows live markets screener setups cheap exploder spikes options congress plays picks crypto cryptodev futures commodities strategic fx kalshi polymarket bets weather politics nfl props sports econ macro events holdings works portfolio challenge model record report sources changelog".split(" ");

test("every page id from before round 4 still opens its page, once", () => {
  for (const id of IDS_BEFORE) assert.ok(isTab(id), id);
  assert.equal(new Set(TAB_IDS).size, TAB_IDS.length, "no id twice");
  // Pages added since round 4: Swing setups (2026-12-08), My desk (UI round 5, 2026-12-08), What to buy and bet on (picks round, 2026-12-08), Dividends (2026-12-12),
  // Glossary (plain reading, 2026-12-12), Small-company deals (smalldeals, 2026-12-13).
  const ADDED = ["swing", "desk", "buy", "dividends", "glossary", "deals", "catalysts", "undervalued", "funds"];
  assert.equal(TAB_IDS.length, IDS_BEFORE.length + ADDED.length, "no page added or dropped");
});

test("UI round 5: 'my desk' and 'watchlists' open My desk, in the Yours group; 'watchlist' still opens holdings", () => {
  assert.deepEqual(resolveTab("desk"), { kind: "page", tab: "desk", aliased: false });
  assert.deepEqual(resolveTab("my desk"), { kind: "page", tab: "desk", aliased: true });
  assert.deepEqual(resolveTab("watchlists"), { kind: "page", tab: "desk", aliased: true });
  assert.deepEqual(resolveTab("watchlist"), { kind: "page", tab: "holdings", aliased: true });
  assert.ok(NAV.find((g) => g.label === "Yours")?.items.some((i) => i.id === "desk"));
});

test("the deep links seen breaking live now open the real page", () => {
  assert.deepEqual(resolveTab("explosive"), { kind: "page", tab: "exploder", aliased: true });
  assert.deepEqual(resolveTab("chart"), { kind: "page", tab: "markets", aliased: true });
  assert.deepEqual(resolveTab("stock"), { kind: "page", tab: "markets", aliased: true });
  assert.deepEqual(resolveTab("kalshi-board"), { kind: "page", tab: "kalshi", aliased: true });
  assert.deepEqual(resolveTab("Under 10"), { kind: "page", tab: "cheap", aliased: true });
  assert.deepEqual(resolveTab("TESTS"), { kind: "page", tab: "report", aliased: true });
});

test("swing round: 'swing' and 'swing trades' open Swing setups, in the Find stocks group", () => {
  assert.deepEqual(resolveTab("swing"), { kind: "page", tab: "swing", aliased: false });
  assert.deepEqual(resolveTab("swing trades"), { kind: "page", tab: "swing", aliased: true });
  assert.deepEqual(resolveTab("Swing setups"), { kind: "page", tab: "swing", aliased: true });
  assert.ok(NAV.find((g) => g.label === "Find stocks")?.items.some((i) => i.id === "swing"));
});

test("dividends round: 'dividends', 'dividend' and 'high yield' open Dividends, in the Find stocks group", () => {
  assert.deepEqual(resolveTab("dividends"), { kind: "page", tab: "dividends", aliased: false });
  assert.deepEqual(resolveTab("dividend"), { kind: "page", tab: "dividends", aliased: true });
  assert.deepEqual(resolveTab("High yield"), { kind: "page", tab: "dividends", aliased: true });
  assert.ok(NAV.find((g) => g.label === "Find stocks")?.items.some((i) => i.id === "dividends"));
});

test("smalldeals: 'deals', 'small-company deals' and 'private placement' open Small-company deals, in the Find stocks group", () => {
  assert.deepEqual(resolveTab("deals"), { kind: "page", tab: "deals", aliased: false });
  assert.deepEqual(resolveTab("Small-company deals"), { kind: "page", tab: "deals", aliased: true });
  assert.deepEqual(resolveTab("private placement"), { kind: "page", tab: "deals", aliased: true });
  assert.deepEqual(resolveTab("strategic"), { kind: "page", tab: "strategic", aliased: false }, "Strategic materials keeps its id");
  assert.ok(NAV.find((g) => g.label === "Find stocks")?.items.some((i) => i.id === "deals" && i.label === "Small-company deals"));
});

test("catalysts5: 'catalysts', 'catalyst' and 'upcoming catalysts' open Catalysts, in the Find stocks group", () => {
  assert.deepEqual(resolveTab("catalysts"), { kind: "page", tab: "catalysts", aliased: false });
  assert.deepEqual(resolveTab("catalyst"), { kind: "page", tab: "catalysts", aliased: true });
  assert.deepEqual(resolveTab("Upcoming catalysts"), { kind: "page", tab: "catalysts", aliased: true });
  assert.ok(NAV.find((g) => g.label === "Find stocks")?.items.some((i) => i.id === "catalysts" && i.label === "Catalysts"));
});

test("fund2: 'hedge funds', '13F' and the page's own name open it, in the Flows & filings group", () => {
  assert.deepEqual(resolveTab("funds"), { kind: "page", tab: "funds", aliased: false });
  for (const asked of ["hedge funds", "13F", "Hedge funds and other big investors"]) assert.deepEqual(resolveTab(asked), { kind: "page", tab: "funds", aliased: true }, asked);
  assert.ok(NAV.find((g) => g.label === "Flows & filings")?.items.some((i) => i.id === "funds" && i.label === "Hedge funds and other big investors"));
});

test("value1: 'undervalued', 'value' and 'value stocks' open Undervalued, in the Find stocks group", () => {
  assert.deepEqual(resolveTab("undervalued"), { kind: "page", tab: "undervalued", aliased: false });
  assert.deepEqual(resolveTab("value"), { kind: "page", tab: "undervalued", aliased: true });
  assert.deepEqual(resolveTab("Value stocks"), { kind: "page", tab: "undervalued", aliased: true });
  assert.ok(NAV.find((g) => g.label === "Find stocks")?.items.some((i) => i.id === "undervalued"));
});

test("a real id is not an alias; nothing asked opens Today", () => {
  assert.deepEqual(resolveTab("exploder"), { kind: "page", tab: "exploder", aliased: false });
  assert.deepEqual(resolveTab(null), { kind: "none" });
  assert.deepEqual(resolveTab("  "), { kind: "none" });
});

test("a page's name, now or before, works as an id", () => {
  assert.deepEqual(resolveTab("strongest-tenth"), { kind: "page", tab: "plays", aliased: true });
  assert.deepEqual(resolveTab("politicians-trades"), { kind: "page", tab: "congress", aliased: true });
  assert.deepEqual(resolveTab("stock prices"), { kind: "page", tab: "equity", aliased: true });
});

test("an unknown id is never a silent jump: it says so and offers the nearest pages", () => {
  const r = resolveTab("explosiv");
  assert.equal(r.kind, "unknown");
  assert.ok(r.kind === "unknown" && r.suggestions[0] === "exploder", JSON.stringify(r));
});

test("a misspelled id gets 'did you mean' with the closest page first", () => {
  const r = resolveTab("polymarkt");
  assert.equal(r.kind, "unknown");
  assert.ok(r.kind === "unknown" && r.suggestions[0] === "polymarket", JSON.stringify(r));
  const s = resolveTab("comodities");
  assert.ok(s.kind === "unknown" && s.suggestions[0] === "commodities");
  const t = resolveTab("zzqqxx");
  assert.ok(t.kind === "unknown" && t.suggestions.length === 0 && t.asked === "zzqqxx");
});

test("every alias points at a real page and no alias hides a real id", () => {
  for (const [alias, tab] of Object.entries(TAB_ALIASES)) {
    assert.ok(isTab(tab), `${alias} -> ${tab}`);
    assert.ok(!isTab(alias) || alias === tab, `${alias} shadows a page id`);
  }
});

test("renamed pages keep their old name for search; labels are unique and no group shares a page's name", () => {
  const labels = NAV_ITEMS.map((i) => i.label);
  assert.equal(new Set(labels).size, labels.length);
  for (const g of NAV) if (g.label) assert.ok(!labels.includes(g.label), `group "${g.label}" is also a page`);
  assert.deepEqual(NAV_ITEMS.find((i) => i.id === "plays")?.was, ["Strongest tenth"]);
  assert.deepEqual(NAV_ITEMS.find((i) => i.id === "setups")?.was, ["Patterns"]);
});

test("suggestions are capped and nearest first", () => {
  assert.ok(suggestTabs("crpyto").includes("crypto"));
  assert.ok(suggestTabs("x", 3).length <= 3);
});

test("Recent never repeats what is already on screen, the open page or a pin, and is capped", () => {
  const out = recentToShow(["board", "options", "crypto", "today", "kalshi", "weather", "nfl", "nope"], { current: "crypto", pinned: ["kalshi"], visible: ["today", "board", "options"], max: 3 });
  assert.deepEqual(out, ["weather", "nfl"]);
  assert.deepEqual(recentToShow(["a", "b"], { current: "x", pinned: [], visible: [] }), []);
});

test("picks round: 'buy' opens What to buy and bet on, first group beside Today; the old Picks page keeps its id", () => {
  assert.deepEqual(resolveTab("buy"), { kind: "page", tab: "buy", aliased: false });
  assert.deepEqual(resolveTab("top picks"), { kind: "page", tab: "buy", aliased: true });
  assert.deepEqual(resolveTab("What to buy and bet on"), { kind: "page", tab: "buy", aliased: true });
  assert.deepEqual(resolveTab("picks"), { kind: "page", tab: "picks", aliased: false });
  assert.deepEqual(NAV[0].items.map((i) => i.id), ["today", "buy", "board"]);
});

test("plain reading: 'glossary', 'terms' and 'jargon' open the Glossary, in the Tests & sources group", () => {
  assert.deepEqual(resolveTab("glossary"), { kind: "page", tab: "glossary", aliased: false });
  assert.deepEqual(resolveTab("terms"), { kind: "page", tab: "glossary", aliased: true });
  assert.deepEqual(resolveTab("Dictionary"), { kind: "page", tab: "glossary", aliased: true });
  assert.ok(NAV.find((g) => g.label === "Tests & sources")?.items.some((i) => i.id === "glossary"));
});

// tabs8 (2026-12-19): the side column at 1440 px listed Today and "What to buy and bet on" twice (under Start here,
// then in the unnamed group below; live check of 3103b8b8). Every page shows once, and none is lost.
test("the side column shows each page once, and every menu page somewhere", async () => {
  const { MENU, START_HERE, sidebarGroups } = await import("./nav.ts");
  const { start, groups } = sidebarGroups();
  const ids = [...start, ...groups.flatMap((g) => g.items)].map((i) => i.id);
  const twice = ids.filter((id, n) => ids.indexOf(id) !== n);
  assert.deepEqual(twice, [], `listed twice: ${twice.join(", ")}`);
  assert.deepEqual([...ids].sort(), MENU.flatMap((g) => g.items.map((i) => i.id)).sort());
  assert.deepEqual(start.slice(0, START_HERE.length).map((i) => i.id), [...START_HERE]);
  assert.ok(groups.every((g) => g.label && g.items.length), "no unnamed or empty group below Start here");
  // A menu where a shortcut also sits in a named group still lists it once.
  const dup = sidebarGroups([{ label: "", items: [{ id: "today", label: "Today", hint: "" }] }, { label: "Mine", items: [{ id: "today", label: "Today", hint: "" }, { id: "desk", label: "My desk", hint: "" }] }]);
  assert.deepEqual([...dup.start, ...dup.groups.flatMap((g) => g.items)].map((i) => i.id), ["today", "desk"]);
});

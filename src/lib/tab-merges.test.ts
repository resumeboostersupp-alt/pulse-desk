// node --experimental-strip-types --test src/lib/tab-merges.test.ts
// tabs1 merges (owner 2026-12-13: "Yes merge all the tabs"; research/tabs1-review.md section 5). Nothing deleted: every
// old id, alias, saved link, pinned page, pinned My desk card ("tab:id"), remembered sub-tab, recent and search entry
// still lands on the same page, now shown as a part of its merged tab.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MENU, MENU_ITEMS, NAV, NAV_ITEMS, TAB_FAMILIES, TAB_IDS, familyOf, familyTarget, isTab, menuIdOf, pageTitle, resolveTab, type Tab } from "./nav.ts";
import { readRemembered, resolveView, viewEntries, viewHref, viewsOf, VIEWS_KEY } from "./page-views.ts";
import { pageEntries } from "./palette.ts";
import { readPinned } from "./desk-layout.ts";

// Every page id the site answered to on 2026-12-12 (44 tabs plus Dividends).
const IDS_BEFORE = "today buy board markets equity crypto futures commodities fx strategic live windows screener cheap exploder spikes swing dividends setups plays picks options congress events cryptodev kalshi polymarket bets weather politics nfl props sports econ macro desk holdings portfolio challenge works report record model sources changelog".split(" ");

/** Which merged tab each page now belongs to, by the review's proposal number. */
const M1: Record<number, { name: string; parts: Tab[] }> = {
  1: { name: "Bets", parts: ["kalshi", "polymarket", "bets"] },
  2: { name: "Proof", parts: ["works", "report", "model", "record"] },
  3: { name: "Economy", parts: ["econ", "macro"] },
  5: { name: "Crypto prices", parts: ["crypto", "cryptodev"] },
  6: { name: "My desk", parts: ["desk", "holdings"] },
  8: { name: "NFL", parts: ["nfl", "props"] },
};

test("nothing is deleted: every page id is still a page, once, and still in NAV", () => {
  assert.equal(IDS_BEFORE.length, 45);
  for (const id of IDS_BEFORE) assert.ok(isTab(id), id);
  // plainread (2026-12-13) adds one page, the Glossary, under Tests & sources: nothing before it was removed or moved.
  // smalldeals (2026-12-13) adds Small-company deals under Find stocks.
  // catalysts5 (2026-12-14) adds Catalysts under Find stocks.
  // value1 (2026-12-14) adds Undervalued under Find stocks.
  assert.deepEqual([...TAB_IDS].sort(), [...IDS_BEFORE, "glossary", "deals", "catalysts", "undervalued", "funds"].sort());
  // fund2 (2026-12-31) adds Hedge funds and other big investors under Flows & filings.
  assert.equal(NAV_ITEMS.length, 50);
});

test("merges 1, 2, 3, 5, 6 and 8: each family has the parts the review proposed, host first", () => {
  for (const [n, want] of Object.entries(M1)) {
    const f = TAB_FAMILIES.find((x) => x.proposal === Number(n));
    assert.ok(f, `proposal ${n}`);
    assert.equal(f!.label, want.name);
    assert.deepEqual(f!.parts.map((p) => p.tab), want.parts);
    assert.equal(f!.host, want.parts[0]);
    for (const t of want.parts) assert.equal(familyOf(t), f, `${t} is part of ${want.name}`);
  }
  const all = TAB_FAMILIES.flatMap((f) => f.parts.map((p) => p.tab));
  assert.equal(new Set(all).size, all.length, "no page in two families");
  // tabs11 (owner 2026-12-20): Track record is Proof's fourth part.
  assert.equal(familyOf("record")?.host, "works", "Track record is a part of Proof");
  assert.equal(familyOf("sources"), null);
});

test("the menu shows each family once, under its name, at its host's place; other parts only through the part row", () => {
  const ids = MENU_ITEMS.map((i) => i.id);
  for (const f of TAB_FAMILIES) {
    assert.equal(ids.filter((id) => f.parts.some((p) => p.tab === id)).length, 1, f.label);
    assert.ok(ids.includes(f.host));
    assert.equal(MENU_ITEMS.find((i) => i.id === f.host)!.label, f.label);
    const hostGroup = NAV.find((g) => g.items.some((i) => i.id === f.host))!.label;
    assert.ok(MENU.find((g) => g.label === hostGroup)!.items.some((i) => i.id === f.host));
  }
  const hidden = TAB_FAMILIES.reduce((n, f) => n + f.parts.length - 1, 0);
  assert.equal(MENU_ITEMS.length, NAV_ITEMS.length - hidden);
  // The menu's old name is still searchable on the family entry.
  assert.ok(MENU_ITEMS.find((i) => i.id === "kalshi")!.was!.includes("Kalshi"));
});

test("every old id, alias and saved link opens the same page as before (now a part)", () => {
  const cases: Array<[string, Tab]> = [
    ["kalshi", "kalshi"], ["polymarket", "polymarket"], ["bets", "bets"], ["poly", "polymarket"], ["kalshi-board", "kalshi"], ["Kalshi vs Polymarket", "bets"], ["both-exchanges", "bets"],
    ["works", "works"], ["what-works", "works"], ["report", "report"], ["tests", "report"], ["daily-check", "report"], ["model", "model"], ["how-the-model-works", "model"],
    ["econ", "econ"], ["economy", "econ"], ["macro", "macro"], ["macro-tests", "macro"], ["inflation", "macro"],
    ["crypto", "crypto"], ["cryptodev", "cryptodev"], ["crypto-dev", "cryptodev"], ["Crypto dev ranking", "cryptodev"],
    ["desk", "desk"], ["watchlists", "desk"], ["holdings", "holdings"], ["watchlist", "holdings"], ["my-holdings", "holdings"],
    ["nfl", "nfl"], ["props", "props"], ["nfl-props", "props"], ["player-props", "props"],
    // The families' own names.
    ["proof", "works"], ["prediction markets", "kalshi"],
  ];
  for (const [asked, page] of cases) {
    const r = resolveTab(asked);
    assert.equal(r.kind, "page", asked);
    assert.equal((r as { tab: Tab }).tab, page, asked);
  }
});

test("a family's menu entry opens the part used last, else its host; any part lights the entry", () => {
  assert.equal(familyTarget("kalshi", []), "kalshi");
  assert.equal(familyTarget("kalshi", ["today", "polymarket", "bets"]), "polymarket", "newest first");
  assert.equal(familyTarget("desk", ["holdings"]), "holdings");
  assert.equal(familyTarget("buy", ["polymarket"]), "buy", "a page on its own opens itself");
  assert.equal(familyTarget("polymarket", []), "polymarket", "a part named directly (a pin) opens that part");
  assert.equal(menuIdOf("props"), "nfl");
  assert.equal(menuIdOf("macro"), "econ");
  assert.equal(menuIdOf("swing"), "swing");
});

test("pins and recents of a part keep landing on that part, listed as 'Family › Part'", () => {
  assert.equal(pageTitle("polymarket"), "Bets › Polymarket");
  assert.equal(pageTitle("report"), "Proof › Tests");
  assert.equal(pageTitle("holdings"), "My desk › Holdings");
  // tabs11: Swing setups is a family now (Chart patterns joined it).
  assert.equal(pageTitle("swing"), "Swing setups › Rankings and setups");
  assert.equal(pageTitle("setups"), "Swing setups › Chart patterns");
  assert.equal(pageTitle("record"), "Proof › Track record");
  // desk.tsx keeps pins and recents by id, checked against TAB_IDS: every part id is still valid.
  for (const f of TAB_FAMILIES) for (const p of f.parts) assert.ok(TAB_IDS.includes(p.tab));
});

test("remembered sub-tabs (localStorage pulse-desk-views) and ?v= addresses of every part still open the same sub-tab", () => {
  assert.equal(VIEWS_KEY, "pulse-desk-views");
  const stored = JSON.stringify({ kalshi: "events", polymarket: "record", bets: "mismatches", report: "health", model: "accuracy", econ: "money", macro: "tests", crypto: "dev", nfl: "standings", props: "model" });
  const mem = readRemembered(stored);
  assert.deepEqual(mem, JSON.parse(stored), "nothing in the memory is dropped");
  for (const [tab, key] of Object.entries(mem)) {
    assert.equal(resolveView(tab as Tab, null, key), key, tab);
    assert.equal(resolveView(tab as Tab, key, null), key, `${tab} ?v=${key}`);
  }
  assert.equal(viewHref("polymarket", "record"), "/?tab=polymarket&v=record");
  assert.equal(viewHref("report", "health"), "/?tab=report&v=health");
  assert.ok(viewsOf("polymarket") && viewsOf("props") && viewsOf("macro"));
});

test("search: every part is still an entry, under its own name, found by its family's name too", () => {
  const pages = pageEntries();
  for (const f of TAB_FAMILIES) {
    for (const p of f.parts) {
      const e = pages.find((x) => x.tab === p.tab);
      assert.ok(e, p.tab);
      assert.equal(e!.title, NAV_ITEMS.find((i) => i.id === p.tab)!.label, "own name kept");
      assert.ok((e!.words ?? "").includes(f.label), `${p.tab} found by "${f.label}"`);
      assert.ok(e!.sub.startsWith(`${f.label} › `));
    }
  }
  const views = viewEntries();
  for (const t of ["polymarket", "bets", "report", "model", "macro", "props"] as Tab[]) assert.ok(views.some((v) => v.tab === t), `${t}'s sub-tabs are searchable`);
});

test("pinned My desk cards ('tab:id') of a part still find their card", () => {
  const pins = readPinned(JSON.stringify([{ tab: "crypto", card: "bigmove" }, { tab: "crypto", card: "glance" }]));
  assert.equal(pins.length, 2);
  const desk = readFileSync(new URL("../components/desk.tsx", import.meta.url), "utf8");
  for (const p of pins) assert.match(desk, new RegExp(`tab: "${p.tab}", id: "${p.card}"`), `${p.tab}:${p.card} still registered`);
  // The registry is keyed `${tab}:${id}` with the card's own tab, never a family's.
  assert.match(desk, /\.map\(\(def\) => \[`\$\{def\.tab\}:\$\{def\.id\}`, def\]\)/);
});

test("the desk wires it at the menu level: part row above every page, menu from MENU, families on the bottom bar", () => {
  const desk = readFileSync(new URL("../components/desk.tsx", import.meta.url), "utf8");
  assert.match(desk, /<FamilyBar tab=\{tab\} onGo=\{go\} \/>/);
  // tabs8: the side column is MENU through sidebarGroups (nav.ts), so each page shows once.
  assert.match(desk, /const SIDEBAR = sidebarGroups\(\);/);
  assert.match(desk, /\{SIDEBAR\.groups\.map\(\(group\) => \{\s+const label = group\.label \|\| "Start";\s+const current/);
  assert.match(desk, /go\(familyTarget\(id, recent\)\)/, "bottom bar");
  assert.ok(!/id: "polymarket", label: "Polymarket", Icon/.test(desk), "Polymarket left the bottom bar: it is a part of Bets");
  const bar = readFileSync(new URL("../components/ui/family-bar.tsx", import.meta.url), "utf8");
  assert.match(bar, /aria-current=\{on \? "page" : undefined\}/);
  assert.match(bar, /min-h-11/, "44px tap targets on a phone");
});

// --- tabs1-m2: proposals 4, 7, 10 and 11 (9, Strategic materials into Commodities, waits for the shortages work) ---
import { digitView, viewEntries as allViewEntries } from "./page-views.ts";

const M2: Record<number, { name: string; parts: Tab[] }> = {
  4: { name: "Model lists", parts: ["plays", "picks", "portfolio", "challenge"] },
  7: { name: "Buying windows", parts: ["windows", "board"] },
  10: { name: "Swing setups", parts: ["swing", "setups"] },
};

test("merges 4, 7 and 10: the parts the review proposed, host first", () => {
  for (const [n, want] of Object.entries(M2)) {
    const f = TAB_FAMILIES.find((x) => x.proposal === Number(n));
    assert.ok(f, `proposal ${n}`);
    assert.equal(f!.label, want.name);
    assert.deepEqual(f!.parts.map((p) => p.tab), want.parts);
    for (const t of want.parts) assert.equal(menuIdOf(t), want.parts[0]);
  }
  // uiux7 (2026-12-13): proposal 9 is done now shortages is live; see the Strategic materials test below.
  assert.deepEqual(TAB_FAMILIES.map((f) => f.proposal).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.equal(MENU_ITEMS.length, 45 - 8 - 5 - 1 + 1 + 1 + 1 + 1 - 1 + 1, "fund2: one entry more, Hedge funds and other big investors; tabs11: Track record into Proof, one entry fewer; 45 pages, 37 entries after m1, 32 after m2, 31 after proposal 9, plus the Glossary (plainread), Small-company deals (smalldeals), Catalysts (catalysts5) and Undervalued (value1)");
});

test("Model lists says plainly that none of them passed, on every part", () => {
  const f = familyOf("challenge")!;
  assert.match(f.note ?? "", /None of these four lists has passed a registered test/);
  assert.match(f.hint, /none has passed a test/);
  const bar = readFileSync(new URL("../components/ui/family-bar.tsx", import.meta.url), "utf8");
  assert.match(bar, /family\.note \?/);
});

test("old ids, aliases and remembered sub-tabs of the m2 parts land where they did", () => {
  const cases: Array<[string, Tab]> = [
    ["plays", "plays"], ["strongest-tenth", "plays"], ["momentum", "plays"], ["picks", "picks"], ["Picks", "picks"], ["portfolio", "portfolio"], ["model-portfolio", "portfolio"], ["challenge", "challenge"], ["1k", "challenge"],
    ["board", "board"], ["todays-board", "board"], ["scoreboard", "board"], ["windows", "windows"], ["buying-windows", "windows"],
    ["screener", "screener"], ["scanner", "screener"], ["setups", "setups"], ["patterns", "setups"], ["chart-patterns", "setups"],
  ];
  for (const [asked, page] of cases) assert.equal((resolveTab(asked) as { tab: Tab }).tab, page, asked);
  const stored = JSON.stringify({ plays: "tests", picks: "research", portfolio: "scored", challenge: "days", board: "scoreboard", windows: "record", screener: "short", setups: "revenue", events: "themes" });
  const mem = readRemembered(stored);
  assert.deepEqual(mem, JSON.parse(stored));
  for (const [tab, key] of Object.entries(mem)) assert.equal(resolveView(tab as Tab, key, null), key, tab);
  assert.equal(pageTitle("board"), "Buying windows › Today's board");
  assert.equal(familyTarget("plays", ["challenge"]), "challenge");
});

test("proposal 11: News's 'AI, health and films' leaves the sub-tab row but is not deleted", () => {
  const ev = viewsOf("events")!;
  const themes = ev.views.find((v) => v.key === "themes")!;
  assert.equal(themes.offBar, true);
  assert.equal(resolveView("events", "themes", null), "themes", "its address still opens it");
  assert.equal(resolveView("events", null, "themes"), "themes", "a remembered choice still opens it");
  assert.equal(viewHref("events", "themes"), "/?tab=events&v=themes");
  assert.ok(allViewEntries().some((v) => v.tab === "events" && v.key === "themes"), "still found by the search");
  assert.equal(digitView("events", "1"), "stream");
  assert.equal(digitView("events", "4"), null, "no number for a sub-tab off the row");
  assert.equal(digitView("events", "0"), "all", "Everything still holds it");
  const ui = readFileSync(new URL("../components/ui/page-views.tsx", import.meta.url), "utf8");
  assert.match(ui, /views\.filter\(\(v\) => !v\.offBar \|\| v\.key === active\)/, "shown on the row while it is the open one");
});

test("a part's group (breadcrumb, open menu group) is its family entry's group", () => {
  const desk = readFileSync(new URL("../components/desk.tsx", import.meta.url), "utf8");
  assert.match(desk, /const here = NAV\.find\(\(group\) => group\.items\.some\(\(item\) => item\.id === menuIdOf\(tab\)\)\)/);
  // uiux8: the breadcrumb's parts come from crumbOf (src/lib/uiux8/wayfinding.ts), which reads the same group.
  assert.match(desk, /const crumb = crumbOf\(tab, /);
  const way = readFileSync(new URL("./uiux8/wayfinding.ts", import.meta.url), "utf8");
  assert.match(way, /const group = groupOf\(menuIdOf\(tab\)\)/);
  assert.equal(NAV.find((g) => g.items.some((i) => i.id === menuIdOf("challenge")))!.label, "Find stocks");
});

// --- uiux7: proposal 9, Strategic materials into Commodities (shortages is live, 2026-12-13) ---
test("proposal 9: Strategic materials is a part of Commodities; its id, aliases and sub-tabs still land on it", () => {
  const f = familyOf("strategic");
  assert.ok(f);
  assert.equal(f!.proposal, 9);
  assert.equal(f!.label, "Commodities");
  assert.equal(f!.host, "commodities");
  assert.deepEqual(f!.parts.map((p) => p.tab), ["commodities", "strategic"]);
  assert.equal(menuIdOf("strategic"), "commodities");
  assert.ok(isTab("strategic"), "the page itself stays");
  assert.ok(!MENU_ITEMS.some((i) => i.id === "strategic"), "one menu entry for the family");
  for (const asked of ["strategic", "strategic-materials", "minerals", "mines"]) assert.equal((resolveTab(asked) as { tab: Tab }).tab, "strategic", asked);
  assert.equal(pageTitle("strategic"), "Commodities › Strategic materials");
  assert.equal(familyTarget("commodities", ["strategic"]), "strategic");
});

// --- tabs11 (owner 2026-12-20, "Yes to all three decisions"): Track record into Proof, Chart patterns into Swing setups ---
import { movedView, viewForAnchor, viewsOf as viewsOfTab } from "./page-views.ts";

test("tabs11: every old Track record and Chart patterns address still lands on the same page and sub-tab", () => {
  for (const [asked, page] of [["record", "record"], ["Record", "record"], ["track-record", "record"], ["collector", "record"], ["setups", "setups"], ["patterns", "setups"], ["chart-patterns", "setups"], ["setup", "setups"], ["swing", "swing"]] as Array<[string, Tab]>) {
    assert.equal((resolveTab(asked) as { tab: Tab }).tab, page, asked);
  }
  // Every sub-tab of both pages: its ?v= address resolves to itself and its link is the same address as before.
  for (const tab of ["record", "setups"] as const) {
    const keys = viewsOfTab(tab)?.views.map((v) => v.key) ?? [];
    assert.ok(keys.length > 0, tab);
    for (const k of keys) {
      assert.equal(resolveView(tab, k, null), k, `${tab} ${k}`);
      const href = viewHref(tab, k);
      assert.ok(href === `/?tab=${tab}&v=${k}` || (href === `/?tab=${tab}` && viewsOfTab(tab)?.fallback === k), href);
    }
  }
  // Track record's edge table moved to Proof › Tests: the old sub-tab address and its anchor open it there.
  assert.deepEqual(movedView("record", "edge"), { tab: "report", v: "edge" });
  assert.deepEqual(movedView("record", null, "pm-edge"), { tab: "report", v: "edge" });
  assert.equal(movedView("record", "calls"), null);
  assert.equal(movedView("record", null, null), null);
  assert.equal(viewForAnchor("report", "pm-edge"), "edge");
  assert.equal(resolveView("report", "edge", null), "edge");
  const desk = readFileSync(new URL("../components/desk.tsx", import.meta.url), "utf8");
  assert.match(desk, /const moved = route\.kind === "page" \? movedView\(route\.tab, params\.get\(VIEW_PARAM\)/, "the address reader applies it");
  assert.match(desk, /<View k="register"><RegisterLead \/><\/View>[\s\S]{0,200}<View k="edge"><PmEdgeTable \/><\/View>/, "the edge table renders under Tests");
  assert.equal((desk.match(/<PmEdgeTable \/>/g) ?? []).length, 1, "and only there: the duplicate is gone");
  // Each lands under its new family; the old families no longer hold them.
  assert.equal(menuIdOf("record"), "works");
  assert.equal(menuIdOf("setups"), "swing");
  assert.equal(familyOf("screener"), null, "the Screener is its own tab again");
  assert.equal(familyTarget("works", ["record"]), "record", "Proof opens on Track record when it was the part used last");
});

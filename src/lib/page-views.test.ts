import test from "node:test";
import assert from "node:assert/strict";
import { NAV_ITEMS, TAB_IDS, type Tab } from "./nav.ts";
import { ALL_VIEW, PAGE_VIEWS, digitView, readRemembered, resolveView, viewEntries, viewForAnchor, viewForCard, viewHref, viewsOf, withRemembered } from "./page-views.ts";
import { rankPalette, subTabEntries } from "./palette.ts";
import { stepRow } from "./row-step.ts";

const tabs = Object.keys(PAGE_VIEWS) as Tab[];

test("every tab with sub-tabs is a real page, and its list is well formed", () => {
  assert.ok(tabs.length >= 25, `sub-tabs on ${tabs.length} tabs`);
  for (const tab of tabs) {
    assert.ok(TAB_IDS.includes(tab), `${tab} is a page`);
    const def = viewsOf(tab)!;
    const keys = def.views.map((v) => v.key);
    assert.ok(keys.length >= 2, `${tab} has at least two sub-tabs`);
    assert.ok(keys.length <= 9, `${tab}: every sub-tab has a number key`);
    assert.equal(new Set(keys).size, keys.length, `${tab}: no key twice`);
    assert.ok(!keys.includes(ALL_VIEW), `${tab}: "all" is reserved for Everything`);
    assert.ok(keys.includes(def.fallback), `${tab}: the default is one of its sub-tabs`);
    for (const v of def.views) {
      assert.match(v.key, /^[a-z][a-z0-9-]*$/, `${tab}/${v.key}: an address-safe key`);
      assert.ok(v.label.length >= 3 && v.label.length <= 32, `${tab}/${v.key}: a short label (${v.label})`);
      assert.ok(v.hint && v.hint.length > 10, `${tab}/${v.key}: says what is in it`);
    }
    const labels = def.views.map((v) => v.label);
    assert.equal(new Set(labels).size, labels.length, `${tab}: no label twice`);
  }
});

test("every card of a grid page sits in a sub-tab that exists", () => {
  for (const tab of tabs) {
    const def = viewsOf(tab)!;
    for (const [card, view] of Object.entries(def.cards ?? {})) for (const k of view.split(" ")) assert.ok(def.views.some((v) => v.key === k), `${tab}: card ${card} names sub-tab ${k}`);
  }
  assert.equal(viewForCard("exploder", "squeeze"), "squeeze");
  assert.equal(viewForCard("cheap", "lists"), "growing news price", "the Under $10 lists card spans its three list sub-tabs (u10explode2: early revenue joined Growing revenue)");
  assert.equal(viewForCard("cheap", "today"), "today", "Today's 10 is its own sub-tab, the default");
  assert.equal(viewForCard("exploder", "not-a-card"), null, "an unlisted card shows in every sub-tab");
  assert.equal(viewForCard("desk", "anything"), null, "a page with no sub-tabs hides nothing");
});

test("the address wins over the memory, the memory over the default, and junk falls back", () => {
  assert.equal(resolveView("kalshi", null, null), "opportunities");
  assert.equal(resolveView("kalshi", "record", "events"), "record");
  assert.equal(resolveView("kalshi", null, "events"), "events");
  assert.equal(resolveView("kalshi", "nope", "events"), "events");
  assert.equal(resolveView("kalshi", "nope", "gone"), "opportunities");
  assert.equal(resolveView("kalshi", " ALL ", null), ALL_VIEW, "Everything is always allowed");
  assert.equal(resolveView("desk", "anything", null), ALL_VIEW, "a page with no sub-tabs is its whole self");
});

test("old links keep working: a tab's plain address opens its default, and old #anchors open their sub-tab", () => {
  for (const tab of tabs) {
    const def = viewsOf(tab)!;
    assert.equal(viewHref(tab, def.fallback), tab === "today" ? "/" : `/?tab=${tab}`, `${tab}: the default writes no ?v=`);
    assert.equal(viewHref(tab, ALL_VIEW), tab === "today" ? "/?v=all" : `/?tab=${tab}&v=all`);
  }
  assert.equal(viewForAnchor("kalshi", "bet-gaps"), "record");
  assert.equal(viewForAnchor("polymarket", "bet-extras"), "record");
  assert.equal(viewForAnchor("report", "daily-check"), "health");
  assert.equal(viewForAnchor("model", "test-2026-12-08-swing-history"), "tests", "a registered test's anchor opens the tests sub-tab");
  assert.equal(viewForAnchor("model", "model-forward"), "forward");
  assert.equal(viewForAnchor("commodities", "commod-wti"), "cards");
  assert.equal(viewForAnchor("commodities", "chokepoints"), "lanes");
  // tabs11: the edge table moved to Proof › Tests; its anchor opens it there (and movedView sends the old Record address on).
  assert.equal(viewForAnchor("report", "pm-edge"), "edge");
  assert.equal(viewForAnchor("kalshi", "unknown-id"), null);
  assert.equal(viewForAnchor("desk", "bet-gaps"), null);
});

test("keys 1 to 9 open the nth sub-tab and 0 opens Everything", () => {
  assert.equal(digitView("kalshi", "1"), "opportunities");
  assert.equal(digitView("kalshi", "2"), "events");
  assert.equal(digitView("kalshi", "6"), "record");
  assert.equal(digitView("kalshi", "7"), null, "no seventh sub-tab");
  assert.equal(digitView("kalshi", "0"), ALL_VIEW);
  assert.equal(digitView("kalshi", "a"), null);
  assert.equal(digitView("desk", "1"), null);
});

test("the remembered sub-tab: only real ones are kept, and choosing the default forgets it", () => {
  assert.deepEqual(readRemembered('{"kalshi":"record","nfl":"gone","nope":"x","cheap":"all"}'), { kalshi: "record", cheap: "all" });
  assert.deepEqual(readRemembered("not json"), {});
  assert.deepEqual(readRemembered("[1,2]"), {});
  assert.deepEqual(readRemembered(null), {});
  assert.deepEqual(withRemembered({}, "kalshi", "record"), { kalshi: "record" });
  assert.deepEqual(withRemembered({ kalshi: "record" }, "kalshi", "opportunities"), {});
});

test("the search lists every sub-tab of every tab, and finds one by its page and its name", () => {
  const entries = viewEntries();
  const expected = tabs.reduce((n, t) => n + viewsOf(t)!.views.length + 1, 0);
  assert.equal(entries.length, expected);
  for (const e of entries) assert.ok(NAV_ITEMS.some((i) => i.id === e.tab && i.label === e.page));
  const palette = subTabEntries();
  assert.equal(new Set(palette.map((e) => e.key)).size, palette.length, "no key twice");
  const top = (q: string) => rankPalette(palette, q).flatMap((g) => g.items)[0];
  assert.deepEqual([top("kalshi record")?.tab, top("kalshi record")?.view], ["kalshi", "record"]);
  assert.equal(top("squeeze watch")?.view, "squeeze");
  assert.equal(top("collector")?.view, "collector");
  assert.equal(top("shipping chokepoints")?.view, "lanes");
  assert.equal(top("under $10 everything")?.view, ALL_VIEW);
});

test("the second batch of tabs: each opens on its first section and old anchors still land", () => {
  for (const tab of ["portfolio", "spikes", "strategic", "challenge", "props", "sources"] as const satisfies readonly Tab[]) {
    const page = viewsOf(tab);
    assert.ok(page, `${tab} has sub-tabs`);
    assert.equal(resolveView(tab, null, null), page!.views[0].key, `${tab} opens on its first sub-tab`);
    assert.equal(resolveView(tab, "nope", null), page!.views[0].key);
    assert.equal(resolveView(tab, ALL_VIEW, null), ALL_VIEW);
  }
  assert.equal(viewForAnchor("sources", "source-watch"), "watch");
  assert.equal(viewForAnchor("sources", "src-yahoo"), "list");
  assert.ok(viewsOf("live")!.views.some((v) => v.key === "tape"));
});

test("the drawer's next and previous stop at the ends", () => {
  assert.equal(stepRow(0, 3, 1), 1);
  assert.equal(stepRow(2, 3, 1), null);
  assert.equal(stepRow(0, 3, -1), null);
  assert.equal(stepRow(1, 3, -1), 0);
  assert.equal(stepRow(-1, 3, 1), 0);
  assert.equal(stepRow(-1, 3, -1), 2);
  assert.equal(stepRow(0, 0, 1), null);
});

test("u10explode2 (owner 2026-12-14): Under $10 and Explosive open on Today's 10, and their loading shells name it first", async () => {
  const { TAB_SHELL } = await import("./tab-shell.ts");
  assert.equal(resolveView("cheap", null, null), "today");
  assert.equal(resolveView("exploder", null, null), "top");
  assert.equal(viewForCard("exploder", "today"), "top");
  assert.equal(TAB_SHELL.cheap?.sections[0], "Today's 10");
  assert.equal(TAB_SHELL.exploder?.sections[0], "Today's 10");
  // Every section the Explosive shell names is on the default view (the deployed shell named three that were not).
  for (const name of TAB_SHELL.exploder!.sections) assert.ok(["Today's 10", "Most likely to explode next", "Just happened", "Every scored stock: most likely to move big"].includes(name), name);
});

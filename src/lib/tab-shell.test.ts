import { test } from "node:test";
import assert from "node:assert/strict";
import { TAB_SHELL, firstTab, loadingLine, shellFor } from "./tab-shell.ts";
import { TAB_IDS } from "./nav.ts";

const STOCK_TABS = ["equity", "windows", "live", "markets", "screener", "setups", "cheap", "exploder", "spikes", "options", "congress", "plays", "picks"] as const;

test("every stock tab has a shell with a question, sections and what is loading", () => {
  for (const t of STOCK_TABS) {
    const s = TAB_SHELL[t];
    assert.ok(s, t);
    assert.ok(s!.question.length > 10, t);
    assert.ok(s!.sections.length >= 2, t);
    assert.match(loadingLine(s!), /^Loading .+…$/);
  }
});

test("shell keys are real page ids", () => {
  for (const k of Object.keys(TAB_SHELL)) assert.ok((TAB_IDS as string[]).includes(k), k);
});

test("a page without its own shell says what it is for in the menu's words, not its name again (uiux3)", () => {
  const s = shellFor("weather", "Weather bets");
  assert.equal(s.question, "Temperature bets against forecasts");
  assert.deepEqual(s.sections, []);
  for (const id of TAB_IDS) assert.notEqual(shellFor(id, "Same name").question, "Same name", id);
});

test("firstTab: the address's page is the first page drawn", () => {
  assert.equal(firstTab("exploder"), "exploder");
  assert.equal(firstTab("explosive"), "exploder");
  assert.equal(firstTab(undefined, "AAPL"), "markets");
  assert.equal(firstTab(undefined), "today");
  assert.equal(firstTab("no-such-page-xyz"), "today");
  assert.equal(firstTab(42), "today");
});

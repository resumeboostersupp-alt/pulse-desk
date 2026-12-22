// uiux3 (owner 12-22: "Let's also continue improving the ui/ux"): the first screens, the slow and tall pages, and the
// accessibility checks this round fixed. Layout only: no figure, rule or rating word is changed here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PANEL_IDLE_MS, panelsDrawn } from "./panels-drawn.ts";

const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("Today's first-visit guide is one closed line; its five steps and the advice note are still inside it", () => {
  const ui = src("components/plain/new-here.tsx");
  assert.match(ui, /<details>\s*<summary className="flex min-h-11/);
  assert.match(ui, /<h2 id="new-here-title"[^>]*>New here\? Start with these five things<\/h2>/, "the heading the site map lists is still an h2");
  assert.match(ui, /NEW_HERE\.map/);
  assert.match(ui, /Nothing on this site is advice\./);
  assert.doesNotMatch(ui, /<details open/);
});

test("a market page draws its open in-page tab first and the closed ones once the browser is idle", () => {
  const keys = ["signals", "company", "flows", "context"] as const;
  const none = new Set<(typeof keys)[number]>();
  assert.deepEqual([...panelsDrawn(keys, "signals", none, false)], ["signals"]);
  // Opening another tab draws it at once and keeps the first one.
  assert.deepEqual([...panelsDrawn(keys, "flows", new Set(["signals"] as const), false)].sort(), ["flows", "signals"]);
  // "Everything" and an idle browser draw every panel.
  assert.deepEqual([...panelsDrawn(keys, "all", none, false)], [...keys]);
  assert.deepEqual([...panelsDrawn(keys, "signals", none, true)], [...keys]);
  assert.ok(PANEL_IDLE_MS > 0 && PANEL_IDLE_MS <= 5_000);
  const ui = src("components/ui/page-tabs.tsx");
  assert.match(ui, /requestIdleCallback\(\(\) => setIdle\(true\), \{ timeout: PANEL_IDLE_MS \}\)/);
  assert.match(ui, /drawn\.current\.has\(t\.key\) \? panels\[t\.key\] : null/);
});

test("the tall phone lists start short with Show all (Polymarket favourites, Screen everything)", () => {
  assert.match(src("components/bet-picks.tsx"), /<PhoneList first=\{4\} total=\{winners\.length\} noun="favourites"/);
  const every = src("components/screener-every.tsx");
  assert.match(every, /<PhoneList key=\{ok\.page\} first=\{10\} total=\{ok\.rows\.length\} noun="on this page"/);
  // The pager is the list's "after": a phone sees it once the rows are open, never two buttons at once.
  assert.match(every, /after=\{\s*<div className="flex items-center justify-between/);
});

test("Economy › World holds each OECD block's height while it reads", () => {
  const ui = src("components/global-macro.tsx");
  assert.equal((ui.match(/hold=\{WORLD_HOLD\.(cli|table)\}/g) ?? []).length, 3);
});

test("the bet tabs' own explainer is not a second control named 'How to read this page'", () => {
  const ui = src("components/bets.tsx");
  assert.match(ui, /How these prices are read/);
  assert.doesNotMatch(ui, />\s*How to read this page\s*</);
});

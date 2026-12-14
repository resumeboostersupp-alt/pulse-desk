// ux1 (owner 2026-12-14: "continue making upgrades to each tab and our charts and the ui/ux. Everything from back end
// to front end"; "You need To clearly indicate if something is a buy or not"). Pure parts and the source facts each
// stage rests on. The live check is the proof of the page-weight figures; these keep the mechanism from sliding back.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ALL_VIEW, foldsInAll, viewForAnchor, viewsOf } from "./page-views.ts";

const source = (f: string) => readFileSync(new URL(`../components/${f}`, import.meta.url), "utf8");

// ------------------------------------------------------------------ stage A: page weight

// Live check 49368940963 (build 5da8014d): every Model sub-tab rendered 86,889 words, every Exploder sub-tab 18,000-36,000
// on a page 1,250-2,200 px tall, because each View mounted every other sub-tab hidden.
test("stage A: a View mounts on first show and stays mounted; `eager` opts out; the old `lazy` prop is accepted", () => {
  const src = source("ui/page-views.tsx");
  assert.match(src, /export function View\(\{ k, children, className = "", defer = false, eager = false \}/);
  assert.match(src, /const isLazy = !eager \|\| deferred;/);
  assert.match(src, /\{isLazy && !seen\.current \? null : children\}/);
  assert.match(src, /lazy\?: boolean;/);
  // A search or old link naming something inside a part not yet mounted mounts it.
  assert.match(src, /window\.addEventListener\(WANT_EVENT, onWant, \{ once: true \}\)/);
  // An old #sec- address asks the unmounted parts to mount before it gives up.
  assert.match(src, /if \(tries === 3\) window\.dispatchEvent\(new CustomEvent\(WANT_EVENT, \{ detail: hash \}\)\);/);
});

test("stage A: Everything folds every sub-tab but the default on the tabs over the word budget", () => {
  for (const tab of ["model", "cheap", "record", "nfl", "screener", "works", "buy", "weather", "sports", "commodities", "exploder", "report", "sources"]) {
    const def = viewsOf(tab);
    assert.ok(def?.foldInAll, `${tab} folds Everything`);
    assert.equal(foldsInAll(tab, def!.fallback, ALL_VIEW), false, `${tab}: its default is drawn in full`);
    const other = def!.views.find((v) => v.key !== def!.fallback)!;
    assert.equal(foldsInAll(tab, other.key, ALL_VIEW), true, `${tab}: ${other.key} folds on Everything`);
    assert.equal(foldsInAll(tab, other.key, other.key), false, `${tab}: ${other.key}'s own sub-tab draws it`);
  }
});

test("stage A: a plain #link into a closed or unmounted sub-tab opens it; Buy's record ids are declared", () => {
  assert.equal(viewForAnchor("buy", "record-stocks"), "record");
  assert.equal(viewForAnchor("model", "test-2026-12-02-price-target-12m"), "tests");
  const desk = source("desk.tsx");
  assert.match(desk, /closest<HTMLAnchorElement>\("a\[href\^='#'\]"\)/);
  assert.match(desk, /if \(el && !el\.closest\("\[data-view\]\[hidden\]"\)\) return;/);
});

test("stage A: the market page header carries the verdict, read once with the Signal card", () => {
  const card = source("signal-card.tsx");
  assert.match(card, /export function useAssetVerdict\(/);
  assert.match(card, /export function HeaderVerdict\(/);
  // One request per market for both: a module memo, five minutes, failures not kept.
  assert.match(card, /const answerMemo = new Map</);
  assert.match(card, /v\.unavailable && answerMemo\.get\(key\) === hit && answerMemo\.delete\(key\)/);
  // Both read through the hook; nothing else calls the server function.
  assert.equal((card.match(/useServerFn\(loadAssetSignal\)/g) ?? []).length, 1);
  assert.match(card, /const \{ answer, loading, read, waitingForChart, card \} = useAssetVerdict\(/);
  const desk = source("desk.tsx");
  assert.match(desk, /<HeaderVerdict\s+kind=\{selected\.kind\}/);
  // The header's "why" lands on the card, which carries the id on every state.
  assert.equal((card.match(/<section id="signal"/g) ?? []).length, 2);
});

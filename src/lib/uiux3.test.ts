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

// The bet panel (owner 12-22, a photo of one bet's panel: "We also need to improve this ui per bet"): a summary on top,
// figures in small tables, each fact said once, no test id in the reading text, money under 1¢ a pair folded.
test("bet panel: summary of four cells and one no-edge line; the full sentences in one fold", () => {
  const v = src("components/bet-value.tsx");
  for (const k of ["1 · Market's pick", "Cheapest after fees", "2 · Our record at this price", "3 · Site's pick"]) assert.ok(v.includes(`<dt className={DT}>${k}</dt>`), k);
  assert.match(v, /<span className="font-medium">No edge:<\/span> no test here beat the market on this kind of question/);
  assert.match(v, /<Fold summary="The card in full sentences"/);
  // Every evidence line stays: the record sentence, the favourite caveat, the break-even and both exchanges' prices.
  assert.match(v, /Our record at this price: \{card\.record \? recordSentence\(card\.venue, card\.record, luck\)/);
  assert.match(v, /The market's own favourite, not an edge/);
  assert.match(v, /read both exchanges' rules before comparing/);
  assert.match(v, /<VerdictLines verdict=\{verdict\}/);
  // The site's pick names its test by a link, never an id in the text.
  assert.doesNotMatch(v, /test \{card\.site\.testId\}/);
});

test("bet panel: money on the table leads only from 1¢ a pair (one price tick); lock-in sets always", async () => {
  const v = src("components/bet-value.tsx");
  assert.match(v, /export const MONEY_SHOWN = 0\.01;/);
  assert.match(v, /export const moneyShown = \(m: \{ kind: string; profit: number \}\) => m\.kind === "lock-in set" \|\| m\.profit >= MONEY_SHOWN;/);
  assert.match(v, /const money = card\.money\.filter\(moneyShown\);/);
  assert.match(v, /Under 1¢ a pair after fees/);
});

test("bet panel: the media and sentiment sections say each fact once and print no test id in their text", () => {
  const m = src("components/bet-media-sections.tsx");
  // One count line: the summary only when nothing is counted; the coverage count when something is.
  assert.match(m, /!counted \? \(\s*<>\s*<p className="mt-0\.5 text-\[13px\] text-muted">\{m\.summary\}<\/p>/);
  assert.match(m, /\{m\.mood && <MoodLine mood=\{m\.mood\} state=\{m\.state\} compact \/>\}/);
  assert.match(m, /stance && stance\.balance\.word !== "none"/);
  assert.match(m, /<TestedChip id=\{MEDIA_TESTS\[MEDIA_TESTS\.length - 1\]\} title=\{TEST_NOTE\} \/>/);
  assert.doesNotMatch(m, /\{TEST_NOTE\}\s*<\/p>/, "the test ids are not in the reading text");
  assert.doesNotMatch(m, /This event's usual is/);
  assert.match(m, /const TIER_WORD: Record<number, string> = \{ 1: "Top outlet", 2: "Established", 3: "Minor source" \};/);
  assert.match(m, /\["Volume against usual", /);
  const o = src("components/bet-outside-stored.tsx");
  assert.match(o, /<Fold summary="Why each source is here"/);
  assert.match(src("components/bet-outside-view.tsx"), /\{compact \? \(\s*<Fold summary=\{`How the \$\{pct\(v\.chance\)\} is made`\}/);
});

// Part b: accessibility. The scan reads every component's syntax tree (a11y-scan.ts). Before this round, on the same
// scan: 5 click-only rows, 9 tables with no header cell, 17 faded-text sites. What is left sits in sentiment5's surface
// (sentiment-gauges.tsx) and is written down for the integrator in the audit; desk.tsx's two were fixed once formulas2 landed.
test("accessibility scan: no click without a key, no table without a header cell, no faded text outside the noted files", async () => {
  const { scanComponents } = await import("./a11y-scan.ts");
  const r = scanComponents(new URL("../..", import.meta.url).pathname);
  assert.ok(r.files > 300, `scanned ${r.files} files`);
  const known = /^src\/components\/sentiment-gauges\.tsx:/;
  assert.deepEqual(r.clickNoKey.filter((x) => !known.test(x)), []);
  assert.deepEqual(r.tableNoTh.filter((x) => !known.test(x)), []);
  assert.deepEqual(r.fadedText.filter((x) => !known.test(x)), []);
});

test("Enter on a focused row that folds open or opens a card presses the row itself, not its first link", () => {
  const keys = src("components/ui/table-keys.ts");
  assert.match(keys, /const own = row\.hasAttribute\("aria-expanded"\) \|\| row\.hasAttribute\("data-row-click"\);/);
  assert.match(keys, /const go = own \? null : row\.querySelector/);
  for (const [f, mark] of [
    ["components/options-unusual.tsx", 'aria-expanded={open === key} tabIndex={ri === 0 ? 0 : -1}'],
    ["components/props-week.tsx", "aria-expanded={isOpen} tabIndex={ri === 0 ? 0 : -1}"],
    ["components/picks.tsx", 'tabIndex={onOpen ? (ri === 0 ? 0 : -1) : undefined} data-row-click'],
    ["components/screen-history.tsx", 'tabIndex={ri === 0 ? 0 : -1} data-row-click=""'],
    ["components/ui/data-table.tsx", 'tabIndex={onRowClick ? (ri === 0 ? 0 : -1) : undefined} data-row-click'],
  ]) assert.ok(src(f).includes(mark), f);
});

test("touch screens: 36 and 40 px links and buttons are 44 px; the footer's Sources button is 44 px on a phone", () => {
  const css = src("styles.css");
  assert.match(css, /@media \(pointer: coarse\) \{\s*:where\(main, header, footer, aside, nav\) :where\(a, button, summary, \[role="tab"\]\):where\(\.min-h-9, \.min-h-10\) \{\s*min-height: 2\.75rem;/);
  assert.match(src("components/app-shell.tsx"), /onClick=\{onSources\} className="inline-flex min-h-11 items-center[^"]*sm:min-h-0"/);
});

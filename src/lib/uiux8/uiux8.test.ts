// uiux8, UI/UX round 1 of 30 (owner 2026-12-24: "Can you also do 30 rounds on ui/ux"; "Think about the ui/ux of each
// tab"). Pure functions and source checks for the shell's wayfinding and the round's display fixes; the local walk
// (research/uiux8/audit.md) measures each one drawn, and the live check measures the deployed build.
import "../../../scripts/no-real-fetch.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { crumbOf, dailyChipWord, docTitle, healthPhoneWord } from "./wayfinding.ts";
import { TAB_FAMILIES, TAB_IDS, navItem } from "../nav.ts";

const comp = (f: string) => readFileSync(new URL(`../../components/${f}`, import.meta.url), "utf8");

test("a part of a merged tab is named in the breadcrumb as its part row names it", () => {
  assert.deepEqual(crumbOf("bets"), { group: "Bets & sports", family: "Bets", page: "Both exchanges" }, "was 'Kalshi vs Polymarket' beside a part row saying 'Both exchanges'");
  assert.deepEqual(crumbOf("record"), { group: "Tests & sources", family: "Proof", page: "Track record" });
  for (const f of TAB_FAMILIES) for (const p of f.parts) assert.equal(crumbOf(p.tab).page, p.label, p.tab);
});

test("no name twice in the breadcrumb: a family named like its group or its page is left out", () => {
  assert.deepEqual(crumbOf("econ"), { group: "Economy", family: null, page: "Calendar" }, "was 'Economy › Economy › Economic calendar'");
  assert.deepEqual(crumbOf("macro"), { group: "Economy", family: null, page: "Macro tests" });
  assert.equal(crumbOf("kalshi").family, "Bets", "a family with its own name stays (positive control)");
  for (const id of TAB_IDS) {
    const c = crumbOf(id);
    const names = [c.group, c.family, c.page].filter(Boolean);
    assert.equal(new Set(names).size, names.length, `${id}: ${names.join(" › ")}`);
  }
});

test("a page on its own keeps its menu name; a market page names its market", () => {
  assert.deepEqual(crumbOf("glossary"), { group: "Tests & sources", family: null, page: "Glossary" });
  assert.equal(crumbOf("today").group, "Start");
  assert.deepEqual(crumbOf("markets", "AAPL · Apple"), { group: "Look up a market", family: null, page: "AAPL · Apple" });
  assert.equal(crumbOf("markets").page, navItem("markets")!.label, "no market open yet");
});

test("the browser tab names the most specific part first, the site last", () => {
  assert.equal(docTitle("bets", { view: "Opportunities" }), "Opportunities · Both exchanges · Bets · Pulse Desk");
  assert.equal(docTitle("glossary"), "Glossary · Pulse Desk");
  assert.equal(docTitle("econ", { view: "Release cards" }), "Release cards · Calendar · Pulse Desk");
  assert.equal(docTitle("today"), "Today · Pulse Desk");
  assert.equal(docTitle("today", { view: "Now" }), "Now · Today · Pulse Desk");
  assert.equal(docTitle("equity", { view: "Everything" }), "Stock prices · Pulse Desk", "Everything is the whole page");
  assert.equal(docTitle("markets", { market: "AAPL · Apple", view: "Prices" }), "AAPL · Apple · Pulse Desk", "a market page's own tabs are not page sub-tabs");
  for (const id of TAB_IDS) {
    const t = docTitle(id);
    assert.ok(t.endsWith(" · Pulse Desk") && !t.startsWith("Pulse Desk"), `${id}: ${t}`);
  }
});

test("the daily check's chip names its check, so its count is not read as the Health pill's", () => {
  const base = { level: "red" as const, late: null, red: 2, amber: 1, stale: false, word: "Needs a person" };
  assert.equal(dailyChipWord(base), "Daily check: 2 to fix", "was the bare '2 to fix' beside 'Health: 11 red'");
  assert.equal(dailyChipWord({ ...base, red: 0 }), "Daily check: 1 to look at");
  assert.equal(dailyChipWord({ ...base, red: 0, amber: 0, stale: true }), "Daily check is late");
  assert.equal(dailyChipWord({ ...base, level: "green", red: 0, amber: 0, word: "All clear" }), "Daily check: all clear");
  assert.equal(dailyChipWord({ ...base, late: "Check is 5 days old" }), "Check is 5 days old", "an old result keeps its own age word");
  assert.equal(dailyChipWord({ ...base, level: null }), "Daily check");
  assert.match(comp("health-dot.tsx"), /const word = dailyChipWord\(\{ level, late, red: red\.length, amber: amber\.length, stale,/);
});

test("the shell uses them: breadcrumb from crumbOf, browser tab from DocTitle inside the sub-tab provider", () => {
  const desk = comp("desk.tsx");
  assert.match(desk, /const crumb = crumbOf\(tab, tab === "markets" && selected \? marketTitle\(selected\) : null\)/);
  assert.match(desk, /<PageViewsProvider tab=\{tab\}[^>]*>\s*<DocTitle tab=\{tab\} market=/);
  assert.doesNotMatch(desk, /document\.title =/, "one writer of the title");
  assert.match(desk, /<ViewCrumb>\{\(label\) => \(<span className="hidden min-w-0 items-center gap-1\.5 2xl:flex">/, "the sub-tab in the breadcrumb from 1536 px");
  const dt = comp("doc-title.tsx");
  assert.match(dt, /const want = docTitle\(tab, \{ view, market \}\);\s*useEffect\(\(\) => \{\s*document\.title = want;\s*\}, \[want\]\);/);
  assert.match(desk, /\$\{crumb\.family \? "hidden min-\[1680px\]:flex" : "flex"\}/, "a part shows its group from 1680 px");
  assert.match(comp("app-shell.tsx"), /<span className="hidden min-\[1680px\]:inline">· \{clock\.detail\}<\/span>/, "the clock's detail from 1680 px, so the breadcrumb fits at 1440");
});

test("phone: How to read is one line; a bet card's reason sits under its badge", () => {
  assert.match(comp("plain/plain.tsx"), /How to read<span className="max-sm:hidden"> this page<\/span>/);
  const bv = comp("bet-value.tsx");
  assert.match(bv, /<div className="mt-1\.5 flex flex-col items-start gap-1 sm:flex-row sm:gap-2">\s*<VerdictBadge verdict=\{verdict\} className="text-base" \/>/);
  assert.doesNotMatch(bv, /<div className="mt-1\.5 flex items-start gap-2">\s*<VerdictBadge/, "the old side-by-side row");
});

test("a stock page with no Marketstack price says so plainly in Simple; Detailed and the hover keep the reason", () => {
  const ms = comp("marketstack-live.tsx");
  assert.match(ms, /<p className=\{LINE\} title=\{why\} data-ms-live=\{symbol\}>\s*<span className="simple-only">No second price from Marketstack right now\.<\/span>\s*<span className="detail-only">\{why\}<\/span>/);
});

test("phone: the Health pill says what it counts instead of a bare dot", () => {
  assert.equal(healthPhoneWord("red", 11, 3, 0), "11 red");
  assert.equal(healthPhoneWord("amber", 0, 3, 1), "3 amber");
  assert.equal(healthPhoneWord("amber", 0, 0, 2), "2 waiting");
  assert.equal(healthPhoneWord("green", 0, 0, 0), null, "green stays a dot");
  assert.equal(healthPhoneWord(null, 0, 0, 0), null, "nothing read yet");
  const pill = comp("health-pill.tsx");
  assert.match(pill, /const phoneWord = healthPhoneWord\(level, red\.length, amber\.length, waiting\.length\)/);
  assert.match(pill, /<span className=\{`font-medium sm:hidden \$\{LOOK\[level\]\.text\}`\}>\{phoneWord\}<\/span>/);
});

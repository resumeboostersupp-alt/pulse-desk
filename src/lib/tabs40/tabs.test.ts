// tabs40, round 9 of the tab track (owner 2026-12-23: "Upgrade every tab"; "10 more rounds of table upgrades as
// well"). Pure functions where there is one; source checks for page changes that have none. The local walk
// (research/tabs40/audit.md) shows each one drawn where a bet tab is not involved.
import "../../../scripts/no-real-fetch.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { SITE_MAP } from "../site-map.ts";
import { applyMoved, MOVED } from "../../../scripts/site-map-moved.mjs";

// The level-2 headings the live check expects on a page's full view (smoke-lib's wantedSections, which also drops one
// week's or one day's data headings: none of the four here is one).
const wantedSections = (list: readonly { text: string; level: number }[] | undefined) => (list ?? []).filter((s) => s.level === 2).map((s) => s.text);
const comp = (f: string) => readFileSync(new URL(`../../components/${f}`, import.meta.url), "utf8");
const repo = (f: string) => readFileSync(new URL(`../../../${f}`, import.meta.url), "utf8");

test("tap size: a ticker link alone in a table cell gets 44 px on both sides on a phone, though its class says no-underline", () => {
  const css = repo("src/styles.css");
  const link = comp("ui/site-link.tsx");
  // Positive control: TickerLink's class carries "no-underline", which the older rule's [class*="underline"] test excludes.
  // tabs42: TickerLink also carries cell-tap (the same size when the link shares its cell); no-underline stays.
  assert.match(link, /className=\{`cell-tap font-mono no-underline \$\{className\}`\}/);
  assert.ok("font-mono no-underline".includes("underline"), "the substring test the older rule uses matches no-underline");
  const rule = css.match(/main td > a\[href\]\[class\*="no-underline"\]:only-child \{([^}]*)\}/);
  assert.ok(rule, "the tabs40 rule is in styles.css");
  for (const want of ["display: inline-flex", "min-height: 2.75rem", "min-width: 2.75rem", "margin-block: -0.375rem"]) assert.ok(rule[1].includes(want), want);
  // It sits inside the phone / touch media block, after ux2 C's rule.
  const at = css.indexOf('main td > a[href][class*="no-underline"]');
  assert.ok(css.lastIndexOf("@media (max-width: 639px), (pointer: coarse) {", at) > css.indexOf('main td > a[href]:only-child:not([class*="underline"])') - 200);
});

test("dividends: on a phone the ticker button in each row is a 44 px tap that keeps the row's height", () => {
  const src = comp("dividends-tab.tsx");
  assert.match(src, /open its dividend history`\} className="[^"]*max-sm:-my-2 max-sm:inline-flex max-sm:min-h-11 max-sm:min-w-11 max-sm:items-center"/);
});

test("options: on a phone both long tables are cards, the first ten with Show all; the table is for a computer", () => {
  const u = comp("options-unusual.tsx");
  assert.match(u, /data-phone-cards="unusual"/);
  assert.match(u, /<PhoneList first=\{10\} total=\{Math\.min\(sorted\.length, 150\)\} noun="prints"/);
  assert.match(u, /className="hidden max-h-\[75vh\] overflow-auto sm:block" tabIndex=\{0\} aria-label="Unusual options, scrolls"/);
  // The card's name button is a full tap; its side is words, not a 44 px pill.
  assert.match(u, /className="min-h-11 text-left font-mono font-semibold"/);
  assert.match(u, /"Bought \(a guess\)" : r\.side === "sold" \? "Sold \(a guess\)" : "Side unknown"/);
  const b = comp("options-big.tsx");
  assert.match(b, /data-phone-cards="big"/);
  assert.match(b, /<PhoneList first=\{10\} total=\{rows\.length\} noun="contracts"/);
  assert.match(b, /className="mt-2 hidden max-h-\[75vh\] overflow-auto sm:block"/);
  assert.match(b, /r\.flags\.map\(\(f\) => BIG_FLAG_WORDS\[f\]\)\.join\(" · "\)/);
});

test("long tables keep their header in view in their own box: the sharpest rises, the catalyst events, the props pairs and frozen quotes", () => {
  const ex = comp("exploder-study.tsx");
  assert.match(ex, /className="max-h-\[70vh\] overflow-auto" tabIndex=\{0\} aria-label="The sharpest past rises, scrolls">\s*<table className="w-full min-w-\[36rem\] text-sm">\s*<thead className="sticky top-0 z-10 bg-bg">/);
  const cat = comp("catalyst-study.tsx");
  // No padding on the box's top edge, so the header sits flush (local probe: offset 12 px with py-3, 0 without).
  assert.match(cat, /className="my-3 max-h-\[70vh\] overflow-auto px-4 sm:px-5" tabIndex=\{0\} aria-label="Events and their moves, scrolls">\s*<table className="w-full min-w-\[46rem\] text-xs">\s*<thead className="sticky top-0 z-10 bg-surface text-left text-muted">/);
  const props = comp("props-book.tsx");
  assert.match(props, /aria-label="Exchange and sportsbook pairs, scrolls">\s*<table className="w-full text-left text-xs">\s*<thead className="sticky top-0 z-10 bg-surface text-muted">/);
  assert.match(props, /aria-label="The newest frozen quotes, scrolls">\s*<table className="w-full text-left text-xs">\s*<thead className="sticky top-0 z-10 bg-surface text-muted">/);
});

test("site map: the moved list moves, renames and re-levels, and leaves a map that already has it alone", () => {
  const map = {
    live: [{ text: "Clock title", level: 2 as const }, { text: "Kept", level: 0 as const }],
    record: [{ text: "A", level: 0 as const }, { text: "Edge", level: 2 as const, shows: "x" }],
    report: [{ text: "B", level: 2 as const }],
    swing: [{ text: "Old", level: 2 as const, shows: "old" }],
    u: [{ text: "Fold", level: 2 as const, shows: "y" }],
  };
  const moved = [
    { page: "record", text: "Edge", to: "report", drawnIn: "", drawnAs: "" },
    { page: "swing", text: "Old", rename: "New", shows: "new", drawnIn: "", drawnAs: "" },
    { page: "u", text: "Fold", level: 0 as const, drawnIn: "", drawnAs: "" },
    { page: "live", text: "Clock title", drop: true as const, drawnIn: "", drawnAs: "" },
  ];
  const once = applyMoved(map, moved);
  assert.deepEqual(once.record.map((s: { text: string }) => s.text), ["A"]);
  assert.deepEqual(once.report.map((s: { text: string }) => s.text), ["B", "Edge"]);
  assert.deepEqual(once.swing[0], { text: "New", level: 2, shows: "new" });
  assert.deepEqual(once.u[0], { text: "Fold", level: 0 });
  assert.deepEqual(once.live.map((s: { text: string }) => s.text), ["Kept"]);
  assert.deepEqual(applyMoved(once, moved), once, "applying twice changes nothing");
  assert.equal(map.swing[0].text, "Old", "the input map is not changed");
});

test("site map: the five headings the live check reported missing are no longer wanted where they are not drawn, and each is drawn where the map now puts it", () => {
  const gone = ["Do we have an edge? — every test, including the ones that failed", "Tightest Bollinger bands", "How the value score and the verdict are worked out", "What earlier cheap-stock tests found"];
  // The Live tab's lead title follows the clock; the map no longer keeps the one it was read with.
  assert.ok(!SITE_MAP.live.some((s) => s.text === "Market shut: what's next"));
  for (const page of ["record", "swing", "undervalued"]) for (const g of gone) assert.ok(!wantedSections(SITE_MAP[page]).includes(g), `${page} no longer wants "${g}"`);
  assert.ok(wantedSections(SITE_MAP.report).includes(gone[0]), "the edge table is wanted on the report page it moved to");
  assert.ok(wantedSections(SITE_MAP.swing).includes("Bollinger bands"));
  assert.deepEqual(SITE_MAP.undervalued.map((s) => s.level), [0, 0]);
  for (const m of MOVED) assert.ok(repo(m.drawnIn).includes(m.drawnAs), `${m.drawnIn} still draws ${m.drawnAs}`);
  assert.deepEqual(applyMoved(SITE_MAP as never), SITE_MAP, "the stored map already has every move applied");
  const script = repo("scripts/site-map.mjs");
  assert.match(script, /process\.argv\.includes\("--moved-only"\)/);
  assert.match(script, /writeMap\(applyMoved\(map\), new Date\(\)\.toISOString\(\)\.slice\(0, 10\), null\);/);
  assert.match(repo("src/lib/site-map.ts"), /^\/\/ Moved and renamed headings \(scripts\/site-map-moved\.mjs\) applied on \d{4}-\d{2}-\d{2} with --moved-only\.$/m);
});

test("Sources: the page heading says \"1 free one not used yet\" for one source, \"ones\" for more", () => {
  const src = comp("sources.tsx");
  assert.match(src, /\{SOURCES_MISSING\.length\} free \{SOURCES_MISSING\.length === 1 \? "one" : "ones"\} not used yet<\/h1>/);
  assert.doesNotMatch(src, /\{SOURCES_MISSING\.length\} free ones not used yet/);
});

test("Today › What changed: a phone starts each kind with its three largest changes, a computer shows all", () => {
  const src = comp("what-changed.tsx");
  assert.match(src, /<PhoneList first=\{3\} total=\{g\.items\.length\} noun="changes of this kind" className="mt-1 space-y-0\.5">/);
  // The cut is the shared phone-only class (no row is dropped from the page; a computer is unchanged).
  assert.match(comp("ui/phone-list.tsx"), /3: "max-sm:\[&>\*:nth-child\(n\+4\)\]:hidden",/);
});

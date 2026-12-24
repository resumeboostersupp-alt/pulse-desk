// tabs41, round 10 of the tab track (owner 2026-12-23: "Upgrade every tab"; "10 more rounds of table upgrades as
// well"). Pure functions where there is one; source checks for page changes that have none. The local walk
// (research/tabs41/audit.md) shows each one drawn where a bet tab is not involved.
import "../../../scripts/no-real-fetch.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { completenessOf } from "../../../scripts/smoke-lib.mjs";

const comp = (f: string) => readFileSync(new URL(`../../components/${f}`, import.meta.url), "utf8");
const repo = (f: string) => readFileSync(new URL(`../../../${f}`, import.meta.url), "utf8");

test("live check completeness: a body cell spanning columns fills each of them, so later cells keep their column", () => {
  const smoke = repo("scripts/smoke.mjs");
  assert.match(smoke, /rows\.push\(cells\.flatMap\(\(c\) => \{ const v = cellText\(c\)\.slice\(0, 40\); return Array\.from\(\{ length: Math\.max\(1, c\.colSpan \|\| 1\) \}, \(\) => v\); \}\)\);/);
  assert.doesNotMatch(smoke, /rows\.push\(cells\.map\(\(c\) => cellText\(c\)/, "the one-for-one reading is gone");
  // Positive control: the scoreboard's row shape (Test, Registered, [Written+Graded spanned], Judged at, Days left, Status).
  const headers = ["Test", "Registered", "Written", "Graded", "Judged at", "Days left", "Status"];
  const spanned = "no count read onto this board";
  const cells = [["a test", "2026-12-01", spanned, "200 graded calls", "180", "running"]];
  const oneForOne = completenessOf({ tables: [{ section: "Scoreboard", headers, rows: cells }] });
  const status = oneForOne.columns.find((c) => c.column === "Status");
  assert.deepEqual([status?.rows, status?.empty], [undefined, undefined], "read one-for-one the Status column has no cell at all and Days left reads the status word");
  const spread = completenessOf({ tables: [{ section: "Scoreboard", headers, rows: [["a test", "2026-12-01", spanned, spanned, "200 graded calls", "180", "running"]] }] });
  assert.equal(spread.columns.find((c) => c.column === "Status")?.rows, 1);
  assert.equal(spread.columns.find((c) => c.column === "Days left")?.empty, 0);
  assert.equal(spread.empty, 0);
});

test("live check taps: each control counted once; a phone load is a touch screen; a checkbox is measured by its label", () => {
  const smoke = repo("scripts/smoke.mjs");
  const block = smoke.slice(smoke.indexOf("const taps = { total: 0, small: 0, examples: [] };"), smoke.indexOf("return { width: W, scrollWidth"));
  assert.ok(block.length > 500, "the tap block is found");
  assert.equal((block.match(/taps\.total\+\+/g) ?? []).length, 1, "one count per control (it was two, which halved the share)");
  assert.match(block, /const box = \/\^\(\?:checkbox\|radio\)\$\/\.test\(el\.type \?\? ""\) \? el\.closest\("label"\)\?\.getBoundingClientRect\(\) \?\? r : r;/);
  assert.match(block, /if \(box\.width < 44 \|\| box\.height < 44\)/);
  assert.match(smoke, /hasTouch: vp\.name === "phone"/);
  // The page this fixes draws its dots as links only for a mouse: with a touch screen they are drawings, not controls.
  assert.match(comp("accuracy-charts.tsx"), /matchMedia\("\(pointer: fine\)"\)/);
});

test("styles: on a phone a checkbox's label is 44 px tall and the box 20 px", () => {
  const css = repo("src/styles.css");
  const at = css.indexOf('label:has(> input[type="checkbox"], > input[type="radio"])');
  assert.ok(at > 0);
  const media = css.lastIndexOf("@media", at);
  assert.equal(media, css.lastIndexOf("@media (max-width: 639px), (pointer: coarse) {", at), "the nearest block above is the phone or touch one");
  assert.doesNotMatch(css.slice(media, at), /\n\}\n/, "and it has not closed before the rule");
  assert.match(css.slice(at, at + 120), /min-height: 2\.75rem/);
  assert.match(css, /label > :where\(input\[type="checkbox"\], input\[type="radio"\]\) \{\s*width: 1\.25rem;\s*height: 1\.25rem;/);
});

test("scoreboard: on a phone each test is a card whose name is one 44 px link to its test; the table is for a computer", () => {
  const src = comp("board.tsx");
  assert.match(src, /data-phone-cards="scoreboard"/);
  assert.match(src, /<PhoneList first=\{10\} total=\{list\.length\} noun="tests"/);
  assert.match(src, /<TestLink id=\{r\.registerId\} className="flex min-h-11 flex-1 items-center text-sm font-medium text-fg">\{r\.name\}<\/TestLink>/);
  assert.match(src, /className="relative hidden max-h-\[75vh\] overflow-auto sm:block" tabIndex=\{0\} aria-label="Scoreboard, scrolls"/);
});

test("exploder forward record: a graded week's picks are cards on a phone, its eight-column table from the small width up", () => {
  const src = comp("exploder-forward.tsx");
  assert.match(src, /<PhoneList first=\{10\} total=\{n\} noun="picks" className="mt-2 divide-y divide-border text-xs sm:hidden">/);
  assert.match(src, /data-phone-card="exploder-graded"/);
  assert.match(src, /<div className="mt-2 hidden overflow-x-auto sm:block">\s*<table className="w-full min-w-\[30rem\] text-xs">/);
  // This week's list: cards on a phone with the move since the list, the table from the small width up.
  assert.match(src, /<ul className="divide-y divide-border text-sm sm:hidden" data-phone-cards="exploder-list">/);
  assert.match(src, /<div className="hidden overflow-x-auto sm:block">\s*<table className="w-full min-w-\[26rem\] text-sm">/);
});

test("challenge: holdings and every pretend trade are cards on a phone; both tables from the small width up", () => {
  const src = comp("challenge.tsx");
  assert.match(src, /data-phone-cards="challenge-holdings"/);
  assert.match(src, /className="flex min-h-11 min-w-0 flex-1 items-center gap-1 text-left text-sm"/, "the holding's name is a full-size button");
  assert.match(src, /<div className="hidden overflow-x-auto sm:block">\s*<table className="w-full text-left text-sm">/);
  assert.match(src, /<PhoneList first=\{10\} total=\{trades\.length\} noun="trades"/);
  assert.match(src, /className="hidden max-h-\[70vh\] overflow-auto sm:block" tabIndex=\{0\} aria-label="Every pretend trade, scrolls"/);
});

test("evidence block: a phone folds the figures shown beside and how the count is tested; the label and Not advice stay", () => {
  const src = comp("evidence-block.tsx");
  assert.match(src, /<PhoneFold holds=\{`\$\{view\.beside\.length === 1 \? "1 figure" : `\$\{view\.beside\.length\} figures`\} shown beside, not counted`\}/);
  assert.match(src, /<PhoneFold holds="how the count is tested">/);
  const label = src.indexOf("<p><strong>{CONTEXT_LABEL}.</strong>");
  assert.ok(label > 0 && label < src.indexOf('<PhoneFold holds="how the count is tested">'), "the context label is outside the fold");
  assert.match(src, /<span className="sm:hidden"> Not advice\.<\/span>/);
  assert.match(src, /<span className="max-sm:hidden"> Not advice\.<\/span>/);
});

test("weather and economy picks: the two boxes keep their own heights side by side", () => {
  const src = comp("desk.tsx");
  const pair = src.slice(src.indexOf("function PickPair("), src.indexOf("function EconPicks("));
  assert.match(pair, /className="grid grid-cols-2 items-start gap-2"/);
  const econ = src.slice(src.indexOf("function EconPicks("), src.indexOf("function EconPicks(") + 3000);
  assert.match(econ, /className="grid grid-cols-2 items-start gap-2"/);
});

test("props: the exchange and sportsbook pairs are cards on a phone; tabs40's boxed table from the small width up", () => {
  const src = comp("props-book.tsx");
  assert.match(src, /<PhoneList first=\{10\} total=\{pairs\.length\} noun="pairs" className="divide-y divide-border text-xs sm:hidden">/);
  assert.match(src, /data-phone-card="props-pair"/);
  assert.match(src, /<div className="hidden max-h-\[70vh\] overflow-auto sm:block" tabIndex=\{0\} aria-label="Exchange and sportsbook pairs, scrolls">/);
  // The card names every figure the row's first four columns carry: the exchange's price and spread, the sportsbook's chance.
  const card = src.slice(src.indexOf('data-phone-card="props-pair"'), src.indexOf("</PhoneList>"));
  for (const want of ["centsOf(p.crowd)", "centsOf(p.bid)", "centsOf(p.ask)", "chance(p.book)", "settledWord(p)", "hours(p.hoursBefore)"]) assert.ok(card.includes(want), want);
});

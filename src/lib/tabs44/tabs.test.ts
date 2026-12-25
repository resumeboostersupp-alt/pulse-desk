// tabs44, round 13 of the tab track (owner 2026-12-23: "Upgrade every tab"; "10 more rounds of table upgrades as
// well"). Source checks for page changes (the repository's tests run without a browser); the local walk
// (research/tabs44/audit.md) measures each control drawn with the real stylesheet, and the live check measures the
// deployed build.
import "../../../scripts/no-real-fetch.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { allBlank, filledCount, sparseColumn } from "../table-columns.ts";

const comp = (f: string) => readFileSync(new URL(`../../components/${f}`, import.meta.url), "utf8");
const css = readFileSync(new URL("../../styles.css", import.meta.url), "utf8");

test("sparseColumn: true only when under a tenth of the rows, and at least one, have a value", () => {
  const rows = (filled: number, n: number) => Array.from({ length: n }, (_, i) => ({ v: i < filled ? 0.39 : null }));
  assert.equal(sparseColumn(rows(1, 225), (r) => r.v), true, "the scoreboard: 1 of 225");
  assert.equal(filledCount(rows(1, 225), (r) => r.v), 1);
  assert.equal(sparseColumn(rows(0, 225), (r) => r.v), false, "a column blank on every row is allBlank's, not sparse");
  assert.equal(allBlank(rows(0, 225), (r) => r.v), true);
  assert.equal(sparseColumn(rows(30, 225), (r) => r.v), false, "a column a tenth or more full stays a column");
  assert.equal(sparseColumn(rows(1, 5), (r) => r.v), false, "1 of 5 is a fifth");
  assert.equal(sparseColumn([], (r: { v: number | null }) => r.v), false);
  assert.equal(sparseColumn(null, (r: { v: number | null }) => r.v), false);
  // NaN and an empty string count as blank, as allBlank reads them.
  assert.equal(filledCount([{ v: Number.NaN }, { v: "" }, { v: 0 }], (r) => r.v), 1);
});

test("Scoreboard: a sparse hit rate sits in the Graded cell and its column goes; a fuller one keeps its column", () => {
  const s = comp("board.tsx");
  const t = s.slice(s.indexOf("export function ScoreboardTable("), s.indexOf("/** The Today's board tab. */"));
  assert.match(t, /const fewHit = sparseColumn\(list, \(r\) => r\.hitRate\);/);
  assert.match(t, /const hitCol = !noHit && !fewHit;/);
  assert.match(t, /\{hitCol && <th className="px-2 py-2 text-right font-medium">Hit rate<\/th>\}/);
  assert.match(t, /\{hitCol && <td className="px-2 py-2 text-right font-mono text-xs">\{share\(r\.hitRate\)\}<\/td>\}/);
  assert.match(t, /\{fewHit && r\.hitRate != null \? <span className="block font-sans text-fg" data-hit-in-graded="">\{share\(r\.hitRate\)\} hit<\/span> : null\}/);
  assert.match(t, /n === 1 \? "has" : "have"/);
  assert.doesNotMatch(t, /\{!noHit && <t[hd]/, "no column left on the old test");
});

test("Squeeze watch: the two short shares are one column, a dash only when neither is read", () => {
  const s = comp("squeeze-watch.tsx");
  const t = s.slice(s.indexOf("function SqueezeTable("), s.indexOf("function Chances("));
  assert.match(t, />Short % of shares<span className="block">· short-sale volume \(5 files\)<\/span><\/th>/);
  assert.doesNotMatch(t, />Short-sale volume \(5 files\)<\/th>/);
  assert.match(t, /\{num\(r\.siPctOut\) \|\| r\.shortVolShare \? \(/);
  assert.match(t, /\{num\(r\.siPctOut\) \? pct\(r\.siPctOut\) : <span className="text-muted">no share count<\/span>\}/);
  assert.match(t, /\) : dash\}\n\s*<\/td>/);
});

test("Phone taps: the controls this round measured small carry cell-tap, and no old size class is left on them", () => {
  const checks: Array<[string, RegExp]> = [
    ["commodities-round2.tsx", /<button type="button" className="cell-tap text-left hover:underline" onClick=\{\(e\) => \{ e\.stopPropagation\(\); go\(r\.id\); \}\}>/],
    ["desk.tsx", /<button key=\{quote\.id\} type="button" onClick=\{\(\) => onOpen\(quote\)\} className="cell-tap gap-\[0\.5ch\] font-mono text-primary hover:underline">/],
    ["desk.tsx", /title=\{`Open \$\{fund\.symbol\} on the Chart`\} className="cell-tap font-mono text-primary hover:underline">/],
    ["nfl-standings.tsx", /<button type="button" className="cell-tap underline-offset-2 hover:underline" onClick=\{\(\) => onTeam\(t\)\}>/],
    ["congress-trades.tsx", /<button type="button" className="cell-tap text-left font-medium underline decoration-dotted" onClick=\{\(\) => onMember\(v\.bioguide!\)\}>/],
    ["congress-trades.tsx", /<a className="cell-tap underline" href=\{v\.pdf\}/],
    ["congress-trades.tsx", /<button type="button" className="cell-tap underline" onClick=\{\(\) => onOpen\(v\.ticker!\)\}>/],
    ["shortages.tsx", /<a href=\{`#\$\{anchor\}`\} className="cell-tap font-medium">\{row\.name\}<\/a>/],
    ["screener-table.tsx", /className="mt-1 min-h-11 min-w-11 text-\[11px\] text-muted underline decoration-border-strong underline-offset-2">\{open \? "Less" : "More"\}/],
  ];
  for (const [f, re] of checks) assert.match(comp(f), re, f);
  for (const f of ["nfl-desk.tsx", "nfl-game.tsx"]) assert.equal((comp(f).match(/className="cell-tap underline-offset-2 hover:underline" onClick=\{\(\) => onTeam\(/g) ?? []).length, 2, f);
  // Negative control: the old phone paddings on Congress's member name and links are gone.
  assert.doesNotMatch(comp("congress-trades.tsx"), /max-sm:py-1\.5|underline decoration-dotted max-sm:py-1"/);
});

test("Stocks, crypto, futures and currencies: the lead's phone hold grew with its full-size mover taps", () => {
  assert.match(comp("desk.tsx"), /<div className="mt-2 min-h-\[13rem\] sm:min-h-\[3\.75rem\]" data-book-lead="">/);
});

test("One rule for a link that is a row's title: phone-only, at least 44 px, and the bet and record links carry it", () => {
  const phone = css.slice(css.indexOf("/* ux2 C: a link standing alone"), css.indexOf("main .row-title {") + 200);
  assert.match(phone, /@media \(max-width: 639px\), \(pointer: coarse\) \{/);
  assert.match(phone, /main \.row-title \{\n\s*display: flex;\n\s*align-items: center;\n\s*min-height: 2\.75rem;/);
  const uses: Array<[string, number]> = [["bet-value.tsx", 2], ["bet-wrong.tsx", 2], ["bet-picks.tsx", 1], ["outside-ledger.tsx", 1], ["bets-strategy.tsx", 1], ["shortages.tsx", 1]];
  for (const [f, n] of uses) assert.equal((comp(f).match(/className="row-title /g) ?? []).length, n, f);
  // The card title keeps its words and arrow in one inner span, so the flex row does not split them.
  assert.match(comp("bet-value.tsx"), /className="row-title hover:text-primary hover:underline">\n\s*<span>\{card\.title\} <span aria-hidden="true" className="text-xs text-muted">↗<\/span><\/span>/);
  // Negative control: a row title no longer carries "block" (the flex rule draws it).
  assert.doesNotMatch(comp("bet-wrong.tsx"), /className="row-title[^"]*\bblock\b/);
});

test("Held places: the PortWatch transits, the model page's read sections on a phone, the portfolio's answer line", () => {
  assert.match(comp("global-macro.tsx"), /<FeedBlock title="Transits, seven-day average" feed=\{f\} href=\{PORTWATCH_PAGE\} hold="min-h-\[60rem\] xl:min-h-\[80rem\]">/);
  const m = comp("model-page.tsx");
  for (const id of ["model-tests", "model-sources", "model-forward"]) {
    const loading = m.split("\n").filter((l) => l.includes(`<Panel id="${id}"`));
    assert.equal(loading.filter((l) => l.includes('className="max-sm:min-h-[40rem]"')).length, 1, `${id}: only its loading panel is held`);
  }
  assert.match(comp("model-portfolio.tsx"), /\{load === undefined && <div className="max-sm:mt-3 max-sm:min-h-\[15rem\]" aria-hidden="true" data-answer-held="" \/>\}/);
});

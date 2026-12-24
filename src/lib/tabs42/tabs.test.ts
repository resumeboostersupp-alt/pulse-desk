// tabs42, round 11 of the tab track (owner 2026-12-23: "Upgrade every tab"; "10 more rounds of table upgrades as
// well"). Source checks for page changes (the repository's tests run without a browser); the local walk
// (research/tabs42/audit.md) measures each one drawn, and the live check measures the deployed build.
import "../../../scripts/no-real-fetch.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const comp = (f: string) => readFileSync(new URL(`../../components/${f}`, import.meta.url), "utf8");
const css = () => readFileSync(new URL("../../styles.css", import.meta.url), "utf8");

/** The body of the first `@media (max-width: 639px), (pointer: coarse)` block that holds `needle`. */
function phoneBlockWith(needle: string): string {
  const s = css();
  const at = s.indexOf(needle);
  assert.ok(at > 0, `${needle} is in styles.css`);
  const open = s.lastIndexOf("@media (max-width: 639px), (pointer: coarse) {", at);
  assert.ok(open > 0, `${needle} sits inside the phone media block`);
  let depth = 0;
  for (let i = s.indexOf("{", open); i < s.length; i++) {
    if (s[i] === "{") depth++;
    else if (s[i] === "}" && --depth === 0) return s.slice(open, i + 1);
  }
  throw new Error("unclosed block");
}

test("a ticker sharing its cell is a 44 px tap on a phone: the cell-tap rule, and the places that carry it", () => {
  const block = phoneBlockWith("main .cell-tap {");
  const rule = block.slice(block.indexOf("main .cell-tap {"));
  for (const d of ["display: inline-flex;", "min-height: 2.75rem;", "min-width: 2.75rem;", "margin-block: -0.375rem;"]) assert.ok(rule.includes(d), d);
  // Why it is needed: ux2 B still leaves out any class holding "underline" (words in a sentence), which caught the
  // "hover:underline" ticker buttons. The rule stays as it was; the components opt in.
  assert.match(css(), /:where\(button, \[role="button"\], \[role="tab"\], summary, select, a\[href\]\[class\*="rounded"\]\):not\(\[class\*="underline"\]\)/);
  const marked: Array<[string, RegExp]> = [
    ["catalysts-tab.tsx", /className="cell-tap font-mono text-sm font-semibold hover:underline" onClick=\{\(\) => onOpen\(s\)\}/],
    ["catalysts-tab.tsx", /className="cell-tap hover:underline" onClick=\{\(\) => onOpen\(r\.symbol\)\}/],
    ["catalysts-tab.tsx", /className="cell-tap font-mono hover:underline" onClick=\{\(\) => onOpen\(r\.symbol\)\}/],
    ["catalyst-explode.tsx", /className="cell-tap font-mono text-sm font-semibold hover:underline" onClick=\{\(\) => onOpen\(r\.symbol\)\}/],
    ["catalyst-explode.tsx", /className="cell-tap font-mono text-sm font-semibold hover:underline" onClick=\{\(\) => onOpen\(j\.chip\.symbol\)\}/],
    ["explosive-board.tsx", /className="cell-tap text-left font-semibold hover:underline" onClick=\{\(\) => onOpen\?\.\(\{ id: r\.s,/],
    ["explosive-board.tsx", /className="cell-tap font-semibold hover:underline" onClick=\{\(\) => onOpen\?\.\(\{ id: a\.chart,/],
    ["squeeze-watch.tsx", /className="cell-tap text-left font-semibold hover:underline" onClick=\{\(\) => onOpen\?\.\(\{ id: r\.s,/],
    ["drivers-panel.tsx", /className="cell-tap font-mono font-semibold hover:underline" onClick=\{\(\) => onOpen\?\.\(\{ id: r\.d\.symbol/],
    ["drivers-panel.tsx", /className="cell-tap font-semibold hover:underline" onClick=\{\(\) => onOpen\?\.\(\{ id: r\.d\.symbol/],
    ["under10-wide.tsx", /className="cell-tap font-mono font-semibold text-fg underline decoration-border underline-offset-2 hover:decoration-fg">\{r\.s\}<\/button>/],
    ["signals-today.tsx", /const link = "cell-tap inline-flex min-h-6 items-center/],
    ["ui/site-link.tsx", /className=\{`cell-tap font-mono no-underline \$\{className\}`\}/],
  ];
  for (const [f, re] of marked) assert.match(comp(f), re, f);
  assert.equal((comp("breakout.tsx").match(/className="cell-tap font-medium text-primary hover:underline"/g) ?? []).length, 2, "both breakout radar lists");
  // Positive control: a ticker button with hover:underline and no cell-tap would still be left at its text height.
  assert.doesNotMatch(comp("explosive-board.tsx"), /<button type="button" className="text-left font-semibold hover:underline" onClick=\{\(\) => onOpen\?\.\(\{ id: r\.s,/);
});

test("the sentiment board's name button is 44 px tall on a phone (it wraps to 40 to 42 px: cheap/news, equity/sentiment)", () => {
  assert.match(comp("sentiment-board.tsx"), /<button type="button" className="min-h-11 text-left underline-offset-2 hover:underline sm:min-h-0" onClick=\{\(\) => onOpen\(r\.symbol, KIND\[r\.cls\], r\.name\)\}>/);
});

test("a capped card's hold and its 'tall' test read the cap the stylesheet gives it: min(880 px, 75% of the screen)", () => {
  const grid = comp("ui/desk-grid.tsx");
  const style = css();
  const m = style.match(/\.desk-capped \{[^}]*max-height: min\((\d+)px, (\d+)vh\) !important;/);
  assert.ok(m, ".desk-capped keeps its cap");
  assert.match(grid, new RegExp(`const CAP_PX = ${m![1]};`), "the component's 880 px is the stylesheet's");
  assert.match(grid, new RegExp(`const capOf = \\(screenH: number\\) => Math\\.min\\(CAP_PX, Math\\.round\\(screenH \\* ${Number(m![2]) / 100}\\)\\);`), "and its 75%");
  assert.match(grid, /const capNow = capOf\(window\.innerHeight\);\s*setCapPx\(capNow\);\s*setTall\(el\.scrollHeight > capNow \+ 40\);/);
  assert.match(grid, /style=\{capped \? \{ maxHeight: capPx \} : holding \? \{ maxHeight: capPx \+ 40, overflow: "clip", position: "relative" \} : undefined\}/);
  assert.doesNotMatch(grid, /el\.scrollHeight > CAP_PX \+ 40/, "the 880-px-only test is gone");
  // The arithmetic the live trace showed: a 900 px screen held at 920 and cut to 675 (245 px); now held at 715 (40 px).
  const capOf = (h: number) => Math.min(880, Math.round(h * 0.75));
  assert.deepEqual([capOf(900), capOf(900) + 40, capOf(1400), capOf(800)], [675, 715, 880, 600]);
});

test("late parts hold their place: Politics' Big money card while its code loads, the threshold list while it reads", () => {
  const doors = comp("tabs35-doors.tsx");
  assert.match(doors, /function door<P extends object>\(load: \(\) => Promise<ComponentType<P>>, label: string, rows = 4, hold = "min-h-32"\): ComponentType<P>/);
  assert.match(doors, /<Skeleton rows=\{rows\} label=\{`Loading \$\{label\}`\} className=\{hold\} \/>/);
  assert.match(doors, /export const PoliticsSweepCard = door\(\(\) => sweep\(\)\.then\(\(m\) => m\.PoliticsSweepCard\), SWEEP, 4, "min-h-\[85rem\] sm:min-h-\[40rem\]"\);/);
  assert.match(doors, /export const CheapSweepCard = door\(\(\) => sweep\(\)\.then\(\(m\) => m\.CheapSweepCard\), SWEEP\);/, "the others keep 128 px");
  assert.match(comp("free-sweep.tsx"), /<FeedBlock title="Nasdaq threshold list" feed=\{pick\(v, "threshold"\)\} href=\{REGSHO_PAGE\} hold="min-h-\[36rem\] sm:min-h-0">/);
});

test("the Model scorecard draws its table at once; only the register's cells read 'reading…' until it arrives", () => {
  const s = comp("model-scorecard.tsx");
  assert.doesNotMatch(s, /Loading the register…/);
  assert.match(s, /const reading = !tests;/);
  // tabs43: the "reading…" pill has the verdict pill's box, and the forward cell says what needs no verdict at once.
  assert.match(s, /\{reading \? <span className="inline-flex rounded-full border border-dashed border-border px-2 py-0\.5 text-muted">\{READING\}<\/span> : <span className=\{`inline-flex rounded-full border px-2 py-0\.5 \$\{TONE\[st\.tone\]\}`\}>\{st\.words\}<\/span>\}/);
  assert.match(s, /\{reading \? forwardHeld\(m\) : forwardOf\(m, byId\)\}/);
  assert.match(s, /\{SCORECARD\.map\(\(m\) => \{/, "every model's row is drawn whether or not the register has arrived");
});

test("a stock's Key figures card is two figures across from the phone up", () => {
  const s = comp("ticker-header.tsx");
  assert.match(s, /<dl className="mt-3 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border text-xs lg:grid-cols-3" data-stat-grid>/);
  assert.doesNotMatch(s, /bg-border text-xs min-\[420px\]:grid-cols-2 lg:grid-cols-3/);
});

test("the challenge's backtest year by year and its more aggressive versions are cards on a phone, with every figure", () => {
  const s = comp("challenge.tsx");
  const years = s.slice(s.indexOf('data-phone-cards="challenge-years"'), s.indexOf('<div className="hidden overflow-x-auto sm:block">', s.indexOf('data-phone-cards="challenge-years"')));
  assert.match(s, /<ul className="space-y-2 sm:hidden" data-phone-cards="challenge-years">/);
  for (const k of ["row.label", "row.yearly * 100", "row.worstFall", "row.reached", "row.points.map", "p.value"]) assert.ok(years.includes(k), `year cards show ${k}`);
  const narrow = s.slice(s.indexOf('data-phone-cards="challenge-narrow"'), s.indexOf("</ul>", s.indexOf('data-phone-cards="challenge-narrow"')));
  assert.match(s, /<ul className="divide-y divide-border text-xs sm:hidden" data-phone-cards="challenge-narrow">/);
  for (const k of ["row.label", "row.size", "row.final", "row.yearly", "row.worstFall", "row.downYears", "row.years", "row.first.gap", "row.first.t", "row.second.gap", "row.second.t", "row.better"]) assert.ok(narrow.includes(k), `version cards show ${k}`);
  // The wide tables stay, from the small width up.
  assert.equal((s.match(/<div className="hidden overflow-x-auto sm:block">/g) ?? []).length, 3, "holdings (tabs41), year by year and the versions");
});

test("the listed directory's two header lines hold their place before the directory arrives", () => {
  const s = comp("listed-directory-body.tsx");
  assert.match(s, /\{!\(view && counts\) && <p className="mt-1 min-h-20 text-xs text-muted sm:min-h-10" data-directory-held>\{error \? DASH : "Reading the directory…"\}<\/p>\}/);
  assert.match(s, /\{view && counts && \(\s*<p className="mt-1 min-h-20 text-xs text-muted sm:min-h-10">/, "the line that replaces it keeps the same height");
  assert.match(s, /\{!view && <p className="mt-1 min-h-12 text-xs text-muted sm:min-h-10" aria-hidden="true" \/>\}\s*\{view && \(\s*<p className="mt-1 min-h-12 text-xs text-muted sm:min-h-10">/);
});

// tabs36, round 5 of the tab track (owner 2026-12-23: "Upgrade every tab"; "10 more rounds of table upgrades as
// well"). Source checks for page changes that have no pure function; the local walk (research/tabs36/audit.md) shows
// each one drawn.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// No test here may reach a network: any real request fails the test.
globalThis.fetch = (async (input: unknown) => {
  throw new Error(`tabs36 tests: a real request was attempted (${String(input).slice(0, 80)})`);
}) as typeof fetch;

const comp = (f: string) => readFileSync(new URL(`../../components/${f}`, import.meta.url), "utf8");
const src = (f: string) => readFileSync(new URL(`../../../${f}`, import.meta.url), "utf8");

/** Each <table ...> tag of a file with the header cells up to its </thead>. */
function tables(text: string): { tag: string; head: string }[] {
  const out: { tag: string; head: string }[] = [];
  for (const m of text.matchAll(/<table\b[^>]*>/g)) {
    const rest = text.slice(m.index!);
    const end = rest.indexOf("</thead>");
    out.push({ tag: m[0], head: end > 0 ? rest.slice(0, end) : "" });
  }
  return out;
}

test("figure columns right-aligned in 30 more tables (header and cells)", () => {
  // [file, a header word that must now be right-aligned]
  const want: [string, string][] = [
    ["breakout.tsx", ">Close<"], ["breakout.tsx", ">Strength rank<"],
    ["desk.tsx", ">Contracts<"],
    ["explosive-research.tsx", ">Lift<"], ["explosive-research.tsx", ">Worst fall<"],
    ["data-status.tsx", ">Size<"],
    ["model-portfolio.tsx", ">Std errors<"],
    ["my-day.tsx", ">Last close<"],
    ["news-stream.tsx", ">New items a day<"],
    ["nfl-injury.tsx", ">Snaps so far<"], ["nfl-injury.tsx", ">Gain<"],
    ["picks-history.tsx", ">Trades a year<"], ["picks-history.tsx", ">Standard errors<"],
    ["rating-report-card.tsx", ">After costs vs benchmark<"],
    ["senate-trades.tsx", ">Amount<"],
    ["spikes-extra.tsx", ">Graded<"],
    ["spikes.tsx", ">Cases<"],
    ["squeeze-watch.tsx", ">BH p<"], ["squeeze-watch.tsx", ">SQUEEZE in 10<"],
    ["strategic.tsx", ">Their government money<"],
    ["today-readings.tsx", ">Price<"],
  ];
  for (const [f, word] of want) {
    const text = comp(f);
    const lines = text.split("\n").filter((l) => l.includes(word) && /<th\b/.test(l));
    assert.ok(lines.length, `${f}: no header ${word}`);
    for (const l of lines) {
      const cell = l.slice(l.lastIndexOf("<th", l.indexOf(word)), l.indexOf(word));
      assert.match(cell, /text-right/, `${f}: ${word} is not right-aligned`);
    }
  }
  // Text columns stay left: a verdict, a reason, a date range or a list of names is read, not compared down a column.
  for (const [f, word] of [["breakout.tsx", ">Growth leg<"], ["data-status.tsx", ">Proposed<"], ["nfl-injury.tsx", ">Injury<"], ["strategic.tsx", ">Export controls<"], ["today-readings.tsx", ">Trend<"], ["rating-report-card.tsx", ">Figures from<"]] as const) {
    const l = comp(f).split("\n").find((x) => x.includes(word))!;
    assert.doesNotMatch(l.slice(l.lastIndexOf("<th", l.indexOf(word)), l.indexOf(word)), /text-right/, `${f}: ${word} should stay left`);
  }
  // The one-line headers right-align every column after the name from the table tag.
  for (const [f, n] of [["explosive-v2.tsx", 2], ["explosive-v3.tsx", 3]] as const) {
    assert.equal(tables(comp(f)).filter((t) => /\[&_th:(not\(:first-child\)|nth-child\(n\+3\))\]:text-right \[&_td:(not\(:first-child\)|nth-child\(n\+3\))\]:text-right/.test(t.tag)).length, n, f);
  }
});

test("wide research tables keep their row names in view when scrolled sideways (first-frozen)", () => {
  const css = src("src/styles.css");
  const rule = css.slice(css.indexOf(".first-frozen >"));
  assert.match(rule.slice(0, 200), /^\.first-frozen > :is\(thead, tbody\) > tr > :first-child:not\(\[colspan\]\) \{\s*position: sticky;\s*left: 0;\s*z-index: 1;\s*background-color: var\(--color-surface\);/);
  const want: Record<string, number> = { "explosive-research.tsx": 1, "picks-history.tsx": 1, "model-portfolio.tsx": 2, "rating-report-card.tsx": 1, "squeeze-watch.tsx": 3, "explosive-v2.tsx": 2, "spikes.tsx": 1 };
  for (const [f, n] of Object.entries(want)) assert.equal(tables(comp(f)).filter((t) => /className="first-frozen /.test(t.tag)).length, n, f);
});

test("report/health: the red and amber list starts with 8 on a phone, reds first, with Show all", () => {
  const h = comp("health-dot.tsx");
  assert.match(h, /import \{ PhoneList \} from "@\/components\/ui\/phone-list";/);
  assert.match(h, /<PhoneList first=\{reds > 8 \? 10 : 8\} open=\{reds > 10\} total=\{items\.length\} noun="red and amber items"/);
  assert.match(h, /if \(!phone\) return <ul className="space-y-1">\{rows\}<\/ul>;/);
  // Only the urgent list is cut; the grouped "Every item" fold keeps every row.
  assert.equal((h.match(/redSince=\{redSince\} phone \/>/g) ?? []).length, 1);
  assert.equal((h.match(/<ItemList /g) ?? []).length, 3);
  assert.match(h, /a\.level === "red" \? -1 : 1\)\)\} redSince=\{redSince\} phone \/>/);
});

test("the quiet note: one short line on a phone, a spacer so the page end clears it", () => {
  const q = comp("quiet-note.tsx");
  assert.match(q, /<span className="sm:hidden">Quiet view, no live streams\. <\/span>/);
  assert.match(q, /<span className="max-sm:hidden">Quiet view: no live streams; prices are the site's own reads\. <\/span>/);
  assert.match(q, /data-quiet-spacer="" className="h-10 lg:hidden"/);
  assert.match(q, /whitespace-nowrap/);
  // weak1's key-shot check finds the note by this attribute.
  assert.match(q, /data-quiet-note\n/);
});

test("long phone pages: econ releases start with 5, Track record's scorecard with 4 rows, the report card with 6 ratings", () => {
  const desk = comp("desk.tsx");
  assert.match(desk, /<PhoneList as="div" first=\{5\} open=\{findWords\.length > 0\} total=\{shown\.length\} noun="releases" className="grid grid-cols-1 gap-4 lg:grid-cols-2">/);
  const m8 = comp("models8-scorecard.tsx");
  assert.match(m8, /usePhoneRows\(4, rows\.length \+ \(res\?\.ranges\.length \?\? 0\), "chances and ranges"\)/);
  assert.match(m8, /rowClass\(i\)/);
  assert.match(m8, /rowClass\(rows\.length \+ k\)/);
  // The hook runs before the early return, so the hook order never changes between renders.
  assert.ok(m8.indexOf("usePhoneRows(4") < m8.indexOf("if (!res) return null;"));
  assert.match(m8, /<\/WideTable>\n\s*\{more\}/);
  const rc = comp("rating-report-card.tsx");
  assert.match(rc, /usePhoneRows\(bets \? 99 : 6, rows\.length, "ratings"\)/);
  assert.match(rc, /className=\{`border-t border-border align-top \$\{rowClass\(i\)\}`\} data-card-row=\{r\.id\}/);
  // phone-cut hides a row only on a phone (styles.css, inside the max-width 639px block).
  const css = src("src/styles.css");
  const at = css.indexOf(".phone-cut {");
  assert.ok(at > css.lastIndexOf("@media (max-width: 639px)", at) && css.lastIndexOf("@media (max-width: 639px)", at) > css.lastIndexOf("}\n}", at));
});

test("key shots: a tall section is brought under whatever stays pinned at the top, measured on the page", () => {
  const shots = src("scripts/key-shots.mjs");
  assert.doesNotMatch(shots, /window\.scrollBy\(0, -140\)/);
  assert.match(shots, /const stuck = cs\.position === "fixed" \|\| Math\.abs\(r\.top - \(parseFloat\(cs\.top\) \|\| 0\)\) <= 1;/);
  assert.match(shots, /window\.scrollBy\(0, -\(Math\.max\(0, \.\.\.pinned\.map\(\(e\) => e\.getBoundingClientRect\(\)\.bottom\)\) \+ 8\)\);/);
});

test("the squeeze watch's main table: figures right-aligned, the stock's name frozen while the row scrolls", () => {
  const sq = comp("squeeze-watch.tsx");
  const t = sq.slice(sq.indexOf("function SqueezeTable("), sq.indexOf("function Chances("));
  assert.match(t, /const thR = `\$\{th\} text-right`;/);
  // tabs44: the two short shares share one column (">Short % of shares<span…· short-sale volume (5 files)"): 6, not 7.
  for (const head of [">Price<", ">Days to cover<", ">Short % of shares<", "· short-sale volume (5 files)<"]) {
    const l = t.split("\n").find((x) => x.includes(head))!;
    assert.match(l, /className=\{thR\}/, head);
  }
  assert.equal((t.match(/className=\{thR\}/g) ?? []).length, 6);
  assert.equal((t.match(/py-1\.5 pr-3 text-right tabular-nums/g) ?? []).length, 6);
  assert.match(t, /<th className=\{`\$\{th\} sticky left-0 z-10 bg-surface`\} colSpan=\{2\}>Stock<\/th>/);
  // tabs42: the ticker button carries cell-tap (a full-size tap on a phone) ahead of its classes.
  assert.match(t, /<td className="sticky left-0 z-10 bg-surface py-1\.5 pr-3">\n\s*<button type="button" className="cell-tap text-left font-semibold hover:underline"/);
});

// tabs43, round 12 of the tab track (owner 2026-12-23: "Upgrade every tab"; "10 more rounds of table upgrades as
// well"). Source checks for page changes (the repository's tests run without a browser); the local walk
// (research/tabs43/audit.md) measures each one drawn, and the live check measures the deployed build.
import "../../../scripts/no-real-fetch.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { SCORECARD, forwardHeld, forwardOf } from "../model-scorecard.ts";

const comp = (f: string) => readFileSync(new URL(`../../components/${f}`, import.meta.url), "utf8");

test("Model: the register lead's place is held on a wider screen too, not only on a phone", () => {
  const s = comp("model-page.tsx");
  assert.match(s, /<div className="max-sm:min-h-\[49rem\] sm:min-h-\[26rem\]" data-lead-held="" aria-hidden="true" \/>/);
});

test("Model scorecard: fixed column widths, a reading pill the size of a verdict pill, and one-line 'each test' folds", () => {
  const s = comp("model-scorecard.tsx");
  assert.match(s, /<table className="w-full min-w-\[40rem\] table-fixed text-left text-xs">/);
  const widths = [...s.matchAll(/<col className="w-\[(\d+)%\]" \/>/g)].map((m) => Number(m[1]));
  assert.equal(widths.length, 5, "one width per column");
  assert.equal(widths.reduce((a, b) => a + b, 0), 100);
  assert.match(s, /<summary className="cursor-pointer whitespace-nowrap">each test<\/summary>/);
});

test("Model scorecard: the forward cell before the register says what needs no verdict, in forwardOf's own words", () => {
  const none = new Map();
  let filled = 0;
  for (const m of SCORECARD) {
    const held = forwardHeld(m);
    if (!m.forward.length) {
      assert.equal(held, forwardOf(m, none), `${m.id}: no forward record of its own reads the same before and after`);
      filled++;
    } else {
      const total = m.forward.length + (m.forwardInEntry?.length ?? 0);
      assert.equal(held, `${total} record${total === 1 ? "" : "s"}: reading…`, m.id);
      assert.ok(forwardOf(m, none).startsWith(`${total} record`), `${m.id}: the count matches what forwardOf will say`);
    }
  }
  assert.ok(filled > 0 && filled < SCORECARD.length, "both kinds of row exist (a positive and a negative control)");
});

test("Model cards: each test line holds about a result's height while the register is read, and the pill keeps its box", () => {
  const s = comp("picks-models.tsx");
  assert.match(s, /<li key=\{id\} className=\{tests \? undefined : "min-h-24"\}>/);
  assert.match(s, /\{tests \? <TrustPill trust=\{best\} \/> : <Pill tone="muted">loading the register<\/Pill>\}/);
});

test("Equity › every listed name: the section and its code-loading placeholder hold a capped card's height until the first page", () => {
  const body = comp("listed-directory-body.tsx");
  assert.match(body, /<section className=\{`mt-4 rounded-xl border border-border bg-surface\$\{!view && !error \? " min-h-\[60rem\]" : ""\}`\} data-directory-section>/);
  assert.equal((body.match(/text-xs text-muted sm:min-h-10/g) ?? []).length, 4, "both header lines hold 40 px wide, before and after");
  assert.match(comp("listed-directory.tsx"), /<Skeleton rows=\{8\} label="Loading the listed directory" className="min-h-\[60rem\]" \/>/);
});

test("Site status: the panel holds 36rem while the health check is read", () => {
  assert.match(comp("site-status.tsx"), /className=\{`\$\{box\} min-h-\[36rem\] scroll-mt-28 text-sm text-muted`\}>Reading the site's health check…<\/p>/);
});

test("phone taps: the controls the live check counted under 44 px carry a full-size class", () => {
  const has = (f: string, re: RegExp, n = 1) => assert.equal((comp(f).match(re) ?? []).length, n, `${f}: ${re}`);
  has("crypto-board.tsx", /<a className="cell-tap underline underline-offset-2" href=/);
  has("crypto-dev.tsx", /<a className="cell-tap font-mono font-semibold underline underline-offset-2" href=/);
  has("congress-trades.tsx", /className="cell-tap (?:font-mono (?:font-medium )?)?underline decoration-dotted"/g, 7);
  assert.doesNotMatch(comp("congress-trades.tsx"), /<button type="button" className="font-mono[^"]*underline decoration-dotted"/, "no ticker button left without it (negative control)");
  has("news-stream.tsx", /max-sm:inline-flex max-sm:min-h-11 max-sm:min-w-11 max-sm:items-center max-sm:justify-center/g, 2);
  for (const f of ["news-stream.tsx", "news-board.tsx", "news-by-ticker.tsx"]) has(f, /className="text-sm hover:underline max-sm:block max-sm:min-h-11 max-sm:py-0\.5"/);
  has("picks.tsx", /inline-flex min-h-11 min-w-11 items-center font-mono font-semibold text-primary no-underline hover:underline sm:min-h-0 sm:min-w-0/);
  has("sports-slate.tsx", /className="inline-flex min-h-11 items-center text-primary underline underline-offset-2"/g, 2);
  assert.doesNotMatch(comp("sports-slate.tsx"), /min-h-8/);
  has("holds-up.tsx", /<SiteLink to=\{\{ tab: "works" \}\} className="inline-flex min-h-11 items-center">Each one, its backtest and its live record<\/SiteLink>/);
  has("my-day.tsx", /className="underline hover:text-fg max-sm:inline-flex max-sm:min-h-11 max-sm:items-center" onClick=\{\(\) => onGo\("record"\)\}/);
  has("what-changed.tsx", /<SiteLink to=\{target\(i, g\)\} className="cell-tap font-medium">\{i\.title\}<\/SiteLink>/);
  has("top-picks.tsx", /<a href=\{`#record-\$\{section\}`\} className="no-underline max-sm:inline-flex max-sm:min-h-11 max-sm:items-center" title=/);
  has("ms-explorer.tsx", /<button type="button" className="cell-tap text-primary hover:underline" onClick=\{\(\) => open\(x\.symbol, x\.mic\)\}>/);
});

test("Sentiment boards: names with nothing to show are one line under the table, never during a search", () => {
  const s = comp("sentiment-board.tsx");
  assert.match(s, /const silent = \(r: \(typeof rows\)\[number\]\) => !query\.trim\(\) && r\.expert == null && r\.parts !== 1 && !r\.counted && !r\.turningPositive && !r\.disagree && !r\.spike;/);
  assert.match(s, /const visible = all \? spoken : spoken\.slice\(0, 100\);/);
  assert.match(s, /data-s3-quiet=\{quiet\.length\}/);
  assert.match(s, /const QUIET_NAMED = 40;/);
});

test("a market opened with a price but no day's change shows a dash, not 0.00% (e2e1's finding)", () => {
  const s = comp("desk.tsx");
  assert.match(s, /const headChange = selected \? \(headPrint\?\.change \?\? \(selected\.price > 0 && Number\.isFinite\(selected\.change\) \? selected\.change : null\)\) : null;/);
  assert.match(s, /price: row\.price \?\? 0, change: row\.change \?\? Number\.NaN \}\)/);
  assert.match(s, /price: live\?\.price \?\? 0, change: live\?\.change \?\? Number\.NaN \}\)/);
  assert.match(s, /price: s\.last, change: Number\.NaN \}/);
  // A price of 0 already reads as a dash, so the many `price: 0, change: 0` openers stay as they are (positive control).
  assert.ok((s.match(/price: 0, change: 0 \}/g) ?? []).length > 10);
  assert.doesNotMatch(s, /change: (?:row|live\?)\.change \?\? 0\b/, "no opener with a price turns a missing change into 0");
});

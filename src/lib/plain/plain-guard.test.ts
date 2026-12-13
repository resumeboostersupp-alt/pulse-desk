// The plain-reading guard (plain round, owner 2026-12-12: "a novice stock trader can understand it").
// It reads the source of every card the round has converted and fails when a listed jargon word sits in the card's
// visible text without a <Term> around it or a plain replacement. A card joins CONVERTED when it is converted; a
// word joins JARGON when the glossary defines it. Visible text here means JSX text between tags: hovers (title="…"),
// comments, class names and code are not what a reader sees first. Lines inside a detail-only element are skipped:
// Detailed keeps today's full wording by design (nothing removed).
//   node --experimental-strip-types --test src/lib/plain/plain-guard.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GLOSSARY } from "./glossary.ts";
import { HOW_TO_READ } from "./how-to-read.ts";
import { longestSentence, readingGrade } from "./readability.ts";
import { visibleText } from "./visible-text.ts";
import { CONVERTED } from "./converted.ts";

export { CONVERTED } from "./converted.ts";

/** Jargon that may not stand bare in a converted card's visible text. Each has a glossary entry or a fixed plain replacement. */
export const JARGON: readonly { word: string; re: RegExp; instead: string }[] = [
  { word: "session(s)", re: /\bsessions?\b/i, instead: "trading day(s)" },
  { word: "OTM", re: /\bOTM\b/, instead: '<Term id="otm">' },
  { word: "DTE", re: /\bDTE\b/, instead: "days left" },
  { word: "Vol / OI", re: /Vol\s*\/\s*OI/, instead: '<Term id="open-interest">' },
  { word: "ATR", re: /\bATR\b/, instead: "usual daily range" },
  { word: "P(+5%)", re: /P\([+−-]\d/, instead: "Chance of +5%" },
  { word: "Brier", re: /\bBrier\b/, instead: "miss score" },
  { word: "on history", re: /\bon history\b/i, instead: "on past data" },
  { word: "pts", re: /\bpts\b/, instead: "points" },
  { word: "bars", re: /\bBars to\b/, instead: "Prices to" },
];

const src = (f: string) => readFileSync(new URL(`../../components/${f}`, import.meta.url), "utf8");

test("the guard's reader: Term bodies, hovers, comments and detail-only lines are not visible text", () => {
  const sample = [
    '<th title="Vol / OI">Money paid</th>',
    '<th><Term id="otm">OTM</Term></th>',
    "// <td>sessions</td>",
    '<td className="detail-only">ATR</td>',
    "<p>Within 20 sessions</p>",
  ].join("\n");
  assert.deepEqual(visibleText(sample), ["Money paid", "Within 20 sessions"]);
});

test("no listed jargon word stands bare in a converted card's visible text", () => {
  const found: string[] = [];
  for (const f of CONVERTED) {
    for (const text of visibleText(src(f))) {
      for (const j of JARGON) if (j.re.test(text)) found.push(`${f}: "${j.word}" in "${text.slice(0, 80)}" (use ${j.instead})`);
    }
  }
  assert.deepEqual(found, []);
});

test("every jargon word the guard lists has a plain replacement, and the glossary is not empty of them", () => {
  for (const j of JARGON) assert.ok(j.instead.length > 3, j.word);
  for (const id of ["otm", "open-interest"]) assert.ok(GLOSSARY.some((g) => g.id === id), id);
});

test("glossary definitions and the page folds stay readable: short sentences, about grade 8 on average", () => {
  const defs = GLOSSARY.map((g) => g.plain);
  for (const d of defs) assert.ok(longestSentence(d).words <= 20, d);
  const folds = Object.values(HOW_TO_READ).flatMap((h) => [h.for, h.use, h.cannot]);
  for (const s of folds) assert.ok(longestSentence(s).words <= 25, s);
  const grade = readingGrade(folds.join(" "));
  assert.ok(grade <= 8.5, `the folds read at grade ${grade.toFixed(1)}`);
  const defGrade = readingGrade(defs.join(" "));
  assert.ok(defGrade <= 8.5, `the glossary definitions read at grade ${defGrade.toFixed(1)}`);
});

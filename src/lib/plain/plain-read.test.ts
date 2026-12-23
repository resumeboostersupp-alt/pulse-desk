// The readability guard (plain reading stage C, 2026-12-13; owner: "as easy to read as possible ... so a novice
// stock trade can understand it"). It reads the static copy a reader sees first on every converted card and fails
// when the card reads above about grade 8, or gains a sentence of more than 25 words. Cards that already had long
// sentences when they joined carry them as a written-down debt (LONG_DEBT) that may only shrink. The plain kit's
// own words (trust phrases, the new-here guide, the builders' lines) are held to the same ceiling with no debt.
//   node --experimental-strip-types --test src/lib/plain/plain-read.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CONVERTED } from "./converted.ts";
import { visibleText } from "./visible-text.ts";
import { longestSentence, readingGrade, sentencesOf, wordsOf } from "./readability.ts";
import { NEW_HERE, newHereShown } from "./new-here.ts";
import { TRUST_KINDS, TRUST_WORDS } from "./trust.ts";
import { plainBestBet, plainOutsideView, plainShortage } from "./say-b.ts";

/** About grade 8: a newspaper. The kit's own copy is held to it; a card's static copy gets half a grade of rounding. */
const GRADE_CEILING = 8.5;
/** Longest sentence a reader is asked to hold. */
const MAX_WORDS = 25;
/** Long sentences each card had when it joined (2026-12-13). The guard fails if a card gains one; lower the figure when one is fixed. */
const LONG_DEBT: Readonly<Record<string, number>> = {
  "swing2-panel.tsx": 3,
  "best-bets.tsx": 2,
  "desk.tsx": 5,
  "live-now.tsx": 3,
  "challenge.tsx": 1,
  "picks-models.tsx": 1,
  "picks-history.tsx": 1,
  "spikes.tsx": 1,
  "options-flow.tsx": 1,
  "revenue-lag-body.tsx": 1,
  "works.tsx": 3,
};

const src = (f: string) => readFileSync(new URL(`../../components/${f}`, import.meta.url), "utf8");

/** A card's static copy as prose: each visible fragment of four words or more, ended as a sentence. */
export function cardCopy(source: string): string {
  return visibleText(source)
    .filter((s) => wordsOf(s).length >= 4)
    .map((s) => (/[.!?:]$/.test(s) ? s : `${s}.`))
    .join(" ");
}
const longOnes = (text: string) => sentencesOf(text).filter((s) => wordsOf(s).length > MAX_WORDS);

test("the guard's reader: fragments become sentences; long ones are counted", () => {
  const copy = cardCopy('<p>Nothing clears any reason right now</p>\n<th>Price</th>\n<p className="detail-only">A very long research note that would not count here at all because Detailed keeps it.</p>');
  assert.equal(copy, "Nothing clears any reason right now.");
  assert.equal(longOnes(`${"word ".repeat(26).trim()}.`).length, 1);
});

test("every converted card's static copy reads at about grade 8 or below", () => {
  const over: string[] = [];
  for (const f of CONVERTED) {
    const g = readingGrade(cardCopy(src(f)));
    if (g > GRADE_CEILING) over.push(`${f}: grade ${g}`);
  }
  assert.deepEqual(over, []);
});

test("no converted card gains a sentence over 25 words (written-down debts may only shrink)", () => {
  const grew: string[] = [];
  for (const f of CONVERTED) {
    const long = longOnes(cardCopy(src(f)));
    const debt = LONG_DEBT[f] ?? 0;
    if (long.length > debt) grew.push(`${f}: ${long.length} long sentences (debt ${debt}); longest: "${longestSentence(cardCopy(src(f))).sentence.slice(0, 120)}"`);
    else if (long.length < debt) grew.push(`${f}: only ${long.length} long sentences now: lower its LONG_DEBT from ${debt} to ${long.length}`);
  }
  assert.deepEqual(grew, []);
  for (const f of Object.keys(LONG_DEBT)) assert.ok((CONVERTED as readonly string[]).includes(f), `${f} is in the debt list but not converted`);
});

test("the plain kit's own words: short sentences at about grade 8", () => {
  const steps = NEW_HERE.flatMap((s) => [s.what, s.why]);
  for (const s of steps) assert.ok(longestSentence(s).words <= MAX_WORDS, s);
  assert.ok(readingGrade(steps.join(" ")) <= 8, `new-here reads at grade ${readingGrade(steps.join(" "))}`);
  assert.equal(NEW_HERE.length, 5);
  assert.equal(newHereShown(null), true);
  assert.equal(newHereShown("closed"), false);
  const trust = TRUST_KINDS.map((k) => TRUST_WORDS[k].line);
  for (const s of trust) assert.ok(longestSentence(s).words <= MAX_WORDS, s);
  assert.ok(readingGrade(trust.join(" ")) <= GRADE_CEILING, `trust lines read at grade ${readingGrade(trust.join(" "))}`);
});

test("the stage B builders' 'what it says' lines stay within 25 words a sentence", () => {
  const lines = [
    plainBestBet({ name: "Fed cuts in January", side: "yes", venue: "Kalshi", cost: 0.42, second: null, implied: 0.55, reasonLabel: "Outside view differs", reasonSentence: "Outside sources differ", reasonWhat: "", badge: "Untested", record: "Nothing graded yet", testId: null, stale: false }),
    plainBestBet({ name: "Fed cuts in January", side: "yes", venue: "Kalshi", cost: 0.973, second: { venue: "Polymarket", side: "no" }, implied: null, reasonLabel: "Lock-in", reasonSentence: "", reasonWhat: "", badge: "Untested", record: "Nothing graded yet", testId: null, stale: false }),
    plainShortage({ name: "Copper", score: 72, level: "Tight", reason: "Stocks are low", eases: "More stocks", parts: { scored: 4, of: 6 } }),
    plainShortage({ name: "Cocoa", score: null, level: null, reason: null, eases: null, parts: { scored: 1, of: 5 } }),
    plainOutsideView({ label: "Yes", chance: 0.61, market: 0.52, gap: 0.09, cost: 0.03, spread: 0.04, n: 3, beyond: true, change: "A new poll", testId: null }),
  ];
  for (const l of lines) assert.ok(longestSentence(l.says).words <= MAX_WORDS, l.says);
});

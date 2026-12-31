import test from "node:test";
import assert from "node:assert/strict";
import { VERDICTS } from "../test-ledger.ts";
import { TAB_IDS } from "../nav.ts";
import { DEFAULT_READING_MODE, NO_YARDSTICK, TRUST_SET } from "./config.ts";
import { TRUST_KINDS, TRUST_WORDS, trustFor, trustKindOfLabel, trustKindOfVerdict, trustOfVerdict } from "./trust.ts";
import { chanceWord, inHundredWords, NO_SCALE, placeOnly, scaleAgainstUsual, scaleInRange, SCALE_WORDS } from "./scale.ts";
import { agoWords, dayShort, dayWords, readNumber, shortDatesIn, tradingDaysAbout } from "./dates.ts";
import { GLOSSARY, GLOSSARY_GROUPS, lookupTerm, plainWordCount, searchGlossary, segmentTerms, termsIn } from "./glossary.ts";
import { readingModeOf } from "./reading-mode.ts";
import { longestSentence, readingGrade, sentencesOf, wordsOf } from "./readability.ts";
import { HOW_TO_READ } from "./how-to-read.ts";
import { BIG_MOVE_WHAT, plainBigMove, plainCalibration, plainChecklist, plainCrossGap, plainDaysToCover, plainEvidence, plainListRecord, plainOptionPrint, plainRule, plainSwing, plainWindow, recordCountWords, swingRecord } from "./say.ts";

// ---------------------------------------------------------------- trust

test("the owner's defaults are the ones shipped", () => {
  assert.equal(TRUST_SET, "seven");
  assert.equal(DEFAULT_READING_MODE, "simple");
});

test("every ledger verdict maps to one of the seven kinds, and none is upgraded", () => {
  const want: Record<string, string> = { passed: "passed", "passed in part": "part", "did not pass": "failed", "too few to tell": "too-few", void: "void", withdrawn: "void", "descriptive record": "untested", running: "untested", "not yet run": "untested", "will not be run": "untested", "see results file": "untested" };
  for (const v of VERDICTS) assert.equal(trustKindOfVerdict(v), want[v], v);
  assert.equal(trustKindOfVerdict("passed", true), "passed-past");
  // A word the ledger does not know is never a pass.
  for (const junk of ["PASSED!", "Pass", "", null, undefined, 3, "great"]) assert.equal(trustKindOfVerdict(junk), "untested");
  // liveOpen never lifts anything but a pass.
  assert.equal(trustKindOfVerdict("did not pass", true), "failed");
  assert.equal(trustKindOfVerdict("passed in part", true), "part");
});

test("the twelve spellings the pages used collapse to the same kinds", () => {
  const cases: Array<[string, string]> = [
    ["did not pass", "failed"], ["did not pass its test", "failed"], ["failed its test", "failed"], ["failed its history test", "failed"], ["No edge on history", "failed"], ["no edge", "failed"], ["Tested, no edge", "failed"], ["test: did not pass", "failed"],
    ["Untested", "untested"], ["untested", "untested"], ["not tested", "untested"], ["has not been tested here", "untested"], ["context, not a call", "untested"], ["not yet scored", "untested"], ["test: running", "untested"],
    ["passed on history · live check pending", "passed-past"], ["Passed on history", "passed-past"], ["passed its test", "passed"], ["passed a registered test", "passed"], ["range: passed its test", "passed"],
    ["passed in part", "part"], ["test: passed in part", "part"],
    ["too few to tell", "too-few"], ["Too early to judge", "too-few"], ["VOID", "void"], ["withdrawn", "void"], ["", "untested"],
  ];
  for (const [label, kind] of cases) assert.equal(trustKindOfLabel(label), kind, label);
  // A label that says both a fail and a pass is never read as a clean pass.
  assert.notEqual(trustKindOfLabel("did not pass; the next-quarter range passed"), "passed");
  assert.notEqual(trustKindOfLabel("chance: did not pass"), "passed");
});

test("a passing phrase always names what passed, in the phrase itself", () => {
  const t = trustFor("passed-past", { what: BIG_MOVE_WHAT });
  assert.equal(t.phrase, "Tested and passed on past data for the size of the move, not the direction; live check still running");
  assert.match(trustFor("passed", { what: "for bigger swings, either way" }).phrase, /^Tested and passed for bigger swings, either way$/);
  // With nothing named, the phrase sends the reader to the record instead of reading as a pass for everything.
  assert.match(trustFor("passed", { what: "" }).phrase, /open the record/);
  assert.match(trustFor("part", { what: "for big moves both ways", not: "heavy put buying did not help" }).phrase, /^Tested, passed in part: passed for big moves both ways$/);
  assert.match(trustFor("part", { what: "x", not: "heavy put buying did not help" }).line, /What did not pass: heavy put buying did not help\./);
});

test("the fixed phrases are fixed, each kind has its own, and the failing one says description only", () => {
  assert.equal(TRUST_KINDS.length, 7);
  assert.equal(new Set(TRUST_KINDS.map((k) => TRUST_WORDS[k].phrase)).size, 7);
  assert.equal(TRUST_WORDS.failed.phrase, "Tested, did not pass: treat as a description only");
  assert.equal(TRUST_WORDS.untested.phrase, "Not tested yet");
  assert.equal(TRUST_WORDS["too-few"].phrase, "Too little data");
  assert.equal(trustOfVerdict("did not pass", { what: "anything" }).phrase, TRUST_WORDS.failed.phrase);
  // Tone never rests on colour alone: every kind has its own mark.
  assert.equal(new Set(TRUST_KINDS.map((k) => TRUST_WORDS[k].mark)).size, 7);
  for (const k of TRUST_KINDS) assert.ok(sentencesOf(TRUST_WORDS[k].line).every((s) => wordsOf(s).length <= 25), k);
});

// ---------------------------------------------------------------- scale

test("a scale word needs a stored yardstick; without one there is no word and no bar", () => {
  assert.deepEqual(scaleAgainstUsual(11.4, null, "x"), NO_SCALE);
  assert.deepEqual(scaleAgainstUsual(11.4, 0, "x"), NO_SCALE);
  assert.deepEqual(scaleAgainstUsual(null, 5, "x"), NO_SCALE);
  assert.deepEqual(scaleInRange(5, 10, 10, "x"), NO_SCALE);
  assert.equal(NO_SCALE.basis, NO_YARDSTICK);
  assert.equal(NO_SCALE.word, null);
});

test("the five words at their cut points", () => {
  const w = (v: number) => scaleAgainstUsual(v, 100, "b").word;
  assert.deepEqual([40, 50, 70, 80, 100, 125, 126, 200, 201, 1140].map(w), ["much lower than usual", "much lower than usual", "lower than usual", "lower than usual", "about usual", "about usual", "higher than usual", "higher than usual", "much higher than usual", "much higher than usual"]);
  const r = (v: number) => scaleInRange(v, 0, 100, "b").word;
  assert.deepEqual([5, 20, 50, 80, 95].map(r), [...SCALE_WORDS]);
  assert.equal(scaleAgainstUsual(100, 100, "b").pos, 0.25);
  assert.equal(scaleAgainstUsual(1000, 100, "b").pos, 1);
  assert.equal(placeOnly(0.79, 0, 1, "b").word, null);
  assert.equal(placeOnly(0.79, 0, 1, "b", 0.27).usualPos, 0.27);
});

test("chance words and counts", () => {
  assert.deepEqual([0.05, 0.2, 0.5, 0.79, 0.95].map(chanceWord), ["very unlikely", "unlikely", "about even", "likely", "very likely"]);
  assert.equal(chanceWord(1.2), null);
  assert.equal(inHundredWords(0.79), "79 in 100");
  assert.equal(inHundredWords(null), null);
});

// ---------------------------------------------------------------- dates

test("dates read as Fri Dec 11 and ages as 2 hours ago", () => {
  const now = Date.parse("2026-12-12T22:30:00Z");
  assert.equal(dayShort("2026-12-11"), "Fri Dec 11");
  assert.equal(dayShort("2026-12-08", now), "Tue Dec 8");
  assert.equal(dayShort("2014-06-30", now), "Mon Jun 30, 2014");
  assert.equal(dayShort("2027-01-27", now), "Wed Jan 27");
  // A time is read in New York: 03:30 UTC on the 12th is still Friday the 11th there.
  assert.equal(dayShort(Date.parse("2026-12-12T03:30:00Z")), "Fri Dec 11");
  assert.equal(dayShort("2026-12-12T03:30:00Z"), "Fri Dec 11");
  assert.equal(dayShort("not a date"), null);
  assert.equal(agoWords(now - 20_000, now), "just now");
  assert.equal(agoWords(now - 60_000, now), "1 minute ago");
  assert.equal(agoWords(now - 29 * 60_000, now), "29 minutes ago");
  assert.equal(agoWords(now - 2 * 3_600_000, now), "2 hours ago");
  assert.equal(agoWords(now - 4 * 86_400_000, now), "4 days ago");
  assert.equal(agoWords(null, now), null);
});

test("dates inside a sentence are shortened, ids are not", () => {
  assert.equal(shortDatesIn("as of the 2026-12-11 close"), "as of the Fri Dec 11 close");
  assert.equal(shortDatesIn("written down (2026-12-08-picks-bets-forward) on 2026-12-08."), "written down (2026-12-08-picks-bets-forward) on Tue Dec 8.");
});

test("session becomes trading day in visible text", () => {
  assert.equal(dayWords("within 10 sessions"), "within 10 trading days");
  assert.equal(dayWords("a new 63-session high"), "a new 63-trading-day high");
  assert.equal(dayWords("1 session written. Sessions on record"), "1 trading day written. Trading days on record");
  assert.equal(tradingDaysAbout(10), "about 2 weeks");
  assert.equal(tradingDaysAbout(63), "about 3 months");
  assert.equal(tradingDaysAbout(3), null);
});

test("figures are rounded for reading and the exact one is kept", () => {
  assert.deepEqual(readNumber(165_432_100), { text: "165.4 million", exact: "165,432,100" });
  assert.deepEqual(readNumber(11.437, " days"), { text: "11.4 days", exact: "11.437 days" });
  assert.equal(readNumber(-0.4712)?.text, "−0.47");
  assert.equal(readNumber(NaN), null);
});

// ---------------------------------------------------------------- glossary

test("every glossary entry: 20 words or fewer, an example with a figure, unique names", () => {
  assert.ok(GLOSSARY.length >= 70, `${GLOSSARY.length} terms`);
  const ids = new Set<string>();
  const names = new Map<string, string>();
  for (const g of GLOSSARY) {
    assert.ok(!ids.has(g.id), `duplicate id ${g.id}`);
    ids.add(g.id);
    assert.ok(plainWordCount(g) <= 20, `${g.id}: ${plainWordCount(g)} words`);
    assert.ok(plainWordCount(g) >= 4, g.id);
    assert.ok(g.example.trim().length > 10 && /\d/.test(g.example), `${g.id}: the example needs a worked figure`);
    assert.ok(GLOSSARY_GROUPS.includes(g.group), g.id);
    // A definition says what a thing is, never what to do.
    assert.doesNotMatch(`${g.plain} ${g.example}`, /\b(you should|buy now|sell now|a good time to|worth buying)\b/i, g.id);
    for (const n of [g.term, ...g.aliases]) {
      const k = g.exact && n === n.toUpperCase() ? n : n.toLowerCase();
      assert.ok(!names.has(k) || names.get(k) === g.id, `"${n}" is in ${names.get(k)} and ${g.id}`);
      names.set(k, g.id);
    }
  }
});

test("the terms the audit and the brief name are all defined", () => {
  for (const w of ["ATR", "Brier", "de-vig", "session", "days to cover", "IV", "funding", "basis points", "percentile", "on history", "Reg SHO", "squeeze", "premium", "open interest", "OTM", "put", "call", "edge", "after costs", "forward record", "registered", "median", "dilution", "base rate", "lock in", "breakout", "8-K", "FOMC", "EPS", "calibrated", "graded", "stored", "written down", "family", "engine", "print", "Vol / OI", "carry", "dark pool"]) assert.ok(lookupTerm(w), `no entry for "${w}"`);
  assert.equal(lookupTerm("iv"), null, "IV is matched by case, so the word 'iv' is not it");
  assert.equal(lookupTerm("Sessions")?.id, "trading-day");
});

test("terms are found in text by whole word", () => {
  const found = termsIn("Days to cover: 11.4 days. Vol / OI 163.9 on a $648 put; IV rank 40.").map((t) => t.id);
  for (const id of ["days-to-cover", "open-interest", "put", "iv"]) assert.ok(found.includes(id), id);
  assert.ok(!termsIn("computer output").some((t) => t.id === "put"));
  assert.ok(!termsIn("a private dive").some((t) => t.id === "iv"));
  assert.ok(searchGlossary("short back").some((g) => g.id === "days-to-cover"));
  assert.equal(searchGlossary("").length, GLOSSARY.length);
});

test("running text links each term once and never an everyday word", () => {
  const seg = segmentTerms("Days to cover: 11.4 days. Our calls put the stop near; days to cover again, after costs.");
  assert.deepEqual(seg.filter((x) => x.id).map((x) => [x.text, x.id]), [["Days to cover", "days-to-cover"], ["after costs", "after-costs"]]);
  assert.equal(seg.map((x) => x.text).join(""), "Days to cover: 11.4 days. Our calls put the stop near; days to cover again, after costs.");
  assert.deepEqual(segmentTerms("A put gains if the price falls.", ["put"]).filter((x) => x.id).map((x) => x.text), ["put"]);
  assert.deepEqual(segmentTerms("nothing here"), [{ text: "nothing here", id: null }]);
});

// ---------------------------------------------------------------- reading mode, how to read

test("reading mode: only the two words count", () => {
  assert.equal(readingModeOf("detailed"), "detailed");
  assert.equal(readingModeOf("simple"), "simple");
  for (const junk of [null, undefined, "", "Detailed", 1]) assert.equal(readingModeOf(junk), DEFAULT_READING_MODE);
});

test("every tab has its three sentences, each 25 words or fewer, none an instruction to trade", () => {
  for (const id of [...TAB_IDS]) {
    const h = HOW_TO_READ[id as keyof typeof HOW_TO_READ];
    assert.ok(h, `no "how to read" for ${id}`);
    for (const s of [h.for, h.use, h.cannot]) {
      assert.equal(sentencesOf(s).length, 1, `${id}: one sentence each: ${s}`);
      assert.ok(wordsOf(s).length <= 25, `${id}: ${wordsOf(s).length} words: ${s}`);
      assert.doesNotMatch(s, /\b(you should buy|buy it|sell it|a good buy)\b/i);
    }
    assert.match(h.for, /^This page /, id);
    assert.match(h.cannot, /^It cannot /, id);
  }
  assert.ok(HOW_TO_READ.glossary);
});

test("readability measures", () => {
  assert.equal(sentencesOf("One here. Two here! Is three here? Yes.").length, 4);
  assert.ok(readingGrade("The cat sat on the mat. It was warm.") < 3);
  assert.ok(readingGrade("Heteroskedasticity-consistent estimation necessitates asymptotically justified covariance approximations.") > 16);
  assert.equal(longestSentence("Short one. This one is quite a bit longer than it.").words, 9);
});

// ---------------------------------------------------------------- the builders (figures from the live cards of 2026-12-12)

const sentencesOk = (line: { says: string; means: string; trust: { phrase: string; line: string } }) => {
  for (const s of [...sentencesOf(line.says), ...sentencesOf(line.means)]) assert.ok(wordsOf(s).length <= 40, `${wordsOf(s).length} words: ${s}`);
  assert.doesNotMatch(`${line.says} ${line.means} ${line.trust.line}`, /\b(you should|buy now|sell now|a good buy|worth buying)\b/i);
};

test("Explosive row: the size passed, never the direction", () => {
  const l = plainBigMove({ name: "CD", p: 0.79, showNumber: true, move: "25% or more", days: 10, dayUnit: "trading days", reasons: ["Swinging a lot day to day", "Has jumped 10% in a day often lately", "Heavy trading today"], kind: "passed-past", graded: 0 });
  assert.equal(l.says, "The model puts the chance that CD moves 25% or more, up or down, in the next 10 trading days at 79 in 100.");
  assert.match(l.means, /^A big move is likely; which way is not known\./);
  assert.match(l.means, /swinging a lot day to day, has jumped 10% in a day often lately and heavy trading today/);
  assert.match(l.trust.phrase, /for the size of the move, not the direction/);
  assert.match(l.trust.line, /Live record: nothing graded yet\./);
  assert.equal(l.scale?.pos, 0.79);
  sentencesOk(l);
  // A group whose score failed shows no number and no bar, and still says failed.
  const f = plainBigMove({ name: "ALGO", p: 0.4, showNumber: false, move: "twice its usual 10-day size (about 31%)", days: 10, dayUnit: "days", reasons: [], kind: "failed", graded: null });
  assert.doesNotMatch(f.says, /in 100/);
  assert.equal(f.scale, null);
  assert.equal(f.trust.phrase, "Tested, did not pass: treat as a description only");
});

test("Swing row: 27 in 100 is the same as any stock, and the list did not pass", () => {
  const l = plainSwing({ symbol: "MKTX", rank: 1, p: 0.27, realized: 0.27, baseRate: 0.27, stop: 165.22, target: 166.85, days: 20, narrow: true, kind: "failed", record: swingRecord({ dates: 146, net: -0.0047, universe: 0.002 }) });
  assert.equal(l.says, "The model ranks MKTX number 1 today and gives it 27 in 100 to reach its upper reference line ($166.85) before its lower one ($165.22) within 20 trading days.");
  assert.match(l.means, /about the same as any stock/);
  assert.match(l.means, /very narrow range/);
  assert.equal(l.trust.kind, "failed");
  assert.match(l.trust.line, /On 146 past dates this list made −0\.47% a trade after costs; the average stock made \+0\.20%\./);
  assert.equal(l.scale?.usualPos, 0.27);
  const none = plainSwing({ symbol: "X", rank: 2, p: 0.3, realized: null, baseRate: null, stop: null, target: null, days: 20, narrow: false, kind: "failed", record: null });
  assert.match(none.means, new RegExp(NO_YARDSTICK));
});

test("Option print: a guess is called a guess, a put is not a forecast, stale is said on the row", () => {
  const now = Date.parse("2026-12-12T22:30:00Z");
  const l = plainOptionPrint({ symbol: "QQQ", type: "P", strike: 648, expiry: "2026-12-08", at: "2026-12-08T19:02:00Z", dte: 0, premium: 8_730_000, spot: 648.69, volOi: 163.9, dayVolume: null, ownMean: null, side: "bought", staleDays: 4, nowMs: now });
  assert.equal(l.says, "On Tue Dec 8, about $8.73 million was paid for QQQ puts at $648.00 that ran out the same day (QQQ was $648.69 then). A put gains if the price falls.");
  assert.match(l.means, new RegExp(NO_YARDSTICK));
  assert.match(l.means, /164 times as many contracts traded as were already open/);
  assert.match(l.means, /a guess from its price, not a fact/);
  assert.match(l.means, /not a forecast of a fall/);
  assert.equal(l.trust.phrase, "Not tested yet");
  assert.match(l.trust.line, /stale: last read 4 days ago/);
  assert.equal(l.scale, null);
  const own = plainOptionPrint({ symbol: "NVDA", type: "C", strike: 133, expiry: "2026-12-09", at: "2026-12-08T19:02:00Z", dte: 1, premium: 1_300_000, spot: 130.95, volOi: 9.4, dayVolume: 9000, ownMean: 3000, side: "unknown", staleDays: null, nowMs: now });
  assert.match(own.means, /much higher than usual \(3\.0 times its own usual day\)/);
  assert.match(own.says, /that run out Wed Dec 9/);
  assert.match(own.means, /not known/);
});

test("Evidence family: wraps the block's own words, keeps passed in part as passed in part", () => {
  const l = plainEvidence({ label: "Options and short positioning", lean: "quiet", text: "Option volume balanced (46% of contracts were calls).", verdict: "passed in part", record: "Heaviest call buying passed in part: ahead of the average stock over the next 20 sessions on history, before costs, and not over 5; heavy put buying showed no edge" });
  assert.equal(l.says, "Option volume balanced (46% of contracts were calls).");
  assert.match(l.means, /shows nothing unusual/);
  assert.equal(l.trust.kind, "part");
  assert.match(l.trust.phrase, /^Tested, passed in part/);
  assert.match(l.trust.line, /next 20 trading days on history/);
  assert.equal(plainEvidence({ label: "News", lean: "down", text: "Headlines leaning bad (18 read)", verdict: "running", record: "Untested: both forward records are still filling." }).trust.phrase, "Not tested yet");
});

test("Breakout checklist: says when the list has nothing to say", () => {
  const l = plainChecklist({ symbol: "AAPL", total: 20, met: 0, passedTotal: 1, passedMet: 0 });
  assert.equal(l.says, "AAPL meets 0 of the 20 chart conditions listed here today.");
  assert.match(l.means, /nothing to say about this stock today/);
  assert.equal(l.trust.kind, "part");
  assert.match(l.trust.line, /the other 19 showed no advantage on past data/);
  assert.equal(plainChecklist({ symbol: "X", total: 20, met: 2, passedTotal: 0, passedMet: 0 }).trust.kind, "failed");
});

test("Track record: the miss score gets its scale, and a count is not called a forecast", () => {
  const l = plainCalibration({ n: 4442, said: 0.37, happened: 0.38, worstGap: 5, miss: 0.184, baseMiss: 0.2353, whose: "the exchange's price", minForBands: 50 });
  assert.equal(l.says, "Across 4,442 calls with a known result, the exchange's price said 37% on average, and it happened 38% of the time.");
  assert.match(l.means, /1 point apart/);
  assert.match(l.means, /Miss score 0\.1840, better than always guessing the average \(0\.2353\); 0 is perfect and lower is better\./);
  assert.equal(l.trust.phrase, "A count of what happened, not a forecast");
  assert.ok(l.scale && Math.abs((l.scale.pos as number) - 0.736) < 1e-9);
  const few = plainCalibration({ n: 20, said: 0.68, happened: 0.6, worstGap: null, miss: 0.2, baseMiss: 0.24, whose: "the site's model", minForBands: 50 });
  assert.equal(few.trust.phrase, "Too little data");
  assert.equal(few.scale, null);
  assert.equal(plainCalibration({ n: 0, said: null, happened: null, worstGap: null, miss: null, baseMiss: null, whose: "the site's model", minForBands: 50 }).trust.kind, "too-few");
});

test("Bets: a price gap is arithmetic, and a list of one result does not lead with 100%", () => {
  const g = plainCrossGap({ cents: 2.7, sameRules: null, ageWords: "5 hours ago" });
  assert.match(g.says, /cost 97\.3¢ in all after fees/);
  assert.match(g.means, /2\.7¢ a pair, but only if both exchanges settle the question the same way/);
  assert.equal(g.trust.phrase, "Arithmetic on saved prices, not a tested signal");
  const r = plainListRecord({ list: "Bets", graded: 1, hits: 1, verdictLabel: "Untested: 1 graded, 100% hit", what: "for beating the price after fees", minToRead: 50 });
  assert.equal(recordCountWords(1, 2, 1, 50), "1 with a result: too few to read a hit rate");
  assert.equal(recordCountWords(0, 2, null, 50), "2 written, 0 with a result yet");
  assert.equal(recordCountWords(120, 130, 0.55, 50), "120 with a result, 55% right");
  assert.equal(r.trust.phrase, "Too little data");
  assert.doesNotMatch(`${r.says} ${r.means}`, /100%/);
});

test("Buying window and the monthly rule", () => {
  const w = plainWindow({ symbol: "ADCT", lean: "swings", head: "No clear up or down: bigger swings", detail: "In the past, sharp rises came more often than usual, but sharp falls did too, and the average return did not beat the average. It does not say which way.", since: "2026-12-11", leftWords: "about 4 weeks left", verdictLabel: "passed a registered test" });
  assert.equal(w.says, "A signal fired for ADCT on Fri Dec 11 and its buying window is open (about 4 weeks left).");
  assert.match(w.trust.phrase, /^Tested and passed for bigger swings, either way, not for direction$/);
  assert.match(w.means, /It does not say which way\./);
  const r = plainRule({ holds: 2, of: 9, asOf: "2026-12-11", near: ["VNQ", "SPY"] });
  assert.equal(r.says, "The site's one tested monthly rule holds 2 of its 9 funds as of the Fri Dec 11 close, and keeps the rest in cash.");
  assert.match(r.means, /2 of the 9 markets it follows were above their own ten-month average and 7 were not/);
  assert.match(r.means, /VNQ and SPY are within 2% of changing/);
  assert.match(r.trust.phrase, /falling less in bad stretches, at a lower return; not for earning more/);
});

test("Days to cover: no stored usual level means no scale word", () => {
  const a = plainDaysToCover({ name: "CD", days: 11.4, before: null });
  assert.match(a!.means, new RegExp(NO_YARDSTICK));
  assert.equal(a!.scale, null);
  const b = plainDaysToCover({ name: "AAPL", days: 3.5, before: 2.8 });
  assert.match(b!.means, /The report before said 2\.8 days, so it is up/);
  assert.equal(b!.scale?.word, "about usual");
  assert.equal(plainDaysToCover({ name: "X", days: null, before: null }), null);
});

// The same-question matcher, the outside reading and the labelled set (betsmedia2, 2026-12-09). No network, no database.
//   node --experimental-strip-types --test src/lib/bet-outside/bet-outside.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { CROWD_MATCH_VERSION, eventSig, matchCrowd, readDeadline, sayDeadline, type CrowdEvent, type CrowdMarket } from "./crowd-match.ts";
import { parseManifoldAnswers, parseManifoldList, parsePredictIt } from "./crowd-sources.ts";
import { evaluateOutside, type OutsideEvalFile } from "./evaluate.ts";
import { OUTSIDE_FAMILIES, outsideFamilyOf } from "./families.ts";
import { buildOutside, crowdIndex, crowdRows, emptyOutside } from "./outside-read.ts";

const NOW = Date.parse("2026-12-09T05:00:00Z");
const market = (question: string, more: Partial<CrowdMarket> = {}): CrowdMarket => ({ source: "manifold", id: question.slice(0, 20), question, url: `https://manifold.markets/x/${encodeURIComponent(question.slice(0, 12))}`, type: "binary", chance: 0.3, answers: null, traders: 50, closesAt: null, asOf: "2026-12-09T04:00:00.000Z", ...more });
const event = (title: string, labels: string[], closesAt: string | null = "2027-01-01T05:00:00Z"): CrowdEvent & { venue: string; eventId: string; subject: string } => ({ venue: "kalshi", eventId: title.slice(0, 12), subject: "Politics", title, closesAt, outcomes: labels.map((label, i) => ({ id: `o${i}`, label })) });

test("deadlines are read to a calendar day, and the ways of writing one day agree", () => {
  const hint = Date.parse("2027-01-01T05:00:00Z");
  const d = (s: string) => readDeadline(s, hint).deadline;
  const day = (s: string) => sayDeadline(d(s)!);
  assert.equal(day("x before Jan 1, 2027"), "by Dec 31, 2026");
  assert.equal(day("x by December 31, 2026"), "by Dec 31, 2026");
  assert.equal(day("x before 2027"), "by Dec 31, 2026");
  assert.equal(day("x in 2026"), "by Dec 31, 2026");
  assert.equal(day("x by end of 2026"), "by Dec 31, 2026");
  assert.equal(day("x by EOY"), "by Dec 31, 2026", "the year a market closes in stands in for a missing year");
  assert.equal(day("x before June 2027"), "by May 31, 2027");
  assert.equal(day("x on Dec 11, 2026"), "on Dec 11, 2026");
  assert.equal(day("December 31"), "by Dec 31, 2026", "a date with no year takes the year nearest the close");
  assert.equal(readDeadline("x by 2030", hint).ambiguous, true, "\"by 2030\" can be read two ways");
  assert.equal(d("who wins the nomination"), null);
});

test("same question: the same words, figures, year and deadline, whatever the shape of the event's outcomes", () => {
  // named choices against a multiple-choice market, paired by name
  const nominee = event("2028 Democratic presidential nominee (In 2028)", ["Jon Ossoff", "Gavin Newsom", "J.D. Vance"], "2028-11-08T00:00:00Z");
  const multi = market("Who will be the Democratic nominee for president in 2028?", { type: "multi", chance: null, answers: [{ text: "Jon Ossoff", chance: 0.26 }, { text: "Gavin Newsom", chance: 0.12 }, { text: "JD Vance", chance: 0.01 }] });
  const a = matchCrowd(nominee, multi)!;
  assert.equal(a.relation, "same");
  assert.deepEqual(a.pairs.map((p) => [p.label, p.chance]), [["Jon Ossoff", 0.26], ["Gavin Newsom", 0.12], ["J.D. Vance", 0.01]]);
  assert.equal(matchCrowd(nominee, { ...multi, answers: null })?.needsAnswers, true, "answers not stored yet: asked for, not guessed");
  // a yes/no market that names one outcome
  const b = matchCrowd(nominee, market("Will Gavin Newsom be the Democratic party nominee for president in 2028?", { chance: 0.1 }))!;
  assert.equal(b.relation, "same");
  assert.deepEqual(b.pairs, [{ outcomeId: "o1", label: "Gavin Newsom", theirs: "Yes", chance: 0.1 }]);
  // a deadline ladder against a yes/no market by one date
  const ladder = event("Will the U.S. confirm that aliens exist? (Before 2029)", ["Before Jan 1, 2027", "Before Jan 1, 2028"]);
  const c = matchCrowd(ladder, market("Will the US confirm that aliens exist before 2027?", { chance: 0.01 }))!;
  assert.equal(c.relation, "same");
  assert.equal(c.pairs[0].label, "Before Jan 1, 2027");
  // a threshold ladder against a multiple-choice market, paired by level
  const levels = event("How low will BTC get in December? (December)", ["Below $40,000.00", "Below $35,000.00"]);
  const d = matchCrowd(levels, market("How low will BTC get in December?", { type: "multi", chance: null, closesAt: "2027-01-01T05:00:00Z", answers: [{ text: "Below $40,000.00", chance: 0.44 }, { text: "Below $30,000.00", chance: 0.05 }] }))!;
  assert.equal(d.relation, "same");
  assert.deepEqual(d.pairs.map((p) => p.label), ["Below $40,000.00"]);
  // a yes/no event
  const yes = event("Will the U.S. invade Iran before 2027?", ["Will the U.S. invade Iran before 2027?"]);
  assert.equal(matchCrowd(yes, market("Will the US invade Iran before the end of 2026?"))?.relation, "same");
  // the term that ends on January 20, 2029
  const term = event("Will Trump be impeached during his term? (Before Jan 20, 2029)", ["Before Jan 20, 2029"], "2029-01-20T17:00:00Z");
  assert.equal(matchCrowd(term, market("Will Donald Trump be impeached during his second term?"))?.relation, "same");
});

test("a different deadline, year, figure or word is never the same question; close ones are labelled proxies with the difference in words", () => {
  const ladder = event("Will Jon Ossoff announce a presidential run? (2028 race)", ["Before Jun 1, 2027", "Before Oct 1, 2027"]);
  const later = matchCrowd(ladder, market("Will Jon Ossoff announce a run for President before 2028?"))!;
  assert.equal(later.relation, "proxy");
  assert.match(later.why, /a different deadline \(by Dec 31, 2027 there; the nearest here is "Before Oct 1, 2027"\)/);
  assert.deepEqual(later.pairs, [], "a proxy pairs nothing with this bet's outcomes");
  const yes = event("Will China invade Taiwan by end of 2026?", ["Will China invade Taiwan by end of 2026?"]);
  assert.equal(matchCrowd(yes, market("Will China invade Taiwan before 2030?")), null, "three years apart is not even a proxy");
  assert.match(matchCrowd(yes, market("Will China attempt to invade Taiwan by the end of 2026?"))!.why, /a narrower question \(it adds "attempt"\)/);
  // the opposite question is said to be the opposite
  const out = event("Putin out as President of Russia by...?", ["December 31, 2026", "December 31, 2027"]);
  assert.match(matchCrowd(out, market("Will Vladimir Putin be President of Russia at the end of 2027?"))!.why, /the opposite question/);
  // another month's meeting is another event
  const fed = event("Fed Decision in January?", ["No change", "25 bps increase"], "2027-01-28T00:00:00Z");
  assert.equal(matchCrowd(fed, market("Fed decision in December?", { type: "multi", chance: null, closesAt: "2026-12-10T00:00:00Z", answers: [{ text: "No change", chance: 0.9 }] })), null);
  // a set-valued question with one word of difference is another set
  const run = event("Who will run for the Democratic presidential nomination in 2028? (For the 2028 election)", ["Jon Ossoff", "Kamala Harris"], "2028-11-08T00:00:00Z");
  assert.equal(matchCrowd(run, market("Who will be the Democratic nominee for president in 2028?", { type: "multi", chance: null, answers: [{ text: "Jon Ossoff", chance: 0.2 }] })), null);
  // another venue's silence about the year is not a year
  const israel = event("Prime Minister of Israel after the 2026 election? (Before Oct 27, 2027)", ["Gadi Eizenkot", "Benjamin Netanyahu"], "2027-10-27T00:00:00Z");
  assert.notEqual(matchCrowd(israel, market("Who will be the next Prime Minister of Israel?", { type: "multi", chance: null, answers: [{ text: "Benjamin Netanyahu", chance: 0.04 }] }))?.relation, "same");
  // a relative is not the person
  const trump = event("Will Trump resign? (Before 2028)", ["Before 2028"], "2028-01-01T00:00:00Z");
  assert.equal(matchCrowd(trump, market("Will Eric Trump resign before 2028?")), null);
  // lookalike subjects
  const bqp = event("Will P vs BQP be solved by...?", ["December 31, 2026", "December 31, 2027"]);
  assert.equal(matchCrowd(bqp, market("P vs NP solved by EOY 2026", { closesAt: "2027-01-01T07:59:00Z" })), null);
});

test("the labelled set: same-question precision at least 0.95 (the bar), with recall and proxy precision held", () => {
  const f = JSON.parse(readFileSync(fileURLToPath(new URL("../../../data/fixtures/betsoutside-eval.json", import.meta.url)), "utf8")) as OutsideEvalFile;
  assert.ok(f.pairs.length >= 200, `${f.pairs.length} labelled pairs`);
  const r = evaluateOutside(f, true);
  const wrong = r.notes.filter((n) => n.startsWith("SAME-WRONG"));
  assert.ok(r.all.shownSame >= 80, `${r.all.shownSame} same-question pairs shown`);
  assert.ok((r.all.samePrecision ?? 0) >= 0.95, `same precision ${r.all.samePrecision}: ${wrong.join(" | ")}`);
  assert.ok((r.byBatch.B.samePrecision ?? 0) >= 0.95, `holdout same precision ${r.byBatch.B.samePrecision}`);
  assert.ok((r.all.sameRecall ?? 0) >= 0.8, `same recall ${r.all.sameRecall}`);
  assert.ok((r.all.proxyPrecision ?? 0) >= 0.9, `proxy precision ${r.all.proxyPrecision}`);
  assert.equal(CROWD_MATCH_VERSION, 2);
});

test("the crowd lists are read into one shape; thin, resolved and real-money Manifold markets are left out", () => {
  const list = parseManifoldList([
    { id: "a", question: "Will X happen?", url: "https://manifold.markets/u/a", outcomeType: "BINARY", probability: 0.2, uniqueBettorCount: 25, closeTime: 1798876740000, lastBetTime: 1796727611153, token: "MANA" },
    { id: "b", question: "Thin", url: "https://manifold.markets/u/b", outcomeType: "BINARY", probability: 0.2, uniqueBettorCount: 3 },
    { id: "c", question: "Who?", url: "https://manifold.markets/u/c", outcomeType: "MULTIPLE_CHOICE", uniqueBettorCount: 40 },
    { id: "d", question: "Resolved", url: "https://manifold.markets/u/d", outcomeType: "BINARY", probability: 1, uniqueBettorCount: 40, isResolved: true },
    { id: "e", question: "Cash", url: "https://manifold.markets/u/e", outcomeType: "BINARY", probability: 0.5, uniqueBettorCount: 40, token: "CASH" },
    { id: "f", question: "Elsewhere", url: "https://example.com/f", outcomeType: "BINARY", probability: 0.5, uniqueBettorCount: 40 },
  ]);
  assert.deepEqual(list.map((m) => [m.id, m.type, m.chance]), [["a", "binary", 0.2], ["c", "multi", null]]);
  assert.equal(list[1].answers, null);
  assert.deepEqual(parseManifoldAnswers({ answers: [{ text: "A", probability: 0.6 }, { text: "B", probability: 0.4, resolution: "NO" }, { text: 7 }] }), [{ text: "A", chance: 0.6 }]);
  const pi = parsePredictIt({ markets: [{ id: 1, name: "Who wins?", url: "https://www.predictit.org/markets/detail/1/x", status: "Open", contracts: [{ name: "A", shortName: "A", status: "Open", bestBuyYesCost: 0.5, bestSellYesCost: 0.25, lastTradePrice: 0.41 }, { name: "B", shortName: "B", status: "Open", bestBuyYesCost: null, bestSellYesCost: null, lastTradePrice: 0.0 }] }, { id: 2, name: "Will Y?", url: "https://www.predictit.org/markets/detail/2/y", status: "Open", contracts: [{ name: "Will Y?", shortName: "Y?", status: "Open", bestBuyYesCost: 0.5, bestSellYesCost: 0.46, lastTradePrice: 0.5 }] }] }, NOW);
  assert.deepEqual(pi.map((m) => [m.type, m.chance, m.answers?.map((a) => [a.text, a.chance])]), [["multi", null, [["A", 0.41]]], ["binary", 0.48, undefined]]);
});

test("the reading: same-question rows, a consensus only from two independent sources, proxies labelled and never counted", () => {
  const e = { ...event("2028 Democratic presidential nominee (In 2028)", ["Jon Ossoff", "Gavin Newsom"], "2028-11-08T00:00:00Z"), venue: "kalshi", eventId: "KXDEM" };
  const answers = [{ text: "Jon Ossoff", chance: 0.26 }, { text: "Gavin Newsom", chance: 0.12 }];
  const markets = [
    market("Who will be the Democratic nominee for president in 2028?", { id: "m1", type: "multi", chance: null, answers, traders: 900 }),
    market("Democratic Presidential Nominee 2028", { id: "m2", type: "multi", chance: null, answers: [{ text: "Jon Ossoff", chance: 0.24 }], traders: 300 }),
    market("Who will win the 2028 Democratic presidential nomination?", { id: "p1", source: "predictit", url: "https://www.predictit.org/markets/detail/1/x", type: "multi", chance: null, answers: [{ text: "Jon Ossoff", chance: 0.21 }], traders: null }),
    market("Unrelated question about the weather in Paris", { id: "z" }),
  ];
  const { sigs, index } = crowdIndex(markets);
  const { rows } = crowdRows(e, markets, sigs, index);
  assert.deepEqual(rows.map((r) => [r.source, r.relation]), [["manifold", "same"], ["predictit", "same"]], "a venue's second market on the same outcomes adds no row");
  const checked = { crowdMarkets: 4, crowdSources: ["Manifold", "PredictIt"], crowdAt: "2026-12-09T04:00:00.000Z" };
  const read = buildOutside(e, { crowd: rows, exchange: [{ venue: "polymarket", outcomeId: "o0", label: "Jon Ossoff", price: 0.25, url: "https://polymarket.com/event/x", at: "2026-12-09T04:30:00.000Z" }], refs: [], lead: e.outcomes, checked }, NOW);
  assert.equal(read.state, "same");
  assert.equal(read.family, "race");
  assert.equal(read.consensus?.n, 3);
  assert.match(read.line, /3 outside sources on the same question put "Jon Ossoff" between 21% and 26% \(Polymarket, Manifold, PredictIt\)\. Proxies are not counted\./);
  // one source: no consensus is stated
  const one = buildOutside(e, { crowd: rows.slice(0, 1), exchange: [], refs: [], lead: e.outcomes, checked }, NOW);
  assert.equal(one.consensus, null);
  assert.match(one.line, /One outside source, so no consensus is stated/);
  // two Manifold markets are one source
  const twoSame = buildOutside(e, { crowd: [rows[0], { ...rows[0], url: "https://manifold.markets/x/other" }], exchange: [], refs: [], lead: e.outcomes, checked }, NOW);
  assert.equal(twoSame.consensus, null);
  // only a proxy: said to be a proxy, with the family's reason, and never a consensus
  const ladder = { ...event("Will Jon Ossoff announce a presidential run? (2028 race)", ["Before Jun 1, 2027"]), venue: "kalshi", eventId: "KXOSS" };
  const pm = [market("Will Jon Ossoff announce a run for President before 2028?", { source: "predictit", url: "https://www.predictit.org/markets/detail/2/y", chance: 0.62 })];
  const pi = crowdIndex(pm);
  const proxy = buildOutside(ladder, { crowd: crowdRows(ladder, pm, pi.sigs, pi.index).rows, exchange: [], refs: [], lead: ladder.outcomes, checked }, NOW);
  assert.equal(proxy.state, "proxy");
  assert.equal(proxy.consensus, null);
  assert.match(proxy.line, /^No outside source has this exact question\. Nearest: PredictIt's "Will Jon Ossoff announce a run for President before 2028\?" at 62%, a proxy \(a different deadline/);
  // a stored reference is a same-question row with its test named
  const ref = buildOutside(e, { crowd: [], exchange: [], refs: [{ family: "fed", outcomeId: "o0", label: "Jon Ossoff", p: 0.4, method: "From Fed funds futures.", asOf: "2026-12-09", status: "untested", testId: "2026-12-08-bm-flags-fed-forward" }], lead: e.outcomes, checked }, NOW);
  assert.match(ref.rows[0].note, /untested reference \(test 2026-12-08-bm-flags-fed-forward\)/);
});

test("nothing found: the reason is specific to the kind of question, and says what was checked", () => {
  const checked = { crowdMarkets: 1909, crowdSources: ["Manifold", "PredictIt"], crowdAt: null };
  const of = (title: string, subject: string, labels: string[] = ["Yes"]) => emptyOutside({ ...event(title, labels), subject, venue: "kalshi", eventId: "x" }, checked, NOW);
  const tweets = of("Elon Musk # tweets in December 2026?", "Culture", ["1400+"]);
  assert.equal(tweets.family, "count");
  assert.match(tweets.line, /Nobody outside the two exchanges prices a count like this/);
  assert.match(tweets.whyNone ?? "", /Checked: the other exchange \(1,909 open markets on Manifold and PredictIt\)\./);
  assert.equal(of("Highest temperature in Houston on Dec 9, 2026? (On Dec 9, 2026)", "Weather", ["57° to 58°"]).family, "weather");
  assert.equal(of("Fed decision in Jan 2027? (On Jan 27, 2027)", "Economy", ["Hike 25bps"]).family, "rates");
  assert.equal(of("Pacers vs. Wizards", "Sports", ["Pacers"]).family, "game");
  assert.equal(of("Bitcoin price on December 9?", "Crypto", ["<50,000"]).family, "asset");
  assert.equal(of("Oscar Winner: Best Picture (In 2027)", "Culture", ["The Odyssey"]).family, "award");
  assert.equal(of("Who will be Trump's next Press Secretary? (Before Jan 20, 2029)", "Politics", ["Mike Waltz"]).family, "politics");
  assert.equal(outsideFamilyOf({ title: "Chicago Mayor winner? (In 2027)", subject: "Politics", closesAt: null, outcomes: [] }).id, "race");
  for (const f of Object.values(OUTSIDE_FAMILIES)) assert.ok(f.where.length > 0 && f.whyNone.length > 40 && !/75 sources/.test(f.whyNone), f.id);
  assert.equal(eventSig(event("X vs Y", ["X"])).shape.kind, "named");
});

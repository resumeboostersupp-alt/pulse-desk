// Tests of the shared sentiment core (sentiment3, 2026-12-12). The second half re-measures the rules against the
// hand-labelled pairs and holds the page's published figures (measured.ts) to what the fixture gives.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  aggregate, analystActionOf, analystActionText, blendExperts, classGate, clausesOf, coinEntity, companyEntity, countsAsMedia, disagreement, foldSyndicated, hitsIn, lex, macroEntity,
  FUND_UNDERLYING, fundEntity, fundUnderlying, makeStance, outletOf, pickInformative, relevanceOf, RELEVANCE_MEASURED, sameStory, scoreLabels, STANCE_MEASURED, stanceGate, stanceOf, syndicationKey, topicsOf, WEIGHTS, type ReadItem,
} from "./index.ts";
import { sourceOf } from "../bet-media/quality.ts";
import * as betCues from "../bet-media/cues.ts";
import { sameStory as betSameStory } from "../bet-media/read.ts";

type Pair = { id: string; asset: string; cls: "equity" | "crypto" | "commodity" | "index" | "fx"; name: string; title: string; snippet: string; outlet: string; source: string; url: string; relevance: "about" | "mention" | "unrelated"; stance: "positive" | "negative" | "neutral" | null; split: "dev" | "holdout" | "fresh" };
const FIXTURE = JSON.parse(readFileSync(fileURLToPath(new URL("../../../data/fixtures/sentiment3-pairs.json", import.meta.url)), "utf8")) as { pairs: Pair[] };
const entityOf = (p: Pair) => (p.cls === "equity" ? companyEntity(p.asset, p.name) : p.cls === "crypto" ? coinEntity(p.asset) : macroEntity(p.asset)!);

test("the core imports nothing from outside its folder", () => {
  const dir = fileURLToPath(new URL(".", import.meta.url));
  for (const f of readdirSync(dir)) {
    if (!f.endsWith(".ts") || f.endsWith(".test.ts")) continue;
    for (const m of readFileSync(dir + f, "utf8").matchAll(/from "([^"]+)"/g)) assert.match(m[1], /^\.\/[a-z-]+\.ts$/, `${f} imports ${m[1]}`);
  }
});

test("text: syndicated copies fold into one story and keep the other outlets", () => {
  assert.equal(syndicationKey("Apple beats estimates - Reuters"), "apple beats estimates");
  assert.ok(sameStory("Fed raises rates by a quarter point as inflation stays hot", "Fed raises rates by a quarter point as inflation stays hot | AP"));
  assert.ok(!sameStory("Apple beats", "Apple misses"));
  const folded = foldSyndicated([
    { title: "Oil jumps after refinery attack in Tyumen region", at: "2026-12-10T10:00:00Z", outlet: "Reuters" },
    { title: "Oil jumps after refinery attack in Tyumen region - Yahoo", at: "2026-12-10T12:00:00Z", outlet: "Yahoo Finance" },
    { title: "Something else entirely happened today in markets", at: "2026-12-10T12:00:00Z", outlet: "CNBC" },
  ]);
  assert.equal(folded.length, 2);
  assert.deepEqual(folded[0].alsoOn, ["Yahoo Finance"]);
});

test("cues: the helpers answer as the bet cards' own do, so the seam can be re-pointed", () => {
  const up = ["wins?", "approv(?:es|ed|al)"];
  const down = ["loses?", "rejects?"];
  const mine = lex(up, down);
  const theirs = betCues.lex(up, down);
  for (const h of ["Senate approves the bill", "Court does not approve the merger", "Team wins, then loses: what now?", "If it wins the vote", "Board rejects offer - shares fall"]) {
    const a = clausesOf(h);
    const b = betCues.clausesOf(h);
    assert.deepEqual(a.map((c) => [c.text, c.question]), b.map((c) => [c.text, c.question]), h);
    for (const c of a) assert.deepEqual(hitsIn(c.text, mine, null).map((x) => [x.at, x.dir, x.text]), betCues.hitsIn(c.text, theirs, null).map((x) => [x.at, x.dir, x.text]), h);
  }
  for (const [a, b] of [["Fed raises rates again as inflation stays hot", "Fed raises rates again as inflation stays hot - AP"], ["Apple beats", "Apple misses"], ["One two three four five six seven eight nine ten", "One two three four five six seven eight nine eleven"]]) assert.equal(sameStory(a, b), betSameStory(a, b), a);
  assert.equal(hitsIn("fails to win approval", lex(["win"], []), null)[0].dir, -1);
});

test("outlets: tiers agree with the bet cards' table on every outlet both name; voices are told apart", () => {
  const shared: Array<[string, string, string]> = [
    ["Reuters", "", ""], ["Associated Press", "", ""], ["Bloomberg", "", ""], ["CNBC", "", ""], ["CNBC on MSN", "", "https://www.msn.com/x"], ["The Motley Fool", "", ""], ["Yahoo Finance", "", ""], ["CoinDesk", "coindesk", ""], ["The Block", "theblock", ""], ["Decrypt", "decrypt", ""],
    ["PR Newswire (all releases)", "prnewswire", ""], ["Federal Register", "federal-register", ""], ["FDA", "fda-press", ""], ["Some Blog", "", "https://someblog.example/x"], ["Benzinga (all news)", "benzinga", ""], ["Zacks", "", ""], ["24/7 Wall St.", "", ""], ["The Hill", "", ""], ["MarketWatch", "", ""], ["Politico", "", ""],
  ];
  for (const [o, s, u] of shared) {
    const mine = outletOf(o, s, u);
    const theirs = sourceOf(o, s, u);
    assert.equal(mine.tier, theirs.tier, `${o}: core ${mine.tier}, bet cards ${theirs.tier}`);
  }
  assert.equal(outletOf("PR Newswire (all releases)", "prnewswire", "", "Acme Reports Third Quarter Results").voice, "company");
  assert.equal(outletOf("PR Newswire (all releases)", "prnewswire", "", "ACME ALERT: Rosen Law Firm Reminds Investors of Lead Plaintiff Deadline in Class Action").voice, "promoter");
  assert.equal(outletOf("FDA", "fda-press", "").official, true);
  // Nasdaq.com's ticker feed carries other writers' copy: the mark in the text decides the tier.
  assert.equal(outletOf("Nasdaq.com news by ticker", "nasdaq-ticker", "", "Why X Is Up", "Key PointsX rose").tier, 0);
  assert.equal(outletOf("Nasdaq.com news by ticker", "nasdaq-ticker", "", "X Names CFO", "(RTTNews) - X said").tier, 2);
  assert.equal(outletOf("Nasdaq.com news by ticker", "nasdaq-ticker", "", "Notable ETF Inflow Detected - SPY, X", "").tier, 0);
  assert.equal(outletOf("Nasdaq.com news by ticker", "nasdaq-ticker", "", "X Names CFO", "X said today").tier, 3);
  assert.equal(outletOf("tikr.com", "yahoo-company", "https://www.tikr.com/a").tier, 0);
});

test("relevance: about, mention and unrelated, with the reason", () => {
  const cron = companyEntity("CRON", "Cronos Group Inc.");
  assert.equal(relevanceOf("Cronos Group Reports Third Quarter Results", "", cron).level, "about");
  assert.equal(relevanceOf("3 Cannabis Stocks to Watch: Tilray, Cronos, Canopy", "", cron).level, "mention");
  assert.equal(relevanceOf("Markets wrap: stocks slide", "Cronos Group was among the decliners", cron).level, "mention");
  assert.equal(relevanceOf("Markets wrap: stocks slide", "", cron).level, "unrelated");
  // An ordinary word is not a company unless it is used as one.
  const target = companyEntity("TGT", "Target Corporation");
  assert.equal(relevanceOf("Analysts raise price target on Nike", "", target).level, "unrelated");
  assert.equal(relevanceOf("Target's holiday sales beat estimates", "", target).level, "about");
  const btc = coinEntity("BTC");
  assert.equal(relevanceOf("Bitcoin falls below $48,000 as inflation rattles markets", "", btc).level, "about");
  assert.equal(relevanceOf("Bitcoin miners face revenue squeeze", "", btc).level, "mention");
  const gold = macroEntity("GC=F")!;
  assert.equal(relevanceOf("Gold climbs as dollar weakens", "", gold).level, "about");
  assert.equal(relevanceOf("Team wins gold medal in relay", "", gold).level, "unrelated");
  assert.equal(macroEntity("NOPE=F"), null);
  assert.equal(relevanceOf("Fed raises rates and signals more to come", "", macroEntity("DX-Y.NYB")!).level, "about");
  assert.equal(relevanceOf("Hawkish Fed hammers stocks", "", macroEntity("DX-Y.NYB")!).level, "mention");
});

test("stance: a lean needs a word that leans; price moves, questions and mixed words stay neutral", () => {
  assert.equal(stanceOf("equity", "UBS Upgrades Goldman Sachs Group to Buy from Neutral").stance, "positive");
  assert.equal(stanceOf("equity", "Acme cuts full-year guidance after weak quarter").stance, "negative");
  assert.equal(stanceOf("equity", "Acme stock falls 4%").stance, "neutral");
  assert.match(stanceOf("equity", "Acme stock falls 4%").why, /bare price move/);
  assert.equal(stanceOf("equity", "Acme stock falls 4% after downgrade").stance, "negative");
  assert.equal(stanceOf("equity", "Is Acme stock a buy after the upgrade?").stance, "neutral");
  assert.equal(stanceOf("equity", "Acme wins contract, but cuts guidance").stance, "negative");
  assert.equal(stanceOf("equity", "Acme does not win approval").stance, "negative");
  assert.equal(stanceOf("commodity", "Drone attack shuts oil refinery").stance, "positive", "less supply leans the price up");
  assert.equal(stanceOf("commodity", "Refinery resumes full production").stance, "negative");
  assert.equal(stanceOf("crypto", "Bitcoin slides under $46K as Fed rate hikes weigh on crypto").stance, "negative");
  const s = stanceOf("equity", "Acme hit with securities fraud lawsuit");
  assert.ok(s.cues.some((c) => c.dir === -1 && /fraud|lawsuit/.test(c.text)), "the deciding words are kept for the reader");
  // makeStance is generic: any caller's table.
  const own = makeStance({ up: ["passes"], down: ["stalls"] });
  assert.equal(own("Bill passes the Senate").stance, "positive");
  assert.equal(own("Bill stalls in committee").stance, "negative");
});

test("topics and analyst actions", () => {
  assert.ok(topicsOf("Acme beats Q3 earnings estimates").includes("earnings"));
  assert.ok(topicsOf("Acme stock falls 4%").includes("price move"));
  assert.ok(topicsOf("Stifel cuts Acme price target").includes("analyst"));
  const a = analystActionOf("UBS Upgrades Goldman Sachs Group to Buy from Neutral")!;
  assert.deepEqual([a.firm, a.action, a.dir, a.to, a.from], ["UBS", "upgrade", 1, "Buy", "Neutral"]);
  const b = analystActionOf("Stifel Just Cut Its Lucid Target From $17 to $3. The Stock Got There First")!;
  assert.deepEqual([b.firm, b.action, b.dir, b.targetFrom, b.targetTo], ["Stifel", "target-cut", -1, 17, 3]);
  assert.equal(analystActionText(b), "Stifel cut its price target to $3 from $17");
  assert.equal(analystActionOf("Morgan Stanley raises Nvidia price target to $220 from $200")!.action, "target-raise");
  assert.equal(analystActionOf("Needham initiates coverage of Acme with a Buy rating")!.action, "initiate");
  assert.equal(analystActionOf("Ethereum mainnet upgrade nears"), null);
  assert.equal(analystActionOf("Acme opens new store"), null);
});

const NOW = Date.parse("2026-12-12T12:00:00Z");
const item = (daysAgo: number, stance: ReadItem["stance"], over: Partial<ReadItem> = {}): ReadItem => ({ at: new Date(NOW - daysAgo * 86_400_000).toISOString(), tier: 1, voice: "media", group: `o${daysAgo}`, level: "about", stance, topics: [], ...over });

test("aggregate: only independent media about the asset count; under three stories there is no score", () => {
  assert.equal(aggregate([item(1, "positive"), item(2, "positive")], NOW).score, null);
  const own = [item(1, "positive", { voice: "company", tier: 0 }), item(1, "positive", { voice: "promoter", tier: 0 }), item(1, "positive", { tier: 0 }), item(1, "positive", { level: "mention" })];
  assert.ok(own.every((i) => !countsAsMedia(i)));
  assert.equal(aggregate(own, NOW).counted, 0);
  assert.equal(aggregate([item(1, "positive"), item(2, "positive"), item(3, "positive")], NOW).score, 100);
  assert.equal(aggregate([item(1, "negative"), item(2, "negative"), item(3, "negative")], NOW).score, -100);
  // Newer and higher-tier stories weigh more.
  const mixed = aggregate([item(1, "negative"), item(20, "positive"), item(21, "positive", { tier: 3 })], NOW);
  assert.ok(mixed.score! < 0, `recent tier-1 negative outweighs two old positives: ${mixed.score}`);
  // One outlet cannot carry more than 40% of the weight.
  const loud = [item(1, "positive", { group: "loud" }), item(1, "positive", { group: "loud" }), item(1, "positive", { group: "loud" }), item(1, "positive", { group: "loud" }), item(1, "negative", { group: "b" }), item(1, "negative", { group: "c" })];
  const capped = aggregate(loud, NOW);
  assert.equal(capped.capped, true);
  assert.equal(capped.score, -20, "40% positive, 60% negative after the cap");
  // Trend: last 7 days against the 30 before.
  const turn = aggregate([item(1, "positive"), item(2, "positive"), item(3, "positive"), item(10, "negative"), item(12, "negative"), item(15, "negative")], NOW);
  assert.deepEqual(turn.trend, { recent: 100, prior: -100, change: 200 });
  assert.equal(WEIGHTS.minStories, 3);
});

test("experts blend only when two readings are present; the two sides are compared, never merged", () => {
  assert.equal(blendExperts([{ key: "a", label: "A", value: 0.5, detail: "", asOf: null }]).score, null);
  assert.equal(blendExperts([{ key: "a", label: "A", value: 0.5, detail: "", asOf: null }, { key: "b", label: "B", value: -0.1, detail: "", asOf: null }]).score, 20);
  assert.equal(blendExperts([{ key: "a", label: "A", value: 0.5, detail: "", asOf: null }, { key: "b", label: "B", value: -1, detail: "", asOf: null, stale: true }]).score, null, "a stale reading is listed, not used");
  assert.equal(disagreement(40, -30).kind, "disagree");
  assert.equal(disagreement(40, 30).kind, "agree");
  assert.equal(disagreement(null, 30).kind, "one-sided");
  assert.equal(disagreement(null, null).kind, "none");
  const picks = pickInformative([
    { at: "2026-12-10T00:00:00Z", tier: 3 as const, stance: "positive" as const, topics: ["earnings" as const], id: 1 },
    { at: "2026-12-11T00:00:00Z", tier: 1 as const, stance: "negative" as const, topics: ["earnings" as const], id: 2 },
    { at: "2026-12-09T00:00:00Z", tier: 1 as const, stance: "neutral" as const, topics: ["legal" as const], id: 3 },
  ], 2);
  assert.deepEqual(picks.map((p) => p.id), [2, 3], "best tier first, one per topic");
});

// ---------------------------------------------------------------- measured against the hand labels

function relScore(split: Pair["split"], cls: Pair["cls"]) {
  const rows = FIXTURE.pairs.filter((p) => p.split === split && p.cls === cls).map((p) => ({ truth: p.relevance === "about" ? ("about" as const) : ("not" as const), said: relevanceOf(p.title, p.snippet, entityOf(p)).level === "about" ? ("about" as const) : ("not" as const) }));
  return scoreLabels(["about", "not"] as const, rows);
}
function stanceScore(split: Pair["split"], cls: Pair["cls"]) {
  const rows = FIXTURE.pairs.filter((p) => p.split === split && p.cls === cls && p.relevance === "about").map((p) => ({ truth: p.stance!, said: stanceOf(p.cls, p.title, p.snippet).stance }));
  const calls = rows.filter((r) => r.said !== "neutral");
  return { ...scoreLabels(["positive", "negative", "neutral"] as const, rows), leanCalls: calls.length, leanRight: calls.filter((r) => r.said === r.truth).length, wrongWay: calls.filter((r) => r.truth !== "neutral" && r.truth !== r.said).length };
}

test("the fixture is what the note says it is", () => {
  const n = (s: string) => FIXTURE.pairs.filter((p) => p.split === s).length;
  assert.deepEqual([n("dev"), n("holdout"), n("fresh"), FIXTURE.pairs.length], [283, 331, 140, 754]);
  for (const p of FIXTURE.pairs) {
    assert.ok(p.snippet.length <= 200, "summaries are trimmed to 200 characters");
    assert.equal(p.stance === null, p.relevance !== "about", `${p.id}: only pairs about the asset carry a stance label`);
    assert.ok(entityOf(p), `${p.asset} has a profile`);
  }
});

test("40 pairs are marked for the owner's blind spot-check, as the page says", () => {
  const spot = (FIXTURE as unknown as { spotCheck: { ids: string[] } }).spotCheck.ids;
  const ids = new Set(FIXTURE.pairs.map((p) => p.id));
  assert.equal(new Set(spot).size, 40);
  for (const id of spot) assert.ok(ids.has(id), `${id} is in the fixture`);
});

test("MEASURED, fresh pairs (labelled before the rules ran on them): the figures the page publishes", () => {
  for (const cls of ["equity", "crypto"] as const) {
    const r = relScore("fresh", cls);
    assert.deepEqual([r.pairs, r.by.about.precision, r.by.about.recall], [RELEVANCE_MEASURED[cls].pairs, RELEVANCE_MEASURED[cls].precision, RELEVANCE_MEASURED[cls].recall], `relevance ${cls}`);
    const s = stanceScore("fresh", cls);
    const m = STANCE_MEASURED[cls];
    assert.deepEqual([s.pairs, s.accuracy, s.wrongWay, s.leanCalls, s.leanRight], [m.pairs, m.accuracy, m.wrongWay, m.leanCalls, m.leanRight], `stance ${cls}`);
  }
});

test("sentiment6: commodity and currency relevance is the clean figure from the hand-labelled corpus of stored headlines", () => {
  const corpus = JSON.parse(readFileSync(fileURLToPath(new URL("../../../research/sentiment6/corpus.json", import.meta.url)), "utf8")) as { rows: { asset: string; cls: "commodity" | "fx"; title: string; about: boolean }[] };
  assert.equal(corpus.rows.length, 574);
  for (const cls of ["commodity", "fx"] as const) {
    const rows = corpus.rows.filter((r) => r.cls === cls).map((r) => ({ truth: r.about ? ("about" as const) : ("not" as const), said: relevanceOf(r.title, "", macroEntity(r.asset)!).level === "about" ? ("about" as const) : ("not" as const) }));
    const r = scoreLabels(["about", "not"] as const, rows);
    assert.deepEqual([r.pairs, r.by.about.precision, r.by.about.recall], [RELEVANCE_MEASURED[cls].pairs, RELEVANCE_MEASURED[cls].precision, RELEVANCE_MEASURED[cls].recall], `relevance ${cls}`);
    assert.equal(RELEVANCE_MEASURED[cls].from, "fresh");
  }
});

test("the gate: no class clears the bar today, so no media lean is worded as a lean", () => {
  assert.equal(stanceGate("equity").shown, false);
  assert.match(stanceGate("equity").why, /67% of 30/);
  assert.equal(stanceGate("crypto").shown, false, "72% but on 29 headlines, one under the minimum");
  assert.match(stanceGate("crypto").why, /not measured: 29/);
  for (const cls of ["commodity", "index", "fx", "rates"] as const) assert.equal(stanceGate(cls).shown, false);
  assert.equal(classGate({ pairs: 40, accuracy: 0.75 }).shown, true, "the gate opens by itself when a class measures over the bar");
});

test("regression floors on the halves the rules were tuned on (not a claim of accuracy)", () => {
  for (const split of ["dev", "holdout"] as const) {
    assert.ok(relScore(split, "equity").by.about.precision! >= 0.96, `${split} equity relevance precision`);
    assert.ok(relScore(split, "equity").by.about.recall! >= 0.93, `${split} equity relevance recall`);
    assert.ok(stanceScore(split, "equity").accuracy! >= 0.84, `${split} equity stance`);
    assert.ok(stanceScore(split, "crypto").accuracy! >= 0.88, `${split} crypto stance`);
    assert.ok(stanceScore(split, "commodity").accuracy! >= 0.85, `${split} commodity stance`);
    assert.ok(stanceScore(split, "equity").wrongWay <= 2);
  }
});

test("sentiment6: the fund map points only at rows the rules have, and a fund is matched by its ticker and full name, never its family's word", () => {
  for (const [fund, row] of Object.entries(FUND_UNDERLYING)) assert.ok(macroEntity(row), `${fund} -> ${row} has a row`);
  for (const sector of ["XLE", "XLK", "GDX", "SMH", "HYG"]) assert.equal(fundUnderlying(sector), null, `${sector} keeps the company matcher`);
  const uup = fundEntity("UUP", "Invesco DB US Dollar Index Bullish Fund")!;
  assert.equal(uup.cls, "fx");
  assert.equal(relevanceOf("Invesco names a new chief executive", "", uup).level, "unrelated");
  assert.equal(relevanceOf("Dollar slides as traders price in rate cuts", "", uup).level, "about");
  assert.equal(relevanceOf("UUP draws record inflows", "", uup).level, "about");
  assert.equal(fundEntity("ACME", "Acme Robotics"), null);
});

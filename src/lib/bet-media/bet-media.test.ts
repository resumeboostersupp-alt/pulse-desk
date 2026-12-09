// The event cards' media matcher, quality rules, reading and market sentiment (src/lib/bet-media). No network.
//   node --experimental-strip-types --test src/lib/bet-media/bet-media.test.ts
//
// THE REGRESSION: data/fixtures/betsmedia-eval.json holds 902 hand-labelled (event, headline) pairs across politics,
// economy, crypto, sports, weather and culture. The ship bar is the owner's: of the headlines a card would SHOW, at
// least 9 in 10 must be relevant AND at least acceptable in quality. A change to the matcher or the quality rules that
// drops below it fails here. (Rule from experience: a matcher that fails twice gets a bigger real corpus, never a patch
// for one spelling; batch B of the set is exactly that.)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { evaluate, type EvalFile } from "./evaluate.ts";
import { bare, matchHeadline, namesIn, profileOf, type EventIn } from "./relevance.ts";
import { qualityOf, sourceOf, SOURCE_TIERS } from "./quality.ts";
import { mediaChip, readMedia, sameStory, toneOf, toneWord, type Article } from "./read.ts";
import { halfMoveAt, juxtapose, marketChip, marketSentiment, priceAgo } from "./sentiment.ts";
import { BET_NEWS_NOT_ADDED, BET_NEWS_SOURCES, enabledSources } from "./sources.ts";
import { refusedHost } from "../ingest/refused-hosts.ts";

const FIXTURE: EvalFile = JSON.parse(readFileSync(new URL("../../../data/fixtures/betsmedia-eval.json", import.meta.url), "utf8"));
const NOW = Date.parse("2026-12-09T02:00:00Z");
const ev = (title: string, subject = "Politics", outcomes: string[] = [], closesAt: string | null = null): EventIn => ({ title, subject, closesAt, outcomes: outcomes.map((label, i) => ({ id: `o${i}`, label })) });
const hit = (e: EventIn, headline: string, at: number | null = NOW - 3600_000) => matchHeadline(profileOf(e), headline, at, NOW, e.closesAt);

test("the labelled set: what a card shows is relevant and at least acceptable 9 times in 10", () => {
  assert.ok(FIXTURE.pairs.length >= 300, "at least 300 labelled pairs");
  const subjects = new Set(FIXTURE.pairs.map((p) => FIXTURE.events[p[0]].subject));
  for (const s of ["Politics", "Economy", "Crypto", "Sports", "Weather", "Culture"]) assert.ok(subjects.has(s), `${s} is in the set`);
  const r = evaluate(FIXTURE);
  assert.ok(r.all.shown >= 60, `enough shown pairs to judge (${r.all.shown})`);
  assert.ok((r.all.shownPrecision ?? 0) >= 0.9, `shown precision ${r.all.shownPrecision}`);
  assert.ok((r.all.matchPrecision ?? 0) >= 0.9, `match precision ${r.all.matchPrecision}`);
  // Distinct headlines, so one headline on forty price bets cannot carry the figure.
  assert.ok(r.distinct.right / r.distinct.shown >= 0.9, `distinct shown headlines ${r.distinct.right}/${r.distinct.shown}`);
  // Recall is reported, not gated; it must not collapse.
  assert.ok((r.all.matchRecall ?? 0) >= 0.6, `match recall ${r.all.matchRecall}`);
  for (const s of ["Politics", "Economy", "Crypto"]) assert.ok((r.by[s].shownPrecision ?? 0) >= 0.9, `${s} shown precision ${r.by[s].shownPrecision}`);
});

test("the set holds headline, outlet, time and link only", () => {
  for (const a of FIXTURE.articles) {
    assert.deepEqual(Object.keys(a).sort(), ["at", "from", "outlet", "source", "title", "url"]);
    assert.ok(a.title.length <= 400 && /^https?:\/\//.test(a.url) && Number.isFinite(Date.parse(a.at)));
  }
});

test("names in a title: the subtitle, parties, offices and question words are not names", () => {
  assert.equal(bare("Chicago vs Miami (CHI vs MIA (Dec 13))"), "Chicago vs Miami");
  assert.deepEqual(namesIn("New York Democratic Senate nominee in 2028? (In 2028)"), ["New York"]);
  assert.deepEqual(namesIn("When will Tesla and SpaceX merge? (Corporate announcement)"), ["Tesla", "SpaceX"]);
  assert.deepEqual(namesIn("Jensen Huang out as NVIDIA CEO again by...?"), ["Jensen Huang", "NVIDIA"]);
  assert.deepEqual(profileOf(ev("Quantum breaks Bitcoin by ___?", "Crypto")).entities.map((e) => e.name), ["Bitcoin"]);
});

test("a headline must name the subject AND the question", () => {
  const nominee = ev("2028 Democratic presidential nominee (In 2028)", "Politics", ["Jon Ossoff", "Gavin Newsom", "Abdul El-Sayed"]);
  assert.match(hit(nominee, "El-Sayed shuts down 2028 White House chatter: 'I don't want that'")!.reason, /Abdul El-Sayed and the 2028 presidential nomination/);
  assert.equal(hit(nominee, "Gavin Newsom wants ‘speed limits’ on AI. Can California set them?"), null, "the person without the question");
  assert.equal(hit(nominee, "Rand Paul predicts GOP presidential field could number 15 to 20"), null, "the other party's field");
  const gop = ev("Republican Presidential Nominee 2028", "Politics", ["J.D. Vance", "Marco Rubio"]);
  assert.ok(hit(gop, "Rand Paul predicts GOP presidential field could number 15 to 20"));
  assert.ok(hit(gop, "JD Vance launches 2028 bid"), "J.D. and JD are one name");
  assert.equal(hit(gop, "FOX NATION TO HONOR SECRETARY OF STATE MARCO RUBIO WITH ANNUAL PATRIOT OF THE YEAR AWARD"), null);
  assert.equal(hit(ev("Who will announce Presidential run before 2027?", "Politics", ["Donald Trump"]), "President Trump Signs Landmark Permitting Reform"), null, "the word president is not a run");
});

test("lookalikes are not this event: state against national, one bank or award against another, a longer name", () => {
  const tn = ev("Tennessee Democratic presidential primary winner? (TN)", "Politics", ["Kamala Harris", "Alexandria Ocasio-Cortez"]);
  assert.equal(hit(tn, "Alexandria Ocasio-Cortez announces plans for 2028 Senate bid"), null);
  assert.ok(hit(tn, "Harris leads Tennessee primary poll"));
  const ecb = ev("European Central Bank rate decision in December (Dec 17, 2026 meeting)", "Economy", [], "2026-12-17T12:00:00Z");
  assert.equal(hit(ecb, "India’s central bank hikes rates by a sharper-than-expected 50 basis points as inflation bites"), null);
  assert.ok(hit(ecb, "ECB holds rates as Lagarde warns on growth"));
  const fed = ev("Fed decision in Dec 2026? (On Dec 9, 2026)", "Economy", [], "2026-12-09T19:00:00Z");
  assert.ok(hit(fed, "Fed survey: After a December hike, inflation worries point to another one by spring"));
  assert.equal(hit(fed, "Stock Market Today: Tech Rebounds Ahead Of Fed Meeting; Tesla Extends Losses"), null, "a market wrap");
  assert.equal(hit(fed, "Federal Reserve issues FOMC statement", Date.parse("2026-10-28T18:00:00Z")), null, "an earlier meeting, outside the window");
  assert.equal(hit(ev("Fed decision in Oct 2027? (On Oct 27, 2027)", "Economy", [], "2027-10-27T18:00:00Z"), "Fed survey: After a December hike, inflation worries point to another one by spring"), null, "a meeting ten months off");
  const oscar = ev("Oscar nominees: Best Animated Feature Film (In 2027)", "Culture", ["Coyote vs. Acme", "Hoppers"]);
  assert.equal(hit(oscar, "'Coyote Vs. Acme' Lands Streaming Date On Paramount+ Following Golden Globe Nom"), null, "another award");
  assert.equal(hit(ev("Oscar Winner: Best Director (In 2027)", "Culture", ["Christopher Nolan"]), "Doc Talk Podcast: Oscar-Contending Directors Ava DuVernay Of ‘14th’ And Pete Muller"), null, "the category word alone");
  assert.equal(hit(ev("Palo Alto, CA home values in November (November 2026)", "Economy"), "Can Palo Alto Networks' Platform Strategy Boost Its Revenue Growth?"), null);
  assert.equal(hit(ev("US-Iran Nuclear Deal by…?", "Politics"), "Senate Republicans defeat attempt to block US-Saudi nuclear deal"), null);
  assert.equal(hit(ev("Will the House impeach Trump? (Before 2028)", "Politics"), "First Lady Melania Trump Welcomes Children to the White House"), null);
});

test("asset prices: the price word sits beside the asset", () => {
  const btc = ev("BTC price on Dec 11, 2026 at 5pm EST? (On Dec 11, 2026 at 5pm EST)", "Crypto", ["$45,000 or above"]);
  assert.ok(hit(btc, "Bitcoin slides below $46,000 as ETF outflows grow"));
  assert.ok(hit(btc, "Live updates: Bitcoin holding near $47,000 as quantum upgrade proposal gets debated"));
  assert.equal(hit(btc, "GameStop exits its entire bitcoin position at nearly 20% below purchase price"), null);
  assert.equal(hit(btc, "Inside Bitcoin developers' new plan to protect BTC if its signatures are broken"), null);
  assert.equal(hit(ev("SOL price on Dec 9, 2026 at 5pm EST?", "Crypto"), "Solana-based prediction markets platform Proto raises $5 million to offer up to 10x leverage"), null);
  assert.equal(hit(ev("Gold price on Dec 9, 2026 at 5:00 PM EST?", "Other"), "Tether plans to bring stablecoins and tokenized gold deeper into DeFi with Ethena investment"), null);
});

test("departures, appointments, games and events that are not news questions", () => {
  const out = ev("When will Steven Cheung depart as White House Communications Director?", "Politics", ["Before Jan 8, 2027"]);
  assert.ok(hit(out, "White House communications director Steven Cheung to step down"));
  assert.equal(hit(ev("Pete Hegseth out as Secretary of Defense? (Before Jan 1, 2029)"), "Senators slam Pete Hegseth over memo suspending Ukraine aid in shutdown"), null);
  assert.equal(hit(ev("Who will leave Nvidia's board before 2027? (Before Jan 1, 2027)", "Economy", ["Jensen Huang"]), "Trump Weighs a Government Stake in Nvidia After Helping Jensen Huang Reclaim His CEO Job"), null, "a different role");
  const coach = ev("Michigan Football Next Head Coach (Michigan (2026))", "Sports", ["Jake Dickert", "Kalen DeBoer"]);
  assert.ok(hit(coach, "Michigan’s coaching search speeds up as Wake Forest HC Jake Dickert holds initial conversation"));
  assert.equal(hit(coach, "Paul Finebaum sees ‘negotiated deal’ behind Kalen DeBoer’s Ryan Grubb firing at Alabama"), null);
  const game = ev("Purdue vs Wisconsin: Spread (PUR vs WIS (Dec 8))", "Sports", ["Wisconsin wins by over 2.5 points"], "2026-12-11T00:00:00Z");
  assert.equal(profileOf(game).kind, "game");
  assert.ok(hit(game, "Purdue beats Wisconsin 71-68 in Big Ten opener"));
  assert.equal(hit(game, "Purdue signs four-star guard"), null, "one side only");
  for (const t of ["What will Disney say during their next earnings call? (On Feb 10, 2027)", "Elon Musk # tweets December 4 - December 11, 2026?", "#1 Searched Person on Google 2026?", "Largest Company end of December 2026?"]) assert.ok(profileOf(ev(t, "Culture")).none, t);
});

test("quality: tiers from a checked-in list, excluded sources and headlines, the fact a headline reports", () => {
  assert.ok(SOURCE_TIERS.every((r) => r.why.length > 10), "every tier carries its reason");
  assert.deepEqual([sourceOf("The White House", "whitehouse", "https://www.whitehouse.gov/x").tier, sourceOf("The White House", "whitehouse", "https://www.whitehouse.gov/x").official], [1, true]);
  assert.equal(sourceOf("CNBC on MSN", "board:Bing News search", "https://www.msn.com/x").tier, 1, "a re-host is the outlet that reported it");
  assert.equal(sourceOf("FOX59 on MSN", "board:Bing News search", "https://www.msn.com/x").tier, 3);
  assert.equal(sourceOf("The Motley Fool", "yahoo-company", "https://www.fool.com/x").tier, 0);
  assert.equal(sourceOf("PR Newswire", "prnewswire", "https://www.prnewswire.com/x").tier, 0);
  assert.equal(sourceOf("covers.com", "", "https://www.covers.com/nfl/picks").tier, 0);
  const q = (h: string, outlet = "CNBC") => qualityOf(h, outlet, "", "https://example.com/a");
  assert.equal(q("White House communications director Steven Cheung to step down").clause, "reports an announcement");
  assert.equal(q("US Fed meeting: Bets are high for a 25-bps rate hike! What does it mean for the US stock market?", "Livemint").show, false, "restates the market's bets");
  assert.equal(q("Chiefs vs Bills odds, picks and predictions", "Yahoo Sports").show, false);
  assert.equal(q("Purdue Men’s Basketball: How to Watch Purdue at Wisconsin & Fan Discussion", "Yahoo Sports").show, false);
  assert.equal(q("Can Jeremiah Smith end Ohio State's Heisman drought?", "Yahoo Sports").show, false, "a bare question");
  assert.equal(q("Bitcoin to Crash to $10,000? Coinbase Executive Warns of 'No Bottom'", "Benzinga").show, false);
  assert.equal(q("Dogecoin Hits Lows Not Seen Since 2022: What Is Going On With DOGE?", "Benzinga").show, true, "a question after a reported fact");
  assert.equal(q("Live updates: Bitcoin holding near $47,000 as quantum upgrade proposal gets debated", "CoinDesk").show, true, "a live page that states a figure");
  assert.equal(q("Bruins vs. Panthers Score, Live Updates, Highlights From NHL Game", "Yahoo Sports").show, false);
  assert.equal(q("Opinion: The Fed should hold", "CNBC").label, "opinion");
  assert.equal(q("A regional paper reports a ruling", "Smalltown Gazette").label, "less established source");
});

const art = (title: string, outlet: string, hoursAgo: number, i = 0): Article => ({ id: `${outlet}-${i}-${hoursAgo}`, title, outlet, source: outlet.toLowerCase(), url: `https://example.com/${encodeURIComponent(outlet)}/${i}-${hoursAgo}`, at: new Date(NOW - hoursAgo * 3600_000).toISOString() });

test("the reading: counts, copies folded, tiers, at most five shown, the empty states", () => {
  const e = ev("Who will run for New York Senate in 2028? (Before Apr 6, 2028)", "Politics", ["Alexandria Ocasio-Cortez", "Letitia James"]);
  const arts = [
    art("Alexandria Ocasio-Cortez says she will run for U.S. Senate in New York", "NPR", 30),
    art("Alexandria Ocasio-Cortez says she will run for US Senate in New York", "The Hill", 29),
    art("AOC starts to clear the New York Senate field", "Politico", 5),
    art("AOC wins endorsement in New York Senate race", "CNBC", 4),
    art("Letitia James rules out New York Senate run", "BBC", 3),
    art("New York Senate race: AOC leads first poll", "Reuters", 2),
    art("AOC raises $5M for New York Senate bid", "Politico", 1, 1),
    art("A blog says AOC will win the New York Senate primary", "Some Blog", 1, 2),
    art("AOC's New York Senate campaign: odds shift on Polymarket", "CNBC", 1, 3),
  ];
  const r = readMedia(e, arts, NOW, e.outcomes.slice(0, 2));
  assert.equal(r.state, "coverage");
  assert.equal(r.n14, 6, "copies once, the blog dropped because better exists, the odds headline dropped");
  assert.equal(r.n1, 5);
  assert.equal(r.shown.length, 5);
  assert.ok(r.shown.every((s) => s.tier === 1));
  assert.deepEqual([...r.shown, ...r.more].find((s) => s.outlet === "NPR")?.also, ["The Hill"], "the copy is folded under the original");
  assert.equal(r.more.length, 1, "the sixth story is in the fold");
  assert.ok(r.shown.filter((s) => s.outlet === "Politico").length <= 2);
  assert.equal(r.spike, true, "5 in a day against a usual of under 0.1");
  assert.match(r.summary, /^Coverage spiked: 6 stories in 7 days \(5 in the last day, 6 in 14\) from 6 outlets/);
  assert.equal(r.tone.find((t) => t.label === "Alexandria Ocasio-Cortez")?.word, "slightly positive");
  assert.equal(mediaChip(r), "media ↑");
  const only3 = readMedia(e, [arts[7]], NOW);
  assert.equal(only3.shown[0].label, "less established source", "tier 3 only when nothing better exists");
  const none = readMedia(e, [art("Mets sign a pitcher", "NPR", 2)], NOW);
  assert.deepEqual([none.state, none.summary], ["none", "No reliable coverage of this event found in the last 14 days."]);
  const older = readMedia(e, [art("AOC announces run for the Senate in New York", "Politico", 24 * 30)], NOW);
  assert.deepEqual([older.state, older.shown[0].label], ["older", "older background"]);
  assert.equal(readMedia(ev("Elon Musk # tweets in December 2026?", "Culture"), arts, NOW).state, "not-news");
  assert.equal(mediaChip(none), "no media");
});

test("tone is the wording, with negation, and copies are one story", () => {
  assert.equal(toneOf("Vance wins Iowa straw poll"), 2);
  assert.equal(toneOf("Vance fails to win Iowa straw poll") < 0, true);
  assert.equal(toneOf("Judge has not blocked the merger") > 0, true);
  assert.equal(toneOf("Senate confirms nominee"), 0);
  assert.deepEqual([toneWord(0.8), toneWord(0.3), toneWord(0), toneWord(-0.3), toneWord(-1)], ["positive", "slightly positive", "neutral", "slightly negative", "negative"]);
  assert.ok(sameStory("Fed expected to raise interest rates amid persistent inflation, cooling labor market - Reuters", "Fed expected to raise interest rates amid persistent inflation, cooling labor market"));
  assert.equal(sameStory("Fed raises rates", "Fed cuts rates"), false);
});

test("market sentiment: moves, volume against the last record, the book, the other exchange, who moved first", () => {
  const path: Array<[number, number]> = [];
  for (let h = 24; h >= 0; h--) path.push([NOW - h * 3600_000, h > 10 ? 0.3 : h > 8 ? 0.33 : 0.36]);
  const s = marketSentiment(
    { venue: "kalshi", outcomes: [{ id: "A", label: "Vance", price: 0.36, bid: 0.35, ask: 0.37, bidSize: 900, askSize: 300, changeDay: null, changeHour: null, other: { venue: "polymarket", price: 0.4 } }], dollarsDay: 41_000, openInterest: 120_000, paths: { "kalshi|A": path }, weekAgo: { A: 0.32 }, before: { day: "2026-12-08", dollarsDay: 20_500, openInterest: 100_000 }, now: NOW },
    { lastDay: [NOW - 5 * 3600_000, NOW - 4 * 3600_000, NOW - 3 * 3600_000] },
  );
  assert.equal(Math.round(s.rows[0].day! * 100), 6);
  assert.equal(Math.round(s.rows[0].week! * 100), 4);
  assert.equal(s.rows[0].hour, 0);
  assert.deepEqual([s.day, s.week, s.book?.lean, s.cross?.agree, s.timing], ["up", "up", "more waiting to buy", false, "price moved first"]);
  assert.equal(s.line, "Market: Vance 36¢, up 6 on the day, up 4 in a week; $41k traded in the last day (up 100% on 2026-12-08); Polymarket 4¢ higher; more waiting to buy at the top of the book.");
  assert.equal(marketChip(s), "market ↑");
  assert.equal(priceAgo(path, NOW, 1), 0.36);
  assert.equal(halfMoveAt(path, NOW), NOW - 10 * 3600_000);
  const flat = marketSentiment({ venue: "kalshi", outcomes: [{ id: "B", label: "Yes", price: 0.5, bid: null, ask: null, changeDay: 0.004, changeHour: null }], dollarsDay: 120, openInterest: null, paths: {}, weekAgo: {}, before: null, now: NOW });
  assert.equal(flat.line, "Market: Yes 50¢, flat on the day; $120 traded in the last day.");
  assert.match(juxtapose(null, flat), /^Both quiet: no matched coverage and a flat price\. Set side by side for reading; not a pick\.$/);
  assert.match(juxtapose(null, s), /^The price moved without coverage the site could match to it\./);
  assert.match(juxtapose({ state: "coverage", trend: "rising", spike: false, tone: [], n7: 9 }, flat), /^Coverage is rising while the price is flat\./);
  assert.match(juxtapose({ state: "coverage", trend: "steady", spike: false, tone: [{ outcomeId: "A", label: "Vance", n: 4, score: -0.8, word: "negative" }], n7: 4 }, s), /wording of the coverage toward Vance is negative while the price is up\. Over the last day the price moved first\./);
});

test("sources: no refused host, public feeds only, and only what the terms allow is on", () => {
  for (const s of BET_NEWS_SOURCES) {
    assert.equal(refusedHost(s.host, "any"), null, `${s.host} is not a refused host`);
    assert.equal(new URL(s.url).hostname, s.host);
    assert.ok(s.terms.length > 20);
  }
  assert.deepEqual(enabledSources(undefined).map((s) => s.id), ["whitehouse"]);
  assert.deepEqual(enabledSources("npr-politics, POLITICO").map((s) => s.id), ["whitehouse", "npr-politics", "politico"], "the owner switches a source on by naming it");
  assert.ok(BET_NEWS_NOT_ADDED.some((x) => x.host === "apnews.com" && x.status === "refused"));
  assert.ok(!BET_NEWS_SOURCES.some((s) => /google|gdelt|reddit|wikipedia|espn|bsky/.test(s.host)));
});

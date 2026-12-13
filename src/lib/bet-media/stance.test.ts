// The stance rules, the labelled set behind them, the balance on a card and the outside view (betsmedia3, 2026-12-12).
// No network, no database.
//   node --experimental-strip-types --test src/lib/bet-media/stance.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { STANCE_BAR, STANCE_MEASURED, STANCE_RULE, balanceOf, clausesOf, exactOutcome, levelWanted, ratesWanted, stanceOf, stanceReliable, type StanceStory } from "./stance.ts";
import { scoreStance, type StanceFile } from "./stance-evaluate.ts";
import { readMedia, stanceFromListed, type Article } from "./read.ts";
import { OUTSIDE_VIEW_RULE, VIEW_WORDS, costOf, focusOf, outsideView, viewChip, weightOf } from "../bet-outside/outside-view.ts";
import type { OutsideRow } from "../bet-outside/outside-read.ts";
import { feePerShare } from "../bet-value.ts";

const file = JSON.parse(readFileSync(fileURLToPath(new URL("../../../data/fixtures/betsmedia-stance.json", import.meta.url)), "utf8")) as StanceFile;
const NOW = Date.parse("2026-12-12T22:00:00Z");
const ev = (title: string, labels: string[], subject = "Politics") => ({ title, subject, closesAt: "2027-06-01T00:00:00Z", outcomes: labels.map((label, i) => ({ id: `o${i}`, label })) });
const st = (title: string, labels: string[], headline: string, subject?: string, i = 0) => {
  const e = ev(title, labels, subject);
  return stanceOf(e, e.outcomes[i], headline);
};

test("the labelled set: at least 300 real pairs, labelled three ways, split by headline", () => {
  assert.ok(file.pairs.length >= 300, `${file.pairs.length} pairs`);
  const dev = new Set(file.pairs.filter((p) => p.split === "dev").map((p) => p.url));
  for (const p of file.pairs) {
    assert.ok(["yes", "no", "neutral"].includes(p.stance));
    assert.ok(/^https?:\/\//.test(p.url) && p.headline.length > 8 && p.outlet.length > 0);
    assert.ok(file.events[p.e].outcomes.some((o) => o.id === p.target), "the target is one of the event's outcomes");
    if (p.split === "holdout") assert.ok(!dev.has(p.url), "a headline is never on both sides of the split");
    if (p.relevant === 0) assert.equal(p.stance, "neutral", "a headline about something else is neutral");
  }
  assert.ok(new Set(file.pairs.map((p) => p.url)).size >= 150, "at least 150 different headlines");
  // Copyright: headline, outlet, time and link only.
  assert.deepEqual(Object.keys(file.pairs[0]).sort(), ["at", "e", "from", "headline", "outlet", "relevant", "split", "stance", "target", "url"]);
});

test("the measured figures in the code are the ones the labelled set gives, and the gate follows them", () => {
  const hold = scoreStance(file, "holdout").score;
  const dev = scoreStance(file, "dev").score;
  assert.deepEqual(hold, STANCE_MEASURED.holdout, "holdout figures drifted: a rule changed after the holdout was scored (that needs a new version and a new labelled batch)");
  assert.deepEqual(dev, STANCE_MEASURED.dev);
  assert.ok(hold.pairs >= 150);
  assert.ok(hold.accuracy > hold.baseline + 0.1, "well above always answering neutral");
  assert.equal(stanceReliable(), hold.accuracy >= STANCE_BAR && (hold.yes.precision ?? 0) >= STANCE_BAR && (hold.no.precision ?? 0) >= STANCE_BAR);
  // Under the bar, every card says so.
  const weak = { holdout: { ...hold, accuracy: 0.65 } };
  assert.equal(stanceReliable(weak), false);
  const b = balanceOf([{ ms: NOW - 3600_000, outlet: "A", stance: "yes" }, { ms: NOW - 7200_000, outlet: "B", stance: "yes" }, { ms: NOW - 9000_000, outlet: "C", stance: "yes" }], NOW, false);
  assert.equal(b.word, "unclear");
  assert.match(b.line, /media read is weak/);
});

test("stance is about the question, not the tone: one headline, opposite answers", () => {
  const h = "Fed raises benchmark interest rates by 25 basis points, as expected";
  assert.equal(st("Fed rate cut before 2027? (Before 2027)", ["Cuts"], h, "Economy").stance, "no");
  assert.equal(st("How many Fed rate cuts in 2026?", ["0 (0 bps)", "1 (25 bps)"], h, "Economy").stance, "yes");
  assert.equal(st("How many Fed rate cuts in 2026?", ["0 (0 bps)", "1 (25 bps)"], h, "Economy", 1).stance, "neutral", "an exact count");
  assert.equal(st("Fed decision in Dec 2026? (On Dec 9, 2026)", ["Hike 25bps", "Fed maintains rate"], h, "Economy").stance, "yes");
  assert.equal(st("Fed decision in Dec 2026? (On Dec 9, 2026)", ["Hike 25bps", "Fed maintains rate"], h, "Economy", 1).stance, "no");
  const r = st("Fed rate cut before 2027? (Before 2027)", ["Cuts"], h, "Economy");
  assert.equal(r.cue, "raises");
  assert.equal(r.frame, "rates");
  assert.equal(st("Fed rate cut before 2027?", ["Cuts"], "Tesla/SpaceX Break Up, Fed to Raise Rates Wednesday?", "Economy").stance, "neutral", "a question decides nothing");
  assert.equal(st("Fed rate cut before 2027?", ["Cuts"], "AI Productivity Gains Won’t Prevent More Rate Hikes, Fed Chair Says", "Economy").stance, "no", "won't prevent = allows");
  assert.equal(st("Fed rate cut before 2027?", ["Cuts"], "Bitcoin, ether walk back gains as Fed raises rates despite Trump demands for cuts", "Economy").stance, "no", "a demand for cuts is not a cut");
});

test("levels: the direction the outcome needs against the direction the headline reports", () => {
  const drop = "Bitcoin drops nearly 5% to $46,700 as AI fears hammer Asian tech stocks";
  assert.equal(st("Will Bitcoin exceed $100,000 before 2028?", ["Above $100,000"], drop, "Crypto").stance, "no");
  assert.equal(st("What price will Bitcoin hit in December?", ["↓ 45,000", "↑ 60,000"], drop, "Crypto").stance, "yes");
  assert.equal(st("What price will Bitcoin hit in December?", ["↓ 45,000", "↑ 60,000"], drop, "Crypto", 1).stance, "no");
  assert.equal(st("Bitcoin price on December 13?", ["46,000-48,000"], drop, "Crypto").stance, "neutral", "a range");
  assert.equal(st("Will BTC hit $40,000 before $50,000?", ["40,000 first"], "Bitcoin falls back to $49,000 ahead of U.S. CPI inflation report", "Crypto").stance, "yes");
  assert.equal(st("How low will BTC get in December?", ["Below $40,000.00"], "Will Bitcoin Retest $40,000? 2018 Bear Market Echoes Say 'Maybe'", "Crypto").stance, "neutral");
  assert.equal(st("How low will BTC get in December?", ["Below $40,000.00"], "Bitcoin’s price crash may be nearing bottom as it drops through key Fibonacci level", "Crypto").stance, "neutral", "words both ways");
  assert.equal(st("Bitcoin above ___ on December 13?", ["46,000"], "Peak fear: Bitcoin VIX surged way past its peak", "Crypto").stance, "neutral", "the move is the VIX's, not the coin's");
  assert.equal(st("Bitcoin Up or Down on December 13?", ["Up"], "Bitcoin jumps 2% after steepest weekly slide since Three Arrows' collapse", "Crypto").stance, "yes", "the main clause, not what follows 'after'");
  assert.equal(levelWanted("How low will Bitcoin get in 2026?", "Below $40,000.00"), -1);
  assert.equal(levelWanted("BTC price on Dec 12, 2026 at 5pm EST?", "$47,500 or above"), 1);
  assert.equal(ratesWanted("How many Fed rate cuts in 2026?", "0 (0 bps)"), 1);
  assert.equal(exactOutcome("Giants vs. Seahawks: O/U 40.5", "Over"), true);
});

test("a company's figure: the business, never the share price", () => {
  assert.equal(st("Adobe revenue in Q1 2027", ["Above $7.39 billion"], "Adobe Stock Slumps Despite AI Revenue Surge: Michael Burry Sees an Opportunity", "Economy").stance, "yes");
  assert.equal(st("Broadcom revenue in Q4 2026", ["Above $34.68 billion"], "Broadcom Stocks Fall 2.19% Two Days Before a $21.7 Billion AI Revenue Test", "Economy").stance, "neutral");
  assert.equal(st("Toll Brothers delivered homes in fiscal 2027", ["Above 9000"], "Toll Brothers Posts Mixed Q4 Results as Buyer Demand Slows", "Economy").stance, "no");
});

test("sides: the headline must name the outcome, and a word about a rival counts only where one must win", () => {
  const field = ["Abdul El-Sayed", "Jon Ossoff"];
  const h = "El-Sayed shuts down 2028 White House chatter: 'I don't want that'";
  assert.equal(st("2028 Democratic presidential nominee (In 2028)", field, h).stance, "no");
  assert.equal(st("Who will run for the Democratic presidential nomination in 2028?", field, h, "Politics", 1).stance, "neutral", "another's exit says nothing about who else runs");
  assert.equal(st("Louisville vs Kentucky (LOU vs UK (Dec 12))", ["Louisville", "Kentucky"], "No. 11 Kentucky WBB beats No. 5 Louisville in Rupp Arena thriller", "Sports").stance, "no");
  assert.equal(st("Louisville vs Kentucky (LOU vs UK (Dec 12))", ["Louisville", "Kentucky"], "No. 11 Kentucky WBB beats No. 5 Louisville in Rupp Arena thriller", "Sports", 1).stance, "yes");
  assert.equal(st("Buffalo vs Green Bay (BUF vs GB (Dec 13))", ["Buffalo", "Green Bay"], "Bills to be without star pass rusher for game vs. Packers", "Sports").stance, "no");
  assert.equal(st("Buffalo vs Green Bay (BUF vs GB (Dec 13))", ["Buffalo", "Green Bay"], "Packers – Bills Injury Report: Greg Rousseau misses another practice", "Sports").stance, "neutral", "which team he plays for is not in the headline");
  assert.equal(st("Buffalo vs Green Bay (BUF vs GB (Dec 13))", ["Buffalo", "Green Bay"], "Where to watch Bills vs. Packers: time, channel", "Sports").stance, "neutral");
  assert.equal(st("MVP Winner? (2026-27 season)", ["Brock Purdy", "Joe Burrow"], "49ers' Brock Purdy mastered the art of blind throws. It's made him an MVP favorite", "Sports").stance, "yes");
  assert.equal(st("MVP Winner? (2026-27 season)", ["Brock Purdy", "Joe Burrow", "Josh Allen"], "NFL Gross Quarterback Rankings: Joe Burrow and Trevor Lawrence shrink from MVP race", "Sports").stance, "neutral", "does not name Purdy, and a rival slipping in a field of several is not a win");
  assert.equal(st("MVP Winner? (2026-27 season)", ["Brock Purdy", "Joe Burrow", "Josh Allen"], "NFL Gross Quarterback Rankings: Joe Burrow and Trevor Lawrence shrink from MVP race", "Sports", 1).stance, "no");
  assert.equal(st("Who will announce Presidential run before 2028?", ["Alexandria Ocasio-Cortez", "Jon Ossoff"], "Alexandria Ocasio-Cortez announces plans for 2028 Senate bid").stance, "no", "a run for a different office");
  assert.equal(st("New York Democratic Senate nominee in 2028? (In 2028)", ["Alexandria Ocasio-Cortez", "Chuck Schumer"], "Alexandria Ocasio-Cortez says she will run for U.S. Senate").stance, "yes");
});

test("events: happening against off, and every yes or no shows its cue", () => {
  const merger = (h: string) => st("Tesla and SpaceX merger officially announced by...?", ["December 31, 2026", "June 30, 2027"], h, "Economy");
  assert.equal(merger("Elon Musk's Tesla and SpaceX call off talks over mega-merger").stance, "no");
  assert.equal(merger("Elon Musk's Tesla and SpaceX call off talks over mega-merger").cue, "call off");
  assert.equal(merger("Why Shares in SpaceX Popped Higher Today (Hint: It's Tesla Related)").stance, "neutral");
  assert.equal(st("Government shutdown by...?", ["December 12"], "Speaker Johnson: The House Will Act Responsibly to Prevent Another Government Shutdown").stance, "no");
  assert.equal(st("Government shutdown by...?", ["December 12"], "Congress scrambles to avoid government shutdown looming days away").stance, "neutral", "words both ways");
  assert.equal(st("When will Steven Cheung depart as White House Communications Director?", ["Before Jan 8, 2027"], "White House communications director Steven Cheung to step down").stance, "yes");
  assert.equal(st("Ethereum's cryptography broken by...?", ["December 31, 2028"], "Ethereum Foundation says widely used cryptography is weak, urges Tornado Cash users to withdraw funds", "Crypto").stance, "yes");
  assert.equal(st("Bitcoin's cryptography broken by...?", ["December 31, 2028"], "Inside Bitcoin developers' new plan to protect BTC if its signatures are broken", "Crypto").stance, "neutral", "an 'if'");
  for (const p of file.pairs.slice(0, 120)) {
    const e = file.events[p.e];
    const r = stanceOf(e, e.outcomes.find((o) => o.id === p.target)!, p.headline);
    if (r.stance !== "neutral") assert.ok(r.cue && norm(p.headline).includes(r.cue.split(" / ")[0].split(" against")[0].replace(/^(senate|president|governor|mayor) /, "")), `a cue from the headline: ${r.cue} | ${p.headline}`);
    assert.ok(r.why.length > 5);
  }
  assert.equal(clausesOf("Titans vs. Lions: 5 players to start/sit").length, 2, "'vs.' does not end a sentence");
});

import { norm } from "./relevance.ts";

test("the balance: 7 days against the 7 before, one outlet capped, thin said as thin", () => {
  const h = 3600_000;
  const s = (hoursAgo: number, outlet: string, stance: StanceStory["stance"]): StanceStory => ({ ms: NOW - hoursAgo * h, outlet, stance });
  const none = balanceOf([], NOW, true);
  assert.equal(none.word, "none");
  const thin = balanceOf([s(2, "A", "yes"), s(5, "B", "yes")], NOW, true);
  assert.equal(thin.word, "thin");
  assert.match(thin.line, /Thin: only 2 matched stories/);
  const yes = balanceOf([s(2, "A", "yes"), s(5, "B", "yes"), s(30, "C", "yes"), s(40, "D", "neutral"), s(200, "A", "no"), s(210, "B", "no"), s(220, "C", "neutral")], NOW, true);
  assert.equal(yes.word, "leans yes");
  assert.deepEqual(yes.now, { yes: 3, no: 0, neutral: 1, n: 4 });
  assert.deepEqual(yes.prior, { yes: 0, no: 2, neutral: 1, n: 3 });
  assert.equal(yes.trend, "more toward yes");
  // Five stories from one outlet count as two.
  const one = balanceOf([s(1, "CoinDesk", "no"), s(2, "CoinDesk", "no"), s(3, "CoinDesk", "no"), s(4, "CoinDesk", "no"), s(5, "CoinDesk", "no"), s(6, "The Block", "yes")], NOW, true);
  assert.equal(one.capped, 3);
  assert.deepEqual(one.now, { yes: 1, no: 2, neutral: 0, n: 3 });
  assert.equal(one.word, "reporting only", "one outlet cannot make a lean by itself");
  assert.equal(STANCE_RULE.perOutlet, 2);
  const mixed = balanceOf([s(1, "A", "no"), s(2, "B", "no"), s(3, "C", "yes"), s(4, "D", "yes")], NOW, true);
  assert.equal(mixed.word, "mixed");
});

test("a reading carries the stance of each story and the balance toward each leading outcome", () => {
  const e = { title: "Fed rate cut before 2027? (Before 2027)", subject: "Economy", closesAt: "2026-12-31T05:00:00Z", outcomes: [{ id: "CUT", label: "Cuts" }] };
  const art = (title: string, outlet: string, hoursAgo: number): Article => ({ id: title, title, outlet, source: "coindesk", url: `https://www.coindesk.com/${encodeURIComponent(title)}`, at: new Date(NOW - hoursAgo * 3600_000).toISOString() });
  const read = readMedia(e, [art("Fed raises benchmark interest rates by 25 basis points, as expected", "CoinDesk", 5), art("Fed Raises Rates by a Quarter Point Despite Trump Pressure, Lifting Benchmark to 4%-4.25%", "Benzinga", 8), art("The Fed Will Decide on Interest Rates Tomorrow: Here’s What to Expect", "Decrypt", 30)], NOW, e.outcomes);
  assert.equal(read.state, "coverage", "the three Fed headlines are about this question");
  {
    assert.ok(read.stance && read.stance.length === 1);
    const b = read.stance![0].balance;
    assert.equal(b.now.n, read.n7);
    assert.ok(b.now.no >= 1);
    for (const a of [...read.shown, ...read.more]) assert.ok(a.stance && a.stance.length === 1 && ["yes", "no", "neutral"].includes(a.stance[0].s));
    const again = stanceFromListed(e, e.outcomes[0], read, NOW);
    assert.deepEqual(again.now, b.now, "the listed stories give the same balance when all of them are listed");
  }
});

// ------------------------------------------------------------------ the outside view

const row = (source: string, kind: OutsideRow["kind"], chance: number, more: Partial<OutsideRow> = {}): OutsideRow => ({ source, sourceName: source[0].toUpperCase() + source.slice(1), kind, relation: "same", why: "Same question", question: "q", url: `https://${source}.example/q`, asOf: new Date(NOW - 3600_000).toISOString(), pairs: [{ outcomeId: "A", label: "A", theirs: "A", chance }], chance: null, note: kind === "exchange" ? "the other exchange, real money" : source === "manifold" ? "play money" : "real money with small position limits", traders: null, ...more });
const focus = { id: "A", label: "A", price: 0.3, bid: 0.29, ask: 0.31 };

test("the weighting is the written one: kind x recency x liquidity", () => {
  assert.equal(weightOf(row("polymarket", "exchange", 0.3), NOW).weight, 1);
  assert.equal(weightOf(row("predictit", "crowd", 0.3), NOW).weight, 0.7);
  assert.equal(weightOf(row("manifold", "crowd", 0.3, { traders: 25 }), NOW).weight, 0.2, "0.4 x 1 x sqrt(25/100)");
  assert.equal(weightOf(row("manifold", "crowd", 0.3, { traders: 400 }), NOW).weight, 0.4, "liquidity never above 1");
  assert.equal(weightOf(row("fed", "reference", 0.3, { note: "an untested reference (test x)" }), NOW).weight, 0.6);
  assert.equal(weightOf(row("fed", "reference", 0.3, { note: "a reference whose registered test passed" }), NOW).weight, 1);
  assert.equal(weightOf(row("polymarket", "exchange", 0.3, { asOf: new Date(NOW - 20 * 3600_000).toISOString() }), NOW).weight, 0.75);
  const old = weightOf(row("polymarket", "exchange", 0.3, { asOf: new Date(NOW - 100 * 3600_000).toISOString() }), NOW);
  assert.equal(old.weight, 0.15);
  assert.equal(old.stale, true);
  assert.equal(weightOf(row("polymarket", "exchange", 0.3, { asOf: null }), NOW).weight, 0.5);
  assert.deepEqual(OUTSIDE_VIEW_RULE.kind, { exchange: 1, referencePassed: 1, reference: 0.6, crowdReal: 0.7, crowdPlay: 0.4 });
});

test("the five fixed wordings, each from its own rule", () => {
  const view = (rows: OutsideRow[], f = focus) => outsideView("kalshi", f, { rows, state: rows.length ? "same" : "none" }, null, NOW);
  // Nothing: not enough.
  const none = view([]);
  assert.equal(none.verdict, "thin");
  assert.equal(none.words, "not enough outside evidence");
  assert.equal(none.chance, null);
  // A proxy is never in the number.
  const proxy = view([row("manifold", "crowd", 0.6, { relation: "proxy", chance: 0.6, pairs: [] })]);
  assert.equal(proxy.verdict, "thin");
  assert.equal(proxy.proxies.length, 1);
  assert.match(proxy.line, /proxy/);
  // One thin, stale play-money market: not enough.
  const weak = view([row("manifold", "crowd", 0.5, { traders: 20, asOf: new Date(NOW - 80 * 3600_000).toISOString() })]);
  assert.equal(weak.verdict, "thin");
  assert.equal(weak.n, 1);
  assert.ok(weak.stale.length === 1 && /days old/.test(weak.stale[0]));
  // Within the cost: agree. Cost = (ask - price) + fee at the ask.
  const cost = costOf("kalshi", focus, 1).cost!;
  assert.ok(Math.abs(cost - (0.01 + feePerShare("kalshi", 0.31, null))) < 1e-9);
  const agree = view([row("polymarket", "exchange", 0.31)]);
  assert.equal(agree.verdict, "agree");
  assert.equal(agree.words, VIEW_WORDS.agree);
  assert.equal(agree.beyond, false);
  // Beyond the cost, one source: a lean that says it rests on one source.
  const higher = view([row("polymarket", "exchange", 0.4)]);
  assert.equal(higher.verdict, "higher");
  assert.equal(higher.gap, 0.1);
  assert.match(higher.line, /rests on one source/);
  assert.match(higher.change, /agree/);
  // Two sources: weighted mean, spread, and a lean only when the gap beats the spread too.
  const two = view([row("polymarket", "exchange", 0.4), row("predictit", "crowd", 0.36)]);
  assert.equal(two.n, 2);
  assert.ok(Math.abs(two.chance! - (0.4 * 1 + 0.36 * 0.7) / 1.7) < 1e-4);
  assert.equal(two.spread, 0.04);
  assert.equal(two.verdict, "higher");
  const within = view([row("polymarket", "exchange", 0.38), row("predictit", "crowd", 0.24)]);
  assert.equal(within.verdict, "disagree", "14 points apart with the market between them");
  assert.equal(within.words, VIEW_WORDS.disagree);
  const sameSide = view([row("polymarket", "exchange", 0.45), row("predictit", "crowd", 0.33)]);
  assert.equal(sameSide.verdict, "agree", "both above the market but the gap is inside their own spread");
  const lower = view([row("polymarket", "exchange", 0.2), row("predictit", "crowd", 0.22)]);
  assert.equal(lower.verdict, "lower");
  assert.equal(lower.words, VIEW_WORDS.lower);
  // Two markets on one venue are one source.
  assert.equal(view([row("manifold", "crowd", 0.4, { traders: 200 }), row("manifold", "crowd", 0.2, { traders: 30, url: "https://manifold.example/2" })]).n, 1);
  // No wording ever names a bet.
  for (const v of [none, proxy, weak, agree, higher, two, within, sameSide, lower]) {
    assert.ok(!/\bbet (yes|no)\b|\bbuy\b|\bsell\b/i.test(`${v.line} ${v.change} ${v.words}`));
    assert.equal(v.tested, false);
    assert.ok(v.change.length > 10);
  }
  assert.equal(viewChip(none), "no outside view");
  assert.equal(viewChip(higher), "outside 40% · +10 vs market");
  assert.equal(viewChip(agree), "outside agrees · 31%");
});

test("the focus is the first outcome an outside source prices; the media balance stands beside, never inside", () => {
  const outs = [{ id: "X", label: "X" }, { id: "A", label: "A" }];
  assert.equal(focusOf(outs, { rows: [row("polymarket", "exchange", 0.4)] })!.id, "A");
  assert.equal(focusOf(outs, { rows: [] })!.id, "X");
  assert.equal(focusOf([], null), null);
  const lean = balanceOf([{ ms: NOW - 1, outlet: "A", stance: "yes" }, { ms: NOW - 2, outlet: "B", stance: "yes" }, { ms: NOW - 3, outlet: "C", stance: "yes" }], NOW, true);
  const withMedia = outsideView("kalshi", focus, { rows: [row("polymarket", "exchange", 0.4)], state: "same" }, lean, NOW);
  const without = outsideView("kalshi", focus, { rows: [row("polymarket", "exchange", 0.4)], state: "same" }, null, NOW);
  assert.equal(withMedia.chance, without.chance, "stance is not a chance and never moves the number");
  assert.match(withMedia.mediaBeside ?? "", /same way/);
  // No bid or ask stored: the fee alone, and the card says the real cost is higher.
  const bare = outsideView("polymarket", { id: "A", label: "A", price: 0.3, bid: null, ask: null }, { rows: [row("kalshi", "exchange", 0.4)], state: "same" }, null, NOW);
  assert.match(bare.costNote, /no ask is stored/);
});

// ------------------------------------------------------------------ who is speaking: experts beside public and media

import { voicesOf, type VoiceStory } from "../bet-outside/voices.ts";
import { sentimentPort } from "./sentiment-port.ts";

test("experts and the public are two sides: each with its own number, items and reading against the market", () => {
  const rows = [row("polymarket", "exchange", 0.4), row("predictit", "crowd", 0.36), row("manifold", "crowd", 0.22, { traders: 300 })];
  const view = outsideView("kalshi", focus, { rows, state: "same" }, null, NOW);
  const story = (title: string, outlet: string, stance: VoiceStory["stance"], more: Partial<VoiceStory> = {}): VoiceStory => ({ title, outlet, url: `https://x.example/${encodeURIComponent(title)}`, at: new Date(NOW - 5 * 3600_000).toISOString(), tier: 1, official: false, opinion: false, stance, cue: stance === "neutral" ? null : "word", why: "rule", ...more });
  const stories = [story("A wins key endorsement", "Reuters", "yes"), story("Analysts expect A to fall short, survey shows", "Bloomberg", "no"), story("A campaign announces rally", "A for Senate", "yes", { official: true }), story("What to know about A", "The Hill", "neutral", { tier: 2 }), story("A surges in new poll", "Politico", "yes"), story("A gains again", "Reuters", "yes")];
  const balance = balanceOf(stories.filter((s) => !s.official).map((s) => ({ ms: Date.parse(s.at), outlet: s.outlet, stance: s.stance })), NOW, true);
  const v = voicesOf("kalshi", focus, view, stories, balance, NOW);
  // Experts: the exchange and the real-money crowd, never the play-money crowd.
  assert.equal(v.experts.n, 2);
  assert.ok(Math.abs(v.experts.chance! - (0.4 + 0.36 * 0.7) / 1.7) < 1e-4);
  assert.deepEqual(v.experts.items.slice(0, 2).map((i) => i.tag), ["traders with money on it", "real-money crowd"]);
  // A quoted forecast is listed with the experts and is not in their number.
  const q = v.experts.items.filter((i) => i.tag.startsWith("quoted forecast"));
  assert.ok(q.length >= 1 && q.every((i) => !i.counted && i.chance == null));
  assert.match(v.experts.trend, /not known yet/);
  // Public: the play-money crowd's chance and the stance balance; a party's own release is listed and not counted.
  assert.equal(v.public.chance, 0.22);
  assert.equal(v.public.n, 1);
  assert.deepEqual(v.public.stance, balance.now);
  assert.ok(v.public.items.length <= 5);
  assert.equal(v.public.items.filter((i) => i.who === "Reuters").length, 1, "one item an outlet");
  assert.match(v.public.summary, /its own voice, not counted/);
  assert.ok(v.public.items.concat(v.experts.items).every((i) => i.who !== "A for Senate" || !i.counted));
  // Where they disagree, and whether either matches the market (30%).
  assert.match(v.disagree, /apart, experts higher/);
  assert.match(v.match, /Experts 38% against the market's 30%.*higher/);
  assert.match(v.match, /play-money crowd 22% against the market's 30%.*lower/);
  assert.ok(!/\bbet (yes|no)\b|\bbuy\b|\bsell\b/i.test(JSON.stringify(v)));
  // The wording clash seen live (2026-12-12): the card says "agree with the market" and the experts' line must not
  // then read as a signal. Two sources 8 points apart, one each side of the price: the whole view is "agree".
  const split = outsideView("kalshi", { ...focus, price: 0.34, bid: 0.335, ask: 0.345 }, { rows: [row("polymarket", "exchange", 0.28), row("manifold", "crowd", 0.36, { traders: 400 })], state: "same" }, null, NOW);
  assert.equal(split.verdict, "agree");
  const sv = voicesOf("kalshi", { ...focus, price: 0.34, bid: 0.335, ask: 0.345 }, split, [], null, NOW);
  assert.match(sv.experts.vsMarket, /Experts 28% against the market's 34%: 6 points lower on this side alone\. Taken together the outside sources agree with the market/);
  assert.match(sv.experts.vsMarket, /Not a lean\.$/);
  assert.ok(!/more than the [\d.]+ points? it costs to act/.test(sv.match), "no cost comparison beside an 'agree'");
  // Nothing on either side says so, on both sides.
  const none = voicesOf("kalshi", focus, outsideView("kalshi", focus, { rows: [], state: "none" }, null, NOW), [], null, NOW);
  assert.equal(none.experts.chance, null);
  assert.match(none.experts.summary, /^No forecaster, model or real-money market/);
  assert.match(none.public.summary, /No matched story/);
  assert.match(none.disagree, /Neither side/);
  // Only media: said as one-sided, and a stance is never turned into points.
  const only = voicesOf("kalshi", focus, outsideView("kalshi", focus, { rows: [], state: "none" }, null, NOW), stories, balance, NOW);
  assert.match(only.disagree, /Only the public and media side/);
  assert.match(only.public.vsMarket, /not a chance/);
});

test("the port binds outlet tiers, the syndication fold and the cue helpers in one place", () => {
  assert.equal(sentimentPort.outlet("Reuters", "", "https://www.reuters.com/x").tier, 1);
  assert.equal(sentimentPort.sameStory("Fed raises rates by a quarter point", "Fed raises rates by a quarter point"), true);
  const up = sentimentPort.cues.lex(["rises?"], ["falls?"]);
  assert.deepEqual(sentimentPort.cues.hits("bitcoin rises", up, null).map((h) => h.dir), [1]);
  assert.deepEqual(sentimentPort.cues.hits("bitcoin fails to rise", sentimentPort.cues.lex(["rise"], []), null).map((h) => h.dir), [-1], "negation turns a cue round");
  assert.equal(sentimentPort.cues.clauses("Will it rise? Bitcoin falls").length, 2);
});

test("a stored reading older than three hours is marked stale with its age; an unreadable time is stale too (item 7)", async () => {
  const { staleReading } = await import("./read.ts");
  const now = Date.parse("2026-12-13T12:00:00Z");
  assert.equal(staleReading("2026-12-13T10:00:00Z", now), null);
  assert.match(staleReading("2026-12-13T05:00:00Z", now)!, /^Stale: this reading is 7 hours old/);
  assert.match(staleReading("2026-12-10T12:00:00Z", now)!, /3 days old/);
  assert.match(staleReading("", now)!, /no time/);
});

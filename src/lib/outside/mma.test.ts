import { test } from "node:test";
import assert from "node:assert/strict";
import mmaReader, { buildFightRead, fightPair, findFight, isUfcFight, nameMatch } from "./mma.ts";
import { parseDRatings } from "./basketball-model.ts";
import type { OutsideQuestion } from "./types.ts";

// Trimmed from https://www.dratings.com/predictor/ufc-mma-predictions/ (2026-12-01): four of the thirteen upcoming
// fights on the December 5 card, one finished fight; icons, tooltips and table heads dropped.
const CARD = `<h2 class="heading-3 mb--08">Upcoming Fights for December 5, 2026</h2><table class="table tablesaw tablesaw-swipe mb--16" data-tablesaw-minimap="" data-tablesaw-mode="swipe"><tbody class="table-body"><tr><td class="ta--left"><a class="d--b" href="/predictor/ufc-mma-predictions/0783a4c5-9316-53cf-9112-bf8c48496040"><time class="time-long" datetime="2026-12-05T15:30:00Z"><span class="tc--blackT ts--down1">12/05/2026</span><br>03:30 PM</time></a></td><td class="ta--left tf--body"><span class="table-cell--mw d--ib lh--12">Junyong Park <span class="t--nowrap tc--blackT tf--mono ts--down1"></span></span><br /><span class="table-cell--mw d--ib lh--12">Marco Tulio <span class="t--nowrap tc--blackT tf--mono ts--down1"></span></span></td><td class="table-division"><span class="tc--red">46.4%</span><br /><span class="tc--green">53.6%</span></td><td><div class="offshore-sportsbook">+149<br />-175</div><div class="vegas-sportsbook">+155<br />-175</div></td><td class="table-division"><div class="offshore-sportsbook"></div><div class="vegas-sportsbook"></div></td><td><a class="d--b" href="/predictor/ufc-mma-predictions/0783a4c5-9316-53cf-9112-bf8c48496040"></a></td></tr><tr><td class="ta--left"><a class="d--b" href="/predictor/ufc-mma-predictions/8e55b718-5811-55ee-bff8-93606d88faa1"><time class="time-long" datetime="2026-12-05T15:55:00Z"><span class="tc--blackT ts--down1">12/05/2026</span><br>03:55 PM</time></a></td><td class="ta--left tf--body"><span class="table-cell--mw d--ib lh--12">Mahammadali Osmanli <span class="t--nowrap tc--blackT tf--mono ts--down1"></span></span><br /><span class="table-cell--mw d--ib lh--12">Pavel Andrusca <span class="t--nowrap tc--blackT tf--mono ts--down1"></span></span></td><td class="table-division"><span class="tc--red">47.1%</span><br /><span class="tc--green">52.9%</span></td><td><div class="offshore-sportsbook">+116<br />-135</div><div class="vegas-sportsbook">+115<br />-130</div></td><td class="table-division"><div class="offshore-sportsbook"></div><div class="vegas-sportsbook"></div></td><td><a class="d--b" href="/predictor/ufc-mma-predictions/8e55b718-5811-55ee-bff8-93606d88faa1"></a></td></tr><tr><td class="ta--left"><a class="d--b" href="/predictor/ufc-mma-predictions/f1413f4f-ceb0-5e01-bcf9-d8de94b20bf1"><time class="time-long" datetime="2026-12-05T20:15:00Z"><span class="tc--blackT ts--down1">12/05/2026</span><br>08:15 PM</time></a></td><td class="ta--left tf--body"><span class="table-cell--mw d--ib lh--12">Yaroslav Amosov <span class="t--nowrap tc--blackT tf--mono ts--down1"></span></span><br /><span class="table-cell--mw d--ib lh--12">Ian Garry <span class="t--nowrap tc--blackT tf--mono ts--down1"></span></span></td><td class="table-division"><span class="tc--red">38.2%</span><br /><span class="tc--green">61.8%</span></td><td><div class="offshore-sportsbook">+149<br />-165</div><div class="vegas-sportsbook">+155<br />-175</div></td><td class="table-division"><div class="offshore-sportsbook"></div><div class="vegas-sportsbook"></div></td><td><a class="d--b" href="/predictor/ufc-mma-predictions/f1413f4f-ceb0-5e01-bcf9-d8de94b20bf1"></a></td></tr><tr><td class="ta--left"><a class="d--b" href="/predictor/ufc-mma-predictions/a2f78806-423e-57cd-9116-5c5d1f24006e"><time class="time-long" datetime="2026-12-05T20:45:00Z"><span class="tc--blackT ts--down1">12/05/2026</span><br>08:45 PM</time></a></td><td class="ta--left tf--body"><span class="table-cell--mw d--ib lh--12">Shara Magomedov <span class="t--nowrap tc--blackT tf--mono ts--down1"></span></span><br /><span class="table-cell--mw d--ib lh--12">Israel Adesanya <span class="t--nowrap tc--blackT tf--mono ts--down1"></span></span></td><td class="table-division"><span class="tc--red">35.8%</span><br /><span class="tc--green">64.2%</span></td><td><div class="offshore-sportsbook">+145<br />-162</div><div class="vegas-sportsbook">+140<br />-155</div></td><td class="table-division"><div class="offshore-sportsbook"></div><div class="vegas-sportsbook"></div></td><td><a class="d--b" href="/predictor/ufc-mma-predictions/a2f78806-423e-57cd-9116-5c5d1f24006e"></a></td></tr></tbody></table><div class="grid"><div class="grid-box grid-box--S--6 mb--16"><div class="button button--icon button--icon--reverse button--disabled"><span class="button-content">Fights for Dec 4, 2026</span><span class="button-icon"></span></div></div><div class="grid-box grid-box--S--6 mb--16"><a class="button button--icon" href="/predictor/ufc-mma-predictions/upcoming/8#scroll-upcoming"><span class="button-content">Fights for Dec 12, 2026</span><span class="button-icon"></span></a></div></div></div><div class="mb--36" id="scroll-completed"><h2 class="heading-3 mb--08">Completed Fights</h2><table class="table tablesaw tablesaw-swipe mb--16" data-tablesaw-minimap="" data-tablesaw-mode="swipe"><tbody class="table-body"><tr><td class="ta--left"><a href="/predictor/ufc-mma-predictions/0176134e-c0c9-5ae9-9c25-9a09519ce076"><time class="time-long" datetime="2026-11-21T20:33:00Z"><span class="tc--blackT ts--down1">11/21/2026</span><br>08:33 PM</time></a></td><td class="ta--left tf--body"><span class="table-cell--mw d--ib lh--12">Navajo Stirling</span><br /><span class="table-cell--mw d--ib lh--12">Jiri Prochazka</span></td><td class="table-division"><span class="tc--green">54.6%</span><br /><span class="tc--red">45.4%</span></td><td><div class="offshore-sportsbook">-210<br />+185</div><div class="vegas-sportsbook">-200<br />+180</div></td><td>Win<br />Loss</td><td class="table-division"><span class="offshore-sportsbook">-0.41737</span><span class="vegas-sportsbook">-0.42898</span></td><td>-0.60446</td></tr></tbody></table><a class="button" href="/predictor/ufc-mma-predictions/completed/2#scroll-completed">Load More Fights</a></div><div class="layout-space" id="scroll-season"><div class="heading heading--stack mb--2">`;

const page = parseDRatings(CARD);
const NOW = Date.parse("2026-12-02T03:00:00Z");
// The shape bet-detail gives a Polymarket UFC moneyline: the event title, the market's own "A vs. B", one outcome.
const q = (over: Partial<OutsideQuestion> = {}): OutsideQuestion => ({
  venue: "polymarket",
  title: "UFC Fight Night: Israel Adesanya vs. Shara Magomedov (Middleweight, Main Card): Israel Adesanya vs. Shara Magomedov",
  category: "Sports", closesAt: "2026-12-06T04:59:59.999Z",
  rules: "This market will resolve to \"Israel Adesanya\" if Israel Adesanya is officially declared the winner of the fight against Shara Magomedov at UFC Fight Night: Adesanya vs Magomedov, scheduled for December 5, 2026. It will resolve to \"Shara Magomedov\" if Shara Magomedov is officially declared the winner. If the fight is declared a draw or technical draw, ruled a No Contest, not scored, canceled, or postponed beyond December 19, 2026, this market will resolve \"50-50.\"",
  outcomes: [{ label: "Israel Adesanya", price: 0.595 }], ...over,
});

test("the card parses with each fight's two fighters, chances and lines", () => {
  assert.equal(page.day, "2026-12-05");
  assert.equal(page.games.length, 4);
  assert.deepEqual(page.links, [{ day: "2026-12-12", path: "/predictor/ufc-mma-predictions/upcoming/8" }]);
  const main = page.games.find((g) => /Adesanya/.test(g.a + g.b))!;
  assert.ok(Math.abs(main.pA + main.pB - 1) < 0.011);
});

test("the two fighters come from the title, and must agree wherever the title names them", () => {
  assert.deepEqual(fightPair(q().title), ["Israel Adesanya", "Shara Magomedov"]);
  assert.deepEqual(fightPair("UFC 335: Charles Oliveira vs. Diego Lopes (Lightweight, Main Card)"), ["Charles Oliveira", "Diego Lopes"]);
  assert.equal(fightPair("UFC Fight Night: Israel Adesanya vs. Shara Magomedov: Alex Pereira vs. Sergei Pavlovich"), null);
  assert.equal(fightPair("UFC 335: Oliveira vs. Lopes"), null);
});

test("names: accents and case set aside; a surname alone is only half a match", () => {
  assert.equal(nameMatch("JunYong Park", "Junyong Park"), "full");
  assert.equal(nameMatch("Mehemmedeli Osmanli", "Mahammadali Osmanli"), "surname");
  assert.equal(nameMatch("Ian Machado Garry", "Ian Garry"), "surname");
  assert.equal(nameMatch("Israel Adesanya", "Shara Magomedov"), null);
});

test("a Polymarket UFC moneyline finds its fight and reads as context only", () => {
  const pair = fightPair(q().title)!;
  const m = findFight(pair, page, NOW)!;
  assert.ok(m);
  const read = buildFightRead(q(), pair, m, NOW)!;
  assert.equal(read.id, "dratings-ufc");
  assert.equal(read.chance, undefined);
  assert.equal(read.chanceFor, undefined);
  assert.match(read.value, /^Israel Adesanya \d+(\.\d)?%, Shara Magomedov \d+(\.\d)?%$/);
  assert.match(read.detail, /Polymarket prices Israel Adesanya at 59\.5¢/);
  assert.match(read.detail, /not a market/);
  // A fight already begun is not read.
  assert.equal(findFight(pair, page, Date.parse(m.fight.start) + 60_000), null);
});

test("a spelling the card writes differently still matches when the other fighter agrees in full", () => {
  const t = "UFC Fight Night: Mehemmedeli Osmanli vs. Pavel Andrusca (Bantamweight, Prelims): Mehemmedeli Osmanli vs. Pavel Andrusca";
  const pair = fightPair(t)!;
  const m = findFight(pair, page, NOW)!;
  assert.ok(m);
  const read = buildFightRead(q({ title: t, outcomes: [{ label: "Mehemmedeli Osmanli", price: 0.445 }] }), pair, m, NOW)!;
  assert.match(read.detail, /DRatings spells the card as Mahammadali Osmanli vs Pavel Andrusca/);
  // Two surname-only agreements are not enough.
  assert.equal(findFight(["Ahmed Osmanli", "Ion Andrusca"], page, NOW), null);
});

test("titles and rules that must not match", () => {
  for (const title of [
    "Fight to Go the Distance?",
    "Will Israel Adesanya win by KO or TKO?",
    "Who will be UFC Lightweight champion at the end of 2026?",
    "UFC: Who will Carlos Ulberg fight next?",
    "UFC Fight Night: Israel Adesanya vs. Shara Magomedov: Total Rounds O/U 2.5",
  ]) {
    assert.equal(isUfcFight(q({ title })), false, title);
  }
  assert.equal(isUfcFight(q({ rules: q().rules + " This market resolves Yes only if Adesanya wins by submission." })), false);
  assert.equal(isUfcFight(q({ title: "Boxing: Canelo Alvarez vs. Terence Crawford", rules: "boxing match" })), false);
  assert.equal(isUfcFight(q({ category: "Politics" })), false);
  assert.equal(isUfcFight(q()), true);
});

test("the reader asks the first page, then the day's own link; it stays silent off-topic and never throws", async () => {
  const real = globalThis.fetch;
  const asked: string[] = [];
  globalThis.fetch = (async (url: string) => { asked.push(String(url)); return new Response(CARD, { status: 200 }); }) as typeof fetch;
  try {
    const reads = await mmaReader(q(), NOW);
    assert.equal(reads.length, 1);
    assert.deepEqual(asked, ["https://www.dratings.com/predictor/ufc-mma-predictions/"]);
    // A fight on the 12th: the first page's link is followed, and its heading (still the 5th here) is refused.
    const later = await mmaReader(q({ title: "UFC 335: Charles Oliveira vs. Diego Lopes (Lightweight, Main Card): Charles Oliveira vs. Diego Lopes", rules: "resolves to \"Charles Oliveira\" if Charles Oliveira is officially declared the winner at UFC 335, scheduled for December 12, 2026.", outcomes: [{ label: "Charles Oliveira", price: 0.59 }] }), NOW);
    assert.deepEqual(later, []);
    assert.equal(asked[1], "https://www.dratings.com/predictor/ufc-mma-predictions/upcoming/8");
    assert.equal(asked.length, 2);
    globalThis.fetch = (async () => { throw new Error("offline"); }) as typeof fetch;
    assert.deepEqual(await mmaReader(q({ category: "Politics" }), NOW), []);
    assert.deepEqual(await mmaReader({ venue: "kalshi", title: "", category: "", closesAt: null, rules: "", outcomes: [] }, NOW), []);
  } finally {
    globalThis.fetch = real;
  }
});

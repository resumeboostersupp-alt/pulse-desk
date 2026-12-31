// card13: the chance held to figures worked out in another language, which words of a rule are taken, which picks may have a card,
// the judge's sums, and every line a weather card can say. All made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cardOf, WHY, type Card, type CardIn, type Shown } from "../kpm157/card.ts";
import { closedCard, hardWords, moreOf } from "../kpm157/words.ts";
import { cardRow } from "../kpm157/shown.ts";
import { chooseWx, wxDiffer, wxLater, wxMaker } from "./cards.ts";
import { HISTORY_ID, PAST, RECORD_ID, SOURCE_RECORD_ID, SOURCES, WX_CARDS_ID } from "./ids.ts";
import { besidePrice, gains, sameReading, tenths, wxCell, type RangeRow } from "./judge.server.ts";
import { madeWx, W0 } from "./made-up.ts";
import { weatherHigh } from "./weather-high-results.ts";
import { whyNoWx, wxFirst } from "./words.ts";
import { chanceOf, CITIES, curveOf, degrees, eventOf, plainOf, readRange, sourceOf } from "./wx.ts";

/** middle, width, plain middle, plain width, 44 to 45, 50 or more, plain 44 to 45: worked out in Python. */
const PY = [44.817350604, 2.135601579, 44.0, 1.53741223, 0.394792489, 0.018396151, 0.462878263];
const near = (a: number | null, b: number, e = 1e-7) => assert.ok(a != null && Math.abs(a - b) < e, `${a} is not ${b}`);
const CHI = CITIES.find((c) => c.city === "CHI")!, NONE = new Set<string>(), MIN = 60_000, HOUR = 60 * MIN;

test("the chance: the same figures as a sum written in Python; the ranges of a day add to one; thin inputs give none", () => {
  const i = { day: "2027-01-05", models: [41, 45, 43], misses: [1, 2, 0, 3, -1, 2, 1, 0, 2, 1, 3, -2], apart: [-0.5, 1, -0.5], week: [38, 40, 42, 41, 39, 40] }, c = curveOf("CHI", i)!;
  const [mid, w, pm, pw, a, b, q] = PY;
  near(c.middle, mid); near(c.width, w); near(c.plainMiddle, pm); near(c.plainWidth, pw);
  near(chanceOf(c, { lo: 44, hi: 45 }), a); near(chanceOf(c, { lo: 50, hi: null }), b); near(plainOf(c, { lo: 44, hi: 45 }), q, 1e-5);
  near([{ lo: null, hi: 41 }, { lo: 42, hi: 43 }, { lo: 44, hi: 45 }, { lo: 46, hi: null }].reduce((s, r) => s + chanceOf(c, r), 0), 1);
  assert.deepEqual([curveOf("CHI", { ...i, misses: i.misses.slice(0, 9) }), curveOf("CHI", { ...i, models: [41, 45] }), curveOf("CHI", { ...i, models: [41, NaN, 43] })], [null, null, null]);
  assert.equal(curveOf("CHI", { ...i, week: [38, 40] })!.x[4], 0, "under five readings the last week counts for nothing");
});

const rule = (o: { place?: string; day?: string; what?: string } = {}) => `If the highest temperature recorded at ${o.place ?? "Chicago Midway, IL"} for ${o.day ?? "January 5, 2027"} as reported by the National Weather Service's Climatological Report (Daily), is ${o.what ?? "between 44-45°"}, then the market resolves to Yes.`;
test("a range is taken only when rule, label and ticker say the same place, day and degrees", () => {
  const read = (id: string, outcome: string, r: string | null) => readRange(CHI, "2027-01-05", { id, outcome, rule: r });
  assert.equal(eventOf(CHI, "2027-01-05"), "KXHIGHCHI-27JAN05");
  assert.deepEqual(read("KXHIGHCHI-27JAN05-B44.5", "44° to 45°", rule()), { lo: 44, hi: 45 });
  assert.deepEqual(read("KXHIGHCHI-27JAN05-T49", "50° or above", rule({ what: "greater than 49°" })), { lo: 50, hi: null });
  assert.deepEqual(read("KXHIGHCHI-27JAN05-T42", "41° or below", rule({ what: "41° or below" })), { lo: null, hi: 41 });
  const why = (...a: Parameters<typeof read>) => { const r = read(...a); return "why" in r ? r.why : "taken"; };
  assert.equal(why("KXHIGHCHI-27JAN05-B44.5", "44° to 45°", null), "no stored rule");
  assert.equal(why("KXHIGHCHI-27JAN05-B44.5", "44° to 45°", rule({ place: "Chicago O'Hare, IL" })), "the rule names another place");
  assert.equal(why("KXHIGHCHI-27JAN05-B44.5", "44° to 45°", rule({ day: "January 6, 2027" })), "the rule names another day");
  assert.equal(why("KXHIGHCHI-27JAN05-B44.5", "46° to 47°", rule()), "the degrees are not sure");
  assert.equal(why("KXHIGHCHI-27JAN05-B46.5", "44° to 45°", rule()), "the degrees are not sure");
  assert.equal(why("KXHIGHCHI-27JAN05-T49", "49° or above", rule({ what: "greater than 49°" })), "the degrees are not sure");
  assert.equal(why("KXHIGHCHI-27JAN05-B44.5", "44° to 45°", "The highest temperature by AccuWeather."), "the rule is not in the words we know");
  assert.equal(why("KXHIGHCHI-27JAN06-B44.5", "44° to 45°", rule()), "another day or city");
  assert.deepEqual([degrees({ lo: 44, hi: 45 }), degrees({ lo: 50, hi: null }), degrees({ lo: null, hi: 41 })], ["44 to 45 degrees", "50 degrees or more", "41 degrees or less"]);
});

/** Kalshi's own words, copied from the site's stored list of 30 December 2026: city, question, label, degrees, rule. No price, no result. */
const REAL: ReadonlyArray<readonly [string, string, string, { lo: number | null; hi: number | null }, string]> = [
  ["AUS", "KXHIGHAUS-26DEC30-B67.5", "67° to 68°", { lo: 67, hi: 68 }, "If the maximum temperature recorded at Austin (CLIAUS) for Dec 30, 2026, is between 67-68° fahrenheit according to The Weather Company, then the market resolves to Yes."],
  ["CHI", "KXHIGHCHI-26DEC30-B43.5", "43° to 44°", { lo: 43, hi: 44 }, "If the maximum temperature recorded at Chicago (CLIMDW) for Dec 30, 2026, is between 43-44° fahrenheit according to The Weather Company, then the market resolves to Yes."],
  ["CHI", "KXHIGHCHI-26DEC30-T41", "40° or below", { lo: null, hi: 40 }, "If the maximum temperature recorded at Chicago (CLIMDW) for Dec 30, 2026, is less than 41° fahrenheit according to The Weather Company, then the market resolves to Yes."],
  ["DEN", "KXHIGHDEN-26DEC30-B55.5", "55° to 56°", { lo: 55, hi: 56 }, "If the maximum temperature recorded at Denver (CLIDEN) for Dec 30, 2026, is between 55-56° fahrenheit according to The Weather Company, then the market resolves to Yes."],
  ["DEN", "KXHIGHDEN-26DEC30-T58", "59° or above", { lo: 59, hi: null }, "If the maximum temperature recorded at Denver (CLIDEN) for Dec 30, 2026, is greater than 58° fahrenheit according to The Weather Company, then the market resolves to Yes."],
  ["LAX", "KXHIGHLAX-26DEC30-B63.5", "63° to 64°", { lo: 63, hi: 64 }, "If the maximum temperature recorded at Los Angeles (CLILAX) for Dec 30, 2026, is between 63-64° fahrenheit according to The Weather Company, then the market resolves to Yes."],
  ["LAX", "KXHIGHLAX-26DEC30-T63", "62° or below", { lo: null, hi: 62 }, "If the maximum temperature recorded at Los Angeles (CLILAX) for Dec 30, 2026, is less than 63° fahrenheit according to The Weather Company, then the market resolves to Yes."],
  ["MIA", "KXHIGHMIA-26DEC30-B67.5", "67° to 68°", { lo: 67, hi: 68 }, "If the maximum temperature recorded at Miami (CLIMIA) for Dec 30, 2026, is between 67-68° fahrenheit according to The Weather Company, then the market resolves to Yes."],
  ["MIA", "KXHIGHMIA-26DEC30-T67", "66° or below", { lo: null, hi: 66 }, "If the maximum temperature recorded at Miami (CLIMIA) for Dec 30, 2026, is less than 67° fahrenheit according to The Weather Company, then the market resolves to Yes."],
  ["NY", "KXHIGHNY-26DEC30-B42.5", "42° to 43°", { lo: 42, hi: 43 }, "If the maximum temperature recorded at New York City (CLINYC) for Dec 30, 2026, is between 42-43° fahrenheit according to The Weather Company, then the market resolves to Yes."],
  ["PHIL", "KXHIGHPHIL-26DEC30-B45.5", "45° to 46°", { lo: 45, hi: 46 }, "If the maximum temperature recorded at Philadelphia (CLIPHL) for Dec 30, 2026, is between 45-46° fahrenheit according to The Weather Company, then the market resolves to Yes."],
];
/** The same words for a low, for a place we do not follow, and in Celsius. */
const NOT_OURS = [
  "If the minimum temperature recorded at New York City (CLINYC) for Dec 30, 2026, is between 32-33° fahrenheit according to The Weather Company, then the market resolves to Yes.",
  "If the maximum temperature recorded at Newark (CLIEWR) for Dec 30, 2026, is between 45-46° fahrenheit according to The Weather Company, then the market resolves to Yes.",
  "If the maximum temperature recorded at London (EGLL) for Dec 30, 2026 is between 11 and 12.9°C according to The Weather Company, then the market resolves to Yes.",
  "If the maximum temperature recorded at San Francisco (CLISFO) for Dec 30, 2026, is between 60-61° fahrenheit according to The Weather Company, then the market resolves to Yes.",
];
for (const c of CITIES) test(`The Weather Company's words, ${c.name}: its own stored rules are read, no other city's`, () => {
  const mine = REAL.filter(([city]) => city === c.city), read = (id: string, outcome: string, r: string, day = "2026-12-30") => readRange(c, day, { id, outcome, rule: r });
  assert.ok(mine.length >= 1);
  for (const [, id, label, range, r] of mine) {
    assert.deepEqual([sourceOf(r), read(id, label, r)], ["twc", range]);
    const why = (words: string, to: string) => { assert.ok(r.includes(words), words); const x = read(id, label, r.replace(words, to)); return "why" in x ? x.why : "taken"; };
    const place = c.said.split(" (")[0], code = c.said.slice(place.length + 2, -1);
    for (const [words, to] of [[code, "CLIORD"], [code, code.slice(3)], [` (${code})`, ""], [`${place} (`, "Springfield ("]]) assert.equal(why(words, to), "the rule names another place", to);
    for (const to of ["Dec 31, 2026", "Dec 30, 2027"]) assert.equal(why("Dec 30, 2026", to), "the rule names another day");
    for (const [words, to] of [["maximum", "minimum"], ["fahrenheit", "celsius"], ["The Weather Company", "The Weather Company or AccuWeather"], ["resolves to Yes.", "resolves to No."], ["resolves to Yes.", "resolves to Yes. Unless it rains."], ["The Weather Company", "AccuWeather"], ["The Weather Company", "The Weather Company and the National Weather Service"]]) assert.equal(why(words, to), "the rule is not in the words we know", to);
    assert.equal(why(/\d+(?=°)/.exec(r)![0], "99"), "the degrees are not sure");
    const other = read(id, "10° to 11°", r);
    assert.ok("why" in other && other.why === "the degrees are not sure");
  }
  // Another city's words under this city's question, and the words of questions we do not follow.
  for (const r of [...REAL.filter(([city]) => city !== c.city).map((x) => x[4]), ...NOT_OURS]) assert.ok("why" in read(mine[0][1], mine[0][2], r), r);
  for (const [, id, label, , r] of REAL.filter(([city]) => city !== c.city)) assert.ok("why" in read(id, label, r));
});
test("a new year's day and a day under zero in the new words; the older words still go to their own record", () => {
  const say = (day: string, what: string) => `If the maximum temperature recorded at Chicago (CLIMDW) for ${day}, is ${what}° fahrenheit according to The Weather Company, then the market resolves to Yes.`;
  assert.deepEqual(readRange(CHI, "2027-01-01", { id: "KXHIGHCHI-27JAN01-B30.5", outcome: "30° to 31°", rule: say("Jan 1, 2027", "between 30-31") }), { lo: 30, hi: 31 });
  assert.deepEqual(readRange(CHI, "2027-01-05", { id: "KXHIGHCHI-27JAN05-B-2.5", outcome: "-3° to -2°", rule: say("Jan 5, 2027", "between -3--2") }), { lo: -3, hi: -2 });
  assert.deepEqual([rule(), "by AccuWeather", null, `${rule()} The Weather Company`].map(sourceOf), ["nws", null, null, null]);
  assert.deepEqual([SOURCES.nws.id, SOURCES.twc.id, SOURCES.nws.version, SOURCES.twc.version], [RECORD_ID, SOURCE_RECORD_ID, "wx-card-v1", "wx-card-v1-twc"]);
});

const dear = (o: Partial<CardIn> = {}) => madeWx({ id: "DEAR", chance: 0.7, low: 0.63, high: 0.77, bid: 0.4, ask: 0.42, ...o });
test("cards: long shots only, a city's best pick or none, one a day, the evening before, never beside a BUY", () => {
  const why = (x: CardIn, now = W0, buys = NONE) => { const r = wxMaker(buys)(x, now); return "why" in r ? r.why : r.card.part; };
  assert.deepEqual([why(madeWx()), why(dear()), why(madeWx(), Date.parse("2030-01-10T00:30:00Z")), why(madeWx(), Date.parse("2030-01-10T04:51:00Z")), why(madeWx(), W0, new Set(["kalshi|MADE-UP-W1"])), why(madeWx({ priceAt: new Date(W0 - 46 * MIN).toISOString() }))], ["wx-long-shot", "notCheap", "evening", "late", "boardBuy", "oldPrice"]);
  // The dearer range has more room, so this city gets nothing, as in the history; another city is not touched by that.
  const both = chooseWx([madeWx(), dear()], [], W0, NONE), other = chooseWx([madeWx(), dear({ eventKey: "WX|KABC|2030-01-10" })], [], W0, NONE);
  assert.deepEqual([both.cards.length, both.none, other.cards.map((c) => c.id)], [0, { sameEvent: 1, notCheap: 1 }, ["MADE-UP-W1"]]);
  // A BUY on the best pick leaves the city without a card, not with its second best.
  assert.equal(chooseWx([madeWx(), madeWx({ id: "SECOND", chance: 0.32, low: 0.25, high: 0.39 })], [], W0, new Set(["kalshi|MADE-UP-W1"])).cards.length, 0);
  // Once shown, only that same pick, at its first amount.
  const had: Shown[] = [{ key: "kalshi|SECOND|yes|wx-high", eventKey: "WX|KXYZ|2030-01-10", cost: 0.9, shares: 8, win: 7.1, firstAt: new Date(W0 - HOUR).toISOString(), today: true }];
  const later = chooseWx([madeWx(), madeWx({ id: "SECOND", chance: 0.25, low: 0.18, high: 0.32 })], had, W0, NONE);
  assert.deepEqual([later.cards.map((c) => [c.id, c.practice.cost]), later.none], [[["SECOND", 0.9]], { sameEvent: 1 }]);
  assert.equal(chooseWx([madeWx()], had, W0, NONE).cards.length, 0);
});
test("the most to pay is one cent over the price, 20 cents at the most; at most $1 a card; the second program agrees", () => {
  const c = chooseWx([madeWx(), madeWx({ id: "B", eventKey: "WX|KABC|2030-01-10", bid: 0.18, ask: 0.2, chance: 0.4, low: 0.33, high: 0.47 }), madeWx({ id: "C", eventKey: "WX|KDEF|2030-01-10", bid: 0.03, ask: 0.045 })], [], W0, NONE).cards;
  assert.deepEqual(c.map((x) => [x.id, x.price, x.limit]).sort(), [["B", 0.2, 0.2], ["C", 0.045, 0.05], ["MADE-UP-W1", 0.1, 0.11]]);
  assert.ok(c.every((x) => x.practice.cost <= 1 && x.practice.shares > 0 && x.state === "PRACTICE ONLY"));
  assert.deepEqual([wxDiffer(c), wxDiffer([{ ...c[0], limit: 0.3 }]), wxDiffer([{ ...c[0], practice: { shares: 40, cost: 4, win: 36 } }])], [0, 1, 1]);
  const row = cardRow(c.find((x) => x.id === "MADE-UP-W1")!, closedCard(c[0]));
  assert.deepEqual([row.rule, row.subject, row.held_until, row.start_state, row.unit_day], [WX_CARDS_ID, "Weather", "2027-12-31", "not a game", "2030-01-10"]);
});
test("a card later on: off at five, over at the end of the station's day, and no result before its own day", () => {
  const c = chooseWx([madeWx()], [], W0, NONE).cards[0], at = (h: string) => Date.parse(h);
  assert.equal(wxLater(c, at("2030-01-10T04:55:00Z"), null, false, null).stateWhy, "Too late: this card was only for the evening before that day.");
  assert.equal(wxLater(c, at("2030-01-11T06:01:00Z"), null, false, null).stateWhy, "Over. On January 8, 2028 we will show how these cards did.");
  assert.equal(wxLater(c, W0, madeWx({ bid: 0.26, ask: 0.28 }), false, null, wxMaker(NONE)).stateWhy, "The price is now too high.");
});

test("every line of a weather card is easy to read, never gives our number as what we think, and speaks of no game", () => {
  const base = chooseWx([madeWx()], [], W0, NONE).cards[0], names = ["Lakeside Airport", "Lakeside", "January", "Fahrenheit", "National Weather Service", "The Weather Company", "temperature"];
  for (const state of ["PRACTICE ONLY", "BET", "PASS", "DONE"] as const) for (const x of [base, { ...base, weather: { ...base.weather!, by: "twc" as const } }, { ...base, price: 0.2, limit: 0.2 }, { ...base, weather: { ...base.weather!, nws: null, hi: null } }]) {
    const c: Card = { ...x, state }, w = closedCard(c, { shares: 3, cost: 1.5, win: 1.5 });
    for (const line of [w.note ?? "", w.what, w.pay, w.amount, w.why, ...moreOf(c, W0, { cards: 3, games: 2, over: 1 }).map((m) => `${m.label}. ${m.text}`)]) { assert.deepEqual(hardWords(line, names), [], line); assert.doesNotMatch(line, /goal|hockey|\bgame\b|player|We think this pick/, line); }
  }
  const w = closedCard(base), more = moreOf(base, W0, { cards: 1, games: 1, over: 1 });
  assert.equal(w.note, "Check first: the newest forecast on weather.gov for Lakeside Airport. If its high for that day is under 40 or over 49, skip this bet. It said 42 when we looked, which is fine.");
  assert.equal(w.why, "Most picks like this lose. We tried 337 on past days: 16 in 100 came true. Those few paid a little more than all of them cost, but it may have been luck. At 10¢ plus the fee, such picks must come true about 11 times in 100 to get your money back.");
  assert.match(wxFirst({ ...base.weather!, lo: 50, hi: null, nws: 51 }), /is under 46, skip this bet\. It said 51 when we looked, which is fine\.$/);
  const says = (by?: "nws" | "twc") => moreOf({ ...base, weather: { ...base.weather!, by } }, W0, null).map((m) => m.text).join(" ");
  assert.equal(says("nws"), says());
  assert.match(says(), /Kalshi takes it from the daily climate report of the National Weather Service\./);
  assert.match(says("twc"), /The rule says that The Weather Company decides\. We take its number to be the same .* We have not proved that\./);
  assert.match(says("twc"), /Kalshi pays after The Weather Company's number for the day is out\./);
  const cold = wxFirst({ ...base.weather!, nws: 39 });
  assert.match(cold, /It said 39 when we looked, so skip it unless that has changed\.$/);
  assert.deepEqual(hardWords(cold, names), []);
  assert.match(wxFirst({ ...base.weather!, lo: null, hi: 41, nws: null }), /is over 45, skip this bet\.$/);
  assert.match(w.amount, /^\$0 of real money: not proven yet\./);
  assert.match(more.find((m) => m.label === "How sure are we")!.text, /^Not at all\. .*do not trust that number\.$/);
  assert.match(more.at(-1)!.text, /on January 8, 2028\./);
  for (const c of [null, { citiesWithChance: 0, checked: 0, none: {} }, { citiesWithChance: 7, checked: 0, none: {} }, { citiesWithChance: 7, checked: 40, none: { notCheap: 5 } }, { citiesWithChance: 7, checked: 1, none: {} }]) for (const e of [true, false]) assert.deepEqual(hardWords(whyNoWx(c, false, e)), [], whyNoWx(c, false, e));
  for (const k of ["notCheap", "evening"] as const) assert.deepEqual(hardWords(WHY[k]), []);
});
test("what the card says of the past is what the results file holds", () => {
  const p = weatherHigh.parts.find((x) => x.part === "long-shot")!;
  assert.deepEqual([weatherHigh.registerId, p.verdict, weatherHigh.parts[0].verdict, p.cards], [HISTORY_ID, "passed", "did not pass", PAST.picks]);
  near(p.cameTrue, PAST.came, 1e-5); near(p.cameTrue - p.gainAShare, PAST.cost, 0.002);
  assert.deepEqual([Math.round(p.ourMeanChance * 100), Math.round(p.cameTrue * 100)], [34, 16]);
});

const day = (i: number) => new Date(Date.parse("2027-02-01T12:00:00Z") + i * 86_400_000).toISOString().slice(0, 10);
/** Case i: a 25 that comes true one time in four, set beside a plain 60. */
const row = (i: number, o: Partial<RangeRow> = {}): RangeRow => ({ unit: `u${i}`, day: day(i % 120), p: 0.25, q: 0.6, mid: 0.3, yes: i % 4 === Math.floor(i / 120) % 4, ...o });
const many = (n: number, o: Partial<RangeRow> = {}) => Array.from({ length: n }, (_, i) => row(i, o));
test("the judge of the chance: a city's day is one case; too few, honest, and better than the plain one", () => {
  assert.equal(gains([row(1), row(1, { p: 0.4 }), row(2)]).length, 2);
  assert.deepEqual([wxCell(many(600)).own!.verdict, wxCell(many(499)).own!.verdict, wxCell(many(600, { q: 0.25, p: 0.6 })).own!.verdict], ["PASSES", "TOO FEW TO TELL", "DID NOT PASS"]);
  // Better than the plain one, but its 35 comes true 25 times in 100: not honest.
  assert.ok(Math.abs(tenths(many(600, { p: 0.35 })).worst! - 0.1) < 0.01);
  assert.equal(wxCell(many(600, { p: 0.35 })).own!.verdict, "DID NOT PASS");
  assert.deepEqual([besidePrice([row(1), row(2, { mid: null })]).withoutAPrice, besidePrice([]).ourError], [1, null]);
});
test("the record of The Weather Company also asks that the official reading fits how the bets were settled, on 97 of 100 days", () => {
  const two = (unit: string, high: number): RangeRow[] => [{ ...row(1), unit, lo: null, hi: 43, yes: high <= 43 }, { ...row(1), unit, lo: 44, hi: 45, yes: high === 44 || high === 45 }];
  const units = (n: number, off: number) => { const rows: RangeRow[] = [], highs = new Map<string, number>(); for (let i = 0; i < n; i++) { rows.push(...two(`KMDW ${i}`, 44)); highs.set(`KMDW ${i}`, i < off ? 43 : 45); } return sameReading(rows, highs); };
  assert.deepEqual(units(200, 6), { cityDays: 200, same: 194, share: 0.97, enough: true, ok: true, differ: { KMDW: 6 }, withoutAReading: 0 });
  const [fine, apart, few] = [units(200, 0), units(200, 7), units(99, 0)], good = many(600);
  assert.deepEqual([apart.ok, few.enough, sameReading(two("KNYC 1", 44), new Map()).withoutAReading], [false, false, 1]);
  assert.deepEqual([fine, apart, few].map((s) => { const c = wxCell(good, s); return [c.own!.verdict, c.barsOk]; }), [["PASSES", true], ["DID NOT PASS, the two sources differ", false], ["TOO FEW TO TELL", false]]);
  assert.equal(wxCell(many(499), apart).own!.verdict, "TOO FEW TO TELL");
});

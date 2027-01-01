// kpm189 (register 2027-01-01-kpm189-cents-missing): the split adds up, and it says "too dear" exactly where the card's rule does.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cardOf, type CardIn } from "../kpm157/card.ts";
import { addLook, EVENTS, freshFor, KEEP_DAYS, restWords, splitOf, sumUp, told, type Look, type Split } from "./cents.ts";

const NOW = Date.parse("2027-01-10T18:05:00Z"), MIN = 60_000, iso = (min: number) => new Date(NOW + min * MIN).toISOString();
const near = (a: number, b: number, what = "") => assert.ok(Math.abs(a - b) < 1e-9, `${what} ${a} ${b}`);
const clip = (x: number) => Math.min(1, Math.max(0, Math.round(x * 1e4) / 1e4));
const bet = (p: number, bid: number | null, ask: number | null, over: Partial<CardIn> = {}): CardIn => ({
  kind: "nhl-spread-before", venue: "kalshi", id: "A", eventKey: "NHL|2027-01-10|BOS|FLA", eventDay: "2027-01-10", event: "Bruins at Panthers", what: { yes: "", no: "" }, pick: { yes: "YES", no: "NO" },
  chance: p, low: clip(p - 0.08), high: clip(p + 0.08), chanceAt: iso(-1), bid, ask, bidSize: 1e6, askSize: 1e6, feeRate: 0.07, priceAt: iso(-3), startsAt: iso(180), endsAt: iso(390), ...over });
const split = (x: CardIn) => splitOf(x) as Split;

test("one bet by hand, on each side", () => {
  // We say 50, the price is 39 to 41: 41 + 1.69 (fee) + 2 - 42 = 2.69 cents missing; half the gap 1, range 8, lead 10.
  const s = split(bet(0.5, 0.39, 0.41));
  assert.equal(s.side, "yes");
  for (const [k, v] of Object.entries({ missing: 0.02 + s.fee - 0.01, half: 0.01, room: 0.02, range: 0.08, lead: 0.1, yes: 0.1, shy: 0.1 })) near(s[k as "missing"], v, k);
  assert.ok(s.fee > 0.0165 && s.fee < 0.0175);
  const no = split(bet(0.5, 0.59, 0.61));
  assert.deepEqual([no.side, Math.round(no.price * 100)], ["no", 41]);
  near(no.missing, s.missing); near(no.lead, 0.1); near(no.yes, -0.1);
});

test("the five parts add up, and above zero is exactly 'too dear' in the card's own rule", () => {
  let dear = 0, cards = 0;
  for (const venue of ["kalshi", "polymarket"]) for (let p = 2; p <= 98; p += 3) for (let bid = 1; bid <= 97; bid += 2) for (const gap of [0, 1, 2, 5, 10, 11]) {
    const x = bet(p / 100, bid / 100, Math.round(bid + gap) / 100, { venue, feeRate: venue === "kalshi" ? 0.07 : 0.04 }), s = splitOf(x), r = cardOf(x, NOW), why = "why" in r ? r.why : "card";
    if (s === "oneSided" || s === "wide" || s === "extreme") { assert.equal(why, { oneSided: "noPrice", wide: "wide", extreme: "extreme" }[s]); continue; }
    near(s.missing, s.half + s.fee + s.room + s.range - s.lead);
    if (s.missing > 1e-9) { dear += 1; assert.equal(why, "tooDear", JSON.stringify([venue, p, bid, gap])); }
    else { cards += 1; assert.notEqual(why, "tooDear", JSON.stringify([venue, p, bid, gap])); }
  }
  assert.ok(dear > 1000 && cards > 1000);
});

test("sums are told as means in cents, and a bet that only the range keeps out is counted", () => {
  const k = addLook(null, [bet(0.5, 0.39, 0.41), bet(0.5, 0.49, 0.51, { id: "B" })], cardOf, NOW), row = k.days["2027-01-10"]["nhl-spread-before|kalshi|fresh"], t = told(row);
  assert.deepEqual([row.looks, row.events, t.bets, t.clearsTheCostsWithNoRange, t.parts.safetyRange, t.parts.roomOfTheRule, t.parts.lessOurLead, t.apartEitherWay], [1, 1, 2, 1, 8, 2, 5, 5]);
  const p = t.parts;
  assert.ok(Math.abs(t.missingCents! - (p.halfTheGap! + p.fee! + p.roomOfTheRule! + p.safetyRange! - p.lessOurLead!)) < 0.3);
  assert.equal(Object.values(t.missingUpTo).reduce((a, b) => a + b, 0), 2);
});

test("old prices stand apart, a bet out of time is not counted, one a day is one event however often it is seen", () => {
  const list = [bet(0.5, 0.39, 0.41), bet(0.5, 0.39, 0.41, { id: "OLD", priceAt: iso(-50) }), bet(0.5, 0.39, 0.41, { id: "LATE", startsAt: iso(5) }), bet(0.5, 0.39, null, { id: "ONE" }), bet(0.5, 0.3, 0.45, { id: "WIDE" })];
  let k = addLook(null, list, cardOf, NOW);
  k = addLook(k, list, cardOf, NOW + 30 * MIN);
  const d = k.days["2027-01-10"];
  // Half an hour on, a price of three minutes is thirty-three minutes old: still fresh for a card before a start.
  assert.deepEqual([d["nhl-spread-before|kalshi|fresh"].bets, d["nhl-spread-before|kalshi|fresh"].looks, d["nhl-spread-before|kalshi|fresh"].events, d["nhl-spread-before|kalshi|old"].bets], [2, 2, 1, 2]);
  assert.deepEqual(d["nhl-spread-before|kalshi|fresh"].out, { oneSided: 2, wide: 2, extreme: 0 });
  for (let i = 1; i <= KEEP_DAYS + 3; i += 1) k = addLook(k, [bet(0.5, 0.39, 0.41, { startsAt: iso(i * 1440 + 180), priceAt: iso(i * 1440), chanceAt: iso(i * 1440) })], cardOf, NOW + i * 1440 * MIN);
  assert.equal(Object.keys(k.days).length, KEEP_DAYS);
  assert.equal(Object.keys(k.open).length, 1, "only the newest day's events are kept by name");
  const many = addLook(null, Array.from({ length: EVENTS + 20 }, (_, i) => bet(0.5, 0.39, 0.41, { id: `${i}`, eventKey: `E${i}` })), cardOf, NOW);
  assert.equal(many.days["2027-01-10"]["nhl-spread-before|kalshi|fresh"].events, EVENTS);
  assert.ok(JSON.stringify(addLook(null, [], cardOf, NOW)).length < 60);
});

test("fresh: by the kind's own limit, and close enough to the score", () => {
  const live = { kind: "nhl-winner-live", scoreAt: iso(-2) };
  assert.deepEqual([freshFor(bet(0.5, 0.4, 0.5, { priceAt: iso(-45) }), NOW), freshFor(bet(0.5, 0.4, 0.5, { priceAt: iso(-46) }), NOW), freshFor(bet(0.5, 0.4, 0.5, { priceAt: null }), NOW)], [true, false, false]);
  assert.deepEqual([freshFor(bet(0.5, 0.4, 0.5, { ...live, priceAt: iso(-16) }), NOW), freshFor(bet(0.5, 0.4, 0.5, { ...live, priceAt: iso(-18) }), NOW), freshFor(bet(0.5, 0.4, 0.5, { ...live, priceAt: iso(-1), scoreAt: null }), NOW)], [true, false, true]);
});

test("the causes: the lead toward the home team, a game as one case", () => {
  const one = (event: string, p: number, toHome: 1 | -1, cause: string): Look => ({ venue: "kalshi", chance: p, low: clip(p - 0.08), high: clip(p + 0.08), bid: 0.49, ask: 0.51, feeRate: null, group: "g", event, age: 4, toHome, cause });
  const r = sumUp([one("1", 0.54, 1, "a"), one("1", 0.46, -1, "a"), one("1", 0.54, 1, "a"), one("2", 0.48, 1, "a"), one("3", 0.5, 1, "b"), { ...one("3", 0.5, 1, "b"), bid: null }]);
  assert.deepEqual(r.causes["g: a"], { bets: 4, events: 2, insideTheLimit: 0, missing: 9.8, towardHome: 1, apart: 3 });
  assert.deepEqual([r.groups.g.bets, r.groups.g.events, r.groups.g.leftOut.oneSided, r.groups.g.meanPriceAgeMinutes], [5, 3, 1, 4]);
});

test("who played the day before, from days alone", () => {
  const games = [{ day: "2027-01-08", home: "FLA", away: "BOS" }, { day: "2027-01-09", home: "NYR", away: "BOS" }, { day: "2027-01-10", home: "FLA", away: "NYR" }], g = (home: string, away: string) => restWords({ day: "2027-01-10", home, away }, games);
  assert.deepEqual([g("FLA", "BOS"), g("BOS", "FLA"), g("NYR", "BOS"), g("FLA", "FLA"), g("FLA", "SEA")], ["only the away team played the day before", "only the home team played the day before", "both played the day before", "neither played the day before", null]);
});

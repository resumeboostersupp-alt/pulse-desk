// card42: the days and bars are the register's own, a pace is said only from seven finished days, only days with such bets count, and
// no line says how a test is going.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hardWords } from "../kpm157/words.ts";
import { byDay, dayOf, KINDS, type KindId, type Part, type Season } from "./kinds.ts";
import { addDays, neededAWeek, paceOf, seasonDays, weightOf, type Count } from "./pace.ts";
import { ABOUT, ANSWERS, ENOUGH, HAPPENS, lineOf, nearest, OTHERS, OTHERS_ABOUT, paceWords, TITLE, whenView, type Held } from "./words.ts";

const read = (p: string) => JSON.parse(readFileSync(new URL(`../../../research/${p}`, import.meta.url), "utf8"));
const entries = read("register.json").entries as Array<{ id: string; judgeOn?: string | Record<string, string>; passRule?: string | Record<string, string>; parts?: Record<string, string> }>;
const YEAR: Season = [["01-01", "12-31", 1]], WINTER: Season = [["10-05", "04-15", 1], ["04-17", "06-15", 0.25]];
const part = (o: Partial<Part> = {}): Part => ({ part: "p", name: "p", units: 100, days: 20, on: "2027-07-01", by: "2027-06-15", ...o });
const count = (cases: number, days: number, first: string | null): Count => ({ cases, days, first });

test("every day and every number is the entry's own", () => {
  for (const k of KINDS) {
    const e = entries.find((x) => x.id === k.entry);
    assert.ok(e, k.entry);
    for (const p of k.parts) {
      const short = p.part.replace(/^(nfl|mlb)-/, ""), on = typeof e.judgeOn === "string" ? e.judgeOn : (e.judgeOn?.[short] ?? ""), rule = (typeof e.passRule === "string" ? e.passRule : (e.passRule?.games ?? "")).replace(/,/g, "");
      assert.ok(on.startsWith(p.on), `${k.id} ${p.part}: ${on}`);
      if (k.id !== "btc15") assert.ok(on.includes(p.by), `${k.id} ${p.part}: last day ${p.by}`);
      assert.match(rule, new RegExp(`\\b${p.units}\\b`), `${k.id}: ${p.units}`);
      assert.match(rule, new RegExp(`\\b${p.days} (?:closing )?days`), `${k.id}: ${p.days} days`);
      if (e.parts && k.sort === "cards") assert.ok(p.part in e.parts, p.part);
    }
    if (e.parts && k.sort === "cards") assert.equal(Object.keys(e.parts).length, k.parts.length, k.id);
  }
});

test("the stretches of the year are those card15 wrote down", () => {
  const assume = read("card15/assume.json").parts as Array<{ id: string; seasons: Season }>;
  for (const k of KINDS) { const a = assume.find((x) => x.id === k.id); if (a && k.id !== "nfl") assert.deepEqual(k.season, a.seasons, k.id); }
  // Football: 13 playoff games in five weeks are not the 16 a week of before. Taken as full days they would make a sound count look too slow until autumn.
  const nfl = KINDS.find((k) => k.id === "nfl")!, games = nfl.parts[0], seen = count(45, 20, "2026-12-31");
  assert.ok(seasonDays("2027-01-11", "2027-02-10", nfl.season) < 7);
  assert.equal(paceOf(games, seen, nfl.season, "2026-12-31", "2027-02-11").is, "enough");
});

test("days of season: over the new year, thinner in the playoffs, none in summer", () => {
  assert.deepEqual([weightOf("2026-12-31", WINTER), weightOf("2027-01-01", WINTER), weightOf("2027-04-16", WINTER), weightOf("2027-05-01", WINTER), weightOf("2027-08-01", WINTER)], [1, 1, 0, 0.25, 0]);
  assert.equal(seasonDays("2026-12-30", "2027-01-02", WINTER), 4);
  assert.equal(seasonDays("2027-06-14", "2027-07-14", WINTER), 0.5);
  assert.equal(addDays("2028-02-28", 1), "2028-02-29");
});

test("pace: too early before seven finished days, then a day or a plain no", () => {
  const p = part(), since = "2027-01-01", at = (c: Count, today: string, s: string | null = since, x = p) => paceOf(x, c, YEAR, s, today);
  assert.deepEqual(at(count(0, 0, null), "2027-01-05"), { is: "none", days: 5 });
  assert.equal(at(count(30, 7, "2027-01-01"), "2027-01-07").is, "early");
  const good = at(count(8, 8, "2027-01-01"), "2027-01-08");
  assert.deepEqual(good, { is: "enough", by: "2027-04-10", aWeek: 7 });
  const bad = at(count(2, 2, "2027-01-01"), "2027-01-08");
  assert.ok(bad.is === "short" && bad.likely < 100);
  assert.equal(at(count(0, 0, null), "2027-02-15").is, "short", "a month and a half with nothing is an answer");
  assert.equal(at(count(100, 20, "2027-01-01"), "2027-03-01").is, "enough");
  assert.notEqual(at(count(100, 19, "2027-01-01"), "2027-03-01").is, "due");
  assert.equal(at(count(99, 5, "2027-01-01"), "2027-06-10").is, "cannot", "15 more days do not fit into 6");
  assert.equal(at(count(0, 0, null), "2027-01-05", null).is, "off");
  assert.equal(at(count(500, 90, "2027-01-01"), "2027-07-01").is, "due");
  // The same count in a hockey season: the thin spring days are not taken for full ones.
  const spring = paceOf(p, count(55, 50, "2027-01-08"), WINTER, since, "2027-04-15");
  assert.ok(spring.is === "short" && spring.likely < 70);
  assert.equal(neededAWeek(p, count(100, 20, null), YEAR, "2027-03-01"), 0);
  assert.equal(neededAWeek(p, count(0, 0, null), YEAR, "2027-06-15"), null);
});

const parts = KINDS.flatMap((k) => k.parts.map((p) => p.part)), on = Object.fromEntries(KINDS.map((k) => [k.id, "2027-01-01"])) as Record<KindId, string>;
const held = (n: number): Held => ({ on, counts: Object.fromEntries(parts.map((p) => [p, count(n, Math.min(n, 15), n ? "2027-01-01" : null)])) });

test("one line a kind, in order of the day, and the first day is hockey's", () => {
  const v = whenView(held(3), "2027-01-20T12:00:00Z", "2027-01-20");
  assert.deepEqual(v.cards.map((l) => l.id), ["hockey", "coins", "weather", "nba", "lines"]);
  assert.deepEqual(v.others.map((l) => l.id), ["buys", "leans", "btc15", "mlb", "nfl"]);
  const days = byDay().map(dayOf);
  assert.deepEqual(days, [...days].sort());
  assert.match(v.lead, /^The next kind of card to be checked is Hockey, on July 1, 2027\. No card can say BET before that day\./);
  assert.match(whenView(held(3), "2027-07-02T12:00:00Z", "2027-07-02").lead, /^The next kind of card to be checked is Bitcoin and Ether, on January 8, 2028\. First in line/);
  assert.equal(v.cards[0].text, "4 bet types, each tested alone. Each needs 100 games on 20 or more days. The one with the largest count has 3 games so far. At this pace there will be too few on its day to tell anything.");
  assert.match(whenView(null, "2027-01-20T12:00:00Z", "2027-01-20").cards[0].text, /no fresh count/);
});

test("the part shown is the one with the most cases, whatever its name", () => {
  const h = held(1), k = KINDS[0];
  h.counts["total-live"] = count(9, 9, "2027-01-01");
  assert.equal(nearest(k, h).part, "total-live");
  assert.match(lineOf(k, h, "2027-01-03").text, /has 9 games so far\./);
});

test("easy words, and none that says how a test is going", () => {
  const all = [ABOUT, ENOUGH, HAPPENS, TITLE, OTHERS, OTHERS_ABOUT, ...ANSWERS.map((a) => `${a.name}. ${a.text}`)];
  for (const day of ["2026-12-31", "2027-01-20", "2027-06-14", "2027-08-01", "2030-01-01"]) for (const n of [0, 1, 3, 40, 5000]) {
    const v = whenView(held(n), `${day}T12:00:00Z`, day);
    all.push(v.lead, ...[...v.cards, ...v.others].map((l) => l.text));
  }
  all.push(...whenView({ on: {}, counts: {} }, "2027-01-20T12:00:00Z", "2027-01-20").cards.map((l) => l.text));
  for (const t of new Set(all)) {
    assert.deepEqual(hardWords(t), [], t);
    assert.doesNotMatch(t, /%|percent|so far so good|going well|looks good|promising|ahead|behind|winning so|losing so|came true|won so|lost so/i, t);
  }
  assert.equal(paceWords({ is: "short", aWeek: 1, likely: 3 }), "At this pace there will be too few on its day to tell anything.");
});

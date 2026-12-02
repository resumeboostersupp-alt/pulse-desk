import { test } from "node:test";
import assert from "node:assert/strict";
import {
  bestOfFive, buildTennisRead, easternWallToUtc, eloChance, findPlayer, isSinglesMatch, matchSides, normName, parseEloTable, scheduledStart, surfaceOf, toBestOfFive, tourOf,
} from "./tennis-elo.ts";
import type { OutsideQuestion } from "./types.ts";

// Trimmed from https://tennisabstract.com/reports/atp_elo_ratings.html and wta_elo_ratings.html (2026-12-01): the
// update line and a few whole rows each.
const ATP = "<p><i>Updated weekly(ish).  Last update: 2026-11-30</i><p>\n<table id=\"reportable\" class=\"tablesorter\"><tbody>\n<tr><td align=\"right\">1</td><td><a href=\"https://www.tennisabstract.com/cgi-bin/player.cgi?p=JannikSinner\">Jannik&nbsp;Sinner</a></td><td align=\"right\">24.8</td><td align=\"right\">2296.2</td><td></td><td align=\"right\">1</td><td align=\"right\">2233.7</td><td align=\"right\">1</td><td align=\"right\">2186.5</td><td align=\"right\">1</td><td align=\"right\">2100.1</td><td></td><td align=\"right\">2339.2</td><td align=\"right\">2026-05</td><td></td><td align=\"right\">2</td><td align=\"right\">-0.69</td></tr>\n<tr><td align=\"right\">2</td><td><a href=\"https://www.tennisabstract.com/cgi-bin/player.cgi?p=CarlosAlcaraz\">Carlos&nbsp;Alcaraz</a></td><td align=\"right\">23.5</td><td align=\"right\">2222.7</td><td></td><td align=\"right\">2</td><td align=\"right\">2174.0</td><td align=\"right\">2</td><td align=\"right\">2124.6</td><td align=\"right\">2</td><td align=\"right\">2052.2</td><td></td><td align=\"right\">2308.4</td><td align=\"right\">2026-03</td><td></td><td align=\"right\">3</td><td align=\"right\">-0.41</td></tr>\n<tr><td align=\"right\">3</td><td><a href=\"https://www.tennisabstract.com/cgi-bin/player.cgi?p=AlexanderZverev\">Alexander&nbsp;Zverev</a></td><td align=\"right\">29.5</td><td align=\"right\">2106.2</td><td></td><td align=\"right\">3</td><td align=\"right\">2049.2</td><td align=\"right\">3</td><td align=\"right\">2054.3</td><td align=\"right\">3</td><td align=\"right\">1953.2</td><td></td><td align=\"right\">2176.5</td><td align=\"right\">2022-01</td><td></td><td align=\"right\">1</td><td align=\"right\">1.10</td></tr>\n<tr><td align=\"right\">27</td><td><a href=\"https://www.tennisabstract.com/cgi-bin/player.cgi?p=FranciscoCerundolo\">Francisco&nbsp;Cerundolo</a></td><td align=\"right\">28.2</td><td align=\"right\">1858.4</td><td></td><td align=\"right\">30</td><td align=\"right\">1802.9</td><td align=\"right\">18</td><td align=\"right\">1832.0</td><td align=\"right\">28</td><td align=\"right\">1722.6</td><td></td><td align=\"right\">1961.6</td><td align=\"right\">2025-04</td><td></td><td align=\"right\">20</td><td align=\"right\">0.30</td></tr>\n<tr><td align=\"right\">62</td><td><a href=\"https://www.tennisabstract.com/cgi-bin/player.cgi?p=JuanManuelCerundolo\">Juan&nbsp;Manuel&nbsp;Cerundolo</a></td><td align=\"right\">24.9</td><td align=\"right\">1780.7</td><td></td><td align=\"right\">78</td><td align=\"right\">1704.2</td><td align=\"right\">37</td><td align=\"right\">1759.5</td><td align=\"right\">129</td><td align=\"right\">1559.6</td><td></td><td align=\"right\">1823.1</td><td align=\"right\">2026-08</td><td></td><td align=\"right\">54</td><td align=\"right\">0.14</td></tr>\n<tr><td align=\"right\">346</td><td><a href=\"https://www.tennisabstract.com/cgi-bin/player.cgi?p=RaduAlbot\">Radu&nbsp;Albot</a></td><td align=\"right\">36.8</td><td align=\"right\">1438.2</td><td></td><td align=\"right\">312</td><td align=\"right\">1415.0</td><td align=\"right\">290</td><td align=\"right\">1429.5</td><td align=\"right\">206</td><td align=\"right\">1488.0</td><td></td><td align=\"right\">1823.4</td><td align=\"right\">2019-05</td><td></td><td align=\"right\">613</td><td align=\"right\">-0.57</td></tr>\n<tr><td align=\"right\">462</td><td><a href=\"https://www.tennisabstract.com/cgi-bin/player.cgi?p=GeoffreyBlancaneaux\">Geoffrey&nbsp;Blancaneaux</a></td><td align=\"right\">28.2</td><td align=\"right\">1337.0</td><td></td><td align=\"right\">400</td><td align=\"right\">1343.9</td><td align=\"right\">430</td><td align=\"right\">1320.2</td><td align=\"right\">527</td><td align=\"right\">1296.5</td><td></td><td align=\"right\">1591.5</td><td align=\"right\">2023-05</td><td></td><td align=\"right\">459</td><td align=\"right\">0.01</td></tr>\n<tr><td align=\"right\">169</td><td><a href=\"https://www.tennisabstract.com/cgi-bin/player.cgi?p=NicolasJarry\">Nicolas&nbsp;Jarry</a></td><td align=\"right\">31.0</td><td align=\"right\">1605.5</td><td></td><td align=\"right\">174</td><td align=\"right\">1552.2</td><td align=\"right\">137</td><td align=\"right\">1593.7</td><td align=\"right\">91</td><td align=\"right\">1613.8</td><td></td><td align=\"right\">1903.0</td><td align=\"right\">2023-10</td><td></td><td align=\"right\">746</td><td align=\"right\">-1.48</td></tr>\n</tbody></table>";
const WTA = "<p><i>Updated weekly(ish).  Last update: 2026-11-30</i><p>\n<table id=\"reportable\" class=\"tablesorter\"><tbody>\n<tr><td align=\"right\">1</td><td><a href=\"https://www.tennisabstract.com/cgi-bin/wplayer.cgi?p=ElenaRybakina\">Elena&nbsp;Rybakina</a></td><td align=\"right\">27.3</td><td align=\"right\">2159.2</td><td></td><td align=\"right\">1</td><td align=\"right\">2143.1</td><td align=\"right\">4</td><td align=\"right\">2020.0</td><td align=\"right\">4</td><td align=\"right\">1902.3</td><td></td><td align=\"right\">2199.5</td><td align=\"right\">2026-04</td><td></td><td align=\"right\">1</td><td align=\"right\">0</td></tr>\n<tr><td align=\"right\">44</td><td><a href=\"https://www.tennisabstract.com/cgi-bin/wplayer.cgi?p=SonayKartal\">Sonay&nbsp;Kartal</a></td><td align=\"right\">24.9</td><td align=\"right\">1820.2</td><td></td><td align=\"right\">43</td><td align=\"right\">1776.8</td><td align=\"right\">140</td><td align=\"right\">1575.4</td><td align=\"right\">46</td><td align=\"right\">1660.1</td><td></td><td align=\"right\">1940.1</td><td align=\"right\">2026-10</td><td></td><td align=\"right\">53</td><td align=\"right\">-0.19</td></tr>\n<tr><td align=\"right\">105</td><td><a href=\"https://www.tennisabstract.com/cgi-bin/wplayer.cgi?p=GreetMinnen\">Greet&nbsp;Minnen</a></td><td align=\"right\">29.1</td><td align=\"right\">1702.7</td><td></td><td align=\"right\">114</td><td align=\"right\">1648.6</td><td align=\"right\">126</td><td align=\"right\">1598.2</td><td align=\"right\">50</td><td align=\"right\">1656.5</td><td></td><td align=\"right\">1795.8</td><td align=\"right\">2020-02</td><td></td><td align=\"right\">194</td><td align=\"right\">-0.61</td></tr>\n</tbody></table>";

const atp = parseEloTable(ATP, "atp");
const wta = parseEloTable(WTA, "wta");
const NOW = Date.parse("2026-12-02T01:00:00Z");

// The shape bet-detail gives a Polymarket tennis match: its title, one outcome (the first-named player).
const q = (over: Partial<OutsideQuestion> = {}): OutsideQuestion => ({
  venue: "polymarket", title: "Angers: Sonay Kartal vs Greet Minnen", category: "Sports", closesAt: "2026-12-09T09:00:00Z",
  rules: "This market refers to the tennis match between Sonay Kartal and Greet Minnen in the Angers, originally scheduled for December 2, 2026 at 4:00AM ET.\n\nThis market will resolve to 'Sonay Kartal' if Sonay Kartal advances against Greet Minnen.\n\nThe primary resolution source will be official WTA Challenger match statistics.",
  outcomes: [{ label: "Sonay Kartal", price: 0.645 }], ...over,
});

test("Elo tables parse with the update date and surface ratings", () => {
  assert.equal(atp.updated, "2026-11-30");
  assert.equal(atp.players.length, 8);
  const sinner = atp.players[0];
  assert.equal(sinner.name, "Jannik Sinner");
  assert.equal(sinner.elo, 2296.2);
  assert.equal(sinner.hard, 2233.7);
  assert.equal(sinner.clay, 2186.5);
  assert.equal(sinner.grass, 2100.1);
  assert.equal(wta.players.find((p) => p.name === "Sonay Kartal")?.rank, 44);
  assert.equal(sinner.tourRank, 2);
  assert.deepEqual(parseEloTable("<html></html>", "atp").players, []);
});

test("Elo arithmetic: Tennis Abstract's own examples, and best of five", () => {
  assert.ok(Math.abs(eloChance(1600, 1500) - 0.64) < 0.005);
  assert.ok(Math.abs(eloChance(1700, 1500) - 0.76) < 0.005);
  assert.ok(Math.abs(eloChance(1800, 1500) - 0.85) < 0.005);
  assert.equal(eloChance(1500, 1500), 0.5);
  assert.ok(Math.abs(toBestOfFive(0.5) - 0.5) < 1e-9);
  const p5 = toBestOfFive(0.64);
  assert.ok(p5 > 0.66 && p5 < 0.70, String(p5));
});

test("players are found by full name only, and same-surname brothers stay apart", () => {
  assert.equal(findPlayer("Francisco Cerundolo", atp)?.rank, 27);
  assert.equal(findPlayer("Juan Manuel Cerundolo", atp)?.rank, 62);
  assert.equal(findPlayer("Cerundolo", atp), null);
  assert.equal(findPlayer("F. Cerundolo", atp), null);
  assert.equal(findPlayer("JANNIK SINNER", atp)?.rank, 1);
  assert.equal(normName("Valentin Gonzalez-Galino"), "valentin gonzalez galino");
  assert.equal(normName("Novak Đoković"), "novak dokovic");
});

test("a Polymarket singles match reads both ratings and the implied chance, context only", () => {
  assert.deepEqual(matchSides(q().title), ["Sonay Kartal", "Greet Minnen"]);
  assert.equal(tourOf(q()), "wta");
  assert.ok(isSinglesMatch(q(), NOW));
  const a = findPlayer("Sonay Kartal", wta)!;
  const b = findPlayer("Greet Minnen", wta)!;
  const read = buildTennisRead({ q: q(), table: wta, a, b, surface: null, five: false, now: NOW });
  assert.equal(read.id, "tennis-elo");
  assert.equal(read.chance, undefined);
  assert.equal(read.chanceFor, undefined);
  const p = eloChance(a.elo, b.elo);
  assert.match(read.value, new RegExp(`Sonay Kartal wins about ${Math.round(p * 100)}% of the time`));
  assert.match(read.detail, /Polymarket prices Sonay Kartal at 64\.5¢/);
  assert.match(read.url, /^https:\/\/tennisabstract\.com\/reports\/wta_elo_ratings\.html$/);
  assert.equal(read.asOf, "2026-11-30T00:00:00.000Z");
  // A named surface switches to the surface ratings; a men's Grand Slam match goes to best of five.
  const slam = q({ title: "Wimbledon: Jannik Sinner vs Carlos Alcaraz", rules: "Men's singles match at Wimbledon, ATP, scheduled for July 12, 2027 at 9:00AM ET.", outcomes: [{ label: "Jannik Sinner", price: 0.6 }] });
  assert.equal(surfaceOf(slam.rules), "grass");
  assert.ok(bestOfFive(slam, "atp"));
  const s = findPlayer("Jannik Sinner", atp)!;
  const c = findPlayer("Carlos Alcaraz", atp)!;
  const r2 = buildTennisRead({ q: slam, table: atp, a: s, b: c, surface: "grass", five: true, now: NOW });
  assert.match(r2.detail, /grass-court ratings are used/);
  assert.match(r2.detail, /best of five/);
  assert.ok(!bestOfFive(q({ rules: "Wimbledon qualifying, ATP" }), "atp"));
  assert.ok(!bestOfFive(slam, "wta"));
});

test("the start time is read in New York time and a begun match is refused", () => {
  assert.equal(new Date(easternWallToUtc("2026-12-02", 4, 0)).toISOString(), "2026-12-02T09:00:00.000Z");
  assert.equal(new Date(easternWallToUtc("2026-07-12", 9, 0)).toISOString(), "2026-07-12T13:00:00.000Z");
  assert.equal(new Date(scheduledStart(q(), NOW)!).toISOString(), "2026-12-02T09:00:00.000Z");
  assert.equal(new Date(scheduledStart(q({ rules: "the tennis match between A B and C D, originally scheduled for December 1 at 12:00PM ET." }), NOW)!).toISOString(), "2026-12-01T17:00:00.000Z");
  assert.ok(!isSinglesMatch(q(), Date.parse("2026-12-02T09:30:00Z")));
  assert.ok(!isSinglesMatch(q({ rules: "This market refers to the tennis match between Sonay Kartal and Greet Minnen." }), NOW), "no date");
});

test("titles and shapes that must NOT match", () => {
  for (const t of [
    "Angers: Sonay Kartal vs Greet Minnen Set 1 Winner",
    "Set 1 Winner: Sonay Kartal vs Greet Minnen",
    "Trnava: Petr Brunclik vs Robin Catry Total Sets: O/U 2.5",
    "Chisinau 2 (Doubles): Bilozertsev/Melnic vs Planinsek/Prihodko",
    "2027 Men's Australian Open Winner",
    "Sinner vs Alcaraz",
    "Angers: Kartal vs Minnen: Games Handicap -3.5",
  ]) assert.equal(matchSides(t), null, t);
  assert.ok(!isSinglesMatch(q({ title: "Chisinau 2 (Doubles): Bilozertsev/Melnic vs Planinsek/Prihodko", rules: q().rules.replace("tennis match", "doubles tennis match") }), NOW));
  assert.ok(!isSinglesMatch(q({ rules: q().rules + " This market will resolve to Sonay Kartal if Sonay Kartal wins the first set." }), NOW));
  assert.ok(!isSinglesMatch(q({ title: "Panthers vs. Islanders", rules: "In the upcoming NHL game between Panthers and Islanders, scheduled for December 3, 2026" }), NOW));
  assert.equal(tourOf(q({ title: "Mixed: A B vs C D", rules: "ATP and WTA" })), null);
  assert.equal(tourOf(q({ title: "M15 Lima: Mateo Barreiros Reyes vs Mauricio Echazu", rules: "tennis match" })), "atp");
  // A player long away is flagged: Jarry's ATP ranking is far below his Elo ranking.
  const jarry = findPlayer("Nicolas Jarry", atp)!;
  const r3 = buildTennisRead({ q: q({ title: "Bogota 2: Nicolas Jarry vs Radu Albot", rules: "tennis match, ATP, scheduled for December 3, 2026 at 10:00AM ET" }), table: atp, a: jarry, b: findPlayer("Radu Albot", atp)!, surface: null, five: false, now: NOW });
  assert.match(r3.detail, /official ranking \(746\) is far below the rating's \(169\)/);
  assert.doesNotMatch(r3.detail, /Radu Albot's official ranking/);
  // A player missing from the table means no read: only one of these two is rated.
  assert.equal(findPlayer("Lincoln Battle", atp), null);
});

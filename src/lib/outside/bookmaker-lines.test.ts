import { test } from "node:test";
import assert from "node:assert/strict";
import { buildLineReads, cricketFormat, esportsGame, DRAWN_CRICKET, decimalOf, fairChances, fit, fullNamesInRules, matchTwoWay, parseCoupon, plainName, routeOf, titlePair, bovadaForms, type BovEvent, type Line } from "./bookmaker-lines.ts";
import { matchSoccerQuestion } from "./soccer-odds.ts";
import type { OutsideQuestion } from "./types.ts";

// Trimmed from www.bovada.lv/services/sports/event/coupon/events/A/description/<sport>?marketFilterId=def&preMatchOnly=true&lang=en
// on 2026-12-02 (ufc-mma, boxing, cricket, esports, soccer): a few events each, ids and unused fields left as served.
const UFC = JSON.parse(String.raw`[{"path":[{"description":"UFC Fight Night: Adesanya vs Magomedov","link":"/ufc-mma/ufc/ufc-fight-night-adesanya-magomedov"}],"events":[{"id":"34046798","description":"Bruno Silva vs Jafel Filho","type":"GAMEEVENT","link":"/ufc-mma/ufc/ufc-fight-night-adesanya-magomedov/bruno-silva-jafel-filho-202612051145","startTime":1796489100000,"live":false,"competitors":[{"id":"34046798-16714466","name":"Bruno Silva","home":true,"shortName":"B. Silva"},{"id":"34046798-16580591","name":"Jafel Filho","home":false,"shortName":"J. Filho"}],"displayGroups":[{"description":"Fight Odds","markets":[{"description":"Fight Winner","key":"2W-12","status":"O","period":{"description":"Bout","main":true,"live":false},"outcomes":[{"description":"Bruno Silva","status":"O","type":"H","price":{"american":"+110","decimal":"2.100"}},{"description":"Jafel Filho","status":"O","type":"A","price":{"american":"-130","decimal":"1.769230"}}]},{"description":"Main Total Rounds Over/Under","key":"2W-OU","status":"O","period":{"description":"Bout","main":true,"live":false},"outcomes":[{"description":"Over","status":"O","type":"O","price":{"handicap":"2.5","american":"-145","decimal":"1.690"}},{"description":"Under","status":"O","type":"U","price":{"handicap":"2.5","american":"+110","decimal":"2.100"}}]}]}]},{"id":"34042000","description":"Luke Riley vs Gabriel Santos","type":"GAMEEVENT","link":"/ufc-mma/ufc/ufc-fight-night-adesanya-magomedov/luke-riley-gabriel-santos-202612051615","startTime":1796505300000,"live":false,"competitors":[{"id":"34042000-16521058","name":"Luke Riley","home":true,"shortName":"L. Riley"},{"id":"34042000-16618652","name":"Gabriel Santos","home":false,"shortName":"G. Santos"}],"displayGroups":[{"description":"Fight Odds","markets":[{"description":"Fight Winner","key":"2W-12","status":"O","period":{"description":"Bout","main":true,"live":false},"outcomes":[{"description":"Luke Riley","status":"O","type":"H","price":{"american":"-130","decimal":"1.769230"}},{"description":"Gabriel Santos","status":"O","type":"A","price":{"american":"+110","decimal":"2.100"}}]},{"description":"Main Total Rounds Over/Under","key":"2W-OU","status":"O","period":{"description":"Bout","main":true,"live":false},"outcomes":[{"description":"Over","status":"O","type":"O","price":{"handicap":"2.5","american":"EVEN","decimal":"2.00"}},{"description":"Under","status":"O","type":"U","price":{"handicap":"2.5","american":"-130","decimal":"1.769230"}}]}]}]},{"id":"33423775","description":"Ian Machado Garry vs Yaroslav Amosov","type":"GAMEEVENT","link":"/ufc-mma/ufc/ufc-fight-night-adesanya-magomedov/ian-machado-garry-yaroslav-amosov-202612051645","startTime":1796507100000,"live":false,"competitors":[{"id":"33423775-16509835","name":"Ian Machado Garry","home":true,"shortName":"I. Garry"},{"id":"33423775-16528301","name":"Yaroslav Amosov","home":false,"shortName":"Y. Amosov"}],"displayGroups":[{"description":"Fight Odds","markets":[{"description":"Fight Winner","key":"2W-12","status":"O","period":{"description":"Bout","main":true,"live":false},"outcomes":[{"description":"Ian Machado Garry","status":"O","type":"H","price":{"american":"-165","decimal":"1.606061"}},{"description":"Yaroslav Amosov","status":"O","type":"A","price":{"american":"+140","decimal":"2.400"}}]},{"description":"Main Total Rounds Over/Under","key":"2W-OU","status":"O","period":{"description":"Bout","main":true,"live":false},"outcomes":[{"description":"Over","status":"O","type":"O","price":{"handicap":"4.5","american":"-220","decimal":"1.454545"}},{"description":"Under","status":"O","type":"U","price":{"handicap":"4.5","american":"+165","decimal":"2.650"}}]}]}]}]}]`);
const BOXING = JSON.parse(String.raw`[{"path":[{"description":"Elite Boxing","link":"/boxing/elite-boxing"}],"events":[{"id":"31371371","description":"Tyson Fury vs Anthony Joshua","type":"GAMEEVENT","link":"/boxing/elite-boxing/tyson-fury-anthony-joshua-202612112030","startTime":1797039000000,"live":false,"competitors":[{"id":"31371371-16503670","name":"Tyson Fury","home":true,"shortName":"T. Fury"},{"id":"31371371-16503180","name":"Anthony Joshua","home":false,"shortName":"A. Joshua"}],"displayGroups":[{"description":"Fight Odds","markets":[{"description":"To Win the Bout","key":"2W-12","status":"O","period":{"description":"Bout","main":true,"live":false},"outcomes":[{"description":"Tyson Fury","status":"O","type":"H","price":{"american":"-170","decimal":"1.588235"}},{"description":"Anthony Joshua","status":"O","type":"A","price":{"american":"+140","decimal":"2.400"}}]}]}]}]},{"path":[{"description":"Boxing Lines","link":"/boxing/boxing-lines"}],"events":[{"id":"32622196","description":"David Benavidez vs Michal Cieslak","type":"GAMEEVENT","link":"/boxing/boxing-lines/david-benavidez-michal-cieslak-202612052300","startTime":1796529600000,"live":false,"competitors":[{"id":"32622196-16516001","name":"David Benavidez","home":true,"shortName":"D. Benavidez"},{"id":"32622196-16524633","name":"Michal Cieslak","home":false,"shortName":"M. Cieslak"}],"displayGroups":[{"description":"Fight Odds","markets":[{"description":"To Win the Bout","key":"2W-12","status":"O","period":{"description":"Bout","main":true,"live":false},"outcomes":[{"description":"David Benavidez","status":"O","type":"H","price":{"american":"-2800","decimal":"1.035714"}},{"description":"Michal Cieslak","status":"O","type":"A","price":{"american":"+1100","decimal":"12.00"}}]}]}]}]}]`);
const CRICKET = JSON.parse(String.raw`[{"path":[{"description":"ODI's","link":"/cricket/international/odi-s"}],"events":[{"id":"34422406","description":"South Africa vs Bangladesh","type":"GAMEEVENT","link":"/cricket/international/odi-s/south-africa-bangladesh-202612040630","startTime":1796383800000,"live":false,"competitors":[{"id":"34422406-12388763","name":"South Africa","home":true,"shortName":"South Africa"},{"id":"34422406-12390021","name":"Bangladesh","home":false,"shortName":"Bangladesh"}],"displayGroups":[{"description":"Game Lines","markets":[{"description":"Moneyline","key":"2W-12","status":"O","period":{"description":"Match","main":true,"live":false},"outcomes":[{"description":"South Africa","status":"O","type":"H","price":{"american":"-700","decimal":"1.142857"}},{"description":"Bangladesh","status":"O","type":"A","price":{"american":"+475","decimal":"5.750"}}]}]}]}]},{"path":[{"description":"Test Matches","link":"/cricket/international/test-matches"}],"events":[{"id":"34320410","description":"Australia vs New Zealand","type":"GAMEEVENT","link":"/cricket/international/test-matches/australia-new-zealand-202612082120","startTime":1796782800000,"live":false,"competitors":[{"id":"34320410-12390652","name":"Australia","home":true,"shortName":"Australia"},{"id":"34320410-12390020","name":"New Zealand","home":false,"shortName":"New Zealand"}],"displayGroups":[{"description":"Game Lines","markets":[{"description":"3-Way Moneyline","key":"3W-1X2","status":"O","period":{"description":"Match","main":true,"live":false},"outcomes":[{"description":"Australia","status":"O","type":"H","price":{"american":"-157","decimal":"1.636943"}},{"description":"Draw","status":"O","type":"D","price":{"american":"+1100","decimal":"12.00"}},{"description":"New Zealand","status":"O","type":"A","price":{"american":"+169","decimal":"2.69"}}]},{"description":"Moneyline","key":"2W-12","status":"O","period":{"description":"Match","main":true,"live":false},"outcomes":[{"description":"Australia","status":"O","type":"H","price":{"american":"-200","decimal":"1.500"}},{"description":"New Zealand","status":"O","type":"A","price":{"american":"+150","decimal":"2.500"}}]}]}]}]},{"path":[{"description":"T20's Women","link":"/cricket/international/t20-s-women"}],"events":[{"id":"34385396","description":"India A W vs England A W","type":"GAMEEVENT","link":"/cricket/international/t20-s-women/india-a-w-england-a-w-202612030730","startTime":1796301000000,"live":false,"competitors":[{"id":"34385396-22462086","name":"India A W","home":true,"shortName":"India"},{"id":"34385396-22462085","name":"England A W","home":false,"shortName":"England"}],"displayGroups":[{"description":"Game Lines","markets":[{"description":"Moneyline","key":"2W-12","status":"O","period":{"description":"Match","main":true,"live":false},"outcomes":[{"description":"India A W","status":"O","type":"H","price":{"american":"-190","decimal":"1.526316"}},{"description":"England A W","status":"O","type":"A","price":{"american":"+145","decimal":"2.450"}}]}]}]}]},{"path":[{"description":"Big Bash Women","link":"/cricket/australia/big-bash-women"}],"events":[{"id":"34419995","description":"Perth Scorchers W vs Brisbane Heat W","type":"GAMEEVENT","link":"/cricket/australia/big-bash-women/perth-scorchers-w-brisbane-heat-w-202612030310","startTime":1796285400000,"live":false,"competitors":[{"id":"34419995-24170121","name":"Perth Scorchers W","home":true,"shortName":"Perth"},{"id":"34419995-24170120","name":"Brisbane Heat W","home":false,"shortName":"Brisbane"}],"displayGroups":[{"description":"Game Lines","markets":[{"description":"Moneyline","key":"2W-12","status":"O","period":{"description":"Match","main":true,"live":false},"outcomes":[{"description":"Perth Scorchers W","status":"O","type":"H","price":{"american":"-145","decimal":"1.690"}},{"description":"Brisbane Heat W","status":"O","type":"A","price":{"american":"+110","decimal":"2.100"}}]}]}]}]}]`);
const ESPORTS = JSON.parse(String.raw`[{"path":[{"description":"DreamLeague S30","link":"/esports/dota-2/dreamleague-s30"},{"description":"Dota 2","link":"/esports/dota-2"},{"description":"Esports","link":"/esports"}],"events":[{"id":"34362213","description":"Natus Vincere vs Yellow Submarine","type":"GAMEEVENT","link":"/esports/dota-2/dreamleague-s30/natus-vincere-yellow-submarine-202612021300","startTime":1796234400000,"live":false,"competitors":[{"id":"34362213-21731286","name":"Natus Vincere","home":true,"shortName":"Natus"},{"id":"34362213-11980162","name":"Yellow Submarine","home":false,"shortName":"Yellow"}],"displayGroups":[{"description":"Game Lines","markets":[{"description":"Moneyline","key":"2W-12","status":"O","period":{"description":"Game","main":true,"live":false},"outcomes":[{"description":"Natus Vincere","status":"O","type":"H","price":{"american":"-385","decimal":"1.260"}},{"description":"Yellow Submarine","status":"O","type":"A","price":{"american":"+265","decimal":"3.650"}}]},{"description":"Total","key":"2W-OU","status":"O","period":{"description":"Game","main":true,"live":false},"outcomes":[{"description":"Over","status":"O","type":"O","price":{"handicap":"2.5","american":"+115","decimal":"2.150"}},{"description":"Under","status":"O","type":"U","price":{"handicap":"2.5","american":"-150","decimal":"1.666667"}}]}]}]}]}]`);
const SOCCER = JSON.parse(String.raw`[{"path":[{"description":"MLS","link":"/soccer/north-america/united-states/mls"}],"events":[{"id":"34322605","description":"New England Revolution vs Philadelphia Union","type":"GAMEEVENT","link":"/soccer/north-america/united-states/mls/new-england-revolution-philadelphia-union-202612021900","startTime":1796256000000,"live":false,"competitors":[{"id":"34322605-16411637","name":"New England Revolution","home":true,"shortName":"New England"},{"id":"34322605-16411075","name":"Philadelphia Union","home":false,"shortName":"Philadelphia"}],"displayGroups":[{"description":"Game Lines","markets":[{"description":"3-Way Moneyline","key":"3W-1X2","status":"O","period":{"description":"Regulation Time","main":true,"live":false},"outcomes":[{"description":"New England Revolution","status":"O","type":"H","price":{"american":"+183","decimal":"2.83"}},{"description":"Philadelphia Union","status":"O","type":"A","price":{"american":"+146","decimal":"2.46"}},{"description":"Draw","status":"O","type":"D","price":{"american":"+230","decimal":"3.300"}}]},{"description":"Total","key":"2W-OU","status":"O","period":{"description":"Regulation Time","main":true,"live":false},"outcomes":[{"description":"Over","status":"O","type":"O","price":{"handicap":"2.5","american":"-105","decimal":"1.952381"}},{"description":"Under","status":"O","type":"U","price":{"handicap":"2.5","american":"-115","decimal":"1.870"}}]}]}]}]},{"path":[{"description":"UEFA Champions League","link":"/soccer/international-club/uefa-champions-league"}],"events":[{"id":"34181011","description":"Viking FK vs Feyenoord","type":"GAMEEVENT","link":"/soccer/international-club/uefa-champions-league/viking-fk-feyenoord-202612081245","startTime":1796751900000,"live":false,"competitors":[{"id":"34181011-16327591","name":"Viking FK","home":true,"shortName":"Viking"},{"id":"34181011-16424708","name":"Feyenoord","home":false,"shortName":"Feyenoord"}],"displayGroups":[{"description":"Game Lines","markets":[{"description":"3-Way Moneyline","key":"3W-1X2","status":"O","period":{"description":"Regulation Time","main":true,"live":false},"outcomes":[{"description":"Viking FK","status":"O","type":"H","price":{"american":"+175","decimal":"2.750"}},{"description":"Feyenoord","status":"O","type":"A","price":{"american":"+135","decimal":"2.350"}},{"description":"Draw","status":"O","type":"D","price":{"american":"+290","decimal":"3.900"}}]},{"description":"Total","key":"2W-OU","status":"O","period":{"description":"Regulation Time","main":true,"live":false},"outcomes":[{"description":"Over","status":"O","type":"O","price":{"handicap":"3.5","american":"-108","decimal":"1.9259"}},{"description":"Under","status":"O","type":"U","price":{"handicap":"3.5","american":"-112","decimal":"1.892857"}}]}]}]}]}]`);

const NOW = Date.parse("2026-12-02T14:00:00Z");
const ufc = parseCoupon(UFC);
const boxing = parseCoupon(BOXING);
const cricket = parseCoupon(CRICKET);
const esports = parseCoupon(ESPORTS);
const soccer = parseCoupon(SOCCER);
const fights = [...ufc, ...boxing];

// Polymarket questions as bet-detail shapes them (2026-12-02 gamma events): a two-named-sides market is one question
// titled "<event>: <market>" whose one outcome is the first side.
const AMOSOV_RULES = "This market will resolve to \"Yaroslav Amosov\" if Yaroslav Amosov is officially declared the winner of the fight against Ian Machado Garry at UFC Fight Night: Adesanya vs Magomedov, scheduled for December 5, 2026.\n\nIt will resolve to \"Ian Machado Garry\" if Ian Machado Garry is officially declared the winner.\n\nIf the fight is declared a draw or technical draw, ruled a No Contest, not scored, canceled, or postponed beyond December 19, 2026, this market will resolve \"50-50.\"";
const amosov = (over: Partial<OutsideQuestion> = {}): OutsideQuestion => ({
  venue: "polymarket", title: "UFC Fight Night: Yaroslav Amosov vs. Ian Machado Garry (Welterweight, Main Card): Yaroslav Amosov vs. Ian Machado Garry", category: "Sports",
  closesAt: "2026-12-06T04:59:59.999Z", rules: AMOSOV_RULES, outcomes: [{ label: "Yaroslav Amosov", price: 0.405 }], ...over,
});
const FURY_RULES = "This market will resolve to \"Fury\" if Tyson Fury is officially declared the winner of the fight against Anthony Joshua at Principality Stadium in Cardiff, Wales, scheduled for December 11, 2026. It will resolve to \"Joshua\" if Anthony Joshua is officially declared the winner.";
const fury: OutsideQuestion = { venue: "polymarket", title: "Zuffa Boxing Special Event: Fury vs. Joshua (Heavyweight, Main): Fury vs. Joshua", category: "Sports", closesAt: "2026-12-12T04:59:00Z", rules: FURY_RULES, outcomes: [{ label: "Fury", price: 0.6 }] };
const CRICKET_RULES = "In the upcoming Bangladesh Tour of South Africa ODIs cricket match between South Africa and Bangladesh, originally scheduled for Friday, December 4, 2026 at 6:30 AM ET (as of creation of the first market related to the event):\n\nDLS/DRS, over-rate penalties, forfeit/walkover, or any other on-field ruling that leads the competition to declare a winner are treated as ordinary wins.";
const saBan: OutsideQuestion = { venue: "polymarket", title: "Bangladesh Tour of South Africa ODIs: South Africa vs Bangladesh", category: "Sports", closesAt: "2026-12-11T11:30:00Z", rules: CRICKET_RULES, outcomes: [{ label: "South Africa", price: 0.83 }] };
const navi: OutsideQuestion = {
  venue: "polymarket", title: "Dota 2: Natus Vincere vs Yellow Submarine (BO3) - DreamLeague Group Stage: Match Winner", category: "Sports", closesAt: "2026-12-03T00:00:00Z",
  rules: "This market refers to the Dota 2 Round 1 match between Natus Vincere and Yellow Submarine in the DreamLeague Group Stage, initially scheduled for December 2, 2026 at 1:00 PM ET.", outcomes: [{ label: "Natus Vincere", price: 0.735 }],
};
const MLS_RULES = "In the upcoming MLS game between New England Revolution and Philadelphia Union, originally scheduled for Wednesday, December 2, 2026 at 7:00 PM ET (as of creation of the first market related to the event):\nIf New England Revolution wins, this market will resolve to \"Yes\".\nOtherwise, this market will resolve to \"No\".\nThis market refers only to the outcome within the first 90 minutes of regular play plus stoppage time.";
const mls: OutsideQuestion = {
  venue: "polymarket", title: "New England Revolution vs. Philadelphia Union", category: "Sports", closesAt: "2026-12-03T00:00:00Z", rules: MLS_RULES,
  outcomes: [{ label: "Philadelphia Union", price: 0.385 }, { label: "New England Revolution", price: 0.335 }, { label: "Draw (New England Revolution vs. Philadelphia Union)", price: 0.275 }],
};

test("the coupon parses: main winner lines only, spreads and totals left out", () => {
  const a = ufc.find((e) => /Amosov/.test(e.description)) as BovEvent;
  assert.ok(a);
  assert.equal(a.start, "2026-12-05T21:45:00.000Z");
  assert.equal(a.line2?.market, "Fight Winner");
  assert.equal(a.line3, null);
  assert.deepEqual(a.line2?.sides.map((s) => s.type), ["H", "A"]);
  const test3 = cricket.find((e) => /New Zealand/.test(e.description)) as BovEvent;
  assert.equal(test3.line3?.sides.length, 3);
  const ne = soccer.find((e) => /Philadelphia/.test(e.description)) as BovEvent;
  assert.equal(ne.line3?.period, "Regulation Time");
  assert.equal(ne.line2, null); // the goal spread ("2W-HCAP") is not a winner line
  assert.deepEqual(parseCoupon({}), []);
  assert.deepEqual(parseCoupon("<html>"), []);
  assert.ok(Math.abs((decimalOf({ american: "-170" }) ?? 0) - (1 + 100 / 170)) < 1e-12);
  assert.equal(decimalOf({ decimal: "2.400" }), 2.4);
  assert.equal(decimalOf(null), null);
});

test("margin removal scales the sides to add to one", () => {
  const f = fairChances([1.588235, 2.4]);
  assert.ok(f);
  assert.ok(Math.abs(f.chances[0] + f.chances[1] - 1) < 1e-12);
  assert.ok(Math.abs(f.chances[0] - 0.6018) < 0.0005);
  assert.equal(fairChances([2.1, 2.1]), null); // under 100%: not a bookmaker's book
});

test("routing: which list a question is read from", () => {
  assert.deepEqual(routeOf(amosov()), { sport: "fight", paths: ["ufc-mma"] });
  assert.deepEqual(routeOf(fury), { sport: "fight", paths: ["boxing"] });
  assert.deepEqual(routeOf({ ...fury, title: "David Benavidez vs. Michal Cieslak", rules: "This market will resolve to \"David Benavidez\" if David Benavidez is officially declared the winner of the fight against Michal Cieslak, scheduled for December 5, 2026." }), { sport: "fight", paths: ["ufc-mma", "boxing"] });
  assert.equal(routeOf(saBan)?.sport, "cricket");
  assert.equal(routeOf(navi)?.sport, "esports");
  assert.deepEqual(routeOf(mls), { sport: "soccer", paths: ["soccer/north-america"] });
  // ESPN's leagues and European domestic soccer are not read here.
  assert.equal(routeOf({ ...mls, rules: MLS_RULES.replace("MLS", "Premier League") }), null);
  assert.equal(routeOf({ ...amosov(), title: "Lakers vs. Celtics", rules: "In the upcoming NBA game, scheduled for December 2" }), null);
});

test("names: fighters by full name or surname, teams in full or with one added word", () => {
  assert.deepEqual(titlePair(amosov().title), ["Yaroslav Amosov", "Ian Machado Garry"]);
  assert.deepEqual(titlePair(navi.title), ["Natus Vincere", "Yellow Submarine"]);
  assert.equal(titlePair("UFC 335: A B vs. C D: E F vs. G H"), null);
  assert.equal(fit("Ian Machado Garry", "Ian Machado Garry", "fight"), "full");
  assert.equal(fit("Shara Magomedov", "Sharabutdin Magomedov", "fight"), "surname");
  assert.equal(fit("New South Wales Blues", "New South Wales", "cricket"), "near");
  assert.equal(fit("Perth Scorchers", "Perth Scorchers W", "cricket"), "full");
  assert.equal(plainName("India A W"), "india a");
  assert.equal(fit("India", "India A", "cricket"), null); // a national side is not its A team
  assert.equal(fit("Galatasaray", "Galatasaray Esports", "esports"), "full");
  assert.deepEqual(fullNamesInRules(FURY_RULES), { fury: "Tyson Fury", joshua: "Anthony Joshua" });
  assert.equal(cricketFormat("Bangladesh Tour of South Africa ODIs"), "odi");
  assert.equal(cricketFormat("Test Matches"), "test");
});

test("a UFC fight: one read for the market's first side, with Bovada's margin-free chance", () => {
  const hit = matchTwoWay(amosov(), fights, "fight", NOW);
  assert.ok(hit);
  assert.equal(hit.event.description, "Ian Machado Garry vs Yaroslav Amosov");
  const reads = buildLineReads({ q: amosov(), event: hit.event, line: hit.line, picks: hit.picks, sport: "fight", fetchedAt: NOW, now: NOW });
  assert.equal(reads.length, 1);
  const r = reads[0];
  assert.equal(r.id, "bovada-moneyline");
  assert.equal(r.chanceFor, "Yaroslav Amosov");
  assert.ok(r.chance != null && Math.abs(r.chance - 0.401) < 0.002);
  assert.match(r.method ?? "", /scaled to add up to 100% to remove the bookmaker's margin/);
  assert.match(r.detail, /One bookmaker's current line, read from the public data behind Bovada's own odds page/);
  assert.match(r.url, /^https:\/\/www\.bovada\.lv\/sports\/ufc-mma\//);
  // Boxing by surnames in the title, full names from the rules.
  const f = matchTwoWay(fury, fights, "fight", NOW);
  assert.equal(f?.event.description, "Tyson Fury vs Anthony Joshua");
  const fr = buildLineReads({ q: fury, event: (f as NonNullable<typeof f>).event, line: (f as NonNullable<typeof f>).line, picks: (f as NonNullable<typeof f>).picks, sport: "fight", fetchedAt: NOW, now: NOW });
  assert.equal(fr[0].chanceFor, "Fury");
  assert.ok(Math.abs((fr[0].chance ?? 0) - 0.6018) < 0.001);
});

test("cricket, esports and an MLS three-way match", () => {
  const c = matchTwoWay(saBan, cricket, "cricket", NOW);
  assert.equal(c?.event.description, "South Africa vs Bangladesh");
  const e = matchTwoWay(navi, esports, "esports", NOW);
  assert.equal(e?.event.description, "Natus Vincere vs Yellow Submarine");
  const fixtures = soccer.filter((x) => x.line3).map((x) => ({ id: x.id, kickoff: x.start, home: (x.line3 as Line).sides.find((s) => s.type === "H")?.name ?? "", away: (x.line3 as Line).sides.find((s) => s.type === "A")?.name ?? "", x }));
  const s = matchSoccerQuestion(mls, fixtures, NOW, bovadaForms);
  assert.ok(s);
  const line = s.fixture.x.line3 as Line;
  const picks = s.picks.map((p) => ({ label: p.label, sideIndex: line.sides.findIndex((z) => z.type === (p.side === "home" ? "H" : p.side === "away" ? "A" : "D")), price: p.price }));
  const reads = buildLineReads({ q: mls, event: s.fixture.x, line, picks, sport: "soccer", fetchedAt: NOW, now: NOW });
  assert.equal(reads.length, 3);
  assert.ok(Math.abs(reads.reduce((a, r) => a + (r.chance ?? 0), 0) - 1) < 1e-9);
  assert.match(reads[0].detail, /90 minutes/);
});

test("no chance within an hour of the start; nothing once it has started", () => {
  const hit = matchTwoWay(amosov(), fights, "fight", NOW);
  assert.ok(hit);
  const soon = Date.parse("2026-12-05T21:00:00Z");
  const reads = buildLineReads({ q: amosov(), event: hit.event, line: hit.line, picks: hit.picks, sport: "fight", fetchedAt: soon, now: soon });
  assert.equal(reads[0].chance, undefined);
  assert.equal(reads[0].chanceFor, undefined);
  assert.equal(matchTwoWay(amosov(), fights, "fight", Date.parse("2026-12-05T22:00:00Z")), null);
});

test("questions that must NOT match", () => {
  const none = (q: OutsideQuestion, events: BovEvent[], sport: "fight" | "cricket" | "esports") => assert.equal(matchTwoWay(q, events, sport, NOW), null, q.title);
  // Props on the same fight.
  none(amosov({ title: "UFC Fight Night: Yaroslav Amosov vs. Ian Machado Garry (Welterweight, Main Card): Fight to Go the Distance?", outcomes: [{ label: "Yes", price: 0.57 }] }), fights, "fight");
  none(amosov({ title: "UFC Fight Night: Yaroslav Amosov vs. Ian Machado Garry (Welterweight, Main Card): Amosov to win by KO/TKO?", outcomes: [{ label: "Yes", price: 0.25 }] }), fights, "fight");
  // A single game of an esports series, and the tournament winner.
  none({ ...navi, title: "Dota 2: Natus Vincere vs Yellow Submarine (BO3) - DreamLeague Group Stage: Game 1 Winner" }, esports, "esports");
  none({ ...navi, title: "PGL Major Singapore 2026: Winner", outcomes: [{ label: "FURIA", price: 0.2 }] }, esports, "esports");
  // The wrong date, and a one-day question against a Test match between other sides.
  none({ ...saBan, rules: CRICKET_RULES.replace("December 4", "December 6") }, cricket, "cricket");
  none({ ...saBan, title: "Australia Tour: Australia vs New Zealand T20", rules: "In the upcoming cricket match between Australia and New Zealand, originally scheduled for December 8, 2026", outcomes: [{ label: "Australia", price: 0.6 }] }, cricket, "cricket");
  // The women's match is not the men's, and an outcome naming neither side is refused.
  none({ ...saBan, title: "Big Bash League: Perth Scorchers vs Brisbane Heat", rules: "In the upcoming Big Bash League cricket match between Perth Scorchers and Brisbane Heat, originally scheduled for Thursday, December 3, 2026", outcomes: [{ label: "Perth Scorchers", price: 0.58 }] }, cricket, "cricket");
  none({ ...saBan, outcomes: [{ label: "Yes", price: 0.83 }] }, cricket, "cricket");
  // Two fighters who share a surname with the card's fighters but not a first name.
  none(amosov({ title: "UFC Fight Night: Bruno Santos vs. Luke Silva", rules: "scheduled for December 5, 2026", outcomes: [{ label: "Bruno Santos", price: 0.5 }] }), fights, "fight");
  const women = matchTwoWay({ ...saBan, title: "Big Bash League, Women: Perth Scorchers vs Brisbane Heat", rules: "In the upcoming Big Bash League, Women cricket match between Perth Scorchers and Brisbane Heat, originally scheduled for Thursday, December 3, 2026 at 3:10 AM ET", outcomes: [{ label: "Perth Scorchers", price: 0.585 }] }, cricket, "cricket", NOW);
  assert.equal(women?.event.description, "Perth Scorchers W vs Brisbane Heat W");
});

test("review: an esports question is matched only to an event of the same game, and never to a two-map series", () => {
  assert.equal(esportsGame("DreamLeague S30 / Dota 2 / Esports"), "dota");
  assert.equal(esportsGame("Series 16 / CCT Europe / Counter-Strike 2 / Esports"), "cs");
  assert.equal(esportsGame("Natus Vincere vs Yellow Submarine"), null);
  assert.equal(matchTwoWay(navi, esports, "esports", NOW)?.event.description, "Natus Vincere vs Yellow Submarine");
  // The same two teams in another game: the Dota line is not their Counter-Strike series.
  const cs = { ...navi, title: navi.title.replace("Dota 2", "Counter-Strike"), rules: navi.rules.replace("Dota 2", "Counter-Strike") };
  assert.equal(matchTwoWay(cs, esports, "esports", NOW), null);
  // No game named at all: refused.
  const bare = { ...navi, title: "Natus Vincere vs Yellow Submarine (BO3): Match Winner", rules: "Natus Vincere v Yellow Submarine, December 2, 2026." };
  assert.equal(matchTwoWay(bare, esports, "esports", NOW), null);
  const bo2 = { ...navi, title: navi.title.replace("BO3", "BO2") };
  assert.equal(matchTwoWay(bo2, esports, "esports", NOW), null);
});

test("review: cricket that can be drawn (Tests, Sheffield Shield) is never read against a two-way line", () => {
  assert.ok(DRAWN_CRICKET.test("Test Matches / International / Cricket"));
  assert.ok(DRAWN_CRICKET.test("Sheffield Shield / Australia / Cricket"));
  assert.ok(!DRAWN_CRICKET.test("ODI's / International / Cricket"));
  assert.ok(!DRAWN_CRICKET.test("Big Bash League / Cricket"));
  const test1: OutsideQuestion = { venue: "polymarket", title: "New Zealand Tour of Australia: Australia vs New Zealand", category: "Sports", closesAt: "2026-12-08T21:20:00Z", rules: "In the upcoming cricket match between Australia and New Zealand, scheduled for December 8, 2026.", outcomes: [{ label: "Australia", price: 0.6 }] };
  assert.equal(matchTwoWay(test1, cricket, "cricket", NOW), null);
  assert.equal(matchTwoWay({ ...test1, title: "1st Test: Australia vs New Zealand" }, cricket, "cricket", NOW), null);
  assert.equal(cricket.find((e) => e.description === "Australia vs New Zealand")?.threeWay, true);
});

test("review: a fighter's surname alone is not enough when the first names differ", () => {
  assert.equal(fit("Tommy Fury", "Tyson Fury", "fight"), null);
  assert.equal(fit("Fury", "Tyson Fury", "fight"), "surname");
  assert.equal(fit("Shara Magomedov", "Sharabutdin Magomedov", "fight"), "surname");
  const tommy: OutsideQuestion = { ...fury, title: "Fury vs. Joshua", rules: FURY_RULES.replace(/Tyson Fury/g, "Tommy Fury"), outcomes: [{ label: "Fury", price: 0.6 }] };
  assert.equal(matchTwoWay(tommy, fights, "fight", NOW), null);
});

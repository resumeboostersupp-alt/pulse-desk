import { test } from "node:test";
import assert from "node:assert/strict";
import { buildBoxRead, filmKey, matchBoxQuestion, pageUrl, parseMojoTable, parseMoneyRange } from "./box-office.ts";
import type { OutsideQuestion } from "./types.ts";

// Trimmed from boxofficemojo.com/year/2026/?grossesOption=calendarGrosses (2026-12-02): the header and the first 12
// rows, with class attributes, sort links and the distributor links' icons removed.
const CAL = "<table><tr><th><span title=\"Rank\">Rank</span></th><th><span title=\"Release\">Release</span> </th><th><span title=\"Genre\">Genre</span> </th><th><span title=\"Budget\">Budget</span> </th><th><span title=\"Running Time\">Running Time</span> </th><th><span title=\"Gross\">Gross</span></th><th><span title=\"Maximum Number of Theaters\">Maximum Number of Theaters</span></th><th><span title=\"Total Gross\">Total Gross</span></th><th><span title=\"Release Date\">Release Date</span></th><th><span title=\"Distributor\">Distributor</span> </th><th><span title=\"Estimated\">Estimated</span> </th></tr><tr><td>1</td><td><a href=\"/release/rl2299756545/\">Spider-Man: Brand New Day</a></td><td>-</td><td>-</td><td>-</td><td>$959,075,158</td><td>4,539</td><td>$959,075,158</td><td>Fri Jul 31</td><td>Sony Pictures Releasing</td><td>false</td></tr><tr><td>2</td><td><a href=\"/release/rl170295297/\">The Odyssey</a></td><td>-</td><td>-</td><td>-</td><td>$625,595,435</td><td>3,942</td><td>$625,595,435</td><td>Fri Jul 17</td><td>Universal Pictures</td><td>false</td></tr><tr><td>3</td><td><a href=\"/release/rl3344859137/\">Toy Story 5</a></td><td>-</td><td>-</td><td>-</td><td>$480,294,461</td><td>4,425</td><td>$480,294,461</td><td>Fri Jun 19</td><td>Walt Disney Studios Motion Pictures</td><td>false</td></tr><tr><td>4</td><td><a href=\"/release/rl3344662529/\">The Super Mario Galaxy Movie</a></td><td>-</td><td>-</td><td>-</td><td>$429,814,610</td><td>4,284</td><td>$429,814,610</td><td>Wed Apr 1</td><td>Universal Pictures</td><td>false</td></tr><tr><td>5</td><td><a href=\"/release/rl1246593025/\">Michael</a></td><td>-</td><td>-</td><td>-</td><td>$372,303,388</td><td>3,955</td><td>$372,303,388</td><td>Fri Apr 24</td><td>Lionsgate</td><td>false</td></tr><tr><td>6</td><td><a href=\"/release/rl1993768961/\">Project Hail Mary</a></td><td>-</td><td>-</td><td>-</td><td>$344,050,007</td><td>4,077</td><td>$344,050,007</td><td>Fri Mar 20</td><td>Amazon MGM Studios</td><td>false</td></tr><tr><td>7</td><td><a href=\"/release/rl1660846081/\">Obsession</a></td><td>-</td><td>-</td><td>-</td><td>$263,451,715</td><td>3,068</td><td>$263,451,715</td><td>Fri May 15</td><td>Focus Features</td><td>false</td></tr><tr><td>8</td><td><a href=\"/release/rl2490269697/\">The Hunger Games: Sunrise on the Reaping</a></td><td>-</td><td>-</td><td>-</td><td>$234,726,643</td><td>4,018</td><td>$234,726,643</td><td>Fri Nov 20</td><td>Lionsgate</td><td>false</td></tr><tr><td>9</td><td><a href=\"/release/rl365461505/\">The Devil Wears Prada 2</a></td><td>-</td><td>-</td><td>-</td><td>$220,556,651</td><td>4,200</td><td>$220,556,651</td><td>Fri May 1</td><td>Walt Disney Studios Motion Pictures</td><td>false</td></tr><tr><td>10</td><td><a href=\"/release/rl747929601/\">Backrooms</a></td><td>-</td><td>-</td><td>-</td><td>$197,523,513</td><td>3,565</td><td>$197,523,513</td><td>Fri May 29</td><td>A24</td><td>false</td></tr><tr><td>11</td><td><a href=\"/release/rl779714561/\">Minions & Monsters</a></td><td>-</td><td>-</td><td>-</td><td>$183,171,260</td><td>4,244</td><td>$183,171,260</td><td>Wed Jul 1</td><td>Universal Pictures</td><td>false</td></tr><tr><td>12</td><td><a href=\"/release/rl3294527489/\">Star Wars: The Mandalorian and Grogu</a></td><td>-</td><td>-</td><td>-</td><td>$177,730,060</td><td>4,300</td><td>$177,730,060</td><td>Fri May 22</td><td>Walt Disney Studios Motion Pictures</td><td>false</td></tr></table>";
// Trimmed from boxofficemojo.com/year/world/2026/ the same way: the header and the first 11 rows.
const WORLD = "<table><tr><th><span title=\"Rank\">Rank</span></th><th><span title=\"Release Group\">Release Group</span> </th><th><span title=\"Worldwide\">Worldwide</span></th><th><span title=\"Domestic\">Domestic</span></th><th><span title=\"%\">%</span></th><th><span title=\"International\">International</span></th><th><span title=\"%\">%</span></th></tr><tr><td>1</td><td><a href=\"/releasegroup/gr3277935365/\">Spider-Man: Brand New Day</a></td><td>$2,523,911,242</td><td>$959,075,158</td><td>38.0%</td><td>$1,564,836,084</td><td>62.0%</td></tr><tr><td>2</td><td><a href=\"/releasegroup/gr359027461/\">The Odyssey</a></td><td>$1,806,550,435</td><td>$625,595,435</td><td>34.6%</td><td>$1,180,955,000</td><td>65.4%</td></tr><tr><td>3</td><td><a href=\"/releasegroup/gr594236165/\">Toy Story 5</a></td><td>$1,149,323,273</td><td>$480,294,461</td><td>41.8%</td><td>$669,028,812</td><td>58.2%</td></tr><tr><td>4</td><td><a href=\"/releasegroup/gr3549843973/\">Michael</a></td><td>$1,028,703,388</td><td>$372,303,388</td><td>36.2%</td><td>$656,400,000</td><td>63.8%</td></tr><tr><td>5</td><td><a href=\"/releasegroup/gr513036805/\">The Super Mario Galaxy Movie</a></td><td>$1,012,633,975</td><td>$429,814,610</td><td>42.4%</td><td>$582,819,365</td><td>57.6%</td></tr><tr><td>6</td><td><a href=\"/releasegroup/gr3934212869/\">The Devil Wears Prada 2</a></td><td>$693,492,689</td><td>$220,556,651</td><td>31.8%</td><td>$472,936,038</td><td>68.2%</td></tr><tr><td>7</td><td><a href=\"/releasegroup/gr2625458949/\">Project Hail Mary</a></td><td>$685,052,245</td><td>$344,050,007</td><td>50.2%</td><td>$341,002,238</td><td>49.8%</td></tr><tr><td>8</td><td><a href=\"/releasegroup/gr3427357445/\">Pegasus 3</a></td><td>$656,479,450</td><td>$1,374,946</td><td>0.2%</td><td>$655,104,504</td><td>99.8%</td></tr><tr><td>9</td><td><a href=\"/releasegroup/gr3362673413/\">Minions & Monsters</a></td><td>$531,035,096</td><td>$183,171,260</td><td>34.5%</td><td>$347,863,836</td><td>65.5%</td></tr><tr><td>10</td><td><a href=\"/releasegroup/gr4050998021/\">Obsession</a></td><td>$524,581,360</td><td>$263,451,715</td><td>50.2%</td><td>$261,129,645</td><td>49.8%</td></tr><tr><td>11</td><td><a href=\"/releasegroup/gr1533563653/\">The Hunger Games: Sunrise on the Reaping</a></td><td>$422,226,643</td><td>$234,726,643</td><td>55.6%</td><td>$187,500,000</td><td>44.4%</td></tr></table>";

const NOW = Date.parse("2026-12-02T02:30:00Z");
const HIGHEST_RULES = "This market will resolve according to the title of the film with the highest 2026 gross according to the \"Gross\" column on https://www.boxofficemojo.com/year/2026/?grossesOption=calendarGrosses once data for December 31 is made available. Note: This market is about the movie's domestic calendar gross in 2026 - dates outside of 2026 will not count toward this movie's gross.";
const HG_RULES = "This market will resolve according to how much \"The Hunger Games: Sunrise on the Reaping\" box office will gross domestically from its opening (November 20, 2026) through December 31, 2026. This market will resolve as soon as a final (i.e., not studio estimates) cumulative figure through December 31, 2026 is available. The primary resolution source is the \"Total Gross\" figure for December 31, 2026 in the \"Daily Box Office Performance\" table on the \"Box Office\" tab of this movie's The Numbers (https://www.the-numbers.com/) page.";
const q = (over: Partial<OutsideQuestion>): OutsideQuestion => ({
  venue: "polymarket", title: "Highest grossing movie in 2026?", category: "Movies", closesAt: "2027-01-08T04:59:00Z", rules: HIGHEST_RULES,
  outcomes: [{ label: "Spider-Man: Brand New Day", price: 0.81 }, { label: "Avengers: Doomsday", price: 0.183 }, { label: "Wicked: For Good", price: 0.0005 }, { label: "Toy Story 5", price: 0.0005 }],
  ...over,
});

test("Box Office Mojo tables parse", () => {
  const cal = parseMojoTable(CAL);
  assert.equal(cal.length, 12);
  assert.deepEqual(cal[0], { rank: 1, title: "Spider-Man: Brand New Day", gross: 959075158, total: 959075158, worldwide: null, released: "Fri Jul 31", href: "/release/rl2299756545/" });
  assert.equal(cal.find((r) => r.title.startsWith("The Hunger Games"))?.total, 234726643);
  const world = parseMojoTable(WORLD);
  assert.equal(world.length, 11);
  assert.equal(world[1].worldwide, 1806550435);
  assert.equal(world[1].href, "/releasegroup/gr359027461/");
  assert.deepEqual(parseMojoTable("<html>Service Unavailable</html>"), []);
  assert.equal(filmKey("The Odyssey"), filmKey("Odyssey"));
  assert.equal(filmKey("Spider-Man: Brand New Day"), "spider man brand new day");
});

test("dollar ranges parse", () => {
  assert.deepEqual(parseMoneyRange("300-320M"), { lo: 300e6, hi: 320e6 });
  assert.deepEqual(parseMoneyRange("<300M"), { lo: 0, hi: 300e6 });
  assert.deepEqual(parseMoneyRange("400M+"), { lo: 400e6, hi: Infinity });
  assert.deepEqual(parseMoneyRange("8m-10m"), { lo: 8e6, hi: 10e6 });
  assert.equal(parseMoneyRange("By Jan 15"), null);
});

test("box office questions match", () => {
  assert.deepEqual(matchBoxQuestion(q({})), { kind: "leader", year: 2026, board: "domestic-calendar", place: 1 });
  assert.deepEqual((matchBoxQuestion(q({ title: "Highest grossing movie of 2026 worldwide?", rules: "Resolves to the top film on https://www.boxofficemojo.com/year/world/2026/ by worldwide gross." })) as { board: string }).board, "worldwide");
  assert.equal((matchBoxQuestion(q({ title: "Second highest grossing movie in 2026?" })) as { place: number }).place, 2);
  assert.deepEqual(matchBoxQuestion({ title: "\"The Hunger Games: Sunrise on the Reaping\" total domestic gross by December 31?", rules: HG_RULES }), { kind: "film-gross", year: 2026, film: "The Hunger Games: Sunrise on the Reaping" });
  assert.equal(pageUrl("domestic-calendar", 2026), "https://www.boxofficemojo.com/year/2026/?grossesOption=calendarGrosses");
});

test("questions that must not match", () => {
  for (const over of [
    { title: "Which movie has biggest opening weekend in 2026?", rules: "The Weekend Box Office Performance table on https://www.the-numbers.com/movies/year/2026 will be used." },
    { title: "\"Avengers: Doomsday\" Opening Weekend Box Office", rules: "Resolves on The Numbers; fallback boxofficemojo.com." },
    { title: "\"Avengers: Doomsday\" Rotten Tomatoes Score?", rules: "Resolves per rottentomatoes.com." },
    { title: "#1 Searched Movie on Google 2026?", rules: "Resolves per Google Year in Search." },
    { title: "Highest grossing movie in 2026?", rules: "Resolves per The Numbers' 2026 chart." },
    { title: "When will \"Avengers: Doomsday\" reach $1B domestic box office?", rules: HG_RULES },
    { title: "Oscars 2027: Best Picture Winner", rules: "Resolves per the Academy." },
  ]) assert.equal(matchBoxQuestion(over), null, over.title);
});

test("the leader read names the gap and the favourite not yet on the chart", () => {
  const read = buildBoxRead(q({}), matchBoxQuestion(q({}))!, parseMojoTable(CAL), NOW)!;
  assert.equal(read.id, "boxofficemojo-year");
  assert.equal(read.url, "https://www.boxofficemojo.com/year/2026/?grossesOption=calendarGrosses");
  assert.equal(read.value, "Spider-Man: Brand New Day, $959.1 million; $333.5 million ahead of The Odyssey");
  assert.match(read.detail, /Not on the chart's top 200, so not yet released or not yet reported: Avengers: Doomsday\./);
  assert.doesNotMatch(read.detail, /Wicked/, "an outcome priced under 2 cents is not listed");
  assert.equal(read.chance, undefined);
  const second = q({ title: "Second highest grossing movie in 2026?" });
  assert.match(buildBoxRead(second, matchBoxQuestion(second)!, parseMojoTable(CAL), NOW)!.value, /^The Odyssey, \$625\.6 million; .* ahead of Toy Story 5 and \$333\.5 million behind Spider-Man: Brand New Day$/);
  const world = q({ title: "Highest grossing movie of 2026 worldwide?", rules: "Resolves to the top film on https://www.boxofficemojo.com/year/world/2026/ by worldwide gross." });
  assert.match(buildBoxRead(world, matchBoxQuestion(world)!, parseMojoTable(WORLD), NOW)!.value, /^Spider-Man: Brand New Day, \$2\.52 billion; \$717\.4 million ahead of The Odyssey$/);
  assert.equal(buildBoxRead(q({}), matchBoxQuestion(q({}))!, parseMojoTable(CAL).slice(0, 5), NOW), null, "a short table is not trusted");
});

test("the film read gives the total so far and the range it is in", () => {
  const hg = { venue: "polymarket", title: "\"The Hunger Games: Sunrise on the Reaping\" total domestic gross by December 31?", category: "Movies", closesAt: "2027-01-01T04:59:00Z", rules: HG_RULES, outcomes: [{ label: "300-320M", price: 0.625 }, { label: "320-340M", price: 0.285 }, { label: "<300M", price: 0.0395 }, { label: "400M+", price: 0.0025 }] };
  const read = buildBoxRead(hg, matchBoxQuestion(hg)!, parseMojoTable(CAL), NOW)!;
  assert.equal(read.url, "https://www.boxofficemojo.com/release/rl2490269697/");
  assert.equal(read.value, "$234.7 million since it opened (Fri Nov 20)");
  assert.match(read.detail, /"<300M" range today/);
  assert.match(read.detail, /The Numbers/);
  assert.equal(read.chance, undefined);
});

test("review: a total-gross leader question leaves out last year's releases still earning this year", () => {
  const rows = parseMojoTable(CAL);
  // As on the live calendar page (2026-12-02): Zootopia 2 opened Nov 26, 2025; $90.2M of its gross is from 2026.
  // Its total is raised here past the leader to show it is left out of a total-gross ranking.
  rows.push({ rank: 22, title: "Zootopia 2", gross: 90227005, total: 1_000_000_000, worldwide: null, released: "Wed Nov 26", href: "/release/rl2303754241/" });
  const totalQ = q({ rules: "Resolves to the film with the highest domestic Total Gross among 2026 releases on https://www.boxofficemojo.com/year/2026/.", outcomes: [{ label: "Spider-Man: Brand New Day", price: 0.8 }, { label: "Zootopia 2", price: 0.05 }] });
  const m = matchBoxQuestion(totalQ)!;
  assert.deepEqual(m, { kind: "leader", year: 2026, board: "domestic-total", place: 1 });
  const read = buildBoxRead(totalQ, m, rows, NOW)!;
  assert.match(read.value, /^Spider-Man: Brand New Day, \$959\.1 million/);
  assert.doesNotMatch(read.detail, /not yet released.*Zootopia/, "a film on the page is not called unreleased");
  // The calendar-gross question still counts it, by its 2026 gross only.
  assert.match(buildBoxRead(q({}), matchBoxQuestion(q({}))!, rows, NOW)!.value, /^Spider-Man/);
});

test("review: more titles that must not match", () => {
  for (const title of [
    "Highest grossing animated movie in 2026?",
    "Will Avatar: Fire and Ash be the highest grossing movie of 2026?",
    "Highest grossing movie in 2026 opening weekend?",
    "\"Avengers: Doomsday\" worldwide gross by December 31?",
    "Highest grossing movie of all time by 2027?",
  ]) assert.equal(matchBoxQuestion({ title, rules: HIGHEST_RULES }), null, title);
});

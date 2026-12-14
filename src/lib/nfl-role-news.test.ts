// The role-v1 rules, parsing, the store's merge, the page's lists and the tests' arithmetic. No network.
//   node --experimental-strip-types --test src/lib/nfl-role-news.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  baselineOf,
  binomialP,
  chipFor,
  classifyRole,
  clusteredT,
  dueQueries,
  googleQueries,
  injuryKind,
  itemFromCbs,
  itemFromGoogle,
  matchPlayer,
  mergeItems,
  mulberry32,
  paraphrase,
  parseItemPage,
  parseSitemap,
  passes,
  signed,
  speakerOf,
  splitHeadline,
  teamCode,
  weekList,
  TEAMS,
  type RoleItem,
} from "./nfl-role-news.ts";

test("headlines split into team, player and claim; columns have no player", () => {
  assert.deepEqual(splitHeadline("Seahawks' Tory Horton: Set for bigger role per OC"), { team: "SEA", player: "Tory Horton", text: "Set for bigger role per OC" });
  assert.deepEqual(splitHeadline("49ers' George Kittle: Scores ninth TD in victory"), { team: "SF", player: "George Kittle", text: "Scores ninth TD in victory" });
  assert.deepEqual(splitHeadline("Titans' Fernando Carmona: Activated from IR, available for Week 13").team, "TEN");
  assert.deepEqual(splitHeadline("Daniel Jones: Could get backup nod for Atlanta in Week 14"), { team: null, player: "Daniel Jones", text: "Could get backup nod for Atlanta in Week 14" });
  assert.equal(splitHeadline("Week 13 Fantasy football injury update: Tee Higgins ruled out, Malik Nabers to start").player, null);
  assert.equal(splitHeadline("Browns&#039; Easton Mascarenas-Arnold: Moving into starting lineup").team, "CLE");
});

test("teams: nickname, full name and code; all 32", () => {
  assert.equal(TEAMS.length, 32);
  assert.equal(teamCode("Seattle Seahawks"), "SEA");
  assert.equal(teamCode("Rams"), "LA");
  assert.equal(teamCode("WAS"), "WAS");
  assert.equal(teamCode("Seattle"), null);
});

test("claims: bigger, smaller, new position, injury, and a recap of a played game is neutral", () => {
  const c = (t: string) => classifyRole(splitHeadline(t).text);
  assert.equal(c("Seahawks' Tory Horton: Set for bigger role per OC"), "bigger");
  assert.equal(c("Chiefs' Josh Downs: Expected to keep getting more involved"), "bigger");
  assert.equal(c("Browns' Easton Mascarenas-Arnold: Moving into starting lineup"), "bigger");
  assert.equal(c("Colts' Anthony Richardson: Will start rest of season"), "bigger");
  assert.equal(c("Giants' Theo Johnson: Healthy scratch vs. San Francisco"), "smaller");
  assert.equal(c("Patriots' Romeo Doubs: Workload expected to be managed Sunday"), "smaller");
  assert.equal(c("Bills' Keon Coleman: Inactive for Week 13 in coach's decision"), "smaller");
  assert.equal(c("Bears' Luther Burden: Moving to the slot full time"), "position");
  assert.equal(c("Falcons' Michael Penix: Ruled out for Week 14"), "injury");
  assert.equal(c("Lions' Jahmyr Gibbs: Day-to-day with ankle issue"), "injury");
  assert.equal(c("Lions' Jahmyr Gibbs: Piles up 125 yards, TD before exit"), "injury");
  assert.equal(c("Steelers' Jaylen Warren: Racks up 21 touches in Week 13"), "neutral");
  assert.equal(c("Packers' Josh Jacobs: Reclaims lead role in return"), "neutral");
  assert.equal(c("Lions' Jameson Williams: Limited to one catch in win"), "neutral");
  assert.equal(c("Cowboys' Kendre Miller: Elevated for MNF"), "neutral");
  assert.equal(c(""), "neutral");
});

test("injury kinds for the chip", () => {
  assert.equal(injuryKind("Ruled out for Week 14"), "out");
  assert.equal(injuryKind("Activated from injured reserve"), "returning");
  assert.equal(injuryKind("Day-to-day with ankle issue"), "limited");
});

test("speaker: a coach who says it beats the reporter who relays it; reporters and team moves apart", () => {
  // Sentences written for this test (no article text is kept in the repository).
  assert.equal(speakerOf("Offensive coordinator Pat Smith said Thursday that the rookie will see more snaps, a beat writer of the Daily Star reports.", null).speaker, "offensive coordinator");
  assert.equal(speakerOf("Coach Dan Jones told reporters Wednesday that the veteran remains the starter.", null).speaker, "head coach");
  assert.equal(speakerOf("Head coach Dan Jones indicated Monday the back will split work going forward.", null).speaker, "head coach");
  assert.equal(speakerOf("Running backs coach Al Brown noted the second-year back has earned a bigger share.", null).speaker, "position coach");
  assert.equal(speakerOf("General manager Kim Lee confirmed the receiver will return to the lineup.", null).speaker, "general manager");
  assert.equal(speakerOf("The receiver is expected to see an expanded role, Sam Doe of NFL Network reports.", null).speaker, "reporter");
  assert.equal(speakerOf("The team placed the tight end on injured reserve Tuesday.", null).speaker, "team");
  assert.equal(speakerOf("The back looked sharp in practice.", null).speaker, "unknown");
  assert.deepEqual(speakerOf(null, "Seahawks' Tory Horton: Set for bigger role per OC"), { speaker: "offensive coordinator", from: "headline" });
  assert.deepEqual(speakerOf(null, "Giants' Malik Nabers: More targets in the coming weeks?"), { speaker: "unknown", from: "none" });
  assert.equal(speakerOf(null, "Coach says rookie will start Sunday").speaker, "head coach");
});

test("the sitemap gives football items only, newest first; an item page gives its team and first paragraph", () => {
  const xml = `<urlset>
    <url><loc>https://www.cbssports.com/fantasy/football/news/a-b-set-for-bigger-role/</loc><news:news><news:publication_date>2026-12-05T15:39:40+00:00</news:publication_date><news:title>Seahawks&#039; A B: Set for bigger role per OC</news:title></news:news></url>
    <url><loc>https://www.cbssports.com/fantasy/basketball/news/x/</loc><news:news><news:publication_date>2026-12-06T15:39:40+00:00</news:publication_date><news:title>X: Y</news:title></news:news></url>
    <url><loc>https://www.cbssports.com/fantasy/football/news/c-d-ruled-out/</loc><news:news><news:publication_date>2026-12-06T10:00:00+00:00</news:publication_date><news:title>Bears&#039; C D: Ruled out</news:title></news:news></url>
  </urlset>`;
  const rows = parseSitemap(xml);
  assert.deepEqual(rows.map((r) => r.title), ["Bears' C D: Ruled out", "Seahawks' A B: Set for bigger role per OC"]);
  const html = `<script type="application/ld+json">{"@type":"NewsArticle","headline":"Seahawks' A B: Set for bigger role per OC","keywords":["Fantasy Football","Seattle Seahawks","A B"]}</script><article id="Article-body" class="Article-body"><div class="Article-bodyContent"><p>Offensive coordinator Pat Smith told reporters Friday that <a href="/x">B</a> will take on a bigger role, a writer of the Daily Star reports.</p><p>More.</p></div></article>`;
  const page = parseItemPage(html);
  assert.equal(page.team, "SEA");
  assert.match(page.firstParagraph!, /^Offensive coordinator Pat Smith told reporters Friday that B will take on/);
  assert.equal(speakerOf(page.firstParagraph, page.headline).speaker, "offensive coordinator");
});

const item = (over: Partial<RoleItem>): RoleItem => ({ ...itemFromCbs({ url: "https://www.cbssports.com/fantasy/football/news/x/", title: "Seahawks' Tory Horton: Set for bigger role per OC", published: "2026-12-05T15:39:40.000Z" }, "2026-12-05T16:00:00.000Z"), ...over });

test("items: a CBS row, a Google result naming one roster player, and the merge keeps one per link and drops neutral", () => {
  const it = item({});
  assert.equal(it.claim, "bigger");
  assert.equal(it.speaker, "offensive coordinator");
  assert.equal(it.key, "tory horton");
  assert.match(paraphrase(it), /offensive coordinator points to a bigger role/);
  const roster = [{ name: "Tory Horton", team: "SEA", pos: "WR" }, { name: "Cooper Kupp", team: "SEA", pos: "WR" }, { name: "Kenneth Walker III", team: "SEA", pos: "RB" }];
  const g = itemFromGoogle({ title: "Kubiak says Horton will get more snaps - Seattle Times", outlet: "Seattle Times", url: "https://example.com/a", date: "2026-12-06T12:00:00Z" }, "SEA", roster, "2026-12-06T13:00:00Z");
  assert.equal(g?.player, "Tory Horton");
  assert.equal(g?.claim, "bigger");
  assert.equal(itemFromGoogle({ title: "Seahawks depth chart notes", outlet: "x", url: "https://example.com/b", date: "2026-12-06T12:00:00Z" }, "SEA", roster, "2026-12-06T13:00:00Z"), null);
  assert.equal(matchPlayer("walker iii gets the start", roster, "SEA")?.name, "Kenneth Walker III");
  const neutral = item({ url: "https://www.cbssports.com/fantasy/football/news/n/", claim: "neutral" });
  const now = Date.parse("2026-12-07T00:00:00Z");
  const { items, added } = mergeItems([it], [it, neutral, g!], now);
  assert.equal(added.length, 1, "the Google copy is new; the same link and the neutral item are not");
  assert.equal(items.length, 2);
  const again = mergeItems(items, [{ ...g!, url: "https://example.com/c" }], now);
  assert.equal(again.added.length, 0, "a second outlet's copy of the same player, claim and day is dropped");
});

test("chips and the week list: newest first, a coach's word first on the same day, injuries only on chips", () => {
  const now = Date.parse("2026-12-07T12:00:00Z");
  const a = item({ url: "u1", speaker: "reporter", published: "2026-12-06T10:00:00.000Z" });
  const b = item({ url: "u2", speaker: "head coach", published: "2026-12-06T09:00:00.000Z" });
  const old = item({ url: "u3", published: "2026-11-20T09:00:00.000Z" });
  const inj = item({ url: "u4", claim: "injury", injury: "out", player: "Cooper Kupp", key: "cooper kupp", published: "2026-12-06T09:00:00.000Z" });
  assert.equal(chipFor([a, b, old], "Tory Horton", "SEA", now)?.url, "u2");
  assert.equal(chipFor([old], "Tory Horton", "SEA", now), null);
  assert.equal(chipFor([inj], "Cooper Kupp", "SEA", now)?.claim, "injury");
  const w = weekList([a, b, old, inj], now);
  assert.deepEqual(w.map((t) => [t.team, t.items.map((i) => i.url)]), [["SEA", ["u2"]]]);
});

test("searches: 32 fixed (one a team, media5), each due once a day, oldest first", () => {
  assert.equal(googleQueries().length, 32);
  const now = Date.parse("2026-12-07T12:00:00Z");
  const first = dueQueries({}, now, 2);
  assert.equal(first.length, 2);
  const last = Object.fromEntries(googleQueries().map((q) => [q.id, new Date(now - 3600_000).toISOString()]));
  last["SEA-role"] = new Date(now - 30 * 3600_000).toISOString();
  assert.deepEqual(dueQueries(last, now, 2).map((q) => q.id), ["SEA-role"]);
});

test("the tests' arithmetic: baseline, signed change, clustered t, exact binomial, seeded draws", () => {
  const games = [{ w: 1, snap: 0.2, opp: 2 }, { w: 2, snap: 0.3, opp: 3 }, { w: 3, snap: 0.4, opp: 4 }, { w: 4, snap: 0.9, opp: 9 }];
  assert.deepEqual(baselineOf(games, 4), { snap: (0.2 + 0.3 + 0.4) / 3, opp: 3, n: 3 });
  assert.equal(baselineOf(games, 2), null);
  assert.equal(signed("bigger", 0.5, 0.3).toFixed(2), "0.20");
  assert.equal(signed("smaller", 0.1, 0.3).toFixed(2), "0.20");
  const c = clusteredT([1, 1, -1, 3], ["a", "a", "b", "c"]);
  assert.equal(c.mean, 1);
  assert.equal(c.groups, 3);
  assert.ok(c.se! > 0);
  assert.equal(binomialP(5, 10).toFixed(4), "1.0000");
  assert.equal(binomialP(10, 10).toFixed(6), (2 / 1024).toFixed(6));
  assert.equal(binomialP(0, 0), 1);
  const r1 = mulberry32(20261207);
  const r2 = mulberry32(20261207);
  assert.equal(r1(), r2());
  assert.equal(passes(Array(80).fill(0.05).map((x, i) => x + (i % 2 ? 0.01 : -0.01)), Array(80).fill(0).map((_, i) => i % 10)), true);
  assert.equal(passes(Array(80).fill(0).map((_, i) => (i % 2 ? 0.05 : -0.05)), Array(80).fill(0).map((_, i) => i % 10)), false);
});

test("the hand-labelled set: at least 150 headlines, every label a known claim, and the held-out scores stay where they were", () => {
  const L = JSON.parse(readFileSync(new URL("../../research/nfl-role-news-labels.json", import.meta.url), "utf8")) as { items: Array<{ title: string; url: string; claim: string; sample: string }> };
  assert.ok(L.items.length >= 150, `${L.items.length} labelled`);
  const CLAIM: Record<string, string> = { b: "bigger", s: "smaller", i: "injury", p: "position", n: "neutral" };
  for (const r of L.items) assert.ok(CLAIM[r.claim], `${r.title}: ${r.claim}`);
  assert.equal(new Set(L.items.map((r) => r.url)).size, L.items.length, "one label per link");
  const held = L.items.filter((r) => parseInt(createHash("sha1").update(r.url).digest("hex").slice(0, 6), 16) % 10 < 3);
  const right = held.filter((r) => classifyRole(splitHeadline(r.title).text) === CLAIM[r.claim]).length;
  // A floor, not a target: the rules are frozen (role-v1); this fails if a change makes them worse on held-out headlines.
  assert.ok(right / held.length >= 0.85, `held-out accuracy ${(right / held.length).toFixed(3)}`);
});

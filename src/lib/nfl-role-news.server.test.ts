// The role-news collector, forward record, grading and page view against an in-memory Postgres with every migration
// applied, a fake CBS Sports host and a fake Google News search. No network.
//   node --experimental-strip-types --test src/lib/nfl-role-news.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { migratedDb } from "./test-pglite.ts";
import { FORWARD_KEY, REFUSALS_KEY, STORE_KEY, collectRoleNews, gradeRoleNews, gradeRow, loadRoleNewsView, type Fetch, type ForwardRow, type Schedule, type Search } from "./nfl-role-news.server.ts";
import type { PlayerUse, PropsUsage, WeekTuple } from "./outside/nflverse-props.ts";
import type { Sql } from "./db.ts";

const kv = async <T,>(sql: Sql, key: string): Promise<T | null> => {
  const [r] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return r ? ((typeof r.value === "string" ? JSON.parse(r.value) : r.value) as T) : null;
};
const put = (sql: Sql, key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value`;

const wk = (w: number, snap: number, tgt: number, car = 0): WeekTuple => [w, "OPP", snap, tgt, 0.1, car, 0, 0, 0, 0, 0, 0, 0, 0, 0];
const player = (name: string, team: string, pos: "RB" | "WR" | "TE", weeks: WeekTuple[]): PlayerUse => ({ id: name, name, team, pos, weeks, season: { games: weeks.length, snap: 0.4, tgt: 10, car: 0, air: 0, teamTgt: 100, teamCar: 0, teamAir: 0, rec: 0, recYds: 0, rushYds: 0, td: 0, att: 0, passYds: 0 } });
const usage = (extra: PlayerUse[] = []): PropsUsage => ({
  players: [
    player("Tory Horton", "SEA", "WR", [wk(10, 0.2, 2), wk(11, 0.1, 0), wk(12, 0.15, 1)]),
    player("Cooper Kupp", "SEA", "WR", [wk(10, 0.8, 6), wk(11, 0.85, 7), wk(12, 0.8, 6)]),
    player("A One", "KC", "WR", [wk(10, 0.15, 1), wk(11, 0.15, 1), wk(12, 0.15, 1)]),
    player("B Two", "BUF", "WR", [wk(10, 0.18, 1), wk(11, 0.16, 1), wk(12, 0.14, 1)]),
    player("C Three", "MIA", "WR", [wk(10, 0.12, 1), wk(11, 0.14, 1), wk(12, 0.16, 1)]),
    ...extra,
  ],
  defence: { throughWeek: 12, teams: 32, cells: {} },
});

const SITEMAP = `<?xml version="1.0"?><urlset>
<url><loc>https://www.cbssports.com/fantasy/football/news/seahawks-tory-horton-set-for-bigger-role-per-oc/</loc><news:news><news:publication_date>2026-12-08T15:39:40+00:00</news:publication_date><news:title>Seahawks&#039; Tory Horton: Set for bigger role per OC</news:title></news:news></url>
<url><loc>https://www.cbssports.com/fantasy/football/news/seahawks-cooper-kupp-ruled-out/</loc><news:news><news:publication_date>2026-12-08T14:00:00+00:00</news:publication_date><news:title>Seahawks&#039; Cooper Kupp: Ruled out for Week 14</news:title></news:news></url>
<url><loc>https://www.cbssports.com/fantasy/football/news/chiefs-a-one-two-catches-in-win/</loc><news:news><news:publication_date>2026-12-08T13:00:00+00:00</news:publication_date><news:title>Chiefs&#039; A One: Two catches in win</news:title></news:news></url>
</urlset>`;
const PAGE = `<html><script type="application/ld+json">{"@type":"NewsArticle","headline":"x","keywords":["Seattle Seahawks"]}</script><article id="Article-body" class="Article-body"><div class="Article-bodyContent"><p>Offensive coordinator Pat Smith told reporters Tuesday that Horton will take on a bigger role, a writer of the Daily Star reports.</p></div></article></html>`;
const rss = `<?xml version="1.0"?><rss><channel><item><title>Seahawks coach says Kupp will be limited - Wire</title><link>https://example.com/k</link><pubDate>${new Date("2026-12-08T12:00:00Z").toUTCString()}</pubDate><source url="https://example.com">Wire</source></item></channel></rss>`;

function fakeHost(answer: (url: string) => Response) {
  const asked: string[] = [];
  const f: Fetch = async (url) => {
    asked.push(url);
    return answer(url);
  };
  return { f, asked };
}
const schedule: () => Promise<Schedule> = async () => [{ id: "2026_14_SEA_LA", season: 2026, week: 13, kickoff: Date.parse("2026-12-11T01:15:00Z"), home: "LA", away: "SEA" }];

test("reads the sitemap, keeps role and injury items, reads the role item's page for the speaker, writes the forward row", async () => {
  const sql = await migratedDb();
  await put(sql, "nflverse-props", { season: 2026, week: 12, props: usage() });
  const now = Date.parse("2026-12-08T16:00:00Z");
  const host = fakeHost((url) => (url.endsWith(".xml") ? new Response(SITEMAP, { status: 200, headers: { "content-type": "text/xml" } }) : new Response(PAGE, { status: 200, headers: { "content-type": "text/html" } })));
  const searched: string[] = [];
  const search: Search = async (q) => {
    searched.push(q);
    return new Response(rss, { status: 200, headers: { "content-type": "application/xml" } });
  };
  const note = await collectRoleNews(sql, { now, budgetMs: 60_000, fetch: host.f, search, schedule, sleep: async () => {} });
  assert.match(note, /^nfl role news: 3 CBS headlines and 2 from 2 searches read, 2 new items, 1 page read, forward wrote 1/);
  assert.equal(searched.length, 2);
  assert.deepEqual(host.asked, ["https://www.cbssports.com/news-fantasy-sitemap.xml", "https://www.cbssports.com/fantasy/football/news/seahawks-tory-horton-set-for-bigger-role-per-oc/"]);
  const store = await kv<{ items: Array<{ title: string; claim: string; speaker: string; pageRead: boolean; pos: string | null }> }>(sql, STORE_KEY);
  const horton = store!.items.find((i) => i.title.includes("Horton"))!;
  assert.equal(horton.claim, "bigger");
  assert.equal(horton.speaker, "offensive coordinator");
  assert.equal(horton.pageRead, true);
  assert.equal(horton.pos, "WR");
  assert.ok(!store!.items.some((i) => i.title.includes("Two catches")), "a recap is not kept");
  const fwd = await kv<{ rows: ForwardRow[] }>(sql, FORWARD_KEY);
  assert.equal(fwd!.rows.length, 1);
  assert.equal(fwd!.rows[0].coach, true);
  assert.equal(fwd!.rows[0].week, 13);
  assert.ok(Math.abs(fwd!.rows[0].baseline!.snap - 0.15) < 1e-9);

  // A second run inside 30 minutes asks the sitemap nothing, and writes no row twice.
  const again = await collectRoleNews(sql, { now: now + 10 * 60_000, budgetMs: 60_000, fetch: host.f, search, schedule, sleep: async () => {} });
  assert.match(again, /forward: nothing new/);
  assert.equal(host.asked.length, 2);
});

test("a refusal pauses the host for good: no retry, no other client", async () => {
  const sql = await migratedDb();
  const now = Date.parse("2026-12-08T16:00:00Z");
  const host = fakeHost(() => new Response("<html>challenge</html>", { status: 429, headers: { "content-type": "text/html" } }));
  const note = await collectRoleNews(sql, { now, budgetMs: 60_000, fetch: host.f, search: async () => null, schedule, sleep: async () => {} });
  assert.match(note, /www\.cbssports\.com paused \(answered 429\)/);
  const refusals = await kv<Record<string, { status: number }>>(sql, REFUSALS_KEY);
  assert.equal(refusals!["www.cbssports.com"].status, 429);
  await collectRoleNews(sql, { now: now + 3 * 3600_000, budgetMs: 60_000, fetch: host.f, search: async () => null, schedule, sleep: async () => {} });
  assert.equal(host.asked.length, 1, "never asked again");
  // The shared Google News reader's pause is honoured, and this step's old "for good" entry for it is dropped.
  const sql2 = await migratedDb();
  await put(sql2, "nflverse-props", { season: 2026, week: 12, props: usage() });
  await put(sql2, REFUSALS_KEY, { "news.google.com": { status: 429, at: "2026-12-07T00:00:00Z", why: "answered 429" } });
  await put(sql2, "google-news-state", { pausedAt: "2026-12-08T15:00:00.000Z", pausedUntil: "2026-12-08T17:00:00.000Z", why: "answered 429" });
  let asked = 0;
  await collectRoleNews(sql2, { now, budgetMs: 60_000, fetch: fakeHost((url) => new Response(url.endsWith(".xml") ? SITEMAP : PAGE, { status: 200 })).f, search: async () => (asked++, null), schedule, sleep: async () => {} });
  assert.equal(asked, 0);
  assert.deepEqual(await kv(sql2, REFUSALS_KEY), {});
  await collectRoleNews(sql2, { now: now + 2 * 3600_000, budgetMs: 60_000, fetch: fakeHost((url) => new Response(url.endsWith(".xml") ? SITEMAP : PAGE, { status: 200 })).f, search: async () => (asked++, null), schedule, sleep: async () => {} });
  assert.equal(asked, 1, "asked when the shared pause ends; one held-back search ends the run's searching");
});

test("grading: his week against his baseline, beside similar players; the props page's prices joined; the view's tally", async () => {
  const sql = await migratedDb();
  await put(sql, "nflverse-props", { season: 2026, week: 12, props: usage() });
  const now = Date.parse("2026-12-08T16:00:00Z");
  const host = fakeHost((url) => (url.endsWith(".xml") ? new Response(SITEMAP, { status: 200 }) : new Response(PAGE, { status: 200 })));
  await collectRoleNews(sql, { now, budgetMs: 60_000, fetch: host.f, search: async () => null, schedule, sleep: async () => {} });
  assert.match(await gradeRoleNews(sql, now + 3600_000), /nothing due/);
  // Week 13 arrives: Horton jumps to 0.5; the three similar receivers stay near 0.15.
  const later = usage();
  const add = (name: string, snap: number, tgt: number) => later.players.find((p) => p.name === name)!.weeks.push(wk(13, snap, tgt));
  add("Tory Horton", 0.5, 5);
  add("Cooper Kupp", 0.8, 6);
  add("A One", 0.2, 1);
  add("B Two", 0.1, 1);
  add("C Three", 0.15, 1);
  await put(sql, "nflverse-props", { season: 2026, week: 13, props: later });
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail, graded_at, hit) values ('props-agree', 'g|recyds|tory horton', 'unit', now(), 0.4, ${JSON.stringify({ kickoff: "2026-12-11T01:15:00.000Z" })}::jsonb, now(), true)`;
  assert.match(await gradeRoleNews(sql, Date.parse("2026-12-12T12:00:00Z")), /1 graded/);
  const fwd = await kv<{ rows: ForwardRow[] }>(sql, FORWARD_KEY);
  const g = fwd!.rows[0].graded as { snap: number; controls: number; excessSnap: number; props: Array<{ mid: number; hit: boolean }> };
  assert.equal(g.snap, 0.5);
  assert.equal(g.controls, 3);
  assert.ok(Math.abs(g.excessSnap - (0.35 - (0.05 + -0.06 + 0.01) / 3)) < 1e-9);
  assert.deepEqual(g.props, [{ subject: "g|recyds|tory horton", mid: 0.4, hit: true }]);
  const view = await loadRoleNewsView(sql, now + 3600_000);
  assert.equal(view.forward.gradedCoach, 1);
  assert.equal(view.week[0].team, "SEA");
  assert.equal(view.week[0].items[0].usage?.throughWeek, 13);
  assert.equal(view.items.some((i) => i.claim === "injury"), true);
});

test("gradeRow: a player with no row in a week his team played counts 0; a team that did not play is not graded", () => {
  const u = usage();
  u.players.find((p) => p.name === "Cooper Kupp")!.weeks.push(wk(13, 0.8, 6));
  const row = { url: "u", version: "role-v1", player: "Tory Horton", key: "tory horton", team: "SEA", pos: "WR", claim: "smaller", speaker: "head coach", coach: true, source: "cbs", published: "", storedAt: "", writtenAt: "", gameId: "g", season: 2026, week: 13, kickoff: "2026-12-11T01:15:00.000Z", baseline: { snap: 0.15, opp: 1, n: 3, throughWeek: 12 } } as ForwardRow;
  const g = gradeRow(row, u, [])!;
  assert.equal(g.snap, 0);
  assert.equal(g.played, false);
  assert.ok(Math.abs(g.signedSnap! - 0.15) < 1e-9);
  assert.equal(gradeRow({ ...row, team: "KC", key: "a one" }, u, []), null);
});

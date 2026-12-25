// models2 (register 2026-12-25-models2-injury-report-pre-kickoff-read): the game day's one extra read of the injury
// report, 90 to 125 minutes before the day's first kickoff. Real nflverse rows (the NFL desk's fixtures), an in-memory
// Postgres and a fake GitHub; no network.
import { closeAfter } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { depthUrl, gamesUrl, injuriesUrl, loadNflCore, teamWeekUrl, type FetchLike } from "../nfl-data.server.ts";
import { preKickoffDue, reportChanges, PRE_KICKOFF_FROM_MS, PRE_KICKOFF_TO_MS } from "./pre-kickoff.ts";
import { reportReadOf } from "../nfl-injury.server.ts";

globalThis.fetch = (async (input: unknown) => {
  throw new Error(`no network in this test (asked ${String(input)})`);
}) as typeof fetch;

const fixture = (name: string) => readFileSync(new URL(`../__fixtures__/nfl-game-${name}.csv`, import.meta.url), "utf8");
const gz = (text: string) => new Response(new Blob([text]).stream().pipeThrough(new CompressionStream("gzip")), { headers: { "content-type": "application/octet-stream" } });
const MIN = 60_000;

function github(injuries: () => Response) {
  const asked: string[] = [];
  const files: Record<string, string> = { [gamesUrl()]: fixture("games"), [teamWeekUrl(2026)]: fixture("team-week"), [depthUrl(2026)]: fixture("depth") };
  const fetch: FetchLike = async (url) => {
    asked.push(url);
    if (url === injuriesUrl(2026)) return injuries();
    assert.ok(url.startsWith("https://github.com/nflverse/nflverse-data/releases/download/"), url);
    return files[url] != null ? gz(files[url]) : new Response("Not Found", { status: 404 });
  };
  return { fetch, asked };
}

async function memory() {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());`);
  const sql = Object.assign(
    async (strings: TemplateStringsArray, ...values: unknown[]) => {
      let text = strings[0];
      values.forEach((_, i) => (text += "$" + (i + 1) + strings[i + 1]));
      return (await pg.query(text, values)).rows;
    },
    { query: async (text: string, params: unknown[] = []) => (await pg.query(text, params)).rows },
  ) as never;
  return { sql, pg };
}

test("when the game day's read is due: the day's first kickoff only, 90 to 125 minutes ahead, once", () => {
  const k1 = Date.parse("2026-12-27T18:00:00Z"); // Sunday 1 pm in New York
  const k2 = Date.parse("2026-12-27T21:25:00Z");
  const k3 = Date.parse("2026-12-28T01:20:00Z"); // Sunday night game: still Sunday in New York
  const games = [{ kickoff: k2 }, { kickoff: k1 }, { kickoff: k3 }, { kickoff: null }];
  assert.equal(preKickoffDue(games, k1 - 100 * MIN, null), k1);
  assert.equal(preKickoffDue(games, k1 - PRE_KICKOFF_TO_MS, null), k1, "125 minutes ahead is in the span");
  assert.equal(preKickoffDue(games, k1 - PRE_KICKOFF_TO_MS - MIN, null), null, "too early");
  assert.equal(preKickoffDue(games, k1 - PRE_KICKOFF_FROM_MS, null), null, "90 minutes ahead is too late");
  assert.equal(preKickoffDue(games, k1 - 95 * MIN, k1 - 110 * MIN), null, "already read for this kickoff");
  assert.equal(preKickoffDue(games, k2 - 100 * MIN, k1 - 110 * MIN), null, "one read a game day: the later kickoffs of the day never ask");
  assert.equal(preKickoffDue(games, k3 - 100 * MIN, k1 - 110 * MIN), null, "the night game is the same New York day");
  assert.equal(preKickoffDue([{ kickoff: k1, played: true }, { kickoff: k2 }], k2 - 100 * MIN, null), null, "a played game earlier that day means the day's span has passed");
  assert.equal(preKickoffDue([], k1, null), null);
});

test("what changed between two reports counts each player once, both ways", () => {
  const r = (name: string, status: string, practice = "") => ({ id: "", name, team: "BAL", pos: "WR", week: 17, status, practice, injury: "" });
  assert.equal(reportChanges([r("A", "Questionable"), r("B", "")], [r("A", "Questionable"), r("B", "")]), 0);
  assert.equal(reportChanges([r("A", "Questionable"), r("B", "")], [r("A", "Out"), r("C", "Doubtful")]), 3);
  assert.equal(reportChanges(undefined, [r("A", "Out")]), 1);
});

test("the core loader's game-day read: one request for the injuries file alone, the report replaced, the injury step's turn cleared", async () => {
  const { sql, pg } = await memory();
  let injuries = fixture("injuries");
  const hub = github(() => gz(injuries));
  // A first read on a Saturday 2026-12-05 21:00Z, as the NFL desk's own test; its games include Sunday 2026-12-06.
  const t0 = Date.parse("2026-12-05T21:00:00Z");
  const v0 = await loadNflCore(t0, { sql, fetch: hub.fetch });
  const kick = Math.min(...v0.data!.matchups.filter((m) => !m.played && m.kickoff != null && m.kickoff > t0 + 6 * 3600_000).map((m) => m.kickoff!));
  assert.ok(Number.isFinite(kick));
  // Pretend the core was read 2 hours before the span (still fresh under its 6-hour keep).
  await pg.query(`update kv set value = jsonb_set(value, '{at}', to_jsonb($1::bigint)) where key = 'nfl-desk-core'`, [kick - 4 * 3600_000]);
  await pg.query(`insert into kv (key, value, at) values ('nfl-injury-turn', 'true'::jsonb, now())`);
  hub.asked.length = 0;
  // One player's status changes on the game-day file.
  const lines = injuries.split("\n");
  const at = lines.findIndex((l, i) => i > 0 && /,13,/.test(l) && l.split(",")[12] === "");
  const cells = lines[at].split(",");
  cells[12] = "Out";
  lines[at] = cells.join(",");
  injuries = lines.join("\n");

  const v = await loadNflCore(kick - 100 * MIN, { sql, fetch: hub.fetch });
  assert.deepEqual(hub.asked, [injuriesUrl(2026)], "one request, the injuries file alone");
  assert.equal(v.note, null);
  assert.ok(v.data!.report!.some((r) => r.name === cells[7] && r.status === "Out"), "the stored report is the new one");
  const stored = (await pg.query<{ value: { at: number; preKickoff: { at: number; kickoff: number; changed: number; week: number } } }>(`select value from kv where key = 'nfl-desk-core'`)).rows[0].value;
  assert.equal(stored.at, kick - 4 * 3600_000, "the core's own read time stays");
  assert.deepEqual([stored.preKickoff.kickoff, stored.preKickoff.changed, stored.preKickoff.week], [kick, 1, 13]);
  const turn = (await pg.query<{ old: boolean }>(`select at < now() - interval '55 minutes' as old from kv where key = 'nfl-injury-turn'`)).rows[0];
  assert.equal(turn.old, true, "the injury step may take its turn at once");
  assert.deepEqual(reportReadOf(stored as never), { kind: "pre-kickoff", at: kick - 100 * MIN });

  // Five minutes later: nothing more is asked.
  hub.asked.length = 0;
  await loadNflCore(kick - 95 * MIN, { sql, fetch: hub.fetch });
  assert.deepEqual(hub.asked, []);
});

test("a refusal on the game-day read pauses github.com for a day and keeps the report", async () => {
  const { sql, pg } = await memory();
  let refuse = false;
  const hub = github(() => (refuse ? new Response("no", { status: 429 }) : gz(fixture("injuries"))));
  const t0 = Date.parse("2026-12-05T21:00:00Z");
  const v0 = await loadNflCore(t0, { sql, fetch: hub.fetch });
  const before = v0.data!.report!.length;
  const kick = Math.min(...v0.data!.matchups.filter((m) => !m.played && m.kickoff != null && m.kickoff > t0 + 6 * 3600_000).map((m) => m.kickoff!));
  await pg.query(`update kv set value = jsonb_set(value, '{at}', to_jsonb($1::bigint)) where key = 'nfl-desk-core'`, [kick - 4 * 3600_000]);
  refuse = true;
  hub.asked.length = 0;
  const v = await loadNflCore(kick - 100 * MIN, { sql, fetch: hub.fetch });
  assert.deepEqual(hub.asked, [injuriesUrl(2026)], "one request, never a retry or another host");
  assert.match(v.note ?? "", /turned a request down just now \(answer 429\)/);
  assert.equal(v.data!.report!.length, before, "the report read before stays");
  const stored = (await pg.query<{ value: { pausedAt: number; preKickoff: { changed: number | null } } }>(`select value from kv where key = 'nfl-desk-core'`)).rows[0].value;
  assert.equal(stored.pausedAt, kick - 100 * MIN);
  assert.equal(stored.preKickoff.changed, null);
  assert.equal(reportReadOf(stored as never)?.kind, "core", "a failed game-day read is not the report's read");
  hub.asked.length = 0;
  await loadNflCore(kick - 95 * MIN, { sql, fetch: hub.fetch });
  assert.deepEqual(hub.asked, [], "paused: nothing more is asked");
});

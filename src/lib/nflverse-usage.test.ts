import { closeAfter } from "./test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { csvStream, normName, ngsUrl, parseCsv, readNflverseUsage, seasonFor, skillPos, snapsUrl, statsUrl, summarize, NflverseRefused, type FetchLike } from "./outside/nflverse-usage.ts";
import { loadNflverseUsage, USAGE_KEEP_MS } from "./nflverse-usage.server.ts";

// Real rows trimmed from the 2026 files read on 2026-12-02: Kansas City and the Rams, weeks 11 and 12.
const fixture = (name: string) => readFileSync(new URL(`./__fixtures__/nflverse-${name}.csv`, import.meta.url), "utf8");
const FILES: Record<string, string> = {
  [snapsUrl(2026)]: fixture("snaps"),
  [statsUrl(2026)]: fixture("stats-week"),
  [ngsUrl("receiving")]: fixture("ngs-receiving"),
  [ngsUrl("passing")]: fixture("ngs-passing"),
  [ngsUrl("rushing")]: fixture("ngs-rushing"),
};
const gz = (text: string) => new Response(new Blob([text]).stream().pipeThrough(new CompressionStream("gzip")));

/** A fake GitHub: serves the fixtures gzipped, as the real files are, and counts every request. */
function github(overrides: Record<string, () => Response | Promise<Response>> = {}) {
  const asked: string[] = [];
  const fetch: FetchLike = async (url, init) => {
    asked.push(url);
    assert.equal(init?.headers?.["User-Agent"], "PulseDesk/1.0 (personal research)");
    assert.ok(url.startsWith("https://github.com/nflverse/nflverse-data/releases/download/"), url);
    if (overrides[url]) return overrides[url]();
    return FILES[url] != null ? gz(FILES[url]) : new Response("Not Found", { status: 404 });
  };
  return { fetch, asked };
}

test("the CSV parser: quoted commas, doubled quotes, line breaks in quotes, CRLF, and any chunking", () => {
  const text = 'a,b,c\r\n1,"x, y",3\n"he said ""hi""","line\nbreak",\n\n"",last,"q"\nno,newline,"at end"';
  const want = [["a", "b", "c"], ["1", "x, y", "3"], ['he said "hi"', "line\nbreak", ""], ["", "last", "q"], ["no", "newline", "at end"]];
  assert.deepEqual(parseCsv(text), want);
  for (const size of [1, 2, 3, 7]) {
    const rows: string[][] = [];
    const p = csvStream((r) => rows.push(r));
    for (let i = 0; i < text.length; i += size) p.push(text.slice(i, i + size));
    p.end();
    assert.deepEqual(rows, want, `in chunks of ${size}`);
  }
  assert.deepEqual(parseCsv(""), []);
  assert.deepEqual(parseCsv('x,y"z\n'), [["x", 'y"z']], "a quote in the middle of a plain field is just a character");
  // The real statistics file quotes a picture address that holds commas.
  const stats = parseCsv(FILES[statsUrl(2026)]);
  assert.ok(stats.length > 20 && stats.every((r) => r.length === stats[0].length), "every real row has the header's width");
});

test("names, positions and the season", () => {
  assert.equal(normName("Marvin Mims Jr."), normName("Marvin Mims"));
  assert.equal(normName("Amon-Ra St. Brown"), "amon ra st brown");
  assert.equal(normName("Luther Burden III"), "luther burden");
  assert.deepEqual(["QB", "HB", "FB", "wr", "TE", "LB", "K", ""].map(skillPos), ["QB", "RB", "RB", "WR", "TE", null, null, null]);
  assert.equal(seasonFor(Date.parse("2026-12-02T12:00:00Z")), 2026);
  assert.equal(seasonFor(Date.parse("2027-02-10T12:00:00Z")), 2026);
  assert.equal(seasonFor(Date.parse("2027-09-01T12:00:00Z")), 2027);
});

test("the summary from the real rows: latest week beside the season, the snap change, Next Gen figures", async () => {
  const { fetch, asked } = github();
  const s = (await readNflverseUsage(2026, { fetch }))!;
  assert.equal(asked.length, 5);
  assert.deepEqual([s.season, s.week, s.snapWeek, s.teamsInWeek, s.leftOut.length], [2026, 12, 12, 2, 0]);
  assert.ok(s.players.every((p) => ["QB", "RB", "WR", "TE"].includes(p.pos)));
  const kelce = s.players.find((p) => p.name === "Travis Kelce")!;
  assert.deepEqual([kelce.team, kelce.pos, kelce.week.snaps, kelce.week.snapPct, kelce.week.targets, kelce.week.targetShare, kelce.week.airYards, kelce.week.receptions, kelce.week.recYards], ["KC", "TE", 42, 0.79, 7, 0.25, 100, 4, 71]);
  // Two weeks of rows in the fixture: the season line is their sum, the change is this week's share less last week's.
  assert.deepEqual([kelce.prevWeek, kelce.prevSnapPct, kelce.snapChange, kelce.season.games], [11, 0.72, 0.07, 2]);
  assert.ok(kelce.season.targets >= kelce.week.targets && kelce.season.snaps! > kelce.week.snaps!);
  assert.ok(kelce.season.targetShare! > 0 && kelce.season.targetShare! < 1);
  assert.equal(kelce.ngs?.separation, 2.7);
  assert.equal(kelce.ngs?.separationSeason, 3.79, "the season figure is this season's week-0 row, not last season's");
  const mahomes = s.players.find((p) => p.name === "Patrick Mahomes")!;
  assert.deepEqual([mahomes.week.passAtt, mahomes.week.passYards, mahomes.ngs?.timeToThrow, mahomes.ngs?.timeToThrowSeason], [29, 174, 2.94, 2.73]);
  const back = s.players.find((p) => p.name === "Emmett Johnson")!;
  assert.deepEqual([back.week.carries, back.week.rushYards, back.week.tds, back.ngs?.rushOverExpected], [17, 72, 1, 5.41]);
  // Nothing that would print badly.
  const text = JSON.stringify(s);
  assert.ok(!/NaN|undefined|Infinity/.test(text));
  assert.ok(text.length < 60_000, "compact");
  assert.ok(!text.includes("static.www.nfl.com"), "no raw columns are carried along");
});

test("two players with one name are not merged, and a player with snaps but no statistics still appears", () => {
  const stat = (id: string, name: string, team: string, week: number, targets: number) => ({ id, name, pos: "WR", team, week, targets, targetShare: null, carries: 0, airYards: 0, receptions: 0, recYards: 0, rushYards: 0, tds: 0, passAtt: 0, passYards: 0, passTds: 0 });
  const snap = (pfr: string, name: string, pos: string, team: string, week: number, snaps: number, pct: number) => ({ pfr, name, pos, team, week, snaps, pct });
  const s = summarize(2026, [
    snap("SmitA01", "Alex Smith", "WR", "AAA", 1, 30, 0.5), snap("SmitA01", "Alex Smith", "WR", "AAA", 2, 45, 0.75),
    snap("SmitA02", "Alex Smith", "WR", "BBB", 2, 12, 0.2),
    snap("BlocT01", "Tom Block", "TE", "AAA", 2, 40, 0.66), snap("LineO01", "Otto Line", "G", "AAA", 2, 60, 1),
  ], [stat("1", "Alex Smith", "AAA", 1, 4), stat("1", "Alex Smith", "AAA", 2, 6), stat("2", "Alex Smith", "BBB", 2, 2), stat("3", "Cal Other", "AAA", 2, 2)])!;
  const a = s.players.find((p) => p.id === "1")!;
  const b = s.players.find((p) => p.id === "2")!;
  assert.deepEqual([a.week.snapPct, a.prevSnapPct, a.snapChange, a.week.targetShare, a.season.targetShare, a.season.snapPct], [0.75, 0.5, 0.25, 0.75, 0.833, 0.625]);
  assert.deepEqual([b.week.snapPct, b.prevWeek, b.snapChange, b.week.targetShare], [0.2, null, null, 1]);
  const blocker = s.players.find((p) => p.name === "Tom Block")!;
  assert.deepEqual([blocker.pos, blocker.week.snapPct, blocker.week.targets, blocker.week.targetShare], ["TE", 0.66, 0, null]);
  assert.equal(s.players.find((p) => p.name === "Cal Other")!.week.snapPct, null, "no snap record: shown as missing, not as zero");
  assert.ok(!s.players.some((p) => p.name === "Otto Line"));
  assert.equal(summarize(2026, [], []), null);
});

test("a file that fails is left out and named; a missing season gives null; a refusal is thrown", async () => {
  const broken = github({ [ngsUrl("rushing")]: () => new Response("oops", { status: 500 }), [snapsUrl(2026)]: () => new Response("Not Found", { status: 404 }) });
  const s = (await readNflverseUsage(2026, { fetch: broken.fetch }))!;
  assert.equal(s.leftOut.length, 2);
  assert.match(s.leftOut.join(" | "), /Snap counts: no file for this season yet/);
  assert.match(s.leftOut.join(" | "), /rushing figures.*could not be read/);
  const kelce = s.players.find((p) => p.name === "Travis Kelce")!;
  assert.deepEqual([kelce.week.snapPct, kelce.snapChange, kelce.week.targets], [null, null, 7]);
  assert.equal(await readNflverseUsage(2031, { fetch: github().fetch }), null);
  await assert.rejects(readNflverseUsage(2026, { fetch: github({ [ngsUrl("passing")]: () => new Response("", { status: 429 }) }).fetch }), NflverseRefused);
  await assert.rejects(readNflverseUsage(2026, { fetch: github({ [statsUrl(2026)]: () => new Response("", { status: 403 }) }).fetch }), NflverseRefused);
  // A file slower than the budget: the Next Gen file is dropped, the rest is kept.
  const slow = github({ [ngsUrl("receiving")]: () => new Promise<Response>(() => undefined) });
  const hung: FetchLike = (url, init) => (url === ngsUrl("receiving") ? new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted")))) : slow.fetch(url, init));
  const partial = (await readNflverseUsage(2026, { fetch: hung, budgetMs: 300 }))!;
  assert.match(partial.leftOut.join(), /separation/);
  assert.equal(partial.players.find((p) => p.name === "Travis Kelce")!.ngs, undefined);
});

async function memory() {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec("create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());");
  const sql = (async (strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += "$" + (i + 1) + strings[i + 1]));
    return (await pg.query(text, values)).rows;
  }) as never;
  return { sql, pg };
}

test("the loader: one read every 12 hours, only the summary stored, a pause of a day after a refusal", async () => {
  const { sql, pg } = await memory();
  const now = Date.parse("2026-12-02T15:00:00Z");
  const hub = github();
  const v = await loadNflverseUsage(now, { sql, fetch: hub.fetch });
  assert.equal(v.summary?.week, 12);
  assert.equal(v.readAt, "2026-12-02T15:00:00.000Z");
  assert.equal(v.note, null);
  assert.equal(hub.asked.length, 5);
  const stored = (await pg.query<{ value: unknown }>("select value from kv where key = 'nflverse-usage'")).rows[0].value;
  const raw = JSON.stringify(stored);
  assert.ok(raw.length < 60_000 && !raw.includes("pfr_game_id") && !raw.includes("2026_12_"), "the stored value is the summary, not the CSV");
  await loadNflverseUsage(now + USAGE_KEEP_MS - 60_000, { sql, fetch: hub.fetch });
  assert.equal(hub.asked.length, 5, "kept 12 hours");
  // After 12 hours it reads again; GitHub refuses; the old summary stays and nothing is asked for a day.
  const refusing = github({ [statsUrl(2026)]: () => new Response("", { status: 429 }) });
  const later = now + USAGE_KEEP_MS + 60_000;
  const r = await loadNflverseUsage(later, { sql, fetch: refusing.fetch });
  assert.match(r.note ?? "", /turned a request down/);
  assert.equal(r.summary?.week, 12);
  assert.equal(r.readAt, "2026-12-02T15:00:00.000Z");
  const n = refusing.asked.length;
  const again = await loadNflverseUsage(later + 3600_000, { sql, fetch: refusing.fetch });
  assert.equal(refusing.asked.length, n, "no request while paused");
  assert.match(again.note ?? "", /not asking it again for a day/);
  await loadNflverseUsage(later + 25 * 3600_000, { sql, fetch: hub.fetch });
  assert.equal(hub.asked.length, 10, "asked again after a day");

  // A plain failure with nothing stored: a note, no summary, and no second try inside half an hour.
  const empty = await memory();
  const down = github({ [statsUrl(2026)]: () => new Response("", { status: 502 }) });
  const f = await loadNflverseUsage(now, { sql: empty.sql, fetch: down.fetch });
  assert.deepEqual([f.summary, f.readAt], [null, null]);
  assert.match(f.note ?? "", /could not be read/);
  const m = down.asked.length;
  await loadNflverseUsage(now + 600_000, { sql: empty.sql, fetch: down.fetch });
  assert.equal(down.asked.length, m);
});

// cause2: the reader of past minute prices and the count of story times, on a made-up feed and store. No request leaves here.
import { migratedDb } from "../test-pglite.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { DATASETS } from "../data-status/registry.ts";
import type { Sql } from "../db.ts";
import { nyToUtc } from "../halts.ts";
import { setSwitch } from "../history/switches.ts";
import { HOLD_KEY, OPTIONS_PAUSE_KEY, readKv, type Deps } from "./feed.server.ts";
import { at, NONE, unpack } from "./minute.ts";
import { enrollMinutes, MINUTES_HOLD_KEY, minutesPart, minutesStatus, readBars, runMinutes } from "./minutes.server.ts";
import { pack as packStories } from "./stories.ts";
import { pairsOf, storySpread } from "./story-clock.server.ts";

const NOW = Date.parse("2026-12-30T21:05:00Z"), KEYS = { id: "test-id", secret: "test-secret" }, FROM = "2026-10-14", TO = "2026-10-15";
const LIST = ["drawn 2026-10-14 2026-10-15 0 ABC,BRK.B", "seen 2026-10-14 2026-10-15 0 ABC", "moves 2025-03-10 2025-03-11 0 XYZ"].join("\n") + "\n";
const row = (day: string, hm: string, p: number) => ({ t: String(nyToUtc(day, `${hm}:00`)), o: p, h: p, l: p, c: p, v: 100, vw: p, n: 1 });
type Reply = { status?: number; bars?: Record<string, unknown[]>; next?: string | null; left?: number };
/** A made-up feed; its clock moves only when waited on. 777 is a price: it may never come out anywhere. */
function world(reply: (n: number, q: URL) => Reply) {
  let t = NOW; const asked: URL[] = [], times: number[] = [];
  const deps: Deps = { keys: KEYS, now: () => t, wait: async (ms) => { t += ms; }, fetch: (async (u: string, init: RequestInit) => {
    const q = new URL(u); asked.push(q); times.push(t); assert.equal(q.pathname, "/v2/stocks/bars"); assert.equal((init.headers as Record<string, string>)["APCA-API-KEY-ID"], KEYS.id); assert.ok(!u.includes("test-"));
    const r = reply(asked.length, q); if ((r.status ?? 200) !== 200) return new Response("no", { status: r.status });
    return Response.json({ bars: r.bars ?? full(q), next_page_token: r.next ?? null }, { headers: { "x-ratelimit-remaining": String(r.left ?? 190), "x-ratelimit-limit": "200" } });
  }) as unknown as typeof fetch };
  return { deps, asked, times, end: () => t + 170_000 };
}
const daysOf = (q: URL): [string, string] => [q.searchParams.get("start")!.slice(0, 10), q.searchParams.get("end")!.slice(0, 10)];
const full = (q: URL) => { const [a, b] = daysOf(q); return Object.fromEntries(q.searchParams.get("symbols")!.split(",").filter((s) => s !== "BRK.B").map((s) => [s, [row(a, "15:59", 777), row(b, "08:01", 777 * 1.1), row(b, "09:30", 777 * 1.2), row(b, "15:59", 777 * 1.2)]])); };
const started = async (on = true): Promise<Sql> => { const sql = await migratedDb(); await enrollMinutes(sql, LIST, true); if (on) await setSwitch(sql, "cause-minutes", true); return sql; };

test("the list: dry it counts and keeps nothing; a second sending adds nothing; closed years are refused whole", async () => {
  const sql = await migratedDb(), dry = await enrollMinutes(sql, LIST, false);
  assert.equal(dry.dry, true); assert.deepEqual(dry.all, { units: 3, stockDays: 4 }); assert.match(dry.sha256, /^[0-9a-f]{64}$/); assert.equal((await minutesStatus(sql, NOW)).lists.length, 0);
  await enrollMinutes(sql, LIST, true); assert.equal((await enrollMinutes(sql, LIST, true)).notYetOnTheList.units, 0);
  const s = await minutesStatus(sql, NOW); assert.equal(s.on, false); assert.equal(s.left, 3); assert.deepEqual(s.lists.map((l) => [l.list, l.units, l.stockDays]), [["drawn", 1, 2], ["seen", 1, 1], ["moves", 1, 1]]);
  await assert.rejects(enrollMinutes(sql, `${LIST}moves 2024-03-11 2024-03-12 0 XYZ\n`, true)); assert.equal((await minutesStatus(sql, NOW)).left, 3);
  await assert.rejects(sql`insert into cause_minutes (unit, list, ord, from_day, to_day, symbols) values ('x', 1, 1, '2026-12-01', '2026-12-02', '{A}')`, "the table itself refuses a day past 1 December");
});

test("off, without a key or held it asks nothing; on, it reads in order, two seconds apart, and keeps numbers only", async () => {
  const sql = await started(false), w = world(() => ({}));
  assert.match((await runMinutes(sql, w.end(), w.deps)).note, /built, off/); await setSwitch(sql, "cause-minutes", true);
  assert.match((await runMinutes(sql, w.end(), { ...w.deps, keys: null })).note, /no key/); assert.equal(w.asked.length, 0);
  await sql`insert into securities (security_id, kind, cik, first_seen, last_seen) values ('s1', 's', '77', '2020-01-01', '2026-12-14')`; await sql`insert into security_ids (security_id, scheme, value, valid_from) values ('s1', 'yahoo', 'BRK-B', '2020-01-01')`; await sql`insert into securities (security_id, kind, cik, first_seen, last_seen) values ('s2', 's', '78', '2020-01-01', '2026-12-14')`; await sql`insert into security_ids (security_id, scheme, value, valid_from) values ('s2', 'yahoo', 'ABC', '2020-01-01')`;
  const paper = (acc: string, cik: string, items: string, iso: string) => sql`insert into sec_filings (cik, accession, form, filed, accepted_at, accepted_raw, items) values (${cik}, ${acc}, '8-K', ${iso.slice(0, 10)}::date, ${iso}::timestamptz, ${iso}, ${items})`;
  await paper("a1", "78", "2.02,9.01", "2026-10-15T12:00:30.000Z"); await paper("a2", "78", "8.01", "2026-10-15T11:00:00.000Z"); await paper("a3", "78", "2.02", "2026-10-14T19:00:00.000Z"); await paper("a4", "78", "5.07", "2026-10-15T10:00:00.000Z");
  const r = await runMinutes(sql, w.end(), w.deps);
  assert.equal(r.done, 3); assert.equal(r.stockDays, 4); assert.equal(r.stopped, null); assert.equal(w.asked.length, 3); assert.ok(w.times.every((t, i) => !i || t - w.times[i - 1] >= 2000));
  assert.deepEqual(w.asked.map((q) => q.searchParams.get("symbols")), ["SPY,ABC,BRK.B", "SPY,ABC", "SPY,XYZ"]); assert.deepEqual(daysOf(w.asked[0]), [FROM, TO]);
  const raw = gunzipSync(await minutesPart(sql, "")).toString("utf8"), part = JSON.parse(raw) as { next: null; units: Array<{ unit: string; symbols: string[]; body: string }> }, u = part.units[0], [abc, brk] = unpack(Buffer.from(u.body, "base64"), 2);
  assert.equal(part.next, null); assert.equal(part.units.length, 3); assert.equal(abc[at.g], Math.round(Math.log(1.2) * 1e4)); assert.equal(abc[at.resultsX], 480, "the SEC's minute, New York"); assert.equal(abc[at.newsX], 420); assert.equal(abc[at.lastStart], 481); assert.equal(brk[0], 1); assert.equal(brk[at.g], NONE);
  const s = await minutesStatus(sql, NOW); assert.equal(s.left, 0); assert.equal(s.lists[0].usable, 1); assert.ok(s.bytes < s.roomBytes);
  for (const text of [raw, r.note, JSON.stringify(s)]) assert.doesNotMatch(text, /777|854|932|test-/);
  assert.match((await runMinutes(sql, w.end(), w.deps)).note, /nothing left/); assert.equal(w.asked.length, 3);
});

test("pages are joined; a unit cut short starts again; under half of the allowance ends the run", async () => {
  const sql = await started(), page = (n: number, q: URL): Reply => { const f = full(q); return n === 1 ? { bars: { SPY: f.SPY }, next: "p2" } : n === 2 ? { bars: { ABC: f.ABC.slice(0, 2) }, next: "p3" } : n === 3 ? { bars: { ABC: f.ABC.slice(2) }, left: 60 } : {}; };
  const cut = world((n, q) => (n < 3 ? page(n, q) : { status: 500 })), a = await runMinutes(sql, cut.end(), cut.deps); assert.equal(a.done, 0); assert.match(a.stopped ?? "", /without a usable answer/); assert.equal((await minutesStatus(sql, NOW)).left, 3);
  const w = world(page), b = await runMinutes(sql, w.end(), w.deps); assert.equal(b.done, 1); assert.equal(b.requests, 3); assert.match(b.stopped ?? "", /less than half/); assert.deepEqual(w.asked.map((q) => q.searchParams.get("page_token")), [null, "p2", "p3"]);
  const kept = JSON.parse(gunzipSync(await minutesPart(sql, "")).toString("utf8")).units[0]; assert.equal(unpack(Buffer.from(kept.body, "base64"), 2)[0][at.regular], 2, "both halves of the stock's day");
});

test("a refusal: 403 holds this reader only, 401 and 429 the whole key; a wrong request is set aside once; no time, no request", async () => {
  for (const [code, own] of [[403, true], [401, false], [429, false]] as const) {
    const sql = await started(), w = world(() => ({ status: code })), r = await runMinutes(sql, w.end(), w.deps);
    assert.equal(w.asked.length, 1, String(code)); assert.match(r.stopped ?? "", new RegExp(`refused \\(${code}\\)`)); assert.match((await runMinutes(sql, w.end(), w.deps)).note, /nothing is asked until|refused/); assert.equal(w.asked.length, 1);
    assert.equal((await readKv(sql, MINUTES_HOLD_KEY)) !== null, own); assert.equal((await readKv(sql, HOLD_KEY)) !== null || (await readKv(sql, OPTIONS_PAUSE_KEY)) !== null, !own);
  }
  const sql = await started(), w = world((n) => (n === 1 ? { status: 400 } : n === 2 ? { bars: { ABC: [] } } : {})), r = await runMinutes(sql, w.end(), w.deps), s = await minutesStatus(sql, NOW);
  assert.equal(r.done, 1); assert.deepEqual(s.lists.map((l) => l.aside), [1, 1, 0], "a wrong request, and a day without the market's own fund"); assert.equal(s.left, 0);
  const told = (JSON.parse(gunzipSync(await minutesPart(sql, "")).toString("utf8")).units as Array<{ why: string | null; body: string | null }>).map((u) => [u.body !== null, u.why !== null]); assert.deepEqual(told, [[false, true], [false, true], [true, false]]);
  const late = await started(), none = world(() => ({})); assert.match((await runMinutes(late, NOW + 20_000, none.deps)).stopped ?? "", /out of time/); assert.equal(none.asked.length, 0);
});

test("an answer of another shape is no answer", () => {
  assert.equal(readBars({}), null); assert.equal(readBars("x"), null); assert.equal(readBars({ bars: { A: 1 } }), null); assert.equal(readBars({ bars: null, next_page_token: null })?.bars.size, 0);
});

test("the Data status row counts a closed year in red", async () => {
  const s = DATASETS.find((x) => x.id === "cause-minutes")!, sql = await started(), checks = s.validity ?? []; assert.equal(checks[0].level, "red");
  for (const c of checks) assert.equal(Number((await sql.query<{ bad: number }>(c.sql, []))[0].bad), 0, c.id);
});

test("the story clock from the store: counts only, no headline; a story is laid beside the release with its words", async () => {
  const sql = await migratedDb(), T = Date.parse("2026-10-14T13:00:00Z") / 1000, words = "HIDDEN Acme Widgets reports record third quarter results today";
  const stories = Array.from({ length: 120 }, (_, i) => ({ id: i + 1, made: T + i * 1800 + 95, changed: T + i * 1800 + 95, h: i ? `HIDDEN other words ${i}` : words, t: ["ACME"], n: 1, src: "feed|site.example", talk: null as never }));
  await sql`insert into cause_news (unit, kind, from_at, to_at, stories, done, body) values ('u1', 'day', '2026-10-14T00:00Z', '2026-10-17T00:00Z', 120, true, decode(${packStories(stories).toString("base64")}, 'base64'))`;
  const text = await storySpread(sql), all = text.stories.all; assert.equal(all.n, 120); assert.equal(all.reading, "a batch"); assert.equal(all.fullest?.share, 1); assert.doesNotMatch(JSON.stringify(text), /HIDDEN|Acme/);
  const p = pairsOf([{ t: "ACME", at: T * 1000 - 20 * 60_000, title: words }], stories.map((s) => ({ at: s.made * 1000, h: s.h, t: s.t, site: "site.example" }))); assert.equal(p.length, 1); assert.ok(p[0].late > 21 && p[0].late < 22); assert.equal(p[0].sameDay, true);
});

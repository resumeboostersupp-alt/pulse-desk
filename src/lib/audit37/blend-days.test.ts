// audit37: the blend's own high and low are kept at each read, from the read the site already makes. Made-up bulletins,
// an in-memory Postgres with every migration, no network.
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { NbmStation } from "../outside/nbm-text.ts";
import { baselineOf, blendRows, BLEND_DAYS_ID, cycleOfKey, PAIR, type KeptRow } from "./blend-days.ts";

aliasImports();
const { keepBlendRows, loadNbmAndKeep } = await import("./blend-days.server.ts");
const { loadNbm, NBM_STATIONS, S3_JOBS } = await import("../sources3.server.ts");
const { dataUseFor } = await import("../sources4/catalog.ts");

const ST = [{ id: "KNYC", tz: "America/New_York" }, { id: "KLAX", tz: "America/Los_Angeles" }];
const HOUR = 3600_000;
const station = (id: string, cycle: string, hi: number, sd: number | null = 2, lo = 30): NbmStation => {
  const day = new Date(Date.parse(cycle) - (id === "KLAX" ? 8 : 5) * HOUR + 24 * HOUR).toISOString().slice(0, 10), after = new Date(Date.parse(day) + 24 * HOUR).toISOString().slice(0, 10);
  return { id, cycle, temps: [{ kind: "low", date: day, f: lo, sd: 1, validAt: "" }, { kind: "high", date: day, f: hi, sd, validAt: "" }, { kind: "high", date: after, f: 99, sd: 9, validAt: "" }] };
};
const key = (cycle: string) => `blend.${cycle.slice(0, 10).replace(/-/g, "")}/${cycle.slice(11, 13)}/text/blend_nbstx.t${cycle.slice(11, 13)}z`;

test("the next day's four figures and the bulletin's hour; an older block and a missing spread are not dressed up", () => {
  const c = "2027-01-05T13:00:00.000Z";
  assert.equal(cycleOfKey(key(c)), c);
  assert.equal(cycleOfKey("other"), null);
  const rows = blendRows({ key: key(c), stations: [station("KNYC", c, 41), station("KLAX", "2027-01-05T07:00:00.000Z", 66)] }, ST);
  assert.deepEqual(rows.map((r) => [r.spec.seriesId, r.reading.periodStart, r.reading.value]), [
    ["nbs:KNYC:low-txn-d1-1d", "2027-01-06", 30], ["nbs:KNYC:low-xnd-d1-1d", "2027-01-06", 1],
    ["nbs:KNYC:high-txn-d1-1d", "2027-01-06", 41], ["nbs:KNYC:high-xnd-d1-1d", "2027-01-06", 2], ["nbs:KNYC:cycle-d1-1d", "2027-01-06", 11],
  ], "KLAX kept an older block: nothing from it");
  const noSd = blendRows({ key: key(c), stations: [station("KNYC", c, 41, null)] }, ST).map((r) => r.spec.seriesId);
  assert.ok(!noSd.includes("nbs:KNYC:high-xnd-d1-1d") && !noSd.includes("nbs:KNYC:cycle-d1-1d"), "no spread: not zero, and not a whole read");
  // 03 UTC is still the evening before in the station's own time.
  const night = "2027-01-06T03:00:00.000Z";
  assert.deepEqual(blendRows({ key: key(night), stations: [{ ...station("KNYC", night, 41), temps: [{ kind: "high", date: "2027-01-06", f: 41, sd: 2, validAt: "" }, { kind: "low", date: "2027-01-06", f: 30, sd: 2, validAt: "" }] }] }, ST).find((r) => /cycle/.test(r.spec.seriesId))!.reading, { periodStart: "2027-01-06", value: -3 });
});

test("four reads a day: a changed figure is a new row, an unchanged one is not; the pairing takes the first of 13 to 18 UTC as it stood then", async () => {
  const sql = await migratedDb();
  const reads: Array<[string, number, number]> = [["2027-01-05T06:00:00.000Z", 39, 3], ["2027-01-05T12:00:00.000Z", 40, 2], ["2027-01-05T18:00:00.000Z", 40, 0], ["2027-01-06T00:00:00.000Z", 44, 1]];
  const wrote: number[] = [];
  for (const [c, hi, sd] of reads) wrote.push(await keepBlendRows(sql, blendRows({ key: key(c), stations: [station("KNYC", c, hi, sd)] }, ST), new Date(Date.parse(c) + 2.2 * HOUR).toISOString()));
  assert.deepEqual(wrote, [5, 3, 2, 3], "first all five; then only what changed, and always the hour");
  assert.equal(await keepBlendRows(sql, blendRows({ key: key(reads[3][0]), stations: [station("KNYC", reads[3][0], 44, 1)] }, ST), "2027-01-06T03:00:00.000Z"), 0, "the same bulletin again adds nothing");
  const rows = (await sql<{ series_id: string; known_at: Date; revision: number; value: number; prev_value: number | null }>`select series_id, known_at, revision, value, prev_value from observations where period_start = '2027-01-06'`);
  const kept: KeptRow[] = rows.map((r) => ({ seriesId: r.series_id, knownAt: new Date(r.known_at).toISOString(), revision: r.revision, value: r.value })).reverse();
  assert.deepEqual(baselineOf(kept, "KNYC", "high"), { f: 40, sd: 1, hour: 18 }, "the 12 UTC bulletin is too early, the spread of 0 counts as 1, and the later 44 is not seen");
  assert.equal(baselineOf(kept, "KLAX", "high"), null);
  assert.equal(baselineOf(kept.filter((r) => !(r.seriesId.includes("cycle") && r.value === 6)), "KNYC", "high"), null, "no bulletin of those hours: left out");
  assert.deepEqual(rows.filter((r) => r.series_id === "nbs:KNYC:high-txn-d1-1d").map((r) => [r.revision, r.value, r.prev_value]).sort(), [[0, 39, null], [1, 40, 39], [2, 44, 40]]);
  const [size] = await sql<{ b: number; n: number }>`select pg_total_relation_size('observations')::int as b, count(*)::int as n from observations`;
  assert.ok(size.n === 13);
});

test("the collector's job asks exactly what loadNbm asks, keeps the same copy, and writes only after a real read", async () => {
  const whole = readFileSync(new URL("../__fixtures__/sources3/nbs-KNYC-2026-12-08T12.txt", import.meta.url), "utf8");
  const block = whole.slice(0, whole.indexOf(" KNYG"));
  const now = Date.parse("2026-12-08T14:30:00Z");
  const file = [...new Set([...NBM_STATIONS, ...Array.from({ length: 300 }, (_, i) => `K${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(65 + Math.floor(i / 26))}X`)])].sort().map((id) => block.replace(/^ KNYC   /m, ` ${id.padEnd(6)} `)).join("");
  const host = () => {
    const asked: string[] = [];
    const fetch = (async (url: string, init?: RequestInit) => {
      const range = (init?.headers as Record<string, string>)?.Range ?? "";
      asked.push(`${url} ${range}`);
      if (/list-type=2/.test(url)) return /20261208%2F12%2F/.test(url) ? new Response(`<Contents><Key>blend.20261208/12/text/blend_nbstx.t12z</Key><Size>${file.length}</Size></Contents>`) : new Response("<ListBucketResult></ListBucketResult>");
      const [a, b] = /bytes=(\d+)-(\d+)/.exec(range)!.slice(1).map(Number);
      return new Response(file.slice(a, b + 1), { status: 206 });
    }) as never;
    return { asked, fetch };
  };
  const plain = await migratedDb(), keeps = await migratedDb(), one = host(), two = host();
  const a = await loadNbm({ sql: plain, fetch: one.fetch, now }), b = await loadNbmAndKeep({ sql: keeps, fetch: two.fetch, now });
  assert.ok(a.data && one.asked.length > 1);
  assert.deepEqual(two.asked, one.asked, "no request more, none different");
  assert.deepEqual(b, a, "the page's copy is the same");
  const count = async (sql: typeof keeps) => Number((await sql<{ n: number }>`select count(*)::int as n from observations where series_id like 'nbs:%'`)[0].n);
  assert.equal(await count(plain), 0);
  assert.equal(await count(keeps), b.data!.stations.length * 5);
  await keeps`delete from observations`;
  await loadNbmAndKeep({ sql: keeps, fetch: two.fetch, now: now + HOUR, storeOnly: true });
  await loadNbmAndKeep({ sql: keeps, fetch: two.fetch, now: now + HOUR });
  assert.equal(await count(keeps), 0, "a page view or a copy still fresh writes nothing");
  await keeps.query("drop table observations");
  const c = await loadNbmAndKeep({ sql: keeps, fetch: host().fetch, now: now + 7 * HOUR });
  assert.ok(c.data, "a store that cannot be written never costs the read");
});

test("the entry's words are the code's", () => {
  const entries = (JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Array<Record<string, unknown>> }).entries;
  const e = entries.find((x) => x.id === BLEND_DAYS_ID)!;
  const pairing = String(e.pairing);
  assert.ok(pairing.includes("20:30 UTC") && PAIR.percentilesAt.startsWith("20:30"));
  assert.ok(pairing.includes("13, 14, 15, 16, 17 or 18 UTC") && PAIR.fromHour === 13 && PAIR.toHour === 18);
  assert.equal(dataUseFor("nbs:KNYC:high-txn-d1-1d")!.candidateFor, "2026-12-08-s4-nbm-percentiles");
  assert.equal(S3_JOBS.filter((j) => j.name === "NBM text").length, 1);
});

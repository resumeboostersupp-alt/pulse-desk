// e2e12 (2026-12-27, data end to end round 12 of 50): the climate-report store's stall, end to end, on an in-memory
// Postgres (PGLite, every migration applied) with a fake api.weather.gov. No network.
//   node --experimental-strip-types --test src/lib/e2e12/e2e12.test.ts   (or scripts/e2e12-suite.test.mjs)
import "../../../scripts/no-real-fetch.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { aliasImports, DB_STUB, migratedDb } from "../test-pglite.ts";

aliasImports({ "@/lib/db": DB_STUB });
const S = await import("../climate-days.server.ts");
const W = await import("../source-watch.ts");
const C = await import("./climate-store.ts");
const K = await import("./check.server.ts");

const CLI = readFileSync(new URL("../__fixtures__/nws-cli-nyc.txt", import.meta.url), "utf8");
const H = 3600_000;
const DAY = 24 * H;
// The fixture is Central Park's Dec 4 report, issued 06:27 UTC Dec 5. Each "morning" below is 14:00 UTC.
const NOW = Date.parse("2026-12-05T14:00:00Z");
const reportFor = (day: number, high: number) => CLI.replace("CLIMATE SUMMARY FOR DECEMBER 4 2026", `CLIMATE SUMMARY FOR DECEMBER ${day} 2026`).replace("MAXIMUM         59", `MAXIMUM         ${high}`);
const issued = (day: number) => `2026-12-${String(day + 1).padStart(2, "0")}T06:27:00+00:00`;

/** A fake api.weather.gov that lists the reports issued by `at` (about a week of them) and refuses while `refusing`. */
function nws(state: { refusing: boolean }) {
  const calls: string[] = [];
  const all = Array.from({ length: 10 }, (_, i) => 4 + i).map((d) => ({ id: `cli-dec${d}`, issued: issued(d), text: reportFor(d, 40 + d) }));
  let at = NOW;
  return {
    calls,
    setNow: (t: number) => { at = t; },
    get: async (url: string) => {
      calls.push(url);
      const host = new URL(url).host;
      if (state.refusing && host === "api.weather.gov") throw new S.ClimateRefused(host, 429);
      const listed = all.filter((p) => Date.parse(p.issued) <= at && Date.parse(p.issued) > at - 7 * DAY);
      // Each office's products have their own ids (the store fetches a product id once, ever).
      const loc = /\/locations\/([A-Z]+)$/.exec(url)?.[1];
      if (loc) return { "@graph": listed.map((p) => ({ id: `${loc}-${p.id}`, issuanceTime: p.issued })) };
      if (url.includes("/products/")) {
        const p = all.find((x) => url.endsWith(`-${x.id}`));
        return { productText: p?.text ?? "", issuanceTime: p?.issued };
      }
      if (host === "www.ncei.noaa.gov") return [];
      throw new Error(`unexpected ${url}`);
    },
  };
}

const hostOf = (id: string) => ({ nws: "api.weather.gov", ncei: "www.ncei.noaa.gov" } as Record<string, string>)[id];

test("the source watch lists the store's refusal record: an alarm after a day that names the stop as the store's own, one more try a week on", () => {
  const at = new Date(NOW).toISOString();
  const row = { key: C.CLIMATE_REFUSED_KEY, value: { "api.weather.gov": `${at} status 429` }, at };
  const [p] = W.readPauses([row], NOW + 26 * H, hostOf);
  assert.ok(p, "main's source watch never reads this key: the stall was invisible");
  assert.equal(p.active, true);
  assert.deepEqual(p.hosts, ["api.weather.gov"]);
  assert.deepEqual(p.connections, ["nws"], "NCEI is not held by an api.weather.gov refusal");
  const v = W.judgeSources({ nws: { name: "National Weather Service", state: "ok", since: at, lastOk: at } } as never, [p], NOW + 26 * H);
  const alarm = v.alarms.find((a) => a.id === C.CLIMATE_REFUSED_KEY);
  assert.ok(alarm, "an alarm on the health page and the daily copy");
  assert.match(alarm.text, /does not start again by itself/);
  assert.match(alarm.text, /National Weather Service answering, so the stop is this reader's own/);
  assert.equal(p.retry, false, "no lift before a week");
  const [later] = W.readPauses([row], NOW + 7 * DAY + H, hostOf);
  assert.equal(later.retry, true, "the weekly one more try (source-watch.server.ts lifts the named host)");
});

test("the stall end to end: a refusal stops every station; the lift (or a clear) brings the missing days back, and before/after counts them", async () => {
  const sql = await migratedDb();
  const state = { refusing: false };
  const f = nws(state);
  // Day 1: KNYC and KBOS fill normally.
  f.setNow(NOW);
  await S.fillStation("KNYC", { sql, get: f.get, now: NOW });
  // Day 2: KNYC's list read is refused; the record is written.
  state.refusing = true;
  f.setNow(NOW + DAY);
  const r = await S.fillStation("KNYC", { sql, get: f.get, now: NOW + DAY });
  assert.match(r.notes.join(" "), /STOPPED api\.weather\.gov refused \(429\)/);
  // Days 3-5: the host answers again, but neither station asks (KBOS had never asked: like KPVD, it never gets a report).
  state.refusing = false;
  for (const d of [2, 3, 4]) {
    f.setNow(NOW + d * DAY);
    f.calls.length = 0;
    await S.fillStation("KNYC", { sql, get: f.get, now: NOW + d * DAY });
    await S.fillStation("KBOS", { sql, get: f.get, now: NOW + d * DAY });
    assert.equal(f.calls.filter((u) => u.includes("api.weather.gov")).length, 0, `day ${d + 1}: stalled`);
  }
  const stalled = await K.e2e12Check(sql, { now: NOW + 5 * DAY });
  const nyc = stalled.stations.find((s) => s.station === "KNYC")!;
  assert.equal(nyc.newestCli, "2026-12-04", "stuck at the last report read before the refusal");
  assert.equal(stalled.stations.find((s) => s.station === "KBOS")!.days, 0);
  assert.deepEqual(stalled.refusal.holds.map((h) => [h.host, h.status]), [["api.weather.gov", 429]]);
  assert.match(stalled.refusal.words, /^api\.weather\.gov was written in the store's refusal record at 2026-12-06 14:00 UTC after a 429/);
  // The lift: what the watch's weekly try does (the named host leaves the record), or the hand clear below.
  const [rec] = (await sql`select value from kv where key = ${C.CLIMATE_REFUSED_KEY}`) as unknown as Array<{ value: unknown }>;
  const [p] = W.readPauses([{ key: C.CLIMATE_REFUSED_KEY, value: rec.value, at: new Date(NOW + DAY).toISOString() }], NOW + 8 * DAY + H, hostOf);
  assert.equal(p.retry, true);
  // The store stamps its rows with the database clock, so "before" is a time on that clock (here: just before the lift).
  await new Promise((r) => setTimeout(r, 20));
  const asOf = new Date().toISOString();
  await new Promise((r) => setTimeout(r, 20));
  await sql`update kv set value = value - ${p.hosts!}::text[], at = now() where key = ${C.CLIMATE_REFUSED_KEY}`;
  const liftAt = NOW + 8 * DAY + 2 * H;
  f.setNow(liftAt);
  await S.fillStation("KNYC", { sql, get: f.get, now: liftAt });
  await S.fillStation("KBOS", { sql, get: f.get, now: liftAt });
  const after = await K.e2e12Check(sql, { now: liftAt, asOf });
  const nyc2 = after.stations.find((s) => s.station === "KNYC")!;
  const bos2 = after.stations.find((s) => s.station === "KBOS")!;
  assert.equal(nyc2.newestCli, "2026-12-12", "caught up to the newest listed report");
  assert.equal(nyc2.daysBefore, 1, "before: Dec 4 only");
  assert.ok(nyc2.days >= 7, `after: ${nyc2.days} days`);
  assert.equal(bos2.daysBefore, 0);
  assert.ok(bos2.days >= 7, "the station that never asked fills too");
  assert.equal(after.totals.daysBefore, 1);
});

test("the hand clear: dry writes nothing; a write removes only the store's hosts and logs them; a new refusal holds the host again", async () => {
  const sql = await migratedDb();
  const at = new Date(NOW).toISOString();
  const record = { "api.weather.gov": `${at} status 403`, "example.org": "kept as it is" };
  await sql`insert into kv (key, value, at) values (${C.CLIMATE_REFUSED_KEY}, ${JSON.stringify(record)}::jsonb, now())`;
  const dry = await K.climateRefusedClear(sql, { dry: true, host: null, now: NOW });
  assert.equal(dry.wrote, false);
  assert.deepEqual(dry.clear!.map((h) => [h.host, h.since, h.status]), [["api.weather.gov", at, 403]]);
  assert.match(dry.text!, /^clears api\.weather\.gov \(held since 2026-12-05 14:00 UTC, status 403\); .*; kept: example\.org$/);
  const [still] = (await sql`select value from kv where key = ${C.CLIMATE_REFUSED_KEY}`) as unknown as Array<{ value: Record<string, string> }>;
  assert.ok(still.value["api.weather.gov"], "dry wrote nothing");
  assert.equal((await K.climateRefusedClear(sql, { dry: true, host: "www.bls.gov" })).ok, false, "only the store's own hosts");
  const w = await K.climateRefusedClear(sql, { dry: false, host: null, now: NOW + H });
  assert.equal(w.wrote, true);
  const [rec] = (await sql`select value from kv where key = ${C.CLIMATE_REFUSED_KEY}`) as unknown as Array<{ value: Record<string, string> }>;
  assert.deepEqual(rec.value, { "example.org": "kept as it is" });
  const [log] = (await sql`select value from kv where key = ${C.CLIMATE_CLEARED_KEY}`) as unknown as Array<{ value: Array<{ at: string; cleared: Array<{ host: string }> }> }>;
  assert.deepEqual(log.value.map((e) => [e.at, e.cleared.map((c) => c.host)]), [[new Date(NOW + H).toISOString(), ["api.weather.gov"]]]);
  // The stop rule is unchanged: a refusal after the clear writes the host down again, and nothing more is asked.
  const f = nws({ refusing: true });
  await S.fillStation("KNYC", { sql, get: f.get, now: NOW + 2 * H });
  f.calls.length = 0;
  await S.fillStation("KNYC", { sql, get: f.get, now: NOW + 6 * H });
  assert.equal(f.calls.filter((u) => u.includes("api.weather.gov")).length, 0);
  const again = await K.climateRefusedClear(sql, { dry: true, host: null });
  assert.deepEqual(again.holds!.map((h) => h.host), ["api.weather.gov", "example.org"]);
  const none = C.climateClearPlan({}, null);
  assert.ok(!("error" in none) && none.text === "nothing is held: the climate-report store is not stopped by a refusal");
});

test("the check reads the tally around the record: a refusal counted there, or none (a web page where data was asked for)", async () => {
  const sql = await migratedDb();
  const at = "2026-12-22T19:07:04.000Z";
  await sql`insert into kv (key, value, at) values (${C.CLIMATE_REFUSED_KEY}, ${JSON.stringify({ "api.weather.gov": `${at} status 429` })}::jsonb, now())`;
  await sql`insert into api_tally (hour, host, requests, refusals, failures) values ('2026-12-22T18:00Z', 'api.weather.gov', 40, 0, 0), ('2026-12-22T19:00Z', 'api.weather.gov', 61, 3, 0), ('2026-12-23T02:00Z', 'api.weather.gov', 9, 0, 0), ('2026-12-22T19:00Z', 'www.ncei.noaa.gov', 2, 0, 0)`;
  await sql`insert into api_tally_callers (hour, host, caller, requests, refusals) values ('2026-12-22T19:00Z', 'api.weather.gov', 'jobs:lane=bets', 30, 3), ('2026-12-22T19:00Z', 'api.weather.gov', 'tick', 31, 0)`;
  const c = await K.e2e12Check(sql, { now: Date.parse("2026-12-27T03:30:00Z") });
  assert.deepEqual((c.tally as Array<{ hour: string; refusals: number }>).map((t) => [t.hour, t.refusals]), [["2026-12-22T18Z", 0], ["2026-12-22T19Z", 3]], "the record's host only, three hours either side");
  assert.deepEqual((c.refusedCallers as Array<{ caller: string }>).map((t) => t.caller), ["jobs:lane=bets"]);
  assert.equal(c.refusal.words, "api.weather.gov was written in the store's refusal record at 2026-12-22 19:07 UTC after a 429 (too many requests); the request tally counts 3 refused of 101 requests to it in the hours around then");
  assert.equal(c.stations.length, Object.keys((await import("../climate-days.ts")).CLIMATE_STATIONS).length, "every station of the store");
  assert.deepEqual(c.window, { from: "2026-11-27", to: "2026-12-26", asOf: null });
  assert.match(C.stallWords([{ host: "api.weather.gov", since: at, status: 200, raw: "" }], [{ hour: "x", requests: 5, refusals: 0 }]), /status 200 that was a web page, not data; the request tally counts no refusal among 5 requests/);
});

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
const A = await import("./acis-feed.ts");
const F = await import("./acis-feed.server.ts");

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

const hostOf = (id: string) => ({ nws: "api.weather.gov", ncei: "www.ncei.noaa.gov", acis: "data.rcc-acis.org" } as Record<string, string>)[id];

test("the source watch lists the store's refusal record as a decided hold: shown, not lifted by the watch (the store asks again by itself)", () => {
  const at = new Date(NOW).toISOString();
  const row = { key: C.CLIMATE_REFUSED_KEY, value: { "api.weather.gov": `${at} status 429` }, at };
  const [p] = W.readPauses([row], NOW + 26 * H, hostOf);
  assert.ok(p, "main's source watch never reads this key: the stall was invisible");
  assert.equal(p.active, true);
  assert.deepEqual(p.hosts, ["api.weather.gov"]);
  assert.deepEqual(p.connections, ["nws"], "NCEI and ACIS are not held by an api.weather.gov refusal");
  const v = W.judgeSources({ nws: { name: "National Weather Service", state: "ok", since: at, lastOk: at } } as never, [p], NOW + 26 * H);
  assert.equal(v.alarms.find((a) => a.id === C.CLIMATE_REFUSED_KEY), undefined, "a decided hold, not a daily alarm");
  const item = v.watch.find((a) => a.id === C.CLIMATE_REFUSED_KEY);
  assert.ok(item);
  assert.match(item.text, /^Weather Service climate reports \(the weather desk's own store\) \(api\.weather\.gov only; its other hosts are still read\): stopped after a refusal 26 hours ago, api\.weather\.gov is asked again by itself after a short wait/);
  assert.match(item.text, /month so far is filled from ACIS/);
  const [later] = W.readPauses([row], NOW + 30 * DAY, hostOf);
  assert.equal(later.retry, false, "weak47: the store ends its own wait, so the watch never lifts it");
  const [other] = W.readPauses([{ key: "weather-forward-refusals", value: { "api.weather.gov": `${at} status 429` }, at }], NOW + 8 * DAY, hostOf);
  assert.equal(other.retry, true, "the other manual holds keep their weekly try");
});

test("the stall end to end: a refusal stops every station, and the check shows it per station", async () => {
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
  // weak47: inside the hour nobody asks; still refusing after it, one station asks once and the wait doubles.
  const asks = () => f.calls.filter((u) => u.includes("api.weather.gov")).length;
  const both = async (t: number) => {
    f.setNow(t);
    f.calls.length = 0;
    await S.fillStation("KNYC", { sql, get: f.get, now: t });
    await S.fillStation("KBOS", { sql, get: f.get, now: t });
    return asks();
  };
  assert.equal(await both(NOW + DAY + 30 * 60_000), 0, "inside the wait");
  assert.equal(await both(NOW + DAY + 4 * H), 1, "one ask, not one a station");
  assert.equal(await both(NOW + DAY + 5.5 * H), 0, "two hours after the second refusal in a row");
  const stalled = await K.e2e12Check(sql, { now: NOW + DAY + 5 * H });
  const nyc = stalled.stations.find((s) => s.station === "KNYC")!;
  assert.equal(nyc.newestCli, "2026-12-04", "stuck at the last report read before the refusal");
  assert.equal(stalled.stations.find((s) => s.station === "KBOS")!.days, 0);
  assert.deepEqual(stalled.refusal.holds.map((h) => [h.host, h.status]), [["api.weather.gov", 429]]);
  assert.match(stalled.refusal.words, /^api\.weather\.gov was written in the store's refusal record at 2026-12-06 18:00 UTC after a 429/);
  // The host answers again: one station's list is asked first, the record goes, and the store fills what is still listed.
  state.refusing = false;
  assert.ok((await both(NOW + 4 * DAY)) > 2);
  assert.match(f.calls[0], /\/locations\/NYC$/, "one station's list first");
  const back = await K.e2e12Check(sql, { now: NOW + 4 * DAY });
  assert.deepEqual(back.refusal.holds, []);
  assert.equal(back.stations.find((s) => s.station === "KNYC")!.newestCli, "2026-12-08", "every report still listed is read back");
  // A bot check is not a refusal a wait lifts.
  await sql`insert into kv (key, value, at) values (${C.CLIMATE_REFUSED_KEY}, ${JSON.stringify({ "api.weather.gov": `${new Date(NOW).toISOString()} status 200 challenge` })}::jsonb, now()) on conflict (key) do update set value = excluded.value`;
  assert.equal(await both(NOW + 9 * DAY), 0, "held until a person clears it");
  assert.equal(stalled.acis && "switch" in stalled.acis ? stalled.acis.switch : "x", null, "the ACIS switch is not set");
});

/** A fake ACIS: StnData rows per station id from `days` ([date, maxt, mint, pcpn]), only inside the asked span. */
function acis(days: Record<string, Array<[string, string, string, string]>>, refuse: { on: boolean } = { on: false }) {
  const calls: string[] = [];
  return {
    calls,
    post: async (body: string) => {
      const b = JSON.parse(body) as { sid: string; sdate: string; edate: string; elems: Array<{ name: string }> };
      calls.push(b.sid);
      assert.deepEqual(b.elems.map((e) => e.name), ["maxt", "mint", "pcpn"]);
      if (refuse.on) throw new F.SourceRefused("data.rcc-acis.org", 429);
      return { data: (days[b.sid] ?? []).filter((r) => r[0] >= b.sdate && r[0] <= b.edate) };
    },
  };
}

test("ACIS: the dry read compares with the stored reports and stores nothing; the switch feeds the rain month so far; a refusal stops it", async () => {
  const sql = await migratedDb();
  const state = { refusing: false };
  const f = nws(state);
  f.setNow(NOW);
  await S.fillStation("KLAX", { sql, get: f.get, now: NOW });
  await S.fillStation("KNYC", { sql, get: f.get, now: NOW });
  await S.fillStation("KMDW", { sql, get: f.get, now: NOW });
  state.refusing = true;
  await S.fillStation("KLAX", { sql, get: f.get, now: NOW + DAY });
  // A bot check: the store stays off that host for the rest of this test (a plain refusal is asked again, tested above).
  await sql`update kv set value = ${JSON.stringify({ "api.weather.gov": `${new Date(NOW + DAY).toISOString()} status 200 challenge` })}::jsonb where key = ${C.CLIMATE_REFUSED_KEY}`;
  const nwsAsked = f.calls.filter((u) => u.includes("api.weather.gov")).length;
  const T0 = NOW + 5 * DAY; // 2026-12-10 14:00Z; KLAX's yesterday is 12-09, KPVD's 12-09
  const a = acis({
    KLAX: [["2026-12-04", "44", "48", "0.16"], ["2026-12-05", "60", "50", "0.10"], ["2026-12-06", "61", "50", "0.00"], ["2026-12-07", "62", "50", "T"], ["2026-12-08", "63", "50", "0.20"], ["2026-12-09", "M", "M", "M"], ["2026-12-10", "70", "55", "0.50"]],
    KNYC: [["2026-12-04", "45", "48", "0.16"]],
    KMDW: [["2026-12-04", "44", "48", "0.16"]],
    KPVD: Array.from({ length: 10 }, (_, i) => [`2026-12-${String(i + 1).padStart(2, "0")}`, "40", "30", "0.05"] as [string, string, string, string]),
  });
  // Off (the default): the month so far is the report's, and ACIS is never asked.
  const off = await S.monthRain("KLAX", 2026, 12, { sql, get: f.get, now: T0, acisPost: a.post });
  assert.deepEqual([off!.inches, off!.through], [0.16, "2026-12-04"]);
  assert.equal(await S.monthRain("KPVD", 2026, 12, { sql, get: f.get, now: T0, acisPost: a.post }), null);
  assert.equal(a.calls.length, 0);
  // The dry read: every store station asked once, NOAA once, nothing stored. Only final reports count (KLAX's Dec 4
  // report was issued before its day ended at the station, so it is preliminary and left out).
  let nceiCalls = 0;
  const dry = await F.acisDry(sql, { now: T0, post: a.post, gapMs: 0, ncei: async () => { nceiCalls += 1; return []; } });
  assert.equal(a.calls.length, Object.keys((await import("../climate-days.ts")).CLIMATE_STATIONS).length);
  assert.equal(nceiCalls, 1);
  assert.equal(dry.reportsCompared, 2);
  assert.deepEqual([dry.acis.pairs, dry.acis.high.share, dry.acis.low.share, dry.acis.precip.share], [2, 0.5, 1, 1]);
  assert.deepEqual(dry.acis.differs, [{ station: "KNYC", day: "2026-12-04", field: "high", report: 44, other: 45 }]);
  assert.equal(dry.acis.clean, false, "below the registered 95%: the switch would stay off");
  assert.equal(((await sql`select count(*)::int as n from climate_acis`) as unknown as Array<{ n: number }>)[0].n, 0, "dry stores nothing");
  // On: one request per rain station, kept; the month so far adds the consecutive ACIS days after the report.
  a.calls.length = 0;
  await F.setFeed(sql, true, T0);
  const lax = await S.monthRain("KLAX", 2026, 12, { sql, get: f.get, now: T0, acisPost: a.post });
  const all = Object.keys((await import("../climate-days.ts")).CLIMATE_STATIONS);
  assert.deepEqual(a.calls.slice(0, 2), ["KLAX", "KPVD"], "the rain stations first");
  assert.deepEqual([...a.calls].sort(), [...all].sort(), "the registered rule: every store station, once");
  assert.deepEqual(lax, { inches: 0.46, trace: false, through: "2026-12-08", final: true, issuedAt: null, addedDays: 4, source: "cli+acis" }, "12-09 has no figure: stop there");
  const pvd = await S.monthRain("KPVD", 2026, 12, { sql, get: f.get, now: T0, acisPost: a.post });
  assert.deepEqual([pvd!.inches, pvd!.through, (pvd as unknown as { addedDays: number }).addedDays], [0.45, "2026-12-09", 9], "no report: from the 1st, never past the station's yesterday");
  assert.equal(a.calls.length, all.length, "the 6-hour claim: the second ask sends nothing");
  assert.equal((await S.monthRain("KNYC", 2026, 12, { sql, get: f.get, now: T0, acisPost: a.post }))!.through, "2026-12-04", "not a rain station: unchanged");
  // Out of time: the step is never held up; the rest wait.
  const slow = acis({});
  assert.match(await F.runAcisFeed(sql, { now: T0 + 6.5 * H, post: slow.post, gapMs: 0, budgetMs: -1 }), /0 station-days kept; \d+ stations wait/);
  assert.equal(slow.calls.length, 0);
  // A refusal writes the host down and stops the feed; the store's month still answers from what it holds.
  const refusing = acis({}, { on: true });
  const note = await F.runAcisFeed(sql, { now: T0 + 13 * H, post: refusing.post, gapMs: 0 });
  assert.match(note, /STOPPED data\.rcc-acis\.org refused \(429\)/);
  assert.match(await F.runAcisFeed(sql, { now: T0 + 20 * H, post: refusing.post, gapMs: 0 }), /held \(data\.rcc-acis\.org is in the store's refusal record\)/);
  assert.equal(refusing.calls.length, 1);
  assert.equal((await S.monthRain("KLAX", 2026, 12, { sql, get: f.get, now: T0 + 14 * H, acisPost: refusing.post }))!.through, "2026-12-08");
  assert.equal(f.calls.filter((u) => u.includes("api.weather.gov")).length, nwsAsked, "api.weather.gov is never asked after a bot check");
});

test("ACIS figures: M and flagged values are no figure, T is a trace; the month adds only consecutive finished days", () => {
  assert.deepEqual(A.parseAcisDays({ data: [["2026-12-02", "61", "50", "0.10A"], ["2026-12-01", "60", "M", "T"], ["2026-12-03", "M", "M", "M"], ["bad", "1", "1", "1"]] }), [
    { day: "2026-12-01", high: 60, low: null, precip: 0, trace: true },
    { day: "2026-12-02", high: 61, low: 50, precip: null, trace: false },
  ]);
  const d = (day: string, precip: number | null, trace = false) => ({ day, high: null, low: null, precip, trace });
  assert.deepEqual(A.monthWithAcis(null, [d("2026-12-01", 0, true), d("2026-12-02", 0)], 2026, 12, "2026-12-05"), { inches: 0, trace: true, through: "2026-12-02", final: true, issuedAt: null, addedDays: 2 });
  assert.equal(A.monthWithAcis(null, [d("2026-12-02", 0.5)], 2026, 12, "2026-12-05"), null, "the 1st missing: nothing added");
  const rep = { inches: 1, trace: false, through: "2026-12-30", final: true, issuedAt: "x" };
  assert.deepEqual(A.monthWithAcis(rep, [d("2026-12-31", 0.25), d("2027-01-01", 9)], 2026, 12, "2027-01-01"), { inches: 1.25, trace: false, through: "2026-12-31", final: true, issuedAt: null, addedDays: 1 }, "never into the next month");
  assert.deepEqual(A.monthWithAcis(rep, [d("2026-12-31", 0.25)], 2026, 12, "2026-12-30"), { ...rep, addedDays: 0 }, "never past yesterday");
  assert.equal(A.agreementClean({ pairs: 20, high: { both: 20, exact: 19 }, low: { both: 20, exact: 19 }, precip: { both: 20, exact: 19 }, differs: [] }), true);
  assert.equal(A.agreementClean({ pairs: 20, high: { both: 20, exact: 18 }, low: { both: 20, exact: 20 }, precip: { both: 20, exact: 20 }, differs: [] }), false);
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

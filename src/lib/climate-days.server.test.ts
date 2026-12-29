// The climate-report store (climate-days.server.ts) against an in-memory Postgres (PGLite, every migration applied)
// with a fake api.weather.gov and NCEI. No network. Pins the request budget: each product read once, the list at most
// every 3 hours per station, NCEI only for a missing unlisted day and at most once a day, a refusal stops the host.
//
//   node --experimental-strip-types --test src/lib/climate-days.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { aliasImports, DB_STUB, migratedDb } from "./test-pglite.ts";

aliasImports({ "@/lib/db": DB_STUB });
const S = await import("./climate-days.server.ts");

const CLI = readFileSync(new URL("./__fixtures__/nws-cli-nyc.txt", import.meta.url), "utf8");
const H = 3600_000;
// 14:00 UTC on 2026-12-05: Central Park's today is Dec 5, the Dec 4 report (issued 06:27 UTC) is final.
const NOW = Date.parse("2026-12-05T14:00:00Z");

/** The Dec 4 report for a day: same text with the date and high moved. */
const reportFor = (day: number, high: number) => CLI.replace("CLIMATE SUMMARY FOR DECEMBER 4 2026", `CLIMATE SUMMARY FOR DECEMBER ${day} 2026`).replace("MAXIMUM         59", `MAXIMUM         ${high}`);

type Fake = { calls: string[]; get: (url: string, accept: string) => Promise<unknown> };
function fakeHosts(opts: { products?: Array<{ id: string; issued: string; text: string }>; ncei?: unknown; refuse?: string } = {}): Fake {
  const calls: string[] = [];
  const products = opts.products ?? [{ id: "cli-dec4", issued: "2026-12-05T06:27:00+00:00", text: CLI }];
  return {
    calls,
    get: async (url: string) => {
      calls.push(url);
      const host = new URL(url).host;
      if (opts.refuse === host) throw new S.ClimateRefused(host, 429);
      if (url.includes("/products/types/CLI/locations/")) return { "@graph": products.map((p) => ({ id: p.id, issuanceTime: p.issued })) };
      if (url.includes("/products/")) {
        const p = products.find((x) => url.endsWith(`/products/${x.id}`));
        return { productText: p?.text ?? "", issuanceTime: p?.issued };
      }
      if (host === "www.ncei.noaa.gov") return opts.ncei ?? [];
      throw new Error(`unexpected ${url}`);
    },
  };
}

test("a fill lists once, fetches each new report once, and keeps it; a second read inside 3 hours asks nothing", async () => {
  const sql = await migratedDb();
  const f = fakeHosts();
  const r = await S.fillStation("KNYC", { sql, get: f.get, now: NOW });
  assert.equal(r.cliListed, 1);
  assert.equal(r.cliFetched, 1);
  const cliCalls = f.calls.filter((u) => u.includes("api.weather.gov"));
  assert.equal(cliCalls.length, 2);
  const rows = await S.storedRows(sql, "KNYC", "2026-12-01");
  const cli = rows.find((x) => x.source === "cli")!;
  assert.deepEqual([cli.day, cli.high, cli.low, cli.final, cli.productId], ["2026-12-04", 59, 48, true, "cli-dec4"]);
  f.calls.length = 0;
  await S.fillStation("KNYC", { sql, get: f.get, now: NOW + 2 * H });
  assert.equal(f.calls.filter((u) => u.includes("api.weather.gov")).length, 0, "the 3-hour claim holds");
  await S.fillStation("KNYC", { sql, get: f.get, now: NOW + 4 * H });
  assert.deepEqual(f.calls.filter((u) => u.includes("api.weather.gov")).map((u) => u.replace(/^.*\/products/, "")), ["/types/CLI/locations/NYC"], "list again, but the known report is not fetched again");
  const reader = await sql<{ key: string }>`select key from kv where key = 'reader-ok:nws-cli'`;
  assert.equal(reader.length, 1, "the source watch stamp");
});

test("NCEI fills only missing days older than the listed reports, at most once a day", async () => {
  const sql = await migratedDb();
  const ncei = [
    { STATION: "USW00094728", DATE: "2026-11-20", TMAX: "50", TMIN: "40", PRCP: "0.00" },
    { STATION: "USW00094728", DATE: "2026-11-21", TMAX: "52", TMIN: "41", PRCP: "0.10" },
  ];
  const f = fakeHosts({ ncei });
  await S.fillStation("KNYC", { sql, get: f.get, now: NOW });
  const nceiCalls = f.calls.filter((u) => u.includes("ncei.noaa.gov"));
  assert.equal(nceiCalls.length, 1);
  const u = new URL(nceiCalls[0]);
  assert.equal(u.searchParams.get("stations"), "USW00094728");
  assert.equal(u.searchParams.get("startDate"), "2026-11-05", "30 days before Dec 5");
  assert.ok(u.searchParams.get("endDate")! < "2026-12-04", "never the days the NWS still lists");
  const days = await S.climateHistory("KNYC", { sql, get: f.get, now: NOW + 5 * H });
  assert.equal(days.get("2026-11-21")!.source, "ncei");
  assert.equal(days.get("2026-12-04")!.source, "cli");
  assert.equal(f.calls.filter((x) => x.includes("ncei.noaa.gov")).length, 1, "not asked again inside a day");
  await S.fillStation("KNYC", { sql, get: f.get, now: NOW + 25 * H });
  assert.equal(f.calls.filter((x) => x.includes("ncei.noaa.gov")).length, 2, "asked again after a day while days are still missing");
});

test("a later preliminary never replaces a final; a later correction does", async () => {
  const sql = await migratedDb();
  const final = { id: "a", issued: "2026-12-05T06:27:00+00:00", text: CLI };
  const evening = { id: "b", issued: "2026-12-04T22:00:00+00:00", text: reportFor(4, 57) };
  const f = fakeHosts({ products: [final, evening] });
  await S.fillStation("KNYC", { sql, get: f.get, now: NOW });
  let day = (await S.climateHistory("KNYC", { sql, get: f.get, now: NOW })).get("2026-12-04")!;
  assert.deepEqual([day.high, day.final], [59, true]);
  const correction = { id: "c", issued: "2026-12-05T15:00:00+00:00", text: reportFor(4, 60) };
  const g = fakeHosts({ products: [final, evening, correction] });
  await S.fillStation("KNYC", { sql, get: g.get, now: NOW + 4 * H });
  day = (await S.climateHistory("KNYC", { sql, get: g.get, now: NOW + 4 * H })).get("2026-12-04")!;
  assert.deepEqual([day.high, day.final], [60, true]);
  assert.deepEqual(g.calls.filter((u) => /\/products\/[abc]$/.test(u)).map((u) => u.slice(-1)), ["c"], "only the new product is read");
});

test("a refusal is recorded and the host is not asked again inside its wait; the store still answers", async () => {
  const sql = await migratedDb();
  await S.fillStation("KNYC", { sql, get: fakeHosts().get, now: NOW });
  const f = fakeHosts({ refuse: "api.weather.gov" });
  const r = await S.fillStation("KNYC", { sql, get: f.get, now: NOW + 4 * H });
  assert.match(r.notes.join(" "), /STOPPED api.weather.gov refused \(429\)/);
  const [rec] = await sql<{ value: Record<string, string> }>`select value from kv where key = ${S.CLIMATE_REFUSED_KEY}`;
  assert.ok(rec.value["api.weather.gov"]);
  f.calls.length = 0;
  const days = await S.climateHistory("KNYC", { sql, get: f.get, now: NOW + 4.9 * H });
  assert.equal(f.calls.filter((u) => u.includes("api.weather.gov")).length, 0);
  assert.equal(days.get("2026-12-04")!.high, 59);
});

test("month-to-date rain for a rain station comes from its newest stored report", async () => {
  const sql = await migratedDb();
  const pvd = CLI.replace("THE CENTRAL PARK NY CLIMATE SUMMARY", "THE PROVIDENCE RI CLIMATE SUMMARY").replace("MONTH TO DATE    0.16", "MONTH TO DATE    0.42");
  const f = fakeHosts({ products: [{ id: "pvd1", issued: "2026-12-05T06:30:00+00:00", text: pvd }] });
  const m = await S.monthRain("KPVD", 2026, 12, { sql, get: f.get, now: NOW });
  assert.deepEqual(m, { inches: 0.42, trace: false, through: "2026-12-04", final: true, issuedAt: "2026-12-05T06:30:00.000Z" });
  assert.ok(f.calls.some((u) => u.endsWith("/locations/PVD")));
  assert.equal(f.calls.filter((u) => u.includes("ncei")).length, 0, "a rain station never asks NCEI");
  assert.equal(await S.monthRain("KXYZ", 2026, 12, { sql, get: f.get, now: NOW }), null);
});

test("the default getter refuses the gated host before any request", async () => {
  await assert.rejects(S.climateGet("https://mesonet.agron.iastate.edu/x", "application/json"), /host not allowed/);
});

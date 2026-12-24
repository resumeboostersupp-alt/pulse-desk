// audit14 item 6: the weather board's slow inputs kept between reads (weather-inputs.ts), and the board itself on a
// fake network (in-memory Postgres for the kept row; no outside host). Times are relative to the clock.
//   node --experimental-strip-types --test src/lib/audit14/weather.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { COOL_MS, InputRefused, KEEP_MS, STALE_MS, keptRead, pruneCool, reviveInputs } from "./weather-inputs.ts";

const now = Date.now();

// No test here may reach a real host (Kalshi and others refuse this machine): every board test installs its own fake
// network, and anything outside one fails loudly instead of going out.
globalThis.fetch = (async (input: string | URL) => {
  throw new Error(`no real network in this test: ${String(input).slice(0, 80)}`);
}) as typeof fetch;

test("keptRead: a young copy is used without asking; an old one is read again and kept", async () => {
  let asked = 0;
  const read = async () => (asked++, [1, 2, 3]);
  const young = await keptRead("forecast", { at: now - KEEP_MS.forecast + 60_000, value: [9] }, now, {}, read);
  assert.equal(asked, 0);
  assert.deepEqual([young.source, young.value], ["kept", [9]]);
  const old = await keptRead("forecast", { at: now - KEEP_MS.forecast - 1, value: [9] }, now, {}, read);
  assert.equal(asked, 1);
  assert.deepEqual([old.source, old.value, old.next], ["read", [1, 2, 3], { at: now, value: [1, 2, 3] }]);
});

test("keptRead: a refusal falls back to a copy inside the stale limit and cools the host; beyond it there is none", async () => {
  const refuse = async (): Promise<number[]> => {
    throw new InputRefused("api.open-meteo.com", 429);
  };
  const stale = await keptRead("misses", { at: now - KEEP_MS.misses - 1, value: [1, 1, 1, 1, 1, 1, 1] }, now, {}, refuse);
  assert.equal(stale.source, "stale");
  assert.equal(stale.value?.length, 7);
  assert.equal(stale.coolUntil, now + COOL_MS);
  const gone = await keptRead("misses", { at: now - STALE_MS.misses - 1, value: [1] }, now, {}, refuse);
  assert.deepEqual([gone.source, gone.value], ["none", null]);
  assert.equal(gone.coolUntil, now + COOL_MS, "the host cools off even with nothing kept");
  // A plain failure (a timeout, a 500) does not cool the host.
  const failed = await keptRead("forecast", undefined, now, {}, async () => {
    throw new Error("Upstream 500");
  });
  assert.deepEqual([failed.source, failed.coolUntil], ["none", undefined]);
});

test("keptRead: while a host cools off it is not asked; a thin answer is used only when nothing is kept", async () => {
  let asked = 0;
  const cooling = await keptRead("forecast", { at: now - 2 * KEEP_MS.forecast, value: { d: [1] } }, now, { coolingUntil: now + 1000 }, async () => (asked++, { d: [2] }));
  assert.equal(asked, 0);
  assert.equal(cooling.source, "stale");
  const ok = (v: number[]) => v.length >= 7;
  const thinKept = await keptRead("misses", { at: now - KEEP_MS.misses - 1, value: [0, 0, 0, 0, 0, 0, 0] }, now, { ok }, async () => [5, 5]);
  assert.deepEqual([thinKept.source, thinKept.value?.length], ["stale", 7], "a kept full record stands in for a thin one");
  const thinAlone = await keptRead("misses", undefined, now, { ok }, async () => [5, 5]);
  assert.deepEqual([thinAlone.source, thinAlone.value, thinAlone.next], ["read", [5, 5], undefined], "as before: used, not kept");
});

test("reviveInputs and pruneCool drop what is malformed or past", () => {
  const r = reviveInputs({ cool: { a: now + 5, b: "x" }, cities: { K: { forecast: { at: now, value: { "2026-01-01": [1, 2, 3] } }, misses: { at: "x", value: [] }, events: { at: now, value: ["E"] } }, J: 3 } });
  assert.deepEqual(Object.keys(r.cool), ["a"]);
  assert.ok(r.cities.K.forecast && r.cities.K.events && !r.cities.K.misses);
  assert.equal(r.cities.J, undefined);
  assert.deepEqual(pruneCool({ a: now - 1, b: now + 1 }, now), { b: now + 1 });
  assert.deepEqual(reviveInputs(null), { cities: {}, cool: {} });
});

// ------------------------------------------------------------------------------------------- the board, end to end

async function board() {
  const { aliasImports, migratedDb, DB_STUB } = await import("../test-pglite.ts");
  aliasImports({ "@/lib/db": DB_STUB });
  const sql = await migratedDb();
  (globalThis as { __testSql__?: unknown }).__testSql__ = sql;
  const w = await import("../weather.functions.ts");
  const guard = await import("../bets-guard.ts");
  return { sql, w, guard };
}

const day = (d: number) => new Date(now + d * 86400_000).toISOString().slice(0, 10);
const MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const eventId = (series: string, d: string) => `${series}-${d.slice(2, 4)}${MON[Number(d.slice(5, 7)) - 1]}${d.slice(8, 10)}`;

/** A fake network: counts requests by host and kind; Open-Meteo can be told to refuse. */
function network(opts: { meteoStatus?: () => number } = {}) {
  const asked: string[] = [];
  const fake = (async (input: string | URL) => {
    const url = new URL(String(input));
    asked.push(`${url.host}${url.pathname}`);
    if (url.host.endsWith("open-meteo.com")) {
      const status = opts.meteoStatus?.() ?? 200;
      if (status !== 200) return new Response("slow down", { status });
      if (url.host === "api.open-meteo.com") {
        const days = [day(0), day(1), day(2), day(3)];
        const daily: Record<string, unknown> = { time: days };
        for (const m of ["gfs_seamless", "ecmwf_ifs025", "icon_seamless"]) for (const f of ["temperature_2m_max", "temperature_2m_min"]) daily[`${f}_${m}`] = days.map(() => 50);
        return Response.json({ daily });
      }
      return Response.json({ hourly: { time: [] } });
    }
    if (url.host === "api.elections.kalshi.com") {
      const series = url.searchParams.get("series_ticker");
      if (url.pathname.endsWith("/events")) return Response.json({ events: [{ event_ticker: eventId(series ?? "X", day(1)) }] });
      const market = (ticker: string) => ({ ticker, yes_sub_title: "50° to 51°", yes_bid_dollars: "0.30", yes_ask_dollars: "0.34", last_price_dollars: "0.32", close_time: new Date(now + 2 * 86400_000).toISOString(), strike_type: "between", floor_strike: 50, cap_strike: 51, status: "active" });
      // audit20: the kept contracts' prices in one batch (audit20/weather-kept.ts).
      const tickers = url.searchParams.get("tickers");
      if (tickers) return Response.json({ markets: tickers.split(",").map(market) });
      const ev = url.searchParams.get("event_ticker") ?? "";
      return Response.json({ markets: [market(`${ev}-B50.5`)] });
    }
    if (url.host === "api.weather.gov" && url.pathname.startsWith("/points/")) return Response.json({ properties: { forecastGridData: `https://api.weather.gov/gridpoints/T${url.pathname.slice(8)}` } });
    if (url.host === "api.weather.gov" && url.pathname.startsWith("/gridpoints/")) {
      const values = [0, 1, 2, 3].map((d) => ({ validTime: `${day(d)}T12:00:00+00:00/PT12H`, value: 10 }));
      return Response.json({ properties: { maxTemperature: { values }, minTemperature: { values } } });
    }
    return new Response("not here", { status: 404 });
  }) as typeof fetch;
  return { asked, fake };
}

test("the board: a second read inside the hour asks Open-Meteo and Kalshi's event lists nothing, and still reads every price", async () => {
  const { w, guard, sql } = await board();
  const net = network();
  const real = globalThis.fetch;
  globalThis.fetch = net.fake;
  try {
    guard.forgetTurns();
    const first = await w.weatherAnswer.compute();
    const count = (part: string) => net.asked.filter((a) => (part.startsWith("/") ? a.includes(part) : a.startsWith(part))).length;
    assert.equal(count("api.open-meteo.com"), 7, "one forecast per city");
    assert.equal(count("previous-runs-api.open-meteo.com"), 7, "one station record per city (thin here, so not kept)");
    assert.equal(count("/events"), 7);
    const prices1 = count("/markets");
    assert.ok(prices1 >= 7);
    assert.ok(first.every((c) => c.inputs?.forecast === "read" && c.days[0]?.rows[0]?.ours != null));
    const grids1 = count("api.weather.gov/gridpoints");
    assert.ok(grids1 >= 7, `the Weather Service's grid is read (${grids1})`);
    assert.ok(first.every((c) => c.days[0]?.nws === 50), "10 °C is 50 °F");
    net.asked.length = 0;
    const second = await w.weatherAnswer.compute();
    assert.equal(count("api.open-meteo.com"), 0, "no forecast asked again inside the hour");
    assert.equal(count("/events"), 0);
    // audit20: still read every time, now every kept contract in one batched request instead of one list an event.
    assert.equal(count("/markets"), 1, `prices are read every time, in one batch (was ${prices1} list reads)`);
    assert.equal(count("api.weather.gov/gridpoints"), 0, "the Weather Service's figure is kept an hour");
    assert.ok(second.every((c) => c.days[0]?.nws === 50));
    assert.ok(second.every((c) => c.inputs?.forecast === "kept" && c.inputs.events === "kept"));
    assert.deepEqual(second.map((c) => c.days[0]?.rows[0]?.ours), first.map((c) => c.days[0]?.rows[0]?.ours), "the same chance from the kept forecast");
    const [row] = await sql<{ value: { cities: Record<string, unknown> } }>`select value from kv where key = 'weather-board-inputs'`;
    assert.equal(Object.keys(row.value.cities).length, 7);
  } finally {
    globalThis.fetch = real;
  }
});

test("the board: an hour-old forecast refused with 429 is replaced by the kept copy, and Open-Meteo is not asked again while it cools", async () => {
  const { w, guard, sql } = await board();
  // A kept row read on the fake network (never the real one), then aged past its hour.
  const ok = network();
  const real = globalThis.fetch;
  globalThis.fetch = ok.fake;
  try {
    guard.forgetTurns();
    await w.weatherAnswer.compute();
  } finally {
    globalThis.fetch = real;
  }
  await sql.query(`update kv set value = jsonb_set(value, '{cities}', (select jsonb_object_agg(k, jsonb_set(v, '{forecast,at}', to_jsonb(($1)::float8))) from jsonb_each(value->'cities') as e(k, v))) where key = 'weather-board-inputs'`, [now - KEEP_MS.forecast - 60_000]);
  const net = network({ meteoStatus: () => 429 });
  globalThis.fetch = net.fake;
  try {
    guard.forgetTurns();
    const got = await w.weatherAnswer.compute();
    assert.ok(got.every((c) => c.inputs?.forecast === "stale" && c.days[0]?.rows[0]?.ours != null), "the card keeps its chance");
    const asked = net.asked.filter((a) => a.startsWith("api.open-meteo.com")).length;
    assert.ok(asked >= 1 && asked <= 7);
    net.asked.length = 0;
    await w.weatherAnswer.compute();
    assert.equal(net.asked.filter((a) => a.startsWith("api.open-meteo.com")).length, 0, "cooling off: not asked");
    const [row] = await sql<{ value: { cool: Record<string, number> } }>`select value from kv where key = 'weather-board-inputs'`;
    assert.ok(row.value.cool["api.open-meteo.com"] > Date.now());
  } finally {
    globalThis.fetch = real;
  }
});

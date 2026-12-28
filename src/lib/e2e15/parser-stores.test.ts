// e2e15 item 4: a fixed parser reaches the collector stores that can be read again, each station, index or file once, and
// the table says why the others cannot. Made-up answers, no outside host.
import "../../../scripts/no-real-fetch.mjs";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { COLLECTOR_STORES, STORE_PARSERS } from "../parser-stores.ts";
import { PARSERS } from "../parser-versions.ts";
import { GHCND, NORMALS_STATIONS, type FetchLike } from "../outside/nbm-normals.ts";

aliasImports();
const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const NOW = Date.parse("2026-12-21T23:00:00Z"), HOUR = 3600_000;
async function atVersion(key: string, v: number, run: () => Promise<void>) {
  const table = PARSERS as Record<string, readonly [number, string]>, had = table[key];
  table[key] = [v, "test"];
  try {
    await run();
  } finally {
    table[key] = had;
  }
}

test("every store of the list exists, and each versioned one is in the table with a reader that asks for its version", () => {
  for (const s of COLLECTOR_STORES) assert.ok(existsSync(`${ROOT}${s.file}`), s.file);
  assert.equal(new Set(COLLECTOR_STORES.map((s) => s.file)).size, COLLECTOR_STORES.length);
  for (const k of STORE_PARSERS.flatMap((s) => s.keys)) assert.ok(k in PARSERS, k);
  for (const f of ["weather-normals.server.ts", "signals/world-indexes.server.ts", "congress-trades.server.ts"]) assert.match(readFileSync(`${ROOT}src/lib/${f}`, "utf8"), /olderParser\([\s\S]*parserVersion\(/, f);
});

test("normals kept 90 days are read again after a parser change, once a station, and stay up until then", async () => {
  const sql = (await migratedDb()) as never;
  const { loadWeatherNormals } = await import("../weather-normals.server.ts");
  const fixture = (n: string) => readFileSync(`${ROOT}src/lib/__fixtures__/weather-normals-${n}.json`, "utf8");
  let normals = 0, blend = 0, down = false;
  const fetch: FetchLike = async (url) => {
    if (url.startsWith("https://api.open-meteo.com/")) return blend++, new Response(fixture("nbm"));
    normals++;
    return down ? new Response("", { status: 500 }) : new Response(fixture("nyc").replaceAll(GHCND.KNYC, new URL(url).searchParams.get("stations") ?? ""));
  };
  const read = (now: number) => loadWeatherNormals(now, { sql, fetch });
  await read(NOW);
  const all = new Set(NORMALS_STATIONS.map((s) => GHCND[s.station])).size;
  assert.deepEqual([normals, blend], [all, 1]);
  await read(NOW + 60_000);
  assert.deepEqual([normals, blend], [all, 1], "same version: kept");
  await atVersion("weather-normals", 2, async () => {
    down = true;
    const v = await read(NOW + 2 * 60_000);
    assert.equal(normals, 2 * all);
    assert.ok(v.stations.every((s) => s.hasNormals), "a failed re-read keeps the figures up");
    await read(NOW + 3 * 60_000);
    assert.equal(normals, 2 * all, "and waits its ten minutes");
    down = false;
    await read(NOW + 20 * 60_000);
    await read(NOW + 21 * 60_000);
    assert.equal(normals, 3 * all, "then once");
    assert.equal(blend, 1, "the blend has its own version");
  });
});

test("a world index is read again in the same session after a parser change, once, and not while Yahoo's pause stands", async () => {
  const sql = await migratedDb();
  const { collectSignalWorld } = await import("../signals/world-indexes.server.ts");
  const { REFUSAL_KEY } = await import("../breakout-forward.server.ts");
  const asked: string[] = [];
  const run = (now: number) => collectSignalWorld(sql, { now, day: "2026-12-21", spy: async () => [], indexes: async () => [{ id: "^A", name: "A" }, { id: "^B", name: "B" }], closes: async (c) => (asked.push(c.id), []) });
  await run(NOW);
  assert.match(await run(NOW + HOUR), /done/);
  assert.equal(asked.length, 2);
  await atVersion("signals1-world", 2, async () => {
    await sql`insert into kv (key, value, at) values (${REFUSAL_KEY}, ${JSON.stringify({ status: 429, at: new Date(NOW).toISOString() })}::jsonb, now())`;
    assert.match(await run(NOW + 2 * HOUR), /paused/);
    await sql`delete from kv where key = ${REFUSAL_KEY}`;
    await run(NOW + 3 * HOUR);
    await run(NOW + 4 * HOUR);
    assert.deepEqual(asked, ["^A", "^B", "^A", "^B"]);
  });
});

test("the House members are read again the same day after a parser change, once", async () => {
  const sql = await migratedDb();
  const { collectCongressTrades } = await import("../congress-trades.server.ts");
  let lists = 0;
  const fetchImpl = (async (url: string) => {
    if (new URL(url).host !== "raw.githubusercontent.com") return new Response("", { status: 404 });
    lists++;
    return new Response(readFileSync(`${ROOT}data/fixtures/congress/${url.split("/").pop()}`), { headers: { "content-type": "text/plain" } });
  }) as never;
  const run = (now: number) => collectCongressTrades(sql, { fetchImpl, spark: async () => new Map(), gapMs: 0, budgetMs: 60_000, now: () => now });
  await run(NOW);
  await run(NOW + HOUR);
  assert.equal(lists, 3);
  await atVersion("feed:congress-legislators", 2, async () => {
    await run(NOW + 2 * HOUR);
    await run(NOW + 3 * HOUR);
    assert.equal(lists, 6);
  });
});

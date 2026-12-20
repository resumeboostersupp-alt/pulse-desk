// The daily health check end to end against an in-memory Postgres (PGlite) with the site's own migrations, and fakes
// for everything the bundler builds in. No network: the global fetch is replaced by a counter before anything runs,
// and a tab that asks for outside data is refused before that counter is reached.
//
//   node --experimental-strip-types --test src/lib/health-daily.server.test.ts
import { closeAfter } from "./test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "./db.ts";

let sent = 0;
globalThis.fetch = (async () => {
  sent++;
  return new Response("{}", { status: 200 });
}) as typeof fetch;

const { runDailyHealth, loadDailyHealth, DAILY_KEY, DAILY_LOG_KEY } = await import("./health-daily.server.ts");
const { TICK_MS } = await import("./function-limits.ts");
type Deps = import("./health-daily.server.ts").Deps;

async function memoryDb(): Promise<{ sql: Sql; exec: (q: string) => Promise<unknown> }> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  const root = new URL("../../migrations/", import.meta.url);
  for (const f of ["0001_ledger.sql", "0002_screen.sql", "0003_kv.sql", "0019_audit_indexes.sql"]) await pg.exec(readFileSync(new URL(f, root), "utf8"));
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return { sql, exec: (q) => pg.exec(q) };
}

function deps(over: Partial<Deps> = {}): Deps {
  return {
    register: async () => [{ id: "t1" }, { id: "t2" }],
    ledger: async () => ({ ids: ["t1", "t2"], verdictOf: async (id) => ({ verdict: id === "t1" ? "did not pass" : "passed", file: `src/lib/${id}-results.ts` }) }),
    openFile: async () => ({ x: { generatedAt: new Date().toISOString() } }),
    macroTakenAt: async () => new Date().toISOString(),
    universeSize: async () => 4,
    lastFullMonth: () => "2026-11",
    keysSet: () => ["FRED_API_KEY"],
    tickMs: TICK_MS,
    tabs: [
      { id: "stored", name: "A stored tab", load: async (sql) => (await sql`select count(*)::int as n from kv`)[0] },
      { id: "live", name: "A tab that reads live data", load: async () => { try { await fetch("https://example.invalid/x"); return { got: true }; } catch { return { got: false }; } } },
      { id: "poison", name: "A tab with a bad figure", load: async () => ({ rate: NaN }) },
    ],
    ...over,
  };
}

test("an empty database is red, says so in plain words, stores its result and log, and sends nothing outside", async () => {
  const { sql } = await memoryDb();
  const before = sent;
  const h = await runDailyHealth(sql, deps(), new Date("2026-12-05T13:40:00Z"));
  assert.equal(sent, before, "no outside request was sent");
  assert.equal(h.ok, false);
  assert.equal(h.level, "red");
  const text = JSON.stringify(h.items);
  assert.doesNotMatch(text.replace(/rate = NaN/, ""), /NaN|undefined|Invalid Date/);
  assert.match(text, /The collector has not finished a run/);
  assert.match(text, /No stock session is stored/);
  const live = h.items.find((i) => i.id === "tab-live")!;
  assert.equal(live.level, "green");
  assert.match(live.text, /asked for live data, which this check does not send/);
  assert.equal(h.items.find((i) => i.id === "tab-poison")!.level, "red");
  const kept = await loadDailyHealth(sql);
  assert.equal(kept.health?.at, h.at);
  assert.equal(kept.log.length, 1);
  assert.deepEqual(kept.health?.keysSet, ["FRED_API_KEY"]);
  // Outside the check, fetch is the process's own again.
  await fetch("https://example.invalid/y");
  assert.equal(sent, before + 1);
});

test("a database the collector has been filling reads green where it should, and a lost key turns red", async () => {
  const { sql, exec } = await memoryDb();
  // Runs every 15 minutes for a day, each with its started marker.
  for (let i = 0; i < 96; i++) {
    await exec(`insert into collector_runs (at, ok, ms, note) values (now() - interval '${i * 15 + 1} minutes', true, 0, 'started')`);
    await exec(`insert into collector_runs (at, ok, ms, note) values (now() - interval '${i * 15} minutes', true, 40000, 'via pinger · prices 12 · crowd graded 3')`);
  }
  await exec(`insert into price_points (symbol, kind, at, price) values ('BTC-USD@coinbase', 'crypto', now() - interval '10 minutes', 90000)`);
  await exec(`insert into estimates (kind, subject, slot, made_at, due_at, detail) values ('crowd', 'K1', 'd', now() - interval '1 hour', now() + interval '1 day', '{}')`);
  await exec(`insert into kv (key, value) values ('source-watch', '{"at":"2026-12-05T13:00:00Z","ok":true,"counts":{"total":1,"ok":1,"pausedReader":0,"trouble":0,"needsKey":0,"notProbed":0},"alarms":[],"watch":[],"lifted":[]}')`);
  await exec(`insert into kv (key, value) values ('daily-health', '{"keysSet":["FRED_API_KEY","EIA_API_KEY"]}')`);
  // The board as stored ten minutes ago: four coins, each with a trade time a minute before the read.
  const readAt = Date.now() - 10 * 60_000;
  const coins = ["BTC", "ETH", "SOL", "XRP"].map((c) => ({ id: `${c}-USD`, symbol: c, name: c, kind: "crypto", price: 1, change: 0, asOf: readAt - 60_000 }));
  await sql`insert into kv (key, value) values ('board-quotes:v1:crypto', ${JSON.stringify({ at: readAt, rows: coins })}::jsonb)`;
  await sql`insert into kv (key, value) values ('feed:deribit-vol', ${JSON.stringify({ at: Date.now() - 3600_000, data: {} })}::jsonb)`;
  // The listed-stock directory keeps its read time as an ISO "builtAt", not a number "at" (debug 2026-12-07: read as never read).
  await sql`insert into kv (key, value) values ('feed:listed-directory', ${JSON.stringify({ builtAt: new Date(Date.now() - 5 * 3600_000).toISOString(), total: 1, byKind: {}, byExchange: {}, rows: [] })}::jsonb)`;
  const h = await runDailyHealth(sql, deps({ tabs: [] }));
  const level = (id: string) => h.items.find((i) => i.id === id)?.level;
  assert.equal(level("collector-last"), "green");
  assert.equal(level("collector-killed"), "green");
  assert.equal(level("prices-crypto"), "green");
  assert.equal(level("kind-crowd"), "green");
  assert.equal(level("watch"), "green");
  assert.equal(level("register-ledger"), "green");
  assert.equal(level("keys"), "red", "EIA_API_KEY was set at the last check and is not now");
  assert.equal(level("feed-board"), "green");
  assert.equal(level("feed-board-crypto"), "green");
  assert.match(h.items.find((i) => i.id === "feed-board-crypto")!.text, /4 on time, 0 late, 0 with no trade time/);
  assert.equal(level("feed-stores"), "green");
  assert.equal(level("feed-options"), "amber", "no chains stored");
  const [log] = await sql<{ value: unknown }>`select value from kv where key = ${DAILY_LOG_KEY}`;
  assert.ok(Array.isArray(log.value));
  const [row] = await sql<{ n: number }>`select count(*)::int as n from kv where key = ${DAILY_KEY}`;
  assert.equal(row.n, 1);
});

// green1 (2026-12-19): four records read red for voids that were their graders' own by-design closures.
test("rows a grader closes by design are not voids; a real void still counts", async () => {
  const { sql, exec } = await memoryDb();
  const row = (kind: string, slot: string, hit: string, outcome: unknown) =>
    exec(`insert into estimates (kind, subject, slot, made_at, due_at, graded_at, hit, outcome, detail) values ('${kind}', 'S', '${slot}', now() - interval '3 days', now() - interval '2 days', now() - interval '1 day', ${hit}, '${JSON.stringify(outcome)}', '{}')`);
  for (let i = 0; i < 30; i++) {
    await row("c4-explode", `old${i}`, "null", { ungraded: "superseded by a later row before the report" });
    await row("after-hours-snap", `s${i}`, "null", { notGraded: "kept for the page only" });
    await row("nfl-injury-benefit", `n${i}`, "null", { kind: "not a case", why: "he played" });
  }
  for (let i = 0; i < 25; i++) {
    await row("c4-explode", `g${i}`, i % 2 ? "true" : "false", { move: 0.1, big: false });
    await row("after-hours-snap", `T2000-${i}`, "null", { version: 1, rows: [{ s: "X" }] });
    await row("nfl-injury-benefit", `c${i}`, "null", { kind: "case", d: null });
    await row("c5-cal", `v${i}`, "null", { ungraded: "date moved or no close around it" });
  }
  const h = await runDailyHealth(sql, deps({ tabs: [] }));
  const item = (k: string) => h.items.find((i) => i.id === `kind-${k}`)!;
  for (const k of ["c4-explode", "after-hours-snap", "nfl-injury-benefit"]) {
    assert.doesNotMatch(item(k).text, /voided/, `${k}: ${item(k).text}`);
    assert.notEqual(item(k).level, "red", k);
  }
  assert.match(item("c5-cal").text, /25 of 25 graded in the last week were voided/);
  assert.equal(item("c5-cal").level, "red");
});

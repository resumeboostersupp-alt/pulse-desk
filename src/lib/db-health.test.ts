// node --experimental-strip-types --test src/lib/db-health.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { readdirSync, readFileSync } from "node:fs";
import { dailyGrowth, emptyDbFacts, judgeDb, keepSnapshots, kvFamilies, kvFamilyOf, previousSnapshot, snapshotOf, type DbFacts, type TableStat } from "./db-health.ts";
import { EXPIRY_RULES, KEEP_FAMILIES, ruleForFamily, STORE_RULES } from "./retention.ts";

const NOW = Date.parse("2026-12-07T13:40:00Z");
const H = 3600_000;
const table = (over: Partial<TableStat> & { table: string }): TableStat => ({ totalBytes: 1e6, rowsEst: 1000, live: 1000, dead: 0, seqScan: 0, seqRead: 0, idxScan: 0, modSinceAnalyze: 0, lastVacuum: null, lastAnalyze: new Date(NOW - H).toISOString(), ...over });

/** The live figures of the 2026-12-07 read (/api/collect?only=db-audit), trimmed to the biggest tables. */
const live = (over: Partial<DbFacts> = {}): DbFacts => ({
  now: NOW,
  sizeBytes: 247_742_464,
  capBytes: null,
  tables: [
    table({ table: "bets", totalBytes: 158_826_496, rowsEst: 135_851, live: 135_851, dead: 623, seqScan: 228_697, seqRead: 19_014_534_540, idxScan: 8_804_190 }),
    table({ table: "estimates", totalBytes: 20_660_224, rowsEst: 25_251, live: 25_251, dead: 306, seqScan: 750, seqRead: 6_662_413, idxScan: 260_348 }),
    table({ table: "bet_marks", totalBytes: 18_923_520, rowsEst: 93_620, live: 93_620, seqScan: 592, seqRead: 36_400_436, idxScan: 2_263_943 }),
    table({ table: "kv", totalBytes: 8_429_568, rowsEst: 2_749, live: 2_749, dead: 141 }),
  ],
  unusedIndexes: [{ table: "bet_ticks", index: "bet_ticks_pair", bytes: 106_496, scans: 0 }],
  statements: [
    { query: "with poly as ( select * from bets where venue = $1 and match_key <> $2", calls: 7, meanMs: 16_918.3, totalMs: 118_428 },
    { query: "select venue, id, event_id from bets where seen_at > now() - interval $1", calls: 127, meanMs: 193.1, totalMs: 24_518 },
  ],
  connections: { open: 7, max: 901, idleInTx: 0 },
  tempBytes: 546_530_492_119,
  kv: [
    { family: "feed:", keys: 150, bytes: 1_007_782, oldest: null },
    { family: "cheap-growth-figs:", keys: 817, bytes: 997_633, oldest: null },
    { family: "(single keys)", keys: 120, bytes: 900_000, oldest: null },
  ],
  expiredLocks: 2,
  oldest: [{ store: "price_points", oldest: "2026-11-27 18:00:00+00" }],
  previous: null,
  upkeep: { at: NOW - 2 * H, note: "0 expired page locks removed; no table needed analyzing", deleted: {}, analyzed: [] },
  ...over,
});
const level = (items: ReturnType<typeof judgeDb>, id: string) => items.find((i) => i.id === id)?.level;

test("the 2026-12-07 live figures: size reported (cap unknown), bets flagged as read end to end, the 16.9 s statement amber, nothing red", () => {
  const items = judgeDb(live());
  assert.equal(items.filter((i) => i.level === "red").length, 0, items.map((i) => i.text).join("\n"));
  assert.match(items.find((i) => i.id === "db-size")!.text, /247\.7 MB .*storage cap is not visible/);
  assert.equal(level(items, "db-size"), "green");
  assert.equal(level(items, "db-seq"), "amber");
  assert.match(items.find((i) => i.id === "db-seq")!.text, /bets \(228,697 full reads/);
  assert.equal(level(items, "db-statements"), "amber");
  assert.match(items.find((i) => i.id === "db-statements")!.text, /16,918 ms × 7/);
  assert.equal(level(items, "db-connections"), "green");
  assert.equal(level(items, "db-dead"), "green");
  assert.equal(level(items, "db-unused-index"), undefined, "a 106 kB unused index is not worth an amber");
  assert.equal(level(items, "db-upkeep"), "green");
  assert.match(items.find((i) => i.id === "db-kv")!.text, /1,087 keys/);
  for (const i of items) assert.doesNotMatch(i.text, /NaN|undefined|Invalid Date/, i.text);
});

test("growth over 5% a day is amber (only tables of 5 MB or more); the day's full reads replace the all-time count once a day is kept", () => {
  const prev = snapshotOf(live({ now: NOW - 24 * H }));
  prev.tables.bets = 140_000_000; // +13% in a day
  prev.tables.kv = 8_400_000; // flat
  prev.seq = { bets: 228_697 - 150 }; // 150 full reads in the day: under the 200 a day limit
  const small = table({ table: "gap_log", totalBytes: 131_072 });
  prev.tables.gap_log = 13_000; // +900%, but under 5 MB: noise
  const items = judgeDb(live({ previous: prev, tables: [...live().tables, small] }));
  assert.equal(level(items, "db-growth"), "amber");
  assert.match(items.find((i) => i.id === "db-growth")!.text, /bets \+13% a day/);
  // dataaudit2 M12: a percentage of an early, small size reads like runaway growth; each figure also says MB a day.
  assert.match(items.find((i) => i.id === "db-growth")!.text, /bets \+13% a day \(\+18\.8 MB a day, now 158\.8 MB\)/);
  assert.match(items.find((i) => i.id === "db-size")!.text, /a day since \S+ \([+−][^)]* a day\)/);
  assert.doesNotMatch(items.find((i) => i.id === "db-growth")!.text, /kv|gap_log/);
  assert.equal(level(items, "db-seq"), "green", "the fix shows: few full reads since the kept day");
  prev.seq = { bets: 228_697 - 3_000 };
  assert.equal(level(judgeDb(live({ previous: prev })), "db-seq"), "amber");
  assert.equal(dailyGrowth(NOW, 110, 100, NOW - 2 * 24 * H), 0.05);
  assert.equal(dailyGrowth(NOW, 110, 100, NOW - H), null, "under half a day apart");
  assert.equal(dailyGrowth(NOW, 110, null, NOW - 24 * H), null);
});

test("dead rows: over 20% amber, over 50% red, and only with 10,000 of them", () => {
  const withDead = (dead: number, liveRows: number) => judgeDb(live({ tables: [table({ table: "bets", live: liveRows, dead, rowsEst: liveRows })] }));
  assert.equal(level(withDead(30_000, 100_000), "db-dead"), "amber");
  assert.equal(level(withDead(120_000, 100_000), "db-dead"), "red");
  assert.equal(level(withDead(5_000, 1_000), "db-dead"), "green", "under 10,000 dead rows");
});

test("connections, a stuck transaction, the storage cap and a failed read", () => {
  assert.equal(level(judgeDb(live({ connections: { open: 700, max: 901, idleInTx: 0 } })), "db-connections"), "amber");
  assert.equal(level(judgeDb(live({ connections: { open: 850, max: 901, idleInTx: 0 } })), "db-connections"), "red");
  assert.equal(level(judgeDb(live({ connections: { open: 3, max: 901, idleInTx: 1 } })), "db-connections"), "red");
  assert.equal(level(judgeDb(live({ capBytes: 300_000_000 })), "db-size"), "amber", "82% of a known cap");
  assert.equal(level(judgeDb(live({ capBytes: 250_000_000 })), "db-size"), "red", "99% of a known cap");
  const failed = judgeDb(emptyDbFacts(NOW, "timeout"));
  assert.deepEqual(failed.map((i) => [i.id, i.level]), [["db-read", "amber"]]);
});

test("statements: 'not enabled' without pg_stat_statements; stale statistics and a missing upkeep run are amber", () => {
  assert.match(judgeDb(live({ statements: null })).find((i) => i.id === "db-statements")!.text, /not enabled/);
  const stale = judgeDb(live({ tables: [table({ table: "bet_marks", live: 90_000, rowsEst: 90_000, modSinceAnalyze: 20_000, lastAnalyze: new Date(NOW - 4 * 24 * H).toISOString() })] }));
  assert.equal(level(stale, "db-analyze"), "amber");
  assert.equal(level(judgeDb(live({ upkeep: null })), "db-upkeep"), "amber");
  assert.equal(level(judgeDb(live({ upkeep: { at: NOW - 50 * H, note: "x", deleted: {}, analyzed: [] } })), "db-upkeep"), "amber");
});

test("kv family accounting: families by the first ':', counts and bytes add up, and the SQL agrees with the pure grouping", async () => {
  assert.equal(kvFamilyOf("page-lock:weather"), "page-lock:");
  assert.equal(kvFamilyOf("board-quotes:v1:crypto"), "board-quotes:");
  assert.equal(kvFamilyOf("plays"), "(single keys)");
  assert.equal(kvFamilyOf(":odd"), "(single keys)");
  const rows = [
    { key: "latency:2026-12-07:weather", bytes: 100, at: "2026-12-07T00:00:00Z" },
    { key: "latency:2026-12-01:weather", bytes: 50, at: "2026-12-01T00:00:00Z" },
    { key: "page:weather", bytes: 1000, at: null },
    { key: "plays", bytes: 10, at: "2026-12-05T00:00:00Z" },
  ];
  const fam = kvFamilies(rows);
  assert.deepEqual(fam.map((f) => [f.family, f.keys, f.bytes]), [["page:", 1, 1000], ["latency:", 2, 150], ["(single keys)", 1, 10]]);
  assert.equal(fam.find((f) => f.family === "latency:")!.oldest, "2026-12-01T00:00:00Z");
  assert.equal(fam.reduce((s, f) => s + f.keys, 0), rows.length);

  const { migratedDb } = await import("./test-pglite.ts");
  const { KV_FAMILY_SQL } = await import("./db-health.server.ts");
  const sql = await migratedDb();
  await sql.query(`insert into kv (key, value, at) values ('latency:2026-12-07:weather', '{"n":1}', now()), ('latency:2026-12-06:weather', '{"n":2}', now()), ('page:weather', '{"data":[1,2,3]}', now()), ('plays', '[]', now())`);
  const got = await sql.query<{ family: string; keys: number; bytes: number }>(KV_FAMILY_SQL);
  const byFam = Object.fromEntries(got.map((r) => [r.family, Number(r.keys)]));
  assert.deepEqual(byFam, { "latency:": 2, "page:": 1, "(single keys)": 1 });
  assert.ok(got.every((r) => Number(r.bytes) > 0));
});

test("a kv family growing with no rule is amber; one with a keep or expiry rule is not", () => {
  const prev = snapshotOf(live({ now: NOW - 24 * H }));
  prev.families = { "cheap-growth-figs:": 800, "mystery:": 10, "feed:": 10 };
  const items = judgeDb(live({ previous: prev, kv: [{ family: "mystery:", keys: 400, bytes: 1, oldest: null }, { family: "feed:", keys: 400, bytes: 1, oldest: null }] }));
  assert.equal(level(items, "db-kv-growth"), "amber");
  assert.match(items.find((i) => i.id === "db-kv-growth")!.text, /mystery: 10 → 400 keys/);
  assert.doesNotMatch(items.find((i) => i.id === "db-kv-growth")!.text, /feed:/);
  assert.equal(ruleForFamily("cheap-growth-figs:")?.kind, "keep");
  assert.equal(ruleForFamily("latency:")?.kind, "expires");
  assert.equal(ruleForFamily("page-lock:")?.kind, "expires");
  assert.equal(ruleForFamily("mystery:"), null);
  // dataaudit2 M13: the two families the live Database section listed amber on 2026-12-13 each have a rule.
  assert.equal(ruleForFamily("revgrowth-evidence:")?.kind, "keep");
  assert.equal(ruleForFamily("exchange-requests:")?.kind, "expires");
});

test("retention: every store is still kept, and upkeep owns only the page-lock expiry", () => {
  assert.ok(STORE_RULES.every((r) => r.keep === "keep"));
  assert.deepEqual(EXPIRY_RULES.filter((r) => r.by === "db upkeep").map((r) => r.prefix), ["page-lock:"]);
  assert.ok(KEEP_FAMILIES.every((f) => f.prefix.endsWith(":")));
  const prefixes = [...EXPIRY_RULES.map((r) => r.prefix), ...KEEP_FAMILIES.map((f) => f.prefix)];
  assert.equal(new Set(prefixes).size, prefixes.length, "no family has two rules");
});

test("snapshots: one per UTC day, 14 kept, and the previous one is from an earlier day", () => {
  let list: ReturnType<typeof snapshotOf>[] = [];
  for (let d = 20; d >= 0; d--) list = keepSnapshots(list, snapshotOf(live({ now: NOW - d * 24 * H })));
  assert.equal(list.length, 14);
  assert.equal(list.at(-1)!.day, "2026-12-07");
  list = keepSnapshots(list, snapshotOf(live({ now: NOW + H })));
  assert.equal(list.length, 14, "a second check the same day replaces that day");
  assert.equal(previousSnapshot(list, NOW + 2 * H)!.day, "2026-12-06");
  assert.equal(previousSnapshot([], NOW), null);
  assert.equal(snapshotOf(live()).tables.bets, 158_826_496);
  assert.equal(snapshotOf(live()).seq!.bets, 228_697);
});

test("readDbFacts runs on the real schema (PGLite): sizes, row estimates, kv families, no pg_stat_statements = not enabled", async () => {
  const { migratedDb } = await import("./test-pglite.ts");
  const { readDbFacts } = await import("./db-health.server.ts");
  const sql = await migratedDb();
  await sql.query(`insert into kv (key, value, at) values ('page-lock:weather', '{"until": ${NOW - 3 * H}}', now()), ('feed:x', '{}', now())`);
  await sql.query(`insert into collector_runs (ok, ms, note) values (true, 10, 'x')`);
  const f = await readDbFacts(sql, NOW);
  assert.equal(f.error, null);
  assert.ok(f.sizeBytes! > 0);
  assert.ok(f.tables.some((t) => t.table === "bets"));
  assert.equal(f.statements, null);
  assert.equal(f.expiredLocks, 1);
  assert.ok(f.kv.some((k) => k.family === "page-lock:"));
  assert.ok(f.oldest.find((o) => o.store === "collector_runs")!.oldest);
  assert.ok(f.connections.max! > 0);
  const items = judgeDb(f);
  for (const i of items) assert.doesNotMatch(i.text, /NaN|undefined|Invalid Date/, i.text);
  assert.match(items.find((i) => i.id === "db-statements")!.text, /not enabled/);
});

test("db upkeep (PGLite): removes only page-lock rows past their own expiry plus the grace, re-analyses stale tables, records itself, runs at most hourly", async () => {
  const { migratedDb } = await import("./test-pglite.ts");
  const { dbUpkeep, UPKEEP_KEY } = await import("./db-health.server.ts");
  const sql = await migratedDb();
  const v = (until: number) => JSON.stringify({ until });
  await sql.query(
    `insert into kv (key, value, at) values
      ('page-lock:old', $1::jsonb, now()), ('page-lock:just-expired', $2::jsonb, now()), ('page-lock:held', $3::jsonb, now()), ('page-lock:odd', '{"until":"soon"}', now()),
      ('latency:2026-11-01:weather', '{"n":1}', now() - interval '30 days'), ('page:weather', '{"at":1}', now() - interval '30 days'), ('plays', '[]', now() - interval '400 days')`,
    [v(NOW - H), v(NOW - 60_000), v(NOW + 60_000)],
  );
  await sql.query(`insert into kv (key, value, at) select 'bulk:' || g, '{}'::jsonb, now() from generate_series(1, 3000) g`);
  await sql.query("select pg_stat_force_next_flush()");
  await sql.query("select 1");
  const before = (await sql.query<{ n: number }>("select count(*)::int as n from kv"))[0].n;
  const note = await dbUpkeep(sql, { budgetMs: 10_000 }, { now: () => NOW });
  assert.match(note, /^db upkeep: 1 expired page lock removed; analyzed .*kv/);
  const keys = (await sql.query<{ key: string }>("select key from kv where key not like 'bulk:%' order by key")).map((r) => r.key);
  assert.ok(!keys.includes("page-lock:old"));
  for (const k of ["page-lock:just-expired", "page-lock:held", "page-lock:odd", "latency:2026-11-01:weather", "page:weather", "plays"]) assert.ok(keys.includes(k), `${k} kept`);
  assert.equal(Number((await sql.query<{ n: number }>("select count(*)::int as n from kv where key <> $1", [UPKEEP_KEY]))[0].n), before - 1, "exactly one row deleted");
  const rec = (await sql.query<{ value: { at: number; deleted: Record<string, number>; analyzed: Array<{ table: string }> } }>("select value from kv where key = $1", [UPKEEP_KEY]))[0].value;
  assert.equal(rec.at, NOW);
  assert.deepEqual(rec.deleted, { "page-lock:": 1 });
  assert.ok(rec.analyzed.some((a) => a.table === "kv"));
  // Within the hour it waits; the note reads as routine, never as a fault.
  const again = await dbUpkeep(sql, { budgetMs: 10_000 }, { now: () => NOW + 30 * 60_000 });
  assert.match(again, /waits its turn/);
  const { noteState } = await import("./collector-budget.ts");
  assert.equal(noteState(again), "ok");
  assert.equal(noteState(note), "ok");
  // Out of time is not routine: since bug sweep 3 a step skipped for want of time reads as degraded, so a run that
  // keeps starving its last steps shows up (collector-budget.test.ts holds the same line).
  assert.equal(noteState(await dbUpkeep(sql, { budgetMs: 500 }, { now: () => NOW + 3 * H })), "degraded", "too little time is a step cut short");
  const src = readFileSync(new URL("./db-health.server.ts", import.meta.url), "utf8").replace(/\/\/.*$/gm, "");
  assert.doesNotMatch(src, /vacuum full|truncate|drop table/i);
});

test("the gap pair query uses the match_key index on the Kalshi side and the duplicate check (it re-read every Kalshi row before)", async () => {
  const { migratedDb } = await import("./test-pglite.ts");
  const { GAP_PAIRS_SQL, strictPairsSql } = await import("./bet-gap-sql.ts");
  const sql = await migratedDb();
  await sql.query(`insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, closes_at, url, match_key, seen_at)
    select case when g % 2 = 0 then 'kalshi' else 'polymarket' end, 'id' || g, 'e' || g, 'ev', 'o', 'c', 0.5, 0.4, 0.45, now() + interval '10 days', 'u',
      case when g % 5 = 0 then 'k' || (g / 2) else '' end, now() from generate_series(1, 20000) g`);
  await sql.query("analyze bets");
  for (const text of [GAP_PAIRS_SQL, strictPairsSql(60)]) {
    const plan = (await sql.query<Record<string, unknown>>(`explain ${text}`)).map((r) => String(Object.values(r)[0])).join("\n");
    assert.match(plan, /Index Scan using bets_match_key on bets k\b/, plan);
    assert.match(plan, /Index Scan using bets_match_key on bets k2\b/, plan);
    await sql.query(text);
  }
});

test("migration 0028 sets a statement ceiling on the role, changes no row, and applies twice", async () => {
  const text = readFileSync(new URL("../../migrations/0028_statement_timeout.sql", import.meta.url), "utf8");
  assert.doesNotMatch(text.replace(/--.*$/gm, ""), /\b(delete|drop|truncate|update|insert)\b/i);
  assert.match(text, /statement_timeout = %L', current_user, '120s'/);
  const { migratedDb } = await import("./test-pglite.ts");
  const sql = await migratedDb();
  await sql.query(text);
  await sql.query(text);
});

test("connection hygiene: one pool with a connect timeout, and every page function that reaches the database degrades instead of failing", () => {
  const db = readFileSync(new URL("./db.ts", import.meta.url), "utf8");
  assert.match(db, /new Pool\(\{ connectionString: databaseUrl, \.\.\.POOL_OPTIONS \}\)/);
  assert.match(db, /connectionTimeoutMillis: 15_000/);
  // Only db.ts opens a pool for the app (auth/server.ts is the unused sign-in template, migrate.mjs the deploy step).
  const dir = new URL("./", import.meta.url);
  const pools = readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts")).filter((f) => /new Pool\(/.test(readFileSync(new URL(f, dir), "utf8")));
  assert.deepEqual(pools.sort(), ["auth/server.ts", "db.ts"]);
  // A server function that reads the database catches the failure (in the handler, or in the server module it calls,
  // which then answers with an "unavailable"/"could not be read" shape). Checked by file: catch or a stored answer.
  const CATCH_IN_SERVER_MODULE = new Set(["earnings-outlook.functions.ts", "holdings-extra.functions.ts", "price-target.functions.ts", "options.functions.ts"]);
  const bad: string[] = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".functions.ts"))) {
    const text = readFileSync(new URL(f, dir), "utf8");
    const handlers = (text.match(/createServerFn\(/g) ?? []).length;
    const guards = (text.match(/\bcatch\b|storedAnswer|safe\(/g) ?? []).length;
    if (handlers > guards && !CATCH_IN_SERVER_MODULE.has(f)) bad.push(f);
  }
  assert.deepEqual(bad, []);
  for (const f of CATCH_IN_SERVER_MODULE) {
    const server = readFileSync(new URL(f.replace(".functions.ts", f === "options.functions.ts" ? ".functions.ts" : ".server.ts"), dir), "utf8");
    assert.match(server, /catch/, f);
  }
});

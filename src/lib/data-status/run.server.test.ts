// The data-status step end to end against an in-memory Postgres (PGlite) with every one of the site's migrations, so
// every probe in the registry is proven to parse and run against the real schema.
import { closeAfter } from "../test-pglite.ts";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

const { checkDatasets, runDataStatus, loadDataStatus, deadManAges, runSavedCopies, readSavedCopy, SAVED_KEY, dataStatusView, dailyCheckIdle } = await import("./run.server.ts");
const { DATASETS } = await import("./registry.ts");
const { deadManChecks, deadManLevel } = await import("./dead-man.ts");

async function memoryDb(): Promise<{ sql: Sql; skipped: string[] }> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  const root = new URL("../../../migrations/", import.meta.url);
  const skipped: string[] = [];
  for (const f of readdirSync(root).filter((n) => n.endsWith(".sql")).sort()) {
    try {
      await pg.exec(readFileSync(new URL(f, root), "utf8"));
    } catch {
      skipped.push(f);
    }
  }
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return { sql, skipped };
}

const db = await memoryDb();

test("the data-status migration applies", () => {
  assert.ok(!db.skipped.includes("0087_data_status.sql"), `skipped: ${db.skipped.join(", ")}`);
});

test("every probe of every dataset runs against the real schema", async () => {
  const rows = await checkDatasets(db.sql, Date.now() + 60_000);
  const unread = rows.filter((r) => r.state === "unread").map((r) => `${r.id}: ${r.text}`);
  // A table whose migration PGlite cannot apply would show here; none is expected.
  assert.deepEqual(unread, [], `migrations PGlite skipped: ${db.skipped.join(", ") || "none"}`);
  assert.equal(rows.length, DATASETS.length);
});

test("dataaudit11 G2: every empty-share probe runs against the real schema, and the shares are stored and read back", async () => {
  const { nullSql } = await import("./registry.ts");
  const probed = DATASETS.filter((d) => d.nulls);
  assert.ok(probed.length >= 6);
  for (const d of probed) {
    const [row] = await db.sql.query<Record<string, unknown>>(nullSql(d.nulls!));
    assert.equal(Number(row.n), 0, d.id);
    for (const c of d.nulls!.columns) assert.ok(c in row, `${d.id}.${c}`);
  }
  await db.sql`insert into bets (venue, id, event_id, event, outcome, price, seen_at) values ('kalshi', 'G2-A', 'E', 'e', 'o', 0.5, now()), ('kalshi', 'G2-B', 'E', 'e', 'o', null, now())`;
  await runDataStatus(db.sql, { until: Date.now() + 60_000, force: true });
  const bets = (await loadDataStatus(db.sql)).rows.find((r) => r.id === "bets-lists");
  assert.deepEqual(bets?.nulls?.shares.price, 0.5);
  assert.equal(bets?.nulls?.n, 2);
  await db.sql`delete from bets where id like 'G2-%'`;
  await db.sql`delete from data_status`;
});

test("validity rules find bad rows, and the step keeps its results", async () => {
  await db.sql`insert into screen_days (symbol, day, close, ret1, ret5, ret20, surge, plunge, high63, low63) values ('AAA', current_date, 10, 1.5, 0, 0, false, false, false, false), ('BBB', current_date, 5, 19.95, 0, 0, false, false, false, false), ('CCC', current_date, 0, 0, 0, 0, false, false, false, false)`;
  // AAA's jump has a stored split: not a finding. BBB's +1995% has none (the HPAI case, W1).
  await db.sql`insert into price_adjustments (symbol, effective, factor, kind, ratio, source) values ('AAA', current_date, 0.5, 'split', '2:1', 'test')`;
  const note = await runDataStatus(db.sql, { until: Date.now() + 60_000 });
  assert.match(note, /^data status: \d+ datasets checked/);
  assert.doesNotMatch(note, /\b(failed|stopped|could not)\b/, "a late store must not fail the collector's run");
  const view = await loadDataStatus(db.sql);
  const scan = view.rows.find((r) => r.id === "screen-days");
  assert.ok(scan);
  assert.equal(scan.coverageN, 3);
  assert.deepEqual(scan.findings.map((f) => f.text).sort(), ["1 closes at or below zero on the newest session", "1 day moves over 100% with no split or basis change stored within three days"]);
  assert.match(await runDataStatus(db.sql, { until: Date.now() + 60_000 }), /data status fresh/);
});

test("dead-man ages: amber for what was never written, green once it is", async () => {
  const before = deadManChecks(await deadManAges(db.sql));
  assert.equal(deadManLevel(before), "amber");
  assert.equal(before.find((c) => c.id === "data-status-age")?.ok, true, "the step above just wrote");
  assert.equal(before.find((c) => c.id === "daily-health-age")?.ok, false);
  for (const key of ["daily-health", "source-watch", "feed-monitors", "data-quality", "saved-copy:under-10", "saved-copy:explosive", "marketstack-state"]) {
    await db.sql`insert into kv (key, value, at) values (${key}, '{}'::jsonb, now()) on conflict (key) do update set at = now()`;
  }
  await db.sql`insert into sent_runs (run_id, model, pairs, scored) values ('t1', 'm', 1, 1) on conflict do nothing`;
  const after = deadManChecks({ ...(await deadManAges(db.sql)), "macro-snapshot-age": 2 });
  assert.equal(deadManLevel(after), "green", JSON.stringify(after.filter((c) => !c.ok)));
});

test("saved copies: a fresh copy is not re-read, and a kept copy reads back", async () => {
  await db.sql`insert into kv (key, value, at) values (${SAVED_KEY("under-10")}, ${JSON.stringify({ savedAt: "2026-12-13T00:00:00Z", board: { day: "2026-12-11" } })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = now()`;
  await db.sql`insert into kv (key, value, at) values (${SAVED_KEY("explosive")}, '{}'::jsonb, now()) on conflict (key) do update set at = now()`;
  assert.equal(await runSavedCopies(db.sql, Date.now() + 30_000), "saved copies: under-10 fresh, explosive fresh");
  assert.equal((await readSavedCopy(db.sql, "under-10"))?.savedAt, "2026-12-13T00:00:00Z");
});

test("the Data status view: every dataset, the dead-man checks, both budget systems and the unused list", async () => {
  const v = await dataStatusView(db.sql);
  assert.equal(v.rows.length, DATASETS.length);
  assert.match(v.sentence, /datasets: /);
  assert.ok(v.rows.find((r) => r.id === "screen-days")?.coverage?.startsWith("3 of 3"));
  assert.equal(v.deadMen.length, 10);
  assert.ok(v.budgets.some((b) => b.id === "marketstack" && b.enforced) && v.budgets.some((b) => b.id === "alpaca"));
  assert.ok(v.unused.some((u) => u.name === "Marketstack 15-year histories"));
});

test("the daily check's idle answer: not due while young", async () => {
  assert.match((await dailyCheckIdle(db.sql)) ?? "", /^daily check not due \(last one 0 h old\)$/);
  await db.sql`update kv set at = now() - interval '30 hours' where key = 'daily-health'`;
  assert.equal(await dailyCheckIdle(db.sql), null);
});

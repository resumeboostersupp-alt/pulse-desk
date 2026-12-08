// Collector round 2026-12-08, the database side: the questions list no longer spills its grouping to the temp disk
// (same pages, figure for figure), and the health picture's stored-list counts come from a summary kept after each
// refresh, identical to a full count while no bet has been stored since. In-memory Postgres (PGLite), every migration.
//   node --experimental-strip-types --test src/lib/bets-db-load.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "./test-pglite.ts";

aliasImports();
const { searchQuestions, refreshBetFields } = await import("./bets.server.ts");
const { betsPicture, storeListSummary, keptListRows, LIST_SUMMARY_KEY, LIST_SUMMARY_MAX_MS } = await import("./bets-health.server.ts");

type Sql = Awaited<ReturnType<typeof migratedDb>>;
const pad = (s: string, n: number) => (s + " " + "x".repeat(n)).slice(0, n);

/** n bets: Kalshi events of six rungs (mostly not fields) and Polymarket fields of four, with long titles and links. */
async function fill(sql: Sql, n: number) {
  const soon = Date.now() + 5 * 86400000;
  for (let start = 0; start < n; start += 4000) {
    const rows = [];
    for (let i = start; i < Math.min(n, start + 4000); i++) {
      const kal = i % 3 !== 0;
      const ev = kal ? `KXEV-${Math.floor(i / 6)}` : `${100000 + Math.floor(i / 4)}`;
      rows.push({ venue: kal ? "kalshi" : "polymarket", id: kal ? `${ev}-T${i % 6}` : `${5000000 + i}`, event_id: ev, event: pad(`Will event ${i % 5000} happen before the month ends`, 70 + (i % 3)), outcome: `Outcome ${i}`, category: ["Politics", "Sports", "Economics"][i % 3], price: (i % 97) / 100, volume_day: (i * 37) % 10001, closes_at: new Date(soon + (i % 1000) * 60000).toISOString(), url: `https://example.com/markets/some-long-market-name/${ev.toLowerCase()}/${i % 2 ? "a" : "b"}`, exclusive: !kal });
    }
    await sql.query(
      `insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, closes_at, url, exclusive)
       select venue, id, event_id, event, outcome, category, price, greatest(price - 0.01, 0), least(price + 0.01, 1), volume_day, closes_at, url, exclusive
       from jsonb_to_recordset($1::jsonb) as x(venue text, id text, event_id text, event text, outcome text, category text, price float8, volume_day float8, closes_at timestamptz, url text, exclusive boolean)`,
      [JSON.stringify(rows)],
    );
  }
  await sql.query("analyze bets");
}

test("the questions list groups without spilling to disk, and titles, categories and links are those of the page's own outcomes", async () => {
  const sql = await migratedDb();
  await fill(sql, 12_000);
  await refreshBetFields(sql);
  await sql.query("analyze bet_fields");
  await sql.query("set work_mem = '2MB'");
  // Positive control: the old shape (every bet's title, category and link carried through the grouping's sort and the
  // window total) spills at this size, so a plan without "Disk" below means the new shape fits, not that nothing could.
  const old = (await sql.query(`explain (analyze, costs off) with picked as (select b.venue, b.id, b.event_id, b.event, b.category, b.url, b.price, b.ask, f.field from bets b join bet_fields f using (venue, event_id))
    select venue, k, max(event), max(category), max(url), (array_agg(ask order by price desc nulls last, id collate "C"))[1], count(*) over () from (select *, case when field then 'e:' || event_id else 'b:' || id end as k from picked) p group by venue, k order by 2 limit 50`)) as Array<Record<string, string>>;
  assert.match(old.map((r) => Object.values(r)[0]).join("\n"), /Disk/);
  const plans: string[] = [];
  const real = sql.query;
  sql.query = (async (text: string, params: unknown[] = []) => {
    if (/picked as/.test(text) && /page as/.test(text)) plans.push(((await real(`explain (analyze, costs off) ${text}`, params)) as Array<Record<string, string>>).map((r) => Object.values(r)[0]).join("\n"));
    return real(text, params);
  }) as typeof sql.query;
  const page = await searchQuestions(sql, { venue: "polymarket", category: "Politics" } as never);
  const wide = await searchQuestions(sql, {} as never, { pageSize: 750, outcomes: false });
  sql.query = real;
  assert.equal(plans.length, 2);
  for (const plan of plans) assert.doesNotMatch(plan, /Disk|external/, plan);
  assert.ok(page.rows.length === 50 && wide.rows.length === 750);
  // Each question's title, category and link: max() over its outcomes that pass the page's filters.
  const outcomes = (await sql.query(`select venue, event_id, id, event, category, url from bets`)) as Array<Record<string, string>>;
  for (const [q, filter] of [[page, (o: Record<string, string>) => o.category === "Politics"], [wide, () => true]] as const) {
    for (const row of q.rows.slice(0, 60)) {
      const ref = row.key.slice(2);
      const mine = outcomes.filter((o) => o.venue === row.venue && (row.key.startsWith("e:") ? o.event_id === ref : o.id === ref) && filter(o));
      const max = (k: string) => mine.map((o) => o[k]).sort().at(-1);
      assert.equal(row.category, max("category"));
      assert.equal(row.url, max("url"));
      if (row.exclusive) assert.equal(row.title, max("event"));
    }
  }
});

test("health counts the stored list from the kept summary while no bet is stored since, with the same figures, and live after", async () => {
  const sql = await migratedDb();
  await fill(sql, 600);
  await sql.query(`update bets set seen_at = now() - interval '26 hours', closes_at = now() - interval '30 hours' where id like 'KXEV-1-%'`);
  await sql.query(`update bets set bid = 0.9, ask = 0.2 where id = 'KXEV-2-T1'`);
  const live = await betsPicture(sql);
  assert.equal(live.listAsOf, null);
  assert.match(await storeListSummary(sql), /list counts kept \(600 bets\)/);
  const kept = await betsPicture(sql);
  assert.ok(kept.listAsOf, "the picture says when the counts were made");
  for (const venue of ["kalshi", "polymarket"] as const) {
    const a = live.venues[venue];
    const b = kept.venues[venue];
    for (const k of ["open", "newestSeen", "oldestSeen", "seen30", "seen120", "seen1440", "twoSided", "bidAboveAsk", "outsideUnit", "emptyOutcome", "closedListed"] as const) assert.deepEqual(b[k], a[k], `${venue} ${k}`);
    // Ages are worked out at read time from the kept times: the same to well under a second.
    for (const k of ["newestAgeMin", "oldestAgeMin"] as const) assert.ok(Math.abs(Number(b[k]) - Number(a[k])) < 0.05, `${venue} ${k} ${a[k]} ${b[k]}`);
  }
  assert.equal(kept.venues.kalshi.closedListed, 4, "the four Kalshi rungs of KXEV-1");
  assert.equal(kept.venues.kalshi.bidAboveAsk, 1);
  // A bet stored after the summary: the kept counts no longer stand in, the picture counts live.
  await sql.query(`insert into bets (venue, id, event_id, event, outcome, price, volume_day) values ('kalshi', 'NEW-1', 'NEW', 'New', 'Yes', 0.5, 1)`);
  const after = await betsPicture(sql);
  assert.equal(after.listAsOf, null);
  assert.equal(after.venues.kalshi.open, live.venues.kalshi.open + 1);
  // A summary that could not be made is removed, never left to stand in.
  await sql.query(`insert into kv (key, value, at) values ($1, '{"seen":null,"at":0,"rows":[]}'::jsonb, now()) on conflict (key) do update set value = excluded.value`, [LIST_SUMMARY_KEY]);
  const broken = Object.assign(async () => [], { query: async () => { throw new Error("database gone"); } }) as unknown as Sql;
  assert.match(await storeListSummary(broken), /not kept: database gone/);
});

test("kept counts stand in only while current", () => {
  const at = Date.parse("2026-12-08T14:00:00Z");
  const value = { seen: "2026-12-08 13:59:00+00", at, rows: [{ venue: "kalshi", open: 3, newest_ms: at - 60_000, oldest_ms: at - 3_600_000 }] };
  const ok = keptListRows(value, "2026-12-08 13:59:00+00", at + 10 * 60_000);
  assert.ok(ok);
  assert.equal(ok!.asOf, "2026-12-08T14:00:00.000Z");
  assert.equal(ok!.rows[0].newest_age, 11);
  assert.equal(ok!.rows[0].oldest_age, 70);
  assert.equal(keptListRows(value, "2026-12-08 14:10:00+00", at + 60_000), null, "a bet stored since");
  assert.equal(keptListRows(value, value.seen, at + LIST_SUMMARY_MAX_MS), null, "too old");
  assert.equal(keptListRows(value, value.seen, at - 5 * 60_000), null, "from the future");
  assert.equal(keptListRows({ at: "x" }, null, at), null, "not the expected shape");
  assert.ok(keptListRows(JSON.stringify(value), value.seen, at), "kept as text works too");
});

test("db-explain measures the questions statement with its buffers, so its temp use can be read live", async () => {
  const sql = await migratedDb();
  await fill(sql, 300);
  await refreshBetFields(sql);
  const { explainHot } = await import("./db-health.server.ts");
  const out = await explainHot(sql);
  const plan = (out.questions ?? []).join("\n");
  assert.match(plan, /WindowAgg/);
  assert.match(plan, /Execution Time/);
  assert.doesNotMatch(plan, /could not plan|temp written/);
});

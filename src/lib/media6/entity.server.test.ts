// The media6 features job against an in-memory Postgres (PGlite) with every migration. No request anywhere.
// SYNTHETIC stories and outlets.
//   node --experimental-strip-types --test src/lib/media6/entity.server.test.ts
import { closeAfter } from "../test-pglite.ts";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

const M = await import("./entity.server.ts");

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  const root = new URL("../../../migrations/", import.meta.url);
  for (const f of readdirSync(root).filter((n) => n.endsWith(".sql")).sort()) {
    try {
      await pg.exec(readFileSync(new URL(f, root), "utf8"));
    } catch {
      // a migration PGlite cannot run (extensions); the tables used here do not depend on it
    }
  }
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

const T = Date.parse("2026-12-15T12:32:00Z");
const H = 3_600_000;

async function seeded(): Promise<Sql> {
  const sql = await memoryDb();
  let n = 0;
  const add = async (title: string, hoursAgo: number, opts: { ticker?: string; coin?: string; source?: string; storedLag?: number } = {}) => {
    n++;
    const pub = new Date(T - hoursAgo * H).toISOString();
    const fetched = new Date(T - hoursAgo * H + (opts.storedLag ?? 0.5) * H).toISOString();
    await sql`insert into news_items (id, source, lane, url, title, title_norm, snippet, published, fetched, tickers, coins, cluster)
      values (${`n${n}`}, ${opts.source ?? "cnbc-earnings"}, 'markets', ${`https://news.example/${n}`}, ${title}, ${title.toLowerCase()}, '', ${pub}::timestamptz, ${fetched}::timestamptz, ${opts.ticker ? [opts.ticker] : []}::text[], ${opts.coin ? [opts.coin] : []}::text[], ${`c${n}`})`;
  };
  for (let d = 2; d <= 12; d++) await add(d % 2 ? "Nvidia wins new chip contract" : "Nvidia faces lawsuit over chip design", d * 24 + d, { ticker: "NVDA" });
  await add("Nvidia upgraded to Buy at a major bank", 3, { ticker: "NVDA" });
  await add("Nvidia slashes guidance", 1, { ticker: "NVDA", storedLag: 2 }); // stored one hour AFTER the as-of time
  await add("Bitcoin ETF approval lifts bitcoin", 5, { coin: "BTC" });
  await add("Bitcoin miners face outage", 30, { coin: "BTC" });
  await add("Oil prices surge as refinery attack disrupts supply", 4);
  return sql;
}

test("the job writes one row per asset as of its run, from stories stored by then only, and only once a day", async () => {
  const sql = await seeded();
  const run = await M.runMedia6Features(sql, { now: T });
  assert.equal(run.ok, true);
  assert.ok(run.rows >= 2, run.note);
  const nv = await M.latestFeatures(sql, "equity", "NVDA");
  assert.ok(nv);
  assert.equal(nv.as_of, new Date(T).toISOString());
  assert.equal(nv.reader, "rules-v3");
  assert.equal(nv.novel_24h, 1, "the guidance cut was stored after the as-of time");
  assert.ok(nv.surprise != null && nv.surprise > 0);
  assert.equal(nv.drivers[0].title, "Nvidia upgraded to Buy at a major bank");
  assert.ok(await M.latestFeatures(sql, "crypto", "BTC"));
  assert.ok(await M.latestFeatures(sql, "futures", "CL=F"));
  const again = await M.runMedia6Features(sql, { now: T + 2 * H });
  assert.match(again.note, /up to date/);
  assert.equal(again.rows, 0);
});

test("a model reading at a time sees only rows known by then", async () => {
  const sql = await seeded();
  await M.runMedia6Features(sql, { now: T });
  assert.equal((await M.featuresKnownBy(sql, new Date(T - 60_000).toISOString())).length, 0);
  // known_at is the database's own clock when the row was written, so "after it" is after both that and the as-of time.
  const rows = await M.featuresKnownBy(sql, new Date(Math.max(T, Date.now()) + 60_000).toISOString(), "equity");
  assert.deepEqual(rows.map((r) => r.entity), ["NVDA"]);
});

test("the page's asset maps to where its features are stored", () => {
  assert.deepEqual(M.featureKey("equity", "nvda"), { kind: "equity", entity: "NVDA" });
  assert.deepEqual(M.featureKey("crypto", "BTC-USD"), { kind: "crypto", entity: "BTC" });
  assert.deepEqual(M.featureKey("futures", "CL=F"), { kind: "futures", entity: "CL=F" });
  assert.equal(M.featureKey("crypto", "NOTACOIN-USD"), null);
});

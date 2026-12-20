// media7 coverage audit and the gap-first news rotation, against an in-memory Postgres (PGlite) with every migration.
// SYNTHETIC listings and stories; times relative to the clock. No request anywhere.
//   node --experimental-strip-types --test src/lib/media7/coverage.server.test.ts
import { closeAfter } from "../test-pglite.ts";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { auditCoverage, gapQueue, mixRotation, tierOf } from "./coverage.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
const C = await import("./coverage.server.ts");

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

const NOW = Date.now();
const H = 3_600_000;

async function seeded(): Promise<Sql> {
  const sql = await memoryDb();
  const list: Array<[string, number | null, number | null, number | null, number]> = [
    // symbol, cap ($M), dollar volume, verdict, close
    ["AAPL", 3_000_000, 9e9, 1, 200],
    ["MIDC", 5_000, 5e7, null, 40],
    ["SMOL", 800, 9e6, 2, 6],
    ["TINY", 50, 2e5, null, 1.5],
    ["DARK", 1_500, 8e7, null, 25],
    ["NOCP", null, 1e6, null, 3],
  ];
  for (const [symbol, cap, dv, v, close] of list) {
    await sql`insert into screener_rows (symbol, name, venue, exchange, kind, cap, band, close, day, dollar_vol, verdict) values (${symbol}, ${symbol}, 'us', 'NASDAQ', 'stock', ${cap}, 'x', ${close}, current_date, ${dv}, ${v})`;
  }
  let n = 0;
  const add = async (ticker: string, hoursAgo: number, source: string, url: string) => {
    n++;
    const at = new Date(NOW - hoursAgo * H).toISOString();
    await sql`insert into news_items (id, source, lane, url, title, title_norm, snippet, published, fetched, tickers, coins, cluster)
      values (${`n${n}`}, ${source}, 'markets', ${url}, ${`Story ${n}`}, ${`story ${n}`}, '', ${at}::timestamptz, ${at}::timestamptz, ${[ticker]}::text[], ${[]}::text[], ${`c${n}`})`;
  };
  await add("AAPL", 2, "cnbc-earnings", "https://www.cnbc.com/a1");
  await add("AAPL", 30, "benzinga", "https://www.benzinga.com/a2");
  await add("MIDC", 24 * 20, "prnewswire", "https://www.prnewswire.com/m1"); // only an old company release
  await add("SMOL", 5, "globenewswire", "https://www.globenewswire.com/s1");
  await add("GONE", 5, "cnbc-earnings", "https://www.cnbc.com/g1"); // tagged, not listed
  await sql`insert into kv (key, value, at) values ('catalysts5-calendar', ${JSON.stringify({ rows: [{ symbol: "SMOL" }, { symbol: "DARK" }] })}::jsonb, now())`;
  return sql;
}

test("tiers use the Screener store's unit ($ millions)", () => {
  assert.equal(tierOf(3_000_000), "large");
  assert.equal(tierOf(5_000), "mid");
  assert.equal(tierOf(800), "small");
  assert.equal(tierOf(50), "micro");
  assert.equal(tierOf(null), "unknown");
});

test("the audit counts stories, independent stories, catalysts and the biggest gaps", async () => {
  const sql = await seeded();
  const a = await C.coverageAudit(sql, NOW, true);
  assert.equal(a.listings, 6);
  const t = Object.fromEntries(a.tiers.map((x) => [x.tier, x]));
  assert.equal(t.large.story7, 1);
  assert.equal(t.large.independent37, 1);
  assert.equal(t.mid.story7, 0);
  assert.equal(t.mid.story37, 1);
  assert.equal(t.mid.independent37, 0, "a company's own release is not independent");
  assert.equal(t.small.catalyst, 2);
  assert.equal(a.buy.listings, 2);
  assert.equal(a.buy.story7, 2);
  assert.equal(a.under10.listings, 3);
  // DARK is the most traded listing with no story; MIDC has an old one, so it is not a gap
  assert.deepEqual(a.gaps.map((g) => g.symbol), ["DARK", "NOCP", "TINY"]);
  assert.ok(a.bySource.find((s) => s.source === "cnbc-earnings")!.stories >= 2);
  // kept: a second read inside 6 hours returns the kept copy
  const again = await C.coverageAudit(sql, NOW + H);
  assert.equal(again.at, a.at);
});

test("the gap-first queue: no story in 7 days, BUY first, then the most traded", async () => {
  const sql = await seeded();
  const q = await C.gapQueueFor(sql, NOW);
  assert.deepEqual(q, ["DARK", "MIDC", "NOCP", "TINY"]);
  assert.deepEqual(mixRotation(q!, ["AAPL", "MSFT"]), ["DARK", "MIDC", "NOCP", "AAPL", "TINY", "MSFT"]);
  assert.deepEqual(mixRotation([], ["AAPL"]), ["AAPL"]);
  assert.deepEqual(gapQueue([{ symbol: "BRK.B", cap: 1, dollarVol: 1, buy: false, under10: false }], new Map()), [], "only plain tickers fit the feed's address");
});

test("an empty store gives an empty audit, not an error", () => {
  const a = auditCoverage([], new Map(), new Set(), new Set(), [], NOW);
  assert.equal(a.listings, 0);
  assert.equal(a.gaps.length, 0);
});

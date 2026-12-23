import "../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import { closeAfter } from "./test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { lagRow, loadRevenueLag, parseCloses, type DayClose } from "./revenue-lag.server.ts";
import { SecRefused, type SecFacts } from "./outside/sec-facts.ts";

const facts = (vals: number[], filed: string | null = "2026-11-05"): SecFacts => ({
  // quarter ends three months apart, the newest 2026-09-30
  quarters: vals.map((val, i) => {
    const d = new Date(Date.UTC(2026, 9 - 3 * (vals.length - 1 - i), 0));
    return { end: d.toISOString().slice(0, 10), val, form: "10-Q" };
  }),
  filed, tag: "Revenues",
});
const closes = (n: number, first: number, last: number): DayClose[] => Array.from({ length: n }, (_, i) => ({ day: new Date(Date.UTC(2026, 7, 1) + i * 86400_000).toISOString().slice(0, 10), close: first + ((last - first) * i) / (n - 1) }));

test("one row: quarter and year changes, the price over 63 sessions and since the filing, and the flag", () => {
  const c = closes(120, 100, 105);
  const r = lagRow("AAA", "Aaa", facts([80, 90, 95, 100, 100, 120]), c, "2026-12-02")!;
  assert.ok(Math.abs(r.qoq - 0.2) < 1e-12);
  assert.ok(Math.abs((r.yoy as number) - (120 / 90 - 1)) < 1e-12);
  assert.equal(r.yearAgo, 90);
  assert.ok(Math.abs(r.priceChange - (105 / c[119 - 63].close - 1)) < 1e-12);
  assert.ok(r.sinceFiled != null && r.sinceFiled > 0);
  assert.ok(r.hit && Math.abs(r.lag - (r.qoq - r.priceChange)) < 1e-12);
  assert.equal(r.quarters.length, 6);
  assert.equal(lagRow("AAA", "Aaa", facts([100, 105]), c, "2026-12-02")!.hit, false, "revenue up under 10%: not flagged");
  assert.equal(lagRow("AAA", "Aaa", facts([100, 112]), closes(120, 100, 140), "2026-12-02")!.hit, false, "the price rose more than revenue: not flagged");
  assert.equal(lagRow("AAA", "Aaa", facts([100, 120]), closes(40, 100, 105), "2026-12-02"), null, "too little price history");
  assert.equal(lagRow("AAA", "Aaa", facts([100, 120]), c, "2027-08-01"), null, "a stale quarter is not compared");
  assert.equal(lagRow("AAA", "Aaa", facts([120]), c, "2026-12-02"), null);
  assert.equal(lagRow("AAA", "Aaa", facts([100, 120], null), c, "2026-12-02")!.sinceFiled, null);
  assert.deepEqual(parseCloses({ chart: { result: [{ timestamp: [1796083200, 1796169600], indicators: { quote: [{ close: [10, null] }] } }] } }).map((x) => x.close), [10]);
  assert.deepEqual(parseCloses(null), []);
});

async function memory() {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec("create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());");
  return (async (strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += "$" + (i + 1) + strings[i + 1]));
    return (await pg.query(text, values)).rows;
  }) as never;
}

test("the loader: reads each company once a day, keeps unreadable ones, and stops for a day when the SEC refuses", async () => {
  const sql = await memory();
  const now = Date.parse("2026-12-02T15:00:00Z");
  const companies: Array<[string, string]> = [["AAA", "Aaa"], ["BBB", "Bbb"], ["CCC", "Ccc"], ["ZZZ", "No such"]];
  let tickerCalls = 0;
  const asked: string[] = [];
  const deps = {
    sql, companies,
    tickers: async () => {
      tickerCalls += 1;
      return { AAA: "0000000001", BBB: "0000000002", CCC: "0000000003" };
    },
    facts: async (cik: string) => {
      asked.push(cik);
      return cik.endsWith("1") ? facts([100, 130]) : cik.endsWith("2") ? facts([100, 101]) : facts([5]);
    },
    closes: async () => closes(120, 100, 105),
  };
  const v = await loadRevenueLag(now, deps);
  assert.deepEqual(v.rows.map((r) => [r.symbol, r.hit]), [["AAA", true], ["BBB", false]]);
  assert.deepEqual([v.hits, v.total, v.read, v.waiting, v.unreadable.join()], [1, 4, 3, 1, "CCC"]);
  await loadRevenueLag(now + 3600_000, deps);
  assert.equal(asked.length, 3, "kept a day");
  assert.equal(tickerCalls, 2, "a symbol the SEC list lacks is looked for again, the facts are not");
  await loadRevenueLag(now + 25 * 3600_000, deps);
  assert.equal(asked.length, 6, "read again after a day");

  const sql2 = await memory();
  let n = 0;
  const refusing = { ...deps, sql: sql2, facts: async () => { n += 1; throw new SecRefused(429); } };
  const r = await loadRevenueLag(now, refusing);
  assert.match(r.note ?? "", /turned a request down/);
  assert.equal(r.rows.length, 0);
  const calls = n;
  const again = await loadRevenueLag(now + 3600_000, refusing);
  assert.equal(n, calls, "nothing asked while paused");
  assert.match(again.note ?? "", /not asking it again for a day/);
});

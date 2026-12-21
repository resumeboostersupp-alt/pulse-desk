// learn7: the EPS estimates kept point in time from Alpha Vantage's calendar read (migration 0346, catalysts.server.ts
// keepEstimates), against an in-memory Postgres with every migration.
//   node --experimental-strip-types --test src/lib/eps-estimates.test.ts
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { closeAfter } from "./test-pglite.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
const { collectCatalysts, estimateRows, keepEstimates } = await import("./catalysts.server.ts");

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  const root = new URL("../../migrations/", import.meta.url);
  for (const f of readdirSync(root).filter((n) => n.endsWith(".sql")).sort()) {
    try {
      await pg.exec(readFileSync(new URL(f, root), "utf8"));
    } catch {
      /* an extension PGlite lacks */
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

const row = (symbol: string, estimate: number | null, extra: Partial<{ reportDate: string; fiscalDateEnding: string | null; currency: string }> = {}) => ({ symbol, reportDate: "2027-01-28", fiscalDateEnding: "2026-12-31", estimate, currency: "USD", timing: "a" as const, ...extra });

test("estimateRows: dollar rows with a finite estimate and real days, in the calendar's symbol form, one per quarter", () => {
  const got = estimateRows([row("BRK/B", 5.1), row("AAPL", 2.4), row("AAPL", 2.5), row("SAP", 1.1, { currency: "EUR" }), row("NOEST", null), row("NOQ", 1, { fiscalDateEnding: null }), row("bad sym!", 1)]);
  assert.deepEqual(got, [
    { symbol: "BRK.B", fiscal_end: "2026-12-31", report_date: "2027-01-28", estimate: 5.1 },
    { symbol: "AAPL", fiscal_end: "2026-12-31", report_date: "2027-01-28", estimate: 2.4 },
  ]);
});

test("keepEstimates: the first estimate, then only a revision is a new row; nothing is overwritten", async () => {
  const sql = await memoryDb();
  const t0 = Date.parse("2026-12-21T12:00:00Z");
  assert.equal(await keepEstimates(sql, [row("AAPL", 2.4), row("MSFT", 3.1)], t0), 2);
  assert.equal(await keepEstimates(sql, [row("AAPL", 2.4), row("MSFT", 3.1)], t0 + 86_400_000), 0, "unchanged estimates add nothing");
  assert.equal(await keepEstimates(sql, [row("AAPL", 2.45), row("MSFT", 3.1), row("AAPL", 0.9, { fiscalDateEnding: "2027-03-31", reportDate: "2027-04-30" })], t0 + 2 * 86_400_000), 2);
  // back to an older value is a revision too
  assert.equal(await keepEstimates(sql, [row("AAPL", 2.4)], t0 + 3 * 86_400_000), 1);
  const got = await sql<{ symbol: string; fiscal_end: string; estimate: number }>`select symbol, fiscal_end::text as fiscal_end, estimate from eps_estimates order by symbol, fiscal_end, seen_at`;
  assert.deepEqual(got.map((r) => `${r.symbol} ${r.fiscal_end} ${r.estimate}`), ["AAPL 2026-12-31 2.4", "AAPL 2026-12-31 2.45", "AAPL 2026-12-31 2.4", "AAPL 2027-03-31 0.9", "MSFT 2026-12-31 3.1"]);
});

test("the catalysts step keeps the calendar's estimates when it reads Alpha Vantage, with no extra request", async () => {
  const sql = await memoryDb();
  const now = Date.parse("2026-12-08T22:00:00Z");
  await sql`insert into kv (key, value, at) values ('catalysts-refusal', ${JSON.stringify({ host: "api.nasdaq.com", status: 403, at: "2026-12-08T19:00:00Z" })}::jsonb, now())`;
  const hosts: string[] = [];
  const f = async (u: string) => (hosts.push(new URL(u).host), new Response("{}", { status: 200, headers: { "content-type": "application/json" } }));
  const avCalendar = async () => [row("AAPL", 1.62, { reportDate: "2026-12-10", fiscalDateEnding: "2026-09-30" })];
  const note = await collectCatalysts(sql, { now, fetch: f as never, gapMs: 0, listed: ["AAPL"], finnhubKey: null, avCalendar, budgetMs: 15_000 });
  assert.match(note, /earnings calendar from Alpha Vantage \(1 companies\); 1 new or revised EPS estimates kept/);
  assert.ok(!hosts.includes("api.nasdaq.com"));
  const [kept] = await sql<{ n: number }>`select count(*)::int as n from eps_estimates where symbol = 'AAPL' and estimate = 1.62`;
  assert.equal(kept.n, 1);
});

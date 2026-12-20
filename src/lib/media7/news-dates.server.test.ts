// The stored headlines read for catalyst dates, against an in-memory Postgres (PGlite) with every migration.
// SYNTHETIC stories; every date is relative to the clock. No request anywhere.
import { closeAfter } from "../test-pglite.ts";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
const { storedNewsDates } = await import("./news-dates.server.ts");

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  const root = new URL("../../../migrations/", import.meta.url);
  for (const f of readdirSync(root).filter((n) => n.endsWith(".sql")).sort()) {
    try {
      await pg.exec(readFileSync(new URL(f, root), "utf8"));
    } catch {
      // a migration PGlite cannot run (extensions); the table used here does not depend on it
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
const DAY = 86_400_000;
const words = (ms: number) => new Date(ms).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

test("PDUFA dates and index changes come out of the stored stories, future dates only", async () => {
  const sql = await memoryDb();
  const ahead = NOW + 40 * DAY;
  const past = NOW - 3 * DAY;
  const add = async (id: string, source: string, title: string, snippet: string, tickers: string[]) => {
    const at = new Date(NOW - 5 * DAY).toISOString();
    await sql`insert into news_items (id, source, lane, url, title, title_norm, snippet, published, fetched, tickers, coins, cluster)
      values (${id}, ${source}, 'press', ${`https://www.prnewswire.com/${id}`}, ${title}, ${title.toLowerCase()}, ${snippet}, ${at}::timestamptz, ${at}::timestamptz, ${tickers}::text[], ${[]}::text[], ${id})`;
  };
  await add("p1", "globenewswire", "Acme Bio announces FDA acceptance of its NDA", `The FDA assigned a PDUFA target action date of ${words(ahead)}.`, ["ACME"]);
  await add("p2", "globenewswire", "Beta Bio announces FDA acceptance", `PDUFA target action date of ${words(past)}.`, ["BETA"]);
  await add("p3", "benzinga", "Gamma's PDUFA date of " + words(ahead), "", ["GAMA"]);
  await add("x1", "prnewswire", "Delta Set to Join S&P 500", `S&P Dow Jones Indices will make the change effective prior to the open of trading on ${words(ahead)}.`, ["DLTA"]);
  const out = await storedNewsDates(sql, iso(NOW), NOW);
  assert.deepEqual(out.map((d) => `${d.kind} ${d.symbols[0]} ${d.date}`).sort(), [`fda-decision ACME ${iso(ahead)}`, `index-change DLTA ${iso(ahead)}`]);
});

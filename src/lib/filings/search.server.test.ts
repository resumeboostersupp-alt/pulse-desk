// The filings search and the inventory over an in-memory Postgres (PGlite) with every migration. SYNTHETIC papers of
// made-up companies; no request is made.
import { closeAfter } from "../test-pglite.ts";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { cleanInput } from "./search.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
const S = await import("./search.server.ts");
const { filingsInventory } = await import("./inventory.server.ts");
const NOW = Date.parse("2026-01-20T12:00:00Z");

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  const root = new URL("../../../migrations/", import.meta.url);
  for (const f of readdirSync(root).filter((n) => n.endsWith(".sql")).sort()) {
    try {
      await pg.exec(readFileSync(new URL(f, root), "utf8"));
    } catch {
      /* a migration PGlite cannot run (an extension) is skipped; these tables need none */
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

const paper = async (sql: Sql, n: number, cik: string, form: string, kind: string | null, items: string, filed: string, status = "done") => {
  const acc = `0000001234-26-${String(n).padStart(6, "0")}`, at = `${filed}T21:05:00Z`;
  await sql`insert into sec_filings (accession, cik, form, filed, accepted_at, items) values (${acc}, ${cik}, ${form}, ${filed}::date, ${at}::timestamptz, ${items})`;
  if (kind) await sql`insert into filing_queue (accession, cik, form, kind, filed, accepted_at, items, pass, status) values (${acc}, ${cik}, ${form}, ${kind}, ${filed}::date, ${at}::timestamptz, ${items}, 1, ${status})`;
  return acc;
};

test("the search: by kind, company, days and the words of kept sentences; then the inventory's counts", async () => {
  const sql = await memoryDb();
  for (const [id, name, cik, t] of [["US-ACME", "Acme Rockets", "0000001234", "ACME"], ["US-BOLT", "Bolt Foods", "0000005678", "BOLT"]]) {
    await sql`insert into securities (security_id, kind, name, cik, active, first_seen, last_seen) values (${id}, 's', ${name}, ${cik}, true, '2020-01-01', '2026-01-19')`;
    await sql`insert into security_ids (security_id, scheme, value, valid_from) values (${id}, 'ticker', ${t}, '2019-01-01')`;
    await sql`insert into filing_companies (cik, symbol, pass1_done, lists1_at, facts_at, facts_status) values (${cik.replace(/^0+/, "")}, ${t}, true, now(), now(), 'ok')`;
  }
  const pr = await paper(sql, 1, "1234", "8-K", "pr", "2.02,9.01", "2026-01-15");
  const k = await paper(sql, 2, "1234", "10-K", "periodic", "", "2026-01-16");
  await paper(sql, 3, "5678", "8-K", "pr", "2.02", "2026-01-14", "due");
  await paper(sql, 4, "5678", "8-K", null, "5.02", "2026-01-13");
  await paper(sql, 5, "5678", "8-K", "pr", "2.02", "2025-11-01");
  await sql`insert into filing_changes (accession, section, prior_accession, added) values (${pr}, 'PR', '', ${JSON.stringify(["Acme raised its full-year revenue guidance to $1.5 billion."])}::jsonb)`;
  await sql`insert into filing_changes (accession, section, prior_accession, added) values (${k}, '1A', '', ${JSON.stringify(["Our guidance may change.", "We raised new debt."])}::jsonb)`;
  await sql`insert into filing_events (accession, arm, cik, accepted_at, quote) values (${k}, 'GC', '1234', '2026-01-16T21:05:00Z', 'There is substantial doubt about our ability to continue as a going concern.')`;
  const ask = (x: object) => S.searchFilings(sql, cleanInput(x), NOW);

  const results = await ask({});
  assert.deepEqual(results.rows.map((r) => [r.symbol, r.what, r.read]), [["ACME", "Results", "yes"], ["BOLT", "Results", "waiting"]]);
  assert.match(results.rows[0].url ?? "", /^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/1234\//);
  // earn2: the store reads the SEC's UTC digits as New York time, five hours late in winter; what is shown is the true time.
  assert.equal(results.rows[0].acceptedAt, "2026-01-15T16:05:00.000Z");
  assert.equal(results.coverage?.late, null, "no lateness is claimed while the same-day reader is off");
  assert.deepEqual(results.rows[0].sentences.map((s) => s.from), ["From the results release, on its forecast"]);
  assert.equal((await ask({ days: 90 })).rows.length, 3);
  assert.deepEqual((await ask({ kind: "news" })).rows.map((r) => r.what), ["Change of chiefs or directors"]);
  assert.deepEqual((await ask({ kind: "all", company: "acme" })).rows.map((r) => r.form), ["10-K", "8-K"]);
  assert.deepEqual((await ask({ kind: "all", company: "bolt f" })).rows.map((r) => r.symbol), ["BOLT", "BOLT"]);
  assert.match((await ask({ company: "nobody" })).note ?? "", /No listed company here/);

  // Every word in one sentence: the 10-K says "guidance" and "raised" in two different ones.
  assert.deepEqual((await ask({ kind: "all", words: "rais guidance" })).rows.map((r) => r.form), ["8-K"]);
  assert.deepEqual((await ask({ kind: "all", words: '"going concern"' })).rows.map((r) => [r.form, r.sentences.length, r.sentences[0].from]), [["10-K", 1, "The sentence behind a warning"]]);
  assert.equal((await ask({ kind: "all", words: "1.5" })).rows.length, 1);
  assert.equal((await ask({ kind: "all", words: "aised" })).rows.length, 0);
  assert.match((await ask({ words: "(.*)" })).note ?? "", /two letters/);
  assert.deepEqual([results.coverage?.companies, results.coverage?.companiesRead, results.coverage?.withSentences], [2, 2, 2]);

  const inv = JSON.parse(JSON.stringify(await filingsInventory(sql, NOW)));
  assert.equal(inv.waiting.releases, 1, "one release is not read yet");
  assert.equal(inv.waiting.olderListsUnread, 2);
  assert.equal(inv.requestsLeft, 2);
  assert.equal(inv.byYear.find((r: { kind: string; year: number }) => r.kind === "pr" && r.year === 2026).papers, 2);
  assert.ok(inv.room.papersBytes > 0 && inv.room.papersCap > inv.room.papersBytes);
});

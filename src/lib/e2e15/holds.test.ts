// e2e15 item 5: while the SEC is left alone after a refusal, every page built on its figures says so with both times, and
// says nothing once the hold is over. The hold is read, never written. No outside host.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { secHoldLine } from "./holds.ts";

aliasImports();
const AT = Date.parse("2026-12-28T05:08:00Z"), HOUR = 3600_000;

test("the hold every SEC reader keeps is the one the pages name, until it runs out", async () => {
  const sql = await migratedDb();
  const { secHoldOf } = await import("./holds.server.ts");
  assert.equal(await secHoldOf(sql, AT), null);
  await sql`insert into kv (key, value, at) values ('sec-refusal', ${JSON.stringify({ at: AT, status: 429 })}::jsonb, now())`;
  const h = await secHoldOf(sql, AT + HOUR);
  assert.deepEqual(h, { at: "2026-12-28T05:08:00.000Z", until: "2026-12-29T05:08:00.000Z" });
  assert.equal(secHoldLine(h, AT + HOUR), "SEC reads are paused: the SEC turned a request down at 2026-12-28 05:08 UTC, so nothing new is asked until 2026-12-29 05:08 UTC. Its figures here are as last read before then, and filings made since are not in them.");
  assert.equal(secHoldLine(h, AT + 25 * HOUR), null, "a page left open past the end drops it");
  assert.equal(await secHoldOf(sql, AT + 25 * HOUR), null);
  const [row] = await sql<{ value: unknown }>`select value from kv where key = 'sec-refusal'`;
  assert.equal(JSON.stringify(row.value).includes(String(AT)), true, "the hold is untouched");
});

test("each page that shows SEC figures names the hold or the time its own figures were read", () => {
  const src = (f: string) => readFileSync(new URL(`../../components/${f}.tsx`, import.meta.url), "utf8");
  for (const f of ["under10-wide", "undervalued-tab", "screener-every", "growth-card", "catalysts-tab", "dividends-tab", "cheap-context", "filings-panel"]) assert.match(src(f), /<SecHoldNote \/>/, f);
  for (const f of ["company-fundamentals-body", "insider-filings-body"]) assert.match(src(f), /view\.note[\s\S]*Read from the SEC \{view\.readAt/, f);
  assert.match(src("ticker-header"), /SEC filings \(kept by the site, read \$\{v\.readAt/);
  assert.match(src("revenue-lag-body"), /view\.readAt[\s\S]*view\.note/);
});

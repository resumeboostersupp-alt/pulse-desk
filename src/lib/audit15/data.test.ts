// audit15 (data): placeholder-level closes kept out of the every-stock listing figures, and server functions' plain
// "unavailable" sentences. In-memory Postgres (PGLite) with every migration applied; no network: fetch is replaced by
// one that throws before anything runs. Times are relative to the clock.
//   node --experimental-strip-types --test src/lib/audit15/data.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

globalThis.fetch = (async (input: string | URL) => {
  throw new Error(`no real network in this test: ${String(input).slice(0, 80)}`);
}) as typeof fetch;

const day = (d: number) => new Date(Date.now() + d * 86400_000).toISOString().slice(0, 10);

test("a close of $0.001 or less is not shown as a listing's price, gives no day change, and no price filter reads it; the stored row is kept", async () => {
  const { aliasImports, migratedDb } = await import("../test-pglite.ts");
  aliasImports();
  const sql = await migratedDb();
  const { isPlaceholderClose, PLACEHOLDER_CLOSE } = await import("../universe-wide.ts");
  assert.equal(PLACEHOLDER_CLOSE, 0.001);
  assert.deepEqual([0.0001, 0.001, 0.0011, null, 0].map((p) => isPlaceholderClose(p)), [true, true, false, false, true]);
  const d = day(-1);
  // symbol, price, prev
  const rows: Array<[string, number, number | null]> = [
    ["SHELL", 0.0001, 0.0002], // a Marketstack OTC placeholder: hidden
    ["PENNY", 0.0015, 0.0014], // just above the line: shown
    ["JUMPS", 0.25, 0.0001], // a real close after a placeholder: shown, but no day change from the placeholder
    ["AAPL", 200, 198],
  ];
  for (const [symbol, price, prev] of rows) {
    await sql.query(`insert into universe_names (symbol, ms_symbol, name, mic, venue, price, prev_close, price_day, price_source, yahoo) values ($1, $1, $1, 'OTCM', 'otc', $2, $3, $4::date, 'yahoo-wide', $1)`, [symbol, price, prev, d]);
  }
  const { wideDirectory, listingRow } = await import("../universe-wide.server.ts");
  const page = await wideDirectory(sql, { venue: "otc" });
  const by = new Map(page.rows.map((r) => [r.symbol, r]));
  assert.equal(page.total, 4, "every listing is still listed");
  assert.equal(by.get("SHELL")?.price, null, "the placeholder close is not shown");
  assert.equal(by.get("SHELL")?.change, null);
  assert.match(by.get("SHELL")?.changeNote ?? "", /\$0\.001 or less/);
  assert.equal(by.get("PENNY")?.price, 0.0015);
  assert.equal(by.get("JUMPS")?.price, 0.25);
  assert.equal(by.get("JUMPS")?.change, null, "no 249,900% day change from a placeholder previous close");
  assert.equal(by.get("AAPL")?.price, 200);
  assert.ok(Math.abs((by.get("AAPL")?.change ?? 0) - (200 / 198 - 1)) < 1e-9, `a normal listing's day change is untouched: ${by.get("AAPL")?.change}`);
  // The price filter never picks the placeholder.
  assert.deepEqual((await wideDirectory(sql, { maxPrice: 0.01 })).rows.map((r) => r.symbol), ["PENNY"]);
  assert.equal((await listingRow(sql, "SHELL"))?.price, null);
  // The store is not changed: the standing check universe-impossible still counts the row.
  const [kept] = await sql<{ price: number }>`select price from universe_names where symbol = 'SHELL'`;
  assert.equal(Number(kept.price), 0.0001);
});

test("plainUnavailable logs the error's own text on the server and returns only the plain sentence", async () => {
  const { plainUnavailable } = await import("../plain-unavailable.ts");
  const lines: string[] = [];
  const out = plainUnavailable(new Error('relation "secret_table" does not exist (host db.example.internal)'), "The database did not answer.", "x.functions.ts", (l) => lines.push(l));
  assert.equal(out, "The database did not answer.");
  assert.match(lines[0], /^\[unavailable\] x\.functions\.ts: relation "secret_table"/);
  assert.equal(plainUnavailable("odd", "Plain.", "y", () => {
    throw new Error("log down");
  }), "Plain.", "a failed log never changes the answer");
});

test("no server function returns a raw error message as its unavailable text", () => {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(`${dir}${f}`).isDirectory() ? walk(`${dir}${f}/`) : [`${dir}${f}`]));
  const files = walk(root).filter((f) => /\.functions\.ts$/.test(f));
  assert.ok(files.length > 50, `server function files found: ${files.length}`);
  const raw = /unavailable:\s*(?:`[^`]*\$\{)?\s*(?:error|e|err)\s+instanceof\s+Error\s*\?\s*(?:error|e|err)\.message/;
  // Files other rounds own this round (audit15 leaves them to their own builders; listed so the list can only shrink),
  // and the four status readers whose detail the Site status page shows the owner on purpose.
  const LEFT = new Set(["health-daily.functions.ts", "live-check.functions.ts", "accuracy-check.functions.ts", "actions-runs.functions.ts", "signal.functions.ts", "strip.functions.ts", "rating.functions.ts", "report-card.functions.ts", "top-picks.functions.ts", "plays.functions.ts", "screener.functions.ts", "value.functions.ts", "picks.functions.ts"]);
  const bad = files.filter((f) => raw.test(readFileSync(f, "utf8")) && !LEFT.has(f.split("/").pop() as string));
  assert.deepEqual(bad.map((f) => f.slice(root.length)), []);
});

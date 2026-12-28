// buys4 item 1: the map counts each surface's stored names against the list in force, writes nothing, and says what each
// page really does with a listed name.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { aliasImports, migratedDb, storeShownBuys } from "../test-pglite.ts";

aliasImports();
const { HANDLING, surfaceMap } = await import("./surface-map.server.ts");
const at = (p: string) => readFileSync(fileURLToPath(new URL(`../../${p}`, import.meta.url)), "utf8");

type Db = Awaited<ReturnType<typeof migratedDb>>;
const estimate = (sql: Db, kind: string, subject: string, slot: string, detail: unknown) =>
  sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${kind}, ${subject}, ${slot}, now(), 1, ${JSON.stringify(detail)}::jsonb)`;

test("laggards are counted on every surface from the list in force; a class share matches in either spelling; nothing is written", async () => {
  const sql = await migratedDb();
  await estimate(sql, "learn2-laggard-list", "stocks", "2027-01-04", { eligible: 40, rows: [["LAG", 5, 0.01, 0.1], ["CL.B", 9, 0.01, 0.1]] });
  await estimate(sql, "screener4-best-day", "stocks", "2027-01-05", { top: [["LAG", "b", 1, 5], ["GOOD", "b", 1, 50]] });
  await estimate(sql, "screener3-opps-day", "stocks", "2027-01-05", { rows: [["LAG", 0, "rl", 5, "liquid"], ["CL-B", 2, "rvil", 9, "liquid"], ["GOOD", 2, "rv", 50, "liquid"]] });
  await estimate(sql, "learn1-wl-day", "stocks", "2027-01-05", { rows: [["LAG", 0.6, 1, 0, 5], ["GOOD", 0.7, 1, 1, 50]] });
  await estimate(sql, "swing-setups-day", "day", "2027-01-05", { rows: [["LAG", "M", 5, 0.1, "x"], ["LAG", "V", 5, 0.1, "x"]] });
  await estimate(sql, "under10-setup-day", "wide", "2027-01-05", { day: "2027-01-05", v: 1, members: 5, rows: [["LAG", 5, "ffff", 4, 0], ["B", 5, "fnnn", 1, 0], ["C", 5, "fnnn", 1, 0], ["D", 5, "fnnn", 1, 0], ["E", 5, "nnnn", 0, 0]] });
  await estimate(sql, "picks-buy", "CL-B", "2027-01", {});
  await estimate(sql, "picks-buy", "LAG", "2026-12", {});
  const before = await sql<{ n: number }>`select count(*)::int as n from estimates`;
  const m = await surfaceMap(sql);
  assert.deepEqual(m.list, { day: "2027-01-04", source: "in force", names: 2, eligible: 40 });
  const by = new Map(m.surfaces.map((s) => [s.id, s]));
  // buys9: the older rule's count, the one the records grade, kept beside what the pages show (none here: no answer stored).
  const got = (id: string) => [by.get(id)!.older.names, by.get(id)!.older.laggards];
  assert.ok(m.surfaces.filter((s) => s.id !== "formula" && s.id !== "strict").every((s) => s.names === 0), "no stock is shown as a BUY without the stricter answer");
  assert.deepEqual(got("best-buys"), [2, 1]);
  assert.deepEqual(got("opportunities"), [2, 1], "only names where two readings still agree");
  assert.deepEqual(got("model"), [1, 0], "the shown call, not the raw one");
  assert.deepEqual(got("swing"), [1, 1], "a name in two setups is one name");
  assert.deepEqual(got("under10"), [1, 1], "the top fifth only");
  assert.deepEqual(got("picks"), [1, 1], "the newest month only");
  assert.deepEqual(got("every-stock"), [0, 0]);
  assert.equal(by.get("every-stock")!.share, null);
  assert.deepEqual(await sql<{ n: number }>`select count(*)::int as n from estimates`, before);
});

test("buys9: the map counts the BUYs the pages show, and keeps the older rule's count beside it", async () => {
  const sql = await migratedDb();
  await estimate(sql, "learn2-laggard-list", "stocks", "2027-01-04", { eligible: 40, rows: [["LAG", 5, 0.01, 0.1], ["OLD", 9, 0.01, 0.1]] });
  await estimate(sql, "learn1-wl-day", "stocks", "2027-01-05", { rows: [["LAG", 0.7, 1, 1, 5], ["OLD", 0.7, 1, 1, 5], ["GOOD", 0.7, 1, 1, 50]] });
  for (const s of ["LAG", "OLD", "GOOD"]) await sql`insert into screener_rows (symbol, name, venue, exchange, kind, band, close, day, verdict, reading, rank, liquidity, dollar_vol, dv_basis, in_scan) values (${s}, ${s}, 'listed', 'nyse', 'stock', 'mid', 50, '2027-01-05', 2, 'buy', 5, 'liquid', 30000000, 'usual', false)`;
  // LAG is on the list and still named (a list that came into force after the answer): the count must show it.
  await storeShownBuys(sql, "2027-01-05", ["LAG", "GOOD"]);
  const by = new Map((await surfaceMap(sql, { now: Date.parse("2027-01-06T01:00:00Z") })).surfaces.map((s) => [s.id, s]));
  const got = (id: string) => { const s = by.get(id)!; return [s.names, s.laggards, s.examples.join(), s.older.names, s.older.laggards]; };
  assert.deepEqual(got("every-stock"), [2, 1, "LAG", 3, 2]);
  assert.deepEqual(got("model"), [2, 1, "LAG", 3, 2]);
  assert.deepEqual(got("best-buys").slice(0, 3), [2, 1, "LAG"], "the page's own list, not the record's");
  assert.equal(by.get("every-stock")!.older.rule, "older rule");
});

test("with no list stored and too little history it says why and counts none", async () => {
  const sql = await migratedDb();
  const m = await surfaceMap(sql);
  assert.equal(m.list, null);
  assert.equal(m.why, "no SPY close stored");
  assert.ok(m.surfaces.every((s) => s.laggards === 0 && s.share === null));
});

test("what each page does with a listed name is what its code does", () => {
  const says = (id: string) => HANDLING.find((h) => h.id === id)!.handling;
  // owner yes 2026-12-27: the five lists that said nothing now show the mark beside a listed stock.
  const pages: Record<string, string[]> = { "every-stock": ["screener-every"], undervalued: ["undervalued-tab"], swing: ["swing-tab", "swing2-panel"], under10: ["under10-wide", "under10-today"], picks: ["picks", "top-picks"] };
  for (const [id, files] of Object.entries(pages)) {
    assert.equal(says(id), "warned");
    for (const f of files) assert.match(at(`components/${f}.tsx`), /<LaggardMark symbol=\{/, `${f} lost its mark: update HANDLING`);
  }
  assert.equal(says("signal-card"), "warned");
  assert.match(at("components/signal-card.tsx"), /<LaggardWarning symbol=\{id\} \/>/);
  assert.match(at("lib/screener-opps.ts"), /p === "laggard" \? -1 : 1/);
  assert.match(at("lib/learn/learn5-formula.server.ts"), /if \(b\.laggard\) \{ vetoed\+\+; continue; \}/);
  assert.match(at("lib/buys1/strict.ts"), /&& !x\.laggard/);
});

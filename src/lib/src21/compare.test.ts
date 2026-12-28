// src21-d: Marketstack beside the stored Yahoo closes. Counts and gaps only, off by default, nothing else reads it.
//   node --experimental-strip-types --test src/lib/src21/compare.test.ts
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { migratedDb } from "../test-pglite.ts";
import { compareCloses, gapsOf } from "./compare.ts";
import { COMPARE_KEY, compareDays, compareDry, compareKept, keepCompare, setCompare } from "./compare.server.ts";

const NOW = Date.parse("2026-12-24T06:33:00Z");
const DAYS = compareDays(NOW, 8);
const row = (symbol: string, i: number, close: number) => ({ symbol, day: DAYS[i], close });
const bar = (symbol: string, i: number, close: number, splitFactor = 1) => ({ ...row(symbol, i, close), splitFactor });
const all = DAYS.map((_, i) => i);

test("the sessions: finished ones only, oldest first, holidays left out", () => {
  assert.equal(DAYS.at(-1), "2026-12-23");
  assert.equal(compareDays(Date.parse("2026-12-28T12:00:00Z"), 2).join(), "2026-12-23,2026-12-24", "Christmas Day is no session");
  assert.equal(compareDays(NOW).length, 30);
});

test("buckets: an edge belongs to the bucket under it", () => {
  assert.deepEqual(gapsOf([0, 0.1, 0.1000001, 0.5, 1, 5, 5.1]), { pairs: 7, buckets: [2, 2, 1, 1, 1], median: 0.5 });
  assert.deepEqual(gapsOf([]), { pairs: 0, buckets: [0, 0, 0, 0, 0], median: null });
});

test("missing days, a class share's two spellings, a split, another basis and a wrong price each count as themselves", () => {
  const yahoo = [
    ...all.map((i) => row("AAA", i, 100 + i)), ...all.map((i) => row("BRK-B", i, 500)),
    // A 2-for-1 on the fifth day: Yahoo's store has the earlier days halved already.
    ...all.map((i) => row("SPL", i, 50)), ...all.map((i) => row("BAS", i, 40 + i)), ...all.map((i) => row("BAD", i, 10)), ...all.map((i) => row("NEV", i, 10)),
  ];
  const ms = [
    ...all.slice(0, 7).map((i) => bar("AAA", i, 100 + i)), ...all.map((i) => bar("BRK.B", i, 500)),
    ...all.map((i) => bar("SPL", i, i < 4 ? 100 : 50, i === 4 ? 2 : 1)), ...all.map((i) => bar("BAS", i, (40 + i) / 2)),
    ...all.map((i) => bar("BAD", i, i === 7 ? 11 : 10)), bar("ZZZ", 0, 5),
  ];
  const r = compareCloses(yahoo, ms, DAYS);
  assert.deepEqual(r.stocks, { yahoo: 6, both: 5, never: 1 });
  assert.deepEqual(r.sessions[0], { day: DAYS[0], yahoo: 6, both: 5, missing: 1, onlyMarketstack: 1 });
  assert.deepEqual([r.sessions[7].both, r.sessions[7].missing], [4, 2]);
  assert.equal(r.closes.pairs, 39);
  assert.deepEqual(r.closes.buckets, [30, 0, 0, 0, 9], "the split is no gap; BAS on 8 days and BAD on one are");
  assert.equal(r.basis, 1, "BAS: every close apart, every return the same");
  assert.deepEqual(r.returns.buckets, [13, 0, 0, 0, 1], "BAD's last return");
  assert.deepEqual(r.widest, [{ symbol: "BAS", day: DAYS[0], gapPct: 50, days: 8 }, { symbol: "BAD", day: DAYS[7], gapPct: 10, days: 1 }]);
  assert.equal(compareCloses([row("U", 0, 10), row("U", 5, 10.1)], [bar("U", 0, 10), bar("U", 5, 9.9)], DAYS).returns.opposite, 1);
  assert.equal(compareCloses([], [], DAYS).closes.pairs, 0);
});

test("the store: off keeps nothing; the dry read stores nothing; on keeps one line a night and no price", async () => {
  const sql = await migratedDb();
  for (const i of all) {
    await sql`insert into closes_daily (symbol, day, close, adj_factor) values ('BRK-B', ${DAYS[i]}::date, 1000, 0.5), ('AAA', ${DAYS[i]}::date, 77.77, 1)`;
    await sql`insert into marketstack_eod (symbol, day, close) values ('BRK.B', ${DAYS[i]}::date, 500), ('OTHER', ${DAYS[i]}::date, 3)`;
  }
  assert.equal(await keepCompare(sql, NOW), false);
  const dry = await compareDry(sql, NOW);
  assert.equal(dry.ok, true);
  assert.deepEqual(dry.report.stocks, { yahoo: 2, both: 1, never: 1 });
  assert.equal(dry.report.closes.buckets[0], 8, "the store's own share basis is used");
  assert.equal(dry.report.sessions.at(-1)!.onlyMarketstack, 0, "listings the Yahoo store does not hold are not counted");
  assert.deepEqual(await compareKept(sql), { ok: true, on: false, kept: null });
  await setCompare(sql, true, NOW);
  assert.equal(await keepCompare(sql, NOW), true);
  await keepCompare(sql, NOW + 60_000);
  await keepCompare(sql, NOW + 24 * 3600_000);
  const kept = await compareKept(sql);
  assert.deepEqual(kept.kept!.nights.map((n) => n.day), ["2026-12-23", "2026-12-24"], "a second run of a night replaces its line");
  assert.ok(!JSON.stringify(kept).includes("77.77"));
  await setCompare(sql, false, NOW);
  assert.equal(await keepCompare(sql, NOW), false);
});

test("only the jobs route and the nightly reconciliation reach it: no page, grade or record does", () => {
  const src = fileURLToPath(new URL("../../", import.meta.url));
  const users: string[] = [];
  for (const f of readdirSync(src, { recursive: true, encoding: "utf8" })) {
    if (!/\.(ts|tsx)$/.test(f) || /\.test\./.test(f) || f.startsWith(join("lib", "src21"))) continue;
    const text = readFileSync(join(src, f), "utf8");
    if (text.includes("src21/compare") || text.includes(COMPARE_KEY)) users.push(f.split("\\").join("/"));
  }
  assert.deepEqual(users.sort(), ["lib/reconcile/reconcile.server.ts", "routes/api/jobs.ts"]);
  assert.ok(!/politeFetch|fetch\(/.test(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "compare.server.ts"), "utf8")));
});

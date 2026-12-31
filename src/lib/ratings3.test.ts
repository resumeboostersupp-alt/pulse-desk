// ratings3 (the third buy-ratings and Screener audit, 2026-12-22): failing-first tests on real rows. Run from
// scripts/ratings3-suite.test.mjs. Fixtures: src/lib/__fixtures__/ratings3/ (read in the database window through the
// site's read-only routes; research/ratings3/ratings-audit.md says when).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { aliasImports, migratedDb } from "./test-pglite.ts";

aliasImports();

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`./__fixtures__/ratings3/${name}`, import.meta.url), "utf8"));
const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

// W1. The Signal card's BUY on a stock said only "Rule not tested yet". learn8 measured the same rule's BUYs and SELLs on
// past dates (2026-12-21-learn8-rating-base-rates): within a point of any stock read on the same dates.
test("W1: the Signal card shows the rule's past record beside any stock's, from learn8's stored run", async () => {
  const { learn8Bases } = await import("./learn/learn8-arms.ts");
  const { cardHistoryLine } = await import("./learn/learn8-words.ts");
  const buy = cardHistoryLine(learn8Bases, "buy");
  assert.ok(buy, "a line for a BUY");
  assert.match(buy, /BUYs beat SPY after costs over 20 sessions 41\.2% of the time; any stock on the same dates 40\.7%/);
  assert.match(buy, /no clear difference, so no edge is shown/);
  assert.match(buy, /2024-02 to 2026-06, 39,049 cases/);
  assert.match(cardHistoryLine(learn8Bases, "strong") ?? "", /strong BUYs beat SPY after costs over 20 sessions 41\.5% of the time; any stock on the same dates 40\.9%/);
  assert.match(cardHistoryLine(learn8Bases, "sell") ?? "", /SELLs trailed SPY by more than costs over 20 sessions 51\.1% of the time; any stock on the same dates 50\.8%/);
  // A gap the run's own t calls clear is worded as one; no figure, no line.
  const clear = { ratings: [{ rating: "Signal card BUY", h: 20, n: 10, from: "2024-01-01", to: "2025-01-01", hit: 0.6, base: 0.4, gapT: 3.1 }] };
  assert.match(cardHistoryLine(clear, "buy") ?? "", /a clear gap on past dates, described only and not a verdict/);
  assert.equal(cardHistoryLine({ ratings: [] }, "buy"), null);
  assert.equal(cardHistoryLine(null, "sell"), null);
  const { ruleHistoryShort } = await import("./learn/learn8-words.ts");
  assert.equal(ruleHistoryShort(learn8Bases), "on past dates (2024-02 to 2026-06, today's listings) its BUYs beat SPY after costs over 20 sessions 41.2% of the time, any stock 40.7%: no edge shown (run again on today's longer list, at prices as they really traded: 39.5%, any stock 38.5%)");
  assert.match(source("../components/screener-every.tsx"), /ruleHistoryShort\(learn8Bases\)/);
  assert.doesNotMatch(source("../components/screener-every.tsx"), /the rule is not tested yet/);
  const card = source("../components/signal-card.tsx");
  assert.match(card, /cardHistoryLine\(learn8Bases/);
  assert.match(card, /data-rule-history/);
});

// D1. pipeline10 (amendment 2026-12-21-pipeline10-dropped-days): until 2026-12-21 14:03 UTC a session Yahoo's batched
// daily answer left out made a 5-session window one session long. The Explosive board's graded record shows sessions
// graded before then without saying so.
test("D1: the Explosive board's record names the sessions graded before the dropped days were filled (real rows)", async () => {
  const { BOARD, beforeFillNote, boardTally, gradedBeforeFill } = await import("./explosive-board.ts");
  type Days = Parameters<typeof boardTally>[0];
  const rows = fixture("explosive-board-graded.json").rows as Array<{ slot: string; version: string; writtenAt: string; gradedAt: string | null }>;
  // Only this version's records count (the tally's own filter); 2026-12-07 is the paused first entry's session.
  const days = rows
    .filter((r) => r.version === BOARD.version)
    .map((r) => ({
      rec: { day: r.slot, version: r.version, writtenAt: r.writtenAt, eligible: { under10: 0, "10to50": 0, "50plus": 0 }, panel: [], arm: [], shortlist: 0, charted: 0, listingOk: true, assets: [] },
      out: r.gradedAt ? { gradedAt: r.gradedAt, arm: [], panel: [], missingArm: 0, missingPanel: 0, assets: [] } : null,
    })) as unknown as Days;
  assert.deepEqual(gradedBeforeFill(days), ["2026-12-09", "2026-12-10"]);
  const t = boardTally(days, "2026-12-22", false);
  assert.deepEqual(t.gradedBeforeFill, ["2026-12-09", "2026-12-10"]);
  assert.match(beforeFillNote(t) ?? "", /^Sessions 2026-12-09, 2026-12-10 were graded before 2026-12-21 14:03 UTC.*one session long.*kept as graded \(2026-12-21-pipeline10-dropped-days\)\.$/);
  // A tally stored before the field existed, or one graded wholly after the fill, says nothing.
  assert.equal(beforeFillNote({}), null);
  assert.equal(beforeFillNote({ gradedBeforeFill: [] }), null);
  assert.match(source("../components/explosive-board.tsx"), /beforeFillNote\(tally\)/);
});

async function walk(end: string, n: number, seed: number, drift = 0.0005, vol = 0.02): Promise<{ d: string[]; c: number[]; v: number[] }> {
  const { previousSession } = await import("./nyse-calendar.ts");
  const d = [end];
  while (d.length < n) d.unshift(previousSession(d[0]));
  let x = seed * 7919 + 13;
  const rnd = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
  let p = 20 + seed;
  return { d, c: d.map(() => (p *= 1 + drift + vol * (rnd() + rnd() + rnd() - 1.5))), v: d.map(() => Math.round(1e6 * (0.5 + rnd()))) };
}

// A3. No check read one stock's rating in its three places together: the Screener row, the forward record written from
// it, and the stock's own page. ratings2's check compared the stored card view with the rows only.
test("A3: the Screener check works out each sampled stock's page verdict and holds each record against its rows", async () => {
  const sql = await migratedDb();
  const { writePacks } = await import("./screener-every.server.ts");
  const { measurePack } = await import("./screener-every.ts");
  const { runAudit1 } = await import("./audit1/audit1.server.ts");
  const day = "2026-12-18";
  const spy = await walk(day, 140, 99, 0.0003, 0.01);
  await sql`insert into closes_daily (symbol, day, close, source) select 'SPY', x.d::date, x.c, 'test' from unnest(${spy.d}::text[], ${spy.c}::float8[]) as x(d, c)`;
  const spyBars = spy.d.map((d, i) => ({ day: d, close: spy.c[i], volume: null }));
  const wide: unknown[][] = [];
  for (let s = 1; s <= 10; s++) {
    const p = await walk(day, 260, s, (s % 5 - 2) * 0.0012);
    const m = measurePack(p, spyBars);
    await writePacks(sql, [{ symbol: `T${s}`, pack: p, longRead: day, reseed: false }]);
    await sql`insert into screener_rows (symbol, name, venue, exchange, kind, band, close, day, bars, ret1, ret5, ret20, z, rel_vol, range52, high52, high63, low63, verdict, reading, liquidity, dollar_vol, in_scan) values
      (${`T${s}`}, ${`T${s} Inc`}, 'listed', 'nyse', 'stock', 'mid', ${m.close}, ${day}::date, ${m.bars}, ${m.ret1}, ${m.ret5}, ${m.ret20}, ${m.z}, ${m.relVol}, ${m.range52}, ${m.high52}, ${m.high63}, ${m.low63}, ${m.verdict}, ${m.reading}, 'liquid', 5000000, false)`;
    // The record as written, except T3's, which is flipped: the check must name it.
    const v = s === 3 ? (m.verdict === 1 || m.verdict === 2 ? -6 : 1) : m.verdict;
    wide.push([`T${s}`, m.reading, v, m.close, 5000000, "liquid"]);
  }
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values ('screener2-wide-day', 'stocks', ${day}, now(), ${wide.length}, ${JSON.stringify({ rows: wide })}::jsonb)`;
  const r = (await runAudit1(sql, new URLSearchParams("family=screener"))) as { agree: { records: Record<string, { rows: number; onScreener: number; differ: string[] }>; bestTop: unknown; page: { checked: number; sameBuy: number; differ: Array<{ symbol: string }>; rows: Array<{ bars: number; page: number | null }> } } };
  assert.equal(JSON.stringify(r.agree).includes('"error"'), false, JSON.stringify(r.agree).slice(0, 600));
  assert.deepEqual(r.agree.records["screener2-wide-day"].differ, ["T3"]);
  assert.equal(r.agree.records["screener2-wide-day"].onScreener, 10);
  assert.equal(r.agree.bestTop, "no Best buys session written yet");
  assert.ok(r.agree.page.checked >= 8, JSON.stringify(r.agree.page));
  assert.equal(r.agree.page.sameBuy, r.agree.page.checked, JSON.stringify(r.agree.page.differ));
  // The page read the same stored closes (the pack: 260 sessions), not nothing.
  assert.ok(r.agree.page.rows.every((x) => x.bars === 260 && x.page != null), JSON.stringify(r.agree.page.rows));
});

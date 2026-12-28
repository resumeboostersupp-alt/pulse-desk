// commodities3 (2026-12-14): Futures in context, the newest step of a continuous future's daily bars.
//   node --experimental-strip-types --test src/lib/commodities3.test.ts
//
// dataaudit8: 26 of 60 Futures-in-context rows had blank week, month and year figures. Read on 2026-12-14 (Monday,
// 15:37Z): Yahoo's continuous futures (ZC=F, ES=F, SI=F, 6E=F, ...) had rolled to the next contract at the newest bar,
// so the bar before it is the expiring contract's close. Corn: Friday's bar 427.25 (December), Monday's 446 (March),
// the exchange's previous close for March 444 (+0.45% on the day); the bars said +4.39%. 24 of the 60 markets had a
// previous bar more than half a point from the exchange's previous close (equity index, metals, grains, softs, FX: the
// December contracts' roll week). The rule held every period back; the fix joins the two contracts at the roll.
import "../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import test from "node:test";
import assert from "node:assert/strict";
import { joinLastRoll, withBoardBasis, ROLL_JOIN_LIMIT, type Close } from "./tab-extras.ts";
import { forgetTabExtras, loadFuturesExtra } from "./tab-extras.server.ts";

const DAY = 86400_000;
const NOW = Date.parse("2026-12-14T15:37:00Z");
const MON = Date.parse("2026-12-14T05:00:00Z");

/** A year and a bit of December-contract closes (rising 0.05% a day to 427.25 on Friday), then March at 446 on Monday. */
function cornBars(): Close[] {
  const old: Close[] = [];
  const days = 420;
  for (let i = 0; i < days; i++) old.push({ t: MON - 3 * DAY - (days - 1 - i) * DAY, c: 427.25 / Math.pow(1.0005, days - 1 - i) });
  return [...old, { t: MON, c: 446 }];
}
const cornBoard = { id: "ZC=F", feed: "ZC=F", price: 446, change: 446 / 444 - 1 };

test("a roll at the newest step: the older contract's closes are joined to the new one at the exchange's previous close", () => {
  const bars = cornBars();
  const { bars: joined, join } = joinLastRoll(bars, cornBoard);
  assert.ok(join, "the roll is found");
  assert.equal(join!.day, "2026-12-14");
  assert.ok(Math.abs(join!.gap - (444 / 427.25 - 1)) < 1e-12, "gap = previous close of the new contract over the old contract's last close");
  assert.equal(joined.length, bars.length);
  assert.equal(joined.at(-1)!.c, 446, "the newest bar is the price, untouched");
  assert.ok(Math.abs(joined.at(-2)!.c - 444) < 1e-9, "the bar before is now the exchange's previous close");
  // Every older bar scaled by the same factor (ratio back-adjustment), so a week's change is the old week's move.
  assert.ok(Math.abs(joined[0].c / bars[0].c - 444 / 427.25) < 1e-12);
});

test("no roll, no board, or a gap too wide to be a roll: the bars are left alone", () => {
  const bars = cornBars();
  // Same contract: the bars' own day agrees with the board's within half a point.
  const same = [...bars.slice(0, -1), { t: MON, c: 429 }];
  assert.equal(joinLastRoll(same, { price: 429, change: 429 / 427.25 - 1 }).join, null);
  assert.equal(joinLastRoll(bars, null).join, null);
  assert.equal(joinLastRoll(bars, { price: 446, change: null }).join, null);
  // A different print (the board moved on more than 0.3%): the two are not the same bar.
  assert.equal(joinLastRoll(bars, { price: 452, change: 452 / 444 - 1 }).join, null);
  // A 30% gap is no contract roll on this list: left to the board-basis rule (only the board's day change shown).
  const wild = [...bars.slice(0, -1), { t: MON, c: 600 }];
  assert.equal(joinLastRoll(wild, { price: 600, change: 0.002 }).join, null);
  assert.ok(ROLL_JOIN_LIMIT > 0.05 && ROLL_JOIN_LIMIT < 0.3);
});

test("Futures in context: a rolled market keeps its week, month and year figures, measured across the joined roll", async () => {
  forgetTabExtras();
  const bars = cornBars();
  const out = await loadFuturesExtra(
    { items: [{ id: "ZC=F", symbol: "ZC", name: "Corn", feed: "ZC=F" }] },
    { now: () => NOW, closes: async () => bars, cot: async () => [], yields: async () => [], vixCsv: async () => null, board: async () => [cornBoard] },
  );
  const row = out.rows[0];
  assert.ok(Math.abs((row.changes.d1 ?? NaN) - (446 / 444 - 1)) < 1e-9, "the day change is the new contract's own (+0.45%), not +4.39%");
  assert.notEqual(row.changes.w1, null, "dataaudit8: the week figure was blank on every rolled market");
  assert.notEqual(row.changes.m1, null);
  assert.notEqual(row.changes.y1, null);
  // A week back is the December contract's close seven days before Friday-plus-three, scaled onto March.
  const weekAgo = bars.filter((b) => b.t <= MON - 7 * DAY + DAY / 2).at(-1)!;
  assert.ok(Math.abs((row.changes.w1 ?? NaN) - (446 / (weekAgo.c * (444 / 427.25)) - 1)) < 1e-9);
  assert.ok(row.changes.rollJoin && Math.abs(row.changes.rollJoin.gap - (444 / 427.25 - 1)) < 1e-12, "the row says it was joined, and by how much");
  // The page's board-basis rule then finds nothing to hold back.
  const shown = withBoardBasis(out.rows, [cornBoard]);
  assert.equal(shown[0].changes.d1From, undefined);
  assert.notEqual(shown[0].changes.w1, null);
  // The roll's own jump is not counted as a day's move in the realised volatility.
  assert.ok((row.vol20 ?? 1) < 0.05, `vol20 ${row.vol20}`);
});

test("Futures in context: without the board the old rule still holds the periods back on the page", async () => {
  forgetTabExtras();
  const out = await loadFuturesExtra(
    { items: [{ id: "ZC=F", symbol: "ZC", name: "Corn", feed: "ZC=F" }] },
    { now: () => NOW, closes: async () => cornBars(), cot: async () => [], yields: async () => [], vixCsv: async () => null, board: async () => [] },
  );
  assert.equal(out.rows[0].changes.rollJoin, undefined);
  const shown = withBoardBasis(out.rows, [cornBoard]);
  assert.equal(shown[0].changes.d1From, "board");
  assert.equal(shown[0].changes.w1, null);
});

test("a joined row says so in plain words; nothing to say without a join", async () => {
  const { rollJoinText } = await import("./tab-extras.ts");
  assert.equal(rollJoinText({ gap: 444 / 427.25 - 1, day: "2026-12-14" }), "rolled to the next contract 2026-12-14; earlier closes joined at the roll (gap +3.92%)");
  assert.equal(rollJoinText({ gap: -0.0089, day: "2026-12-14" }), "rolled to the next contract 2026-12-14; earlier closes joined at the roll (gap −0.89%)");
  assert.equal(rollJoinText(undefined), null);
});

// The Commodities tab's own price table (feed:commod-prices) read the same continuous futures with no guard at all:
// the Accuracy check of 2026-12-14 15:17Z had corn +4.56%, wheat +4.72%, KC wheat +3.66%, oats +3.93% for the day.
import { parseSparkPrints, priceRows } from "./outside/commodities.ts";

test("spark prints: each symbol's price, Yahoo's previous close and the trade time", () => {
  const answer = { spark: { result: [
    { symbol: "ZC=F", response: [{ meta: { regularMarketPrice: 445.5, chartPreviousClose: 444, regularMarketTime: 1797262335 } }] },
    { symbol: "XX=F", response: [{ meta: { regularMarketPrice: 0 } }] },
    { symbol: "YY=F", response: [] },
  ] } };
  const m = parseSparkPrints(answer);
  assert.deepEqual([...m.keys()], ["ZC=F"]);
  assert.deepEqual(m.get("ZC=F"), { price: 445.5, prev: 444, at: 1797262335000 });
  assert.equal(parseSparkPrints(null).size, 0);
});

test("Commodities price rows: corn's roll is joined at the exchange's previous close; no prints, as before", () => {
  const bars = cornBars();
  const closes = new Map([["ZC=F", bars]]);
  const prints = new Map([["ZC=F", { price: 446, prev: 444, at: NOW - 60_000 }]]);
  const joined = priceRows(closes, prints, NOW).find((r) => r.id === "ZC")!;
  assert.ok(Math.abs((joined.changes.d1 ?? NaN) - (446 / 444 - 1)) < 1e-9, `day ${joined.changes.d1}`);
  assert.ok(joined.changes.rollJoin, "says it was joined");
  const old = priceRows(closes).find((r) => r.id === "ZC")!;
  assert.ok(Math.abs((old.changes.d1 ?? NaN) - (446 / 427.25 - 1)) < 1e-9, "without prints the bars are as read");
  assert.equal(old.changes.rollJoin, undefined);
});

test("Commodities price rows: after the session settles, the day is measured from the kept settlement (no false join), else not given", () => {
  // Cotton, Sunday 2026-12-13 evening: settled 92.23 on Friday; Yahoo's previous close 92.39 (Friday's last trade).
  const fri = Date.parse("2026-12-11T05:00:00Z");
  const old: Close[] = Array.from({ length: 300 }, (_, i) => ({ t: fri - (300 - i) * DAY, c: 91.29 }));
  const bars = [...old, { t: fri, c: 92.23 }];
  const sunday = Date.parse("2026-12-14T00:30:00Z");
  const at = Date.parse("2026-12-11T19:20:00Z");
  const prints = new Map([["CT=F", { price: 92.23, prev: 92.39, at }]]);
  const read = (kept?: Parameters<typeof priceRows>[3]) => priceRows(new Map([["CT=F", bars]]), prints, sunday, kept).find((r) => r.id === "CT")!;
  const row = read({ "CT=F": { session: "2026-12-11", prev: 91.29, at } });
  assert.equal(row.changes.rollJoin, undefined);
  assert.ok(Math.abs((row.changes.d1 ?? NaN) - (92.23 / 91.29 - 1)) < 1e-9);
  // e2e14: the bars' own step can span two contracts, so without the settlement no day change is given, and the row says why.
  const unknown = read();
  assert.deepEqual([unknown.changes.d1, unknown.changes.d1Unknown, unknown.changes.rollJoin], [null, true, undefined]);
});

// Cold start (brief: "a fresh server instance still waits for one full read"). A new server process had nothing kept,
// so the first Commodities page waited on every outside feed (Live check 49321145684: data settled after 4.7 to 5.2 s
// on commodities/*, budget 4.0 s). Now it answers from the stored copies (the collector keeps every feed in kv, no
// outside request) and the full read runs behind it.
import { sharedAnswer } from "./shared-answer.ts";

test("shared answer with a seed: a fresh process answers from the seed at once and reads in full behind it", async () => {
  let now = 0;
  const pending: Array<(v: string) => void> = [];
  let seeds = 0;
  const get = sharedAnswer(() => new Promise<string>((res) => pending.push(res)), 120_000, () => now, { seed: async () => { seeds++; return "stored"; } });
  assert.equal(await get(), "stored", "the first page does not wait for the full read");
  assert.equal(pending.length, 1, "the full read started behind it");
  assert.equal(await get(), "stored", "a second page while the read runs: the seed again, no second read");
  assert.equal(pending.length, 1);
  pending[0]("full");
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(await get(), "full", "the full answer replaces the seed when it arrives");
  assert.equal(seeds, 1, "the seed is asked once per process");
});

test("shared answer with a seed: an empty or failed seed waits for the full read, as before", async () => {
  const nothing = sharedAnswer(async () => "full", 120_000, () => 0, { seed: async () => null });
  assert.equal(await nothing(), "full");
  const broken = sharedAnswer(async () => "full", 120_000, () => 0, { seed: async () => { throw new Error("db down"); } });
  assert.equal(await broken(), "full");
  // A full read that lands before the seed wins.
  const slowSeed = sharedAnswer(async () => "full", 120_000, () => 0, { seed: () => new Promise((r) => setTimeout(() => r("stored"), 30)) });
  assert.equal(await slowSeed(), "full");
});

import { commoditiesSeed } from "./commodities.server.ts";
test("the Commodities seed reads stored copies only and is empty without stored prices", async () => {
  const calls: unknown[] = [];
  const view = (data: unknown) => ({ source: "x", data, readAt: null, note: null, off: null });
  const seen = await commoditiesSeed(async (deps) => {
    calls.push(deps);
    return { at: "t", prices: view({ rows: [] }) } as never;
  });
  assert.ok(seen);
  assert.equal((calls[0] as { storeOnly?: boolean }).storeOnly, true, "store only: no outside request on the page's path");
  assert.equal(await commoditiesSeed(async () => ({ at: "t", prices: view(null) }) as never), null);
  assert.equal(await commoditiesSeed(async () => { throw new Error("x"); }), null);
});

import { macroSeed } from "./macro-markets.server.ts";
test("the Futures macro seed reads stored copies only, with the Commodities seed inside it", async () => {
  const calls: Array<{ storeOnly?: boolean; commodities?: unknown }> = [];
  const view = (data: unknown) => ({ source: "x", data, readAt: null, note: null, off: null });
  const got = await macroSeed(async (deps) => {
    calls.push(deps);
    return { at: "t", tff: view([1]), finCurves: view(null), treasury: view(null), rates: [], commodities: null } as never;
  });
  assert.ok(got);
  assert.equal(calls[0].storeOnly, true);
  assert.equal(typeof calls[0].commodities, "function");
  assert.equal(await macroSeed(async () => ({ at: "t", tff: view(null), finCurves: view(null), treasury: view(null), rates: [], commodities: null }) as never), null, "nothing stored: wait for the full read");
});

// Live check 49321145684 (2026-12-14): every Commodities sub-view rendered 34,383 words before any fold was opened
// (budget 15,000) and data settled after 4.7 to 5.2 s, because every sub-view's content (thirty cards each with its own
// news read, the shortages ranking, the supply-shock watch, the chokepoints, world prices, sources) was mounted hidden
// under the Overview. Only the fallback view mounts at once now; the others mount when first opened (View lazy).
import { readFileSync } from "node:fs";
test("Commodities: only the Overview mounts hidden sub-views' content at once; the rest are lazy", () => {
  const src = readFileSync(new URL("../components/commodities.tsx", import.meta.url), "utf8");
  const views = [...src.matchAll(/<View k="([^"]+)"([^>]*)>/g)].map((m) => ({ k: m[1], lazy: /\blazy\b/.test(m[2]) }));
  assert.ok(views.length >= 10, `found ${views.length} views`);
  for (const v of views) {
    if (v.k === "overview" || v.k === "cards shock") assert.equal(v.lazy, false, `${v.k} mounts at once`);
    else assert.equal(v.lazy, true, `${v.k} should mount when first opened`);
  }
});

import { overviewRows } from "./commodity-overview.ts";
test("Commodities overview: a row joined at a roll carries the roll, so the table can say so", () => {
  const rows = priceRows(new Map([["ZC=F", cornBars()]]), new Map([["ZC=F", { price: 446, prev: 444, at: NOW - 60_000 }]]), NOW);
  const o = overviewRows({ rows, curves: null, cot: null, seasons: null, now: NOW });
  const corn = o.find((r) => r.id === "ZC")!;
  assert.ok(corn.rollJoin && corn.rollJoin.day === "2026-12-14");
  assert.equal(o.find((r) => r.id === "CL")!.rollJoin, null);
});

// e2e15 item 2: a 52-week high that cannot be read says which of the reasons it was, on both ways a stock's closes are
// stored; and the answer itself (near, not near, not readable) is the frozen rule's over the same closes, for made-up
// histories with gaps, splits and faulty closes. No outside host.
import assert from "node:assert/strict";
import { test } from "node:test";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { previousSession } from "../nyse-calendar.ts";
import { nearHigh } from "../buys1/strict.ts";
import { allMisses, missLine, type NoHigh } from "../buys6/shown.ts";

aliasImports();
const DAY = "2027-02-02";
const back = [DAY];
while (back.length < 262) back.unshift(previousSession(back[0]));

/** last: the stored history stops one session early; from: its first session; bad: a close of 0; split: a split 50 sessions back. */
type Case = { s: string; last?: true; from?: number; bad?: true; split?: true; high?: number; want: NoHigh | boolean };
const CASES: Case[] = [
  { s: "NEAR", want: true }, { s: "FAR", high: 120, want: false }, { s: "LATE", last: true, want: -22 }, { s: "SHORT", from: 60, want: -19 },
  { s: "FAULT", bad: true, want: -24 }, { s: "SPLIT", split: true, want: -23 }, { s: "NONE", from: 999, want: -22 }, { s: "LATESHORT", last: true, from: 100, want: -22 },
];
const histOf = (x: Case) => back.map((d, i) => [d, x.bad && i === 150 ? 0 : i === 200 && x.high ? x.high : 100] as const).filter((_, i) => i >= (x.from ?? 0) && !(x.last && i === back.length - 1));

test("the reason is the true one, from the nightly closes and from a stock's own pack", async () => {
  const sql = await migratedDb();
  const { writePacks } = await import("../screener-every.server.ts");
  const { nearHighs } = await import("../buys1/strict.server.ts");
  for (const x of CASES) {
    const h = histOf(x);
    if (!h.length) continue;
    await sql`insert into closes_daily (symbol, day, close, source) select ${x.s}, d::date, c, 'test' from unnest(${h.map((y) => y[0])}::text[], ${h.map((y) => y[1])}::float8[]) as u(d, c)`.catch((e: Error) => { if (!x.bad) throw e; });
    await writePacks(sql, [{ symbol: x.s, pack: { d: h.map((y) => y[0]), c: h.map((y) => y[1]), v: h.map(() => 1000) }, longRead: DAY, reseed: false }]);
    if (x.split) await sql`insert into marketstack_splits (symbol, day, factor) values (${x.s}, ${back[211]}::date, 2)`;
  }
  const stored = new Set((await sql<{ symbol: string }>`select distinct symbol from closes_daily`).map((r) => r.symbol));
  for (const inScan of [true, false]) {
    const why = new Map<string, NoHigh>(), names = CASES.map((x) => ({ symbol: x.s, inScan }));
    const high = await nearHighs(sql, names, DAY, why), plain = await nearHighs(sql, names, DAY);
    assert.deepEqual([...high], [...plain], "asking for the reason changes no answer");
    for (const x of CASES) {
      // A split in the nightly closes is put right there (adj_factor), so that history still answers.
      const want = inScan && x.split ? true : inScan && x.bad && !stored.has(x.s) ? -22 : x.want;
      assert.equal(high.get(x.s), typeof want === "boolean" ? want : null, `${x.s} ${inScan}`);
      assert.equal(why.get(x.s), typeof want === "boolean" ? undefined : want, `${x.s} ${inScan}`);
    }
  }
});

test("over made-up histories the answer is the frozen rule's, and an unreadable high never passes the rule", async () => {
  const sql = await migratedDb();
  const { nearHighs } = await import("../buys1/strict.server.ts");
  let seed = 7;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const want = new Map<string, boolean | null>();
  for (let k = 0; k < 60; k++) {
    const s = `R${k}`, from = Math.floor(rnd() * 20), last = rnd() < 0.2;
    let c = 100;
    const h = back.map((d) => [d, (c *= 1 + (rnd() - 0.49) / 40)] as const).filter((_, i) => i >= from && !(last && i === back.length - 1));
    await sql`insert into closes_daily (symbol, day, close, source) select ${s}, d::date, c, 'test' from unnest(${h.map((y) => y[0])}::text[], ${h.map((y) => y[1])}::float8[]) as u(d, c)`;
    want.set(s, last ? null : nearHigh(h.map((y) => y[1])));
  }
  assert.deepEqual([...new Set(want.values())].length, 3, "all three answers occur");
  assert.deepEqual([...(await nearHighs(sql, [...want.keys()].map((symbol) => ({ symbol, inScan: true })), DAY))], [...want]);
  const base = { up: true, strong: true, close: 100, dvBasis: "usual", dollarVol: 3e7, laggard: false, trust: false, otherClass: false, min: { close: 5, dv: 2e7 } };
  for (const noHigh of [-19, -22, -23, -24] as const) assert.deepEqual(allMisses({ ...base, high: null, noHigh }), [noHigh]);
  assert.deepEqual(allMisses({ ...base, high: true, noHigh: -22 }), [], "a readable high ignores a stale reason");
  assert.equal(missLine(-22), "Not a BUY: no close stored for this session.");
  assert.equal(missLine(-23), "Not a BUY: a share split in the last year, so no clean 52-week high.");
});

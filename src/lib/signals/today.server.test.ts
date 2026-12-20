// "signals today" collector step and the Signal card's store read, against an in-memory database: readings from stored
// closes, the tested board rule first, the forward record written once, coins and futures from their stored copy.
// No network.
//   node --experimental-strip-types --test src/lib/signals/today.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { previousSession } from "../nyse-calendar.ts";

aliasImports();
const { collectSignalsToday, readSignalsToday, TODAY_KEY, ASSETS_KEY, DAY_KIND } = await import("./today.server.ts");
const { assetSignalFor } = await import("./asset-signal.server.ts");
const { COMPOSITE_ID } = await import("./asset-signal.ts");

type Db = Awaited<ReturnType<typeof migratedDb>>;
const D = "2026-12-15";
const N = 300;

function sessions(through: string, n: number): string[] {
  const out: string[] = [];
  let d = through;
  for (let k = 0; k < n; k++) {
    out.unshift(d);
    d = previousSession(d);
  }
  return out;
}
const path = (n: number, f: (i: number) => number): number[] => {
  const c: number[] = [];
  let x = 50;
  for (let i = 0; i < n; i++) c.push(Number((x *= 1 + f(i)).toFixed(6)));
  return c;
};

async function seed(sql: Db, opts: { spy?: "long" | "short-scan" } = {}) {
  const days = sessions(D, N);
  const plan: Record<string, number[]> = {
    UPCO: path(N, (i) => (i % 2 ? -0.009 : 0.012) + (i > N - 10 ? 0.004 : 0)),
    DNCO: path(N, (i) => (i % 2 ? 0.009 : -0.012) - (i > N - 10 ? 0.004 : 0)),
    FLAT: path(N, (i) => (i % 2 ? -0.004 : 0.004)),
    SPY: path(N, (i) => (i % 2 ? -0.005 : 0.0055)),
    SHORT: path(N, () => 0.001),
  };
  const long: Array<{ symbol: string; day: string; close: number }> = [];
  const scan: Array<{ symbol: string; day: string; close: number }> = [];
  for (const [s, c] of Object.entries(plan)) days.forEach((day, i) => {
    if (s === "SHORT" && i < N - 100) return; // only 100 closes: not read by the rule
    if (s === "SPY" && opts.spy === "short-scan" && i < N - 20) return; // SPY not in the long store: the scan's 20 days only
    (i < N - 20 ? long : scan).push({ symbol: s, day, close: c[i] });
  });
  await sql`insert into closes_daily (symbol, day, close, adj_factor) select symbol, day::date, close, 1 from jsonb_to_recordset(${JSON.stringify(long)}::jsonb) as t(symbol text, day text, close float8)`;
  await sql`insert into screen_days (symbol, day, close, ret1, ret5, ret20, surge, plunge, high63, low63) select symbol, day::date, close, 0, 0, 0, false, false, false, false from jsonb_to_recordset(${JSON.stringify(scan)}::jsonb) as t(symbol text, day text, close float8)`;
  // Today's board: the high tight flag (a tested board rule) named DNCO.
  const board = { at: `${D}T22:00:00Z`, signals: [{ id: "breakout-htf-stocks", total: 1, asOf: D, emptyNote: null, firings: [{ symbol: "DNCO", name: "Down Co." }] }] };
  await sql`insert into kv (key, value, at) values ('board-today', ${JSON.stringify(board)}::jsonb, now())`;
}

const markets = [
  { s: "UPCO", n: "Up Co." },
  { s: "DNCO", n: "Down Co." },
  { s: "FLAT", n: "Flat Co." },
  { s: "SHORT", n: "Short Co." },
];

test("signals today: readings from stored closes, a tested board rule first, the forward record once", async () => {
  const sql = await migratedDb();
  assert.match(await collectSignalsToday(sql, { markets }), /no scan stored yet/);
  await seed(sql);
  const note = await collectSignalsToday(sql, { markets, now: new Date(`${D}T23:00:00Z`) });
  assert.match(note, /signals today 2026-12-15: 4 of 5 stocks read \(1 buy, 1 watch, 0 no signal, 2 sell; BUY 1 strong, 0 weak\)/);
  assert.match(note, /forward record written \(4 stocks\)/);
  const v = (await readSignalsToday(sql))!;
  assert.equal(v.day, D);
  assert.equal(v.all.UPCO[0], "buy");
  assert.equal(v.all.FLAT[0], "sell", "a slow fall that trails SPY");
  // DNCO reads a sell on the indicator rule (not tested yet); the high tight flag named it, but its test found no edge,
  // so it gives no buy word (stage 2) and is listed under the reading as Watch.
  assert.equal(v.all.DNCO[0], "sell");
  assert.ok(!("SHORT" in v.all), "too few closes and no board rule: not read");
  const up = v.top.find((x) => x.s === "UPCO")!;
  assert.equal(up.n, "Up Co.");
  assert.equal(up.tested, false);
  const dn = v.top.find((x) => x.s === "DNCO")!;
  assert.match(dn.why, /not tested yet/);
  assert.equal(dn.tested, false);
  assert.match(dn.note ?? "", /Indicator rule · Rule not tested yet · judged by 2027-06-30/);
  // stage 3: one binary verdict per stock, stored with the view.
  assert.deepEqual([v.all.UPCO[2], v.all.DNCO[2], v.all.FLAT[2]], [2, -1, -1]);
  assert.ok(v.all.UPCO[1] > 5, "a strong BUY sorts first");
  assert.equal(dn.reason, "Sell signal");
  assert.equal(up.reason, "");
  const [rec] = await sql<{ detail: { registerId: string; rows: Array<[string, string, number, number]> } }>`select detail from estimates where kind = ${DAY_KIND} and subject = 'stocks' and slot = ${D}`;
  assert.equal(rec.detail.registerId, COMPOSITE_ID);
  // The forward record holds the indicator rule's own reading (DNCO: sell), not the card's.
  assert.equal(rec.detail.rows.find((r) => r[0] === "DNCO")?.[1], "sell");
  assert.match(await collectSignalsToday(sql, { markets }), /done for 2026-12-15/);
  assert.match(await collectSignalsToday(sql, { markets, force: true }), /forward record already written/);
  const [{ n }] = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${DAY_KIND}`;
  assert.equal(n, 1);
  assert.ok(TODAY_KEY && ASSETS_KEY);
});

test("the card's store read: a stock's stored closes and SPY, the board rule that named it with its record; a coin's stored reading", async () => {
  const sql = await migratedDb();
  await seed(sql);
  const now = new Date(`${D}T23:00:00Z`);
  const dn = await assetSignalFor(sql, { kind: "equity", id: "dnco" }, now);
  // 430 calendar days of closes: about 296 sessions.
  assert.ok(dn.bars && dn.bars.length > 280 && dn.bars.length < N, String(dn.bars?.length));
  assert.equal(dn.bench.length, dn.bars!.length);
  assert.equal(dn.firing.length, 1);
  assert.equal(dn.firing[0].id, "breakout-htf-stocks");
  assert.equal(dn.firing[0].record.tested, true);
  assert.equal(dn.ruleRecord.tested, false);
  assert.equal(dn.chipRecords.trend?.tested, true);
  assert.equal(dn.stored, null);
  await sql`insert into kv (key, value, at) values (${ASSETS_KEY}, ${JSON.stringify({ day: D, at: now.toISOString(), rows: [{ s: "BTC-USD", n: "Bitcoin", r: "watch", score: 1, why: "x", rule: "y", tested: false, close: 1, day: D }] })}::jsonb, now())`;
  const btc = await assetSignalFor(sql, { kind: "crypto", id: "BTC-USD" }, now);
  assert.equal(btc.bars, null);
  assert.equal(btc.stored?.r, "watch");
  const v = await readSignalsToday(sql);
  assert.equal(v, null, "no view before the step runs");
});

// tabs8 (2026-12-19): SPY is not a universe stock, so the long store held none of it and the union only the scan's few
// weeks; the strength part was missing for every stock and the step read 18 of 2,478 (only board firings). The step
// now takes SPY from the first store that reaches back the rule's 91 days (here the breakout reader's stored chart).
test("signals today: SPY short in the union is taken from a store that reaches back 91 days, so every stock is read", async () => {
  const sql = await migratedDb();
  await seed(sql, { spy: "short-scan" });
  const days = sessions(D, N);
  const spyC = path(N, (i) => (i % 2 ? -0.005 : 0.0055));
  await sql`insert into kv (key, value, at) values ('bb-assets', ${JSON.stringify({ day: D, spy: { d: days.slice(-300), c: spyC.slice(-300) } })}::jsonb, now())`;
  const note = await collectSignalsToday(sql, { markets, now: new Date(`${D}T23:00:00Z`) });
  assert.match(note, /3 of 5 stocks read \(1 buy, 0 watch, 0 no signal, 2 sell/, note); // SPY itself: 20 closes, not read
  const v = (await readSignalsToday(sql))!;
  assert.equal(v.all.UPCO[0], "buy");
  assert.equal(v.all.FLAT[0], "sell", "a slow fall that trails SPY");
  assert.equal(v.v, 3);
  // A view an older version stored for the same session is worked out again; this one is done.
  await sql`update kv set value = value - 'v' where key = ${TODAY_KEY}`;
  assert.doesNotMatch(await collectSignalsToday(sql, { markets }), /done for/);
  assert.match(await collectSignalsToday(sql, { markets }), /done for 2026-12-15/);
});

test("spyBench: the union's SPY when it reaches back 91 days; otherwise the next store; the union's own when none does", async () => {
  const { spyBench } = await import("./today.server.ts");
  const sql = await migratedDb();
  const days = sessions(D, 120);
  const long = days.map((day, i) => ({ day, close: 100 + i }));
  assert.equal((await spyBench(sql, long, D)).length, 120, "a union series that reaches back is kept");
  const short = long.slice(-20);
  assert.equal((await spyBench(sql, short, D, async () => null)).length, 20, "no store and no long read: the union's own");
  await sql`insert into closes_daily (symbol, day, close, adj_factor) select 'SPY', day::date, close, 1 from jsonb_to_recordset(${JSON.stringify(long)}::jsonb) as t(day text, close float8)`;
  assert.equal((await spyBench(sql, short, D, async () => { throw new Error("not asked"); })).length, 120, "the long store's SPY");
});

// tabs8-c (2026-12-20): live, no store held SPY's 91 days after stage B's deploy (read 20 of 2,478 at 00:31Z). With no
// store reaching back, the step reads SPY's two years from the scan's source once, keeps them in closes_daily, and
// every stock is read; the next run finds them stored and does not read again.
test("signals today: with no stored SPY reaching back, SPY's two years are read once from the scan's source and kept", async () => {
  const sql = await migratedDb();
  await seed(sql, { spy: "short-scan" });
  const days = sessions(D, N);
  const spyC = path(N, (i) => (i % 2 ? -0.005 : 0.0055));
  let asked = 0;
  const readBench = async () => { asked++; return { closes: spyC, days, day: D }; };
  const note = await collectSignalsToday(sql, { markets, now: new Date(`${D}T23:00:00Z`), readBench });
  assert.match(note, /3 of 5 stocks read \(1 buy, 0 watch, 0 no signal, 2 sell/, note);
  assert.equal(asked, 1);
  const [kept] = await sql<{ n: number }>`select count(*)::int as n from closes_daily where symbol = 'SPY'`;
  assert.ok(Number(kept.n) >= 200, `SPY kept in closes_daily: ${kept.n}`);
  await sql`update kv set value = value - 'v' where key = ${TODAY_KEY}`;
  await collectSignalsToday(sql, { markets, now: new Date(`${D}T23:00:00Z`), readBench });
  assert.equal(asked, 1, "stored now: not read again");
  // And a long read that fails leaves the union's own, as before.
  const { spyBench } = await import("./today.server.ts");
  const sql2 = await migratedDb();
  assert.equal((await spyBench(sql2, [{ day: D, close: 1 }], D, async () => { throw new Error("down"); })).length, 1);
});

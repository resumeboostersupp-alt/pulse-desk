// ratings2, third patch (2026-12-21): four faults left until pipeline7's files were free, each pinned failing first.
//   C1  a listing outside the scan with an empty 5- or 20-session move gave no reason, and a rated row never showed one.
//   C2  a price that never moved in 52 weeks counted as a new 52-week high.
//   C3  a $1B+ stock's own pack does not take a split in, so its moves would span it.
//   C4  a fund's reading said "under a forward test"; the record holds stocks and ADRs, and judges those trading $1M a day.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { aliasImports, migratedDb } from "./test-pglite.ts";
import { previousSession } from "./nyse-calendar.ts";
import type { Pack } from "./screener-every.ts";

aliasImports();
const { rowOf, scanRowsOf } = await import("./screener-every.server.ts");
const { cleanEveryQuery, range52Of, ratingStatus, whereOf, WIDE_RECORD_ID } = await import("./screener-every.ts");
const root = fileURLToPath(new URL("../../", import.meta.url));

type Args = Parameters<typeof rowOf>;
const ctx = (s: string, day: string, scan: boolean) => ({
  last: day, scan: new Set(scan ? [s] : []), caps: new Map([[s, { n: s, cap: 5000, sec: "Industrials", ind: "" }]]), listsDay: null, earnings: { asof: null, next: new Map() }, shorts: new Map(), insiders: new Map(),
  secRead: new Map(), dir: new Map(), signals: { day, all: { [s]: ["none", 1, -6] } }, spikes: { day: null, ratio: new Map() }, spy: [], gate: { shown: true, every: 56 },
}) as unknown as Args[1];
const uni = (s: string, price: number, day: string, prev: number | null = null): Args[0] => ({ symbol: s, name: s, mic: "XNAS", venue: "listed", price, prev_close: prev, price_day: day, price_source: "yahoo-wide" });
/** The n sessions to `day`, oldest first. */
const sessions = (day: string, n: number) => {
  const out = [day];
  while (out.length < n) out.unshift(previousSession(out[0]));
  return out;
};
const near = (a: number | null | undefined, b: number, what: string) => assert.ok(a != null && Math.abs(a - b) < 1e-6, `${what} read ${a}, wanted ${b}`);

test("C1 AHCO's real closes read as a listing outside the scan: the empty 5- and 20-session moves say why", () => {
  const fx = JSON.parse(readFileSync(`${root}src/lib/__fixtures__/signals1/missing-session.json`, "utf8")) as { rows: Record<string, { closes: Array<[string, number]> }> };
  const D = "2026-12-18";
  const near5 = sessions(D, 9).slice(0, 4); // the sessions the 5-session move may start from
  const real = fx.rows.AHCO.closes.filter(([d]) => d <= D && !near5.includes(d));
  // Older sessions so that the row is past the 64 closes under which another reason is given.
  const old = sessions(real[0][0], 81).slice(0, 80);
  const pack: Pack = { d: [...old, ...real.map((x) => x[0])], c: [...old.map((_, i) => 8 + (i % 7) / 10), ...real.map((x) => x[1])], v: [...old, ...real].map(() => 1000) };
  const r = rowOf(uni("AHCO", real.at(-1)![1], D), ctx("AHCO", D, false), pack, null, null)!;
  assert.ok(r.ret1 != null);
  assert.equal(r.ret5, null);
  assert.match(r.why ?? "", /5-session/);
});

test("C1 the page prints a rated row's reason for an empty move", () => {
  assert.match(readFileSync(`${root}src/components/screener-every.tsx`, "utf8"), /row\.verdict != null && row\.why && \(row\.ret1 == null \|\| row\.ret5 == null \|\| row\.ret20 == null\)/);
});

test("C2 a price that never moved has no 52-week range and no new high; a real high keeps both", async () => {
  const days = sessions("2026-12-18", 260);
  assert.deepEqual(range52Of(days, days.map(() => 10)), { range52: null, high52: null });
  assert.deepEqual(range52Of(days, days.map((_, i) => 10 + i)), { range52: 1, high52: true });
  const sql = await migratedDb();
  for (const [s, up] of [["FLAT", 0], ["RISE", 1]] as const) {
    await sql`insert into closes_daily (symbol, day, close, adj_factor) select ${s}, d::date, 10 + ${up}::int * o, 1 from unnest(${days}::text[]) with ordinality as x(d, o)`;
    await sql`insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, high63, low63, surge, plunge) values (${s}, '2026-12-18', ${up ? 270 : 10}, 0, 0, 0, 0, true, false, false, false)`;
  }
  const by = new Map((await scanRowsOf(sql, ["FLAT", "RISE"], "2026-12-18")).map((r) => [r.symbol, r]));
  assert.deepEqual([by.get("FLAT")!.range52, by.get("FLAT")!.high52], [null, null]);
  assert.deepEqual([by.get("RISE")!.range52, by.get("RISE")!.high52], [1, true]);
});

test("C3 a recorded split inside the move: EMBJ's 4-for-1 (78.73 to 18.90, 2026-11-16 to 11-17) is not a 76% fall", async () => {
  const D = "2026-11-17";
  const days = sessions(D, 23);
  // Real: the closes on each side of the split, as pipeline7 found them stored. The older sessions are held flat.
  const raw = days.map((d) => (d === D ? 18.9 : 78.73));
  const sql = await migratedDb();
  await sql`insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, high63, low63, surge, plunge) select 'EMBJ', d::date, c, -0.76, -0.76, -0.76, -1, false, false, false, false from unnest(${days}::text[], ${raw}::float8[]) as x(d, c)`;
  await sql`insert into price_adjustments (symbol, effective, factor, kind, ratio, source) values ('EMBJ', ${D}::date, 0.25, 'split', '4:1', 'test')`;
  const [scan] = await scanRowsOf(sql, ["EMBJ"], D);
  assert.deepEqual(scan.split?.days, [D]);
  const pack: Pack = { d: days, c: raw, v: days.map(() => null) };
  const r = rowOf(uni("EMBJ", 18.9, D), ctx("EMBJ", D, true), pack, scan, null)!;
  const want = 18.9 / (78.73 * 0.25) - 1;
  near(r.ret1, want, "ret1");
  near(r.ret5, want, "ret5");
  near(r.ret20, want, "ret20");
  // The next sessions: the day move no longer crosses it, the 5-session move still does.
  const D2 = "2026-11-18";
  const later = rowOf(uni("EMBJ", 19, D2), ctx("EMBJ", D2, true), { d: [...days, D2], c: [...raw, 19], v: [...days, D2].map(() => null) }, { ...scan, day: D2, close: 19, split: { days: [D], d: [...scan.split!.d, D2], c: [...scan.split!.c, 19] } }, null)!;
  near(later.ret1, 19 / 18.9 - 1, "the day move after the split");
  near(later.ret5, 19 / (78.73 * 0.25) - 1, "the 5-session move after the split");
});

test("C4 only a reading a record judges says it is under a forward test, in the words and in the filter", async () => {
  const s = (o: Record<string, unknown>) => ratingStatus({ verdict: 1, inScan: false, reason: "Uptrend.", kind: "stock", liquidity: "liquid", ...o } as Parameters<typeof ratingStatus>[0]);
  assert.equal(s({}).id, "forward");
  assert.equal(s({ kind: "adr" }).id, "forward");
  assert.equal(s({ kind: "fund" }).id, "outside");
  assert.equal(s({ kind: "fund" }).registerId, null);
  assert.equal(s({ liquidity: "thin" }).id, "described");
  assert.equal(s({ liquidity: null }).id, "described");
  assert.equal(s({ liquidity: "thin" }).registerId, WIDE_RECORD_ID);
  assert.equal(s({ inScan: true, liquidity: "thin" }).id, "forward");
  const sql = await migratedDb();
  const put = (sym: string, kind: string, liq: string | null, inScan = false) => sql`insert into screener_rows (symbol, name, venue, exchange, kind, band, close, day, bars, verdict, liquidity, in_scan)
    values (${sym}, ${sym}, 'listed', 'nyse', ${kind}, 'small', 10, '2026-12-18', 250, 1, ${liq}, ${inScan})`;
  await put("STK", "stock", "liquid");
  await put("FND", "fund", "liquid");
  await put("THN", "stock", "thin");
  await put("UNK", "stock", null);
  await put("BIG", "stock", null, true);
  const members = async (record: string) => {
    const w = whereOf(cleanEveryQuery({ record, kind: "all", fresh: "" }), "2026-12-18", "2026-12-14");
    return (await sql.query<{ symbol: string }>(`select symbol from screener_rows ${w.sql} order by symbol`, w.params)).map((r) => r.symbol);
  };
  assert.deepEqual(await members("record"), ["BIG", "STK"]);
  assert.deepEqual(await members("outside"), ["FND", "THN", "UNK"]);
});

// ratings2 hotfix (2026-12-21): two faults found in the live Screener's build, each pinned failing first.
//   H1  signals1 took a $1B+ stock's moves from its own stored pack (universe_bars). Those packs hold only the sessions
//       added since 2026-12-20 (AAPL's held 1 close), so every move of the largest stocks came out empty, with no reason.
//   H2  the every-other-listing BUY record (screener2-wide-day) wrote a session the rule had not read, for good.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { aliasImports, migratedDb } from "./test-pglite.ts";
import type { Pack } from "./screener-every.ts";

aliasImports();
const { rowOf, writeForward, FORWARD_SETTLE_MS } = await import("./screener-every.server.ts");
const root = fileURLToPath(new URL("../../", import.meta.url));

const DAY = "2026-12-18";
// Real: AAPL's Screener row of 2026-12-18 as the page got it on 2026-12-20 20:01Z (the accuracy check's kept answer): the
// scan's own figures, "bars": 1 (its pack held one close), $43.9bn traded that session.
const AAPL = { day: DAY, close: 337.76, ret1: 0.027469351747634763, ret5: -0.002628082090654016, ret20: -0.032788293576930805, z: 2.1506549255410934, high63: false, low63: false, range52: 0.8143, high52: false };
const AAPL_PACK: Pack = { d: [DAY], c: [337.76], v: [130029892] };

type Args = Parameters<typeof rowOf>;
const ctx = (s: string, day = DAY) => ({
  last: day, scan: new Set([s]), caps: new Map([[s, { n: s, cap: 5_167_353, sec: "Technology", ind: "" }]]), listsDay: null, earnings: { asof: null, next: new Map() }, shorts: new Map(), insiders: new Map(),
  secRead: new Map(), dir: new Map(), signals: { day, all: { [s]: ["none", 1, -6] } }, spikes: { day: null, ratio: new Map() }, spy: [], gate: { shown: true, every: 56 },
}) as unknown as Args[1];
const uni = (s: string, price: number, day = DAY): Args[0] => ({ symbol: s, name: s, mic: "XNAS", venue: "listed", price, prev_close: null, price_day: day, price_source: "yahoo-scan" });
const near = (a: number | null, b: number, what: string) => assert.ok(a != null && Math.abs(a - b) < 1e-6, `${what} read ${a}, wanted ${b}`);

test("H1 AAPL's real one-close pack: the row keeps the scan's own moves of that session", () => {
  const r = rowOf(uni("AAPL", 337.76), ctx("AAPL"), AAPL_PACK, AAPL, null)!;
  near(r.ret1, AAPL.ret1, "ret1");
  near(r.ret5, AAPL.ret5, "ret5");
  near(r.ret20, AAPL.ret20, "ret20");
  assert.equal(r.z, AAPL.z);
  assert.equal(r.why, null);
});

test("H1 a pack that reaches one move but not the others: its own day move, the scan's longer ones", () => {
  const r = rowOf(uni("AAPL", 337.76), ctx("AAPL"), { d: ["2026-12-17", DAY], c: [328.73, 337.76], v: [null, null] }, { ...AAPL, ret1: 0.5 }, null)!;
  near(r.ret1, 337.76 / 328.73 - 1, "ret1");
  near(r.ret5, AAPL.ret5, "ret5");
  near(r.ret20, AAPL.ret20, "ret20");
});

test("H1 AHCO's real missing session (2026-12-07) is still held back: no day move, no × usual, and the reason", () => {
  const fx = JSON.parse(readFileSync(`${root}src/lib/__fixtures__/signals1/missing-session.json`, "utf8")) as { rows: Record<string, { closes: Array<[string, number]> }> };
  const D = "2026-12-08";
  const c = fx.rows.AHCO.closes.filter(([d]) => d <= D);
  assert.ok(!c.some(([d]) => d === "2026-12-07"));
  const scan = { ...AAPL, day: D, close: 7.65, ret1: -0.0304, ret5: -0.01, ret20: 0.02, z: -1.1 };
  const r = rowOf(uni("AHCO", 7.65, D), ctx("AHCO", D), { d: c.map((x) => x[0]), c: c.map((x) => x[1]), v: c.map(() => null) }, scan, null)!;
  assert.equal(r.ret1, null, "the two-session move is not shown as the day's");
  assert.equal(r.z, null);
  assert.match(r.why ?? "", /No close stored for 2026-12-07/);
  // Its closes reach the 5th session back, so that move is its own; they do not reach the 20th, so the scan's is kept.
  near(r.ret5, 7.65 / c.find(([d]) => d === "2026-12-01")![1] - 1, "ret5");
  near(r.ret20, 0.02, "ret20");
});

test("H1 a move neither source can give is empty with a reason, never a silent blank", () => {
  const r = rowOf(uni("AAPL", 337.76), ctx("AAPL"), AAPL_PACK, { ...AAPL, ret5: null as unknown as number, ret20: Number.NaN }, null)!;
  near(r.ret1, AAPL.ret1, "ret1");
  assert.equal(r.ret5, null);
  assert.equal(r.ret20, null);
  assert.match(r.why ?? "", /5-session and 20-session move/);
  // A hole in the stock's own closes around the 5th session back: its own history says the scan's figure cannot be trusted.
  const holed = rowOf(uni("AAPL", 337.76), ctx("AAPL"), { d: ["2026-12-04", "2026-12-17", DAY], c: [300, 328.73, 337.76], v: [null, null, null] }, AAPL, null)!;
  assert.equal(holed.ret5, null);
  assert.match(holed.why ?? "", /5-session move/);
});

test("H2 a session the rule did not read is not written, and is tried again; once read it is written once with the same names", async () => {
  const sql = await migratedDb();
  const { sessionCloseMs } = await import("./nyse-calendar.ts");
  const D = "2026-12-22";
  const now = sessionCloseMs(D)! + FORWARD_SETTLE_MS + 60_000;
  const put = async (s: string, bars: number, verdict: number | null, o: { kind?: string; inScan?: boolean; day?: string } = {}) =>
    sql`insert into screener_rows (symbol, name, venue, exchange, kind, band, close, day, bars, verdict, reading, liquidity, dollar_vol, in_scan) values
      (${s}, ${s}, 'listed', 'nyse', ${o.kind ?? "stock"}, 'small', 10, ${o.day ?? D}::date, ${bars}, ${verdict}, ${verdict == null ? null : verdict > 0 ? "buy" : "none"}, 'liquid', 5000000, ${o.inScan ?? false})
      on conflict (symbol) do update set verdict = excluded.verdict, reading = excluded.reading`;
  const written = async () => await sql<{ quoted: number; detail: { rows: unknown[][] } }>`select quoted, detail from estimates where kind = 'screener2-wide-day'`;
  for (let i = 0; i < 10; i++) await put(`W${i}`, 250, null);
  // These never count as listings the rule failed to read: too short, a scan stock, a fund, an older close.
  await put("YOUNG", 40, null);
  await put("BIG", 1, 2, { inScan: true });
  await put("FUND", 300, 1, { kind: "fund" });
  await put("OLD", 300, 1, { day: "2026-12-21" });
  assert.match(await writeForward(sql, D, now), /forward record waits: the rule read 0 of 10/, "SPY missing: nothing read");
  assert.equal((await written()).length, 0);
  for (let i = 0; i < 4; i++) await put(`W${i}`, 250, 1);
  assert.match(await writeForward(sql, D, now), /waits: the rule read 4 of 10/);
  assert.equal((await written()).length, 0, "a session read for under half is not written");
  for (let i = 0; i < 10; i++) await put(`W${i}`, 250, i < 3 ? 1 : -6);
  assert.match(await writeForward(sql, D, now), /forward record written \(10 names outside the scan\)/);
  const rows = await written();
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].detail.rows.map((r) => r[0]), Array.from({ length: 10 }, (_, i) => `W${i}`));
  assert.equal(await writeForward(sql, D, now), "", "once a session");
});

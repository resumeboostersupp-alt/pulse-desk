// formulas2 (brief item 4): the same formula worked out in two places, run on the same rows. Each pair must agree:
//   P1 the spike rule in TypeScript (spikes.ts spikeDaysOut) and in SQL (SPIKE_FREE_SQL, Screen everything and breadth)
//   P2 the Screener's spike rule and the market pages' bad-print filter (price-quality.ts cleanBars), at the 3x edge
//   P3 the 52-week range from a pack (range52Of after packBars) and from the long store in SQL (scanRowsOf)
//   P4 the newest-close jump on the Screener (ratings4 newestJump) and on the directory (pipeline13 guardDayChange)
// Rows: IHPCF's census spike (68.653, 0.001, 68.44 on 2026-01-15..20) and SITM's stored closes (read 2026-12-22 18:00Z).
//   node --experimental-strip-types --test src/lib/formulas2/pairs.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { previousSession } from "../nyse-calendar.ts";
import { aliasImports, DB_STUB, migratedDb } from "../test-pglite.ts";
import { cleanBars } from "../price-quality.ts";
import { packBars, range52Of } from "../screener-every.ts";
import { newestJump } from "../ratings4/newest-jump.ts";
import { guardDayChange } from "../pipeline13/price-checks.ts";
import { SPIKE_FREE_SQL, SPIKE_OK_WITH, spikeDaysOut } from "./spikes.ts";

aliasImports({ "@/lib/db": DB_STUB });

const sessionsTo = (last: string, n: number): string[] => {
  const out = [last];
  while (out.length < n) out.unshift(previousSession(out[0]));
  return out;
};
const LAST = "2026-12-18";
const SITM = [154.5, 150.933, 157.5, 141.437, 130.09, 133.64, 141.69, 135.91, 147.71, 141.07, 139.23, 155.24, 176.8, 175.14, 172.34];
/** SITM's closes, IHPCF's dip in the middle, an exact-3x close (kept by both rules), a 3.01x one and a 2-day run. */
function rows(): { d: string[]; c: number[] } {
  const c = [...SITM, 68.653, 0.001, 68.44, 68.5, 205.5, 68.5, 68.5, 206.2, 68.5, 68.5, 300, 300, 68.5, 68.5];
  return { d: sessionsTo(LAST, c.length), c };
}

test("P1 the spike rule in TypeScript and in SQL leave out the same days", async () => {
  const { d, c } = rows();
  const ts = [...spikeDaysOut(d, c)].sort();
  assert.deepEqual(ts, [d[16], d[22]], "IHPCF's 0.001 and the 3.01x close; the exact 3x and the two-day run stay");
  const sql = await migratedDb();
  const kept = await sql.query<{ day: string }>(`with ${SPIKE_OK_WITH}, raw as (select 'X'::text as symbol, t.d::date as day, t.c::float8 as close from unnest($1::text[], $2::float8[]) as t(d, c)) select day::text as day from ${SPIKE_FREE_SQL("raw")} q order by day`, [d, c]);
  const gone = d.filter((x) => !kept.some((k) => String(k.day).slice(0, 10) === x));
  assert.deepEqual(gone, ts);
});

test("P2 the Screener's rule and the market pages' bad-print filter drop the same closes", () => {
  const { d, c } = rows();
  const dropped = cleanBars(c.map((x, i) => ({ t: Date.parse(`${d[i]}T14:30:00Z`), c: x }))).dropped.map((x) => new Date(x.t).toISOString().slice(0, 10));
  assert.deepEqual(dropped.sort(), [...spikeDaysOut(d, c)].sort());
});

test("P3 the 52-week range from a pack and from the long store in SQL agree, spike and all", async () => {
  const { scanRowsOf } = await import("../screener-every.server.ts");
  const d = sessionsTo(LAST, 300);
  const c = d.map((_, i) => Math.round((40 + i * 0.05 + Math.sin(i / 4)) * 100) / 100);
  c[150] = c[150] * 4;
  const fromPack = range52Of(packBars({ d, c, v: d.map(() => null) }).map((b) => b.day), packBars({ d, c, v: d.map(() => null) }).map((b) => b.close));
  const sql = await migratedDb();
  await sql.query("insert into closes_daily (symbol, day, close, adj_factor) select 'PAIR', t.d::date, t.c, 1 from unnest($1::text[], $2::float8[]) as t(d, c)", [d, c]);
  await sql.query("insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63) values ('PAIR', $1::date, $2, 0, 0, 0, null, false, false, false, false)", [LAST, c.at(-1)]);
  const [row] = await scanRowsOf(sql, ["PAIR"], LAST);
  assert.ok(fromPack.range52 != null && row.range52 != null);
  assert.ok(Math.abs(fromPack.range52! - row.range52!) < 1e-9, `pack ${fromPack.range52}, long store ${row.range52}`);
  assert.equal(row.high52, fromPack.high52);
});

test("P4 the newest-close jump: the Screener and the directory act at the same edge (over 3x)", () => {
  for (const [prev, price, acts] of [[10, 30, false], [10, 30.1, true], [10, 10 / 3, false], [10, 3.3, true]] as const) {
    assert.equal(newestJump([prev, price]) != null, acts, `newestJump ${prev} -> ${price}`);
    assert.equal(guardDayChange("X", price, prev, LAST, null).change == null, acts, `guardDayChange ${prev} -> ${price}`);
  }
});

test("L2's descriptive read (clustered-gap.ts): two events of two rungs each, worked by hand", async () => {
  const { clusteredGap } = await import("./clustered-gap.ts");
  // Gaps 1, 3 (event A) and -1, 1 (event B): mean 1; iid se sqrt(((0+4+4+0)/3)/4) = 0.8165;
  // CR1: event sums 4 and 0, minus 2 x 1 each: 2 and -2; sqrt(2/1 x 8) / 4 = 1.
  const r = clusteredGap([{ gap: 1, event: "A" }, { gap: 3, event: "A" }, { gap: -1, event: "B" }, { gap: 1, event: "B" }]);
  assert.equal(r.gap, 1);
  assert.ok(Math.abs(r.iidSe! - Math.sqrt(8 / 3 / 4)) < 1e-12);
  assert.ok(Math.abs(r.clusteredSe! - 1) < 1e-12);
  assert.equal(r.events, 2);
  // One rung per event: CR1 is the iid error times sqrt(G/(G-1)) x sqrt((n-1)/n) = the iid error when n = G.
  const one = clusteredGap([1, 3, -1, 1].map((gap, i) => ({ gap, event: String(i) })));
  assert.ok(Math.abs(one.clusteredSe! - one.iidSe!) < 1e-12);
});

test("L7 nit (props-book-line decimalOf): an American price between -100 and +100 is no price, so the prop is left out instead of read at 1.5", async () => {
  const { parseBookProps } = await import("../props-book-line.ts");
  const body = (over: string, under: string) => [{ events: [{ displayGroups: [{ markets: [{ key: "2W-OU", status: "O", period: { description: "Game", live: false }, description: "Total Rushing Yards - Blake Corum (LAR)", outcomes: [
    { type: "O", status: "O", price: { handicap: "45.5", american: over } },
    { type: "U", status: "O", price: { handicap: "45.5", american: under } },
  ] }] }] }] }];
  assert.equal(parseBookProps(body("-115", "-105"))[0].overDec, 1 + 100 / 115);
  assert.deepEqual(parseBookProps(body("+50", "-105")), [], "before: +50 read as 1.5 (a 67% chance)");
  assert.equal(parseBookProps(body("EVEN", "-120"))[0].overDec, 2);
});

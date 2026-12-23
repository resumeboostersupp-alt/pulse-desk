// audit13 item 2: the ticker header's figures by its own function and by plain SQL over the same stored closes.
// In-memory Postgres (PGLite) with every migration applied; no network. Days are relative to the clock.
//   node --experimental-strip-types --test src/lib/audit13/formulas.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { compareHeader, sameFigure } from "./header-recompute.ts";

const DAY = 86_400_000;

/** Weekday sessions ending yesterday, oldest first. */
function sessions(n: number): string[] {
  const out: string[] = [];
  for (let t = Date.now() - DAY; out.length < n; t -= DAY) if (![0, 6].includes(new Date(t).getUTCDay())) out.push(new Date(t).toISOString().slice(0, 10));
  return out.reverse();
}

test("the header's own figures and plain SQL agree on stored closes: a long history, a short one, a split basis and a missing volume", async () => {
  const { aliasImports, migratedDb } = await import("../test-pglite.ts");
  aliasImports();
  const sql = await migratedDb();
  const { readHeaderChecks } = await import("./header-recompute.server.ts");
  const long = sessions(300);
  for (const [i, day] of long.entries()) {
    // A 2-for-1 split 40 sessions ago: older raw closes are twice the price, adj_factor puts them on today's basis.
    const adj = i < 260 ? 0.5 : 1;
    await sql.query(`insert into closes_daily (symbol, day, close, volume, adj_factor, source) values ('LONG', $1, $2, $3, $4, 't')`, [day, (20 + Math.sin(i / 9) * 5 + i * 0.01) / adj, i === 295 ? null : 1e6 + i * 1000, adj]);
  }
  for (const [i, day] of sessions(40).entries()) await sql.query(`insert into closes_daily (symbol, day, close, volume, source) values ('SHORT', $1, $2, $3, 't')`, [day, 5 + i * 0.1, 5000 + i]);
  const r = await readHeaderChecks(sql, ["LONG", "SHORT", "NONE"]);
  for (const s of r.symbols) assert.equal(s.mismatches, 0, `${s.symbol}: ${JSON.stringify(s.checks.filter((c) => !c.same))}`);
  const long1 = r.symbols.find((s) => s.symbol === "LONG")!;
  const fig = (name: string) => long1.checks.find((c) => c.figure === name)!;
  assert.equal(fig("sessions in the 52 weeks").page, 252);
  assert.equal(fig("30-session average volume").page, null, "a missing volume inside the 30 sessions leaves the average out, both ways");
  assert.ok(typeof fig("change this calendar year").page === "number" || new Date().getUTCMonth() === 0);
  const none = r.symbols.find((s) => s.symbol === "NONE")!;
  assert.equal(none.sessions, 0);
  assert.equal(none.mismatches, 0);
});

test("a figure the two give differently is named with both values", () => {
  const rows = [{ day: "2030-01-02", c: 10, v: 1 }, { day: "2030-01-03", c: 11, v: 2 }];
  const q = { day: "2030-01-03", price: 11, prev: 10, yearHigh: 11, yearLow: 10, yearBars: 2, volume: 2, avg30: null, ytdBase: 9 };
  const c = compareHeader("X", rows, q);
  const bad = c.checks.filter((x) => !x.same).map((x) => x.figure);
  assert.deepEqual(bad, ["change this calendar year"], "no close of the year before is stored, so the page shows none and the SQL row claims one");
  assert.ok(sameFigure(0.1 + 0.2, 0.3));
  assert.ok(!sameFigure(1, 1.0001));
  assert.ok(sameFigure(null, null) && !sameFigure(null, 0));
});

// "explosive closes" collector step against an in-memory database: scores the scanned universe from stored closes,
// writes the session's record once (never rewritten), grades it 10 stored sessions on, once per stored session. No network.
//   node --experimental-strip-types --test src/lib/explosive-closes.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "./test-pglite.ts";
import { nextSession, previousSession } from "./nyse-calendar.ts";
import { CLOSES_KIND } from "./explosive-closes.ts";
import type { FrozenModel } from "./explosive4.ts";

aliasImports();
const { collectExplosiveCloses, readExplosiveCloses } = await import("./explosive-closes.server.ts");
const { explosiveClosesOnly } = await import("./explosive-closes-results.ts");
const frozen = explosiveClosesOnly.frozen as unknown as FrozenModel;

type Db = Awaited<ReturnType<typeof migratedDb>>;
const D = "2026-12-15";
const N = 200;

function sessions(through: string, n: number): string[] {
  const out: string[] = [];
  let d = through;
  for (let k = 0; k < n; k++) {
    out.unshift(d);
    d = previousSession(d);
  }
  return out;
}

function path(n: number, amp: number, seed: number): number[] {
  let x = seed;
  const rnd = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
  const c = [20];
  for (let i = 1; i < n; i++) c.push(Number(Math.max(1.5, c[i - 1] * (1 + amp * (rnd() - 0.5))).toFixed(6)));
  return c;
}

async function addScan(sql: Db, rows: Array<{ symbol: string; day: string; close: number }>) {
  await sql`insert into screen_days (symbol, day, close, ret1, ret5, ret20, surge, plunge, high63, low63) select symbol, day::date, close, 0, 0, 0, false, false, false, false from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as t(symbol text, day text, close float8)`;
}

const MARKETS = [{ s: "WILD", n: "Wild Co" }, { s: "CALM", n: "Calm Co" }, { s: "TINY", n: "Short History" }];

test("scores, writes once, grades 10 sessions on; a short history is skipped", async () => {
  const sql = await migratedDb();
  const days = sessions(D, N);
  const plan: Record<string, number[]> = { WILD: path(N, 0.2, 3), CALM: path(N, 0.01, 4) };
  const scan: Array<{ symbol: string; day: string; close: number }> = [];
  for (const [s, c] of Object.entries(plan)) days.forEach((day, i) => scan.push({ symbol: s, day, close: c[i] }));
  days.slice(-30).forEach((day, i) => scan.push({ symbol: "TINY", day, close: 5 + i * 0.01 }));
  await addScan(sql, scan);

  const out = await collectExplosiveCloses(sql, { now: new Date(`${D}T22:00:00Z`), markets: MARKETS, frozen });
  assert.match(out, /2 of 3 stocks scored for 2026-12-15; record written/);
  const v = await readExplosiveCloses(sql);
  assert.equal(v?.scored, 2);
  assert.equal(v?.top[0].s, "WILD", "the swinging stock ranks first");
  assert.equal(v?.tally?.written, 1);
  assert.match(await collectExplosiveCloses(sql, { now: new Date(`${D}T23:00:00Z`), markets: MARKETS, frozen }), /done for 2026-12-15/);

  // Ten later sessions: WILD jumps 40% on the third, CALM stays flat.
  const later: Array<{ symbol: string; day: string; close: number }> = [];
  let d = D;
  for (let k = 1; k <= 10; k++) {
    d = nextSession(d);
    later.push({ symbol: "WILD", day: d, close: plan.WILD[N - 1] * (k >= 3 ? 1.4 : 1) });
    later.push({ symbol: "CALM", day: d, close: plan.CALM[N - 1] });
  }
  await addScan(sql, later);
  const out2 = await collectExplosiveCloses(sql, { now: new Date(`${d}T22:00:00Z`), markets: MARKETS, frozen });
  assert.match(out2, /1 session graded/);
  const [row] = await sql<{ outcome: { n: number; big: number; dropped: number }; detail: { rows: unknown[] } }>`select outcome, detail from estimates where kind = ${CLOSES_KIND} and slot = ${D}`;
  assert.equal(row.outcome.n, 2);
  assert.equal(row.outcome.big, 1);
  assert.equal(row.outcome.dropped, 0);
  const [{ n }] = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${CLOSES_KIND}`;
  assert.equal(n, 2, "the later session wrote its own record; the first was not rewritten");
  assert.equal((await readExplosiveCloses(sql))?.tally?.graded, 1);
});

test("no frozen fit: nothing is written", async () => {
  const sql = await migratedDb();
  assert.match(await collectExplosiveCloses(sql, { frozen: null, markets: MARKETS }), /no frozen closes-only fit/);
});

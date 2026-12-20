// "bb squeeze" collector step against an in-memory database: the view from stored closes (screen_days + closes_daily),
// volumes from marketstack_eod where stored, once per stored session. No network.
//   node --experimental-strip-types --test src/lib/bb-squeeze.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "./test-pglite.ts";
import { previousSession } from "./nyse-calendar.ts";

aliasImports();
const { collectBbSqueeze, readBbSqueeze } = await import("./bb-squeeze.server.ts");

type Db = Awaited<ReturnType<typeof migratedDb>>;
const D = "2026-12-11";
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

function walk(n: number, amp: (i: number) => number, seed: number, start = 40): number[] {
  let x = seed;
  const rnd = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
  const c: number[] = [start];
  for (let i = 1; i < n; i++) c.push(Number(Math.max(1, c[i - 1] * (1 + amp(i) * (rnd() - 0.5))).toFixed(6)));
  return c;
}

async function seed(sql: Db) {
  const days = sessions(D, N);
  const plan: Record<string, number[]> = {
    "BRK-B": walk(N, (i) => (i < 285 ? 0.05 : 0.004), 3),
    WIDE: walk(N, (i) => (i < 285 ? 0.004 : 0.06), 4),
    MID: walk(N, () => 0.02, 5),
  };
  const long: Array<{ symbol: string; day: string; close: number }> = [];
  const scan: Array<{ symbol: string; day: string; close: number }> = [];
  for (const [s, c] of Object.entries(plan)) days.forEach((day, i) => (i < N - 20 ? long : scan).push({ symbol: s, day, close: c[i] }));
  await sql`insert into closes_daily (symbol, day, close, adj_factor) select symbol, day::date, close, 1 from jsonb_to_recordset(${JSON.stringify(long)}::jsonb) as t(symbol text, day text, close float8)`;
  await sql`insert into screen_days (symbol, day, close, ret1, ret5, ret20, surge, plunge, high63, low63) select symbol, day::date, close, 0, 0, 0, false, false, false, false from jsonb_to_recordset(${JSON.stringify(scan)}::jsonb) as t(symbol text, day text, close float8)`;
  // Marketstack spells BRK-B as BRK.B; 22 stored volumes, the last 20 of them 500.
  const vols = days.slice(-22).map((day, i) => ({ symbol: "BRK.B", day, close: 1, volume: i < 2 ? 9e9 : 500 }));
  await sql`insert into marketstack_eod (symbol, day, close, volume) select symbol, day::date, close, volume from jsonb_to_recordset(${JSON.stringify(vols)}::jsonb) as t(symbol text, day text, close float8, volume float8)`;
}

const markets = [
  { s: "BRK-B", n: "Berkshire Hathaway", sec: "Finance" },
  { s: "WIDE", n: "Wide Co.", sec: "Technology" },
  { s: "MID", n: "Mid Co.", sec: "Technology" },
];

test("the list from stored closes: tightest first, volume from Marketstack's spelling, once a session", async () => {
  const sql = await migratedDb();
  assert.match(await collectBbSqueeze(sql, { markets }), /no scan stored yet/);
  await seed(sql);
  const note = await collectBbSqueeze(sql, { markets, now: new Date(`${D}T23:00:00Z`) });
  assert.match(note, /bb squeeze 2026-12-11: 3 of 3 stocks and funds read/);
  assert.match(note, /1 with stored volume/);
  const v = (await readBbSqueeze(sql))!;
  assert.equal(v.day, D);
  assert.equal(v.rows[0].s, "BRK-B");
  assert.equal(v.rows[v.rows.length - 1].s, "WIDE");
  assert.equal(v.rows[0].vol20, 500);
  assert.ok(v.rows[0].pct <= 0.05 && v.rows[0].days >= 1);
  assert.equal(v.rows[0].n, "Berkshire Hathaway");
  assert.match(await collectBbSqueeze(sql, { markets }), /done for 2026-12-11/);
  // tabs11: a view an older writer stored for the same session (no shape, no verdicts or breaks) is rebuilt once.
  const { shape: _shape, ...old } = v;
  await sql`update kv set value = ${JSON.stringify({ ...old, rows: old.rows.map(({ v: _v, brk: _b, toUpper: _u, toLower: _l, ...r }) => r) })}::jsonb where key = 'bb-squeeze'`;
  assert.match(await collectBbSqueeze(sql, { markets }), /bb squeeze 2026-12-11: 3 of 3/);
  const again = (await readBbSqueeze(sql))!;
  assert.equal(again.shape, 2);
  assert.ok(again.rows.every((r) => r.toUpper != null && r.brk !== undefined), "the rebuilt rows carry the break and the distances");
  assert.match(await collectBbSqueeze(sql, { markets }), /done for 2026-12-11/);
});

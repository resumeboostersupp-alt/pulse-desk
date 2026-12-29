// tests2 (register 2026-12-29-tests2-swing-forecast-rows-on-time): the live record of the swing forecast.
import assert from "node:assert/strict";
import { after as afterAll, test } from "node:test";
import { nextSession } from "../nyse-calendar.ts";

const open: Array<{ close: () => Promise<void> }> = [];
afterAll(async () => { for (const p of open) await p.close(); });
const closeAfter = <T extends { close: () => Promise<void> }>(p: T): T => { open.push(p); return p; };

async function db() {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());
    create table estimates (id bigserial primary key, kind text not null, subject text not null, slot text not null, made_at timestamptz not null default now(), due_at timestamptz not null, quoted double precision, detail jsonb not null, graded_at timestamptz, hit boolean, outcome jsonb, unique (kind, subject, slot));
    create table closes_daily (symbol text not null, day date not null, close double precision not null, volume double precision, adj_factor double precision not null default 1, source text not null default '', read_at timestamptz not null default now(), primary key (symbol, day));`);
  const tag = async (strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += "$" + (i + 1) + strings[i + 1]));
    return (await pg.query(text, values)).rows;
  };
  const sql = Object.assign(tag, { query: async (text: string, params: unknown[] = []) => (await pg.query(text, params)).rows }) as never;
  return { pg, sql };
}

function chartOf(days: string[], close: number[]) {
  const ts = days.map((d) => Date.parse(`${d}T14:30:00Z`) / 1000);
  return { chart: { result: [{ meta: { gmtoffset: -18000 }, timestamp: ts, indicators: { quote: [{ open: close.map((c, i) => (i ? close[i - 1] : c)), high: close.map((c) => c * 1.01), low: close.map((c) => c * 0.99), close }] } }] } };
}

test("tests2: a chart that is a session behind reads no later VIX, writes no row, and an older late row is not counted", async (t) => {
  const { pg, sql } = await db();
  const S = await import("../stage-b.server.ts");
  const { rowOnTime, scoreVolForward } = await import("../stage-b-record.ts");
  const days: string[] = ["2024-06-03"];
  while (days.length < 260) days.push(nextSession(days[days.length - 1]));
  const D = days[258], after = days[259];
  const own = days.slice(0, 259), px = own.map((_, i) => 50 * Math.exp(0.01 * Math.sin(i / 2)));
  const feed = (vixLast: number) => (async (url: string) => {
    const body = String(url).includes("%5EVIX") ? chartOf(days.slice(-20), days.slice(-20).map((d) => (d === after ? vixLast : 18))) : chartOf(own, px);
    return { ok: true, json: async () => body } as Response;
  }) as typeof fetch;
  // The next session has closed and the VIX jumped on it; the stock's own chart still ends on D.
  const late = Date.parse(`${after}T23:00:00Z`);
  const calm = (await S.headingFor("ABC", sql, late, feed(18)))!;
  // The site keeps a chart for an hour: move this machine's clock on, so the second read is a new one.
  const real = Date.now;
  t.after(() => { Date.now = real; });
  let hours = 2;
  Date.now = () => real() + hours * 3600_000;
  const jump = (await S.headingFor("ABC", sql, late, feed(80)))!;
  assert.equal(jump.day, D);
  assert.equal(jump.size!.h20.move, calm.size!.h20.move, "a VIX close from after the stock's last close must not move the forecast");
  assert.equal((await pg.query(`select 1 from estimates where kind = 'm5-vol'`)).rows.length, 0, "written after the next session opened: no row");
  // The same evening: written.
  hours = 4;
  await S.headingFor("ABC", sql, Date.parse(`${D}T23:00:00Z`), feed(18));
  assert.equal((await pg.query(`select 1 from estimates where kind = 'm5-vol' and slot = '${D}'`)).rows.length, 1);
  // The rows already stored: only the ones made in time count.
  const row = (madeAt: string) => ({ subject: "ABC", madeAt, d: { v: 1 as const, test: "x", day: "2026-12-21", close: 1, tryId: "V3", f: { v5: 0.01, v20: 0.04, e5: 0.02, e20: 0.05 }, madeAt }, o: { rv5: 0.01, rv20: 0.04, out5: "", out20: "" } });
  assert.equal(rowOnTime(row("2026-12-22T13:29:00Z").d), true);
  assert.equal(rowOnTime(row("2026-12-22T13:30:00Z").d), false);
  assert.equal(rowOnTime(row("2026-12-23T13:50:12Z").d), false);
  assert.equal(rowOnTime(row("").d), false);
  const nw = (xs: number[]) => ({ mean: xs[0], t: 0 });
  assert.equal(scoreVolForward([row("2026-12-21T22:00:00Z"), row("2026-12-23T13:50:12Z")], nw)[0].n, 1);
});

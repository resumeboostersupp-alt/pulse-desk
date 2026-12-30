// earn5: the judge of the two filings forward records over made-up rows and prices: shut before its day, a pass, a fail,
// too few, kept once, the two records apart, and what it does with missing opens, gone stocks, splits, changed symbols,
// repeats and a run that was missed. In-memory Postgres, injected clocks, no network.
import { aliasImports } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Sql } from "../db.ts";
import type { KeptOnce } from "../algo11/once.server.ts";
import { freshStore, spied, stream } from "../algo11/made-up.ts";
import { nextSession, previousSession } from "../nyse-calendar.ts";
import * as J from "./forward-judge.ts";

aliasImports();
const { algo11Looks } = await import("../algo11/looks.server.ts");
const { readOnce } = await import("../algo11/once.server.ts");
const { filingsForwardJudges, RECORDS } = await import("./forward-judge.server.ts");
const { FIRST, RIGHT, lastSessionOfMonth } = await import("./forward.server.ts");
globalThis.fetch = (async (input: unknown) => { throw new Error(`no network in this test (asked ${String(input)})`); }) as typeof fetch;

const D1 = Date.parse("2027-12-31T15:05:00Z"), D2 = Date.parse("2028-01-18T15:05:00Z");
const PRICES = /closes_daily|marketstack|stopped_listings|universe_bars/;
const walk = (from: string, to: string) => { const out: string[] = []; for (let d = from; d <= to; d = nextSession(d)) out.push(d); return out; };
const back = (d: string, n: number) => { for (let i = 0; i < n; i++) d = previousSession(d); return d; };
const FROM = back("2026-12-14", 260), DAYS = walk(FROM, "2028-01-18"), LIVE = DAYS.filter((d) => d >= "2026-12-14" && d <= "2027-12-30");
const N = 150, cik = (i: number) => String(1000 + i), sym = (i: number) => `F${String(i).padStart(3, "0")}`;

type Put = { day: string; i: number; readings: J.Readings };
/** `drift(i, k)`: company i's extra move on session k of DAYS. */
type World = { drift?: (i: number, k: number) => number; opens?: (i: number, day: string) => boolean; closes?: (i: number, day: string) => boolean; adj?: (i: number, day: string) => { close: number; factor: number } | null };
async function prices(sql: Sql, w: World = {}) {
  await sql.query(`insert into filing_companies (cik, symbol) select * from unnest($1::text[], $2::text[])`, [Array.from({ length: N }, (_, i) => cik(i)), Array.from({ length: N }, (_, i) => sym(i))]);
  await sql.query(`insert into filing_queue (accession, cik, form, kind, filed, accepted_at, pass, status) select 's' || c, c, '10-K', 'periodic', '2025-10-01', '2025-10-01T18:00:00Z', 1, 'done' from unnest($1::text[]) c`, [Array.from({ length: N }, (_, i) => cik(i))]);
  await sql.query(`insert into filing_features (accession, version, cik, f) select 's' || c, 'fl1', c, jsonb_build_object('shares_out', n, 'shares_at', '2025-09-30') from unnest($1::text[], $2::float8[]) x(c, n)`, [Array.from({ length: N }, (_, i) => cik(i)), Array.from({ length: N }, (_, i) => 1e7 * (1 + ((i * 37) % N)))]);
  const r = stream(11), cl: [string[], string[], number[], number[]] = [[], [], [], []], op: [string[], string[], number[], number[]] = [[], [], [], []];
  for (let i = 0; i < N; i++) {
    let p = 40 + (i % 20);
    DAYS.forEach((day, k) => {
      const o = p; p *= 1 + (r() - 0.5) * 0.01 + (w.drift?.(i, k) ?? 0);
      if (w.closes && !w.closes(i, day)) return;
      const a = w.adj?.(i, day) ?? { close: 1, factor: 1 };
      cl[0].push(sym(i)); cl[1].push(day); cl[2].push(p * a.close); cl[3].push(a.factor);
      if (day >= "2026-12-14" && (!w.opens || w.opens(i, day))) { op[0].push(sym(i)); op[1].push(day); op[2].push(o); op[3].push(p); }
    });
  }
  await sql.query(`insert into closes_daily (symbol, day, close, adj_factor) select * from unnest($1::text[], $2::date[], $3::float8[], $4::float8[])`, cl);
  await sql.query(`insert into marketstack_eod (symbol, day, open, high, low, close, volume) select s, d, o, greatest(o, c) * 1.001, least(o, c) * 0.999, c, 1000000 from unnest($1::text[], $2::date[], $3::float8[], $4::float8[]) x(s, d, o, c)`, op);
}
async function rows(sql: Sql, kind: string, list: readonly Put[]) {
  await sql.query(`insert into estimates (kind, subject, slot, due_at, detail) select $1, x.subject, x.slot, now(), x.detail from jsonb_to_recordset($2::jsonb) as x(subject text, slot text, detail jsonb)`,
    [kind, JSON.stringify(list.map((x) => ({ subject: sym(x.i), slot: x.day, detail: { version: "fl1", cik: cik(x.i), entry: nextSession(x.day), readings: x.readings } })))]);
}
const read = async (sql: Sql, now: number, id: string, part: J.Part, dry = false) => { const e = (await algo11Looks(sql, now, { only: id, dry })).entries.find((x) => (x as { part?: string }).part === part)!; return { ...e, look: e.look as KeptOnce | null }; };
type Read = { verdict: string; n: number; meanNet: number; t: number; repeats: number; holm?: boolean; left: Record<string, number>; goneHeldAtLastClose: { n: number; meanNet: number } };
const readingsOf = (k: KeptOnce | null) => (k!.also as { readings: Record<string, Read> }).readings;
const alsoOf = (k: KeptOnce | null) => k!.also as Record<string, unknown> & { twoRecords: unknown; missedByARun: { sessions: string[]; monthEnds: string[] }; opensStored: { celled: number; opened: number }; listings: { renamed: number } };

/** One material weakness a company, on the sessions spread over the year; the company falls 0.5% a session after it. */
const weak = Array.from({ length: 120 }, (_, i): Put => ({ day: LIVE[(i * 199) % 195], i, readings: { events: ["MW_NEW"] } }));
const falls = (by: number) => { const at = new Map(weak.map((x) => [x.i, DAYS.indexOf(x.day)])); return (i: number, k: number) => { const s = at.get(i); return s != null && k >= s && k < s + 70 ? by : 0; }; };
const ends = LIVE.filter((d) => lastSessionOfMonth(d));
const monthly = ends.flatMap((day) => Array.from({ length: N }, (_, i): Put => ({ day, i, readings: { sim_q: 1 + (i % 5), accruals_q: 1 + ((i + 2) % 5) } })));

test("the days, floors and horizons are the entries' own", () => {
  assert.deepEqual(RECORDS.map((r) => [r.rec.kind, r.date]), [["filings-fwd", "2027-12-31"], ["filings-fwd-right", "2028-01-18"]]);
  assert.deepEqual([J.FLOOR, J.JUDGED], [{ similarity: 36, flags: 100, guidance: 100, figures: 60 }, { similarity: 20, flags: 60, guidance: 20, figures: 20 }]);
});

test("shut before its day: rows are counted, no price and no outcome is asked for, nothing is kept", async () => {
  const sql = await freshStore(); await prices(sql); await rows(sql, FIRST.kind, [...weak, ...monthly.filter((x) => !weak.some((w) => w.i === x.i && w.day === x.day))]);
  for (const now of [Date.parse("2027-06-01T12:00:00Z"), Date.parse("2027-12-30T23:59:00Z")]) for (const part of J.PARTS) {
    const { spy, asked } = spied(sql), a = await read(spy, now, FIRST.registerId, part);
    assert.deepEqual([a.gate.open, a.gate.checkpoint, a.look], [false, null, null]);
    assert.deepEqual(asked.filter((q) => PRICES.test(q) || /\bhit\b|outcome/.test(q)), [], part);
  }
  const f = await read(sql, Date.parse("2027-06-01T12:00:00Z"), FIRST.registerId, "flags");
  assert.equal(f.counts.units, 120); assert.ok(f.counts.graded > 0 && f.counts.graded < 120); assert.match(f.counts.note!, /MW_NEW 120, .*the floor is 100 each/);
  const [k] = await sql<{ n: number }>`select count(*)::int as n from kv where key like 'algo7-look:%filings%'`; assert.equal(Number(k.n), 0);
  assert.equal((await read(sql, D1, RIGHT.registerId, "flags")).gate.open, false, "the second record is still shut on the first one's day");
});

test("a pass, too few beside it, and a second call returns the kept answer; the second record is apart", async () => {
  const sql = await freshStore(); await prices(sql, { drift: falls(-0.005) }); await rows(sql, FIRST.kind, [...weak, { day: LIVE[3], i: 140, readings: { events: ["LATE"] } }]);
  // The second record holds the same papers on companies whose prices did not fall.
  await rows(sql, RIGHT.kind, Array.from({ length: 105 }, (_, k) => ({ day: LIVE[14 + ((k * 7) % 180)], i: 120 + (k % 30), readings: { events: ["MW_NEW"] } })).filter((x, k, a) => a.findIndex((y) => y.i === x.i && y.day === x.day) === k));
  const dry = await read(sql, D1, FIRST.registerId, "flags", true); assert.deepEqual([dry.gate.open, dry.look], [true, null]);
  const a = await read(sql, D1, FIRST.registerId, "flags"), r = readingsOf(a.look);
  assert.equal(r.MW_NEW.verdict, "PASSED"); assert.ok(r.MW_NEW.n >= 100 && r.MW_NEW.meanNet < -0.1 && r.MW_NEW.t <= -3 && r.MW_NEW.holm);
  assert.deepEqual([r.LATE.verdict, r.GC_NEW.verdict, r.LATE.n], ["TOO FEW TO TELL", "TOO FEW TO TELL", 1]);
  assert.deepEqual(a.look!.cell.own, { GC_NEW: "TOO FEW TO TELL", MW_NEW: "PASSED", RESTATE: "TOO FEW TO TELL", LATE: "TOO FEW TO TELL", AUD_RESIGN: "TOO FEW TO TELL" });
  assert.doesNotMatch(JSON.stringify(a.look), /NaN|Infinity/);
  // Other prices afterwards change nothing: the first answer stands and no price is asked for again.
  await sql`update closes_daily set close = close * 2 where day > '2027-06-01'`;
  const again = spied(sql); assert.deepEqual((await read(again.spy, D2, FIRST.registerId, "flags")).look, a.look); assert.deepEqual(again.asked.filter((q) => PRICES.test(q) && /flags/.test(q)), []);
  const two = readingsOf((await read(sql, D2, RIGHT.registerId, "flags")).look);
  assert.equal(two.MW_NEW.verdict, "TOO FEW TO TELL"); assert.ok(two.MW_NEW.n < 40, "the first record's 120 events are not in it");
  assert.equal(two.LATE.n, 0);
});

test("a fail: enough events and no fall", async () => {
  const sql = await freshStore(); await prices(sql); await rows(sql, FIRST.kind, weak);
  const r = readingsOf((await read(sql, D1, FIRST.registerId, "flags")).look).MW_NEW;
  assert.equal(r.verdict, "DID NOT PASS"); assert.ok(r.n >= 100);
});

test("the month-end readings: 12 months are too few, also when the spread is large", async () => {
  const sql = await freshStore(); await prices(sql, { drift: (i) => (i % 5 === 4 ? 0.002 : i % 5 === 0 ? -0.002 : 0) }); await rows(sql, FIRST.kind, monthly);
  const a = await read(sql, D1, FIRST.registerId, "similarity"), r = readingsOf(a.look)["A1 similarity"] as Read & { soFar: { months: number; meanNet: number }; h120: { months: number } };
  assert.deepEqual([r.verdict, r.soFar.months, a.look!.cell.enough], ["TOO FEW TO TELL", 12, false]); assert.ok(r.soFar.meanNet > 0.01 && r.h120.months < 12, JSON.stringify([r.soFar, r.h120]));
  const c = await read(sql, D1, FIRST.registerId, "figures");
  assert.deepEqual(new Set(Object.values(c.look!.cell.own!)), new Set(["TOO FEW TO TELL"])); assert.equal(Object.keys(c.look!.cell.own!).length, 6);
});

test("opening prices held for too few stocks: it waits, says so, keeps nothing, and answers once they are there", async () => {
  const sql = await freshStore(); await prices(sql, { drift: falls(-0.005), opens: (i) => i % 5 === 0 }); await rows(sql, FIRST.kind, weak);
  const a = await read(sql, D1, FIRST.registerId, "flags");
  assert.deepEqual([a.gate.open, a.look], [false, null]); assert.match(a.gate.why, /opening prices are stored for (19|20)(\.\d)?% of the stocks/);
  await sql`insert into marketstack_eod (symbol, day, open, high, low, close, volume) select symbol, day, close, close * 1.001, close * 0.999, close, 1000 from closes_daily where day >= '2026-12-14' on conflict do nothing`;
  assert.equal(readingsOf((await read(sql, D2, FIRST.registerId, "flags")).look).MW_NEW.verdict, "PASSED", "later, on the same rows");
});

test("closes that are not in yet: it waits", async () => {
  const sql = await freshStore(); await prices(sql, { closes: (i, day) => day < "2027-12-29" }); await rows(sql, FIRST.kind, weak);
  assert.match((await read(sql, D1, FIRST.registerId, "flags")).gate.why, /closes of 2027-12-30 are stored for 0 of the 150/);
});

test("gone, not over, repeated, renamed, split, and a session a run missed", async () => {
  const sql = await freshStore(), at = "2027-03-02";
  await prices(sql, {
    // 1 stops trading ten sessions after its event; 2 changes its symbol; 3 splits 4 for 1, stored as traded with a factor; 8 leaves and another company gets its ticker.
    closes: (i, day) => !(i === 1 && day > "2027-03-15") && !(i === 2 && day >= "2027-04-01"), opens: (i, day) => !(i === 2 && day >= "2027-04-01"),
    adj: (i, day) => (i === 3 && day < "2027-04-15" ? { close: 4, factor: 0.25 } : null),
  });
  await sql.query(`insert into closes_daily (symbol, day, close) select 'NEWT', d, (select close from closes_daily where symbol = 'F002' order by day desc limit 1) from unnest($1::date[]) d`, [DAYS.filter((d) => d >= "2027-04-01")]);
  await sql`insert into listing_events (day, symbol, event, detail) values ('2027-04-01', 'F002', 'ticker-change', '{"to":"NEWT"}'::jsonb), ('2027-04-01', 'NEWT', 'ticker-change', '{"from":"F002"}'::jsonb),
    ('2027-03-20', 'F008', 'delisted', '{"name":"Old Co"}'::jsonb), ('2027-04-05', 'F008', 'listed', '{"name":"New Co"}'::jsonb)`;
  await rows(sql, FIRST.kind, [...[1, 2, 3, 4, 8].map((i) => ({ day: at, i, readings: { events: ["MW_NEW"] } })), { day: "2027-09-01", i: 4, readings: { events: ["MW_NEW"] } }, { day: "2027-12-01", i: 5, readings: { events: ["MW_NEW"] } }, { day: at, i: 6, readings: { events: ["MW_NEW"] } }]);
  // 6 had the same event in the autumn before the record; and a paper whose session no run wrote.
  await sql`insert into filing_queue (accession, cik, form, kind, filed, accepted_at, pass) values ('old', ${cik(6)}, '10-Q', 'periodic', '2026-11-02', '2026-11-02T15:00:00Z', 1), ('lost', ${cik(7)}, '10-Q', 'periodic', '2027-05-03', '2027-05-03T15:00:00Z', 1)`;
  await sql`insert into filing_events (accession, arm, cik) values ('old', 'MW_NEW', ${cik(6)}), ('lost', 'MW_NEW', ${cik(7)})`;
  const k = (await read(sql, D1, FIRST.registerId, "flags")).look, r = readingsOf(k).MW_NEW, also = alsoOf(k);
  assert.deepEqual([r.n, r.repeats, r.left], [3, 2, { notOver: 1, noCell: 0, noOpen: 0, noCloseAtHorizon: 2 }]);
  assert.equal(r.goneHeldAtLastClose.n, 5, "the stock that stopped is in the figure beside it, at its last close");
  assert.equal(also.listings.renamed, 1); assert.deepEqual(also.missedByARun.sessions, ["2027-05-04"]); assert.equal(also.missedByARun.monthEnds.length, 12);
  assert.ok(Math.abs((r as unknown as { h20: { mean: number } }).h20.mean) < 0.05, "the split is no fall");
});

test("guidance: waits for the check by hand before any price is read, is VOID when it fails, and is judged when it passes", async () => {
  const sql = await freshStore(), says = Array.from({ length: 260 }, (_, k): Put => ({ day: LIVE[(k * 53) % 235], i: k % 150, readings: { guidance: k % 2 ? "RAISED" : "CUT" } })), seen = new Set<string>();
  const list = says.filter((x) => { const k = `${x.day}|${x.i}`; return !seen.has(k) && seen.add(k); }), on = new Map(list.map((x) => [`${x.i}|${DAYS.indexOf(x.day)}`, x.readings.guidance]));
  await prices(sql, { drift: (i, k) => { for (let b = 0; b < 20; b++) { const g = on.get(`${i}|${k - b}`); if (g) return g === "RAISED" ? 0.004 : -0.004; } return 0; } }); await rows(sql, FIRST.kind, list);
  const shut = spied(sql), w = await read(shut.spy, D1, FIRST.registerId, "guidance");
  assert.match(w.gate.why, /300 releases .* are not labelled/); assert.equal(w.look, null);
  const only = async (store: Sql, check: J.GuidanceCheck) => (await readOnce(store, filingsForwardJudges(store, D1, check).filter((e) => e.id === FIRST.registerId && e.part === "guidance"), D1))[0].look;
  const early = spied(sql); await readOnce(early.spy, filingsForwardJudges(early.spy, D1, null).filter((e) => e.part === "guidance"), D1); assert.deepEqual(early.asked.filter((q) => PRICES.test(q)), []);
  const k = await only(sql, { pass: true, said: "made" }), r = readingsOf(k)["B2 guidance"];
  assert.equal(r.verdict, "PASSED"); assert.ok(r.n >= 100 && r.meanNet > 0.05 && r.t >= 3);
  await sql`delete from kv where key like 'algo7-look:%'`;
  const failed = spied(sql), v = await only(failed.spy, { pass: false, said: "precision 0.7" });
  assert.deepEqual(v!.cell.own, { "B2 guidance": "VOID" }); assert.deepEqual(failed.asked.filter((q) => PRICES.test(q)), []);
});

test("the two records are said together and never pooled", async () => {
  assert.match(J.besideFirst({ A: "PASSED" }, { A: "PASSED" }).A, /one finding, not two/);
  assert.match(J.besideFirst({ A: "PASSED" }, { A: "DID NOT PASS" }).A, /second record alone; the other says DID NOT PASS/);
  assert.match(J.besideFirst({ A: "TOO FEW TO TELL" }, { A: "PASSED" }).A, /first record alone; the other says TOO FEW/);
  const sql = await freshStore(); await prices(sql, { drift: falls(-0.005) }); await rows(sql, FIRST.kind, weak); await rows(sql, RIGHT.kind, weak.filter((x) => x.day >= RIGHT.from));
  // Asked for alone, the second waits until the first is kept.
  const alone = await read(sql, D2, RIGHT.registerId, "flags"); assert.equal(alone.look, null); assert.match(alone.gate.why, /first record's answer/);
  await read(sql, D2, FIRST.registerId, "flags");
  const two = (await read(sql, D2, RIGHT.registerId, "flags")).look;
  assert.equal((alsoOf(two).twoRecords as Record<string, string>).MW_NEW, "passed in both records: one finding, not two, since they hold mostly the same papers");
  assert.equal((alsoOf(two) as { closesReadThrough?: string }).closesReadThrough, "2028-01-14");
});

test("guidance arithmetic: the clustered t of a difference is the textbook one", () => {
  const e = (day: string, ex: number) => ({ day, ex, cost: 0, ex20: null, ex60: null, ex120: null, band: null, first: null });
  const day = (k: number) => `2027-${String(1 + (k % 12)).padStart(2, "0")}-05`, r = stream(3);
  const up = Array.from({ length: 120 }, (_, k) => e(day(k), 0.03 + r() * 0.1)), down = Array.from({ length: 110 }, (_, k) => e(day(k * 5), r() * 0.1)), v = J.guidanceVerdict(up, down);
  const m = (xs: typeof up) => xs.reduce((a, x) => a + x.ex, 0) / xs.length, mu = m(up), md = m(down);
  let s = 0;
  for (let k = 0; k < 12; k++) { const of = (xs: typeof up, c: number) => xs.filter((x) => x.day === day(k)).reduce((a, x) => a + (x.ex - c) / xs.length, 0); s += (of(up, mu) - of(down, md)) ** 2; }
  assert.ok(Math.abs(v.t! - (mu - md - 0.01) / Math.sqrt(s)) < 1e-9); assert.equal(J.guidanceVerdict(up.slice(0, 99), down).verdict, "too few to tell");
});

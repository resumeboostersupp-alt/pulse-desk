// "under10 setup" collector step against an in-memory database: the view from the store, the once-a-session record,
// and grading at 20 and 60 sessions from stored closes. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "./test-pglite.ts";
import { previousSession } from "./nyse-calendar.ts";
import { WIDE_VIEW_KEY, type WideRow, type WideView } from "./under10-wide.ts";
import { SETUP_KIND, SETUP_VIEW_KEY, inputsOf, setupOf, type SetupGrade, type SetupRec } from "./under10-setup.ts";

aliasImports();
const { collectUnder10Setup, readUnder10Setup, sessionsAfter } = await import("./under10-setup.server.ts");

type Db = Awaited<ReturnType<typeof migratedDb>>;
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const kv = (sql: Db, key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value`;
const D = "2026-12-14";
const N = 12;
const ids = Array.from({ length: N }, (_, i) => `U${String(i).padStart(2, "0")}`);

const wideRow = (s: string, i: number): WideRow => ({
  s, n: `${s} Inc.`, sec: "", p: 1.5 + i / 2, chg: 0, dv: 1e6, since: null, isNew: false, above: i === N - 1 ? "2026-12-10" : null,
  st: i < 9 ? "ok" : "unread", why: null, hasRev: true, yoy: i % 2 ? 0.3 : -0.2, end: "2026-09-30", verdict: null, tone: null, firm: false, badge: null, pGrow: null,
  lo: null, hi: null, rangeBadge: null, runway: i % 3 ? 8 : 1, noBurn: false, shares: i % 4 ? 0.01 : 0.9, complete: false,
});

/** 260 sessions of closes ending on D: rising for even rows, falling for odd ones; a 1-for-2 adjustment on U00. */
async function seedCloses(sql: Db, through: string, after = 0) {
  const back: string[] = [];
  let d = through;
  for (let k = 0; k < 260; k++) {
    back.unshift(d);
    d = previousSession(d);
  }
  const fwd = sessionsAfter(through, after);
  const all = [...back, ...fwd];
  const vals: Array<{ symbol: string; day: string; close: number }> = [];
  for (const [i, s] of ids.entries()) {
    all.forEach((day, k) => {
      const base = 1.5 + i / 2;
      const kk = k - (back.length - 1);
      const c = i % 2 ? base * (1 + (back.length - 1 - k) / 1000) : base * (1 + kk / 1000);
      // U03 falls 40% over the window after formation.
      const close = s === "U03" && kk > 0 ? base * 0.6 : c;
      vals.push({ symbol: s, day, close: Number(close.toFixed(6)) });
    });
  }
  await sql`insert into closes_daily (symbol, day, close, adj_factor) select symbol, day::date, close, 1 from jsonb_to_recordset(${JSON.stringify(vals)}::jsonb) as t(symbol text, day text, close float8) on conflict do nothing`;
}

async function seed(sql: Db) {
  const rows = ids.map(wideRow);
  const view: WideView = { day: D, started: "2026-12-01", at: `${D}T22:00:00Z`, rows, counts: { members: N, under: N - 1, above: 1, newThisWeek: 0, withQuarters: 9, complete: 0, unread: 3, noQuarters: 0 } };
  await kv(sql, WIDE_VIEW_KEY, view);
  await kv(sql, "squeeze-watch", { rows: [{ s: "U01", score: 3.1 }, { s: "U02", score: 1 }, { s: "U03", score: null }] });
  await kv(sql, "catalysts-next", { recs: { U04: { e: ["2026-12-30", "a", 1] } } });
  await kv(sql, "cheap-context", { symbols: { U05: { insider: { at: 1, data: { buys: 2, buyDollars: 1, buyShares: 1, sells: 0, sellDollars: 0, read: 2, listed: 2 } } } }, finra: null, ranAt: null, note: null });
  await seedCloses(sql, D);
}

test("the view: parts from the store, what was read, the record once a session", async () => {
  const sql = await migratedDb();
  await seed(sql);
  const note = await collectUnder10Setup(sql, { now: new Date(`${D}T23:00:00Z`) });
  assert.match(note, /12 rows for 2026-12-14 \(closes 12, squeeze 2, report 12, insider 1, filings 0\)/);
  assert.match(note, /record for 2026-12-14 written \(11 names\)/);
  const v = (await readUnder10Setup(sql))!;
  assert.equal(Object.keys(v.rows).length, N);
  const u01 = setupOf(wideRow("U01", 1), inputsOf(v.rows.U01), D);
  assert.deepEqual(u01.parts.map((p) => p.state), ["for", "for", "against", "for", "neutral", "unread"]);
  const u04 = setupOf(wideRow("U04", 4), inputsOf(v.rows.U04), D);
  assert.equal(u04.parts[4].state, "for", "stored report date 2026-12-30");
  assert.equal(u04.parts[2].state, "for", "rising closes");
  const u05 = setupOf(wideRow("U05", 5), inputsOf(v.rows.U05), D);
  assert.equal(u05.parts[5].state, "for");
  // A second run the same session writes nothing new.
  const again = await collectUnder10Setup(sql, { now: new Date(`${D}T23:10:00Z`) });
  assert.doesNotMatch(again, /record for/);
  const recs = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${SETUP_KIND}`;
  assert.equal(recs[0].n, 1);
  assert.equal(v.tally?.written, 1);
});

test("before the first session nothing is written; grading waits for stored closes, then 20, then 60", async () => {
  const sql = await migratedDb();
  await seed(sql);
  const early = { ...(asJson<WideView>((await sql<{ value: unknown }>`select value from kv where key = ${WIDE_VIEW_KEY}`)[0].value)), day: "2026-12-11", at: "2026-12-11T22:00:00Z" };
  await kv(sql, WIDE_VIEW_KEY, early);
  assert.doesNotMatch(await collectUnder10Setup(sql, { now: new Date("2026-12-11T23:00:00Z") }), /record for/);
  await seed(sql);
  await collectUnder10Setup(sql, { now: new Date(`${D}T23:00:00Z`) });
  // 25 more sessions of closes: the 20-session grade only.
  await seedCloses(sql, D, 25);
  assert.match(await collectUnder10Setup(sql, { now: new Date("2027-01-25T23:00:00Z") }), /1 grade written/);
  let [row] = await sql<{ graded_at: string | null; outcome: unknown; detail: unknown }>`select graded_at, outcome, detail from estimates where kind = ${SETUP_KIND}`;
  assert.equal(row.graded_at, null);
  const g = asJson<SetupGrade>(row.outcome);
  assert.ok(g.h20 && !g.h60);
  const rec = asJson<SetupRec>(row.detail);
  assert.equal(g.h20!.top.n + g.h20!.rest.n, rec.rows.filter((r) => [...r[2]].filter((c) => c !== "u").length >= 3).length);
  assert.equal(g.h20!.unlabelled, 0);
  // Then 60: fully graded.
  // dataaudit10 F5: a horizon is due once the store is SETTLE_SESSIONS (2) sessions past it, so 62 sessions, not 61.
  await seedCloses(sql, D, 62);
  assert.match(await collectUnder10Setup(sql, { now: new Date("2027-03-20T23:00:00Z") }), /1 grade written/);
  [row] = await sql<{ graded_at: string | null; outcome: unknown; detail: unknown }>`select graded_at, outcome, detail from estimates where kind = ${SETUP_KIND}`;
  assert.ok(row.graded_at);
  assert.ok(asJson<SetupGrade>(row.outcome).h60);
  const v = (await readUnder10Setup(sql))!;
  assert.equal(v.tally?.a20.sessions, 1);
  assert.equal(v.tally?.a60.sessions, 1);
});

// learn2 stage 2: the likely-laggard jobs against an in-memory database with every migration applied (register
// 2026-12-20-learn2-laggard-forward): nothing before January 2027; the list of the month's first stored session,
// written once, from closes known on that day; graded once 120 sessions on against SPY; the record kept. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { nextSession, previousSession } from "../nyse-calendar.ts";
import { sessionAfter } from "../signals/forward.ts";

aliasImports();
const L = await import("./laggard.server.ts");
const G = await import("./laggard.ts");

function sessionsTo(day: string, n: number): string[] {
  const out: string[] = [];
  let d = day;
  for (let i = 0; i < n; i++) { out.unshift(d); d = previousSession(d); }
  return out;
}

// A model whose chance rises with the first input (12-month momentum rank): the laggards are the weakest names.
const MODEL: import("./laggard.ts").Frozen = {
  version: "test",
  champion: { family: "rank", members: [{ model: { kind: "rank", w: [1] }, iso: { x: [-0.25, 0, 0.25, 0.5], p: [0.3, 0.45, 0.55, 0.7], n: 4 } }] },
  exMap: { x: [0.3, 0.45, 0.55, 0.7], p: [-0.06, -0.01, 0.01, 0.06], n: 4 },
};

async function insertCloses(sql: Awaited<ReturnType<typeof migratedDb>>, rows: Array<[string, string, number, number | null]>) {
  for (let i = 0; i < rows.length; i += 20_000) {
    const part = rows.slice(i, i + 20_000);
    await sql`insert into closes_daily (symbol, day, close, volume, adj_factor, source) select t.s, t.d::date, t.c, t.v, 1, 'test' from unnest(${part.map((r) => r[0])}::text[], ${part.map((r) => r[1])}::text[], ${part.map((r) => r[2])}::float8[], ${part.map((r) => r[3])}::float8[]) as t(s, d, c, v)`;
  }
}

// sig1 (register 2026-12-23-sig1-laggard-dollar-volume): closes_daily never stores a volume live (its writers insert
// null), so these tests store closes there with a null volume, as the live store does, and the session volumes in
// Marketstack's daily rows, which is where the live list now reads them.
async function insertMs(sql: Awaited<ReturnType<typeof migratedDb>>, rows: Array<[string, string, number, number]>) {
  for (let i = 0; i < rows.length; i += 20_000) {
    const part = rows.slice(i, i + 20_000);
    await sql`insert into marketstack_eod (symbol, day, close, volume) select t.s, t.d::date, t.c, t.v from unnest(${part.map((r) => r[0])}::text[], ${part.map((r) => r[1])}::text[], ${part.map((r) => r[2])}::float8[], ${part.map((r) => r[3])}::float8[]) as t(s, d, c, v) on conflict do nothing`;
  }
}
const liveShape = (rows: Array<[string, string, number, number]>) => rows.map((r): [string, string, number, number | null] => [r[0], r[1], r[2], null]);

// lag1 (register 2026-12-31-lag1-laggard-lists-companies-only): the daily list of US securities as the store keeps it:
// 3,000 other stocks, and the named ones with their mark, their name and the SEC's industry code.
type Listing = [symbol: string, mark: string, name: string, code: string | null];
async function insertMaster(sql: Awaited<ReturnType<typeof migratedDb>>, builtOn: string, named: Listing[], others = 3000) {
  await sql`insert into securities (security_id, kind, name, cik, first_seen, last_seen) select 'US-Z' || i, 's', 'Other ' || i, null, '2026-12-13', ${builtOn}::date from generate_series(1, ${others}::int) i`;
  await sql`insert into security_ids (security_id, scheme, value, valid_from) select 'US-Z' || i, 'yahoo', 'Z' || i, '2020-01-01' from generate_series(1, ${others}::int) i`;
  const c = (k: number) => named.map((r) => r[k]);
  await sql`insert into securities (security_id, kind, name, cik, first_seen, last_seen) select 'US-' || t.s, t.k, t.n, t.i::text, '2026-12-13', ${builtOn}::date from unnest(${c(0)}::text[], ${c(1)}::text[], ${c(2)}::text[]) with ordinality as t(s, k, n, i)`;
  await sql`insert into security_ids (security_id, scheme, value, valid_from) select 'US-' || s, 'yahoo', s, '2020-01-01' from unnest(${c(0)}::text[]) as t(s)`;
  const sic = Object.fromEntries(named.map((r, i) => [String(i + 1), [r[3], null]]).filter((r) => (r[1] as unknown[])[0] !== ""));
  await sql`insert into kv (key, value, at) values ('sec-filings-backfill', ${JSON.stringify({ read: {}, sic })}::jsonb, now()), ('security-master', ${JSON.stringify({ day: builtOn })}::jsonb, now())`;
}
const T = (n: number): Listing[] => Array.from({ length: n }, (_, j) => [`T${String(j).padStart(3, "0")}`, j % 9 ? "s" : "a", `Company ${j} Inc.`, "3674"]);

test("the list: none before January 2027, then the month's first session's list, written once", async () => {
  const sql = await migratedDb();
  const first = "2027-01-04";
  const days = [...sessionsTo(first, 280), nextSession(first), nextSession(nextSession(first))];
  const rows: Array<[string, string, number, number]> = [];
  days.forEach((d, i) => rows.push(["SPY", d, 400 * 1.0003 ** i, 5e7]));
  const N = 330;
  await insertMaster(sql, first, T(N));
  for (let j = 0; j < N; j++) {
    const drift = (j - N / 2) / N / 100; // j = 0 falls hardest
    days.forEach((d, i) => rows.push([`T${String(j).padStart(3, "0")}`, d, 30 * Math.exp(drift * i) * (1 + ((i * 7 + j) % 5) * 0.002), 2e5]));
  }
  // Before the start: the latest stored session is in 2026.
  await insertCloses(sql, liveShape(rows.filter((r) => r[1] < "2027-01-01")));
  await insertMs(sql, rows.filter((r) => r[1] > "2026-11-20"));
  assert.match((await L.runLaggards(sql, { model: MODEL })).note, /no list before 2027-01-01/);
  await insertCloses(sql, liveShape(rows.filter((r) => r[1] === first)));
  assert.match((await L.runLaggards(sql, { model: MODEL })).note, /written once the next session is stored/);
  await insertCloses(sql, liveShape(rows.filter((r) => r[1] > first)));
  const run = await L.runLaggards(sql, { model: MODEL });
  assert.equal(run.ok, true, run.note);
  assert.match(run.note, /likely-laggard list 2027-01-04: 33 of 330 eligible/);
  const [est] = await sql<{ slot: string; detail: { rows: Array<[string, number, number, number]>; placebo: unknown[]; registerId: string } }>`select slot, detail from estimates where kind = ${G.LIST_KIND}`;
  assert.equal(est.slot, first);
  assert.equal(est.detail.registerId, G.LAGGARD_ID);
  assert.equal(est.detail.rows.length, 33);
  assert.equal(est.detail.placebo.length, 33);
  // The weakest third of names by trend fill the list; the strongest never appear.
  for (const [s] of est.detail.rows) assert.ok(Number(s.slice(1)) < 110, s);
  // The list's closes are the list day's, not later ones.
  const t000 = rows.find((r) => r[0] === "T000" && r[1] === first)!;
  const got = est.detail.rows.find((r) => r[0] === "T000");
  if (got) assert.ok(Math.abs(got[1] - t000[2]) < 1e-9);
  assert.match((await L.runLaggards(sql, { model: MODEL })).note, /already written/);
  const read = await L.readLaggards(sql);
  assert.equal(read.view?.day, first);
  assert.equal(read.view?.symbols.length, 33);
});

test("grading: once, 120 sessions on, against SPY after each name's own cost; the record is kept", async () => {
  const sql = await migratedDb();
  const day = "2027-02-01";
  const h = sessionAfter(day, 120);
  const detail = { registerId: G.LAGGARD_ID, version: "test", day, eligible: 300, cols: ["symbol", "close", "cost", "score"], rows: [["A", 10, 0.01, 0.1], ["B", 20, 0.005, 0.1]], placebo: [["C", 5, 0.01, 0]] };
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${G.LIST_KIND}, 'stocks', ${day}, now(), 2, ${JSON.stringify(detail)}::jsonb)`;
  const before = previousSession(h);
  await insertCloses(sql, [["SPY", day, 100, 1], ["A", day, 10, 1], ["B", day, 20, 1], ["C", day, 5, 1], ["SPY", before, 108, 1], ["A", before, 9, 1]]);
  const wait = await L.runLaggardGrade(sql, { now: new Date("2027-08-01T00:00:00Z") });
  assert.equal(wait.graded, 0);
  assert.equal(wait.waiting, 1);
  await insertCloses(sql, [["SPY", h, 110, 1], ["B", h, 21, 1], ["C", h, 5.5, 1]]);
  const g = await L.runLaggardGrade(sql, { now: new Date("2027-08-02T00:00:00Z") });
  assert.equal(g.graded, 1);
  assert.equal(g.judged, null);
  const [row] = await sql<{ outcome: import("./laggard.ts").ListOutcome }>`select outcome from estimates where kind = ${G.LIST_KIND}`;
  // A stopped at 9 (its last close inside the window), B ended at 21: mean -2.5%, SPY +10%, mean cost 0.75%.
  assert.ok(Math.abs(row.outcome.L - (0.1 - -0.025 - 0.0075)) < 1e-9, String(row.outcome.L));
  assert.ok(Math.abs(row.outcome.placeboL! - (0.1 - 0.1 - 0.01)) < 1e-9);
  const again = await L.runLaggardGrade(sql, { now: new Date("2027-08-03T00:00:00Z") });
  assert.equal(again.graded, 0);
  const read = await L.readLaggards(sql);
  assert.equal(read.record?.lists, 1);
  assert.equal(read.verdict, null);
  assert.match(G.recordLine(read.record!), /^1 list graded: trailed SPY by 11\.8% over 120 sessions after costs/);
});

test("sig1: with the live store's shape (no volume in closes_daily) and no other stored volume, no stock is eligible; Marketstack's rows or the packs make it eligible", async () => {
  const sql = await migratedDb();
  const first = "2027-01-04";
  const days = [...sessionsTo(first, 280), nextSession(first)];
  const rows: Array<[string, string, number, number]> = [];
  days.forEach((d, i) => rows.push(["SPY", d, 400 * 1.0003 ** i, 5e7]));
  for (let j = 0; j < 330; j++) days.forEach((d, i) => rows.push([`T${String(j).padStart(3, "0")}`, d, 30 * (1 + ((i * 7 + j) % 5) * 0.002), 2e5]));
  await insertCloses(sql, liveShape(rows));
  await insertMaster(sql, first, T(330));
  const none = await L.runLaggards(sql, { model: MODEL });
  assert.match(none.note, /only 0 eligible names/);
  // That month is recorded as skipped (written once); the next month reads Marketstack's volumes.
  const feb = "2027-02-01";
  await sql`update kv set value = '{"day":"2027-02-01"}'::jsonb where key = 'security-master'`;
  const more = [...sessionsTo(feb, 25).filter((d) => d > first), nextSession(feb)];
  const rows2: Array<[string, string, number, number]> = [];
  more.forEach((d, i) => { rows2.push(["SPY", d, 410 * 1.0003 ** i, 5e7]); for (let j = 0; j < 330; j++) rows2.push([`T${String(j).padStart(3, "0")}`, d, 30 * (1 + ((i * 3 + j) % 5) * 0.002), 2e5]); });
  await insertCloses(sql, liveShape(rows2.filter((r) => r[1] > nextSession(first))));
  // 9 stored sessions of 20 is too few; 12 is enough (median of 30 x 200,000 = $6M a day).
  const ms = rows2.filter((r) => r[0] !== "SPY" && r[1] <= feb);
  const last12 = new Set(more.filter((d) => d <= feb).slice(-12));
  await insertMs(sql, ms.filter((r) => last12.has(r[1]) && Number(r[0].slice(1)) < 200).filter((r) => [...last12].indexOf(r[1]) >= 3));
  await insertMs(sql, ms.filter((r) => last12.has(r[1]) && Number(r[0].slice(1)) >= 200));
  const run = await L.runLaggards(sql, { model: MODEL });
  assert.equal(run.ok, true, run.note);
  assert.match(run.note, /only 130 eligible names|of 130 eligible/);
});

// lag1: 330 companies that move, and beside them listings that hardly move or fall steadily, which trail SPY by nature.
const FIRST = "2027-01-04";
const OUT: Listing[] = [
  ...Array.from({ length: 60 }, (_, j): Listing => [`BND${j}`, "f", `Bond Fund ${j} ETF`, null]),
  ["PFDA", "p", "Company 1 Inc. 6% Preferred", "3674"], ["RGTIW", "s", "Company 2, Inc.", "3674"], ["CEFX", "s", "General Holders Investors, Inc.", null],
  ["HBTX", "s", "Harbor Capital Corp XII", "6770"], ["ACQX", "s", "Harbor Acquisition Corp.", "3674"], ["ROYX", "s", "Old Basin Royalty Trust", "6792"], ["NEWX", "s", "Never Read Inc.", ""],
];
async function market(others: Listing[], listed: Listing[], o: { builtOn?: string; stocks?: number } = {}) {
  const sql = await migratedDb();
  const days = [...sessionsTo(FIRST, 280), nextSession(FIRST)], rows: Array<[string, string, number, number]> = [];
  days.forEach((d, i) => rows.push(["SPY", d, 400 * 1.0003 ** i, 5e7]));
  for (let j = 0; j < 330; j++) days.forEach((d, i) => rows.push([`T${String(j).padStart(3, "0")}`, d, 30 * Math.exp(((j - 165) / 330 / 100) * i) * (1 + ((i * 7 + j) % 5) * 0.002), 2e5]));
  others.forEach(([s], j) => days.forEach((d, i) => rows.push([s, d, 30 * Math.exp(-0.006 * i) * (1 + ((i * 3 + j) % 5) * 0.002), 2e6])));
  await insertCloses(sql, liveShape(rows));
  await insertMs(sql, rows.filter((r) => r[1] > "2026-11-20"));
  await insertMaster(sql, o.builtOn ?? FIRST, [...T(330), ...listed], o.stocks);
  return sql;
}
type Stored = { eligible: number; rows: unknown[][]; placebo: unknown[][]; pool: { registerId: string; before: number; companies: number; left: Record<string, number> } };
const stored = async (sql: Awaited<ReturnType<typeof migratedDb>>) => (await sql<{ detail: Stored }>`select detail from estimates where kind = ${G.LIST_KIND}`).map((r) => r.detail);

test("lag1: funds, a preferred share, a warrant, a blank check and unknown listings never reach a list or its placebo; the companies' scores do not change", async () => {
  const plain = await market([], []);
  assert.equal((await L.runLaggards(plain, { model: MODEL })).ok, true);
  // One listing (GONE) is not on the list of securities at all.
  const sql = await market([...OUT, ["GONE", "s", "", null]], OUT);
  const counts = await L.poolCounts(sql, { model: MODEL });
  assert.ok(counts.ok);
  assert.deepEqual([counts.day, counts.sound, counts.pool, counts.listed], [FIRST, true, { before: 398, after: 330 }, { before: 39, after: 33, stay: 0, leave: 39 }]);
  assert.equal(counts.byKind.fund.pool, 60);
  assert.deepEqual(await stored(sql), [], "the counts write nothing");
  const run = await L.runLaggards(sql, { model: MODEL });
  assert.equal(run.ok, true, run.note);
  const [a] = await stored(plain), [b] = await stored(sql);
  assert.deepEqual([b.rows, b.placebo, b.eligible], [a.rows, a.placebo, 330]);
  assert.ok([...b.rows, ...b.placebo].every((r) => /^T\d{3}$/.test(String(r[0]))));
  assert.deepEqual(b.pool, { registerId: "2026-12-31-lag1-laggard-lists-companies-only", proofId: "2026-12-31-lag2-laggard-lists-second-proof-of-a-company", by: { "SEC code": 330, revenue: 0, industry: 0 }, before: 398, companies: 330, left: { fund: 60, "blank check": 2, preferred: 1, warrant: 1, "no industry code": 1, trust: 1, "nothing known": 1, "not on the list of securities": 1 } });
});

test("lag1: an old, short or missing list of securities means no list and nothing stored; the next run with a sound one writes it", async () => {
  const sql = await market(OUT, OUT, { builtOn: "2026-12-29" });
  const old = await L.runLaggards(sql, { model: MODEL });
  assert.equal(old.ok, false);
  assert.match(old.note, /no list for 2027-01-04 yet: our list of US securities was last built on 2026-12-29.*tried again at the next run/);
  await sql`delete from kv where key = 'security-master'`;
  assert.match((await L.runLaggards(sql, { model: MODEL })).note, /could not be read/);
  await sql`insert into kv (key, value, at) values ('security-master', '{"day":"2027-01-05"}'::jsonb, now())`;
  await sql`update security_ids set valid_to = '2027-01-03' where value like 'Z%'`;
  assert.match((await L.runLaggards(sql, { model: MODEL })).note, /holds only 3\d\d stocks for that day/);
  // No industry code kept: the kind of company is not known, so no list either.
  await sql`update security_ids set valid_to = null`;
  await sql`update kv set value = '{"sic":{}}'::jsonb where key = 'sec-filings-backfill'`;
  assert.match((await L.runLaggards(sql, { model: MODEL })).note, /known for only 0 of/);
  assert.deepEqual(await stored(sql), [], "not even a skipped day is stored");
  // Revenue in the company's own kept figures is enough where its filing list was not read.
  await sql`insert into kv (key, value, at) select 'sec-fundamentals:T' || lpad(i::text, 3, '0'), '{"data":{"ttm":{"revenue":5000000}}}'::jsonb, now() from generate_series(0, 329) i`;
  // A stock that has left the exchanges since the list day is still in.
  await sql`update security_ids set valid_to = '2027-01-05' where value = 'T000'`;
  const run = await L.runLaggards(sql, { model: MODEL });
  assert.equal(run.ok, true, run.note);
  assert.match(run.note, /33 of 330 eligible names, companies only/);
  assert.ok((await stored(sql))[0].rows.some((r) => r[0] === "T000"));
});

test("lag2: a foreign company with an industry label and no SEC code gets in, a fund with a label does not, and a stock dropped on the list day is still held", async () => {
  // BABA and BP have a label in the site's own stock lists; PDI is a fund with one; GAM's label is one funds carry too.
  const extra: Listing[] = [["BABA", "a", "Alibaba Group Holding Limited", ""], ["BP", "s", "BP p.l.c.", ""], ["MKTX", "s", "MarketAxess Holdings, Inc.", "6200"], ["PDI", "f", "PIMCO Dynamic Income Fund", ""], ["GAM", "s", "General American Investors, Inc.", ""], ["JEF", "s", "Set Aside Inc.", ""], ["LEFT", "s", "Gone Before Inc.", "3674"]];
  const sql = await market(extra, extra);
  await sql`update security_ids set valid_to = ${FIRST}::date where value = 'MKTX'`;
  await sql`update security_ids set valid_to = '2026-12-31' where value = 'LEFT'`;
  // Revenue set aside as uncertain is still a sign of a business.
  await sql`insert into kv (key, value, at) values ('sec-fundamentals:JEF', '{"data":{"ttm":{"revenue":null},"quarters":[{"revenue":null}],"years":[],"held":{"why":"most","ttm":null,"quarters":[["2026-09-30",5000000,null]],"years":[]}}}'::jsonb, now()), ('sec-fundamentals:GAM', '{"data":null}'::jsonb, now())`;
  const c = await L.poolCounts(sql, { model: MODEL });
  assert.ok(c.ok);
  assert.deepEqual(c.cameInBy, { "SEC code": 331, revenue: 1, industry: 2 });
  assert.deepEqual(c.details.byIndustryOnly.map((x) => [x.s, x.label]).sort(), [["BABA", "Business Services"], ["BP", "Integrated oil Companies"]]);
  assert.deepEqual(Object.fromEntries(Object.entries(c.byKind).map(([k, v]) => [k, v.symbols])), { fund: ["PDI"], "nothing known": ["GAM"], "not on the list of securities": ["LEFT"] });
  assert.deepEqual(c.details.nothingKnown, [{ s: "GAM", cik: true, secFigures: false, label: "Investment Managers", unit: false }]);
  assert.deepEqual(c.details.notOnTheList, [{ s: "LEFT", held: [{ mark: "s", from: "2020-01-01", to: "2026-12-31" }] }]);
  // The same companies keep their scores when a fund and an unknown listing stand beside them.
  const same = extra.filter(([s]) => !["PDI", "GAM", "LEFT"].includes(s));
  const plain = await market(same, same);
  await plain`insert into kv (key, value, at) values ('sec-fundamentals:JEF', '{"data":{"ttm":{"revenue":5000000}}}'::jsonb, now())`;
  for (const db of [sql, plain]) assert.equal((await L.runLaggards(db, { model: MODEL })).ok, true);
  const [a] = await stored(sql), [b] = await stored(plain), pick = (d: Stored) => new Map(d.rows.map((r) => [r[0], r[3]]));
  assert.equal(a.eligible, 334);
  assert.equal(b.eligible, 334);
  assert.deepEqual([...pick(a).keys()].filter((s) => !pick(b).has(s)), []);
  for (const [s, score] of pick(a)) assert.equal(pick(b).get(s), score, String(s));
});

// fund1: the reader of the 13F sets on a made-up store, a made-up SEC and a made-up clock. No request leaves here. The point of
// most of it: it is off, it is last in line, one refusal stops everybody, closed years cannot get in, and the stock numbers
// that others own leave the store in no answer.
import assert from "node:assert/strict";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { STATE_KEY as PAPERS_KEY } from "../cause/papers.server.ts";
import { secPausedAt } from "../company-fundamentals.server.ts";
import { DATASETS } from "../data-status/registry.ts";
import type { Sql } from "../db.ts";
import { dropLease, takeLease } from "../filings/reader.server.ts";
import { setSwitch } from "../history/switches.ts";
import { SecRefused, secRequest } from "../outside/sec-facts.ts";
import { migratedDb } from "../test-pglite.ts";
import { unpackHeld } from "./pack.ts";
import { SETS_PAGE } from "./quarters.ts";
import * as F from "./store.server.ts";

// the job's own script and the made-up market, loaded by address: plain JavaScript, checked by running it
const script = (name: string) => import(new URL(`../../../scripts/${name}`, import.meta.url).href);
type MadeRow = { n: string; sh: number; val: number; pc?: number; prn?: boolean };
type MadeReport = { acc: string; cik: string; form: string; quarter: string; rows: MadeRow[] };
const { madeWorld, numberOf, tablesOf, zipOf } = await script("fund1-made.mjs"), { run: runJob } = await script("fund-holdings.mjs");
process.env.SEC_CONTACT = "Test test@site.example";
const HALF = 1_800_000, OPEN = Date.parse("2027-01-04T15:00:00Z"), NOW = OPEN + 8 * 60_000 + 5_000, Q = "2026-09-30", B = "2026-06-30", NUMBER = /ZZ0\d{5}\d/;
const market: { sets: MadeReport[][]; truth: { wrongUnit: string } } = madeWorld({ seed: 5, managers: 60, stocks: 120, quarters: [B, Q] });
const zips: Record<string, Buffer> = { "01jun2026-31aug2026": zipOf(tablesOf(market.sets[0])), "01sep2026-30nov2026": zipOf(tablesOf(market.sets[1])) };
type Answer = { status: number; body?: Uint8Array; whole?: boolean } | null;
/** A made-up SEC with the two sets, its page of them, and the lists of filings; `other` may answer instead. */
function world(other: (n: number, url: string, range?: string) => Answer = () => null) {
  let t = NOW; const asked: Array<{ url: string; range?: string; at: number }> = [];
  const deps: F.Deps = { now: () => t, wait: async (ms) => { t += ms; }, get: async (url, range, most) => {
    asked.push({ url, range, at: t }); t += 700;
    const o = other(asked.length, url, range), none = new Uint8Array(0);
    if (o) { if (o.status === 403 || o.status === 429) throw new SecRefused(o.status, "", url); return { status: o.status, bytes: o.body ?? none, total: o.whole ? 5 : null }; }
    if (url === SETS_PAGE) return { status: 200, bytes: new TextEncoder().encode(Object.keys(zips).map((k) => `<a href="/files/datastandardsinnovation/data/form-13f-data-sets/${k}_form13f.zip">x</a>`).join("")), total: null };
    if (url.includes("/submissions/")) return { status: 200, bytes: new TextEncoder().encode(JSON.stringify({ filings: { recent: { accessionNumber: [market.sets[1][0].acc], filingDate: ["2026-11-01"], acceptanceDateTime: ["2026-10-31T21:44:10.000Z"] } } })), total: null };
    const z = zips[/([^/]+)_form13f\.zip$/.exec(url)?.[1] ?? ""]; if (!z) return { status: 404, bytes: none, total: null };
    const from = range!.startsWith("-") ? Math.max(0, z.length - Number(range!.slice(1))) : Number(range!.split("-")[0]), to = range!.startsWith("-") ? z.length : Number(range!.split("-")[1]) + 1, bytes = new Uint8Array(z.subarray(from, to));
    assert.ok(bytes.length <= most); return { status: 206, bytes, total: z.length };
  } };
  return { deps, asked, set: (ms: number) => { t = ms; }, at: () => t };
}
type World = ReturnType<typeof world>;
const kv = (sql: Sql, key: string, v: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(v)}::jsonb, now()) on conflict (key) do update set value = excluded.value`;
const papersDone = (sql: Sql, at = OPEN, more: object = {}) => kv(sql, "filings-new", { ranAt: new Date(at + 180_000).toISOString(), due: [], ...more });
async function store(): Promise<Sql> { const sql = await migratedDb(); await setSwitch(sql, "filings", true); await setSwitch(sql, "filings-new", true); await papersDone(sql); return sql; }
/** On, with a probe that found all as expected. */
async function ready(w: World, back = false): Promise<Sql> { const sql = await store(); await setSwitch(sql, "fund-holdings", true); if (back) await setSwitch(sql, "fund-holdings-back", true); const p = await F.probe(sql, true, w.deps); assert.equal("ok" in p && p.ok, true, JSON.stringify(p)); w.asked.length = 0; w.set(NOW + HALF); await papersDone(sql, OPEN + HALF); return sql; }
const why = async (sql: Sql, w: World) => { const r = await F.next(sql, w.deps); assert.equal(r.go, false); assert.equal(w.asked.length, 0); return "why" in r ? r.why : ""; };

test("the probe: dry without go; seven requests, paced; every assumption checked; no stock number in the answer; nothing stored", async () => {
  const sql = await store(), w = world(), dry = await F.probe(sql, false, w.deps); assert.equal(w.asked.length, 0); assert.equal(dry.dry, true); assert.equal("requests" in dry && dry.requests, 7); assert.equal("mayAskNow" in dry && dry.mayAskNow, "yes, with go=1"); assert.equal("set" in dry && dry.set, "01sep2026-30nov2026");
  const p = await F.probe(sql, true, w.deps); assert.ok("checks" in p); assert.deepEqual(p.checks.filter((c) => !c.ok), []); assert.equal(p.checks.length, 8); assert.equal(p.requests, 7); assert.equal(w.asked.length, 7); assert.ok(w.asked.every((a, i) => !i || a.at - w.asked[i - 1].at >= 500));
  assert.ok(w.asked.every((a) => new URL(a.url).hostname.endsWith("sec.gov"))); assert.doesNotMatch(JSON.stringify(p), NUMBER); assert.match(JSON.stringify(p.rows.lines), /kept back/); assert.match(JSON.stringify(p.rows.submission), /taken 2026-10-31T21:44/); assert.ok(p.members.some((m) => m.name === "INFOTABLE.tsv"));
  const s = await F.fundStatus(sql, NOW); assert.equal(s.managers, 0); assert.equal(s.stocks, 0); assert.equal(s.probe?.ok, true); assert.equal(s.asked["2027-01-04"], 7);
  assert.ok(await takeLease(sql, w.at() + 1), "the lease is given back");
});

test("the probe says what is not as expected, and then nothing is read", async () => {
  for (const [other, id] of [[(n: number) => (n === 2 ? { status: 404 } : null), "address"], [(n: number) => (n === 2 ? { status: 200, whole: true } : null), "ranges"], [(n: number) => (n === 2 ? { status: 206, body: new Uint8Array(50) } : null), "ranges"]] as const) {
    const sql = await store(), w = world(other), p = await F.probe(sql, true, w.deps); assert.ok("checks" in p); assert.equal(p.ok, false); assert.ok(p.checks.some((c) => c.id === id && !c.ok)); assert.equal(w.asked.length, 2);
    await setSwitch(sql, "fund-holdings", true); w.set(NOW + HALF); await papersDone(sql, OPEN + HALF); w.asked.length = 0; assert.match(await why(sql, w), /probe has not found/);
  }
});

test("last in line: not before its day, off, too early, before or while the same day's papers are read, behind the companies' papers, past a ceiling", async () => {
  const w = world(), sql = await ready(w), now = NOW + HALF, day = "2027-01-04";
  w.set(Date.parse("2026-12-31T16:08:10Z")); assert.match(await why(sql, w), /nothing is asked of the SEC before 2026-12-31T16:35Z/); w.set(now);
  await setSwitch(sql, "fund-holdings", false); assert.match(await why(sql, w), /off/); await setSwitch(sql, "fund-holdings", true);
  w.set(OPEN + HALF + 5 * 60_000); assert.match(await why(sql, w), /only from minute 8/); w.set(OPEN + HALF + 15 * 60_000); assert.match(await why(sql, w), /outside the database window/); w.set(now);
  await papersDone(sql, OPEN); assert.match(await why(sql, w), /has not finished in this window/); await papersDone(sql, OPEN + HALF, { due: [{ a: "1", c: "1", at: "", t: 0 }] }); assert.match(await why(sql, w), /still being looked for/); await papersDone(sql, OPEN + HALF);
  await setSwitch(sql, "cause-papers", true); await sql`insert into cause_papers (accession, cik, list, ord) values ('x', '1', 1, 1)`; assert.match(await why(sql, w), /companies' own papers/); await kv(sql, PAPERS_KEY, { asked: { [day]: 900 } }); assert.equal(await F.turn(sql, now, await F.readState(sql)), null, "their day's requests are used: its turn"); await setSwitch(sql, "cause-papers", false);
  assert.ok(await takeLease(sql, now, 600_000)); assert.match(await why(sql, w), /another filings read is running/); assert.equal(await takeLease(sql, w.at(), 1), false, "the other's lease stays"); await dropLease(sql); w.set(now);
  const s = await F.readState(sql); await kv(sql, F.STATE_KEY, { ...s, asked: { [day]: F.PER_DAY } }); assert.match(await why(sql, w), /the day's 120/); await kv(sql, F.STATE_KEY, { ...s, run: { id: Math.floor(now / HALF), n: F.PER_RUN } }); assert.match(await why(sql, w), /this half hour's 12/); await kv(sql, F.STATE_KEY, { ...s, odd: { v: 1, n: 3 } }); assert.match(await why(sql, w), /mended parser/);
});

test("a refusal: everybody pauses and nothing more is asked", async () => {
  for (const status of [403, 429]) {
    let on = false; const w = world(() => (on ? { status } : null)), sql = await ready(w); on = true; const r = await F.next(sql, w.deps); assert.equal(r.go, false); assert.equal("end" in r && r.end, true); assert.match("why" in r ? r.why : "", /every SEC reader is paused/); assert.equal(w.asked.length, 1); assert.ok(await secPausedAt(sql, w.at()));
    w.set(NOW + 2 * HALF); await papersDone(sql, OPEN + 2 * HALF); assert.match((await F.next(sql, w.deps) as { why: string }).why, /refused/); assert.equal(w.asked.length, 1);
  }
});

/** The job of the workflow against the store, with its own clock moving. */
async function job(sql: Sql, w: World, piece = F.piece) {
  const said: string[] = [], bodies: string[] = [];
  await runJob({ now: w.at, sleep: async (ms: number) => { w.set(w.at() + ms); await papersDone(sql, Math.floor(w.at() / HALF) * HALF); }, say: (t: string) => said.push(t),
    get: async (what: string, k?: number) => { const r = what === "next" ? await F.next(sql, w.deps) : await piece(sql, k!, w.deps); if (!("bytes" in r)) bodies.push(JSON.stringify(r)); return r; },
    post: async (what: string, quarter: string, body: Buffer) => { const b = JSON.parse(gunzipSync(body).toString("utf8")), r = what === "stocks" ? { ok: true, s: await F.storeStocks(sql, quarter, b) } : what === "reports" ? { ok: true, stored: await F.storeReports(sql, quarter, b) } : what === "lines" ? { ok: true, stored: await F.storeStockLines(sql, quarter, b) } : await F.finish(sql, quarter, b, w.at()); bodies.push(JSON.stringify(r)); return r; } });
  return { said, bodies };
}

test("a whole run: newest quarter first, then the one before; what is stored is what was filed; then it stops", async () => {
  const w = world(), sql = await ready(w), one = await job(sql, w); assert.equal(w.asked.length, 3, "the index and the two stretches around the table not needed"); assert.match(one.said.at(-1)!, new RegExp(`"quarter":"${Q}","usable":true`));
  const two = await job(sql, w); assert.match(two.said.at(-1)!, new RegExp(B)); w.asked.length = 0; const three = await job(sql, w); assert.match(three.said[0], /older ones wait for their own switch/); assert.equal(w.asked.length, 0);
  const s = await F.fundStatus(sql, w.at()); assert.deepEqual(Object.keys(s.stored).sort(), [B, Q]); assert.ok(s.bytes < s.roomBytes); assert.equal(s.plan, null);
  // laid beside the reports as made up
  const made = market.sets[1].filter((r) => r.quarter === Q), rows = await sql<{ accession: string; role: string; lines: number; held: string | null; value: number | null }>`select accession, role, lines, encode(held, 'base64') as held, value from fund_reports where quarter = ${Q}::date`; assert.equal(rows.length, made.length);
  const no = new Map((await sql<{ s: number; cusip: string }>`select s, cusip from fund_stocks`).map((r) => [Number(r.s), r.cusip]));
  for (const m of made) { const r = rows.find((x) => x.accession === m.acc)!; assert.equal(Number(r.lines), m.rows.length); const h = r.held ? unpackHeld(Buffer.from(r.held, "base64")) : [], sum = (l: Array<{ sh: number }>) => l.reduce((n, x) => n + x.sh, 0); assert.equal(sum(h), sum(m.rows.filter((x) => !x.prn))); assert.ok(h.every((x) => m.rows.some((y) => y.n === no.get(x.s)))); }
  const wrong = made.find((m) => m.cik === market.truth.wrongUnit && m.form === "13F-HR")!, got = Number(rows.find((r) => r.accession === wrong.acc)!.value), raw = wrong.rows.filter((x) => !x.pc && !x.prn).reduce((n, x) => n + Math.round(x.val), 0) * 1000; assert.ok(Math.abs(got / raw - 1) < 0.01, "a report in thousands is told in dollars");
  const [l] = await sql<{ few: number; n: number }>`select count(*) filter (where holders < 3)::int as few, count(*)::int as n from fund_stock_quarters`; assert.equal(Number(l.few), 0); assert.ok(Number(l.n) > 100);
  // no answer and no line of the log holds a stock number; the parts for our own study neither
  const parts = [await F.part(sql, Q, ""), await F.managersPart(sql, Q, "")].map((b) => gunzipSync(b).toString("utf8")); assert.equal(JSON.parse(parts[0]).reports.length, rows.filter((r) => r.held).length); assert.equal(JSON.parse(parts[1]).managers.length, rows.filter((r) => r.role === "first").length); assert.equal(JSON.parse(parts[1]).managers[0].largest.length > 5, true);
  for (const t of [...one.said, ...one.bodies, ...two.said, ...two.bodies, ...parts, JSON.stringify(s), JSON.stringify(await F.names(sql, Q, { lot: true }))]) assert.doesNotMatch(t, NUMBER);
  // Data status: its checks find nothing wrong
  for (const c of DATASETS.find((d) => d.id === "fund-holdings")!.validity ?? []) assert.equal(Number((await sql.query<{ bad: number }>(c.sql, []))[0].bad), 0, c.id);
  // sent again, nothing is doubled; an old quarter's positions can be emptied and its sums stay
  await assert.rejects(F.storeReports(sql, Q, []), /not the quarter being read/); assert.deepEqual((await F.trim(sql, true)).quarters, []);
  const st = await F.readState(sql); await kv(sql, F.STATE_KEY, { ...st, done: { ...st.done, "2026-12-31": st.done![Q] } }); const t = await F.trim(sql, false); assert.deepEqual(t.quarters, [B]); assert.ok(t.reports > 50); await F.trim(sql, true); assert.equal((await F.trim(sql, false)).reports, 0); const [left] = await sql<{ n: number }>`select count(*)::int as n from fund_reports where quarter = ${B}::date`; assert.ok(Number(left.n) > 50);
});

test("pieces: twelve a half hour, then the next turn; a changed file throws the plan away; a run that dies stores nothing", async () => {
  const w = world(), sql = await ready(w); await F.next(sql, w.deps);
  const s = await F.readState(sql), p = s.plan!, z = zips[p.set], end = p.pieces.at(-1)!.to, size = Math.ceil((end + 1) / 16), pieces = Array.from({ length: 16 }, (_, i) => ({ from: i * size, to: Math.min(end, (i + 1) * size - 1) })); await kv(sql, F.STATE_KEY, { ...s, plan: { ...p, pieces } }); w.asked.length = 0; w.set(NOW + 2 * HALF); await papersDone(sql, OPEN + 2 * HALF);
  const r = await job(sql, w); assert.equal(w.asked.length, 16); const at = w.asked.map((a) => Math.floor(a.at / HALF)); assert.equal(at.filter((x) => x === at[0]).length, 12); assert.equal(at[15], at[0] + 1); assert.ok(w.asked.every((a) => a.at % HALF >= 8 * 60_000 && a.at % HALF < 9.5 * 60_000)); assert.match(r.said.at(-1)!, /"usable":true/); assert.ok(z.length > 0);
  const w2 = world((n, _u, range) => (n > 8 && range && !range.startsWith("-") ? { status: 206, body: new Uint8Array(3) } : null)), sql2 = await ready(w2); w2.asked.push(...Array.from({ length: 7 }, () => ({ url: "", at: 0 }))); await F.next(sql2, w2.deps); const bad = await F.piece(sql2, 0, w2.deps); assert.equal("why" in bad && /changed/.test(bad.why), true); assert.equal((await F.readState(sql2)).plan, undefined); assert.equal((await F.readState(sql2)).odd?.n, 1);
  assert.deepEqual(await F.piece(sql2, 0, w2.deps), { ok: false, why: "no such piece in the plan", end: true }); assert.equal((await F.fundStatus(sql2, w2.at())).stocks, 0);
  const w3 = world((_n, url) => (url.includes("01sep2026") && w3on ? { status: 404 } : null)); let w3on = false; const sql3 = await ready(w3); w3on = true; assert.match((await F.next(sql3, w3.deps) as { why: string }).why, /was not read/); w3.asked.length = 0; assert.match(await why(sql3, w3), /asked again after three days/);
});

test("a file that has moved: its address is read from the SEC's own page, once, and the read goes on", async () => {
  let moved = false; const other = (_n: number, url: string): Answer => (!moved ? null : url === SETS_PAGE ? { status: 200, body: new TextEncoder().encode(`<a href="/files/elsewhere/data/${"01sep2026-30nov2026"}_form13f.zip">x</a>`) } : url.includes("datastandardsinnovation") ? { status: 404 } : null);
  const w = world(other), sql = await ready(w); moved = true; const r = await F.next(sql, w.deps); assert.equal(r.go, true); assert.equal(w.asked.length, 3); assert.match((await F.readState(sql)).plan!.url, /\/files\/elsewhere\//);
});

test("closed years cannot get in: not by a plan, not by a post, not by the table; a quarter whose lines do not add up is not usable", async () => {
  const w = world(), sql = await ready(w, true), s = await F.readState(sql), row = { a: "a1", cik: "1", name: "x", state: "", filed: "2024-08-01", role: "first", lines: 1, stated: 9, unread: 0, stocks: 1, value: 1, unit: 1, why: "", top10: 1, options: 0, funds: 0, secret: false, others: 0, of: null, how: null, held: null };
  for (const q of ["2022-12-31", "2023-06-30", "2024-12-31"]) { await kv(sql, F.STATE_KEY, { ...s, plan: { quarter: q, pieces: [], dir: { entries: [] } } }); await assert.rejects(F.storeReports(sql, q, [row]), /not the quarter/); await assert.rejects(sql.query(`insert into fund_reports (accession, cik, quarter, filed, role) values ('z', '1', $1::date, $1::date, 'first')`, [q])); await assert.rejects(sql.query(`insert into fund_stock_quarters (quarter, s, holders, shares) values ($1::date, 1, 3, 1)`, [q])); assert.equal(JSON.parse(gunzipSync(await F.part(sql, q, "")).toString()).reports.length, 0); }
  await kv(sql, F.STATE_KEY, { ...s, plan: { quarter: "2022-09-30", set: "2022q4", pieces: [], dir: { entries: [] }, total: 1 } }); assert.equal(await F.storeReports(sql, "2022-09-30", [row, { ...row, a: "a2", cik: "2", stated: 1 }]), 2); assert.equal(await F.storeReports(sql, "2022-09-30", [row]), 0, "once"); await assert.rejects(F.storeStocks(sql, "2022-09-30", [{ c: "123456789", n: "", t: "", f: null }]), /cannot be one/);
  assert.equal((await F.finish(sql, "2022-09-30", { reports: 3, stockLines: 0 })).ok, false); const f = await F.finish(sql, "2022-09-30", { reports: 2, stockLines: 0 }); assert.equal("usable" in f && f.usable, false); assert.equal("linesApart" in f && f.linesApart, 0.5);
});

test("tickers from the site's own list: counts by value, the 200 to read, kept only with go, no stock number told", async () => {
  const w = world(), sql = await ready(w); await job(sql, w);
  const [big] = await sql<{ s: number; name: string; ref: number }>`select q.s, f.name, q.ref from fund_stock_quarters q join fund_stocks f on f.s = q.s where q.ref is not null order by holders desc, s limit 1`;
  await sql`insert into securities (security_id, kind, name, first_seen, last_seen) values ('US-A', 's', ${`${big.name}. - Common Stock`}, '2026-01-01', '2027-01-01'), ('US-B', 's', 'Made Up 9 Corp', '2026-01-01', '2027-01-01')`; await sql`insert into security_ids (security_id, scheme, value, valid_from) values ('US-A', 'yahoo', 'AAA', '2026-01-01'), ('US-B', 'yahoo', 'BBB', '2026-01-01')`; await sql`insert into closes_daily (symbol, day, close) values ('AAA', ${Q}::date, ${Number(big.ref)})`;
  const dry = await F.names(sql, Q, { lot: true }); assert.ok("matched" in dry && dry.matched); assert.equal(dry.matched.by["name and price"].stocks, 1); assert.equal(dry.matched.stocks, 2); assert.equal(dry.lot?.length, 2); assert.ok(Math.abs((dry.matched.ofValue ?? 0) + (dry.not.ofValue ?? 0) - 1) < 1e-9); assert.equal((await F.fundStatus(sql, w.at())).named, 0);
  await F.names(sql, Q, { go: true }); assert.equal((await F.fundStatus(sql, w.at())).named, 2); const [k] = await sql<{ how: string; a: string; b: string }>`select how, named_from::text as a, named_to::text as b from fund_stocks where security_id = 'US-A'`; assert.deepEqual(k, { how: "name and price", a: Q, b: Q }); assert.equal(numberOf(1).length, 9);
  assert.deepEqual(await F.names(sql, "2024-06-30"), { ok: false, why: "not an open quarter" });
});

test("the one SEC helper: a part of a file only when a part is asked for; without it a request is as it was", async () => {
  const seen: Array<Record<string, string>> = [], fake = (status: number) => (async (_u: unknown, init?: RequestInit) => { seen.push(init!.headers as Record<string, string>); return new Response("x", { status }); }) as typeof fetch;
  assert.equal((await secRequest("https://www.sec.gov/x", fake(200), 1000, "*/*"))?.status, 200); assert.equal("Range" in seen[0], false); assert.equal(await secRequest("https://www.sec.gov/x", fake(206)), null, "nobody else's 206 became an answer");
  assert.equal((await secRequest("https://www.sec.gov/x", fake(206), 1000, "*/*", {}, "0-9"))?.status, 206); assert.equal(seen[2].Range, "bytes=0-9"); assert.equal(seen[2]["Accept-Encoding"], "identity"); assert.deepEqual({ ...seen[2], Range: undefined, "Accept-Encoding": undefined }, { ...seen[0], Range: undefined, "Accept-Encoding": undefined }); await assert.rejects(secRequest("https://www.sec.gov/x", fake(403), 1000, "*/*", {}, "0-9"), SecRefused);
});

// cause3: the reader of the companies' own papers on a made-up store and a made-up SEC. No request leaves here. The point of
// most of it: it is off, it is last in line, and one refusal stops everybody.
import { migratedDb } from "../test-pglite.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { secPausedAt } from "../company-fundamentals.server.ts";
import type { Sql } from "../db.ts";
import { dropLease, takeLease } from "../filings/reader.server.ts";
import { setSwitch } from "../history/switches.ts";
import { SecRefused } from "../outside/sec-facts.ts";
import { FIRST_RUN, PER_DAY, PER_RUN, STATE_KEY, enroll, papersPart, papersStatus, readOwn, runPapers, turn, type Deps } from "./papers.server.ts";
import { PAPERS_VERSION } from "./papers.ts";

process.env.SEC_CONTACT = "Test test@site.example";
const HALF = 1_800_000, OPEN = Math.floor(Date.now() / HALF) * HALF, NOW = OPEN + 8 * 60_000 + 5_000; // minute 8 of this half hour
const acc = (n: number) => `0000000001-26-${String(n).padStart(6, "0")}`;
const file = (taken = "20260504070312") => `<ACCEPTANCE-DATETIME>${taken}\n<DOCUMENT>\n<TYPE>8-K\n<FILENAME>a.htm\n<TEXT>\n<p>Item 8.01 Other Events. A release is attached.</p></TEXT>\n</DOCUMENT>\n<DOCUMENT>\n<TYPE>EX-99.1\n<FILENAME>b.htm\n<TEXT>\n<p>HIDDEN Title of Acme</p><p>AUSTIN, May 4, 2026 (GLOBE NEWSWIRE) -- ${"HIDDEN words of the company. ".repeat(20)}</p></TEXT>\n</DOCUMENT>\n`;
function world(answer: (n: number, url: string) => { status: number; body: string } = () => ({ status: 200, body: file() })) {
  let t = NOW; const asked: string[] = [];
  const deps: Deps = { clock: () => t, wait: async (ms) => { t += ms; }, pace: async () => { t += 500; }, read: async (u) => { asked.push(u); const a = answer(asked.length, u); if (a.status === 403 || a.status === 429) throw new SecRefused(a.status, "", u); return a; } };
  return { deps, asked, set: (ms: number) => { t = ms; }, at: () => t };
}
/** One company with n papers that could first move it on 2026-05-04, one of each kind the reader must leave alone, and the same-day reader just done. */
async function store(n = 5): Promise<Sql> {
  const sql = await migratedDb();
  await sql`insert into securities (security_id, kind, cik, first_seen, last_seen) values ('A', 's', '0000000001', '2026-01-01', '2026-12-01'), ('B', 's', '2', '2026-01-01', '2026-12-01')`;
  await sql`insert into security_ids (security_id, scheme, value, valid_from) values ('A', 'yahoo', 'ACME', '2026-01-01'), ('B', 'yahoo', 'BRK-B', '2026-01-01')`;
  const put = (a: string, items: string, raw: string, form = "8-K", cik = "1") => sql`insert into sec_filings (cik, accession, form, filed, accepted_at, accepted_raw, items) values (${cik}, ${a}, ${form}, ${raw.slice(0, 10)}::date, ${raw}::timestamptz, ${raw}, ${items})`;
  for (let i = 0; i < n; i++) await put(acc(i), "8.01,9.01", "2026-05-04T11:03:12.000Z");
  await put(acc(900), "2.02,7.01", "2026-05-04T11:03:12.000Z"); await put(acc(901), "5.02", "2026-05-04T11:03:12.000Z"); await put(acc(902), "", "2026-05-04T11:03:12.000Z", "6-K");
  await put(acc(903), "8.01", "2026-05-04T21:00:00.000Z"); // after the close: it can first move the next session
  await put(acc(904), "8.01", "2024-05-03T11:00:00.000Z"); await put(acc(905), "1.01", "2026-05-01T21:30:00.000Z", "8-K", "2");
  await setSwitch(sql, "filings", true); await setSwitch(sql, "filings-new", true);
  await done(sql); return sql;
}
const kv = (sql: Sql, key: string, v: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(v)}::jsonb, now()) on conflict (key) do update set value = excluded.value`;
const done = (sql: Sql, more: object = {}) => kv(sql, "filings-new", { ranAt: new Date(OPEN + 180_000).toISOString(), due: [], ...more });
const DAYS = "J ACME 2026-05-01 2026-05-04 BRK.B -\nN ACME 2024-05-03\n";
const nothing = async (sql: Sql, w: ReturnType<typeof world>, why: RegExp) => { const r = await runPapers(sql, w.deps); assert.match(r.note, why); assert.equal(w.asked.length, 0); assert.equal(r.ok, true); };

test("the list: exact counts without a request, and only with go=1 a paper is put on it, once, none of a closed year", async () => {
  const sql = await store(), dry = await enroll(sql, "drawn", DAYS, false);
  assert.equal(dry.papers, 6); assert.deepEqual(dry.byYear, { "2026": 6 }); assert.equal(dry.bySubject["8.01"], 5); assert.equal(dry.bySubject["1.01"], 1); assert.equal(dry.stockDaysWithPaper, 2); assert.equal(dry.requests, 6);
  assert.equal((await papersStatus(sql, NOW)).lists.length, 0, "a dry count keeps nothing");
  assert.equal((await enroll(sql, "drawn", DAYS, true)).notYetOnTheList, 6); const again = await enroll(sql, "all", DAYS, true); assert.equal(again.papers, 6); assert.equal(again.notYetOnTheList, 0);
  assert.equal((await enroll(sql, "lot", "N ACME 2026-05-05\nN ACME 2024-05-03\n", true)).notYetOnTheList, 1);
  const rows = await sql<{ accession: string; list: number }>`select accession, list from cause_papers order by list, ord`; assert.equal(rows.length, 7); assert.equal(rows.find((r) => r.accession === acc(903))?.list, 3); assert.ok(!rows.some((r) => [900, 901, 902, 904].map(acc).includes(r.accession)));
});

test("last in line: off, too early, too late, before the same-day reader is done, while it still has papers, while its switch is off: nothing is asked", async () => {
  const sql = await store(), w = world(); await enroll(sql, "drawn", DAYS, true);
  await nothing(sql, w, /off/); await setSwitch(sql, "cause-papers", true);
  w.set(OPEN + 5 * 60_000); await nothing(sql, w, /only from minute 8/); w.set(OPEN + 9.8 * 60_000); await nothing(sql, w, /only from minute 8/); w.set(OPEN + 15 * 60_000); await nothing(sql, w, /outside the database window/); w.set(NOW);
  await done(sql, { ranAt: new Date(OPEN - 60_000).toISOString() }); await nothing(sql, w, /has not finished in this window/);
  await done(sql, { due: [{ a: acc(990), c: "1", at: new Date(NOW).toISOString(), t: 0 }] }); await nothing(sql, w, /still being looked for/); await done(sql);
  const day = new Date(NOW).toISOString().slice(0, 10);
  await sql`insert into filing_queue (accession, cik, form, kind, filed, pass) values (${acc(991)}, '1', '10-Q', 'report', ${day}::date, 1)`; await nothing(sql, w, /still being read/); await sql`delete from filing_queue`;
  await setSwitch(sql, "filings-new", false); await nothing(sql, w, /their reader is off/); await setSwitch(sql, "filings-new", true);
  // another filings read holds the lease: it waits a little, then leaves it alone
  assert.ok(await takeLease(sql, NOW, 600_000)); await nothing(sql, w, /another filings read is running/); assert.ok(w.at() < OPEN + 10 * 60_000); assert.equal(await takeLease(sql, NOW + 1000), false, "the other's lease stays"); await dropLease(sql); w.set(NOW);
  assert.equal(await turn(sql, NOW), null); assert.equal((await runPapers(sql, w.deps)).requests, FIRST_RUN);
  assert.ok(await takeLease(sql, w.at() + 1), "its own lease is given back"); const [q] = await sql<{ n: number }>`select count(*)::int as n from filing_queue`; assert.equal(Number(q.n), 0);
});

test("one request a paper: three at first, then thirty a run; the words are kept small, the minute is checked, no answer but part holds a word", async () => {
  const sql = await store(45), w = world(); await enroll(sql, "drawn", DAYS, true); await setSwitch(sql, "cause-papers", true);
  const a = await runPapers(sql, w.deps); assert.equal(a.read, FIRST_RUN); assert.match(w.asked[0], /^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/\d+\/[\d-]+\.txt$/);
  w.set(NOW); const b = await runPapers(sql, w.deps); assert.equal(b.read, PER_RUN); assert.equal(new Set(w.asked).size, FIRST_RUN + PER_RUN, "nothing is asked twice"); assert.ok(w.at() < OPEN + 10 * 60_000);
  const s = await papersStatus(sql, NOW); assert.equal(s.clock.compared, 33); assert.ok(s.clock.sameMinute >= 32); assert.equal(Object.values(s.asked)[0], 33); assert.doesNotMatch(JSON.stringify([a, b, s, await readOwn(sql)]), /HIDDEN/);
  const part = JSON.parse(gunzipSync(await papersPart(sql, "")).toString("utf8")); assert.equal(part.papers.length, 33); assert.equal(part.next, null); assert.match(part.papers[0].title, /HIDDEN/); assert.equal(part.papers[0].at, "2026-05-04T11:03:12.000Z"); assert.deepEqual(Object.keys(part.papers[0]).sort(), ["a", "at", "cik", "items", "lead", "rel", "title"], "not its list, not its stock's move");
  const [k] = await sql<{ n: number }>`select count(kind)::int + count(good)::int + count(rule)::int as n from cause_papers`; assert.equal(Number(k.n), 0, "no kind before the rules have passed");
});

test("a refusal: the paper is set aside, everybody pauses, and nothing more is asked", async () => {
  for (const status of [403, 429]) {
    const sql = await store(), w = world((n) => (n === 2 ? { status, body: "" } : { status: 200, body: file() })); await enroll(sql, "drawn", DAYS, true); await setSwitch(sql, "cause-papers", true);
    const r = await runPapers(sql, w.deps); assert.equal(r.refused, true); assert.equal(w.asked.length, 2); assert.equal(r.read, 1); assert.equal(r.aside, status === 403 ? 1 : 0); assert.ok(await secPausedAt(sql, w.at())); assert.match(r.note, /every SEC reader is paused/);
    w.set(NOW); assert.match((await runPapers(sql, w.deps)).note, /refused|pause/); assert.equal(w.asked.length, 2);
  }
});

test("the ceiling of the day, a missing file, silence and another shape", async () => {
  const day = new Date(NOW).toISOString().slice(0, 10), start = async (n: number, s: object) => { const sql = await store(n); await enroll(sql, "drawn", DAYS, true); await setSwitch(sql, "cause-papers", true); await kv(sql, STATE_KEY, s); return sql; };
  let sql = await start(20, { read: 50, asked: { [day]: PER_DAY - 4 } }), w = world(); assert.equal((await runPapers(sql, w.deps)).requests, 4); w.set(NOW); assert.match((await runPapers(sql, w.deps)).note, /are used/); assert.equal(w.asked.length, 4);
  sql = await start(5, { read: 50 }); w = world((n) => (n === 1 ? { status: 404, body: "" } : { status: 200, body: file() })); let r = await runPapers(sql, w.deps); assert.equal(r.aside, 1); assert.equal(r.read, 5);
  sql = await start(9, { read: 50 }); w = world(() => ({ status: 0, body: "" })); r = await runPapers(sql, w.deps); assert.equal(w.asked.length, 3); assert.equal(r.aside, 0, "silence is not the paper's fault");
  sql = await start(9, { read: 50 }); w = world(() => ({ status: 200, body: "<html>another page</html>" })); r = await runPapers(sql, w.deps); assert.equal(w.asked.length, 5); assert.match(r.note, /expected shape/); w.set(NOW); assert.match((await runPapers(sql, w.deps)).note, /mended parser/); assert.equal(w.asked.length, 5); assert.equal((await readOwn(sql)).odd?.v, PAPERS_VERSION);
});

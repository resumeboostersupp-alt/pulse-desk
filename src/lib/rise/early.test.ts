// rise3-a: the filings before 2019, on made-up companies and an SEC that is never asked.
// node --experimental-strip-types --test src/lib/rise/early.test.ts
import { migratedDb } from "../test-pglite.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as E from "./early.ts";
import { EARLY_FIRST } from "./early-first.ts";
import { AGAIN_MS, check2019, CLOCK_DOUBT, earlyStatus, MOST_PAGES, REFUSED, runEarlyFilings, TRIES } from "./early.server.ts";
import { setSwitch } from "../history/switches.ts";
import { keepFilings } from "../history/sec-filings.server.ts";
import { secPausedAt } from "../company-fundamentals.server.ts";
import { SecRefused } from "../outside/sec-facts.ts";

type F = [form: string, filed: string, accepted: string, items?: string];
let serial = 0;
const cols = (rows: F[]) => ({
  form: rows.map((r) => r[0]), filingDate: rows.map((r) => r[1]), acceptanceDateTime: rows.map((r) => r[2]), items: rows.map((r) => r[3] ?? ""),
  accessionNumber: rows.map(() => `0000000001-19-${String(++serial).padStart(6, "0")}`), reportDate: rows.map(() => ""), primaryDocument: rows.map(() => "x.htm"),
});
const list = (recent: F[], files: Array<[string, string, string]> = []) => ({ filings: { recent: cols(recent), files: files.map(([name, filingFrom, filingTo]) => ({ name, filingFrom, filingTo, filingCount: 1 })) } });
const NAME = (cik: string, n: number) => `CIK${cik.padStart(10, "0")}-submissions-${String(n).padStart(3, "0")}.json`;

const sql = await migratedDb();
const NOW = Date.parse("2026-12-31T14:02:00Z"), DAY = 86_400_000;
const first = [...EARLY_FIRST][5];
// cik 41 to 45: old enough; 46 began trading after 2018; 45 is on the first list.
for (const [cik, s, from] of [["41", "ZZAA", "2012-01-03"], ["42", "ZZ-B", "2011-12-28"], ["43", "ZZCC", "2018-12-31"], ["44", "ZZDD", "2012-01-03"], ["45", first, "2012-01-03"], ["46", "ZZEE", "2019-01-02"]]) {
  await sql`insert into securities (security_id, kind, name, exchange, cik, active, first_seen, last_seen) values (${`US-${cik}`}, 's', 'A Company', 'Q', ${cik}, true, '2026-01-01', '2026-12-30')`;
  await sql`insert into security_ids (security_id, scheme, value, valid_from) values (${`US-${cik}`}, 'yahoo', ${s}, '2019-01-01')`;
  await sql`insert into marketstack_bars (symbol, first_day, last_day, n, body) values (${s.replace("-", ".")}, ${from}::date, '2026-12-20', 1, '\\x00')`;
}

test("a page gives days and kinds: after the close is the next session, an unknown kind is left out, a wrong shape is no answer", () => {
  const got = E.readPage(cols([
    ["8-K", "2015-06-03", "2015-06-03T20:30:00.000Z", "2.02,9.01"], ["8-K", "2015-06-03", "2015-06-03T17:00:00.000Z", "1.01,8.01"],
    ["4", "2015-06-05", "2015-06-05T22:00:00.000Z"], ["10-Q", "2015-06-08", "2015-06-08T08:00:00.000Z"], ["424B5", "2010-12-31", "2010-12-31T08:00:00.000Z"], ["S-3", "2016-02-02", ""],
  ]));
  assert.deepEqual(got, [["2015-06-04", "earnings"], ["2015-06-03", "agreement"], ["2015-06-03", "other-events"], ["2015-06-08", "insider-form"], ["2015-06-08", "quarterly-report"], ["2016-02-02", "offering"]]);
  assert.equal(E.readPage({ form: ["4"], filingDate: ["2015-06-05"], acceptanceDateTime: [""] }), null, "a missing column");
  assert.equal(E.readPage({ ...cols([["4", "2015-06-05", ""]]), items: [] }), null, "columns of unlike length");
});

test("packing gives back what went in, once each and in order", () => {
  const rows: E.DayKind[] = [["2018-12-31", "charter"], ["2011-01-01", "earnings"], ["2015-06-04", "insider-form"], ["2015-06-04", "earnings"], ["2015-06-04", "insider-form"]];
  assert.deepEqual(E.unpack(E.pack(rows)), [["2011-01-01", "earnings"], ["2015-06-04", "earnings"], ["2015-06-04", "insider-form"], ["2018-12-31", "charter"]]);
  assert.deepEqual(E.unpack(""), []);
  assert.throws(() => E.unpack("a7Z"));
  const every = E.KINDS.map((k, i) => [`2013-03-${String(i + 1).padStart(2, "0")}`, k] as const);
  assert.deepEqual(E.unpack(E.pack(every)), every);
});

test("the kinds added before the one reading: each from its item or form, the first fourteen letters where they were, 5.01 in both", () => {
  const of = (items: string) => E.kindsOf("8-K", items);
  assert.deepEqual(["2.03", "2.04", "2.05", "2.06", "4.01", "4.02"].flatMap(of), ["new-debt", "debt-called", "closing-costs", "write-down", "auditor-change", "figures-withdrawn"]);
  assert.deepEqual(of("5.01"), ["acquisition-done", "control-change"]);
  assert.deepEqual(of("2.01, 9.01"), ["acquisition-done"]);
  assert.deepEqual(of("1.01,2.03"), ["agreement", "new-debt"]);
  assert.deepEqual([E.kindsOf("10-K", ""), E.kindsOf("10-Q", ""), E.kindsOf("10-K/A", ""), E.kindsOf("8-K/A", "2.03")], [["yearly-report"], ["quarterly-report"], [], []]);
  assert.equal(E.KINDS.slice(0, 14).join(), "earnings,agreement,agreement-ended,acquisition-done,bankruptcy,listing-notice,unregistered-sale,exec-change,charter,other-events,offering,activist,passive-stake,insider-form");
  assert.equal(E.KINDS.length, 23);
  assert.deepEqual(E.unpack("0A0N"), [["2011-01-01", "earnings"], ["2011-01-01", "insider-form"]], "a row packed before reads the same");
  assert.deepEqual(E.unpack("0W"), [["2011-01-01", "quarterly-report"]]);
  assert.throws(() => E.unpack("0X"));
});

test("only the pages that touch 2011 to 2018 are asked for, and a page name that is not the company's own is refused", () => {
  const c = "0000000042", f = (n: number, a: string, z: string): [string, string, string] => [NAME("42", n), a, z];
  const pages = E.olderPages(c, list([], [f(1, "2018-06-01", "2020-02-01"), f(2, "2010-05-01", "2018-05-31"), f(3, "1999-01-01", "2010-04-30")]))!;
  assert.deepEqual(E.studyPages(pages).map((p) => p.from), ["2018-06-01", "2010-05-01"]);
  assert.equal(E.whole2019(pages), true);
  assert.equal(E.whole2019(E.olderPages(c, list([], [f(1, "2019-04-01", "2021-01-01"), f(2, "2010-05-01", "2019-03-31")]))!), false, "a page of 2019 alone is not read");
  for (const bad of ["../x.json", "https://example.com/x.json", NAME("43", 1)]) assert.equal(E.olderPages(c, list([], [[bad, "2012-01-01", "2013-01-01"]])), null);
  assert.equal(E.olderPages(c, { filings: { recent: { form: [] } } }), null, "a reply without the list of older pages");
});

const never = async () => assert.fail("asked the SEC");
const run = (o: object, left = 30_000) => runEarlyFilings(sql, NOW + left, { now: NOW, clock: () => NOW, contact: true, pace: async () => undefined, list: never, page: never, ...o });
const rowsOf = () => sql<{ cik: string; why: string | null; pages_listed: number | null; pages_read: number; tries: number; n: number; body: string }>`select cik, why, pages_listed, pages_read, tries, n, body from early_filings order by cik`;

test("off by default; without a contact, under the SEC's pause, past the cap or out of time nothing is asked", async () => {
  assert.match(await run({}), /built, off: owner decision/);
  const dry = await earlyStatus(sql, NOW);
  assert.deepEqual([dry.on, dry.companies, dry.firstList.companies, dry.dueNow, dry.kept.rows], [false, 5, 1, 5, 0]);
  await setSwitch(sql, "filings-before-2019", true);
  assert.match(await run({ contact: false }), /no SEC contact header/);
  assert.match(await run({ cap: 1 }), /the step stops/);
  assert.match(await run({}, 1_000), /0 requests.*out of time/);
  assert.equal((await rowsOf()).length, 0);
});

test("the first list goes first; only the pages needed are read; an unread page marks the company; a refusal stops every SEC reader", async () => {
  const asked: string[] = [];
  const many: Array<[string, string, string]> = Array.from({ length: MOST_PAGES + 1 }, (_, i) => [NAME("43", i + 1), "2015-01-01", "2015-02-01"]);
  const lists: Record<string, unknown> = {
    "45": list([["8-K", "2019-05-01", "2019-05-01T08:00:00.000Z", "2.02,2.03"], ["10-Q", "2019-05-01", "2019-05-01T08:00:00.000Z"], ["4", "2019-06-03", "2019-06-03T23:00:00.000Z"]], [[NAME("45", 1), "2010-01-01", "2019-03-01"]]),
    "41": list([], [[NAME("41", 1), "2012-01-01", "2016-01-01"], [NAME("41", 2), "2009-01-01", "2011-12-31"]]),
    "42": list([]), "43": list([], many),
  };
  const deps = {
    list: async (c: string) => { const k = String(Number(c)); asked.push(k); if (k === "44") throw new SecRefused(429); return lists[k]; },
    page: async (n: string) => { asked.push(n); return n === NAME("41", 2) ? null : cols([["8-K", "2014-02-03", "2014-02-03T08:00:00.000Z", "1.01"], ["8-K", "2019-02-04", "2019-02-04T08:00:00.000Z", "5.02"]]); },
  };
  const said = await run(deps);
  assert.deepEqual(asked, ["45", NAME("45", 1), "41", NAME("41", 1), NAME("41", 2), "42", "43", "44"]);
  assert.match(said, /8 requests, 2 companies read in full, 6 days and kinds kept, 1 marked \(page not read\), 1 marked \(too many pages\), 6 of 7 times outside the SEC's hours, 1 left; the SEC refused \(429\)/);
  assert.equal(await secPausedAt(sql, NOW), NOW);
  assert.match(await run({}), /paused reads after a refusal/);
  const rows = await rowsOf();
  assert.deepEqual(rows.map((r) => [r.cik, r.why, r.n]), [["41", "page not read", 0], ["42", null, 0], ["43", "too many pages", 0], ["45", null, 6]]);
  assert.equal(rows[0].body, "", "what was read of a company not read in full is not kept");
  assert.deepEqual(E.unpack(rows[3].body).map(([d]) => d), ["2014-02-03", "2019-02-04", "2019-05-01", "2019-05-01", "2019-05-01", "2019-06-04"]);
  const s = await earlyStatus(sql, NOW);
  assert.deepEqual([s.readInFull, s.firstList.readInFull, s.secPaused, s.notReadInFull], [2, 1, true, { "page not read": 1, "too many pages": 1 }]);
});

test("the 2019 check: alike day for day passes, one filing more or less on either side does not", async () => {
  assert.deepEqual(await check2019(sql), { companiesWith2019: 3 - 1, notInTheStore: 2, compared: 0, alike: 0, daysAndKinds: { both: 0, packedOnly: 0, storedOnly: 0 }, matches: false });
  await keepFilings(sql, "45", list([["8-K", "2019-05-01", "2019-05-01T08:00:00.000Z", "2.02,2.03"], ["10-Q", "2019-05-01", "2019-05-01T08:00:00.000Z"], ["4", "2019-06-03", "2019-06-03T23:00:00.000Z"], ["8-K", "2019-02-04", "2019-02-04T08:00:00.000Z", "5.02"], ["10-K/A", "2019-03-01", "2019-03-01T08:00:00.000Z"]]));
  const good = await check2019(sql);
  assert.deepEqual([good.compared, good.alike, good.daysAndKinds, good.matches], [1, 1, { both: 5, packedOnly: 0, storedOnly: 0 }, true]);
  await keepFilings(sql, "45", list([["10-K", "2019-08-01", "2019-08-01T08:00:00.000Z"]]));
  const off = await check2019(sql);
  assert.deepEqual([off.alike, off.daysAndKinds.storedOnly, off.matches], [0, 1, false]);
});

test("rows kept on the late clock are read again, and until then are neither counted as read nor compared (earn3)", async () => {
  await sql`update early_filings set clock = 1, tries = 3 where cik = '45'`;
  const s = await earlyStatus(sql, NOW);
  assert.deepEqual([s.readAgainForTheClock, s.readInFull, s.firstList.readInFull, s.dueNow], [1, 1, 0, 2]);
  assert.equal((await check2019(sql)).companiesWith2019, 1);
  // Read again on the right clock: 16:30 the evening before is the next session, noon is its own day.
  const later = NOW + DAY + 1;
  await runEarlyFilings(sql, later + 30_000, { now: later, clock: () => later, contact: true, pace: async () => undefined, page: never,
    list: async (c: string) => (Number(c) === 45 ? list([["8-K", "2014-02-03", "2014-02-03T17:00:00.000Z", "2.02"], ["8-K", "2014-02-04", "2014-02-04T21:30:00.000Z", "8.01"]]) : null) });
  const [r] = await sql<{ clock: number; tries: number; body: string }>`select clock, tries, body from early_filings where cik = '45'`;
  assert.deepEqual([r.clock, r.tries, E.unpack(r.body)], [2, 1, [["2014-02-03", "earnings"], ["2014-02-05", "other-events"]]]);
  assert.equal((await earlyStatus(sql, NOW)).readAgainForTheClock, 0);
  await sql`delete from early_filings where cik = '44'`;
});

test("times on another clock mark the company: its days are not kept (earn3)", async () => {
  // Every half hour of the SEC's day, 6:00 to 21:30 New York in winter: as the SEC writes it, and as New York time called UTC.
  const at = (behind: number) => Array.from({ length: 32 }, (_, i): F => ["8-K", "2014-02-03", new Date(Date.parse("2014-02-03T06:00:00Z") + i * 1_800_000 + behind * 3_600_000).toISOString(), "2.02"]);
  const right: E.Hours = { timed: 0, outside: 0 }, wrong: E.Hours = { timed: 0, outside: 0 };
  E.readPage(cols(at(5)), right); E.readPage(cols(at(0)), wrong);
  assert.deepEqual([right, E.clockWrong(right), wrong, E.clockWrong(wrong)], [{ timed: 32, outside: 0 }, false, { timed: 32, outside: 10 }, true]);
  const later = NOW + DAY + 2;
  await sql`delete from early_filings where cik = '44'`;
  await runEarlyFilings(sql, later + 30_000, { now: later, clock: () => later, contact: true, pace: async () => undefined, page: never, list: async (c: string) => (Number(c) === 44 ? list(at(0)) : null) });
  const [r] = await sql<{ why: string; body: string }>`select why, body from early_filings where cik = '44'`;
  assert.deepEqual([r.why, r.body], [CLOCK_DOUBT, ""]);
  await sql`delete from early_filings where cik = '44'`;
});

test("a company not read in full is asked again after three days, not for ever; a run out of time inside a company writes nothing", async () => {
  let now = NOW + 2 * DAY, calls = 0;
  const at = (o: object) => runEarlyFilings(sql, now + 30_000, { now, clock: () => now, contact: true, pace: async () => undefined, list: never, page: never, ...o });
  const silent = { list: async (c: string) => (calls++, Number(c) === 44 ? list([]) : null) };
  await at(silent);
  assert.equal(calls, 1, "only the one never asked: 41 waits its three days");
  for (let i = 0; i < TRIES + 2; i++) { now += AGAIN_MS; await at(silent); }
  assert.equal((await rowsOf())[0].tries, TRIES);
  await sql`delete from early_filings where cik = '41'`;
  let t = now;
  const said = await runEarlyFilings(sql, now + 30_000, { now, clock: () => t, contact: true, pace: async () => undefined, list: async () => { t += 28_000; return list([], [[NAME("41", 1), "2012-01-01", "2016-01-01"]]); }, page: never });
  assert.match(said, /out of time/);
  assert.equal((await rowsOf()).some((r) => r.cik === "41"), false);
  await sql`delete from early_filings`;
  calls = 0;
  assert.match(await at({ list: async () => (calls++, null) }), /3 lists in a row did not answer/);
  assert.equal(calls, 3);
});

test("the step asks the SEC through the shared helper alone", () => {
  const code = readFileSync(new URL("./early.server.ts", import.meta.url), "utf8").replace(/^\s*\/\/.*$/gm, "");
  assert.doesNotMatch(code, /\bfetch\(/);
  assert.match(code, /secRequest\(`https:\/\/data\.sec\.gov\/submissions/);
});

test("a company refused with 403 is marked and waits, so the next run does not start with it and stop everything again", async () => {
  await sql`delete from kv where key = 'sec-refusal'`;
  await sql`delete from early_filings`;
  const asked: string[] = [];
  const deps = { list: async (c: string) => { const k = String(Number(c)); asked.push(k); if (k === "45") throw new SecRefused(403, "https://data.sec.gov/x", "Access Denied"); return list([]); }, page: async () => null };
  assert.match(await run(deps), /1 marked \(the SEC refused a page \(403\)\).*the SEC refused \(403\)/);
  assert.deepEqual(asked, ["45"]);
  assert.equal((await rowsOf()).find((r) => r.cik === "45")?.why, REFUSED);
  await sql`delete from kv where key = 'sec-refusal'`;
  asked.length = 0;
  await run(deps);
  assert.ok(asked.length > 0 && !asked.includes("45"), asked.join());
});

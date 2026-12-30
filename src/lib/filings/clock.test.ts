// The one reading of the SEC's clock (earn3). Every hour below is New York's, written here as the SEC writes it: UTC.
// node --experimental-strip-types --test src/lib/filings/clock.test.ts
import { migratedDb } from "../test-pglite.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { acceptedAt, insideEdgarHours, lateAcceptedSql, lateReading, outsideHoursSql, trueAccepted, trueAcceptedSql, turnedBack } from "./clock.ts";
import { CLEAN_EVERY, clockDry, clockMoves, clockState, runClock } from "./clock.server.ts";
import { entrySession } from "./define.ts";
import { acceptedAt as digestReading, reactionSession } from "../history/digest.ts";
import { newYorkNow } from "../nyse-calendar.ts";

const sql = await migratedDb();
const HOURS = ["06:00", "09:29", "09:31", "15:59", "16:01", "17:31", "21:59"];
// [day, hours New York is behind UTC, the session after it]: the Fridays and Mondays round both clock changes of 2026.
const DAYS: Array<[string, number, string]> = [["2026-03-06", 5, "2026-03-09"], ["2026-03-09", 4, "2026-03-10"], ["2026-10-30", 4, "2026-11-02"], ["2026-11-02", 5, "2026-11-03"]];
const minute = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3));
/** What the SEC's list says for a paper taken in at this New York day and hour. */
const secText = (day: string, h: string, behind: number) => new Date(Date.parse(`${day}T${h}:07Z`) + behind * 3_600_000).toISOString();

// ---------------------------------------------------------------- the stored rows
const acc = (n: number) => `0000000001-26-${String(n).padStart(6, "0")}`;
const papers = DAYS.flatMap(([day, behind], i) => HOURS.map((h, j) => ({ n: i * 10 + j, day, h, text: secText(day, h, behind) })));
/** A row as the old build wrote it: the late time, with or without the SEC's text. */
async function oldRow(n: number, day: string, text: string | null, form = "8-K", items = "2.02,9.01", at = text) {
  await sql`insert into sec_filings (cik, accession, form, filed, accepted_at, accepted_raw, items) values ('1', ${acc(n)}, ${form}, ${day}::date, ${lateReading(at)}::timestamptz, ${text}, ${items})`;
  await sql`insert into filing_queue (accession, cik, form, kind, filed, accepted_at, items, pass) values (${acc(n)}, '1', ${form}, 'pr', ${day}::date, ${lateReading(at)}::timestamptz, ${items}, 1)`;
}
for (const p of papers) await oldRow(p.n, p.day, p.text);
await oldRow(90, "2026-06-10", null, "10-Q", "", "2026-06-10T14:00:00.000Z");
// The queue holds a paper the stored list does not.
await sql`insert into filing_queue (accession, cik, form, kind, filed, accepted_at, pass) values (${acc(91)}, '1', '10-K', 'periodic', '2026-06-11', '2026-06-11T18:00:00Z', 1)`;
for (const n of [0, 1, 2, 91]) {
  const [q] = await sql<{ at: string }>`select accepted_at::text as at from filing_queue where accession = ${acc(n)}`;
  await sql`insert into filing_features (accession, version, cik, known_at, entry_session, f) values (${acc(n)}, 'fl1', '1', ${q.at}::timestamptz, ${entrySession(Date.parse(q.at))}::date, '{}')`;
  await sql`insert into filing_events (accession, arm, cik, accepted_at, entry_session) values (${acc(n)}, 'late_filing', '1', ${q.at}::timestamptz, ${entrySession(Date.parse(q.at))}::date)`;
}

test("the asked-for hours, on both sides of both clock changes: New York's day and minute, the news session and the next open", () => {
  for (const [day, behind, next] of DAYS) for (const h of HOURS) {
    const at = acceptedAt(secText(day, h, behind))!, ms = Date.parse(at), say = `${day} ${h}`;
    assert.deepEqual(newYorkNow(ms), { day, minute: minute(h) }, say);
    assert.equal(reactionSession(ms), minute(h) < 16 * 60 ? day : next, say);
    assert.equal(entrySession(ms), minute(h) < 9 * 60 + 30 ? day : next, say);
    assert.ok(insideEdgarHours(ms), say);
  }
});

test("what the old reading made of the same hours: never early, a session late from the middle of the day and before the open", () => {
  for (const [day, behind, next] of DAYS) for (const h of HOURS) {
    const text = secText(day, h, behind), late = lateReading(text)!, ms = Date.parse(late), say = `${day} ${h}`;
    assert.ok(ms > Date.parse(text), `${say}: later than the truth`);
    // A paper of the last evening hours reads as the next calendar day, the same next session.
    assert.equal(reactionSession(ms), h === "06:00" || h === "09:29" || h === "09:31" ? day : next, say);
    assert.equal(entrySession(ms), next, `${say}: a paper from before the open lost that day's open`);
    assert.equal(turnedBack(late), new Date(text).toISOString().replace(/\.\d+Z/, ".000Z"), `${say}: and back`);
  }
  assert.equal(reactionSession(Date.parse(lateReading(secText("2026-12-10", "11:01", 5))!)), "2026-12-11", "from 11:00 in winter the news session was missed too");
  assert.equal(reactionSession(Date.parse(lateReading(secText("2026-12-10", "10:59", 5))!)), "2026-12-10");
});

test("only a text that says it is UTC is read; nothing is guessed; every reader has the same one", () => {
  assert.equal(digestReading, acceptedAt);
  assert.equal(acceptedAt("2026-01-20T21:05:12Z"), "2026-01-20T21:05:12.000Z");
  for (const bad of ["", null, undefined, 5, "nonsense", "2026-01-20", "2026-01-20T21:05:12", "2026-01-20 21:05:12", "2026-01-20T16:05:12-05:00", "2026-02-30T10:00:00.000Z", "2026-01-20T25:00:00.000Z"]) assert.equal(acceptedAt(bad), null, String(bad));
  assert.equal(trueAccepted({ accepted_at: "2026-01-21T02:05:12Z", accepted_raw: null }), "2026-01-20T21:05:12.000Z", "no text: the stored time was never mended");
  assert.equal(trueAccepted({ accepted_at: null, accepted_raw: "" }), null);
});

const shown = async (t: string) => (await sql.query<{ accession: string; at: Date | null; late: Date; out: boolean }>(`select accession, ${trueAcceptedSql("x")} as at, ${lateAcceptedSql("x")} as late, ${outsideHoursSql("x")} as out from ${t} x order by accession`)).map((r) => ({ ...r, at: new Date(r.at!).toISOString(), late: new Date(r.late).toISOString() }));
const column = async (t: string) => (await sql.query<{ accession: string; at: Date }>(`select accession, accepted_at as at from ${t} order by accession`)).map((r) => [r.accession, new Date(r.at).toISOString()]);
const far = () => Date.now() + 600_000;
const cleaned: string[] = [];
const deps = { clean: async (t: string) => { cleaned.push(t); } };

test("what is shown is right, and what a running record reads is unchanged, before the mend, after it and after an undo", async () => {
  const before = { list: await shown("sec_filings"), queue: await shown("filing_queue"), column: await column("sec_filings") };
  for (const p of papers) {
    const r = before.list.find((x) => x.accession === acc(p.n))!;
    assert.deepEqual([r.at, r.late, r.out], [acceptedAt(p.text), lateReading(p.text), false], `${p.day} ${p.h}`);
  }
  const dry = await clockDry(sql);
  assert.deepEqual([dry.sec_filings.rows, dry.sec_filings.right, dry.sec_filings.toMend, dry.sec_filings.leftOutNoText, dry.sec_filings.formsLeftOut], [29, 0, 28, 1, ["10-Q"]]);
  assert.deepEqual([dry.filing_queue.rows, dry.filing_queue.toMend, dry.filing_queue.leftOutNoText, dry.filing_queue.formsLeftOut], [30, 28, 2, ["10-K", "10-Q"]]);
  assert.deepEqual([dry.filing_features.toMend, dry.filing_features.paperNotInTheStoredList], [3, 1]);
  assert.deepEqual(await column("sec_filings"), before.column, "a dry count writes nothing");

  const done = await runClock(sql, "mend", far(), deps);
  assert.deepEqual([done.done, done.changed], [true, { sec_filings: 28, filing_queue: 28, filing_features: 3, filing_events: 3 }]);
  assert.deepEqual(cleaned, ["sec_filings", "filing_queue", "filing_features", "filing_events"]);
  assert.deepEqual({ list: await shown("sec_filings"), queue: await shown("filing_queue") }, { list: before.list, queue: before.queue });
  const now = new Map((await column("sec_filings")) as Array<[string, string]>);
  for (const p of papers) assert.equal(now.get(acc(p.n)), acceptedAt(p.text));
  assert.equal(now.get(acc(90)), before.column.find((r) => r[0] === acc(90))![1], "no text: left as it was");
  const read = await sql<{ accession: string; e: string }>`select accession, entry_session::text as e from filing_features order by accession`;
  assert.deepEqual(read.map((r) => r.e), ["2026-03-06", "2026-03-06", "2026-03-09", "2026-06-12"], "06:00 and 09:29 enter that day; 09:31 the next; the paper without a text as before");

  const again = await runClock(sql, "mend", far(), { ...deps, again: true });
  assert.deepEqual([again.done, Object.values(again.changed).reduce((a, b) => a! + b!, 0)], [true, 0], "a second pass changes nothing");
  assert.match((await runClock(sql, "mend", far(), deps)).note, /already done/);

  const back = await runClock(sql, "undo", far(), deps);
  assert.equal(back.changed.sec_filings, 28);
  assert.deepEqual(await column("sec_filings"), before.column, "the column as it was");
  assert.deepEqual({ list: await shown("sec_filings"), queue: await shown("filing_queue") }, { list: before.list, queue: before.queue }, "and what is shown is still right");
});

test("a run stops for the time, the window and a table grown too much, and goes on from there", async () => {
  assert.match((await runClock(sql, "mend", Date.now() - 1, deps)).note, /time up/);
  assert.match((await runClock(sql, "mend", far(), { ...deps, open: () => false })).note, /window closed/);
  assert.match((await runClock(sql, "mend", far(), { ...deps, secStop: 1 })).note, /stopped: sec_filings/);
  assert.equal((await clockState(sql))!.changed.sec_filings, undefined);
  const stuck = await runClock(sql, "mend", far(), { clean: async () => { throw new Error("no lock"); }, cleanEvery: 1 });
  assert.match(stuck.note, /could not be cleared \(no lock\)/);
  assert.deepEqual([stuck.done, stuck.sinceClean, stuck.changed.sec_filings], [false, 28, 28], "what is mended stays, and the clearing is still owed");
  assert.equal((await runClock(sql, "mend", far(), deps)).done, true);
  assert.ok(CLEAN_EVERY >= 20_000);
});

test("the count of papers that change session: by kind, and only the hours that can", async () => {
  const m = await clockMoves(sql);
  // Of the seven hours: 15:59 lost its news session; 06:00 and 09:29 lost that day's open. Four days of each.
  assert.deepEqual(m.byKind, { earnings: { papers: 28, news: 4, open: 8 } });
  assert.deepEqual(m.byYear["2026"], { papers: 28, news: 4, open: 8 });
  assert.deepEqual(m.warnings.late_filing, { papers: 3, news: 0, open: 2 });
});

test("the events by day without a price, on the right clock and as they were read before", async () => {
  const { gunzipSync } = await import("node:zlib");
  const { daysPart } = await import("../catalysts5/export.server.ts");
  await sql`insert into securities (security_id, kind, name, exchange, cik, active, first_seen, last_seen) values ('US-1', 's', 'A Company', 'Q', '1', true, '2026-01-01', '2026-12-30')`;
  await sql`insert into security_ids (security_id, scheme, value, valid_from) values ('US-1', 'yahoo', 'ZZAA', '2019-01-01')`;
  await sql`insert into closes_daily (symbol, day, close, source) values ('ZZAA', '2026-03-06', 10, 't')`;
  const read = async (late: boolean) => {
    const b = JSON.parse(gunzipSync((await daysPart(sql, 0, late))!).toString("utf8")) as { clock: string; parts: number; symbols: Array<{ s: string; ev: Array<[number, string]> }> };
    assert.deepEqual([b.clock, b.parts, b.symbols.length, Object.keys(b.symbols[0])], [late ? "late" : "right", 1, 1, ["s", "ev", "f4"]]);
    return b.symbols[0].ev.filter(([, k]) => k === "earnings").map(([n]) => new Date(n * 86_400_000).toISOString().slice(0, 10)).sort();
  };
  const on = (days: string[], d: string) => days.filter((x) => x === d).length;
  const right = await read(false), late = await read(true);
  // Friday 6 March 2026: 06:00, 09:29, 09:31 and 15:59 belong to it; read late, 15:59 went to Monday.
  assert.deepEqual([right.length, on(right, "2026-03-06"), on(late, "2026-03-06")], [28, 4, 3]);
  assert.equal(await daysPart(sql, 1), null);
});

test("the plain lines: only on tests the correction names, no verdict in them, and none on a test that read the right clock", async () => {
  const N = await import("./clock-notes.ts"), { readFileSync } = await import("node:fs");
  const entries = JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")).entries as Array<{ id: string }>;
  const correction = JSON.stringify(entries.find((e) => e.id === N.CORRECTION_ID));
  for (const id of [...N.JUDGED, ...Object.keys(N.AGAIN), ...N.RUNNING]) {
    assert.ok(entries.some((e) => e.id === id) && correction.includes(id), id);
    assert.ok(N.clockNote(id)!.length < 370, id);
  }
  // earn4: where a test was asked again, the line gives the new answer and names a test that has been scored.
  const { verdictFor } = await import("../test-ledger.ts");
  for (const id of Object.keys(N.AGAIN)) {
    const by = N.askedAgain(id)!;
    assert.ok(entries.some((e) => e.id === by));
    assert.equal((await verdictFor(by, entries as never)).verdict, "did not pass", by);
    assert.equal((await verdictFor(id, entries as never)).verdict, "did not pass", "the first answer stands");
    assert.match(N.clockNote(id)!, /the answer is the same/);
  }
  assert.equal(N.askedAgain("toString"), null);
  for (const id of ["2026-12-28-buys5-filing-day-shift", "2026-12-07-pead-history", "toString"]) assert.equal(N.clockNote(id), null);
});

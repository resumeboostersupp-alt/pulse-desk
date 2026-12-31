// The filings reader end to end against an in-memory Postgres (PGlite) with every migration. No request is made: every
// SEC read is a fake answering SYNTHETIC papers (a made-up company, documented shapes).
//
//   node --experimental-strip-types --test src/lib/filings/reader.server.test.ts
import { closeAfter } from "../test-pglite.ts";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

const R = await import("./reader.server.ts");
const { SecRefused } = await import("../outside/sec-facts.ts");

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  const root = new URL("../../../migrations/", import.meta.url);
  for (const f of readdirSync(root).filter((n) => n.endsWith(".sql")).sort()) {
    try {
      await pg.exec(readFileSync(new URL(f, root), "utf8"));
    } catch {
      /* a migration PGlite cannot run (an extension) is skipped; the filings tables need none */
    }
  }
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

const SUBMISSIONS = {
  filings: {
    recent: {
      accessionNumber: ["0000001234-25-000010", "0000001234-25-000011", "0000001234-24-000005", "0000001234-25-000012"],
      form: ["10-K", "8-K", "10-K", "NT 10-Q"],
      filingDate: ["2025-02-20", "2025-02-20", "2024-02-21", "2025-05-12"],
      acceptanceDateTime: ["2025-02-20T16:31:00.000Z", "2025-02-20T16:05:00.000Z", "2024-02-21T17:00:00.000Z", "2025-05-12T16:00:00.000Z"],
      reportDate: ["2024-12-31", "2025-02-20", "2023-12-31", ""],
      items: ["", "2.02,9.01", "", ""],
      primaryDocument: ["acme-10k-2024.htm", "acme-8k.htm", "acme-10k-2023.htm", "nt.htm"],
    },
    files: [],
  },
};
const INDEX = `<table><tr><td>1</td><td>8-K</td><td><a href="/Archives/edgar/data/1234/000000123425000011/acme-8k.htm">acme-8k.htm</a></td><td>8-K</td><td>1</td></tr>
<tr><td>2</td><td>PRESS RELEASE</td><td><a href="/Archives/edgar/data/1234/000000123425000011/ex99-1.htm">ex99-1.htm</a></td><td>EX-99.1</td><td>1</td></tr></table>`;

function fakes(log: string[]) {
  return {
    force: true,
    pace: async () => undefined,
    json: async (url: string) => (log.push(url), url.includes("/submissions/CIK0000001234.json") ? SUBMISSIONS : null),
    text: async (url: string) => {
      log.push(url);
      if (url.endsWith("-index.htm")) return INDEX;
      if (url.endsWith("ex99-1.htm")) return "<p>Acme raised its full-year revenue guidance.</p>";
      if (url.endsWith(".htm")) return "<p>Item 1A. Risk Factors</p><p>Competition is intense.</p>";
      return null;
    },
  };
}

async function setup(): Promise<Sql> {
  const sql = await memoryDb();
  await sql`insert into securities (security_id, kind, name, cik, active, first_seen, last_seen) values ('US-ACME', 's', 'Acme', '0000001234', true, '2020-01-01', '2026-12-14')`;
  await sql`insert into security_ids (security_id, scheme, value, valid_from) values ('US-ACME', 'ticker', 'ACME', '2019-01-01')`;
  return sql;
}

const lines = (b: Buffer | undefined) => gunzipSync(b!).toString("utf8").trim().split("\n").map((l) => JSON.parse(l));

test("docs: lists first, then each filing's text in filing order; events carry no text; nothing outside sec.gov", async () => {
  const sql = await setup();
  const log: string[] = [];
  const run = await R.serveDocs(sql, { ...fakes(log), until: Date.now() + 20_000 });
  assert.equal(run.ran, true, run.why);
  const got = lines(run.body);
  assert.equal(got[0].summary, true);
  const docs = got.slice(1);
  assert.deepEqual(docs.map((d) => d.accession), ["0000001234-24-000005", "0000001234-25-000010", "0000001234-25-000011", "0000001234-25-000012"]);
  assert.equal(docs[0].symbol, "ACME");
  assert.match(docs[0].text, /Competition is intense/);
  assert.match(docs[2].text, /raised its full-year revenue guidance/, "the results 8-K serves its EX-99.1");
  assert.equal(docs[3].text, null, "a late notice is an event only");
  assert.ok(log.every((u) => /^https:\/\/(data|www)\.sec\.gov\//.test(u)));
  assert.equal(log.filter((u) => u.includes("-index.htm")).length, 1, "a 10-K's main paper needs no index read");
  const [kept] = await sql<{ n: number }>`select count(*)::int as n from sec_filings where cik = '1234'`;
  assert.ok(kept.n >= 2, "the filing history store keeps what the list read held");
  // A second call with nothing stored back: the company waits for the Actions job, nothing is served twice.
  const again = await R.serveDocs(sql, { ...fakes(log), until: Date.now() + 5_000 });
  assert.equal(lines(again.body).length, 1);
});

test("the room left is kept for new papers: the back years stop short of the cap (earn1, earn2)", async () => {
  const sql = await setup();
  await sql`insert into filing_companies (cik, symbol, lists1_at, pass1_done) values ('1234', 'ACME', now(), true)`;
  const log: string[] = [];
  const full = await R.serveDocs(sql, { ...fakes(log), until: Date.now() + 8_000, capBytes: R.NEW_PAPERS_ROOM_BYTES });
  assert.equal(log.length, 0);
  assert.match(JSON.stringify(lines(full.body)[0]), /back years wait/);
  await R.dropLease(sql);
  await R.serveDocs(sql, { ...fakes(log), until: Date.now() + 8_000 });
  assert.ok(log.length > 0, "with room, the older lists are read");
});

test("store: features merge per filing, events and changes land, docs close; a bad batch is refused", async () => {
  const sql = await setup();
  await R.serveDocs(sql, { ...fakes([]), until: Date.now() + 20_000 });
  assert.equal(R.cleanBatch({ version: "fl0" }), null);
  const b = R.cleanBatch({
    version: "fl1",
    docs: [{ accession: "0000001234-25-000010", status: "done" }, { accession: "nope", status: "done" }],
    features: [{ accession: "0000001234-25-000010", cik: "1234", entry_session: "2025-02-21", f: { sim_doc_yoy: 0.8, "bad key": 1 } }],
    sections: [{ accession: "0000001234-25-000010", section: "1A", words: 5, sentences: 1, sha: "x" }],
    changes: [{ accession: "0000001234-25-000010", section: "1A", prior: "0000001234-24-000005", shareNew: 0.2, added: ["a"], removed: [] }],
    events: [{ accession: "0000001234-25-000012", arm: "LATE", cik: "1234", entry_session: "2025-05-13", quote: null }, { accession: "0000001234-25-000012", arm: "MADE_UP", cik: "1234" }],
  })!;
  assert.equal(b.docs.length, 1);
  assert.equal(b.events.length, 1);
  assert.deepEqual(Object.keys(b.features[0].f), ["sim_doc_yoy"]);
  assert.deepEqual(await R.storeBatch(sql, b), { features: 1, sections: 1, changes: 1, events: 1, docs: 1 });
  await R.storeBatch(sql, R.cleanBatch({ version: "fl1", features: [{ accession: "0000001234-25-000010", cik: "1234", entry_session: null, f: { fscore: 7 } }] })!);
  const [f] = await sql<{ f: Record<string, number>; entry_session: unknown; known_at: unknown }>`select f, entry_session, known_at from filing_features where accession = '0000001234-25-000010'`;
  assert.deepEqual(f.f, { sim_doc_yoy: 0.8, fscore: 7 }, "text and figures merge");
  assert.ok(f.known_at, "known_at comes from the filing's acceptance");
  const part = await R.exportPart(sql, 0);
  const rows = gunzipSync(part!).toString().trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(rows[0].symbol, "ACME");
  const late = rows.find((r) => r.accession === "0000001234-25-000012");
  assert.ok(late, "a filing with only an event (a late notice) is exported too");
  assert.deepEqual(late.arms, ["LATE"]);
  assert.equal(late.entry_session, "2025-05-13");
  assert.equal(await R.exportPart(sql, 1), null);
  const st = await R.filingsStatus(sql, Date.now());
  assert.equal((st.companies as Record<string, number>).companies, 1);
});

test("a refusal writes the shared SEC pause, stops the call, and every later call is refused by the gate", async () => {
  const sql = await setup();
  const log: string[] = [];
  const run = await R.serveDocs(sql, { ...fakes(log), json: async () => { throw new SecRefused(403); }, until: Date.now() + 5_000 });
  assert.equal(run.refused, true);
  const [p] = await sql<{ value: { status: number } }>`select value from kv where key = 'sec-refusal'`;
  assert.equal(p.value.status, 403);
  const next = await R.serveDocs(sql, { ...fakes(log), until: Date.now() + 5_000 });
  assert.equal(next.ran, false);
  assert.match(next.why ?? "", /paused/);
  assert.equal(log.length, 0, "nothing was asked after the refusal");
});

test("a paper refused with 403 is set aside by name: the pause is written, and the next day goes on with the papers after it", async () => {
  const sql = await setup();
  const bad = "acme-10k-2023.htm", log: string[] = [], f = fakes(log);
  const text = async (url: string) => { if (url.endsWith(bad)) { log.push(url); throw new SecRefused(403, url, "Access Denied"); } return f.text(url); };
  const first = await R.serveDocs(sql, { ...f, text, until: Date.now() + 20_000 });
  assert.equal(first.refused, true);
  const [p] = await sql<{ value: { status: number; url: string; said: string } }>`select value from kv where key = 'sec-refusal'`;
  assert.equal(p.value.status, 403); assert.ok(p.value.url.endsWith(bad)); assert.equal(p.value.said, "Access Denied");
  const [q] = await sql<{ status: string; note: string }>`select status, note from filing_queue where accession = '0000001234-24-000005'`;
  assert.deepEqual([q.status, q.note], ["skip", R.REFUSED_NOTE]);
  await sql`delete from kv where key = 'sec-refusal'`;
  const next = await R.serveDocs(sql, { ...f, text, until: Date.now() + 20_000 });
  assert.equal(next.refused, false, next.stop);
  assert.equal(log.filter((u) => u.endsWith(bad)).length, 1, "the refused paper was asked for once");
  assert.ok(lines(next.body).some((d) => d.accession === "0000001234-25-000010"));
});

test("a limit (429) stops everything as before, and the paper keeps its place", async () => {
  const sql = await setup();
  const run = await R.serveDocs(sql, { ...fakes([]), text: async () => { throw new SecRefused(429); }, until: Date.now() + 20_000 });
  assert.equal(run.refused, true);
  const [q] = await sql<{ status: string }>`select status from filing_queue where accession = '0000001234-24-000005'`;
  assert.equal(q.status, "due");
});

test("the gate: outside the window, or with the switch off, nothing is asked", async () => {
  const sql = await setup();
  const at = Date.parse("2026-12-14T15:15:00Z");
  assert.equal(await R.gate(sql, at), "outside the database window");
  const inWindow = Date.parse("2026-12-14T15:03:00Z");
  assert.match((await R.gate(sql, inWindow)) ?? "", /off/);
});

test("facts: compact XBRL for companies whose lists are read, with their periodic filings", async () => {
  const sql = await setup();
  await R.serveDocs(sql, { ...fakes([]), until: Date.now() + 20_000 });
  const companyfacts = { facts: { "us-gaap": { Assets: { units: { USD: [{ end: "2024-12-31", val: 10, accn: "0000001234-25-000010", filed: "2025-02-20", form: "10-K" }] } } } } };
  const run = await R.serveFacts(sql, { force: true, pace: async () => undefined, json: async (u: string) => (u.includes("companyfacts/CIK0000001234.json") ? companyfacts : null), until: Date.now() + 10_000 });
  const got = lines(run.body);
  assert.equal(got.length, 2);
  assert.equal(got[1].cik, "1234");
  assert.deepEqual(got[1].compact.assets.Assets[0], ["", "2024-12-31", 10, "0000001234-25-000010", "2025-02-20"]);
  assert.deepEqual(got[1].filings.map((f: { accession: string }) => f.accession), ["0000001234-24-000005", "0000001234-25-000010"]);
});

test("facts (learn7): a company whose lists are not read yet has them read first, then its facts; the docs pass then skips the lists", async () => {
  const sql = await setup();
  const companyfacts = { facts: { "us-gaap": { Assets: { units: { USD: [{ end: "2024-12-31", val: 10, accn: "0000001234-25-000010", filed: "2025-02-20", form: "10-K" }] } } } } };
  const asked: string[] = [];
  const json = async (u: string) => (asked.push(u), u.includes("/submissions/CIK0000001234.json") ? SUBMISSIONS : u.includes("companyfacts/CIK0000001234.json") ? companyfacts : null);
  const run = await R.serveFacts(sql, { force: true, pace: async () => undefined, json, until: Date.now() + 10_000 });
  assert.deepEqual(asked, ["https://data.sec.gov/submissions/CIK0000001234.json", "https://data.sec.gov/api/xbrl/companyfacts/CIK0000001234.json"]);
  assert.equal(run.requests, 2);
  assert.match(run.stop, /lists read first for 1 companies/);
  const got = lines(run.body);
  assert.equal(got.length, 2);
  assert.deepEqual(got[1].filings.map((f: { accession: string }) => f.accession), ["0000001234-24-000005", "0000001234-25-000010"]);
  const [co] = await sql<{ listed: boolean; facts_status: string }>`select lists1_at is not null as listed, facts_status from filing_companies where cik = '1234'`;
  assert.deepEqual(co, { listed: true, facts_status: "ok" });
  // The docs pass reads no list again: its first request is a document.
  const log: string[] = [];
  await R.serveDocs(sql, { ...fakes(log), until: Date.now() + 20_000 });
  assert.ok(log.length > 0 && !log.some((u) => u.includes("/submissions/")), log.join(" "));
  // Facts are not read again inside 90 days; a company whose lists failed is never taken.
  const again = await R.serveFacts(sql, { force: true, pace: async () => undefined, json, until: Date.now() + 10_000 });
  assert.equal(again.requests, 0);
  await sql`insert into filing_companies (cik, symbol, pass1_done) values ('999', 'GONE', true)`;
  const none = await R.serveFacts(sql, { force: true, pace: async () => undefined, json, until: Date.now() + 10_000 });
  assert.equal(none.requests, 0);
  assert.equal(none.stop, "no company due");
});

test("facts (learn7): lists that cannot be read close the company as the docs pass would, with no facts request", async () => {
  const sql = await setup();
  const asked: string[] = [];
  const run = await R.serveFacts(sql, { force: true, pace: async () => undefined, json: async (u: string) => (asked.push(u), null), until: Date.now() + 10_000 });
  assert.deepEqual(asked, ["https://data.sec.gov/submissions/CIK0000001234.json"]);
  assert.equal(lines(run.body).length, 1);
  const [co] = await sql<{ pass1_done: boolean; facts_status: string }>`select pass1_done, facts_status from filing_companies where cik = '1234'`;
  assert.deepEqual(co, { pass1_done: true, facts_status: "none" });
});

test("the panel and the row flags read the store; the forward record writes events on their entry session", async () => {
  const sql = await setup();
  await R.serveDocs(sql, { ...fakes([]), until: Date.now() + 20_000 });
  await R.storeBatch(sql, R.cleanBatch({
    version: "fl1",
    features: [
      { accession: "0000001234-25-000010", cik: "1234", entry_session: "2025-02-21", f: { words_doc: 900, sim_doc_yoy: 0.7, sim_rf_yoy: 0.6 } },
      { accession: "0000001234-25-000011", cik: "1234", entry_session: "2025-02-21", f: { guidance: "RAISED" } },
    ],
    changes: [{ accession: "0000001234-25-000010", section: "1A", prior: "0000001234-24-000005", shareNew: 0.3, added: ["New tariffs could raise our costs."], removed: [] }],
    events: [{ accession: "0000001234-25-000012", arm: "LATE", cik: "1234", entry_session: "2025-05-13", quote: null }],
  })!);
  const { filingsView, filingFlags } = await import("./view.server.ts");
  const v = await filingsView(sql, "acme");
  assert.equal(v.status, "ok");
  assert.equal(v.papers[0].form, "10-K");
  assert.equal(v.papers[0].simDoc, 0.7);
  assert.equal(v.papers[0].changes[0].label, "Risk factors");
  assert.match(v.papers[0].url ?? "", /^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/1234\//);
  assert.ok(v.guidance); // the stored label is not sent to a page (earn6)
  assert.ok(!("cls" in v.guidance));
  assert.equal(v.verdicts.similarity, "not yet run");
  assert.equal((await filingsView(sql, "NOPE")).status, "unread");
  // the event is older than 365 days on the test's clock, so no row flag
  assert.deepEqual(await filingFlags(sql, ["ACME"]), {});
  const F = await import("./forward.server.ts");
  assert.equal(F.lastSessionOfMonth("2026-12-31"), true);
  assert.equal(F.lastSessionOfMonth("2026-12-30"), false);
  assert.equal(F.quintiles([["a", 1]]), null, "under 100 companies: no quintiles");
  const q = F.quintiles(Array.from({ length: 100 }, (_, i) => [`c${i}`, i] as [string, number]))!;
  assert.equal(q.get("c0"), 1);
  assert.equal(q.get("c99"), 5);
  // earn3: a paper of 08:00 New York with its column mended. This record goes on by the late reading (12:00, so the next
  // session) that its entry names; the export gives the right one.
  await sql`update filing_queue set accepted_raw = '2025-05-12T12:00:00.000Z', accepted_at = '2025-05-12T12:00:00Z' where accession = '0000001234-25-000012'`;
  assert.match(await F.writeForward(sql, Date.parse("2025-05-12T22:00:00Z")), /nothing decided on 2025-05-12/);
  // 2025-05-13 22:00 UTC = 18:00 New York, the LATE event's entry session
  assert.match(await F.writeForward(sql, Date.parse("2025-05-13T22:00:00Z")), /1 rows for 2025-05-13/);
  const [row] = await sql<{ subject: string; detail: { readings: { events: string[] }; registerId: string } }>`select subject, detail from estimates where kind = 'filings-fwd'`;
  assert.equal(row.subject, "ACME");
  assert.deepEqual(row.detail.readings.events, ["LATE"]);
  assert.equal(row.detail.registerId, "2026-12-14-filings-d1-forward");
  assert.match(await F.writeForward(sql, Date.parse("2025-05-13T22:00:00Z")), /0 rows/, "never written twice");
  // The second record: nothing before its first session; begun, the paper of 08:00 is entered that same morning, under a name of its own.
  const at = Date.parse("2025-05-12T22:00:00Z");
  assert.deepEqual([F.RIGHT.from, F.RIGHT.registerId], ["2026-12-31", "2026-12-30-earn-filings-readings-forward-right-clock"]);
  assert.equal(await F.writeForward(sql, at, F.RIGHT), "", "not before its first session");
  assert.match(await F.writeForward(sql, at, { ...F.RIGHT, from: "2025-05-12" }), /1 rows for 2025-05-12/);
  assert.match(await F.writeForward(sql, at, { ...F.RIGHT, from: "2025-05-12" }), /0 rows/, "never written twice");
  const kinds = await sql<{ kind: string; slot: string; reg: string }>`select kind, slot, detail->>'registerId' as reg from estimates where kind like 'filings-fwd%' order by kind`;
  assert.deepEqual(kinds.map((k) => [k.kind, k.slot, k.reg]), [["filings-fwd", "2025-05-13", F.FWD_REGISTER], ["filings-fwd-right", "2025-05-12", F.RIGHT.registerId]]);
  // The daily call: before the first session it says when the second begins; a second one that fails leaves the first as written.
  assert.deepEqual(await F.writeBoth(sql, Date.parse("2025-05-13T22:00:00Z")), { ok: true, note: "filings forward: 0 rows for 2025-05-13", right: "begins 2026-12-31" });
  let calls = 0;
  const failing = Object.assign(async () => [], { query: async () => { if (++calls > 2) throw new Error("the store said no"); return []; } }) as unknown as Parameters<typeof F.writeBoth>[0];
  const bad = await F.writeBoth(failing, Date.parse("2027-01-05T23:00:00Z"));
  assert.equal(bad.ok, false);
  assert.match(bad.note, /nothing decided on 2027-01-05/);
  assert.match(bad.right, /not written: the store said no/);
});

const COMPANYFACTS = { facts: { "us-gaap": { Assets: { units: { USD: [{ end: "2024-12-31", val: 10, accn: "0000001234-25-000010", filed: "2025-02-20", form: "10-K" }] } } } } };

test("facts (buys2): a list a week old is read again, and a new 10-Q brings the figures and the papers up to date", async () => {
  const sql = await setup();
  const asked: string[] = [];
  let list: unknown = SUBMISSIONS;
  const json = async (u: string) => (asked.push(u), u.includes("/submissions/") ? list : COMPANYFACTS);
  const call = () => R.serveFacts(sql, { force: true, pace: async () => undefined, json, until: Date.now() + 10_000 });
  await call();
  await sql`update filing_companies set pass1_done = true`;
  asked.length = 0;
  assert.equal((await call()).stop, "no company due", "a list under a week old is left alone");
  // a week on, nothing new filed: one request, no figures read
  await sql`update filing_companies set lists1_at = now() - interval '8 days'`;
  const quiet = await call();
  assert.deepEqual(asked, ["https://data.sec.gov/submissions/CIK0000001234.json"]);
  assert.equal(quiet.served, 0);
  assert.deepEqual((await sql<{ d: boolean }>`select pass1_done as d from filing_companies`)[0], { d: true });
  // a week on again, a new 10-Q: the list, then the figures, mapped to it
  const r = SUBMISSIONS.filings.recent;
  list = { filings: { recent: Object.fromEntries(Object.entries({ accessionNumber: "0000001234-25-000020", form: "10-Q", filingDate: "2025-08-05", acceptanceDateTime: "2025-08-05T16:31:00.000Z", reportDate: "2025-06-30", items: "", primaryDocument: "q.htm" }).map(([k, v]) => [k, [v, ...r[k as keyof typeof r]]])), files: [] } };
  await sql`update filing_companies set lists1_at = now() - interval '8 days'`;
  asked.length = 0;
  const run = await call();
  assert.equal(asked.length, 2);
  assert.match(run.stop, /lists read again for 1, 1 with a new 10-Q or 10-K/);
  assert.ok(lines(run.body)[1].filings.some((f: { accession: string }) => f.accession === "0000001234-25-000020"));
  assert.deepEqual((await sql<{ d: boolean }>`select pass1_done as d from filing_companies`)[0], { d: false }, "the docs pass takes the new paper");
  // a list that cannot be read is tried again in a week and closes nothing
  await sql`update filing_companies set lists1_at = now() - interval '8 days', pass1_done = true`;
  list = null;
  await call();
  assert.equal((await sql<{ s: string }>`select facts_status as s from filing_companies`)[0].s, "ok");
});

test("figures back to 2009 (buys2): off by default, the dry route asks nothing, and with the switch on one read a company fills the table", async () => {
  const sql = await setup();
  const { setSwitch } = await import("../history/switches.ts");
  const asked: string[] = [];
  const json = async (u: string) => (asked.push(u), u.includes("/submissions/") ? SUBMISSIONS : COMPANYFACTS);
  const call = () => R.serveFacts(sql, { force: true, pace: async () => undefined, json, until: Date.now() + 10_000 });
  assert.equal(lines((await call()).body)[1].history, undefined);
  asked.length = 0;
  const dry = await R.historyDry(sql);
  assert.deepEqual([dry.on, dry.requestsLeft, dry.companiesHeld, dry.halfHoursLeft], [false, 1, 0, 1]);
  assert.equal(asked.length, 0);
  const batch = () => R.cleanBatch({ version: "fl1", history: [{ cik: "0000001234", v: "fh1", rows: [["2025-02-20", "2024-12-31", null, [null, null, null, null, null, null, null, null, null, 1, 2, 3, 4]]] }, { cik: "5", v: "other", rows: [] }] })!;
  assert.equal(batch().history.length, 1);
  await R.storeBatch(sql, batch());
  assert.equal((await R.historyDry(sql)).companiesHeld, 0, "nothing is kept while the switch is off");
  await setSwitch(sql, "filings-history", true);
  const run = await call();
  assert.deepEqual(asked, ["https://data.sec.gov/api/xbrl/companyfacts/CIK0000001234.json"]);
  assert.equal(lines(run.body)[1].history, true);
  assert.equal((await R.storeBatch(sql, batch())).history, 1);
  const st = await R.historyDry(sql);
  assert.deepEqual([st.requestsLeft, st.companiesHeld, st.companyDays, st.from, st.readAgainLeft, st.companiesWithSales], [0, 1, 1, "2025-02-20", 1, 0]);
  const [row] = lines((await R.historyPart(sql, 0))!);
  assert.deepEqual([row.cik, row.symbol, row.v, row.rows[0][3][9]], ["1234", "ACME", "fh1", 1]);
  assert.equal(await R.historyPart(sql, 1), null);
});

test("sales by heading (buys10): companies kept without it are read once more, after all others, and never a third time", async () => {
  const sql = await setup();
  const { setSwitch } = await import("../history/switches.ts");
  await setSwitch(sql, "filings-history", true);
  const vals = Array.from({ length: 13 }, (_, i) => i);
  const old = [["2025-02-20", "2024-12-31", null, vals]], now = [["2025-02-20", "2024-12-31", null, vals, { Revenues: 5 }]];
  const cos = ["1", "2", "3", "4", "5"];
  await sql`delete from filing_companies`;
  await sql`update securities set active = false`; // the reader adds every active one
  for (const cik of cos) await sql`insert into filing_companies (cik, symbol, lists1_at, facts_at, facts_status, pass1_done) values (${cik}, ${`S${cik}`}, now() - interval '1 day', now(), 'ok', true)`;
  const keep = async (cik: string, rows: unknown) => R.storeBatch(sql, R.cleanBatch({ version: "fl1", history: [{ cik, v: "fh1", rows }] })!);
  await keep("1", old); await keep("2", [...old, ["2025-05-01", "2025-03-31", null, vals, {}]]); await keep("3", now);
  // 1 old, 2 a mix, 3 new, 4 and 5 not held
  const asked: string[] = [];
  const call = () => R.serveFacts(sql, { force: true, pace: async () => undefined, json: async (u: string) => (asked.push(u.replace(/.*CIK0*/, "").replace(".json", "")), u.includes("/submissions/") ? SUBMISSIONS : COMPANYFACTS), until: Date.now() + 10_000 });
  const first = lines((await call()).body);
  assert.deepEqual(asked, ["4", "5", "1", "2"], "those not held first, then one more read each; the full one is left alone");
  assert.ok(first.slice(1).every((l: { history?: boolean; sales?: object }) => l.history === true && typeof l.sales === "object"));
  const dry = await R.historyDry(sql);
  assert.deepEqual([dry.requestsLeft, dry.readAgainLeft, dry.companiesHeld, dry.companiesWithSales], [2, 2, 3, 1]);
  assert.ok(Number(dry.bytesWhenFull) > Number(dry.bytes));
  await keep("1", now); // read again
  await keep("2", []); // asked again and nothing usable came: the rows stay, and it is not asked a third time
  await keep("4", now); await keep("5", []); // nothing to keep: marked read
  const lens = async (sales?: boolean) => lines((await R.historyPart(sql, 0, sales))!).map((c: { rows: unknown[][] }) => c.rows.map((r) => r.length));
  assert.deepEqual(await lens(), [[4], [4, 4], [4], [4], []], "the study's export has the four values it was registered on");
  assert.deepEqual(await lens(true), [[5], [4, 5], [5], [5], []]);
  asked.length = 0;
  assert.equal((await call()).stop, "no company due");
  assert.deepEqual(asked, []);
  const rows = await sql<{ cik: string; version: string; days: number }>`select cik, version, days from filing_history order by cik`;
  assert.deepEqual(rows.map((r) => [r.cik, r.version, Number(r.days)]), [["1", "fh1+sales", 1], ["2", "fh1, asked twice", 2], ["3", "fh1+sales", 1], ["4", "fh1+sales", 1], ["5", "fh1+sales", 0]]);
  await sql`update filing_history set version = 'fh1' where cik in ('1', '3')`;
  await keep("1", old); // asked again and the same old rows came
  assert.equal((await sql<{ v: string }>`select version as v from filing_history where cik = '1'`)[0].v, "fh1, asked twice");
  await call();
  assert.deepEqual(asked, ["3"]);
  asked.length = 0;
  await setSwitch(sql, "filings-history", false);
  await sql`update filing_history set version = 'fh1'`;
  assert.equal((await call()).stop, "no company due", "the switch off, nothing is asked again");
});

test("sales by heading: a company whose list is a week old has its list read in turn and its figures at the end", async () => {
  const sql = await setup();
  const { setSwitch } = await import("../history/switches.ts");
  await setSwitch(sql, "filings-history", true);
  await sql`delete from filing_companies`;
  await sql`update securities set active = false`; // the reader adds every active one
  for (const [cik, ago] of [["1", 8], ["2", 1]] as const) await sql`insert into filing_companies (cik, symbol, lists1_at, facts_at, facts_status, pass1_done) values (${cik}, ${`S${cik}`}, now() - ${`${ago} days`}::interval, now(), 'ok', true)`;
  await R.storeBatch(sql, R.cleanBatch({ version: "fl1", history: [{ cik: "1", v: "fh1", rows: [["2025-02-20", "2024-12-31", null, Array.from({ length: 13 }, () => 1)]] }] })!);
  const asked: string[] = [];
  const call = () => R.serveFacts(sql, { force: true, pace: async () => undefined, json: async (u: string) => (asked.push(u.replace(/.*\//, "")), u.includes("/submissions/") ? null : COMPANYFACTS), until: Date.now() + 10_000 });
  await call();
  assert.deepEqual(asked, ["CIK0000000001.json", "CIK0000000002.json"], "the list, then the company never kept");
  await R.storeBatch(sql, R.cleanBatch({ version: "fl1", history: [{ cik: "2", v: "fh1", rows: [] }] })!);
  asked.length = 0;
  await call();
  assert.deepEqual(asked, ["CIK0000000001.json"], "its figures, once nothing else is due");
});

test("figures back to 2009 (buys10): a company with nothing to keep is marked read, so it is not asked for again every half hour", async () => {
  const sql = await setup();
  const { setSwitch } = await import("../history/switches.ts");
  const call = () => R.serveFacts(sql, { force: true, pace: async () => undefined, json: async (u: string) => (u.includes("/submissions/") ? SUBMISSIONS : COMPANYFACTS), until: Date.now() + 10_000 });
  await call();
  await setSwitch(sql, "filings-history", true);
  const send = (rows: unknown[]) => R.storeBatch(sql, R.cleanBatch({ version: "fl1", history: [{ cik: "0000001234", v: "fh1", rows }] })!);
  await send([]);
  assert.equal((await call()).stop, "no company due");
  const st = await R.historyDry(sql);
  assert.deepEqual([st.requestsLeft, st.companiesHeld, st.companiesWithNone, st.companyDays, st.from], [0, 0, 1, 0, null]);
  // figures that come later are kept, and an empty read never takes them away
  const row = ["2025-02-20", "2024-12-31", null, [null, null, null, null, null, null, null, null, null, 1, 2, 3, 4]];
  await send([row]);
  await send([]);
  assert.deepEqual([(await R.historyDry(sql)).companiesHeld, (await R.historyDry(sql)).companyDays], [1, 1]);
});

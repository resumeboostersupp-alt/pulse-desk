// The same-day reader end to end over an in-memory Postgres (PGlite) with every migration. No request is made: every
// SEC answer is a fake with SYNTHETIC papers of made-up companies.
import { closeAfter } from "../test-pglite.ts";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
const N = await import("./new.server.ts");
const R = await import("./reader.server.ts");
const { SecRefused } = await import("../outside/sec-facts.ts");
const { setSwitch } = await import("../history/switches.ts");

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  const root = new URL("../../../migrations/", import.meta.url);
  for (const f of readdirSync(root).filter((n) => n.endsWith(".sql")).sort()) {
    try {
      await pg.exec(readFileSync(new URL(f, root), "utf8"));
    } catch {
      /* a migration PGlite cannot run (an extension) is skipped; these tables need none */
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

// Tuesday 2026-02-24, 16:35 in New York: ACME filed its yearly report at 16:10; BOLT, whose back years are unread, a results release.
const NOW = Date.parse("2026-02-24T21:35:00Z"), EVENING = Date.parse("2026-02-25T03:05:00Z");
const K26 = "0000001234-26-000010", K25 = "0000001234-25-000010", PR = "0000005678-26-000003", MISSING = "0000005678-26-000099";
const subs = (rows: string[][]) => ({ filings: { recent: Object.fromEntries(["accessionNumber", "form", "filingDate", "acceptanceDateTime", "reportDate", "items", "primaryDocument"].map((k, i) => [k, rows.map((r) => r[i])])), files: [] } });
const ACME = subs([[K26, "10-K", "2026-02-24", "2026-02-24T21:10:00.000Z", "2025-12-31", "", "k26.htm"], [K25, "10-K", "2025-02-25", "2025-02-25T21:10:00.000Z", "2024-12-31", "", "k25.htm"]]);
const BOLT = subs([[PR, "8-K", "2026-02-24", "2026-02-24T21:20:00.000Z", "", "2.02,9.01", "r.htm"]]);
const item = (form: string, cik: string, acc: string) => `<item><edgar:xbrlFiling><edgar:formType>${form}</edgar:formType><edgar:cikNumber>${cik}</edgar:cikNumber><edgar:accessionNumber>${acc}</edgar:accessionNumber></edgar:xbrlFiling></item>`;
const FEED = `<rss>${item("10-K", "0000001234", K26)}${item("8-K", "0000005678", PR)}${item("8-K", "0000099999", "0000099999-26-000001")}</rss>`;
const INDEX = `<table><tr><td>2</td><td>PRESS RELEASE</td><td><a href="/Archives/edgar/data/5678/000000567826000003/ex99-1.htm">ex99-1.htm</a></td><td>EX-99.1</td><td>1</td></tr></table>`;
const line = (form: string, name: string, cik: string, acc: string) => `${form.padEnd(12)}${name.padEnd(62)}${cik.padEnd(12)}20260224    edgar/data/${cik}/${acc}.txt`;

function fakes(log: string[], over: Record<string, unknown> = {}) {
  return {
    force: true, now: NOW, pace: async () => undefined,
    json: async (u: string) => {
      log.push(u);
      if (u.includes("CIK0000001234")) return ACME;
      if (u.includes("CIK0000005678")) return BOLT;
      if (u.endsWith("daily-index/index.json")) return { directory: { item: [{ name: "2026/" }] } };
      if (u.endsWith("2026/index.json")) return { directory: { item: [{ name: "QTR1/" }] } };
      if (u.includes("/QTR1/")) return { directory: { item: [{ name: "form.20260223.idx" }, { name: "form.20260224.idx" }] } };
      return null;
    },
    text: async (u: string) => {
      log.push(u);
      if (u.endsWith("xbrlrss.all.xml")) return FEED;
      if (u.endsWith(".idx")) return [line("10-K", "ACME ROCKETS", "1234", K26), line("8-K", "BOLT FOODS", "5678", PR), line("8-K", "BOLT FOODS", "5678", MISSING)].join("\n");
      if (u.endsWith("-index.htm")) return INDEX;
      return "<p>Item 1A. Risk Factors</p><p>Competition is intense.</p>";
    },
    ...over,
  };
}
const lines = (b?: Uint8Array) => gunzipSync(b!).toString().trim().split("\n").map((l) => JSON.parse(l));

async function setup(): Promise<Sql> {
  const sql = await memoryDb();
  for (const [id, name, cik, t] of [["US-ACME", "Acme Rockets", "0000001234", "ACME"], ["US-BOLT", "Bolt Foods", "0000005678", "BOLT"]]) {
    await sql`insert into securities (security_id, kind, name, cik, active, first_seen, last_seen) values (${id}, 's', ${name}, ${cik}, true, '2020-01-01', '2026-02-24')`;
    await sql`insert into security_ids (security_id, scheme, value, valid_from) values (${id}, 'ticker', ${t}, '2019-01-01')`;
    await sql`insert into filing_companies (cik, symbol, pass1_done, lists1_at, facts_at, facts_status, first_seen) values (${cik.replace(/^0+/, "")}, ${t}, ${t === "ACME"}, '2026-02-20', '2026-02-20', 'ok', '2025-01-01')`;
  }
  await sql`insert into filing_queue (accession, cik, form, kind, filed, accepted_at, items, primary_doc, pass, status) values (${K25}, '1234', '10-K', 'periodic', '2025-02-25', '2025-02-26T02:10:00Z', '', 'k25.htm', 1, 'done')`;
  await sql`insert into filing_queue (accession, cik, form, kind, filed, accepted_at, items, primary_doc, pass, status) values ('0000005678-19-000001', '5678', '10-K', 'periodic', '2019-02-25', '2019-02-26T02:10:00Z', '', 'k19.htm', 1, 'due')`;
  return sql;
}

test("off by default: nothing is asked; the dry route asks nothing and says what it would", async () => {
  const sql = await setup(), log: string[] = [];
  const run = await N.serveNew(sql, { ...fakes(log), force: false });
  assert.equal(run.ran, false);
  assert.match(run.stop, /filings-new-on/);
  const dry = JSON.parse(JSON.stringify(await N.newDry(sql, NOW)));
  assert.equal(dry.on, false);
  assert.equal(dry.judged.level, "green");
  assert.equal(log.length, 0);
});

test("a new report comes the same half hour with last year's beside it; a company still being read gets its release early", async () => {
  const sql = await setup(), log: string[] = [];
  await sql`insert into kv (key, value) values (${N.STATE_KEY}, ${JSON.stringify({ lastDay: "2026-02-23" })}::jsonb)`;
  const run = await N.serveNew(sql, { ...fakes(log), until: Date.now() + 40_000 });
  const [head, ...docs] = lines(run.body);
  assert.deepEqual(docs.map((d) => [d.accession, !!d.compareOnly, !!d.early]), [[PR, false, true], [K25, true, false], [K26, false, false]]);
  assert.equal(head.left, 0);
  // feed 1, lists 2, the release's index page and paper 2, the report and last year's 2.
  assert.equal(run.requests, 7, JSON.stringify(log));
  assert.equal(log.length, 7);
  assert.ok(!log.some((u) => u.includes("99999") || u.includes("k19") || u.includes("cgi-bin")), "a company not carried, a back year or a barred folder is never asked for");
  const s = await N.readState(sql);
  assert.deepEqual(s.asked?.["2026-02-24"], { feed: 1, index: 0, lists: 2, papers: 3, lastYear: 1 });
  assert.equal(s.due?.length, 0);
  const cos = await sql<{ cik: string; again: boolean; done: boolean }>`select cik, facts_at is null as again, pass1_done as done from filing_companies order by cik`;
  assert.deepEqual(cos.map((c) => [c.cik, c.again, c.done]), [["1234", true, true], ["5678", false, false]], "a new report has the figures read again; the company's own order is left alone");
  const [old] = await sql<{ status: string }>`select status from filing_queue where accession = ${K25}`;
  assert.equal(old.status, "done", "last year's paper is not served as its own");

  // The job answers: the early release keeps its note, comes again in its turn, and counts as waiting until then.
  await R.storeBatch(sql, R.cleanBatch({ version: "fl1", docs: [{ accession: PR, status: "done", note: R.EARLY }, { accession: K26, status: "done" }] })!);
  const [first] = await sql<{ at: string }>`select done_at::text as at from filing_queue where accession = ${PR}`;
  assert.equal((await N.serveNew(sql, { ...fakes([]), until: Date.now() + 20_000 })).served, 0, "the same window again: nothing new");
  const turn = lines((await R.serveDocs(sql, { ...fakes([]), until: Date.now() + 20_000 })).body).slice(1);
  assert.deepEqual(turn.filter((d) => d.cik === "5678").map((d) => [d.accession, !!d.early]), [["0000005678-19-000001", false], [PR, false]]);
  await R.storeBatch(sql, R.cleanBatch({ version: "fl1", docs: [{ accession: PR, status: "done" }] })!);
  const [then] = await sql<{ at: string; note: string | null }>`select done_at::text as at, note from filing_queue where accession = ${PR}`;
  assert.deepEqual([then.at, then.note], [first.at, null], "the hour it was first read is kept");
});

test("the evening index closes gaps, and a paper that never comes turns the alarm red", async () => {
  const sql = await setup(), log: string[] = [];
  await sql`insert into kv (key, value) values (${N.STATE_KEY}, ${JSON.stringify({ lastDay: "2026-02-23" })}::jsonb)`;
  await setSwitch(sql, "filings-new", true);
  await sql`update kv set at = '2026-02-24T12:00:00Z' where key = 'filings-new-mode'`;
  await N.serveNew(sql, { ...fakes(log, { now: EVENING }), until: Date.now() + 40_000 });
  const s = await N.readState(sql);
  assert.equal(s.lastDay, "2026-02-24");
  assert.deepEqual([s.days?.["2026-02-24"].named, s.days?.["2026-02-24"].held], [3, 0]);
  assert.deepEqual(s.due?.map((d) => [d.a, d.t]), [[MISSING, 1]]);
  assert.deepEqual(log.filter((u) => u.includes("daily-index")).map((u) => u.split("daily-index/")[1]), ["index.json", "2026/index.json", "2026/QTR1/index.json", "2026/QTR1/form.20260224.idx"]);

  await sql`update sec_filings set first_seen = '2026-02-24T21:40:00Z'`;
  await sql`update filing_queue set first_seen = '2026-02-24T21:40:00Z', status = 'done', done_at = '2026-02-24T21:50:00Z' where accession in (${K26}, ${PR})`;
  const l = await N.lateness(sql, EVENING);
  assert.equal(l.listed.n, 2);
  assert.ok(Math.abs(l.listed.worst! - 0.5) < 1e-6, "16:10 to 16:40 New York, with the SEC's clock read as UTC");
  assert.equal(l.listed.which, "ACME 10-K");
  assert.ok(Math.abs(l.read.worst! - 40 / 60) < 1e-6);
  assert.deepEqual([l.gaps, l.outsideHours], [0, 0]);
  const next = await N.lateness(sql, EVENING + 25 * 3600_000);
  assert.deepEqual([next.gaps, next.gapNames], [1, ["company 5678 8-K"]]);
  N.forgetLateness();
  assert.equal((await N.newFilingsHealth(sql, EVENING + 25 * 3600_000)).level, "red");
});

test("a refusal writes the shared pause; a refused feed is not asked again until the switch is set again", async () => {
  const sql = await setup();
  const no = await N.serveNew(sql, { ...fakes([]), text: async () => { throw new SecRefused(403); }, until: Date.now() + 20_000 });
  assert.equal(no.refused, true);
  const [p] = await sql<{ value: { status: number } }>`select value from kv where key = 'sec-refusal'`;
  assert.equal(p.value.status, 403);
  await sql`delete from kv where key = 'sec-refusal'`;
  const log: string[] = [];
  await N.serveNew(sql, { ...fakes(log), until: Date.now() + 20_000 });
  assert.ok(!log.some((u) => u.includes("xbrlrss")));
});

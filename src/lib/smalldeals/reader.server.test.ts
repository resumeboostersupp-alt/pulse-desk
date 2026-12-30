// Small-company deals, the collector steps end to end against an in-memory Postgres (PGlite) with every migration.
// No request: every SEC read is a fake answering SYNTHETIC papers (made-up companies, documented shapes).
//
//   node --experimental-strip-types --test src/lib/smalldeals/reader.server.test.ts
import { closeAfter } from "../test-pglite.ts";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

const R = await import("./reader.server.ts");
const { setSwitch } = await import("../history/switches.ts");

async function memoryDb(): Promise<{ sql: Sql; skipped: string[] }> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  const root = new URL("../../../migrations/", import.meta.url);
  const skipped: string[] = [];
  for (const f of readdirSync(root).filter((n) => n.endsWith(".sql")).sort()) {
    try {
      await pg.exec(readFileSync(new URL(f, root), "utf8"));
    } catch {
      skipped.push(f);
    }
  }
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return { sql, skipped };
}
const { sql, skipped } = await memoryDb();
const kv = (key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
const LATER = () => Date.now() + 60_000;
// Monday 2026-12-14 12:00 New York: the newest complete index is Friday 2026-12-11.
const NOW = Date.parse("2026-12-14T17:00:00Z");

const IDX = (day: string) => `Form Type   Company Name   CIK   Date Filed  File Name
-----------------------------------------------------------------------
8-K              ACME WIDGETS INC                                              1234567     ${day.replace(/-/g, "")}    edgar/data/1234567/0001234567-26-000123.txt
8-K              BIGCAP CORP                                                   999         ${day.replace(/-/g, "")}    edgar/data/999/0000000999-26-000001.txt
10-Q             ACME WIDGETS INC                                              1234567     ${day.replace(/-/g, "")}    edgar/data/1234567/0001234567-26-000124.txt
D                ACME WIDGETS INC                                              1234567     ${day.replace(/-/g, "")}    edgar/data/1234567/0001234567-26-000125.txt
`;
const PAGE = (main: string, ex = "") => `<table><tr><td>1</td><td>main</td><td><a href="/Archives/x/${main}">${main}</a></td><td>${main.endsWith(".xml") ? "D" : "8-K"}</td><td>1</td></tr>${ex}</table>`;
const EX = `<tr><td>2</td><td>SECURITIES PURCHASE AGREEMENT</td><td><a href="/Archives/x/ex10-1.htm">ex10-1.htm</a></td><td>EX-10.1</td><td>1</td></tr>`;
const EIGHT_K = `<html><body><p>Item 1.01 Entry into a Material Definitive Agreement.</p><p>On December 11, 2026, the Company entered into a Securities Purchase Agreement with Bigco Industries, Inc., a Delaware corporation (the &#8220;Investor&#8221;), pursuant to which the Company agreed to issue and sell 4,000,000 shares of common stock at a price of $1.50 per share, for aggregate gross proceeds of $6.0 million. Concurrently, the parties entered into a Supply Agreement.</p><p>Item 3.02 Unregistered Sales of Equity Securities.</p><p>See Item 1.01.</p></body></html>`;
const FORM_D = `<edgarSubmission><primaryIssuer><entityName>ACME WIDGETS INC</entityName></primaryIssuer><offeringData><typesOfSecuritiesOffered><isEquityType>true</isEquityType></typesOfSecuritiesOffered><salesCompensationList><recipient><recipientName>Maxim Group LLC</recipientName></recipient></salesCompensationList><offeringSalesAmounts><totalOfferingAmount>2000000</totalOfferingAmount><totalAmountSold>2000000</totalAmountSold></offeringSalesAmounts></offeringData></edgarSubmission>`;
const SUBMISSIONS = { filings: { recent: { accessionNumber: ["0001234567-26-000123", "0001234567-26-000125"], filingDate: ["2026-12-11", "2026-12-11"], reportDate: ["", ""], acceptanceDateTime: ["2026-12-11T16:45:00.000Z", "2026-12-11T17:00:00.000Z"], form: ["8-K", "D"], items: ["1.01,3.02,9.01", ""], primaryDocument: ["acme-8k.htm", "primary_doc.xml"] } } };

/** The quarter's directory listing as EDGAR serves it (Archives directories answer index.json: directory.item[].name). */
const LISTING = (days: string[]) => JSON.stringify({ directory: { item: [...days.flatMap((d) => [`company.${d}.idx`, `form.${d}.idx`, `master.${d}.idx`]).map((name) => ({ "last-modified": "12/11/2026 10:01:12 PM", name, type: "file", href: name, size: "120 KB" })), { "last-modified": "12/11/2026 10:01:12 PM", name: "sitemap.quarterlyindex.xml", type: "file", href: "sitemap.quarterlyindex.xml", size: "4 KB" }], name: "daily-index/2026/QTR4/", "parent-dir": "../" } });

function fakeSec(log: string[]) {
  return async (url: string): Promise<string | null> => {
    log.push(url);
    if (url.endsWith("/daily-index/2026/QTR4/index.json")) return LISTING(["20261207", "20261208", "20261209", "20261210", "20261211"]);
    if (url.includes("/daily-index/")) return url.endsWith("form.20261211.idx") ? IDX("2026-12-11") : null;
    if (url.endsWith("0001234567-26-000123-index.htm")) return PAGE("acme-8k.htm", EX);
    if (url.endsWith("0001234567-26-000125-index.htm")) return PAGE("primary_doc.xml");
    if (url.endsWith("/acme-8k.htm")) return EIGHT_K;
    if (url.endsWith("/ex10-1.htm")) return "<p>The Investor agreed to a lock-up of 12 months.</p>";
    if (url.endsWith("/primary_doc.xml")) return FORM_D;
    return null;
  };
}

test("migration 0091 applies", () => {
  assert.ok(!skipped.includes("0091_small_deals.sql"), `skipped: ${skipped.join(", ")}`);
});

test("both SEC steps are OFF by default: no request, the owner's decision in words", async () => {
  const never = async () => assert.fail("asked the SEC while switched off");
  assert.match(await R.runSmallDeals(sql, LATER(), { contact: true, now: NOW, text: never, submissions: never }), /small deals: built, off: owner decision \(switch: \/api\/jobs\?mode=smalldeals-on\)/);
  assert.match(await R.runSmallDealsSample(sql, LATER(), { contact: true, now: NOW, text: never }), /small deals sample: built, off: owner decision/);
});

test("switched on: nothing without the contact header; nothing without the band stores", async () => {
  await setSwitch(sql, "smalldeals", true);
  assert.match(await R.runSmallDeals(sql, LATER(), { contact: false, now: NOW }), /not asked \(no SEC contact header set\)/);
  assert.match(await R.runSmallDeals(sql, LATER(), { contact: true, now: NOW, text: async () => assert.fail("asked") }), /wide list is not stored/);
});

test("the day's index: band deal forms queued (not the $40 stock, not the 10-Q); an 8-K and a Form D read and classified", async () => {
  await kv("under10-wide-view", { day: "2026-12-10", rows: [{ s: "ACME", p: 1.2, sec: "" }, { s: "BIGC", p: 40, sec: "Industrials" }] });
  await kv("sec-tickers", { at: NOW, map: { ACME: "1234567", BIGC: "999" } });
  await sql`insert into securities (security_id, kind, name, exchange, cik, first_seen, last_seen) values ('US-BIGC', 's', 'Bigco Industries, Inc.', 'N', '999', '2026-01-01', '2026-12-12')`;
  await sql`insert into security_ids (security_id, scheme, value, valid_from) values ('US-BIGC', 'ticker', 'BIGC', '2019-01-01')`;
  const log: string[] = [];
  const subs: string[] = [];
  const deps = { contact: true, now: NOW, text: fakeSec(log), submissions: async (c: string) => (subs.push(c), SUBMISSIONS), facts: async () => ({ sharesOut: 20_000_000, sharesAsOf: "2026-11-10", cash: 3_000_000, burnPerQuarter: 2_000_000 }) };
  // smalldeals-2: the daily index covers new days only (the first run starts at the newest, the 11th); the year before
  // comes from each band company's filing list (the backfill).
  let note = "";
  for (let i = 0; i < 3; i++) note = await R.runSmallDeals(sql, LATER(), deps);
  assert.equal(log.filter((u) => u.endsWith(".idx")).length, 1, "one index: the newest day");
  assert.match(log.find((u) => u.includes("20261211"))!, /daily-index\/2026\/QTR4\/form\.20261211\.idx$/);
  assert.ok(subs.length >= 1 && subs.length <= 2, `the band company's filing list: the backfill's read, and at most once more for the daily 8-K's items (${subs.length})`);
  const rows = await sql<{ accession: string; cls: string; confidence: string; counterparty: string; prior_close: number | null; benchmark: string; numbers: { dilution: number; runwayAdded: number; vsMarket: number; perks: Array<{ key: string }> } }>`select accession, cls, confidence, counterparty, prior_close, benchmark, numbers from small_deals order by accession`;
  assert.deepEqual(rows.map((r) => [r.accession, r.cls]), [["0001234567-26-000123", "strategic"], ["0001234567-26-000125", "financing"]]);
  const k = rows[0];
  assert.equal(k.counterparty, "Bigco Industries, Inc.");
  assert.equal(k.confidence, "firm");
  assert.equal(k.prior_close, 1.2);
  assert.equal(k.benchmark, "IWM", "no sector stored: IWM");
  assert.equal(k.numbers.dilution, 0.2);
  assert.equal(k.numbers.runwayAdded, 3);
  assert.ok(Math.abs(k.numbers.vsMarket - 0.25) < 1e-9);
  assert.ok(k.numbers.perks.some((p) => p.key === "lockup"), "the exhibit's lock-up is read");
  const [kept] = await sql<{ n: number }>`select count(*)::int as n from sec_filings where cik = '1234567'`;
  assert.equal(kept.n, 2, "the filing list read is kept in sec_filings too");
  assert.match(note, /queued/);
  const st = (await sql<{ value: { firstRunAt?: string; lastNote?: string; listed?: string[] } }>`select value from kv where key = 'smalldeals-state'`)[0].value;
  assert.ok(st.firstRunAt && st.lastNote && st.listed?.includes("1234567"), "the state says when it ran, what it said, which lists it read");
  // Nothing is read twice.
  const before = log.length;
  await R.runSmallDeals(sql, LATER(), deps);
  assert.equal(log.length, before, "no new index due and the queue is empty: no request");
});

test("a refusal pauses every SEC reader", async () => {
  await kv("smalldeals-state", { next: "2026-12-14", queue: [] });
  const { SecRefused } = await import("../outside/sec-facts.ts");
  const late = Date.parse("2026-12-15T05:00:00Z");
  assert.match(await R.runSmallDeals(sql, LATER(), { contact: true, now: late, text: async () => { throw new SecRefused(429); } }), /refused \(429\) at \/Archives\/edgar\/daily-index\//);
  assert.match(await R.runSmallDeals(sql, LATER(), { contact: true, now: late + 1000 }), /paused/);
  await sql`delete from kv where key = 'sec-refusal'`;
});

test("prices: the deal stocks' closes from the wide list, the funds from closes_daily; store reads only", async () => {
  await sql`insert into closes_daily (symbol, day, close) values ('IWM', '2026-12-10', 240.5), ('XLV', '2026-12-10', 140)`;
  assert.match(await R.runSmallDealPrices(sql, { now: NOW }), /3 new closes for 2026-12-10 \(1 deal stocks, 2 funds/);
  assert.match(await R.runSmallDealPrices(sql, { now: NOW }), /0 new closes/);
});

test("the sample: planned by stratum and accession hash; waits while too few lists are stored; split fixed by the last digit", async () => {
  await setSwitch(sql, "smalldeals-sample", true);
  assert.match(await R.runSmallDealsSample(sql, LATER(), { contact: true, now: NOW, text: async () => assert.fail("asked") }), /\d+ deals stored; the labelling set of 60 is drawn once 120 are \(waits for the backfill\)/);
  const rows = Array.from({ length: 300 }, (_, i) => ({ accession: `0000000001-26-${String(i).padStart(6, "0")}`, cik: "1", symbol: "X", form: i % 5 === 0 ? "D" : i % 7 === 0 ? "SCHEDULE 13D" : "8-K", items: ["3.02", "1.01", "1.01,3.02", "2.02"][i % 4], filed: "2026-06-01" }));
  const plan = R.planSample(rows);
  const by = (s: string) => plan.filter((p) => p.stratum === s).length;
  assert.deepEqual([by("8-K 3.02 only"), by("8-K 1.01 only"), by("8-K 1.01 and 3.02"), by("Form D"), by("Schedule 13D")].map((n) => n > 0), [true, true, true, true, true]);
  assert.ok(by("Form D") <= 50 && by("8-K 3.02 only") <= 60);
  assert.deepEqual(R.planSample(rows).map((p) => p.accession), plan.map((p) => p.accession), "the same plan every time");
  assert.deepEqual([R.splitOf("0000000001-26-000010"), R.splitOf("0000000001-26-000011")], ["dev", "heldout"]);
});

test("the JSON route's reads: counts by class and month with both switches; the sample as stored", async () => {
  const V = await import("./view.server.ts");
  const c = await V.loadCounts(sql);
  assert.equal(c.band, "$0.01 to $5, exchange-listed only");
  assert.deepEqual(c.byClass, { financing: 1, strategic: 1 });
  assert.deepEqual(c.switches.map((s) => s.name), ["Small-company deals", "Small-company deals labelling sample"]);
  await kv("smalldeals-sample", { items: [{ accession: "0000000001-26-000010", cik: "1", symbol: "X", form: "8-K", items: "3.02", filed: "2026-06-01", stratum: "8-K 3.02 only", split: "dev", docs: [], readAt: "2026-12-14T00:00:00Z" }] });
  const s = await V.loadSample(sql);
  assert.deepEqual([s.stored, s.items[0].split], [1, "dev"]);
});

test("6-K (owner decision 2b, read on): kept only when its papers name an equity term or an agreement", async () => {
  const { readTerms } = await import("./terms.ts");
  assert.equal(R.READ_6K, true);
  assert.equal(R.sixKDeal(readTerms("The Company announced its results for the half year ended June 30, 2026. Revenue rose 4%.")), false);
  assert.equal(R.sixKDeal(readTerms("On December 1, 2026, the Company entered into a securities purchase agreement with Example Holdings Ltd. for the sale of 2,000,000 ordinary shares at a price of $1.10 per share.")), true);
});

test("the tab's reads: stored deals as card rows, newest first; one company's deals; store only", async () => {
  const V = await import("./view.server.ts");
  const d = await V.loadDeals(sql);
  assert.equal(d.stored, 2);
  assert.equal(d.rows.length, 2);
  assert.ok(d.rows.every((r) => r.url?.startsWith("https://www.sec.gov/Archives/edgar/data/")));
  assert.deepEqual(new Set(d.rows.map((r) => r.list)), new Set(["strategic", "financing"]));
  assert.ok(d.rows[0].filed >= d.rows[1].filed);
  const one = await V.loadDealsFor(sql, d.rows[0].symbol);
  assert.ok(one.length >= 1 && one.every((r) => r.symbol === d.rows[0].symbol));
  assert.deepEqual(await V.loadDealsFor(sql, "NOPE"), []);
});

test("fix 2026-12-14: only days the quarter's listing names are asked; an unpublished day is skipped, never requested (EDGAR answers a missing Archives file with 403)", async () => {
  await sql`delete from kv where key in ('sec-refusal', 'smalldeals-state')`;
  await kv("smalldeals-state", { next: "2026-12-07", queue: [] });
  const { SecRefused } = await import("../outside/sec-facts.ts");
  const listed = ["20261208", "20261209", "20261210", "20261211"];
  const log: string[] = [];
  const text = async (u: string): Promise<string | null> => {
    log.push(u);
    if (u.endsWith("/daily-index/2026/QTR4/index.json")) return LISTING(listed);
    const day = /form\.(\d{8})\.idx$/.exec(u)?.[1];
    if (day) {
      if (!listed.includes(day)) throw new SecRefused(403);
      return "Form Type   Company Name   CIK   Date Filed  File Name\n";
    }
    return null;
  };
  const note = await R.runSmallDeals(sql, LATER(), { contact: true, now: NOW, text });
  assert.ok(!log.some((u) => u.endsWith("form.20261207.idx")), "the unlisted day is not asked");
  assert.ok(log.some((u) => u.endsWith("form.20261208.idx")), "the next listed day is read in the same run");
  assert.doesNotMatch(note, /refused/);
  assert.match(note, /no index published for 2026-12-07/);
  const [p] = await sql<{ n: number }>`select count(*)::int as n from kv where key = 'sec-refusal'`;
  assert.equal(p.n, 0, "no SEC pause");
  // A day the listing does not name yet, with nothing later listed: wait, ask nothing more than the listing.
  await kv("smalldeals-state", { next: "2026-12-14", queue: [] });
  const log2: string[] = [];
  const note2 = await R.runSmallDeals(sql, LATER(), { contact: true, now: Date.parse("2026-12-15T05:00:00Z"), text: async (u: string) => (log2.push(u), u.endsWith("index.json") ? LISTING(listed) : assert.fail(`asked ${u}`)) });
  assert.match(note2, /2026-12-14 not published yet/);
  assert.deepEqual(log2.map((u) => u.split("/").pop()), ["index.json"]);
});

test("smalldeals-2 backfill: a year of the stored filing lists, agreements first; a new-market press release kept as a partnership; a routine one checked, not kept", async () => {
  await sql`delete from kv where key in ('sec-refusal', 'smalldeals-state')`;
  await kv("smalldeals-state", { next: "2026-12-14", queue: [] });
  const F = (acc: string, form: string, filed: string, items: string, doc: string) => sql`insert into sec_filings (cik, accession, form, filed, items, primary_doc) values ('1234567', ${acc}, ${form}, ${filed}::date, ${items}, ${doc}) on conflict do nothing`;
  await F("0001234567-26-000201", "8-K", "2026-06-02", "7.01,9.01", "pr1.htm");
  await F("0001234567-26-000202", "8-K", "2026-05-02", "8.01", "pr2.htm");
  await F("0001234567-26-000203", "8-K", "2026-04-02", "2.02,9.01", "q.htm");
  await F("0001234567-25-000204", "8-K", "2025-10-02", "1.01", "old.htm");
  const PR = `<p>Item 7.01 Regulation FD Disclosure.</p><p>On June 2, 2026, the Company issued a press release announcing an exclusive distribution agreement with Nordic Health AB under which the Company will expand its presence into the Nordic region.</p>`;
  const DULL = `<p>Item 8.01 Other Events.</p><p>On May 2, 2026, the Company held its annual meeting of stockholders.</p>`;
  const log: string[] = [];
  const text = async (u: string): Promise<string | null> => {
    log.push(u);
    if (u.endsWith("index.json")) return LISTING(["20261211"]);
    if (u.endsWith("0001234567-26-000201-index.htm")) return PAGE("pr1.htm");
    if (u.endsWith("0001234567-26-000202-index.htm")) return PAGE("pr2.htm");
    if (u.endsWith("/pr1.htm")) return PR;
    if (u.endsWith("/pr2.htm")) return DULL;
    return null;
  };
  const note = await R.runSmallDeals(sql, LATER(), { contact: true, now: NOW, text, submissions: async () => null, facts: async () => null });
  assert.ok(!log.some((u) => u.includes("000203") || u.includes("000204")), "an earnings 8-K and one older than a year are not read");
  const [pr] = await sql<{ cls: string; confidence: string; reasons: string[]; numbers: { perks: Array<{ key: string; quote?: string }> } }>`select cls, confidence, reasons, numbers from small_deals where accession = '0001234567-26-000201'`;
  assert.equal(pr.cls, "commercial");
  assert.equal(pr.confidence, "possible");
  assert.ok(pr.numbers.perks.some((p) => p.key === "new-market" && /Nordic region/.test(p.quote ?? "")), "the new-market sentence is kept");
  const [chk] = await sql<{ why: string }>`select why from small_deal_checks where accession = '0001234567-26-000202'`;
  assert.equal(chk.why, "a press release with no deal named");
  assert.match(note, /2 read/);
  const again = log.length;
  await R.runSmallDeals(sql, LATER(), { contact: true, now: NOW, text, submissions: async () => null, facts: async () => null });
  assert.ok(!log.slice(again).some((u) => u.includes("00020")), "nothing checked is read twice");
});

test("pipeline2: past the sec_filings size cap the 12-month backfill asks and stores no list, says so, and starts again under it", async () => {
  await sql`delete from kv where key in ('sec-refusal', 'smalldeals-state', 'smalldeals-lease')`;
  await kv("smalldeals-state", { next: "2026-12-14", queue: [] });
  await kv("under10-wide-view", { day: "2026-12-10", rows: [{ s: "ACME", p: 1.2, sec: "" }, { s: "TINY", p: 2, sec: "" }] });
  await kv("sec-tickers", { at: NOW, map: { ACME: "1234567", TINY: "7777777" } });
  const subs: string[] = [];
  const deps = { contact: true, now: NOW, text: async (u: string) => (u.endsWith("index.json") ? LISTING(["20261211"]) : null), submissions: async (c: string) => (subs.push(c), null), facts: async () => null };
  const note = await R.runSmallDeals(sql, LATER(), { ...deps, filingsCapBytes: 1 });
  assert.deepEqual(subs, [], "no filing list asked past the cap");
  assert.match(note, /12-month backfill paused: the stored filing lists are \d+ MB, past the 0 MB cap: new lists paused \(stored rows kept/);
  assert.match(note, /1 company list not read/);
  const st = (await sql<{ value: { capPausedAt?: string | null; listed?: string[]; backfillDoneAt?: string | null } }>`select value from kv where key = 'smalldeals-state'`)[0].value;
  assert.ok(st.capPausedAt, "the pause is dated in the state");
  assert.ok(!st.listed?.includes("7777777"), "a list not read is not marked read");
  assert.ok(!st.backfillDoneAt, "a paused backfill is not done");
  await R.runSmallDeals(sql, LATER(), deps);
  assert.deepEqual(subs, ["0007777777"], "under the cap the list is asked again");
  const st2 = (await sql<{ value: { capPausedAt?: string | null } }>`select value from kv where key = 'smalldeals-state'`)[0].value;
  assert.equal(st2.capPausedAt, null);
  await kv("under10-wide-view", { day: "2026-12-10", rows: [{ s: "ACME", p: 1.2, sec: "" }, { s: "BIGC", p: 40, sec: "Industrials" }] });
  await kv("sec-tickers", { at: NOW, map: { ACME: "1234567", BIGC: "999" } });
});

test("smalldeals-3 job route: inside the write window only; one reader at a time; every other half hour once the backfill is done; a refusal said plainly", async () => {
  await sql`delete from kv where key in ('sec-refusal', 'smalldeals-state', 'smalldeals-lease')`;
  await kv("smalldeals-state", { next: "2026-12-14", queue: [] });
  const never = async () => assert.fail("asked the SEC");
  const outside = await R.runSmallDealsJob(sql, Date.parse("2026-12-15T05:15:00Z"), { contact: true, text: never, submissions: never });
  assert.deepEqual([outside.ran, outside.ok], [false, true]);
  assert.match(outside.note, /outside the database's write window/);
  // Another reader holds the lease: the job asks nothing.
  const inside = Date.parse("2026-12-15T05:02:00Z");
  await sql`insert into kv (key, value, at) values ('smalldeals-lease', ${JSON.stringify({ until: inside + 60_000 })}::jsonb, now()) on conflict (key) do update set value = excluded.value`;
  const held = await R.runSmallDealsJob(sql, inside, { contact: true, text: never, submissions: never });
  assert.match(held.note, /another small-deals read is running/);
  await sql`delete from kv where key = 'smalldeals-lease'`;
  const run = await R.runSmallDealsJob(sql, inside, { contact: true, text: async (u: string) => (u.endsWith("index.json") ? LISTING(["20261211"]) : null), submissions: async () => null, facts: async () => null });
  assert.equal(run.ran, true);
  assert.ok(run.summary.checked >= 1 && run.summary.since === "2025-12-15");
  assert.equal(run.summary.backfillDone, true, "nothing left in the year for the stored band: done");
  // Done: the next half hour (an odd one) is skipped, the one after runs.
  const odd = Date.parse("2026-12-15T05:32:00Z");
  assert.equal(Math.floor(odd / 1_800_000) % 2, 1);
  assert.match((await R.runSmallDealsJob(sql, odd, { contact: true, text: never, submissions: never })).note, /every other half hour/);
  // A refusal: ok false, refused true, the pause's end given.
  await kv("smalldeals-state", { next: "2026-12-14", queue: [] });
  const { SecRefused } = await import("../outside/sec-facts.ts");
  const bad = await R.runSmallDealsJob(sql, Date.parse("2026-12-15T06:02:00Z"), { contact: true, text: async () => { throw new SecRefused(403); }, submissions: async () => null, facts: async () => null });
  assert.deepEqual([bad.ok, bad.summary.refused], [false, true]);
  assert.match(bad.note, /every SEC reader paused for a day/);
  assert.ok(bad.summary.pauseLifts);
  await sql`delete from kv where key in ('sec-refusal', 'smalldeals-lease')`;
});

test("audit32: a paper the SEC refuses is set aside, so it does not stop the queue again at the next run", async () => {
  await sql`delete from kv where key in ('sec-refusal', 'smalldeals-state', 'smalldeals-lease')`;
  await sql`delete from small_deals where accession like '0001234567-26-00099%'`;
  const { SecRefused } = await import("../outside/sec-facts.ts");
  const q = (n: number) => ({ cik: "1234567", accession: `0001234567-26-00099${n}`, form: "D", filed: "2026-12-11", symbol: "ACME" });
  await kv("smalldeals-state", { next: "2026-12-15", queue: [q(1), q(2)], listed: ["1234567"] });
  const asked: string[] = [];
  const deps = { contact: true, pace: async () => undefined, maxFilings: 1, maxLists: 0, submissions: async () => null, facts: async () => null, text: async (u: string) => { asked.push(u); if (u.includes("00099")) throw new SecRefused(403); return null; } } as unknown as Parameters<typeof R.runSmallDeals>[2];
  assert.match(await R.runSmallDeals(sql, LATER(), { ...deps, now: NOW }), /refused \(403\).*set aside/);
  const [c] = await sql<{ why: string }>`select why from small_deal_checks where accession = ${q(1).accession}`;
  assert.equal(c.why, R.REFUSED_WHY);
  const [st] = await sql<{ value: { queue: Array<{ accession: string }> } }>`select value from kv where key = 'smalldeals-state'`;
  assert.deepEqual(st.value.queue.map((x) => x.accession), [q(2).accession]);
  await sql`delete from kv where key in ('sec-refusal', 'smalldeals-lease')`;
  await R.runSmallDeals(sql, LATER(), { ...deps, now: NOW });
  assert.ok(asked.some((u) => u.replace(/-/g, "").includes("000123456726000992")), "the second paper is asked next");
});

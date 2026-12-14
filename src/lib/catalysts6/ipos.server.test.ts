// The IPO step against an in-memory database with every migration applied and a fake SEC: the daily index walked from
// its cursor (only days the quarter's listing names), IPO forms kept for every filer, each filer's own list read once,
// IPOs told from later offerings, a 403 writing the shared SEC pause, and nothing asked while that pause stands.
//
//   node --experimental-strip-types --test src/lib/catalysts6/ipos.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";

aliasImports();
const { runIpos, loadIpoCompanies, STATE_KEY } = await import("./ipos.server.ts");
const { SecRefused } = await import("../outside/sec-facts.ts");

const NOW = Date.parse("2026-12-15T15:00:00Z");
const pad = (s: string, n: number) => s.padEnd(n, " ");
const line = (form: string, company: string, cik: string, day: string, acc: string) => `${pad(form, 12)}  ${pad(company, 60)}  ${pad(cik, 12)}  ${day.replace(/-/g, "")}  edgar/data/${cik}/${acc}.txt`;
const INDEX: Record<string, string> = {
  "2026-12-10": [line("S-1/A", "Nextco Inc", "3", "2026-12-10", "0000000003-26-000002"), line("8-K", "Oldco", "2", "2026-12-10", "0000000002-26-000009")].join("\n"),
  "2026-12-11": [line("424B4", "Newco Inc", "1", "2026-12-11", "0000000001-26-000001"), line("EFFECT", "Nextco Inc", "3", "2026-12-11", "9999999995-26-000001"), line("424B4", "Seasoned Corp", "4", "2026-12-11", "0000000004-26-000001")].join("\n"),
};
const listing = JSON.stringify({ directory: { item: Object.keys(INDEX).map((d) => ({ name: `form.${d.replace(/-/g, "")}.idx` })) } });
const sub = (name: string, tickers: string[], forms: Array<[string, string]>) => ({ name, tickers, exchanges: tickers.length ? ["Nasdaq"] : [], filings: { recent: { form: forms.map((f) => f[0]), filingDate: forms.map((f) => f[1]) } } });
const SUBS: Record<string, unknown> = {
  "0000000001": sub("Newco Inc", ["NEWC"], [["424B4", "2026-12-11"], ["S-1", "2026-10-01"]]),
  "0000000003": sub("Nextco Inc", [], [["EFFECT", "2026-12-11"], ["S-1/A", "2026-12-10"], ["S-1", "2026-11-01"]]),
  "0000000004": sub("Seasoned Corp", ["SEAS"], [["424B4", "2026-12-11"], ["S-1", "2026-11-20"], ["10-K", "2026-03-01"]]),
};

test("the step walks the index from its cursor, keeps IPO forms for every filer, and tells IPOs from later offerings", async () => {
  const sql = await migratedDb();
  await sql`insert into kv (key, value, at) values (${STATE_KEY}, ${JSON.stringify({ next: "2026-12-10" })}::jsonb, now())`;
  const asked: string[] = [];
  const deps = {
    now: NOW, contact: true, pace: async () => undefined,
    text: async (url: string) => { asked.push(url); if (url.endsWith("index.json")) return listing; const m = /form\.(\d{4})(\d{2})(\d{2})\.idx$/.exec(url); return m ? INDEX[`${m[1]}-${m[2]}-${m[3]}`] ?? null : null; },
    submissions: async (cik10: string) => { asked.push(cik10); return SUBS[cik10] ?? null; },
  };
  const note = await runIpos(sql, Date.now() + 60_000, deps);
  assert.match(note, /2 index days read/);
  assert.equal(asked.filter((u) => u.includes("api.nasdaq") || u.includes("nasdaq.com")).length, 0);
  assert.equal(asked.some((u) => u.includes("form.20261214")), false, "a day the listing does not name is never asked");
  const filings = await sql<{ form: string }>`select form from ipo_filings order by accession`;
  assert.deepEqual(filings.map((f) => f.form).sort(), ["424B4", "424B4", "EFFECT", "S-1/A"]);
  const got = await loadIpoCompanies(sql, "2026-12-15");
  assert.deepEqual(got.rows.map((r) => [r.cik, r.ticker, r.priced, r.effective]).sort(), [["1", "NEWC", "2026-12-11", null], ["3", null, null, "2026-12-11"]]);
  const seasoned = await sql<{ ipo: boolean; why: string }>`select ipo, why from ipo_companies where cik = '4'`;
  assert.equal(seasoned[0].ipo, false);
  assert.match(seasoned[0].why, /annual report/);
  // A second pass asks no filer twice.
  asked.length = 0;
  await runIpos(sql, Date.now() + 60_000, deps);
  assert.equal(asked.filter((u) => /^\d{10}$/.test(u)).length, 0);
});

test("a 403 writes the shared SEC pause, and nothing is asked while it stands", async () => {
  const sql = await migratedDb();
  let n = 0;
  const deps = { now: NOW, contact: true, pace: async () => undefined, text: async () => { n++; throw new SecRefused(403); }, submissions: async () => null };
  const note = await runIpos(sql, Date.now() + 60_000, deps);
  assert.match(note, /answered 403/);
  const again = await runIpos(sql, Date.now() + 60_000, deps);
  assert.match(again, /paused/);
  assert.equal(n, 1);
});

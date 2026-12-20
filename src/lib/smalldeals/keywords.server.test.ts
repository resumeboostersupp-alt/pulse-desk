// Small-company deals, keyword discovery against an in-memory Postgres (PGlite) with every migration (owneryes,
// 2026-12-14). No request anywhere: a fake fetch answers for the SEC's full-text search; SYNTHETIC filings, headlines
// and made-up symbols.
//   node --experimental-strip-types --test src/lib/smalldeals/keywords.server.test.ts
import { closeAfter } from "../test-pglite.ts";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

process.env.SEC_CONTACT = "Test reader test@example.com";
const K = await import("./keywords.server.ts");

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  const root = new URL("../../../migrations/", import.meta.url);
  for (const f of readdirSync(root).filter((n) => n.endsWith(".sql")).sort()) {
    try {
      await pg.exec(readFileSync(new URL(f, root), "utf8"));
    } catch {
      // a migration PGlite cannot run (extensions); the tables used here do not depend on it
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

const NOW = Date.parse("2026-12-14T15:05:00Z");

async function seeded(): Promise<Sql> {
  const sql = await memoryDb();
  const kv = (key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  await kv("under10-wide-view", { day: "2026-12-12", rows: [
    { s: "ZEXA", n: "Zeta Example Robotics, Inc. Common Stock", p: 1.5, sec: "Technology" },
    { s: "QQRB", n: "Quill Quarry Biotech Corp. Common Stock", p: 3.2, sec: "" },
    { s: "BIGX", n: "Bigger Example Holdings Inc. Common Stock", p: 40, sec: "" },
  ] });
  await kv("sec-tickers", { map: { ZEXA: "0000001234", QQRB: "0000005678", BIGX: "0000009999" } });
  const news = (id: string, source: string, title: string, tickers: string[], at = "2026-12-12T13:00:00Z") =>
    sql`insert into news_items (id, source, lane, url, title, title_norm, snippet, published, fetched, tickers, cluster) values (${id}, ${source}, 'press', ${`https://news.test/${id}`}, ${title}, ${title.toLowerCase()}, '', ${at}::timestamptz, ${at}::timestamptz, ${tickers}::text[], ${id})`;
  await news("n1", "prnewswire", "Zeta Example Robotics announces strategic partnership with a parcel carrier", []);
  await news("n2", "globenewswire", "Quill Quarry Biotech enters joint venture", ["QQRB"]);
  await news("n3", "prnewswire", "Bigger Example Holdings signs license agreement", ["BIGX"]);
  return sql;
}

const eftsPage = (hits: Array<{ adsh: string; cik: string; name: string; date: string; form: string; items?: string[] }>, total = hits.length) => ({
  hits: { total: { value: total }, hits: hits.map((h) => ({ _source: { adsh: h.adsh, ciks: [h.cik], display_names: [h.name], file_date: h.date, form: h.form, root_forms: [h.form], items: h.items ?? [] } })) },
});

function fakeSec(answer: (url: string) => { status: number; body?: unknown }) {
  const asked: string[] = [];
  const fetchImpl = (async (url: string) => {
    asked.push(String(url));
    const a = answer(String(url));
    return new Response(a.body === undefined ? "" : JSON.stringify(a.body), { status: a.status, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return { asked, fetchImpl };
}

test("the path stops on the SEC pause: no full-text search is asked, and the news scan still runs", async () => {
  const sql = await seeded();
  await sql`insert into kv (key, value, at) values ('sec-refusal', ${JSON.stringify({ at: NOW - 3_600_000, status: 429 })}::jsonb, now())`;
  const sec = fakeSec(() => ({ status: 200, body: eftsPage([]) }));
  const r = await K.runKeywordJob(sql, NOW, { fetchImpl: sec.fetchImpl, pace: async () => undefined, clock: () => NOW, until: NOW + 40_000 });
  assert.equal(sec.asked.length, 0);
  assert.match(r.note, /paused/);
  assert.match(r.note, /starts by itself/);
  const leads = await sql<{ id: string; kind: string; symbol: string; phrase: string; source: string }>`select id, kind, symbol, phrase, source from small_deal_leads order by id`;
  // GlobeNewswire is a refused source: its stored headline is never used. BIGX is outside the band.
  assert.deepEqual(leads, [{ id: "n:n1", kind: "news", symbol: "ZEXA", phrase: "strategic partnership", source: "prnewswire" }]);
});

test("once the pause has lifted it starts by itself: pages asked newest month first, hits joined to the band, a cursor kept", async () => {
  const sql = await seeded();
  await sql`insert into kv (key, value, at) values ('sec-refusal', ${JSON.stringify({ at: NOW - 25 * 3_600_000, status: 429 })}::jsonb, now())`;
  const sec = fakeSec((url) => {
    const u = new URL(url);
    if (u.searchParams.get("q") === '"strategic investment"' && u.searchParams.get("startdt") === "2026-12-01" && !u.searchParams.get("from"))
      return { status: 200, body: eftsPage([
        { adsh: "0000001234-26-000010", cik: "0000001234", name: "Zeta Example Robotics, Inc.  (ZEXA)  (CIK 0000001234)", date: "2026-12-10", form: "8-K", items: ["1.01", "3.02"] },
        { adsh: "0000009999-26-000001", cik: "0000009999", name: "Bigger Example Holdings Inc.  (BIGX)  (CIK 0000009999)", date: "2026-12-09", form: "8-K" },
      ], 150) };
    return { status: 200, body: eftsPage([]) };
  });
  const r = await K.runKeywordJob(sql, NOW, { fetchImpl: sec.fetchImpl, pace: async () => undefined, clock: () => NOW, until: NOW + 40_000, maxRequests: 3 });
  assert.equal(sec.asked.length, 3);
  assert.ok(sec.asked.every((u) => u.startsWith("https://efts.sec.gov/LATEST/search-index?")));
  assert.equal(new URL(sec.asked[1]).searchParams.get("from"), "100");
  const f = await sql<{ id: string; symbol: string; accession: string; form: string; items: string; joined_by: string; url: string }>`select id, symbol, accession, form, items, joined_by, url from small_deal_leads where kind = 'filing'`;
  assert.deepEqual(f.map((x) => [x.id, x.symbol, x.accession, x.form, x.items, x.joined_by]), [["f:0000001234-26-000010", "ZEXA", "0000001234-26-000010", "8-K", "1.01,3.02", "cik"]]);
  assert.match(f[0].url, /^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/1234\//);
  assert.match(r.note, /1 band filing/);
  const [st] = await sql<{ value: { done?: Record<string, string> } }>`select value from kv where key = ${K.KEYWORD_STATE_KEY}`;
  assert.equal(st.value.done?.["strategic investment|2026-12-01"], "2026-12-14");
});

test("a 403 from the SEC writes the shared pause and stops at once", async () => {
  const sql = await seeded();
  const sec = fakeSec(() => ({ status: 403 }));
  const r = await K.runKeywordJob(sql, NOW, { fetchImpl: sec.fetchImpl, pace: async () => undefined, clock: () => NOW, until: NOW + 40_000, maxRequests: 5 });
  assert.equal(sec.asked.length, 1);
  assert.match(r.note, /refused \(403\)/);
  const [p] = await sql<{ value: { at: number; status: number } }>`select value from kv where key = 'sec-refusal'`;
  assert.equal(p.value.status, 403);
});

test("the reader's queue takes filing leads newest first, marked as found by keyword; the news row gives way to the filing row", async () => {
  const sql = await seeded();
  const lead = (id: string, day: string, form: string, symbol = "ZEXA") =>
    sql`insert into small_deal_leads (id, kind, symbol, cik, accession, form, day, phrase, url, source, items) values (${`f:${id}`}, 'filing', ${symbol}, '1234', ${id}, ${form}, ${day}::date, 'strategic investment', ${`https://www.sec.gov/${id}`}, 'sec-efts', '1.01')`;
  await lead("acc-old", "2026-10-01", "8-K");
  await lead("acc-new", "2026-12-11", "8-K");
  await lead("acc-s1", "2026-12-12", "S-1");
  await K.runKeywordJob(sql, NOW, { fetchImpl: fakeSec(() => ({ status: 403 })).fetchImpl, pace: async () => undefined, clock: () => NOW, until: NOW + 40_000, maxRequests: 0 });
  const q = await K.leadQueue(sql, 10);
  assert.deepEqual(q.map((x) => [x.accession, x.foundBy, x.items]), [["acc-new", "keyword", "1.01"], ["acc-old", "keyword", "1.01"]]);
  // The news item of 12-12 for ZEXA is backed by the 12-11 filing (a day before counts).
  const v = await K.loadLeads(sql);
  assert.equal(v.counts.newsHits, 1);
  assert.equal(v.counts.keywordHits, 3);
  assert.equal(v.awaiting.length, 0);
  assert.equal(v.replaced, 1);
  // Once the reader stores the deal, it counts as confirmed.
  await sql`insert into small_deals (accession, symbol, cik, form, filed, items, cls, confidence, rules, found_by) values ('acc-new', 'ZEXA', '1234', '8-K', '2026-12-11', '1.01', 'strategic', 'possible', 'smalldeals-rules-1', 'keyword')`;
  const v2 = await K.loadLeads(sql);
  assert.equal(v2.counts.filingsConfirmed, 1);
  assert.equal(v2.phraseByAccession["acc-new"], "strategic investment");
  assert.deepEqual((await K.leadQueue(sql, 10)).map((x) => x.accession), ["acc-old"]);
});

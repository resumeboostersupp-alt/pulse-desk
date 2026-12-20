// Small-company deals, companies' own newsrooms against an in-memory Postgres (PGlite) with every migration (owneryes,
// 2026-12-14). No request anywhere: a fake fetch plays the company sites. SYNTHETIC sites, releases and symbols.
//   node --experimental-strip-types --test src/lib/smalldeals/newsrooms.server.test.ts
import { closeAfter } from "../test-pglite.ts";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

const N = await import("./newsrooms.server.ts");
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
    { s: "ZEXA", n: "Zeta Example Robotics, Inc. Common Stock", p: 1.5 },
    { s: "QQRB", n: "Quill Quarry Biotech Corp. Common Stock", p: 3.2 },
    { s: "BIGX", n: "Bigger Example Holdings Inc. Common Stock", p: 40 },
  ] });
  await kv("sec-tickers", { map: { ZEXA: "0000001234", QQRB: "0000005678", BIGX: "0000009999" } });
  return sql;
}

const FEED = `<rss><channel>
<item><title>Zeta Example Robotics secures $45M strategic investment from Northwind Power</title><link>https://www.zeta.example/news/strategic-investment</link><pubDate>Tue, 09 Dec 2026 07:00:00 GMT</pubDate><description>Written for this test.</description></item>
<item><title>Zeta Example Robotics reports results</title><link>https://www.zeta.example/news/results</link><pubDate>Tue, 02 Dec 2026 07:00:00 GMT</pubDate></item>
</channel></rss>`;

function fakeWeb(pages: Record<string, { status: number; body?: string }>) {
  const asked: string[] = [];
  const fetchImpl = (async (url: string) => {
    asked.push(String(url));
    const p = pages[String(url)] ?? { status: 404, body: "" };
    return new Response(p.body ?? "", { status: p.status, headers: { "content-type": "text/html" } });
  }) as typeof fetch;
  return { asked, fetchImpl };
}

const deps = (f: typeof fetch) => ({ fetchImpl: f, clock: () => NOW, sleep: async () => undefined, until: NOW + 40_000 });

test("a company site from its SEC record is noted; outside the band nothing is asked", async () => {
  const sql = await seeded();
  await N.noteSite(sql, "1234", N.siteFromSubmissions({ website: "www.zeta.example" }), "sec");
  await N.noteSite(sql, "9999", "https://www.bigger.example/", "sec");
  await N.noteSite(sql, "1234", "https://other.example/", "release");
  const rows = await sql<{ cik: string; site: string; site_from: string }>`select cik, site, site_from from company_newsrooms order by cik`;
  assert.deepEqual(rows, [{ cik: "1234", site: "https://www.zeta.example/", site_from: "sec" }, { cik: "9999", site: "https://www.bigger.example/", site_from: "sec" }]);
  const web = fakeWeb({});
  await N.runNewsroomJob(sql, NOW, { ...deps(web.fetchImpl), maxDiscover: 5 });
  assert.ok(web.asked.every((u) => !u.includes("bigger.example")), web.asked.join(" "));
});

test("discovery reads robots.txt, finds the feed on the home page; the read stores the deal release as a news row", async () => {
  const sql = await seeded();
  await N.noteSite(sql, "1234", "https://www.zeta.example/", "sec");
  const web = fakeWeb({
    "https://www.zeta.example/robots.txt": { status: 200, body: "User-agent: *\nDisallow: /admin" },
    "https://www.zeta.example/": { status: 200, body: `<link rel="alternate" type="application/rss+xml" href="/news/rss">` },
    "https://www.zeta.example/news/rss": { status: 200, body: FEED },
  });
  const r = await N.runNewsroomJob(sql, NOW, deps(web.fetchImpl));
  assert.deepEqual(web.asked, ["https://www.zeta.example/robots.txt", "https://www.zeta.example/", "https://www.zeta.example/news/rss"]);
  const [row] = await sql<{ status: string; feed_url: string; kind: string; symbol: string }>`select status, feed_url, kind, symbol from company_newsrooms`;
  assert.deepEqual(row, { status: "found", feed_url: "https://www.zeta.example/news/rss", kind: "feed", symbol: "ZEXA" });
  const leads = await sql<{ kind: string; symbol: string; phrase: string; source: string; url: string; day: string }>`select kind, symbol, phrase, source, url, day::text as day from small_deal_leads`;
  assert.deepEqual(leads, [{ kind: "news", symbol: "ZEXA", phrase: "strategic investment", source: "newsroom:www.zeta.example", url: "https://www.zeta.example/news/strategic-investment", day: "2026-12-09" }]);
  assert.match(r.note, /1 new newsroom hit/);
  // media6: both recent releases are also stored headlines in the company's own voice, tagged with its ticker.
  const stored = await sql<{ source: string; lane: string; tickers: string[]; title: string }>`select source, lane, tickers, title from news_items order by title`;
  assert.deepEqual(stored.map((x) => [x.source, x.lane, x.tickers.join(",")]), [["newsroom", "press", "ZEXA"], ["newsroom", "press", "ZEXA"]]);
  assert.match(r.note, /2 releases kept as headlines/);
  // It waits under "From the news, awaiting the filing" until a filing of the company turns up.
  assert.equal((await K.loadLeads(sql)).awaiting.length, 1);
  await sql`insert into small_deals (accession, symbol, cik, form, filed, items, cls, confidence, rules) values ('acc-1', 'ZEXA', '1234', '8-K', '2026-12-10', '1.01', 'strategic', 'possible', 'smalldeals-rules-1')`;
  assert.equal((await K.loadLeads(sql)).awaiting.length, 0);
  // Read again within hours: not asked.
  const again = fakeWeb({});
  await N.runNewsroomJob(sql, NOW + 3_600_000, { ...deps(again.fetchImpl), clock: () => NOW + 3_600_000 });
  assert.equal(again.asked.length, 0);
});

test("robots.txt that disallows the newsroom: the home page is not asked", async () => {
  const sql = await seeded();
  await N.noteSite(sql, "1234", "https://www.zeta.example/", "sec");
  const web = fakeWeb({ "https://www.zeta.example/robots.txt": { status: 200, body: "User-agent: *\nDisallow: /" } });
  await N.runNewsroomJob(sql, NOW, deps(web.fetchImpl));
  assert.deepEqual(web.asked, ["https://www.zeta.example/robots.txt"]);
  const [row] = await sql<{ status: string }>`select status from company_newsrooms`;
  assert.equal(row.status, "robots");
});

test("a 403 or a bot check stops the host for good: recorded, never asked again, no other host tried", async () => {
  const sql = await seeded();
  await N.noteSite(sql, "1234", "https://www.zeta.example/", "sec");
  const web = fakeWeb({
    "https://www.zeta.example/robots.txt": { status: 200, body: "" },
    "https://www.zeta.example/": { status: 200, body: "<title>Just a moment...</title>" },
  });
  await N.runNewsroomJob(sql, NOW, deps(web.fetchImpl));
  const [row] = await sql<{ status: string; refused_status: number | null }>`select status, refused_status from company_newsrooms`;
  assert.equal(row.status, "refused");
  const later = fakeWeb({});
  await N.runNewsroomJob(sql, NOW + 9 * 86_400_000, { ...deps(later.fetchImpl), clock: () => NOW + 9 * 86_400_000 });
  assert.equal(later.asked.length, 0);
});

test("the owner's own pointer (a listing page) is used when the SEC record names no site", async () => {
  const sql = await seeded();
  await sql`update kv set value = jsonb_set(value, '{rows}', value->'rows' || ${JSON.stringify([{ s: "WBX", n: "Wallbox N.V. Class A Ordinary Shares", p: 2.1 }])}::jsonb) where key = 'under10-wide-view'`;
  await sql`update kv set value = jsonb_set(value, '{map,WBX}', '"0001866501"') where key = 'sec-tickers'`;
  const web = fakeWeb({
    "https://wallbox.com/robots.txt": { status: 404 },
    "https://wallbox.com/en/newsroom": { status: 200, body: `<ul><li><a href="/en/newsroom/wallbox-45m-strategic-investment">Wallbox secures new funding</a> December 9, 2026</li></ul>` },
  });
  await N.runNewsroomJob(sql, NOW, deps(web.fetchImpl));
  const [row] = await sql<{ status: string; kind: string; site_from: string }>`select status, kind, site_from from company_newsrooms where cik = '1866501'`;
  assert.deepEqual(row, { status: "found", kind: "page", site_from: "owner" });
  const [lead] = await sql<{ symbol: string; phrase: string; url: string }>`select symbol, phrase, url from small_deal_leads`;
  assert.deepEqual(lead, { symbol: "WBX", phrase: "strategic investment", url: "https://wallbox.com/en/newsroom/wallbox-45m-strategic-investment" });
});

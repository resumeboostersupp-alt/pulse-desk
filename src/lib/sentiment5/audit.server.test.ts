// sentiment5 audit read against an in-memory Postgres (PGlite): counts by source and age, read only.
//   node --experimental-strip-types --test src/lib/sentiment5/audit.server.test.ts
import { closeAfter } from "../test-pglite.ts";
import test from "node:test";
import assert from "node:assert/strict";
import type { Sql } from "../db.ts";
import { sentimentAudit } from "./audit.server.ts";

async function memoryDb(): Promise<{ sql: Sql; exec: (q: string) => Promise<unknown> }> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`
    create table news_items (id text primary key, source text not null, url text, title text, published timestamptz, fetched timestamptz not null, tickers text[] not null default '{}', coins text[] not null default '{}', cluster text not null);
    create table bet_news (id text primary key, source text not null, outlet text not null, url text not null, title text not null, published timestamptz, fetched timestamptz not null);
    create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());
    create table bet_media (venue text, event_id text, at timestamptz not null, read jsonb not null, primary key (venue, event_id));
    create table bet_mood (venue text, event_id text, outcome_id text, at timestamptz not null);
    create table sent_links (venue text, event_id text, story text, first_seen timestamptz not null);
    create table entity_sentiment_features (kind text, entity text, as_of timestamptz not null);`);
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return { sql, exec: (q) => pg.exec(q) };
}

const NOW = Date.UTC(2031, 2, 3, 18, 30);
const at = (h: number) => new Date(NOW - h * 3_600_000).toISOString();

test("the audit counts each source's items, stories, undated items and tags, and each store's readings by age", async () => {
  const { sql, exec } = await memoryDb();
  await exec(`insert into news_items values
    ('1','prnewswire','u','t','${at(5)}','${at(4)}','{AAPL}','{}','c1'),
    ('2','prnewswire','u','t',null,'${at(3)}','{}','{}','c1'),
    ('3','theblock','u','t','${at(2)}','${at(1)}','{}','{BTC}','c2'),
    ('4','theblock','u','t','${at(2000)}','${at(1999)}','{}','{BTC}','c3');
    insert into bet_news values ('b1','bing-events','Reuters','u','t','${at(10)}','${at(9)}');
    insert into kv (key, value) values ('sentiment-news:AAPL', '{"readAt":"${at(2)}","items":[]}'), ('sentiment-news:JPM', '{"readAt":"${at(270)}","items":[]}'), ('feed:tftc-etf-flows', '{"at":${NOW - 2 * 3_600_000},"data":{}}');
    insert into bet_media values ('kalshi','E1','${at(1)}','{}'), ('kalshi','E2','${at(5)}','{}');
    insert into bet_mood values ('kalshi','E1','o','${at(3)}');
    insert into sent_links values ('kalshi','E1','s','${at(30)}');
    insert into entity_sentiment_features values ('equity','AAPL','${at(6)}');`);
  const a = await sentimentAudit(sql, NOW, ["AAPL", "JPM", "MSFT"]);
  const pr = a.news.find((r) => r.source === "prnewswire")!;
  assert.deepEqual([pr.items, pr.stories, pr.undated, pr.stockTagged, pr.coinTagged, pr.lagP50Hours], [2, 1, 1, 1, 0, 1]);
  assert.equal(a.news.find((r) => r.source === "theblock")!.items, 1, "37-day window");
  assert.equal(a.betNews[0].items, 1);
  assert.deepEqual(a.yahoo, { stored: 2, within24h: 1, within48h: 1, within7d: 1, largest: 3, largestWithin24h: 1 });
  assert.deepEqual([a.betMedia.stored, a.betMedia.within2h], [2, 1]);
  assert.deepEqual([a.betMood.stored, a.betMood.within1d, a.links7d, a.features.rows1d], [1, 1, 1, 1]);
  assert.equal(a.kept.find((k) => k.key === "feed:tftc-etf-flows")!.ageHours, 2);
  assert.equal(a.kept.find((k) => k.key === "feed:sentiment-vix")!.at, null, "a missing copy says so, not a guess");
});

test("sentiment6: the lag leaves out the backlog a first read stores, and each source's step state and host pause are listed", async () => {
  const { sql, exec } = await memoryDb();
  // cfpb's first read in the window stored two archive items months old; later items arrive within hours.
  await exec(`insert into news_items values
    ('1','cfpb-news','u','t','${at(3000)}','${at(400)}','{}','{}','a'),
    ('2','cfpb-news','u','t','${at(2500)}','${at(400)}','{}','{}','b'),
    ('3','cfpb-news','u','t','${at(300)}','${at(298)}','{}','{}','c'),
    ('4','cfpb-news','u','t','${at(100)}','${at(96)}','{}','{}','d');
    insert into kv (key, value) values ('news-sources-state', '{"coindesk":{"lastTry":"${at(1)}","lastOk":"${at(270)}","note":"answered 403"}}'),
      ('news-sources-refusals', '{"www.coindesk.com":{"status":403,"at":"${at(270)}","why":"answered 403","source":"coindesk"}}');`);
  const a = await sentimentAudit(sql, NOW, []);
  const c = a.news.find((r) => r.source === "cfpb-news")!;
  assert.equal(c.backlog, 2);
  assert.equal(c.lagNewP50Hours, 3);
  assert.ok((c.lagP50Hours ?? 0) > 1000, "the old figure still includes the archive");
  const cd = a.newsState!.find((s) => s.source === "coindesk")!;
  assert.deepEqual(cd.paused, { host: "www.coindesk.com", at: at(270), status: 403, why: "answered 403" });
  assert.equal(cd.note, "answered 403");
  assert.equal(a.newsState!.find((s) => s.source === "prnewswire")!.paused, null);
});

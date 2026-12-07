// The crypto developer collector (the one GitHub reader for crypto), its forward record and the page loaders, against
// an in-memory Postgres (PGLite, every migration applied) and a fake fetch. No network.
//
//   node --experimental-strip-types --test src/lib/crypto-dev.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Sql } from "./db.ts";
import { aliasImports, DB_STUB, migratedDb } from "./test-pglite.ts";
import * as V from "./crypto-dev.ts";
import { CRYPTO_PROJECTS } from "./crypto-repos.ts";

aliasImports({ "@/lib/db": DB_STUB });
const S = await import("./crypto-dev.server.ts");

const DAY = 86400_000;
const NOW = Date.parse("2026-12-14T03:00:00Z"); // a Monday: the week of 2026-12-06 ended on Saturday 2026-12-12
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const weeks = (lastSunday: string, f: (k: number) => number) => Array.from({ length: 52 }, (_, k) => ({ week: (Date.parse(`${lastSunday}T00:00:00Z`) - (51 - k) * 7 * DAY) / 1000, total: f(k), days: [] }));

function fakeGitHub(calls: string[], opts: { refuse?: RegExp; pending?: RegExp } = {}): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = String(input);
    calls.push(url);
    if (opts.refuse?.test(url)) return new Response("rate limited", { status: 403 });
    if (opts.pending?.test(url)) return new Response("", { status: 202 });
    if (/\/commits\?/.test(url)) return /until=/.test(url) ? new Response(JSON.stringify([{}]), { status: 200, headers: { link: '<https://api.github.com/x?page=2>; rel="next", <https://api.github.com/x?page=40>; rel="last"' } }) : json([{ author: { login: "a" } }, { author: { login: "b" } }]);
    if (/stats\/commit_activity/.test(url)) return json(weeks("2026-12-13", (k) => (k >= 38 ? 20 : 10)));
    if (/stats\/contributors/.test(url)) return json([{ author: { login: "a" }, weeks: [{ w: (NOW - 14 * DAY) / 1000, c: 2 }] }]);
    if (/\/releases/.test(url)) return json([{ tag_name: "v1", published_at: "2026-12-01T00:00:00Z" }]);
    if (/search\/issues/.test(url)) return json({ total_count: 5 });
    if (/api\.github\.com\/repos\//.test(url)) return json({ stargazers_count: 100, forks_count: 10, subscribers_count: 5, open_issues_count: 3, pushed_at: "2026-12-13T00:00:00Z", archived: false });
    if (/api\.npmjs\.org/.test(url)) return json({ end: "2026-12-13", downloads: Array.from({ length: 84 }, () => ({ downloads: 10 })) });
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
}

test("collector: keeps to the run's caps, stores what it read, and asks nothing of other hosts", async () => {
  const db: Sql = await migratedDb();
  const calls: string[] = [];
  const note = await S.collectCryptoDev(db, { now: NOW, fetch: fakeGitHub(calls), budgetMs: 30_000, seed: false });
  assert.match(note, /^crypto dev: GitHub \d+ of \d+ parts read; npm 4 of 4 read/);
  const gh = calls.filter((u) => /api\.github\.com/.test(u));
  const search = gh.filter((u) => /search\/issues/.test(u)).length;
  assert.ok(gh.length - search <= V.RUN_CAP.core, `core ${gh.length - search}`);
  assert.ok(search <= V.RUN_CAP.search, `search ${search}`);
  assert.ok(calls.every((u) => /api\.github\.com|api\.npmjs\.org|api\.exchange\.coinbase\.com/.test(u)), "only the named hosts");
  const [row] = await db<{ value: { data: V.DevStore } }>`select value from kv where key = 'feed:crypto-dev'`;
  const store = typeof row.value === "string" ? JSON.parse(row.value) : row.value;
  assert.ok(Object.keys(store.data.repos).length >= 1);
  assert.equal(store.data.repos["bitcoin/bitcoin"].weeks.v.length, 52, "the first main repository's commit weeks are read first");
  // A second run in the same hour carries on with what is due, never past the hour's cap.
  for (let i = 0; i < 8; i++) await S.collectCryptoDev(db, { now: NOW + i * 60_000, fetch: fakeGitHub(calls), budgetMs: 30_000, seed: false });
  const [row2] = await db<{ value: { data: V.DevStore } }>`select value from kv where key = 'feed:crypto-dev'`;
  const h = (typeof row2.value === "string" ? JSON.parse(row2.value) : row2.value).data.hour;
  assert.ok(h.core <= V.HOUR_CAP.core && h.search <= V.HOUR_CAP.search, JSON.stringify(h));
});

test("collector: a 202 is remembered as still counting; a refusal pauses GitHub for a day and stops asking", async () => {
  const db: Sql = await migratedDb();
  const calls: string[] = [];
  const n1 = await S.collectCryptoDev(db, { now: NOW, fetch: fakeGitHub(calls, { pending: /commit_activity/ }), budgetMs: 30_000, seed: false });
  assert.match(n1, /still being counted/);
  const db2: Sql = await migratedDb();
  const c2: string[] = [];
  const n2 = await S.collectCryptoDev(db2, { now: NOW, fetch: fakeGitHub(c2, { refuse: /api\.github\.com/ }), budgetMs: 30_000, seed: false });
  assert.match(n2, /api\.github\.com answered 403; paused for a day/);
  assert.equal(c2.filter((u) => /github/.test(u)).length, 1, "one refusal, then no more asks");
  assert.equal(c2.filter((u) => /npmjs/.test(u)).length, 0, "nothing else is read in the run that was refused");
  const c3: string[] = [];
  const n3 = await S.collectCryptoDev(db2, { now: NOW + 3600_000, fetch: fakeGitHub(c3), budgetMs: 30_000, seed: false });
  assert.match(n3, /GitHub paused for a day after answer 403/);
  assert.equal(c3.filter((u) => /github/.test(u)).length, 0);
  const c4: string[] = [];
  await S.collectCryptoDev(db2, { now: NOW + DAY + 60_000, fetch: fakeGitHub(c4), budgetMs: 30_000, seed: false });
  assert.ok(c4.some((u) => /github/.test(u)), "a day later the host gets one more try");
});

test("forward record: written in the week's window from stored weeks and Coinbase closes, then graded; misses counted", async () => {
  const db: Sql = await migratedDb();
  const end = V.dayMs("2026-12-12") / DAY;
  const candles = (base: number) => Array.from({ length: 200 }, (_, k) => ({ day: end - 100 + k, close: base * (1 + 0.001 * k), volume: 1 }));
  for (const coin of CRYPTO_PROJECTS.map((p) => p.coin)) await db`insert into kv (key, value, at) values (${`feed:coin-daily:${coin}`}, ${JSON.stringify({ at: NOW, data: candles(coin === "BTC" ? 100000 : 10) })}::jsonb, now())`;
  const at = new Date(NOW - 3600_000).toISOString();
  const repos: Record<string, V.RepoRead> = {};
  for (const p of S.CANDIDATES) repos[p.repos[0]] = { weeks: { at, v: V.parseCommitActivity(weeks("2026-12-13", (k) => (k >= 40 ? 20 : 10)))! } };
  const store: V.DevStore = { repos, npm: {} };
  const calls: string[] = [];
  const deps = { now: NOW, fetch: fakeGitHub(calls) };
  let note = "";
  for (let i = 0; i < 6; i++) note = await S.forwardStep(db, store, deps, Date.now() + 30_000);
  assert.match(note, /\d+ written/);
  const [r] = await db<{ value: V.ForwardStore }>`select value from kv where key = 'crypto-dev-forward'`;
  const fwd = typeof r.value === "string" ? JSON.parse(r.value) : r.value;
  assert.equal(fwd.rows.length, S.CANDIDATES.length, "every candidate written once, over several runs");
  assert.ok(fwd.rows.every((x: V.ForwardRow) => x.week === "2026-12-06" && x.entryDay === "2026-12-12" && x.flagged));
  assert.equal(calls.length, 0, "the kept Coinbase copies are used; no request");
  // 31 days later: the 30-day horizon is graded; the week of 2026-12-13 was never written, so it is counted as missed.
  const later = { now: NOW + 31 * DAY, fetch: fakeGitHub(calls) };
  for (let i = 0; i < 8; i++) await S.forwardStep(db, store, later, Date.now() + 30_000);
  const [r2] = await db<{ value: V.ForwardStore }>`select value from kv where key = 'crypto-dev-forward'`;
  const f2 = typeof r2.value === "string" ? JSON.parse(r2.value) : r2.value;
  assert.ok(f2.rows.filter((x: V.ForwardRow) => typeof x.x30 === "number").length >= 8);
  assert.ok(f2.rows.every((x: V.ForwardRow) => x.x90 === undefined));
  assert.ok(f2.missed.some((m: { week: string; coins: string[] }) => m.week === "2026-12-13" && m.coins.length === S.CANDIDATES.length));
});

test("page loaders: every coin, the plain answer from the results file, news counts, and the drivers panel's commit sums", async () => {
  const db: Sql = await migratedDb();
  await S.collectCryptoDev(db, { now: NOW, fetch: fakeGitHub([]), budgetMs: 30_000, seed: false });
  await db`insert into news_items (id, source, lane, url, title, title_norm, snippet, published, fetched, tickers, tags, coins, sectors, kinds, dilutive, cluster) values ('n1', 'coindesk', 'crypto', 'https://x/1', 'Solana upgrade wins praise', 'solana upgrade wins praise', '', ${new Date(NOW - DAY).toISOString()}::timestamptz, ${new Date(NOW - DAY).toISOString()}::timestamptz, '{}', '[]'::jsonb, '{SOL}', '{}', '{}', false, 'n1')`;
  const v = await S.loadCryptoDev({ sql: db, now: NOW, seed: false });
  assert.equal(v.rows.length, CRYPTO_PROJECTS.length);
  assert.match(v.plain.lead, /up or down/);
  assert.ok(v.history && v.history.parts.length === 2);
  assert.equal(v.rows.find((r) => r.coin === "SOL")?.news?.stories7, 1);
  assert.equal(v.rows.find((r) => r.coin === "PEPE")?.kind, "none");
  const btc = v.rows.find((r) => r.coin === "BTC")!;
  assert.ok(btc.commits12 != null && btc.githubAt);
  const one = await S.loadCoinDev("BTC-USD", { sql: db, now: NOW, seed: false });
  assert.equal(one?.row.coin, "BTC");
  assert.equal(await S.loadCoinDev("NOPE", { sql: db, now: NOW, seed: false }), null);
  const sums = await S.devCommitSums("bitcoin/bitcoin", { sql: db });
  assert.ok(sums.data && sums.data.last4w > 0 && sums.readAt);
  const missing = await S.devCommitSums("nobody/nothing", { sql: db });
  assert.equal(missing.data, null);
  assert.match(missing.note ?? "", /not been read yet/);
});

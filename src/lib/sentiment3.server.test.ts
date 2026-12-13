// "What people are saying": the store reads, against a fake store (sentiment3, 2026-12-12). No network, no database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { sentiment3Coverage, sentiment3For } from "./sentiment3.server.ts";

const NOW = Date.parse("2026-12-12T12:00:00Z");
const iso = (d: number) => new Date(NOW - d * 86_400_000).toISOString();

type Row = Record<string, unknown>;
function fakeSql(news: Row[], kv: Record<string, unknown>) {
  const asked: string[] = [];
  const run = (text: string, params: unknown[]): Row[] => {
    asked.push(text);
    if (/from news_items/.test(text) && /max\(fetched\)/.test(text)) return [{ at: iso(0.01) }];
    if (/from news_items/.test(text)) {
      if (/tickers @>/.test(text)) return news.filter((n) => (n.tickers as string[] | undefined)?.includes(String(params[0])));
      if (/coins @>/.test(text)) return news.filter((n) => (n.coins as string[] | undefined)?.includes(String(params[0])));
      if (/ilike any/.test(text)) {
        const words = (params.find(Array.isArray) as string[]).map((w) => w.replace(/%/g, ""));
        return news.filter((n) => words.some((w) => String(n.title).toLowerCase().includes(w)));
      }
      return news;
    }
    if (/from kv where key like 'sentiment-news:%'/.test(text)) return [{ n: 2, fresh: 1 }];
    if (/from kv where key = any/.test(text)) return (params[0] as string[]).filter((k) => k in kv).map((k) => ({ key: k, value: kv[k] }));
    if (/from kv where key =/.test(text)) return String(params[0]) in kv ? [{ value: kv[String(params[0])], at: iso(0.1) }] : [];
    return [];
  };
  const sql = ((strings: TemplateStringsArray, ...params: unknown[]) => Promise.resolve(run(strings.join("?"), params))) as unknown as import("@/lib/db").Sql & { asked: string[] };
  (sql as unknown as { query: unknown }).query = (text: string, params: unknown[] = []) => Promise.resolve(run(text, params));
  sql.asked = asked;
  return sql;
}

const n = (title: string, source: string, d: number, extra: Row = {}): Row => ({ source, url: `https://news.example/${encodeURIComponent(title)}`, title, snippet: "", at: iso(d), ...extra });

test("a coin page: tagged stories, funding and fund flows from the store, the crowd line in no score", async () => {
  const days = Array.from({ length: 12 }, (_, i) => ({ date: `2026-12-${String(11 - i).padStart(2, "0")}`, net: i < 5 ? -200 : 100 }));
  const sql = fakeSql(
    [
      n("Bitcoin slides under $46K as Fed rate hikes weigh on crypto", "decrypt", 1, { coins: ["BTC"] }),
      n("Bitcoin ETFs snap outflow streak with $571 million weekly inflow", "theblock", 2, { coins: ["BTC"] }),
      n("Ledger confirms flaw in older Bitcoin app, urges users to move funds", "coindesk", 3, { coins: ["BTC"] }),
      n("Solana recruits Coinbase for quantum squad", "coindesk", 3, { coins: ["SOL"] }),
    ],
    {
      "feed:hyperliquid-funding": { at: NOW - 600_000, data: { focus: [{ coin: "BTC", venues: [{ rate8h: -0.0001 }, { rate8h: -0.0003 }] }] } },
      "feed:tftc-etf-flows": { at: NOW - 3_600_000, data: { days } },
      "feed:okx-positioning": { at: NOW - 600_000, data: [{ coin: "BTC", day: "2026-12-11", ratio: 2.31, ratioWeekAgo: 1.9 }] },
      "feed:macro-cftc-tff": { at: NOW - 86_400_000, data: [{ code: "133741", date: "2026-12-08", levNet: -5000, levPercentile: 0.2, levChange: -300 }] },
    },
  );
  const v = (await sentiment3For(sql, { symbol: "BTC-USD", kind: "crypto" }, NOW))!;
  assert.equal(v.cls, "crypto");
  assert.equal(v.name, "Bitcoin");
  assert.equal(v.media.counts.independent, 3);
  assert.deepEqual(v.experts.blend.parts.map((p) => p.key), ["funding", "etf", "cot"]);
  assert.equal(v.experts.blend.used, 3);
  assert.ok(v.experts.blend.score! < 0);
  assert.equal(v.media.crowd.length, 1);
  assert.match(v.media.crowd[0].detail, /2\.31 accounts/);
  assert.ok(sql.asked.every((q) => /^\s*select/i.test(q)), "the page only reads");
});

test("a futures page: titles matched by name, the supply-shock store folded in, the futures report as the expert", async () => {
  const sql = fakeSql(
    [n("Ukrainian drones attack oil refinery in Russia's Tyumen", "benzinga", 1), n("Apple launches new phone", "benzinga", 1), n("Olive oil prices climb in Spain", "benzinga", 1)],
    {
      "supply-shock-store": { lastRun: iso(0.2), items: [{ title: "OPEC+ agrees to cut output by 1 million barrels a day", outlet: "Reuters", url: "https://r.example/1", at: iso(2), via: "google-news", ids: ["CL", "BZ"] }, { title: "Cocoa shortage worsens", outlet: "Reuters", url: "https://r.example/2", at: iso(2), via: "google-news", ids: ["CC"] }] },
      "feed:commod-cftc": { at: NOW - 86_400_000, data: [{ code: "067651", date: "2026-12-08", mmNet: 150000, mmPercentile: 0.9, mmChange: 12000 }] },
    },
  );
  const v = (await sentiment3For(sql, { symbol: "CL=F", kind: "futures" }, NOW))!;
  assert.equal(v.cls, "commodity");
  const titles = v.media.all.filter((i) => i.level === "about").map((i) => i.title);
  assert.ok(titles.some((t) => /Tyumen/.test(t)) && titles.some((t) => /OPEC/.test(t)));
  assert.ok(!titles.some((t) => /Olive|Apple|Cocoa/.test(t)));
  assert.equal(v.experts.blend.parts[0].key, "cot");
  assert.equal(v.experts.blend.parts[0].value, 0.8);
  assert.equal(v.experts.blend.score, null, "one reading is shown, not blended");
  assert.equal(v.media.gate.shown, false);
});

test("an unknown symbol or kind answers null; a futures symbol with no name list says so", async () => {
  const sql = fakeSql([], {});
  assert.equal(await sentiment3For(sql, { symbol: "not a symbol!", kind: "equity" }, NOW), null);
  assert.equal(await sentiment3For(sql, { symbol: "AAPL", kind: "bond" as never }, NOW), null);
  const v = (await sentiment3For(sql, { symbol: "ZZZ=F", kind: "futures" }, NOW))!;
  assert.equal(v.matched, false);
  assert.match(v.media.lookedFor, /no list of names/);
});

test("coverage: voices and tiers across the store, and how many assets have three independent stories", async () => {
  const rows = [
    n("Acme Reports Results", "prnewswire", 1, { tickers: ["ACME"], coins: [] }),
    n("ACME ALERT: Law Firm Reminds Investors of Class Action", "prnewswire", 1, { tickers: ["ACME"], coins: [] }),
    ...[1, 2, 3].map((d) => n(`Bitcoin story ${d}`, "coindesk", d, { tickers: [], coins: ["BTC"] })),
    n("Acme wins contract", "benzinga", 1, { tickers: ["ACME"], coins: [] }),
  ];
  const c = await sentiment3Coverage(fakeSql(rows, {}), NOW);
  assert.equal(c.stories, 6);
  assert.deepEqual([c.byVoice.company, c.byVoice.promoter, c.byVoice.media], [1, 1, 4]);
  assert.equal(c.ownVoiceShare, 0.333);
  assert.deepEqual(c.stocks, { tagged: 1, withIndependent: 1, withThreeIndependent: 0 });
  assert.deepEqual(c.coins, { tagged: 1, withIndependent: 1, withThreeIndependent: 1 });
  assert.deepEqual(c.yahooRecords, { stored: 2, within48h: 1 });
  assert.equal(c.measured.stance.equity.pairs, 30);
});

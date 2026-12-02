import { test } from "node:test";
import assert from "node:assert/strict";
import { gnewsGate, gnewsHeadlines, parseGnews } from "./gnews-news.ts";

// Shaped like the documented response (docs.gnews.io/json-response): totalArticles and articles with source.name.
const BODY = {
  totalArticles: 54,
  articles: [
    { id: "a1", title: "Federal Reserve set to cut rates in December as Powell signals", description: "…", content: "…", url: "https://www.reuters.com/markets/us/fed-december-2026-12-01/", image: null, publishedAt: "2026-12-01T09:30:00Z", lang: "en", source: { id: "s1", name: "Reuters", url: "https://www.reuters.com", country: "us" } },
    { id: "a2", title: "Unrelated football story", url: "https://example.com/b", publishedAt: "2026-12-01T09:30:00Z", source: { name: "Example" } },
    { id: "a3", title: "Federal Reserve Powell, insecure link", url: "http://example.com/c", publishedAt: "2026-12-01T09:30:00Z", source: { name: "Example" } },
    { id: "a4", title: "Federal Reserve Powell, no outlet name", url: "https://example.com/d", publishedAt: "2026-12-01T08:00:00Z", source: {} },
  ],
  information: { realTimeArticles: { message: "Real-time news data is only available on paid plans." } },
};
const Q = "Federal Reserve Powell December";
const NOW = Date.parse("2026-12-02T12:00:00Z");

test("documented articles become headlines", () => {
  assert.deepEqual(parseGnews(BODY, Q), [
    { title: "Federal Reserve set to cut rates in December as Powell signals", outlet: "Reuters", url: "https://www.reuters.com/markets/us/fed-december-2026-12-01/", date: "2026-12-01T09:30:00.000Z" },
    { title: "Federal Reserve Powell, no outlet name", outlet: "Unknown outlet", url: "https://example.com/d", date: "2026-12-01T08:00:00.000Z" },
  ]);
});

test("unrecognised shapes give []", () => {
  for (const b of [null, "x", {}, { errors: ["You did not provide an API key."] }, { articles: {} }, { articles: [null, 1, { title: 5 }] }]) assert.deepEqual(parseGnews(b, Q), []);
});

test("with no key: [] and no request", async () => {
  let calls = 0;
  const f = (async () => { calls++; return new Response("{}"); }) as unknown as typeof fetch;
  assert.deepEqual(await gnewsHeadlines(Q, NOW, { env: {}, fetch: f }), []);
  assert.equal(calls, 0);
});

test("with a key: the key goes in the X-Api-Key header and never in the URL", async () => {
  const seen: Array<{ url: string; headers: Record<string, string> }> = [];
  const f = (async (u: string, init: RequestInit) => { seen.push({ url: String(u), headers: init.headers as Record<string, string> }); return new Response(JSON.stringify(BODY), { status: 200 }); }) as unknown as typeof fetch;
  const env = { GNEWS_API_KEY: "gnews-secret-xyz" };
  const a = await gnewsHeadlines(Q, NOW, { env, fetch: f });
  assert.equal(a.length, 2);
  assert.equal(seen.length, 1);
  assert.ok(!seen[0].url.includes("gnews-secret-xyz"));
  assert.equal(seen[0].headers["X-Api-Key"], "gnews-secret-xyz");
  const u = new URL(seen[0].url);
  assert.equal(u.origin + u.pathname, "https://gnews.io/api/v4/search");
  assert.equal(u.searchParams.get("q"), Q);
  assert.equal(u.searchParams.get("lang"), "en");
  assert.equal(u.searchParams.get("sortby"), "publishedAt");
  assert.equal(u.searchParams.get("from"), "2026-11-18T12:00:00Z");
  assert.ok(!JSON.stringify(a).includes("gnews-secret-xyz"));
});

test("a refusal stops all further requests", async () => {
  let calls = 0;
  const env = { GNEWS_API_KEY: "k" };
  const refuse = (async () => { calls++; return new Response("{}", { status: 403 }); }) as unknown as typeof fetch;
  assert.deepEqual(await gnewsHeadlines("Ethereum Buterin price", NOW + 60_000, { env, fetch: refuse }), []);
  assert.equal(gnewsGate.state().off, true);
  assert.deepEqual(await gnewsHeadlines("Solana Yakovenko price", NOW + 120_000, { env, fetch: refuse }), []);
  assert.equal(calls, 1);
});

test("a headline about another country must NOT match", () => {
  assert.deepEqual(parseGnews({ totalArticles: 1, articles: [{ title: "Inflation in Canada eases in November", url: "https://example.com/a", publishedAt: "2026-12-01T10:00:00Z", source: { name: "X" } }] }, "November Inflation US"), []);
  assert.equal(parseGnews({ totalArticles: 1, articles: [{ title: "Inflation in Canada eases in November", url: "https://example.com/a", publishedAt: "2026-12-01T10:00:00Z", source: { name: "X" } }] }, "Canada inflation November").length, 1);
});

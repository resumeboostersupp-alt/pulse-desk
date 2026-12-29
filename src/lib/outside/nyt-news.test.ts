import { test } from "node:test";
import assert from "node:assert/strict";
import { nytGate, nytHeadlines, parseNyt } from "./nyt-news.ts";

// Shaped like NYT's published Article Search description (public_api_specs, article_search_v2.json): an envelope with
// status and response.docs, each doc with web_url, headline.main, pub_date and source.
const BODY = {
  status: "OK",
  copyright: "Copyright (c) 2026 The New York Times Company. All Rights Reserved.",
  response: {
    docs: [
      { web_url: "https://www.nytimes.com/2026/12/01/business/fed-powell-rates.html", snippet: "…", source: "The New York Times", headline: { main: "Powell Hints the Federal Reserve Will Cut Rates in December", kicker: null }, pub_date: "2026-12-01T10:00:07+0000", document_type: "article", _id: "nyt://article/1" },
      { web_url: "https://www.nytimes.com/2026/12/01/sports/knicks.html", source: "The New York Times", headline: { main: "Knicks Win Again" }, pub_date: "2026-12-01T09:00:00+0000" },
      { web_url: "https://www.nytimes.com/2026/12/01/x.html", headline: { main: "Federal Reserve Powell, no date" } },
      { web_url: "https://www.nytimes.com/2026/12/01/y.html", headline: { main: "Federal Reserve Powell wire story" }, pub_date: "2026-12-01T08:00:00+0000", source: "Reuters" },
    ],
    meta: { hits: 4, offset: 0, time: 12 },
  },
};
const Q = "Federal Reserve Powell December";
const NOW = Date.parse("2026-12-02T12:00:00Z");

test("documented docs become headlines with the doc's source as outlet", () => {
  assert.deepEqual(parseNyt(BODY, Q), [
    { title: "Powell Hints the Federal Reserve Will Cut Rates in December", outlet: "The New York Times", url: "https://www.nytimes.com/2026/12/01/business/fed-powell-rates.html", date: "2026-12-01T10:00:07.000Z" },
    { title: "Federal Reserve Powell wire story", outlet: "Reuters", url: "https://www.nytimes.com/2026/12/01/y.html", date: "2026-12-01T08:00:00.000Z" },
  ]);
  // The count object's name does not matter.
  assert.equal(parseNyt({ ...BODY, response: { docs: BODY.response.docs, metadata: { hits: 4 } } }, Q).length, 2);
});

test("the spec's envelope (no status field) is read; a wrong-country headline must NOT match", () => {
  assert.equal(parseNyt({ response: BODY.response }, Q).length, 2);
  const other = { status: "OK", response: { docs: [{ web_url: "https://www.nytimes.com/a.html", headline: { main: "Inflation in Canada Eases in November" }, pub_date: "2026-12-01T10:00:00+0000" }] } };
  assert.deepEqual(parseNyt(other, "November Inflation US"), []);
  assert.deepEqual(parseNyt({ status: "OK", response: { docs: [{ web_url: "https://www.nytimes.com.evil.example/a.html", headline: { main: "Federal Reserve Powell cut" }, pub_date: "2026-12-01T10:00:00+0000" }] } }, Q), []);
});

test("unrecognised shapes give []", () => {
  for (const b of [null, 1, {}, { status: "ERROR", errors: ["x"] }, { fault: { faultstring: "Invalid ApiKey" } }, { status: "OK", response: {} }, { status: "OK", response: { docs: [null, { headline: "flat" }] } }]) assert.deepEqual(parseNyt(b, Q), []);
});

test("with no key: [] and no request", async () => {
  let calls = 0;
  const f = (async () => { calls++; return new Response("{}"); }) as unknown as typeof fetch;
  assert.deepEqual(await nytHeadlines(Q, NOW, { env: {}, fetch: f }), []);
  assert.equal(calls, 0);
});

test("with a key: documented parameters, 12-second pace, answer kept", async () => {
  const seen: string[] = [];
  const f = (async (u: string) => { seen.push(String(u)); return new Response(JSON.stringify(BODY), { status: 200 }); }) as unknown as typeof fetch;
  const env = { NYT_API_KEY: "nyt-test-key" };
  const a = await nytHeadlines(Q, NOW, { env, fetch: f });
  assert.equal(a.length, 2);
  assert.ok(!JSON.stringify(a).includes("nyt-test-key"));
  const u = new URL(seen[0]);
  assert.equal(u.origin + u.pathname, "https://api.nytimes.com/svc/search/v2/articlesearch.json");
  assert.equal(u.searchParams.get("begin_date"), "20261118");
  assert.equal(u.searchParams.get("sort"), "newest");
  assert.equal(u.searchParams.get("api-key"), "nyt-test-key");
  assert.deepEqual(await nytHeadlines(Q, NOW + 1000, { env, fetch: f }), a, "kept");
  assert.deepEqual(await nytHeadlines("Bitcoin Saylor price", NOW + 5000, { env, fetch: f }), [], "too soon after the last call");
  assert.equal(seen.length, 1);
  await nytHeadlines("Bitcoin Saylor price", NOW + 13_000, { env, fetch: f });
  assert.equal(seen.length, 2);
});

test("a refusal stops all further requests", async () => {
  let calls = 0;
  const env = { NYT_API_KEY: "k" };
  const refuse = (async () => { calls++; return new Response("{}", { status: 429 }); }) as unknown as typeof fetch;
  assert.deepEqual(await nytHeadlines("Ethereum Buterin price", NOW + 60_000, { env, fetch: refuse }), []);
  assert.equal(nytGate.state(NOW + 60_000).off, true);
  assert.deepEqual(await nytHeadlines("Solana Yakovenko price", NOW + 120_000, { env, fetch: refuse }), []);
  assert.equal(calls, 1);
});

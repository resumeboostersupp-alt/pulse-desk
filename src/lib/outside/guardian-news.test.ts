import { test } from "node:test";
import assert from "node:assert/strict";
import { guardianGate, guardianHeadlines, parseGuardian } from "./guardian-news.ts";

// Shaped exactly like the documented example (open-platform-site, documentation/md/content_search.md), with a second
// result added and one that lacks a date.
const BODY = {
  response: {
    status: "ok", userTier: "developer", total: 3, startIndex: 1, pageSize: 10, currentPage: 1, pages: 1, orderBy: "newest",
    results: [
      { id: "business/2026/dec/01/fed-rate-cut", type: "article", sectionId: "business", sectionName: "Business", webPublicationDate: "2026-12-01T14:06:14Z", webTitle: "Federal Reserve expected to cut rates in December, Powell signals", webUrl: "https://www.theguardian.com/business/2026/dec/01/fed-rate-cut", apiUrl: "https://content.guardianapis.com/business/2026/dec/01/fed-rate-cut", isHosted: false, pillarId: "pillar/news", pillarName: "News" },
      { id: "sport/x", type: "article", webPublicationDate: "2026-12-01T10:00:00Z", webTitle: "Arsenal beat Chelsea", webUrl: "https://www.theguardian.com/sport/x" },
      { id: "y", type: "article", webTitle: "Federal Reserve Powell undated", webUrl: "https://www.theguardian.com/y" },
      { id: "z", type: "article", webPublicationDate: "2026-12-01T10:00:00Z", webTitle: "Federal Reserve Powell elsewhere", webUrl: "https://evil.example/z" },
    ],
  },
};
const Q = "Federal Reserve Powell December";
const NOW = Date.parse("2026-12-02T12:00:00Z");

test("documented results become headlines; off-topic, undated and foreign links are dropped", () => {
  assert.deepEqual(parseGuardian(BODY, Q), [
    { title: "Federal Reserve expected to cut rates in December, Powell signals", outlet: "The Guardian", url: "https://www.theguardian.com/business/2026/dec/01/fed-rate-cut", date: "2026-12-01T14:06:14.000Z" },
  ]);
});

test("unrecognised shapes give []", () => {
  for (const b of [null, undefined, 5, "x", {}, { response: {} }, { response: { status: "error", message: "Unauthorized" } }, { response: { status: "ok", results: {} } }, { response: { status: "ok", results: [null, 3] } }]) assert.deepEqual(parseGuardian(b, Q), []);
});

test("with no key: [] and no request", async () => {
  let calls = 0;
  const f = (async () => { calls++; return new Response("{}"); }) as unknown as typeof fetch;
  assert.deepEqual(await guardianHeadlines(Q, NOW, { env: {}, fetch: f }), []);
  assert.deepEqual(await guardianHeadlines(Q, NOW, { env: { GUARDIAN_API_KEY: "  " }, fetch: f }), []);
  assert.equal(calls, 0);
});

test("with a key: one request with the documented parameters, answer kept, key never returned", async () => {
  const seen: string[] = [];
  const f = (async (u: string) => { seen.push(String(u)); return new Response(JSON.stringify(BODY), { status: 200, headers: { "content-type": "application/json" } }); }) as unknown as typeof fetch;
  const env = { GUARDIAN_API_KEY: "test-key-abc" };
  const a = await guardianHeadlines(Q, NOW, { env, fetch: f });
  assert.equal(a.length, 1);
  assert.ok(!JSON.stringify(a).includes("test-key-abc"));
  const u = new URL(seen[0]);
  assert.equal(u.origin + u.pathname, "https://content.guardianapis.com/search");
  assert.equal(u.searchParams.get("q"), Q);
  assert.equal(u.searchParams.get("from-date"), "2026-11-18");
  assert.equal(u.searchParams.get("order-by"), "newest");
  assert.equal(u.searchParams.get("api-key"), "test-key-abc");
  // The same query again is answered from memory.
  const b = await guardianHeadlines(Q, NOW + 60_000, { env, fetch: f });
  assert.deepEqual(b, a);
  assert.equal(seen.length, 1);
});

test("a failed request gives []; a refusal stops all further requests", async () => {
  let calls = 0;
  const env = { GUARDIAN_API_KEY: "k" };
  const fail = (async () => { calls++; throw new Error("network down"); }) as unknown as typeof fetch;
  assert.deepEqual(await guardianHeadlines("Bitcoin price Saylor", NOW + 10_000, { env, fetch: fail }), []);
  const refuse = (async () => { calls++; return new Response("slow down", { status: 429 }); }) as unknown as typeof fetch;
  assert.deepEqual(await guardianHeadlines("Ethereum price Buterin", NOW + 20_000, { env, fetch: refuse }), []);
  assert.equal(guardianGate.state(NOW + 20_000).off, true);
  assert.deepEqual(await guardianHeadlines("Solana price Yakovenko", NOW + 30_000, { env, fetch: refuse }), []);
  assert.equal(calls, 2);
});

test("a headline about another country must NOT match", () => {
  assert.deepEqual(parseGuardian({ response: { status: "ok", results: [{ webPublicationDate: "2026-12-01T10:00:00Z", webTitle: "Inflation in Canada eases in November", webUrl: "https://www.theguardian.com/a" }] } }, "November Inflation US"), []);
  assert.equal(parseGuardian({ response: { status: "ok", results: [{ webPublicationDate: "2026-12-01T10:00:00Z", webTitle: "Inflation in Canada eases in November", webUrl: "https://www.theguardian.com/a" }] } }, "Canada inflation November").length, 1);
});

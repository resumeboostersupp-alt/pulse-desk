import { test } from "node:test";
import assert from "node:assert/strict";
import { keyedHeadlines } from "./keyed-news.ts";

const NOW = Date.parse("2026-12-02T12:00:00Z");

test("no keys: [] and no request at all", async () => {
  let calls = 0;
  const f = (async () => { calls++; return new Response("{}"); }) as unknown as typeof fetch;
  assert.deepEqual(await keyedHeadlines("Federal Reserve Powell December", NOW, { env: {}, fetch: f }), []);
  assert.equal(calls, 0);
});

test("only the providers with a key are asked, and the same headline from two is kept once", async () => {
  const hosts: string[] = [];
  const f = (async (u: string) => {
    const host = new URL(String(u)).hostname;
    hosts.push(host);
    if (host === "content.guardianapis.com") return new Response(JSON.stringify({ response: { status: "ok", results: [{ webTitle: "Powell signals Federal Reserve cut", webUrl: "https://www.theguardian.com/a", webPublicationDate: "2026-12-01T10:00:00Z" }] } }));
    if (host === "gnews.io") return new Response(JSON.stringify({ articles: [{ title: "Powell signals Federal Reserve cut", url: "https://www.example.com/a", publishedAt: "2026-12-01T10:00:00Z", source: { name: "Example" } }, { title: "Federal Reserve minutes show Powell split", url: "https://www.example.com/b", publishedAt: "2026-12-01T11:00:00Z", source: { name: "Example" } }] }));
    return new Response("{}", { status: 500 });
  }) as unknown as typeof fetch;
  const items = await keyedHeadlines("Federal Reserve Powell", NOW, { env: { GUARDIAN_API_KEY: "g", GNEWS_API_KEY: "n" }, fetch: f });
  assert.deepEqual(hosts.sort(), ["content.guardianapis.com", "gnews.io"]);
  assert.deepEqual(items.map((i) => i.outlet), ["The Guardian", "Example"]);
});

import "../../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import { hnApplies, hnReads, keyNames, matching, parseHn, topByPoints } from "./hackernews.ts";

// Trimmed from a real search_by_date response for "OpenAI" (the body search also matched stories that only
// mention it in their text, which is why the reader searches titles and re-checks them).
const SAMPLE = {
  nbHits: 4,
  hits: [
    { title: "The matrix multiplication exponent is nine fourths [pdf]", url: "https://github.com/openai/math/x.pdf", points: 1076, num_comments: 618, created_at: "2026-11-25T01:19:26Z", objectID: "50637220" },
    { title: "OpenAI cuts GPT-6.2 usage: Astra hits limits 40% faster, Sol 25% faster", url: "https://twitter.com/x", points: 516, num_comments: 280, created_at: "2026-11-26T03:36:58Z", objectID: "50651117" },
    { title: "OpenAI's new device ships in spring", url: null, points: 40, num_comments: 12, created_at: "2026-11-28T10:00:00Z", objectID: "50690000" },
    { title: "Ask HN: Is OpenAI still hiring?", points: null, num_comments: 3, created_at: "2026-11-30T10:00:00Z", objectID: "50710000" },
  ],
};

test("hnApplies needs a technology category and a technology name", () => {
  assert.equal(hnApplies({ title: "Will OpenAI release GPT-6.5 before March?", category: "Technology" }), true);
  assert.equal(hnApplies({ title: "Will Nvidia be the largest company by market cap on Dec 31?", category: "Companies" }), true);
});

test("hnApplies leaves politics and sport alone even when a tech name appears", () => {
  assert.equal(hnApplies({ title: "Will Apple Cup be won by Washington?", category: "Sports" }), false);
  assert.equal(hnApplies({ title: "Who will win the 2028 Democratic nomination?", category: "Politics" }), false);
  assert.equal(hnApplies({ title: "Will the Fed cut rates in December?", category: "Economics" }), false);
  assert.equal(hnApplies({ title: "Will a hurricane hit Florida?", category: "Science and Technology" }), false);
});

test("keyNames picks known names in title order, at most two", () => {
  assert.deepEqual(keyNames("Will OpenAI release GPT-6.5 before Google ships Gemini 4?"), ["OpenAI", "GPT-6.5"]);
  assert.deepEqual(keyNames("Will the market go up?"), []);
});

test("parseHn reads hits and rejects a wrong shape", () => {
  const p = parseHn(SAMPLE)!;
  assert.equal(p.total, 4);
  assert.equal(p.hits.length, 4);
  assert.equal(p.hits[3].points, 0);
  assert.equal(parseHn({ error: "x" }), null);
});

test("matching drops stories whose headline does not name the search names", () => {
  const kept = matching(parseHn(SAMPLE)!.hits, ["OpenAI"]);
  assert.equal(kept.length, 3);
  assert.ok(!kept.some((h) => h.title.startsWith("The matrix")));
});

test("matching needs a capital for names that are also ordinary words", () => {
  const hit = (title: string) => ({ title, points: 1, comments: 0, id: "1", createdAt: "2026-11-20T00:00:00Z", url: null });
  assert.deepEqual(matching([hit("Building a robot arm at home"), hit("Arm unveils a new core")], ["Arm"]).map((h) => h.title), ["Arm unveils a new core"]);
  assert.deepEqual(matching([hit("The meta of programming"), hit("Meta cuts 500 jobs")], ["Meta"]).map((h) => h.title), ["Meta cuts 500 jobs"]);
  assert.equal(matching([hit("openai ships a thing")], ["OpenAI"]).length, 1);
});

test("keyNames does not take Gemini the crypto exchange for Google's model", () => {
  assert.deepEqual(keyNames("Will Gemini IPO in 2026?"), []);
  assert.equal(hnApplies({ title: "Will Gemini IPO in 2026?", category: "Companies" }), false);
  assert.deepEqual(keyNames("Will Google release Gemini 4 this year?"), ["Google", "Gemini"]);
});

test("topByPoints orders by votes", () => {
  assert.deepEqual(topByPoints(parseHn(SAMPLE)!.hits, 2).map((h) => h.id), ["50637220", "50651117"]);
});

test("hnReads gives a count and the top stories with discussion links", () => {
  const p = parseHn(SAMPLE)!;
  const reads = hnReads(["OpenAI"], p.total, p.hits.length, p.hits, Date.parse("2026-12-01T00:00:00Z"));
  assert.equal(reads.length, 4);
  assert.equal(reads[0].value, "3 stories");
  assert.equal(reads[1].url, "https://news.ycombinator.com/item?id=50651117");
  assert.ok(reads.every((r) => r.chance === undefined));
});

test("hnReads returns nothing when no headline names the search", () => {
  const p = parseHn(SAMPLE)!;
  assert.deepEqual(hnReads(["Anthropic"], p.total, p.hits.length, p.hits, Date.now()), []);
});

test("audit 2026-12-01: names that are also ordinary words need their capital", () => {
  const hit = (title: string) => ({ title, points: 1, comments: 0, id: "1", createdAt: "2026-11-20T00:00:00Z", url: null });
  // Live miss: "Alphabet" counted a story about a flag alphabet.
  assert.deepEqual(matching([hit("Making a font for the Jamaican flag alphabet"), hit("Nvidia's share slide knocks it below Alphabet")], ["Alphabet"]).map((h) => h.title), ["Nvidia's share slide knocks it below Alphabet"]);
  assert.equal(matching([hit("New intel on the outage")], ["Intel"]).length, 0);
  assert.equal(matching([hit("A llama farm in Peru")], ["Llama"]).length, 0);
  assert.equal(matching([hit("Python bites hiker")], ["Python"]).length, 1);
  assert.equal(matching([hit("python bites hiker")], ["Python"]).length, 0);
});

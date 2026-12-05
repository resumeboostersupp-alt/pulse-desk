import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeFetch, fixture, fixtureText, memory, status } from "./__fixtures__/free-feeds/kit.ts";
import { loadAiAttention, loadEpochModels, loadHfTrending } from "./ai-attention.server.ts";
import { EPOCH_ATTRIBUTION, parseEpochCsv, parseHfTrending } from "./outside/ai-attention.ts";

const NOW = Date.parse("2026-12-05T19:00:00Z");

test("Hugging Face trending: models only, with likes, downloads, task and a link", () => {
  const list = parseHfTrending(fixture("hf-trending.json"));
  assert.equal(list.length, 4);
  assert.equal(list[0].id, "Qwen/Qwen4-35B-A3B");
  assert.equal(list[0].url, "https://huggingface.co/Qwen/Qwen4-35B-A3B");
  assert.ok(list.every((m) => m.likes != null && m.task));
  assert.deepEqual(parseHfTrending({ recentlyTrending: [{ repoType: "dataset", repoData: { id: "a/b" } }, { repoType: "model", repoData: { id: "../x" } }] }), []);
  assert.deepEqual(parseHfTrending(null), []);
});

test("Epoch CSV: quoted fields with commas and line breaks, newest first, first link only, counts and attribution", () => {
  const d = parseEpochCsv(fixtureText("epoch-notable.csv"), "2026-12-05")!;
  assert.equal(d.total, 6);
  assert.equal(d.newest[0].model, "Gemini 4 Carbon");
  assert.equal(d.newest[0].date, "2026-11-10");
  assert.equal(d.newestDate, "2026-11-10");
  assert.ok(d.last90Days >= 4);
  assert.ok(d.newest.every((m) => !m.link || !/\s/.test(m.link)), "links are a single URL");
  assert.ok(d.newest.some((m) => m.compute != null && m.compute > 0), "compute parsed where present");
  assert.equal(d.attribution, EPOCH_ATTRIBUTION);
  assert.equal(parseEpochCsv("a,b\n1,2", "2026-12-05"), null);
  assert.equal(parseEpochCsv(null, "2026-12-05"), null);
});

test("AI loaders: HF hourly, Epoch weekly as text; a refusal pauses only that feed", async () => {
  const sql = await memory();
  const ff = fakeFetch([[/huggingface\.co\/api\/trending/, fixture("hf-trending.json")], [/epoch\.ai/, fixtureText("epoch-notable.csv")]]);
  const a = await loadAiAttention({ sql, fetch: ff.fetch, now: NOW });
  assert.equal(a.trending.data!.length, 4);
  assert.equal(a.epoch.data!.total, 6);
  assert.match(ff.calls.find((c) => /epoch/.test(c.url))!.headers.Accept, /text\/csv/);
  await loadEpochModels({ sql, fetch: ff.fetch, now: NOW + 6 * 86400_000 });
  assert.equal(ff.calls.filter((c) => /epoch/.test(c.url)).length, 1, "kept a week");
  const refused = fakeFetch([[/huggingface/, status(429)], [/epoch/, fixtureText("epoch-notable.csv")]]);
  const b = await loadHfTrending({ sql, fetch: refused.fetch, now: NOW + 2 * 3600_000 });
  assert.match(b.note!, /429/);
  assert.equal(b.data!.length, 4, "last list kept");
  await loadHfTrending({ sql, fetch: refused.fetch, now: NOW + 5 * 3600_000 });
  assert.equal(refused.calls.length, 1);
});

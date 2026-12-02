import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FAMILIES, SOURCES, buildReleaseRead, familyFromAnthropicPage, familyFromHf, familyFromOpenRouter, familyFromXaiPage, inFamily, matchReleaseQuestion, versionAtLeast, versionIn,
} from "./ai-releases.ts";
import type { OutsideQuestion } from "./types.ts";

// Trimmed from https://openrouter.ai/api/v1/models (2026-12-02): 30 of 465 models, id, name and created only.
const OR = { data: [{ id: "z-ai/glm-5.4", name: "Z.ai: GLM 5.4", created: 1796186836 }, { id: "~google/gemini-carbon-latest", name: "Google: Gemini Carbon Latest", created: 1796076156 }, { id: "~moonshotai/kimi-pro-latest", name: "MoonshotAI: Kimi Pro Latest", created: 1796047803 }, { id: "google/gemini-4-neon", name: "Google: Gemini 4 Neon", created: 1795006977 }, { id: "openai/gpt-6.2-astra-pro", name: "OpenAI: GPT-6.2 Astra Pro", created: 1794938432 }, { id: "openai/gpt-6.2-astra", name: "OpenAI: GPT-6.2 Astra", created: 1794938423 }, { id: "openai/gpt-6.2-sol", name: "OpenAI: GPT-6.2 Sol", created: 1794938371 }, { id: "google/gemini-4-carbon", name: "Google: Gemini 4 Carbon", created: 1794326871 }, { id: "anthropic/claude-fable-5.2", name: "Anthropic: Claude Fable 5.2", created: 1794253781 }, { id: "moonshotai/kimi-k3.1-pro", name: "MoonshotAI: Kimi K3.1 Pro", created: 1792778188 }, { id: "meta/muse-spark-open", name: "Meta: Muse Spark Open", created: 1792087069 }, { id: "anthropic/claude-haiku-5.5", name: "Anthropic: Claude Haiku 5.5", created: 1791397883 }, { id: "anthropic/claude-sonnet-5.5", name: "Anthropic: Claude Sonnet 5.5", created: 1790618686 }, { id: "anthropic/claude-opus-5.5", name: "Anthropic: Claude Opus 5.5", created: 1790094732 }, { id: "anthropic/claude-opus-5.5:batch", name: "Anthropic: Claude Opus 5.5 (batch)", created: 1790094732 }, { id: "x-ai/grok-4.7", name: "SpaceXSI: Grok 4.7", created: 1790007541 }, { id: "~openai/gpt-astra-latest", name: "OpenAI: GPT Astra Latest", created: 1789130932 }, { id: "openai/gpt-6-astra", name: "OpenAI: GPT-6 Astra", created: 1788552838 }, { id: "meta/muse-spark-1.3", name: "Meta: Muse Spark 1.3", created: 1788378359 }, { id: "anthropic/claude-fable-5.1", name: "Anthropic: Claude Fable 5.1", created: 1788285838 }, { id: "x-ai/grok-4.6", name: "SpaceXSI: Grok 4.6", created: 1786548957 }, { id: "anthropic/claude-opus-5", name: "Anthropic: Claude Opus 5", created: 1784912544 }, { id: "moonshotai/kimi-k3", name: "MoonshotAI: Kimi K3", created: 1784215858 }, { id: "~x-ai/grok-latest", name: "xAI: Grok Latest", created: 1783519360 }, { id: "moonshotai/kimi-k2.7-code", name: "MoonshotAI: Kimi K2.7 Code", created: 1781266361 }, { id: "anthropic/claude-opus-4.8", name: "Anthropic: Claude Opus 4.8", created: 1779905091 }, { id: "~anthropic/claude-opus-latest", name: "Anthropic: Claude Opus Latest", created: 1776795361 }, { id: "x-ai/grok-4.20-multi-agent", name: "SpaceXSI: Grok 4.20 Multi-Agent", created: 1774979158 }, { id: "x-ai/grok-4.20", name: "SpaceXSI: Grok 4.20", created: 1774979019 }, { id: "moonshotai/kimi-k2-0905", name: "MoonshotAI: Kimi K2 0905", created: 1757021147 }] };

// Trimmed from https://platform.claude.com/docs/en/models/overview (2026-12-02): the model-id cells, plus an older id from the text.
const ANTHROPIC_HTML = '<td data-label="Claude API ID"><span aria-label="Copy model ID claude-opus-5-5"><code class="docs-model-id font-mono">claude-opus-5-5</code></span></td><td><code class="docs-model-id font-mono">claude-sonnet-5-5</code></td><td><code class="docs-model-id font-mono">claude-haiku-5-5</code></td><td><code class="docs-model-id font-mono">claude-fable-5-2</code></td><td><code class="docs-model-id font-mono">anthropic.claude-opus-5-5</code></td><p>Legacy: claude-opus-4-8, claude-sonnet-4-5-20250929, claude-opus-4-1</p>';

// Trimmed from https://docs.grok.com/developers/models (2026-12-02): a playground link with its tracking words, then the
// embedded model records' names and aliases.
const XAI_HTML = '<a href="https://console.x.ai/?model=grok-4.7&amp;utm_content=highlights-grok-47">Try in playground</a>\\"utm_content=highlights-grok-47\\"{"name":"grok-4.7","version":"1.0","aliases":["grok-4.7-latest"]},{"name":"grok-4.6","aliases":["grok-4.6-latest"]},{"name":"grok-4.5","aliases":["grok-4.5-latest","grok-build-latest"]},{"name":"grok-4.3"},{"name":"grok-4.20-0309-reasoning","aliases":["grok-4.20-reasoning-latest","grok-4.20"]},{"name":"grok-4.20-multi-agent-0309"},{"name":"grok-imagine-image-2.0"},{"name":"grok-voice-3.0"}';

// From https://huggingface.co/api/models?author=moonshotai&sort=createdAt&direction=-1&limit=5 (2026-12-02), fields trimmed.
const HF = [{ id: "moonshotai/Kimi-K3.1-Pro", createdAt: "2026-11-02T04:13:51.000Z" }, { id: "moonshotai/Kimi-K3", createdAt: "2026-06-13T06:42:57.000Z" }, { id: "moonshotai/Kimi-K2.7-Code", createdAt: "2026-06-11T07:51:47.000Z" }, { id: "moonshotai/Kimi-K2.6", createdAt: "2026-04-14T04:23:36.000Z" }, { id: "moonshotai/Kimi-K2.5", createdAt: "2026-01-01T06:06:03.000Z" }];

const OPUS_RULES = 'This market will resolve to "Yes" if Anthropic\'s next Claude Opus model is made available to the general public between market creation and the specified date (ET). A qualifying model must have a name or model identifier that includes "Opus" and be designated as version 5.6 or higher.';
const NOW = Date.parse("2026-12-02T15:00:00Z");
const q = (over: Partial<OutsideQuestion> = {}): OutsideQuestion => ({
  venue: "polymarket", title: "Next Claude Opus (5.6+) released by...?: December 15", category: "Tech", closesAt: "2026-12-16T04:59:00Z", rules: OPUS_RULES,
  outcomes: [{ label: "December 15", price: 0.545 }], ...over,
});
const fam = (key: string) => FAMILIES.find((f) => f.key === key)!;

test("matching: family and version from the title, company from the rules", () => {
  const m = matchReleaseQuestion(q())!;
  assert.equal(m.family.key, "claude-opus");
  assert.equal(m.min, "5.6");
  assert.equal(matchReleaseQuestion(q({ title: "Claude 6 released by...?: March 31, 2027" }))?.family.key, "claude");
  assert.equal(matchReleaseQuestion(q({ title: "Claude 6 released by...?: March 31, 2027" }))?.min, "6");
  assert.equal(matchReleaseQuestion(q({ title: "GPT Astra 6.3+ released by...?: December 31", rules: "if OpenAI makes a GPT Astra model designated 6.3 or higher available" }))?.min, "6.3");
  assert.equal(matchReleaseQuestion(q({ title: "Next Grok Model (4.8+) released by...?: December 9", rules: "if SpaceXAI's next Grok model (4.8+) is made available" }))?.family.key, "grok");
  assert.equal(matchReleaseQuestion(q({ title: "Kimi K4 released by…?: December 31, 2026", rules: "if Moonshot AI's Kimi K4 model is made available" }))?.min, "4");
  assert.equal(matchReleaseQuestion(q({ title: "Next Kimi K model (3.2+) released by...?: February 28", rules: "if Moonshot AI's next Kimi K model (3.2+)" }))?.min, "3.2");
  assert.equal(matchReleaseQuestion(q({ title: "Next Gemini Carbon (4.1+) released on...?", rules: "if Google's next Gemini Carbon model" }))?.family.key, "gemini-carbon");
  // Must not match.
  assert.equal(matchReleaseQuestion(q({ title: "Next Claude Opus Model (5.6+): Text Arena Debut?" })), null, "a leaderboard debut");
  assert.equal(matchReleaseQuestion(q({ title: "Claude Opus 5.6+: Output Token Price Debut?" })), null, "a price");
  assert.equal(matchReleaseQuestion(q({ title: "Gemini Krypton released by...?: December 31", rules: "if Google releases Krypton" })), null, "a codename, no version");
  assert.equal(matchReleaseQuestion(q({ title: "Next Google Gemini Pro Model released by...?: December 31", rules: "Google" })), null, "no family version");
  assert.equal(matchReleaseQuestion(q({ title: "Next Claude Opus (5.6+) released by...?: December 15", rules: "Resolves per a poem anthology called Opus." })), null, "rules do not name the company");
  assert.equal(matchReleaseQuestion(q({ title: "Will Anthropic's valuation hit $1T by December 31?" })), null, "not a release");
  assert.equal(matchReleaseQuestion(q({ title: "Muse Charm released by...?: December 15", rules: "Meta device" })), null, "a device, not a known family");
  // Review 2026-12-02: a race between two companies, and a narrower release than the family's general one.
  assert.equal(matchReleaseQuestion(q({ title: "Grok 4.8+ released before Claude 6?", rules: "xAI or Anthropic" })), null, "a race");
  assert.equal(matchReleaseQuestion(q({ title: "Will Anthropic release Claude Haiku 5+ open weights by Dec 31?" })), null, "open weights");
  assert.equal(matchReleaseQuestion(q({ title: "Will Grok 4.8+ be released in the EU by Dec 31?", rules: "xAI" })), null, "one region");
  assert.equal(matchReleaseQuestion(q({ title: "Claude Opus 5.6 released on Amazon Bedrock by Dec 15?" })), null, "one cloud");
});

test("versions: read from ids, compared both ways, unclear when the two readings differ", () => {
  assert.equal(versionIn("anthropic/claude-opus-5.5", fam("claude-opus")), "5.5");
  assert.equal(versionIn("openai/gpt-6.2-astra-pro", fam("gpt-astra")), "6.2");
  assert.equal(versionIn("google/gemini-4-carbon", fam("gemini-carbon")), "4");
  assert.equal(versionIn("moonshotai/kimi-k3.1-pro", fam("kimi-k")), "3.1");
  assert.equal(versionIn("moonshotai/kimi-k2-0905", fam("kimi-k")), "2");
  assert.equal(versionIn("meta/muse-spark-1.3", fam("muse-spark")), "1.3");
  assert.equal(versionAtLeast("5.6", "5.6"), "yes");
  assert.equal(versionAtLeast("6", "5.6"), "yes");
  assert.equal(versionAtLeast("5.5", "5.6"), "no");
  assert.equal(versionAtLeast("4.20", "4.8"), "unclear");
  assert.equal(versionAtLeast("4.7", "4.8"), "no");
  assert.ok(inFamily("anthropic/claude-opus-5.5", fam("claude-opus")));
  assert.ok(!inFamily("~anthropic/claude-opus-latest", fam("claude-opus")));
  assert.ok(!inFamily("moonshotai/kimi-k2.7-code", fam("kimi-k")));
  assert.ok(!inFamily("openai/gpt-6.2-sol", fam("gpt-astra")));
  assert.ok(!inFamily("meta/muse-spark-open", fam("muse-spark")));
});

test("lists: each source's models for a family, newest first", () => {
  const opus = familyFromOpenRouter(OR, fam("claude-opus"));
  assert.deepEqual(opus.map((l) => l.version), ["5.5", "5", "4.8"]);
  assert.equal(opus[0].name, "Anthropic: Claude Opus 5.5");
  assert.equal(opus[0].added, 1790094732000);
  assert.deepEqual(familyFromOpenRouter(OR, fam("claude")).map((l) => l.id).slice(0, 3), ["anthropic/claude-fable-5.2", "anthropic/claude-haiku-5.5", "anthropic/claude-sonnet-5.5"]);
  assert.deepEqual(familyFromOpenRouter(OR, fam("grok")).map((l) => l.version), ["4.7", "4.6", "4.20"]);
  assert.deepEqual(familyFromOpenRouter(OR, fam("kimi-k")).map((l) => l.version), ["3.1", "3", "2"]);
  assert.deepEqual(familyFromOpenRouter({ error: "x" }, fam("grok")), []);
  assert.deepEqual(familyFromAnthropicPage(ANTHROPIC_HTML, fam("claude-opus")).map((l) => l.version), ["5.5", "4.8", "4.1"]);
  assert.deepEqual(familyFromAnthropicPage(ANTHROPIC_HTML, fam("claude-sonnet")).map((l) => l.version), ["5.5", "4.5"]);
  // xAI's 4.20 came between 4.1 and 4.3: with no dates, newest is by decimal value.
  assert.deepEqual(familyFromXaiPage(XAI_HTML, fam("grok")).map((l) => l.version), ["4.7", "4.6", "4.5", "4.3", "4.20"]);
  assert.deepEqual(familyFromXaiPage(XAI_HTML, fam("claude-opus")), []);
  // Escaped records (as in the page's script data) are read too; tracking words in links are not model ids.
  assert.deepEqual(familyFromXaiPage('\\"name\\":\\"grok-4.7\\",\\"version\\":\\"1.0\\"', fam("grok")).map((l) => l.version), ["4.7"]);
  assert.deepEqual(familyFromHf(HF, fam("kimi-k")).map((l) => l.version), ["3.1", "3", "2.6", "2.5"]);
  assert.deepEqual(familyFromHf("<html>", fam("kimi-k")), []);
});

test("the read: newest listed, whether any reaches the version, and the plain limit; no chance", () => {
  const rq = matchReleaseQuestion(q())!;
  const r = buildReleaseRead(rq, familyFromAnthropicPage(ANTHROPIC_HTML, rq.family), SOURCES.anthropic, NOW)!;
  assert.equal(r.id, "anthropic-models-page-claude-opus");
  assert.equal(r.chance, undefined);
  assert.equal(r.chanceFor, undefined);
  assert.equal(r.value, "Newest listed: Claude Opus 5.5; nothing at 5.6 or above");
  assert.match(r.detail, /A listing is not the release this question defines/);
  assert.equal(r.url, "https://platform.claude.com/docs/en/models/overview");
  const o = buildReleaseRead(rq, familyFromOpenRouter(OR, rq.family), SOURCES.openrouter, NOW)!;
  assert.equal(o.value, "Newest listed: Anthropic: Claude Opus 5.5, added Sep 22, 2026; nothing at 5.6 or above");
  // A qualifying model on the list is said plainly.
  const listed = [{ id: "claude-opus-5-6", name: "Claude Opus 5.6", version: "5.6", added: null }, ...familyFromAnthropicPage(ANTHROPIC_HTML, rq.family)];
  assert.match(buildReleaseRead(rq, listed, SOURCES.anthropic, NOW)!.value, /^Listed at 5\.6 or above: Claude Opus 5\.6$/);
  // Grok 4.20 against 4.8 is named as unclear and not counted.
  const g = matchReleaseQuestion(q({ title: "Next Grok Model (4.8+) released by...?: December 9", rules: "SpaceXAI's next Grok model" }))!;
  const gr = buildReleaseRead(g, familyFromXaiPage(XAI_HTML, g.family), SOURCES.xai, NOW)!;
  assert.equal(gr.value, "Newest listed: Grok 4.7; nothing at 4.8 or above");
  assert.match(gr.detail, /Version 4\.20 can be read either above or below 4\.8/);
  assert.equal(buildReleaseRead(rq, [], SOURCES.anthropic, NOW), null);
});

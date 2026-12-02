import { test } from "node:test";
import assert from "node:assert/strict";
import { buildArenaRead, companyOrder, datasetUrl, matchArenaQuestion, orgOf, parseArenaRows } from "./ai-leaderboard.ts";
import type { OutsideQuestion } from "./types.ts";

// Trimmed from datasets-server.huggingface.co/filter?dataset=lmarena-ai/leaderboard-dataset&config=text&split=latest
// &where="category"='overall'&orderby="rank" (2026-12-01; leaderboard published 2026-11-22). Extra columns dropped.
const row = (model_name: string, organization: string, license: string, rating: number, rating_lower: number, rating_upper: number, rank: number) => ({ row: { model_name, organization, license, rating, rating_lower, rating_upper, rank, category: "overall", leaderboard_publish_date: "2026-11-22" } });
const BODY = { rows: [
  row("Gemini 4 Carbon (High)", "google", "Proprietary", 1538.8733656178997, 1529.316314120831, 1548.4304171149683, 1),
  row("Gemini 4 Argon (High)", "google", "Proprietary", 1527.6707454486746, 1522.6761688503434, 1532.6653220470062, 2),
  row("Claude Opus 5.5 (High)", "anthropic", "Proprietary", 1514.1182801107798, 1508.4813900458362, 1519.7551701757238, 4),
  row("Claude Fable 5.1 (Max)", "anthropic", "Proprietary", 1511.7703155455783, 1506.5015454459635, 1517.0390856451932, 5),
  row("Muse Wonder (Max)", "meta", "Proprietary", 1503.6619735295121, 1498.0052889006088, 1509.3186581584155, 7),
  row("MiMo-V2.6-Pro", "xiaomi", "MIT", 1492.9, 1486.0, 1499.8, 14),
  row("Qwen3.8-Max", "alibaba", "Proprietary", 1484.9, 1479.2, 1490.6, 18),
  row("Kimi K3 (Max)", "moonshot", "Kimi K3 license", 1474.8, 1468.1, 1481.5, 28),
  row("GLM-5.3 (Max)", "zai", "MIT", 1474.6, 1468.9, 1480.3, 30),
  row("GPT-5.5 (High)", "openai", "Proprietary", 1471.0, 1466.2, 1475.8, 34),
  row("ERNIE 5.1", "baidu", "Proprietary", 1468.0, 1461.0, 1475.0, 38),
] };

const NOW = Date.parse("2026-12-01T20:00:00Z");
const OFF = "This market will resolve according to the company which owns the model which has the highest arena rank based on the arena.ai Text Arena (Overall) when the table under the \"Leaderboard\" tab is checked on December 15, 2026, 12:00 PM ET. Results from the \"Rank\" column under the \"Text Arena | Overall\" Leaderboard tab at https://arena.ai/leaderboard/text/overall-no-style-control with style control off (Adjustments: None) and filtered for \"Models\" will be used to resolve this market.";
const ON = "This market will resolve according to the company which owns the model which has the highest arena rank based on the arena.ai Text Arena (Overall) (Style Control On) when the table under the \"Leaderboard\" tab is checked on December 31, 2026, 12:00 PM ET. Results from the \"Rank\" column under the \"Text Arena | Overall\" Leaderboard tab at https://arena.ai/leaderboard/text/overall with style control on (Adjustments: Style Control) and filtered for \"Models\" will be used to resolve this market.";
const COMPANIES = ["Google", "Anthropic", "OpenAI", "Meta", "Alibaba", "Xiaomi", "Z.ai", "Moonshot", "Baidu", "SpaceXAI"];
const q = (over: Partial<OutsideQuestion>): OutsideQuestion => ({
  venue: "polymarket", title: "Which company has the best AI model on December 15?", category: "AI", closesAt: "2026-12-16T05:00:00Z", rules: OFF,
  outcomes: COMPANIES.map((label) => ({ label, price: label === "Google" ? 0.915 : 0.01 })), ...over,
});

test("rows parse and companies order by their best model", () => {
  const rows = parseArenaRows(BODY);
  assert.equal(rows.length, 11);
  assert.deepEqual(companyOrder(rows).map((r) => r.org).slice(0, 4), ["google", "anthropic", "meta", "xiaomi"]);
  assert.deepEqual(parseArenaRows({ error: "The dataset does not exist." }), []);
  assert.equal(orgOf("Z.ai"), "zai");
  assert.equal(orgOf("SpaceXAI"), "xai");
  assert.equal(orgOf("Company A"), null);
  assert.match(datasetUrl("text_style_control"), /config=text_style_control&split=latest/);
});

test("arena questions match with the right board and place", () => {
  assert.deepEqual(matchArenaQuestion(q({})), { board: "text", place: 1, chinese: false, openSource: false });
  assert.equal(matchArenaQuestion(q({ title: "Which company has #1 AI model end of December? (Style Control On)", rules: ON }))?.board, "text_style_control");
  assert.equal(matchArenaQuestion(q({ title: "Second-best AI Lab end of December?" }))?.place, 2);
  assert.equal(matchArenaQuestion(q({ title: "Third-best AI Lab end of December?" }))?.place, 3);
  assert.equal(matchArenaQuestion(q({ title: "Best Chinese AI Company end of December?" }))?.chinese, true);
  assert.equal(matchArenaQuestion(q({ title: "Which company has best AI model end of 2026?", rules: "...based off the Chatbot Arena LLM Leaderboard (https://lmarena.ai/)... Results from the \"Rank\" section on the Leaderboard tab of https://lmarena.ai/leaderboard/text with the style control off will be used." }))?.board, "text");
});

test("questions that must not match", () => {
  for (const over of [
    { title: "Second-best Text Arena Math AI Lab end of December?" },
    { title: "#1 AI lab by OpenRouter market share week of November 30?", rules: "Resolves per OpenRouter's rankings page." },
    { title: "Next Claude Opus Model (5.6+): Text Arena Debut?" },
    { title: "Second-best AI Agent Lab end of December?" },
    { title: "Will a Chinese company have a top ___ AI model by December 31?: 10" },
    { title: "Which company has best AI model end of 2026?", rules: "Resolves per the Artificial Analysis Intelligence Index." },
    { title: "Which company has best AI model end of 2026?", rules: "Resolves per lmarena.ai text arena rank." },
    { title: "OpenAI announces it has achieved AGI before 2027?" },
  ]) assert.equal(matchArenaQuestion(q(over)), null, over.title);
});

test("the read says who leads and by how much, with no chance", () => {
  const question = q({});
  const read = buildArenaRead(question, matchArenaQuestion(question)!, parseArenaRows(BODY), NOW)!;
  assert.equal(read.value, "Google, 25 points ahead of Anthropic");
  assert.match(read.detail, /1\. Google \(Gemini 4 Carbon \(High\), 1539\); 2\. Anthropic/);
  assert.match(read.detail, /outside the board's own margin|outside the board's margin/);
  assert.equal(read.chance, undefined);
  assert.equal(read.asOf, "2026-11-22T00:00:00.000Z");
  const second = q({ title: "Second-best AI Lab end of December?" });
  assert.equal(buildArenaRead(second, matchArenaQuestion(second)!, parseArenaRows(BODY), NOW)!.value, "Anthropic, 10 points ahead of Meta and 25 points behind Google");
  const chinese = q({ title: "Best Chinese AI Company end of December?" });
  assert.equal(buildArenaRead(chinese, matchArenaQuestion(chinese)!, parseArenaRows(BODY), NOW)!.value, "Xiaomi, 8 points ahead of Alibaba");
  // A leader the question does not list means the company names did not map: nothing is said.
  const missing = q({ outcomes: [{ label: "Anthropic", price: 0.5 }, { label: "OpenAI", price: 0.5 }] });
  assert.equal(buildArenaRead(missing, matchArenaQuestion(missing)!, parseArenaRows(BODY), NOW), null);
});

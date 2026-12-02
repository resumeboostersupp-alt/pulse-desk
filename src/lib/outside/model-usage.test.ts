import { test } from "node:test";
import assert from "node:assert/strict";
import { buildUsageRead, dayOf, labKey, matchUsageQuestion, parseShareTable } from "./model-usage.ts";
import type { OutsideQuestion } from "./types.ts";

// Trimmed from https://openrouter.ai/rankings (2026-12-02): the screen-reader text of the Market Share chart, attributes dropped.
const HTML = '<html><body><h3>Top models today, as text</h3><p>Models are ranked by tokens.</p><table><tr><td>1</td><th>DeepSeek V4.1 Flash</th><td>deepseek</td></tr></table><div><h3>Market share by model author, as text</h3><p>Text summary of the Market Share chart above. Share of text requests made on OpenRouter in the week beginning Nov 23, 2026, with the change in each author&#x27;s requests against the week before it. DeepSeek leads at 29.5% of the week&#x27;s requests. Authors the chart groups as others are listed last, so the rows match the series the chart plots.</p><div><div><div><div><table><caption>Model authors ranked by their share of text requests on OpenRouter in the most recent complete week</caption><thead><tr><th scope="col">Rank</th><th scope="col">Author</th><th scope="col">Share of requests</th><th scope="col">Change in requests</th></tr></thead><tbody><tr><td>1</td><th scope="row">DeepSeek</th><td>29.5%</td><td>+14%</td></tr><tr><td>2</td><th scope="row">OpenAI</th><td>17.3%</td><td>+1%</td></tr><tr><td>3</td><th scope="row">Google</th><td>15.6%</td><td>-5%</td></tr><tr><td>4</td><th scope="row">Qwen</th><td>9.9%</td><td>+38%</td></tr><tr><td>5</td><th scope="row">Z.ai</th><td>7.8%</td><td>+6%</td></tr><tr><td>6</td><th scope="row">Anthropic</th><td>5.8%</td><td>+3%</td></tr><tr><td>7</td><th scope="row">Tencent</th><td>3.4%</td><td>-72%</td></tr><tr><td>8</td><th scope="row">Mistral</th><td>2.7%</td><td>+32%</td></tr><tr><td>9</td><th scope="row">Nvidia</th><td>1.3%</td><td>-5%</td></tr><tr><td></td><th scope="row">All other authors</th><td>6.7%</td><td>0%</td></tr></tbody></table></body></html>';

// Polymarket's rules for "#2 AI lab by OpenRouter market share week of November 30?" (2026-12-02), first two paragraphs.
const RULES = 'This market will resolve to the AI lab with the second highest market share on OpenRouter for the week of November 30 to December 6, 2026. A lab\'s market share is the percentage displayed for that lab in the Market Share chart, set to Percentage, for the week of November 30 to December 6, 2026. The "stealth" and "others" groupings are not labs; if either occupies the relevant rank, it will be skipped and the next ranked lab will be used. The resolution source for this market is https://openrouter.ai/rankings.';
const NOW = Date.parse("2026-12-02T15:00:00Z");
const q = (over: Partial<OutsideQuestion> = {}): OutsideQuestion => ({
  venue: "polymarket", title: "#2 AI lab by OpenRouter market share week of November 30?", category: "Tech", closesAt: "2026-12-08T17:00:00Z", rules: RULES,
  outcomes: [{ label: "Google", price: 0.97 }, { label: "OpenAI", price: 0.025 }, { label: "Anthropic", price: 0.006 }, { label: "xAI", price: 0.005 }, { label: "AI lab F", price: null }, { label: "Other", price: null }],
  ...over,
});

test("the share table parses: week, what is counted, ranked labs and the others row", () => {
  const t = parseShareTable(HTML)!;
  assert.equal(t.weekStart, "2026-11-23");
  assert.equal(t.metric, "requests");
  assert.equal(t.rows.length, 10);
  assert.deepEqual(t.rows[0], { rank: 1, author: "DeepSeek", share: 0.295, change: "+14%" });
  assert.equal(t.rows[4].author, "Z.ai");
  assert.equal(t.rows[9].rank, null);
  assert.equal(t.rows[9].author, "All other authors");
  assert.equal(parseShareTable("<html>Just a moment...</html>"), null);
  assert.equal(parseShareTable(HTML.replace("week beginning Nov 23, 2026", "recent week")), null, "no week, no table");
  assert.equal(parseShareTable(HTML.replace("<td>29.5%</td>", "<td>89.5%</td>")), null, "shares must add to one");
});

test("dates and lab names", () => {
  assert.equal(dayOf("Nov 23, 2026"), "2026-11-23");
  assert.equal(dayOf("November 30", "2026-12-08"), "2026-11-30");
  assert.equal(dayOf("January 4", "2026-12-30"), "2027-01-04");
  assert.equal(dayOf("Nov 31, 2026"), null);
  assert.equal(labKey("Z.ai"), "zai");
  assert.equal(labKey("SpaceXAI"), "xai");
  assert.equal(labKey("Mistral AI"), "mistral");
  assert.equal(labKey("Alibaba (Qwen)"), "qwen");
});

test("matching: one place, one week, OpenRouter in title and rules", () => {
  assert.deepEqual(matchUsageQuestion(q()), { place: 2, weekStart: "2026-11-30" });
  assert.deepEqual(matchUsageQuestion(q({ title: "#3 AI lab by OpenRouter market share week of November 30?", rules: RULES.replace(/second/g, "third") })), { place: 3, weekStart: "2026-11-30" });
  assert.deepEqual(matchUsageQuestion(q({ title: "Top AI lab by OpenRouter market share week of December 7?", rules: RULES.replace(/November 30 to December 6/g, "December 7 to December 13") })), { place: 1, weekStart: "2026-12-07" });
  // Must not match.
  assert.equal(matchUsageQuestion(q({ title: "Which company has the best AI model end of December?", rules: "LMArena text leaderboard." })), null, "another board");
  assert.equal(matchUsageQuestion(q({ title: "#1 model on OpenRouter this week?" })), null, "a model board, not labs");
  assert.equal(matchUsageQuestion(q({ title: "DeepSeek OpenRouter market share above 30% week of November 30?" })), null, "a threshold, not a place");
  assert.equal(matchUsageQuestion(q({ title: "#1 lab OpenRouter market share 30%+ week of November 30?" })), null, "a percentage");
  assert.equal(matchUsageQuestion(q({ title: "Top 3 AI labs by OpenRouter market share week of November 30?" })), null, "a set of places");
  assert.equal(matchUsageQuestion(q({ rules: "Resolves per the company's own announcement." })), null, "rules not on OpenRouter");
  assert.equal(matchUsageQuestion(q({ title: "#2 AI lab by OpenRouter market share week of December 7?" })), null, "title and rules weeks differ");
});

test("the read: last complete week's order mapped to the outcomes, no chance", () => {
  const t = parseShareTable(HTML)!;
  const r = buildUsageRead(q(), matchUsageQuestion(q())!, t, NOW)!;
  assert.equal(r.id, "openrouter-market-share");
  assert.equal(r.chance, undefined);
  assert.equal(r.chanceFor, undefined);
  assert.match(r.label, /week beginning Nov 23 \(last complete week\)/);
  assert.equal(r.value, "1. DeepSeek 29.5%, 2. OpenAI 17.3%, 3. Google 15.6%, 4. Qwen 9.9%, 5. Z.ai 7.8%");
  assert.match(r.detail, /OpenAI held the second place\. The second and third labs were 1\.7 points apart\./);
  assert.match(r.detail, /By outcome: Google third at 15\.6%; OpenAI second at 17\.3%; Anthropic sixth at 5\.8%; xAI not among/);
  assert.match(r.detail, /xAI not among the 9 labs listed/);
  assert.doesNotMatch(r.detail, /AI lab F|Other not/);
  assert.match(r.detail, /not complete/);
  assert.match(r.detail, /counts requests .*only ties are broken by tokens/);
  // The table's week is the question's own week.
  const own = buildUsageRead(q({ title: "#2 AI lab by OpenRouter market share week of November 23?" }), { place: 2, weekStart: "2026-11-23" }, t, NOW)!;
  assert.match(own.label, /this question's week/);
  // A table newer than the question's week says nothing.
  assert.equal(buildUsageRead(q(), { place: 2, weekStart: "2026-11-16" }, t, NOW), null);
});

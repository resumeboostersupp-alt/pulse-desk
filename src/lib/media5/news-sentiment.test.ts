// media5: the News and sentiment figures every page shows the same way.
//   node --experimental-strip-types --test src/lib/media5/news-sentiment.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { NS_STATUS, NS_TEST_ID, moveOf, movesLine, spreadLine, spreadOf } from "./news-sentiment.ts";
import { buildView, type RawHeadline } from "../sentiment3.ts";
import { moodMoves } from "./bet-moves.ts";

test("the change is now minus then, rounded; no score on either side gives no change", () => {
  assert.deepEqual(moveOf(20, 12), { then: 12, change: 8 });
  assert.deepEqual(moveOf(null, 12), { then: 12, change: null });
  assert.deepEqual(moveOf(20, null), { then: null, change: null });
  assert.equal(movesLine(20, { d1: moveOf(20, 12), d7: moveOf(20, null) }), "Now +20; 24 hours ago: +12 (up 8); 7 days ago: no score then.");
});

test("articles, distinct sources and the largest source's share", () => {
  const s = spreadOf([{ outlet: "Reuters" }, { outlet: "Reuters" }, { outlet: "CNBC" }, { outlet: "" }]);
  assert.deepEqual(s, { articles: 4, sources: 3, topSource: "Reuters", topShare: 0.5 });
  assert.equal(spreadLine(s), "4 articles from 3 sources; the largest, Reuters, is 50% of them.");
  assert.equal(spreadLine(spreadOf([])), "No matched articles.");
  assert.equal(spreadLine(spreadOf([{ outlet: "Reuters" }])), "1 article from 1 source.");
  assert.equal(NS_TEST_ID, "2026-12-14-media5-lean-next-move");
  assert.equal(NS_STATUS, "context, not tested");
});

const NOW = Date.parse("2026-12-14T12:00:00Z");
const h = (title: string, outlet: string, hoursAgo: number): RawHeadline => ({ title, outlet, source: "board:x", at: new Date(NOW - hoursAgo * 3600_000).toISOString(), snippet: "", url: `https://x.example/${encodeURIComponent(title)}` });
const base = { symbol: "ACME", kind: "equity" as const, name: "Acme Robotics Inc.", notRead: [], readers: [], lookedFor: "stories tagged ACME", experts: [] };

test("a market page's score as it stood 24 hours and 7 days ago uses only the stories published by then", () => {
  const raw = [
    h("Acme Robotics wins $400 million Army contract", "Reuters", 200),
    h("Acme Robotics beats estimates and raises guidance", "Bloomberg", 190),
    h("Acme Robotics shares jump on record orders", "CNBC", 180),
    h("Acme Robotics cuts full-year guidance after a weak quarter", "The Wall Street Journal", 10),
    h("Acme Robotics misses estimates; shares slump", "Financial Times", 5),
  ];
  const v = buildView({ ...base, raw, now: NOW });
  const then24 = buildView({ ...base, raw: raw.filter((r) => Date.parse(r.at) <= NOW - 86_400_000), now: NOW - 86_400_000 });
  assert.equal(v.media.moves.d1.then, then24.media.score.score, "the 24-hour figure is the view as it stood then");
  // 7 days ago only the three good stories (180 to 200 hours old) had been published.
  assert.ok(v.media.moves.d7.then != null && v.media.moves.d7.then > 0 && v.media.moves.d7.change! < 0);
  assert.ok(v.media.score.score != null && then24.media.score.score != null);
  assert.equal(v.media.moves.d1.change, Math.round(v.media.score.score! - then24.media.score.score!));
  assert.ok(v.media.moves.d1.change! < 0, "two bad stories in the last day pulled the score down");
  assert.deepEqual(v.media.spread, { articles: 5, sources: 5, topSource: v.media.spread.topSource, topShare: 0.2 });
});

test("a bet's mood change comes from its own forward marks a day and a week before", () => {
  const now = Date.parse("2026-12-20T15:00:00Z");
  const marks = [
    { day: "2026-12-19", outcomeId: "o1", score: 10 },
    { day: "2026-12-13", outcomeId: "o1", score: -30 },
    { day: "2026-12-19", outcomeId: "o2", score: 50 },
  ];
  assert.deepEqual(moodMoves(40, "o1", marks, now), { d1: { then: 10, change: 30 }, d7: { then: -30, change: 70 } });
  assert.deepEqual(moodMoves(40, "o3", marks, now), { d1: { then: null, change: null }, d7: { then: null, change: null } });
  assert.deepEqual(moodMoves(null, "o1", marks, now).d1, { then: 10, change: null });
});

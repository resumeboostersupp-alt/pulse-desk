// bets4 (2026-12-14): liquidity and spread context on every board row, the coverage mood chip per bet, the wider hot
// refresh, and the settling line of the resolved fold. Display only: nothing here ranks, picks or advises.
import { test } from "node:test";
import assert from "node:assert/strict";

test("A: liquidity words name the money resting at the quote, the spread after fees and a depth word by a stated rule", async () => {
  const { liquidityWords, LIQ_RULE } = await import("./bet-card.ts");
  // Deep: two-sided, spread within 2 cents and $1,000 or more resting on each side.
  const deep = liquidityWords({ bid: 0.6, ask: 0.61, bidSize: 4000, askSize: 2500, spreadAfterFees: 0.04 });
  assert.ok(deep);
  assert.equal(deep.depth, "deep");
  assert.equal(deep.resting, "$2.4K bid / $1.5K ask resting");
  assert.equal(deep.spread, "spread 1¢ (4¢ after fees)");
  assert.match(deep.title, /2¢/);
  assert.match(deep.title, /\$1,000/);
  // Thin: a wide spread, however much rests.
  assert.equal(liquidityWords({ bid: 0.2, ask: 0.3, bidSize: 9000, askSize: 9000, spreadAfterFees: 0.12 })?.depth, "thin");
  // Thin: under $100 on either side.
  assert.equal(liquidityWords({ bid: 0.5, ask: 0.51, bidSize: 100, askSize: 50, spreadAfterFees: null })?.depth, "thin");
  // Fair: between the two.
  const fair = liquidityWords({ bid: 0.5, ask: 0.53, bidSize: 1000, askSize: 1000, spreadAfterFees: null });
  assert.equal(fair?.depth, "fair");
  assert.equal(fair?.spread, "spread 3¢");
  // One-sided quote: thin, and says so.
  const one = liquidityWords({ bid: null, ask: 0.04, bidSize: null, askSize: 300, spreadAfterFees: null });
  assert.equal(one?.depth, "thin");
  assert.equal(one?.spread, "no bid");
  // Sizes unknown: the depth comes from the spread alone and never says "deep".
  const nosize = liquidityWords({ bid: 0.5, ask: 0.505, bidSize: null, askSize: null, spreadAfterFees: null });
  assert.equal(nosize?.depth, "fair");
  assert.equal(nosize?.resting, null);
  assert.equal(nosize?.spread, "spread 0.5¢");
  // No quote at all: nothing to say.
  assert.equal(liquidityWords({ bid: null, ask: null, bidSize: null, askSize: null, spreadAfterFees: null }), null);
  assert.equal(LIQ_RULE.deepSpread, 0.02);
});

test("B: the mood chip says which way the coverage leans, how many stories, and that it is not tested", async () => {
  const { moodChip } = await import("./bet-card.ts");
  const c = moodChip({ word: "leans yes", n: 7, label: "Yes" }, "2026-12-14-sentiment4-bet-leadlag");
  assert.ok(c);
  assert.equal(c.text, "news leans Yes · 7 stories");
  assert.equal(c.tone, "up");
  assert.match(c.title, /not tested/);
  assert.match(c.title, /2026-12-14-sentiment4-bet-leadlag/);
  assert.equal(moodChip({ word: "leans no", n: 4, label: "Chiefs" }, "x")?.text, "news leans against Chiefs · 4 stories");
  assert.equal(moodChip({ word: "split", n: 5, label: "Yes" }, "x")?.text, "news split · 5 stories");
  assert.equal(moodChip({ word: "reporting", n: 3, label: "Yes" }, "x")?.tone, "flat");
  // No coverage, or too little to lean: no chip (the media column says so already).
  assert.equal(moodChip({ word: "none", n: 0, label: "Yes" }, "x"), null);
  assert.equal(moodChip({ word: "thin", n: 1, label: "Yes" }, "x"), null);
  assert.equal(moodChip(null, "x"), null);
});

test("C: the hot step asks up to 200 bets per exchange: the most traded, then traded bets closing within a day", async () => {
  const { HOT_PER_VENUE, HOT_TOP, HOT_CLOSING, HOT_PICK_SQL } = await import("./bets-board.ts");
  assert.equal(HOT_TOP, 150);
  assert.equal(HOT_CLOSING, 50);
  assert.equal(HOT_PER_VENUE, 200);
  assert.match(HOT_PICK_SQL, /where venue = \$1/);
  assert.match(HOT_PICK_SQL, /order by volume_day desc limit 150/);
  assert.match(HOT_PICK_SQL, /closes_at <= now\(\) \+ interval '24 hours'/);
  assert.match(HOT_PICK_SQL, /order by closes_at limit 50/);
  // Each pick says why it was asked, so the job's note can count both.
  assert.match(HOT_PICK_SQL, /'top' as why/);
  assert.match(HOT_PICK_SQL, /'closing' as why/);
});

test("D: the settling line counts markets past their close still waiting, and how long after the close the site found results", async () => {
  const { settleSummary, settleLine } = await import("./bets-board.ts");
  const now = Date.parse("2026-12-14T12:00:00Z");
  const s = settleSummary(
    { waiting: 12, oldestClose: "2026-12-10T12:00:00Z" },
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 30].map((h) => ({ lagHours: h, voided: false })).concat([{ lagHours: 2, voided: true }]),
  );
  assert.equal(s.waiting, 12);
  assert.equal(s.found, 11);
  assert.equal(s.voided, 1);
  assert.equal(s.medianHours, 5);
  assert.equal(s.p90Hours, 9);
  const line = settleLine(s, now);
  assert.match(line, /12 markets the site has asked about are past their close and waiting for a result; the oldest closed 4 days ago/);
  assert.match(line, /11 results found in the last 7 days, the settled ones a median 5 h after the close \(9 in 10 within 9 h\); 1 voided/);
  // Nothing waiting, nothing found.
  assert.equal(settleLine(settleSummary({ waiting: 0, oldestClose: null }, []), now), "No market is waiting past its close, and no result was found in the last 7 days.");
  // Only voids: counted, not timed.
  assert.equal(settleLine(settleSummary({ waiting: 0, oldestClose: null }, [{ lagHours: 900, voided: true }]), now), "No market is waiting past its close. 1 result found in the last 7 days; 1 voided.");
  // Negative lags (a result found before the stored close: a market settled early) count as 0 h, never below.
  assert.equal(settleSummary({ waiting: 0, oldestClose: null }, [{ lagHours: -3, voided: false }]).medianHours, 0);
});

// Stage 2, page weight. Live check 49312574573: the bets, kalshi and polymarket "all" views on a phone rendered 33-35k
// words (budget 15,000) and were 78-85k px tall (budget 12,000); every sub-view carried 18.7k words because each other
// sub-view's content was mounted hidden; data settled in 4.1-10.1 s. Now only the open sub-view mounts, and on
// Everything every part but Today's opportunities waits behind a one-line "Show …" button (View defer).
import { readFileSync } from "node:fs";
const source = (f: string) => readFileSync(new URL(`../components/${f}`, import.meta.url), "utf8");
const viewsIn = (src: string) => [...src.matchAll(/<View k="([^"]+)"([^>]*)>/g)].map((m) => ({ k: m[1], attrs: m[2] }));

test("page weight: every bet sub-view but the default mounts when opened, and waits behind a button on Everything", () => {
  const views = [...viewsIn(source("bets.tsx")), ...viewsIn(source("bet-value.tsx"))];
  const keys = views.map((v) => v.k).sort();
  assert.deepEqual(keys, ["events", "markets", "mismatches", "opportunities", "questions", "record"]);
  for (const v of views) {
    if (v.k === "opportunities") assert.match(v.attrs, /\blazy\b/, "the default mounts only when shown (not under another sub-tab)");
    else assert.match(v.attrs, /\bdefer\b/, `${v.k} waits behind its button on Everything`);
  }
  // The live exchange prices are asked only once the question list is on screen.
  assert.match(source("bets.tsx"), /useViewLive\("questions", true\)/);
  assert.match(source("bets.tsx"), /if \(!questionsLive\) return;/);
});

test("page weight: View defer draws a Show button on Everything, opens on press, on a search hit and on openPanel", () => {
  const src = source("ui/page-views.tsx");
  assert.match(src, /defer = false/);
  assert.match(src, /data-deferred=""/);
  assert.match(src, /onClick=\{\(\) => openDeferred\(keys\[0\]\)\}/);
  assert.match(src, /activeRef\.current === ALL_VIEW\) openDeferredRef\.current\(key\)/);
  // A part's own sub-tab never holds it back.
  // tabs7-b: `deferred` is `defer`, or a tab that folds Everything (foldsInAll).
  assert.match(src, /const held = deferred && onAll && !opened\.has\(keys\[0\]\);/);
  assert.match(src, /const deferred = defer \|\| /);
});

test("market coverage: the figure row says when the board's read reached its cap", async () => {
  const { betKpis } = await import("./bet-card.ts");
  const base = { venue: "kalshi", asOf: null, subjects: [{ subject: "Sports", n: 20000, filters: {} }], lead: { movers: [], volume: [] } };
  assert.equal(betKpis({ ...base, read: 20000, capped: true })[0].sub, "1 subjects · read capped at 20,000");
  assert.match(betKpis({ ...base, read: 20000, capped: true })[0].title, /reached that cap/);
  assert.equal(betKpis({ ...base, read: 900, capped: false })[0].sub, "1 subjects");
});

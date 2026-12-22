// "What people are saying": the pure assembly (sentiment3, 2026-12-12).
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildView, classOf, cotPart, entityFor, etfPart, fundingPart, insiderPart, optionsPart, PUBLIC_NOTE, readItems, shortPart, storeLimits, type RawHeadline } from "./sentiment3.ts";

const NOW = Date.parse("2026-12-12T12:00:00Z");
const at = (d: number) => new Date(NOW - d * 86_400_000).toISOString();
const h = (title: string, outlet: string, source: string, d = 1, snippet = "", url = `https://x.example/${encodeURIComponent(title)}`): RawHeadline => ({ title, outlet, source, at: at(d), snippet, url });

test("voices are told apart: the company's releases and paid alerts are shown and never counted as media", () => {
  const e = entityFor("equity", "ACME", "Acme Robotics Inc.")!;
  const items = readItems([
    h("Acme Robotics Reports Record Third Quarter Revenue", "PR Newswire (all releases)", "prnewswire"),
    h("ACME ALERT: Rosen Law Firm Reminds Acme Robotics Investors of Lead Plaintiff Deadline in Class Action", "PR Newswire (all releases)", "prnewswire"),
    h("Acme Robotics wins $400 million Army contract", "Reuters", "board:reuters"),
    h("Why Acme Robotics Stock Is a Buy", "Nasdaq.com news by ticker", "nasdaq-ticker", 1, "Key PointsAcme is growing."),
    h("3 Robotics Stocks to Watch: Acme Robotics, Beta, Gamma", "Benzinga (all news)", "benzinga"),
  ], e, "equity");
  const by = (re: RegExp) => items.find((i) => re.test(i.title))!;
  assert.deepEqual([by(/Reports Record/).voice, by(/Reports Record/).counted], ["company", false]);
  assert.deepEqual([by(/ALERT/).voice, by(/ALERT/).counted], ["promoter", false]);
  assert.deepEqual([by(/Army/).voice, by(/Army/).tier, by(/Army/).counted, by(/Army/).stance], ["media", 1, true, "positive"]);
  assert.deepEqual([by(/Is a Buy/).tier, by(/Is a Buy/).counted], [0, false], "a stock-pick mill is shown, not counted");
  assert.deepEqual([by(/to Watch/).level, by(/to Watch/).counted], ["mention", false]);
  assert.ok(by(/Army/).cues.some((c) => /wins/.test(c)), "the deciding word is kept for the hover");
});

test("a syndicated copy is one story, and the better outlet stands for it", () => {
  const e = entityFor("equity", "ACME", "Acme Robotics Inc.")!;
  const items = readItems([h("Acme Robotics cuts full-year guidance after weak quarter", "Some Blog", "x", 2), h("Acme Robotics cuts full-year guidance after weak quarter - Reuters", "Reuters", "board:reuters", 1.9)], e, "equity");
  assert.equal(items.length, 1);
  assert.equal(items[0].outlet, "Reuters");
});

const base = { symbol: "ACME", kind: "equity" as const, name: "Acme Robotics Inc.", notRead: [], readers: [], lookedFor: "stories tagged ACME", now: NOW };

test("empty state: says what was looked for and never invents a public reading", () => {
  const v = buildView({ ...base, raw: [], experts: [] });
  assert.equal(v.media.score.score, null);
  assert.equal(v.media.word, "no independent coverage");
  assert.equal(v.media.picks.length, 0);
  assert.equal(v.media.lookedFor, "stories tagged ACME");
  assert.equal(v.media.publicNote, PUBLIC_NOTE);
  assert.match(v.media.publicNote, /not read/);
  assert.equal(v.experts.blend.score, null);
  assert.equal(v.disagreement.kind, "none");
});

test("own-voice line: a store that is mostly the company's releases says so, with the independent count", () => {
  const raw = [1, 2, 3, 4].map((d) => h(`Acme Robotics Announces Product ${d}`, "PR Newswire (all releases)", "prnewswire", d)).concat([h("Acme Robotics wins Army contract", "Reuters", "board:reuters", 1)]);
  const v = buildView({ ...base, raw, experts: [] });
  assert.match(v.media.ownVoiceLine!, /Mostly the company's own releases: 4 of the 5 stored stories about it; independent coverage: 1\./);
  assert.equal(v.media.counts.independent, 1);
  assert.equal(v.media.word, "too few to score");
  assert.equal(v.experts.company.length, 4);
});

test("the media lean is not worded while the class's stance rule is under the bar; the counts still show", () => {
  const raw = [h("Acme Robotics wins Army contract", "Reuters", "a", 1), h("UBS upgrades Acme Robotics to Buy from Neutral", "CNBC", "b", 2), h("Acme Robotics beats estimates, raises guidance", "Bloomberg", "c", 3)];
  const v = buildView({ ...base, raw, experts: [optionsPart({ calls: 100, puts: 900, pct: 0.05 }, "2026-12-11", NOW), shortPart({ date: "2026-11-28", change: 0.5, daysToCover: 6, daysToCoverBefore: 3, split: false }, NOW)] });
  assert.equal(v.media.score.score, 100);
  assert.equal(v.media.gate.shown, false);
  assert.equal(v.media.word, "unclear");
  assert.deepEqual([v.media.score.up, v.media.score.down], [3, 0]);
  assert.match(v.disagreement.line, /^Not judged/);
  // The analyst action in the headline becomes an expert reading, beside the two stored ones.
  assert.equal(v.experts.analysts.length, 1);
  assert.equal(v.experts.analysts[0].text, "UBS upgraded to Buy from Neutral");
  const keys = v.experts.blend.parts.map((p) => p.key);
  assert.deepEqual(keys, ["options", "short", "analyst-headlines"]);
  assert.equal(v.experts.blend.used, 3);
  assert.equal(v.experts.blend.score, Math.round((100 * (-0.9 + -1 + 1)) / 3));
});

test("expert mappings: each by its own stated rule, stale ones listed and left out", () => {
  assert.equal(optionsPart({ calls: 800, puts: 200, pct: 0.9 }, "2026-12-11", NOW).value, 0.8);
  assert.equal(optionsPart(null, null, NOW).value, null);
  assert.equal(optionsPart({ calls: 8, puts: 2, pct: 0.9 }, "2026-11-20", NOW).stale, true);
  assert.equal(shortPart({ date: "2026-11-28", change: null, daysToCover: 2, daysToCoverBefore: 4, split: false }, NOW).value, 0.5, "less shorting reads positive");
  assert.equal(shortPart({ date: "2026-11-28", change: 3, daysToCover: null, daysToCoverBefore: null, split: false }, NOW).value, -1);
  assert.equal(insiderPart({ bought: 500_000, sold: 0, boughtTrades: 2, soldTrades: 0, planSales: 3, readAt: at(1) }, NOW).value, 1);
  assert.equal(insiderPart({ bought: 50_000, sold: 0, boughtTrades: 1, soldTrades: 0, planSales: 0, readAt: at(1) }, NOW).value, 0, "under $100,000 reads as nothing");
  assert.match(insiderPart({ bought: 0, sold: 900_000, boughtTrades: 0, soldTrades: 2, planSales: 3, readAt: at(1) }, NOW).detail, /3 more sales under pre-set plans are left out/);
  assert.equal(cotPart({ date: "2026-12-08", net: 1000, percentile: 0.75, change: 10 }, "Managed money", "gold futures", NOW).value, 0.5);
  assert.equal(cotPart({ date: "2026-10-01", net: 1000, percentile: 0.75, change: 10 }, "Managed money", "gold futures", NOW).stale, true);
  assert.equal(fundingPart([0.0001, 0.0002, 0.0003], at(0.1), NOW).value, 0.4);
  assert.equal(fundingPart(null, null, NOW).value, null);
  const days = Array.from({ length: 12 }, (_, i) => ({ date: `2026-12-${String(11 - i).padStart(2, "0")}`, net: i < 5 ? 100 : -100 }));
  assert.equal(etfPart(days, NOW).value, 1);
  assert.equal(etfPart(days.slice(0, 4), NOW).value, null);
});

test("every kind of market page gets a class and, where the site has names for it, a profile", () => {
  assert.equal(classOf("equity", "AAPL"), "equity");
  assert.equal(classOf("crypto", "BTC-USD"), "crypto");
  assert.equal(classOf("futures", "CL=F"), "commodity");
  assert.equal(classOf("futures", "ES=F"), "index");
  assert.equal(classOf("fx", "EURUSD=X"), "fx");
  assert.equal(classOf("fx", "EUR"), "fx");
  assert.ok(entityFor("crypto", "BTC-USD", ""));
  assert.ok(entityFor("fx", "JPY=X", ""));
  assert.equal(entityFor("futures", "ZZZ=F", ""), null);
  const v = buildView({ ...base, symbol: "ZZZ=F", kind: "futures", name: "ZZZ", raw: [h("ZZZ futures rise", "Reuters", "a")], experts: [], lookedFor: "The site has no list of names for ZZZ=F, so no stored headline can be matched to it." });
  assert.equal(v.matched, false);
  assert.equal(v.media.all.length, 0);
});

test("known limits: every page says how much of the store is companies' own voice, that analyst consensus and social posts are not read", () => {
  const v = buildView({ ...base, raw: [], experts: [], mix: { stories: 1000, own: 650, media: 330, windowDays: 37 } });
  assert.match(v.limits[0], /1,000 stories/);
  assert.match(v.limits[0], /65% are companies' own or paid releases/);
  assert.ok(v.limits.some((l) => /Analyst consensus .*not read/.test(l)));
  assert.ok(v.limits.some((l) => /Reddit.*not read/.test(l)));
  const coin = storeLimits({ stories: 10, own: 1, media: 9, windowDays: 37 }, "crypto");
  assert.ok(!coin.some((l) => /Analyst consensus/.test(l)), "the analyst line is for stocks and funds");
  assert.match(storeLimits(null, "fx")[0], /could not be counted/);
});

test("plain reading: what it says, what it means and how much to trust it, in short sentences at about grade 8", async () => {
  const { plainSaying } = await import("./sentiment3-plain.ts");
  const { longestSentence, readingGrade } = await import("./plain/readability.ts");
  const raw = [h("Acme Robotics wins Army contract", "Reuters", "a", 1), h("UBS upgrades Acme Robotics to Buy from Neutral", "CNBC", "b", 2), h("Acme Robotics beats estimates, raises guidance", "Bloomberg", "c", 3)];
  const parts = [optionsPart({ calls: 100, puts: 900, pct: 0.05 }, "2026-12-11", NOW), shortPart({ date: "2026-11-28", change: 0.5, daysToCover: 6, daysToCoverBefore: 3, split: false }, NOW)];
  const views = [
    buildView({ ...base, raw, experts: parts }),
    buildView({ ...base, raw: [], experts: [] }),
    buildView({ ...base, raw: raw.slice(0, 1), experts: parts.slice(0, 1) }),
    buildView({ ...base, symbol: "ZZZ-UNKNOWN", kind: "futures" as never, name: "", raw: [], experts: [] }),
  ];
  const lines = views.map((v) => plainSaying(v));
  for (const l of lines) {
    for (const s of [l.says, l.means, l.trust.line]) assert.ok(longestSentence(s).words <= 25, s);
    assert.equal(l.trust.kind, "untested");
    assert.doesNotMatch(`${l.says} ${l.means}`, /\bsessions?\b/i);
  }
  const all = lines.flatMap((l) => [l.says, l.means]).join(" ");
  assert.ok(readingGrade(all) <= 8.5, `reads at grade ${readingGrade(all)}`);
  // The figures are the view's own: the experts' blend and the independent count.
  assert.match(lines[0].says, new RegExp(`Experts (?:lean|are mixed).*\\(${views[0].experts.blend.score! < 0 ? "−" : "\\+"}${Math.abs(views[0].experts.blend.score!)} on a scale`));
  assert.match(lines[0].says, /3 independent stories in 37 days\. Our rule does not read their lean well enough yet/);
  assert.equal(lines[1].says, "No expert reading is here yet. No independent news story about it is stored.");
  assert.equal(lines[1].scale?.pos ?? null, null);
  assert.ok(lines[0].scale?.pos != null);
});

test("sentiment6: a fund that holds one market is read on its page as that market, and only when the page asks for it", () => {
  const raw = [
    h("Gold climbs to a record as the dollar slides", "Reuters", "board:reuters", 1),
    h("Gold prices ease after the Fed holds rates", "CNBC", "cnbc", 2),
    h("GLD sees its biggest inflow in a year", "Bloomberg", "board:bloomberg", 3),
    h("Acme Robotics wins Army contract", "Reuters", "board:reuters", 1),
  ];
  const fund = { ...base, symbol: "GLD", name: "SPDR Gold Shares", raw, experts: [] };
  const page = buildView({ ...fund, fund: "GC=F" });
  assert.equal(page.cls, "commodity", "read as gold, so the page's measured lines are the commodity figures");
  assert.deepEqual(page.tracks, { row: "GC=F", short: "gold" });
  assert.equal(page.media.counts.about, 3, "two gold headlines and the fund's own ticker");
  assert.equal(page.media.all.find((i) => /Acme/.test(i.title))?.level, "unrelated");
  // The daily record never passes `fund`, so it keeps the company matcher.
  const record = buildView(fund);
  assert.equal(record.cls, "equity");
  assert.equal(record.tracks, undefined);
  assert.ok(record.media.counts.about < 3);
});

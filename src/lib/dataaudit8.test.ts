// dataaudit8 (eighth data audit, 2026-12-14): every test here was run on the integrator head first and failed there.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("H0: the currency page's first history read ends by 11 s from navigation, leaving the live check 4 s for the page to draw", async () => {
  // Live checks 49278990828, 49284715820, 49293105938, 49296639324: "Loading history…" cleared 15.1-15.6 s after
  // navigation every time, ~1-1.6 s after the 14 s deadline fired, on a page drawing 13,000 words on a loaded runner.
  const { historyDeadline } = await import("./time-budget.ts");
  const held = new Map<string, number>();
  // First read of the page, hydrated at 0.9 s: 10.1 s left (deadline 11 s from navigation).
  assert.equal(historyDeadline(held, "EURUSD=X", 900), 10_100);
  // The same market asked again before that deadline (the effect ran again): the SAME deadline, never a fresh one.
  assert.equal(historyDeadline(held, "EURUSD=X", 2_000), 9_000);
  // A late hydration still gets a floor of 3 s.
  assert.equal(historyDeadline(new Map(), "EURUSD=X", 10_500), 3_000);
  // After the deadline (Ask again, or another visit): a fresh whole budget.
  assert.equal(historyDeadline(held, "EURUSD=X", 12_000), 11_000);
  // Another market later in the visit: the whole budget.
  assert.equal(historyDeadline(held, "GBPUSD=X", 30_000), 11_000);
});

test("H0: an answer that lands after the budget is still handed over (the chart replaces the 'did not arrive' note)", async () => {
  const { withTimeBudget, BudgetExceeded } = await import("./time-budget.ts");
  let late: string | null = null;
  let release: (v: string) => void = () => {};
  const slow = new Promise<string>((r) => (release = r));
  await assert.rejects(withTimeBudget(() => slow, { askAgainMs: 1_000, totalMs: 20, onLate: (v: string) => (late = v) }), (e: unknown) => e instanceof BudgetExceeded);
  release("bars");
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(late, "bars");
});

test("H0: the desk takes its history budget from historyDeadline and keeps a late answer", () => {
  const src = readFileSync(new URL("../components/desk.tsx", import.meta.url), "utf8");
  assert.match(src, /historyDeadline\(/);
  assert.match(src, /onLate:/);
});

// ---------------------------------------------------------------- the header's "Health: 6 red" (owner, 12-14)
// /api/health at 13:40Z: three daily reds (catalysts-refusal, news-sources-refusals, db-dead) and two source-watch
// alarms (oecd-sdmx, news-sources-refusals), besides the live check.

test("H1: the daily check knows a Nasdaq hold is on the refused-host gate (it passed no host map, so it said 'until a person clears it', red)", () => {
  const src = readFileSync(new URL("./health-daily.server.ts", import.meta.url), "utf8");
  assert.match(src, /readPauses\([^;]*HOST_OF|readPauses\([^;]*hostOf/);
});

test("H1: a hold on a gated host is retired by rule (green, a note), never a red or an amber asking a person to act", async () => {
  const { pauseItem } = await import("./health-daily.ts");
  const it = pauseItem({ key: "gdelt-refusal", source: "GDELT news counts", rule: "manual", at: "2026-12-09T05:00:00Z", until: null, hours: 120, active: true, retry: false, connections: [], hosts: ["gdeltproject.org"], gated: true });
  assert.equal(it.level, "green");
  assert.match(it.text, /retired by rule/);
  assert.doesNotMatch(it.text, /until a person clears it/);
  // audit18 (owner 2026-12-24 "keep holding"): Nasdaq's holds are held, amber, never red, never "until a person clears it".
  const nasdaq = pauseItem({ key: "catalysts-refusal", source: "Nasdaq upcoming catalysts (earnings dates, dividends, splits, IPOs)", rule: "manual", at: "2026-12-09T05:00:00Z", until: null, hours: 120, active: true, retry: false, connections: ["nasdaq", "nasdaq-analyst-insider"], hosts: [], gated: true });
  assert.equal(nasdaq.level, "amber");
  assert.match(nasdaq.text, /held: api\.nasdaq\.com refused since 12-08/);
  assert.doesNotMatch(nasdaq.text, /until a person clears it|retired/);
});

test("H2: a hold on one host of the news pipeline's feed list waits for its own retry: amber with the retry day", async () => {
  const { pauseItem } = await import("./health-daily.ts");
  const it = pauseItem({ key: "news-sources-refusals", source: "News pipeline feeds (press releases, regulators, markets and crypto news)", rule: "manual", at: "2026-12-11T02:00:00Z", until: null, hours: 75, active: true, retry: false, connections: ["coindesk"], hosts: ["www.coindesk.com"], waitsForRetry: true });
  assert.equal(it.level, "amber");
  assert.match(it.text, /www\.coindesk\.com only/);
  assert.match(it.text, /one more try on 2026-12-18 02:00 UTC/);
  // The option readers' hold (host-keyed too, but not a feed list) is still red after a day, as before.
  const whole = pauseItem({ key: "options-refusals", source: "Option chain readers (Cboe, OCC)", rule: "manual", at: "2026-12-11T02:00:00Z", until: null, hours: 30, active: true, retry: false, connections: ["occ"], hosts: ["marketdata.theocc.com"] });
  assert.equal(whole.level, "red");
});

test("H2: the source watch lists the same host-keyed hold as watched (not an alarm), with the retry day", async () => {
  const { judgeSources } = await import("./source-watch.ts");
  const now = Date.parse("2026-12-14T13:00:00Z");
  const v = judgeSources({}, [{ key: "news-sources-refusals", source: "News pipeline feeds", rule: "manual", at: "2026-12-11T02:00:00Z", until: null, hours: 83, active: true, retry: false, connections: ["coindesk"], hosts: ["www.coindesk.com"], waitsForRetry: true }], now);
  assert.deepEqual(v.alarms.map((a) => a.id), []);
  const w = v.watch.find((x) => x.id === "news-sources-refusals");
  assert.ok(w);
  assert.match(w!.text, /one more try on 2026-12-18 02:00 UTC/);
});

test("H2: the header counts one event once: a daily pause item and the source watch's item of the same hold are one", async () => {
  const { healthItems } = await import("./site-health.ts");
  const body = {
    checks: [],
    findings: {
      daily: [{ id: "pause-news-sources-refusals", level: "red", text: "News pipeline feeds: paused itself 3 days ago (until a person clears it)." }],
      sources: [{ id: "news-sources-refusals", text: "News pipeline feeds (www.coindesk.com only; its other hosts are still read): ..." }],
    },
  };
  const items = healthItems(body).filter((i) => /news-sources-refusals/.test(i.id));
  assert.equal(items.length, 1);
});

test("H3: the OECD probe asks what the reader asks (startPeriod, the feed User-Agent), not lastNObservations (answered 500 from the server for 6 days while the reader's own reads were answered)", async () => {
  const { CONNECTIONS, fillProbe } = await import("./connections.ts");
  const c = CONNECTIONS.find((x) => x.id === "oecd-sdmx")!;
  assert.doesNotMatch(c.probe, /lastNObservations/);
  assert.match(fillProbe(c.probe, Date.parse("2026-12-14T12:00:00Z")), /startPeriod=2026-09&format=csvfile/);
  assert.match(c.ua ?? "", /^PulseDesk\/1\.0 \(personal research\)$/);
});

test("H4: universe_names writers leave unchanged rows alone (51% dead rows at the daily check)", () => {
  const src = readFileSync(new URL("./universe-wide.server.ts", import.meta.url), "utf8");
  // the scan copy: only a row whose price, previous close, its note, day or source changes
  assert.match(src, /\(u\.price, u\.prev_close, u\.prev_note, u\.price_day, u\.price_source\) is distinct from \(r\.close, r\.prev, r\.note, \$\{v\.day\}::date, 'yahoo-scan'\)/);
  // Yahoo hits: the second mark only where it is not already set by the first update
  assert.match(src, /yahoo_asked is distinct from \$\{target\}::date/);
});

test("H4: db upkeep vacuums one small table with over 20% dead rows not cleaned in the last hour", async () => {
  const { pickVacuum } = await import("./db-health.ts");
  const now = Date.parse("2026-12-14T05:12:00Z");
  const rows = [
    { table: "universe_names", live: 88_000, dead: 92_069, heapBytes: 40e6, lastVacuum: "2026-12-14T03:10:00Z" },
    { table: "bets", live: 120_000, dead: 90_000, heapBytes: 400e6, lastVacuum: "2026-12-14T01:00:00Z" },
    { table: "kv", live: 15_000, dead: 20_000, heapBytes: 30e6, lastVacuum: "2026-12-14T05:00:00Z" },
    { table: "small", live: 100, dead: 900, heapBytes: 1e5, lastVacuum: null },
  ];
  assert.equal(pickVacuum(rows, now), "universe_names");
  assert.equal(pickVacuum(rows.slice(1), now), null);
});

test("H2: the news pipeline's and event cards' holds are marked as waiting for the watch's retry; readPauses carries it", async () => {
  const { PAUSE_KEYS, readPauses } = await import("./source-watch.ts");
  assert.equal(PAUSE_KEYS["news-sources-refusals"].waitsForRetry, true);
  assert.equal(PAUSE_KEYS["bet-news-refusals"].waitsForRetry, true);
  assert.equal(PAUSE_KEYS["options-refusals"].waitsForRetry, undefined);
  const now = Date.parse("2026-12-14T13:00:00Z");
  const [p] = readPauses([{ key: "news-sources-refusals", value: { "www.coindesk.com": { status: 403, at: "2026-12-11T02:00:00Z" } }, at: "2026-12-11T02:00:00Z" }], now);
  assert.equal(p.waitsForRetry, true);
});

// ---------------------------------------------------------------- the audit
test("A1: a figure written as zero carries no sign, with the true minus (accuracy check 49275545153: Bets '−0 pts today', three rows)", async () => {
  const { signedMinus } = await import("./signed-text.ts");
  assert.equal(signedMinus(-0.4, 0), "0");
  assert.equal(signedMinus(-0.6, 0), "−1");
  assert.equal(signedMinus(0.6, 0), "+1");
  assert.equal(signedMinus(-0.04, 1, { plus: false }), "0.0");
  assert.equal(signedMinus(-12.34, 1, { plus: false }), "−12.3");
  assert.equal(signedMinus(-1234.4, 0, { group: true }), "−1,234");
  assert.equal(signedMinus(Number.NaN, 0), "–");
});

test("A1: every local formatter that chose its sign from the raw value now uses signedMinus", () => {
  const files = ["../components/bet-mood-board.tsx", "../components/fed-money.tsx", "../components/picks-history.tsx", "../components/commodities.tsx", "../components/nflverse-usage.tsx", "../components/nfl-desk.tsx", "../components/model-portfolio.tsx", "./evidence.ts", "./what-changed.ts", "./screen-all.ts", "./macro-markets.ts"];
  for (const f of files) {
    const src = readFileSync(new URL(f, import.meta.url), "utf8");
    assert.doesNotMatch(src, /< 0 \? "[−-]" : ""\}\$\{Math\.abs\(/, f);
    assert.match(src, /signedMinus\(/, f);
  }
});

test("A2: Swing, Tightest Bollinger bands: 'Avg volume' was empty in all 50 rows (live check 49296639324); a stock with no 20 stored Marketstack volumes takes FINRA's average daily volume from its newest short-interest report, named and dated", async () => {
  const { buildView } = await import("./bb-squeeze.ts");
  const n = 300;
  const d = Array.from({ length: n }, (_, i) => new Date(Date.UTC(2025, 0, 1) + i * 86400_000).toISOString().slice(0, 10));
  let x = 3;
  const rnd = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
  const walk = () => { const c = [50]; for (let i = 1; i < n; i++) c.push(c[i - 1] * (1 + 0.02 * (rnd() - 0.5))); return c; };
  const series = new Map([["AAA", { d, c: walk() }], ["BBB", { d, c: walk() }], ["CCC", { d, c: walk() }]]);
  const markets = ["AAA", "BBB", "CCC"].map((s) => ({ s, n: s, sec: "Tech" }));
  const vols = new Map([["AAA", Array.from({ length: 20 }, () => 500)]]);
  const finra = new Map([["AAA", { v: 9, day: "2026-11-28" }], ["BBB", { v: 123_456, day: "2026-11-28" }]]);
  const v = buildView(series, markets, d[n - 1], vols, new Date("2026-12-14T23:00:00Z"), finra);
  const by = new Map(v.rows.map((r) => [r.s, r]));
  assert.equal(by.get("AAA")!.vol20, 500);
  assert.equal(by.get("AAA")!.volFrom ?? null, null, "Marketstack's own 20 days first");
  assert.equal(by.get("BBB")!.vol20, 123_456);
  assert.equal(by.get("BBB")!.volFrom, "FINRA 2026-11-28");
  assert.equal(by.get("CCC")!.vol20, null);
});

test("A2: the collector step reads the FINRA fallback and the column says where each figure is from", () => {
  const srv = readFileSync(new URL("./bb-squeeze.server.ts", import.meta.url), "utf8");
  assert.match(srv, /short_interest_reports/);
  const ui = readFileSync(new URL("../components/bb-squeeze.tsx", import.meta.url), "utf8");
  assert.match(ui, /volFrom/);
});

test("A3: the picks engine's stored headlines say the yearly basis where Buy (top picks) and Model (picks history) show them (accuracy check 49275545153: dom-yearly-basis on buy and model)", async () => {
  const { yearlyBasisHeadline, YEARLY_BASIS } = await import("./model-portfolio.ts");
  const { picksEngineResults } = await import("./picks-engine-results.ts");
  assert.ok(yearlyBasisHeadline(picksEngineResults.headline.buy).includes(`a year after costs (${YEARLY_BASIS})`));
  // The lowest-ranked list's "a year" (no costs: nothing is traded) is the same arithmetic.
  assert.ok(yearlyBasisHeadline(picksEngineResults.headline.avoid).includes(`a year (${YEARLY_BASIS}) from`));
  const top = readFileSync(new URL("./top-picks.server.ts", import.meta.url), "utf8");
  assert.match(top, /yearlyBasisHeadline\(picksEngineResults\.headline\.buy\)/);
  const hist = readFileSync(new URL("../components/picks-history.tsx", import.meta.url), "utf8");
  assert.match(hist, /yearlyBasisHeadline\(r\.headline\.buy\)/);
  assert.match(hist, /yearlyBasisHeadline\(r\.headline\.avoid\)/);
});

test("A4: Short squeeze watch, Next catalyst: a dash in all 38 rows said nothing (live check 49296639324); it now says 'none on file' for a stock the catalyst store read, and 'not covered' for one it never read", async () => {
  const { nextCatalystText } = await import("./squeeze.ts");
  assert.equal(nextCatalystText({ date: "2026-12-18", what: "earnings (confirmed)" }, true), "earnings (confirmed) 2026-12-18");
  assert.equal(nextCatalystText(null, false), "none on file");
  assert.equal(nextCatalystText(null, null), "not covered");
  const ui = readFileSync(new URL("../components/squeeze-watch.tsx", import.meta.url), "utf8");
  assert.match(ui, /nextCatalystText\(r\.nextCatalyst, r\.inputs\.catalyst\)/);
});

test("A5: Track record, Model leaderboard 'Live skill' and Ranges 'Below / above' were a dash in every row (live check 49296639324): they say why", async () => {
  const { skillText } = await import("./leaderboard.ts");
  assert.equal(skillText({ skill: "held 81 in 100 of a said 80", forward: "x", forwardN: 300 }), "held 81 in 100 of a said 80");
  assert.equal(skillText({ skill: null, forward: "2026-12-12-m5-btc15-forward", forwardN: 42 }), "not read yet (42 graded)");
  assert.equal(skillText({ skill: null, forward: null, forwardN: 0 }), "no live record");
  const ui = readFileSync(new URL("../components/models5-scorecard.tsx", import.meta.url), "utf8");
  assert.match(ui, /skillText\(r\)/);
  assert.match(ui, /none graded yet/);
});

test("A6: Kalshi and Bets, everything view: the favourites section kept its heading only when its list answered (live check 49296639324: 'a section the site map lists is not on the page'); loading and a failed read now show the heading with a plain state and Try again", () => {
  const src = readFileSync(new URL("../components/bet-picks.tsx", import.meta.url), "utf8");
  const heads = src.match(/title=\{FAVOURITES_TITLE\}/g) ?? [];
  assert.ok(heads.length >= 3, `heading drawn in ${heads.length} states`);
  assert.match(src, /kind="error" onRetry=/);
});

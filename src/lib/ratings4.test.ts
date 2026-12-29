// ratings4 (the fourth buy-ratings audit, 2026-12-22): failing-first tests on real rows. Run from
// scripts/ratings4-suite.test.mjs. Fixtures: src/lib/__fixtures__/ratings4/ (read 2026-12-22 15:00Z in the database
// window through the site's read-only routes; research/ratings4/ratings-audit.md says what each holds).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { aliasImports, migratedDb, storeShownBuys } from "./test-pglite.ts";

aliasImports();

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`./__fixtures__/ratings4/${name}`, import.meta.url), "utf8"));
type Stored = { closes: Array<{ day: string; close: number; adj_factor: number }>; scan: Array<{ day: string; close: number }>; marketstack: Array<{ day: string; close: number }> };
const union = fixture("union-stocks.json").rows as Record<string, Stored>;
const series = (rows: ReadonlyArray<{ day: string; close: number; adj_factor?: number }>) => {
  const s = [...rows].sort((a, b) => (a.day < b.day ? -1 : 1));
  return { d: s.map((r) => r.day), c: s.map((r) => r.close * (r.adj_factor ?? 1)) };
};

// S1. The join of the scan's closes to the long store let the scan's as-traded close win on every day the two disagreed
// with no clean change of share basis: SITM's four sessions before its 3-for-1 read three times too high, so the
// Signal card's rule read a crash and said Sell (register 2026-12-22-ratings4-union-long-store-wins).
test("S1: SITM, AIIR and MGRT's stored rows: every day the stores disagree takes the long store's close, and SITM has no split-sized fall", async () => {
  const { unionSeries } = await import("./closes-daily.ts");
  for (const s of ["SITM", "AIIR", "MGRT"]) {
    const long = series(union[s].closes);
    const u = unionSeries(series(union[s].scan), long);
    assert.deepEqual(u.series.c, long.c, `${s}: the long store's closes on every day`);
    assert.ok(u.count.disagree + u.count.rebased > 0, `${s}: the disagreements are still counted`);
  }
  const sitm = unionSeries(series(union.SITM.scan), series(union.SITM.closes)).series.c;
  const worst = Math.min(...sitm.slice(1).map((c, i) => c / sitm[i] - 1));
  assert.ok(worst > -0.15, `SITM's worst session ${worst}`);
  // The third stored read agrees with the scan's as-traded closes before the split (Marketstack is as traded): the
  // long store is the one on today's shares, which is what every reader of the joined series needs.
  const ms = new Map(union.SITM.marketstack.map((r) => [r.day, r.close]));
  assert.ok(Math.abs((ms.get("2026-12-04") ?? 0) / 424.311 - 1) < 0.001);
});

// B1. The check compared the page and the Screener only on BUY against not BUY, so SITM's Sell on the Screener against
// "other" on its page counted as the same; a page's "not enough data" against a row with no reading counted as apart.
// The model check named the model's raw call, which no page shows. Undervalued's BUY count had no explanation.
test("B1: the Screener check matches the page by reason code, reads the model as shown, and explains the Undervalued BUY count", async () => {
  const sql = await migratedDb();
  const { writePacks } = await import("./screener-every.server.ts");
  const { measurePack } = await import("./screener-every.ts");
  const { runAudit1 } = await import("./audit1/audit1.server.ts");
  const { previousSession } = await import("./nyse-calendar.ts");
  const day = "2026-12-18";
  const days = [day];
  while (days.length < 260) days.unshift(previousSession(days[0]));
  let x = 7;
  const rnd = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
  const walk = (p: number, drift: number) => ({ d: days, c: days.map(() => (p *= 1 + drift + 0.02 * (rnd() + rnd() + rnd() - 1.5))), v: days.map(() => Math.round(1e6 * (0.5 + rnd()))) });
  const spy = walk(400, 0.0003);
  await sql`insert into closes_daily (symbol, day, close, source) select 'SPY', x.d::date, x.c, 'test' from unnest(${spy.d}::text[], ${spy.c}::float8[]) as x(d, c)`;
  const spyBars = spy.d.map((d, i) => ({ day: d, close: spy.c[i], volume: null }));
  const put = async (symbol: string, verdict: number | null, why: string | null, pack: { d: string[]; c: number[]; v: number[] } | null) => {
    const m = pack ? measurePack(pack, spyBars) : null;
    if (pack) await writePacks(sql, [{ symbol, pack, longRead: day, reseed: false }]);
    await sql`insert into screener_rows (symbol, name, venue, exchange, kind, band, close, day, bars, verdict, reading, liquidity, dollar_vol, in_scan, why) values
      (${symbol}, ${`${symbol} Inc`}, 'listed', 'nyse', 'stock', 'mid', ${m?.close ?? 10}, ${day}::date, ${m?.bars ?? 0}, ${verdict}, ${verdict == null ? null : verdict > 0 ? "buy" : "none"}, 'liquid', 5000000, false, ${why})`;
    return m;
  };
  // A stock whose row carries another not-a-buy reason than its page works out.
  const pack = walk(30, -0.002);
  const m = measurePack(pack, spyBars);
  const other = m.verdict === -1 ? -6 : -1;
  await put("APART", m.verdict != null && m.verdict > 0 ? m.verdict : other, null, pack);
  // A listing with too few closes: no reading on the row, "not enough data" on the page.
  const short = { d: days.slice(-11), c: days.slice(-11).map((_, i) => 5 + i * 0.01), v: days.slice(-11).map(() => 1000) };
  await put("THIN", null, "fewer than 30 stored sessions", short);
  // Model: a Screener BUY the model shows as HOLD with a raw sell call, and one it shows as SELL.
  await put("HELD", 1, null, null);
  await put("SHOWNSELL", 2, null, null);
  await sql`insert into kv (key, value, at) values ('learn1-ratings', ${JSON.stringify({ day, rows: { HELD: [0.4, 0, -1, null], SHOWNSELL: [0.3, -1, -1, null], OTHER: [0.5, 0, 0, null] } })}::jsonb, now())`;
  // Undervalued: 10 rows, top fifth = 2. The two passing stocks are BUYs although one has the list's lowest score.
  for (let i = 0; i < 10; i++) {
    const tier = i < 2 ? "passes" : "unclear";
    const score = i === 1 ? 5 : 90 - i;
    const filed = i === 0 ? "2026-12-19" : "2026-11-01";
    await sql`insert into value_rows (symbol, day, built_at, rank, not_buy, tier, score, valuation, close, market_value, row) values
      (${`V${i}`}, ${day}::date, now(), ${i + 1}, ${i < 2 ? 0 : 1}, ${tier}, ${score}, ${score}, 10, 1e9, ${JSON.stringify({ asOf: { filed, secRead: i === 0 ? "2026-12-20T10:00:00Z" : "2026-12-01T10:00:00Z" } })}::jsonb)`;
  }
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values ('value1-month', 'stocks', '2026-12', now(), 10, ${JSON.stringify({ day: "2026-12-18" })}::jsonb)`;
  // Union: the tally names SITM; its stored rows are the real ones.
  await sql`insert into kv (key, value, at) values ('closes-daily-union', ${JSON.stringify({ day, examples: ["SITM: 4 of 15 shared days differ; the scan's close was used"] })}::jsonb, now())`;
  for (const r of union.SITM.scan) await sql`insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63) values ('SITM', ${r.day}::date, ${r.close}, 0, 0, 0, 0, false, false, false, false) on conflict do nothing`;
  for (const r of union.SITM.closes) await sql`insert into closes_daily (symbol, day, close, adj_factor, source) values ('SITM', ${r.day}::date, ${r.close}, ${r.adj_factor}, 'test') on conflict do nothing`;

  const r = (await runAudit1(sql, new URLSearchParams("family=screener&s=APART,THIN,HELD,SHOWNSELL"))) as {
    agree: { unionDays: Array<Record<string, unknown>>; page: { checked: number; sameCode: number; differ: Array<{ symbol: string; same: boolean; sameCode: boolean; rowWhy: unknown }> } };
    ratings: { model: { shown: { shownSellHere: string[]; rawSellHere: number; notHold: number } }; under: { explain: Record<string, unknown> } };
  };
  const apart = r.agree.page.differ.find((d) => d.symbol === "APART");
  assert.ok(apart && apart.sameCode === false, JSON.stringify(r.agree.page));
  assert.ok(!r.agree.page.differ.some((d) => d.symbol === "THIN"), "no reading on the row and 'not enough data' on the page are the same");
  assert.deepEqual(r.ratings.model.shown.shownSellHere, ["SHOWNSELL"]);
  assert.equal(r.ratings.model.shown.rawSellHere, 2);
  assert.equal(r.ratings.model.shown.notHold, 1);
  const e = r.ratings.under.explain;
  assert.equal(e.buys, 2);
  assert.equal(e.top_fifth, 2);
  assert.equal(e.buys_outside_top_fifth_by_score, 1, JSON.stringify(e));
  assert.equal(e.buys_sec_read_after_cohort, 1);
  assert.equal(e.buys_filed_after_day, 1);
  assert.deepEqual(r.agree.unionDays.map((u) => u.day), ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"], JSON.stringify(r.agree.unionDays).slice(0, 400));
});

// C1. The wording rule, written once (rating-evidence.ts): every stock rating's word comes with its evidence line (the
// live n and the newest grade's date, or when the first grade is due, and the past record where learn8 measured one).
test("C1: every stock board's word has an evidence line with n and a date, and no unproven rating reads plain BUY", async () => {
  const { RECORD_CLOCK, clockOf, ratingEvidence, valueCoverageClause } = await import("./rating-evidence.ts");
  for (const board of Object.keys(RECORD_CLOCK) as Array<keyof typeof RECORD_CLOCK>) {
    for (const call of ["buy", "sell"] as const) {
      const e = ratingEvidence(board, call, { today: "2026-12-22" });
      assert.equal(e.proven, false, `${board} has not passed`);
      assert.ok(!/^(BUY|SELL|STRONG BUY)$/.test(e.word), `${board}: ${e.word}`);
      assert.match(e.line, /^Leans (up|down), not a proven edge: no live call graded yet \(n = 0\)/);
      if (clockOf(board, call).first) assert.match(e.line, /first grade is due \d{4}-\d{2}-\d{2} \(\d+ sessions after \d{4}-\d{2}-\d{2}\)/, board);
    }
  }
  // The dates are the records' own. tests1: a stock's BUY is the stricter rule's, whose record starts on 2027-01-04; the
  // sell side keeps the older rule's, 20 NYSE sessions after its first session with names.
  assert.equal(ratingEvidence("stocks-indicator", "buy", { today: "2026-12-22" }).due, "2027-02-02");
  assert.equal(ratingEvidence("stocks-indicator", "sell", { today: "2026-12-22" }).due, "2027-01-21");
  // Past the due date with no tally read, it says "was due" rather than promising a date gone by.
  assert.match(ratingEvidence("stocks-indicator", "buy", { today: "2027-03-01" }).line, /first grade was due 2027-02-02/);
  // With a tally, the n, the date and the hit rate against the base rate, and still "not a proven edge".
  const live = ratingEvidence("stocks-best", "buy", { live: { graded: 50, hit: 0.46, base: 0.41, asOf: "2027-01-29" } });
  assert.match(live.line, /^Leans up, not a proven edge: live record n = 50 graded to 2027-01-29: 46\.0% went its way after costs, any stock 41\.0%; not judged yet\.$/);
  // tests1: the older rule's past share (41.2% against 40.7%) is no longer quoted beside the stricter rule's BUY.
  assert.doesNotMatch(ratingEvidence("stocks-indicator", "buy").line, /41\.2%|on past dates/);
  assert.match(ratingEvidence("stocks-indicator", "sell").line, /on past dates .*trailed SPY after costs over 20 sessions/);
  // Undervalued: while fewer stocks pass quality than a fifth of the list, the count follows the filings read.
  assert.match(valueCoverageClause(214, 2310), /^Only 214 stocks pass quality, fewer than the top fifth's 462 places/);
  assert.equal(valueCoverageClause(500, 2310), "");
});

// C2. No surface prints a stock rating word without its evidence: each surface that shows one either takes its words
// from rating-evidence.ts or draws the shared badge (signal-card.tsx VerdictBadge), which carries the evidence line.
test("C2: every rating surface reads the one wording rule, and the stale or plain words are gone", () => {
  const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
  const badge = src("../components/signal-card.tsx");
  assert.match(badge, /const ev = board\.startsWith\("stocks-"\) \? ratingEvidence\(board as StockBoard, "buy"/);
  assert.match(badge, /title=\{buy \? \(ev \? \(w\.proven \? ev\.line : strictEvidence\(w\.phrase\)\) :/);
  const SURFACES: Record<string, RegExp> = {
    "../components/signal-card.tsx": /ratingEvidence\(/,
    "../components/signals-today.tsx": /<VerdictBadge /,
    "../components/screener-every.tsx": /<VerdictBadge /,
    "../components/screener-opps.tsx": /PART_TEXT\[p\]\.status/,
    "../components/screener-best.tsx": /PART_TEXT\[p\]\.status/,
    "../components/undervalued-tab.tsx": /title=\{v\.line\}/,
    "../components/model-rating.tsx": /ratingEvidence\("stocks-model"/,
    "../components/price-chart.tsx": /Older uptrend rule that day \(not a BUY call\)/,
    "./tab-buy-line.ts": /ratingWords\(board, "buy"\)/,
    "./screener-opps.ts": /ratingEvidence\("stocks-value", "buy"\)\.line/,
    "./family/mcp-tools.server.ts": /rating-tool\.server/,
  };
  for (const [file, must] of Object.entries(SURFACES)) assert.match(src(file), must, file);
  const STALE = [/label: "BUY reading"/, /label: "Undervalued BUY"/, /Not tested yet unless/, /The rule is not tested yet \(register/];
  for (const file of [...Object.keys(SURFACES), "../components/under10-wide.tsx", "../components/explosive-board.tsx"]) for (const re of STALE) assert.doesNotMatch(src(file), re, `${file}: ${re}`);
});

// B2. The Claude and ChatGPT tools said "everything Pulse Desk shows for one stock" and carried none of its ratings.
test("B2: get_stock's ratings are the stored rows' words with their evidence, the same as the pages", async () => {
  const sql = await migratedDb();
  const { ratingsFor } = await import("./rating-tool.server.ts");
  await sql`insert into screener_rows (symbol, name, venue, exchange, kind, band, close, day, bars, verdict, reading, liquidity, dollar_vol, in_scan) values
    ('CZR', 'Caesars', 'listed', 'nasdaq', 'stock', 'mid', 30, '2026-12-21'::date, 296, 1, 'buy', 'liquid', 9e7, true),
    ('SITM', 'SiTime', 'listed', 'nasdaq', 'stock', 'mid', 172.34, '2026-12-21'::date, 296, -1, 'sell', 'liquid', 9e7, true)`;
  await storeShownBuys(sql, "2026-12-21", ["CZR"]);
  await sql`insert into kv (key, value, at) values ('learn1-ratings', ${JSON.stringify({ day: "2026-12-21", rows: { CZR: [0.4325, 0, -1, null] } })}::jsonb, now())`;
  const czr = await ratingsFor(sql, "CZR");
  assert.equal(czr[0].word, "LEANS UP (strong)", "the stricter rule asks for a strong uptrend, so every BUY it leaves is one");
  assert.match(czr[0].evidence ?? "", /^Leans up, not a proven edge\. On past dates it lost less than the old rule and still trailed SPY after costs/);
  assert.equal(czr[1].rating, "Model rating");
  assert.equal(czr[1].word, "HOLD", "the raw sell call is not what the page shows");
  const sitm = await ratingsFor(sql, "SITM");
  assert.deepEqual([sitm[0].word, sitm[0].reason, sitm[0].evidence], ["NOT A BUY", "Sell signal", null]);
});

// J1 (coordinator 15:30Z, amendment 2026-12-22-ratings4-newest-jump-not-rated): the 18 newest-bar jumps of more than 3x
// with no second store read as prices. Each is put at the end of a year of flat closes at its own close before.
test("J1: an unconfirmed newest close more than 3x from the one before is not rated and shows no moves (real rows)", async () => {
  const { rows } = JSON.parse(readFileSync(new URL("./__fixtures__/ratings4/newest-jumps.json", import.meta.url), "utf8")) as { rows: Array<{ symbol: string; day: string; close: number; before: { day: string; close: number } }> };
  assert.equal(rows.length, 18);
  const { factsOf, indicatorRule, cardReading, verdictOf } = await import("./signals/asset-signal.ts");
  const { measurePack } = await import("./screener-every.ts");
  const { previousSession } = await import("./nyse-calendar.ts");
  let rated = 0;
  for (const r of rows) {
    const days: string[] = [r.day];
    for (let i = 0; i < 300; i++) days.unshift(previousSession(days[0]));
    const closes = days.map((_, i) => (i === days.length - 1 ? r.close : r.before.close * (1 + 0.002 * Math.sin(i))));
    const bars = days.map((day, i) => ({ day, close: closes[i], volume: 1e6 }));
    const f = factsOf(bars, "equity", bars.map((b, i) => ({ day: b.day, close: 400 + i })));
    assert.ok(f, r.symbol);
    const rule = indicatorRule(f, bars.length);
    const v = verdictOf(cardReading(rule, []), rule, f);
    if (v.code !== -7 || !/not rated: the newest close is/.test(v.reason)) rated++;
    const m = measurePack({ d: days, c: closes, v: closes.map(() => 1e6) } as never, []);
    assert.equal(m.ret1, null, `${r.symbol} day move shown`);
    assert.equal(m.verdict, null, `${r.symbol} rated in Every stock`);
    assert.equal(m.high52, null, `${r.symbol} read as a 52-week high`);
  }
  assert.equal(rated, 0, `${rated} of 18 jumps still rated`);
  // A real move under 3x is still read.
  const { newestJump } = await import("./ratings4/newest-jump.ts");
  assert.equal(newestJump([1, 2.9]), null);
  assert.equal(newestJump([1, 0.34]), null);
  assert.ok(newestJump([0.019, 1.35])! > 70);
});

// X1 (register 2026-12-22-ratings4-buy-challengers-forward): the formation rows read nothing later than the session,
// and each cell is judged only against all of the session's BUYs, with its registered bar.
test("X1: the two BUY challengers' formation, per-session difference and bar", async () => {
  const { challengerRows, sessionDiff, cellReport, BAR } = await import("./ratings4/challengers.ts");
  const buys = [{ s: "AAA", code: 1, close: 10 }, { s: "BBB", code: 2, close: 4 }, { s: "SITM", code: 1, close: 150 }, { s: "LAG", code: 1, close: 20 }];
  const sessions = (s: string) => (s === "BBB" ? 200 : 300);
  // A list dated after the session is not read (no lookahead).
  const later = challengerRows(buys, sessions, new Set(["SITM"]), { day: "2026-12-23", symbols: ["LAG"] }, "2026-12-22");
  assert.deepEqual(later.map((r) => r[4]), [null, null, null, null]);
  const rows = challengerRows(buys, sessions, new Set(["SITM"]), { day: "2026-12-21", symbols: ["LAG"] }, "2026-12-22");
  assert.deepEqual(rows.map((r) => [r[0], r[2], r[3], r[4]]), [["AAA", 0, 0, 0], ["BBB", 1, 0, 0], ["SITM", 0, 1, 0], ["LAG", 0, 0, 1]]);
  const ex = new Map([["AAA", 0.02], ["BBB", -0.01], ["SITM", 0.05], ["LAG", -0.06]]);
  const av = sessionDiff("avoid", rows, ex)!;
  assert.equal(av.kept, 3);
  assert.ok(Math.abs(av.diff - (0.02 - 0.01 + 0.05) / 3 + (0.02 - 0.01 + 0.05 - 0.06) / 4) < 1e-12);
  const ab = sessionDiff("abstain", rows, ex)!;
  assert.equal(ab.kept, 2); // AAA and LAG: BBB is thin, SITM apart
  assert.equal(sessionDiff("avoid", later, ex), null);
  // Not judged before 60 sessions or the date; then the bar.
  const one = { diff: 0.01, kept: 9, of: 10 };
  assert.equal(cellReport("avoid", Array(59).fill(one), "2027-03-01").verdict, "not judged yet");
  const wobble = Array.from({ length: BAR.minSessions }, (_, i) => ({ diff: 0.01 + 0.002 * Math.sin(i), kept: 9, of: 10 }));
  assert.equal(cellReport("avoid", wobble, "2027-03-01").verdict, "passes");
  assert.equal(cellReport("avoid", wobble.map((x) => ({ ...x, kept: 7 })), "2027-03-01").verdict, "does not pass"); // keeps under 80%
  assert.equal(cellReport("abstain", Array(10).fill(one), BAR.judgeBy).verdict, "void");
});

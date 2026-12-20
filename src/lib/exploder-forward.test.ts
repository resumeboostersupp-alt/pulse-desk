// Tests for the forward test of the exploder score (register 2026-12-02-exploder-score-forward).
// No network: fixtures are the cached Yahoo charts under data/cache/ (the cheap-stock study's
// stock cache and the exploder study's market cache). Tests that need the cache skip without it.
//
//   node --experimental-strip-types --test src/lib/exploder-forward.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as L from "../../scripts/exploder-lib.mjs";
// The study's own parsers, loaded by URL so the type checker does not type-check those scripts.
const { parseChart } = (await import(new URL("../../scripts/backtest-cheap-stocks.mjs", import.meta.url).href)) as { parseChart: (json: unknown) => Bars };
const { CUTOFF, parseMarket } = (await import(new URL("../../scripts/backtest-exploder.mjs", import.meta.url).href)) as { CUTOFF: string; parseMarket: (json: unknown) => Closes };
import { exploderScore, type ExploderGroups } from "./exploder-score.ts";
import { cheapUniverse } from "./cheap-universe-data.ts";
import { exploderForwardList } from "./exploder-forward-list.ts";
import {
  FIRST_WEEK,
  FORWARD,
  FUNDS,
  READ_IDS,
  REGISTERED_ON,
  cutBars,
  forwardTally,
  gradeDay,
  gradeMember,
  groupsForDay,
  judgeWeeks,
  nextSession,
  packOutcomes,
  parseBars,
  parseCloses,
  pickDaysBefore,
  pickWindow,
  readStock,
  scoreDay,
  sectorFund,
  weekLastSession,
  type Bars,
  type Closes,
  type Member,
  type MemberOutcome,
  type WeekRecord,
} from "./exploder-forward.ts";

const CACHE = fileURLToPath(new URL("../../data/cache/", import.meta.url));
const stockFile = (s: string) => `${CACHE}cheap-stocks-yahoo-${s}.json`;
const marketFile = (s: string) => `${CACHE}exploder/yahoo-${s.replace(/[^A-Za-z0-9.=-]/g, "_")}.json`;
const haveCache = existsSync(marketFile("SPY")) && existsSync(stockFile("AAPL"));
const readJson = (f: string): unknown => JSON.parse(readFileSync(f, "utf8"));

/** A fixed spread of cached stocks: every 97th symbol of the frozen list (symbol order) that has a cache file. */
function fixtureSymbols(n = 40): string[] {
  const all = [...new Set(exploderForwardList.markets.map((m) => m[0]))].sort();
  const out: string[] = [];
  for (let k = 0; k < all.length && out.length < n; k += 97) if (existsSync(stockFile(all[k]))) out.push(all[k]);
  return out;
}
const sectorOf = new Map(exploderForwardList.markets.map((m) => [m[0], m[2]]));

// ------------------------------------------------------------------ the register's numbers

test("the rule numbers are the register's and the study's", () => {
  assert.equal(REGISTERED_ON, "2026-12-02");
  assert.equal(FORWARD.explode, 0.5);
  assert.equal(FORWARD.collapse, 0.4);
  assert.equal(FORWARD.horizon, 60);
  assert.equal(FORWARD.topShare, 0.1);
  assert.equal(FORWARD.minPrice, 1);
  assert.equal(FORWARD.minDollarVolume, 1e6);
  assert.equal(FORWARD.judgeWeeks, 26);
  assert.equal(FORWARD.minWeeks, 13);
  assert.equal(FORWARD.judgeDeadline, "2028-01-31");
  assert.equal(FORWARD.liftBar, 1.5);
  assert.equal(FORWARD.seBar, 2);
  assert.equal(FORWARD.placeboDraws, 200);
  assert.equal(FORWARD.placeboBeat, 0.95);
  assert.equal(FORWARD.placeboMaxClear, 0.1);
  assert.deepEqual(READ_IDS, [1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15]);
  assert.deepEqual([...FUNDS].sort(), [...L.SECTOR_FUNDS].sort());
  assert.equal(L.RULE.lookback + 1, FORWARD.minBars);
  assert.equal(exploderForwardList.builtAt.slice(0, 10), FORWARD.frozenListDate, "the frozen stock list");
});

test("the test's own copy of the stock list is the cheap list as built on the frozen date (audit H4)", () => {
  const symbols = exploderForwardList.markets.map((m) => m[0]);
  assert.equal(new Set(symbols).size, symbols.length, "each symbol once");
  assert.deepEqual(symbols, [...symbols].sort(), "in symbol order");
  // While the cheap list is still the frozen build, the copy must match it exactly, less the non-common listings lists1
  // dropped from the cheap list on 2026-12-20 (the frozen copy keeps them: register 2026-12-20-lists1-scan-lists-common-
  // shares-only grades it as recorded); after a rebuild the copy stands alone.
  if (cheapUniverse.builtAt === exploderForwardList.builtAt) {
    const pruned = new Set((cheapUniverse.pruned?.dropped ?? []).map((d) => d.s));
    const seen = new Map<string, [string, string]>();
    for (const m of cheapUniverse.markets) if (!seen.has(m.s)) seen.set(m.s, [m.n, m.sec]);
    assert.deepEqual(exploderForwardList.markets.filter((m) => !pruned.has(m[0])), [...seen].map(([s, [n, sec]]) => [s, n, sec]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)));
  }
});

// ------------------------------------------------------------------ calendar

test("pick days are the week's last session, with NYSE holidays left out", () => {
  assert.equal(FIRST_WEEK, "2026-12-04");
  assert.equal(weekLastSession("2026-11-23"), "2026-11-27", "Thanksgiving week ends on its Friday half day");
  assert.equal(weekLastSession("2026-12-21"), "2026-12-24", "Christmas Friday is closed");
  assert.equal(weekLastSession("2027-03-22"), "2027-03-25", "Good Friday 2027");
  assert.equal(weekLastSession("2026-07-01"), "2026-07-02", "Independence Day observed Friday 2026-07-03");
  assert.equal(weekLastSession("2026-12-06"), "2026-12-04", "a Sunday belongs to the week before it");
  assert.equal(nextSession("2026-12-04"), "2026-12-07");
  assert.equal(nextSession("2027-01-15"), "2027-01-19", "Martin Luther King Day");
  assert.deepEqual(pickDaysBefore("2026-12-26"), ["2026-12-04", "2026-12-11", "2026-12-18", "2026-12-24"]);
  assert.deepEqual(pickDaysBefore("2026-12-24"), ["2026-12-04", "2026-12-11", "2026-12-18"]);
});

test("the read window opens after the last close and shuts at 13:30 UTC on the next session", () => {
  assert.deepEqual(pickWindow(new Date("2026-12-04T21:29:00Z"))?.day, "2026-11-27");
  assert.equal(pickWindow(new Date("2026-12-04T21:29:00Z"))?.open, false);
  const w = pickWindow(new Date("2026-12-04T21:30:00Z"))!;
  assert.deepEqual(w, { day: "2026-12-04", opensAt: "2026-12-04T21:30:00Z", shutsAt: "2026-12-07T13:30:00Z", open: true });
  assert.equal(pickWindow(new Date("2026-12-06T12:00:00Z"))?.open, true);
  assert.equal(pickWindow(new Date("2026-12-07T13:29:59Z"))?.open, true);
  assert.equal(pickWindow(new Date("2026-12-07T13:30:00Z"))?.open, false);
  assert.equal(pickWindow(new Date("2026-12-24T22:00:00Z"))?.shutsAt, "2026-12-28T13:30:00Z");
});

// ------------------------------------------------------------------ parsing is the study's

test("bars are parsed exactly as the study parsed them", { skip: !haveCache }, () => {
  for (const s of fixtureSymbols(15)) {
    const json = readJson(stockFile(s));
    assert.deepEqual(parseBars(json), parseChart(json), s);
  }
  for (const s of ["SPY", ...FUNDS]) {
    const json = readJson(marketFile(s));
    assert.deepEqual(cutBars(parseCloses(json), CUTOFF), parseMarket(json), s);
  }
});

// ------------------------------------------------------------------ groups: the study's path and the forward path

type StudyRow = { symbol: string; vals: number[] };

/** The study's path (scripts/backtest-exploder.mjs loadPanel and the fifths loop) for one grid date. */
function studyGroups(stocks: Map<string, Bars>, spy: Closes, funds: Record<string, Closes>, day: string) {
  const spyMap = new Map(spy.days.map((d, k) => [d, spy.closes[k]]));
  const rows: StudyRow[] = [];
  for (const [symbol, raw] of stocks) {
    let n = raw.days.length;
    while (n && raw.days[n - 1] > CUTOFF) n -= 1;
    const days = raw.days.slice(0, n);
    const c = raw.closes.slice(0, n);
    const v = raw.volumes.slice(0, n);
    const k = days.indexOf(day);
    if (k < L.RULE.lookback || !L.eligible(c, v, k) || !L.outcomeAt(c, k)) continue;
    const fundSym = L.SECTOR_FUND[sectorOf.get(symbol) ?? ""] ?? null;
    const fund = fundSym ? funds[fundSym] : null;
    const fundMap = fund ? new Map(fund.days.map((d, j) => [d, fund.closes[j]])) : null;
    const spyA = days.map((d) => spyMap.get(d) ?? NaN);
    const fundA = fundMap ? days.map((d) => fundMap.get(d) ?? NaN) : null;
    rows.push({ symbol, vals: L.companyValues(c, v, k, spyA, fundA) });
  }
  const groups = new Map<string, ExploderGroups>(rows.map((r) => [r.symbol, {}]));
  for (const cand of L.CANDIDATES.filter((x) => x.kind === "company")) {
    const f = L.fifths(rows.map((r) => r.vals[cand.id - 1]));
    rows.forEach((r, k) => {
      if (f[k] >= 0 && (READ_IDS as number[]).includes(cand.id)) (groups.get(r.symbol) as Record<number, number>)[cand.id] = f[k] + 1;
    });
  }
  // Month: the study's calendar-month table, group = month number.
  for (const g of groups.values()) g[30] = Number(day.slice(5, 7));
  return { rows, groups };
}

/** The forward path: bars cut at the day, readings stored compactly (JSON round trip as in kv), fifths, score. */
function forwardMembers(stocks: Map<string, Bars>, spy: Closes, funds: Record<string, Closes>, day: string): Member[] {
  const slice: Record<string, [number, Array<number | null>]> = {};
  for (const [symbol, bars] of stocks) {
    const fundSym = sectorFund(sectorOf.get(symbol) ?? "");
    const r = readStock(bars, day, spy, fundSym ? funds[fundSym] : null);
    if (r.status === "eligible") slice[symbol] = [r.close, r.reading];
  }
  const stored = JSON.parse(JSON.stringify(slice)) as typeof slice;
  return Object.entries(stored)
    .map(([symbol, [close, reading]]) => ({ symbol, close, reading }))
    .sort((a, b) => (a.symbol < b.symbol ? -1 : 1));
}

function loadFixtures() {
  const stocks = new Map<string, Bars>();
  for (const s of fixtureSymbols(40)) stocks.set(s, parseBars(readJson(stockFile(s))));
  const spy = parseCloses(readJson(marketFile("SPY")));
  const funds: Record<string, Closes> = {};
  for (const f of FUNDS) funds[f] = parseCloses(readJson(marketFile(f)));
  return { stocks, spy, funds };
}

test("on cached bars, the forward path gives the study's readings, groups and scores", { skip: !haveCache }, () => {
  const { stocks, spy, funds } = loadFixtures();
  let compared = 0;
  for (const day of ["2023-11-29", "2025-03-26", "2026-06-05"]) {
    const study = studyGroups(stocks, spy, funds, day);
    const members = forwardMembers(stocks, spy, funds, day);
    const bySym = new Map(members.map((m) => [m.symbol, m]));
    assert.ok(study.rows.length >= 15, `${day}: enough fixture stocks (${study.rows.length})`);
    // Every study stock-day is eligible forward, with the same readings bit for bit.
    for (const r of study.rows) {
      const m = bySym.get(r.symbol);
      assert.ok(m, `${day} ${r.symbol} eligible forward`);
      READ_IDS.forEach((id, j) => {
        const a = r.vals[id - 1];
        const b = m!.reading[j];
        if (Number.isFinite(a)) assert.ok(Object.is(a, b) || (a === 0 && b === 0), `${day} ${r.symbol} condition ${id}: ${a} vs ${b}`);
        else assert.equal(b, null, `${day} ${r.symbol} condition ${id} blank`);
      });
    }
    // Forward-only stocks are only those the study left out for lack of 60 later bars.
    for (const m of members) {
      if (study.groups.has(m.symbol)) continue;
      const raw = cutBars(stocks.get(m.symbol)!, CUTOFF);
      assert.equal(L.outcomeAt(raw.closes, raw.days.indexOf(day)), null, `${day} ${m.symbol} is forward-only only for want of later bars`);
    }
    // On the same set of stocks, the groups and the scores are identical.
    const same = members.filter((m) => study.groups.has(m.symbol));
    const g = groupsForDay(same, day);
    same.forEach((m, k) => {
      assert.deepEqual(g[k], study.groups.get(m.symbol), `${day} ${m.symbol} groups`);
      assert.equal(exploderScore(g[k]), exploderScore(study.groups.get(m.symbol)!), `${day} ${m.symbol} score`);
      compared += 1;
    });
  }
  assert.ok(compared >= 45, `compared ${compared} stock-days`);
});

test("eligibility is the study's, less the 60 later bars", { skip: !haveCache }, () => {
  const { stocks, spy, funds } = loadFixtures();
  let checked = 0;
  for (const [symbol, bars] of stocks) {
    const raw = cutBars(bars, CUTOFF);
    for (let k = 200; k + 60 < raw.days.length; k += 37) {
      const day = raw.days[k];
      const fundSym = sectorFund(sectorOf.get(symbol) ?? "");
      const forward = readStock(bars, day, spy, fundSym ? funds[fundSym] : null).status === "eligible";
      assert.equal(forward, L.eligible(raw.closes, raw.volumes, k), `${symbol} ${day}`);
      checked += 1;
    }
  }
  assert.ok(checked > 500);
});

test("nothing after the pick day is read", { skip: !haveCache }, () => {
  const { stocks, spy, funds } = loadFixtures();
  const day = "2025-03-26";
  const before = forwardMembers(stocks, spy, funds, day);
  // Scramble every bar after the day: readings must not move.
  const scrambled = new Map<string, Bars>();
  for (const [s, b] of stocks) scrambled.set(s, { days: b.days, closes: b.closes.map((c, k) => (b.days[k] > day ? c * 7.3 : c)), volumes: b.volumes.map((v, k) => (b.days[k] > day ? 0 : v)) });
  const spyS = { days: spy.days, closes: spy.closes.map((c, k) => (spy.days[k] > day ? c / 3 : c)) };
  assert.deepEqual(forwardMembers(scrambled, spyS, funds, day), before);
});

// ------------------------------------------------------------------ hand-made bars

function series(n: number, f: (k: number) => number, vol = 1e6): Bars {
  const days: string[] = [];
  let d = Date.parse("2025-01-01T00:00:00Z");
  while (days.length < n) {
    const w = new Date(d).getUTCDay();
    if (w !== 0 && w !== 6) days.push(new Date(d).toISOString().slice(0, 10));
    d += 86400000;
  }
  return { days, closes: days.map((_, k) => f(k)), volumes: days.map(() => vol) };
}

test("a stock needs a bar on the day, 251 bars, $1 and $1 million a day", () => {
  const spy = series(300, (k) => 100 + k * 0.1);
  const good = series(300, (k) => 10 + Math.sin(k / 5));
  const day = good.days[280];
  assert.equal(readStock(good, day, spy, null).status, "eligible");
  assert.equal(readStock(good, "2099-01-01", spy, null).status, "no-bar");
  assert.equal(readStock(cutBars(good, good.days[249]), good.days[249], spy, null).status, "short");
  assert.equal(readStock(cutBars(good, good.days[250]), good.days[250], spy, null).status, "eligible", "251 bars are enough");
  assert.equal(readStock(series(300, () => 0.9, 1e8), day, spy, null).status, "under-price");
  assert.equal(readStock(series(300, () => 5, 1e5), day, spy, null).status, "thin");
  const r = readStock(good, day, spy, null);
  assert.ok(r.status === "eligible" && r.reading[READ_IDS.indexOf(13)] === null, "no sector fund: condition 13 blank");
});

test("ties share a group, blanks get none, and the top tenth breaks ties by symbol", () => {
  const day = "2026-12-04";
  const mk = (symbol: string, x: number, blank = false): Member => ({ symbol, close: 10 + x, reading: READ_IDS.map((id) => (blank && id === 14 ? null : x)) });
  const members = Array.from({ length: 25 }, (_, k) => mk(`S${String(k).padStart(2, "0")}`, Math.floor(k / 5)));
  members.push(mk("ZZ", 4, true), mk("AA", 4));
  const g = groupsForDay(members, day);
  const zz = members.findIndex((m) => m.symbol === "ZZ");
  const aa = members.findIndex((m) => m.symbol === "AA");
  assert.equal(g[zz][14], undefined, "a blank reading has no group");
  assert.equal(g[aa][1], g[members.findIndex((m) => m.symbol === "S24")][1], "equal readings share a fifth");
  assert.equal(g[0][30], 12);
  const { ranked, picks } = scoreDay(members, day);
  assert.equal(picks.length, Math.floor(27 * 0.1));
  for (let k = 1; k < ranked.length; k++) {
    const a = ranked[k - 1];
    const b = ranked[k];
    assert.ok(a.score > b.score || (a.score === b.score && a.symbol < b.symbol), `order at ${k}`);
  }
  assert.deepEqual(picks.map((p) => p.symbol), ranked.slice(0, 2).map((p) => p.symbol));
  // Shuffled input gives the same list.
  assert.deepEqual(scoreDay([...members].reverse(), day).picks, picks);
});

// ------------------------------------------------------------------ grading

test("an outcome reads only the bars after D up to G, from one series", () => {
  const s = series(100, (k) => (k === 30 ? 16 : k === 40 ? 5.9 : 10));
  const D = s.days[10];
  const G = s.days[70];
  const o = gradeMember(s, D, G);
  assert.deepEqual(o, { status: "o", explode: true, collapse: true, ret60: 0 });
  const late = series(100, (k) => (k === 75 ? 100 : 10));
  assert.equal(gradeMember(late, D, G).explode, false, "a bar after G is not read");
  const split = series(100, (k) => (k < 50 ? 20 : 10)); // adjusted afterwards: halved by a later split adjustment
  assert.equal(gradeMember({ days: split.days, closes: split.closes.map((c) => c / 2) }, D, G).ret60, -0.5);
  const stopped = { days: s.days.slice(0, 50), closes: s.closes.slice(0, 50) };
  assert.equal(gradeMember(stopped, D, G).status, "s", "stopped trading: last price kept");
  assert.deepEqual(gradeMember(null, D, G), { status: "n", explode: false, collapse: true, ret60: -1 });
  assert.equal(gradeMember(s, "2000-01-03", G).status, "n", "no bar on D is no price");
});

test("a week is due once SPY has 63 sessions after D, and G is the 60th", () => {
  const spy = series(200, () => 100);
  const D = spy.days[100];
  assert.equal(gradeDay({ days: spy.days.slice(0, 163), closes: spy.closes.slice(0, 163) }, D), null);
  assert.equal(gradeDay({ days: spy.days.slice(0, 164), closes: spy.closes.slice(0, 164) }, D), spy.days[160]);
});

// ------------------------------------------------------------------ tally and verdict

function fakeWeeks(n: number, opts: { pickExplode: number; baseExplode: number; members?: number; startMonth?: number; pickRet?: number; baseRet?: number; seed?: number }): WeekRecord[] {
  const rng = L.mulberry32(opts.seed ?? 7);
  const size = opts.members ?? 200;
  const out: WeekRecord[] = [];
  let day = "2026-12-04";
  for (let w = 0; w < n; w++) {
    const symbols = Array.from({ length: size }, (_, k) => `T${String(k).padStart(4, "0")}`);
    const picks = symbols.slice(0, Math.floor(size * 0.1));
    const list: MemberOutcome[] = symbols.map((s, k) => {
      const pick = k < picks.length;
      const p = pick ? opts.pickExplode : opts.baseExplode;
      const explode = rng() < p;
      const ret = (pick ? (opts.pickRet ?? 0) : (opts.baseRet ?? 0)) + (rng() - 0.5) * 0.2;
      return { status: "o", explode, collapse: rng() < 0.05, ret60: ret };
    });
    out.push({ day, skipped: false, gradedAt: `${day}T23:00:00Z`, symbols, closes: symbols.map((_, k) => (k % 3 === 0 ? 3 : 20)), picks, outcome: packOutcomes("2027-03-01", list) });
    day = weekLastSession(addWeek(day))!;
  }
  return out;
}
const addWeek = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 7 * 86400000).toISOString().slice(0, 10);

test("judging waits for 26 graded weeks, or 2028-01-31 with at least 13", () => {
  const w25 = fakeWeeks(25, { pickExplode: 0.3, baseExplode: 0.08 });
  assert.equal(judgeWeeks(w25, "2027-07-01").judged, false);
  const w30 = fakeWeeks(30, { pickExplode: 0.3, baseExplode: 0.08 });
  const j = judgeWeeks(w30, "2027-07-01");
  assert.equal(j.judged, true);
  assert.equal(j.use.length, 26);
  assert.equal(j.use[25].day, w30[25].day, "the first 26 graded weeks");
  assert.equal(judgeWeeks(fakeWeeks(13, { pickExplode: 0.3, baseExplode: 0.08 }), "2028-01-31").voidReason, null);
  assert.match(judgeWeeks(fakeWeeks(12, { pickExplode: 0.3, baseExplode: 0.08 }), "2028-01-31").voidReason ?? "", /only 12 weeks/);
  // Judged once: 20 weeks graded by the deadline, 10 more after it. The deadline verdict stands;
  // the later weeks never turn it into a 26-week one.
  const late = fakeWeeks(30, { pickExplode: 0.3, baseExplode: 0.08 }).map((w, k) => ({ ...w, gradedAt: k < 20 ? "2028-01-20T23:00:00Z" : "2028-03-01T23:00:00Z" }));
  const jl = judgeWeeks(late, "2028-04-01");
  assert.equal(jl.judged, true);
  assert.equal(jl.use.length, 20, "weeks graded after the deadline do not re-judge");
  const skipped: WeekRecord = { day: "2026-11-27", skipped: true, gradedAt: null, symbols: [], closes: [], picks: [], outcome: null };
  assert.equal(judgeWeeks([skipped, ...w25], "2027-07-01").use.length, 25, "a skipped week is not graded");
});

test("a score that finds exploders holds forward; a random one does not", () => {
  const strong = forwardTally(fakeWeeks(26, { pickExplode: 0.4, baseExplode: 0.06, pickRet: -0.05 }), { today: "2027-08-01" });
  assert.equal(strong.judged, true);
  assert.equal(strong.status, "HOLDS FORWARD");
  assert.equal(strong.worth, "NOT WORTH HOLDING", "lower returns: it finds stocks that move, not winners");
  assert.equal(strong.statusNote, "Judged: it finds stocks that move, not winners.");
  assert.ok((strong.placebo.beatShare ?? 0) >= 0.95);
  assert.ok((strong.placebo.clearShare ?? 1) <= 0.1);
  assert.equal(strong.picksCount, 26 * 20);
  assert.equal(strong.distinctPicks, 20);
  const better = forwardTally(fakeWeeks(26, { pickExplode: 0.4, baseExplode: 0.06, pickRet: 0.1 }), { today: "2027-08-01" });
  assert.equal(better.worth, "WORTH HOLDING");
  const none = forwardTally(fakeWeeks(26, { pickExplode: 0.08, baseExplode: 0.08 }), { today: "2027-08-01" });
  assert.equal(none.status, "NO EDGE");
  const early = forwardTally(fakeWeeks(5, { pickExplode: 0.4, baseExplode: 0.06 }), { today: "2027-01-10" });
  assert.equal(early.status, "collecting");
  assert.equal(early.worth, null);
});

test("the tally's EXPLODE comparison is the study's compareGroup, and it is reproducible", () => {
  const weeks = fakeWeeks(8, { pickExplode: 0.3, baseExplode: 0.1 });
  const a = forwardTally(weeks, { today: "2027-03-01" });
  const b = forwardTally(weeks, { today: "2027-03-01" });
  assert.deepEqual(a, b);
  // Direct: the same rows through tally + compareGroup with the same seed.
  const months = [...new Set(weeks.map((w) => w.day.slice(0, 7)))].sort();
  const groups: number[] = [];
  const monthOf: number[] = [];
  const hit: number[] = [];
  for (const w of weeks) {
    const picks = new Set(w.picks);
    w.symbols.forEach((s, k) => {
      groups.push(picks.has(s) ? 0 : -1);
      monthOf.push(months.indexOf(w.day.slice(0, 7)));
      hit.push(w.outcome!.e[k] === "1" ? 1 : 0);
    });
  }
  const c = L.compareGroup(L.tally(groups, monthOf, hit, new Uint8Array(groups.length).fill(1), 1, months.length), 0, L.mulberry32(FORWARD.seed), FORWARD.bootDraws);
  assert.equal(a.explode.lift, c.lift);
  assert.equal(a.explode.se, c.se);
  assert.equal(a.picks.explodeRate, c.rate);
  assert.equal(a.base.explodeRate, c.baseRate);
});

test("no-price stocks count as failures unless recorded as bought out; under-$5 leaves out both sides", () => {
  const weeks = fakeWeeks(3, { pickExplode: 0.3, baseExplode: 0.1 });
  const w = weeks[0];
  const o = w.outcome!;
  // Make the first pick and one non-pick no-price.
  const s = o.s.split("");
  s[0] = "n";
  s[100] = "n";
  const r = [...o.r];
  r[0] = -1;
  r[100] = -1;
  w.outcome = { ...o, s: s.join(""), r, c: "1" + o.c.slice(1, 100) + "1" + o.c.slice(101), e: "0" + o.e.slice(1, 100) + "0" + o.e.slice(101) };
  const asFailure = forwardTally(weeks, { today: "2027-03-01" });
  assert.equal(asFailure.noPricePicks, 1);
  assert.equal(asFailure.base.n, 600);
  const bought = forwardTally(weeks, { today: "2027-03-01", boughtOut: new Set([w.symbols[0], w.symbols[100]]) });
  assert.equal(bought.boughtOutLeftOut, 2);
  assert.equal(bought.base.n, 598);
  assert.equal(bought.picksCount, 59);
  const u = asFailure.under5;
  assert.equal(u.base.n, 3 * 133, "closes of 3 left out (67 of 200 a week)");
  assert.equal(u.picks.n, 3 * 20 - 3 * 7);
});

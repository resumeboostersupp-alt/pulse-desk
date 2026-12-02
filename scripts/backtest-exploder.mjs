// The history study registered as research/register.json entry 2026-12-02-exploder-anatomy,
// written to src/lib/exploder-results.ts.
//
//   node --max-old-space-size=6144 scripts/backtest-exploder.mjs --fetch    # market-wide series only (no outcomes)
//   node --max-old-space-size=6144 scripts/backtest-exploder.mjs --inputs   # load and count the sample (no outcomes read)
//   node --max-old-space-size=6144 scripts/backtest-exploder.mjs            # the one run
//
// Every choice the register left open is fixed here, before any outcome was read:
//
// DATA
// - Stocks: the cheap-stock study's cache, data/cache/cheap-stocks-yahoo-<symbol>.json
//   (Yahoo v8 chart, range 5y, split-adjusted closes and share volumes), parsed with that
//   study's own parseChart. No new stock download is made. Stocks come one at a time.
// - Every bar after CUTOFF (2026-12-01, the last full session before the cache was written)
//   is left out, for stocks and market series alike.
// - Market-wide series: Yahoo v8 chart, range 10y, cached under data/cache/exploder/. The
//   longer range only gives the expanding-window thirds more past; the sample itself is the
//   stocks' 5 years. Read one at a time with a pause. A 403, a 429 or a web page stops that
//   host for the rest of the run; candidates needing a missing series are dropped and named.
//   GC=F and QQQ are read (they are in the register's data list) but no candidate uses them.
// - Daily highs and lows are not used: candidate 15 is the highest close minus the lowest
//   close over the last 20 sessions, over the close (closes only).
// - Sector fund by sector name: SECTOR_FUND in scripts/exploder-lib.mjs. "Other" and
//   "Miscellaneous" have no fund and sit out candidates 13 and 27 (they stay in the base).
//
// SAMPLE
// - Master calendar: SPY's sessions from START (2021-12-02, the stock cache's first day) to
//   CUTOFF. Grid: master sessions 250, 260, 270, ... while 60 later sessions exist.
// - A stock-day is on a grid date when the stock has a bar that day. It is in the sample when
//   the stock has 250 earlier bars of its own (so every company reading exists; recent listings
//   are therefore left out), 60 later bars, a close of $1 or more, and average close x volume
//   over its 20 bars to that day of $1 million or more.
// - EXPLODE: a close in the next 60 bars at least 50% above the day's close. COLLAPSE: at
//   least 40% below. The 60-session return: close 60 bars later over the day's close.
// - SEARCH: the first half of grid dates (floor(n/2)). CHECK: the rest, less any date within
//   60 sessions of the last SEARCH date (the gap).
//
// CONDITIONS (data up to that day only)
// - Company readings as in companyValues (exploder-lib.mjs); swing = standard deviation of
//   daily log returns; beta from simple daily returns against SPY on shared days (100 of 120
//   needed); days since the high counts from the latest session at the 250-session high.
//   Fifths within each grid date among sample stock-days; ties share a fifth.
// - Market readings on each series' own calendar, cut into thirds against all earlier
//   readings of the same series (at least 200 before a third is given). For a grid date D the
//   reading is the series' last bar on or before D for US-listed funds (SPY, IWM, HYG, IEF,
//   the sector funds) and the panel's breadth; strictly before D for ^VIX, ^TNX, ^IRX,
//   DX-Y.NYB, CL=F and BTC-USD, whose daily bar can close after the 4 pm stock close.
//   VIX and the 10-year yield changes are differences in points; the others are ratios.
//   Breadth: share of the panel's stocks (all of them, not only the sample) whose close is
//   above its 50-bar average that day, blank on days with fewer than 100 such stocks. Bitcoin's 60 sessions are 60 daily bars.
// - Calendar month has 12 groups (it cannot be cut into thirds by its past).
//
// TESTS
// - Base: every sample stock-day on that half's dates. A group's standard error: 1,000
//   month-block resamples of (group rate minus base rate), group and base drawn together.
//   A group seen in fewer than 2 months has no standard error and cannot carry or confirm.
// - Best group = the highest SEARCH EXPLODE rate (ties: the lower group). Carry: lift >= 1.5
//   and excess >= 3 standard errors. Confirm on CHECK: the same group, lift >= 1.3 and >= 3 SE.
// - Score: plain logistic fit on SEARCH stock-days of EXPLODE on dummies for every group of
//   each carried candidate except its lowest group (the reference; for month, January).
//   A stock-day with no reading for a candidate gets zeros for it. Frozen. On CHECK, the top
//   tenth of all CHECK stock-days pooled across dates (ties broken by a seeded random key) is
//   compared with all CHECK stock-days: PASS needs lift >= 2 and >= 3 SE.
// - Under-$5 rerun: CHECK rows with a close under $5 are left out of group and base alike;
//   for the score the top tenth is chosen again among the rows that remain.
// - Placebo, company level: 200 shuffles of outcomes among the stock-days of each date
//   (gap dates included), each run through carry and confirm for all 16 company candidates.
//   If more than 5% of shuffles confirm any company candidate the study is VOID.
// - Placebo, market-wide: for each market candidate, 200 circular shifts of its grid-date
//   labels by 13 to 63 grid steps (6 to 30 months of 21 sessions, steps of 10), drawn evenly,
//   each run through carry and confirm. A candidate whose shifts confirm more than 5% of the
//   time gets VOID in place of its own verdict. The score is not re-fitted inside placebos.
// - Seed SEED below, one generator, used in a fixed order: real search and check, the score's
//   ties, the company placebo, the market placebo.
// - The 30 strongest explosions: the sample stock-day with the largest rise in the next 60
//   bars, one per stock, from all grid dates (gap included). Illustration only.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseChart } from "./backtest-cheap-stocks.mjs";
import { handOver } from "./write-atomic.mjs";
import * as L from "./exploder-lib.mjs";

const { RULE, CANDIDATES, COMPANY, MARKET, SECTOR_FUND, SECTOR_FUNDS, NOT_NEW, groupsOf } = L;

export const SEED = 2026120201;
export const START = "2021-12-02";
export const CUTOFF = "2026-12-01";
const UA = "Mozilla/5.0 (compatible; PulseDesk/1.0)";
const HOST = "query1.finance.yahoo.com";
const CACHE = fileURLToPath(new URL("../data/cache/", import.meta.url));
const MCACHE = `${CACHE}exploder/`;
const PAUSE_MS = 600;

export const MARKET_SYMBOLS = ["SPY", "IWM", "QQQ", "^VIX", "^TNX", "^IRX", "DX-Y.NYB", "CL=F", "GC=F", "HYG", "IEF", "BTC-USD", ...SECTOR_FUNDS];
/** Series whose daily bar can close after the US stock close: read the bar strictly before the date. */
export const PRIOR_BAR = new Set(["^VIX", "^TNX", "^IRX", "DX-Y.NYB", "CL=F", "GC=F", "BTC-USD"]);
/** Which series each candidate needs. A missing series drops the candidate. */
export const NEEDS = { 13: SECTOR_FUNDS, 14: ["SPY"], 17: ["SPY"], 18: ["SPY"], 19: ["^VIX"], 20: ["^VIX"], 21: ["^TNX"], 22: ["^TNX", "^IRX"], 23: ["DX-Y.NYB"], 24: ["CL=F"], 25: ["HYG", "IEF"], 26: ["IWM", "SPY"], 27: SECTOR_FUNDS, 29: ["BTC-USD"] };

const fileOf = (sym) => `${MCACHE}yahoo-${sym.replace(/[^A-Za-z0-9.=-]/g, "_")}.json`;

/** Yahoo's chart response to daily closes, oldest first, through CUTOFF. Volume is not required. */
export function parseMarket(json) {
  const r = json?.chart?.result?.[0];
  const ts = r?.timestamp ?? [];
  const q = r?.indicators?.quote?.[0] ?? {};
  const days = [];
  const closes = [];
  ts.forEach((t, k) => {
    const c = q.close?.[k];
    if (c == null || !Number.isFinite(c)) return;
    const d = new Date(t * 1000).toISOString().slice(0, 10);
    if (d > CUTOFF) return;
    if (days.length && days[days.length - 1] === d) {
      closes[closes.length - 1] = c;
      return;
    }
    days.push(d);
    closes.push(c);
  });
  return { days, closes };
}

async function fetchMarket(sym) {
  const file = fileOf(sym);
  if (existsSync(file)) return { json: JSON.parse(readFileSync(file, "utf8")), cached: true };
  const res = await fetch(`https://${HOST}/v8/finance/chart/${encodeURIComponent(sym)}?interval=1d&range=10y`, { headers: { Accept: "application/json", "User-Agent": UA }, signal: AbortSignal.timeout(30000) });
  const type = res.headers.get("content-type") ?? "";
  if (res.status === 403 || res.status === 429 || /text\/html/i.test(type)) {
    await res.body?.cancel().catch(() => undefined);
    return { refused: `${HOST} answered ${res.status}${/text\/html/i.test(type) ? " with a web page (possible bot challenge)" : ""} for ${sym}` };
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    return { failed: `status ${res.status}` };
  }
  const json = await res.json();
  writeFileSync(file, JSON.stringify(json));
  return { json };
}

async function loadMarket() {
  mkdirSync(MCACHE, { recursive: true });
  const out = new Map();
  const notes = [];
  let refused = null;
  let requests = 0;
  for (const sym of MARKET_SYMBOLS) {
    if (refused && !existsSync(fileOf(sym))) {
      notes.push(`${sym}: not read (host stopped after a refusal)`);
      continue;
    }
    let a;
    try {
      a = await fetchMarket(sym);
    } catch (error) {
      a = { failed: String(error?.message ?? error) };
    }
    if (!a.cached && !a.refused) requests += 1;
    if (a.refused) {
      refused = a.refused;
      requests += 1;
      notes.push(`${sym}: ${a.refused}`);
      continue;
    }
    if (!a.json) {
      notes.push(`${sym}: failed (${a.failed})`);
      continue;
    }
    const s = parseMarket(a.json);
    if (s.days.length < 300) notes.push(`${sym}: only ${s.days.length} daily bars`);
    out.set(sym, s);
    if (!a.cached) await new Promise((r) => setTimeout(r, PAUSE_MS));
  }
  return { series: out, notes, refused, requests };
}

/** Candidates that cannot be read because a series they need is missing. */
export function droppedFor(have) {
  const out = [];
  for (const [id, syms] of Object.entries(NEEDS)) {
    const missing = syms.filter((s) => !have.has(s));
    if (missing.length) out.push({ id: Number(id), why: `needs ${missing.join(", ")}, which could not be read` });
  }
  return out.sort((a, b) => a.id - b.id);
}

// ------------------------------------------------------------------ the panel

async function loadPanel(market) {
  const { cheapUniverse } = await import(new URL("../src/lib/cheap-universe-data.ts", import.meta.url).href);
  const spy = market.get("SPY");
  const master = spy.days.filter((d) => d >= START && d <= CUTOFF);
  const masterIdx = new Map(master.map((d, k) => [d, k]));
  const gridSessions = [];
  for (let s = RULE.lookback; s + RULE.horizon <= master.length - 1; s += RULE.step) gridSessions.push(s);
  const gridDates = gridSessions.map((s) => master[s]);
  const gridPos = new Map(gridDates.map((d, k) => [d, k]));
  const spyMap = new Map(spy.days.map((d, k) => [d, spy.closes[k]]));
  const fundMaps = new Map();
  for (const f of SECTOR_FUNDS) {
    const s = market.get(f);
    if (s) fundMaps.set(f, new Map(s.days.map((d, k) => [d, s.closes[k]])));
  }
  const up = new Float64Array(master.length);
  const tot = new Float64Array(master.length);
  const rows = { sym: [], grid: [], close: [], explode: [], collapse: [], ret60: [], maxUp: [], fund: [], vals: [] };
  const symbols = [];
  let noHistory = 0;
  let read = 0;
  for (const m of cheapUniverse.markets) {
    const file = `${CACHE}cheap-stocks-yahoo-${m.s}.json`;
    if (!existsSync(file)) {
      noHistory += 1;
      continue;
    }
    const raw = parseChart(JSON.parse(readFileSync(file, "utf8")));
    let n = raw.days.length;
    while (n && raw.days[n - 1] > CUTOFF) n -= 1;
    const days = raw.days.slice(0, n);
    const c = raw.closes.slice(0, n);
    const v = raw.volumes.slice(0, n);
    if (n < 2) {
      noHistory += 1;
      continue;
    }
    read += 1;
    const ab = L.aboveSma(c, 50);
    for (let k = 0; k < n; k++) {
      if (ab[k] < 0) continue;
      const mi = masterIdx.get(days[k]);
      if (mi == null) continue;
      tot[mi] += 1;
      up[mi] += ab[k];
    }
    const fundSym = SECTOR_FUND[m.sec] ?? null;
    const fundMap = fundSym ? fundMaps.get(fundSym) : null;
    const spyA = days.map((d) => spyMap.get(d) ?? NaN);
    const fundA = fundMap ? days.map((d) => fundMap.get(d) ?? NaN) : null;
    let symIdx = -1;
    for (let k = RULE.lookback; k < n; k++) {
      const p = gridPos.get(days[k]);
      if (p == null || !L.eligible(c, v, k)) continue;
      const o = L.outcomeAt(c, k);
      if (!o) continue;
      if (symIdx < 0) {
        symIdx = symbols.length;
        symbols.push({ s: m.s, n: m.n, sec: m.sec });
      }
      rows.sym.push(symIdx);
      rows.grid.push(p);
      rows.close.push(c[k]);
      rows.explode.push(o.explode ? 1 : 0);
      rows.collapse.push(o.collapse ? 1 : 0);
      rows.ret60.push(o.ret60);
      rows.maxUp.push(o.maxUp);
      rows.fund.push(fundSym ? SECTOR_FUNDS.indexOf(fundSym) : -1);
      rows.vals.push(L.companyValues(c, v, k, spyA, fundA));
    }
  }
  const breadth = { days: master, closes: master.map((_, k) => (tot[k] >= 100 ? up[k] / tot[k] : NaN)) };
  return { master, gridSessions, gridDates, rows, symbols, breadth, listed: cheapUniverse.markets.length, read, noHistory };
}

/** Each market candidate's per-date reading and group: table[key][gridPos]. */
function marketTables(market, breadth, gridDates, dropped) {
  const sp = market.get("SPY");
  const by = (sym) => market.get(sym);
  const onOwn = (sym, values) => ({ days: by(sym).days, values, strict: PRIOR_BAR.has(sym) });
  const ratio = (a, b) => {
    const A = by(a);
    const B = by(b);
    const bc = L.alignCloses(A.days, B.days, B.closes);
    return { days: A.days, closes: A.closes.map((x, k) => x / bc[k]) };
  };
  const defs = {};
  const have = (id) => !dropped.has(id);
  if (have(17)) defs[17] = [onOwn("SPY", L.smaGap(sp.closes, 200))];
  if (have(18)) defs[18] = [onOwn("SPY", L.retN(sp.closes, 60))];
  if (have(19)) defs[19] = [onOwn("^VIX", by("^VIX").closes)];
  if (have(20)) defs[20] = [onOwn("^VIX", L.changeN(by("^VIX").closes, 20))];
  if (have(21)) defs[21] = [onOwn("^TNX", L.changeN(by("^TNX").closes, 60))];
  if (have(22)) {
    const T = by("^TNX");
    const I = by("^IRX");
    const irx = T.days.map((d) => {
      const k = L.asOfIndex(I.days, d);
      return k >= 0 ? I.closes[k] : NaN;
    });
    defs[22] = [onOwn("^TNX", T.closes.map((x, k) => x - irx[k]))];
  }
  if (have(23)) defs[23] = [onOwn("DX-Y.NYB", L.retN(by("DX-Y.NYB").closes, 60))];
  if (have(24)) defs[24] = [onOwn("CL=F", L.retN(by("CL=F").closes, 60))];
  if (have(25)) {
    const r = ratio("HYG", "IEF");
    defs[25] = [{ days: r.days, values: L.retN(r.closes, 60), strict: false }];
  }
  if (have(26)) {
    const r = ratio("IWM", "SPY");
    defs[26] = [{ days: r.days, values: L.retN(r.closes, 60), strict: false }];
  }
  if (have(27)) defs[27] = SECTOR_FUNDS.map((f) => onOwn(f, L.retN(by(f).closes, 60)));
  defs[28] = [{ days: breadth.days, values: breadth.closes, strict: false }];
  if (have(29)) defs[29] = [onOwn("BTC-USD", L.retN(by("BTC-USD").closes, 60))];
  const tables = {};
  for (const [id, list] of Object.entries(defs)) {
    const group = [];
    const raw = [];
    for (const d of list) {
      const thirds = L.expandingThirds(d.values);
      const g = new Int8Array(gridDates.length).fill(-1);
      const v = new Float64Array(gridDates.length).fill(NaN);
      gridDates.forEach((D, p) => {
        const k = L.asOfIndex(d.days, D, d.strict);
        if (k >= 0) {
          g[p] = thirds[k];
          v[p] = d.values[k];
        }
      });
      group.push(g);
      raw.push(v);
    }
    tables[id] = { group, raw };
  }
  tables[30] = { group: [Int8Array.from(gridDates.map((D) => Number(D.slice(5, 7)) - 1))], raw: [Float64Array.from(gridDates.map((D) => Number(D.slice(5, 7))))] };
  return tables;
}

// ------------------------------------------------------------------ reporting helpers

const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Number(x.toPrecision(6)));
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function groupLabel(cand, g) {
  if (cand.key === "month") return MONTHS[g];
  if (cand.kind === "company") return `fifth ${g + 1} of 5${g === 0 ? " (lowest)" : g === 4 ? " (highest)" : ""}`;
  return `third ${g + 1} of 3${g === 0 ? " (low)" : g === 2 ? " (high)" : ""}`;
}
const pct = (x) => (x == null ? "n/a" : `${(100 * x).toFixed(1)}%`);
const cmpOut = (c) => (c ? { n: c.n, explodes: c.hits, rate: r6(c.rate), baseN: c.baseN, baseRate: r6(c.baseRate), lift: r6(c.lift), excess: r6(c.excess), se: r6(c.se), z: r6(c.z), months: c.groupMonths } : null);

function sideStats(P, groups, g, include) {
  // collapse, median 60-session return, counts, for rows in group g (g = null: the whole base)
  let n = 0;
  let col = 0;
  let exp = 0;
  const rets = [];
  const stocks = new Set();
  const months = new Set();
  for (let r = 0; r < P.R; r++) {
    if (!include[r]) continue;
    if (g != null && groups[r] !== g) continue;
    n += 1;
    col += P.collapse[r];
    exp += P.explode[r];
    rets.push(P.ret60[r]);
    stocks.add(P.sym[r]);
    months.add(P.monthOf[r]);
  }
  return { n, explodeRate: r6(n ? exp / n : null), collapseRate: r6(n ? col / n : null), medianRet60: r6(L.median(rets)), stocks: stocks.size, months: months.size };
}

function writeResults(result) {
  const header = `// Generated by scripts/backtest-exploder.mjs. Do not edit by hand.
// The history study registered as research/register.json entry 2026-12-02-exploder-anatomy.
// Held on later history; not yet tested forward. No list here is a list of stocks to buy.

export type ExploderCompare = { n: number; explodes: number; rate: number | null; baseN: number; baseRate: number | null; lift: number | null; excess: number | null; se: number | null; z: number | null; months: number };
export type ExploderSide = { n: number; explodeRate: number | null; collapseRate: number | null; medianRet60: number | null; stocks: number; months: number };
export type ExploderGroup = { group: number; label: string; search: ExploderCompare; collapseRate: number | null; medianRet60: number | null; stocks: number; searchMonths: number; checkMonths: number };
export type ExploderVerdict = "CONFIRMED" | "NOT REPEATED" | "NOT CARRIED" | "VOID" | "DROPPED";
export type ExploderCandidate = {
  id: number;
  key: string;
  kind: "company" | "market";
  label: string;
  dropped: string | null;
  groups: ExploderGroup[];
  bestGroup: number | null;
  bestLabel: string | null;
  carried: boolean;
  check: ExploderCompare | null;
  checkSides: { group: ExploderSide; base: ExploderSide } | null;
  under5: ExploderCompare | null;
  under5Sides: { group: ExploderSide; base: ExploderSide } | null;
  under5Clears: boolean | null;
  confirmed: boolean;
  notNew: boolean;
  placeboShare: number | null;
  verdict: ExploderVerdict;
};
export type ExploderResults = {
  registerId: string;
  generatedAt: string;
  void: string | null;
  seed: number;
  source: string;
  marketNotes: string[];
  marketRequests: number;
  listed: number;
  stocksRead: number;
  stocksInSample: number;
  stockDays: number;
  halves: { search: { from: string; to: string; dates: number; stockDays: number }; gap: { from: string | null; to: string | null; dates: number }; check: { from: string; to: string; dates: number; stockDays: number } };
  base: { search: ExploderSide; check: ExploderSide };
  searched: number;
  carriedIds: number[];
  confirmedIds: number[];
  candidates: ExploderCandidate[];
  score: null | {
    columns: Array<{ id: number; group: number; label: string }>;
    coefficients: number[];
    iterations: number;
    converged: boolean;
    check: ExploderCompare;
    top: ExploderSide;
    base: ExploderSide;
    under5: ExploderCompare;
    under5Sides: { group: ExploderSide; base: ExploderSide };
    under5Clears: boolean;
    searchInSample: ExploderCompare;
    verdict: "PASS" | "NO EDGE" | "VOID";
  };
  placebo: {
    company: { shuffles: number; anyConfirmedShare: number; anyCarriedShare: number; perCandidate: Array<{ id: number; carried: number; confirmed: number }>; broken: boolean };
    market: { shifts: number; shiftSteps: [number, number]; perCandidate: Array<{ id: number; carried: number; confirmed: number; share: number; broken: boolean }> };
  };
  marketMonths: Array<{ id: number; groups: Array<{ label: string; searchMonths: number; checkMonths: number }> }>;
  strongest: Array<{ symbol: string; name: string; sector: string; date: string; close: number; maxRise: number; ret60: number; collapsed: boolean; conditions: Array<{ id: number; value: number | null; group: string | null }> }>;
  flaws: string[];
  findings: string[];
};

export const exploderResults: ExploderResults = `;
  const target = fileURLToPath(new URL("../src/lib/exploder-results.ts", import.meta.url));
  const staged = `${MCACHE}exploder-results.ts.staged`;
  writeFileSync(staged, `${header}${JSON.stringify(result, null, 1)};\n`);
  handOver(staged, target);
  return target;
}

// ------------------------------------------------------------------ main

async function main() {
  const mode = process.argv[2] ?? "";
  const m = await loadMarket();
  console.log(`market series: ${m.series.size} of ${MARKET_SYMBOLS.length} (new requests ${m.requests})`);
  for (const n of m.notes) console.log(`  ${n}`);
  if (mode === "--fetch") {
    for (const [s, d] of m.series) console.log(`  ${s.padEnd(9)} ${d.days.length} bars ${d.days[0]} .. ${d.days[d.days.length - 1]}`);
    return;
  }
  if (!m.series.has("SPY")) throw new Error("SPY could not be read: no master calendar, nothing can run");
  const droppedList = droppedFor(m.series);
  const dropped = new Map(droppedList.map((d) => [d.id, d.why]));

  const panel = await loadPanel(m.series);
  const { rows, gridDates, gridSessions } = panel;
  const R = rows.sym.length;
  const { search, gap, check } = L.splitHalves(gridSessions);
  const posOfSession = new Map(gridSessions.map((s, p) => [s, p]));
  const half = new Int8Array(gridDates.length); // 0 search, 1 gap, 2 check
  for (const s of gap) half[posOfSession.get(s)] = 1;
  for (const s of check) half[posOfSession.get(s)] = 2;
  const monthKeys = [...new Set(gridDates.map((d) => d.slice(0, 7)))].sort();
  const monthIdOfPos = gridDates.map((d) => monthKeys.indexOf(d.slice(0, 7)));
  const P = {
    R,
    sym: Int32Array.from(rows.sym),
    grid: Int32Array.from(rows.grid),
    close: Float64Array.from(rows.close),
    explode: Uint8Array.from(rows.explode),
    collapse: Uint8Array.from(rows.collapse),
    ret60: Float64Array.from(rows.ret60),
    maxUp: Float64Array.from(rows.maxUp),
    fund: Int32Array.from(rows.fund),
  };
  P.monthOf = Int32Array.from(rows.grid.map((p) => monthIdOfPos[p]));
  const searchMask = Uint8Array.from(rows.grid.map((p) => (half[p] === 0 ? 1 : 0)));
  const checkMask = Uint8Array.from(rows.grid.map((p) => (half[p] === 2 ? 1 : 0)));
  const nMonths = monthKeys.length;
  const countMask = (mk) => mk.reduce((s, x) => s + x, 0);
  const datesOf = (list) => list.map((s) => gridDates[posOfSession.get(s)]);
  const sD = datesOf(search);
  const gD = datesOf(gap);
  const cD = datesOf(check);
  console.log(`${panel.read} of ${panel.listed} stocks read; ${panel.symbols.length} ever in the sample; ${R} stock-days on ${gridDates.length} grid dates`);
  console.log(`SEARCH ${sD[0]}..${sD[sD.length - 1]} (${sD.length} dates, ${countMask(searchMask)} stock-days); gap ${gD.length} dates; CHECK ${cD[0]}..${cD[cD.length - 1]} (${cD.length} dates, ${countMask(checkMask)} stock-days)`);
  if (dropped.size) console.log(`dropped: ${[...dropped.keys()].join(", ")}`);
  if (mode === "--inputs") {
    const missing = COMPANY.map((c, j) => `${c.id}:${rows.vals.filter((v) => !Number.isFinite(v[j])).length}`);
    console.log(`blank company readings by candidate: ${missing.join(" ")}`);
    return;
  }

  // ---- groups for every candidate
  const rowsByPos = Array.from({ length: gridDates.length }, () => []);
  for (let r = 0; r < R; r++) rowsByPos[P.grid[r]].push(r);
  const groupsById = new Map();
  const rawById = new Map();
  COMPANY.forEach((cand, j) => {
    if (dropped.has(cand.id)) return;
    const g = new Int8Array(R).fill(-1);
    const raw = new Float64Array(R);
    for (let r = 0; r < R; r++) raw[r] = rows.vals[r][j];
    for (const list of rowsByPos) {
      const f = L.fifths(list.map((r) => raw[r]));
      list.forEach((r, k) => {
        g[r] = f[k];
      });
    }
    groupsById.set(cand.id, g);
    rawById.set(cand.id, raw);
  });
  rows.vals = null;
  const tables = marketTables(m.series, panel.breadth, gridDates, dropped);
  const rowKey = new Map();
  for (const cand of MARKET) {
    if (dropped.has(cand.id)) continue;
    const t = tables[cand.id];
    const key = cand.id === 27 ? P.fund : new Int32Array(R);
    rowKey.set(cand.id, key);
    groupsById.set(cand.id, L.shiftedGroups(t.group, key, P.grid, 0));
    const raw = new Float64Array(R);
    for (let r = 0; r < R; r++) raw[r] = key[r] < 0 ? NaN : t.raw[key[r]][P.grid[r]];
    rawById.set(cand.id, raw);
  }

  // ---- the real search and check
  const rng = L.mulberry32(SEED);
  const base = { search: sideStats(P, null, null, searchMask), check: sideStats(P, null, null, checkMask) };
  const under5Mask = Uint8Array.from(checkMask, (x, r) => (x && P.close[r] >= RULE.underPrice ? 1 : 0));
  const candidates = [];
  for (const cand of CANDIDATES) {
    const nGroups = groupsOf(cand);
    const shell = { id: cand.id, key: cand.key, kind: cand.kind, label: cand.label, dropped: null, groups: [], bestGroup: null, bestLabel: null, carried: false, check: null, checkSides: null, under5: null, under5Sides: null, under5Clears: null, confirmed: false, notNew: false, placeboShare: null, verdict: "NOT CARRIED" };
    if (dropped.has(cand.id)) {
      candidates.push({ ...shell, dropped: dropped.get(cand.id), verdict: "DROPPED" });
      continue;
    }
    const groups = groupsById.get(cand.id);
    const res = L.runCandidate({ groups, nGroups, monthOf: P.monthOf, hit: P.explode, searchMask, checkMask, nMonths, rng, allGroups: true });
    const gs = res.search.map((c, g) => {
      const side = sideStats(P, groups, g, searchMask);
      const checkSide = sideStats(P, groups, g, checkMask);
      return { group: g + 1, label: groupLabel(cand, g), search: cmpOut(c), collapseRate: side.collapseRate, medianRet60: side.medianRet60, stocks: side.stocks, searchMonths: side.months, checkMonths: checkSide.months };
    });
    const out = { ...shell, groups: gs, bestGroup: res.best < 0 ? null : res.best + 1, bestLabel: res.best < 0 ? null : groupLabel(cand, res.best), carried: res.carried, check: cmpOut(res.check), confirmed: res.confirmed };
    if (res.carried) {
      out.checkSides = { group: sideStats(P, groups, res.best, checkMask), base: base.check };
      const u = L.compareGroup(L.tally(groups, P.monthOf, P.explode, under5Mask, nGroups, nMonths), res.best, rng);
      out.under5 = cmpOut(u);
      out.under5Sides = { group: sideStats(P, groups, res.best, under5Mask), base: sideStats(P, null, null, under5Mask) };
      out.under5Clears = L.confirms(u);
      out.verdict = res.confirmed ? "CONFIRMED" : "NOT REPEATED";
      out.notNew = res.confirmed && NOT_NEW.includes(cand.id);
    }
    candidates.push(out);
  }
  const carriedCands = candidates.filter((c) => c.carried);

  // ---- the score
  let score = null;
  if (carriedCands.length) {
    const spec = carriedCands.map((c) => ({ id: c.id, nGroups: groupsOf(CANDIDATES[c.id - 1]) }));
    const cols = L.scoreColumns(spec);
    const rowDesign = (r) => L.designRow(cols, (id) => groupsById.get(id)[r]);
    const X = [];
    const y = [];
    for (let r = 0; r < R; r++) {
      if (!searchMask[r]) continue;
      X.push(rowDesign(r));
      y.push(P.explode[r]);
    }
    const fit = L.fitLogistic(X, y);
    const scores = new Float64Array(R);
    for (let r = 0; r < R; r++) scores[r] = L.scoreOf(fit.coef, rowDesign(r));
    const top = L.topShareMask(scores, checkMask, RULE.topShare, rng);
    const topGroups = Int8Array.from(top, (x) => (x ? 0 : -1));
    const chk = L.compareGroup(L.tally(topGroups, P.monthOf, P.explode, checkMask, 1, nMonths), 0, rng);
    const top5 = L.topShareMask(scores, under5Mask, RULE.topShare, rng);
    const u5 = L.compareGroup(L.tally(Int8Array.from(top5, (x) => (x ? 0 : -1)), P.monthOf, P.explode, under5Mask, 1, nMonths), 0, rng);
    const topS = L.topShareMask(scores, searchMask, RULE.topShare, rng);
    const ins = L.compareGroup(L.tally(Int8Array.from(topS, (x) => (x ? 0 : -1)), P.monthOf, P.explode, searchMask, 1, nMonths), 0, rng);
    score = {
      columns: cols.map((c) => ({ ...c, group: c.group + 1, label: `${c.id}: ${groupLabel(CANDIDATES[c.id - 1], c.group)}` })),
      coefficients: fit.coef,
      iterations: fit.iterations,
      converged: fit.converged,
      check: cmpOut(chk),
      top: sideStats(P, topGroups, 0, checkMask),
      base: base.check,
      under5: cmpOut(u5),
      under5Sides: { group: sideStats(P, Int8Array.from(top5, (x) => (x ? 0 : -1)), 0, under5Mask), base: sideStats(P, null, null, under5Mask) },
      under5Clears: L.clears(u5, RULE.scoreLift, RULE.scoreSe),
      searchInSample: cmpOut(ins),
      verdict: L.clears(chk, RULE.scoreLift, RULE.scoreSe) ? "PASS" : "NO EDGE",
    };
  }

  // ---- placebo, company level
  console.log(`company placebo: ${RULE.placeboShuffles} shuffles...`);
  const compIds = COMPANY.filter((c) => !dropped.has(c.id)).map((c) => c.id);
  const per = new Map(compIds.map((id) => [id, { id, carried: 0, confirmed: 0 }]));
  let anyConf = 0;
  let anyCarry = 0;
  for (let s = 0; s < RULE.placeboShuffles; s++) {
    const perm = L.shuffleWithinDates(rowsByPos, R, rng);
    let conf = false;
    let car = false;
    for (const id of compIds) {
      const res = L.runCandidate({ groups: groupsById.get(id), nGroups: 5, monthOf: P.monthOf, hit: P.explode, searchMask, checkMask, nMonths, rng, perm });
      if (res.carried) {
        per.get(id).carried += 1;
        car = true;
      }
      if (res.confirmed) {
        per.get(id).confirmed += 1;
        conf = true;
      }
    }
    if (conf) anyConf += 1;
    if (car) anyCarry += 1;
  }
  const companyBroken = anyConf / RULE.placeboShuffles > RULE.placeboMaxShare;

  // ---- placebo, market-wide
  console.log(`market placebo: ${RULE.placeboShifts} shifts each...`);
  const [lo, hi] = L.shiftRange();
  const marketPer = [];
  for (const cand of MARKET) {
    if (dropped.has(cand.id)) continue;
    const t = tables[cand.id];
    let carried = 0;
    let confirmed = 0;
    for (let s = 0; s < RULE.placeboShifts; s++) {
      const k = lo + Math.floor(rng() * (hi - lo + 1));
      const g = L.shiftedGroups(t.group, rowKey.get(cand.id), P.grid, k);
      const res = L.runCandidate({ groups: g, nGroups: groupsOf(cand), monthOf: P.monthOf, hit: P.explode, searchMask, checkMask, nMonths, rng });
      if (res.carried) carried += 1;
      if (res.confirmed) confirmed += 1;
    }
    const share = confirmed / RULE.placeboShifts;
    marketPer.push({ id: cand.id, carried, confirmed, share, broken: share > RULE.placeboMaxShare });
  }
  for (const c of candidates) {
    if (c.kind === "company") {
      const p = per.get(c.id);
      c.placeboShare = p ? p.confirmed / RULE.placeboShuffles : null;
      if (companyBroken && c.verdict !== "DROPPED") c.verdict = "VOID";
    } else {
      const p = marketPer.find((x) => x.id === c.id);
      c.placeboShare = p ? p.share : null;
      if (p?.broken) c.verdict = "VOID";
    }
  }
  if (score && companyBroken) score.verdict = "VOID";

  // ---- months behind market groups
  const marketMonths = MARKET.filter((c) => !dropped.has(c.id)).map((cand) => {
    const c = candidates[cand.id - 1];
    return { id: cand.id, groups: c.groups.map((g) => ({ label: g.label, searchMonths: g.searchMonths, checkMonths: g.checkMonths })) };
  });

  // ---- the 30 strongest explosions
  const bestOf = new Map();
  for (let r = 0; r < R; r++) {
    const b = bestOf.get(P.sym[r]);
    if (b == null || P.maxUp[r] > P.maxUp[b]) bestOf.set(P.sym[r], r);
  }
  const strongest = [...bestOf.values()].sort((a, b) => P.maxUp[b] - P.maxUp[a]).slice(0, 30).map((r) => {
    const sy = panel.symbols[P.sym[r]];
    return {
      symbol: sy.s,
      name: sy.n,
      sector: sy.sec,
      date: gridDates[P.grid[r]],
      close: r6(P.close[r]),
      maxRise: r6(P.maxUp[r]),
      ret60: r6(P.ret60[r]),
      collapsed: P.collapse[r] === 1,
      conditions: CANDIDATES.map((cand) => {
        if (dropped.has(cand.id)) return { id: cand.id, value: null, group: null };
        const g = groupsById.get(cand.id)[r];
        return { id: cand.id, value: r6(rawById.get(cand.id)[r]), group: g < 0 ? null : groupLabel(cand, g) };
      }),
    };
  });

  // ---- words
  const carriedIds = candidates.filter((c) => c.carried).map((c) => c.id);
  const confirmedIds = candidates.filter((c) => c.verdict === "CONFIRMED").map((c) => c.id);
  const studyVoid = companyBroken ? `the company-level placebo confirmed something in ${pct(anyConf / RULE.placeboShuffles)} of shuffled runs (the limit is 5%), so the pipeline is faulty and every company-level result and the score are VOID.` : null;
  const flaws = [
    "Companies that failed or were delisted in these 5 years are not in the data, so the worst outcomes of risky stocks are under-counted and COLLAPSE rates are too low.",
    "Sector and size are as of today, not as of each past day; size is not used as a condition.",
    "Closes are split-adjusted; dividends are not added back.",
    "Five years is one market cycle at most; market-wide conditions rest on few independent months.",
    "Stocks need 250 sessions of their own history to be in the sample, so recent listings are left out.",
    "Daily highs and lows are not used: candidate 15 measures the 20-session range from closes only.",
    "Conditions are read every 10th session only; an explosion's true start may fall between two grid days.",
    "No price glitch filter was set in advance; a bad print in Yahoo's data can create a false EXPLODE or COLLAPSE.",
    "Each outcome looks 60 sessions (about 3 months) ahead, so neighbouring months share much of the same market moves. The standard errors resample single months as if they were independent, so they are likely too small and the z values too large.",
    "Many of the 30 conditions are related (how hard a stock swings, how far it has fallen, how cheap it is), so the count that repeated is not that many separate findings.",
  ];
  if (dropped.size) flaws.push(`Dropped for missing data: ${[...dropped.entries()].map(([id, why]) => `candidate ${id} (${why})`).join("; ")}.`);
  const findings = [];
  // "Rose 50%" here always means: some close in the next 60 sessions was at least 50% above
  // that day's close (it may have fallen back). "Fell 40%": some close at least 40% below.
  const UP = "had a close at least 50% higher within 60 sessions";
  const DOWN = "had a close at least 40% lower";
  findings.push(`Of 30 conditions searched, ${carriedIds.length} carried from the earlier half and ${confirmedIds.length} repeated on the later half. Many of them are related (how hard a stock swings, how far it has fallen, how cheap it is), so that is not ${confirmedIds.length} separate findings.`);
  findings.push(`In the earlier half ${pct(base.search.explodeRate)} of stock-days ${UP} and ${pct(base.search.collapseRate)} ${DOWN}; in the later half the figures were ${pct(base.check.explodeRate)} and ${pct(base.check.collapseRate)}.`);
  for (const c of candidates.filter((x) => x.carried)) {
    const gs = c.checkSides?.group;
    const bs = c.checkSides?.base ?? base.check;
    const g = c.groups[(c.bestGroup ?? 1) - 1];
    const months = c.kind === "market" ? ` In the earlier half this group rested on ${g?.searchMonths ?? 0} months and in the later half on ${g?.checkMonths ?? 0}, which is very few.` : "";
    const both = `${pct(c.check?.rate)} ${UP} against ${pct(c.check?.baseRate)} for all, and ${pct(gs?.collapseRate)} ${DOWN} against ${pct(bs.collapseRate)}; the middle 60-session return was ${pct(gs?.medianRet60)} against ${pct(bs.medianRet60)}.`;
    if (c.verdict === "CONFIRMED") findings.push(`${c.label}, ${c.bestLabel}, repeated on the later half${c.notNew ? " (not new: it overlaps the cheap-stock study's flags)" : ""}: ${both}${months}`);
    else if (c.verdict === "VOID") findings.push(`${c.label}, ${c.bestLabel}, carried but is VOID by its placebo: ${both}${months}`);
    else if (c.check?.se == null) findings.push(`${c.label}, ${c.bestLabel}, carried but could not be tested on the later half, which holds it in ${c.check?.months ?? 0} month only, too few for a standard error; it counts as not repeated. In that one month ${both}${months}`);
    else findings.push(`${c.label}, ${c.bestLabel}, carried but did not repeat on the later half: ${both}${months}`);
  }
  if (!carriedIds.length) findings.push("Nothing carried from the earlier half, so the study ends there: no score was fitted and nothing was checked.");
  if (score) {
    findings.push(`The score's top tenth in the later half: ${pct(score.check.rate)} ${UP} against ${pct(score.check.baseRate)} for all (${score.verdict} by the registered bar), and ${pct(score.top.collapseRate)} ${DOWN} against ${pct(score.base.collapseRate)}; the middle 60-session return was ${pct(score.top.medianRet60)} against ${pct(score.base.medianRet60)}.`);
    findings.push(`So the score mostly finds stocks that swing hard both ways: its typical pick ended the 60 sessions no higher than the rest. With stocks under $5 left out: ${pct(score.under5Sides.group.explodeRate)} against ${pct(score.under5Sides.base.explodeRate)} ${UP}, and ${pct(score.under5Sides.group.collapseRate)} against ${pct(score.under5Sides.base.collapseRate)} ${DOWN}.`);
  }
  findings.push(`Placebo: with outcomes shuffled among stocks, ${pct(anyConf / RULE.placeboShuffles)} of runs confirmed some company-level condition (limit 5%).`);
  if (marketPer.length) findings.push(`Placebo: with each market-wide condition shifted 6 to 30 months, no condition was confirmed in more than ${pct(Math.max(...marketPer.map((p) => p.share)))} of its shifts (limit 5%).`);
  {
    const counts = [];
    for (const mm of marketMonths) if (mm.id !== 30) for (const g of mm.groups) counts.push(g.searchMonths, g.checkMonths);
    if (counts.length) findings.push(`Market-wide conditions rest on few independent months: each third held between ${Math.min(...counts)} and ${Math.max(...counts)} months in a half, and each calendar month only 1 or 2. No market-wide result here can be called settled.`);
    for (const mm of marketMonths) {
      if (mm.id === 30) continue;
      const empty = mm.groups.filter((g) => g.searchMonths === 0).length;
      if (empty) findings.push(`${CANDIDATES[mm.id - 1].label}: in the earlier half ${empty} of its 3 thirds held no month at all, so it could not be fairly compared there.`);
    }
  }
  if (studyVoid) findings.unshift(`VOID: ${studyVoid}`);
  findings.push("Held on later history; not yet tested forward. This is history only, and no list here is a list of stocks to buy or sell.");

  const result = {
    registerId: RULE.registerId,
    generatedAt: new Date().toISOString(),
    void: studyVoid,
    seed: SEED,
    source: `Stocks: the cheap-stock study's cache (${HOST} v8 chart, range 5y, daily closes and volumes, split-adjusted) through ${CUTOFF}. Market-wide: ${HOST} v8 chart, range 10y, daily closes.`,
    marketNotes: m.notes,
    marketRequests: m.requests,
    listed: panel.listed,
    stocksRead: panel.read,
    stocksInSample: panel.symbols.length,
    stockDays: R,
    halves: {
      search: { from: sD[0], to: sD[sD.length - 1], dates: sD.length, stockDays: countMask(searchMask) },
      gap: { from: gD[0] ?? null, to: gD[gD.length - 1] ?? null, dates: gD.length },
      check: { from: cD[0], to: cD[cD.length - 1], dates: cD.length, stockDays: countMask(checkMask) },
    },
    base,
    searched: 30,
    carriedIds,
    confirmedIds,
    candidates,
    score,
    placebo: {
      company: { shuffles: RULE.placeboShuffles, anyConfirmedShare: anyConf / RULE.placeboShuffles, anyCarriedShare: anyCarry / RULE.placeboShuffles, perCandidate: [...per.values()], broken: companyBroken },
      market: { shifts: RULE.placeboShifts, shiftSteps: [lo, hi], perCandidate: marketPer },
    },
    marketMonths,
    strongest,
    flaws,
    findings,
  };

  // ---- console summary
  console.log(`\nbase: SEARCH explode ${pct(base.search.explodeRate)} collapse ${pct(base.search.collapseRate)}; CHECK explode ${pct(base.check.explodeRate)} collapse ${pct(base.check.collapseRate)}`);
  for (const c of candidates) {
    if (c.dropped) {
      console.log(`${String(c.id).padStart(2)} ${c.label}: DROPPED (${c.dropped})`);
      continue;
    }
    const b = c.groups[(c.bestGroup ?? 1) - 1]?.search;
    console.log(`${String(c.id).padStart(2)} ${c.label.slice(0, 48).padEnd(48)} best ${String(c.bestLabel).padEnd(22)} ${pct(b?.rate)} vs ${pct(b?.baseRate)} lift ${b?.lift?.toFixed(2)} z ${b?.z == null ? "n/a" : b.z.toFixed(2)}${c.carried ? ` | CHECK ${pct(c.check?.rate)} vs ${pct(c.check?.baseRate)} lift ${c.check?.lift?.toFixed(2)} z ${c.check?.z?.toFixed(2)}` : ""} -> ${c.verdict}${c.notNew ? " (not new)" : ""} placebo ${pct(c.placeboShare)}`);
  }
  if (score) console.log(`score: top tenth CHECK ${pct(score.check.rate)} vs ${pct(score.check.baseRate)} lift ${score.check.lift} z ${score.check.z} -> ${score.verdict}`);
  console.log(`company placebo: any confirmed ${pct(anyConf / RULE.placeboShuffles)}, any carried ${pct(anyCarry / RULE.placeboShuffles)}`);
  for (const f of findings) console.log(`- ${f}`);
  console.log(`Wrote ${writeResults(result)}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error?.stack || error);
    process.exit(1);
  });
}

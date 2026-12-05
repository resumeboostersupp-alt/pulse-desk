// The history test registered as research/register.json entry 2026-12-05-options-lean-history: does a stock whose
// options traded mostly in calls beat the same-day average of optionable stocks over the next 5 and 20 sessions, and
// one whose options traded mostly in puts trail it? Written to src/lib/options-lean-results.ts.
//
//   node --experimental-strip-types scripts/backtest-options-lean.mjs          read OCC (slowly), then score
//   node --experimental-strip-types scripts/backtest-options-lean.mjs fetch    read OCC only
//   node --experimental-strip-types scripts/backtest-options-lean.mjs score    score what is stored
//
// OCC: one request per session, at most one every 20 seconds, identified as the site's collector is. A 403, 418, 429
// or 451, or a web page where data was asked for, stops reading for good (written to the state file; later runs do
// not ask again) and the test uses what was read. A server error is tried again later in the same run, at most three
// times a day. No other host and no other client is ever tried.
// Each day's file is parsed with the site's own parser (parseOccVolume) and kept as one small gzipped JSON under
// data/cache/occ-lean/ (gitignored). The raw CSV is not kept.
// Prices: the cheap-stock study's cached Yahoo charts (data/cache/cheap-stocks-yahoo-*), cut at LEAN_RULE.priceCut.
//
// INTEGRITY: the register entry's SHA-256 is stored at the first run; a later run refuses to score if it changed.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";
import { fileURLToPath, pathToFileURL } from "node:url";
import { LEAN_RULE, cellSeries, cellVerdict, median, placebo, relativeShare, scoreCell } from "./options-lean-lib.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const CACHE = `${ROOT}data/cache/occ-lean/`;
const STATE = `${CACHE}state.json`;
const PRICE_CACHE = `${ROOT}data/cache/`;
const PRICE_PREFIX = "cheap-stocks-yahoo-";
const OUT = process.env.LEAN_OUT ?? `${ROOT}src/lib/options-lean-results.ts`;
const UA = "PulseDesk/1.0";
const OCC_HOST = "marketdata.theocc.com";
const PACE_MS = 20_000;
const MAX_TRIES = 3;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function registerEntry() {
  const reg = JSON.parse(readFileSync(`${ROOT}research/register.json`, "utf8"));
  const e = reg.entries.find((x) => x.id === LEAN_RULE.registerId);
  if (!e) throw new Error(`register entry ${LEAN_RULE.registerId} not found`);
  return { entry: e, sha: createHash("sha256").update(JSON.stringify(e)).digest("hex") };
}

function readState() {
  if (!existsSync(STATE)) return null;
  return JSON.parse(readFileSync(STATE, "utf8"));
}
function writeState(s) {
  writeFileSync(STATE, `${JSON.stringify(s, null, 2)}\n`);
}

const dayFile = (day) => `${CACHE}${day}.json.gz`;
export function readDay(day) {
  const f = dayFile(day);
  return existsSync(f) ? JSON.parse(gunzipSync(readFileSync(f)).toString("utf8")) : null;
}

/** Sessions in the registered window, oldest first. */
export async function windowSessions() {
  const { isSession, addDays } = await import(new URL("../src/lib/nyse-calendar.ts", import.meta.url).href);
  const out = [];
  for (let d = LEAN_RULE.firstDay; d <= LEAN_RULE.lastDay; d = addDays(d, 1)) if (isSession(d)) out.push(d);
  return out;
}

// ------------------------------------------------------------------ OCC

async function fetchPhase(state) {
  const { occVolumeUrl, parseOccVolume, replyKind } = await import(new URL("../src/lib/options-activity.ts", import.meta.url).href);
  mkdirSync(CACHE, { recursive: true });
  // The one probe read before registration (2024-12-04), if its raw file is still here: parse and keep, counted.
  const probe = `${CACHE}probe-20241204.csv`;
  if (existsSync(probe)) {
    const parsed = parseOccVolume(readFileSync(probe, "utf8"), "2024-12-04");
    if (parsed && !existsSync(dayFile("2024-12-04"))) {
      writeFileSync(dayFile("2024-12-04"), gzipSync(JSON.stringify({ day: parsed.day, v: parsed.volumes, rows: parsed.rows, adjustedRows: parsed.adjustedRows, fetchedAt: "2026-12-05T19:43:06Z", probe: true })));
      state.requests += 1;
      state.log.push({ day: "2024-12-04", at: "2026-12-05T19:43:06Z", status: 200, note: "probe read before registration" });
    }
    unlinkSync(probe);
    for (const extra of ["probe-20241204.hdr"]) if (existsSync(`${CACHE}${extra}`)) unlinkSync(`${CACHE}${extra}`);
    writeState(state);
  }
  if (state.refusal) {
    console.log(`OCC refused on ${state.refusal.at} (${state.refusal.status}); not asked again.`);
    return;
  }
  const days = await windowSessions();
  let queue = days.filter((d) => !existsSync(dayFile(d)) && !state.missing[d]);
  console.log(`${days.length} sessions in the window, ${queue.length} to read`);
  let last = 0;
  while (queue.length) {
    const retry = [];
    for (const day of queue) {
      const wait = last + PACE_MS - Date.now();
      if (wait > 0) await sleep(wait);
      last = Date.now();
      state.requests += 1;
      state.tries[day] = (state.tries[day] ?? 0) + 1;
      let status = 0;
      let note = "";
      try {
        const res = await fetch(occVolumeUrl(day), { headers: { "User-Agent": UA, Accept: "text/csv,text/plain" }, signal: AbortSignal.timeout(90_000), redirect: "follow" });
        status = res.status;
        const kind = replyKind(res.status, res.headers.get("content-type") ?? "");
        if (kind === "refused") {
          await res.body?.cancel().catch(() => undefined);
          state.refusal = { day, status, at: new Date().toISOString() };
          state.log.push({ day, at: state.refusal.at, status, note: "refused: stopped for good" });
          writeState(state);
          console.log(`\nOCC refused (${status}) on ${day}: stopped for good.`);
          return;
        }
        if (kind === "failed") {
          await res.body?.cancel().catch(() => undefined);
          note = "failed";
        } else {
          const text = await res.text();
          if (/^\s*<(!doctype|html)/i.test(text)) {
            state.refusal = { day, status, at: new Date().toISOString(), page: true };
            state.log.push({ day, at: state.refusal.at, status, note: "web page in place of data: stopped for good" });
            writeState(state);
            console.log(`\nOCC sent a web page on ${day}: stopped for good.`);
            return;
          }
          const parsed = parseOccVolume(text, day);
          if (parsed) {
            writeFileSync(dayFile(day), gzipSync(JSON.stringify({ day, v: parsed.volumes, rows: parsed.rows, adjustedRows: parsed.adjustedRows, fetchedAt: new Date().toISOString() })));
            note = `stored ${Object.keys(parsed.volumes).length} underlyings`;
          } else {
            // A 200 that is not the day's file (empty, header only, or another date): missing, not retried.
            state.missing[day] = text.trim().split("\n").length <= 1 ? "OCC answered with no rows" : "OCC's file did not parse or carried another date";
            note = state.missing[day];
          }
        }
      } catch (error) {
        note = `failed: ${String(error?.message ?? error).slice(0, 80)}`;
      }
      if (note.startsWith("failed")) {
        if (state.tries[day] < MAX_TRIES) retry.push(day);
        else state.missing[day] = `no answer after ${MAX_TRIES} tries (last status ${status || "none"})`;
      }
      state.log.push({ day, at: new Date().toISOString(), status, note });
      if (state.log.length > 2000) state.log = state.log.slice(-2000);
      writeState(state);
      process.stdout.write(`\r${day} ${status} ${note.padEnd(40)} requests ${state.requests}`);
    }
    queue = retry;
  }
  process.stdout.write("\n");
}

// ------------------------------------------------------------------ prices

function parseChart(json, cut) {
  const result = json?.chart?.result?.[0];
  const stamps = result?.timestamp ?? [];
  const closes = result?.indicators?.quote?.[0]?.close ?? [];
  const days = [];
  const cs = [];
  stamps.forEach((t, k) => {
    const c = closes[k];
    if (c == null || !Number.isFinite(c) || !(c > 0)) return;
    const day = new Date(t * 1000).toISOString().slice(0, 10);
    if (day > cut) return;
    if (days.length && days[days.length - 1] === day) cs[cs.length - 1] = c;
    else {
      days.push(day);
      cs.push(c);
    }
  });
  const index = new Map(days.map((d, i) => [d, i]));
  return { days, closes: cs, index };
}

async function loadPrices(symbols) {
  const series = new Map();
  const noCache = [];
  for (const s of symbols) {
    const f = `${PRICE_CACHE}${PRICE_PREFIX}${s}.json`;
    if (!existsSync(f)) {
      noCache.push(s);
      continue;
    }
    const bars = parseChart(JSON.parse(readFileSync(f, "utf8")), LEAN_RULE.priceCut);
    if (bars.days.length) series.set(s, bars);
  }
  return { series, noCache };
}

// ------------------------------------------------------------------ scoring

const ret = (bars, i, j) => (i >= 0 && j < bars.closes.length ? bars.closes[j] / bars.closes[i] - 1 : null);

/** Every window session is stored or settled as missing, or OCC refused: only then may the test be scored. */
async function readingDone(state) {
  if (state.refusal) return true;
  return (await windowSessions()).every((d) => existsSync(dayFile(d)) || state.missing[d]);
}

/** While reading is unfinished: a results file that says so and holds no outcome. */
async function writePending(state, sha) {
  const days = (await windowSessions()).filter((d) => existsSync(dayFile(d)));
  writeResults({
    registerId: LEAN_RULE.registerId,
    status: "not yet run",
    generatedAt: new Date().toISOString(),
    entrySha256: sha,
    source: "OCC Volume Query (marketdata.theocc.com); history still being read, one request every 20 seconds",
    from: days[0] ?? null,
    to: days[days.length - 1] ?? null,
    requests: state.requests,
    storedDays: days.length,
    windowSessions: (await windowSessions()).length,
    missingDays: Object.entries(state.missing).map(([day, why]) => ({ day, why })),
    refusal: state.refusal ?? null,
    listed: 0,
    matched: 0,
    noPriceCache: 0,
    missingPriceShare: {},
    medianEligible: {},
    counted: 0,
    void: false,
    voidReason: null,
    tooFew: false,
    pass: false,
    cells: [],
    checks: { note: "Not scored yet.", atClose: [], againstUsual: [] },
    caveats: ["Not scored yet: OCC's history is still being read, and no outcome has been looked at."],
    headline: `Not yet run: ${days.length} of ${(await windowSessions()).length} sessions read from OCC so far; scored once every session is read.`,
    siteSentence: "The two-year history test of options lean is written down and its data is still being read; until it is scored, options lean is shown as context only and no model uses it.",
  });
}

async function scorePhase(state, sha) {
  if (!(await readingDone(state))) {
    await writePending(state, sha);
    console.log("OCC reading unfinished: wrote a 'not yet run' results file; no outcome was computed.");
    return null;
  }
  const { cheapUniverse } = await import(new URL("../src/lib/cheap-universe-data.ts", import.meta.url).href);
  const { nextSession } = await import(new URL("../src/lib/nyse-calendar.ts", import.meta.url).href);
  const listed = cheapUniverse.markets.map((m) => m.s.toUpperCase());
  const listedSet = new Set(listed);
  const { series: prices, noCache } = await loadPrices(listed);
  if (noCache.length) console.log(`${noCache.length} listed stocks have no cached prices; counted as missing (the cache was not re-read).`);
  const days = (await windowSessions()).filter((d) => existsSync(dayFile(d)));
  console.log(`scoring ${days.length} stored sessions`);

  const H = LEAN_RULE.horizons;
  const main = [];
  const atClose = [];
  const usual = [];
  const wanted = Object.fromEntries(H.map((h) => [h, 0]));
  const missingPrice = Object.fromEntries(H.map((h) => [h, 0]));
  const matched = new Set();
  const history = new Map(); // symbol -> call shares on prior stored sessions (null when absent after it appeared)
  for (const day of days) {
    const file = readDay(day);
    const v = file.v;
    const entryDay = nextSession(day);
    const rows = Object.fromEntries(H.map((h) => [h, []]));
    const rowsClose = Object.fromEntries(H.map((h) => [h, []]));
    const rowsUsual = Object.fromEntries(H.map((h) => [h, []]));
    const todayShares = new Map();
    for (const [sym, [c, p]] of Object.entries(v)) {
      const total = c + p;
      if (total > 0) todayShares.set(sym, c / total);
      if (!listedSet.has(sym) || total < LEAN_RULE.minContracts) continue;
      matched.add(sym);
      const share = c / total;
      const bars = prices.get(sym);
      const i = bars?.index.get(entryDay) ?? -1;
      const d0 = bars?.index.get(day) ?? -1;
      const rel = relativeShare(share, history.get(sym) ?? []);
      for (const h of H) {
        wanted[h]++;
        const r = bars && i >= 0 ? ret(bars, i, i + h) : null;
        if (r == null) {
          missingPrice[h]++;
          continue;
        }
        rows[h].push({ share, ret: r });
        const rc = bars && d0 >= 0 ? ret(bars, d0, d0 + h) : null;
        if (rc != null) rowsClose[h].push({ share, ret: rc });
        if (rel != null) rowsUsual[h].push({ share: rel, ret: r });
      }
    }
    // Prior-session record for the check against each stock's own usual (every underlying that has appeared).
    for (const [sym, hist] of history) hist.push(todayShares.has(sym) ? todayShares.get(sym) : null);
    for (const [sym, sh] of todayShares) if (!history.has(sym)) history.set(sym, [sh]);
    for (const hist of history.values()) if (hist.length > LEAN_RULE.usualWindow) hist.splice(0, hist.length - LEAN_RULE.usualWindow);
    main.push({ day, rows });
    atClose.push({ day, rows: rowsClose });
    usual.push({ day, rows: rowsUsual });
  }

  const { series, eligible } = cellSeries(main);
  const counted = Math.min(...H.map((h) => eligible[h].length));
  const medianEligible = Object.fromEntries(H.map((h) => [h, median(eligible[h])]));
  const missingShare = Object.fromEntries(H.map((h) => [h, wanted[h] ? missingPrice[h] / wanted[h] : null]));
  let voidReason = null;
  if (H.some((h) => (missingShare[h] ?? 0) > LEAN_RULE.maxMissing)) voidReason = `More than ${LEAN_RULE.maxMissing * 100}% of eligible stock-days had no price.`;
  else if (state.refusal && days.length < LEAN_RULE.minSessions) voidReason = `OCC refused on ${state.refusal.at.slice(0, 10)} before ${LEAN_RULE.minSessions} sessions were stored.`;
  const tooFew = !voidReason && (counted < LEAN_RULE.minSessions || H.some((h) => (medianEligible[h] ?? 0) < LEAN_RULE.minMedianEligible));

  console.log("placebo: 200 draws ...");
  const placeboShare = days.length ? placebo(main) : {};

  const cells = [];
  for (const h of H) {
    for (const arm of ["calls", "puts"]) {
      const id = `${arm}-${h}`;
      const s = series[id];
      const score = scoreCell(arm, h, s);
      const afterCost = arm === "calls" ? scoreCell(arm, h, s, LEAN_RULE, LEAN_RULE.cost) : null;
      const verdict = cellVerdict({ arm, score, afterCost, placeboShare: placeboShare[id] ?? null, tooFew, voided: !!voidReason });
      const label = `${arm === "calls" ? "Leans calls most (top fifth)" : "Leans puts most (bottom fifth)"}, next ${h} sessions`;
      const r4 = (x) => (x == null ? null : Math.round(x * 1e6) / 1e6);
      const brief = (r) => ({ n: r.n, mean: r4(r.mean), se: r4(r.se), t: r.t == null ? null : Math.round(r.t * 100) / 100 });
      cells.push({
        id,
        arm,
        horizon: h,
        label,
        verdict,
        pass: verdict === "PASS" || verdict === "USABLE",
        usable: arm === "calls" ? verdict === "USABLE" : verdict === "PASS",
        sessions: score.sessions,
        split: score.split,
        whole: brief(score.whole),
        first: brief(score.first),
        second: brief(score.second),
        needed: score.needed.map(r4),
        afterCost: afterCost ? { first: brief(afterCost.first), second: brief(afterCost.second), pass: afterCost.pass } : null,
        beatShare: s.length ? r4(s.filter((x) => x.gap > 0).length / s.length) : null,
        meanShare: s.length ? r4(s.reduce((a, x) => a + x.share, 0) / s.length) : null,
        meanFifthSize: s.length ? Math.round(s.reduce((a, x) => a + x.n, 0) / s.length) : null,
        meanBase: s.length ? r4(s.reduce((a, x) => a + x.base, 0) / s.length) : null,
        placeboShare: placeboShare[id] ?? null,
      });
    }
  }
  const checkCells = (sessions) => {
    const { series: cs } = cellSeries(sessions);
    return H.flatMap((h) =>
      ["calls", "puts"].map((arm) => {
        const sc = scoreCell(arm, h, cs[`${arm}-${h}`]);
        return { id: `${arm}-${h}`, sessions: sc.sessions, mean: sc.whole.mean == null ? null : Math.round(sc.whole.mean * 1e6) / 1e6, t: sc.whole.t == null ? null : Math.round(sc.whole.t * 100) / 100, wouldPass: sc.pass };
      }),
    );
  };
  const pct = (x) => (x == null ? "–" : `${(x * 100).toFixed(2)}%`);
  const anyPass = cells.some((c) => c.pass);
  const cellWords = cells.map((c) => `${c.label.toLowerCase()}: ${c.verdict.toLowerCase()} (average gap ${pct(c.whole.mean)} against the same-day average, t ${c.whole.t ?? "–"})`).join("; ");
  const headline = voidReason
    ? `No result: ${voidReason}`
    : tooFew
      ? `Too few sessions to tell (${counted} counted; ${LEAN_RULE.minSessions} needed).`
      : anyPass
        ? `Passed on history in part (two years, survivors only): ${cells.filter((c) => c.pass).map((c) => c.label.toLowerCase()).join("; ")}. ${cellWords}.`
        : `Leaning calls or puts did not predict the next week or month here: no fifth cleared ${LEAN_RULE.bar} standard errors in both halves of ${counted} sessions (${days[0]} to ${days[days.length - 1]}). ${cellWords}.`;
  const siteSentence = voidReason
    ? "The history test of options lean decided nothing; options lean is shown as context only and no model uses it."
    : tooFew
      ? "The history test of options lean had too little data to decide; options lean is shown as context only and no model uses it."
      : anyPass
        ? `On two years of history (survivors only), ${cells.filter((c) => c.pass).map((c) => c.label.toLowerCase()).join(" and ")} cleared the bar written down in advance; no model uses it until a new rule version is registered and tested forward.`
        : "Tested on two years of history against a bar written down in advance: leaning calls or puts did not predict the next 5 or 20 sessions, so options lean is shown as context only and no model uses it.";

  const result = {
    registerId: LEAN_RULE.registerId,
    status: "scored",
    generatedAt: new Date().toISOString(),
    entrySha256: sha,
    source: `OCC Volume Query (marketdata.theocc.com), daily, standard products; prices from Yahoo's chart feed (split-adjusted closes, cached 2026-12-02, cut at ${LEAN_RULE.priceCut})`,
    from: days[0] ?? null,
    to: days[days.length - 1] ?? null,
    requests: state.requests,
    storedDays: days.length,
    windowSessions: (await windowSessions()).length,
    missingDays: Object.entries(state.missing).map(([day, why]) => ({ day, why })),
    refusal: state.refusal ?? null,
    listed: listed.length,
    matched: matched.size,
    noPriceCache: noCache.length,
    missingPriceShare: missingShare,
    medianEligible,
    counted,
    void: voidReason != null,
    voidReason,
    tooFew,
    pass: anyPass,
    cells,
    checks: {
      note: "Decide nothing. atClose: the same cells with entry at D's own close (not tradable on OCC's file, which comes out after the close). againstUsual: ranked by call share minus the stock's own average over its prior up to 20 stored sessions (at least 10).",
      atClose: checkCells(atClose),
      againstUsual: checkCells(usual),
    },
    caveats: [
      "Today's listings only: companies that failed, were bought or delisted in these two years are missing, which can flatter or hide a gap.",
      "Two years is a short history; one market regime.",
      "OCC counts both sides of every trade and does not say who bought, or whether a trade opened or closed a position: heavy call volume is often hedging, covered-call selling or closing trades.",
      "Entry is the close of the session after the volume day, because OCC's file comes out after the close.",
    ],
    headline,
    siteSentence,
  };
  writeResults(result);
  console.log(headline);
  for (const c of cells) console.log(`  ${c.id}: ${c.verdict}  whole ${pct(c.whole.mean)} t ${c.whole.t}  halves t ${c.first.t} / ${c.second.t}  placebo ${c.placeboShare}`);
  return result;
}

function writeResults(result) {
  const body = `// Generated by scripts/backtest-options-lean.mjs (register entry 2026-12-05-options-lean-history). Do not edit by hand.
export type LeanHalf = { n: number; mean: number | null; se: number | null; t: number | null };
export type LeanCell = {
  id: string;
  arm: "calls" | "puts";
  horizon: number;
  label: string;
  /** PASS, USABLE (a calls cell that also passes after cost), NO EDGE, TOO FEW TO TELL or VOID. */
  verdict: string;
  pass: boolean;
  usable: boolean;
  sessions: number;
  split: string | null;
  whole: LeanHalf;
  first: LeanHalf;
  second: LeanHalf;
  needed: Array<number | null>;
  afterCost: { first: LeanHalf; second: LeanHalf; pass: boolean } | null;
  beatShare: number | null;
  meanShare: number | null;
  meanFifthSize: number | null;
  meanBase: number | null;
  placeboShare: number | null;
};
export type LeanCheck = { id: string; sessions: number; mean: number | null; t: number | null; wouldPass: boolean };
export type OptionsLeanResults = {
  registerId: string;
  /** "not yet run" while OCC's history is still being read (no outcome has been looked at); "scored" after. */
  status: "scored" | "not yet run";
  generatedAt: string;
  entrySha256: string;
  source: string;
  from: string | null;
  to: string | null;
  requests: number;
  storedDays: number;
  windowSessions: number;
  missingDays: Array<{ day: string; why: string }>;
  refusal: { day: string; status: number; at: string; page?: boolean } | null;
  listed: number;
  matched: number;
  noPriceCache: number;
  missingPriceShare: Record<string, number | null>;
  medianEligible: Record<string, number | null>;
  counted: number;
  void: boolean;
  voidReason: string | null;
  tooFew: boolean;
  pass: boolean;
  cells: LeanCell[];
  checks: { note: string; atClose: LeanCheck[]; againstUsual: LeanCheck[] };
  caveats: string[];
  headline: string;
  siteSentence: string;
};

export const optionsLeanResults: OptionsLeanResults = ${JSON.stringify(result, null, 2)};
`;
  writeFileSync(OUT, body);
}

async function main() {
  const mode = process.argv[2] ?? "all";
  mkdirSync(CACHE, { recursive: true });
  const { sha } = registerEntry();
  let state = readState();
  if (!state) {
    state = { registerId: LEAN_RULE.registerId, entrySha256: sha, firstRunAt: new Date().toISOString(), requests: 0, tries: {}, missing: {}, refusal: null, log: [] };
    writeState(state);
  }
  if (state.entrySha256 !== sha) throw new Error(`The register entry changed after the first run (stored ${state.entrySha256}, now ${sha}); refusing to score.`);
  if (mode === "all" || mode === "fetch") await fetchPhase(state);
  if (mode === "all" || mode === "score") await scorePhase(state, sha);
  if (mode === "pending") await writePending(state, sha);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error?.stack || error);
    process.exit(1);
  });
}

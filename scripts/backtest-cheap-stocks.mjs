// The history test for the "Under $10" section, exactly as registered in
// research/register.json entry 2026-12-02-cheap-stock-jump, written to
// src/lib/cheap-stocks-results.ts.
//
//   node scripts/backtest-cheap-stocks.mjs
//
// Reads up to five years of daily closes and volumes for every stock on the
// cheap list (src/lib/cheap-universe-data.ts) from Yahoo's chart feed, a few at
// a time with small pauses, identified the way the site's other Yahoo readers
// are. Raw responses are cached under data/cache/cheap-stocks-* (gitignored).
// A 403, a 429 or a web page instead of data stops the run at once: no other
// client is tried, and the result is written as VOID.
//
// Every rule, threshold, bootstrap count and seed lives in src/lib/cheap-screen.ts
// and was fixed before any of this history was read.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const UA = "Mozilla/5.0 (compatible; PulseDesk/1.0)";
const HOST = "query1.finance.yahoo.com";
const CACHE = fileURLToPath(new URL("../data/cache/", import.meta.url));
const PREFIX = "cheap-stocks-yahoo-";
const AT_ONCE = 4;
const PAUSE_MS = 250;
/** Seed for the month-block bootstrap and the placebo. Fixed before any result was seen. */
export const SEED = 20261202;

/** Yahoo's chart response to clean daily bars, oldest first. Bars without a close or a volume are left out. */
export function parseChart(json) {
  const result = json?.chart?.result?.[0];
  const stamps = result?.timestamp ?? [];
  const q = result?.indicators?.quote?.[0] ?? {};
  const days = [];
  const closes = [];
  const volumes = [];
  stamps.forEach((t, k) => {
    const c = q.close?.[k];
    const v = q.volume?.[k];
    if (c == null || v == null || !Number.isFinite(c) || !(c > 0) || !Number.isFinite(v) || v < 0) return;
    const day = new Date(t * 1000).toISOString().slice(0, 10);
    // Yahoo sometimes repeats the newest session; keep the later copy.
    if (days.length && days[days.length - 1] === day) {
      closes[closes.length - 1] = c;
      volumes[volumes.length - 1] = v;
      return;
    }
    days.push(day);
    closes.push(c);
    volumes.push(v);
  });
  return { days, closes, volumes };
}

/** Today's bar is not final until the US close (21:00 UTC): leave it out before then. */
export function dropOpenBar(bars, now = new Date()) {
  const today = now.toISOString().slice(0, 10);
  const n = bars.days.length;
  if (n && bars.days[n - 1] === today && now.getUTCHours() < 21) {
    return { days: bars.days.slice(0, -1), closes: bars.closes.slice(0, -1), volumes: bars.volumes.slice(0, -1) };
  }
  return bars;
}

/** A refusal is a 403, a 429, or a web page where data was asked for. */
export function isRefusal(status, contentType) {
  return status === 403 || status === 429 || /text\/html/i.test(contentType ?? "");
}

/** Enough clean history to be measured at all: one 63-session window. */
export const usable = (bars) => bars.closes.length >= 63;

export const pct = (x) => (x == null ? "n/a" : `${(100 * x).toFixed(1)}%`);

/** The plain headline, from the verdicts and numbers only. */
export function headline(result) {
  if (result.void) return `No history result: ${result.void}`;
  const parts = result.arms.map((a) => {
    const w = a.summary.flagged;
    const base = result.base.whole;
    const said = a.verdict === "PASS ON HISTORY" ? "passed its test on history (flattered by missing dead companies)" : a.verdict === "VOID" ? "has no valid result" : "showed no edge";
    return `${a.label} ${said}: ${pct(w.jumpRate)} of its flags jumped 30% within 20 sessions against ${pct(base.jumpRate)} for any cheap stock, and ${pct(w.dropRate)} fell 30% against ${pct(base.dropRate)}.`;
  });
  return parts.join(" ");
}

async function fetchChart(symbol) {
  const cached = `${CACHE}${PREFIX}${symbol}.json`;
  if (existsSync(cached)) return { json: JSON.parse(readFileSync(cached, "utf8")), cached: true };
  const res = await fetch(`https://${HOST}/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=5y`, { headers: { Accept: "application/json", "User-Agent": UA }, signal: AbortSignal.timeout(30000) });
  if (isRefusal(res.status, res.headers.get("content-type"))) {
    await res.body?.cancel().catch(() => undefined);
    return { refused: `${HOST} answered ${res.status}${/text\/html/i.test(res.headers.get("content-type") ?? "") ? " with a web page (possible bot challenge)" : ""} for ${symbol}` };
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    // A symbol Yahoo does not carry is "no usable history", not a refusal. Cache the miss so a re-run does not ask again.
    if (res.status === 404) writeFileSync(cached, JSON.stringify({ chart: { result: null, error: { code: "Not Found" } } }));
    return { failed: `status ${res.status}` };
  }
  const json = await res.json();
  writeFileSync(cached, JSON.stringify(json));
  return { json };
}

function writeResults(result) {
  const header = `// Generated by scripts/backtest-cheap-stocks.mjs. Do not edit by hand.
// The history test registered as research/register.json entry 2026-12-02-cheap-stock-jump.
import type { Summary, Verdict } from "./cheap-screen.ts";

export type CheapHalfNumbers = {
  n: number;
  jumps: number;
  baseN: number;
  baseJumps: number;
  rate: number | null;
  baseRate: number | null;
  excess: number | null;
  se: number | null;
  z: number | null;
  avg: number | null;
  baseAvg: number | null;
  retSe: number | null;
  months: number;
};

export type CheapArmResult = {
  id: "A" | "B";
  label: string;
  verdict: Verdict;
  first: CheapHalfNumbers;
  second: CheapHalfNumbers;
  whole: CheapHalfNumbers;
  passRule: boolean;
  placebo: { draws: number; beaten: number | null; p95: number | null; cleared: number; broken: boolean };
  summary: { flagged: Summary; first: Summary; second: Summary };
};

export type CheapStocksResults = {
  registerId: string;
  generatedAt: string;
  void: string | null;
  source: string;
  listed: number;
  fetched: number;
  noHistory: number;
  from: string | null;
  to: string | null;
  cut: string | null;
  sessions: number;
  seed: number;
  bootDraws: number;
  base: { whole: Summary; first: Summary; second: Summary };
  arms: CheapArmResult[];
  headline: string;
};

export const cheapStocksResults: CheapStocksResults = `;
  const target = fileURLToPath(new URL("../src/lib/cheap-stocks-results.ts", import.meta.url));
  writeFileSync(target, `${header}${JSON.stringify(result, null, 1)};\n`);
  return target;
}

async function main() {
  const screen = await import(new URL("../src/lib/cheap-screen.ts", import.meta.url).href);
  const { cheapUniverse } = await import(new URL("../src/lib/cheap-universe-data.ts", import.meta.url).href);
  const { CHEAP_RULE, ARMS, flagHistory, outcomeAt, summarize, halfCut, scoreArm, runPlacebo, historyVerdict, mulberry32 } = screen;
  mkdirSync(CACHE, { recursive: true });

  const symbols = cheapUniverse.markets.map((m) => m.s);
  const series = new Map();
  let refused = null;
  let fetched = 0;
  let noHistory = 0;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const now = new Date();
  for (let i = 0; i < symbols.length && !refused; i += AT_ONCE) {
    const batch = symbols.slice(i, i + AT_ONCE);
    const answers = await Promise.all(batch.map(async (s) => {
      try {
        return [s, await fetchChart(s)];
      } catch (error) {
        return [s, { failed: String(error?.message ?? error) }];
      }
    }));
    for (const [s, a] of answers) {
      if (a.refused) {
        refused = a.refused;
        break;
      }
      if (!a.json) {
        noHistory += 1;
        continue;
      }
      fetched += 1;
      const bars = dropOpenBar(parseChart(a.json), now);
      if (usable(bars)) series.set(s, bars);
      else noHistory += 1;
    }
    if ((i / AT_ONCE) % 50 === 0) process.stdout.write(`\r${Math.min(i + AT_ONCE, symbols.length)} of ${symbols.length}`);
    // Pause between batches unless every answer came from the cache.
    if (answers.some(([, a]) => !a.cached)) await sleep(PAUSE_MS);
  }
  process.stdout.write("\n");

  const emptySummary = summarize([]);
  const shell = {
    registerId: CHEAP_RULE.registerId,
    generatedAt: new Date().toISOString(),
    void: null,
    source: `${HOST} v8 chart, daily closes and volumes, range 5y (split-adjusted)`,
    listed: symbols.length,
    fetched,
    noHistory,
    from: null,
    to: null,
    cut: null,
    sessions: 0,
    seed: SEED,
    bootDraws: CHEAP_RULE.bootDraws,
    base: { whole: emptySummary, first: emptySummary, second: emptySummary },
    arms: [],
    headline: "",
  };

  if (refused) {
    const result = { ...shell, void: `the history read was refused (${refused}); the run stopped and no other client was tried.` };
    result.headline = headline(result);
    console.log(`VOID: ${refused}`);
    console.log(`Wrote ${writeResults(result)}`);
    return;
  }

  console.log(`${series.size} stocks with usable history; ${noHistory} listed symbols had none.`);
  const { groupByDay, flags } = flagHistory(series);

  // The base: every stock-day in the cheap group whose 20 later sessions exist.
  const base = [];
  const pools = new Map();
  for (const [day, members] of groupByDay) {
    const pool = [];
    for (const m of members) {
      const o = outcomeAt(series.get(m.symbol).closes, m.i);
      if (!o) continue;
      const ob = { symbol: m.symbol, day, ...o };
      pool.push(ob);
      base.push(ob);
    }
    if (pool.length) pools.set(day, pool);
  }
  const days = [...pools.keys()].sort();
  const cut = halfCut(days);
  if (!cut) {
    const result = { ...shell, void: "no stock-day in the cheap group had a known 20-session outcome." };
    result.headline = headline(result);
    console.log(`Wrote ${writeResults(result)}`);
    return;
  }
  const early = (o) => o.day < cut;

  const rng = mulberry32(SEED);
  const arms = [];
  for (const arm of ARMS) {
    const obs = [];
    const counts = new Map();
    for (const f of flags[arm.id]) {
      const o = outcomeAt(series.get(f.symbol).closes, f.i);
      if (!o) continue;
      obs.push({ symbol: f.symbol, day: f.day, ...o });
      counts.set(f.day, (counts.get(f.day) ?? 0) + 1);
    }
    const scored = scoreArm(obs, base, cut, rng);
    console.log(`Arm ${arm.id}: ${obs.length} flagged stock-days; running ${CHEAP_RULE.placeboDraws} placebo draws...`);
    const placebo = runPlacebo(scored.whole.excess, base, pools, counts, cut, rng);
    arms.push({
      id: arm.id,
      label: arm.label,
      verdict: historyVerdict(scored, placebo),
      first: scored.first,
      second: scored.second,
      whole: scored.whole,
      passRule: scored.passes,
      placebo,
      summary: { flagged: summarize(obs), first: summarize(obs.filter(early)), second: summarize(obs.filter((o) => !early(o))) },
    });
  }

  const result = {
    ...shell,
    from: days[0],
    to: days[days.length - 1],
    cut,
    sessions: days.length,
    base: { whole: summarize(base), first: summarize(base.filter(early)), second: summarize(base.filter((o) => !early(o))) },
    arms,
  };
  result.headline = headline(result);

  console.log(`\n${result.sessions} sessions from ${result.from} to ${result.to}, later half from ${cut}.`);
  const line = (label, s) => `${label.padEnd(10)} n ${String(s.n).padStart(7)}  stocks ${String(s.stocks).padStart(5)}  jump ${pct(s.jumpRate).padStart(6)}  drop ${pct(s.dropRate).padStart(6)}  avg ${pct(s.avg).padStart(7)}  median ${pct(s.median).padStart(7)}`;
  console.log(line("base", result.base.whole));
  for (const a of arms) {
    console.log(line(`arm ${a.id}`, a.summary.flagged));
    for (const [name, h] of [["first", a.first], ["second", a.second]]) console.log(`   ${name}: ${pct(h.rate)} vs ${pct(h.baseRate)} (n ${h.n} / ${h.baseN}), excess ${pct(h.excess)}, se ${pct(h.se)}, z ${h.z == null ? "n/a" : h.z.toFixed(2)}`);
    console.log(`   whole: avg ${pct(a.whole.avg)} vs ${pct(a.whole.baseAvg)}, se ${pct(a.whole.retSe)}; placebo beaten ${pct(a.placebo.beaten)}, p95 ${pct(a.placebo.p95)}, cleared ${pct(a.placebo.cleared)}${a.placebo.broken ? " BROKEN" : ""}`);
    console.log(`   verdict: ${a.verdict}`);
  }
  console.log(`\n${result.headline}`);
  console.log(`Wrote ${writeResults(result)}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error?.stack || error);
    process.exit(1);
  });
}

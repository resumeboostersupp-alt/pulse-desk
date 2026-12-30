// The server side of the model-sources work (2026-12-07): collector steps that read what the models' new features
// need, capped and failure-silent, and the one-time judging of the SEC history test.
//
//   "model sources"      World Bank yearly growth and inflation (api.worldbank.org, 2 requests) and Our World in Data
//                        world oil and gas production (ourworldindata.org, 2 requests), each at most once a week, into
//                        kv feed:model-worldbank and feed:model-owid. Context for the What works page; no model uses
//                        them (their registered tests did not pass).
//   "sec history facts"  For the Under $10 universe, one SEC companyfacts file per company (data.sec.gov), at most
//                        8 companies a run, 250 ms apart (well under the SEC's 10 a second), with the declared contact
//                        header; each company again after 30 days. Compacted to the point-in-time series of
//                        sec-history.ts and kept in kv sec-history:<SYM>. Honours and writes the shared sec-refusal pause.
//   "sec history prices" For companies with facts, 5 years of daily closes from Yahoo's spark feed through the Explosive
//                        board's reader (20 symbols a request, at most 3 requests a run), kept only at the month-end
//                        sample dates and 5 and 20 sessions later. Honours and writes the Explosive board's Yahoo stop.
//   "score sec history"  Register 2026-12-07-sec-fundamentals-history: once at least 1,000 companies have facts and
//                        closes (or on 2027-03-31 with 300), scores every rule once and writes kv sec-history-results.
//                        Never recomputed.
// Never on a page view; pages read the store only (readModelSourcesStatus).
import type { Sql } from "./db.ts";
import { kvGet, kvSet, cikFor, noteSecRefusal, secPausedAt, secSymbol } from "./company-fundamentals.server.ts";
import { SecRefused, fetchCompanyFactsJson, fetchTickers } from "./outside/sec-facts.ts";
import { secHeaders } from "./outside/sec-contact.ts";
import { fetchOwidWorld, OwidRefused, type OwidSeries } from "./outside/owid.ts";
import { fetchWorldBankHistory, type WorldBankHistory } from "./outside/world-data.ts";
import { closesAtSamples, compactFacts, monthEnds, readyToJudge, scoreSecHistory, type DateCloses, type SecCompact, type SecHistoryResults } from "./sec-history.ts";

const DAY = 86400_000;
export const STATE_KEY = "sec-history-state";
export const RESULTS_KEY = "sec-history-results";
export const COMPANY_PREFIX = "sec-history:";
export const WB_FEED = "feed:model-worldbank";
export const OWID_FEED = "feed:model-owid";
export const SOURCES_REFUSALS_KEY = "model-sources-refusals";
export const FACTS_PER_RUN = 8;
export const PRICE_REQUESTS_PER_RUN = 3;

export type SecHistoryState = { facts: Record<string, number>; prices: Record<string, number>; lastScoreCheck?: number };
export type SecCompanyRow = { facts: SecCompact | null; factsAt: number; closes?: DateCloses; closesAt?: number };

const emptyState = (): SecHistoryState => ({ facts: {}, prices: {} });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let universeMemo: Promise<string[]> | null = null;
/** The Under $10 universe's symbols (the stocks the four readings lean on). */
function universe(): Promise<string[]> {
  universeMemo ??= import("./cheap-universe-data.ts").then(({ cheapUniverse }) => [...new Set(cheapUniverse.markets.map((m) => m.s.toUpperCase()))]);
  return universeMemo;
}

/** Symbols due for a facts read: never read first, then the oldest, none read within 30 days. Pure. */
export function dueForFacts(symbols: readonly string[], state: SecHistoryState, now: number, n = FACTS_PER_RUN): string[] {
  return symbols
    .filter((s) => secSymbol(s) && !(now - Math.abs(state.facts[s] ?? 0) < 30 * DAY))
    .sort((a, b) => Math.abs(state.facts[a] ?? 0) - Math.abs(state.facts[b] ?? 0))
    .slice(0, n);
}

/** Symbols with facts whose closes are missing or 30 days old. Pure. */
export function dueForPrices(state: SecHistoryState, now: number, n: number): string[] {
  return Object.keys(state.facts)
    .filter((s) => state.facts[s] > 0 && !(now - (state.prices[s] ?? 0) < 30 * DAY))
    .sort((a, b) => (state.prices[a] ?? 0) - (state.prices[b] ?? 0))
    .slice(0, n);
}

export type FactsDeps = { factsJson?: (cik: string) => Promise<unknown | null>; tickers?: (only?: ReadonlySet<string>) => Promise<Record<string, string> | null>; pauseMs?: number };

/** Collector step "sec history facts". */
export async function collectSecHistoryFacts(sql: Sql, opts: { now?: number; budgetMs?: number; deps?: FactsDeps } = {}): Promise<string> {
  const now = opts.now ?? Date.now();
  const until = Date.now() + (opts.budgetMs ?? 8_000);
  const deps = opts.deps ?? {};
  if (!deps.factsJson && !secHeaders()) return "sec history facts: SEC not asked (no contact header set)";
  if ((await secPausedAt(sql, now)) != null) return "sec history facts: SEC paused after a refusal";
  const state: SecHistoryState = { ...emptyState(), ...((await kvGet<SecHistoryState>(sql, STATE_KEY)) ?? {}) };
  const due = dueForFacts(await universe(), state, now);
  let done = 0;
  let none = 0;
  let on: string | null = null;
  try {
    for (const sym of due) {
      if (Date.now() >= until) break;
      on = sym;
      const cik = await cikFor(sql, secSymbol(sym)!, now, deps.tickers ?? ((only) => fetchTickers(only)));
      if (cik === undefined) break; // the ticker list could not be read; try next run
      if (cik === null) {
        state.facts[sym] = -now; // not on the SEC's list: wait 30 days (negative marks "no facts")
        none++;
        continue;
      }
      const json = await (deps.factsJson ?? ((c: string) => fetchCompanyFactsJson(c)))(cik);
      if (json == null) {
        state.facts[sym] = -now;
        none++;
      } else {
        const prev = (await kvGet<SecCompanyRow>(sql, COMPANY_PREFIX + sym)) ?? null;
        await kvSet(sql, COMPANY_PREFIX + sym, { ...(prev ?? {}), facts: compactFacts(json), factsAt: now } satisfies SecCompanyRow);
        state.facts[sym] = now;
        done++;
      }
      await sleep(deps.pauseMs ?? 250);
    }
  } catch (e) {
    // audit32: a refused company waits like one without facts, or it would be first in line again after the pause.
    if (e instanceof SecRefused && e.status === 403 && on) state.facts[on] = -now;
    await kvSet(sql, STATE_KEY, state).catch(() => undefined);
    if (e instanceof SecRefused) {
      await noteSecRefusal(sql, now, e.status).catch(() => undefined);
      return `sec history facts: SEC refused (${e.status}); paused a day`;
    }
    return `sec history facts: stopped (${e instanceof Error ? e.message : "error"})`;
  }
  await kvSet(sql, STATE_KEY, state);
  await kvSet(sql, "feed:sec-history", { at: new Date(now).toISOString(), companies: Object.values(state.facts).filter((x) => x > 0).length });
  return `sec history facts: ${done} companies read, ${none} without facts`;
}

type SparkFn = (symbols: readonly string[]) => Promise<Map<string, { days: string[]; closes: number[] }>>;

/** Collector step "sec history prices". */
export async function collectSecHistoryPrices(sql: Sql, opts: { now?: number; budgetMs?: number; spark?: SparkFn } = {}): Promise<string> {
  const now = opts.now ?? Date.now();
  const until = Date.now() + (opts.budgetMs ?? 10_000);
  const eb = await import("./explosive-board.server.ts");
  if (!opts.spark) {
    const stop = await eb.yahooStop(sql, now);
    if (stop) return `sec history prices: ${stop}`;
  }
  const spark: SparkFn = opts.spark ?? ((syms) => eb.spark((u, init) => fetch(u, init), syms, "5y"));
  const state: SecHistoryState = { ...emptyState(), ...((await kvGet<SecHistoryState>(sql, STATE_KEY)) ?? {}) };
  const samples = monthEnds(new Date(now).toISOString().slice(0, 10));
  const due = dueForPrices(state, now, PRICE_REQUESTS_PER_RUN * 20);
  let stored = 0;
  for (let i = 0; i < due.length && Date.now() < until; i += 20) {
    const chunk = due.slice(i, i + 20);
    let got: Map<string, { days: string[]; closes: number[] }>;
    try {
      got = await spark(chunk);
    } catch (e) {
      if (e instanceof eb.Refused) await kvSet(sql, eb.YAHOO_REFUSAL_KEY, { host: e.host, status: e.status, at: new Date(now).toISOString() }).catch(() => undefined);
      await kvSet(sql, STATE_KEY, state).catch(() => undefined);
      return `sec history prices: ${e instanceof Error ? e.message : "spark failed"}; stopped`;
    }
    for (const sym of chunk) {
      const c = got.get(sym);
      state.prices[sym] = now;
      if (!c) continue;
      const prev = await kvGet<SecCompanyRow>(sql, COMPANY_PREFIX + sym);
      if (!prev) continue;
      await kvSet(sql, COMPANY_PREFIX + sym, { ...prev, closes: closesAtSamples(c.days, c.closes, samples), closesAt: now } satisfies SecCompanyRow);
      stored++;
    }
    await sleep(opts.spark ? 0 : 1000);
  }
  await kvSet(sql, STATE_KEY, state);
  return `sec history prices: closes kept for ${stored} companies`;
}

/** Companies with both facts and closes (from the state; no scan). */
export const coveredCount = (state: SecHistoryState): number => Object.keys(state.facts).filter((s) => state.facts[s] > 0 && (state.prices[s] ?? 0) > 0).length;

/** Collector step "score sec history": judged once, then never again. */
export async function scoreSecHistoryStep(sql: Sql, opts: { now?: number } = {}): Promise<string> {
  const now = opts.now ?? Date.now();
  const have = await kvGet<SecHistoryResults>(sql, RESULTS_KEY);
  if (have) return `score sec history: judged on ${have.judgedAt.slice(0, 10)}; not recomputed`;
  const state: SecHistoryState = { ...emptyState(), ...((await kvGet<SecHistoryState>(sql, STATE_KEY)) ?? {}) };
  const covered = coveredCount(state);
  const day = new Date(now).toISOString().slice(0, 10);
  if (!readyToJudge(covered, day)) return `score sec history: ${covered} companies covered; judged at 1,000 (or 300 on 2027-03-31)`;
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key like ${COMPANY_PREFIX + "%"}`;
  const companies = rows
    .map((r) => ({ s: r.key.slice(COMPANY_PREFIX.length), row: (typeof r.value === "string" ? JSON.parse(r.value) : r.value) as SecCompanyRow }))
    .filter((x) => x.row?.facts && x.row.closes && Object.keys(x.row.closes).length)
    .map((x) => ({ s: x.s, facts: x.row.facts!, closes: x.row.closes! }));
  const results = scoreSecHistory(companies, new Date(now).toISOString());
  await kvSet(sql, RESULTS_KEY, results);
  return `score sec history: judged on ${companies.length} companies (${results.rules.map((r) => `${r.key} ${r.verdict}`).join(", ")})`;
}

// ------------------------------------------------------------------ World Bank and Our World in Data

export type WbFeed = { at: string; growth: WorldBankHistory | null; inflation: WorldBankHistory | null };
export type OwidFeed = { at: string; oil: OwidSeries | null; gas: OwidSeries | null };

/** Collector step "model sources": each host at most once a week; a refusal stops that host and is recorded. */
export async function collectModelSources(sql: Sql, opts: { now?: number; fetchImpl?: typeof fetch } = {}): Promise<string> {
  const now = opts.now ?? Date.now();
  const f = opts.fetchImpl ?? fetch;
  const notes: string[] = [];
  const refusals = (await kvGet<Record<string, { at: string; status: number }>>(sql, SOURCES_REFUSALS_KEY)) ?? {};
  const fresh = async (key: string) => {
    const [row] = await sql<{ at: string | null }>`select at::text as at from kv where key = ${key}`;
    return row?.at ? now - Date.parse(row.at) < 7 * DAY : false;
  };
  const year = new Date(now).getUTCFullYear();
  if (!(await fresh(WB_FEED))) {
    const growth = await fetchWorldBankHistory("NY.GDP.MKTP.KD.ZG", year - 25, year - 1, f);
    const inflation = await fetchWorldBankHistory("FP.CPI.TOTL.ZG", year - 25, year - 1, f);
    if (growth || inflation) {
      await kvSet(sql, WB_FEED, { at: new Date(now).toISOString(), growth, inflation } satisfies WbFeed);
      notes.push("World Bank read");
    } else notes.push("World Bank did not answer");
  }
  const owidRefused = refusals["ourworldindata.org"];
  if (owidRefused) notes.push(`Our World in Data refused (${owidRefused.status}) on ${owidRefused.at.slice(0, 10)}; not asked`);
  else if (!(await fresh(OWID_FEED))) {
    try {
      const oil = await fetchOwidWorld("oil", f);
      const gas = await fetchOwidWorld("gas", f);
      if (oil || gas) {
        await kvSet(sql, OWID_FEED, { at: new Date(now).toISOString(), oil, gas } satisfies OwidFeed);
        notes.push("Our World in Data read");
      } else notes.push("Our World in Data did not answer");
    } catch (e) {
      if (e instanceof OwidRefused) {
        refusals["ourworldindata.org"] = { at: new Date(now).toISOString(), status: e.status };
        await kvSet(sql, SOURCES_REFUSALS_KEY, refusals).catch(() => undefined);
        notes.push(`Our World in Data refused (${e.status}); stopped`);
      }
    }
  }
  return `model sources: ${notes.join("; ") || "all fresh"}`;
}

// ------------------------------------------------------------------ for the page (store only)

export type ModelSourcesStatus = {
  sec: { results: SecHistoryResults | null; covered: number; withFacts: number; universe: number; lastRead: string | null };
  feeds: Record<string, string | null>;
};

export async function readModelSourcesStatus(sql: Sql): Promise<ModelSourcesStatus> {
  const [results, state, uni] = await Promise.all([kvGet<SecHistoryResults>(sql, RESULTS_KEY), kvGet<SecHistoryState>(sql, STATE_KEY), universe()]);
  const st = { ...emptyState(), ...(state ?? {}) };
  const rows = await sql<{ key: string; at: string | null }>`select key, at::text as at from kv where key in (${WB_FEED}, ${OWID_FEED}, ${"feed:sec-history"})`;
  const feeds: Record<string, string | null> = { [WB_FEED]: null, [OWID_FEED]: null, "feed:sec-history": null };
  for (const r of rows) feeds[r.key] = r.at ? new Date(r.at).toISOString() : null;
  return {
    sec: { results: results ?? null, covered: coveredCount(st), withFacts: Object.values(st.facts).filter((x) => x > 0).length, universe: uni.length, lastRead: feeds["feed:sec-history"] },
    feeds,
  };
}

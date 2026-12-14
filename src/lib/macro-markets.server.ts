// Loaders for the Futures and Currencies tabs' 2026-12-07 sections (pure parts: macro-markets.ts). Each source is one
// feed kept in kv (feed-cache.server.ts): a page view or the collector reads the kept copy and asks the host only when
// the copy is older than the feed's refresh time. House rules kept here:
//   - every read has a time budget and a per-request timeout;
//   - a 403, 418, 429 or 451, or a bot-check page in place of data, pauses that feed for a day (kept in kv); the site
//     never retries a refusing host and never switches host or client to get round it;
//   - one reader per host: the Yahoo read here runs after the Commodities tab's Yahoo feeds, never beside them, and is
//     skipped (kept copy only) when one of those was refused this run;
//   - a failed read keeps the last figures and says so.
// Nothing here is a forecast. Every figure is context and is not used in any score.
import { FeedRefused, loadFeed, safeFeed, type FeedDeps, type FeedView, type Getter } from "./feed-cache.server.ts";
import { chunks, parseSpark, sparkUrl } from "./outside/commodities.ts";
import { looksLikeChallenge } from "./outside/commodity-supply.ts";
import type { CommoditiesView } from "./commodities.server.ts";
import { sharedAnswer } from "./shared-answer.ts";
import {
  FIN_FUTURES,
  finCurveSymbols,
  frontNext,
  parseCurveCsv,
  curveSpreads,
  parseNorges,
  parseNyFed,
  parseRba,
  parseRiksbank,
  parseSnb,
  parseTff,
  tffUrl,
  type CurveSpreads,
  type FrontNext,
  type RateRead,
  type TffRead,
} from "./macro-markets.ts";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const YAHOO_UA = "Mozilla/5.0 (compatible; PulseDesk/1.0)";
const TREASURY = "https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rate-archives/par-yield-curve-rates-";

const nowOf = (deps: FeedDeps) => deps.now ?? Date.now();
const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
};

/** Text from a host; a bot-check page in place of data counts as a refusal (the feed pauses for a day). */
async function getText(get: Getter, url: string, headers?: Record<string, string>): Promise<string | null> {
  const t = await get(url, { as: "text", headers });
  if (typeof t !== "string") return null;
  if (looksLikeChallenge(t)) throw new FeedRefused(403, hostOf(url));
  return t;
}
async function getJson(get: Getter, url: string, headers?: Record<string, string>): Promise<unknown | null> {
  const t = await getText(get, url, { Accept: "application/json", ...(headers ?? {}) });
  if (t == null) return null;
  try {
    return JSON.parse(t.replace(/^\uFEFF/, "")) as unknown;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ the feeds

export const TFF_SOURCE = "CFTC Traders in Financial Futures (futures only)";
export function loadTff(deps: FeedDeps = {}): Promise<FeedView<TffRead[]>> {
  const from = new Date(nowOf(deps) - 3 * 365 * DAY - 7 * DAY).toISOString().slice(0, 10);
  return loadFeed<TffRead[]>({
    key: "feed:macro-cftc-tff", source: TFF_SOURCE, refreshMs: 12 * HOUR, budgetMs: 15000, timeoutMs: 14000,
    read: async (get) => parseTff(await getJson(get, tffUrl(from))),
  }, deps);
}

export const FIN_CURVE_SOURCE = "Yahoo Finance (listed contract months)";
export function loadFinCurves(deps: FeedDeps = {}): Promise<FeedView<Record<string, FrontNext>>> {
  const now = nowOf(deps);
  return loadFeed<Record<string, FrontNext>>({
    key: "feed:macro-fin-curve", source: FIN_CURVE_SOURCE, refreshMs: 2 * HOUR, budgetMs: 12000,
    read: async (get) => {
      const symbols = FIN_FUTURES.flatMap((f) => finCurveSymbols(f, now).map((s) => s.symbol));
      const closes = new Map<string, import("./tab-extras.ts").Close[]>();
      // One request at a time (three of twenty symbols each).
      for (const part of chunks(symbols)) for (const [k, v] of parseSpark(await getJson(get, sparkUrl(part, "5d", "1d"), { "User-Agent": YAHOO_UA }))) closes.set(k, v);
      const out: Record<string, FrontNext> = {};
      for (const f of FIN_FUTURES) {
        const fn = frontNext(f, closes, now);
        if (fn) out[f.root] = fn;
      }
      return Object.keys(out).length ? out : null;
    },
  }, deps);
}

export const TSY_SOURCE = "US Treasury (daily par yield curve)";
export function loadTreasuryCurve(deps: FeedDeps = {}): Promise<FeedView<CurveSpreads>> {
  const year = new Date(nowOf(deps)).getUTCFullYear();
  return loadFeed<CurveSpreads>({
    key: "feed:macro-tsy-curve", source: TSY_SOURCE, refreshMs: 6 * HOUR, budgetMs: 15000,
    read: async (get) => {
      const cur = parseCurveCsv(await getText(get, `${TREASURY}${year}.csv`));
      const prev = parseCurveCsv(await getText(get, `${TREASURY}${year - 1}.csv`));
      return curveSpreads([...(prev ?? []), ...(cur ?? [])]);
    },
  }, deps);
}

export type RateCcyExtra = "USD" | "CHF" | "NOK" | "SEK" | "AUD";
type RateSpec = { ccy: RateCcyExtra; key: string; bank: string; label: string; url: string; page: string; as: "json" | "text"; parse: (x: unknown) => RateRead | null };

/** The policy rates read here (the Currencies tab already reads the ECB, the Bank of England and the Bank of Canada). */
export const RATE_SPECS: RateSpec[] = [
  { ccy: "USD", key: "feed:macro-rate-usd", bank: "Federal Reserve", label: "fed funds target range (middle used)", url: "https://markets.newyorkfed.org/api/rates/unsecured/effr/last/1.json", page: "https://www.newyorkfed.org/markets/reference-rates/effr", as: "json", parse: parseNyFed },
  { ccy: "CHF", key: "feed:macro-rate-chf", bank: "Swiss National Bank", label: "SNB policy rate", url: "https://data.snb.ch/api/cube/snbgwdzid/data/csv/en?fromDate={from}", page: "https://data.snb.ch/en/topics/ziredev/cube/snbgwdzid", as: "text", parse: parseSnb },
  { ccy: "NOK", key: "feed:macro-rate-nok", bank: "Norges Bank", label: "key policy rate", url: "https://data.norges-bank.no/api/data/IR/B.KPRA.SD.R?format=csv&startPeriod={from}&locale=en", page: "https://www.norges-bank.no/en/topics/Monetary-policy/Policy-rate/", as: "text", parse: parseNorges },
  { ccy: "SEK", key: "feed:macro-rate-sek", bank: "Sveriges Riksbank", label: "policy rate", url: "https://api.riksbank.se/swea/v1/Observations/Latest/SECBREPOEFF", page: "https://www.riksbank.se/en-gb/statistics/interest-rates-and-exchange-rates/", as: "json", parse: parseRiksbank },
  { ccy: "AUD", key: "feed:macro-rate-aud", bank: "Reserve Bank of Australia", label: "cash rate target", url: "https://www.rba.gov.au/statistics/tables/csv/f1-data.csv", page: "https://www.rba.gov.au/statistics/cash-rate/", as: "text", parse: parseRba },
];

export type PolicyRateView = RateRead & { ccy: RateCcyExtra; bank: string; label: string; page: string };

export function loadPolicyRate(spec: RateSpec, deps: FeedDeps = {}): Promise<FeedView<PolicyRateView>> {
  const from = new Date(nowOf(deps) - 120 * DAY).toISOString().slice(0, 10);
  return loadFeed<PolicyRateView>({
    key: spec.key, source: spec.bank, refreshMs: 12 * HOUR, budgetMs: 10000,
    read: async (get) => {
      const url = spec.url.replace("{from}", from);
      const raw = spec.as === "json" ? await getJson(get, url) : await getText(get, url);
      const r = spec.parse(raw);
      return r ? { ...r, ccy: spec.ccy, bank: spec.bank, label: spec.label, page: spec.page } : null;
    },
  }, deps);
}

/** Every policy rate read here, one bank after another (each its own host). */
export async function loadPolicyRates(deps: FeedDeps = {}): Promise<Array<FeedView<PolicyRateView>>> {
  const out: Array<FeedView<PolicyRateView>> = [];
  for (const s of RATE_SPECS) out.push(await safeFeed(loadPolicyRate(s, deps), s.bank));
  return out;
}

// ------------------------------------------------------------------ the combined view

export type MacroView = {
  at: string;
  tff: FeedView<TffRead[]>;
  finCurves: FeedView<Record<string, FrontNext>>;
  treasury: FeedView<CurveSpreads>;
  rates: Array<FeedView<PolicyRateView>>;
  /** The Commodities tab's own feeds (same kv keys): curves and the disaggregated positioning. */
  commodities: Pick<CommoditiesView, "curves" | "cot" | "prices" | "seasons"> | null;
};

export type MacroDeps = FeedDeps & { commodities?: () => Promise<CommoditiesView | null> };

const refusedNote = (v: FeedView<unknown>) => typeof v.note === "string" && /turned a request down/.test(v.note);

export async function loadMacro(deps: MacroDeps = {}): Promise<MacroView> {
  const commodities = deps.commodities ?? (async () => (await import("./commodities.server.ts")).loadCommoditiesShared());
  // The Commodities tab's Yahoo feeds first; this tab's Yahoo read follows, and only if none of those was refused.
  const [c, tff, treasury, rates] = await Promise.all([
    commodities().catch(() => null),
    safeFeed(loadTff(deps), TFF_SOURCE),
    safeFeed(loadTreasuryCurve(deps), TSY_SOURCE),
    loadPolicyRates(deps),
  ]);
  const yahooRefused = c != null && [c.prices, c.curves, c.seasons].some(refusedNote);
  const finCurves = yahooRefused
    ? await safeFeed(loadFinCurves({ ...deps, fetch: (async () => new Response("", { status: 503 })) as unknown as typeof fetch }), FIN_CURVE_SOURCE)
    : await safeFeed(loadFinCurves(deps), FIN_CURVE_SOURCE);
  return {
    at: new Date(nowOf(deps)).toISOString(),
    tff,
    finCurves,
    treasury,
    rates,
    commodities: c ? { curves: c.curves, cot: c.cot, prices: c.prices, seasons: c.seasons } : null,
  };
}

// One combined answer per server, fresh for two minutes; after that a page gets the kept answer at once while a new
// read runs behind it (shared-answer.ts; live check 49279023696 waited 15 s on a full re-read).
//
// Cold start (commodities3): a new server process answers from the stored copies (storeOnly, the Commodities seed
// inside it) while the full read runs behind it.
export async function macroSeed(load: (deps: MacroDeps) => Promise<MacroView> = loadMacro): Promise<MacroView | null> {
  try {
    const v = await load({ storeOnly: true, commodities: async () => (await import("./commodities.server.ts")).commoditiesSeed() });
    const any = v.tff?.data != null || v.finCurves?.data != null || v.treasury?.data != null || v.commodities?.prices?.data != null;
    return any ? v : null;
  } catch {
    return null;
  }
}
const shared = sharedAnswer(() => loadMacro(), 2 * MIN, Date.now, { seed: () => macroSeed() });
export function loadMacroShared(): Promise<MacroView> {
  return shared();
}

/** Collector step: brings these feeds up to date (each asks its host only when its copy is stale). */
export async function collectMacroMarkets(sql: NonNullable<FeedDeps["sql"]>, opts: { budgetMs?: number; fetch?: typeof fetch; now?: number } = {}): Promise<string> {
  const budget = Math.max(0, opts.budgetMs ?? 30_000);
  if (budget < 5_000) return "macro markets skipped: out of time";
  let timer: ReturnType<typeof setTimeout> | undefined;
  const over = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), budget);
  });
  try {
    // The Commodities step reads its own feeds; this step reads only its kept copies of them (no second Yahoo pass).
    const v = await Promise.race([loadMacro({ sql, fetch: opts.fetch, now: opts.now, commodities: async () => null }), over]);
    if (!v) return "macro markets partial: out of time";
    const feeds = [v.tff, v.finCurves, v.treasury, ...v.rates];
    const withData = feeds.filter((f) => f.data != null).length;
    const paused = feeds.filter(refusedNote).map((f) => f.source);
    return `macro markets ${withData} of ${feeds.length} feeds hold figures${paused.length ? `; paused: ${paused.join(", ")}` : ""}`;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

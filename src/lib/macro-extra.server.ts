// Outside figures the site already reads for its prediction-market cards, gathered once for the Macro and Crypto
// tabs so a person can see them without opening a card. Every figure here is a published fact or another market's
// price, named with its source. None is this site's forecast and none has been tested here as a signal.
//
// Nothing new is fetched: each section calls a reader that already exists in ./outside and already talks to its own
// host. Each call is fenced: a failure or a slow answer leaves that one section null and never throws.

import { fetchNowcastSummary, type Measure, type NowcastSummary, type SeriesKey } from "./outside/cleveland-nowcast.ts";
import { fetchBlsSeries, SERIES_IDS, summarise, type BlsMatch, type BlsPoint, type BlsSummary } from "./outside/bls.ts";
import { loadClaims, PAGE_URL as CLAIMS_PAGE, type ClaimsWeek } from "./outside/jobless-claims.ts";
import { fetchYieldYear, type Tenor, type YieldRow } from "./outside/treasury-yields.ts";
import { BANK_NAME, fetchBank, lastChange, type Bank, type BankData, type BankMatch } from "./outside/central-banks.ts";
import { boeCurve, mpcAfter, pricedAfter, type Curve } from "./outside/ois-curves.ts";
import { fetchPmms, type PmmsRow } from "./outside/mortgage-rates.ts";
import { loadAaa, PAGE_URL as GAS_PAGE, type AaaNational } from "./outside/gas-prices.ts";
import { fetchTsa, type Day } from "./outside/tsa.ts";
import { nextFomcDecision, type FomcDecision } from "./outside/release-calendar.ts";
import { loadEiaSeries, SERIES as EIA_SERIES, type EiaPoint, type EiaSeriesId } from "./outside/eia-energy.ts";
import { fetchFng, FNG_PAGE, type FngDay } from "./outside/crypto-sentiment.ts";
import { fetchFlows, FLOWS_URL, type FlowDay } from "./outside/etf-flows.ts";

/** How long one reader may take before its section is left empty. */
export const SECTION_TIMEOUT_MS = 9000;
/** How long a gathered result is served from memory. */
export const KEEP_MS = 30 * 60 * 1000;

/** The readers, so a test can swap in fakes. Each is an existing function from ./outside. */
export type MacroExtraDeps = {
  nowcast: (measure: Measure, now: number) => Promise<NowcastSummary | null>;
  bls: (seriesId: string, now: number) => Promise<BlsPoint[] | null>;
  claims: (now: number) => Promise<ClaimsWeek[]>;
  yields: (year: number) => Promise<YieldRow[] | null>;
  bank: (match: BankMatch, now: number) => Promise<BankData | null>;
  curve: (now: number) => Promise<Curve | null>;
  pmms: () => Promise<PmmsRow[] | null>;
  aaa: (now: number) => Promise<AaaNational | null>;
  tsa: (now: number) => Promise<Day[]>;
  fomc: (now: number) => FomcDecision | null;
  eia: (id: EiaSeriesId, now: number) => Promise<EiaPoint[] | null>;
  /** Per-reader time limit; the default is nine seconds. */
  timeoutMs?: number;
};

const REAL: MacroExtraDeps = {
  nowcast: fetchNowcastSummary,
  bls: fetchBlsSeries,
  claims: loadClaims,
  yields: fetchYieldYear,
  bank: fetchBank,
  curve: boeCurve,
  pmms: fetchPmms,
  aaa: loadAaa,
  tsa: fetchTsa,
  fomc: nextFomcDecision,
  eia: (id, now) => loadEiaSeries(id, now),
};

export type NowcastRow = { measure: Measure; year: number; /** 0 for January. */ month: number; values: Partial<Record<SeriesKey, number>> };
export type BlsLine = { topic: BlsMatch["topic"]; summary: BlsSummary | null };
export type YieldLine = { tenor: Tenor; now: number | null; weekAgo: number | null };
export type BankLine = { bank: Bank; name: string; rate: number | null; asOf: string | null; changed: { date: string; from: number; to: number } | null; overnight: { date: string; value: number } | null };
export type EiaLine = { id: EiaSeriesId; name: string; unit: string; page: string; latest: EiaPoint | null; prior: EiaPoint | null };

export type MacroExtra = {
  /** When these were gathered (ISO). */
  at: string;
  /** Cleveland Fed inflation nowcast: its running estimate of months not yet published. */
  nowcast: { asOf: string; rows: NowcastRow[] } | null;
  /** Bureau of Labor Statistics: the last published CPI, core CPI, unemployment rate and payrolls. */
  bls: BlsLine[] | null;
  /** Department of Labor: new weekly claims for unemployment pay, newest first. */
  claims: { page: string; weeks: Array<{ weekEnded: string; sa: number; sa4: number | null }> } | null;
  /** US Treasury: its published yields, and the same a week earlier. */
  yields: { date: string; weekAgoDate: string | null; rows: YieldLine[] } | null;
  /** Three central banks' own policy rates. */
  banks: BankLine[] | null;
  /** What the Bank of England's own swap curve prices for the period after its next decision. */
  boe: { curveDate: string; decision: string; until: string; rate: number } | null;
  /** Freddie Mac: the average 30-year mortgage rate, newest first. */
  mortgage: PmmsRow[] | null;
  /** AAA: the national average price of regular gasoline. */
  gas: (AaaNational & { page: string }) | null;
  /** TSA: people screened at US airport checkpoints, newest first, with the same weekday a year earlier. */
  tsa: Array<{ date: string; count: number; yearAgo: number | null }> | null;
  /** The next scheduled Federal Reserve decision. */
  fomc: FomcDecision | null;
  /** Energy Information Administration prices. Needs a key on the host; a line with no latest figure was not read. */
  eia: EiaLine[] | null;
};

/** Runs one reader with a time limit. A throw, a rejection or a slow answer all give null. */
export async function fenced<T>(run: () => Promise<T> | T, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve().then(run),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), ms);
      }),
    ]);
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

const BLS_LINES: BlsMatch[] = [
  { topic: "cpi", measure: "yoy", seriesId: SERIES_IDS.cpiNsa },
  { topic: "coreCpi", measure: "yoy", seriesId: SERIES_IDS.coreNsa },
  { topic: "unemployment", measure: null, seriesId: SERIES_IDS.unemployment },
  { topic: "payrolls", measure: null, seriesId: SERIES_IDS.payrolls },
];
const BANKS: BankMatch[] = [
  { bank: "boc", ecbRate: "dfr" },
  { bank: "ecb", ecbRate: "dfr" },
  { bank: "boe", ecbRate: "dfr" },
];
const TENORS: Tenor[] = ["2", "5", "10", "30"];
const EIA_IDS: EiaSeriesId[] = ["gas", "diesel", "wti", "brent", "henryhub"];

async function gather(now: number, deps: MacroExtraDeps): Promise<MacroExtra> {
  const ms = deps.timeoutMs ?? SECTION_TIMEOUT_MS;
  const today = utcDay(now);
  const year = Number(today.slice(0, 4));

  const nowcast = async (): Promise<MacroExtra["nowcast"]> => {
    const both = await Promise.all((["mom", "yoy"] as Measure[]).map((measure) => fenced(() => deps.nowcast(measure, now), ms)));
    const rows: NowcastRow[] = [];
    let asOf = "";
    for (const summary of both) {
      if (!summary) continue;
      if (summary.asOf > asOf) asOf = summary.asOf;
      for (const t of summary.targets) {
        const values: Partial<Record<SeriesKey, number>> = {};
        for (const key of ["cpi", "coreCpi", "pce", "corePce"] as SeriesKey[]) if (finite(t.latest[key])) values[key] = t.latest[key];
        if (Object.keys(values).length) rows.push({ measure: summary.measure, year: t.year, month: t.month, values });
      }
    }
    return rows.length ? { asOf, rows } : null;
  };

  const bls = async (): Promise<MacroExtra["bls"]> => {
    const lines = await Promise.all(
      BLS_LINES.map(async (match): Promise<BlsLine> => {
        const points = await fenced(() => deps.bls(match.seriesId, now), ms);
        let summary: BlsSummary | null = null;
        try {
          summary = points ? summarise(match, points) : null;
        } catch {
          summary = null;
        }
        return { topic: match.topic, summary };
      }),
    );
    return lines.some((line) => line.summary) ? lines : null;
  };

  const claims = async (): Promise<MacroExtra["claims"]> => {
    const weeks = await fenced(() => deps.claims(now), ms);
    const out = (weeks ?? []).filter((w): w is ClaimsWeek & { sa: number } => finite(w.sa)).slice(-8).reverse().map((w) => ({ weekEnded: w.weekEnded, sa: w.sa, sa4: finite(w.sa4) ? w.sa4 : null }));
    return out.length ? { page: CLAIMS_PAGE, weeks: out } : null;
  };

  const yields = async (): Promise<MacroExtra["yields"]> => {
    let rows = (await fenced(() => deps.yields(year), ms)) ?? [];
    // In the first days of January this year's table is too short to look a week back.
    if (rows.length < 8) rows = [...((await fenced(() => deps.yields(year - 1), ms)) ?? []), ...rows];
    rows = [...rows].sort((a, b) => a.date.localeCompare(b.date));
    const latest = rows.at(-1);
    if (!latest) return null;
    const cut = addDays(latest.date, -7);
    const before = rows.filter((r) => r.date <= cut).at(-1) ?? null;
    const lines = TENORS.map((tenor): YieldLine => ({ tenor, now: finite(latest.values[tenor]) ? latest.values[tenor]! : null, weekAgo: before && finite(before.values[tenor]) ? before.values[tenor]! : null }));
    return lines.some((line) => line.now != null) ? { date: latest.date, weekAgoDate: before?.date ?? null, rows: lines } : null;
  };

  const banks = async (): Promise<MacroExtra["banks"]> => {
    const lines = await Promise.all(
      BANKS.map(async (match): Promise<BankLine> => {
        const data = await fenced(() => deps.bank(match, now), ms);
        const last = data?.policy.at(-1);
        const overnight = data?.overnight.at(-1);
        let changed: BankLine["changed"] = null;
        try {
          changed = data ? lastChange(data.policy) : null;
        } catch {
          changed = null;
        }
        return { bank: match.bank, name: BANK_NAME[match.bank], rate: last && finite(last.value) ? last.value : null, asOf: last?.date ?? null, changed, overnight: overnight && finite(overnight.value) ? { date: overnight.date, value: overnight.value } : null };
      }),
    );
    return lines.some((line) => line.rate != null) ? lines : null;
  };

  const boe = async (): Promise<MacroExtra["boe"]> => {
    const curve = await fenced(() => deps.curve(now), ms);
    if (!curve || !curve.points?.length) return null;
    // The first decision after both today and the curve's own date: the one the curve can still speak about.
    const decision = mpcAfter(today > curve.date ? today : curve.date);
    const priced = decision ? pricedAfter(curve, decision) : null;
    return decision && priced && finite(priced.rate) ? { curveDate: curve.date, decision, until: priced.until, rate: priced.rate } : null;
  };

  const mortgage = async (): Promise<MacroExtra["mortgage"]> => {
    const rows = await fenced(() => deps.pmms(), ms);
    const out = (rows ?? []).filter((r) => finite(r.rate30)).slice(-8).reverse();
    return out.length ? out : null;
  };

  const gas = async (): Promise<MacroExtra["gas"]> => {
    const read = await fenced(() => deps.aaa(now), ms);
    return read && finite(read.current) ? { ...read, page: GAS_PAGE } : null;
  };

  const tsa = async (): Promise<MacroExtra["tsa"]> => {
    const days = (await fenced(() => deps.tsa(now), ms)) ?? [];
    const by = new Map(days.map((d) => [d.date, d.count]));
    // 364 days back is the same weekday a year earlier, which is how travel counts are usually compared.
    const out = [...days].sort((a, b) => a.date.localeCompare(b.date)).slice(-7).reverse().map((d) => ({ date: d.date, count: d.count, yearAgo: by.get(addDays(d.date, -364)) ?? null }));
    return out.length ? out : null;
  };

  const eia = async (): Promise<MacroExtra["eia"]> => {
    const lines = await Promise.all(
      EIA_IDS.map(async (id): Promise<EiaLine> => {
        const points = await fenced(() => deps.eia(id, now), ms);
        const def = EIA_SERIES[id];
        return { id, name: def.name, unit: def.unit, page: def.page, latest: points?.[0] ?? null, prior: points?.[1] ?? null };
      }),
    );
    return lines.some((line) => line.latest) ? lines : null;
  };

  // Each section is fenced a second time as a whole, so a mistake in the shaping above cannot take the others down.
  const whole = <T,>(run: () => Promise<T | null>) => fenced(run, ms * 2 + 1000);
  const [n, b, c, y, k, o, m, g, t, f, e] = await Promise.all([whole(nowcast), whole(bls), whole(claims), whole(yields), whole(banks), whole(boe), whole(mortgage), whole(gas), whole(tsa), fenced(() => deps.fomc(now), ms), whole(eia)]);
  return { at: new Date(now).toISOString(), nowcast: n, bls: b, claims: c, yields: y, banks: k, boe: o, mortgage: m, gas: g, tsa: t, fomc: f, eia: e };
}

let kept: { at: number; data: MacroExtra } | null = null;
let inFlight: Promise<MacroExtra> | null = null;

/** Test hook: forget what is kept. */
export function resetMacroExtraForTests(): void {
  kept = null;
  inFlight = null;
  keptMood = null;
}

/**
 * Every outside figure for the Macro tab, read side by side. Never throws: a reader that fails or takes over nine
 * seconds leaves its own section null. Served from memory for thirty minutes once any reader has answered.
 */
export async function loadMacroExtra(now: number = Date.now(), deps: MacroExtraDeps = REAL): Promise<MacroExtra> {
  if (kept && Math.abs(now - kept.at) < KEEP_MS) return kept.data;
  if (inFlight) return inFlight;
  const run = (async () => {
    const data = await gather(now, deps);
    // The Fed's date comes from a table in the code, so it does not count as a reader having answered.
    const answered = [data.nowcast, data.bls, data.claims, data.yields, data.banks, data.boe, data.mortgage, data.gas, data.tsa, data.eia].some((x) => x != null);
    if (answered) kept = { at: now, data };
    return data;
  })();
  inFlight = run;
  try {
    return await run;
  } finally {
    if (inFlight === run) inFlight = null;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Crypto tab: the mood index and the money going in and out of the US bitcoin funds.
// ---------------------------------------------------------------------------------------------------------------

export type CryptoMoodDeps = { fng: (now: number) => Promise<FngDay[]>; flows: (now: number) => Promise<FlowDay[]>; timeoutMs?: number };
export type CryptoMood = {
  at: string;
  /** alternative.me's Crypto Fear & Greed Index, newest first, up to 31 days. 0 is extreme fear, 100 extreme greed. */
  fng: { page: string; days: FngDay[] } | null;
  /** Net money into (+) or out of (−) each US spot bitcoin fund, in millions of dollars, newest first, up to 10 days. */
  flows: { page: string; funds: string[]; days: FlowDay[] } | null;
};

const REAL_MOOD: CryptoMoodDeps = { fng: fetchFng, flows: fetchFlows };
let keptMood: { at: number; data: CryptoMood } | null = null;

/** The two outside crypto readings. Never throws; a failed or slow reader leaves its section null. Kept thirty minutes. */
export async function loadCryptoMood(now: number = Date.now(), deps: CryptoMoodDeps = REAL_MOOD): Promise<CryptoMood> {
  if (keptMood && Math.abs(now - keptMood.at) < KEEP_MS) return keptMood.data;
  const ms = deps.timeoutMs ?? SECTION_TIMEOUT_MS;
  const [fng, flows] = await Promise.all([fenced(() => deps.fng(now), ms), fenced(() => deps.flows(now), ms)]);
  const days = (fng ?? []).filter((d) => finite(d.value) && finite(d.time)).slice(0, 31);
  const flowDays = (flows ?? []).filter((d) => finite(d.total)).slice(0, 10);
  const funds = [...new Set(flowDays.flatMap((d) => Object.keys(d.byFund)))];
  const data: CryptoMood = {
    at: new Date(now).toISOString(),
    fng: days.length ? { page: FNG_PAGE, days } : null,
    flows: flowDays.length ? { page: FLOWS_URL, funds, days: flowDays } : null,
  };
  if (data.fng || data.flows) keptMood = { at: now, data };
  return data;
}

// Server side of the backdrop (owner 2026-12-07): reads the kept outside feeds for the asset panel's "Backdrop"
// section and the "Backdrop today" strip on the picker pages, and keeps the stocks' factor tilts for the row chips.
//
// Page reads ask no outside host: they read kv copies the collector keeps (feed:fed-nyfed-money, feed:fed-board-h41-h8,
// feed:french-factors, feed:oecd-macro, feed:jodi-oil, feed:imf-portwatch, feed:macro-tsy-curve,
// feed:commod-real-yields, feed:macro-rate-*), and the tilts in feed:factor-tilts.
//
// The tilts (collector step "factor tilts", at most one cycle a day): each stock's last two years of daily closes from
// Yahoo's spark feed (query1.finance.yahoo.com, the host and endpoint the site's scans already read, through the
// Under $10 writer's own reader, 20 symbols a request, one request at a time with a pause), regressed on the kept
// Fama-French daily factors (factor-tilt.ts). The list is every stock on the $1B+ universe, every Under $10 group
// member of the newest session, and any stock a picker row asked about that the store did not have. A cycle is
// spread over as many collector runs as its time budget needs; a run never starts a request it has no time for.
// A 403, 429 or web page from Yahoo pauses the step for a day (kv "factor-tilt-refusal"), and a refusal any other
// Yahoo reader of the site has on record within the day pauses it too; no other host or client is tried.
// A stock whose read fails keeps its last tilt; a stock whose closes do not give 120 matched days has none (its row
// on every picker stays as it is, with no chip). CONTEXT ONLY: nothing here feeds a pick, rank, score, flag or size.
import type { FeedView } from "./feed-cache.server.ts";
import { FRB_KEY, FRENCH_KEY, NYFED_KEY, readKept, type FedBoard, type NyfedMoney } from "./fed-money.server.ts";
import type { FrenchStore } from "./outside/french-factors.ts";
import type { OecdMacro } from "./outside/oecd.ts";
import type { JodiOil } from "./outside/jodi.ts";
import type { PortWatchView } from "./outside/portwatch.ts";
import type { CurveSpreads } from "./macro-markets.ts";
import type { PolicyRateView } from "./macro-markets.server.ts";
import type { RealYields } from "./outside/commodity-supply.ts";
import { FRENCH_SOURCE, JODI_SOURCE, NYFED_SOURCE, FRB_SOURCE, OECD_SOURCE, PORTWATCH_SOURCE, REAL_SOURCE, TSY_SOURCE, assetBackdrop, stripBackdrop, type BackdropItem, type BackdropStores } from "./backdrop.ts";
import { TILT_MIN_DAYS, factorTilt, tiltRow, type TiltRow } from "./factor-tilt.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
const DAY = 86400_000;

export const OECD_KEY = "feed:oecd-macro";
export const JODI_KEY = "feed:jodi-oil";
export const PORTWATCH_KEY = "feed:imf-portwatch";
export const CURVE_KEY = "feed:macro-tsy-curve";
export const REAL_KEY = "feed:commod-real-yields";
export const RATE_KEYS: Record<string, string> = { USD: "feed:macro-rate-usd", CHF: "feed:macro-rate-chf", NOK: "feed:macro-rate-nok", SEK: "feed:macro-rate-sek", AUD: "feed:macro-rate-aud" };

export const TILT_KEY = "feed:factor-tilts";
export const TILT_REFUSAL_KEY = "factor-tilt-refusal";
export const TILT_WANTED_KEY = "factor-tilt-wanted";
export const TILT_HOST = "query1.finance.yahoo.com";
/** Every Yahoo reader's refusal record; one within the day pauses the tilts too. */
export const YAHOO_REFUSAL_KEYS = [TILT_REFUSAL_KEY, "cheap-refusal", "explosive-board-yahoo-refusal", "explosive-forward-refusal", "breakout-forward-refusal", "exploder-forward-refusal", "picks-refusal", "model-portfolio-refusal", "price-target-refusal", "buying-windows-refusal"];
const WANTED_CAP = 1500;
const CHUNK = 20;

const asJson = <T,>(v: unknown): T | null => {
  if (typeof v !== "string") return (v as T) ?? null;
  try {
    return JSON.parse(v) as T;
  } catch {
    return null;
  }
};

async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`.catch(() => [] as Array<{ value: unknown }>);
  return row ? asJson<T>(row.value) : null;
}

async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

// ---------------------------------------------------------------- the kept copies

/** Every kept copy the backdrop lines use, no outside request. A copy that cannot be read is null (its lines say "–"). */
export async function readBackdropStores(sql: Sql, now: number = Date.now()): Promise<BackdropStores> {
  const safe = <T,>(p: Promise<FeedView<T>>): Promise<FeedView<T> | null> => p.catch(() => null);
  const [nyfed, board, french, oecd, jodiStore, portwatch, curve, realYields, ...rates] = await Promise.all([
    safe(readKept<NyfedMoney>(sql, NYFED_KEY, NYFED_SOURCE, now)),
    safe(readKept<FedBoard>(sql, FRB_KEY, FRB_SOURCE, now)),
    safe(readKept<FrenchStore>(sql, FRENCH_KEY, FRENCH_SOURCE, now)),
    safe(readKept<OecdMacro>(sql, OECD_KEY, OECD_SOURCE, now)),
    safe(readKept<{ view?: JodiOil }>(sql, JODI_KEY, JODI_SOURCE, now)),
    safe(readKept<PortWatchView>(sql, PORTWATCH_KEY, PORTWATCH_SOURCE, now)),
    safe(readKept<CurveSpreads>(sql, CURVE_KEY, TSY_SOURCE, now)),
    safe(readKept<RealYields>(sql, REAL_KEY, REAL_SOURCE, now)),
    ...Object.entries(RATE_KEYS).map(([ccy, key]) => safe(readKept<PolicyRateView>(sql, key, `The ${ccy} rate reader`, now))),
  ]);
  const jodi: FeedView<JodiOil> | null = jodiStore ? { ...jodiStore, data: jodiStore.data?.view ?? null } : null;
  return {
    nyfed: nyfed as FeedView<NyfedMoney> | null,
    board: board as FeedView<FedBoard> | null,
    french: french as FeedView<FrenchStore> | null,
    oecd: oecd as FeedView<OecdMacro> | null,
    jodi,
    portwatch: portwatch as FeedView<PortWatchView> | null,
    curve: curve as FeedView<CurveSpreads> | null,
    realYields: realYields as FeedView<RealYields> | null,
    rates: Object.fromEntries(Object.keys(RATE_KEYS).map((ccy, i) => [ccy, (rates[i] as FeedView<PolicyRateView> | null) ?? null])),
  };
}

export type StripView = { items: BackdropItem[]; at: string };

/** The "Backdrop today" strip, from the kept copies. */
export async function loadBackdropStrip(deps: { sql?: Sql; now?: number } = {}): Promise<StripView> {
  const now = deps.now ?? Date.now();
  const sql = deps.sql ?? (await (await import("@/lib/db")).getSql());
  return { items: stripBackdrop(await readBackdropStores(sql, now)), at: new Date(now).toISOString() };
}

const SYMBOL_RE = /^[A-Z][A-Z0-9.-]{0,9}$/;

/**
 * The backdrop lines for one asset. Stocks and funds: their tilt from the daily closes the page already holds (the
 * open chart's), else the stored tilt from the nightly batch.
 */
export async function loadAssetBackdrop(input: { kind: string; symbol: string; id: string; closes?: Array<[string, number]> | null }, deps: { sql?: Sql; now?: number } = {}): Promise<BackdropItem[]> {
  const now = deps.now ?? Date.now();
  const sql = deps.sql ?? (await (await import("@/lib/db")).getSql());
  const stores = await readBackdropStores(sql, now);
  let tilt: TiltRow | null = null;
  let why: string | null = null;
  if (input.kind === "equity" || input.kind === "fund") {
    const daily = stores.french?.data?.daily ?? null;
    if (!daily?.length) why = "The Fama-French factor files have not been read yet, so no tilt is worked out.";
    else if (input.closes?.length) {
      const t = factorTilt(input.closes, daily);
      if (t) tilt = tiltRow(t);
      else why = `Fewer than ${TILT_MIN_DAYS} of its daily returns on the chart line up with the factor files (which end ${daily[daily.length - 1].d}), so no tilt is worked out.`;
    }
    if (!tilt && !input.closes?.length) {
      const sym = input.symbol.toUpperCase();
      const kept = SYMBOL_RE.test(sym) ? await kvGet<{ data?: TiltStore }>(sql, TILT_KEY) : null;
      tilt = kept?.data?.rows?.[sym] ?? null;
      if (!tilt && daily?.length) why = "No daily closes for it were at hand, and the nightly tilt batch has none for it.";
    }
  }
  return assetBackdrop(input.kind, input.symbol, input.id, stores, tilt, why);
}

// ---------------------------------------------------------------- the tilts

/** What feed:factor-tilts keeps: the cycle's day, the factor files' last day, the stocks still to read, and the rows. */
export type TiltStore = { cycle: string; factorsTo: string | null; queue: string[]; total: number; rows: Record<string, TiltRow> };
export type SparkSeries = { days: string[]; closes: number[] };
export type TiltDeps = {
  sql: Sql;
  now?: number;
  budgetMs?: number;
  /** Daily closes for up to 20 symbols (the Under $10 writer's spark reader by default). Throws on a refusal (an error with a numeric `status`). */
  spark?: (symbols: string[]) => Promise<Map<string, SparkSeries>>;
  /** The stocks to cover (default: the $1B+ universe, the newest Under $10 group and the stocks rows asked about). */
  symbols?: () => Promise<string[]>;
  pauseMs?: number;
  clock?: () => number;
  sleep?: (ms: number) => Promise<void>;
};

async function defaultSymbols(sql: Sql): Promise<string[]> {
  const out: string[] = [];
  const wanted = await kvGet<{ symbols?: string[] }>(sql, TILT_WANTED_KEY);
  out.push(...(wanted?.symbols ?? []));
  const [base] = await sql<{ detail: unknown }>`select detail from estimates where kind = 'cheap-base' and subject = 'group' order by slot desc limit 1`.catch(() => [] as Array<{ detail: unknown }>);
  const members = asJson<{ members?: Array<[string, number]> }>(base?.detail)?.members ?? [];
  out.push(...members.map((m) => m?.[0]).filter((s): s is string => typeof s === "string"));
  const { universe } = await import("./universe-data.ts");
  out.push(...universe.markets.map((m) => m.s));
  return out;
}

const yahooRefusal = async (sql: Sql, now: number): Promise<string | null> => {
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${YAHOO_REFUSAL_KEYS}::text[])`.catch(() => [] as Array<{ key: string; value: unknown }>);
  for (const r of rows) {
    const v = asJson<{ at?: unknown; status?: unknown }>(r.value);
    const at = typeof v?.at === "string" ? Date.parse(v.at) : typeof v?.at === "number" ? v.at : NaN;
    if (Number.isFinite(at) && now - at < DAY && now >= at) return r.key;
  }
  return null;
};

/** Collector step "factor tilts": works through today's cycle within the budget. Never throws on a read. */
export async function collectFactorTilts(deps: TiltDeps): Promise<string> {
  const { sql } = deps;
  const clock = deps.clock ?? Date.now;
  const now = deps.now ?? clock();
  const started = clock();
  const budget = Math.max(0, deps.budgetMs ?? 20_000);
  if (budget < 4_000) return "factor tilts skipped: out of time";
  const french = await readKept<FrenchStore>(sql, FRENCH_KEY, FRENCH_SOURCE, now).catch(() => null);
  const daily = french?.data?.daily ?? [];
  if (!daily.length) return "factor tilts wait for the factor files";
  const factorsTo = daily[daily.length - 1].d;
  const today = new Date(now).toISOString().slice(0, 10);
  const kept = (await kvGet<{ at?: number; data?: TiltStore }>(sql, TILT_KEY))?.data ?? null;
  let store: TiltStore = kept && typeof kept === "object" && kept.rows ? kept : { cycle: "", factorsTo: null, queue: [], total: 0, rows: {} };
  if (store.cycle !== today && !store.queue.length) {
    const list = await (deps.symbols ?? (() => defaultSymbols(sql)))().catch(() => [] as string[]);
    const queue = [...new Set(list.map((s) => String(s).toUpperCase()).filter((s) => SYMBOL_RE.test(s)))];
    if (!queue.length) return "factor tilts: no stocks to read";
    store = { ...store, cycle: today, factorsTo, queue, total: queue.length };
  } else if (!store.queue.length) {
    return `factor tilts up to date (${Object.keys(store.rows).length} stocks with a tilt, factors to ${store.factorsTo ?? "–"})`;
  }
  const paused = await yahooRefusal(sql, now);
  if (paused) return `factor tilts paused: a Yahoo refusal is on record within the day (${paused}); ${store.queue.length} stocks wait`;
  const spark = deps.spark ?? (async (symbols: string[]) => (await import("./cheap-forward.server.ts")).sparkSeries(symbols, "2y"));
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const pause = deps.pauseMs ?? 400;
  let read = 0;
  let withTilt = 0;
  let refusedStatus: number | null = null;
  // A request takes a few seconds at most; none starts with less than five seconds of the budget left.
  while (store.queue.length && clock() - started < budget - 5_000) {
    const chunk = store.queue.slice(0, CHUNK);
    let got: Map<string, SparkSeries> | null = null;
    try {
      got = await spark(chunk);
    } catch (e) {
      const status = (e as { status?: unknown })?.status;
      if (typeof status === "number") {
        refusedStatus = status;
        break;
      }
      got = null;
    }
    for (const s of chunk) {
      const series = got?.get(s);
      if (!series) continue; // a failed read keeps the last tilt
      const t = factorTilt(series.days.map((d, i) => [d, series.closes[i]] as [string, number]), daily);
      if (t) {
        store.rows[s] = tiltRow(t);
        withTilt++;
      } else delete store.rows[s];
    }
    read += chunk.length;
    store.queue = store.queue.slice(chunk.length);
    store.factorsTo = factorsTo;
    if (store.queue.length && pause > 0) await sleep(pause);
  }
  await kvSet(sql, TILT_KEY, { at: now, data: store });
  if (refusedStatus != null) {
    await kvSet(sql, TILT_REFUSAL_KEY, { host: TILT_HOST, status: refusedStatus, at: new Date(now).toISOString() }).catch(() => undefined);
    return `factor tilts paused: ${TILT_HOST} turned a request down (${refusedStatus}); not asked again for a day; ${store.queue.length} stocks wait`;
  }
  const done = store.total - store.queue.length;
  return `factor tilts: ${read} read this run (${withTilt} with a tilt), ${done} of ${store.total} this cycle, ${Object.keys(store.rows).length} stocks with a tilt, factors to ${factorsTo}${store.queue.length ? "; the rest waits for the next run" : ""}`;
}

export type TiltsView = { rows: Record<string, TiltRow>; at: string | null; factorsTo: string | null };

/** The kept tilts for these stocks. Stocks the store has never covered are noted for the next cycle (capped list). */
export async function readTilts(symbols: string[], deps: { sql?: Sql } = {}): Promise<TiltsView> {
  const sql = deps.sql ?? (await (await import("@/lib/db")).getSql());
  const want = [...new Set(symbols.map((s) => String(s).toUpperCase()).filter((s) => SYMBOL_RE.test(s)))].slice(0, 400);
  const kept = await kvGet<{ at?: number; data?: TiltStore }>(sql, TILT_KEY);
  const store = kept?.data;
  const rows: Record<string, TiltRow> = {};
  for (const s of want) if (store?.rows?.[s]) rows[s] = store.rows[s];
  const unseen = want.filter((s) => !rows[s] && !store?.queue?.includes(s));
  if (unseen.length) {
    const wanted = (await kvGet<{ symbols?: string[] }>(sql, TILT_WANTED_KEY))?.symbols ?? [];
    const add = unseen.filter((s) => !wanted.includes(s));
    if (add.length) await kvSet(sql, TILT_WANTED_KEY, { symbols: [...add, ...wanted].slice(0, WANTED_CAP) }).catch(() => undefined);
  }
  return { rows, at: typeof kept?.at === "number" ? new Date(kept.at).toISOString() : null, factorsTo: store?.factorsTo ?? null };
}

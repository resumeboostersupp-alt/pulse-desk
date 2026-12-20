// etherscan1 (owner 2026-12-20: "for etherscan - this is for personal use so please add"): the Etherscan reader, built
// the sources round 5 way. Two ReaderSpecs (ingest/reader.ts) run through runReader on ONE host (api.etherscan.io, V2
// API): polite requests, the shared quota taken BEFORE each request (ingest/quota.ts "etherscan"), a day's pause after
// a 403/418/429/451 or a rate-limit answer and no retry, never another host, the last good copy kept on a bad answer.
// Asked only by the collector's warm step (feeds lane, job "etherscan"); page views read the kept copies (storeOnly).
//
// Off, with no request and no database read, until ETHERSCAN_API_KEY is saved; and off whenever the site is marked
// commercial (site-terms.ts SITE_NONCOMMERCIAL=0), because the free plan is "licensed for Personal & Research use
// only". The key is read at request time, travels only in the request address (Etherscan takes it nowhere else), and
// is never logged, stored or returned. Context only: no score, no BUY, no register entry.
//
// Requests a day when on: gas and supply 2 every 30 minutes (96) | stablecoin mints and burns 5 every 3 hours (40):
// 136 of the free plan's 100,000 a day, at most 1 request in flight and 400 ms apart (the plan allows 3 a second).
import { keyOffText, safeFeed, FeedRefused, type FeedDeps, type FeedView } from "./feed-cache.server.ts";
import { runReader, checks, type ReaderOut } from "./ingest/reader.ts";
import { readSecret } from "./outside/keyed-sources.ts";
import { s5ById } from "./sources5/catalog.ts";
import {
  ES_HOST, STABLE_ASKS, LOG_PAGE, blockAtUrl, dayChange, esAnswer, gasUrl, keepSamples, logsUrl, parseGas, parseLogs, parseSupply, stablesDay, supplyUrl,
  type Gas, type StableEvent, type StablesDay, type Supply, type SupplySample,
} from "./etherscan/parse.ts";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const pause = (ms: number) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

export type EsDeps = FeedDeps & {
  env?: Record<string, string | undefined>;
  /** Tests: the pause between requests of one read. */
  gapMs?: number;
  /** Tests only: stands in for site-terms.ts SITE_NONCOMMERCIAL. */
  nonCommercial?: boolean;
};

export const ES_ID = "etherscan";
export const ES_KEYS = { chain: "feed:s5-etherscan-chain", stables: "feed:s5-etherscan-stables" } as const;
export const ES_TERMS_OFF = "Off: Etherscan's free plan is for personal and research use, and the site is marked commercial (SITE_NONCOMMERCIAL=0).";

const keyOf = (deps: EsDeps): string | null => {
  for (const name of s5ById(ES_ID)?.env ?? []) {
    const real = deps.env ? Object.keys(deps.env).find((k) => k.toLowerCase() === name.toLowerCase()) ?? name : name;
    const v = readSecret(real, deps.env);
    if (v) return v;
  }
  return null;
};
const nonCommercial = async (deps: EsDeps): Promise<boolean> => deps.nonCommercial ?? (await import("./site-terms.ts")).SITE_NONCOMMERCIAL;
/** Why the reader is off (no key, or the site marked commercial), or null when it may read. Names only, never a value. */
async function offWhy(deps: EsDeps): Promise<string | null> {
  if (!(await nonCommercial(deps))) return ES_TERMS_OFF;
  if (keyOf(deps)) return null;
  const s = s5ById(ES_ID)!;
  return `No key set: save ${s.env[0]}. ${keyOffText([s.env[0]], s.signup)}`;
}

/** Takes a further request of one read from the quota; false = spent, the read stops (as sources5.server.ts another()). */
async function another(deps: EsDeps, now: number): Promise<boolean> {
  if (deps.fetch || typeof process === "undefined" || !process.env?.DATABASE_URL) return true;
  const [{ getSql }, q] = await Promise.all([import("./db.ts"), import("./ingest/quota.server.ts")]);
  return (await q.takeQuota(deps.sql ?? (await getSql()), "etherscan", now)).ok;
}

/**
 * One Etherscan request: the result on a good answer, [] on "No records found", null on a bad answer. A rate-limit
 * answer throws FeedRefused(429), so the loader pauses the reader for a day exactly as for an HTTP 429.
 */
type Get = (url: string) => Promise<unknown | null>;
async function ask(get: Get, url: string): Promise<unknown | null> {
  const json = await get(url);
  if (json == null) return null;
  const a = esAnswer(json);
  if (a.kind === "limited") throw new FeedRefused(429, ES_HOST);
  if (a.kind === "empty") return [];
  return a.kind === "ok" ? a.result : null;
}

async function kept<T>(key: string, deps: EsDeps): Promise<T | null> {
  if (deps.storeOnly) return null;
  try {
    const sql = deps.sql ?? (await (await import("./db.ts")).getSql());
    const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
    const v = (typeof row?.value === "string" ? JSON.parse(row.value) : row?.value) as { data?: ReaderOut<T> | null } | null;
    return v?.data?.rows?.[0] ?? null;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ gas, supply and the day's burn (every 30 minutes)
export type ChainRow = { gas: Gas | null; supply: Supply | null; day: ReturnType<typeof dayChange>; samples: SupplySample[]; readAt: string };
export async function loadEtherscanChain(deps: EsDeps = {}): Promise<FeedView<ReaderOut<ChainRow>>> {
  const off = await offWhy(deps);
  const key = keyOf(deps);
  const gap = deps.gapMs ?? 400;
  return runReader<ChainRow, ChainRow>({
    id: "etherscan:chain", key: ES_KEYS.chain, source: "Etherscan", host: ES_HOST, lane: "feeds", cadenceMs: 30 * MIN, quota: "etherscan", budgetMs: 9000, timeoutMs: 4000,
    off,
    read: async (get, now) => {
      const old = await kept<ChainRow>(ES_KEYS.chain, deps);
      const gas = parseGas(await ask(get, gasUrl(key as string)));
      let supply: Supply | null = null;
      if (await another(deps, now)) {
        await pause(gap);
        supply = parseSupply(await ask(get, supplyUrl(key as string)));
      }
      if (!gas && !supply) return null;
      const samples = supply ? keepSamples(old?.samples ?? [], { at: now, supplyEth: supply.supplyEth, burntEth: supply.burntEth, stakingEth: supply.stakingEth }) : (old?.samples ?? []);
      return { gas: gas ?? null, supply: supply ?? old?.supply ?? null, day: dayChange(samples), samples, readAt: new Date(now).toISOString() };
    },
    parse: (raw) => [raw],
    checks: [checks.range<ChainRow>((r) => r.gas?.fast ?? null, 0, 10_000, "fast gas price (gwei)")],
  }, deps);
}

// ------------------------------------------------------------------ USDC and USDT mints and burns, the last day (every 3 hours)
export async function loadEtherscanStables(deps: EsDeps = {}): Promise<FeedView<ReaderOut<StablesDay>>> {
  const off = await offWhy(deps);
  const key = keyOf(deps);
  const gap = deps.gapMs ?? 400;
  return runReader<StablesDay, StablesDay>({
    id: "etherscan:stables", key: ES_KEYS.stables, source: "Etherscan", host: ES_HOST, lane: "feeds", cadenceMs: 3 * HOUR, quota: "etherscan", budgetMs: 12_000, timeoutMs: 4000,
    off,
    read: async (get, now) => {
      const fromRaw = await ask(get, blockAtUrl((now - DAY) / 1000, key as string));
      const fromBlock = typeof fromRaw === "string" && /^\d{1,12}$/.test(fromRaw) ? Number(fromRaw) : null;
      if (fromBlock == null) return null;
      const events: StableEvent[] = [];
      const fullPages = new Set<string>();
      let answered = 0;
      for (const a of STABLE_ASKS) {
        if (!(await another(deps, now))) break;
        await pause(gap);
        const got = parseLogs(await ask(get, logsUrl(a, fromBlock, key as string)), a);
        if (!got) continue;
        answered++;
        if (got.length >= LOG_PAGE) fullPages.add(`${a.coin}:${a.side}`);
        events.push(...got);
      }
      // All four answered, or the day is not whole: a part-read day is not kept over the last whole one.
      if (answered < STABLE_ASKS.length) return null;
      return stablesDay(events, fromBlock, new Date(now).toISOString(), fullPages);
    },
    parse: (raw) => [raw],
  }, deps);
}

// ------------------------------------------------------------------ the collector's job (feeds lane, warm step "etherscan")
type Job = { name: string; key: string; everyMs: number; budgetMs: number; run: (d: EsDeps) => Promise<FeedView<unknown>> };
export const ES_JOBS: readonly Job[] = [
  { name: "Etherscan gas and supply", key: ES_KEYS.chain, everyMs: 30 * MIN, budgetMs: 9000, run: (d) => loadEtherscanChain(d) as Promise<FeedView<unknown>> },
  { name: "Etherscan stablecoin mints and burns", key: ES_KEYS.stables, everyMs: 3 * HOUR, budgetMs: 12_000, run: (d) => loadEtherscanStables(d) as Promise<FeedView<unknown>> },
];

/** A switched-off reader leaves a marker under its key (no data, the time, "off"), as sources5.server.ts markOff does. */
async function markOff(job: Job, deps: EsDeps, at: number, why: string): Promise<void> {
  try {
    const sql = deps.sql ?? (await (await import("./db.ts")).getSql());
    const [row] = await sql<{ value: unknown }>`select value from kv where key = ${job.key}`;
    const v = row ? ((typeof row.value === "string" ? JSON.parse(row.value) : row.value) as { data?: unknown }) : null;
    if (v?.data != null) return;
    await sql`insert into kv (key, value, at) values (${job.key}, ${JSON.stringify({ at, data: null, off: why, every: job.everyMs })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  } catch {
    /* a convenience for the feed check only */
  }
}

/** Both readers, one after the other while the deadline leaves room. Off: no request, the marker only. */
export async function warmEtherscan(until: number, deps: EsDeps = {}): Promise<string> {
  const parts: string[] = [];
  const off = await offWhy(deps);
  for (const job of ES_JOBS) {
    const at = deps.now ?? Date.now();
    if (off) {
      parts.push(`${job.name} off (${off.startsWith("No key") ? "no key" : "site marked commercial"})`);
      if (deps.sql || (typeof process !== "undefined" && process.env?.DATABASE_URL)) await markOff(job, deps, at, off.startsWith("No key") ? "no key set" : "site marked commercial");
      continue;
    }
    if (until - Date.now() < job.budgetMs) {
      parts.push(`${job.name} waits its turn`);
      continue;
    }
    const v = await safeFeed(job.run(deps), job.name);
    if (v.note && /turned a request down/.test(v.note)) parts.push(`${job.name} paused after a refusal`);
    else if (v.note) parts.push(`${job.name} not read this time`);
    else parts.push(v.readAt != null && Date.parse(v.readAt) >= at - 1000 ? `${job.name} read` : `${job.name} up to date`);
  }
  return `etherscan: ${parts.join("; ")}`;
}

// ------------------------------------------------------------------ health and the pages (kept copies only)
export async function etherscanReaders(deps: EsDeps = {}): Promise<Array<{ name: string; state: string; readAt: string | null }>> {
  const d = { ...deps, storeOnly: true };
  const out: Array<{ name: string; state: string; readAt: string | null }> = [];
  for (const job of ES_JOBS) {
    const v = await safeFeed(job.run(d), job.name);
    out.push({ name: job.name, state: v.off ? (v.off.startsWith("No key") ? "off: no key set" : "off: site marked commercial") : v.note ? v.note : v.readAt ? "read" : "not read yet", readAt: v.readAt });
  }
  return out;
}

export type EsReading<T> = { data: T | null; readAt: string | null; off: string | null; note: string | null };
/** What the Crypto tab and the ETH coin page show: kept copies only, no outside request, no key. */
export async function etherscanView(deps: EsDeps = {}) {
  const d = { ...deps, storeOnly: true };
  const [chain, stables] = await Promise.all([safeFeed(loadEtherscanChain(d), "Etherscan"), safeFeed(loadEtherscanStables(d), "Etherscan")]);
  const row = <T,>(v: FeedView<ReaderOut<T>>): EsReading<T> => ({ data: v.data?.rows?.[0] ?? null, readAt: v.readAt, off: v.off, note: v.note });
  const c = row(chain);
  // The samples stay server-side: the page needs the summary only.
  return { chain: { ...c, data: c.data ? { gas: c.data.gas, supply: c.data.supply, day: c.data.day } : null }, stables: row(stables) };
}
export type EtherscanView = Awaited<ReturnType<typeof etherscanView>>;

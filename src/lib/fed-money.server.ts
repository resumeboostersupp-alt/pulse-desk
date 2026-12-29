// The Fed and money-market feeds (Economy tab) and the Fama-French factor returns (What works tab), owner 2026-12-07.
//
// Three kv feeds, each written only by the collector (steps "fed money" and "french factors" in ledger.server.ts);
// a page view reads the store and never asks an outside host:
//   feed:fed-nyfed-money    New York Fed Markets API: a year of reference rates, a year of repo and reverse repo
//                           results, 60 weeks of SOMA holdings. Three requests, at most every 6 hours.
//   feed:fed-board-h41-h8   Federal Reserve Board DDP: H.4.1 tables 1 and 5 and H.8 (all banks, SA), 60 weeks each.
//                           Three requests, at most every 12 hours (the releases are weekly).
//   feed:french-factors     Ken French data library: five factors and momentum, daily and monthly. Four requests,
//                           at most once a day (the library is rebuilt about once a month).
//
// Host rules (feed-cache.server.ts, plus the hosts' existing pause records): requests to one host go one at a time;
// a 403, 418, 429 or 451, or a bot-check page, pauses the host for a day. The New York Fed and Board hosts are already
// read by other readers, so this file honours their pause records (rates-extra:pause:markets.newyorkfed.org and the
// H.10 feed's, feed:sweep-h10) before asking, and writes them on a refusal, so one refusal stops every reader of that
// host. A refusing host is never worked around by asking another host. Context only: nothing here feeds a score.

import { FeedRefused, loadFeed, type FeedDeps, type FeedSpec, type FeedView, type Getter } from "./feed-cache.server.ts";
import { addDaysIso, isoDay } from "./outside/feed-parse.ts";
import {
  DDP_PACKAGES, FRB_HOST, NYFED_HOST, NYFED_SOMA_URL, buildH41, buildH8, ddpUrl, nyfedRatesUrl, nyfedRpUrl, parseDdp, parseRefRates, parseRpOps, parseSomaHistory,
  type H41Week, type H8Week, type RefRates, type RpOps, type SomaPoint,
} from "./outside/fed-money.ts";
import { FRENCH_HOST, frenchUrl, joinFactors, parseFrenchTable, type FrenchStore, type FrenchTable } from "./outside/french-factors.ts";
import { ruleFor } from "./feed-classes.ts";
import { gateHolds, oldPauseLapsed } from "./ingest/stored-pauses.ts";
import { unzipFirst } from "./outside/zip-first.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
const HOUR = 3600_000;
const DAY = 24 * HOUR;

export const NYFED_KEY = "feed:fed-nyfed-money";
export const FRB_KEY = "feed:fed-board-h41-h8";
export const FRENCH_KEY = "feed:french-factors";
export const NYFED_SOURCE = "New York Fed Markets API";
export const FRB_SOURCE = "Federal Reserve Board (H.4.1 and H.8)";
export const FRENCH_SOURCE = "Kenneth R. French data library";

/** The loaders' dependencies, with an optional time budget (the collector passes what its run has left). */
export type LoadDeps = FeedDeps & { budgetMs?: number };

export type NyfedMoney = { rates: RefRates | null; rp: RpOps | null; soma: SomaPoint[] | null };
export type FedBoard = { h41: H41Week[] | null; h8: H8Week[] | null };

/** The pause records other readers already keep for a shared host: where to look, and the one this file also writes. */
const SHARED_PAUSES: Record<string, { read: string[]; write: { key: string; shape: "pause" | "feed" } } | undefined> = {
  [NYFED_HOST]: { read: [`rates-extra:pause:${NYFED_HOST}`, "feed:nyfed-swaps", "feed:sweep-nyfed-pd"], write: { key: `rates-extra:pause:${NYFED_HOST}`, shape: "pause" } },
  [FRB_HOST]: { read: ["feed:sweep-h10"], write: { key: "feed:sweep-h10", shape: "feed" } },
};

const asJson = <T,>(v: unknown): T | null => {
  if (typeof v !== "string") return (v as T) ?? null;
  try {
    return JSON.parse(v) as T;
  } catch {
    return null;
  }
};

type Store<T> = { at?: number; data?: T | null; pausedAt?: number; own?: boolean; status?: number };

/** Another reader's live pause on this host (within a day), with its status, or null. */
async function sharedPause(sql: Sql, host: string, now: number): Promise<{ status: number | null } | null> {
  const keys = SHARED_PAUSES[host]?.read ?? [];
  if (!keys.length) return null;
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${keys})`.catch(() => [] as Array<{ key: string; value: unknown }>);
  for (const r of rows) {
    const v = asJson<{ at?: unknown; pausedAt?: unknown; status?: unknown; own?: unknown }>(r.value);
    if (oldPauseLapsed([host], v)) continue;
    const at = r.key.includes(":pause:") ? v?.at : v?.pausedAt;
    if (typeof at === "number" && now - at < DAY && now >= at) return { status: typeof v?.status === "number" ? v.status : null };
  }
  return null;
}

/** Writes this host's shared pause record, so the other readers of the host stop too. */
async function writeSharedPause(sql: Sql, host: string, now: number, status: number): Promise<void> {
  const w = SHARED_PAUSES[host]?.write;
  if (!w) return;
  if (w.shape === "pause") {
    await sql`insert into kv (key, value, at) values (${w.key}, ${JSON.stringify({ at: now, status, own: true })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`.catch(() => undefined);
  } else {
    await sql`insert into kv (key, value, at) values (${w.key}, ${JSON.stringify({ pausedAt: now, status, own: true })}::jsonb, now()) on conflict (key) do update set value = kv.value || excluded.value`.catch(() => undefined);
  }
}

/** A feed's kept copy as a view, with no request. A pause within the last day is said in the note. */
export async function readKept<T>(sql: Sql, key: string, source: string, now: number = Date.now()): Promise<FeedView<T>> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`.catch(() => [] as Array<{ value: unknown }>);
  const store = (row ? asJson<Store<T>>(row.value) : null) ?? {};
  const paused = typeof store.pausedAt === "number" && now - store.pausedAt < DAY && !oldPauseLapsed(ruleFor(key)?.hosts ?? [], store);
  return {
    source,
    data: store.data ?? null,
    readAt: typeof store.at === "number" ? new Date(store.at).toISOString() : null,
    note: paused ? `${source} turned a request down (answer ${store.status ?? "refused"}), so the site is not asking it again for a day.${store.data ? " The figures below are the last ones read." : ""}` : store.data ? null : `${source} has not been read yet; the site's collector reads it.`,
    off: null,
  };
}

/** A body that is a bot-check or challenge page rather than the data asked for. */
export const isChallenge = (body: unknown): boolean => {
  const t = typeof body === "string" ? body.slice(0, 4000) : body instanceof Uint8Array ? Buffer.from(body.subarray(0, 4000)).toString("latin1") : "";
  return /^\s*</.test(t) && /just a moment|cf-chl|challenge-platform|captcha|attention required|access denied/i.test(t);
};

class Challenged extends FeedRefused {}

/**
 * One feed on one host through loadFeed, honouring and writing the host's shared pause record. `build` gets the kept
 * data so a read where one request fails keeps that part's last figures.
 */
async function loadOnHost<T>(host: string, key: string, source: string, refreshMs: number, budgetMs: number, build: (get: Getter, kept: T | null, now: number) => Promise<T | null>, deps: LoadDeps): Promise<FeedView<T>> {
  const sql = deps.sql ?? (await (await import("@/lib/db")).getSql());
  const now = deps.now ?? Date.now();
  const kept = await readKept<T>(sql, key, source, now);
  const fresh = kept.readAt != null && kept.data != null && now - Date.parse(kept.readAt) < refreshMs;
  // This feed's own pause is loadFeed's to report; another reader's pause on the host is reported here.
  if (!fresh && !kept.note?.includes("turned a request down")) {
    const other = await sharedPause(sql, host, now);
    if (other) {
      return { ...kept, note: `${host} turned down a request from another of the site's readers (answer ${other.status ?? "refused"}), so it is not being asked again for a day.${kept.data ? " The figures below are the last ones read." : ""}` };
    }
  }
  let refused: FeedRefused | null = null;
  const spec: FeedSpec<T> = {
    key,
    source,
    refreshMs,
    budgetMs: Math.max(1000, Math.min(budgetMs, deps.budgetMs ?? budgetMs)),
    timeoutMs: 20_000,
    read: async (get) => {
      // Every request of this feed goes to its own host, one at a time; a challenge page counts as a refusal.
      const guarded: Getter = async (url, init) => {
        if (new URL(url).host !== host) throw new Error(`a ${host} feed may not read ${new URL(url).host}`);
        const body = await get(url, init);
        if (isChallenge(body)) throw new Challenged(200, host);
        return body;
      };
      try {
        return await build(guarded, kept.data, now);
      } catch (e) {
        if (e instanceof FeedRefused) refused = e;
        throw e;
      }
    },
  };
  const view = await loadFeed<T>(spec, { ...deps, sql, now });
  if (refused) {
    const r = refused as FeedRefused;
    // weak47: the gate holds a short-wait host for every reader; no day of this record's own beside it.
    if (deps.fetch || !gateHolds(host, r.status)) await writeSharedPause(sql, host, now, r.status);
    if (r instanceof Challenged) return { ...view, note: `${source} answered with a bot-check page instead of data, so the site is not asking ${host} again for a day.${view.data ? " The figures below are the last ones read." : ""}` };
  }
  return view;
}

// ---------------------------------------------------------------- New York Fed

const slimRates = (r: RefRates | null): RefRates | null => {
  if (!r) return null;
  const strip = (keepPct: boolean) => (p: RefRates["SOFR"][number]) => (keepPct ? p : { d: p.d, r: p.r, p1: null, p25: null, p75: null, p99: null, v: p.v, ...(p.lo != null ? { lo: p.lo, hi: p.hi } : {}) });
  return { SOFR: r.SOFR.map(strip(true)), EFFR: r.EFFR.map(strip(true)), OBFR: r.OBFR.map(strip(false)), TGCR: r.TGCR.map(strip(false)), BGCR: r.BGCR.map(strip(false)) };
};

export function loadNyfedMoney(deps: LoadDeps = {}): Promise<FeedView<NyfedMoney>> {
  return loadOnHost<NyfedMoney>(NYFED_HOST, NYFED_KEY, NYFED_SOURCE, 6 * HOUR, 25_000, async (get, kept, now) => {
    const to = isoDay(now);
    const from = addDaysIso(to, -370);
    const rates = slimRates(parseRefRates(await get(nyfedRatesUrl(from, to))));
    const rp = parseRpOps(await get(nyfedRpUrl(from, to)));
    const soma = parseSomaHistory(await get(NYFED_SOMA_URL), 60);
    if (!rates && !rp && !soma) return null;
    return { rates: rates ?? kept?.rates ?? null, rp: rp ?? kept?.rp ?? null, soma: soma ?? kept?.soma ?? null };
  }, deps);
}

// ---------------------------------------------------------------- Federal Reserve Board

export function loadFedBoard(deps: LoadDeps = {}): Promise<FeedView<FedBoard>> {
  return loadOnHost<FedBoard>(FRB_HOST, FRB_KEY, FRB_SOURCE, 12 * HOUR, 25_000, async (get, kept) => {
    const t1 = parseDdp(await get(ddpUrl(DDP_PACKAGES.h41Table1), { as: "text" }));
    const t5 = parseDdp(await get(ddpUrl(DDP_PACKAGES.h41Table5), { as: "text" }));
    const h8pkg = parseDdp(await get(ddpUrl(DDP_PACKAGES.h8AllSa), { as: "text" }));
    const h41 = t1 || t5 ? buildH41(t1, t5) : null;
    const h8 = buildH8(h8pkg);
    if (!h41 && !h8) return null;
    return { h41: h41 ?? kept?.h41 ?? null, h8: h8 ?? kept?.h8 ?? null };
  }, deps);
}

// ---------------------------------------------------------------- Ken French data library

export function loadFrenchFactors(deps: LoadDeps = {}): Promise<FeedView<FrenchStore>> {
  return loadOnHost<FrenchStore>(FRENCH_HOST, FRENCH_KEY, FRENCH_SOURCE, DAY, 30_000, async (get, kept) => {
    const table = async (f: Parameters<typeof frenchUrl>[0], kind: "daily" | "monthly"): Promise<FrenchTable | null> => {
      const bytes = await get(frenchUrl(f), { as: "bytes" });
      return bytes instanceof Uint8Array ? parseFrenchTable(unzipFirst(bytes), kind) : null;
    };
    const daily5 = await table("daily5", "daily");
    const dailyMom = await table("dailyMom", "daily");
    const monthly5 = await table("monthly5", "monthly");
    const monthlyMom = await table("monthlyMom", "monthly");
    const daily = daily5 ? joinFactors(daily5, dailyMom, 400) : kept?.daily ?? [];
    const monthly = monthly5 ? joinFactors(monthly5, monthlyMom, 24) : kept?.monthly ?? [];
    if (!daily.length) return null;
    return { daily, monthly, crsp: daily5?.crsp ?? kept?.crsp ?? null };
  }, deps);
}

// ---------------------------------------------------------------- collector steps and page reads

const tail = (note: string | null) => (note ? ` (${note})` : "");

/** Collector step "fed money": the New York Fed and Board feeds, each read only when its kept copy is due. */
export async function collectFedMoney(deps: LoadDeps = {}): Promise<string> {
  const [ny, frb] = await Promise.all([loadNyfedMoney(deps), loadFedBoard(deps)]);
  const sofr = ny.data?.rates?.SOFR;
  const h41 = frb.data?.h41;
  return [
    `fed money: New York Fed ${ny.data ? `SOFR to ${sofr?.[sofr.length - 1]?.d ?? "–"}, ${ny.data.rp?.rrp.length ?? 0} reverse repo days, SOMA to ${ny.data.soma?.[ny.data.soma.length - 1]?.d ?? "–"}` : "nothing held"}${tail(ny.note)}`,
    `Board ${frb.data ? `H.4.1 to ${h41?.[h41.length - 1]?.d ?? "–"}, H.8 to ${frb.data.h8?.[frb.data.h8.length - 1]?.d ?? "–"}` : "nothing held"}${tail(frb.note)}`,
  ].join("; ");
}

/** Collector step "french factors": the four library files, at most once a day. */
export async function collectFrenchFactors(deps: LoadDeps = {}): Promise<string> {
  const v = await loadFrenchFactors(deps);
  const d = v.data?.daily;
  return `french factors: ${d?.length ? `${d.length} days to ${d[d.length - 1].d}, ${v.data?.monthly.length ?? 0} months` : "nothing held"}${tail(v.note)}`;
}

export type FedMoneyView = { nyfed: FeedView<NyfedMoney>; board: FeedView<FedBoard> };

/** Economy tab: the two kept copies, no outside request. */
export async function readFedMoney(deps: { sql?: Sql; now?: number } = {}): Promise<FedMoneyView> {
  const sql = deps.sql ?? (await (await import("@/lib/db")).getSql());
  const now = deps.now ?? Date.now();
  const [nyfed, board] = await Promise.all([readKept<NyfedMoney>(sql, NYFED_KEY, NYFED_SOURCE, now), readKept<FedBoard>(sql, FRB_KEY, FRB_SOURCE, now)]);
  return { nyfed, board };
}

/** What works tab: the kept factor files, no outside request. */
export async function readFrenchFactors(deps: { sql?: Sql; now?: number } = {}): Promise<FeedView<FrenchStore>> {
  const sql = deps.sql ?? (await (await import("@/lib/db")).getSql());
  return readKept<FrenchStore>(sql, FRENCH_KEY, FRENCH_SOURCE, deps.now ?? Date.now());
}

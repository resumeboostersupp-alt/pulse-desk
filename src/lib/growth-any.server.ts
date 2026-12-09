// Business health for stocks at any price (owner 2026-12-06): the any-price company-figures reader and the lookup the
// Explosive board uses. The pace, order and reasons are in growth-any.ts. Additive to the Under $10 reader
// (cheap-growth.server.ts): its own kv keys "growth-any-figs:<SYMBOL>" in the same stored shape, so the same
// plain-words note (business-note.ts) reads either; the Under $10 keys and lists are never written here.
//
// HOST: api.nasdaq.com, the two company pages the Under $10 reader asks for (financials?frequency=2 and revenue?limit=1),
// one company at a time with a 300 ms pause, at most 30 seconds and 40 companies a pass (8 while the Under $10 group
// has companies due). Run by the collector step "growth any", placed right after "cheap growth", so the two never read
// at the same time and the Under $10 group is always read first.
// REFUSALS: a 403, 418, 429, 451 or a web page stops this reader and is written to kv "growth-any-refusal" and to the
// api.nasdaq.com entry of kv "cheap-growth-refusal" (the record every reader of the host honours), as the analyst
// reader does; it stops until a person clears both. Any refusal on those records, on "analyst-insider-refusal" or on
// "explosive-board-nasdaq-refusal", or one on "explosive-forward-nasdaq-refusal" in the last 24 hours, stops this
// reader before it asks.
import type { Sql } from "./db.ts";
import { mergeFigures, parseRevenuePage, parseStatements } from "./cheap-growth.ts";
import type { NoteFigures } from "./business-note.ts";
import { mergeFlows } from "./cash-pile.ts";
import { chaseSet } from "./financials-fresh.server.ts";
import { ANY_GAP_MS, ANY_PASS_MS, anyOrder, isDue, passLimit, type FigIndexEntry } from "./growth-any.ts";

export const NASDAQ = "api.nasdaq.com";
export const OWN_PREFIX = "growth-any-figs:";
export const SHARED_PREFIX = "cheap-growth-figs:";
export const REFUSAL_KEY = "growth-any-refusal";
export const SHARED_REFUSAL_KEY = "cheap-growth-refusal";
const OTHER_FOR_GOOD = ["analyst-insider-refusal", "explosive-board-nasdaq-refusal"];
const OTHER_DAY = ["explosive-forward-nasdaq-refusal"];
const REFUSED = new Set([403, 418, 429, 451]);
const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
  Accept: "application/json, text/plain, */*",
  "Accept-Language": "en-US,en;q=0.9",
};

export type Fetcher = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>;
export type StoredFigs = { readAt: string; status: "ok" | "none" | "error"; figures: NoteFigures | null; note?: string };

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}
const sleep = (ms: number) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

export class NasdaqRefused extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`${NASDAQ} refused (${status})`);
    this.status = status;
  }
}

/** The refusal that stops every reader of api.nasdaq.com here, or null. */
export async function nasdaqStop(sql: Sql, nowMs: number): Promise<string | null> {
  const own = await kvGet<{ status?: number; at?: string }>(sql, REFUSAL_KEY);
  if (own?.at) return `${NASDAQ} refused this reader (${own.status ?? "?"}) on ${own.at.slice(0, 10)}`;
  const shared = await kvGet<Record<string, { status?: number; at?: string }>>(sql, SHARED_REFUSAL_KEY);
  if (shared?.[NASDAQ]) return `${NASDAQ} refused the Under $10 reader (${shared[NASDAQ].status ?? "?"}) on ${String(shared[NASDAQ].at ?? "").slice(0, 10)}`;
  for (const k of OTHER_FOR_GOOD) {
    const v = await kvGet<{ host?: string; status?: number; at?: string }>(sql, k);
    if (v && typeof v === "object" && v.at && (v.host == null || v.host === NASDAQ)) return `${NASDAQ} has a refusal on record (${k})`;
  }
  for (const k of OTHER_DAY) {
    const v = await kvGet<{ host?: string; at?: string }>(sql, k);
    if (v?.at && nowMs - Date.parse(v.at) < 86400_000) return `${NASDAQ} refused another reader in the last day (${k})`;
  }
  return null;
}

/** Writes a refusal of api.nasdaq.com met by `who` to its own key and to the shared record. */
export async function noteNasdaqRefusal(sql: Sql, key: string, status: number, now: Date): Promise<void> {
  const at = now.toISOString();
  await kvSet(sql, key, { host: NASDAQ, status, at });
  const shared = (await kvGet<Record<string, { status: number; at: string }>>(sql, SHARED_REFUSAL_KEY)) ?? {};
  if (!shared[NASDAQ]) await kvSet(sql, SHARED_REFUSAL_KEY, { ...shared, [NASDAQ]: { status, at } });
}

/** One GET of api.nasdaq.com: parsed JSON on 200, NasdaqRefused on a refusal, Error otherwise. */
export async function nasdaqJson(fetcher: Fetcher, url: string, ms = 15_000): Promise<unknown> {
  const res = await fetcher(url, { headers: HEADERS, signal: AbortSignal.timeout(ms) });
  const type = res.headers.get("content-type") ?? "";
  if (REFUSED.has(res.status) || /text\/html/i.test(type)) {
    await res.body?.cancel().catch(() => undefined);
    throw new NasdaqRefused(res.status);
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    throw new Error(`${NASDAQ} ${res.status}`);
  }
  return res.json();
}

const nasdaqSymbol = (s: string) => s.replace(/-/g, ".");

/** One company's figures from the two pages, in the Under $10 reader's stored shape. Throws NasdaqRefused. */
export async function readFigures(fetcher: Fetcher, symbol: string, now: Date): Promise<StoredFigs> {
  const base = `https://${NASDAQ}/api/company/${encodeURIComponent(nasdaqSymbol(symbol))}`;
  const [statementsBody, pageBody] = await Promise.all([nasdaqJson(fetcher, `${base}/financials?frequency=2`), nasdaqJson(fetcher, `${base}/revenue?limit=1`)]);
  const statements = parseStatements(statementsBody);
  const readAt = now.toISOString();
  if (!statements) return { readAt, status: "none", figures: null };
  const figures = mergeFigures(statements, parseRevenuePage(pageBody));
  return { readAt, status: figures ? "ok" : "none", figures: figures ? { ...figures, flows: statements.map((q) => ({ end: q.end, cash: q.cash, shortTerm: q.shortTerm, ocf: q.ocf, debt: q.debt ?? null })) } : null };
}

async function indexOf(sql: Sql, prefix: string): Promise<Map<string, FigIndexEntry>> {
  const rows = await sql<{ key: string; read_at: string | null; status: string | null }>`select key, value->>'readAt' as read_at, value->>'status' as status from kv where key like ${`${prefix}%`}`;
  return new Map(rows.map((r) => [r.key.slice(prefix.length), { readAt: r.read_at ?? "", status: r.status ?? "" }]));
}

/** The Under $10 group of the newest cheap session (its reader owns these companies). */
async function cheapGroup(sql: Sql): Promise<string[]> {
  try {
    const [row] = await sql<{ detail: unknown }>`select detail from estimates where kind = 'cheap-base' order by slot desc limit 1`;
    const members = row ? asJson<{ members?: Array<[string, number]> }>(row.detail).members ?? [] : [];
    return members.map(([s]) => s);
  } catch {
    return [];
  }
}

let universeMemo: Promise<string[]> | null = null;
/** Every stock on the site's two lists, largest first. */
function siteUniverse(): Promise<string[]> {
  universeMemo ??= Promise.all([import("./cheap-universe-data.ts"), import("./universe-data.ts")]).then(([{ cheapUniverse }, { universe }]) => {
    const caps = new Map<string, number>();
    for (const m of [...cheapUniverse.markets, ...universe.markets]) caps.set(m.s, Math.max(caps.get(m.s) ?? 0, m.cap));
    return [...caps.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([s]) => s);
  });
  return universeMemo;
}

export type GrowthAnyDeps = { fetch?: Fetcher; pauseMs?: number; universe?: readonly string[]; onList?: readonly string[]; chase?: ReadonlySet<string> };

/** One pass of the any-price reader. Returns a plain note. */
export async function collectGrowthAny(sql: Sql, opts: { now?: Date; budgetMs?: number; deps?: GrowthAnyDeps } = {}): Promise<string> {
  const now = opts.now ?? new Date();
  const deps = opts.deps ?? {};
  const stop = await nasdaqStop(sql, now.getTime());
  if (stop) return `growth any stopped: ${stop}`;
  let onList = deps.onList;
  if (!onList) {
    const board = await kvGet<{ rows?: Array<{ s: string }> }>(sql, "explosive-board").catch(() => null);
    onList = (board?.rows ?? []).map((r) => r.s);
  }
  // The board's rows now include listed stocks outside the site's two lists (explosive-board.ts listingMarkets), so
  // those rows are part of this reader's universe too; the two lists stay first.
  const universe = deps.universe ?? [...new Set([...(await siteUniverse()), ...onList])];
  const group = await cheapGroup(sql);
  const groupSet = new Set(group);
  const [own, shared] = await Promise.all([indexOf(sql, OWN_PREFIX), indexOf(sql, SHARED_PREFIX)]);
  const cheapDue = group.filter((s) => isDue(shared.get(s), now.getTime())).length;
  const order = anyOrder(universe, onList, groupSet, own, shared, now.getTime(), deps.chase ?? (await chaseSet(sql, OWN_PREFIX, now.getTime())));
  const limit = passLimit(cheapDue);
  const until = Date.now() + Math.max(0, Math.min(opts.budgetMs ?? ANY_PASS_MS, ANY_PASS_MS));
  const fetcher: Fetcher = deps.fetch ?? ((url, init) => fetch(url, init));
  let read = 0;
  let failed = 0;
  let streak = 0;
  for (const s of order) {
    if (Date.now() >= until || read + failed >= limit) break;
    try {
      const fresh = await readFigures(fetcher, s, new Date());
      // Older quarters the source no longer shows are kept (up to eight), so a year-ago cash pile can be given.
      if (fresh.figures?.flows) {
        const prior = await kvGet<StoredFigs>(sql, `${OWN_PREFIX}${s}`).catch(() => null);
        fresh.figures.flows = mergeFlows(prior?.figures?.flows, fresh.figures.flows);
      }
      await kvSet(sql, `${OWN_PREFIX}${s}`, fresh);
      read++;
      streak = 0;
    } catch (e) {
      if (e instanceof NasdaqRefused) {
        await noteNasdaqRefusal(sql, REFUSAL_KEY, e.status, now);
        return `growth any stopped: ${e.message} after ${read} read`;
      }
      const prior = await kvGet<StoredFigs>(sql, `${OWN_PREFIX}${s}`);
      await kvSet(sql, `${OWN_PREFIX}${s}`, { readAt: new Date().toISOString(), status: "error", figures: prior?.figures ?? null, note: e instanceof Error ? e.message.slice(0, 120) : "failed" } satisfies StoredFigs);
      failed++;
      streak++;
      if (streak >= 3) break;
    }
    await sleep(deps.pauseMs ?? ANY_GAP_MS);
  }
  const left = Math.max(0, order.length - read - failed);
  return `growth any read ${read}${failed ? `, ${failed} not answered` : ""}, ${left} due${cheapDue ? ` (yielding: ${cheapDue} Under $10 companies due)` : ""}`;
}

/**
 * The stored figures for each symbol: the newer of the Under $10 read and this reader's, with which one it was; and,
 * since api.nasdaq.com stopped answering (2026-12-08, feeds round 4), the company's own SEC filings where they hold a
 * newer quarter or the only figures (sec-figures.ts pickFigures; labelled "sec-filings").
 */
export async function figuresFor(sql: Sql, symbols: readonly string[]): Promise<Map<string, { stored: StoredFigs; from: "under-10" | "any-price" | "sec-filings" }>> {
  const out = new Map<string, { stored: StoredFigs; from: "under-10" | "any-price" | "sec-filings" }>();
  const want = [...new Set(symbols)];
  if (!want.length) return out;
  const keys = want.flatMap((s) => [`${SHARED_PREFIX}${s}`, `${OWN_PREFIX}${s}`]);
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${keys}::text[])`;
  for (const r of rows) {
    const shared = r.key.startsWith(SHARED_PREFIX);
    const s = r.key.slice(shared ? SHARED_PREFIX.length : OWN_PREFIX.length);
    const stored = asJson<StoredFigs>(r.value);
    const cur = out.get(s);
    const better = !cur || (stored.figures && !cur.stored.figures) || (!!stored.figures === !!cur.stored.figures && stored.readAt > cur.stored.readAt);
    if (better) out.set(s, { stored, from: shared ? "under-10" : "any-price" });
  }
  try {
    const [{ secFiguresFor }, { pickFigures }] = await Promise.all([import("./sec-figures.server.ts"), import("./sec-figures.ts")]);
    const sec = await secFiguresFor(sql, want);
    for (const s of want) {
      const picked = pickFigures<StoredFigs>(out.get(s) ?? null, sec.get(s) ?? null);
      if (picked) out.set(s, picked);
    }
  } catch {
    /* the Nasdaq-era reads stand */
  }
  return out;
}

/** Coverage of the any-price universe: read at least once by either reader, with figures, read this week. */
export async function growthCoverage(sql: Sql, universe: readonly string[], nowMs: number): Promise<{ universe: number; everRead: number; withFigures: number; readThisWeek: number; fromUnder10: number }> {
  const [own, shared] = await Promise.all([indexOf(sql, OWN_PREFIX), indexOf(sql, SHARED_PREFIX)]);
  const week = nowMs - 7 * 86400_000;
  let everRead = 0;
  let withFigures = 0;
  let readThisWeek = 0;
  let fromUnder10 = 0;
  for (const s of universe) {
    const a = own.get(s);
    const b = shared.get(s);
    if (a || b) everRead++;
    if (a?.status === "ok" || b?.status === "ok") withFigures++;
    if (Math.max(Date.parse(a?.readAt ?? "") || 0, Date.parse(b?.readAt ?? "") || 0) >= week) readThisWeek++;
    if (b) fromUnder10++;
  }
  return { universe: universe.length, everRead, withFigures, readThisWeek, fromUnder10 };
}

// "What changed" on Today: the reads (rules in what-changed.ts) and the collector's "verdict snapshot" step.
// Store only: screen_days, estimates (kinds "confluence-day", "pick", "crowd"), congress_trades, kv. No outside host.
import { betChanges, changedHeadline, evidenceChanges, filingChanges, pickChanges, priceChanges, shortageChanges, testChanges, verdictFlips, FLIPS_KEPT, type ShortageLevelChange, type ConfluenceSnap, type CrowdMove, type FilingRow, type FlagRow, type PickSnapRow, type VerdictFlip, type VerdictSnapshot, type WhatChanged } from "./what-changed.ts";
import { CONFLUENCE_KIND } from "./evidence.ts";
import { PICK_KIND, type Section } from "./top-picks.ts";
import type { RegisterEntry } from "./test-ledger.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export const VERDICT_SNAPSHOT_KEY = "verdict-snapshot";
export const VERDICT_FLIPS_KEY = "verdict-flips";
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const num = (x: unknown): number | null => (x == null || !Number.isFinite(Number(x)) ? null : Number(x));

let cache: { at: number; value: WhatChanged } | null = null;
export const CACHE_MS = 10 * 60_000;

export async function whatChanged(sql: Sql, now = Date.now(), fresh = false): Promise<WhatChanged> {
  if (!fresh && cache && now - cache.at < CACHE_MS && now >= cache.at) return cache.value;
  const notes: string[] = [];
  const read = async <T,>(what: string, p: Promise<T>, d: T): Promise<T> => p.catch(() => (notes.push(`${what} could not be read.`), d));
  const days = await read("The nightly scan's sessions", sql.query<{ day: string }>(`select distinct day::text as day from screen_days order by day desc limit 2`), []);
  const day = days[0]?.day?.slice(0, 10) ?? null;
  const prevDay = days[1]?.day?.slice(0, 10) ?? null;
  const [flags, conf, picks, crowdDays, filings, snap, flips, levelRows] = await Promise.all([
    day && prevDay
      ? read("The price flags", sql.query<Record<string, unknown>>(`select a.symbol, a.ret1, a.surge, a.plunge, a.high63, a.low63, b.symbol as had, b.surge as psurge, b.plunge as pplunge, b.high63 as phigh63, b.low63 as plow63 from screen_days a left join screen_days b on b.symbol = a.symbol and b.day = $2::date where a.day = $1::date and (a.surge or a.plunge or a.high63 or a.low63)`, [day, prevDay]), [])
      : Promise.resolve([]),
    read("The evidence record", sql.query<{ slot: string; rows: unknown }>(`select slot, detail->'rows' as rows from estimates where kind = $1 and subject = 'stocks' order by slot desc limit 2`, [CONFLUENCE_KIND]), []),
    read(
      "The written-down pick lists",
      sql.query<Record<string, unknown>>(
        `with s as (select detail->>'section' as sec, slot, dense_rank() over (partition by detail->>'section' order by slot desc) as r from estimates where kind = $1 group by 1, 2)
         select e.subject, e.slot, e.detail->>'section' as section, (e.detail->>'rank')::int as rank, coalesce(e.detail->>'symbol', e.detail->>'title', e.detail->>'id') as label
         from estimates e join s on s.sec = e.detail->>'section' and s.slot = e.slot and s.r <= 2 where e.kind = $1`,
        [PICK_KIND],
      ),
      [],
    ),
    read("The written-down exchange prices", sql.query<{ slot: string }>(`select distinct slot from estimates where kind = 'crowd' order by slot desc limit 2`), []),
    prevDay
      ? read("House members' filings", sql.query<Record<string, unknown>>(`select upper(ticker) as ticker, count(*)::int as trades, count(distinct filer)::int as members, (count(*) filter (where tx = 'buy'))::int as buys, (count(*) filter (where tx in ('sell', 'partial sale')))::int as sells, max(filing_date)::text as newest from congress_trades where ticker is not null and filing_date > $1::date group by 1`, [prevDay]), [])
      : Promise.resolve([]),
    read("The verdict snapshot", sql.query<{ value: unknown }>(`select value from kv where key = $1`, [VERDICT_SNAPSHOT_KEY]), []),
    read("The verdict changes", sql.query<{ value: unknown }>(`select value from kv where key = $1`, [VERDICT_FLIPS_KEY]), []),
    read("The commodity supply levels", sql.query<{ value: unknown }>(`select value from kv where key = 'shortages:levels'`), []),
  ]);
  const crowdNow = crowdDays[0]?.slot ?? null;
  const crowdPrev = crowdDays[1]?.slot ?? null;
  const moves = crowdNow && crowdPrev
    ? await read("The moves in exchange prices", sql.query<Record<string, unknown>>(`select a.subject as ticker, a.quoted as now, b.quoted as prev, a.detail->>'group' as grp, a.detail->>'title' as title, a.detail->>'label' as label from estimates a join estimates b on b.kind = 'crowd' and b.subject = a.subject and b.slot = $2 where a.kind = 'crowd' and a.slot = $1 and a.quoted is not null and b.quoted is not null order by abs(a.quoted - b.quoted) desc limit 200`, [crowdNow, crowdPrev]), [])
    : [];

  const flagRows: FlagRow[] = flags.map((r) => ({ symbol: String(r.symbol).toUpperCase(), ret1: num(r.ret1), now: { surge: !!r.surge, plunge: !!r.plunge, high63: !!r.high63, low63: !!r.low63 }, prev: r.had == null ? null : { surge: !!r.psurge, plunge: !!r.pplunge, high63: !!r.phigh63, low63: !!r.plow63 } }));
  const snapOf = (r: { slot: string; rows: unknown } | undefined): ConfluenceSnap | null => (r ? { day: r.slot, rows: (asJson<Array<[string, string]>>(r.rows) ?? []).filter((x) => Array.isArray(x) && typeof x[0] === "string" && typeof x[1] === "string") } : null);
  const pickRows: PickSnapRow[] = picks
    .filter((r) => r.section && Number.isFinite(Number(r.rank)))
    .map((r) => ({ section: String(r.section) as Section, slot: String(r.slot), key: String(r.subject).slice(String(r.section).length + 1), rank: Number(r.rank), label: String(r.label ?? r.subject).slice(0, 90) }));
  const crowd: CrowdMove[] = moves.map((r) => ({ ticker: String(r.ticker), now: Number(r.now), prev: Number(r.prev), group: (r.grp as string | null) ?? null, title: (r.title as string | null) ?? null, label: (r.label as string | null) ?? null }));
  const filed: FilingRow[] = filings.map((r) => ({ ticker: String(r.ticker), trades: Number(r.trades) || 0, members: Number(r.members) || 0, buys: Number(r.buys) || 0, sells: Number(r.sells) || 0, newest: (r.newest as string | null)?.slice(0, 10) ?? null }));
  const kept = snap[0] ? asJson<VerdictSnapshot>(snap[0].value) : null;
  const flipList = flips[0] ? asJson<VerdictFlip[]>(flips[0].value) ?? [] : [];
  const levelStore = levelRows[0] ? asJson<{ changes?: ShortageLevelChange[] }>(levelRows[0].value) : null;
  const levelChangesKept = Array.isArray(levelStore?.changes) ? levelStore.changes.filter((c) => c && typeof c.id === "string" && typeof c.day === "string") : [];

  const groups = [evidenceChanges(snapOf(conf[0]), snapOf(conf[1])), priceChanges(flagRows, day, prevDay), pickChanges(pickRows), betChanges(crowd, crowdNow, crowdPrev), filingChanges(filed, prevDay), testChanges(Array.isArray(flipList) ? flipList : [], kept?.at ?? null, now), shortageChanges(levelChangesKept, now)];
  const value: WhatChanged = { at: new Date(now).toISOString(), day, prevDay, groups, headline: changedHeadline(groups, day, prevDay), notes };
  if (!notes.length) cache = { at: now, value };
  return value;
}

/** For tests. */
export function clearWhatChangedCache() {
  cache = null;
}

/** How long a kept snapshot stands before the step looks again: verdicts change only when new code is deployed. */
export const SNAPSHOT_EVERY_MS = 6 * 3600_000;

/**
 * The collector's "verdict snapshot" step: keeps every registered test's verdict (kv "verdict-snapshot") and, when a
 * later look differs, appends what changed to kv "verdict-flips". Reads the register and the results files only: no
 * outside host, and nothing registered is written or re-scored. The first look keeps a baseline and records no change.
 */
export async function runVerdictSnapshot(sql: Sql, now = Date.now(), register?: () => Promise<RegisterEntry[]>): Promise<string> {
  const keptRow = await sql.query<{ value: unknown }>(`select value from kv where key = $1`, [VERDICT_SNAPSHOT_KEY]);
  const kept = keptRow[0] ? asJson<VerdictSnapshot>(keptRow[0].value) : null;
  if (kept && now - Date.parse(kept.at) < SNAPSHOT_EVERY_MS) return `verdict snapshot: kept ${kept.at.slice(0, 16)}Z, not due`;
  const entries = register ? await register() : (JSON.parse((await import("../../research/register.json?raw")).default as string) as { entries: RegisterEntry[] }).entries;
  const { verdictFor } = await import("./test-ledger.ts");
  const verdicts: Record<string, string> = {};
  let unread = 0;
  for (const e of entries) {
    try {
      verdicts[e.id] = (await verdictFor(e.id, entries)).verdict;
    } catch {
      unread++; // a test whose results file cannot be read keeps its last kept verdict: no change is invented
      if (kept?.verdicts[e.id] !== undefined) verdicts[e.id] = kept.verdicts[e.id];
    }
  }
  const at = new Date(now).toISOString();
  const fresh = verdictFlips(kept, verdicts, at);
  if (fresh.length) {
    const hadRow = await sql.query<{ value: unknown }>(`select value from kv where key = $1`, [VERDICT_FLIPS_KEY]);
    const had = hadRow[0] ? asJson<VerdictFlip[]>(hadRow[0].value) ?? [] : [];
    await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [VERDICT_FLIPS_KEY, JSON.stringify([...fresh, ...(Array.isArray(had) ? had : [])].slice(0, FLIPS_KEPT))]);
  }
  await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [VERDICT_SNAPSHOT_KEY, JSON.stringify({ at, verdicts } satisfies VerdictSnapshot)]);
  cache = null;
  return `verdict snapshot: ${Object.keys(verdicts).length} tests kept${kept ? `, ${fresh.filter((f) => f.from === null).length} new, ${fresh.filter((f) => f.from !== null).length} changed` : " (first snapshot: nothing to compare)"}${unread ? `; ${unread} could not be read` : ""}`;
}

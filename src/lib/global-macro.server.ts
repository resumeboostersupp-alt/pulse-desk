// Global macro sources (owner 2026-12-07, "Yes add them all": the keyless providers OpenBB reads that this site did
// not, read directly in TypeScript; OpenBB itself is not installed or run):
//  - OECD SDMX API: composite leading indicators, harmonised unemployment, consumer prices (Economy tab);
//  - IMF PortWatch: daily ships through the main sea chokepoints (Commodities tab);
//  - JODI-Oil: monthly crude production, refinery intake, closing stocks and oil demand (Commodities tab, oil card).
// Not read, and why: the IMF World Economic Outlook (DataMapper API on www.imf.org: the host answered 403 to this
// site's first request on 2026-12-07, so it is not asked again and no other host is used for the same figures); TMX
// (its terms grant a licence to view and print for personal use only and forbid transmitting or republishing, and the
// quotes behind money.tmx.com come from an undocumented internal API).
//
// Every feed is kept in kv through feed-cache.server.ts (one reader per host, a day's pause after 403/418/429/451,
// the last figures kept when a read fails). OECD and PortWatch may be refreshed by a page view when stale; JODI's
// files are 8 and 19 MB, so only the collector downloads them (at most once a day, and not at all when the file has
// not changed); a page view reads the stored copy. Context only; nothing here is used in any score.
import { FEED_UA, FeedRefused, REFUSED_STATUS, loadFeed, safeFeed, type FeedDeps, type FeedView } from "./feed-cache.server.ts";
import { OECD_SOURCE, cliRows, latestRows, oecdCliUrl, oecdCpiUrl, oecdUnemploymentUrl, parseSdmxCsv, type OecdMacro } from "./outside/oecd.ts";
import { PORTWATCH_SOURCE, parsePortwatch, portwatchUrl, type PortWatchView } from "./outside/portwatch.ts";
import { mergeOecd } from "./proof-tabs.ts";
import { JODI_SOURCE, jodiCollector, jodiUrl, jodiView, mergeTables, tablesFromJson, tablesToJson, type JodiOil, type JodiTables } from "./outside/jodi.ts";

const HOUR = 3600_000;
const DAY = 24 * HOUR;
export const OECD_KEY = "feed:oecd-macro";
export const PORTWATCH_KEY = "feed:imf-portwatch";
export const JODI_KEY = "feed:jodi-oil";

type Sql = NonNullable<FeedDeps["sql"]>;

/** "YYYY-MM" `n` months before the clock's month. */
export function monthsBack(now: number, n: number): string {
  const d = new Date(now);
  const t = d.getUTCFullYear() * 12 + d.getUTCMonth() - n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}

// ------------------------------------------------------------------ OECD

export async function loadOecdMacro(deps: FeedDeps = {}): Promise<FeedView<OecdMacro>> {
  const now = deps.now ?? Date.now();
  // The last figures kept, so a table the OECD did not answer for this time keeps its last good rows (each row carries
  // its own month) instead of going blank for a day (tabs upgrade 2026-12-07: the live page showed the leading
  // indicators but "–" for unemployment and prices). While any table is still empty the feed is read again after two
  // hours, not a day.
  const sql = deps.sql ?? (await (await import("@/lib/db")).getSql().catch(() => null));
  let prev: OecdMacro | null = null;
  if (sql) {
    try {
      const [got] = await sql<{ value: unknown }>`select value from kv where key = ${OECD_KEY}`;
      const v = got ? (typeof got.value === "string" ? JSON.parse(got.value) : got.value) : null;
      prev = (v as { data?: OecdMacro | null } | null)?.data ?? null;
    } catch {
      prev = null;
    }
  }
  const kept = mergeOecd(prev, null);
  // Monthly tables; a day between reads. The three requests go one after the other (one reader for the host). A table
  // that comes back empty is asked once more, still one request at a time; a request that failed outright was already
  // asked once more by the shared getter (polite-fetch.ts, network errors and 5xx), so it is not asked a third time.
  return loadFeed<OecdMacro>(
    {
      key: OECD_KEY,
      source: OECD_SOURCE,
      refreshMs: kept?.incomplete ? 2 * HOUR : DAY,
      budgetMs: 25_000,
      timeoutMs: 9000,
      read: async (get) => {
        const table = async <T,>(url: string, rows: (byArea: ReturnType<typeof parseSdmxCsv>) => T[]): Promise<T[]> => {
          const text = await get(url, { as: "text" });
          const first = rows(parseSdmxCsv(text));
          return first.length || text == null ? first : rows(parseSdmxCsv(await get(url, { as: "text" })));
        };
        const cli = await table(oecdCliUrl(monthsBack(now, 14)), cliRows);
        const unemployment = await table(oecdUnemploymentUrl(monthsBack(now, 16)), (m) => latestRows(m, 1));
        const cpi = await table(oecdCpiUrl(monthsBack(now, 16)), (m) => latestRows(m, 1));
        // Nothing new at all is a failed read: the kept figures stay with their old time and a note says so.
        if (!cli.length && !unemployment.length && !cpi.length) return null;
        const merged = mergeOecd(prev, { cli, unemployment, cpi });
        return merged ? { cli: merged.cli, unemployment: merged.unemployment, cpi: merged.cpi } : null;
      },
    },
    deps,
  );
}

// ------------------------------------------------------------------ IMF PortWatch

export function loadPortWatch(deps: FeedDeps = {}): Promise<FeedView<PortWatchView>> {
  const now = deps.now ?? Date.now();
  // PortWatch updates about weekly; twelve hours between reads is plenty.
  return loadFeed<PortWatchView>({ key: PORTWATCH_KEY, source: PORTWATCH_SOURCE, refreshMs: 12 * HOUR, budgetMs: 15_000, timeoutMs: 12_000, read: async (get) => parsePortwatch(await get(portwatchUrl(now))) }, deps);
}

// ------------------------------------------------------------------ JODI

/** One downloaded file as kept: its address, the server's Last-Modified, and the few series read from it. */
type KeptFile = { url: string; lastModified: string | null; tables: ReturnType<typeof tablesToJson> };
/** What the JODI feed keeps in kv: the view, plus each file's series so an unchanged file need not be read again. */
export type JodiStore = { view: JodiOil; files: KeptFile[] };

const MAX_BYTES = 40 * 1024 * 1024;

type StreamResult = { kind: "read"; lastModified: string | null; tables: JodiTables } | { kind: "same" } | null;

/**
 * Downloads one JODI file and feeds it line by line to the collector, never holding the whole file. Sends the kept
 * Last-Modified as If-Modified-Since (a 304 answer means "unchanged"). The house rules apply: the plain User-Agent, a
 * deadline, and FeedRefused on 403/418/429/451. Any other failure is null.
 */
export async function streamJodiFile(fetchImpl: typeof fetch, url: string, kind: "primary" | "secondary", since: string | null, deadline: number): Promise<StreamResult> {
  const left = deadline - Date.now();
  if (left <= 1000) return null;
  let res: Response;
  try {
    res = await fetchImpl(url, { headers: { "User-Agent": FEED_UA, Accept: "text/csv, text/plain, */*", ...(since ? { "If-Modified-Since": since } : {}) }, signal: AbortSignal.timeout(left) });
  } catch {
    return null;
  }
  if (REFUSED_STATUS.has(res.status)) throw new FeedRefused(res.status, new URL(url).host);
  if (res.status === 304) return { kind: "same" };
  if (res.status !== 200 || !res.body) return null;
  const c = jodiCollector(kind);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_BYTES || Date.now() > deadline) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      buf += dec.decode(value, { stream: true });
      let i: number;
      while ((i = buf.indexOf("\n")) >= 0) {
        c.line(buf.slice(0, i));
        buf = buf.slice(i + 1);
      }
    }
    buf += dec.decode();
    if (buf) c.line(buf);
  } catch {
    return null;
  }
  const tables = c.tables();
  return tables && c.rows() > 0 ? { kind: "read", lastModified: res.headers.get("last-modified"), tables } : null;
}

async function peekStore(sql: Sql): Promise<JodiStore | null> {
  try {
    const [row] = await sql<{ value: unknown }>`select value from kv where key = ${JODI_KEY}`;
    const v = row ? (typeof row.value === "string" ? JSON.parse(row.value) : row.value) : null;
    const data = (v as { data?: JodiStore } | null)?.data;
    return data && Array.isArray(data.files) ? data : null;
  } catch {
    return null;
  }
}

/** The collector's JODI read: refreshes the kept copy when it is a day old, downloading only files that changed. */
export async function loadJodiOil(deps: FeedDeps & { budgetMs?: number } = {}): Promise<FeedView<JodiStore>> {
  const now = deps.now ?? Date.now();
  const sql = deps.sql ?? (await (await import("@/lib/db")).getSql());
  const fetchImpl = deps.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const budget = deps.budgetMs ?? 45_000;
  const year = new Date(now).getUTCFullYear();
  return loadFeed<JodiStore>(
    {
      key: JODI_KEY,
      source: JODI_SOURCE,
      refreshMs: DAY,
      budgetMs: budget,
      read: async () => {
        const deadline = Date.now() + budget;
        const prev = await peekStore(sql);
        const kept = new Map((prev?.files ?? []).map((f) => [f.url, f]));
        const files: KeptFile[] = [];
        const one = async (url: string, kind: "primary" | "secondary"): Promise<JodiTables | null> => {
          const old = kept.get(url);
          const r = await streamJodiFile(fetchImpl, url, kind, old?.lastModified ?? null, deadline);
          if (r?.kind === "same" && old) {
            files.push(old);
            return tablesFromJson(old.tables);
          }
          if (r?.kind === "read") {
            files.push({ url, lastModified: r.lastModified, tables: tablesToJson(r.tables) });
            return r.tables;
          }
          return null;
        };
        let all: JodiTables | null = null;
        for (const kind of ["primary", "secondary"] as const) {
          // The running year's file; early in a year (or before it exists) the closed year's file is read under it.
          const cur = await one(jodiUrl(kind, year, true), kind);
          const months = cur ? Object.values(cur).flatMap((t) => [...(t?.values() ?? [])].flatMap((m) => [...m.keys()])) : [];
          const latest = months.sort().pop() ?? "";
          let past: JodiTables | null = null;
          if (latest < `${year}-04`) past = (await one(jodiUrl(kind, year - 1, false), kind)) ?? (await one(jodiUrl(kind, year - 1, true), kind));
          all = mergeTables(all, mergeTables(past, cur));
        }
        const view = jodiView(all);
        return view ? { view, files } : null;
      },
    },
    { ...deps, sql, fetch: fetchImpl, now },
  );
}

/** A page view's JODI read: the stored copy only, never a download (the collector keeps it fresh). */
export async function peekJodiOil(deps: FeedDeps = {}): Promise<FeedView<JodiOil>> {
  const base: FeedView<JodiOil> = { source: JODI_SOURCE, data: null, readAt: null, note: null, off: null };
  try {
    const sql = deps.sql ?? (await (await import("@/lib/db")).getSql());
    const [row] = await sql<{ value: unknown }>`select value from kv where key = ${JODI_KEY}`;
    const v = (row ? (typeof row.value === "string" ? JSON.parse(row.value) : row.value) : null) as { at?: number; data?: JodiStore; pausedAt?: number; status?: number } | null;
    const now = deps.now ?? Date.now();
    const paused = v?.pausedAt != null && now - v.pausedAt < DAY ? `${JODI_SOURCE} turned a request down (answer ${v.status ?? "refused"}), so the site is not asking it again for a day.` : null;
    if (!v?.data?.view) return { ...base, note: paused ?? "Not read yet: the site's collector downloads the JODI files at most once a day." };
    return { ...base, data: v.data.view, readAt: v.at ? new Date(v.at).toISOString() : null, note: paused };
  } catch {
    return { ...base, note: `${JODI_SOURCE} could not be read from the store just now.` };
  }
}

// ------------------------------------------------------------------ page bundles and the collector step

export type WorldEconomy = { oecd: FeedView<OecdMacro> };
export async function loadWorldEconomy(deps: FeedDeps = {}): Promise<WorldEconomy> {
  return { oecd: await safeFeed(loadOecdMacro(deps), OECD_SOURCE) };
}

export type GlobalCommodities = { portwatch: FeedView<PortWatchView>; jodi: FeedView<JodiOil> };
export async function loadGlobalCommodities(deps: FeedDeps = {}): Promise<GlobalCommodities> {
  const [portwatch, jodi] = await Promise.all([safeFeed(loadPortWatch(deps), PORTWATCH_SOURCE), peekJodiOil(deps)]);
  return { portwatch, jodi };
}

/** Collector step: refreshes the three feeds when due (each asks its host only when its kept copy is stale) and says what they hold. */
export async function collectGlobalMacro(deps: FeedDeps & { budgetMs?: number } = {}): Promise<string> {
  const budget = Math.max(0, deps.budgetMs ?? 45_000);
  if (budget < 5_000) return "global macro skipped: out of time";
  const started = Date.now();
  const [oecd, pw] = await Promise.all([safeFeed(loadOecdMacro(deps), OECD_SOURCE), safeFeed(loadPortWatch(deps), PORTWATCH_SOURCE)]);
  const left = budget - (Date.now() - started);
  const jodi = left >= 8_000 ? await safeFeed(loadJodiOil({ ...deps, budgetMs: Math.min(40_000, left - 2_000) }), JODI_SOURCE) : null;
  const o = oecd.data;
  const parts = [
    `OECD ${o ? `${o.cli.length} leading indicators to ${o.cli[0]?.period ?? "–"}` : "nothing held"}`,
    `PortWatch ${pw.data ? `${pw.data.points.length} chokepoints to ${pw.data.latest}` : "nothing held"}`,
    jodi ? `JODI ${jodi.data ? `to ${jodi.data.view.latestMonth ?? "–"}` : "nothing held"}` : "JODI skipped: out of time",
  ];
  // A feed whose read just failed or is paused shows its kept figures; the run is marked partial, not failed.
  const short = [oecd, pw, jodi].filter((f): f is NonNullable<typeof f> => !!f?.note).map((f) => f.source);
  return `global macro: ${parts.join("; ")}${short.length ? `; partial: ${short.join(", ")} not refreshed` : ""}`;
}

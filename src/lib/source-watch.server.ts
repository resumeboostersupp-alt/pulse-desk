// Runs the source watch: refreshes the connection check (kept 30 minutes), carries each source's history forward,
// reads the collectors' refusal records, lifts a never-ending hold after a week so the source gets one more try, and
// stores the verdict in kv "source-watch" for the page and the daily alarm.
import { checkConnections } from "@/lib/connections.server";
import { CONNECTIONS } from "@/lib/connections";
import { judgeSources, PAUSE_KEYS, readPauses, updateHistory, updatePauseDays, type PauseDays, type SourceHistory, type SourceWatch, type Stored } from "@/lib/source-watch";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const HISTORY_KEY = "source-history";
/** UTC days on which each refusal record was seen set, for the recurring-pause alarm. */
const PAUSE_DAYS_KEY = "source-pause-days";
export const WATCH_KEY = "source-watch";

/**
 * When each reader that the connection check does not probe last stored anything. Limits allow for a long weekend
 * (these readers only work on trading days); short interest comes out twice a month and SEC figures are re-read weekly.
 * The `reader-ok:*` rows are written by stampReader (src/lib/reader-stamp.ts) once a reader has been wired to it; until a
 * reader writes its stamp the row is optional and left out, so it can never raise a false alarm.
 */
// `hosts`: where the store's figures come from. A store whose every host is on the refused-host gate cannot fill until
// the owner clears the gate, so it is listed, not an alarm (actionsgreen, 2026-12-14: three Nasdaq stores alarmed daily).
export const STORES: Array<{ id: string; name: string; limitHours: number; kv?: string; kvLike?: string; kind?: string; optional?: true; hosts?: string[] }> = [
  { id: "halts", name: "Trading halts (Nasdaq Trader)", limitHours: 100, kv: "halts-feed" },
  { id: "analyst-insider", name: "Analyst forecasts and insider trades (Nasdaq)", limitHours: 100, kind: "analyst-insider", hosts: ["api.nasdaq.com"] },
  { id: "options-chains", name: "Option chains (Alpaca, Cboe)", limitHours: 100, kv: "options-chains" },
  // Options round 2 (2026-12-07): the coverage count is rewritten on every pass that reads a chain; the card rows are
  // written once per session after the close. Optional until each has been written once.
  { id: "options-coverage", name: "Option chain coverage and cards (Nasdaq)", limitHours: 100, kv: "options-coverage", optional: true, hosts: ["api.nasdaq.com"] },
  { id: "options-card-day", name: "Options card daily readings (Nasdaq)", limitHours: 100, kind: "options-card-day", optional: true, hosts: ["api.nasdaq.com"] },
  { id: "premarket", name: "The pre-market scan (Alpaca)", limitHours: 100, kv: "premarket-scan" },
  { id: "short-interest", name: "Short interest (FINRA)", limitHours: 20 * 24, kv: "short-interest-index" },
  { id: "sec-facts", name: "Company filings (SEC)", limitHours: 9 * 24, kvLike: "sec-facts:%", optional: true },
  // Rationed readers the connection check never probes. Read only when a page asks, so the limit is a week.
  { id: "nws-cli", name: "Weather Service climate reports (the weather desk's own store)", limitHours: 7 * 24, kv: "reader-ok:nws-cli", optional: true },
  { id: "nyt", name: "New York Times Article Search", limitHours: 7 * 24, kv: "reader-ok:nyt", optional: true },
  { id: "gnews", name: "GNews", limitHours: 7 * 24, kv: "reader-ok:gnews", optional: true },
  { id: "guardian", name: "The Guardian Open Platform", limitHours: 7 * 24, kv: "reader-ok:guardian", optional: true },
  { id: "alpha-vantage", name: "Alpha Vantage", limitHours: 7 * 24, kv: "reader-ok:alpha-vantage", optional: true },
  { id: "sec-efts", name: "SEC EDGAR full-text search", limitHours: 7 * 24, kv: "reader-ok:sec-efts", optional: true },
];

async function storedAges(sql: Sql): Promise<Stored[]> {
  const out: Stored[] = [];
  for (const s of STORES) {
    try {
      const [row] = s.kind
        ? await sql<{ hours: number | null }>`select extract(epoch from (now() - max(made_at))) / 3600 as hours from estimates where kind = ${s.kind}`
        : s.kvLike
          ? await sql<{ hours: number | null }>`select extract(epoch from (now() - max(at))) / 3600 as hours from kv where key like ${s.kvLike}`
          : await sql<{ hours: number | null }>`select extract(epoch from (now() - max(at))) / 3600 as hours from kv where key = ${s.kv ?? ""}`;
      const hours = row?.hours == null ? null : Number(row.hours);
      if (hours == null && s.optional) continue;
      out.push({ id: s.id, name: s.name, hours, limitHours: s.limitHours, ...(s.hosts ? { hosts: s.hosts } : {}) });
    } catch {
      // A store that cannot be read is left out, not reported as stale.
    }
  }
  return out;
}

const HOST_OF = new Map(CONNECTIONS.map((c) => [c.id, c.host]));

export async function runSourceWatch(sql: Sql, now: Date = new Date()): Promise<SourceWatch & { sources: Array<{ id: string; name: string; state: string; status: number | null; since: string; lastOk: string | null }> }> {
  const report = await checkConnections(sql);
  const [kept] = await sql<{ value: unknown }>`select value from kv where key = ${HISTORY_KEY}`;
  const history = updateHistory(kept ? asJson<SourceHistory>(kept.value) : {}, report);
  const rows = await sql<{ key: string; value: unknown; at: string | null }>`select key, value, at::text as at from kv where key = any(${Object.keys(PAUSE_KEYS)}::text[])`;
  const pauses = readPauses(rows.map((r) => ({ ...r, value: asJson<unknown>(r.value) })), now.getTime(), (id) => HOST_OF.get(id));
  const [keptDays] = await sql<{ value: unknown }>`select value from kv where key = ${PAUSE_DAYS_KEY}`;
  const pauseDays = updatePauseDays(keptDays ? asJson<PauseDays>(keptDays.value) ?? {} : {}, pauses, now.getTime());
  const lifted: string[] = [];
  for (const p of pauses) {
    if (!p.retry) continue;
    const field = PAUSE_KEYS[p.key]?.field;
    // A pause kept inside a wider record loses only that field; the rest of the record stays.
    if (field) await sql`update kv set value = value - ${field}::text, at = now() where key = ${p.key}`;
    // A host-keyed record loses only the hosts this hold covers: an accepted refusal (or a host another key filter
    // leaves out) stays written down, so lifting one host's hold never sends a request to a host that refused for good.
    else if (p.hosts?.length) await sql`update kv set value = value - ${p.hosts}::text[], at = now() where key = ${p.key}`;
    else await sql`delete from kv where key = ${p.key}`;
    lifted.push(`${p.source}: the hold from ${p.at.slice(0, 10)} was lifted so the reader gets one more try.`);
  }
  const verdict = judgeSources(history, pauses.filter((p) => !p.retry), now.getTime(), lifted, await storedAges(sql), pauseDays);
  for (const [key, value] of [[HISTORY_KEY, history], [PAUSE_DAYS_KEY, pauseDays], [WATCH_KEY, verdict]] as const) {
    await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  }
  // Each source's state, for ?detail=1. Names, states and times only.
  const sources = report.results.map((r) => ({ id: r.id, name: r.name, state: r.state, status: r.status, since: history[r.id]?.since ?? r.at, lastOk: history[r.id]?.lastOk ?? null }));
  return { ...verdict, sources };
}

/** The last stored verdict, or null. */
export async function loadSourceWatch(sql: Sql): Promise<SourceWatch | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${WATCH_KEY}`;
  return row ? asJson<SourceWatch>(row.value) : null;
}

/** Each source's stored history and when it was last written. Read from the store only; nothing is probed. */
export type SourceHistoryView = { at: string | null; sources: SourceHistory };

export async function loadSourceHistory(sql: Sql): Promise<SourceHistoryView | null> {
  const [row] = await sql<{ value: unknown; at: string | null }>`select value, at::text as at from kv where key = ${HISTORY_KEY}`;
  if (!row) return null;
  const sources = asJson<SourceHistory>(row.value);
  return sources && typeof sources === "object" ? { at: row.at, sources } : null;
}

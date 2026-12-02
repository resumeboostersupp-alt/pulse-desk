// Runs the source watch: refreshes the connection check (kept 30 minutes), carries each source's history forward,
// reads the collectors' refusal records, lifts a never-ending hold after a week so the source gets one more try, and
// stores the verdict in kv "source-watch" for the page and the daily alarm.
import { checkConnections } from "@/lib/connections.server";
import { judgeSources, PAUSE_KEYS, readPauses, updateHistory, type SourceHistory, type SourceWatch } from "@/lib/source-watch";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const HISTORY_KEY = "source-history";
export const WATCH_KEY = "source-watch";

export async function runSourceWatch(sql: Sql, now: Date = new Date()): Promise<SourceWatch> {
  const report = await checkConnections(sql);
  const [kept] = await sql<{ value: unknown }>`select value from kv where key = ${HISTORY_KEY}`;
  const history = updateHistory(kept ? asJson<SourceHistory>(kept.value) : {}, report);
  const rows = await sql<{ key: string; value: unknown; at: string | null }>`select key, value, at::text as at from kv where key = any(${Object.keys(PAUSE_KEYS)}::text[])`;
  const pauses = readPauses(rows.map((r) => ({ ...r, value: asJson<unknown>(r.value) })), now.getTime());
  const lifted: string[] = [];
  for (const p of pauses) {
    if (!p.retry) continue;
    await sql`delete from kv where key = ${p.key}`;
    lifted.push(`${p.source}: the hold from ${p.at.slice(0, 10)} was lifted so the reader gets one more try.`);
  }
  const verdict = judgeSources(history, pauses.filter((p) => !p.retry), now.getTime(), lifted);
  for (const [key, value] of [[HISTORY_KEY, history], [WATCH_KEY, verdict]] as const) {
    await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  }
  return verdict;
}

/** The last stored verdict, or null. */
export async function loadSourceWatch(sql: Sql): Promise<SourceWatch | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${WATCH_KEY}`;
  return row ? asJson<SourceWatch>(row.value) : null;
}

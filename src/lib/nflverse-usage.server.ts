// Player usage from nflverse: the compact per-player summary (latest played week beside the season to date) that the
// usage table shows. The summary is display only; the injury section's game-by-game table (below) is what its
// forward record 2026-12-08-nfl-injury-benefit-forward reads.
//
// Requests: five release files from github.com (snap counts, weekly player statistics, three Next Gen files), at most
// once every 12 hours, streamed and reduced as they arrive. Only the reduced summary is stored (kv key
// "nflverse-usage"; the props page's share under "nflverse-props", the injury section's game-by-game table under
// "nfl-injury-history"); the CSV itself is never stored. A failed read is not tried again for 30 minutes. A 403 or 429
// stops all reads for a day and the last summary stays on screen.
import { NflverseRefused, readNflverseUsage, seasonFor, type FetchLike, type UsageSummary } from "./outside/nflverse-usage.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export type NflverseUsageView = {
  summary: UsageSummary | null;
  /** When the summary on screen was read from nflverse. */
  readAt: string | null;
  note: string | null;
};

type Store = { at?: number; summary?: UsageSummary | null; triedAt?: number; pausedAt?: number; lastError?: string };
const KEY = "nflverse-usage";
/** The props page's share of the same read (week-by-week usage, defense against position), kept apart so the usage table's copy stays small. */
export const PROPS_USAGE_KEY = "nflverse-props";
/** The injury section's share of the same read: every team's usage game by game (outside/nflverse-history.ts). */
export const HISTORY_KEY = "nfl-injury-history";
const HOUR = 3600_000;
export const USAGE_KEEP_MS = 12 * HOUR;
export const USAGE_RETRY_MS = HOUR / 2;
export const USAGE_PAUSE_MS = 24 * HOUR;
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

/** refresh: read again even inside the 12 hours (the pause and the half-hour retry wait still hold); used once when the props page's share has never been stored. */
export type UsageDeps = { sql?: Sql; fetch?: FetchLike; budgetMs?: number; refresh?: boolean };

export async function loadNflverseUsage(now: number = Date.now(), deps: UsageDeps = {}): Promise<NflverseUsageView> {
  const sql = deps.sql ?? (await (await import("@/lib/db")).getSql());
  const [got] = await sql<{ value: unknown }>`select value from kv where key = ${KEY}`;
  const store: Store = got ? asJson<Store>(got.value) ?? {} : {};
  const view = (note: string | null): NflverseUsageView => ({ summary: store.summary ?? null, readAt: store.summary && store.at ? new Date(store.at).toISOString() : null, note });
  if (store.pausedAt != null && now - store.pausedAt < USAGE_PAUSE_MS) return view("GitHub turned a request down, so the site is not asking it again for a day. The figures below are the last ones read.");
  // The injury section's reads (nfl-injury.server.ts) share github.com: its pause holds here too.
  const [inj] = await sql<{ value: unknown }>`select value from kv where key = 'nfl-injury-reserve'`.catch(() => [] as Array<{ value: unknown }>);
  const injPaused = inj ? asJson<{ pausedAt?: number }>(inj.value)?.pausedAt : undefined;
  if (injPaused != null && now - injPaused < USAGE_PAUSE_MS) return view("GitHub turned a request down, so the site is not asking it again for a day. The figures below are the last ones read.");
  if (store.summary && store.at != null && now - store.at < USAGE_KEEP_MS && !deps.refresh) return view(null);
  if (store.triedAt != null && now - store.triedAt < USAGE_RETRY_MS) return view(store.summary ? "The newest files could not be read a little while ago; these are the last figures read." : "The nflverse files could not be read a little while ago. The site will try again within half an hour.");
  let note: string | null = null;
  store.triedAt = now;
  try {
    const season = seasonFor(now);
    // Before a season's first files are posted, the last season's are shown.
    const summary = (await readNflverseUsage(season, deps)) ?? (await readNflverseUsage(season - 1, deps));
    if (summary) {
      const { props, history, ...rest } = summary;
      store.summary = rest;
      if (history) {
        // The injury section's game-by-game table (nfl-injury.server.ts reads it; no request of its own).
        const kept = JSON.stringify({ at: now, history });
        await sql`insert into kv (key, value, at) values (${HISTORY_KEY}, ${kept}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`.catch(() => undefined);
      }
      if (props) {
        const kept = JSON.stringify({ at: now, season: summary.season, week: summary.week, snapWeek: summary.snapWeek, props });
        await sql`insert into kv (key, value, at) values (${PROPS_USAGE_KEY}, ${kept}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`.catch(() => undefined);
      }
      store.at = now;
      delete store.pausedAt;
      delete store.lastError;
    } else note = "nflverse has no player statistics file for this season or the last one.";
  } catch (e) {
    if (e instanceof NflverseRefused) {
      store.pausedAt = now;
      note = "GitHub turned a request down just now, so the site is not asking it again for a day.";
    } else {
      const why = e instanceof Error ? e.message.slice(0, 140) : String(e).slice(0, 140);
      store.lastError = why;
      note = store.summary ? "The newest files could not be read just now; these are the last figures read." : "The nflverse files could not be read just now.";
    }
  }
  await sql`insert into kv (key, value, at) values (${KEY}, ${JSON.stringify(store)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`.catch(() => undefined);
  return view(note);
}

export type PropsUsageView = { usage: import("./outside/nflverse-props.ts").PropsUsage | null; season: number | null; week: number | null; snapWeek: number | null; readAt: string | null };

/** The props page's stored share of the last nflverse read. Reads the site's own store only; asks nothing outside. */
export async function readPropsUsage(sql: Sql): Promise<PropsUsageView> {
  const [got] = await sql<{ value: unknown }>`select value from kv where key = ${PROPS_USAGE_KEY}`;
  const v = got ? asJson<{ at?: number; season?: number; week?: number; snapWeek?: number | null; props?: import("./outside/nflverse-props.ts").PropsUsage }>(got.value) ?? {} : {};
  return { usage: v.props ?? null, season: v.season ?? null, week: v.week ?? null, snapWeek: v.snapWeek ?? null, readAt: v.at ? new Date(v.at).toISOString() : null };
}

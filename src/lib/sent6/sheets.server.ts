// sent6: one read of the New York Fed's survey workbook, the file the site downloads once a day and keeps one sheet of
// (feed:sentiment-sce), to see what the other sheets are. By hand only, behind the cron secret; stores nothing.
import type { Sql } from "../db.ts";
import { FeedRefused, makeGetter } from "../feed-cache.server.ts";
import { storedHold } from "../ingest/stored-pauses.ts";
import { openXlsx } from "../outside/activity-feeds.ts";
import { SCE_URL } from "../sentiment-gauges.server.ts";
import { outlineOf } from "./sheets.ts";

const DAY = 86_400_000;
export async function drySheets(sql: Sql, deps: { fetch?: typeof fetch; now?: number } = {}) {
  const now = deps.now ?? Date.now(), host = new URL(SCE_URL).host;
  const base = { at: new Date(now).toISOString(), host, stored: "nothing (dry read)" };
  // The site's own reader may have been turned down: then this one does not ask either.
  const [kept] = await sql<{ paused: string | null }>`select value->>'pausedAt' as paused from kv where key = 'feed:sentiment-sce'`;
  const paused = kept?.paused != null && now - Number(kept.paused) < DAY, held = deps.fetch ? null : storedHold(host, now);
  if (paused || held) return { ok: false, ...base, note: `not asked: ${host} is paused after a refusal` };
  try {
    const get = makeGetter(deps.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a)), 28_000, Date.now() + 30_000);
    const bytes = await get(SCE_URL, { as: "bytes" });
    const book = bytes instanceof Uint8Array ? await openXlsx(bytes) : null;
    if (!book) return { ok: false, ...base, note: "the workbook could not be read" };
    return { ok: true, ...base, bytes: (bytes as Uint8Array).length, sheets: book.names.map((n) => outlineOf(n, book.rows(n) ?? [])) };
  } catch (e) {
    if (e instanceof FeedRefused) return { ok: false, ...base, refused: e.status, note: `refused ${e.status}: STOP. Not asked again from this route; never another host or client.` };
    return { ok: false, ...base, note: `error: ${String((e as Error)?.message ?? e).slice(0, 160)}` };
  }
}

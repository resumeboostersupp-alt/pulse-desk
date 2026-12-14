// Companies' own newsrooms into the news store (media6, 2026-12-14). Pure.
//
// owneryes' newsroom reader (smalldeals/newsrooms.server.ts) already reads band companies' own release feeds and
// listing pages, robots.txt first, one request at a time per host, a refusal held for good. Until now it kept only the
// items that named a deal phrase (small_deal_leads). media6 keeps every recent item as a stored headline too, so the
// stock's news block and the entity sentiment features see what the company itself announced. No second reader and no
// new request: the same body the deals step already read is parsed once more.
//
// The rows carry the company's ticker as a high-confidence tag ("its own newsroom"), the source id "newsroom" (named in
// NEWSROOM_SOURCE) and lane "press". sentiment-core's outlet table reads source "newsroom" as the company's own voice,
// so these rows are listed under "the company itself" and never counted as media.
import { NEWSROOM_SOURCE, normalise, type NewsRow } from "../news-pipeline.ts";
import type { NewsroomItem } from "../smalldeals/newsrooms.ts";

export { NEWSROOM_SOURCE };

/** Items older than this (by their own day) are not copied: the store is for news, not a backfill. */
export const NEWSROOM_KEEP_DAYS = 14;

/** The stored rows for one newsroom read: recent items, with an https link, tagged with the company's ticker. */
export function newsroomNewsRows(items: readonly NewsroomItem[], symbol: string | null, nowMs: number, days = NEWSROOM_KEEP_DAYS): NewsRow[] {
  const sym = String(symbol ?? "").trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9.-]{0,9}$/.test(sym)) return [];
  const out: NewsRow[] = [];
  for (const i of items) {
    const url = String(i.url ?? "").trim().replace(/^http:\/\//i, "https://");
    if (!/^https:\/\/\S+$/.test(url) || !i.title) continue;
    const t = i.day ? Date.parse(`${i.day}T12:00:00Z`) : NaN;
    // An item with no day of its own cannot be placed in time: left out rather than stamped with the read's time.
    if (!Number.isFinite(t) || nowMs - t > days * 86_400_000 || t > nowMs + 86_400_000) continue;
    const row = normalise({ title: i.title, url, published: new Date(Math.min(t, nowMs)).toISOString(), body: i.summary ?? "", feedTickers: [] }, NEWSROOM_SOURCE, null, nowMs);
    if (!row) continue;
    row.tickers = [sym];
    row.tags = [{ symbol: sym, confidence: "high", how: "its own newsroom" }];
    out.push(row);
  }
  return out;
}

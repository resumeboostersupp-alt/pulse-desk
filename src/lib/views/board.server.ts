// sent3: the subjects with most new outside views (register 2026-12-31-sent3-who-says-what-and-why, "display"), worked out
// twice a day from headlines the site already stores and kept as one kv row (feed:views-board, about 20 KB, written over).
// Store reads only: no outside host. The read asks the database for headlines with a word a view needs, not for all of them.
// Headlines kept for research only (fiscal.ai, Alpaca) are in neither table read here.
import type { Sql } from "../db.ts";
import { coinEntity, companyEntity, MACRO, macroEntity, type AssetClass, type EntityProfile } from "../sentiment-core/relevance.ts";
import { countOnce, ONCE, type Said } from "./once.ts";
import { viewsPart, type Passed, type ViewsPart } from "./part.ts";
import { NEEDS } from "./read.ts";
import { saidOf, type Headline } from "./said.ts";
import { readerResults } from "./reader-results.ts";
import { isOutsideView } from "./types.ts";

const DAY = 86_400_000, HOUR = 3_600_000;
export const BOARD_KEY = "feed:views-board", BOARD_EVERY_MS = 12 * HOUR, BOARD_ROWS = 25;
export type BoardKind = "stock" | "coin" | "commodity" | "currency" | "rates" | "index";
const KIND: Record<AssetClass, BoardKind> = { equity: "stock", crypto: "coin", commodity: "commodity", fx: "currency", rates: "rates", index: "index" };
export type ViewsRow = { kind: BoardKind; symbol: string; name: string; total: number; up: number; down: number; mixed: number; newest: { title: string; url: string; outlet: string; at: string } };
export type ViewsBoard = { at: string; rows: ViewsRow[]; /** Headlines read, and those with an outside view, in 37 days: by source and by kind of subject. */ held: { read: number; views: number; bySource: Record<string, [read: number, views: number]>; byKind: Record<string, [read: number, views: number]> } };
const hostOf = (url: string): string => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } };
type Row = { source: string; url: string; title: string; at: string; tickers: string[] | null; coins: string[] | null };

export async function buildViewsBoard(sql: Sql, now: number, listing: ReadonlyArray<{ symbol: string; name: string }>, names: ReadonlyMap<string, string>, passed: Passed = readerResults.classes): Promise<ViewsBoard> {
  const since = new Date(now - (ONCE.days + ONCE.before) * DAY).toISOString();
  // One after the other, so that the two lists are never held by the database at once.
  const news = await sql<Row>`select source, url, left(title, 240) as title, coalesce(published, fetched)::text as at, tickers, coins from news_items where fetched > ${since}::timestamptz and lane in ('markets', 'crypto', 'regulator') and title ~* ${NEEDS} order by fetched desc limit 12000`;
  const yahoo = await sql<{ symbol: string; url: string; title: string; at: string }>`select substr(k.key, 16) as symbol, i->>'url' as url, left(i->>'title', 240) as title, i->>'date' as at from kv k cross join lateral jsonb_array_elements(case when jsonb_typeof(k.value->'items') = 'array' then k.value->'items' else '[]'::jsonb end) i where k.key like 'sentiment-news:%' and i->>'date' > ${since.slice(0, 10)} and i->>'title' ~* ${NEEDS} limit 30000`;
  const nameOf = new Map(listing.map((l) => [l.symbol.toUpperCase(), l.name])), profiles = new Map<string, EntityProfile | null>();
  const profile = (kind: AssetClass, id: string): EntityProfile | null => {
    const k = `${kind}|${id}`;
    if (!profiles.has(k)) profiles.set(k, kind === "equity" ? (nameOf.has(id) ? companyEntity(id, nameOf.get(id)!) : null) : kind === "crypto" ? coinEntity(id) : macroEntity(id));
    return profiles.get(k)!;
  };
  const macro = Object.keys(MACRO).flatMap((id) => { const e = macroEntity(id); return e ? [e] : []; });
  const said = new Map<string, { e: EntityProfile; id: string; list: Said[] }>(), held: ViewsBoard["held"] = { read: 0, views: 0, bySource: {}, byKind: {} };
  const add = (box: Record<string, [number, number]>, k: string, view: boolean) => { const b = (box[k] ??= [0, 0]); b[0]++; if (view) b[1]++; };
  const take = (e: EntityProfile, id: string, h: Headline) => {
    const x = saidOf(h, e, id);
    if (!x || Date.parse(x.at) > now) return;
    const view = isOutsideView(x.read);
    held.read++; if (view) held.views++;
    add(held.bySource, h.source, view); add(held.byKind, KIND[e.cls], view);
    if (!view) return;
    const key = `${e.cls}|${id}`, s = said.get(key) ?? { e, id, list: [] };
    if (!s.list.some((o) => o.url === h.url)) s.list.push(x);
    said.set(key, s);
  };
  for (const r of news) {
    const h: Headline = { ...r, outlet: names.get(r.source) ?? r.source };
    for (const t of r.tickers ?? []) { const e = profile("equity", t.toUpperCase()); if (e) take(e, t.toUpperCase(), h); }
    for (const c of r.coins ?? []) { const e = profile("crypto", c); if (e) take(e, c, h); }
    for (const e of macro) take(e, e.id, h);
  }
  for (const r of yahoo) { const id = r.symbol.toUpperCase(), e = profile("equity", id); if (e) take(e, id, { ...r, outlet: hostOf(r.url), source: "yahoo-company" }); }
  const rows: ViewsRow[] = [];
  for (const { e, id, list } of said.values()) {
    const p: ViewsPart | null = viewsPart(list, now, passed);
    if (!p?.enough) continue;
    const newest = countOnce(list, now).voices[0];
    rows.push({ kind: KIND[e.cls], symbol: id, name: e.short, total: p.total, up: p.up.n, down: p.down.n, mixed: p.mixed, newest: { title: newest.title, url: newest.url, outlet: newest.outlet, at: newest.at } });
  }
  rows.sort((a, b) => b.total - a.total || a.symbol.localeCompare(b.symbol));
  const kept = (Object.values(KIND) as BoardKind[]).flatMap((k) => rows.filter((r) => r.kind === k).slice(0, BOARD_ROWS));
  return { at: new Date(now).toISOString(), rows: kept.sort((a, b) => b.total - a.total || a.symbol.localeCompare(b.symbol)), held };
}

async function lists(): Promise<{ listing: Array<{ symbol: string; name: string }>; names: ReadonlyMap<string, string> }> {
  const [{ universe }, { cheapUniverse }, { NEWS_SOURCE_NAMES }] = await Promise.all([import("../universe-data.ts"), import("../cheap-universe-data.ts"), import("../news-pipeline.ts")]);
  return { listing: [...cheapUniverse.markets, ...universe.markets].map((m) => ({ symbol: m.s, name: m.n })), names: NEWS_SOURCE_NAMES };
}
/** The collector's step: twice a day, written over. */
export async function keepViewsBoard(sql: Sql, now: number): Promise<{ note: string }> {
  const { listing, names } = await lists(), board = await buildViewsBoard(sql, now, listing, names);
  await sql`insert into kv (key, value, at) values (${BOARD_KEY}, ${JSON.stringify({ at: now, data: board })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return { note: `views board: ${board.held.views} views in ${board.held.read} headlines, ${board.rows.length} subjects` };
}
export async function loadViewsBoard(sql: Sql): Promise<ViewsBoard | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${BOARD_KEY}`;
  const v = (typeof row?.value === "string" ? JSON.parse(row.value) : row?.value) as { data?: ViewsBoard } | undefined;
  return v?.data ?? null;
}
/** /api/jobs?mode=views-check: counts and the kept row's state; no headline. `&go=1` works the board out now and keeps it. */
export async function checkViews(sql: Sql, go: boolean, now: number = Date.now()) {
  const made = go ? await keepViewsBoard(sql, now) : null, b = await loadViewsBoard(sql);
  const [size] = await sql<{ n: number }>`select coalesce(max(length(value::text)), 0)::int as n from kv where key = ${BOARD_KEY}`;
  return { ok: b != null, now: new Date(now).toISOString(), ...(made ?? {}), at: b?.at ?? null, subjects: b?.rows.length ?? 0, byKind: Object.fromEntries((Object.values(KIND) as BoardKind[]).map((k) => [k, b?.rows.filter((r) => r.kind === k).length ?? 0])), held: b?.held ?? null, keptBytes: size.n, passed: Object.entries(readerResults.classes).filter(([, c]) => c.passed).map(([k]) => k) };
}

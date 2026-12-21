// "All stocks under $10", server side (rules and reasons in under10-wide.ts). Store only: NO host is contacted here.
//
//  - advanceWideList: once the day's listing is whole (day-listing.server.ts dayListing, asked with its gap read
//    switched off so it reads the store and nothing else), the list's membership moves one session on and is kept in
//    kv "under10-wide". Only common stocks and ADRs (the listing master's kinds), never a fund, warrant, unit or right.
//  - buildWideView: every member's table row from the same stored parts and the same assembly as a growth card
//    (growth-card.server.ts growthCardsFor), kept in kv "under10-wide-view" so the page reads one row of the store.
//  - Both run inside the "sec figures" collector step (sec-figures.server.ts), which also reads the list's companies
//    from the SEC, after asked-for cards and the registered Under $10 lists' companies, most traded first.
//
// Marketstack is not read here: a stock the day's listing has no close for is simply not on the list that session.
// (Its loaders answer shown:false until their accuracy gate passes; using them for the missing closes is a later step.)
// Nothing is written to a registered record or its inputs, and no forward estimate is written for this list.
import type { Sql } from "./db.ts";
import { WIDE_KEY, WIDE_VIEW_KEY, advanceWide, nasdaqSuffixKind, wideCounts, wideNote, wideRow, type WideQuote, type WideRow, type WideState, type WideView } from "./under10-wide.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

export type WideDeps = {
  /** The session's listing (default: dayListing from the store, gap read off). null = not whole yet. */
  listing?: (day: string) => Promise<{ rows: WideQuote[] | null; note: string | null }>;
  /** What the listing master says each symbol is (default: the stored directory). */
  kinds?: () => Promise<Map<string, { kind: string; etf: boolean; name: string }>>;
};

async function kindsDefault(sql: Sql): Promise<Map<string, { kind: string; etf: boolean; name: string }>> {
  const [{ readDirectory }, { listingSymbol }] = await Promise.all([import("./symbol-master.server.ts"), import("./day-listing.ts")]);
  const out = new Map<string, { kind: string; etf: boolean; name: string }>();
  for (const r of (await readDirectory(sql)).rows) out.set(listingSymbol(r[0]), { kind: r[3], etf: r[4] === 1, name: r[1] });
  return out;
}

async function listingDefault(sql: Sql, day: string, now: Date): Promise<{ rows: WideQuote[] | null; note: string | null }> {
  const { dayListing } = await import("./day-listing.server.ts");
  // The wide list never asks Yahoo for anything: it takes the listing the scans have already kept.
  const l = await dayListing(sql, day, now, { yahooStop: "the wide Under $10 list reads the stored listing only" });
  if (!l.ok || !l.rows) return { rows: null, note: l.note ?? "the day's listing is not whole yet" };
  return { rows: [...l.rows.values()].map((r) => ({ s: r.s, price: r.price, chg: r.chg, vol: r.vol, name: r.name, sec: r.sec, ...(r.chgNote ? { chgNote: r.chgNote } : {}) })), note: null };
}

/** Moves the list on to the newest listed session, when that session's listing is whole and newer than what is kept. */
export async function advanceWideList(sql: Sql, now: Date = new Date(), deps: WideDeps = {}): Promise<{ state: WideState | null; changed: boolean; note: string | null }> {
  const prev = await kvGet<WideState>(sql, WIDE_KEY).catch(() => null);
  const [q] = await sql<{ day: string | null; at: string | null }>`select value->>'day' as day, value->>'at' as at from kv where key = 'day-quotes'`.catch(() => []);
  if (!q?.day) return { state: prev, changed: false, note: prev ? null : "wide list waits for the first day's listing" };
  // Nothing newer than what the list was last built from.
  if (prev && (q.day < prev.day || (q.day === prev.day && (q.at ?? "") <= prev.at))) return { state: prev, changed: false, note: null };
  const listing = await (deps.listing ?? ((day) => listingDefault(sql, day, now)))(q.day);
  // The listing's own reason is not repeated here: its words ("refused", "paused") would read as this step's fault.
  if (!listing.rows) return { state: prev, changed: false, note: `wide list waits for the whole listing of ${q.day}` };
  const kinds = await (deps.kinds ?? (() => kindsDefault(sql)))().catch(() => new Map<string, { kind: string; etf: boolean; name: string }>());
  // Common stocks and ADRs only. A symbol the listing master does not hold is kept (the listing itself only carries
  // stocks on the site's lists or common stocks and ADRs); one it calls a fund or another kind is left out.
  const stockRoot = (root: string) => {
    const k = kinds.get(root);
    return !!k && !k.etf && (k.kind === "s" || k.kind === "a");
  };
  const rows = listing.rows.filter((r) => {
    const k = kinds.get(r.s);
    if (k) return !k.etf && (k.kind === "s" || k.kind === "a");
    return nasdaqSuffixKind(r.s, stockRoot) == null;
  });
  const next = advanceWide(prev, rows, q.day, q.at ?? now.toISOString());
  if (next.changed) await kvSet(sql, WIDE_KEY, next.state);
  return { state: next.state, changed: next.changed, note: next.added.length || next.left.length ? `wide list ${q.day}: ${next.added.length} joined, ${next.left.length} left` : null };
}

const CHUNK = 250;

/** Every member's row, from the store, kept for the page. Stops (and keeps the old view) when `until` passes. */
export async function buildWideView(sql: Sql, state: WideState, nowMs: number = Date.now(), until: number = Infinity, deps: WideDeps = {}): Promise<WideView | null> {
  const { growthCardsFor } = await import("./growth-card.server.ts");
  const kinds = await (deps.kinds ?? (() => kindsDefault(sql)))().catch(() => new Map<string, { kind: string; etf: boolean; name: string }>());
  const symbols = Object.keys(state.members);
  const rows: WideRow[] = [];
  for (let i = 0; i < symbols.length; i += CHUNK) {
    if (Date.now() >= until) return null;
    const part = symbols.slice(i, i + CHUNK);
    const cards = await growthCardsFor(sql, part.map((s) => ({ symbol: s, name: state.members[s].name, close: { close: state.members[s].p, day: state.members[s].day, source: "the day's listing" }, listed: kinds.get(s) ?? null })), { now: nowMs });
    for (const s of part) {
      const c = cards.get(s);
      rows.push(wideRow(s, state.members[s], state, c?.card ?? null, c?.evidenceSettled ?? false));
    }
  }
  rows.sort((a, b) => (b.dv ?? -1) - (a.dv ?? -1) || (a.s < b.s ? -1 : 1));
  const view: WideView = { day: state.day, started: state.started, at: new Date(nowMs).toISOString(), rows, counts: wideCounts(rows) };
  await kvSet(sql, WIDE_VIEW_KEY, view);
  return view;
}

/** The kept view's day, build time and counts, without its rows. */
export async function wideViewHead(sql: Sql): Promise<{ day: string; at: string; counts: WideView["counts"] } | null> {
  const [row] = await sql<{ day: string | null; at: string | null; counts: unknown }>`select value->>'day' as day, value->>'at' as at, value->'counts' as counts from kv where key = ${WIDE_VIEW_KEY}`.catch(() => []);
  return row?.day && row.at && row.counts ? { day: row.day, at: row.at, counts: asJson<WideView["counts"]>(row.counts) } : null;
}

/**
 * The wide list's part of the "sec figures" step, after its reads: rebuild the page's view when the list moved, a
 * company was read this pass, or the view is missing or over six hours old. Returns a line for the run log, or null.
 */
export async function refreshWideView(sql: Sql, state: WideState | null, o: { moved: boolean; read: number; nowMs: number; until: number; deps?: WideDeps }): Promise<string | null> {
  if (!state) return null;
  const head = await wideViewHead(sql);
  const stale = !head || head.day !== state.day || o.nowMs - Date.parse(head.at) > 6 * 3600_000;
  if (!o.moved && !o.read && !stale) return wideNote(head!.counts);
  const view = await buildWideView(sql, state, o.nowMs, o.until, o.deps);
  return view ? wideNote(view.counts) : head ? `${wideNote(head.counts)} (table not rebuilt this pass: out of time)` : "wide list table not built this pass: out of time";
}

/** The page's read: the kept view, or null before the first one. */
export async function loadWideView(sqlIn?: Sql): Promise<WideView | null> {
  const sql = sqlIn ?? (await (await import("./db.ts")).getSql());
  return kvGet<WideView>(sql, WIDE_VIEW_KEY);
}

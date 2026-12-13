// Politics fields from the site's stored exchange lists (`bets`), for pairing the two venues (debugall A5,
// 2026-12-13). The Politics page reads each venue live for its busiest lists, but that live read covers only the
// first 1,200 open Kalshi events of every category and Polymarket's top 40, so the big political events were rarely
// both in hand and "On both exchanges" stayed empty. The collector stores every open market of both venues; pairing
// from that store finds them. A stored price carries the time it was stored, and the page says so. Pure.
import type { Field, Outcome } from "./odds.ts";

export type StoredBetRow = {
  venue: string;
  event_id: string;
  event: string;
  outcome: string;
  price: number | null;
  bid: number | null;
  ask: number | null;
  volume_day: number | null;
  closes_at: string | null;
  seen_at: string | null;
};

/** The stored subjects that count as politics (the same words as bets-board.ts subjectOf). */
export const POLITICS_CATEGORY = "(politic|election|geopolit|world|government)";

const num = (x: unknown): number | null => (x == null || !Number.isFinite(Number(x)) ? null : Number(x));

/** A stored market's chance: the mid of a tight book (at most 10¢ wide), else its last price; null when unpriced. */
function chanceOf(r: StoredBetRow): number | null {
  const bid = num(r.bid);
  const ask = num(r.ask);
  if (bid != null && ask != null && ask >= bid && ask - bid <= 0.1 && ask > 0) return Math.round(((bid + ask) / 2) * 1e4) / 1e4;
  const p = num(r.price);
  return p != null && p > 0 && p < 1 ? p : null;
}

/** One field per stored event: its priced outcomes likeliest first, its day volume, and the newest stored time. */
export function fieldsFromRows(rows: readonly StoredBetRow[], venue: Field["venue"]): Field[] {
  const by = new Map<string, { title: string; volume: number; closes: string | null; at: string | null; outcomes: Outcome[] }>();
  for (const r of rows) {
    const id = String(r.event_id ?? "");
    if (!id) continue;
    const f = by.get(id) ?? { title: String(r.event ?? id), volume: 0, closes: null, at: null, outcomes: [] };
    f.volume += num(r.volume_day) ?? 0;
    const closes = r.closes_at ? String(r.closes_at) : null;
    if (closes && (!f.closes || closes < f.closes)) f.closes = closes;
    const seen = r.seen_at ? new Date(r.seen_at).toISOString() : null;
    if (seen && (!f.at || seen > f.at)) f.at = seen;
    const p = chanceOf(r);
    if (p != null && r.outcome) f.outcomes.push({ name: String(r.outcome), p });
    by.set(id, f);
  }
  const out: Field[] = [];
  for (const [id, f] of by) {
    if (!f.outcomes.length) continue;
    out.push({ venue, id, title: f.title, volume: f.volume, closes: f.closes, outcomes: f.outcomes.sort((a, b) => b.p - a.p), ...(f.at ? { storedAt: f.at } : {}) });
  }
  return out.sort((a, b) => b.volume - a.volume);
}

const titleKey = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** The live fields first, then each stored field whose event (by id, or by title for Polymarket's other ids) is not live. */
export function matchInputs(live: readonly Field[], stored: readonly Field[]): Field[] {
  const ids = new Set(live.map((f) => f.id));
  const titles = new Set(live.map((f) => titleKey(f.title)));
  const out = [...live];
  for (const f of stored) {
    if (ids.has(f.id) || titles.has(titleKey(f.title))) continue;
    ids.add(f.id);
    titles.add(titleKey(f.title));
    out.push(f);
  }
  return out;
}

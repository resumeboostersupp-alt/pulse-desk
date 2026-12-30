// kpm156 (register 2026-12-30-kpm156-outside-chance-reading-places): the places the Kalshi re-reads already have and do not
// use go to listings with an outside chance, the only ones that can be judged against one. No request is added and none is
// made larger than 100 tickers. Off until its switch is on. Pure.
import { PLAN } from "../reading-plan.ts";
import { shutNow, type ShutStore } from "../shut-markets.ts";

/** kv: {on, since}. Absent or on: false = off. */
export const CHANCE_SWITCH_KEY = "bets-chance-reading";
/** `kept`: one of the kept references, asked before listings an outside reading prices. */
export type ChanceListing = { id: string; seenAt: string | null; kept: boolean };

/** The tickers that fill `free` places: kept references first, the longest unread first, none read lately, none known to be over. */
export function chanceFill(listings: readonly ChanceListing[], taken: ReadonlySet<string>, store: ShutStore, free: number, now: number): string[] {
  const age = (l: ChanceListing) => { const t = Date.parse(l.seenAt ?? ""); return Number.isFinite(t) ? now - t : Infinity; };
  const out = new Map<string, ChanceListing>();
  for (const l of listings) {
    if (taken.has(l.id) || !/^[A-Za-z0-9._-]{1,80}$/.test(l.id) || age(l) < PLAN.freshMin * 60_000 || shutNow(store, { venue: "kalshi", id: l.id, seenAt: l.seenAt })) continue;
    if (!out.get(l.id)?.kept) out.set(l.id, l);
  }
  return [...out.values()].sort((a, b) => Number(b.kept) - Number(a.kept) || (age(a) === age(b) ? 0 : age(b) - age(a)) || a.id.localeCompare(b.id)).slice(0, Math.max(0, free)).map((l) => l.id);
}

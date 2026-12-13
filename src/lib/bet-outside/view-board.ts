// The board side of the outside view (betsmedia3 stage B, 2026-12-12): one small stored row per event that has any
// outside evidence, and the pure rules the Kalshi and Polymarket boards sort, filter and count by. Pure: no database.
// Coverage is thin (on 2026-12-12 about 40 of 4,838 open events had a same-question source and 552 had matched
// coverage), so the board's job is to make the covered cards easy to find and to say plainly how many have nothing.
import type { OutsideView } from "./outside-view.ts";
import type { StanceBalance } from "../bet-media/stance.ts";

export type ViewRow = {
  venue: string;
  eventId: string;
  at: string;
  outcomeId: string;
  label: string;
  market: number | null;
  /** The outside-view chance; null when no same-question source prices the outcome. */
  chance: number | null;
  gap: number | null;
  cost: number | null;
  spread: number | null;
  /** Independent same-question sources behind the chance. */
  sources: number;
  proxies: number;
  weight: number;
  verdict: OutsideView["verdict"];
  /** The gap is larger than the cost to act (fee and bid-ask) and than the sources' own spread. */
  beyond: boolean;
  stale: number;
  /** Matched stories in the last 7 days. */
  coverage7: number;
  stanceYes: number;
  stanceNo: number;
  stanceNeutral: number;
  stanceWord: StanceBalance["word"] | "none";
};

/** The stored row for one event, from its outside view and its media reading's 7-day count. Null when there is no outside evidence at all. */
export function rowOf(venue: string, eventId: string, view: OutsideView | undefined, coverage7: number, at: string): ViewRow | null {
  if (!view) return null;
  if (view.n === 0 && view.proxies.length === 0 && coverage7 === 0) return null;
  const m = view.media;
  return { venue, eventId, at, outcomeId: view.outcomeId, label: view.label, market: view.market, chance: view.chance, gap: view.gap, cost: view.cost, spread: view.spread, sources: view.n, proxies: view.proxies.length, weight: view.weight, verdict: view.verdict, beyond: view.beyond, stale: view.stale.length, coverage7, stanceYes: m?.now.yes ?? 0, stanceNo: m?.now.no ?? 0, stanceNeutral: m?.now.neutral ?? 0, stanceWord: m?.word ?? "none" };
}

export const VIEW_SORTS = ["default", "gap", "outside", "sources", "media", "coverage"] as const;
export type ViewSort = (typeof VIEW_SORTS)[number];
export const SORT_WORD: Record<ViewSort, string> = { default: "Money on the table, then most traded", gap: "Largest gap to the market", outside: "Outside view, highest chance", sources: "Most outside sources", media: "Strongest media lean", coverage: "Most coverage, 7 days" };
export type ViewFilter = { view?: boolean; media?: boolean; beyond?: boolean };

const hasView = (r: ViewRow | undefined) => !!r && r.chance != null && r.sources > 0;
const hasMedia = (r: ViewRow | undefined) => !!r && r.coverage7 > 0;
/** How far the counted stance leans one way: |yes - no|, zero when the balance is thin or the rules are under their bar. */
const lean = (r: ViewRow | undefined) => (!r || r.stanceWord === "thin" || r.stanceWord === "unclear" || r.stanceWord === "none" ? 0 : Math.abs(r.stanceYes - r.stanceNo));

export function passes(r: ViewRow | undefined, f: ViewFilter): boolean {
  if (f.view && !hasView(r)) return false;
  if (f.media && !hasMedia(r)) return false;
  if (f.beyond && !(r && r.beyond)) return false;
  return true;
}

/**
 * The cards in board order. "default" keeps the order given. Every other sort puts the cards that HAVE the figure
 * first, largest first, and keeps the given order among ties and among the cards without it (a stable sort), so a
 * card with nothing is never ranked above one with something.
 */
export function sortCards<T extends { key: string }>(cards: readonly T[], rows: ReadonlyMap<string, ViewRow>, sort: ViewSort): T[] {
  if (sort === "default") return [...cards];
  const score = (c: T): number | null => {
    const r = rows.get(c.key);
    if (!r) return null;
    if (sort === "gap") return hasView(r) && r.gap != null ? Math.abs(r.gap) : null;
    if (sort === "outside") return hasView(r) ? r.chance : null;
    if (sort === "sources") return r.sources > 0 ? r.sources + Math.min(0.9, r.weight / 10) : null;
    if (sort === "media") return lean(r) > 0 ? lean(r) + Math.min(0.9, r.coverage7 / 1000) : null;
    return r.coverage7 > 0 ? r.coverage7 : null;
  };
  return cards.map((c, i) => ({ c, i, s: score(c) })).sort((a, b) => (a.s == null ? (b.s == null ? a.i - b.i : 1) : b.s == null ? -1 : b.s - a.s || a.i - b.i)).map((x) => x.c);
}

export type BoardViewSummary = {
  /** Open events in scope (the exchange and subject chosen), before the three evidence filters. */
  events: number;
  withView: number;
  withMedia: number;
  /** Either: a same-question source, a proxy, or coverage. */
  withAny: number;
  /** No same-question source, no proxy and no matched coverage. */
  none: number;
  beyond: number;
  byVerdict: { agree: number; higher: number; lower: number; disagree: number };
  proxyOnly: number;
  leansYes: number;
  leansNo: number;
  /** The mean absolute gap over the cards with an outside view, in chance units. */
  meanGap: number | null;
  /** When the stored rows were last written; null when the step has not run. */
  at: string | null;
  line: string;
};

export function summarise(keys: readonly string[], rows: ReadonlyMap<string, ViewRow>): BoardViewSummary {
  const s: BoardViewSummary = { events: keys.length, withView: 0, withMedia: 0, withAny: 0, none: 0, beyond: 0, byVerdict: { agree: 0, higher: 0, lower: 0, disagree: 0 }, proxyOnly: 0, leansYes: 0, leansNo: 0, meanGap: null, at: null, line: "" };
  let gaps = 0;
  for (const k of keys) {
    const r = rows.get(k);
    if (!r) {
      s.none++;
      continue;
    }
    s.withAny++;
    if (!s.at || r.at > s.at) s.at = r.at;
    if (hasMedia(r)) s.withMedia++;
    if (r.stanceWord === "leans yes") s.leansYes++;
    if (r.stanceWord === "leans no") s.leansNo++;
    if (hasView(r)) {
      s.withView++;
      if (r.gap != null) gaps += Math.abs(r.gap);
      if (r.verdict !== "thin") s.byVerdict[r.verdict]++;
      if (r.beyond) s.beyond++;
    } else if (r.proxies > 0) s.proxyOnly++;
  }
  s.meanGap = s.withView ? Math.round((gaps / s.withView) * 10000) / 10000 : null;
  const n = (x: number) => x.toLocaleString("en-US");
  const of = (x: number, word: string, words: string) => `${n(x)} ${x === 1 ? word : words}`;
  s.line = !rows.size
    ? `No outside-view record is stored yet for these ${n(s.events)} events: it is written by the next bets run.`
    : `Of ${of(s.events, "open event", "open events")}, ${n(s.none)} ${s.none === 1 ? "has" : "have"} no outside evidence at all. ${of(s.withView, "has", "have")} an outside view (another venue or a stored forecast prices the same outcome): ${n(s.byVerdict.agree)} agree with the market, ${n(s.byVerdict.higher)} lean higher, ${n(s.byVerdict.lower)} lean lower, ${n(s.byVerdict.disagree)} ${s.byVerdict.disagree === 1 ? "has" : "have"} sources that disagree with each other${s.withView - s.byVerdict.agree - s.byVerdict.higher - s.byVerdict.lower - s.byVerdict.disagree > 0 ? `, ${n(s.withView - s.byVerdict.agree - s.byVerdict.higher - s.byVerdict.lower - s.byVerdict.disagree)} too thin to call` : ""}. ${n(s.beyond)} ${s.beyond === 1 ? "gap is" : "gaps are"} larger than fees and spread (untested). ${of(s.withMedia, "has", "have")} matched media coverage in the last 7 days: ${n(s.leansYes)} lean yes, ${n(s.leansNo)} lean no, the rest mixed, thin or reporting only.${s.proxyOnly ? ` ${of(s.proxyOnly, "has", "have")} only a related question elsewhere (a proxy, not counted).` : ""}`;
  return s;
}

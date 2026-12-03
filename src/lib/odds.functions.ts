import { cardReads } from "@/lib/card-reads";
import { createServerFn } from "@tanstack/react-start";
import { eventKey } from "@/lib/feed-math";
import { impliedMiddle, matchFields, type CardReadFull, type Field, type FieldMatch, type Outcome } from "@/lib/odds";
import { crowdPick, ourPick, type CrowdPick, type OurPick, type PickOutcome } from "@/lib/econ-pick";

export type { CardReadFull, Field, FieldMatch, Outcome } from "@/lib/odds";

type RawRead = { id: string; source: string; url: string; label: string; value: string; asOf: string; detail?: string; chance?: number; chanceFor?: string; method?: string };

/** The card's short list of reads, each with the note, chance and method its source gave. Display only: the list and its order are cardReads' own. */
function fullReads(reads: RawRead[]): CardReadFull[] {
  return cardReads(reads).map((card) => {
    const raw = reads.find((r) => r && r.id === card.id && typeof r.label === "string" && r.label.trim().slice(0, 120) === card.label);
    if (!raw) return card;
    const out: CardReadFull = { ...card };
    if (typeof raw.detail === "string" && raw.detail.trim()) out.detail = raw.detail.trim().slice(0, 600);
    if (typeof raw.chance === "number" && raw.chance >= 0 && raw.chance <= 1 && typeof raw.chanceFor === "string" && raw.chanceFor.trim()) {
      out.chance = raw.chance;
      out.chanceFor = raw.chanceFor.trim().slice(0, 120);
    }
    if (typeof raw.method === "string" && raw.method.trim()) out.method = raw.method.trim().slice(0, 900);
    return out;
  });
}

export type EconRow = { label: string; crowd: number; ticker: string; closes: string | null; /** The outside source's chance for this row, when one speaks on it. */ ours: number | null };
export type EconEvent = {
  id: string;
  series: string;
  title: string;
  /** When the number comes out: the moment the contracts close. */
  when: string | null;
  /** For a ladder of "above X" contracts, the value the crowd puts even money on. */
  middle: number | null;
  /** For a set of either-or contracts, the crowd's favorite. */
  favorite: string | null;
  volume: number;
  rows: EconRow[];
  /** What the prices favour, and what this site picks (an outside source's call, or the crowd's when none speaks). */
  crowdPick: CrowdPick | null;
  ourPick: OurPick | null;
  /** Up to four outside figures about this release, for the card. */
  reads: CardReadFull[];
};

type KMarket = { ticker?: string; yes_sub_title?: string; title?: string; yes_bid_dollars?: string; yes_ask_dollars?: string; last_price_dollars?: string; volume_fp?: string; volume_24h_fp?: string; close_time?: string; strike_type?: string | null; floor_strike?: number | null; rules_primary?: string; rules_secondary?: string };
type KEvent = { event_ticker?: string; series_ticker?: string; title?: string; sub_title?: string; category?: string; markets?: KMarket[] };

const KALSHI = "https://api.elections.kalshi.com/trade-api/v2";
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** One request at a time, with a pause. The exchange answers 429 above a modest rate. */
export async function kalshi(path: string): Promise<unknown> {
  // Every request to Kalshi from this site takes its turn in one queue, and a refusal is not retried: the exchange
  // is left alone until the cooling-off time has passed.
  const { hostTurn, noteRefusal, refusedSince, hostOf } = await import("@/lib/bets-guard");
  const url = `${KALSHI}${path}`;
  if (refusedSince(hostOf(url)) != null) throw new Error("Kalshi is cooling off after a refusal");
  if (!(await hostTurn(url, 8000))) throw new Error("Kalshi queue is full");
  const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" }, signal: AbortSignal.timeout(15000) });
  if (res.status === 429 || res.status === 403) noteRefusal(hostOf(url));
  if (!res.ok) throw new Error(`Kalshi ${res.status}`);
  return res.json();
}

/** Middle of a tight quote, else the last trade. null when neither is usable. */
function priceOf(m: KMarket): number | null {
  const bid = Number(m.yes_bid_dollars);
  const ask = Number(m.yes_ask_dollars);
  if (Number.isFinite(bid) && Number.isFinite(ask) && ask >= bid && ask > 0 && ask - bid <= 0.1) return (bid + ask) / 2;
  return null;
}

// Monthly and weekly US releases, the Fed, and two prices people feel directly.
const ECON_SERIES = ["KXFEDDECISION", "KXCPIYOY", "KXCPI", "KXCPICOREYOY", "KXU3", "KXPAYROLLS", "KXGDP", "KXPCECORE", "KXFRM", "KXAAAGASW"];

/** What the outside sources say about one release, asked the same way the exchange tabs ask. Never throws. */
async function econReads(question: { title: string; closesAt: string | null; rules: string; outcomes: Array<{ label: string; price: number | null }>; venue?: string; category?: string }) {
  try {
    const [{ READERS }, { readersFor }, { outsideMemo, withFetchMemo }] = await Promise.all([import("@/lib/outside/readers"), import("@/lib/outside-prefilter"), import("@/lib/fetch-memo")]);
    const q = { ...question, venue: question.venue ?? "kalshi", category: question.category ?? "Economics" };
    const now = Date.now();
    const capped = <T,>(p: Promise<T>, fallback: T) => Promise.race([p.catch(() => fallback), new Promise<T>((resolve) => setTimeout(() => resolve(fallback), 10000))]);
    const settled = await withFetchMemo(outsideMemo, () => Promise.all(readersFor(READERS, q).map((reader) => capped(reader(q, now), []))));
    return settled.flatMap((r) => (Array.isArray(r) ? r : []));
  } catch {
    return [];
  }
}

let econCache: { at: number; rows: EconEvent[] } | null = null;

export const loadEconomy = createServerFn({ method: "GET" }).handler(async (): Promise<EconEvent[]> => {
  if (econCache && Date.now() - econCache.at < 15 * 60 * 1000) return econCache.rows;
  const out: EconEvent[] = [];
  for (const series of ECON_SERIES) {
    try {
      const data = (await kalshi(`/events?status=open&with_nested_markets=true&limit=10&series_ticker=${series}`)) as { events?: KEvent[] };
      const soonest = (data.events ?? []).filter((e) => e.event_ticker && e.markets?.length).sort((a, b) => eventKey(a.event_ticker!) - eventKey(b.event_ticker!))[0];
      if (!soonest) continue;
      const priced = (soonest.markets ?? []).map((m) => ({ m, p: priceOf(m) })).filter((x): x is { m: KMarket; p: number } => x.p != null && !!x.m.ticker);
      if (!priced.length) continue;
      const ladder = priced.length >= 3 && priced.every((x) => x.m.strike_type === "greater" && x.m.floor_strike != null);
      const middle = ladder ? impliedMiddle(priced.map((x) => ({ strike: x.m.floor_strike!, p: x.p }))) : null;
      const ordered = ladder ? [...priced].sort((a, b) => a.m.floor_strike! - b.m.floor_strike!) : [...priced].sort((a, b) => b.p - a.p);
      // A ladder is shown around its crossing; a set of choices from the favorite down.
      let start = 0;
      if (ladder) {
        const cross = ordered.findIndex((x) => x.p < 0.5);
        start = Math.max(0, Math.min((cross < 0 ? ordered.length : cross) - 2, ordered.length - 5));
      }
      const label = (m: KMarket) => (m.yes_sub_title || m.title || "Contract").replace(/\*\*/g, "");
      const title = `${soonest.title ?? series}${soonest.sub_title && !String(soonest.title).includes(soonest.sub_title) ? ` (${soonest.sub_title})` : ""}`;
      const when = priced.map((x) => x.m.close_time).filter((t): t is string => !!t).sort()[0] ?? null;
      const outcomes: PickOutcome[] = ordered.slice(0, 40).map((x) => ({ label: label(x.m), crowd: x.p, ticker: x.m.ticker!, strike: ladder ? x.m.floor_strike! : null }));
      const rules = [priced[0].m.rules_primary, priced[0].m.rules_secondary].filter((x) => typeof x === "string" && x).join(" ").slice(0, 1500);
      const outside = await econReads({ title, closesAt: when, rules, outcomes: outcomes.map((o) => ({ label: o.label, price: o.crowd })) });
      // The site's own frozen models for the two weekly questions come first, so the card leads with our forecast.
      const { modelReads } = await import("@/lib/econ-models.server");
      const own = await modelReads(series, ordered.slice(0, 40).map((x) => ({ label: label(x.m), level: x.m.floor_strike ?? null })), when, Date.now());
      const reads = [...own, ...outside];
      const ours = ourPick(ladder, outcomes, reads);
      out.push({
        id: soonest.event_ticker!,
        series,
        title,
        when,
        middle,
        favorite: ladder ? null : label(ordered[0].m),
        volume: (soonest.markets ?? []).reduce((sum, m) => sum + (Number(m.volume_fp) || 0), 0),
        rows: ordered.slice(start, start + 5).map((x) => ({ label: label(x.m), crowd: x.p, ticker: x.m.ticker!, closes: x.m.close_time ?? null, ours: ours?.byTicker[x.m.ticker!] ?? null })),
        crowdPick: crowdPick(ladder, outcomes),
        ourPick: ours,
        reads: fullReads(reads),
      });
    } catch { /* one series can fail or not exist */ }
  }
  out.sort((a, b) => (a.when ?? "9").localeCompare(b.when ?? "9"));
  if (out.length) econCache = { at: Date.now(), rows: out };
  return out;
});

export type Politics = { kalshi: Field[]; poly: Field[]; matches: FieldMatch[] };

async function kalshiPolitics(): Promise<Field[]> {
  const events: KEvent[] = [];
  let cursor = "";
  // The listing cannot be filtered by subject, so a few pages are read and sorted here.
  for (let page = 0; page < 6; page++) {
    const data = (await kalshi(`/events?status=open&with_nested_markets=true&limit=200${cursor ? `&cursor=${cursor}` : ""}`)) as { events?: KEvent[]; cursor?: string };
    events.push(...(data.events ?? []).filter((e) => e.category === "Politics" || e.category === "Elections" || e.category === "World"));
    cursor = data.cursor ?? "";
    if (!cursor) break;
  }
  const fields: Field[] = [];
  for (const event of events) {
    const outcomes: Outcome[] = [];
    for (const m of event.markets ?? []) {
      const p = priceOf(m);
      if (p == null || !m.ticker) continue;
      outcomes.push({ name: (m.yes_sub_title || m.title || "Yes").replace(/\*\*/g, ""), p, ticker: m.ticker });
    }
    const first = (event.markets ?? [])[0];
    if (!outcomes.length || !event.event_ticker) continue;
    fields.push({
      venue: "Kalshi",
      id: event.event_ticker,
      title: event.title ?? event.event_ticker,
      volume: (event.markets ?? []).reduce((sum, m) => sum + (Number(m.volume_24h_fp) || 0), 0),
      closes: (event.markets ?? []).map((m) => m.close_time).filter((t): t is string => !!t).sort()[0] ?? null,
      outcomes: outcomes.sort((a, b) => b.p - a.p),
      rules: [first?.rules_primary, first?.rules_secondary].filter((x) => typeof x === "string" && x).join(" ").slice(0, 1500),
    });
  }
  return fields.sort((a, b) => b.volume - a.volume);
}

type PolyMarket = { groupItemTitle?: string; question?: string; outcomePrices?: string; bestBid?: number; bestAsk?: number; closed?: boolean; active?: boolean };
type PolyEvent = { id?: string; slug?: string; title?: string; volume24hr?: number; endDate?: string; markets?: PolyMarket[] };

async function polyPolitics(): Promise<Field[]> {
  const res = await fetch("https://gamma-api.polymarket.com/events?closed=false&tag_slug=politics&order=volume24hr&ascending=false&limit=40", {
    headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`Polymarket ${res.status}`);
  const fields: Field[] = [];
  for (const event of (await res.json()) as PolyEvent[]) {
    const outcomes: Outcome[] = [];
    for (const m of event.markets ?? []) {
      if (m.closed) continue;
      let p: number | null = null;
      if (typeof m.bestBid === "number" && typeof m.bestAsk === "number" && m.bestAsk >= m.bestBid && m.bestAsk - m.bestBid <= 0.1) p = (m.bestBid + m.bestAsk) / 2;
      else {
        try {
          const first = Number((JSON.parse(m.outcomePrices ?? "[]") as string[])[0]);
          if (Number.isFinite(first)) p = first;
        } catch { /* no price */ }
      }
      if (p == null || p <= 0) continue;
      outcomes.push({ name: m.groupItemTitle || m.question || "Yes", p });
    }
    if (!outcomes.length) continue;
    fields.push({ venue: "Polymarket", id: String(event.slug ?? event.id ?? event.title), title: event.title ?? "Market", volume: event.volume24hr ?? 0, closes: event.endDate ?? null, outcomes: outcomes.sort((a, b) => b.p - a.p) });
  }
  return fields;
}

let politicsCache: { at: number; data: Politics } | null = null;

export const loadPolitics = createServerFn({ method: "GET" }).handler(async (): Promise<Politics> => {
  if (politicsCache && Date.now() - politicsCache.at < 20 * 60 * 1000) return politicsCache.data;
  const [kalshiAll, polyAll] = await Promise.all([kalshiPolitics().catch(() => [] as Field[]), polyPolitics().catch(() => [] as Field[])]);
  // Matching looks at every event; the page then shows the busiest few from each venue.
  const matches = matchFields(kalshiAll, polyAll).slice(0, 8);
  const trim = (field: Field): Field => ({ ...field, rules: undefined, outcomes: field.outcomes.slice(0, 5) });
  // Each shown question gets the crowd's pick and ours. All of them are asked at once and the whole round is given
  // twenty seconds: a question whose sources have not answered by then shows the crowd's pick as ours.
  const picked = async (field: Field): Promise<Field> => {
    const outcomes: PickOutcome[] = field.outcomes.slice(0, 40).map((o) => ({ label: o.name, crowd: o.p, ticker: o.ticker ?? o.name, strike: null }));
    const crowd = crowdPick(false, outcomes);
    const fill = (reads: Awaited<ReturnType<typeof econReads>>): Field => {
      const ours = ourPick(false, outcomes, reads);
      return {
        ...trim(field),
        reads: fullReads(reads),
        crowdPick: crowd && crowd.kind === "favorite" ? { label: crowd.label, chance: crowd.chance } : null,
        ourPick: ours && ours.label != null && ours.chance != null ? { label: ours.label, chance: ours.chance, basis: ours.basis, source: ours.source, url: ours.url, agrees: ours.agrees, partial: ours.partial, byTicker: ours.byTicker } : null,
      };
    };
    const reads = await Promise.race([
      econReads({ title: field.title, closesAt: field.closes, rules: field.rules ?? "", outcomes: outcomes.map((o) => ({ label: o.label, price: o.crowd })), venue: field.venue.toLowerCase(), category: "Politics" }),
      new Promise<never[]>((resolve) => setTimeout(() => resolve([]), 20000)),
    ]);
    return fill(reads);
  };
  const [kalshiShown, polyShown] = await Promise.all([Promise.all(kalshiAll.slice(0, 12).map(picked)), Promise.all(polyAll.slice(0, 12).map(picked))]);
  const data: Politics = {
    kalshi: kalshiShown,
    poly: polyShown,
    matches: matches.map((match) => ({ kalshi: trim(match.kalshi), poly: trim(match.poly), shared: match.shared.slice(0, 6) })),
  };
  if (kalshiAll.length || polyAll.length) politicsCache = { at: Date.now(), data };
  return data;
});

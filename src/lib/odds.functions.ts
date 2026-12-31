import { cardReads } from "@/lib/card-reads";
import { createServerFn } from "@tanstack/react-start";
import { eventKey } from "@/lib/feed-math";
import { impliedMiddle, matchFields, polyFieldOutcomes, withCursor, type CardReadFull, type Field, type FieldMatch, type Outcome, type PolyFieldMarket } from "@/lib/odds";
import { matchInputs } from "@/lib/politics-stored";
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

/** How long a complete read is kept, and how long one with a part that failed is kept before it is tried again (audit H3). */
const FULL_KEEP_MS = 15 * 60 * 1000;
const PARTIAL_KEEP_MS = 60 * 1000;
/** The longest the whole Economy read may take; a series not done by then counts as not read (audit H7). */
const ECON_READ_MS = 25000;
export type EconEvent = {
  id: string;
  series: string;
  title: string;
  /** When the number comes out: the moment the contracts close. */
  when: string | null;
  /** For a ladder of "above X" contracts, the value the crowd puts even money on. */
  middle: number | null;
  /**
   * True for a ladder of "above X" contracts: several can come true, and the card's pick is the middle, not one row.
   * The collector writes this beside each row so the pick record never scores a ladder's surest rung (audit C4).
   */
  ladder: boolean;
  /** When this site read the prices from Kalshi (ISO). A kept copy keeps its first read time (audit H4). */
  readAt: string;
  /** For a set of either-or contracts, the crowd's favorite. */
  favorite: string | null;
  /** charts-d: for a ladder, every priced rung as [strike, crowd chance of "above"], for the cumulative curve. Older kept copies lack it. */
  curve?: Array<[number, number]> | null;
  volume: number;
  rows: EconRow[];
  /** What the prices favour, and what this site picks (an outside source's call, or the crowd's when none speaks). */
  crowdPick: CrowdPick | null;
  ourPick: OurPick | null;
  /** Up to four outside figures about this release, for the card. */
  reads: CardReadFull[];
};

export type KMarket = { ticker?: string; yes_sub_title?: string; title?: string; yes_bid_dollars?: string; yes_ask_dollars?: string; last_price_dollars?: string; volume_fp?: string; volume_24h_fp?: string; close_time?: string; strike_type?: string | null; floor_strike?: number | null; rules_primary?: string; rules_secondary?: string };
export type KEvent = { event_ticker?: string; series_ticker?: string; title?: string; sub_title?: string; category?: string; mutually_exclusive?: boolean; markets?: KMarket[] };

const KALSHI = "https://api.elections.kalshi.com/trade-api/v2";
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** One request at a time, with a pause. The exchange answers 429 above a modest rate. */
export async function kalshi(path: string, share: "grading" | "other" = "other", caller?: import("@/lib/exchange-pacer").Caller): Promise<unknown> {
  // Every request to Kalshi from this site takes its turn in one queue, and a refusal is not retried: the exchange
  // is left alone until the cooling-off time has passed.
  // The pause after a refusal is what Kalshi asks for in Retry-After, else the cooling-off time (bets-guard).
  const { hostTurn, noteRefused, pausedFor } = await import("@/lib/bets-guard");
  const url = `${KALSHI}${path}`;
  if (pausedFor(url)) throw new Error("Kalshi is cooling off after a refusal");
  // audit13: a settlement read names its share ("grading"), so the pacer's counts say what the requests were for.
  // audit22: a caller that names itself is counted by caller too (exchange-pacer.ts CALLERS).
  if (!(await hostTurn(url, 8000, share, caller))) throw new Error("Kalshi queue is full");
  const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" }, signal: AbortSignal.timeout(15000) });
  // audit27: the refusal is written down with its caller too (refusedByCaller), as bets-guard's own send() does.
  noteRefused(url, res.status, res.headers.get("retry-after"), share, Date.now(), caller);
  if (!res.ok) throw new Error(`Kalshi ${res.status}`);
  return res.json();
}

/** Middle of a tight quote (spread of ten cents or less). null otherwise: the last trade is not used here. */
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


/** The soonest of a series' listed events that has contracts (the one its card is built from). */
const soonestOf = (events: KEvent[] | undefined) => (events ?? []).filter((e) => e.event_ticker && e.markets?.length).sort((a, b) => eventKey(a.event_ticker!) - eventKey(b.event_ticker!))[0];

/**
 * One series' soonest event as a card, or null when it has none priced. Throws when Kalshi did not answer. audit19:
 * `keep` receives the listed soonest event, so the next refreshes read its prices in one batch (audit19/econ-kept.ts).
 */
async function econSeries(series: string, readAt: string, keep?: (soonest: KEvent | undefined) => void): Promise<EconEvent | null> {
  const data = (await kalshi(`/events?status=open&with_nested_markets=true&limit=10&series_ticker=${series}`)) as { events?: KEvent[] };
  const soonest = soonestOf(data.events);
  keep?.(soonest);
  if (!soonest) return null;
  return econCard(series, soonest, readAt);
}

/** The card for a series' soonest event, from its contracts as Kalshi priced them (listed or batched). */
async function econCard(series: string, soonest: KEvent, readAt: string): Promise<EconEvent | null> {
  const priced = (soonest.markets ?? []).map((m) => ({ m, p: priceOf(m) })).filter((x): x is { m: KMarket; p: number } => x.p != null && !!x.m.ticker);
  if (!priced.length) return null;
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
  // The site's own frozen models for the two weekly questions come first, so the card leads with our forecast.
  // The outside sources and the models are read at the same time.
  const [outside, own] = await Promise.all([
    econReads({ title, closesAt: when, rules, outcomes: outcomes.map((o) => ({ label: o.label, price: o.crowd })) }),
    import("@/lib/econ-models.server").then(({ modelReads }) => modelReads(series, ordered.slice(0, 40).map((x) => ({ label: label(x.m), level: x.m.floor_strike ?? null })), when, Date.now())),
  ]);
  const reads = [...own, ...outside];
  const ours = ourPick(ladder, outcomes, reads);
  return {
    id: soonest.event_ticker!,
    series,
    title,
    when,
    middle,
    ladder,
    readAt,
    favorite: ladder ? null : label(ordered[0].m),
    curve: ladder ? ordered.map((x): [number, number] => [x.m.floor_strike!, x.p]) : null,
    volume: (soonest.markets ?? []).reduce((sum, m) => sum + (Number(m.volume_fp) || 0), 0),
    rows: ordered.slice(start, start + 5).map((x) => ({ label: label(x.m), crowd: x.p, ticker: x.m.ticker!, closes: x.m.close_time ?? null, ours: ours?.byTicker[x.m.ticker!] ?? null })),
    crowdPick: crowdPick(ladder, outcomes),
    ourPick: ours,
    reads: fullReads(reads),
  };
}

/**
 * The economy board from its stored copy (stored-answer.server.ts, latency round 2026-12-07; about 4 s inline). Each
 * event keeps its own read time; the copy carries Kalshi's prices, so it is never served past the fifteen minutes (one
 * minute after a partial read) the in-memory copy was kept before.
 */
let lastEconFailed = 0;
export const economyAnswer = {
  name: "economy",
  refreshMs: FULL_KEEP_MS,
  priced: true,
  compute: () => readEconomy(),
  keep: (rows: EconEvent[]) => rows.length > 0,
  // Read right after readEconomy on the same server: whether a series failed or ran out of time in that read.
  refreshFor: () => (lastEconFailed ? PARTIAL_KEEP_MS : FULL_KEEP_MS),
};

export const loadEconomy = createServerFn({ method: "GET" }).handler(async (): Promise<EconEvent[]> => {
  const { storedAnswer } = await import("@/lib/stored-answer.server");
  return storedAnswer(economyAnswer);
});

async function readEconomy(): Promise<EconEvent[]> {
  const readAt = new Date().toISOString();
  const nowMs = Date.parse(readAt);
  // audit19: each series' soonest event is kept (one kv row) and the kept contracts' prices are read in one batch;
  // a series whose copy is due (audit19/econ-kept.ts relistDue), or that the batch did not fully answer, is listed as
  // before. Without the store every series is listed, as before.
  const { ECON_KEPT_KEY, batchPaths, eventFromBatch, keepFrom, relistDue, reviveKept } = await import("@/lib/audit19/econ-kept");
  const sql = await import("@/lib/db").then((m) => m.getSql()).catch(() => null);
  let kept = reviveKept(null);
  if (sql) {
    try {
      const [row] = await sql<{ value: unknown }>`select value from kv where key = ${ECON_KEPT_KEY}`;
      kept = reviveKept(typeof row?.value === "string" ? JSON.parse(row.value) : row?.value);
    } catch { /* every series is listed */ }
  }
  const keptBefore = JSON.stringify(kept);
  const batched = ECON_SERIES.filter((series) => !relistDue(kept[series], nowMs));
  const byTicker = new Map<string, KMarket>();
  try {
    for (const path of batchPaths(batched.flatMap((series) => kept[series].tickers))) {
      const data = (await kalshi(path)) as { markets?: KMarket[] };
      for (const m of data.markets ?? []) if (m?.ticker) byTicker.set(m.ticker, m);
    }
  } catch {
    // The batch failed (a refusal, a full queue): its series are listed below, as before.
    byTicker.clear();
  }
  const keepAs = (series: string) => (soonest: KEvent | undefined) => {
    const k = soonest ? keepFrom(soonest, nowMs) : null;
    if (k) kept[series] = k;
    else delete kept[series];
  };
  const read = (series: string): Promise<EconEvent | null> => {
    const event = batched.includes(series) ? eventFromBatch(kept[series], byTicker) : null;
    return event ? econCard(series, event, readAt) : econSeries(series, readAt, keepAs(series));
  };
  // Every series at once (audit H7): Kalshi's own queue paces the requests, and the whole read is capped so a slow
  // source cannot make the page wait. A series that failed or ran out of time is left out of this read.
  let failed = 0;
  const timeout = Symbol("timeout");
  const settled = await Promise.all(
    ECON_SERIES.map(async (series) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const got = await Promise.race([read(series), new Promise<typeof timeout>((resolve) => { timer = setTimeout(() => resolve(timeout), ECON_READ_MS); })]);
        if (got === timeout) {
          failed += 1;
          return null;
        }
        return got;
      } catch {
        // One series can fail (a refusal, a full queue) or not exist.
        failed += 1;
        return null;
      } finally {
        clearTimeout(timer);
      }
    }),
  );
  const out = settled.filter((e): e is EconEvent => e != null);
  out.sort((a, b) => (a.when ?? "9").localeCompare(b.when ?? "9"));
  // A read with a series missing because Kalshi did not answer is kept for a minute only (economyAnswer.refreshFor).
  lastEconFailed = failed;
  // Written only when a list was read again (most refreshes change nothing kept).
  if (sql && JSON.stringify(kept) !== keptBefore) {
    try {
      await sql`insert into kv (key, value, at) values (${ECON_KEPT_KEY}, ${JSON.stringify(kept)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
    } catch { /* listed again next time */ }
  }
  return out;
}

export type Politics = {
  kalshi: Field[];
  poly: Field[];
  matches: FieldMatch[];
  /** When this site read both venues (ISO). A kept copy keeps its first read time (audit H4). */
  readAt?: string;
  /** Venues whose read failed or stopped part way, so their list is missing or short (audit H3). */
  failed?: Array<"Kalshi" | "Polymarket">;
};

/** What one read of Kalshi's politics questions gave. `events` and `pages` only from a walk of the whole list. */
export type KalshiPolitics = { fields: Field[]; partial: boolean; events?: KEvent[]; pages?: number };

async function kalshiPolitics(): Promise<KalshiPolitics> {
  const events: KEvent[] = [];
  // kpm173: the same pages are listened to for old prices of the Best bets list (places.server.ts openPages; null until switched on).
  const pages = await import("@/lib/kpm173/places.server").then((m) => m.openPages()).catch(() => null);
  let cursor = "";
  let partial = false;
  let read = 0;
  // The listing cannot be filtered by subject, so a few pages are read and sorted here. The place in the list is
  // passed encoded (audit M7): a raw "+", "/" or "=" in it broke the next page. A page that fails keeps the pages
  // already read and marks the read as partial, rather than losing them all.
  for (let page = 0; page < 6; page++) {
    let data: { events?: KEvent[]; cursor?: string };
    try {
      data = (await kalshi(withCursor("/events?status=open&with_nested_markets=true&limit=200", cursor))) as { events?: KEvent[]; cursor?: string };
    } catch (error) {
      if (page === 0) throw error;
      partial = true;
      break;
    }
    read += 1;
    pages?.hear(data.events ?? []);
    events.push(...(data.events ?? []).filter((e) => e.category === "Politics" || e.category === "Elections" || e.category === "World"));
    cursor = data.cursor ?? "";
    if (!cursor) break;
  }
  await pages?.keep();
  return { fields: politicsFields(events), partial, events, pages: read };
}

/** Kalshi's politics questions as the page shows them, busiest first. */
export function politicsFields(events: readonly KEvent[]): Field[] {
  const fields: Field[] = [];
  for (const event of events) {
    const outcomes: Outcome[] = [];
    for (const m of event.markets ?? []) {
      const p = priceOf(m);
      if (p == null || !m.ticker) continue;
      // Each outcome keeps its own closing time: outcomes of one event can close on different dates (audit M6).
      outcomes.push({ name: (m.yes_sub_title || m.title || "Yes").replace(/\*\*/g, ""), p, ticker: m.ticker, closes: m.close_time ?? null });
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
      // Kalshi says whether exactly one outcome can win. Only then is "the likeliest outcome" a pick (audit C4).
      exclusive: event.mutually_exclusive === true,
    });
  }
  return fields.sort((a, b) => b.volume - a.volume);
}

type PolyMarket = PolyFieldMarket;
type PolyEvent = { id?: string; slug?: string; title?: string; volume24hr?: number; endDate?: string; markets?: PolyMarket[] };

async function polyPolitics(): Promise<Field[]> {
  // Through the shared pacer: paced, paused after a refusal for as long as Polymarket asks, and counted.
  const { getJson } = await import("@/lib/bets-guard");
  const got = await getJson("https://gamma-api.polymarket.com/events?closed=false&tag_slug=politics&order=volume24hr&ascending=false&limit=40", { timeoutMs: 15000 });
  if (got.status !== 200 || !Array.isArray(got.body)) throw new Error(`Polymarket ${got.status}`);
  const fields: Field[] = [];
  for (const event of got.body as PolyEvent[]) {
    // Closed and inactive markets left out, one row per name, the stored lists' price rule (dataaudit2 W1).
    const outcomes: Outcome[] = polyFieldOutcomes(event.markets ?? []);
    if (!outcomes.length) continue;
    fields.push({ venue: "Polymarket", id: String(event.slug ?? event.id ?? event.title), title: event.title ?? "Market", volume: event.volume24hr ?? 0, closes: event.endDate ?? null, outcomes: outcomes.sort((a, b) => b.p - a.p) });
  }
  return fields;
}


/**
 * The politics lists from their stored copy (stored-answer.server.ts, latency round 2026-12-07; about 5 s inline). The
 * copy keeps its first read time and carries both venues' prices, so it is never served past the ten minutes (one
 * minute when a venue failed) the in-memory copy was kept before.
 */
export const politicsAnswer = {
  name: "politics",
  refreshMs: 10 * 60 * 1000,
  priced: true,
  compute: () => readPolitics(),
  keep: (data: Politics) => data.kalshi.length > 0 || data.poly.length > 0,
  refreshFor: (data: Politics) => (data.failed?.length ? PARTIAL_KEEP_MS : 10 * 60 * 1000),
};

export const loadPolitics = createServerFn({ method: "GET" }).handler(async (): Promise<Politics> => politicsForPage());

/** What a page load gets: the stored answer; kpm178, while its switch is on, may read the shown prices by name instead of walking Kalshi's list. */
export async function politicsForPage(deps: import("@/lib/stored-answer.server").AnswerDeps = {}): Promise<Politics> {
  const { storedAnswer } = await import("@/lib/stored-answer.server");
  const { pageSpec } = await import("@/lib/kpm178/page.server");
  const spec = await pageSpec(politicsAnswer, { read: readPolitics, poly: polyPolitics, ask: (path) => kalshi(path), fields: politicsFields }, deps).catch(() => politicsAnswer);
  return storedAnswer(spec, deps);
}

/** What the daily record gets (ledger.server.ts collectCrowd): a walk of the whole list, as always. The page is told when the record has read. */
export async function politicsForRecord(deps: import("@/lib/stored-answer.server").AnswerDeps = {}): Promise<Politics> {
  const { storedAnswer } = await import("@/lib/stored-answer.server");
  try {
    return await storedAnswer(politicsAnswer, deps);
  } finally {
    await import("@/lib/kpm178/page.server").then((m) => m.recordHasRead(deps)).catch(() => undefined);
  }
}

/** `by`: kpm178's own way to Kalshi's questions, and a Polymarket read already made. Without it both are read whole, side by side. */
export type PoliticsBy = { kalshi?: () => Promise<KalshiPolitics>; poly?: Field[]; /** Kalshi questions the last walk held: a pair of one of them is never shown at an older, stored price. */ walked?: ReadonlySet<string> };
export async function readPolitics(by: PoliticsBy = {}): Promise<Politics> {
  const readAt = new Date().toISOString();
  const failed: Politics["failed"] = [];
  const [kalshiRead, polyAll] = await Promise.all([
    (by.kalshi ?? kalshiPolitics)().catch((): KalshiPolitics => ({ fields: [], partial: true })),
    by.poly ??
      polyPolitics().catch(() => {
        failed.push("Polymarket");
        return [] as Field[];
      }),
  ]);
  if (kalshiRead.partial) failed.unshift("Kalshi");
  const kalshiAll = kalshiRead.fields;
  // Matching looks at every event read live AND the busiest 200 stored political events of each venue (debugall A5):
  // the live read covers only part of Kalshi's list, so the big events were rarely both in hand and no pair was found.
  // A pair priced from the store says when its prices were stored. The page then shows the busiest few from each venue.
  const stored = await (async () => {
    const [{ getSql }, { storedPoliticsFields }] = await Promise.all([import("@/lib/db"), import("@/lib/politics-stored.server")]);
    return storedPoliticsFields(await getSql());
  })().catch(() => ({ kalshi: [] as Field[], poly: [] as Field[], failed: true }));
  const matches = matchFields(matchInputs(kalshiAll, stored.kalshi), matchInputs(polyAll, stored.poly))
    .filter((match) => !(match.kalshi.storedAt && by.walked?.has(match.kalshi.id)))
    .slice(0, 8);
  const trim = (field: Field): Field => ({ ...field, rules: undefined, outcomes: field.outcomes.slice(0, 5) });
  // Each shown question gets the crowd's pick and ours. All of them are asked at once and the whole round is given
  // twenty seconds: a question whose sources have not answered by then shows the crowd's pick as ours.
  const picked = async (field: Field): Promise<Field> => {
    const outcomes: PickOutcome[] = field.outcomes.slice(0, 40).map((o) => ({ label: o.name, crowd: o.p, ticker: o.ticker ?? o.name, strike: null }));
    // A Kalshi event of separate yes/no questions has no single likeliest outcome: no pick is named for it (audit C4).
    // Polymarket events carry no such flag here and are treated as before.
    const onePick = field.exclusive !== false;
    const crowd = onePick ? crowdPick(false, outcomes) : null;
    const fill = (reads: Awaited<ReturnType<typeof econReads>>): Field => {
      const sourced = ourPick(false, outcomes, reads);
      const ours = onePick ? sourced : null;
      return {
        ...trim(field),
        // What a named source said for each outcome, kept for the forward record whether or not a pick is named.
        sourceChances: sourced && sourced.basis === "source" && !sourced.partial ? sourced.byTicker : undefined,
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
    readAt,
    failed,
  };
  // kpm178: a whole walk leaves its list behind for reads by name; nothing is kept while the switch is off.
  if (kalshiRead.events && !kalshiRead.partial) {
    const shown = [...kalshiAll.slice(0, 12), ...matches.map((match) => match.kalshi)].map((field) => field.id);
    await import("@/lib/kpm178/page.server").then((m) => m.keepWalk(kalshiRead.events ?? [], shown, stored.kalshi.map((field) => field.id), kalshiRead.pages ?? 0)).catch(() => undefined);
  }
  // A read where one venue failed or stopped part way is kept for a minute only (audit H3).
  // A full read is kept ten minutes (it was twenty): these markets trade around the clock; the page shows the read time.
  return data;
}

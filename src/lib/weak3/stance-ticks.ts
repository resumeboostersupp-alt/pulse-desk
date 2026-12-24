// weak3 (W2, 2026-12-23): the markets the bet stories name, quoted in the free places of the strategy step's existing
// quote requests. Why: of bets14's 4,013 stance units only 30 (Kalshi 23) had a two-sided tick within 60 minutes of
// the story, because bet_ticks quotes only the gap scanner's strict pairs (at most 60) and the day's tracked markets
// (10 a venue), never the markets the stories name. Each run already sends ONE quote request per exchange with room for
// 100 markets (Kalshi `tickers=`, Polymarket gamma `id=`); at most 70 are used. The free places carry the story
// markets: no new request, no higher rate, the same hosts, the same ten-minute turn. No trade tape is read for them
// (a tape costs one request per market).
// Behind STANCE_TICKS_ON, false = today's behaviour; the integrator turns it on in a one-line commit after reading
// /api/bets14?mode=stance-ticks&dry=1. Pure: no I/O.

/**
 * Owner 2026-12-24 ("Yes on everything"): on, after the dry count (weak4 audit W2). False = the old behaviour (the quote
 * requests carry only the pairs and the tracked markets). Either way the requests per run are unchanged.
 */
export const STANCE_TICKS_ON = true;

/** The places one quote request has (the step's `.slice(0, 100)` on each venue). */
export const QUOTE_PLACES = 100;

/** A story market is quoted for this long after the story was seen: the entry hour, then the hold and its exit. */
export const STANCE_TICK_HOURS = 26;

/** Within this, a story market is in its entry hour (bets14 fast entry: the first two-sided tick within 60 minutes). */
export const ENTRY_HOUR_MS = 60 * 60_000;

/**
 * `ticked` (weak5): the market already has a two-sided stored quote at or after its newest story. Entry needs only the
 * first such quote, so an entry-hour market that has one gives up its place to one that has none.
 */
export type StanceMarket = { venue: string; id: string; known: number; ticked?: boolean };

const ID_OK = /^[A-Za-z0-9._-]{1,80}$/;

/**
 * The story markets to add to one venue's quote request: only into free places, never displacing a pair or a tracked
 * market; markets in their entry hour first (newest story first), then the rest of the window, newest first. Each id
 * once, ids the request would refuse left out.
 * weak5 (W2, 2026-12-24): inside the entry hour, a market with no two-sided quote yet since its story goes before one
 * that has one. weak4 read 66 markets in their entry hour for 30 free places, so 36 waited, while markets already
 * quoted kept taking places: a fast entry needs only the first quote. The rest of the window keeps its order (the hold
 * and the exit need later quotes too). Same requests, same places: only which waiting market rides changes.
 */
export function fillFreePlaces(existing: readonly string[], candidates: readonly StanceMarket[], now: number, places = QUOTE_PLACES): string[] {
  const taken = new Set(existing);
  const free = Math.max(0, places - taken.size);
  if (!free) return [];
  const windowFrom = now - STANCE_TICK_HOURS * 3_600_000;
  const usable = candidates.filter((c) => ID_OK.test(c.id) && !taken.has(c.id) && Number.isFinite(c.known) && c.known >= windowFrom && c.known <= now + 60_000);
  const entry = (c: StanceMarket) => now - c.known <= ENTRY_HOUR_MS;
  const needs = (c: StanceMarket) => entry(c) && !c.ticked;
  usable.sort((a, b) => Number(entry(b)) - Number(entry(a)) || Number(needs(b)) - Number(needs(a)) || b.known - a.known || (a.id < b.id ? -1 : 1));
  const out: string[] = [];
  for (const c of usable) {
    if (out.length >= free) break;
    if (taken.has(c.id)) continue;
    taken.add(c.id);
    out.push(c.id);
  }
  return out;
}

/**
 * The story markets seen in the window, newest story per market, still open (bets14's stance rows: same model, claim),
 * and (weak5) whether each already has a two-sided stored quote at or after that story (bet_ticks' primary key leads
 * with venue and id, so the check is an index read; the store only, no exchange is asked).
 */
export const STANCE_MARKETS_SQL = `select m.venue, m.id, extract(epoch from m.k) * 1000 as known,
    exists (select 1 from bet_ticks t where t.venue = m.venue and t.id = m.id and t.at >= m.k and t.bid is not null and t.ask is not null) as ticked
  from (select s.venue, s.outcome_id as id, max(greatest(l.first_seen, s.scored_at)) as k
    from sent_bet_stance s
    join sent_links l on l.venue = s.venue and l.event_id = s.event_id and l.news_id = s.news_id
    left join bets b on b.venue = s.venue and b.id = s.outcome_id
    where s.model = $1 and s.claim_version = $2 and s.stance in ('yes', 'no') and s.outcome_id <> ''
      and greatest(l.first_seen, s.scored_at) >= $3::timestamptz
      and (b.closes_at is null or b.closes_at > now())
    group by s.venue, s.outcome_id
    order by k desc
    limit 400) m
  order by known desc`;

/** The dry note's counts for one venue. */
export function placesNote(venue: string, existing: number, candidates: readonly StanceMarket[], added: readonly string[], now: number): string {
  const inEntry = candidates.filter((c) => now - c.known <= ENTRY_HOUR_MS).length;
  const addedSet = new Set(added);
  const entryAdded = candidates.filter((c) => now - c.known <= ENTRY_HOUR_MS && addedSet.has(c.id)).length;
  const unquoted = candidates.filter((c) => now - c.known <= ENTRY_HOUR_MS && !c.ticked).length;
  return `${venue}: ${existing} of ${QUOTE_PLACES} places used by pairs and tracked markets; ${candidates.length} story markets in the last ${STANCE_TICK_HOURS} h (${inEntry} in their entry hour, ${unquoted} of them not yet quoted); ${added.length} would be added (${entryAdded} in their entry hour)`;
}

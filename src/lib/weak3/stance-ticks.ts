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

/**
 * weak6 (W2, 2026-12-24): the newest story markets read per venue. Before, one `limit 400` covered both venues: the
 * 10:37Z dry read showed Kalshi at exactly 400 and Polymarket at 0, so Kalshi's newest 400 (about four and a half hours
 * at 88 an hour) decided whether a Polymarket story market was read at all, while Polymarket's request had 30 free
 * places. Now each venue reads its own newest 1,000. The 11:03Z story-ticks read counted 529 Kalshi story markets in
 * the 26 h, so 400 also cut Kalshi's oldest 129: the markets 24 to 26 h on, the only ones that can be due an exit quote
 * (needOf). 1,000 covers that with room; each row costs two index reads of bet_ticks, no request to any host.
 */
export const STORY_MARKETS_PER_VENUE = 1000;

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
export type StanceMarket = {
  venue: string;
  id: string;
  known: number;
  ticked?: boolean;
  exitQuoted?: boolean;
  /**
   * weak7 (W2): when the market's first two-sided quote since its story was stored (its entry), ms. With it, the exit is
   * timed from the entry, as bets14's scorer times it, and the market stays a candidate until 26 h after its entry.
   */
  entryAt?: number | null;
  /**
   * weak7 (W2): how many runs this market rode a free place and came back without a two-sided quote (kv
   * stance-ticks-misses, written by the strategy step). Within a need, fewer misses ride first.
   */
  misses?: number;
  /** weak8 (W2): the reason of the last miss (kv stance-ticks-misses), when the step recorded one. */
  missWhy?: MissWhy;
  /** weak8 (W2): ended, or absent from three answers: never given a free place again. */
  gaveUp?: boolean;
};

/** weak7: a story market is kept this long after its story at most: an entry up to 24 h on, then its exit up to 26 h after that. */
export const STANCE_EXIT_WINDOW_HOURS = 50;

/** bets14's hold: the exit is the first two-sided quote from 24 h after entry (stance-edge.ts RULE.holdMs). */
export const HOLD_MS = 24 * 3_600_000;

/** weak7 (W2): the strategy step's record of story markets that rode and came back without a two-sided quote. */
export const MISSES_KEY = "stance-ticks-misses";
export type MissStore = Record<"kalshi" | "polymarket", Record<string, [misses: number, lastAt: number, why?: MissWhy]>>;

/**
 * weak8 (W2, 2026-12-25): why a story market came back without a two-sided quote, from the exchange's own answer to
 * the same request: "ended" (Kalshi closed, determined, disputed, amended, finalized or settled; Polymarket closed),
 * "not open" (not yet trading or paused: it may open), "one-sided" (trading, one side empty), "absent" (not in the
 * answer at all). weak7's 04:00Z 12-25 read: 119 story markets had missed before and all 31 free places went to them
 * again, while 5 to 8 story quotes a run came back. An ended market never quotes two-sided again, so it gives its place
 * up for good; so does one absent from three answers. The others keep weak7's fewest-misses-first order.
 */
export type MissWhy = "ended" | "not open" | "one-sided" | "absent";
const KALSHI_ENDED = new Set(["closed", "determined", "disputed", "amended", "finalized", "settled"]);
/** An answer's market (or undefined when the answer did not hold it) as a miss reason. */
export function missWhyOf(venue: "kalshi" | "polymarket", m: Record<string, unknown> | undefined): MissWhy {
  if (!m) return "absent";
  if (venue === "kalshi") {
    const st = String(m.status ?? "");
    if (KALSHI_ENDED.has(st)) return "ended";
    return st === "active" || st === "open" ? "one-sided" : "not open";
  }
  if (m.closed === true) return "ended";
  return m.active === false ? "not open" : "one-sided";
}
/** Absent from this many answers in a row: given up as ended. */
export const ABSENT_GIVE_UP = 3;
/** Whether a miss record entry has given its place up for good. */
export function gaveUp(e: readonly [number, number, MissWhy?] | undefined): boolean {
  return e?.[2] === "ended" || (e?.[2] === "absent" && e[0] >= ABSENT_GIVE_UP);
}

/**
 * The record after one run (pure): each story market that rode gains a miss unless it came back two-sided, which clears
 * it; entries not asked for 50 h are dropped. weak8: with `why` (the reason per asked id), the reason is kept with the
 * count; "ended" stays once seen (a closed market does not reopen). Without it, weak7's two-element entries.
 */
export function nextMisses(prev: MissStore | null | undefined, venue: "kalshi" | "polymarket", asked: readonly string[], twoSided: ReadonlySet<string>, now: number, why?: ReadonlyMap<string, MissWhy>): MissStore {
  const out: MissStore = { kalshi: { ...(prev?.kalshi ?? {}) }, polymarket: { ...(prev?.polymarket ?? {}) } };
  const v = out[venue];
  for (const id of asked) {
    if (twoSided.has(id)) delete v[id];
    else {
      const w = v[id]?.[2] === "ended" ? "ended" : why?.get(id);
      // An absent count runs only while absent: any other answer starts the absent count again.
      const n = w === "absent" && v[id]?.[2] !== "absent" ? 1 : (v[id]?.[0] ?? 0) + 1;
      v[id] = w ? [n, now, w] : [n, now];
    }
  }
  const from = now - STANCE_EXIT_WINDOW_HOURS * 3_600_000;
  for (const side of [out.kalshi, out.polymarket]) for (const [id, [, at]] of Object.entries(side)) if (!(at >= from)) delete side[id];
  return out;
}

/**
 * What a waiting story market needs from a place (weak6, W2), first need first. A place is worth something only when it
 * can store a quote a registered record reads:
 *   0 "entry"   in its entry hour with no two-sided quote since the story (the fast-entry record's entry);
 *   1 "exit"    quoted since the story, 24 h or more ago, with no quote yet from 24 h after it (every record's exit);
 *   2 "late"    under 24 h old with no quote since the story (bets14's own entry may come up to 24 h after the story);
 *   3 "quoted"  already quoted and not yet due an exit: a quote now is read by no record.
 * Unknown (a reader without the store's flags): weak4's order, entry hour first, then the rest.
 */
export function needOf(c: StanceMarket, now: number): 0 | 1 | 2 | 3 | 4 {
  const age = now - c.known;
  const entry = age <= ENTRY_HOUR_MS;
  if (typeof c.ticked !== "boolean") return entry ? 3 : 4;
  if (!c.ticked) return entry ? 0 : age < HOLD_MS ? 2 : 4;
  // weak7: with the entry's time known, the exit is due 24 h after the entry (bets14's scorer), not after the story.
  const held = typeof c.entryAt === "number" && Number.isFinite(c.entryAt) ? now - c.entryAt : age;
  if (held >= HOLD_MS && c.exitQuoted === false) return 1;
  return entry ? 3 : 4;
}

/** weak7: in the window: the story within the last 26 h, or (exits) the entry within the last 26 h. */
export function inWindow(c: StanceMarket, now: number): boolean {
  const from = now - STANCE_TICK_HOURS * 3_600_000;
  if (!Number.isFinite(c.known) || c.known > now + 60_000) return false;
  if (c.known >= from) return true;
  return typeof c.entryAt === "number" && c.entryAt >= from && c.known >= now - STANCE_EXIT_WINDOW_HOURS * 3_600_000;
}

const ID_OK = /^[A-Za-z0-9._-]{1,80}$/;

/**
 * The story markets to add to one venue's quote request: only into free places, never displacing a pair or a tracked
 * market; markets in their entry hour first (newest story first), then the rest of the window, newest first. Each id
 * once, ids the request would refuse left out.
 * weak5 (W2, 2026-12-24): inside the entry hour, a market with no two-sided quote yet since its story goes before one
 * that has one. weak4 read 66 markets in their entry hour for 30 free places, so 36 waited, while markets already
 * quoted kept taking places: a fast entry needs only the first quote. The rest of the window keeps its order (the hold
 * and the exit need later quotes too). Same requests, same places: only which waiting market rides changes.
 * weak6 (W2, 2026-12-24): by what each market needs (needOf). The 10:37Z dry read had 88 markets in their entry hour
 * for 30 free places, so under weak5's order every place went to the entry hour, quoted or not, and a market due its
 * exit quote (24 h on) or still without any quote (bets14 enters up to 24 h after the story) never rode. Now a market
 * already quoted and not yet due an exit waits for those. Still the same requests and the same places.
 */
export function fillFreePlaces(existing: readonly string[], candidates: readonly StanceMarket[], now: number, places = QUOTE_PLACES): string[] {
  const taken = new Set(existing);
  const free = Math.max(0, places - taken.size);
  if (!free) return [];
  const usable = candidates.filter((c) => ID_OK.test(c.id) && !taken.has(c.id) && inWindow(c, now) && c.gaveUp !== true);
  // weak6: by need (needOf), then newest story first, except exits: the oldest first, since they leave the window first.
  // weak7: within a need, fewer misses first, so a market that keeps coming back without a two-sided quote (closed,
  // not yet open, or one-sided) gives its place to the next one instead of holding it every run.
  usable.sort((a, b) => needOf(a, now) - needOf(b, now) || (a.misses ?? 0) - (b.misses ?? 0) || (needOf(a, now) === 1 ? (a.entryAt ?? a.known) - (b.entryAt ?? b.known) : b.known - a.known) || (a.id < b.id ? -1 : 1));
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
// weak7 (W2): the entry is the first two-sided quote since the story (entry_at), and the exit flag reads from 24 h after
// the entry, as bets14's scorer does (weak6 read from 24 h after the story). Stories up to 50 h old are read ($3 less
// 24 h) and kept only when the story is in the 26 h window or the entry is: an entry made 20 h after its story has its
// exit due 44 h after the story, past the 26 h window that weak6 left to the daily marks.
export const STANCE_MARKETS_SQL = `select m.venue, m.id, extract(epoch from m.k) * 1000 as known,
    m.entry_at is not null as ticked,
    extract(epoch from m.entry_at) * 1000 as entry_ms,
    (m.entry_at is not null and exists (select 1 from bet_ticks t where t.venue = m.venue and t.id = m.id and t.at >= m.entry_at + interval '24 hours' and t.bid is not null and t.ask is not null)) as exit_quoted
  from (select g.*, row_number() over (partition by g.venue order by g.k desc, g.id) as rn
    from (select e.*, (select min(t.at) from bet_ticks t where t.venue = e.venue and t.id = e.id and t.at >= e.k and t.bid is not null and t.ask is not null) as entry_at
      from (select s.venue, s.outcome_id as id, max(greatest(l.first_seen, s.scored_at)) as k
        from sent_bet_stance s
        join sent_links l on l.venue = s.venue and l.event_id = s.event_id and l.news_id = s.news_id
        left join bets b on b.venue = s.venue and b.id = s.outcome_id
        where s.model = $1 and s.claim_version = $2 and s.stance in ('yes', 'no') and s.outcome_id <> ''
          and greatest(l.first_seen, s.scored_at) >= $3::timestamptz - interval '24 hours'
          and (b.closes_at is null or b.closes_at > now())
        group by s.venue, s.outcome_id) e) g
    where g.k >= $3::timestamptz or g.entry_at >= $3::timestamptz) m
  where m.rn <= ${STORY_MARKETS_PER_VENUE}
  order by known desc`;

/**
 * The count behind the note (weak6): story markets in the window per venue, with no cap, so a note that reads 400 says
 * whether 400 was all of them or the cap.
 */
export const STANCE_MARKETS_COUNT_SQL = `select s.venue, count(distinct s.outcome_id)::int as n
  from sent_bet_stance s
  join sent_links l on l.venue = s.venue and l.event_id = s.event_id and l.news_id = s.news_id
  left join bets b on b.venue = s.venue and b.id = s.outcome_id
  where s.model = $1 and s.claim_version = $2 and s.stance in ('yes', 'no') and s.outcome_id <> ''
    and greatest(l.first_seen, s.scored_at) >= $3::timestamptz
    and (b.closes_at is null or b.closes_at > now())
  group by s.venue`;

/** The dry note's counts for one venue. */
/** `total` (weak6): the uncapped count; when the cap cut the list the note names both. */
export function placesNote(venue: string, existing: number, candidates: readonly StanceMarket[], added: readonly string[], now: number, total?: number): string {
  const inEntry = candidates.filter((c) => now - c.known <= ENTRY_HOUR_MS).length;
  const inStory = candidates.filter((c) => c.known >= now - STANCE_TICK_HOURS * 3_600_000).length;
  const addedSet = new Set(added);
  const entryAdded = candidates.filter((c) => now - c.known <= ENTRY_HOUR_MS && addedSet.has(c.id)).length;
  const unquoted = candidates.filter((c) => now - c.known <= ENTRY_HOUR_MS && !c.ticked).length;
  const byNeed = [0, 0, 0, 0, 0];
  for (const c of candidates) if (addedSet.has(c.id)) byNeed[needOf(c, now)]++;
  const known = candidates.some((c) => typeof c.ticked === "boolean");
  const exitDue = candidates.filter((c) => needOf(c, now) === 1).length;
  // weak7: markets past the 26 h story window kept for an exit timed from their entry, and markets that came back
  // without a two-sided quote last time they rode; said only when there are any, so the older words stay as they were.
  const past = candidates.filter((c) => c.known < now - STANCE_TICK_HOURS * 3_600_000).length;
  const missed = candidates.filter((c) => (c.misses ?? 0) > 0).length;
  const addedMissed = candidates.filter((c) => addedSet.has(c.id) && (c.misses ?? 0) > 0).length;
  // weak8: why they came back without one, when the step recorded it, and how many gave their place up for good.
  const whys = (["ended", "not open", "one-sided", "absent"] as const).map((w) => [w, candidates.filter((c) => (c.misses ?? 0) > 0 && c.missWhy === w).length] as const).filter(([, n]) => n > 0);
  const gave = candidates.filter((c) => c.gaveUp === true).length;
  const whyText = whys.length ? ` (last answer: ${whys.map(([w, n]) => `${n} ${w === "ended" ? "closed or settled" : w === "absent" ? "not in the answer" : w}`).join(", ")}; ${gave} given up for good)` : "";
  const extra = `${past ? `; ${past} past ${STANCE_TICK_HOURS} h kept for an exit from their entry` : ""}${missed ? `; ${missed} came back without a two-sided quote before (${addedMissed} of them added again)${whyText}` : ""}`;
  const needs = known ? `; ${exitDue} due an exit quote; added by need: ${byNeed[0]} entry, ${byNeed[1]} exit, ${byNeed[2]} late entry, ${byNeed[3] + byNeed[4]} already quoted${extra}` : "";
  return `${venue}: ${existing} of ${QUOTE_PLACES} places used by pairs and tracked markets; ${total != null && total > inStory ? `the newest ${inStory} of ${total}` : inStory} story markets in the last ${STANCE_TICK_HOURS} h (${inEntry} in their entry hour, ${unquoted} of them not yet quoted); ${added.length} would be added (${entryAdded} in their entry hour)${needs}`;
}

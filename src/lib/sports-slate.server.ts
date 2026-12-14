// Loaders for the Other sports tab.
//
//   feed:sports-nhl            api-web.nhle.com (the host the site's hockey reader already reads; no key): one request
//                              for the NHL's 7-day schedule week from yesterday (US Eastern), with scores. Through the
//                              shared kept-feed reader: at most every 30 minutes, a refusal pauses it for a day, a
//                              failed read keeps the last week read.
//   bets table                 Kalshi and Polymarket game prices as stored by the site's exchange reader; no exchange is
//                              asked anything here.
//   sports-favourites-forward  the forward record of register entry 2026-12-07-sports-exchange-favourites-forward (kv).
//
// Hosts checked on 2026-12-07 and NOT read: site.api.espn.com answered 403 (Access Denied) to its robots.txt and
// cdn.nba.com answered 403 to its robots.txt, so neither is asked anything here.
import { loadFeed, safeFeed, type FeedDeps, type FeedView } from "./feed-cache.server.ts";
import { easternDay, exchangeSlate, favTally, favWrite, keepFinals, nhlPrices, parseNhlWeek, type FavRow, type FavTally, type NhlPrices, type NhlWeekGame, type SlateGame, type SportsBetRow } from "./sports-slate.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export const NHL_FEED_KEY = "feed:sports-nhl";
export const FAV_KEY = "sports-favourites-forward";
const NHL_SOURCE = "NHL schedule (api-web.nhle.com)";
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

export type NhlWeek = { from: string; games: NhlWeekGame[] };

/** The NHL's schedule week from yesterday (US Eastern), with scores. */
export function loadNhlWeek(deps: FeedDeps = {}): Promise<FeedView<NhlWeek>> {
  const now = deps.now ?? Date.now();
  const from = easternDay(now - 86400_000);
  return loadFeed<NhlWeek>(
    {
      key: NHL_FEED_KEY,
      source: NHL_SOURCE,
      refreshMs: 30 * 60_000,
      budgetMs: 9000,
      read: async (get) => {
        const body = await get(`https://api-web.nhle.com/v1/schedule/${from}`);
        if (!body || typeof body !== "object" || !Array.isArray((body as { gameWeek?: unknown }).gameWeek)) return null;
        return { from, games: parseNhlWeek(body) };
      },
    },
    deps,
  );
}

/** The stored Sports rows the slate and the NHL matcher read: Kalshi game series and Polymarket two-outcome rows. */
export async function sportsBetRows(sql: Sql, now: number = Date.now()): Promise<SportsBetRow[]> {
  return (await sql.query(
    `select venue, id, event_id, event, outcome, coalesce(other, '') as other, category, price, bid, ask, change_day, volume_day,
            closes_at::text as closes_at, seen_at::text as seen_at, url
       from bets
      where (venue = 'kalshi' and id ~ '^KX[A-Z0-9]+GAME-')
         or (venue = 'polymarket' and category = 'Sports' and coalesce(other, '') <> '' and closes_at between $1::timestamptz - interval '6 hours' and $1::timestamptz + interval '4 days')
      limit 6000`,
    [new Date(now).toISOString()],
  )) as SportsBetRow[];
}

type FavStore = { rows: Record<string, FavRow>; finals: Record<string, { home: number; away: number }>; at?: number };

/** Writes this pass's rows (rewritable until the start; at most every 10 minutes) and returns the tally. */
export async function recordFavourites(sql: Sql, games: NhlWeekGame[] | null, prices: Record<string, NhlPrices>, now: number): Promise<FavTally> {
  return (await recordFavouritesAndRows(sql, games, prices, now)).tally;
}

/** The same, with the locked pre-start rows (dataaudit6 G10: a finished game's line quotes its locked price). */
export async function recordFavouritesAndRows(sql: Sql, games: NhlWeekGame[] | null, prices: Record<string, NhlPrices>, now: number): Promise<{ tally: FavTally; rows: Record<string, FavRow> }> {
  let store: FavStore = { rows: {}, finals: {} };
  try {
    const [row] = await sql<{ value: unknown }>`select value from kv where key = ${FAV_KEY}`;
    if (row) store = asJson<FavStore>(row.value) ?? store;
  } catch {
    /* start empty */
  }
  store.rows ??= {};
  store.finals ??= {};
  if (games && (store.at == null || now - store.at >= 10 * 60_000)) {
    const changed = favWrite(store.rows, games, prices, now) + keepFinals(store.finals, store.rows, games);
    store.at = now;
    if (changed) await sql`insert into kv (key, value, at) values (${FAV_KEY}, ${JSON.stringify(store)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`.catch(() => undefined);
  }
  return { tally: favTally(store.rows, games ?? [], now, store.finals), rows: store.rows };
}

export type SportsSlateView = {
  nhl: FeedView<NhlWeek>;
  nhlPrices: Record<string, NhlPrices>;
  slate: SlateGame[];
  /** When the newest stored exchange price was read (ISO), or null. */
  pricesAt: string | null;
  pricesNote: string | null;
  record: FavTally | null;
  /** The forward record's rows: each NHL game's prices locked before its start (dataaudit6 G10). */
  locked: Record<string, FavRow>;
  now: number;
};

export async function loadSportsSlate(now: number = Date.now(), deps: FeedDeps = {}): Promise<SportsSlateView> {
  const sql = deps.sql ?? (await (await import("@/lib/db")).getSql());
  const [nhl, rows] = await Promise.all([
    safeFeed(loadNhlWeek({ ...deps, sql, now }), NHL_SOURCE),
    sportsBetRows(sql, now).then((r) => ({ rows: r, note: null as string | null })).catch(() => ({ rows: [] as SportsBetRow[], note: "The stored exchange prices could not be read just now." })),
  ]);
  const games = nhl.data?.games ?? null;
  const prices = games ? nhlPrices(rows.rows, games) : {};
  const fav = await recordFavouritesAndRows(sql, games, prices, now).catch(() => null);
  const record = fav?.tally ?? null;
  const seen = rows.rows.map((r) => (r.seen_at ? Date.parse(r.seen_at) : NaN)).filter(Number.isFinite);
  return {
    nhl,
    nhlPrices: prices,
    slate: exchangeSlate(rows.rows, now),
    pricesAt: seen.length ? new Date(Math.max(...seen)).toISOString() : null,
    pricesNote: rows.note ?? (rows.rows.length ? null : "No Kalshi or Polymarket sports game prices are stored right now."),
    record,
    locked: fav?.rows ?? {},
    now,
  };
}

/** The collector's step: refreshes the NHL week when due and writes the forward record's rows. Failure-silent. */
export async function collectSportsSlate(sql?: Sql, now: number = Date.now()): Promise<string> {
  try {
    const v = await loadSportsSlate(now, sql ? { sql } : {});
    const games = v.nhl.data?.games ?? [];
    const priced = Object.values(v.nhlPrices).filter((p) => p.kalshi || p.polymarket).length;
    const head = `sports slate: ${v.slate.length} exchange games, NHL week ${games.length} games (${priced} priced), favourites record ${v.record?.written ?? 0} written, ${v.record?.graded ?? 0} graded`;
    if (v.nhl.note && /turned a request down/.test(v.nhl.note)) return `${head}; NHL schedule paused for a day after a refusal`;
    if (v.nhl.note) return `${head}; NHL schedule kept from the last read`;
    return head;
  } catch (e) {
    return `sports slate skipped: ${e instanceof Error ? e.message.slice(0, 80) : "unknown"}`;
  }
}

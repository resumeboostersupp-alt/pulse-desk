// Pulls every open bet from Kalshi and the most traded from Polymarket, and
// stores them so the site can search them. Read-only against both exchanges:
// nothing here can place an order.
import { fromKalshi, fromPolymarket, type Bet } from "@/lib/bets";
import type { Sql } from "@/lib/db";

const KALSHI = "https://api.elections.kalshi.com/trade-api/v2";
const POLYMARKET = "https://gamma-api.polymarket.com";
/** How long one refresh may spend fetching before it stores what it has. */
const BUDGET_MS = 20000;
/** Hours between refreshes. Prices on the page are as of the last one. */
export const BETS_EVERY_HOURS = 4;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function getJson(url: string): Promise<{ status: number; body: unknown }> {
  const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "PulseDesk/1.0" }, signal: AbortSignal.timeout(15000) });
  return { status: res.status, body: res.ok ? await res.json() : null };
}

/**
 * Kalshi's list is too long to read in one go, so a refresh picks up where the
 * last one stopped (`from`) and reports where it stopped in turn. Over a few
 * refreshes every market is covered; reaching the end starts again from the top.
 */
async function kalshiBets(deadline: number, from: string): Promise<{ bets: Bet[]; pages: number; whole: boolean; refused: boolean; next: string }> {
  const bets: Bet[] = [];
  let cursor = from;
  let pages = 0;
  for (; pages < 120 && Date.now() < deadline; pages++) {
    const { status, body } = await getJson(`${KALSHI}/events?status=open&limit=200&with_nested_markets=true${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
    // Told to slow down or go away: stop, and keep what was read. Never retry around a refusal.
    if (status === 429 || status === 403) return { bets, pages, whole: false, refused: true, next: cursor };
    const data = body as { events?: unknown[]; cursor?: string } | null;
    // A cursor the exchange no longer recognises: start again from the top next time.
    if (!data?.events) return { bets, pages, whole: false, refused: false, next: "" };
    for (const event of data.events) bets.push(...fromKalshi(event as Parameters<typeof fromKalshi>[0]));
    cursor = data.cursor ?? "";
    // The end of the list. It is the whole list only if this pass began at the top.
    if (!cursor) return { bets, pages: pages + 1, whole: !from, refused: false, next: "" };
    await sleep(350);
  }
  return { bets, pages, whole: false, refused: false, next: cursor };
}

async function polymarketBets(deadline: number): Promise<{ bets: Bet[]; pages: number; refused: boolean }> {
  const bets: Bet[] = [];
  let pages = 0;
  // The feed is very large, so it is read most-traded first, fifty events at a time, until the time runs out.
  for (; pages < 12 && Date.now() < deadline; pages++) {
    const { status, body } = await getJson(`${POLYMARKET}/events?closed=false&active=true&limit=50&offset=${pages * 50}&order=volume24hr&ascending=false`);
    if (status === 429 || status === 403) return { bets, pages, refused: true };
    if (!Array.isArray(body) || !body.length) break;
    for (const event of body) bets.push(...fromPolymarket(event as Parameters<typeof fromPolymarket>[0]));
    await sleep(250);
  }
  return { bets, pages, refused: false };
}

/** Refreshes the stored bets when the last refresh is old enough. Returns a line for the collector's log. */
export async function refreshBets(sql: Sql, force = false): Promise<string> {
  if (!force) {
    const [last] = await sql<{ age: number | null }>`select extract(epoch from (now() - max(seen_at))) / 3600 as age from bets`;
    if (last?.age != null && Number(last.age) < BETS_EVERY_HOURS) return "bets fresh";
  }
  // If a refresh was cut off by the host before it could finish, do not start another on every run:
  // one attempt every two hours at most, whatever happened to the last.
  const [tried] = await sql<{ age: number | null }>`select extract(epoch from (now() - at)) / 3600 as age from kv where key = 'bets-started'`;
  if (!force && tried?.age != null && Number(tried.age) < 2) return "bets refresh tried recently";
  await sql`insert into kv (key, value, at) values ('bets-started', 'true'::jsonb, now()) on conflict (key) do update set at = excluded.at`;
  const started = Date.now();
  // The two are read one after the other, each with half the time.
  const [place] = await sql<{ value: unknown }>`select value from kv where key = 'bets-cursor'`;
  const from = typeof place?.value === "string" ? place.value.replace(/^"|"$/g, "") : "";
  const kalshi = await kalshiBets(started + BUDGET_MS / 2, from);
  await sql`insert into kv (key, value, at) values ('bets-cursor', ${JSON.stringify(kalshi.next)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  const poly = await polymarketBets(Date.now() + BUDGET_MS / 2);
  // A market can appear under two events, or on two pages if the list shifts while it is read. Keep one.
  const all = [...new Map([...kalshi.bets, ...poly.bets].map((bet) => [`${bet.venue}|${bet.id}`, bet])).values()];
  if (!all.length) return `bets: nothing read${kalshi.refused || poly.refused ? " (an exchange refused the request)" : ""}`;
  // One statement per two thousand rows: the rows travel as a single piece of JSON.
  for (let i = 0; i < all.length; i += 2000) {
    const chunk = all.slice(i, i + 2000).map((b) => ({ venue: b.venue, id: b.id, event_id: b.eventId, event: b.event, outcome: b.outcome, category: b.category, price: b.price, bid: b.bid, ask: b.ask, volume_day: b.volumeDay, volume: b.volume, closes_at: b.closesAt, url: b.url }));
    await sql.query(
      `insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, url, seen_at)
       select venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, url, now()
       from jsonb_to_recordset($1::jsonb) as x(venue text, id text, event_id text, event text, outcome text, category text, price float8, bid float8, ask float8, volume_day float8, volume float8, closes_at timestamptz, url text)
       on conflict (venue, id) do update set event = excluded.event, outcome = excluded.outcome, category = excluded.category, price = excluded.price, bid = excluded.bid, ask = excluded.ask, volume_day = excluded.volume_day, volume = excluded.volume, closes_at = excluded.closes_at, url = excluded.url, seen_at = excluded.seen_at`,
      [JSON.stringify(chunk)],
    );
  }
  // What this refresh covered, so the page can say whether the list is whole.
  const cover = { kalshiWhole: kalshi.whole || (!kalshi.next && !kalshi.refused), kalshiPages: kalshi.pages, polymarketEvents: poly.pages * 50, refused: kalshi.refused || poly.refused };
  await sql`insert into kv (key, value, at) values ('bets-cover', ${JSON.stringify(cover)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  // A bet that has not been seen for two days has closed or been delisted.
  await sql`delete from bets where seen_at < now() - interval '2 days'`;
  const note = `${kalshi.bets.length} Kalshi (${kalshi.pages} pages${kalshi.whole ? ", all" : ", partial"}) and ${poly.bets.length} Polymarket (${poly.pages * 50} most traded events)`;
  return `bets stored ${note}${kalshi.refused || poly.refused ? "; an exchange refused a request" : ""} in ${Math.round((Date.now() - started) / 1000)}s`;
}

export type BetRow = { venue: string; id: string; event: string; outcome: string; category: string; price: number | null; bid: number | null; ask: number | null; volumeDay: number; volume: number; closesAt: string | null; url: string };
export type BetQuery = { q?: string; venue?: string; category?: string; sort?: string; band?: string; offset?: number };
export type BetCover = { kalshiWhole: boolean; kalshiPages: number; polymarketEvents: number; refused: boolean };
export type BetPage = { rows: BetRow[]; total: number; asOf: string | null; cover: BetCover | null; counts: Array<{ venue: string; n: number }>; categories: Array<{ venue: string; category: string; n: number }> };

const SORTS: Record<string, string> = {
  volume: "volume_day desc nulls last",
  closing: "closes_at asc nulls last",
  likely: "price desc nulls last",
  unlikely: "price asc nulls last",
  total: "volume desc nulls last",
  // The narrowest gap between buying and selling first: the prices that can be trusted most and cost least to trade.
  tight: "(ask - bid) asc nulls last, volume_day desc nulls last",
  // The outcomes the crowd is most sure of, either way, with the most traded first among equals.
  sure: "greatest(price, 1 - price) desc nulls last, volume_day desc nulls last",
};
/** Price bands a visitor can filter on, as [low, high). */
const BANDS: Record<string, [number, number]> = { long: [0, 0.1], lean_no: [0.1, 0.4], toss: [0.4, 0.6], lean_yes: [0.6, 0.9], sure: [0.9, 1.01] };

/** One page of stored bets. Every value from the visitor is passed as a parameter; only the sort is chosen from a fixed list. */
export async function searchBets(sql: Sql, query: BetQuery): Promise<BetPage> {
  const where: string[] = ["closes_at is null or closes_at > now() - interval '1 hour'"];
  const params: unknown[] = [];
  const add = (clause: string, value: unknown) => {
    params.push(value);
    where.push(clause.replace("?", `$${params.length}`));
  };
  const q = (query.q ?? "").trim().slice(0, 60);
  if (q) add("(event ilike ? or outcome ilike $" + (params.length + 1) + ")", `%${q.replace(/[%_\\]/g, "")}%`);
  if (query.venue === "kalshi" || query.venue === "polymarket") add("venue = ?", query.venue);
  if (query.category) add("category = ?", query.category.slice(0, 40));
  const band = query.band ? BANDS[query.band] : undefined;
  if (band) {
    add("price >= ?", band[0]);
    add("price < ?", band[1]);
  }
  // A gap can only be ranked where both sides are quoted and somebody traded today.
  if (query.sort === "tight" || query.sort === "sure") where.push("bid is not null and ask is not null and volume_day > 0");
  // A ranking of sureness is only worth reading for bets that have not already been decided and are still open tomorrow.
  if (query.sort === "sure") where.push("closes_at is null or closes_at > now()");
  const cond = where.map((clause) => `(${clause})`).join(" and ");
  const order = SORTS[query.sort ?? "volume"] ?? SORTS.volume;
  const offset = Math.max(0, Math.min(5000, Math.floor(query.offset ?? 0)));
  const rows = (await sql.query(
    `select venue, id, event, outcome, category, price, bid, ask, volume_day as "volumeDay", volume, to_char(closes_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as "closesAt", url from bets where ${cond} order by ${order}, id limit 60 offset ${offset}`,
    params,
  )) as unknown as BetRow[];
  const [count] = (await sql.query(`select count(*)::int as n from bets where ${cond}`, params)) as unknown as Array<{ n: number }>;
  const [meta] = await sql<{ at: string | null }>`select to_char(max(seen_at) at time zone 'UTC', 'YYYY-MM-DD HH24:MI') as at from bets`;
  const counts = await sql<{ venue: string; n: number }>`select venue, count(*)::int as n from bets group by venue order by venue`;
  const categories = await sql<{ venue: string; category: string; n: number }>`select venue, category, count(*)::int as n from bets where category <> '' group by venue, category having count(*) >= 5 order by count(*) desc limit 60`;
  const [coverRow] = await sql<{ value: BetCover | string }>`select value from kv where key = 'bets-cover'`;
  const cover = coverRow?.value == null ? null : ((typeof coverRow.value === "string" ? JSON.parse(coverRow.value) : coverRow.value) as BetCover);
  return {
    cover,
    rows: rows.map((row) => ({ ...row, price: row.price == null ? null : Number(row.price), bid: row.bid == null ? null : Number(row.bid), ask: row.ask == null ? null : Number(row.ask), volumeDay: Number(row.volumeDay), volume: Number(row.volume) })),
    total: Number(count?.n ?? 0),
    asOf: meta?.at ?? null,
    counts: counts.map((c) => ({ venue: c.venue, n: Number(c.n) })),
    categories: categories.map((c) => ({ venue: c.venue, category: c.category, n: Number(c.n) })),
  };
}

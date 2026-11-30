// Pulls every open bet from Kalshi and the most traded from Polymarket, and
// stores them so the site can search them. Read-only against both exchanges:
// nothing here can place an order.
import { fromKalshi, fromPolymarket, sureRecord, type Bet, type GradedMark, type SureBand } from "@/lib/bets";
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
  // Write down today's price for the actively traded bets that settle soon, once a day. These are graded later.
  const marked = await markBets(sql);
  // A bet that has not been seen for two days has closed or been delisted.
  await sql`delete from bets where seen_at < now() - interval '2 days'`;
  const note = `${kalshi.bets.length} Kalshi (${kalshi.pages} pages${kalshi.whole ? ", all" : ", partial"}) and ${poly.bets.length} Polymarket (${poly.pages * 50} most traded events)`;
  return `bets stored ${note}${kalshi.refused || poly.refused ? "; an exchange refused a request" : ""} in ${Math.round((Date.now() - started) / 1000)}s; ${marked}`;
}

export type BetRow = { venue: string; id: string; event: string; outcome: string; category: string; price: number | null; bid: number | null; ask: number | null; volumeDay: number; volume: number; closesAt: string | null; url: string };
export type BetQuery = { q?: string; venue?: string; category?: string; sort?: string; band?: string; offset?: number; /** How much must have traded today: "any", "some", "solid" or "heavy". */ floor?: string };

/**
 * Trading today that a bet needs to count as liquid, as [Kalshi contracts, Polymarket dollars].
 * A price on a thinly traded bet is only an offer for a few shares: buying any size moves it.
 */
export const VOLUME_FLOORS: Record<string, [number, number]> = { some: [100, 1000], solid: [500, 5000], heavy: [5000, 50000] };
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
  // The ranking by sureness always asks for real trading, "solid" unless the visitor chose otherwise.
  const floor = VOLUME_FLOORS[query.floor ?? (query.sort === "sure" ? "solid" : "")];
  if (floor) {
    params.push(floor[0], floor[1]);
    where.push(`(venue = 'kalshi' and volume_day >= $${params.length - 1}) or (venue = 'polymarket' and volume_day >= $${params.length})`);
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

/** How many bets are written down per exchange per day, most traded first. */
const MARKS_PER_DAY = 3000;

/** Writes down today's price for each exchange's most traded bets that close within six weeks. The first write of a day stands. */
async function markBets(sql: Sql): Promise<string> {
  let wrote = 0;
  for (const venue of ["kalshi", "polymarket"]) {
    const rows = (await sql.query(
      `insert into bet_marks (venue, id, day, price, bid, ask, category, closes_at)
       select venue, id, current_date, price, bid, ask, category, closes_at from bets
       where venue = $1 and price is not null and bid is not null and ask is not null and volume_day > 0
         and closes_at > now() + interval '6 hours' and closes_at < now() + interval '45 days'
       order by volume_day desc limit ${MARKS_PER_DAY}
       on conflict do nothing returning id`,
      [venue],
    )) as unknown[];
    wrote += rows.length;
  }
  return wrote ? `${wrote} prices written down` : "today's prices already written down";
}

/**
 * Looks up how closed bets settled, a few hundred at a time. Called on its own
 * schedule; stops at once if an exchange refuses. A bet with no result two
 * weeks after it closed is recorded as void so it is not asked about again.
 */
export async function gradeBets(sql: Sql): Promise<string> {
  const due = await sql<{ venue: string; id: string; old: boolean }>`
    select m.venue, m.id, bool_or(m.closes_at < now() - interval '14 days') as old
    from bet_marks m
    where m.closes_at < now() - interval '2 hours'
      and not exists (select 1 from bet_results r where r.venue = m.venue and r.id = m.id)
    group by m.venue, m.id order by min(m.closes_at) limit 600`;
  if (!due.length) return "no closed bets to grade";
  const found = new Map<string, boolean>();
  let refused = false;
  const kalshi = due.filter((d) => d.venue === "kalshi").map((d) => d.id);
  for (let i = 0; i < kalshi.length && !refused; i += 60) {
    const { status, body } = await getJson(`${KALSHI}/markets?limit=100&tickers=${kalshi.slice(i, i + 60).map(encodeURIComponent).join(",")}`);
    if (status === 429 || status === 403) {
      refused = true;
      break;
    }
    for (const m of ((body as { markets?: Array<{ ticker?: string; result?: string }> } | null)?.markets ?? [])) {
      if (m.ticker && (m.result === "yes" || m.result === "no")) found.set(`kalshi|${m.ticker}`, m.result === "yes");
    }
    await sleep(350);
  }
  const poly = due.filter((d) => d.venue === "polymarket").map((d) => d.id);
  for (let i = 0; i < poly.length && !refused; i += 40) {
    const { status, body } = await getJson(`${POLYMARKET}/markets?closed=true&limit=100&${poly.slice(i, i + 40).map((id) => `id=${encodeURIComponent(id)}`).join("&")}`);
    if (status === 429 || status === 403) {
      refused = true;
      break;
    }
    for (const m of (Array.isArray(body) ? (body as Array<{ id?: string | number; closed?: boolean; outcomePrices?: unknown }>) : [])) {
      if (m.id == null || m.closed !== true) continue;
      let prices: unknown = m.outcomePrices;
      try {
        if (typeof prices === "string") prices = JSON.parse(prices);
      } catch {
        continue;
      }
      const first = Array.isArray(prices) ? Number(prices[0]) : NaN;
      // A resolved market pays one side in full. Anything in between has not been resolved yet.
      if (first >= 0.99) found.set(`polymarket|${m.id}`, true);
      else if (first <= 0.01) found.set(`polymarket|${m.id}`, false);
    }
    await sleep(350);
  }
  const rows: Array<{ venue: string; id: string; yes: boolean | null }> = [];
  for (const d of due) {
    const key = `${d.venue}|${d.id}`;
    if (found.has(key)) rows.push({ venue: d.venue, id: d.id, yes: found.get(key)! });
    else if (d.old && !refused) rows.push({ venue: d.venue, id: d.id, yes: null });
  }
  if (rows.length) {
    await sql.query(
      `insert into bet_results (venue, id, yes) select venue, id, yes from jsonb_to_recordset($1::jsonb) as x(venue text, id text, yes boolean) on conflict (venue, id) do nothing`,
      [JSON.stringify(rows)],
    );
  }
  const settled = rows.filter((r) => r.yes != null).length;
  return `bets graded ${settled} of ${due.length} closed${rows.length - settled ? `, ${rows.length - settled} recorded as void` : ""}${refused ? "; an exchange refused a request" : ""}`;
}

export type BetRecord = { venue: string; logged: number; bets: number; settled: number; waiting: number; since: string | null; bands: SureBand[] };

/**
 * The forward record for one exchange: each settled bet counted once, at the
 * last price written down at least a day before it closed. A bet is one case
 * however many days it was marked, so a long-running bet does not count many times.
 */
export async function betRecord(sql: Sql, venue: string): Promise<BetRecord> {
  const [counts] = await sql<{ logged: number; bets: number; since: string | null }>`
    select count(*)::int as logged, count(distinct id)::int as bets, min(day)::text as since from bet_marks where venue = ${venue}`;
  const marks = await sql<{ price: number; bid: number; ask: number; yes: boolean }>`
    select distinct on (m.id) m.price, m.bid, m.ask, r.yes
    from bet_marks m join bet_results r on r.venue = m.venue and r.id = m.id
    where m.venue = ${venue} and r.yes is not null and m.day <= (m.closes_at - interval '1 day')::date
    order by m.id, m.day desc`;
  const [open] = await sql<{ n: number }>`
    select count(distinct m.id)::int as n from bet_marks m where m.venue = ${venue} and not exists (select 1 from bet_results r where r.venue = m.venue and r.id = m.id)`;
  const graded: GradedMark[] = marks.map((m) => ({ price: Number(m.price), bid: Number(m.bid), ask: Number(m.ask), yes: m.yes === true }));
  return { venue, logged: Number(counts?.logged ?? 0), bets: Number(counts?.bets ?? 0), settled: graded.length, waiting: Number(open?.n ?? 0), since: counts?.since ?? null, bands: sureRecord(graded) };
}

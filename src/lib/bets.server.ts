// Pulls every open bet from Kalshi and the most traded from Polymarket, and
// stores them so the site can search them. Read-only against both exchanges:
// nothing here can place an order.
import type { LeaveLog } from "@/lib/kpm171/gone.server";
import type { CoinPlaces } from "@/lib/card3/places";
import { keepCoinQuotes, openCoinPlaces } from "@/lib/card3/places.server";
import { behindCoins, type BestPlaces } from "@/lib/kpm173/places";
import { behind } from "@/lib/kpm186/places";
import { keepAnswers, openGamePlaces } from "@/lib/kpm186/places.server";
import { listenCoins, openGradingPlaces } from "@/lib/kpm188/places.server";
import { ROOM } from "@/lib/kpm197/room";
import { openWaits } from "@/lib/kpm198/queue.server";
import { dueSql, WAITS } from "@/lib/kpm198/waits";
import type { Terms } from "@/lib/bet-terms";
import { polyRaw, type PolyRaw } from "@/lib/algo29/state";
import { shutCounts, whyShut, type ShutWhy } from "@/lib/shut-markets";
import { playedSql } from "@/lib/game-day";
import { spellCities } from "@/lib/bet-media/teams";
import { cashRateOf, rungOf, easierOf, type Rung, quoteOf, kalshiSeriesRate, applySeriesFees, fromKalshi, fromPolymarket, polymarketFeeRate, sureRecord, type Bet, type GradedMark, type SureBand } from "@/lib/bets";
import type { Sql } from "@/lib/db";
import type { CheapTally } from "@/lib/algo22/cheap-line";
import { cheapRule } from "@/lib/algo22/cheap-yes";
import { keptCheapYes } from "@/lib/algo22/kept.server";
import { GAP_PAIRS_SQL } from "@/lib/bet-gap-sql";
import { crossAtSize, crossLegs, fieldAtSets, fieldFee, ladderFee, legFee, LIST_CONTRACTS, pairContracts, sideContracts } from "@/lib/bets-strategy";
import { ladderLocked } from "@/lib/audit19/ladder-lock";
import { ladderLogRow } from "@/lib/audit20/gap-rows";
import { crossLogRow, fieldLogRow, recordLadder } from "@/lib/audit22/record-rows";
import { bookOrder, bookWords, readBooks, type BookReads } from "@/lib/audit21/gap-books";
import { cashEarned, ruleFlags, rulesDiffer, walkPair, type Leg, type Level, type Step } from "@/lib/gap-math";
import { fieldComplete, fieldLocked, outcomeState, restCovers, restStated, findDeadlinePairs, findFieldYes, findThresholdPairs, pairLocked, type LockedRow, type StoredBet } from "@/lib/mispriced";
import { asOfFor, BET_FIELDS_STATE_KEY, cleanBets, emptyRead, FIELD_RULE_SQL, eventsRead, fieldsDue, fieldsFresh, isBetFieldsState, type BetFieldsState, EXCHANGE_HOST, exchangeRefusals, getJson as fetchJson, gradeChecks, gradeRows, isCover, overdueSql, recheckSql, isRefusal, kalshiStep, keptPause, keyHost, mayPrunePass, notePause, openOnExchange, parseKept, pastCeiling, pausesNow, polymarketGradeUrl, readKalshiMarkets, readPolymarketMarkets, staleListedIds, timeLeft } from "@/lib/bets-guard";
import { flushCounts, type Share } from "@/lib/exchange-pacer";
import { RECHECK_PER_ASK, spareOf, type Stored } from "@/lib/audit23/settle-check";
import { keepSettleCheck, recheckPicks } from "@/lib/audit23/settle-check.server";
import { closedSql } from "@/lib/e2e8/spell-rule";
import { closeCutOf, markRuleStart, ruleStarts } from "@/lib/e2e8/spell-rule.server";

const KALSHI = "https://api.elections.kalshi.com/trade-api/v2";
const POLYMARKET = "https://gamma-api.polymarket.com";
/** How long one refresh may spend fetching before it stores what it has. */
const BUDGET_MS = 20000;
/** Hours between refreshes. Prices on the page are as of the last one. */
/** Half an hour. Polymarket's most traded events are re-read every time; Kalshi's whole list takes four or five passes, so about two and a half hours. */
export const BETS_EVERY_HOURS = 0.5;
/**
 * bets11 (fresh1's finding): a refresh is skipped only while BOTH exchanges' newest stored rows are under twenty minutes
 * old. The collector runs about every thirty minutes, so the old rule (the newest row of either exchange under thirty
 * minutes) often found 29 minutes and skipped, and the lists refreshed about hourly. Twenty minutes is the refresh
 * claim's own window (claim "bets-started"), so two runs inside one window still cannot both refresh.
 */
export const BETS_SKIP_HOURS = 20 / 60;
export const BET_VENUES = ["kalshi", "polymarket"] as const;

/** True when every exchange's newest stored row is younger than BETS_SKIP_HOURS (ages in hours, by venue). */
export function betsFresh(ages: ReadonlyArray<{ venue: string; age: number | null }>, skipHours = BETS_SKIP_HOURS): boolean {
  const by = new Map(ages.map((a) => [a.venue, a.age == null ? null : Number(a.age)]));
  return BET_VENUES.every((v) => {
    const a = by.get(v);
    return a != null && Number.isFinite(a) && a < skipHours;
  });
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Never throws; a refused host is not asked again while it cools off (see bets-guard). `share` names the pacer share (exchange-pacer.ts). */
const getJson = (url: string, timeoutMs = 15000, share: Share = "other") => fetchJson(url, { timeoutMs, share });

/** Reads the refusals other server instances wrote down, so this one keeps away from that exchange too. */
export async function loadRefusals(sql: Sql): Promise<void> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = 'exchange-refusals'`.catch(() => [] as Array<{ value: unknown }>);
  const kept = parseKept(row?.value, (x): x is Record<string, unknown> => x != null && typeof x === "object" && !Array.isArray(x));
  for (const [key, value] of Object.entries(kept ?? {})) {
    const pause = keptPause(value);
    if (pause && EXCHANGE_HOST.test(keyHost(key))) notePause(key, pause);
  }
}
/** Writes down the refusals this instance has seen from the exchanges (when, and until when), for the others. */
export async function saveRefusals(sql: Sql): Promise<void> {
  // audit22: forced. Each step that reads an exchange ends here; the once-a-minute flush skipped a step that ended within
  // a minute of the last flush, and a server process that ended before the next one lost its counts. At 07:00Z on
  // 2026-12-25 the run notes of the last hour said 61 Kalshi books were read (06:09Z 15, 06:40Z 46) and hourByPath held
  // no '/markets/*/orderbook' at all. One kv row a call, at the end of a step, not one a request.
  await flushCounts(sql, Date.now(), true);
  const now = exchangeRefusals(pausesNow());
  if (!Object.keys(now).length) return;
  await sql`insert into kv (key, value, at) values ('exchange-refusals', ${JSON.stringify(now)}::jsonb, now()) on conflict (key) do update set value = case when jsonb_typeof(kv.value) = 'object' then kv.value || excluded.value else excluded.value end, at = excluded.at`.catch(() => undefined);
}

/**
 * Takes a turn at a job that must not run twice at once: true for the one caller that moved the marker, false for
 * every other caller until the marker is `minutes` old. One statement, so two visitors arriving together cannot both win.
 */
export async function claim(sql: Sql, key: string, minutes: number): Promise<boolean> {
  const rows = (await sql.query(
    `insert into kv (key, value, at) values ($1, 'true'::jsonb, now()) on conflict (key) do update set at = excluded.at where kv.at < now() - make_interval(secs => $2) returning key`,
    [key, Math.max(1, minutes * 60)],
  )) as unknown[];
  return rows.length > 0;
}

/**
 * Kalshi's list is too long to read in one go, so a refresh picks up where the
 * last one stopped (`from`) and reports where it stopped in turn. Over a few
 * refreshes every market is covered; reaching the end starts again from the top.
 */
async function kalshiBets(deadline: number, from: string, points?: number, /** algo35: at most this many pages. */ most = 120): Promise<{ bets: Bet[]; pages: number; whole: boolean; refused: boolean; next: string; failed: boolean; ended: boolean }> {
  const bets: Bet[] = [];
  let cursor = from;
  let pages = 0;
  for (; pages < most && timeLeft(deadline) > 1000; pages++) {
    const { status, body } = await getJson(`${KALSHI}/events?status=open&limit=200&with_nested_markets=true${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, timeLeft(deadline), "lists");
    const step = kalshiStep(status, body);
    // Told to slow down or go away: stop, and keep what was read and the place. Never retry around a refusal.
    if (step.kind === "refused") return { bets, pages, whole: false, refused: true, next: cursor, failed: false, ended: false };
    // A timeout or an error page says nothing about the place: keep it and carry on from it next time.
    if (step.kind === "failed") return { bets, pages, whole: false, refused: false, next: cursor, failed: true, ended: false };
    // A cursor the exchange no longer recognises: start again from the top next time.
    if (step.kind === "restart") return { bets, pages, whole: false, refused: false, next: "", failed: false, ended: false };
    for (const event of step.events) bets.push(...fromKalshi(event as Parameters<typeof fromKalshi>[0], points));
    // The end of the list. It is the whole list only if this pass began at the top.
    if (step.kind === "end") return { bets, pages: pages + 1, whole: !from, refused: false, next: "", failed: false, ended: true };
    cursor = step.next;
    await sleep(350);
  }
  return { bets, pages, whole: false, refused: false, next: cursor, failed: false, ended: false };
}

async function polymarketBets(deadline: number, points?: number): Promise<{ bets: Bet[]; pages: number; refused: boolean; scores: PolyRaw[] }> {
  const bets: Bet[] = [];
  // algo29: what these same answers say of the score of a running NFL or NHL game; no request of its own.
  const scores: PolyRaw[] = [];
  let pages = 0;
  // The feed is very large, so it is read most-traded first, fifty events at a time, until the time runs out.
  for (; pages < 12 && timeLeft(deadline) > 1000; pages++) {
    const { status, body } = await getJson(`${POLYMARKET}/events?closed=false&active=true&limit=50&offset=${pages * 50}&order=volume24hr&ascending=false`, timeLeft(deadline), "lists");
    if (isRefusal(status)) return { bets, pages, refused: true, scores };
    if (!Array.isArray(body) || !body.length) break;
    const readAt = new Date().toISOString();
    for (const event of body) {
      bets.push(...fromPolymarket(event as Parameters<typeof fromPolymarket>[0], points));
      const score = polyRaw(event, readAt);
      if (score) scores.push(score);
    }
    await sleep(250);
  }
  return { bets, pages, refused: false, scores };
}

/** Stored Polymarket bets asked about per refresh by sweepClosedListed, a hundred to a request. */
export const SWEEP_PER_REFRESH = 500;

/**
 * Takes off stored Polymarket bets whose closing time passed over a day ago, that the refresh starting at `since` did
 * not read, and that Polymarket now says no longer trade. A bet left out of the reply, or still open (Polymarket
 * often trades past the listed end date), stays. Returns how many were taken off. Never throws.
 */
async function sweepClosedListed(sql: Sql, since: string | null, deadline: number, log: LeaveLog): Promise<number> {
  const rows = (await sql
    .query(
      `select id from bets where venue = 'polymarket' and closes_at < now() - interval '1 day' and ($1::timestamptz is null or seen_at < $1::timestamptz)
       order by random() limit ${SWEEP_PER_REFRESH}`,
      [since],
    )
    .catch(() => [])) as Array<{ id: string }>;
  const ids = rows.map((r) => String(r.id)).filter((id) => /^\d{1,20}$/.test(id));
  let gone = 0;
  for (let i = 0; i < ids.length && timeLeft(deadline) > 3000; i += 100) {
    const batch = ids.slice(i, i + 100);
    const { status, body } = await getJson(polymarketGradeUrl(batch), Math.min(8000, timeLeft(deadline)), "lists");
    if (isRefusal(status) || status !== 200) break;
    const said = staleListedIds(batch, body);
    if (said.gone.length) {
      const out = (await sql.query(`delete from bets where venue = 'polymarket' and id = any($1::text[]) returning ${log.cols}`, [said.gone]).catch(() => [])) as unknown[];
      gone += out.length;
      await log.note("exchange says closed", out);
    }
  }
  return gone;
}

/**
 * Keeps the start of the rule text of every bet just read whose match key is also held on the other exchange, and
 * drops rules of bets no longer stored. One statement a thousand rows; no request to anyone. Returns the rows kept.
 */
export async function writeBetRules(sql: Sql, all: ReadonlyArray<{ venue: string; id: string; matchKey: string; rules?: string; terms?: Terms; volumeDay?: number }>): Promise<number> {
  // betsnext 2026-12-14: every bet the parse kept a rule for (matched, or traded in the last day: bets.ts), so a card on
  // one exchange can say how it settles; a matched bet still needs its match on the other exchange. A rule is rewritten
  // only when it changed, so a run writes little once the table is filled.
  const rows = all.filter((b) => b.rules).map((b) => ({ venue: b.venue, id: b.id, match_key: b.matchKey ?? "", rule: b.rules, terms: b.terms ?? null, traded: (b.volumeDay ?? 0) > 0 }));
  // kpm4: the terms column arrives by migration 0372; until it is there the rule is written as before.
  const col = rows.length ? ((await sql.query(`select 1 as ok from information_schema.columns where table_schema = current_schema() and table_name = 'bet_rules' and column_name = 'terms'`)) as unknown[]).length > 0 : false;
  let kept = 0;
  for (let i = 0; i < rows.length; i += 1000) {
    const got = (await sql.query(
      `insert into bet_rules (venue, id, rule, ${col ? "terms, " : ""}at)
       select x.venue, x.id, x.rule, ${col ? "x.terms, " : ""}now() from jsonb_to_recordset($1::jsonb) as x(venue text, id text, match_key text, rule text, terms jsonb, traded boolean)
       where x.traded or exists (select 1 from bets o where o.match_key <> '' and o.match_key = x.match_key and o.venue <> x.venue)
       on conflict (venue, id) do update set rule = excluded.rule, ${col ? "terms = excluded.terms, " : ""}at = excluded.at where bet_rules.rule is distinct from excluded.rule${col ? " or bet_rules.terms is distinct from excluded.terms" : ""} returning id`,
      [JSON.stringify(rows.slice(i, i + 1000))],
    )) as unknown[];
    kept += got.length;
  }
  await sql.query(`delete from bet_rules r where not exists (select 1 from bets b where b.venue = r.venue and b.id = r.id)`);
  return kept;
}

/**
 * Reads the settlement sources Kalshi lists for the series of questions also held on Polymarket whose own rule names
 * none (bestbets 2026-12-13: "Kalshi: none named" on nearly every matched pair), a few series a run (SERIES_RULE.perRun),
 * each kept for a week in kv. Through the paced Kalshi reader like every other Kalshi read; a refusal stops the step at
 * once. Returns how many series were read. Never throws.
 */
export async function readSeriesSources(sql: Sql, deadline: number, docs?: Map<string, unknown>): Promise<number> {
  try {
    const { SERIES_SOURCES_KEY, SERIES_RULE, seriesDue, seriesOf, seriesSourceText } = await import("@/lib/best-bets");
    const { parseSettlementSources } = await import("@/lib/bets-board");
    const rows = (await sql.query(
      `select distinct k.event_id, k.id from bets k where k.venue = 'kalshi' and k.match_key <> '' and coalesce(k.settles, '') = '' and (k.closes_at is null or k.closes_at > now())
         and exists (select 1 from bets p where p.venue = 'polymarket' and p.match_key = k.match_key) limit 600`,
    )) as Array<{ event_id: string | null; id: string }>;
    const [row] = await sql<{ value: unknown }>`select value from kv where key = ${SERIES_SOURCES_KEY}`;
    const kept = (parseKept(row?.value, (x): x is Record<string, { s: string; at: string }> => x != null && typeof x === "object" && !Array.isArray(x)) ?? {}) as Record<string, { s: string; at: string }>;
    const due = seriesDue(kept, rows.map((r) => seriesOf(String(r.event_id ?? ""), String(r.id))), Date.now());
    let read = 0;
    for (const series of due) {
      if (timeLeft(deadline) < 4000) break;
      const got = await getJson(`${KALSHI}/series/${encodeURIComponent(series)}`, 8000, "other");
      if (isRefusal(got.status)) break;
      if (got.status !== 200 || !got.body) continue;
      // audit17: the same document carries the series' fee; readSeriesFees takes it from here instead of asking again.
      docs?.set(series, got.body);
      kept[series] = { s: seriesSourceText(parseSettlementSources(got.body)), at: new Date().toISOString() };
      read += 1;
    }
    if (!read) return 0;
    const trimmed = Object.fromEntries(Object.entries(kept).sort((a, b) => (b[1].at < a[1].at ? -1 : 1)).slice(0, SERIES_RULE.keep));
    await sql`insert into kv (key, value, at) values (${SERIES_SOURCES_KEY}, ${JSON.stringify(trimmed)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
    return read;
  } catch {
    return 0;
  }
}

/** kv key: each Kalshi series' published fee ({ r: rate or null, t: fee type, m: multiplier, at }), read by readSeriesFees. */
export const SERIES_FEES_KEY = "kalshi-series-fees";
/** A series' fee is read again after this many days; at most this many series are asked a run. */
export const SERIES_FEES_RULE = { days: 7, idleDays: 28, perRun: 25, keep: 3000 } as const;
/** kpm3-a: a series nobody traded today is asked for its fee every four weeks, not every week; one never read is asked at once. */
export const seriesFeeDue = (readAt: string | undefined, volumeDay: number, now: number): boolean =>
  !readAt || !(Date.parse(readAt) > now - (volumeDay > 0 ? SERIES_FEES_RULE.days : SERIES_FEES_RULE.idleDays) * 86400_000);
type SeriesFee = { r: number | null; t: string; m: number | null; at: string };

/** The stored series fees (empty when none). */
export async function storedSeriesFees(sql: Sql): Promise<Record<string, SeriesFee>> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${SERIES_FEES_KEY}`.catch(() => [] as Array<{ value: unknown }>);
  return (parseKept(row?.value, (x): x is Record<string, SeriesFee> => x != null && typeof x === "object" && !Array.isArray(x)) ?? {}) as Record<string, SeriesFee>;
}

/**
 * Kalshi's fee by series (dataaudit3 item 5; dataaudit2 M11): Kalshi charges 0.07 x p x (1 - p) times a multiplier
 * each series publishes (its S&P 500 and Nasdaq-100 series 0.5, so 0.035), and some series charge nothing. Reads
 * GET /series/{ticker} (the request readSeriesSources and the live gap check already make) for the series with open
 * rows whose fee is not stored or is over a week old, the most traded first, SERIES_FEES_RULE.perRun a run; a refusal
 * ends the step. The rate goes onto every row of the series at the next refresh (applySeriesFees). Never throws.
 */
export async function readSeriesFees(sql: Sql, deadline: number, docs?: ReadonlyMap<string, unknown>): Promise<number> {
  try {
    const { seriesOf } = await import("@/lib/best-bets");
    const { parseSeriesMeta } = await import("@/lib/kalshi-sources");
    const { seriesFeesDue } = await import("@/lib/audit17/kalshi-batch");
    const kept = await storedSeriesFees(sql);
    const stale = Date.now() - SERIES_FEES_RULE.days * 86400_000;
    // audit17: series documents this run already read (readSeriesSources asks the same GET /series/{ticker}) give their
    // fee without a second request (audit16: 93 /series/* requests in the collector's day, the two steps overlapping).
    let read = 0;
    for (const [series, body] of seriesFeesDue(kept, docs, stale)) {
      const meta = parseSeriesMeta(body);
      if (!meta) continue;
      kept[series] = { r: kalshiSeriesRate(meta), t: meta.feeType, m: meta.feeMultiplier, at: new Date().toISOString() };
      read += 1;
    }
    const rows = (await sql.query(
      `select event_id, min(id) as id, sum(coalesce(volume_day, 0))::float8 as vol from bets where venue = 'kalshi' and (closes_at is null or closes_at > now()) group by event_id order by vol desc limit 2000`,
    )) as Array<{ event_id: string | null; id: string; vol: number }>;
    const traded = new Map<string, number>();
    for (const r of rows) {
      const series = seriesOf(String(r.event_id ?? ""), String(r.id));
      traded.set(series, (traded.get(series) ?? 0) + (Number(r.vol) || 0));
    }
    const due = [...traded.keys()].filter((x) => x && seriesFeeDue(kept[x]?.at, traded.get(x) ?? 0, Date.now())).slice(0, SERIES_FEES_RULE.perRun);
    for (const series of due) {
      if (timeLeft(deadline) < 4000) break;
      const got = await getJson(`${KALSHI}/series/${encodeURIComponent(series)}`, 8000, "other");
      if (isRefusal(got.status)) break;
      if (got.status !== 200 || !got.body) continue;
      const meta = parseSeriesMeta(got.body);
      if (!meta) continue;
      kept[series] = { r: kalshiSeriesRate(meta), t: meta.feeType, m: meta.feeMultiplier, at: new Date().toISOString() };
      read += 1;
    }
    if (!read) return 0;
    const trimmed = Object.fromEntries(Object.entries(kept).sort((a, b) => (b[1].at < a[1].at ? -1 : 1)).slice(0, SERIES_FEES_RULE.keep));
    await sql`insert into kv (key, value, at) values (${SERIES_FEES_KEY}, ${JSON.stringify(trimmed)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
    return read;
  } catch {
    return 0;
  }
}

/** Writes the rows of one read over the stored ones (refreshBets and algo35's catch-up). */
async function storeRows(sql: Sql, all: readonly Bet[]): Promise<void> {
  // One statement per two thousand rows: the rows travel as a single piece of JSON.
  for (let i = 0; i < all.length; i += 2000) {
    // bid_size, ask_size, fee_rate and settles feed the strategy view's market-quality columns (bets-strategy.ts, migration 0022);
    // listed_at, change_hour and open_interest feed the tabs' market board (bets-board.ts, migration 0027).
    const chunk = all.slice(i, i + 2000).map((b) => ({ venue: b.venue, id: b.id, event_id: b.eventId, event: b.event, outcome: b.outcome, category: b.category, price: b.price, bid: b.bid, ask: b.ask, volume_day: b.volumeDay, volume: b.volume, closes_at: b.closesAt, url: b.url, exclusive: b.exclusive, other: b.other, match_key: b.matchKey, change_day: b.changeDay, bid_size: b.bidSize ?? null, ask_size: b.askSize ?? null, fee_rate: b.feeRate ?? null, settles: b.settles ?? "", listed_at: b.listedAt ?? null, change_hour: b.changeHour ?? null, open_interest: b.openInterest ?? null }));
    await sql.query(
      `insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, url, exclusive, other, match_key, change_day, bid_size, ask_size, fee_rate, settles, listed_at, change_hour, open_interest, seen_at)
       select venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, url, coalesce(exclusive, false), coalesce(other, ''), coalesce(match_key, ''), change_day, bid_size, ask_size, fee_rate, coalesce(settles, ''), listed_at, change_hour, open_interest, now()
       from jsonb_to_recordset($1::jsonb) as x(venue text, id text, event_id text, event text, outcome text, category text, price float8, bid float8, ask float8, volume_day float8, volume float8, closes_at timestamptz, url text, exclusive boolean, other text, match_key text, change_day float8, bid_size float8, ask_size float8, fee_rate float8, settles text, listed_at timestamptz, change_hour float8, open_interest float8)
       on conflict (venue, id) do update set exclusive = excluded.exclusive, other = excluded.other, match_key = excluded.match_key, change_day = excluded.change_day, event = excluded.event, outcome = excluded.outcome, category = excluded.category, price = excluded.price, bid = excluded.bid, ask = excluded.ask, volume_day = excluded.volume_day, volume = excluded.volume, closes_at = excluded.closes_at, url = excluded.url, bid_size = excluded.bid_size, ask_size = excluded.ask_size, fee_rate = excluded.fee_rate, settles = excluded.settles, listed_at = coalesce(excluded.listed_at, bets.listed_at), change_hour = excluded.change_hour, open_interest = excluded.open_interest, seen_at = excluded.seen_at`,
      [JSON.stringify(chunk)],
    );
  }
}

/** A whole pass of Kalshi's list has reached its end: what it did not see is taken off, by mayPrunePass's rules. Returns how many. */
async function prunePass(sql: Sql, log: LeaveLog): Promise<number> {
  let closed = 0;
  const [pass] = await sql<{ value: unknown }>`select value from kv where key = 'bets-pass'`;
  const passStart = typeof pass?.value === "string" && pass.value.replace(/^"|"$/g, "") ? pass.value.replace(/^"|"$/g, "") : null;
  if (passStart) {
    const [n] = (await sql.query(`select count(*) filter (where seen_at >= $1::timestamptz)::int as seen, count(*) filter (where seen_at < $1::timestamptz)::int as old from bets where venue = 'kalshi'`, [passStart])) as unknown as Array<{ seen: number; old: number }>;
    if (mayPrunePass({ whole: true, refused: false, seenInPass: Number(n?.seen ?? 0), notSeen: Number(n?.old ?? 0) })) {
      const gone = (await sql.query(`delete from bets where venue = 'kalshi' and seen_at < $1::timestamptz returning ${log.cols}`, [passStart])) as unknown[];
      closed += gone.length;
      await log.note("end of a pass", gone);
    }
  }
  return closed;
}

/** Refreshes the stored bets when the last refresh is old enough. Returns a line for the collector's log. */
export async function refreshBets(sql: Sql, force = false, deadline = Date.now() + BUDGET_MS + 10000): Promise<string> {
  if (!force) {
    // Per exchange: a list that is behind is refreshed even while the other is fresh. A Kalshi refusal still pauses
    // Kalshi (loadRefusals below; its reads stop at once while it cools off), never worked around.
    const ages = await sql<{ venue: string; age: number | null }>`select venue, extract(epoch from (now() - max(seen_at))) / 3600 as age from bets group by venue`;
    if (betsFresh(ages)) return "bets fresh";
  }
  if (timeLeft(deadline) < 8000) return "bets refresh skipped: too little time left in this run";
  // If a refresh was cut off by the host before it could finish, do not start another on every run: one attempt
  // every twenty minutes at most, whatever happened to the last. Taken in one statement, so two visitors' nudges
  // arriving together cannot both start one.
  if (force) await sql`insert into kv (key, value, at) values ('bets-started', 'true'::jsonb, now()) on conflict (key) do update set at = excluded.at`;
  else if (!(await claim(sql, "bets-started", 20))) return "bets refresh tried recently";
  await loadRefusals(sql);
  const started = Date.now();
  const [startedAt] = await sql<{ at: string }>`select now()::text as at`;
  // The two are read one after the other, each with half the time.
  const budget = Math.min(BUDGET_MS, timeLeft(deadline) - 5000);
  const [place] = await sql<{ value: unknown }>`select value from kv where key = 'bets-cursor'`;
  const from = typeof place?.value === "string" ? place.value.replace(/^"|"$/g, "") : "";
  // A pass of Kalshi's whole list starts when a refresh begins at the top; its start is kept until it reaches the end.
  if (!from) await sql`insert into kv (key, value, at) values ('bets-pass', ${JSON.stringify(startedAt?.at ?? "")}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  // kpm177: while its switch is on, a game's terms keep every sentence on overtime, a tie, a move or a call-off. The same requests, and `rule` is written as before.
  const points = (await import("@/lib/kpm177/whole.server").then((m) => m.wholeOn(sql)).catch(() => false)) ? started : undefined;
  const kalshi = await kalshiBets(started + budget / 2, from, points);
  const poly = await polymarketBets(Date.now() + budget / 2, points);
  // algo29: kept only while its switch is on (/api/jobs?mode=algo29-on&what=record); never fails the refresh.
  if (poly.scores.length) await import("@/lib/algo29/live.server").then((m) => m.keepPolyScores(sql, poly.scores)).catch(() => 0);
  const saveCursor = () => sql`insert into kv (key, value, at) values ('bets-cursor', ${JSON.stringify(kalshi.next)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  // A market can appear under two events, or on two pages if the list shifts while it is read. Keep one, and only
  // what can be shown: a price from 0 to 1, a bid below the ask, an outcome with a name.
  const all = cleanBets([...kalshi.bets, ...poly.bets]);
  // pipeline3: what the guard above turned away or repaired, counted by exchange in ingest_quarantine (bets-door.ts).
  await (await import("@/lib/bets-door")).noteBetDoor(sql, [...kalshi.bets, ...poly.bets]).catch(() => 0);
  // pipeline3: the source → store hop for each list: now less the start of its read (freshness-chain.ts).
  {
    const { noteHop } = await import("@/lib/freshness-chain.server");
    const lag = Date.now() - started;
    if (kalshi.bets.length) await noteHop(sql, "bets-kalshi", { lagMs: lag, maxMs: lag, n: kalshi.bets.length });
    if (poly.bets.length) await noteHop(sql, "bets-polymarket", { lagMs: lag, maxMs: lag, n: poly.bets.length });
  }
  // Each Kalshi row carries its series' fee rate when one is stored (dataaudit3 item 5).
  applySeriesFees(all, await storedSeriesFees(sql), (await import("@/lib/best-bets")).seriesOf);
  await saveRefusals(sql);
  if (!all.length) {
    await saveCursor();
    return `bets: nothing read${kalshi.refused || poly.refused ? " (an exchange refused the request)" : kalshi.failed ? " (Kalshi did not answer)" : ""}; the stored list is kept`;
  }
  await storeRows(sql, all);
  // The rule text of bets listed on both exchanges (bestbets 2026-12-12): the page that sets two listings side by side
  // shows each one's own rule, from the answer already read. Never fails the refresh (the table arrives by migration).
  await writeBetRules(sql, all).catch(() => 0);
  // The place in Kalshi's list moves on only once what was read up to it is stored.
  await saveCursor();
  // Within an event read just now, a bet that was not in the answer has closed or settled: the exchanges list only
  // open markets. It is taken off now rather than shown as open for two more days.
  const read = eventsRead(all);
  // kpm171: what leaves by the four deletions below is written down with its door while that log is on; they themselves do not change.
  const log = await (await import("@/lib/kpm171/gone.server")).leaveLog(sql);
  let closed = 0;
  for (const venue of ["kalshi", "polymarket"] as const) {
    if (!read[venue].length) continue;
    const gone = (await sql.query(`delete from bets where venue = $1 and event_id = any($2::text[]) and seen_at < $3::timestamptz returning ${log.cols}`, [venue, read[venue], startedAt?.at])) as unknown[];
    closed += gone.length;
    await log.note("event read again", gone);
  }
  // A whole pass of Kalshi's list has reached its end: an event it did not see has closed (Kalshi lists open events only).
  const endOfPass = kalshi.ended;
  if (endOfPass) closed += await prunePass(sql, log);
  // What this refresh covered, so the page can say whether the list is whole.
  const cover = { kalshiWhole: kalshi.whole || endOfPass, kalshiPages: kalshi.pages, polymarketEvents: poly.pages * 50, refused: kalshi.refused || poly.refused };
  await sql`insert into kv (key, value, at) values ('bets-cover', ${JSON.stringify(cover)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  // Write down today's price for the actively traded bets that settle soon, once a day. These are graded later.
  const marked = await markBets(sql);
  // algo27: the starts of games the stores hold now, kept before a listing or a schedule's week goes. Never fails the run.
  if (await claim(sql, "game-starts-kept", 60).catch(() => false)) await import("./game-start.server.ts").then((m) => m.keepStarts(sql)).catch(() => 0);
  // A bet that has not been seen for two days has closed or been delisted.
  await log.note("two days unread", (await sql.query(`delete from bets where seen_at < now() - interval '2 days' returning ${log.cols}`)) as unknown[]);
  // Polymarket bets past their closing time by over a day that this refresh did not read (their event is no longer
  // among the 600 most traded): asked about by id, a hundred to a request, and taken off when Polymarket says they
  // no longer trade. Five requests at most a refresh (2026-12-08: 14,466 such bets were still listed).
  const swept = await sweepClosedListed(sql, startedAt?.at ?? null, deadline, log);
  closed += swept;
  await log.done();
  // Kalshi's own settlement sources for the series of matched questions, a few a run (bestbets).
  const seriesDocs = new Map<string, unknown>();
  const series = await readSeriesSources(sql, deadline, seriesDocs);
  // Kalshi's fee multiplier by series, a few a run (dataaudit3 item 5); the documents just read give theirs first (audit17).
  const fees = await readSeriesFees(sql, deadline, seriesDocs);
  const note = `${kalshi.bets.length} Kalshi (${kalshi.pages} pages${kalshi.whole ? ", all" : ", partial"}) and ${poly.bets.length} Polymarket (${poly.pages * 50} most traded events)`;
  return `bets stored ${note}${kalshi.refused || poly.refused ? "; an exchange refused a request" : ""}${closed ? `; ${closed} closed bets taken off` : ""}${series ? `; ${series} Kalshi series sources read` : ""}${fees ? `; ${fees} Kalshi series fees read` : ""} in ${Math.round((Date.now() - started) / 1000)}s; ${marked}`;
}

/**
 * algo35 (register 2027-01-01-algo35-lost-half-hours): reads up to `most` more pages of Kalshi's list from the place the last read stopped,
 * for a half hour that passed without one, and stores them as refreshBets does. Kalshi alone, through the same line and pace; a refusal
 * stops it, and what was read before is kept. It does not begin again at the top once it reaches the end: the next run does.
 */
export async function readMoreKalshi(sql: Sql, most: number, deadline: number): Promise<{ pages: number; prices: number; refused: boolean }> {
  await loadRefusals(sql);
  const started = Date.now(), [since] = await sql<{ at: string }>`select now()::text as at`, [place] = await sql<{ value: unknown }>`select value from kv where key = 'bets-cursor'`;
  const from = typeof place?.value === "string" ? place.value.replace(/^"|"$/g, "") : "";
  if (!from) await sql`insert into kv (key, value, at) values ('bets-pass', ${JSON.stringify(since?.at ?? "")}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  const points = (await import("@/lib/kpm177/whole.server").then((m) => m.wholeOn(sql)).catch(() => false)) ? started : undefined;
  const kalshi = await kalshiBets(deadline, from, points, most), all = cleanBets(kalshi.bets);
  await saveRefusals(sql);
  if (all.length) {
    applySeriesFees(all, await storedSeriesFees(sql), (await import("@/lib/best-bets")).seriesOf);
    await storeRows(sql, all);
    await writeBetRules(sql, all).catch(() => 0);
  }
  await sql`insert into kv (key, value, at) values ('bets-cursor', ${JSON.stringify(kalshi.next)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  const log = await (await import("@/lib/kpm171/gone.server")).leaveLog(sql), ids = eventsRead(all).kalshi;
  if (ids.length) await log.note("event read again", (await sql.query(`delete from bets where venue = 'kalshi' and event_id = any($1::text[]) and seen_at < $2::timestamptz returning ${log.cols}`, [ids, since?.at])) as unknown[]);
  if (kalshi.ended) await prunePass(sql, log);
  await log.done();
  return { pages: kalshi.pages, prices: all.length, refused: kalshi.refused };
}

export type BetRow = { venue: string; id: string; event: string; outcome: string; category: string; price: number | null; bid: number | null; ask: number | null; volumeDay: number; volume: number; closesAt: string | null; url: string };
export type BetQuery = { q?: string; venue?: string; category?: string; sort?: string; band?: string; offset?: number; /** How much must have traded today: "any", "some", "solid" or "heavy". */ floor?: string; /** For the payout list: the least sure the crowd may be of the outcome, from 0.5 to 0.99. */ minSure?: number; /** Keep questions that are all but settled (98.5 in 100 or more) in the most-traded and closing-soonest lists. */ decided?: boolean; /** Only these questions, each written as venue, a bar, and the question's key. */ keys?: string[] };

/**
 * Trading today that a bet needs to count as liquid, as [Kalshi contracts, Polymarket dollars].
 * A price on a thinly traded bet is only an offer for a few shares: buying any size moves it.
 */
export const VOLUME_FLOORS: Record<string, [number, number]> = { some: [100, 1000], solid: [500, 5000], heavy: [5000, 50000] };
/** Questions left out of an ordinary list because their exchange said they are not trading (kpm2-b). */
export type NotTradingOut = { kalshi: string[]; polymarket: string[] };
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

/**
 * How old the stored list is, and what the last refresh covered. For one exchange, that exchange's last read; for
 * both, the older of the two, so a list one exchange has stopped answering for is never dated by the other's.
 * A cover entry that is not the expected shape is treated as missing rather than breaking the page.
 */
function metaOf(facets: ListFacets, venue?: string): { asOf: string | null; cover: BetCover | null } {
  return { asOf: asOfFor(facets.latest, venue === "kalshi" || venue === "polymarket" ? venue : undefined), cover: facets.cover };
}

/**
 * The figures every page of the list carries whatever the visitor filtered on: when each exchange was last read,
 * what that read covered, how many bets and questions are open, and the categories. They change only when the
 * collector refreshes the list (every half hour), yet each used to be recounted over the whole table, one statement
 * after another, on every page of every visit. They are now read together and kept for a minute per server.
 */
type ListFacets = {
  latest: Array<{ venue: string; at: string | null }>;
  cover: BetCover | null;
  betCounts: Array<{ venue: string; n: number }>;
  questionCounts: Array<{ venue: string; bets: number; questions: number }>;
  categories: Array<{ venue: string; category: string; n: number }>;
};
export const FACETS_KEPT_MS = 60_000;
const facetsKept = new WeakMap<object, { at: number; value: Promise<ListFacets> }>();

/** The four standing figures worked out over the stored bets, with `fields` the question grouping CTE to count from. */
async function facetFigures(sql: Sql, fields: string): Promise<NonNullable<BetFieldsState["facets"]>> {
  const [latest, betCounts, questionCounts, categories] = await Promise.all([
    sql<{ venue: string; at: string | null }>`select venue, to_char(max(seen_at) at time zone 'UTC', 'YYYY-MM-DD HH24:MI') as at from bets group by venue`,
    sql<{ venue: string; n: number }>`select venue, count(*)::int as n from bets group by venue order by venue`,
    // Every open bet belongs to exactly one event, so the bets are the events' sizes added up; a field is one
    // question and every other bet is its own. The same two numbers as joining the bets back and counting.
    sql.query(`with ${fields} select venue, sum(n)::int as bets, sum(case when field then 1 else n end)::int as questions from fields group by venue order by venue`) as unknown as Promise<Array<{ venue: string; bets: number; questions: number }>>,
    // Only open bets, as the list itself shows (audit L5): a chip must not count bets the list leaves out.
    sql<{ venue: string; category: string; n: number }>`select venue, category, count(*)::int as n from bets where category <> '' and (closes_at is null or closes_at > now()) group by venue, category having count(*) >= 5 order by count(*) desc limit 60`,
  ]);
  return {
    latest,
    betCounts: betCounts.map((c) => ({ venue: c.venue, n: Number(c.n) })),
    questionCounts: questionCounts.map((c) => ({ venue: c.venue, bets: Number(c.bets), questions: Number(c.questions) })),
    categories: categories.map((c) => ({ venue: c.venue, category: c.category, n: Number(c.n) })),
  };
}

/**
 * The standing figures. Worked out once per exchange pass beside the question grouping (refreshBetFields) and kept in
 * kv; a list load reads that one row, plus the newest stored bet's time (one step down the bets_seen index) to be
 * sure no refresh has landed since. Before 2026-12-06 each load on a cold server grouped the whole bets table three
 * more times. When the kept figures are missing, too old or behind the list, they are worked out live as before.
 */
export function listFacets(sql: Sql, now = Date.now()): Promise<ListFacets> {
  const kept = facetsKept.get(sql);
  if (kept && now - kept.at < FACETS_KEPT_MS) return kept.value;
  const value = (async (): Promise<ListFacets> => {
    const [coverRows, state, [newest]] = await Promise.all([
      sql<{ value: unknown }>`select value from kv where key = 'bets-cover'`,
      keptFieldsState(sql),
      sql<{ seen: string | null }>`select max(seen_at)::text as seen from bets`,
    ]);
    const cover = parseKept(coverRows[0]?.value, isCover);
    if (state?.facets && fieldsFresh(state, now) && (newest?.seen ?? null) === (state.seen ?? null)) return { ...state.facets, cover };
    return { ...(await facetFigures(sql, fieldsFresh(state, now) ? FIELDS_KEPT : FIELDS)), cover };
  })();
  facetsKept.set(sql, { at: now, value });
  // A read that failed is not kept: the next page asks again.
  value.catch(() => { if (facetsKept.get(sql)?.value === value) facetsKept.delete(sql); });
  return value;
}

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
  // The page, its count and the list's standing figures are asked for together rather than one after another.
  const [rows, [count], facets] = await Promise.all([
    sql.query(
      `select venue, id, event, outcome, category, price, bid, ask, volume_day as "volumeDay", volume, to_char(closes_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as "closesAt", url from bets where ${cond} order by ${order}, id limit 60 offset ${offset}`,
      params,
    ) as unknown as Promise<BetRow[]>,
    sql.query(`select count(*)::int as n from bets where ${cond}`, params) as unknown as Promise<Array<{ n: number }>>,
    listFacets(sql),
  ]);
  const { asOf, cover } = metaOf(facets, query.venue);
  const counts = facets.betCounts;
  const categories = facets.categories;
  return {
    cover,
    rows: rows.map((row) => ({ ...row, price: row.price == null ? null : Number(row.price), bid: row.bid == null ? null : Number(row.bid), ask: row.ask == null ? null : Number(row.ask), volumeDay: Number(row.volumeDay), volume: Number(row.volume) })),
    total: Number(count?.n ?? 0),
    asOf,
    counts: counts.map((c) => ({ venue: c.venue, n: Number(c.n) })),
    categories: categories.map((c) => ({ venue: c.venue, category: c.category, n: Number(c.n) })),
  };
}

/**
 * How many bets ONE RUN may write down per exchange, most traded first. Not a day's limit: the job runs many times a day
 * and each run adds the bets no earlier run of the day wrote. 2026-12-14 to 12-27: 11,745 to 15,448 rows a day over both
 * exchanges, median 12,847 (research/weak46/audit.md).
 */
const MARKS_PER_RUN = 3000;

/**
 * Writes down today's price for each exchange's most traded bets that close within six weeks. The first write of a day
 * stands. The listing's fee rate is written beside it (betsvalue 2026-12-08, migration 0049) so the record charges the
 * fee the market showed. So are the contracts on offer at its bid and ask (algo16, migration 0367), from the same stored
 * row; a size the listing did not give, or gave as 0 beside a price, stays empty. Exported for its test.
 */
export async function markBets(sql: Sql): Promise<string> {
  let wrote = 0;
  for (const venue of ["kalshi", "polymarket"]) {
    const rows = (await sql.query(
      `insert into bet_marks (venue, id, day, price, bid, ask, category, closes_at, fee_rate, bid_size, ask_size)
       select venue, id, current_date, price, bid, ask, category, closes_at, fee_rate,
         case when bid_size > 0 then bid_size end, case when ask_size > 0 then ask_size end from bets
       where venue = $1 and price is not null and bid is not null and ask is not null and volume_day > 0
         and closes_at > now() + interval '6 hours' and closes_at < now() + interval '45 days'
       order by volume_day desc limit ${MARKS_PER_RUN}
       on conflict do nothing returning id`,
      [venue],
    )) as unknown[];
    wrote += rows.length;
    // Which question each bet written down today belongs to, kept after the bet leaves `bets` (math fix 2026-12-07).
    await sql.query(
      `insert into bet_mark_events (venue, id, event_id)
       select b.venue, b.id, b.event_id from bets b join bet_marks m on m.venue = b.venue and m.id = b.id and m.day = current_date
       where b.venue = $1 on conflict do nothing`,
      [venue],
    );
  }
  return wrote ? `${wrote} prices written down` : "today's prices already written down";
}

/**
 * Looks up how closed bets settled, a few hundred at a time. Called on its own schedule. Each exchange is asked on
 * its own: a refusal from one stops that one and never the other.
 *
 * The queue is every bet written to a record that needs its result: the daily marks, the outside marks, and (from
 * 2026-12-09) the bet-model references and flags. The same 300 bets an exchange a run, the same batches and pauses:
 * the wider queue asks no more of either exchange in a run.
 *
 * A bet is due once its close has passed, read from the live list (`bets.closes_at`) while the bet is still stored,
 * else from the latest close written down for it (audit C2). Only bets that closed within the last 200 days are
 * asked about, in a random order per exchange so one stuck batch cannot hold the head of the queue for ever.
 *
 * A result is written only from a market the exchange actually returned (audit C1): yes or no; void when the
 * exchange itself says void or cancelled; or void with the reason "ceiling" when the bet is still unsettled 120 days
 * after its real close and the exchange does not say it is still trading. A ceiling void is asked about again once a
 * week while it is inside the 200 days, and replaced if a result appears.
 */
/** audit13: places a run, per exchange, given first to bets already waiting on this site's grading, oldest first. */
export const LATE_FIRST_PER_VENUE = 100;
/** kpm3-a: closed Kalshi markets asked in one request (it was 60): the hundred every other batch read of the site asks. */
export const KALSHI_GRADE_BATCH = 100;

export async function gradeBets(sql: Sql, deadline = Date.now() + 25000, opts: { perVenue?: number; /** kpm197: a call minutes before the cards are made, which may leave room for the prices of coming games. */ beforeCards?: boolean } = {}): Promise<string> {
  const perVenue = Math.max(1, Math.min(300, Math.round(opts.perVenue ?? 300)));
  // Each exchange gets its own share of the queue, so bets one exchange will not answer about cannot fill it.
  // betsnext 2026-12-14: the queue remembers what it asked (bet_grade_checks, migration 0109). Never-asked bets go
  // first, then the longest ago; a bet the exchange says is pending waits an hour, one it says still trades six hours
  // (RECHECK_HOURS; bets10: two hours while inside a day of its own close, FRESH_OPEN). The order used to be random, so a
  // bet could go unasked for many runs by chance.
  // audit13 2026-12-23: the first LATE_FIRST_PER_VENUE places of each exchange go to the bets already waiting on this
  // site (overdueSql: the very rule /api/health's "waits on this site's grading" counts), oldest close first; the rest
  // keep the order above. With never-asked bets taken newest close first, a never-asked bet that closed days ago
  // waited behind every newer one on every run the queue was full (76 on Kalshi, the oldest closed 20 days ago, while
  // 10,513 were graded in a day). Same 300 a run, same batches and pace.
  // kpm198 (register 2027-01-02-kpm198-ask-old-bets-less-often): with its switch on the waits grow with a bet's age (kpm198/waits.ts).
  const waits = await openWaits(sql);
  const lateSql = overdueSql("c", "coalesce(b.closes_at, g.marked)");
  // kpm158: every question our own coin chance was written beside is owed a result too (coin_chances, migration 0397). Same
  // queue, places and pace; left out until the table is there.
  const coins = (await import("./kpm158/table.server.ts").then((m) => m.coinTable(sql)).catch(() => false)) ? "union all select venue, id, closes_at from coin_chances where closes_at > now() - interval '200 days'" : "";
  // card1 (2026-12-31-card1-coin-cards-rule): and every card of "What to bet on" that was written down (bet_shown, migration 0399).
  const cards = (await import("./kpm158/table.server.ts").then((m) => m.cardTable(sql)).catch(() => false)) ? "union all select venue, id, closes_at from bet_shown where what = 'card' and closes_at > now() - interval '200 days'" : "";
  // kpm166: and every question a bookmakers' line was written beside (game_line_marks, migration 0400). Same queue, places and pace.
  const gameLines = (await import("./kpm166/table.server.ts").then((m) => m.lineTables(sql)).catch(() => false)) ? "union all select venue, id, closes_at from game_line_marks where closes_at > now() - interval '200 days'" : "";
  const queue = (await sql.query(`
    select venue, id, closes < now() - interval '14 days' as old, to_char(closes at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as closes_at, n as place, late, said from (
     select u.*, row_number() over (partition by u.venue order by (u.late and u.nl <= $2) desc, case when u.late and u.nl <= $2 then u.nl end asc, u.asked_at asc nulls first, u.closes desc) as n from (
      select g.venue, g.id, coalesce(b.closes_at, g.marked) as closes, c.asked_at, c.verdict as said, ${lateSql} as late,
        row_number() over (partition by g.venue, ${lateSql} order by coalesce(b.closes_at, g.marked) asc) as nl
      from (
        select m.venue, m.id, max(m.closes_at) as marked, bool_or(m.closes_at between now() - interval '${WAITS.monthTo} hours' and now() - interval '${WAITS.monthFrom} hours') as month
        from (select venue, id, closes_at from bet_marks where closes_at > now() - interval '200 days'
              union all select venue, id, closes_at from outside_marks where closes_at > now() - interval '200 days'
              -- graderfix 2026-12-09: a bet with a written reference or flag is owed a result too. Coin ladder levels
              -- are priced straight from the live list (bet-models CRYPTO_SQL) and often sit in neither marks table,
              -- so their references, flags and picks could never be graded (picks were voided 30 days after the close).
              union all select venue, id, closes_at from bet_refs where closes_at > now() - interval '200 days'
              union all select venue, id, closes_at from bet_ref_flags where closes_at > now() - interval '200 days'
              -- reach 2026-12-14: a bet a family member tracks by hand (tracked_bets, migration 0135) is owed a result too, so
              -- its "settled" alert and My day line can say how it ended. Same queue and pace; no new grading step.
              union all select venue, id, closes_at from tracked_bets where closes_at > now() - interval '200 days'
              -- bets6 2026-12-19: every market a written BUY verdict names is owed a result too (bet_verdicts, migration
              -- 0210: the market and, for a pair, its other leg), or the verdict record could grade only those that
              -- happened to sit in another record. Same queue and pace; no new grading step.
              union all select venue, id, closes_at from bet_verdicts where graded_at is null and closes_at > now() - interval '200 days'
              union all select other_venue, other_id, closes_at from bet_verdicts where graded_at is null and other_id is not null and closes_at > now() - interval '200 days'
              -- bets13 2026-12-22: every market the Kalshi 91-99c maker test holds a paper order on is owed a result too
              -- (maker_markets, migration 0348), settled from bet_results as its entry says. Same queue and pace.
              union all select 'kalshi', ticker, close_at from maker_markets where close_at > now() - interval '200 days'
              ${coins}
              ${cards}
              ${gameLines}
              -- bestbets 2026-12-12: every listing a written "Best bets right now" row names is owed a result too
              -- (both legs of a lock-in, and the other exchange's listing of a price saving), or the row could never be graded.
              union all select l.venue, l.id, e.due_at from estimates e
                cross join lateral jsonb_to_recordset(coalesce(e.detail->'legs', '[]'::jsonb) || case when e.detail->'other' is null or jsonb_typeof(e.detail->'other') <> 'object' then '[]'::jsonb else jsonb_build_array(e.detail->'other') end) as l(venue text, id text)
                where e.kind = 'best-bet' and e.graded_at is null and e.due_at > now() - interval '200 days' and l.id <> '') m
        where not exists (
          select 1 from bet_results r where r.venue = m.venue and r.id = m.id
            and not (r.yes is null and r.reason = 'ceiling' and r.checked_at < now() - interval '7 days'))
        group by m.venue, m.id) g
      left join bets b on b.venue = g.venue and b.id = g.id
      left join bet_grade_checks c on c.venue = g.venue and c.id = g.id
      where coalesce(b.closes_at, g.marked) < now() - interval '2 hours'
        and coalesce(b.closes_at, g.marked) > now() - interval '200 days'
        and ${dueSql("c", "coalesce(b.closes_at, g.marked)", recheckSql("c.verdict", "c.closes_at"), "g.month")}) u) t
    where n <= $1`, [perVenue, LATE_FIRST_PER_VENUE])) as Array<{ venue: string; id: string; old: boolean; closes_at: string | null; place: unknown; late: boolean | null; said: string | null }>;
  if (!queue.length) return "no closed bets to grade";
  await loadRefusals(sql);
  const read = emptyRead();
  // Ids in a batch the exchange answered. Only these can be voided at the ceiling: a bet never asked about this run
  // (a refusal, an error page, out of time) has said nothing and writes nothing.
  const asked = new Set<string>();
  const refused = { kalshi: false, polymarket: false };
  let failed = 0;
  // The two exchanges are asked in turn, a batch each (bug sweep 2026-12-07): Kalshi used to go first and its 300 closed
  // bets could spend the whole grading share, so Polymarket went unasked run after run (0 graded in a day, 3,044 waiting).
  const sizes = { kalshi: queue.filter((d) => d.venue === "kalshi").length, polymarket: queue.filter((d) => d.venue === "polymarket").length };
  // audit23 (register 2026-12-25-audit23-settlement-cross-check, G2): the free places of each exchange's last request
  // carry stored results written a day earlier, asked again (never a new request; a full last request carries none).
  // They are read into their own record, so they are never graded, queued or rewritten here: settle-check.ts compares
  // them with what was stored, and every settled reply of the due bets on a field our verdict does not read.
  const spare = { kalshi: spareOf(sizes.kalshi, RECHECK_PER_ASK.kalshi), polymarket: spareOf(sizes.polymarket, RECHECK_PER_ASK.polymarket) };
  // kpm3-a: never more than the registered size of 60 left free, and only places a request of 100 really has.
  spare.kalshi = Math.min(spare.kalshi, spareOf(sizes.kalshi, KALSHI_GRADE_BATCH));
  const extra: Record<"kalshi" | "polymarket", Stored[]> = { kalshi: await recheckPicks(sql, "kalshi", spare.kalshi), polymarket: await recheckPicks(sql, "polymarket", spare.polymarket) };
  // kpm188 (register 2027-01-01-kpm188-grading-places): what is still empty behind both in the last Kalshi request asks for the price
  // of bets on coming games; null while its switch is off. Only the cards on games read the answers; how a bet ended is not read.
  const gamePlaces = sizes.kalshi ? await openGradingPlaces(sql) : null;
  // kpm197 (register 2027-01-02-kpm197-grading-room-for-game-bets): with a full queue no place is empty. Once a half hour, before the
  // cards are made, a few bets Kalshi has said are not settled then wait for the next call: not asked, not written down, so first there.
  const empty = spareOf(sizes.kalshi, KALSHI_GRADE_BATCH) - extra.kalshi.length;
  const wait = new Set(opts.beforeCards ? (gamePlaces?.waiting(queue.filter((d) => d.venue === "kalshi").map((d) => ({ id: d.id, place: Number(d.place), late: d.late === true, said: d.said })), empty) ?? []) : []);
  const due = wait.size ? queue.filter((d) => d.venue !== "kalshi" || !wait.has(d.id)) : queue;
  const kalshi = due.filter((d) => d.venue === "kalshi").map((d) => d.id);
  const poly = due.filter((d) => d.venue === "polymarket").map((d) => d.id);
  const batches: Array<{ venue: "kalshi" | "polymarket"; ids: string[] }> = [];
  // kpm3-a: a full hundred Kalshi markets a request, as every other batch read of the site asks: three requests for 300, not five.
  for (let i = 0, j = 0; i < kalshi.length || j < poly.length; i += KALSHI_GRADE_BATCH, j += 40) {
    if (i < kalshi.length) batches.push({ venue: "kalshi", ids: kalshi.slice(i, i + KALSHI_GRADE_BATCH) });
    if (j < poly.length) batches.push({ venue: "polymarket", ids: poly.slice(j, j + 40) });
  }
  const unasked = { kalshi: 0, polymarket: 0 };
  // What became of each batch, for the queue's memory (gradeChecks): answered or failed; a batch never sent keeps nothing.
  const outcomes: Array<{ venue: string; ids: string[]; outcome: "answered" | "failed" | "unasked" }> = [];
  const lastBatch = { kalshi: -1, polymarket: -1 };
  batches.forEach((b, n) => (lastBatch[b.venue] = n));
  const recheckRead = emptyRead();
  const extraAnswered = { kalshi: false, polymarket: false };
  const crossed: Record<"kalshi" | "polymarket", Array<Record<string, unknown>>> = { kalshi: [], polymarket: [] };
  for (const [n, { venue, ids: batch }] of batches.entries()) {
    if (refused[venue]) continue;
    const more = n === lastBatch[venue] ? extra[venue].map((x) => x.id) : [];
    if (timeLeft(deadline) <= 2000) {
      unasked[venue] += batch.length;
      continue;
    }
    if (venue === "kalshi") {
      const games = n === lastBatch.kalshi ? (gamePlaces?.fill([...batch, ...more]) ?? []) : [];
      const { status, body } = await getJson(`${KALSHI}/markets?limit=100&tickers=${[...batch, ...more, ...games].map(encodeURIComponent).join(",")}`, timeLeft(deadline), "grading");
      if (isRefusal(status)) {
        refused.kalshi = true;
        continue;
      }
      const markets = (body as { markets?: unknown } | null)?.markets;
      if (status !== 200 || !Array.isArray(markets)) {
        failed += 1;
        outcomes.push({ venue, ids: batch, outcome: "failed" });
        continue;
      }
      // Only markets present in the reply get a verdict; a ticker left out of it says nothing.
      readKalshiMarkets(batch, markets, read);
      const mine = new Set(batch);
      crossed.kalshi.push(...(markets as Array<Record<string, unknown>>).filter((m) => !!m && typeof m === "object" && mine.has(String(m.ticker))));
      if (more.length) {
        readKalshiMarkets(more, markets, recheckRead);
        extraAnswered.kalshi = true;
      }
      if (games.length) await gamePlaces?.heard(markets);
    } else {
      // Asked with closed=any (polymarketGradeUrl): Gamma's /markets leaves closed markets out unless asked, so the
      // old request (no closed parameter) only ever answered about markets still trading and graded none (0 a day).
      const { status, body } = await getJson(polymarketGradeUrl([...batch, ...more]), timeLeft(deadline), "grading");
      if (isRefusal(status)) {
        refused.polymarket = true;
        continue;
      }
      if (status !== 200 || !Array.isArray(body)) {
        failed += 1;
        outcomes.push({ venue, ids: batch, outcome: "failed" });
        continue;
      }
      readPolymarketMarkets(batch, body, read);
      const mine = new Set(batch);
      crossed.polymarket.push(...(body as Array<Record<string, unknown>>).filter((m) => !!m && typeof m === "object" && mine.has(String(m.id))));
      if (more.length) {
        readPolymarketMarkets(more, body, recheckRead);
        extraAnswered.polymarket = true;
      }
    }
    outcomes.push({ venue, ids: batch, outcome: "answered" });
    for (const id of batch) asked.add(`${venue}|${id}`);
    await sleep(350);
  }
  await saveRefusals(sql);
  if (outcomes.some((o) => o.outcome === "answered"))
    await keepSettleCheck(sql, {
      at: new Date().toISOString(),
      spare,
      kalshiMarkets: crossed.kalshi,
      polymarketMarkets: crossed.polymarket,
      rechecked: (["kalshi", "polymarket"] as const).flatMap((v) => (extraAnswered[v] ? extra[v].map((x) => ({ stored: x, now: recheckRead.said.get(`${v}|${x.id}`) })) : [])),
    });
  await gamePlaces?.counted(sizes.kalshi, wait.size);
  await waits.counted(outcomes, new Set(queue.flatMap((d) => (d.said == null ? [] : [`${d.venue}|${d.id}`]))), { kalshi: empty, polymarket: spareOf(sizes.polymarket, RECHECK_PER_ASK.polymarket) - extra.polymarket.length }, crossed.kalshi.filter((m) => read.said.get(`kalshi|${String(m.ticker)}`) === "pending"));
  const now = Date.now();
  const rows = gradeRows(
    // Past the ceiling only for a market the exchange actually returned (audit C1): one left out of the reply says nothing.
    due.map((d) => ({ venue: d.venue, id: d.id, old: d.old === true, ceiling: asked.has(`${d.venue}|${d.id}`) && read.said.has(`${d.venue}|${d.id}`) && pastCeiling(read.closes.get(`${d.venue}|${d.id}`) ?? d.closes_at, now) })),
    read.found,
    read.said,
  );
  if (rows.length) {
    // A ceiling void asked about again is replaced by what the exchange now says; any other result is never changed.
    await sql.query(
      `insert into bet_results (venue, id, yes, reason) select venue, id, yes, reason from jsonb_to_recordset($1::jsonb) as x(venue text, id text, yes boolean, reason text)
       on conflict (venue, id) do update set yes = excluded.yes, reason = excluded.reason, checked_at = now()
       where bet_results.yes is null and bet_results.reason = 'ceiling'`,
      [JSON.stringify(rows.map((r) => ({ venue: r.venue, id: r.id, yes: r.yes, reason: r.yes == null ? (r.reason ?? null) : null })))],
    );
  }
  const checks = gradeChecks(outcomes, read, waits.part(crossed.kalshi));
  if (checks.length) {
    await sql.query(
      `insert into bet_grade_checks (venue, id, asked_at, verdict, closes_at, asks)
       select venue, id, now(), verdict, closes::timestamptz, 1 from jsonb_to_recordset($1::jsonb) as x(venue text, id text, verdict text, closes text)
       on conflict (venue, id) do update set asked_at = excluded.asked_at, verdict = excluded.verdict,
         closes_at = coalesce(excluded.closes_at, bet_grade_checks.closes_at), asks = bet_grade_checks.asks + 1`,
      [JSON.stringify(checks)],
    );
    // Kept a little past the 200-day grading window; on the asked_at index, so cheap.
    await sql.query(`delete from bet_grade_checks where asked_at < now() - interval '210 days'`);
  }
  const settled = rows.filter((r) => r.yes != null).length;
  const late = unasked.kalshi + unasked.polymarket;
  const lateText = late ? `${late} not asked before the time ran out (${[unasked.kalshi ? `Kalshi ${unasked.kalshi}` : "", unasked.polymarket ? `Polymarket ${unasked.polymarket}` : ""].filter(Boolean).join(", ")})` : "";
  const why = [refused.kalshi ? "Kalshi refused a request" : "", refused.polymarket ? "Polymarket refused a request" : "", failed ? `${failed} request${failed === 1 ? "" : "s"} went unanswered` : "", lateText].filter(Boolean).join(", ");
  return `bets graded ${settled} of ${due.length} closed${rows.length - settled ? `, ${rows.length - settled} recorded as void` : ""}${why ? `; ${why}` : ""}`;
}

// ------------------------------------------------------------------ the grading job (betsnext 2026-12-14)
// Grading had a 12-second share of the collector's bets step and was skipped outright when the step ran short; the
// collector was starved in 66 of 362 runs a week and grading was skipped 177 times (actionsgreen). The job below runs
// gradeBets alone, with its own time, from its own GitHub workflow (bets-grade.yml, through /api/jobs?mode=bets-grade),
// so the backlog no longer depends on the shared collector. Same queue, batches, pace and refusal rules as before: it
// asks no exchange anything the collector would not, and never at the same time as the collector's own grading.

/** The kv row the job writes after each call: when, and its note. The collector's grade step reads it (fallback rule). */
export const GRADE_JOB_KEY = "bets-grade-job";
/** One grading job call at a time (a lease in kv, run-lock.ts), stale after two minutes. */
export const GRADE_JOB_LEASE = "bets-grade-lease";
/** The most one call grades for: well inside the host's 300 s and the database window. */
export const GRADE_JOB_MS = 50_000;
/** The collector grades only when the job has not graded for this long (the fallback). */
export const GRADE_JOB_FRESH_MIN = 65;

const inGradeWindow = (ms: number): boolean => new Date(ms).getUTCMinutes() % 30 < 10;
const gradeWindowEnd = (ms: number): number => {
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes() - (d.getUTCMinutes() % 30) + 10, 0);
};

export type GradeJobRun = { ok: boolean; ran: boolean; note: string; ms: number };

/** Whether the grading job graded in the last GRADE_JOB_FRESH_MIN minutes (the collector then leaves grading to it). */
export async function gradingJobRecent(sql: Sql): Promise<boolean> {
  const [row] = await sql.query<{ fresh: boolean }>(`select at > now() - make_interval(mins => $2::int) as fresh from kv where key = $1`, [GRADE_JOB_KEY, GRADE_JOB_FRESH_MIN]).catch(() => [] as Array<{ fresh: boolean }>);
  return row?.fresh === true;
}

/**
 * One call of the grading job: only inside the database's write window (the first ten minutes of each half hour), never
 * while the collector is grading (its grade-run claim under three minutes old and not the job's own), one call at a
 * time. Grades for up to GRADE_JOB_MS or until ten seconds before the window shuts, then sets the grade-run claim so
 * the collector's grade step waits five minutes, and stamps GRADE_JOB_KEY.
 */
export async function runBetsGradeJob(sql: Sql, nowMs = Date.now()): Promise<GradeJobRun> {
  const t0 = Date.now();
  const done = (ran: boolean, note: string, ok = true): GradeJobRun => ({ ok, ran, note, ms: Date.now() - t0 });
  if (!inGradeWindow(nowMs)) return done(false, "outside the database's write window (the first ten minutes of each half hour): nothing done");
  const [held] = await sql.query<{ busy: boolean }>(`select at > now() - interval '3 minutes' and value <> '"job"'::jsonb as busy from kv where key = 'grade-run'`);
  if (held?.busy === true) return done(false, "the collector is grading now; the next call grades");
  const { claimRun, finishRun } = await import("./run-lock.ts");
  const holder = `bets-grade ${t0}-${Math.floor(Math.random() * 1e6)}`;
  if (!(await claimRun(sql, { key: GRADE_JOB_LEASE, holder, staleMinutes: 2 }))) return done(false, "another grading call is running");
  try {
    await sql.query(`insert into kv (key, value, at) values ('grade-run', '"job"'::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`);
    const until = Math.min(Date.now() + GRADE_JOB_MS, gradeWindowEnd(nowMs) - 10_000 + (Date.now() - nowMs));
    const note = await gradeBets(sql, until, { beforeCards: new Date(nowMs).getUTCMinutes() % 30 < ROOM.minute }).catch((e: unknown) => `grading failed: ${e instanceof Error ? e.message : "unknown"}`);
    await sql.query(`insert into kv (key, value, at) values ('grade-run', '"job"'::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`);
    await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [GRADE_JOB_KEY, JSON.stringify({ note, ms: Date.now() - t0 })]);
    return done(true, note, !/failed|refused/.test(note));
  } finally {
    await finishRun(sql, holder, GRADE_JOB_LEASE);
  }
}

// ------------------------------------------------------------------ stage E: the most traded, re-read each window
// (betsnext2 2026-12-14). Kalshi's list is too long for one collector pass, so a most-traded bet can show a quote hours
// old. This job re-reads the HOT_PER_VENUE most traded open bets of each exchange through the page's own live reader
// (liveQuotes: one request per 100 on each exchange, the same refusal rules and pacer) and writes the priced answers into
// bet_snaps with src 'hot'. The stored list (bets) is left to the collector. It runs as the first step of bets-grade.yml,
// before grading, so the two never ask an exchange at the same time, and only inside the database window. A market the
// exchange answered as not trading is kept in the job's kv note (not as a snap: a snap without a price is no quote).

/** The kv row the hot job writes after each call. */
export const HOT_JOB_KEY = "bets-hot-job";

export type HotJobRun = { ok: boolean; ran: boolean; note: string; ms: number; written?: number; shut?: number };

export async function runBetsHotJob(sql: Sql, nowMs = Date.now()): Promise<HotJobRun> {
  const t0 = Date.now();
  const done = (ran: boolean, note: string, ok = true, extra: Partial<HotJobRun> = {}): HotJobRun => ({ ok, ran, note, ms: Date.now() - t0, ...extra });
  if (!inGradeWindow(nowMs)) return done(false, "outside the database's write window (the first ten minutes of each half hour): nothing done");
  const { HOT_PICK_SQL, hotSnapRows } = await import("@/lib/bets-board");
  await loadRefusals(sql);
  // bets4: the most traded, then traded bets closing within a day; each pick says which (for the note).
  const why = new Map<string, string>();
  const pick = async (venue: string) =>
    ((await sql.query(HOT_PICK_SQL, [venue])) as Array<{ id: unknown; why?: unknown }>).map((r) => {
      why.set(`${venue}|${String(r.id)}`, String(r.why ?? "top"));
      return String(r.id);
    });
  const ids = { kalshi: await pick("kalshi"), polymarket: await pick("polymarket") };
  if (!ids.kalshi.length && !ids.polymarket.length) return done(true, "no open traded bets stored: nothing asked");
  // kpm2-c: with the reading plan's switch on, the places of markets known to be over go to others (reading-plan.ts).
  const plan = await import("@/lib/reading-plan.server").then((m) => m.planHot(sql, ids.kalshi));
  const scores = new Map<string, PolyRaw>();
  const got = await liveQuotes({ ...ids, kalshi: plan.ids }, Date.now() + 25_000, scores);
  // algo29: a score minutes old when the BUY job runs; off until switched on, and it never fails the re-read.
  if (scores.size) await import("@/lib/algo29/live.server").then((m) => m.keepPolyScores(sql, [...scores.values()])).catch(() => 0);
  await saveRefusals(sql);
  await flushCounts(sql).catch(() => undefined);
  // The plan's added quotes are for the lists visitors see: they never enter bet_snaps, which registered tests read.
  const added = (key: string) => key.startsWith("kalshi|") && plan.fill.has(key.slice(7));
  const rows = hotSnapRows(Object.fromEntries(Object.entries(got.quotes).filter(([k]) => !added(k))));
  if (plan.note) {
    const extra = Object.fromEntries(Object.entries(got.quotes).filter(([k]) => added(k)).map(([k, q]) => [k.slice(7), { ...q, at: q.at ?? got.at }]));
    await import("@/lib/reading-plan.server").then((m) => m.keepPlanQuotes(sql, extra, got.shut.filter((k) => k.startsWith("kalshi|")).map((k) => k.slice(7)))).catch(() => undefined);
  }
  if (rows.length) {
    await sql.query(
      `insert into bet_snaps (venue, id, at, price, bid, ask, src)
       select venue, id, now(), price, bid, ask, 'hot' from jsonb_to_recordset($1::jsonb) as x(venue text, id text, price float8, bid float8, ask float8)
       on conflict do nothing`,
      [JSON.stringify(rows)],
    );
  }
  // kpm2-b: which markets answered "not trading", and why, kept for the lists visitors see (shut-markets.ts).
  await import("@/lib/shut-markets.server").then((m) => m.noteShut(sql, got.why, Object.keys(got.quotes))).catch(() => undefined);
  const by = (venue: string) => rows.filter((r) => r.venue === venue).length;
  const closing = rows.filter((r) => why.get(`${r.venue}|${r.id}`) === "closing").length;
  const asked = [...why.values()].filter((w) => w === "closing").length;
  const note = `hot quotes: Kalshi ${by("kalshi")} of ${ids.kalshi.length}, Polymarket ${by("polymarket")} of ${ids.polymarket.length}${asked ? `; closing within a day ${closing} of ${asked}` : ""}${got.shut.length ? `; ${got.shut.length} answered as not trading (${shutCounts(Object.values(got.why).map((w) => ({ why: w })))})` : ""}${got.refused ? "; an exchange refused a request" : ""}${plan.note}`;
  await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [HOT_JOB_KEY, JSON.stringify({ note, written: rows.length, asked: ids.kalshi.length + ids.polymarket.length, closing: { written: closing, asked }, shut: got.shut.slice(0, 200), refused: got.refused })]);
  return done(true, note, !got.refused, { written: rows.length, shut: got.shut.length });
}

/** Kalshi's fee on one contract bought at this price, rounded up to the cent as an order is (audit M12). */

const seriesRate = new Map<string, number>();
/** audit13: series whose fee the kv store (readSeriesFees, SERIES_FEES_KEY) already holds, even as "not costed" (null). */
const seriesKnown = new Set<string>();
let seriesSeededAt = 0;
/**
 * audit13: fills kalshiRates' memory from the fees readSeriesFees keeps in kv (3,000 series, re-read weekly), at most
 * once an hour per server process. Before, every cold process re-asked Kalshi GET /series/{s} for up to 12 series per
 * call, three calls a gap pass (the live pair check, the field check, the related gaps), for fees the store already had.
 */
export async function seedSeriesRates(sql: Sql, now = Date.now()): Promise<number> {
  if (now - seriesSeededAt < 3600_000) return 0;
  seriesSeededAt = now;
  const kept = await storedSeriesFees(sql).catch(() => ({}) as Record<string, SeriesFee>);
  let n = 0;
  for (const [series, fee] of Object.entries(kept)) {
    if (typeof fee?.r === "number" && Number.isFinite(fee.r)) seriesRate.set(series, fee.r);
    seriesKnown.add(series);
    n += 1;
  }
  return n;
}
/** For tests: forget the kept series fees. */
export function forgetSeriesRates(): void {
  seriesRate.clear();
  seriesKnown.clear();
  seriesSeededAt = 0;
}
/**
 * Kalshi's fee rate for each market: seven cents on the dollar of price times one less price, times the
 * multiplier its series publishes. Read once per series and kept; the standard rate when it cannot be read.
 */
export async function kalshiRates(tickers: string[], deadline = Date.now() + 10000): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  let asked = 0;
  let refused = false;
  for (const ticker of tickers) {
    const series = ticker.split("-")[0];
    if (!seriesRate.has(series) && !seriesKnown.has(series) && asked < 12 && !refused && timeLeft(deadline) > 1500) {
      asked += 1;
      const { status, body } = await getJson(`${KALSHI}/series/${encodeURIComponent(series)}`, Math.min(5000, timeLeft(deadline)));
      if (status === 429 || status === 403) refused = true;
      const s = (body as { series?: { fee_type?: string; fee_multiplier?: number } } | null)?.series;
      // The fee type as well as the multiplier (dataaudit3 item 5): a fee-free series charges nothing, a flat one is not costed.
      const rate = status === 200 ? kalshiSeriesRate({ feeType: s?.fee_type ?? "quadratic", feeMultiplier: Number(s?.fee_multiplier) }) : null;
      if (rate != null) seriesRate.set(series, rate);
      await sleep(120);
    }
    out.set(ticker, seriesRate.get(series) ?? 0.07);
  }
  return out;
}

/** Polymarket's taker fee rate (bets.ts polymarketFeeRate); null when its schedule is not rate × p × (1 − p). */
const polymarketRate = polymarketFeeRate;

/** read1: the reading itself is cashRateOf (bets.ts), so that a second reader can be held beside it. */
export type CashRate = NonNullable<ReturnType<typeof cashRateOf>>;
/**
 * What money earns doing nothing: the average rate the US Treasury is paying on its bills, from the Treasury's
 * own figures, read once a day. A gap that locks in less than this over the time the money is tied up is not a gain.
 */
export async function cashRate(sql: Sql): Promise<CashRate | null> {
  const [kept] = await sql<{ value: unknown; age: number }>`select value, extract(epoch from (now() - at)) / 3600 as age from kv where key = 'cash-rate'`;
  const stored = parseKept(kept?.value, (x): x is CashRate => x != null && typeof x === "object" && typeof (x as CashRate).rate === "number" && typeof (x as CashRate).asOf === "string");
  if (stored && Number(kept.age) < 24) return stored;
  try {
    const { status, body } = await getJson("https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od/avg_interest_rates?filter=security_desc:eq:Treasury%20Bills&sort=-record_date&page%5Bsize%5D=1", 6000);
    const fresh = status === 200 ? cashRateOf(body) : null;
    if (fresh) {
      await sql`insert into kv (key, value, at) values ('cash-rate', ${JSON.stringify(fresh)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
      return fresh;
    }
  } catch { /* the stored one, however old, is better than none */ }
  return stored;
}

/**
 * Asks both exchanges, now, for everything behind each listed pair, and writes the answer onto it: the quotes,
 * every price level on Polymarket's books (one request), each exchange's own fee rate, and both sets of rules.
 * For the pairs with a gap it then reads Kalshi's full book too, and buys down both books a pair at a time for
 * as long as a pair still pays after both fees. A refusal stops it; the stored figures are then all there is.
 * card3: `coins` writes coin bets into the places its three list requests leave empty; no pair's figure reads them.
 */
async function checkLive(pairs: CrossGap[], cash: CashRate | null, deadline = Date.now() + 30000, coins: CoinPlaces | null = null): Promise<{ at: string | null; checked: number; note: string; books?: BookReads }> {
  if (!pairs.length) return { at: null, checked: 0, note: "" };
  if (timeLeft(deadline) < 4000) return { at: null, checked: 0, note: "There was no time left in this run for the live check, so the figures below are the stored ones." };
  const size = (x: unknown) => {
    const v = typeof x === "string" ? Number(x) : typeof x === "number" ? x : NaN;
    return Number.isFinite(v) && v > 0 ? v : 0;
  };
  const unit = (x: unknown) => {
    const v = typeof x === "string" ? Number(x) : typeof x === "number" ? x : NaN;
    return Number.isFinite(v) && v > 0 && v < 1 ? v : null;
  };
  const day = (x: unknown) => (typeof x === "string" && /^\d{4}-\d{2}-\d{2}/.test(x) ? x.slice(0, 10) : null);
  type Side = { bid: number | null; bidSize: number | null; ask: number | null; askSize: number | null; rules: string; closes: string | null; early: boolean; rate: number; buyYes: Level[] | null; buyNo: Level[] | null };
  const kalshi = new Map<string, Side>();
  const ownK = new Set(pairs.map((pair) => pair.ids.kalshi)), ownP = new Set(pairs.map((pair) => pair.ids.polymarket));
  const k = await getJson(`${KALSHI}/markets?limit=100&tickers=${[...pairs.map((pair) => pair.ids.kalshi), ...(coins?.fill("kalshi", [...ownK]) ?? [])].map(encodeURIComponent).join(",")}`, Math.min(12000, timeLeft(deadline)));
  if (isRefusal(k.status)) return { at: null, checked: 0, note: k.status === 429 && (k as { skipped?: boolean }).skipped ? "Kalshi refused a request a short while ago and is not asked again until that has cooled off, so the figures below are the stored ones." : "Kalshi refused the live check, so the figures below are the stored ones." };
  if (k.status !== 200 || !Array.isArray((k.body as { markets?: unknown } | null)?.markets)) return { at: null, checked: 0, note: "Kalshi did not answer the live check in time, so the figures below are the stored ones." };
  for (const m of (k.body as { markets?: Array<Record<string, unknown>> } | null)?.markets ?? []) {
    if (m.status !== "active" && m.status !== "open") continue;
    coins?.hear("kalshi", String(m.ticker), { bid: unit(m.yes_bid_dollars), ask: unit(m.yes_ask_dollars), bidSize: size(m.yes_bid_size_fp) || null, askSize: size(m.yes_ask_size_fp) || null });
    if (!ownK.has(String(m.ticker))) continue;
    kalshi.set(String(m.ticker), { bid: unit(m.yes_bid_dollars), bidSize: size(m.yes_bid_size_fp) || null, ask: unit(m.yes_ask_dollars), askSize: size(m.yes_ask_size_fp) || null, rules: [m.rules_primary, m.rules_secondary].filter((x) => typeof x === "string" && x).join(" "), closes: day(m.close_time), early: m.can_close_early === true, rate: 0.07, buyYes: null, buyNo: null });
  }
  const g = await getJson(`${POLYMARKET}/markets?limit=100&${[...pairs.map((pair) => pair.ids.polymarket), ...(coins?.fill("polymarket", [...ownP]) ?? [])].map((id) => `id=${encodeURIComponent(id)}`).join("&")}`, Math.min(12000, timeLeft(deadline)));
  if (isRefusal(g.status)) return { at: null, checked: 0, note: "Polymarket refused the live check, so the figures below are the stored ones." };
  if (g.status !== 200 || !Array.isArray(g.body)) return { at: null, checked: 0, note: "Polymarket did not answer the live check in time, so the figures below are the stored ones." };
  const token = new Map<string, string>(), tokenOfCoin = new Map<string, string>();
  const poly = new Map<string, Side>(), coinSide = new Map<string, Side>();
  for (const m of Array.isArray(g.body) ? (g.body as Array<Record<string, unknown>>) : []) {
    if (m.closed === true || m.active === false) continue;
    let tokens: unknown = m.clobTokenIds;
    try {
      if (typeof tokens === "string") tokens = JSON.parse(tokens);
    } catch {
      tokens = null;
    }
    const mine = ownP.has(String(m.id));
    if (Array.isArray(tokens) && tokens[0]) (mine ? token : tokenOfCoin).set(String(tokens[0]), String(m.id));
    const rate = polymarketRate(m);
    // A fee schedule the site cannot cost (exponent other than 1) leaves the pair unchecked rather than costed wrongly.
    if (rate == null) continue;
    (mine ? poly : coinSide).set(String(m.id), { bid: unit(m.bestBid), bidSize: null, ask: unit(m.bestAsk), askSize: null, rules: typeof m.description === "string" ? m.description : "", closes: day(m.endDate), early: false, rate, buyYes: null, buyNo: null });
  }
  // The books give every price level with the size standing at it, and a fresher price than the listing.
  if (token.size && timeLeft(deadline) > 3000) {
    const res = await fetchJson("https://clob.polymarket.com/books", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify([...token.keys(), ...tokenOfCoin.keys()].map((id) => ({ token_id: id }))), timeoutMs: Math.min(10000, timeLeft(deadline)) });
    const books = res.status === 200 ? (res.body as Array<{ asset_id?: string; bids?: Array<{ price: string; size: string }>; asks?: Array<{ price: string; size: string }> }> | null) : null;
    for (const book of Array.isArray(books) ? books : []) {
      const asset = String(book.asset_id ?? ""), id = token.get(asset) ?? tokenOfCoin.get(asset);
      const side = id ? poly.get(id) ?? coinSide.get(id) : null;
      if (!side) continue;
      const levels = (list: Array<{ price: string; size: string }> | undefined) => (list ?? []).map((level) => ({ price: Number(level.price), size: size(level.size) })).filter((level) => level.price > 0 && level.price < 1 && level.size > 0);
      const asks = levels(book.asks).sort((x, y) => x.price - y.price);
      const bids = levels(book.bids).sort((x, y) => y.price - x.price);
      side.ask = asks[0]?.price ?? null;
      side.askSize = asks[0]?.size ?? null;
      side.bid = bids[0]?.price ?? null;
      side.bidSize = bids[0]?.size ?? null;
      // "Yes" is bought from the asks. "No" is bought by taking the bids: a "yes" bid at 60 is a "no" on offer at 40.
      side.buyYes = asks;
      side.buyNo = bids.map((level) => ({ price: 1 - level.price, size: level.size }));
    }
  }
  if (coins) for (const [id, side] of [...poly, ...coinSide]) coins.hear("polymarket", id, { bid: side.bid, ask: side.ask, bidSize: side.bidSize || null, askSize: side.askSize || null });
  const rates = await kalshiRates(pairs.map((pair) => pair.ids.kalshi).filter((id) => kalshi.has(id)), deadline);
  for (const [id, side] of kalshi) side.rate = rates.get(id) ?? 0.07;
  type Way = { cheap: "kalshi" | "polymarket"; yesAsk: number; noBid: number; yesSize: number | null; noSize: number | null };
  const ways = new Map<CrossGap, Way>();
  let checked = 0;
  for (const pair of pairs) {
    const a = kalshi.get(pair.ids.kalshi);
    const b = poly.get(pair.ids.polymarket);
    if (!a || !b) continue;
    checked += 1;
    pair.flags = ruleFlags({ rules: a.rules, closes: a.closes, early: a.early }, { rules: b.rules, closes: b.closes });
    pair.differs = rulesDiffer(a.rules, b.rules);
    // Each way round: "yes" on one at its ask, "no" on the other at one dollar less its bid. A missing side cannot be bought.
    const both = [
      { cheap: "kalshi" as const, yesAsk: a.ask, noBid: b.bid, yesSize: a.askSize, noSize: b.bidSize },
      { cheap: "polymarket" as const, yesAsk: b.ask, noBid: a.bid, yesSize: b.askSize, noSize: a.bidSize },
    ].filter((way) => way.yesAsk != null && way.noBid != null) as Way[];
    if (!both.length) continue;
    ways.set(pair, both.sort((x, y) => y.noBid - y.yesAsk - (x.noBid - x.yesAsk))[0]);
  }
  // Kalshi's full book for every listed pair with a live gap (audit21, owner yes 2026-12-24; register
  // 2026-12-24-audit21-gap-books-walked), worth most at the top first, one paced request each (getJson: the pacer's turn
  // and cool-off, counted in dayByPath); a refusal or the check's own time ends it (audit21/gap-books.ts).
  const order = bookOrder([...ways.entries()]);
  const books = await readBooks(
    order,
    async (pair) => {
      const side = kalshi.get(pair.ids.kalshi) as Side;
      const got = await getJson(`${KALSHI}/markets/${encodeURIComponent(pair.ids.kalshi)}/orderbook?depth=25`, Math.min(5000, timeLeft(deadline)));
      const { status, body } = got;
      if (isRefusal(status)) return { refused: true };
      if ((got as { skipped?: boolean }).skipped) return { refused: false, skipped: true };
      const book = (body as { orderbook_fp?: { yes_dollars?: Array<[string, string]>; no_dollars?: Array<[string, string]> } } | null)?.orderbook_fp;
      if (book) {
        // Kalshi lists bids for "yes" and bids for "no". Buying "yes" takes the "no" bids, at one dollar less each, and the other way round.
        const across = (list: Array<[string, string]> | undefined) => (list ?? []).map(([price, amount]) => ({ price: 1 - Number(price), size: size(amount) })).filter((level) => level.price > 0 && level.price < 1 && level.size > 0);
        side.buyYes = across(book.no_dollars);
        side.buyNo = across(book.yes_dollars);
      }
      return { refused: false };
    },
    () => timeLeft(deadline),
    async () => {
      await sleep(120);
    },
  );
  for (const [pair, way] of ways) {
    const a = kalshi.get(pair.ids.kalshi) as Side;
    const b = poly.get(pair.ids.polymarket) as Side;
    const gap = way.noBid - way.yesAsk;
    const kalshiPrice = way.cheap === "kalshi" ? way.yesAsk : 1 - way.noBid;
    const polyPrice = way.cheap === "kalshi" ? 1 - way.noBid : way.yesAsk;
    // audit18: the live one-contract figure by the same published fee rule as the stored list (bets-strategy.ts legFee:
    // Kalshi's order fee rounded up to the cent, Polymarket's listed rate), as crossLegs does. It charged both rates
    // unrounded, so a live check could show "+0.4c" on prices the list, and the exchange, call eaten by fees.
    const fees = legFee("kalshi", kalshiPrice, a.rate) + legFee("polymarket", polyPrice, b.rate);
    // Where a whole book was not read, the one level known is the top: its price and the size standing at it.
    const top = (price: number, amount: number | null): Level[] => (amount != null ? [{ price, size: amount }] : []);
    const yesSide = way.cheap === "kalshi" ? a : b;
    const noSide = way.cheap === "kalshi" ? b : a;
    const yes: Leg = { levels: yesSide.buyYes ?? top(way.yesAsk, way.yesSize), rate: yesSide.rate, roundUp: way.cheap === "kalshi" };
    const no: Leg = { levels: noSide.buyNo ?? top(1 - way.noBid, way.noSize), rate: noSide.rate, roundUp: way.cheap !== "kalshi" };
    // A pair whose rules name different dates is two bets, and buying both sides of it locks in nothing.
    const walk = gap > 0 && !pair.differs ? walkPair(yes, no) : null;
    // audit22 (register 2026-12-25-audit22-gap-record-at-100): the record's walk, at most LIST_CONTRACTS pairs.
    const capped = gap > 0 && !pair.differs ? walkPair(yes, no, LIST_CONTRACTS) : null;
    const shares = way.yesSize != null && way.noSize != null ? Math.floor(Math.min(way.yesSize, way.noSize)) : null;
    // audit20: the one figure, one order a leg of up to 100 contracts, limited by the depth the walk finds (pairContracts).
    const contracts = pairContracts(walk?.pairs ?? null, shares);
    const feesAt = legFee("kalshi", kalshiPrice, a.rate, contracts) + legFee("polymarket", polyPrice, b.rate, contracts);
    pair.live = {
      cheap: way.cheap,
      yesAsk: way.yesAsk,
      noCost: 1 - way.noBid,
      gap,
      fees: feesAt,
      net: gap - feesAt,
      contracts,
      fees1: fees,
      net1: gap - fees,
      shares,
      rates: { kalshi: a.rate, polymarket: b.rate },
      walk: walk ? { pairs: walk.pairs, outlay: walk.outlay, fees: walk.fees, profit: walk.profit, steps: walk.steps.slice(0, 40), deep: a.buyYes != null } : null,
      cash: walk && walk.pairs > 0 && cash && pair.years != null ? cashEarned(walk.outlay, cash.rate, pair.years) : null,
      record: capped ? { pairs: capped.pairs, outlay: capped.outlay, profit: capped.profit, cash: capped.pairs > 0 && cash && pair.years != null ? cashEarned(capped.outlay, cash.rate, pair.years) : null } : null,
    };
    if (gap > 0) pair.rules = { kalshi: a.rules.slice(0, 900), polymarket: b.rules.slice(0, 900) };
  }
  return { at: new Date().toISOString().slice(0, 16).replace("T", " "), checked, note: bookWords(books), books };
}

/**
 * The one-winner questions, asked again now. Betting against every outcome with a bid costs one dollar less each
 * bid, plus the fee on each, and pays at least one dollar fewer than the number of outcomes. Two requests in all.
 */
async function checkFields(fields: FieldGap[], deadline = Date.now() + 15000, best: BestPlaces | null = null): Promise<void> {
  const unit = (x: unknown) => {
    const v = typeof x === "string" ? Number(x) : typeof x === "number" ? x : NaN;
    return Number.isFinite(v) && v > 0 && v < 1 ? v : null;
  };
  const size = (x: unknown) => {
    const v = typeof x === "string" ? Number(x) : typeof x === "number" ? x : NaN;
    return Number.isFinite(v) && v > 0 ? v : null;
  };
  const now = new Map<string, { bid: number | null; size: number | null; rate: number }>();
  const ids = (venue: string) => [...new Set(fields.filter((field) => field.venue === venue).flatMap((field) => field.ids))].slice(0, 100);
  const k = ids("kalshi");
  if (k.length && timeLeft(deadline) > 2000) {
    // kpm173: `best` writes old names of the Best bets list into the places left; no question's sum reads them.
    const { status, body } = await getJson(`${KALSHI}/markets?limit=100&tickers=${[...k, ...(best?.fill(k) ?? [])].map(encodeURIComponent).join(",")}`, Math.min(10000, timeLeft(deadline)));
    if (best && status === 200) for (const m of (body as { markets?: Array<Record<string, unknown>> } | null)?.markets ?? []) if (m && openOnExchange("kalshi", m)) best.hear(String(m.ticker), { bid: unit(m.yes_bid_dollars), ask: unit(m.yes_ask_dollars), bidSize: size(m.yes_bid_size_fp), askSize: size(m.yes_ask_size_fp) });
    if (status === 200) {
      const rates = await kalshiRates(k, deadline);
      for (const m of (body as { markets?: Array<Record<string, unknown>> } | null)?.markets ?? []) now.set(`kalshi|${String(m.ticker)}`, { bid: m.status === "active" || m.status === "open" ? unit(m.yes_bid_dollars) : null, size: size(m.yes_bid_size_fp), rate: rates.get(String(m.ticker)) ?? 0.07 });
    }
  }
  const p = ids("polymarket");
  if (p.length && timeLeft(deadline) > 2000) {
    const { status, body } = await getJson(`${POLYMARKET}/markets?limit=100&${p.map((id) => `id=${encodeURIComponent(id)}`).join("&")}`, Math.min(10000, timeLeft(deadline)));
    // A leg whose fee schedule the site cannot cost is left out, so the field is not summed (every outcome must answer).
    if (status === 200) for (const m of Array.isArray(body) ? (body as Array<Record<string, unknown>>) : []) { const rate = polymarketRate(m); if (rate != null) now.set(`polymarket|${String(m.id)}`, { bid: m.closed === true || m.active === false ? null : unit(m.bestBid), size: null, rate }); }
  }
  for (const field of fields) {
    const legs = field.ids.map((id) => now.get(`${field.venue}|${id}`));
    // Every outcome must have answered, or the sum is of a different question than the stored one.
    if (!legs.length || legs.some((leg) => !leg)) continue;
    const held = (legs as Array<{ bid: number | null; size: number | null; rate: number }>).filter((leg) => leg.bid != null) as Array<{ bid: number; size: number | null; rate: number }>;
    const bids = held.reduce((sum, leg) => sum + leg.bid, 0);
    const sizes = held.map((leg) => leg.size);
    const sets = sizes.length && sizes.every((x) => x != null) ? Math.floor(Math.min(...(sizes as number[]))) : null;
    // audit16: the published fee per venue (fieldFee: Kalshi's order fee rounded up to the cent). audit21 (owner yes
    // 2026-12-24): one order a leg of the sets on offer, at most LIST_CONTRACTS (sideContracts), as the cross list's
    // figure; the one-set figure stays (net1, outlay1) for the hover note and the gap record.
    const contracts = sideContracts(sets);
    const fees = fieldFee(field.venue, held, contracts);
    const fees1 = fieldFee(field.venue, held);
    field.live = { legs: held.length, bids, fees, net: bids - 1 - fees, outlay: held.length - bids + fees, contracts, net1: bids - 1 - fees1, outlay1: held.length - bids + fees1, sets, atSets: fieldAtSets(field.venue, held, sets == null ? null : Math.min(sets, contracts)) };
  }
}

export type LiveQuote = { price: number | null; bid: number | null; ask: number | null; /** Shares standing at each, where the exchange gives them (kpm3-c). */ bidSize?: number | null; askSize?: number | null; /** When the exchange gave it (ISO): up to a minute before the answer it is served in (LIVE_KEPT_MS; kpm2). */ at?: string };

/**
 * The quotes for the bets on screen, asked of the exchanges now. The stored list decides what is shown and in
 * what order; this replaces the prices beside them with the exchange's own at this moment. A refusal returns
 * what was read and says so, and the stored prices stay.
 */
/** How long a live quote read for one visitor answers every other visitor on this server (no exchange request). */
export const LIVE_KEPT_MS = 60_000;
const liveKept = new Map<string, { at: number; quote: LiveQuote | null; why?: ShutWhy }>();
/** For tests: forget the kept live quotes. */
export const forgetLiveQuotes = () => liveKept.clear();

/** `scores` (algo29): takes what a market's own event says of a running NFL or NHL game, where the answer carries it. */
export async function liveQuotes(ids: { kalshi: string[]; polymarket: string[] }, deadline = Date.now() + 12000, scores?: Map<string, PolyRaw>): Promise<{ at: string; quotes: Record<string, LiveQuote>; refused: boolean; shut: string[]; /** Why each is not trading, in the exchange's terms (kpm2-b). */ why: Record<string, ShutWhy> }> {
  const quotes: Record<string, LiveQuote> = {};
  // betsnext2 (debug2 B3): the markets the exchange answered for and said are not trading (halted in play, closed),
  // as venue|id. They used to be thrown away, so a halted game could lead "Most traded" until the next list read.
  const shut = new Set<string>();
  const why: Record<string, ShutWhy> = {};
  const notTrading = (key: string, reason: ShutWhy) => {
    shut.add(key);
    why[key] = reason;
  };
  // A quote read in the last minute (for any visitor) is served as it is; only the rest are asked. A market the
  // exchange said is closed is kept as "no quote" for the same minute, so it is not asked again either.
  const started = Date.now();
  for (const [k, v] of liveKept) if (started - v.at >= LIVE_KEPT_MS) liveKept.delete(k);
  const fromKept = (venue: string, list: string[]) =>
    list.filter((id) => {
      const kept = liveKept.get(`${venue}|${id}`);
      if (!kept) return true;
      if (kept.quote) quotes[`${venue}|${id}`] = { ...kept.quote, at: new Date(kept.at).toISOString() };
      else notTrading(`${venue}|${id}`, kept.why ?? "not trading");
      return false;
    });
  // Each exchange on its own: Kalshi refusing must not leave the Polymarket prices unasked.
  const refused = { kalshi: false, polymarket: false };
  const unit = (x: unknown) => {
    const v = typeof x === "string" ? Number(x) : typeof x === "number" ? x : NaN;
    return Number.isFinite(v) && v >= 0 && v <= 1 ? v : null;
  };
  // A closed market keeps its stored quote; a bid above the ask is a book caught mid-change and is not a quote.
  const quote = (bidIn: number | null, askIn: number | null, last: number | null, sizes: { bid?: unknown; ask?: unknown } = {}): LiveQuote => {
    let bid = bidIn != null && bidIn > 0 ? bidIn : null;
    let ask = askIn != null && askIn < 1 ? askIn : null;
    if (bid != null && ask != null && bid > ask) bid = ask = null;
    const size = (x: unknown) => (x != null && Number(x) > 0 && Number.isFinite(Number(x)) ? Number(x) : null);
    return { price: quoteOf(bid, ask, last), bid, ask, bidSize: bid == null ? null : size(sizes.bid), askSize: ask == null ? null : size(sizes.ask) };
  };
  const clean = (list: string[]) => [...new Set(list.filter((id) => typeof id === "string" && /^[A-Za-z0-9._-]{1,80}$/.test(id)))].slice(0, 200);
  const kalshi = fromKept("kalshi", clean(ids.kalshi));
  for (let i = 0; i < kalshi.length && timeLeft(deadline) > 1500; i += 100) {
    const batch = kalshi.slice(i, i + 100);
    const { status, body } = await getJson(`${KALSHI}/markets?limit=100&tickers=${batch.map(encodeURIComponent).join(",")}`, timeLeft(deadline), "live");
    if (isRefusal(status)) {
      refused.kalshi = true;
      break;
    }
    if (status !== 200) continue;
    const now = Date.now();
    for (const m of (body as { markets?: Array<Record<string, unknown>> } | null)?.markets ?? []) {
      if (!m || typeof m.ticker !== "string") continue;
      const q = openOnExchange("kalshi", m) ? quote(unit(m.yes_bid_dollars), unit(m.yes_ask_dollars), unit(m.last_price_dollars), { bid: m.yes_bid_size_fp, ask: m.yes_ask_size_fp }) : null;
      liveKept.set(`kalshi|${m.ticker}`, { at: now, quote: q, ...(q ? {} : { why: whyShut("kalshi", m) }) });
      if (q) quotes[`kalshi|${m.ticker}`] = { ...q, at: new Date(now).toISOString() };
      else notTrading(`kalshi|${m.ticker}`, whyShut("kalshi", m));
    }
    if (i + 100 < kalshi.length) await sleep(300);
  }
  const poly = fromKept("polymarket", clean(ids.polymarket));
  for (let i = 0; i < poly.length && timeLeft(deadline) > 1500; i += 100) {
    const { status, body } = await getJson(`${POLYMARKET}/markets?limit=100&${poly.slice(i, i + 100).map((id) => `id=${encodeURIComponent(id)}`).join("&")}`, timeLeft(deadline), "live");
    if (isRefusal(status)) {
      refused.polymarket = true;
      break;
    }
    if (status !== 200) continue;
    const now = Date.now();
    for (const m of Array.isArray(body) ? (body as Array<Record<string, unknown>>) : []) {
      if (!m || m.id == null) continue;
      const score = scores && Array.isArray(m.events) ? polyRaw(m.events[0], new Date(now).toISOString()) : null;
      if (score) scores!.set(score.eventId, score);
      const q = openOnExchange("polymarket", m) ? quote(unit(m.bestBid), unit(m.bestAsk), unit(m.lastTradePrice)) : null;
      liveKept.set(`polymarket|${String(m.id)}`, { at: now, quote: q, ...(q ? {} : { why: whyShut("polymarket", m) }) });
      if (q) quotes[`polymarket|${String(m.id)}`] = { ...q, at: new Date(now).toISOString() };
      else notTrading(`polymarket|${String(m.id)}`, whyShut("polymarket", m));
    }
    if (i + 100 < poly.length) await sleep(250);
  }
  return { at: new Date().toISOString(), quotes, refused: refused.kalshi || refused.polymarket, shut: [...shut], why };
}

/**
 * Ladders that contradict themselves. On a ladder ("above 90", "above 100", …) the easier outcome happens whenever
 * the harder one does, so it can never be worth less. Where "yes" on the easier one can be bought for less than
 * "yes" on the harder one can be sold for, buying the first and betting against the second pays at least a dollar
 * for less than a dollar. Found in the stored list, then the listed ones are asked of the exchange again.
 */
async function ladderGaps(sql: Sql, deadline = Date.now() + 15000, coins: CoinPlaces | null = null): Promise<{ gaps: LadderGap[]; checked: number }> {
  const rows = await sql<{ venue: string; id: string; event_id: string; event: string; outcome: string; bid: number; ask: number; url: string; fee_rate: number | null }>`
    select venue, id, event_id, event, outcome, bid, ask, url, fee_rate from bets
    where not exclusive and bid is not null and ask is not null and ask >= bid
      and (closes_at is null or closes_at > now() + interval '2 hours') and seen_at > now() - interval '12 hours'
      and outcome ~* '^(above|over|at least|more than|greater than|below|under|less than|fewer than|by |before |[<>≥≤↑↓$0-9-])'`;
  const ladders = new Map<string, Array<Rung & { id: string; event: string; label: string; bid: number; ask: number; url: string; venue: string; rate: number | null }>>();
  for (const row of rows) {
    const rung = rungOf(row.outcome);
    if (!rung) continue;
    const key = `${row.venue}|${row.event_id}|${rung.kind}|${rung.shape}`;
    const list = ladders.get(key) ?? [];
    list.push({ ...rung, id: row.id, event: row.event, label: row.outcome, bid: Number(row.bid), ask: Number(row.ask), url: row.url ?? "", venue: row.venue, rate: row.fee_rate == null ? null : Number(row.fee_rate) });
    ladders.set(key, list);
  }
  const gaps: LadderGap[] = [];
  let checked = 0;
  for (const list of ladders.values()) {
    if (list.length < 2) continue;
    checked += 1;
    // The widest contradiction on each ladder; the others on it are the same mistake seen again.
    let worst: LadderGap | null = null;
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const pair = easierOf(list[i], list[j]);
        if (!pair) continue;
        const gap = pair.hard.bid - pair.easy.ask;
        if (!(gap > 0.004) || (worst && gap <= worst.gap)) continue;
        // Each leg is its own one-contract order at its own market's rate, rounded as its exchange rounds (dataaudit9
        // stage B, bets-strategy.ts legFee): Kalshi's series rate (0.035 on its index ladders), Polymarket's listed rate.
        // audit21 (owner yes 2026-12-24): the stored figure is costed at LIST_CONTRACTS a side, as the cross list's is; the
        // one-contract figure stays as net1, for the hover note.
        const fee = ladderFee(pair.easy.venue, pair.easy.ask, pair.easy.rate, pair.hard.bid, pair.hard.rate, LIST_CONTRACTS);
        const fee1 = ladderFee(pair.easy.venue, pair.easy.ask, pair.easy.rate, pair.hard.bid, pair.hard.rate);
        worst = { venue: pair.easy.venue, event: pair.easy.event, url: pair.easy.url, easy: { id: pair.easy.id, label: pair.easy.label, ask: pair.easy.ask }, hard: { id: pair.hard.id, label: pair.hard.label, bid: pair.hard.bid }, gap, net: gap - fee, net1: gap - fee1, live: null };
      }
    }
    if (worst) gaps.push(worst);
  }
  gaps.sort((a, b) => b.gap - a.gap);
  const listed = gaps.slice(0, 30);
  // Asked again now. Kalshi gives the size at each best price in the same answer; Polymarket's listing does not.
  const unit = (x: unknown) => {
    const v = typeof x === "string" ? Number(x) : typeof x === "number" ? x : NaN;
    return Number.isFinite(v) && v > 0 && v < 1 ? v : null;
  };
  const size = (x: unknown) => {
    const v = typeof x === "string" ? Number(x) : typeof x === "number" ? x : NaN;
    return Number.isFinite(v) && v > 0 ? v : null;
  };
  const now = new Map<string, { bid: number | null; ask: number | null; bidSize: number | null; askSize: number | null; rate: number | null }>();
  // The live re-check charges each Kalshi rung its stored series rate, as the stored figure does (dataaudit9 stage B).
  const storedRate = new Map<string, number | null>();
  for (const list of ladders.values()) for (const r of list) storedRate.set(`${r.venue}|${r.id}`, r.rate);
  const ids = (venue: string) => [...new Set(listed.filter((gap) => gap.venue === venue).flatMap((gap) => [gap.easy.id, gap.hard.id]))].slice(0, 100);
  const k = ids("kalshi");
  if (k.length && timeLeft(deadline) > 2000) {
    const { status, body } = await getJson(`${KALSHI}/markets?limit=100&tickers=${[...k, ...(coins?.fill("kalshi", k) ?? [])].map(encodeURIComponent).join(",")}`, Math.min(10000, timeLeft(deadline)));
    if (status === 200) for (const m of (body as { markets?: Array<Record<string, unknown>> } | null)?.markets ?? []) if (m && openOnExchange("kalshi", m)) coins?.hear("kalshi", String(m.ticker), { bid: unit(m.yes_bid_dollars), ask: unit(m.yes_ask_dollars), bidSize: size(m.yes_bid_size_fp), askSize: size(m.yes_ask_size_fp) });
    if (status === 200) for (const m of (body as { markets?: Array<Record<string, unknown>> } | null)?.markets ?? []) if (m && openOnExchange("kalshi", m) && k.includes(String(m.ticker))) now.set(`kalshi|${String(m.ticker)}`, { bid: unit(m.yes_bid_dollars), ask: unit(m.yes_ask_dollars), bidSize: size(m.yes_bid_size_fp), askSize: size(m.yes_ask_size_fp), rate: storedRate.get(`kalshi|${String(m.ticker)}`) ?? null });
  }
  const p = ids("polymarket");
  if (p.length && timeLeft(deadline) > 2000) {
    const { status, body } = await getJson(`${POLYMARKET}/markets?limit=100&${p.map((id) => `id=${encodeURIComponent(id)}`).join("&")}`, Math.min(10000, timeLeft(deadline)));
    if (status === 200) for (const m of Array.isArray(body) ? (body as Array<Record<string, unknown>>) : []) if (m && openOnExchange("polymarket", m) && polymarketRate(m) != null) now.set(`polymarket|${String(m.id)}`, { bid: unit(m.bestBid), ask: unit(m.bestAsk), bidSize: null, askSize: null, rate: polymarketRate(m) as number });
  }
  for (const gap of listed) {
    const easy = now.get(`${gap.venue}|${gap.easy.id}`);
    const hard = now.get(`${gap.venue}|${gap.hard.id}`);
    if (!easy || !hard) continue;
    const live = easy.ask != null && hard.bid != null ? hard.bid - easy.ask : null;
    // The same function as the stored figure: each leg its own order at its own rate, rounded as its exchange rounds.
    const shares = easy.askSize != null && hard.bidSize != null ? Math.floor(Math.min(easy.askSize, hard.bidSize)) : null;
    // audit21 (owner yes 2026-12-24): one figure, as the cross list's: one order a side of the size on offer, at most
    // LIST_CONTRACTS (sideContracts); the one-contract figure stays as net1 for the hover note.
    const contracts = sideContracts(shares);
    const fee = live != null ? ladderFee(gap.venue, easy.ask as number, easy.rate, hard.bid as number, hard.rate, contracts) : 0;
    const fee1 = live != null ? ladderFee(gap.venue, easy.ask as number, easy.rate, hard.bid as number, hard.rate) : 0;
    // audit19: what the pairs lock in as one order a leg (audit19/ladder-lock.ts); audit21: on at most LIST_CONTRACTS of
    // them. The gap record keeps logging the whole size on offer (lockedAll), as it logs a cross pair's whole walk.
    const locked = live != null && shares != null ? ladderLocked(gap.venue, easy.ask as number, easy.rate, hard.bid as number, hard.rate, Math.min(shares, contracts)) : null;
    const lockedAll = live != null ? ladderLocked(gap.venue, easy.ask as number, easy.rate, hard.bid as number, hard.rate, shares) : null;
    gap.live = { easyAsk: easy.ask, hardBid: hard.bid, gap: live, net: live != null ? live - fee : null, net1: live != null ? live - fee1 : null, contracts, shares, locked, lockedAll };
  }
  return { gaps: listed, checked };
}

export type BetAuditRow = { venue: string; id: string; event: string; outcome: string; ageMinutes: number; stored: { bid: number | null; ask: number | null }; live: { bid: number | null; ask: number | null } | null; moved: number | null; note: string };
export type BetAudit = { at: string; venues: Array<{ venue: string; checked: number; same: number; within2: number; moved: number; gone: number; labelWrong: number; linkWrong: number; refused: boolean }>; worst: BetAuditRow[] };

/**
 * Checks the stored list against the exchanges themselves. The rows read most recently are asked for again,
 * one by one, and the stored bid and ask are set beside the live ones. A stored quote is minutes old, so a
 * small move is the market and not a fault; what this is looking for is a stored figure that was never the
 * exchange's figure: the wrong field, the wrong outcome's label, a link to another event, a bet shown that has closed.
 */
export async function auditBets(sql: Sql, perVenue = 80): Promise<BetAudit> {
  const n = Math.min(100, Math.max(5, Math.floor(perVenue)));
  const out: BetAudit = { at: new Date().toISOString(), venues: [], worst: [] };
  const rows: BetAuditRow[] = [];
  for (const venue of ["kalshi", "polymarket"] as const) {
    const stored = await sql<{ id: string; event_id: string; event: string; outcome: string; bid: number | null; ask: number | null; url: string; age: number }>`
      select id, event_id, event, outcome, bid, ask, url, extract(epoch from (now() - seen_at)) / 60 as age
      from bets where venue = ${venue} and seen_at > now() - interval '30 minutes' and volume_day > 0 and bid is not null and ask is not null
      order by md5(id) limit ${n}`;
    const tally = { venue, checked: 0, same: 0, within2: 0, moved: 0, gone: 0, labelWrong: 0, linkWrong: 0, refused: false };
    const live = new Map<string, { bid: number | null; ask: number | null; open: boolean; label: string; event: string }>();
    const unit = (x: unknown) => {
      const v = typeof x === "string" ? Number(x) : typeof x === "number" ? x : NaN;
      return Number.isFinite(v) && v >= 0 && v <= 1 ? v : null;
    };
    for (let i = 0; i < stored.length && !tally.refused; i += 40) {
      const ids = stored.slice(i, i + 40).map((row) => row.id);
      const url = venue === "kalshi" ? `${KALSHI}/markets?limit=100&tickers=${ids.map(encodeURIComponent).join(",")}` : `${POLYMARKET}/markets?limit=100&${ids.map((id) => `id=${encodeURIComponent(id)}`).join("&")}`;
      const { status, body } = await getJson(url);
      if (status === 429 || status === 403) {
        tally.refused = true;
        break;
      }
      const list = venue === "kalshi" ? ((body as { markets?: Array<Record<string, unknown>> } | null)?.markets ?? []) : Array.isArray(body) ? (body as Array<Record<string, unknown>>) : [];
      for (const m of list) {
        if (venue === "kalshi") live.set(String(m.ticker), { bid: unit(m.yes_bid_dollars), ask: unit(m.yes_ask_dollars), open: m.status === "active" || m.status === "open", label: String(m.yes_sub_title ?? ""), event: String(m.event_ticker ?? "") });
        else live.set(String(m.id), { bid: unit(m.bestBid), ask: unit(m.bestAsk), open: m.closed !== true && m.active !== false, label: String(m.groupItemTitle ?? ""), event: "" });
      }
      await sleep(400);
    }
    if (tally.refused) {
      out.venues.push(tally);
      continue;
    }
    for (const row of stored) {
      tally.checked += 1;
      const now = live.get(row.id);
      const base = { venue, id: row.id, event: row.event, outcome: row.outcome, ageMinutes: Math.round(Number(row.age)), stored: { bid: row.bid, ask: row.ask } };
      if (!now || !now.open) {
        tally.gone += 1;
        rows.push({ ...base, live: null, moved: null, note: now ? "closed on the exchange since it was read" : "the exchange did not return it" });
        continue;
      }
      // The stored list keeps a bid of nothing and an ask of a dollar as "no quote", so the live ones are read the same way.
      const liveBid = now.bid != null && now.bid > 0 ? now.bid : null;
      const liveAsk = now.ask != null && now.ask < 1 ? now.ask : null;
      const moved = Math.max(Math.abs((liveBid ?? 0) - (row.bid ?? 0)), Math.abs((liveAsk ?? 1) - (row.ask ?? 1)));
      const notes: string[] = [];
      if (venue === "kalshi" && now.label && now.label.replace(/\s+/g, " ").trim().slice(0, 200) !== row.outcome) {
        tally.labelWrong += 1;
        notes.push(`outcome stored as "${row.outcome}", the exchange says "${now.label}"`);
      }
      if (venue === "kalshi" && now.event && !row.url.endsWith(`/${now.event.toLowerCase()}`)) {
        tally.linkWrong += 1;
        notes.push(`link does not end in the event ${now.event}`);
      }
      if (moved < 0.0005) tally.same += 1;
      else if (moved <= 0.02) tally.within2 += 1;
      else tally.moved += 1;
      if (moved > 0.02 || notes.length) rows.push({ ...base, live: { bid: liveBid, ask: liveAsk }, moved, note: notes.join("; ") || "quote moved since it was read" });
    }
    out.venues.push(tally);
  }
  out.worst = rows.sort((a, b) => (b.moved ?? 9) - (a.moved ?? 9)).slice(0, 40);
  return out;
}

export type CrossGap = {
  question: string;
  outcome: string;
  kalshi: { bid: number; ask: number; volumeDay: number; url: string; closesAt: string | null; event: string };
  polymarket: { bid: number; ask: number; volumeDay: number; url: string; closesAt: string | null; event: string };
  /** Where "yes" is the cheaper buy. "No" is then bought on the other. */
  cheap: "kalshi" | "polymarket";
  /** What buying both sides costs, per pair of shares that pays one dollar whatever happens. */
  cost: number;
  /** One dollar less that cost, and the same again less Kalshi's standard fee on its side. */
  gap: number;
  net: number;
  /** audit20: the same pair on a one-contract order a leg; shown only as a hover note when it is eaten and the list's figure pays. */
  net1?: number;
  /** Years until the later of the two closing dates, and the net gap as a yearly return on the money tied up. */
  years: number | null;
  yearly: number | null;
  ids: { kalshi: string; polymarket: string };
  /** The same pair asked of both exchanges at the moment the list was opened. null when it could not be checked. */
  live: LiveGap | null;
  /** Differences between the two listings a machine can see: closing dates, dates named in the rules, early closing. */
  flags: string[];
  /** Why this is not one bet after all, when the two sets of rules name different last dates. Such a pair is listed but never counted. */
  differs: string | null;
  /** kpm5: set when shown (pair-check.server.ts withPairChecks): why the pair is not called a lock-in; null when the rule check accepts it. Never stored. */
  unsure?: string | null;
  /** Both exchanges' own settlement rules, for the pairs with a gap, so they can be read side by side. */
  rules: { kalshi: string; polymarket: string } | null;
  /** When this gap was first seen open by the regular check, and in how many checks since. null when it is new this minute. */
  seen: { first: string; checks: number } | null;
};
export type LiveGap = {
  cheap: "kalshi" | "polymarket";
  /** What "yes" costs on the cheaper exchange and "no" on the other, now. */
  yesAsk: number;
  noCost: number;
  gap: number;
  /** Both exchanges' fees a pair at those prices, on one order a leg of `contracts` (audit20), and the gap less them. */
  fees: number;
  net: number;
  /** audit20: the order size a leg the figure is costed at (up to 100, limited by the depth the walk finds). */
  contracts?: number;
  /** audit20: the same on a one-contract order a leg; for the hover note only. */
  fees1?: number;
  net1?: number;
  /** How many pairs can be bought at exactly those two prices: the smaller of the two sizes on offer. null when a size was not published. */
  shares: number | null;
  /** Each exchange's fee rate as it publishes it. */
  rates: { kalshi: number; polymarket: number };
  /** Buying down both books for as long as a pair still pays: pairs, dollars in (fees included), dollars locked in, and the running totals. `deep` says Kalshi's whole book was read and not only its best price. */
  walk: { pairs: number; outlay: number; fees: number; profit: number; steps: Step[]; deep: boolean } | null;
  /** What that outlay would earn in Treasury bills until the later closing date. null when the rate or the date is not known. */
  cash: number | null;
  /**
   * audit22 (owner yes 2026-12-25, item C; register 2026-12-25-audit22-gap-record-at-100): what the gap record logs, the
   * same walk stopped at LIST_CONTRACTS pairs (recordWalk), and cash on its outlay. null without a walk. A check kept
   * before audit22 carries none, and the record falls back to the whole walk.
   */
  record?: { pairs: number; outlay: number; profit: number; cash: number | null } | null;
};
export type FieldGap = {
  venue: string; event: string; url: string; outcomes: number; bids: number; gap: number; /** audit21: after the fees on 100 sets a leg; net1 on one set. */ net: number; net1?: number; volumeDay: number; closesAt: string | null;
  ids: string[];
  /** Asked again now: outcomes with a bid, what the bids add to, the fees on betting against each, what is left, what one set costs, and how many sets stand at those bids (Kalshi only). */
  live: { legs: number; bids: number; fees: number; net: number; outlay: number; /** audit21: the sets a leg the figure is costed at (the sets on offer, at most 100); net1 and outlay1 the same on one set. */ contracts?: number; net1?: number; outlay1?: number; sets: number | null; /** audit17: the same field costed at the sets on offer (each leg one order of that many), and what all of them leave. */ atSets?: { sets: number; fees: number; net: number; total: number } | null } | null;
};
export type LadderGap = {
  venue: string;
  event: string;
  url: string;
  /** The easier outcome, which must be worth at least the harder one, and what "yes" on it costs. */
  easy: { id: string; label: string; ask: number };
  /** The harder outcome and what "yes" on it can be sold for. Buying "no" on it costs one dollar less this. */
  hard: { id: string; label: string; bid: number };
  /** The harder outcome's bid less the easier one's ask: what buying "yes" on the easier and "no" on the harder locks in, before and after the fee. */
  gap: number;
  /** audit21: after both fees on one order of 100 a side (the list's size); net1 the same on one contract a side. */
  net: number;
  net1?: number;
  /** The same two quotes asked of the exchange now. null when it could not be checked. */
  live: { easyAsk: number | null; hardBid: number | null; gap: number | null; /** audit21: per pair after both fees on one order a side of `contracts` (the size on offer, at most 100). */ net: number | null; /** audit21: the same on one contract a side; for the hover note only. */ net1?: number | null; contracts?: number; shares: number | null; /** audit19: dollars the pairs lock in, one order a leg (audit21: on at most 100 of them); null without a size. */ locked?: number | null; /** audit21: the same on the whole size on offer, for the gap record. */ lockedAll?: number | null } | null;
};
export type BetGaps = { ladders: LadderGap[]; laddersChecked: number; cross: CrossGap[]; paired: number; /** How many pairs show any gap, how many still do after both exchanges' fees (crossLegs, since audit16), and how many were set aside as too far apart to be the same bet. */ gapped: number; netted: number; tooWide: number; fields: FieldGap[]; fieldsChecked: number; asOf: string | null; /** When the pairs were re-checked live, how many were, and why not if they were not. */ liveAt: string | null; liveChecked: number; liveNote: string; /** audit21: Kalshi books the live check read of the listed pairs with a gap, and why it stopped short (audit21/gap-books.ts). */ books?: BookReads | null; /** What cash earns, for comparison. */ cash: CashRate | null; /** What the regular check has seen over the last week. */ log: GapLog | null };
/** Two prices for one bet do not sit this far apart on live books. A pair that does is almost always two different bets that share their words. */
const SAME_BET_LIMIT = 0.1;

/**
 * Prices that disagree with each other, found by arithmetic and not by opinion.
 *
 * Cross: the same bet listed on both exchanges, where "yes" can be bought on one and "no" on the other
 * for less than the dollar the pair must pay. Fields: one-winner questions where the bids for every
 * outcome add to more than a dollar, so betting against all of them collects more than can be lost.
 * Both are read from stored quotes, which are hours old, with no knowledge of how many shares stand
 * at those prices. Only rows read within two hours of each other are compared.
 */
export async function betGaps(sql: Sql, deadline = Date.now() + 40000, coins: CoinPlaces | null = null, best: BestPlaces | null = null): Promise<BetGaps> {
  await loadRefusals(sql);
  const rows = (await sql.query(GAP_PAIRS_SQL)) as Array<Record<string, unknown>>;
  const cross: CrossGap[] = [];
  let tooWide = 0;
  for (const row of rows) {
    const kBid = Number(row.k_bid);
    const kAsk = Number(row.k_ask);
    const pBid = Number(row.p_bid);
    const pAsk = Number(row.p_ask);
    // "Yes" where it is cheaper to buy, "no" on the other at one dollar less its bid (bets-strategy.ts crossLegs, audit16).
    const kRate = row.k_rate == null ? null : Number(row.k_rate);
    const pRate = row.p_rate == null ? null : Number(row.p_rate);
    const { cheap, gap, net: net1 } = crossLegs(kBid, kAsk, kRate, pBid, pAsk, pRate);
    if (!(gap > 0)) continue;
    // audit20: the list's one figure is the board's, one order a leg of 100 contracts (bets-strategy.ts crossAtSize);
    // the one-contract figure stays as net1, for the hover note only.
    const net = crossAtSize(kBid, kAsk, kRate, pBid, pAsk, pRate)?.net ?? net1;
    if (gap > SAME_BET_LIMIT) {
      tooWide += 1;
      continue;
    }
    // Both legs' fees, each one-contract order at its own market's rate (dataaudit9 stage B): Kalshi's series rate on its
    // side, Polymarket's listed rate on the other (before, Polymarket's leg was free and Kalshi's always 0.07).
    const years = Number.isFinite(Number(row.years)) ? Math.max(1 / 365, Number(row.years)) : null;
    cross.push({
      question: String(row.k_event ?? ""),
      outcome: String(row.outcome ?? ""),
      kalshi: { bid: kBid, ask: kAsk, volumeDay: Number(row.k_vol) || 0, url: String(row.k_url ?? ""), closesAt: (row.k_closes as string) ?? null, event: String(row.k_event ?? "") },
      polymarket: { bid: pBid, ask: pAsk, volumeDay: Number(row.p_vol) || 0, url: String(row.p_url ?? ""), closesAt: (row.p_closes as string) ?? null, event: String(row.p_event ?? "") },
      cheap,
      cost: 1 - gap,
      gap,
      net,
      net1,
      years,
      // audit19: on the money really tied up, the pair's price AND both fees (1 - net), not the price alone (1 - gap).
      yearly: years != null && net > 0 ? net / (1 - net) / years : null,
      ids: { kalshi: String(row.k_id), polymarket: String(row.p_id) },
      live: null,
      flags: [],
      differs: null,
      rules: null,
      seen: null,
    });
  }
  cross.sort((a, b) => b.net - a.net);
  const fieldRows = await sql<Record<string, unknown>>`
    select venue, max(event) as event, max(url) as url, count(*)::int as outcomes, sum(coalesce(bid, 0)) as bids, array_agg(id) as ids,
      array_agg(bid order by id) filter (where bid is not null) as leg_bids, array_agg(fee_rate order by id) filter (where bid is not null) as leg_rates,
      sum(coalesce(volume_day, 0)) as vol, to_char(min(closes_at) at time zone 'UTC', 'YYYY-MM-DD') as closes
    from bets
    where exclusive and seen_at > now() - interval '12 hours' and closes_at > now() + interval '1 day' and event !~* '\\mvs\\.?\\M'
    group by venue, event_id
    having count(*) >= 2 and max(seen_at) - min(seen_at) < interval '10 minutes'`;
  const fields: FieldGap[] = fieldRows
    .map((row) => {
      const bids = Number(row.bids) || 0;
      // audit16: each venue's published fee on a No at one less each bid (bets-strategy.ts fieldFee), not Kalshi's rate unrounded and Polymarket free.
      const legBids = Array.isArray(row.leg_bids) ? (row.leg_bids as unknown[]).map(Number) : [];
      const legRates = Array.isArray(row.leg_rates) ? (row.leg_rates as unknown[]).map((r) => (r == null ? null : Number(r))) : [];
      // audit21 (owner yes 2026-12-24): costed at LIST_CONTRACTS sets, as the cross list is; the one-set figure is net1.
      const legs = legBids.map((bid, i) => ({ bid, rate: legRates[i] ?? null }));
      const fee = fieldFee(String(row.venue), legs, LIST_CONTRACTS);
      const fee1 = fieldFee(String(row.venue), legs);
      return { venue: String(row.venue), event: String(row.event ?? ""), url: String(row.url ?? ""), outcomes: Number(row.outcomes) || 0, bids, gap: bids - 1, net: bids - 1 - fee, net1: bids - 1 - fee1, volumeDay: Number(row.vol) || 0, closesAt: (row.closes as string) ?? null, ids: Array.isArray(row.ids) ? (row.ids as unknown[]).map(String) : [], live: null };
    })
    .filter((field) => field.gap > 0.005)
    .sort((a, b) => b.net - a.net)
    .slice(0, 40);
  const [meta] = await sql<{ at: string | null }>`select to_char(max(seen_at) at time zone 'UTC', 'YYYY-MM-DD HH24:MI') as at from bets`;
  const ladder = await ladderGaps(sql, Math.min(deadline, Date.now() + 12000), coins).catch(() => ({ gaps: [] as LadderGap[], checked: 0 }));
  const listed = cross.slice(0, 60);
  const cash = await cashRate(sql).catch(() => null);
  await seedSeriesRates(sql).catch(() => 0);
  const live = await checkLive(listed, cash, deadline - 6000, coins).catch((error: unknown) => ({ at: null, checked: 0, note: error instanceof Error ? error.message : "The live check failed." }));
  await checkFields(fields.filter((field) => field.ids.length <= 60).slice(0, 12), deadline, best).catch(() => undefined);
  await saveRefusals(sql);
  // Once checked, what can really be locked in decides the order: dollars after both fees, buying down both books,
  // less what the same money would earn in cash. A wide gap with one share behind it is worth a cent. Gaps that have closed go last.
  const worth = (gap: CrossGap) => (!gap.live ? -9e9 : gap.differs ? -8e9 : gap.live.walk && gap.live.walk.pairs > 0 ? gap.live.walk.profit - (gap.live.cash ?? 0) : gap.live.net - 1e9);
  if (live.checked) listed.sort((a, b) => worth(b) - worth(a));
  const out: BetGaps = { ladders: ladder.gaps, laddersChecked: ladder.checked, liveAt: live.at, liveChecked: live.checked, liveNote: live.note, books: (live as { books?: BookReads }).books ?? null, cross: listed, paired: rows.length, gapped: cross.length, netted: cross.filter((gap) => gap.net > 0).length, tooWide, fields, fieldsChecked: fieldRows.length, asOf: meta?.at ?? null, cash, log: null };
  if (live.checked) await recordGaps(sql, out).catch(() => undefined);
  out.log = await gapLog(sql).catch(() => null);
  if (out.log) for (const gap of out.cross) gap.seen = out.log.open[`cross|${gap.ids.kalshi}|${gap.ids.polymarket}`] ?? null;
  return out;
}

// e2e8 (register 2026-12-25-e2e8-gap-spell-two-missed; owner yes 2026-12-25 20:47Z): a gap's spell ends only after two
// checks in a row were written without it (e2e8/spell-rule.ts), not after 50 minutes unseen: the check runs about every
// 30 minutes, so one missed check used to end every open spell. A check that wrote no row is not counted as a miss.

/**
 * Writes down which gaps are open at this check. One row per gap: when its present spell was first seen, when last,
 * in how many checks, and what it was worth. That is what says how long gaps last, and what an alert is made from.
 * At most one check is written every five minutes, however often the list is opened.
 */
export async function recordGaps(sql: Sql, gaps: BetGaps): Promise<void> {
  const [last] = await sql<{ age: number | null }>`select extract(epoch from (now() - max(at))) / 60 as age from gap_checks`;
  if (last?.age != null && Number(last.age) < 5) return;
  // Two lists opened at once must not both write a check: that would count every open gap twice.
  if (!(await claim(sql, "gaps-recorded", 4.5))) return;
  const rows: Array<{ key: string; kind: string; label: string; url: string; profit: number; outlay: number; beats: boolean }> = [];
  for (const gap of gaps.cross) {
    // A pair set aside as not one bet (its rules name different last dates) is neither logged nor alerted on.
    // audit22 (register 2026-12-25-audit22-gap-record-at-100): logged by the walk stopped at 100 pairs (crossLogRow).
    const row = gap.differs ? null : crossLogRow(gap.live);
    if (!row) continue;
    rows.push({ key: `cross|${gap.ids.kalshi}|${gap.ids.polymarket}`, kind: "cross", label: `${gap.outcome} · ${gap.question}`.slice(0, 200), url: gap.kalshi.url, profit: row.profit, outlay: row.outlay, beats: row.beats });
  }
  for (const gap of gaps.ladders) {
    // audit20 (register 2026-12-24-audit20-gap-sightings-at-size): a ladder with a size on offer is logged by what its
    // pairs lock in as one order a leg, price and both fees in the outlay (audit20/gap-rows.ts ladderLogRow); audit22
    // (register 2026-12-25-audit22-gap-record-at-100): at most 100 of them (recordLadder).
    const row = ladderLogRow(recordLadder(gap.live));
    if (!row) continue;
    rows.push({ key: `ladder|${gap.venue}|${gap.easy.id}|${gap.hard.id}`, kind: "ladder", label: `${gap.event}: ${gap.easy.label} against ${gap.hard.label}`.slice(0, 200), url: gap.url, profit: row.profit, outlay: row.outlay, beats: false });
  }
  for (const field of gaps.fields) {
    // audit22 (register 2026-12-25-audit22-gap-fields-at-sets): a field whose sets are known is logged at its sets, at
    // most 100, each leg one order (fieldLogRow); one set or no known size logs the one-set figure as before.
    const row = fieldLogRow(field.live);
    if (!row) continue;
    rows.push({ key: `field|${field.venue}|${field.ids.slice().sort()[0]}`, kind: "field", label: field.event.slice(0, 200), url: field.url, profit: row.profit, outlay: row.outlay, beats: false });
  }
  // The gaps first and the check after: a run cut off between the two leaves no check that claims to have seen nothing.
  // e2e8: the second-newest check written before this one; a gap last seen before it has missed two checks in a row.
  const cut = rows.length ? await closeCutOf(sql, "gaps") : null;
  // e2e8: the rule's start, once, at its first check and before that check's sightings (the per-rule reading's new label starts here).
  await markRuleStart(sql, "gaps").catch(() => undefined);
  const ended = closedSql("gap_log", "$2");
  if (rows.length) await sql.query(
    `insert into gap_log (key, kind, label, url, profit, outlay, best_profit, beats_cash)
     select key, kind, label, url, profit, outlay, profit, beats from jsonb_to_recordset($1::jsonb) as x(key text, kind text, label text, url text, profit double precision, outlay double precision, beats boolean)
     on conflict (key) do update set
       first_seen = case when ${ended} then now() else gap_log.first_seen end,
       checks = case when ${ended} then 1 else gap_log.checks + 1 end,
       spells = gap_log.spells + case when ${ended} then 1 else 0 end,
       best_profit = case when ${ended} then excluded.profit else greatest(gap_log.best_profit, excluded.profit) end,
       last_seen = now(), label = excluded.label, url = excluded.url, profit = excluded.profit, outlay = excluded.outlay, beats_cash = excluded.beats_cash`,
    [JSON.stringify(rows), cut],
  );
  await sql`insert into gap_checks (at, found, beat_cash) values (now(), ${rows.length}, ${rows.filter((row) => row.beats).length})`;
  // 2026-12-06-h10-gap-sightings: every spell kept, not only each gap's latest (bets-strategy.server.ts).
  await import("@/lib/bets-strategy.server").then((m) => m.keepGapSpells(sql)).catch(() => undefined);
}

export type GapLogRow = { key: string; kind: string; label: string; url: string; first: string; minutes: number; checks: number; profit: number; outlay: number; beats: boolean };
export type GapLog = {
  /** Checks written in the last seven days, and when the last one was. */
  checks: number;
  lastAt: string | null;
  /** Gaps open at the last check, newest first, and the same by key for the list. */
  rows: GapLogRow[];
  open: Record<string, { first: string; checks: number }>;
  /** Spells that have ended in the last seven days: how many, and how long the middle one stayed open, in minutes. */
  closed: number;
  closedMedianMinutes: number | null;
  /** e2e8: when the two-missed-checks rule's first check was written (null before it); spells that closed before it closed after one miss. */
  ruleSince?: string | null;
};

/** What the regular check has written down: which gaps are open, since when, and how long the ones that closed had lasted. Reads the database only. */
export async function gapLog(sql: Sql): Promise<GapLog> {
  const [meta] = await sql<{ n: number; at: string | null }>`select count(*)::int as n, to_char(max(at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as at from gap_checks where at > now() - interval '7 days'`;
  const open = await sql<Record<string, unknown>>`
    select key, kind, label, url, to_char(first_seen at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as first, extract(epoch from (now() - first_seen)) / 60 as minutes, checks, profit, outlay, beats_cash
    from gap_log where last_seen >= (select max(at) from gap_checks) - interval '1 minute' order by first_seen desc limit 200`;
  // e2e8: a spell has ended once two checks in a row were written without it (one missed check no longer ends it).
  const [closed] = await sql<{ n: number; median: number | null }>`
    select count(*)::int as n, percentile_cont(0.5) within group (order by extract(epoch from (last_seen - first_seen)) / 60) as median
    from gap_log where last_seen < (select at from gap_checks order by at desc offset 1 limit 1) - interval '1 minute' and last_seen > now() - interval '7 days'`;
  const ruleSince = (await ruleStarts(sql).catch(() => ({ gaps: null }))).gaps ?? null;
  const rows: GapLogRow[] = open.map((row) => ({ key: String(row.key), kind: String(row.kind), label: String(row.label), url: String(row.url ?? ""), first: String(row.first), minutes: Number(row.minutes) || 0, checks: Number(row.checks) || 1, profit: Number(row.profit) || 0, outlay: Number(row.outlay) || 0, beats: row.beats_cash === true }));
  return { checks: Number(meta?.n ?? 0), lastAt: meta?.at ?? null, rows, open: Object.fromEntries(rows.map((row) => [row.key, { first: row.first, checks: row.checks }])), closed: Number(closed?.n ?? 0), closedMedianMinutes: closed?.median != null ? Number(closed.median) : null, ruleSince };
}

/** The regular check, run by the collector: compares the exchanges and writes down what is open, unless a check was written in the last twelve minutes. */
export async function watchGaps(sql: Sql, deadline = Date.now() + 40000): Promise<string> {
  const [last] = await sql<{ age: number | null }>`select extract(epoch from (now() - max(at))) / 60 as age from gap_checks`;
  if (last?.age != null && Number(last.age) < 12) return "gaps checked recently";
  if (timeLeft(deadline) < 10000) return "gaps not checked: too little time left in this run";
  // Two nudges arriving together must not both ask the exchanges.
  if (!(await claim(sql, "gaps-watch", 10))) return "gaps check already running";
  // card3 (register 2026-12-31-card3-coin-bet-places): the empty places of this check's own requests; null while its switch is off.
  const coins = await openCoinPlaces(sql);
  // kpm173 (register 2026-12-31-kpm173-old-prices-and-unused-chances): what is still empty after them; null while its switch is off.
  const own = await import("@/lib/kpm173/places.server"), best = await own.openPlaces(sql);
  // kpm186 (register 2027-01-01-kpm186-game-bet-places): and behind both, bets on coming games; null while its switch is off.
  // kpm188: listens to the coin places' answers for bets nobody offers on both sides; null while its switch is off.
  const heard = await listenCoins(sql, coins), first = heard?.places ?? coins;
  const before = best ? behindCoins(first, best) : first, games = await openGamePlaces(sql);
  const gaps = await betGaps(sql, deadline, games ? behind(before, games) : before, best);
  await keepValue(sql, "bet-gaps-last", gaps);
  if (coins) await keepCoinQuotes(sql, coins);
  if (heard) await heard.keep();
  if (best) await own.keepPlaces(sql, best);
  if (games) await keepAnswers(sql, games);
  // audit21: the note says how many of Kalshi's books the check read, so a short read shows in the run's note (in words
  // noteState reads as neither a failure nor a pause: a short read is the check's own budget, not a fault).
  const books = gaps.books ? `, Kalshi books ${gaps.books.read} of ${gaps.books.wanted}${gaps.books.stopped ? ` (the rest on the best price: ${gaps.books.stopped === "refused" ? "after a refusal" : gaps.books.stopped === "pacer" ? "no pacer turn" : "the check's time"})` : ""}` : "";
  // e2e7: how many listed pairs the live check could read, of how many gapped in the store, so a thin check (15:09Z
  // 2026-12-25: 4 open where the checks either side had 33 and 29) says where its pairs went (e2e7/spells.ts).
  const pairs = `, ${gaps.liveChecked} of ${gaps.cross.length} listed pairs read live (${gaps.gapped} gapped in the store)`;
  return gaps.liveChecked ? `gaps: ${gaps.log?.rows.length ?? 0} open${books}${pairs}` : `gaps not checked: ${gaps.liveNote || "no pairs"}`;
}

/** How long the gaps the regular check worked out answer a visitor who opens the gaps fold. */
export const GAPS_KEPT_MS = 15 * 60_000;

/**
 * The gaps for the page: the regular check's own result (watchGaps, every twelve minutes or so) while it is under
 * fifteen minutes old; past that one visitor's request (claimed) works it out live and the others get the kept copy.
 * Opening the fold used to ask the exchanges up to about forty times for every visitor.
 */
export async function pageBetGaps(sql: Sql): Promise<BetGaps> {
  return keptOrRun(sql, "bet-gaps-last", GAPS_KEPT_MS, (x): x is BetGaps => x != null && typeof x === "object" && Array.isArray((x as BetGaps).cross), () => betGaps(sql));
}

async function keepValue(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [key, JSON.stringify(value)]).catch(() => undefined);
}

/**
 * A value kept in kv under `key` while it is younger than `maxAgeMs`; otherwise worked out by one caller (a claim on
 * `key:run`) and kept, while any other caller is given the older copy. Only with no copy at all does a second caller
 * work it out too. Never throws on the kv side.
 */
export async function keptOrRun<T>(sql: Sql, key: string, maxAgeMs: number, ok: (x: unknown) => x is T, run: () => Promise<T>): Promise<T> {
  const [row] = (await sql.query(`select value, extract(epoch from (now() - at)) * 1000 as age from kv where key = $1`, [key]).catch(() => [])) as Array<{ value: unknown; age: unknown }>;
  const kept = row ? parseKept(row.value, ok) : null;
  const age = Number(row?.age);
  if (kept && Number.isFinite(age) && age < maxAgeMs) return kept;
  const mine = await claim(sql, `${key}:run`, Math.max(1, maxAgeMs / 60_000 / 2)).catch(() => true);
  if (!mine && kept) return kept;
  const value = await run();
  await keepValue(sql, key, value);
  return value;
}

export type RelatedGaps = {
  /** Sets that lock in money at the live prices, after each exchange's fee, buying down the books where they were read. */
  rows: LockedRow[];
  /** What was looked at in the stored list: groups of bets differing only in a deadline, ladders the ladder check cannot read, one-winner fields. */
  looked: { deadlineGroups: number; thresholdGroups: number; fields: number };
  /** Contradictions in the stored list before the live re-check, and how many of those the exchanges were asked about. */
  stored: number;
  asked: number;
  /** Fields whose asks add to under a dollar but list no catch-all outcome, so nothing makes one of them win: counted, not shown. */
  setAside: number;
  /** Fields with a catch-all that were still not shown: an outcome missing from the stored list, or a question that can gain outcomes later, or one whose list could not be read. */
  incomplete: number;
  liveAt: string | null;
  note: string;
};

/** How many stored contradictions of each kind are asked of the exchanges again. Two or three requests per exchange in all. */
const RELATED_LIVE = 30;
const RELATED_FIELDS = 8;

/**
 * Contradictions between related questions on one exchange that the checks above do not look for: nested deadlines
 * ("X by March" against "X by June", the same words apart from the date), thresholds written with the direction after
 * the figure ("3% or below"), and one-winner fields whose "yes" asks add to under a dollar. Found in the stored list
 * (pure functions in mispriced.ts), then asked of the exchange again; only what still locks in money at the live
 * prices, after that exchange's own fee, is returned. Never throws: a refusal or a timeout returns the note.
 */
/**
 * Contradictions between related bets (see relatedGapsLive), served from the copy kept in kv for up to ten minutes so
 * every visitor to the Bets tabs does not ask the exchanges again; past that, one caller (claimed) works it out live
 * and the others are given the kept copy meanwhile.
 */
export async function relatedGaps(sql: Sql, venueIn?: string, deadline = Date.now() + 15000): Promise<RelatedGaps> {
  const venue = venueIn === "kalshi" || venueIn === "polymarket" ? venueIn : "all";
  return keptOrRun(sql, `related-gaps:${venue}`, RELATED_KEPT_MS, (x): x is RelatedGaps => x != null && typeof x === "object" && Array.isArray((x as RelatedGaps).rows), () => relatedGapsLive(sql, venueIn, deadline));
}
/** How long a worked-out set of related contradictions answers every visitor. */
export const RELATED_KEPT_MS = 10 * 60_000;

async function relatedGapsLive(sql: Sql, venueIn?: string, deadline = Date.now() + 15000): Promise<RelatedGaps> {
  const venue = venueIn === "kalshi" || venueIn === "polymarket" ? venueIn : null;
  const out: RelatedGaps = { rows: [], looked: { deadlineGroups: 0, thresholdGroups: 0, fields: 0 }, stored: 0, asked: 0, setAside: 0, incomplete: 0, liveAt: null, note: "" };
  try {
    await loadRefusals(sql);
    await seedSeriesRates(sql).catch(() => 0);
    const rows = await sql<Record<string, unknown>>`
      select venue, id, event_id, event, outcome, exclusive, bid, ask, url, to_char(closes_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as closes_at
      from bets
      where not exclusive and bid is not null and ask is not null and ask >= bid and seen_at > now() - interval '12 hours'
        and (closes_at is null or closes_at > now() + interval '2 hours')
        and (${venue}::text is null or venue = ${venue})
        and (event ~* '\\m(by|before)\\M' or outcome ~* '\\m(by|before)\\M' or outcome ~* '^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.? ' or outcome ~* ' or (below|less|fewer|lower|under|more|greater|above|higher|over)$')
      limit 30000`;
    const stored: StoredBet[] = rows.map((r) => ({ venue: String(r.venue), id: String(r.id), eventId: String(r.event_id), event: String(r.event ?? ""), outcome: String(r.outcome ?? ""), exclusive: r.exclusive === true, bid: r.bid == null ? null : Number(r.bid), ask: r.ask == null ? null : Number(r.ask), closesAt: (r.closes_at as string) ?? null, url: String(r.url ?? "") }));
    const deadlines = findDeadlinePairs(stored);
    const thresholds = findThresholdPairs(stored);
    const fieldRows = await sql<Record<string, unknown>>`
      select venue, event_id, max(event) as event, max(url) as url, to_char(max(closes_at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as closes_at,
        array_agg(id order by id) as ids, array_agg(outcome order by id) as labels, array_agg(ask order by id) as asks, array_agg(fee_rate order by id) as rates
      from bets
      where exclusive and seen_at > now() - interval '12 hours' and closes_at > now() + interval '1 day' and (${venue}::text is null or venue = ${venue})
      group by venue, event_id
      having count(*) between 2 and 60 and max(seen_at) - min(seen_at) < interval '10 minutes' and bool_and(ask is not null) and sum(ask) < 1`;
    const fields = findFieldYes(
      fieldRows.map((r) => {
        const ids = Array.isArray(r.ids) ? (r.ids as unknown[]).map(String) : [];
        const labels = Array.isArray(r.labels) ? (r.labels as unknown[]).map(String) : [];
        const asks = Array.isArray(r.asks) ? (r.asks as unknown[]).map((x) => (x == null ? null : Number(x))) : [];
        const rates = Array.isArray(r.rates) ? (r.rates as unknown[]).map((x) => (x == null ? null : Number(x))) : [];
        return { venue: String(r.venue), eventId: String(r.event_id), event: String(r.event ?? ""), url: String(r.url ?? ""), closesAt: (r.closes_at as string) ?? null, outcomes: ids.map((id, i) => ({ id, label: labels[i] ?? "", ask: asks[i] ?? null, feeRate: rates[i] ?? null })) };
      }),
    );
    out.looked = { deadlineGroups: deadlines.groups, thresholdGroups: thresholds.groups, fields: fields.looked };
    out.setAside = fields.setAside;
    const pairs = [...deadlines.pairs, ...thresholds.pairs].sort((a, b) => b.gap - a.gap).slice(0, RELATED_LIVE);
    const sets = fields.found.slice(0, RELATED_FIELDS);
    out.stored = deadlines.pairs.length + thresholds.pairs.length + fields.found.length;
    out.asked = pairs.length + sets.length;
    if (!out.asked) return out;
    if (timeLeft(deadline) < 3000) {
      out.note = "There was no time left to ask the exchanges again, so nothing is shown from this check.";
      return out;
    }
    // Asked again now: each bet's best prices, the shares standing there and the market's fee rate. Polymarket's books give every level.
    const unit = (x: unknown) => {
      const v = typeof x === "string" ? Number(x) : typeof x === "number" ? x : NaN;
      return Number.isFinite(v) && v > 0 && v < 1 ? v : null;
    };
    const size = (x: unknown) => {
      const v = typeof x === "string" ? Number(x) : typeof x === "number" ? x : NaN;
      return Number.isFinite(v) && v > 0 ? v : null;
    };
    type Book = { buyYes: Level[]; buyNo: Level[]; rate: number };
    const books = new Map<string, Book>();
    const ids = (v: string) => [...new Set([...pairs.filter((p) => p.venue === v).flatMap((p) => [p.yes.id, p.no.id]), ...sets.filter((f) => f.venue === v).flatMap((f) => f.outcomes.map((o) => o.id))])].slice(0, 100);
    const notes: string[] = [];
    const k = ids("kalshi");
    if (k.length && timeLeft(deadline) > 2000) {
      const { status, body } = await getJson(`${KALSHI}/markets?limit=100&tickers=${k.map(encodeURIComponent).join(",")}`, Math.min(8000, timeLeft(deadline)));
      if (isRefusal(status)) notes.push("Kalshi refused the live check");
      else if (status !== 200) notes.push("Kalshi did not answer the live check");
      else {
        const rates = await kalshiRates(k, Math.min(deadline, Date.now() + 4000));
        for (const m of (body as { markets?: Array<Record<string, unknown>> } | null)?.markets ?? []) {
          if (!m || !openOnExchange("kalshi", m)) continue;
          const ask = unit(m.yes_ask_dollars);
          const bid = unit(m.yes_bid_dollars);
          const askSize = size(m.yes_ask_size_fp);
          const bidSize = size(m.yes_bid_size_fp);
          // Only the best price is read on Kalshi (one request for all); the shares standing there are what can be done.
          books.set(`kalshi|${String(m.ticker)}`, { buyYes: ask != null && askSize != null ? [{ price: ask, size: askSize }] : [], buyNo: bid != null && bidSize != null ? [{ price: 1 - bid, size: bidSize }] : [], rate: rates.get(String(m.ticker)) ?? 0.07 });
        }
      }
    }
    const p = ids("polymarket");
    if (p.length && timeLeft(deadline) > 2000) {
      const g = await getJson(`${POLYMARKET}/markets?limit=100&${p.map((id) => `id=${encodeURIComponent(id)}`).join("&")}`, Math.min(8000, timeLeft(deadline)));
      if (isRefusal(g.status)) notes.push("Polymarket refused the live check");
      else if (g.status !== 200 || !Array.isArray(g.body)) notes.push("Polymarket did not answer the live check");
      else {
        const token = new Map<string, string>();
        const rates = new Map<string, number>();
        for (const m of g.body as Array<Record<string, unknown>>) {
          if (!m || !openOnExchange("polymarket", m)) continue;
          const rate = polymarketRate(m);
          // A fee schedule the site cannot cost (exponent other than 1): its book is not read, so no lock is worked from it.
          if (rate == null) continue;
          let tokens: unknown = m.clobTokenIds;
          try {
            if (typeof tokens === "string") tokens = JSON.parse(tokens);
          } catch {
            tokens = null;
          }
          if (Array.isArray(tokens) && tokens[0]) token.set(String(tokens[0]), String(m.id));
          rates.set(String(m.id), rate);
        }
        if (token.size && timeLeft(deadline) > 2000) {
          const res = await fetchJson("https://clob.polymarket.com/books", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify([...token.keys()].map((id) => ({ token_id: id }))), timeoutMs: Math.min(8000, timeLeft(deadline)) });
          if (isRefusal(res.status)) notes.push("Polymarket's order books refused the live check");
          for (const book of res.status === 200 && Array.isArray(res.body) ? (res.body as Array<{ asset_id?: string; bids?: Array<{ price: string; size: string }>; asks?: Array<{ price: string; size: string }> }>) : []) {
            const id = token.get(String(book.asset_id ?? ""));
            if (!id) continue;
            const levels = (list: Array<{ price: string; size: string }> | undefined) => (list ?? []).map((l) => ({ price: Number(l.price), size: size(l.size) ?? 0 })).filter((l) => l.price > 0 && l.price < 1 && l.size > 0);
            // "Yes" is bought from the asks; "no" by taking the bids, at one dollar less each.
            books.set(`polymarket|${id}`, { buyYes: levels(book.asks).sort((x, y) => x.price - y.price), buyNo: levels(book.bids).map((l) => ({ price: 1 - l.price, size: l.size })).sort((x, y) => x.price - y.price), rate: rates.get(id) ?? 0 });
          }
        }
      }
    }
    // Every outcome that can still win must be in the set: the stored list leaves out outcomes with no quote, and some
    // questions can gain outcomes later. Each field's whole list is read from the exchange; one that cannot be read is not shown.
    const whole = new Map<string, ReturnType<typeof fieldComplete>>();
    const polyFields = sets.filter((f) => f.venue === "polymarket");
    if (polyFields.length && timeLeft(deadline) > 2000) {
      const ev = await getJson(`${POLYMARKET}/events?${polyFields.map((f) => `id=${encodeURIComponent(f.eventId)}`).join("&")}`, Math.min(6000, timeLeft(deadline)));
      if (isRefusal(ev.status)) notes.push("Polymarket refused the check of the fields' outcome lists");
      for (const e of ev.status === 200 && Array.isArray(ev.body) ? (ev.body as Array<Record<string, unknown>>) : []) {
        const f = polyFields.find((x) => x.eventId === String(e?.id));
        if (!f || !Array.isArray(e.markets)) continue;
        const live = (e.markets as Array<Record<string, unknown>>).map((m) => ({ id: String(m?.id ?? ""), state: outcomeState("polymarket", m ?? {}), rest: restStated("polymarket", m ?? {}) }));
        whole.set(`polymarket|${f.eventId}`, fieldComplete(f.outcomes.map((o) => o.id), live, e.negRiskAugmented === true));
      }
    }
    for (const f of sets.filter((x) => x.venue === "kalshi")) {
      if (timeLeft(deadline) < 2000) break;
      const res = await getJson(`${KALSHI}/markets?limit=200&event_ticker=${encodeURIComponent(f.eventId)}`, Math.min(5000, timeLeft(deadline)));
      if (isRefusal(res.status)) {
        notes.push("Kalshi refused the check of the fields' outcome lists");
        break;
      }
      const list = res.status === 200 ? (res.body as { markets?: Array<Record<string, unknown>> } | null)?.markets : null;
      if (!Array.isArray(list)) continue;
      // A list cut short is not the whole list. Only a stored final No means an outcome cannot win (outcomeState).
      if (list.length >= 200 || (res.body as { cursor?: unknown } | null)?.cursor) continue;
      const ours = f.outcomes.map((o) => o.id);
      const named = list.map((m) => ({ id: String(m?.ticker ?? ""), label: String(m?.yes_sub_title ?? ""), rule: String(m?.rules_primary ?? "") }));
      const live = list.map((m, i) => ({ id: named[i].id, state: outcomeState("kalshi", m ?? {}), rest: restStated("kalshi", m ?? {}) || restCovers(named[i], named, ours) }));
      whole.set(`kalshi|${f.eventId}`, fieldComplete(ours, live, false));
    }
    await saveRefusals(sql).catch(() => undefined);
    out.note = notes.join("; ");
    if (!books.size) {
      if (!out.note) out.note = "The exchanges gave no live prices for these bets.";
      return out;
    }
    const at = new Date().toISOString();
    out.liveAt = at;
    const now = Date.now();
    for (const pair of pairs) {
      const yes = books.get(`${pair.venue}|${pair.yes.id}`);
      const no = books.get(`${pair.venue}|${pair.no.id}`);
      if (!yes || !no) continue;
      // Each leg at its own market's fee rate, as the exchange publishes it.
      const row = pairLocked(pair, yes.buyYes, no.buyNo, { yes: yes.rate, no: no.rate }, at, now);
      if (row) out.rows.push(row);
    }
    for (const field of sets) {
      if (whole.get(`${field.venue}|${field.eventId}`) !== "complete") {
        out.incomplete += 1;
        continue;
      }
      const legs = field.outcomes.map((o) => books.get(`${field.venue}|${o.id}`));
      // Every outcome must have answered with an ask, or the set is not every outcome.
      if (legs.some((leg) => !leg || !leg.buyYes.length)) continue;
      const row = fieldLocked(field, (legs as Book[]).map((leg) => ({ ask: leg.buyYes[0].price, size: leg.buyYes[0].size, rate: leg.rate, roundUp: field.venue === "kalshi" })), at, now);
      if (row) out.rows.push(row);
    }
  } catch (error) {
    out.note = error instanceof Error && /timeout|abort/i.test(error.message) ? "The check took too long." : "The check could not be completed.";
  }
  return out;
}

/** The forward tally of buying "yes" at the asking price on bets priced 2 to 20, from the day after it was written down. */
export type CheapYesTally = CheapTally;
export type BetRecord = { venue: string; logged: number; bets: number; settled: number; waiting: number; since: string | null; bands: SureBand[]; cheapYes: CheapYesTally; /** When these were counted (ISO); absent from a copy kept before tabs26. */ asOf?: string };

/**
 * The forward record for one exchange: each settled bet counted once, at the
 * last price written down at least a day before it closed. A bet is one case
 * however many days it was marked, so a long-running bet does not count many times.
 */
export async function betRecord(sql: Sql, venue: string): Promise<BetRecord> {
  // tabs26: three reads side by side (they were four, one after the other; the cheap-yes marks are the same rows as the
  // record's, from 2026-12-02 on, so they are picked out of it instead of read again).
  const countsRead = sql<{ logged: number; bets: number; since: string | null }>`
    select count(*)::int as logged, count(distinct id)::int as bets, min(day)::text as since from bet_marks where venue = ${venue}`;
  // The question each bet is an outcome of, for the grouped standard error: the stored link, else the live list, else
  // (Kalshi) the event ticker, which is the market ticker without its last part. A bet with none is its own question.
  const marksRead = sql<{ price: number; bid: number; ask: number; yes: boolean; forward: boolean; question: string | null }>`
    select distinct on (m.id) m.price, m.bid, m.ask, r.yes, m.day >= date '2026-12-02' as forward,
      coalesce(e.event_id, b.event_id, case when m.venue = 'kalshi' and position('-' in m.id) > 0 then regexp_replace(m.id, '-[^-]*$', '') end) as question
    from bet_marks m join bet_results r on r.venue = m.venue and r.id = m.id
    left join bet_mark_events e on e.venue = m.venue and e.id = m.id
    left join bets b on b.venue = m.venue and b.id = m.id
    where m.venue = ${venue} and r.yes is not null and m.day <= (m.closes_at - interval '1 day')::date
    order by m.id, m.day desc`;
  const openRead = sql<{ n: number }>`
    select count(distinct m.id)::int as n from bet_marks m where m.venue = ${venue} and not exists (select 1 from bet_results r where r.venue = m.venue and r.id = m.id)`;
  const [[counts], marks, [open]] = await Promise.all([countsRead, marksRead, openRead]);
  const graded: GradedMark[] = marks.map((m) => ({ price: Number(m.price), bid: Number(m.bid), ask: Number(m.ask), yes: m.yes === true, question: m.question ?? null }));
  // Registered 2026-12-01 (cheap-yes-forward): only marks written from the day after count, so nothing already seen is in it.
  const cheap = marks.filter((m) => m.forward === true);
  const scored = cheap.map((m) => ({ price: Number(m.price), ask: Number(m.ask), yes: m.yes === true })).filter((m) => m.price >= 0.02 && m.price <= 0.2 && m.ask > 0 && m.ask < 1);
  const n = scored.length;
  const results = scored.map((m) => (m.yes ? 1 : 0) - m.ask);
  const mean = n ? results.reduce((a, b) => a + b, 0) / n : 0;
  const se = n > 1 ? Math.sqrt(results.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1) / n) : 0;
  // algo22: past the count the running average is not sent: the test is read once (register 2026-12-29-algo22-cheap-yes-rows).
  const figures = n && n < cheapRule.needs ? { said: scored.reduce((a, m) => a + m.price, 0) / n, asked: scored.reduce((a, m) => a + m.ask, 0) / n, came: scored.filter((m) => m.yes).length / n, result: mean, t: se > 0 ? mean / se : 0 } : null;
  const cheapYes: CheapYesTally = { since: cheapRule.since, settled: n, needed: cheapRule.needs, figures, kept: n >= cheapRule.needs ? await keptCheapYes(sql, venue).catch(() => null) : null };
  return { venue, logged: Number(counts?.logged ?? 0), bets: Number(counts?.bets ?? 0), settled: graded.length, waiting: Number(open?.n ?? 0), since: counts?.since ?? null, bands: sureRecord(graded), cheapYes };
}

export type QuestionRow = {
  venue: string;
  key: string;
  title: string;
  category: string;
  closesAt: string | null;
  url: string;
  volumeDay: number;
  /** Everything traded on the question's outcomes since they opened, by the exchange's own stored totals (Kalshi contracts, Polymarket dollars). Shown only; no rule or order reads it. */
  volume?: number;
  /** How many outcomes the question has, and whether exactly one of them must win. */
  outcomes: number;
  exclusive: boolean;
  /** The highest-priced outcomes, best first, at most five. */
  top: Array<{ id: string; outcome: string; other: string; price: number | null; bid: number | null; ask: number | null; /** The move over the last day. */ change: number | null; /** When THIS outcome's price was read (kpm2; ISO). Absent from an older server. */ at?: string | null; /** Its exchange said it is not trading, and why (kpm2-b); attached by loadQuestions. */ shut?: ShutWhy; /** Shares at the best bid and ask, and the fee rate (kpm3-c). Absent from an older server. */ bidSize?: number | null; askSize?: number | null; feeRate?: number | null }>;
  /** The largest move over the last day of any outcome in the question. */
  move: number | null;
  /** How sure the crowd is of the most likely outcome. */
  sure: number | null;
  /** bets4: the event's stored coverage mood (sentiment4), attached by loadQuestions; absent from an older server. */
  mood?: import("@/lib/bet-card").MoodChipIn | null;
  /** bets5: the question's verdict (its best BUY among its outcomes, named; else NO BET), attached by loadQuestions; absent from an older server. */
  verdict?: (import("@/lib/bet-verdict").Verdict & { outcome: string | null }) | null;
  /** kpm5: where a shown outcome's name and its stored rule say different things (rule-marks.server.ts); absent when none was seen. */
  clash?: string[];
  /** kpm5: its stated end is when the event starts, by its own rules. */
  starts?: boolean;
};
export type QuestionPage = { rows: QuestionRow[]; total: number; asOf: string | null; cover: BetCover | null; counts: Array<{ venue: string; bets: number; questions: number }>; categories: Array<{ venue: string; category: string; n: number }> };

/**
 * Which events are a field: several outcomes of which one will win. The
 * exchange's own flag is used where it is set. Kalshi leaves some real fields
 * unflagged (a nomination where "someone else" is possible), so on Kalshi an
 * event whose outcome prices add up to about one is a field too, unless its
 * outcomes read as rungs of a ladder (FIELD_RULE_SQL, audit M9). Polymarket's
 * flag is reliable, and its price ladders can add up to about one by chance, so
 * there only the flag counts. A ladder of thresholds, where several rungs can
 * all come true, stays as separate yes-or-no questions.
 */
const FIELDS_SELECT = `select venue, event_id, count(*)::int as n, ${FIELD_RULE_SQL} as field
  from bets where closes_at is null or closes_at > now() group by venue, event_id`;
const FIELDS = `fields as (
  ${FIELDS_SELECT})`;
/** The same grouping read from bet_fields, kept by refreshBetFields after each exchange pass (migration 0024). */
const FIELDS_KEPT = `fields as (select venue, event_id, n, field from bet_fields)`;

/** The kept grouping's state (BET_FIELDS_STATE_KEY), or null when missing or unreadable. One primary-key read. */
async function keptFieldsState(sql: Sql): Promise<BetFieldsState | null> {
  try {
    const [row] = await sql<{ value: unknown }>`select value from kv where key = ${BET_FIELDS_STATE_KEY}`;
    return parseKept(row?.value, isBetFieldsState);
  } catch {
    return null;
  }
}

/**
 * Works out which open bets form one question (FIELD_RULE_SQL) once, after an exchange pass, and keeps it in
 * bet_fields, so a list load reads a small table instead of grouping every open bet again (about 1.4 s each time,
 * found by the 2026-12-06 database audit). Groups no longer open are removed. The list's standing figures are worked
 * out in the same moment and kept beside it in kv. Skipped when no bet was stored since the last time and that was
 * under an hour ago (fieldsDue): it used to rewrite every group on every nudge, several times an hour.
 */
export async function refreshBetFields(sql: Sql, now = Date.now()): Promise<string> {
  const [state, [newest]] = await Promise.all([keptFieldsState(sql), sql<{ seen: string | null }>`select max(seen_at)::text as seen from bets`]);
  if (!fieldsDue(state, newest?.seen ?? null, now)) return `question groups unchanged (${state?.n ?? 0})`;
  // The database's own clock marks this pass, so a gap between the server's clock and the database's cannot drop open groups.
  const [{ started }] = (await sql.query(`select now()::text as started`)) as Array<{ started: string }>;
  // A group is rewritten only when its size or its field flag changed (bet_fields.at is when it last changed); how
  // fresh the grouping is lives in the kv state below. It used to rewrite all ~18,000 groups on every run.
  await sql.query(`insert into bet_fields (venue, event_id, n, field, at)
    select venue, event_id, count(*)::int, ${FIELD_RULE_SQL}, now()
    from bets where closes_at is null or closes_at > now() group by venue, event_id
    on conflict (venue, event_id) do update set n = excluded.n, field = excluded.field, at = excluded.at
    where (bet_fields.n, bet_fields.field) is distinct from (excluded.n, excluded.field)`);
  const [{ n }] = (await sql.query(`select count(*)::int as n from bet_fields`)) as Array<{ n: number }>;
  const gone = n ? ((await sql.query(`delete from bet_fields b where not exists (select 1 from bets x where x.venue = b.venue and x.event_id = b.event_id and (x.closes_at is null or x.closes_at > $1::timestamptz)) returning 1`, [started])) as unknown[]) : [];
  const kept = n - gone.length;
  const facets = await facetFigures(sql, FIELDS_KEPT).catch(() => undefined);
  const next: BetFieldsState = { seen: newest?.seen ?? null, at: Date.now(), n: kept, ...(facets ? { facets } : {}) };
  await sql`insert into kv (key, value, at) values (${BET_FIELDS_STATE_KEY}, ${JSON.stringify(next)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  facetsKept.delete(sql);
  return `question groups kept ${kept} (${gone.length} closed)`;
}

/** The fields CTE to use: the kept table while it is fresh, otherwise the live grouping. */
async function fieldsCte(sql: Sql, now = Date.now()): Promise<string> {
  return fieldsFresh(await keptFieldsState(sql), now) ? FIELDS_KEPT : FIELDS;
}

const QUESTION_SORTS: Record<string, string> = {
  volume: "volume_day desc nulls last",
  sure: "sure desc nulls last, volume_day desc nulls last",
  open: "sure asc nulls last, volume_day desc nulls last",
  closing: "closes_at asc nulls last",
  // Among outcomes the crowd is at least so sure of: the largest return if right, after paying the asking price.
  payout: "(1 - cost) / cost desc nulls last, volume_day desc nulls last",
  // The largest move of any outcome in the question over the last day.
  movers: "move desc nulls last, volume_day desc nulls last",
};

/**
 * The outcomes shown under the questions on one page: at most five each, highest price first. Read by the bets' own
 * keys (a field by its event, a single bet by its id), under the same open and category conditions the page itself
 * was picked with, so a question never shows an outcome the page's filters left out.
 */
async function pageOutcomes(sql: Sql, rows: Array<Record<string, unknown>>, category: string | null): Promise<Map<string, Array<Record<string, unknown>>>> {
  const out = new Map<string, Array<Record<string, unknown>>>();
  if (!rows.length) return out;
  const fields: [string[], string[]] = [[], []];
  const singles: [string[], string[]] = [[], []];
  for (const row of rows) {
    const key = String(row.key);
    const into = key.startsWith("e:") ? fields : singles;
    into[0].push(String(row.venue));
    into[1].push(key.slice(2));
  }
  const params: unknown[] = [fields[0], fields[1], singles[0], singles[1]];
  let extra = "(b.closes_at is null or b.closes_at > now())";
  if (category) {
    params.push(category);
    extra += ` and b.category = $${params.length}`;
  }
  const cols = `b.id, b.outcome, b.other, b.price, b.bid, b.ask, b.bid_size, b.ask_size, b.fee_rate, b.change_day as change, to_char(b.seen_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as at`; // kpm2: each outcome's own read time
  const found = (await sql.query(
    `select b.venue, 'e:' || b.event_id as key, ${cols} from bets b join unnest($1::text[], $2::text[]) as k(venue, ref) on b.venue = k.venue and b.event_id = k.ref where ${extra}
     union all
     select b.venue, 'b:' || b.id as key, ${cols} from bets b join unnest($3::text[], $4::text[]) as k(venue, ref) on b.venue = k.venue and b.id = k.ref where ${extra}`,
    params,
  )) as unknown as Array<Record<string, unknown>>;
  for (const o of found) {
    const key = `${String(o.venue)}|${String(o.key)}`;
    const list = out.get(key) ?? [];
    list.push(o);
    out.set(key, list);
  }
  const price = (o: Record<string, unknown>) => (o.price == null || !Number.isFinite(Number(o.price)) ? -Infinity : Number(o.price));
  for (const [key, list] of out) out.set(key, list.sort((a, b) => price(b) - price(a) || (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0)).slice(0, 5));
  return out;
}

/**
 * Stored bets gathered into questions. Outcomes of which exactly one can win
 * are one question with a leader; every other bet is its own yes-or-no
 * question. This is what stops a long shot being listed as if it were a pick.
 */
export async function searchQuestions(sql: Sql, query: BetQuery, opts: { pageSize?: number; outcomes?: boolean; /** The visitor's page only: ids their exchange said are not trading. The collector's own callers pass none and read what they always read. */ notTrading?: NotTradingOut } = {}): Promise<QuestionPage> {
  // The collector's own lists (the outside record, the picks board) take many pages at once in one pass over the
  // bets, where they used to ask page by page: fifteen to twenty passes over every open bet per run (database health
  // 2026-12-06). Visitors' pages stay at fifty. `outcomes: false` skips the outcomes under each question.
  const pageSize = Math.max(1, Math.min(1000, Math.floor(opts.pageSize ?? 50)));
  const where: string[] = ["b.closes_at is null or b.closes_at > now()"];
  const params: unknown[] = [];
  const q = (query.q ?? "").trim().slice(0, 60);
  if (q) {
    params.push(`%${q.replace(/[%_\\]/g, "")}%`);
    const n = params.length;
    // A search that matches one candidate brings the whole field, so the front-runner is still the front-runner.
    where.push(`(f.field and exists (select 1 from bets x where x.venue = b.venue and x.event_id = b.event_id and (x.event ilike $${n} or x.outcome ilike $${n}))) or (not f.field and (b.event ilike $${n} or b.outcome ilike $${n}))`);
  }
  if (query.venue === "kalshi" || query.venue === "polymarket") {
    params.push(query.venue);
    where.push(`b.venue = $${params.length}`);
  }
  if (query.category) {
    params.push(query.category.slice(0, 40));
    where.push(`b.category = $${params.length}`);
  }
  // Left out of an ordinary list; a search or a watch list still finds them, and the page says why they are not trading.
  if (!q && !Array.isArray(query.keys)) {
    for (const venue of ["kalshi", "polymarket"] as const) {
      const ids = opts.notTrading?.[venue] ?? [];
      if (!ids.length) continue;
      params.push(ids);
      where.push(`not (b.venue = '${venue}' and b.id = any($${params.length}::text[]))`);
    }
  }
  const having: string[] = [];
  const ranked = query.sort === "sure" || query.sort === "open" || query.sort === "payout" || query.sort === "movers";
  if (query.sort === "movers") having.push("move is not null and move >= 0.02");
  // The visitor's own watch list: only these questions, in whatever order was asked for.
  const keys = Array.isArray(query.keys) ? query.keys.filter((k) => typeof k === "string" && k.length < 120).slice(0, 200) : null;
  if (keys) {
    params.push(keys);
    where.push(`(b.venue || '|' || case when f.field then 'e:' || b.event_id else 'b:' || b.id end) = any($${params.length}::text[])`);
  }
  const floor = VOLUME_FLOORS[query.floor ?? (ranked ? "solid" : "")];
  if (floor) {
    params.push(floor[0], floor[1]);
    having.push(`(venue = 'kalshi' and volume_day >= $${params.length - 1}) or (venue = 'polymarket' and volume_day >= $${params.length})`);
  }
  // A ranking by sureness needs a real price on the leader.
  // A ranking needs a real two-sided quote on the outcome it names, not just somewhere in the question.
  if (ranked) having.push("sure is not null and top_ask is not null and top_bid is not null");
  // One rung of a ladder, or one name from a list that is not a field, is nearly always a sure "no".
  // Thousands of those would bury everything else, so the sureness ranking keeps fields, questions
  // that stand alone, and rungs the crowd expects to come true.
  if (query.sort === "sure" || query.sort === "payout") having.push("exclusive or event_n = 1 or best >= 0.5");
  if (query.sort === "payout") {
    params.push(Math.min(0.99, Math.max(0.5, Number(query.minSure) || 0.7)));
    having.push(`sure >= $${params.length} and cost is not null and cost > 0 and cost < 1`);
  }
  // A game that has finished but not yet been settled trades heavily at 99 in 100 and would head the most-traded
  // list with nothing left to decide. Those are set aside unless asked for. A rung of a ladder is not judged this way.
  if (!ranked && !query.decided) having.push("not ((exclusive or event_n = 1) and sure is not null and sure >= 0.985)");
  // A Kalshi game played on an earlier day (New York) stays open about three days for its result; it goes after every
  // question still to be decided, whatever the sort (debug2 B3: a finished game led "Every open question"; betsread).
  const order = `played, ${QUESTION_SORTS[query.sort ?? "volume"] ?? QUESTION_SORTS.volume}`;
  const offset = Math.max(0, Math.min(5000, Math.floor(query.offset ?? 0)));
  const cond = where.map((c) => `(${c})`).join(" and ");
  // One pass over the stored bets gives the page of questions AND how many questions match (the count rides along
  // as a window total), where there used to be two full passes. Only the columns the grouping reads are picked, and
  // the outcomes shown under each question are read afterwards for the fifty questions on the page alone, rather
  // than being built as JSON for every outcome of every stored question and then thrown away.
  //
  // Kept off the temp disk (collector round 2026-12-08): the grouping used to carry every bet's title, category and
  // link through its sort and the window total, about 19 MB a call spilled to disk past the role's 16 MB work_mem.
  // Now (1) those three are read only for the questions on the page (`names`, same filters, same max() as before);
  // (2) a bet that is its own question needs no grouping at all, so only the fields' outcomes are sorted and grouped,
  // and each single bet goes straight through with the very figures its one-row group gave (count 1, its own price,
  // bid, ask, volume and move; `field` as it is, so a null flag stays null as bool_or of one null did).
  const fieldsSql = await fieldsCte(sql);
  const scored = `
    with ${fieldsSql},
    picked as not materialized (select b.venue, case when f.field then 'e:' || b.event_id else 'b:' || b.id end as key, b.id, b.closes_at, b.volume_day, b.volume, b.price, b.bid, b.ask, b.change_day, f.field, f.n as event_n from bets b join fields f on f.venue = b.venue and f.event_id = b.event_id where ${cond}),
    grouped as (
      select venue, key,
        bool_or(field) as exclusive,
        max(event_n) as event_n,
        count(*)::int as outcomes,
        min(closes_at) as closes_at,
        sum(volume_day) as volume_day,
        sum(volume) as volume_all,
        max(price) as best,
        max(abs(change_day)) as move,
        bool_or(bid is not null and ask is not null) as quoted,
        -- Ties on price go to the lower id, the same outcome the page shows first (pageOutcomes), so the price to buy
        -- and the leader shown are always the same outcome. Before, a tie was broken however the database happened to.
        (array_agg(ask order by price desc nulls last, id collate "C"))[1] as top_ask,
        (array_agg(bid order by price desc nulls last, id collate "C"))[1] as top_bid
      from picked where field group by venue, key
      union all
      select venue, key, field, event_n, 1, closes_at, volume_day, volume, price, abs(change_day), bid is not null and ask is not null, ask, bid
      from picked where field is not true
    ),
    scored as (
      select *, case when exclusive and outcomes > 1 then best else greatest(best, 1 - best) end as sure,
        -- What a share of the likelier outcome costs to buy now. A "No" share costs one dollar less the best bid for "Yes".
        case when (exclusive and outcomes > 1) or best >= 0.5 then top_ask else 1 - top_bid end as cost
      from grouped
    ),
    -- Only what the page shows and sorts by goes on to the sort and the window total (each byte here is held per question).
    kept as (select venue, key, exclusive, outcomes, closes_at, volume_day, volume_all, sure, move, cost, ${playedSql("venue", "key", "closes_at")} as played from scored${having.length ? ` where ${having.map((c) => `(${c})`).join(" and ")}` : ""})`;
  // The title, category and link of each question on the page, as max() over its outcomes under the page's own
  // filters (as the grouping took them before), read on the bets' indexes for these rows alone. The page's filters
  // read the grouping only through f.field, which is the same for every outcome of one question: the question's own
  // `exclusive` (true for a field's key; the single bet's flag as it was for a "b:" key).
  const names = `left join lateral (
      select max(b.event) as event, max(b.category) as category, max(b.url) as url
      from bets b cross join (select page.exclusive as field) f
      where b.venue = page.venue and ((page.key like 'e:%' and b.event_id = substr(page.key, 3)) or (page.key like 'b:%' and b.id = substr(page.key, 3))) and ${cond}
    ) n on true`;
  const facetsAsked = listFacets(sql);
  // If the page fails first, the standing figures' own failure must not go unhandled.
  facetsAsked.catch(() => undefined);
  const rows = (await sql.query(`${scored}, page as (select *, (count(*) over ())::int as total from kept order by ${order}, key limit ${pageSize} offset ${offset})
    select page.*, n.event, n.category, n.url from page ${names} order by ${order}, key`, params)) as unknown as Array<Record<string, unknown>>;
  // A page past the end has no row to carry the total, so only then is it counted on its own.
  const total = rows.length ? Number(rows[0].total) : offset === 0 ? 0 : Number(((await sql.query(`${scored} select count(*)::int as n from kept`, params)) as unknown as Array<{ n: number }>)[0]?.n ?? 0);
  const tops = opts.outcomes === false ? new Map<string, Array<Record<string, unknown>>>() : await pageOutcomes(sql, rows, query.category ? query.category.slice(0, 40) : null);
  for (const row of rows) row.top = tops.get(`${String(row.venue)}|${String(row.key)}`) ?? [];
  const facets = await facetsAsked;
  const { asOf, cover } = metaOf(facets, query.venue);
  const count = { n: total };
  const counts = facets.questionCounts;
  const categories = facets.categories;
  const n = (x: unknown) => (x == null || !Number.isFinite(Number(x)) ? null : Number(x));
  return {
    rows: rows.map((row) => {
      const top = (parseKept(row.top, Array.isArray) ?? []) as Array<Record<string, unknown>>;
      // Kalshi's shared-city team labels spelled out for display only (betsnext): the key carries the event or bet id.
      const keyId = String(row.key).slice(2);
      for (const o of top) for (const k of ["outcome", "other"] as const) if (typeof o[k] === "string") o[k] = spellCities(o[k] as string, keyId, String(row.event ?? ""));
      row.event = spellCities(String(row.event ?? ""), keyId);
      const first = top?.[0];
      const exclusive = row.exclusive === true && Number(row.outcomes) > 1;
      return {
        venue: String(row.venue),
        key: String(row.key),
        // A question with one leader is titled by the question; a single bet by what it is a bet on.
        // A match between two named sides is titled by the match. A yes-or-no bet adds what it is a bet on, unless that only repeats the question.
        title: exclusive || !first || first.other ? String(row.event) : String(first.outcome).startsWith(String(row.event)) ? String(first.outcome) : String(first.outcome) === String(row.event) ? String(row.event) : `${String(row.event)}: ${String(first.outcome)}`,
        category: String(row.category ?? ""),
        closesAt: row.closes_at == null ? null : new Date(row.closes_at as string).toISOString(),
        url: String(row.url ?? ""),
        volumeDay: Number(row.volume_day ?? 0),
        volume: Number.isFinite(Number(row.volume_all)) ? Number(row.volume_all) : 0,
        outcomes: Number(row.outcomes),
        exclusive,
        top: (top ?? []).map((o) => ({ id: String(o.id), outcome: String(o.outcome), other: String(o.other ?? ""), price: n(o.price), bid: n(o.bid), ask: n(o.ask), change: n(o.change), at: typeof o.at === "string" ? o.at : null, bidSize: n(o.bid_size), askSize: n(o.ask_size), feeRate: n(o.fee_rate) })),
        sure: n(row.sure),
        move: n(row.move),
      };
    }),
    total: Number(count?.n ?? 0),
    asOf,
    cover,
    counts: counts.map((c) => ({ venue: c.venue, bets: Number(c.bets), questions: Number(c.questions) })),
    categories: categories.map((c) => ({ venue: c.venue, category: c.category, n: Number(c.n) })),
  };
}

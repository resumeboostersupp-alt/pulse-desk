// Everything about one question on Kalshi or Polymarket, asked of the exchange
// at the moment it is opened: every outcome with its live quote and the size
// standing behind it, the rules it settles on, a month of the leader's price,
// and the same bet's price on the other exchange where it is listed there too.
import { kalshiDayMove, kalshiFee, kalshiRateOf, quoteOf } from "@/lib/bets";
import type { Sql } from "@/lib/db";
import { spellCities } from "@/lib/bet-media/teams";
import { nearDollars, parseKalshiBook, type Near } from "@/lib/bets-board";
import { parsePolyBook } from "@/lib/kalshi-sources";
import { candleVolumes } from "@/lib/bet-moves";
import { loadRefusals, saveRefusals } from "@/lib/bets.server";
import { DETAIL_TICKERS_SQL, fromBatch, tickerBatches, type KalshiBatch } from "@/lib/audit17/kalshi-batch";
import { bookFacts, emptyBook, priceMoment } from "@/lib/game-start";
import { startsFor } from "@/lib/game-start.server";
import { shownTerms } from "@/lib/kpm177/shown.server";
import { clashes, kalshiTerms, pairKind, polymarketTerms, storedTerms, type PairKind, type Terms } from "@/lib/bet-terms";
import { pairAll } from "@/lib/pair-points";
import { sameSource } from "@/lib/best-price";
import { readSpan } from "@/lib/quote-age";
import { getJson as fetchJson, isRefusal, liveCloseOf, liveState, openOnExchange, parseKey, refusedSince, hostOf, timeLeft } from "@/lib/bets-guard";

const KALSHI = "https://api.elections.kalshi.com/trade-api/v2";
const GAMMA = "https://gamma-api.polymarket.com";
const CLOB = "https://clob.polymarket.com";

export type DetailOutcome = {
  id: string;
  outcome: string;
  /** For a bet between two named sides, the second side. */
  other: string;
  price: number | null;
  bid: number | null;
  ask: number | null;
  /** Shares on offer at the best ask (to buy "yes") and wanted at the best bid (which is what buying "no" trades against). null when not published. */
  askSize: number | null;
  bidSize: number | null;
  change: number | null;
  volumeDay: number;
  /** The same bet on the other exchange, when every word of question and outcome agrees. */
  elsewhere: { venue: string; bid: number | null; ask: number | null; url: string; /** When that exchange's quote was stored (ISO; kpm2). */ seenAt?: string | null } | null;
  /** When THIS outcome's stored quote was read, "YYYY-MM-DD HH:MM" UTC (kpm2: the first outcome's time stood for all of them). */
  storedAt?: string | null;
  /** True when the exchange's live answer included this outcome, so its quote is of this moment and not the stored one. */
  fresh?: boolean;
  /** True when the exchange's live answer says this outcome has stopped trading: its quote is the last one, not one on offer. */
  closed?: boolean;
  /**
   * This outcome's own closing time: the stored one, replaced by the exchange's own when the live answer gives one.
   * Outcomes of one question can close on different dates, and a close can be moved after it was stored (audit C2).
   */
  closesAt?: string | null;
};
export type BetDetail = {
  venue: string;
  title: string;
  category: string;
  closesAt: string | null;
  url: string;
  exclusive: boolean;
  outcomes: DetailOutcome[];
  /** How many outcomes the question has in all; `outcomes` holds the likeliest sixty at most. */
  total: number;
  rules: string;
  /** kpm4: what the leading outcome's rules say on the points a visitor needs (its name in termsOf); from the live answer, else as stored. */
  terms?: Terms | null;
  termsOf?: string;
  /** Where the question's own words and that rule say different things; and what the other exchange's stored rule for the same bet shows to be different. */
  clash?: string[];
  pairDiff?: string[];
  /** kpm5: the strongest kind among them (bets-board.server.ts BoardRowOut.pairKind). */
  pairKind?: PairKind;
  /** The leading outcome's price over the last thirty days, oldest first, and whose it is. */
  history: Array<{ t: number; p: number; /** Contracts traded that day (Kalshi daily candles); absent where the exchange gives none (Polymarket's price history). */ v?: number }>;
  historyOf: string;
  /** Money within two cents of the best bid and ask of the leading outcome (`historyOf`), from its book read now (betsnext). */
  near?: Near & { of: string };
  /** The exchange's trading fee in plain words, and the rate for this question when it publishes one. */
  fee: string;
  feeRate: number | null;
  /** True when the exchange answered now for at least one outcome; false leaves the stored quotes, with their time. */
  live: boolean;
  /** When the quotes are from: an ISO time when live, else the stored list's time as "YYYY-MM-DD HH:MM" (UTC). */
  at: string;
  /** When the OLDEST of the listed stored quotes was read, as "YYYY-MM-DD HH:MM" UTC; each outcome carries its own (kpm2). */
  storedAt: string;
  /** The newest of them, when they were not read together; else null. */
  storedTo?: string | null;
  /** How many listed outcomes still show a stored quote because the live answer left them out. */
  stale: number;
  /** True when the exchange says every listed outcome has stopped trading, or the stored closing time has passed and no outcome was quoted as trading just now. */
  closed: boolean;
  note: string;
  /**
   * The daily prices this site itself wrote down for this question's listed outcomes (bet_marks), newest first, sixty
   * rows at most. Left out when not asked for (the collector) or when the read failed; empty when none were written:
   * only actively traded bets closing within about six weeks are written down.
   */
  marks?: DetailMark[];
};
/** One stored daily price of one outcome, as written and never edited. */
export type DetailMark = { id: string; day: string; price: number | null; bid: number | null; ask: number | null; /** When in the day it was written (ISO, UTC); null for marks from before the time was kept. */ markedAt: string | null; /** algo27: set where the price is known to be from after the game's start. */ afterStart?: true };

/** A stored or given time as an ISO string, or null. */
const isoOrNull = (x: unknown): string | null => {
  if (x == null) return null;
  const t = x instanceof Date ? x.getTime() : Date.parse(String(x));
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};
const unit = (x: unknown) => {
  const v = typeof x === "string" ? Number(x) : typeof x === "number" ? x : NaN;
  return Number.isFinite(v) && v >= 0 && v <= 1 ? v : null;
};
const size = (x: unknown) => {
  const v = typeof x === "string" ? Number(x) : typeof x === "number" ? x : NaN;
  return Number.isFinite(v) && v > 0 ? v : null;
};
/** Opening one question asks for it three times (the panel, its headlines, its outside sources): they share one answer for this long. */
const SHARE_MS = 30000;
const recent = new Map<string, { at: number; p: Promise<BetDetail | null> }>();

/**
 * One question, from the stored list with the exchange's live quotes laid over it. Visitors asking for the same
 * question within half a minute share one answer, so the exchange is asked once. `deadline` caps how long the
 * exchange may take; past it the stored quotes stand and say so.
 */
export function betDetail(sql: Sql, venueIn: string, key: string, deadline?: number, pre?: KalshiBatch): Promise<BetDetail | null> {
  // The collector passes its own deadline and wants quotes of this moment, not a visitor's from half a minute ago.
  if (deadline !== undefined) return readDetail(sql, venueIn, key, deadline, false, pre);
  const id = `${venueIn === "polymarket" ? "polymarket" : "kalshi"}|${key}`;
  const now = Date.now();
  for (const [k, v] of recent) if (now - v.at > SHARE_MS) recent.delete(k);
  const kept = recent.get(id);
  if (kept) return kept.p;
  const p = readDetail(sql, venueIn, key, deadline ?? now + 15000, true);
  recent.set(id, { at: now, p });
  // A failure is not shared: the next caller asks again.
  p.catch(() => recent.delete(id));
  // An answer that fell back to stored quotes is shared only for a few seconds after it arrives: long enough for
  // the headlines and outside-source panels opened with it, short enough that "Ask again" really asks again.
  p.then((d) => {
    if (d && !d.live && recent.get(id)?.p === p) recent.set(id, { at: Date.now() - SHARE_MS + 8000, p });
  }, () => undefined);
  return p;
}

// ------------------------------------------------------------------ audit17: one Kalshi read for many questions
//
// The collector's outside record (outside-ledger.server.ts markOutside) read its 10 Kalshi questions a run with one
// GET /markets?tickers=… each: "/markets?tickers" was the largest named Kalshi shape left in the collector's day
// (dayByPath 167 at 13:00Z on 2026-12-23, audit16). The same endpoint answers up to 100 markets, so the run now asks
// for every picked question's listed outcomes together, 60 tickers a request (kalshi-grade-pace SETTLE_TICKERS_PER_ASK),
// and each question reads its markets from that answer. A question whose tickers were not all answered (a batch that
// failed, or a reply that left one out) asks on its own as before, so no question is graded on less than it was.

export async function detailTickers(sql: Sql, keys: readonly string[]): Promise<Map<string, string[]>> {
  const parsed = keys.map((k) => ({ key: k, p: parseKey(k) })).filter((x): x is { key: string; p: { field: boolean; id: string } } => x.p != null);
  const out = new Map<string, string[]>();
  if (!parsed.length) return out;
  const rows = (await sql.query(DETAIL_TICKERS_SQL, ["kalshi", parsed.map((x) => x.key), parsed.map((x) => x.p.id), parsed.map((x) => x.p.field)])) as unknown as Array<{ key: string; id: string }>;
  for (const r of rows) out.set(String(r.key), [...(out.get(String(r.key)) ?? []), String(r.id)]);
  return out;
}

/** One read for many questions' Kalshi markets, through the same paced queue; stops at the first refusal. */
export async function readKalshiBatch(sql: Sql, tickers: readonly string[], deadline: number, get: typeof fetchJson = fetchJson): Promise<KalshiBatch> {
  const out: KalshiBatch = { byId: new Map(), answered: new Set(), refused: false, requests: 0 };
  await loadRefusals(sql).catch(() => undefined);
  if (refusedSince(hostOf(KALSHI)) != null) return out;
  for (const batch of tickerBatches(tickers)) {
    if (timeLeft(deadline) < 1500) break;
    const live = await get(`${KALSHI}/markets?limit=100&tickers=${batch.map(encodeURIComponent).join(",")}`, { timeoutMs: Math.min(12000, timeLeft(deadline)) });
    if (!(live as { skipped?: boolean }).skipped) out.requests += 1;
    if (isRefusal(live.status)) {
      out.refused = true;
      // Written down for the other servers, as readDetail does after a refusal.
      await saveRefusals(sql).catch(() => undefined);
      break;
    }
    const markets = (live.body as { markets?: unknown } | null)?.markets;
    if (live.status !== 200 || !Array.isArray(markets)) continue;
    for (const m of markets as Array<Record<string, unknown> | null>) if (m && typeof m === "object" && typeof m.ticker === "string") out.byId.set(m.ticker, m);
    for (const t of batch) out.answered.add(t);
  }
  return out;
}

/** The opened question's terms: the live answer's, else the stored ones, with the same bet's stored rule on the other exchange. One stored read, only for a visitor's page. */
async function addTerms(sql: Sql, out: BetDetail, lead: DetailOutcome, event: string, twin?: { venue: string; id: string; closesAt: string | null }): Promise<void> {
  try {
    const ids = [{ venue: out.venue, id: lead.id }, ...(twin ? [twin] : [])];
    const got = (await sql.query(`select r.venue, r.id, r.rule, to_jsonb(r)->'terms' as terms, b.event, b.outcome from bet_rules r join unnest($1::text[], $2::text[]) as x(venue, id) on r.venue = x.venue and r.id = x.id left join bets b on b.venue = r.venue and b.id = r.id`, [ids.map((x) => x.venue), ids.map((x) => x.id)])) as Array<{ venue: string; id: string; rule: string; terms?: unknown; event?: string | null; outcome?: string | null }>;
    const at = (venue: string) => {
      const g = got.find((x) => x.venue === venue);
      return g ? storedTerms(venue, g.rule, g.terms) : null;
    };
    out.terms ??= (await shownTerms(sql, out.venue))(at(out.venue));
    out.termsOf = lead.outcome;
    out.clash = clashes({ event, outcome: lead.outcome, closesAt: lead.closesAt }, out.terms).map((c) => c.words);
    const there = twin ? at(twin.venue) : null;
    if (twin && there && out.terms) {
      const named = got.find((x) => x.venue === twin.venue);
      const a = { terms: out.terms, closesAt: lead.closesAt ?? null, event, outcome: lead.outcome, rule: got.find((x) => x.venue === out.venue)?.rule };
      const b = { terms: there, closesAt: twin.closesAt, event: named?.event ?? undefined, outcome: named?.outcome ?? undefined, rule: named?.rule };
      const d = out.venue === "kalshi" ? pairAll(a, b, sameSource) : pairAll(b, a, sameSource);
      out.pairDiff = d.map((x) => x.words);
      out.pairKind = pairKind(d);
      // Its price is no word on this bet, so it is not set beside it (kpm5).
      if (out.pairKind === "pays") lead.elsewhere = null;
    }
  } catch {
    // Left out: the page says no rule is stored.
  }
}

async function readDetail(sql: Sql, venueIn: string, key: string, deadline: number, withMarks: boolean, pre?: KalshiBatch): Promise<BetDetail | null> {
  const venue = venueIn === "polymarket" ? "polymarket" : "kalshi";
  // A key the list could not have written, or one for a question no longer stored, is "not found", never an error.
  const parsed = parseKey(key);
  if (!parsed) return null;
  const { id, field } = parsed;
  const getJson = (url: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}) => fetchJson(url, { ...init, timeoutMs: Math.min(12000, timeLeft(deadline)) });
  type Row = { id: string; event_id: string; event: string; outcome: string; other: string; category: string; price: number | null; bid: number | null; ask: number | null; change_day: number | null; volume_day: number; closes_at: string | null; url: string; exclusive: boolean; match_key: string; fee_rate: number | null; seen: string | null };
  const cols = `id, event_id, event, outcome, other, category, price, bid, ask, change_day, volume_day, closes_at, url, exclusive, match_key, fee_rate, to_char(seen_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') as seen`;
  const rows = (await sql.query(`select ${cols} from bets where venue = $1 and ${field ? "event_id" : "id"} = $2 order by price desc nulls last limit 60`, [venue, id])) as unknown as Row[];
  if (!rows.length) return null;
  // The question's closing time is the earliest of its outcomes still open, the same rule the list uses, so the list
  // row and the opened question name the same time. Once every outcome is past its time, the latest one stands.
  const [{ n: total, open_close: openClose, last_close: lastClose }] = (await sql.query(`select count(*)::int as n, min(closes_at) filter (where closes_at > now()) as open_close, max(closes_at) as last_close from bets where venue = $1 and ${field ? "event_id" : "id"} = $2`, [venue, id])) as unknown as Array<{ n: number; open_close: string | Date | null; last_close: string | Date | null }>;
  const first = rows[0];
  const num = (x: unknown) => (x == null || !Number.isFinite(Number(x)) ? null : Number(x));
  const outcomes: DetailOutcome[] = rows.map((row) => ({ id: String(row.id), outcome: String(row.outcome ?? "") || String(row.event ?? ""), other: row.other ?? "", price: unit(num(row.price)), bid: unit(num(row.bid)), ask: unit(num(row.ask)), askSize: null, bidSize: null, change: num(row.change_day), volumeDay: Number(row.volume_day) || 0, elsewhere: null, storedAt: row.seen ?? null, fresh: false, closesAt: isoOrNull(row.closes_at) }));
  const span = readSpan(rows.map((row) => row.seen));
  const closeAt = openClose ?? lastClose ?? first.closes_at;
  const closeTime = closeAt == null ? NaN : new Date(closeAt).getTime();
  const closesAt = Number.isFinite(closeTime) ? new Date(closeTime).toISOString() : null;
  const out: BetDetail = {
    venue,
    title: field || first.other ? first.event : first.outcome === first.event || first.outcome.startsWith(first.event) ? first.outcome : `${first.event}: ${first.outcome}`,
    category: first.category ?? "",
    closesAt,
    url: first.url ?? "",
    // The list gathers bets under one key only when it has judged them a one-winner field, so the key says so.
    exclusive: field && rows.length > 1,
    outcomes,
    total: Number(total) || rows.length,
    rules: "",
    history: [],
    historyOf: "",
    fee: venue === "kalshi" && kalshiRateOf(num(first.fee_rate)) !== 0.07 ? (kalshiRateOf(num(first.fee_rate)) === 0 ? "Kalshi charges no taker fee on this series." : `Kalshi charges this series ${(kalshiRateOf(num(first.fee_rate)) / 0.07).toFixed(2).replace(/0$/, "")} times its standard fee: ${(kalshiRateOf(num(first.fee_rate)) * 100).toFixed(1)} cents on the dollar of price times one less price for each contract, with each order's total rounded up to the next cent.`) : venue === "kalshi" ? "Kalshi's standard fee is 7 cents on the dollar of price times one less price for each contract, with each order's total rounded up to the next cent: most at 50 cents (1.75 cents a contract, so 2 cents on a one-contract order), least near 0 or 100." : "Polymarket charges no fee on most questions and a taker fee on some.",
    // e2e1: Kalshi's stored series rate (bets.ts applySeriesFees: 0 for a fee-free series, 0.035 for S&P and Nasdaq), the
    // rate the board and the gaps list charge; the stake figures charged the standard 0.07 whatever the series.
    feeRate: venue === "kalshi" ? kalshiRateOf(num(first.fee_rate)) : null,
    live: false,
    at: span?.from ?? "",
    storedAt: span?.from ?? "",
    storedTo: span?.to ?? null,
    stale: outcomes.length,
    closed: closesAt != null && Date.parse(closesAt) <= Date.now(),
    note: "",
  };

  // This site's own stored daily prices for the listed outcomes: one read by the table's own key, for a visitor's
  // page only. Shown, never used: a failure leaves the rest of the question as it is.
  if (withMarks) {
    try {
      const marks = (await sql.query(
        `select id, to_char(day, 'YYYY-MM-DD') as day, price, bid, ask, to_char(marked_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as marked_at
         from bet_marks where venue = $1 and id = any($2::text[]) order by day desc, id limit 60`,
        [venue, outcomes.map((o) => o.id)],
      )) as unknown as Array<{ id: string; day: string; price: number | null; bid: number | null; ask: number | null; marked_at: string | null }>;
      // algo27: Kalshi keeps a game's question open past the game, so a stored price can be from during it: said where the start is known.
      const book = await startsFor(sql, venue, outcomes.map((o) => o.id)).catch(() => emptyBook());
      const after = (m: { id: string; marked_at: string | null }) => priceMoment(bookFacts(book, venue, String(m.id)), m.marked_at) === "during or after";
      out.marks = marks.map((m) => ({ id: String(m.id), day: String(m.day ?? ""), price: unit(num(m.price)), bid: unit(num(m.bid)), ask: unit(num(m.ask)), markedAt: m.marked_at ?? null, ...(after(m) ? { afterStart: true as const } : {}) }));
    } catch {
      // Left out: the page says the stored prices could not be read.
    }
  }

  // The same bets on the other exchange, by the strict key. A key held twice over there cannot say which is meant.
  const keys = rows.map((row) => row.match_key).filter(Boolean);
  const twins = new Map<string, { venue: string; id: string; closesAt: string | null }>();
  if (keys.length) {
    const others = (await sql.query(`select venue, id, closes_at, match_key, bid, ask, url, seen_at, count(*) over (partition by match_key) as same from bets where venue <> $1 and match_key = any($2::text[]) and (closes_at is null or closes_at > now())`, [venue, keys])) as unknown as Array<{ venue: string; id: string; closes_at: unknown; match_key: string; bid: number | null; ask: number | null; url: string; seen_at: unknown; same: number }>;
    const byKey = new Map(others.filter((o) => Number(o.same) === 1).map((o) => [o.match_key, o]));
    const apart = byKey.size ? await import("@/lib/pair-check.server").then((m) => m.pairReads(sql)).catch(() => null) : null;
    rows.forEach((row, k) => {
      const hit = row.match_key ? byKey.get(row.match_key) : undefined;
      // kpm5: a listing whose rule pays on something else says nothing of this bet's chance; the difference itself is still shown.
      const pairKey = hit ? (venue === "kalshi" ? String(row.id) : String(hit.id)) : "";
      if (hit && !apart?.pays.has(pairKey) && !apart?.points.get(pairKey)?.some((d) => d.kind === "pays")) outcomes[k].elsewhere = { venue: hit.venue, bid: unit(num(hit.bid)), ask: unit(num(hit.ask)), url: hit.url ?? "", seenAt: isoOrNull(hit.seen_at) };
      if (hit) twins.set(outcomes[k].id, { venue: hit.venue, id: String(hit.id), closesAt: isoOrNull(hit.closes_at) });
    });
  }

  // A stored bid above the ask (a book caught mid-change) is not a quote either way.
  for (const o of outcomes) if (o.bid != null && o.ask != null && o.bid > o.ask) o.bid = o.ask = null;

  const now = Math.floor(Date.now() / 1000);
  const from = now - 30 * 86400;
  const lead = outcomes.find((o) => o.price != null) ?? outcomes[0];
  out.historyOf = out.exclusive || lead.other ? lead.outcome : "Yes";
  const host = hostOf(venue === "kalshi" ? KALSHI : GAMMA);
  await loadRefusals(sql);
  const cooling = refusedSince(host);
  // A quote from the live answer, kept only where it is a quote: an ask of a dollar or a bid of nothing is none,
  // and a bid above the ask is a book caught mid-change. A market the exchange says has stopped trading keeps its
  // last figures but is marked closed and not fresh, so nothing treats them as on offer.
  const apply = (o: DetailOutcome, open: boolean, bidIn: number | null, askIn: number | null, last: number | null) => {
    if (!open) {
      o.closed = true;
      return;
    }
    let bid = bidIn != null && bidIn > 0 ? bidIn : null;
    let ask = askIn != null && askIn < 1 ? askIn : null;
    if (bid != null && ask != null && bid > ask) bid = ask = null;
    o.fresh = true;
    o.bid = bid;
    o.ask = ask;
    o.price = quoteOf(bid, ask, last) ?? o.price;
  };
  let failed: "refused" | "cooling" | "silent" | null = null;
  let extraRefused = false;
  if (cooling != null) failed = "cooling";
  else if (timeLeft(deadline) < 1500) failed = "silent";
  else if (venue === "kalshi") {
    const live = fromBatch(pre, outcomes.map((o) => o.id)) ?? (await getJson(`${KALSHI}/markets?limit=100&tickers=${outcomes.map((o) => encodeURIComponent(o.id)).join(",")}`));
    const markets = (live.body as { markets?: unknown } | null)?.markets;
    if (isRefusal(live.status)) failed = "refused";
    else if (live.status !== 200 || !Array.isArray(markets)) failed = "silent";
    else {
      const list = (markets as Array<Record<string, unknown> | null>).filter((m): m is Record<string, unknown> => m != null && typeof m === "object");
      const byId = new Map(list.map((m) => [String(m.ticker), m]));
      for (const o of outcomes) {
        const m = byId.get(o.id);
        if (!m) continue;
        apply(o, openOnExchange("kalshi", m), unit(m.yes_bid_dollars), unit(m.yes_ask_dollars), unit(m.last_price_dollars));
        o.closesAt = liveCloseOf("kalshi", m) ?? o.closesAt;
        if (!o.fresh) continue;
        o.bidSize = o.bid != null ? size(m.yes_bid_size_fp) : null;
        o.askSize = o.ask != null ? size(m.yes_ask_size_fp) : null;
        // e2e1: the list's rule (bets.ts kalshiDayMove), mid against mid; o.price may be a last trade held in the quote.
        o.change = kalshiDayMove(o.bid, o.ask, unit(m.previous_yes_bid_dollars), unit(m.previous_yes_ask_dollars));
      }
      const rule = byId.get(lead.id) ?? list[0];
      out.rules = [rule?.rules_primary, rule?.rules_secondary].filter((x) => typeof x === "string" && x).join(" ").slice(0, 1500);
      if (rule) out.terms = withMarks ? (await shownTerms(sql, "kalshi"))(kalshiTerms(rule), rule) : kalshiTerms(rule); // kpm177: more only for a page, while its switch is on
      // The month of price is extra: if it fails, the quotes above still stand.
      // audit15: read only when a person opens the question (withMarks). The collector's outside record (outside-ledger
      // markOutside, 10 Kalshi questions a run) uses the quotes, rules and close alone, and these two extras were about
      // two thirds of its Kalshi requests, the largest named part of Kalshi's "other" share (dayByPath 07:10Z:
      // orderbook 32, tickers 30, candlesticks 20 of 156 counted).
      if (withMarks && timeLeft(deadline) > 2000) {
        const series = String(first.event_id).split("-")[0];
        // The leader's book rides along with its month of candles (one more request, read at open only): money near the best price.
        const [candles, book] = await Promise.all([
          getJson(`${KALSHI}/series/${encodeURIComponent(series)}/markets/${encodeURIComponent(lead.id)}/candlesticks?start_ts=${from}&end_ts=${now}&period_interval=1440`),
          lead.fresh ? getJson(`${KALSHI}/markets/${encodeURIComponent(lead.id)}/orderbook?depth=12`) : Promise.resolve({ status: 0, body: null }),
        ]);
        // A refusal of these extras leaves the live quotes standing; it is still kept so the exchange is not asked again soon.
        extraRefused = isRefusal(candles.status) || isRefusal(book.status);
        const near = book.status === 200 ? nearDollars(parseKalshiBook(book.body)) : null;
        if (near) out.near = { ...near, of: lead.outcome };
        const volumes = candleVolumes(candles.body);
        const list = (candles.body as { candlesticks?: unknown } | null)?.candlesticks;
        for (const c of Array.isArray(list) ? (list as Array<Record<string, { close_dollars?: string } | number> | null>) : []) {
          if (!c) continue;
          const bid = unit((c.yes_bid as { close_dollars?: string } | undefined)?.close_dollars);
          const ask = unit((c.yes_ask as { close_dollars?: string } | undefined)?.close_dollars);
          const p = quoteOf(bid, ask, unit((c.price as { close_dollars?: string } | undefined)?.close_dollars));
          if (p != null && typeof c.end_period_ts === "number") {
            const v = volumes.get(c.end_period_ts);
            out.history.push(v != null ? { t: c.end_period_ts, p, v } : { t: c.end_period_ts, p });
          }
        }
      }
    }
  } else {
    const live = await getJson(`${GAMMA}/markets?limit=100&${outcomes.map((o) => `id=${encodeURIComponent(o.id)}`).join("&")}`);
    if (isRefusal(live.status)) failed = "refused";
    else if (live.status !== 200 || !Array.isArray(live.body)) failed = "silent";
    else {
      const markets = (live.body as Array<Record<string, unknown> | null>).filter((m): m is Record<string, unknown> => m != null && typeof m === "object");
      const byId = new Map(markets.map((m) => [String(m.id), m]));
      const token = new Map<string, string>();
      for (const o of outcomes) {
        const m = byId.get(o.id);
        if (!m) continue;
        apply(o, openOnExchange("polymarket", m), unit(m.bestBid), unit(m.bestAsk), unit(m.lastTradePrice));
        o.closesAt = liveCloseOf("polymarket", m) ?? o.closesAt;
        if (!o.fresh) continue;
        const change = typeof m.oneDayPriceChange === "number" && Number.isFinite(m.oneDayPriceChange) ? m.oneDayPriceChange : null;
        o.change = change != null && Math.abs(change) <= 1 ? change : null;
        let tokens: unknown = m.clobTokenIds;
        try {
          if (typeof tokens === "string") tokens = JSON.parse(tokens);
        } catch {
          tokens = null;
        }
        if (Array.isArray(tokens) && tokens[0]) token.set(o.id, String(tokens[0]));
      }
      const rule = byId.get(lead.id) ?? markets[0];
      out.rules = typeof rule?.description === "string" ? rule.description.replace(/\s+/g, " ").trim().slice(0, 1500) : "";
      if (rule) out.terms = withMarks ? (await shownTerms(sql, "polymarket"))(polymarketTerms(rule), rule) : polymarketTerms(rule);
      const schedule = rule?.feeSchedule as { rate?: number; exponent?: unknown } | undefined;
      const costed = schedule?.exponent == null || Number(schedule.exponent) === 1;
      if (rule?.feesEnabled === true && typeof schedule?.rate === "number" && Number.isFinite(schedule.rate) && schedule.rate > 0 && schedule.rate < 1 && !costed) {
        // The site works a fee as rate × price × (1 − price): the schedule's form only at exponent 1. Any other is not read.
        out.fee = `Polymarket charges a taker fee on this question (listed rate ${(schedule.rate * 100).toFixed(1)}%), but its fee schedule is not the rate × price × (1 − price) kind this site works out, so the figures here charge Polymarket's highest listed rate, 5%, as every after-fees figure on this site does.`;
      } else if (rule?.feesEnabled === true && typeof schedule?.rate === "number" && Number.isFinite(schedule.rate) && schedule.rate > 0 && schedule.rate < 1) {
        out.feeRate = schedule.rate;
        out.fee = `Polymarket charges a taker fee on this question (listed rate ${(schedule.rate * 100).toFixed(1)}%). The stake figures above work it in; the prediction's return uses Polymarket's highest listed rate, as everywhere on this site.`;
      } else if (rule?.feesEnabled === true && !(typeof schedule?.rate === "number" && schedule.rate === 0)) {
        // Fees switched on but no readable rate: unknown, charged at the ceiling (e2e1), and the page says so.
        out.fee = "Polymarket marks this question as charging a fee but its listing gave no readable rate, so the figures here charge Polymarket's highest listed rate, 5%, as every after-fees figure on this site does.";
      } else if (rule) {
        // Fees switched off, or switched on at a listed rate of zero (H100 rental price, December 2026): no fee either way.
        out.fee = "Polymarket lists no trading fee on this question.";
        out.feeRate = 0;
      }
      // Sizes at the best prices, for the outcomes most likely to be looked at. Extra: a failure leaves the listing's quotes.
      const wanted = outcomes.slice(0, 12).map((o) => token.get(o.id)).filter(Boolean) as string[];
      if (wanted.length && timeLeft(deadline) > 2000) {
        const res = await getJson(`${CLOB}/books`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(wanted.map((t) => ({ token_id: t }))) });
        const back = new Map([...token.entries()].map(([oid, t]) => [t, oid]));
        for (const book of res.status === 200 && Array.isArray(res.body) ? (res.body as Array<{ asset_id?: string; bids?: Array<{ price: string; size: string }>; asks?: Array<{ price: string; size: string }> } | null>) : []) {
          if (!book) continue;
          const o = outcomes.find((x) => x.id === back.get(String(book.asset_id ?? "")));
          if (!o || !o.fresh) continue;
          if (o.id === lead.id) {
            const near = nearDollars(parsePolyBook(book));
            if (near) out.near = { ...near, of: lead.outcome };
          }
          const best = (levels: Array<{ price: string; size: string }> | undefined, better: (a: number, b: number) => boolean) => {
            let top: { price: number; size: number | null } | null = null;
            for (const level of Array.isArray(levels) ? levels : []) {
              const price = Number(level?.price);
              if (price > 0 && price < 1 && (!top || better(price, top.price))) top = { price, size: size(level?.size) };
            }
            return top;
          };
          const bid = best(book.bids, (a, b) => a > b);
          const ask = best(book.asks, (a, b) => a < b);
          // A crossed book is not taken over the listing's quote.
          if (bid && ask && bid.price > ask.price) continue;
          if (bid) {
            o.bid = bid.price;
            o.bidSize = bid.size;
          }
          if (ask) {
            o.ask = ask.price;
            o.askSize = ask.size;
          }
          if (o.bid != null && o.ask != null && o.bid > o.ask) o.bid = o.ask = null;
          o.price = quoteOf(o.bid, o.ask, o.price) ?? o.price;
        }
      }
      const leadToken = token.get(lead.id);
      if (leadToken && timeLeft(deadline) > 2000) {
        const hist = await getJson(`${CLOB}/prices-history?market=${encodeURIComponent(leadToken)}&interval=1m&fidelity=720`);
        const points = (hist.body as { history?: unknown } | null)?.history;
        for (const point of Array.isArray(points) ? (points as Array<{ t?: unknown; p?: unknown } | null>) : []) {
          if (point && typeof point.t === "number" && typeof point.p === "number" && point.p > 0 && point.p < 1) out.history.push({ t: point.t, p: point.p });
        }
      }
    }
  }
  if (failed === "refused" || extraRefused) await saveRefusals(sql);
  if (withMarks) await addTerms(sql, out, lead, String(first.event ?? ""), twins.get(lead.id));
  const state = liveState(outcomes);
  out.live = state.live;
  out.stale = state.stale;
  if (out.live) out.at = new Date().toISOString();
  // Every listed outcome has stopped trading on the exchange: the question has closed, whatever its stored closing time.
  if (outcomes.length && outcomes.every((o) => o.closed)) out.closed = true;
  // The exchange's own word beats the stored closing time: Polymarket's end date is an estimate, and a market past it
  // often still trades until it is resolved. An outcome quoted as trading just now means the question is open.
  else if (out.live) out.closed = false;
  const seen = !out.storedAt ? "the last refresh" : out.storedTo ? `between ${out.storedAt} and ${out.storedTo} UTC (each outcome below shows its own time)` : `${out.storedAt} UTC`;
  if (failed === "cooling") out.note = `${venue === "kalshi" ? "Kalshi" : "Polymarket"} refused a request from this site a short while ago, so it is not asked again yet. These are the stored quotes from ${seen}.`;
  else if (failed === "refused") out.note = `${venue === "kalshi" ? "Kalshi" : "Polymarket"} refused the live check, so these are the stored quotes from ${seen}.`;
  else if (failed === "silent") out.note = `${venue === "kalshi" ? "Kalshi" : "Polymarket"} did not answer in time, so these are the stored quotes from ${seen}.`;
  else if (!out.live) out.note = out.closed ? `The exchange no longer lists this question as trading; these are the last stored quotes, from ${seen}.` : `The exchange's answer did not include this question, so these are the stored quotes from ${seen}. It may have closed.`;
  // With live prices the order may have changed.
  if (out.exclusive) out.outcomes.sort((a, b) => (b.price ?? -1) - (a.price ?? -1));
  // Kalshi's shared-city team labels spelled out for display only ("Los Angeles C" -> "Los Angeles Clippers"; betsnext).
  const spell = (t: string) => spellCities(t, first.event_id, first.event);
  out.title = spell(out.title);
  out.historyOf = spell(out.historyOf);
  if (out.near) out.near.of = spell(out.near.of);
  for (const o of out.outcomes) {
    o.outcome = spell(o.outcome);
    o.other = spell(o.other);
  }
  return out;
}

export { kalshiFee };

// Everything about one question on Kalshi or Polymarket, asked of the exchange
// at the moment it is opened: every outcome with its live quote and the size
// standing behind it, the rules it settles on, a month of the leader's price,
// and the same bet's price on the other exchange where it is listed there too.
import { kalshiFee, quoteOf } from "@/lib/bets";
import type { Sql } from "@/lib/db";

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
  elsewhere: { venue: string; bid: number | null; ask: number | null; url: string } | null;
  /** True when the exchange's live answer included this outcome, so its quote is of this moment and not the stored one. */
  fresh?: boolean;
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
  /** The leading outcome's price over the last thirty days, oldest first, and whose it is. */
  history: Array<{ t: number; p: number }>;
  historyOf: string;
  /** The exchange's trading fee in plain words, and the rate for this question when it publishes one. */
  fee: string;
  feeRate: number | null;
  /** True when the exchange answered now; false leaves the stored quotes, with their time. */
  live: boolean;
  at: string;
  note: string;
};

const unit = (x: unknown) => {
  const v = typeof x === "string" ? Number(x) : typeof x === "number" ? x : NaN;
  return Number.isFinite(v) && v >= 0 && v <= 1 ? v : null;
};
const size = (x: unknown) => {
  const v = typeof x === "string" ? Number(x) : typeof x === "number" ? x : NaN;
  return Number.isFinite(v) && v > 0 ? v : null;
};
async function getJson(url: string, init?: RequestInit): Promise<{ status: number; body: unknown }> {
  const res = await fetch(url, { ...init, headers: { Accept: "application/json", "User-Agent": "PulseDesk/1.0", ...(init?.headers ?? {}) }, signal: AbortSignal.timeout(12000) });
  return { status: res.status, body: res.ok ? await res.json() : null };
}

export async function betDetail(sql: Sql, venueIn: string, key: string): Promise<BetDetail | null> {
  const venue = venueIn === "polymarket" ? "polymarket" : "kalshi";
  const id = key.slice(2, 122);
  const field = key.startsWith("e:");
  type Row = { id: string; event_id: string; event: string; outcome: string; other: string; category: string; price: number | null; bid: number | null; ask: number | null; change_day: number | null; volume_day: number; closes_at: string | null; url: string; exclusive: boolean; match_key: string; seen: string | null };
  const cols = `id, event_id, event, outcome, other, category, price, bid, ask, change_day, volume_day, closes_at, url, exclusive, match_key, to_char(seen_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') as seen`;
  const rows = (await sql.query(`select ${cols} from bets where venue = $1 and ${field ? "event_id" : "id"} = $2 order by price desc nulls last limit 60`, [venue, id])) as unknown as Row[];
  if (!rows.length) return null;
  const [{ n: total }] = (await sql.query(`select count(*)::int as n from bets where venue = $1 and ${field ? "event_id" : "id"} = $2`, [venue, id])) as unknown as Array<{ n: number }>;
  const first = rows[0];
  const outcomes: DetailOutcome[] = rows.map((row) => ({ id: row.id, outcome: row.outcome, other: row.other ?? "", price: row.price, bid: row.bid, ask: row.ask, askSize: null, bidSize: null, change: row.change_day, volumeDay: Number(row.volume_day) || 0, elsewhere: null }));
  const out: BetDetail = {
    venue,
    title: field || first.other ? first.event : first.outcome === first.event || first.outcome.startsWith(first.event) ? first.outcome : `${first.event}: ${first.outcome}`,
    category: first.category ?? "",
    closesAt: first.closes_at == null ? null : new Date(first.closes_at).toISOString(),
    url: first.url ?? "",
    // The list gathers bets under one key only when it has judged them a one-winner field, so the key says so.
    exclusive: field && rows.length > 1,
    outcomes,
    total: Number(total) || rows.length,
    rules: "",
    history: [],
    historyOf: "",
    fee: venue === "kalshi" ? "Kalshi's standard fee is about 7 cents on the dollar of price times one less price, per contract: most at 50 cents (1.75 cents), least near 0 or 100." : "Polymarket charges no fee on most questions and a taker fee on some.",
    feeRate: null,
    live: false,
    at: first.seen ?? "",
    note: "",
  };

  // The same bets on the other exchange, by the strict key. A key held twice over there cannot say which is meant.
  const keys = rows.map((row) => row.match_key).filter(Boolean);
  if (keys.length) {
    const others = (await sql.query(`select venue, match_key, bid, ask, url, count(*) over (partition by match_key) as same from bets where venue <> $1 and match_key = any($2::text[]) and (closes_at is null or closes_at > now())`, [venue, keys])) as unknown as Array<{ venue: string; match_key: string; bid: number | null; ask: number | null; url: string; same: number }>;
    const byKey = new Map(others.filter((o) => Number(o.same) === 1).map((o) => [o.match_key, o]));
    rows.forEach((row, k) => {
      const hit = row.match_key ? byKey.get(row.match_key) : undefined;
      if (hit) outcomes[k].elsewhere = { venue: hit.venue, bid: hit.bid, ask: hit.ask, url: hit.url ?? "" };
    });
  }

  const now = Math.floor(Date.now() / 1000);
  const from = now - 30 * 86400;
  const lead = outcomes.find((o) => o.price != null) ?? outcomes[0];
  out.historyOf = out.exclusive || lead.other ? lead.outcome : "Yes";
  try {
    if (venue === "kalshi") {
      const live = await getJson(`${KALSHI}/markets?limit=100&tickers=${outcomes.map((o) => encodeURIComponent(o.id)).join(",")}`);
      if (live.status === 429 || live.status === 403) throw new Error("refused");
      const markets = (live.body as { markets?: Array<Record<string, unknown>> } | null)?.markets ?? [];
      const byId = new Map(markets.map((m) => [String(m.ticker), m]));
      for (const o of outcomes) {
        const m = byId.get(o.id);
        if (!m) continue;
        o.fresh = true;
        const bid = unit(m.yes_bid_dollars);
        const ask = unit(m.yes_ask_dollars);
        o.bid = bid != null && bid > 0 ? bid : null;
        o.ask = ask != null && ask < 1 ? ask : null;
        o.price = quoteOf(bid, ask, unit(m.last_price_dollars)) ?? o.price;
        o.bidSize = o.bid != null ? size(m.yes_bid_size_fp) : null;
        o.askSize = o.ask != null ? size(m.yes_ask_size_fp) : null;
        const before = quoteOf(unit(m.previous_yes_bid_dollars), unit(m.previous_yes_ask_dollars), null);
        if (o.price != null && before != null) o.change = o.price - before;
      }
      const rule = byId.get(lead.id) ?? markets[0];
      out.rules = [rule?.rules_primary, rule?.rules_secondary].filter((x) => typeof x === "string" && x).join(" ").slice(0, 1500);
      out.live = markets.length > 0;
      const series = String(first.event_id).split("-")[0];
      const candles = await getJson(`${KALSHI}/series/${encodeURIComponent(series)}/markets/${encodeURIComponent(lead.id)}/candlesticks?start_ts=${from}&end_ts=${now}&period_interval=1440`);
      for (const c of (candles.body as { candlesticks?: Array<Record<string, { close_dollars?: string } | number>> } | null)?.candlesticks ?? []) {
        const bid = unit((c.yes_bid as { close_dollars?: string })?.close_dollars);
        const ask = unit((c.yes_ask as { close_dollars?: string })?.close_dollars);
        const p = quoteOf(bid, ask, unit((c.price as { close_dollars?: string })?.close_dollars));
        if (p != null && typeof c.end_period_ts === "number") out.history.push({ t: c.end_period_ts, p });
      }
    } else {
      const live = await getJson(`${GAMMA}/markets?limit=100&${outcomes.map((o) => `id=${encodeURIComponent(o.id)}`).join("&")}`);
      if (live.status === 429 || live.status === 403) throw new Error("refused");
      const markets = Array.isArray(live.body) ? (live.body as Array<Record<string, unknown>>) : [];
      const byId = new Map(markets.map((m) => [String(m.id), m]));
      const token = new Map<string, string>();
      for (const o of outcomes) {
        const m = byId.get(o.id);
        if (!m) continue;
        o.fresh = true;
        const bid = unit(m.bestBid);
        const ask = unit(m.bestAsk);
        o.bid = bid != null && bid > 0 ? bid : null;
        o.ask = ask != null && ask < 1 ? ask : null;
        o.price = quoteOf(bid, ask, unit(m.lastTradePrice)) ?? o.price;
        const change = typeof m.oneDayPriceChange === "number" ? m.oneDayPriceChange : null;
        if (change != null && Math.abs(change) <= 1) o.change = change;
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
      const schedule = rule?.feeSchedule as { rate?: number } | undefined;
      if (rule?.feesEnabled === true && typeof schedule?.rate === "number") {
        out.feeRate = schedule.rate;
        out.fee = `Polymarket charges a taker fee on this question (listed rate ${(schedule.rate * 100).toFixed(1)}%). It is not included in the figures here, so the real result is a little worse.`;
      } else if (rule) out.fee = "Polymarket lists no trading fee on this question.";
      out.live = markets.length > 0;
      // Sizes at the best prices, for the outcomes most likely to be looked at.
      const wanted = outcomes.slice(0, 12).map((o) => token.get(o.id)).filter(Boolean) as string[];
      if (wanted.length) {
        const res = await getJson(`${CLOB}/books`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(wanted.map((t) => ({ token_id: t }))) }).catch(() => null);
        const back = new Map([...token.entries()].map(([oid, t]) => [t, oid]));
        for (const book of Array.isArray(res?.body) ? (res.body as Array<{ asset_id?: string; bids?: Array<{ price: string; size: string }>; asks?: Array<{ price: string; size: string }> }>) : []) {
          const o = outcomes.find((x) => x.id === back.get(String(book.asset_id ?? "")));
          if (!o) continue;
          const best = (levels: Array<{ price: string; size: string }> | undefined, better: (a: number, b: number) => boolean) => {
            let top: { price: number; size: number | null } | null = null;
            for (const level of levels ?? []) {
              const price = Number(level.price);
              if (price > 0 && price < 1 && (!top || better(price, top.price))) top = { price, size: size(level.size) };
            }
            return top;
          };
          const bid = best(book.bids, (a, b) => a > b);
          const ask = best(book.asks, (a, b) => a < b);
          if (bid) {
            o.bid = bid.price;
            o.bidSize = bid.size;
          }
          if (ask) {
            o.ask = ask.price;
            o.askSize = ask.size;
          }
          o.price = quoteOf(o.bid, o.ask, o.price) ?? o.price;
        }
      }
      const leadToken = token.get(lead.id);
      if (leadToken) {
        const hist = await getJson(`${CLOB}/prices-history?market=${leadToken}&interval=1m&fidelity=720`);
        for (const point of (hist.body as { history?: Array<{ t: number; p: number }> } | null)?.history ?? []) if (point.p > 0 && point.p < 1) out.history.push({ t: point.t, p: point.p });
      }
    }
    if (out.live) out.at = new Date().toISOString();
  } catch (error) {
    out.note = error instanceof Error && error.message === "refused" ? "The exchange refused the live check, so these are the stored quotes." : "The exchange did not answer, so these are the stored quotes.";
  }
  // With live prices the order may have changed.
  if (out.exclusive) out.outcomes.sort((a, b) => (b.price ?? -1) - (a.price ?? -1));
  return out;
}

export { kalshiFee };

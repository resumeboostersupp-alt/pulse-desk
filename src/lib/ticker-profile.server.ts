// One stock's listing profile and its past events, for the ticker header, the key-stats grid, the related tickers and
// the chart's event markers. No host is read here: every figure comes from a store another reader already writes
// (the cheap universe file built from Nasdaq's screener, the halts collector's estimates rows, the House reports in
// congress_trades, the unusual-options day aggregates in kv). Each part fails on its own and says so in `notes`.
import type { Sql } from "./db.ts";

/** Nasdaq's sector words (cheap-universe-data.ts) to the SPDR sector fund (the same map as drivers.ts SECTOR_FUND). */
const SECTOR_FUND: Readonly<Record<string, string>> = {
  Technology: "XLK",
  "Health Care": "XLV",
  Finance: "XLF",
  Energy: "XLE",
  Industrials: "XLI",
  "Consumer Discretionary": "XLY",
  "Consumer Staples": "XLP",
  Utilities: "XLU",
  "Real Estate": "XLRE",
  Telecommunications: "XLC",
  "Basic Materials": "XLB",
};

export type Peer = { symbol: string; name: string; cap: number };
export type TickerEvent = { day: string; kind: "halt" | "house-buy" | "house-sell" | "unusual-options"; text: string };

export type TickerProfile = {
  symbol: string;
  sector: string | null;
  industry: string | null;
  /** Market value in dollars when the universe file was built (Nasdaq's screener), with that date. */
  cap: number | null;
  capAt: string | null;
  /** The last sale Nasdaq listed on that day, so the page can move the value with the price since. */
  capLast: number | null;
  sectorFund: string | null;
  peers: Peer[];
  /** Peers drawn from the same industry ("industry") or, with too few there, the same sector ("sector"). */
  peersFrom: "industry" | "sector" | null;
  events: TickerEvent[];
  notes: string[];
};

export const PEERS = 6;
export const EVENT_DAYS = 730;

/** Same-industry stocks by market value, largest first; topped up from the same sector when the industry has under 3. Pure. */
export function peersOf(symbol: string, markets: ReadonlyArray<{ s: string; n: string; sec: string; ind: string; cap: number }>, n = PEERS): { peers: Peer[]; from: "industry" | "sector" | null } {
  const s = symbol.toUpperCase();
  const me = markets.find((m) => m.s.toUpperCase() === s);
  if (!me) return { peers: [], from: null };
  const pick = (f: (m: (typeof markets)[number]) => boolean) =>
    markets
      .filter((m) => m.s.toUpperCase() !== s && f(m) && m.cap > 0)
      .sort((a, b) => b.cap - a.cap || a.s.localeCompare(b.s))
      .slice(0, n)
      .map((m) => ({ symbol: m.s, name: m.n, cap: m.cap * 1e6 }));
  const ind = me.ind ? pick((m) => m.ind === me.ind) : [];
  if (ind.length >= 3) return { peers: ind, from: "industry" };
  const sec = me.sec ? pick((m) => m.sec === me.sec) : [];
  return sec.length ? { peers: sec, from: "sector" } : { peers: ind, from: ind.length ? "industry" : null };
}

const dayOf = (x: unknown): string | null => {
  if (x instanceof Date) return Number.isFinite(x.getTime()) ? x.toISOString().slice(0, 10) : null;
  const s = String(x ?? "");
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
};

export async function loadTickerProfileFrom(sql: Sql | null, symbolIn: string, now = Date.now()): Promise<TickerProfile> {
  const symbol = String(symbolIn ?? "").trim().toUpperCase().slice(0, 12);
  const notes: string[] = [];
  const out: TickerProfile = { symbol, sector: null, industry: null, cap: null, capAt: null, capLast: null, sectorFund: null, peers: [], peersFrom: null, events: [], notes };
  try {
    const { cheapUniverse } = await import("./cheap-universe-data.ts");
    const me = cheapUniverse.markets.find((m) => m.s.toUpperCase() === symbol);
    if (me) {
      out.sector = me.sec || null;
      out.industry = me.ind || null;
      out.cap = me.cap > 0 ? me.cap * 1e6 : null;
      out.capAt = cheapUniverse.builtAt.slice(0, 10);
      out.capLast = me.last > 0 ? me.last : null;
      out.sectorFund = (me.sec && SECTOR_FUND[me.sec]) || null;
      const p = peersOf(symbol, cheapUniverse.markets);
      out.peers = p.peers;
      out.peersFrom = p.from;
    }
  } catch {
    notes.push("The stock list with sectors did not load.");
  }
  if (!sql) return out;
  const since = new Date(now - EVENT_DAYS * 86400_000).toISOString().slice(0, 10);
  const subject = symbol.replace(/[./ ]/g, "-");
  const tasks: Array<Promise<void>> = [
    (async () => {
      const rows = await sql<{ slot: string }>`select slot from estimates where kind = 'halt' and upper(subject) in (${symbol}, ${subject}) and slot >= ${since} order by slot limit 200`;
      for (const r of rows) {
        const day = dayOf(r.slot);
        if (day) out.events.push({ day, kind: "halt", text: "Trading halt (Nasdaq's halt list)" });
      }
    })().catch(() => void notes.push("Halts were not read.")),
    (async () => {
      const rows = await sql<{ tx: string; tx_date: unknown; filing_date: unknown; filer: string; amount: string }>`
        select tx, tx_date, filing_date, filer, amount from congress_trades
        where upper(ticker) = ${symbol} and tx in ('buy', 'sell', 'partial sale') and filing_date >= ${since}::date order by filing_date limit 200`;
      for (const r of rows) {
        const day = dayOf(r.tx_date) ?? dayOf(r.filing_date);
        if (!day) continue;
        const buy = r.tx === "buy";
        out.events.push({ day, kind: buy ? "house-buy" : "house-sell", text: `House member ${buy ? "bought" : "sold"} (${String(r.filer).slice(0, 40)}, ${String(r.amount).slice(0, 30)}; disclosed ${dayOf(r.filing_date) ?? "–"})` });
      }
    })().catch(() => void notes.push("House trades were not read.")),
    (async () => {
      const rows = await sql<{ key: string }>`select key from kv where key like 'options-unusual-day:%' and key >= ${`options-unusual-day:${since}`} and value->'rows' @> ${JSON.stringify([{ symbol }])}::jsonb order by key limit 200`;
      for (const r of rows) {
        const day = dayOf(r.key.slice("options-unusual-day:".length));
        if (day) out.events.push({ day, kind: "unusual-options", text: "Unusual options activity (the site's options reader)" });
      }
    })().catch(() => void notes.push("Unusual options days were not read.")),
  ];
  await Promise.all(tasks);
  out.events.sort((a, b) => a.day.localeCompare(b.day) || a.kind.localeCompare(b.kind));
  return out;
}

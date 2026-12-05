// Polymarket's busiest open markets with a week of price history and their open interest, for the Bets tab. Three
// public hosts, no key (the existing polymarket-book.ts and polymarket-flow.ts read single questions; this file adds
// a standing list):
//  - gamma-api.polymarket.com/events?active=true&closed=false&order=volume24hr&ascending=false&limit=N: the events
//    that traded most in the last day, each with its markets (question, outcome token ids, condition id);
//  - clob.polymarket.com/prices-history?market=<yes token>&interval=1w&fidelity=60: hourly prices, {history:[{t,p}]};
//  - data-api.polymarket.com/v2/oi?condition=<condition id>: open interest in dollars, {data:[{condition_id,value}]}.
//    (The parameter is "condition"; "market" answers 400. Checked 2026-12-05.)
// The site does not yet grade Polymarket against outcomes; the history is shown as a fact only.

export const PM_GAMMA = "https://gamma-api.polymarket.com";
export const PM_CLOB = "https://clob.polymarket.com";
export const PM_DATA = "https://data-api.polymarket.com/v2";
export const PM_EVENTS = 6;

export const pmEventsUrl = (n = PM_EVENTS) => `${PM_GAMMA}/events?active=true&closed=false&order=volume24hr&ascending=false&limit=${n}`;
export const pmHistoryUrl = (token: string) => `${PM_CLOB}/prices-history?market=${encodeURIComponent(token)}&interval=1w&fidelity=60`;
export const pmOiUrl = (condition: string) => `${PM_DATA}/oi?condition=${encodeURIComponent(condition)}`;

export type PmPick = { event: string; question: string; slug: string | null; yesToken: string; condition: string | null; volume24h: number | null; price: number | null };
export type PmHistory = { now: number | null; weekAgo: number | null; low: number | null; high: number | null; points: number; /** Up to 42 prices, oldest first, every fourth hour. */ spark: number[] };
export type PmRow = PmPick & { history: PmHistory | null; openInterest: number | null };

const n = (x: unknown): number | null => {
  const v = typeof x === "string" ? Number(x) : x;
  return typeof v === "number" && Number.isFinite(v) ? v : null;
};
const arr = (x: unknown): unknown[] => {
  if (Array.isArray(x)) return x;
  if (typeof x === "string") {
    try {
      const v = JSON.parse(x);
      return Array.isArray(v) ? v : [];
    } catch {
      return [];
    }
  }
  return [];
};

/** The busiest events: for each, the market that traded most, with its first ("Yes") outcome token. Pure. */
export function parsePmEvents(json: unknown): PmPick[] {
  if (!Array.isArray(json)) return [];
  const out: PmPick[] = [];
  for (const e of json as Array<Record<string, unknown>>) {
    const markets = (Array.isArray(e?.markets) ? (e.markets as Array<Record<string, unknown>>) : []).filter((m) => m && m.closed !== true && arr(m.clobTokenIds).length >= 1);
    if (!markets.length) continue;
    const m = markets.reduce((a, b) => ((n(b.volume24hr) ?? 0) > (n(a.volume24hr) ?? 0) ? b : a));
    const token = String(arr(m.clobTokenIds)[0]);
    if (!/^\d{6,}$/.test(token)) continue;
    const prices = arr(m.outcomePrices).map(n);
    out.push({
      event: typeof e.title === "string" ? e.title : "",
      question: typeof m.question === "string" ? m.question : typeof e.title === "string" ? e.title : "",
      slug: typeof e.slug === "string" ? e.slug : null,
      yesToken: token,
      condition: typeof m.conditionId === "string" && /^0x[0-9a-fA-F]{64}$/.test(m.conditionId) ? m.conditionId : null,
      volume24h: n(e.volume24hr) ?? n(m.volume24hr),
      price: prices[0] ?? null,
    });
  }
  return out;
}

/** prices-history {history:[{t (seconds), p}]}: now, a week ago (first point), low, high and a small spark line. Pure. */
export function parsePmHistory(json: unknown): PmHistory | null {
  const h = (json as { history?: unknown } | null)?.history;
  if (!Array.isArray(h)) return null;
  const pts = (h as Array<Record<string, unknown>>).filter((x) => n(x?.t) != null && n(x?.p) != null && (x.p as number) >= 0 && (x.p as number) <= 1).sort((a, b) => (a.t as number) - (b.t as number)).map((x) => x.p as number);
  if (!pts.length) return null;
  return { now: pts[pts.length - 1], weekAgo: pts[0], low: Math.min(...pts), high: Math.max(...pts), points: pts.length, spark: pts.filter((_, i) => i % 4 === 0 || i === pts.length - 1).slice(-42) };
}

/** /v2/oi {data:[{condition_id, value}]}: dollars. Pure. */
export function parsePmOi(json: unknown, condition: string): number | null {
  const d = (json as { data?: unknown } | null)?.data;
  const rows = Array.isArray(d) ? (d as Array<Record<string, unknown>>) : Array.isArray(json) ? (json as Array<Record<string, unknown>>) : [];
  const row = rows.find((r) => String(r?.condition_id ?? r?.market ?? "").toLowerCase() === condition.toLowerCase()) ?? (rows.length === 1 ? rows[0] : undefined);
  const v = n(row?.value);
  return v != null && v >= 0 ? v : null;
}

export const pmEventUrl = (slug: string | null) => (slug ? `https://polymarket.com/event/${encodeURIComponent(slug)}` : "https://polymarket.com");

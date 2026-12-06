// The News tab grouped by ticker or market, with the price move since each headline was published where a quote
// exists. Pure helpers (tests use fixtures). A move after a headline is not evidence the headline caused it: the
// headlines are not checked, and nothing here is scored or used as a signal.

export const HEADLINE_ONLY = "Headline only — not checked. A price move after it is shown for reading; it does not mean the story caused it.";

/** Market words a headline may name, and the quote that stands for that market (Yahoo symbols). Order matters. */
export const MARKET_WORDS: Array<[string, RegExp, string]> = [
  ["CL=F", /\b(oil prices?|crude|opec|brent|wti)\b/i, "Crude oil futures"],
  ["GC=F", /\bgold\b/i, "Gold futures"],
  ["BTC-USD", /\b(bitcoin|btc)\b/i, "Bitcoin"],
  ["ETH-USD", /\b(ether|ethereum)\b/i, "Ether"],
  ["^TNX", /\b(treasury yields?|bond yields?|10-year yield)\b/i, "10-year Treasury yield"],
  ["DX-Y.NYB", /\b(the dollar|us dollar|dollar index|greenback)\b/i, "US dollar index"],
  ["^GSPC", /\b(s&p 500|s&p|wall street|stock market|stocks)\b/i, "S&P 500"],
];

export type NewsLike = { title: string; url: string; outlet: string; via: string; date: string | null; symbols: string[] };
export type TickerGroup<T extends NewsLike> = { key: string; label: string; kind: "company" | "market"; items: T[] };

/**
 * Headlines grouped by the listed company they name, else by the first market word in the title. A headline that
 * names neither is left out of these groups (it stays in the topic list). Groups with the most headlines first.
 */
export function groupByTicker<T extends NewsLike>(items: T[]): Array<TickerGroup<T>> {
  const by = new Map<string, TickerGroup<T>>();
  const put = (key: string, label: string, kind: "company" | "market", item: T) => {
    const g = by.get(key) ?? { key, label, kind, items: [] };
    if (!g.items.some((x) => x.url === item.url)) g.items.push(item);
    by.set(key, g);
  };
  for (const item of items) {
    if (item.symbols.length) {
      for (const s of item.symbols) put(s, s, "company", item);
      continue;
    }
    const m = MARKET_WORDS.find(([, re]) => re.test(item.title));
    if (m) put(m[0], m[2], "market", item);
  }
  return [...by.values()].sort((a, b) => b.items.length - a.items.length || a.key.localeCompare(b.key));
}

export type Bar = { t: number; c: number };

/** Yahoo chart JSON as bars (seconds, close), oldest first; gaps (null closes) dropped. */
export function parseChartBars(json: unknown): Bar[] {
  const r = (json as { chart?: { result?: Array<{ timestamp?: unknown; indicators?: { quote?: Array<{ close?: unknown }> } }> } })?.chart?.result?.[0];
  const ts = Array.isArray(r?.timestamp) ? (r!.timestamp as unknown[]) : [];
  const cs = Array.isArray(r?.indicators?.quote?.[0]?.close) ? (r!.indicators!.quote![0].close as unknown[]) : [];
  const out: Bar[] = [];
  for (let i = 0; i < ts.length; i++) {
    const t = ts[i];
    const c = cs[i];
    if (typeof t === "number" && Number.isFinite(t) && typeof c === "number" && Number.isFinite(c) && c > 0) out.push({ t, c });
  }
  return out.sort((a, b) => a.t - b.t);
}

export type MoveSince = { from: number; fromAt: string; last: number; lastAt: string; pct: number };

/**
 * The move from the last bar at or before publication to the latest bar. Null when the headline has no time, came
 * before the bars begin, or no bar follows it (nothing has traded since).
 */
export function moveSince(bars: Bar[], published: string | null): MoveSince | null {
  if (!published || !bars.length) return null;
  const pub = Date.parse(published) / 1000;
  if (!Number.isFinite(pub) || pub < bars[0].t) return null;
  let i = -1;
  for (let k = 0; k < bars.length; k++) if (bars[k].t <= pub) i = k;
  if (i < 0) return null;
  const a = bars[i];
  const b = bars[bars.length - 1];
  if (b.t <= a.t) return null;
  return { from: a.c, fromAt: new Date(a.t * 1000).toISOString(), last: b.c, lastAt: new Date(b.t * 1000).toISOString(), pct: Math.round((b.c / a.c - 1) * 10000) / 100 };
}

/** The symbols worth a quote: the groups with the most headlines first, at most `max`. */
export function quoteSymbols<T extends NewsLike>(groups: Array<TickerGroup<T>>, max = 10): string[] {
  return groups.slice(0, max).map((g) => g.key).filter((k) => /^[A-Z0-9^=.\-]{1,12}$/.test(k));
}

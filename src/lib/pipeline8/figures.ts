// pipeline8: pipeline7's nightly end-to-end check, extended to the tabs it did not cover: Weather, Politics, Sports,
// Macro and Economy, Crypto, Currencies, Futures and Commodities, and the graded move of each call the site records.
// Each builder takes the row a tab shows (its kept feed or section, or its own loader's answer) and works the figure
// out again: from the series kept beside it, from the rows it was built from, or from a second source of the same
// figure on the same date. The arithmetic here is written separately and imports none of the tabs' own functions.
// Units differ inside a tab (percent, points, prices), so every figure carries its own tolerance. Pure.
import type { Subject } from "../reconcile/reconcile.ts";

export type Tol = { rel?: number; abs?: number };
type Obj = Record<string, any>;

const ok = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const n = (x: unknown): number | null => (x == null || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
const list = (x: unknown): Obj[] => (Array.isArray(x) ? (x as Obj[]) : []);

/** One shown figure beside its recompute; null when either side is not there (nothing to compare is not a difference). */
export function fig(subject: string, day: string | null | undefined, tab: string, shown: unknown, again: number | null | undefined, by: string, tol: Tol): Subject | null {
  if (!ok(shown) || !ok(again)) return null;
  return { subject, day: day ?? null, copies: [{ where: tab, value: shown }, { where: by, value: again }], tol };
}
const keep = (xs: Array<Subject | null>): Subject[] => xs.filter((x): x is Subject => x != null);
const change = (a: unknown, b: unknown): number | null => (ok(a) && ok(b) && b !== 0 ? a / b - 1 : null);
const times = (x: number | null, k: number): number | null => (x == null ? null : x * k);
const minus = (a: unknown, b: unknown): number | null => (ok(a) && ok(b) ? a - b : null);

// ---------------------------------------------------------------- Weather

/** The chance a normal reading falls between two points, by Simpson's rule on the density (no error function shared with events.ts). */
export function normalBetween(lo: number, hi: number, mean: number, sd: number): number {
  const a = Math.max(lo, mean - 9 * sd);
  const b = Math.min(hi, mean + 9 * sd);
  if (!(b > a)) return 0;
  const m = 2000;
  const h = (b - a) / m;
  const f = (x: number) => Math.exp(-0.5 * ((x - mean) / sd) ** 2);
  let s = f(a) + f(b);
  for (let i = 1; i < m; i++) s += (i % 2 ? 4 : 2) * f(a + i * h);
  return (s * h) / 3 / (sd * Math.sqrt(2 * Math.PI));
}

/** A contract's readings: whole degrees, so each end reaches half a degree out. */
function ends(k: { type?: string | null; floor?: number | null; cap?: number | null } | null | undefined): [number, number] | null {
  const f = k?.floor;
  const c = k?.cap;
  switch (k?.type) {
    case "greater": return ok(f) ? [f + 0.5, Infinity] : null;
    case "greater_or_equal": return ok(f) ? [f - 0.5, Infinity] : null;
    case "less": return ok(c) ? [-Infinity, c - 0.5] : null;
    case "less_or_equal": return ok(c) ? [-Infinity, c + 0.5] : null;
    case "between": return ok(f) && ok(c) ? [f - 0.5, c + 0.5] : null;
    default: return null;
  }
}

/** The day-ahead blur used where a station has no bias record yet (events.ts DAY_AHEAD_SPREAD). */
const RAW_SPREAD = 2.5;

export function weatherFigures(cities: unknown): Subject[] {
  const out: Array<Subject | null> = [];
  for (const c of list(cities)) {
    for (const d of list(c.days)) {
      const name = `${c.place} ${c.kind} ${d.day}`;
      const corrected = ok(c.shift) && ok(c.spread) && c.spread > 0;
      if (corrected) out.push(fig(`${name} our centre`, d.day, "Weather", d.center, ok(d.ensemble) ? d.ensemble + c.shift : null, "the models' average plus the station's shift", { abs: 0.06 }));
      const mean = corrected ? d.center : d.ensemble;
      const sd = corrected ? c.spread : RAW_SPREAD;
      if (!ok(mean)) continue;
      for (const r of list(d.rows)) {
        const e = ends(r.strike);
        if (e) out.push(fig(`${name}: ${r.label}`, d.day, "Weather", r.ours, normalBetween(e[0], e[1], mean, sd), "the centre and spread shown beside it", { abs: 0.005 }));
      }
    }
  }
  return keep(out);
}

// ---------------------------------------------------------------- Politics

export type PollRead = { type: string; subject: string; pollster: string; end: string; answers: Array<{ choice?: string; pct?: number }>; firstSeen: number };
export type PollDay = { day: string; type: string; subject: string; choice: string; pct: number; polls: number; newest: string; oldest: string; readAt: number };

/**
 * A stored day's polling average from the polls themselves (poll_reads): those held by that read, inside the average's
 * own dates, the newest per pollster. Compared only when as many polls are found as the average says it used: a poll
 * list trimmed another way since is not the same figure.
 */
export function pollFigures(days: readonly PollDay[], reads: readonly PollRead[]): Subject[] {
  return keep(days.map((d) => {
    const newest = new Map<string, { end: string; pct: number }>();
    for (const p of reads) {
      if (p.type !== d.type || p.subject !== d.subject || p.end < d.oldest || p.end > d.newest || p.firstSeen > d.readAt + 1000) continue;
      const a = p.answers.find((x) => x?.choice === d.choice)?.pct;
      const had = newest.get(p.pollster);
      // One pollster, one end date, two groups of people asked: which one the average used is not stored.
      if (ok(a) && had && p.end === had.end && a !== had.pct) return null;
      if (ok(a) && (!had || p.end > had.end)) newest.set(p.pollster, { end: p.end, pct: a });
    }
    if (newest.size !== d.polls) return null;
    let sum = 0;
    for (const x of newest.values()) sum += x.pct;
    return fig(`${d.subject || d.type} ${d.choice}, polling average`, d.day, "Politics", d.pct, sum / newest.size, `${d.polls} stored polls`, { abs: 0.011 });
  }));
}

/** A listed answer's chance as the Politics tab gives it, against its stored bid and ask (the middle, when 10 cents wide or less) or last price. */
export function boardFigures(shown: ReadonlyArray<{ event: string; outcome: string; p: number; at?: string | null }>, stored: ReadonlyMap<string, { price: unknown; bid: unknown; ask: unknown }>): Subject[] {
  return keep(shown.map((s) => {
    const r = stored.get(`${s.event}|${s.outcome}`);
    if (!r) return null;
    const b = n(r.bid);
    const a = n(r.ask);
    const again = b != null && a != null && a > 0 && a >= b && a - b <= 0.1 ? b + (a - b) / 2 : n(r.price);
    return fig(`${s.event}: ${s.outcome}`, s.at?.slice(0, 10), "Politics", s.p, again, "the stored bid and ask", { abs: 0.002 });
  }));
}

// ---------------------------------------------------------------- Sports

type FavGame = { id: string; day: string; kalshi: number | null; polymarket: number | null };
type FavScoreLite = { n?: number; favourites?: number; favouriteWon?: number; brier?: number | null; logLoss?: number | null; bands?: Array<{ from: number; n: number; said: number | null; won: number | null }> };

/** The NHL favourites' record shown on Sports, counted again from the locked prices and the final scores. */
export function sportsFigures(tally: { graded?: number; homeWon?: number; kalshi?: FavScoreLite; polymarket?: FavScoreLite } | null, rows: Readonly<Record<string, FavGame>>, finals: Readonly<Record<string, { home: number; away: number }>>): Subject[] {
  if (!tally) return [];
  const games = Object.values(rows).filter((r) => finals[r.id] && finals[r.id].home !== finals[r.id].away).map((r) => ({ ...r, homeWon: finals[r.id].home > finals[r.id].away }));
  const day = games.map((g) => g.day).sort().at(-1) ?? null;
  const by = `${games.length} stored finals`;
  const out: Array<Subject | null> = [
    fig("NHL games graded", day, "Sports", tally.graded, games.length, by, { abs: 0 }),
    fig("NHL home sides that won", day, "Sports", tally.homeWon, games.filter((g) => g.homeWon).length, by, { abs: 0 }),
  ];
  for (const venue of ["kalshi", "polymarket"] as const) {
    const t = tally[venue];
    const priced = games.filter((g) => ok(g[venue])).map((g) => ({ p: g[venue] as number, y: g.homeWon ? 1 : 0 }));
    if (!t || !priced.length) continue;
    const fav = priced.filter((x) => x.p !== 0.5).map((x) => (x.p > 0.5 ? { p: x.p, won: x.y } : { p: 1 - x.p, won: 1 - x.y }));
    const name = venue === "kalshi" ? "Kalshi" : "Polymarket";
    const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
    out.push(
      fig(`${name} favourites that won`, day, "Sports", t.favouriteWon, fav.filter((x) => x.won === 1).length, by, { abs: 0 }),
      fig(`${name} miss score (Brier)`, day, "Sports", t.brier, avg(priced.map((x) => (x.p - x.y) * (x.p - x.y))), by, { abs: 1e-6 }),
      fig(`${name} log loss`, day, "Sports", t.logLoss, avg(priced.map((x) => -Math.log(Math.min(0.999, Math.max(0.001, x.y ? x.p : 1 - x.p))))), by, { abs: 1e-6 }),
    );
    for (const b of t.bands ?? []) {
      // Whole cents, so a 60-cent favourite belongs to 60 to 70 whatever its floating point.
      const lo = Math.round(b.from * 100);
      const inBand = fav.filter((x) => { const c = Math.round(x.p * 1e4) / 100; return c >= lo && (c < lo + 10 || (lo === 90 && c <= 100)); });
      out.push(fig(`${name} favourites at ${lo} to ${lo + 10}%`, day, "Sports", b.n, inBand.length, by, { abs: 0 }));
      if (b.n) out.push(fig(`${name} favourites at ${lo} to ${lo + 10}%: share won`, day, "Sports", b.won, avg(inBand.map((x) => x.won)), by, { abs: 1e-6 }));
    }
  }
  return keep(out);
}

// ---------------------------------------------------------------- Macro and Economy

export type MacroRows = {
  /** feed:macro-tsy-curve */ curve?: Obj | null;
  /** macro-readings rows (FRED) */ fred?: Obj[] | null;
  /** feed:census-currentdata */ census?: unknown;
  /** feed:sweep-bls-extras */ bls?: unknown;
  /** feed:fed-path */ fedPath?: Obj | null;
  /** feed:sweep2-umich */ umich?: Obj | null;
  /** feed:oecd-macro */ oecd?: Obj | null;
  /** macro-extra:claims */ claims?: Obj | null;
  /** feed:eia-weekly */ eia?: unknown;
  /** market-wide:ofr-fsi */ fsi?: Obj | null;
  /** The banks' own rates (feed:macro-rate-*), by currency. */ banks?: ReadonlyArray<Obj | null>;
  /** market-wide:bis-cbpol */ bis?: unknown;
};

const CCY_AREA: Readonly<Record<string, string>> = { USD: "US", EUR: "XM", JPY: "JP", GBP: "GB", CAD: "CA", AUD: "AU", NZD: "NZ", CHF: "CH", NOK: "NO", SEK: "SE" };

export function macroFigures(r: MacroRows): Subject[] {
  const out: Array<Subject | null> = [];
  const c = r.curve;
  if (c) {
    const fred = (id: string) => list(r.fred).find((x) => x.id === id && String(x.date).slice(0, 10) === c.date)?.value;
    out.push(
      fig("10-year Treasury yield", c.date, "Macro", c.y10, fred("DGS10"), "FRED DGS10, same date", { abs: 0.015 }),
      fig("10-year less 2-year", c.date, "Macro", c.s2s10, fred("T10Y2Y"), "FRED T10Y2Y, same date", { abs: 0.025 }),
      fig("10-year less 3-month", c.date, "Macro", c.s3m10, fred("T10Y3M"), "FRED T10Y3M, same date", { abs: 0.025 }),
      fig("10-year less 2-year, from its two yields", c.date, "Macro", c.s2s10, minus(c.y10, c.y2), "the two yields", { abs: 0.006 }),
      fig("10-year less 3-month, from its two yields", c.date, "Macro", c.s3m10, minus(c.y10, c.m3), "the two yields", { abs: 0.006 }),
    );
    const h = list(c.history);
    const last = h[h.length - 1];
    // Days inverted in a row, up to the newest day.
    for (const [k, days, name] of [["s2s10", c.inverted2s10Days, "2-year"], ["s3m10", c.inverted3m10Days, "3-month"]] as const) {
      let run = 0;
      for (let i = h.length - 1; i >= 0 && ok(h[i][k]) && h[i][k] < 0; i--) run++;
      if (last?.date === c.date && run < h.length) out.push(fig(`Days the 10-year has been below the ${name}`, c.date, "Macro", days, run, "the kept daily history", { abs: 0 }));
    }
  }
  for (const s of list(r.census)) {
    out.push(fig(`${s.label}: change on the month before`, s.latest?.month, "Economy", s.change, change(s.latest?.value, s.prior?.value), "the two months shown", { abs: 0.0002 }));
    out.push(fig(`${s.label}: change on the year before`, s.latest?.month, "Economy", s.yearChange, change(s.latest?.value, s.yearAgo?.value), "the two months shown", { abs: 0.0002 }));
  }
  for (const s of list(r.bls)) {
    const points = s.unit === "%" || s.unit === "k";
    out.push(fig(`${s.name}: change on the month before`, s.period, "Economy", s.mom, points ? minus(s.value, s.prev) : times(change(s.value, s.prev), 100), "the two months stored", { abs: 0.051 }));
  }
  const f = r.fedPath;
  if (f && ok(f.effr)) {
    let before = f.effr as number;
    const code = "FGHJKMNQUVXZ";
    for (const x of list(f.rows)) {
      const [y, m, d] = String(x.decision).split("-").map(Number);
      const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
      const sym = (yy: number, mm: number) => `ZQ${code[mm - 1]}${String(yy).slice(2)}.CBT`;
      const own = f.prices?.[sym(y, m)];
      const next = f.prices?.[m === 12 ? sym(y + 1, 1) : sym(y, m + 1)];
      // The month's average is d days at the old rate and the rest at the new one; a decision in the last week reads the next month.
      const after = days - d >= 7 && ok(own) ? before + ((100 - own - before) * days) / (days - d) : ok(next) ? 100 - next : null;
      out.push(fig(`Fed funds after ${x.decision}`, String(f.quotedAt ?? "").slice(0, 10) || null, "Economy", x.post, after, "the futures prices kept beside it", { abs: 0.002 }));
      out.push(fig(`Priced in at ${x.decision} (basis points)`, String(f.quotedAt ?? "").slice(0, 10) || null, "Economy", x.moveBp, after == null ? null : (after - before) * 100, "the futures prices kept beside it", { abs: 1.01 }));
      if (after == null) break;
      before = after;
    }
  }
  const u = r.umich;
  if (u) {
    const last12 = list(u.months).slice(-12).map((m) => m.sentiment).filter(ok);
    const m = u.latest?.month;
    if (last12.length === 12) out.push(fig("Consumer sentiment, 12-month high", m, "Economy", u.high12, Math.max(...last12), "the months stored", { abs: 0.05 }), fig("Consumer sentiment, 12-month low", m, "Economy", u.low12, Math.min(...last12), "the months stored", { abs: 0.05 }));
  }
  for (const a of list(r.oecd?.cli)) {
    const s = list(a.series);
    const back = (k: number) => (s.length > k && s[s.length - 1].period === a.period ? s[s.length - 1 - k].value : null);
    out.push(fig(`${a.name} leading indicator, 1-month change`, a.period, "Economy", a.ch1, minus(a.level, back(1)), "the months stored", { abs: 0.011 }));
    out.push(fig(`${a.name} leading indicator, 3-month change`, a.period, "Economy", a.ch3, minus(a.level, back(3)), "the months stored", { abs: 0.011 }));
  }
  const w = list(r.claims?.weeks ?? r.claims);
  if (w.length >= 4 && w.every((x) => ok(x.sa))) {
    const s = [...w].sort((a, b) => String(b.weekEnded).localeCompare(String(a.weekEnded)));
    for (let i = 0; i + 3 < s.length; i++) out.push(fig(`Jobless claims, 4-week average to ${s[i].weekEnded}`, s[i].weekEnded, "Macro", s[i].sa4, (s[i].sa + s[i + 1].sa + s[i + 2].sa + s[i + 3].sa) / 4, "the four weeks stored", { abs: 251 }));
  }
  const icsa = list(r.fred).find((x) => x.id === "ICSA");
  const same = icsa && w.find((x) => x.weekEnded === String(icsa.date).slice(0, 10));
  if (same) out.push(fig("Jobless claims against FRED, same week", same.weekEnded, "Macro", same.sa, icsa!.value < 5000 ? icsa!.value * 1000 : icsa!.value, "FRED ICSA", { rel: 0.03 }));
  for (const e of list(r.eia)) out.push(fig(`EIA weekly ${e.id}: change on the week`, e.latest?.period, "Economy", e.change, minus(e.latest?.value, e.weekAgo?.value), "the two weeks shown", { abs: 0.51 }));
  if (r.fsi && ok(r.fsi.value)) {
    const t = list(r.fsi.trail);
    out.push(fig("Financial stress index, sum of its five parts", r.fsi.date, "Macro", r.fsi.value, Object.values(r.fsi.parts ?? {}).reduce((a: number, b) => a + (ok(b) ? b : NaN), 0), "its parts", { abs: 0.006 }));
    out.push(fig("Financial stress index, newest in its own history", r.fsi.date, "Macro", r.fsi.value, t[t.length - 1]?.date === r.fsi.date ? t[t.length - 1].value : null, "the kept history", { abs: 0.0006 }));
  }
  const bis = new Map(list(r.bis).map((x) => [x.area as string, x]));
  for (const b of r.banks ?? []) {
    const there = b && bis.get(CCY_AREA[b.ccy as string] ?? "");
    // The BIS copy runs days behind the banks' own pages: compared while it is at most three days older.
    if (!b || !there || !(Date.parse(String(b.date)) - Date.parse(String(there.asOf)) <= 3 * 86_400_000)) continue;
    out.push(fig(`${b.bank} policy rate`, b.date, "Macro", b.rate, there.rate, `BIS, ${there.asOf}`, { abs: 0.13 }));
  }
  return keep(out);
}

// ---------------------------------------------------------------- Crypto

export type CryptoRows = {
  /** feed:tftc-etf-flows */ etf?: Obj | null;
  /** feed:sweep2-llama-stables */ stables?: Obj | null;
  /** feed:deribit-oi-days */ oi?: unknown;
  /** feed:sweep-paprika */ paprika?: Obj | null;
  /** feed:okx-positioning */ okx?: unknown;
  /** feed:sweep2-deribit-basis with its read time, and the site's own stored prices nearest to it. */
  basis?: { at: number; rows: Obj[] } | null;
  prices?: ReadonlyArray<{ coin: string; at: number; price: number }>;
};

export function cryptoFigures(r: CryptoRows): Subject[] {
  const out: Array<Subject | null> = [];
  const e = r.etf;
  if (e) {
    const d = list(e.days).filter((x) => ok(x.net)).sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const sum = (k: number) => (d.length >= k ? d.slice(0, k).reduce((a, x) => a + x.net, 0) : null);
    out.push(fig("Bitcoin fund flows, last 5 days", d[0]?.date, "Crypto", e.sum5, sum(5), "the days stored", { rel: 0.001 }));
    out.push(fig("Bitcoin fund flows, last 20 days", d[0]?.date, "Crypto", e.sum20, sum(20), "the days stored", { rel: 0.001 }));
    for (const x of d.slice(0, 5)) {
      const f = list(x.funds).map((q) => q.net ?? q.flow).filter(ok);
      // The kept list may hold only the largest funds: compared when their sum is meant to be the day's (every fund kept).
      if (f.length >= 9) out.push(fig(`Bitcoin fund flows on ${x.date}`, x.date, "Crypto", x.net, f.reduce((a, b) => a + b, 0), `${f.length} funds`, { rel: 0.01 }));
    }
  }
  for (const s of list(r.stables?.top)) out.push(fig(`${s.name} share of dollar coins`, null, "Crypto", s.share, ok(s.supply) && ok(r.stables!.total) ? (s.supply / r.stables!.total) * 100 : null, "its supply over the total", { abs: 0.11 }));
  const newest = list(r.oi).map((x) => String(x.day)).sort().at(-1);
  for (const x of list(r.oi).filter((q) => q.day === newest)) {
    out.push(fig(`${x.coin} open interest on Deribit`, x.day, "Crypto", x.totalUsd, ok(x.perpUsd) && ok(x.futuresUsd) ? x.perpUsd + x.futuresUsd : null, "perpetual plus dated futures", { rel: 0.001 }));
    out.push(fig(`${x.coin} open interest on Deribit, in coins`, x.day, "Crypto", x.totalCoins, ok(x.index) && x.index > 0 && ok(x.totalUsd) ? x.totalUsd / x.index : null, "dollars over the index price", { rel: 0.002 }));
  }
  const p = r.paprika;
  if (p) out.push(fig("All coins' value against its record (%)", String(p.updated ?? "").slice(0, 10) || null, "Crypto", p.fromAth, times(change(p.marketCap, p.marketCapAth), 100), "the two values shown", { abs: 0.11 }));
  for (const b of r.basis?.rows ?? []) {
    const near = (r.prices ?? []).filter((q) => q.coin === b.coin && Math.abs(q.at - r.basis!.at) <= 15 * 60_000).sort((x, y) => Math.abs(x.at - r.basis!.at) - Math.abs(y.at - r.basis!.at))[0];
    out.push(fig(`${b.coin} price: Deribit's index against the site's stored price`, new Date(r.basis!.at).toISOString().slice(0, 10), "Crypto", b.index, near?.price, "price_points within 15 minutes", { rel: 0.01 }));
  }
  return keep(out);
}

// ---------------------------------------------------------------- Currencies

/** H.10's row names and the site's pair for each, quoted the same way round. */
export const H10_PAIR: Readonly<Record<string, string>> = {
  AUSTRALIA: "AUDUSD", CANADA: "USDCAD", "CHINA, P.R.": "USDCNY", DENMARK: "USDDKK", "EMU MEMBERS": "EURUSD", "HONG KONG": "USDHKD", INDIA: "USDINR", JAPAN: "USDJPY",
  MEXICO: "USDMXN", "NEW ZEALAND": "NZDUSD", NORWAY: "USDNOK", SINGAPORE: "USDSGD", "SOUTH AFRICA": "USDZAR", "SOUTH KOREA": "USDKRW", SWEDEN: "USDSEK", SWITZERLAND: "USDCHF", THAILAND: "USDTHB", "UNITED KINGDOM": "GBPUSD", BRAZIL: "USDBRL", TAIWAN: "USDTWD",
};
/**
 * e2e1: the symbol the collector stores each board pair under in price_points (its Yahoo symbol, market.functions.ts FX
 * and ledger.server.ts collectPrices). The check asked for "EURUSD", which is never stored ("EURUSD=X" is), so every
 * pair's "noon rate" figure had no site value to compare. Yahoo's yen and franc symbols are quoted the same way round as
 * H.10's (yen per dollar, francs per dollar).
 */
export const STORED_FX: Readonly<Record<string, string>> = {
  EURUSD: "EURUSD=X", USDJPY: "JPY=X", GBPUSD: "GBPUSD=X", AUDUSD: "AUDUSD=X", USDCHF: "USDCHF=X", USDCAD: "USDCAD=X", NZDUSD: "NZDUSD=X",
};
/** A stored price_points symbol as the H.10 pair it prices (the stored Yahoo symbol, or the pair written plain). */
export function pairOfStored(symbol: string): string {
  for (const [pair, stored] of Object.entries(STORED_FX)) if (stored === symbol) return pair;
  return symbol;
}
/** Every symbol a pair may be stored under, for the read. */
export const FX_READ_SYMBOLS: readonly string[] = [...new Set([...Object.values(H10_PAIR), ...Object.values(STORED_FX)])];
export type FxPoint = { pair: string; at: number; price: number };

/** Noon in New York on a day, in ms (H.10's certified rates are noon buying rates). */
export function noonNewYork(day: string): number {
  const t = Date.parse(`${day}T17:00:00Z`);
  const h = Number(new Intl.DateTimeFormat("en-US", { hour: "2-digit", hourCycle: "h23", timeZone: "America/New_York" }).format(t));
  return t - (h - 12) * 3_600_000;
}

export function fxFigures(r: { h10?: Obj | null; treasury?: Obj | null; points?: readonly FxPoint[] }): Subject[] {
  const out: Array<Subject | null> = [];
  const h = r.h10;
  const last = (h?.dates as string[] | undefined)?.at(-1);
  for (const row of [...list(h?.rates), ...list(h?.indexes)]) {
    const v = (Array.isArray(row.values) ? row.values : []).filter(ok);
    out.push(fig(`${row.name} on the week (Fed H.10, %)`, last, "Currencies", row.change, v.length > 1 ? times(change(v[v.length - 1], v[0]), 100) : null, "the week's daily rates", { abs: 0.011 }));
    const pair = H10_PAIR[row.name as string];
    // The newest day only when that day has a rate ("ND" on a holiday leaves the day before as the latest).
    if (!pair || !last || !ok((row.values as unknown[] | undefined)?.at(-1))) continue;
    const noon = noonNewYork(last);
    const near = (r.points ?? []).filter((p) => p.pair === pair && Math.abs(p.at - noon) <= 45 * 60_000).sort((x, y) => Math.abs(x.at - noon) - Math.abs(y.at - noon))[0];
    out.push(fig(`${pair} (Fed H.10 noon rate)`, last, "Currencies", row.latest, near?.price, "the site's stored price near noon New York", { rel: 0.006 }));
  }
  for (const t of list(r.treasury?.rows)) out.push(fig(`${t.currency} on the quarter (Treasury rate, %)`, t.date, "Currencies", t.change, times(change(t.rate, t.prev), 100), "the two quarters' rates", { abs: 0.011 }));
  return keep(out);
}

// ---------------------------------------------------------------- Futures and Commodities

const monthNo = (m: unknown) => { const [y, mo] = String(m).split("-").map(Number); return y * 12 + mo; };

export function futuresFigures(r: { fin?: Readonly<Record<string, Obj>> | null; curves?: Readonly<Record<string, Obj>> | null; prices?: Obj | null; pink?: Obj | null; tff?: unknown }): Subject[] {
  const out: Array<Subject | null> = [];
  for (const [id, c] of Object.entries(r.fin ?? {})) out.push(fig(`${id} next contract against the front`, c.front?.date, "Futures", c.spread, change(c.next?.price, c.front?.price), "the two contracts shown", { abs: 0.0002 }));
  for (const [id, c] of Object.entries(r.curves ?? {})) {
    const p = list(c.points);
    if (p.length < 2) continue;
    out.push(fig(`${id} next month against the nearest`, p[0].date, "Commodities", c.frontToNext, change(p[1].price, p[0].price), "the contracts shown", { abs: 0.0002 }));
    out.push(fig(`${id} last month shown against the nearest`, p[0].date, "Commodities", c.frontToFar, change(p[p.length - 1].price, p[0].price), "the contracts shown", { abs: 0.0002 }));
    if (c.far12) {
      const months = monthNo(c.far12.month) - monthNo(p[0].month);
      out.push(fig(`${id} roll yield over a year`, p[0].date, "Commodities", c.roll12, months > 0 ? times(change(p[0].price, c.far12.price), 12 / months) : null, "the nearest and the year-out contract", { abs: 0.0002 }));
    }
  }
  const at = new Map<string, Obj>();
  for (const x of list(r.prices?.rows)) {
    const g = x.changes ?? {};
    at.set(x.id as string, g);
    out.push(fig(`${x.id} place in its 52-week range`, null, "Commodities", g.place52, ok(g.hi52) && ok(g.lo52) && g.hi52 > g.lo52 && ok(g.price) ? (g.price - g.lo52) / (g.hi52 - g.lo52) : null, "its price, low and high", { abs: 0.002 }));
    // The headline price is one listed contract's: it must be a price on the curve shown under it, read the same day.
    const pts = list(r.curves?.[x.id as string]?.points);
    const day = ok(g.lastAt) ? new Date(g.lastAt).toISOString().slice(0, 10) : null;
    const sameDay = pts.filter((q) => q.date === day && ok(q.price));
    if (ok(g.price) && sameDay.length >= 2) {
      const near = [...sameDay].sort((a, b) => Math.abs(a.price - g.price) - Math.abs(b.price - g.price))[0];
      out.push(fig(`${x.id} price against the closest contract on its own curve`, day, "Commodities", g.price, near.price, near.label ?? "curve", { rel: 0.01 }));
    }
  }
  const px = (id: string): number | null => (ok(at.get(id)?.price) ? at.get(id)!.price : null);
  const same = (...ids: string[]) => new Set(ids.map((i) => (ok(at.get(i)?.lastAt) ? Math.floor(at.get(i)!.lastAt / 86_400_000) : i))).size === 1;
  for (const s of list(r.prices?.spreads)) {
    let v: number | null = null;
    if (s.id === "crack" && same("CL", "RB", "HO")) v = (28 * px("RB")! + 14 * px("HO")!) - px("CL")!;
    if (s.id === "crush" && same("ZS", "ZM", "ZL")) v = 0.022 * px("ZM")! + 0.11 * px("ZL")! - 0.01 * px("ZS")!;
    if (s.id === "goldSilver" && same("GC", "SI")) v = px("GC")! / px("SI")!;
    if (s.id === "soyCorn" && same("ZS", "ZC")) v = px("ZS")! / px("ZC")!;
    out.push(fig(`${s.name}`, s.date, "Commodities", s.value, v, "the prices in the table above it", { rel: 0.005 }));
  }
  for (const s of list(r.pink?.series)) {
    const p = list(s.points);
    const end = p[p.length - 1];
    const prev = p.find((q) => monthNo(q.month) === monthNo(end?.month) - 1);
    const year = p.find((q) => monthNo(q.month) === monthNo(end?.month) - 12);
    out.push(fig(`${s.name}: month change`, end?.month, "Commodities", s.m1, change(end?.value, prev?.value), "the months stored", { abs: 0.0002 }), fig(`${s.name}: year change`, end?.month, "Commodities", s.y1, change(end?.value, year?.value), "the months stored", { abs: 0.0002 }));
  }
  for (const t of list(r.tff)) out.push(fig(`${t.plain ?? t.code} leveraged funds' share of open interest`, t.date, "Futures", t.levShare, ok(t.openInterest) && t.openInterest > 0 && ok(t.levNet) ? t.levNet / t.openInterest : null, "their net contracts over open interest", { abs: 0.0011 }));
  return keep(out);
}

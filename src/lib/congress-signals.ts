// Politicians' trades, the views beyond the list: clusters (several members buying the same stock), per-stock and
// per-member sums, most bought and most sold, the chip's sentence, and the statistics the four 2026-12-07 tests use
// (scripts/backtest-congress-signals.mjs imports them, so the page and the test count a cluster the same way).
// Pure: no request, no database. THE LAW block in congress-trades.ts applies to everything shown from here.
import { daysBetween } from "./congress-trades.ts";
import { signedFixed } from "./signed-text.ts";

export const CLUSTERS_ID = "2026-12-07-congress-clusters-history";
export const FAST_ID = "2026-12-07-congress-fast-filers-history";
export const SELLS_ID = "2026-12-07-congress-sells-history";
export const PERSIST_ID = "2026-12-07-congress-member-persistence-history";

/** The owner-facing first line: what the registered history test found, in plain words. */
export const LEAD_LINE =
  "So far, copying House members' disclosed buys has not beaten the market; by the time a trade is disclosed (up to 45 days later) any head start is mostly gone.";
/** Members trading fewer times than this get "too few to tell" next to their record. */
export const MIN_RECORD = 30;
/** A disclosure this many days after the trade or fewer is a "fast" filing (register 2026-12-07-congress-fast-filers-history). */
export const FAST_DAYS = 10;

// ------------------------------------------------------------------ statistics (the history script's, shared)

export const meanOf = (xs: number[]): number | null => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = xs.slice().sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
}

/** Linear-interpolated quantile (q in 0..1). */
export function quantile(xs: number[], q: number): number | null {
  if (!xs.length) return null;
  const s = xs.slice().sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

/** Newey-West (Bartlett) t of the mean. */
export function nwT(xs: number[], lags: number): number | null {
  const n = xs.length;
  if (n < 3) return null;
  const m = xs.reduce((a, b) => a + b, 0) / n;
  const d = xs.map((x) => x - m);
  const g = (l: number) => d.slice(l).reduce((a, x, i) => a + x * d[i], 0) / n;
  let v = g(0);
  for (let l = 1; l <= lags; l++) v += 2 * (1 - l / (lags + 1)) * g(l);
  const se = Math.sqrt(Math.max(v, 0) / n);
  return se > 0 ? m / se : null;
}

/** Monthly means of value(e) by the calendar month of e.entryDay. */
export function monthly<E extends { entryDay: string }>(events: E[], value: (e: E) => number | null): Array<{ month: string; mean: number; n: number }> {
  const by = new Map<string, number[]>();
  for (const e of events) {
    const v = value(e);
    if (v == null || !Number.isFinite(v)) continue;
    const m = e.entryDay.slice(0, 7);
    const list = by.get(m);
    if (list) list.push(v);
    else by.set(m, [v]);
  }
  return [...by].sort(([a], [b]) => (a < b ? -1 : 1)).map(([month, xs]) => ({ month, mean: xs.reduce((a, b) => a + b, 0) / xs.length, n: xs.length }));
}

function ranks(xs: number[]): number[] {
  const idx = xs.map((x, i) => [x, i] as const).sort((a, b) => a[0] - b[0]);
  const r = new Array<number>(xs.length);
  for (let i = 0; i < idx.length; ) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    for (let k = i; k <= j; k++) r[idx[k][1]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return r;
}

/** Spearman rank correlation (ties averaged); null when undefined. */
export function spearman(a: number[], b: number[]): number | null {
  if (a.length !== b.length || a.length < 3) return null;
  const ra = ranks(a);
  const rb = ranks(b);
  const ma = meanOf(ra)!;
  const mb = meanOf(rb)!;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < ra.length; i++) {
    num += (ra[i] - ma) * (rb[i] - mb);
    da += (ra[i] - ma) ** 2;
    db += (rb[i] - mb) ** 2;
  }
  return da > 0 && db > 0 ? num / Math.sqrt(da * db) : null;
}

// ------------------------------------------------------------------ clusters (register 2026-12-07-congress-clusters-history)

export type ClusterBuy = { ticker: string; member: string; filingDate: string; txDate: string | null; name?: string; party?: string };
export type Cluster = { ticker: string; day: string; members: Array<{ member: string; name: string; party: string; txDate: string | null; filingDate: string }> };

/**
 * As registered: per ticker, walk the disclosure days in order; on day F take every buy disclosed on or before F; for
 * each buy disclosed ON F with trade date T (F when none), count distinct members whose buys have trade dates within
 * 30 calendar days of T. Fires on F at 3 or more, unless the ticker fired within the previous 30 calendar days.
 */
export function clusterEvents(buys: ClusterBuy[], windowDays = 30, minMembers = 3): Cluster[] {
  const byTicker = new Map<string, ClusterBuy[]>();
  for (const b of buys) {
    const list = byTicker.get(b.ticker);
    if (list) list.push(b);
    else byTicker.set(b.ticker, [b]);
  }
  const out: Cluster[] = [];
  for (const [ticker, list] of byTicker) {
    const sorted = list.slice().sort((a, b) => (a.filingDate < b.filingDate ? -1 : a.filingDate > b.filingDate ? 1 : 0));
    const days = [...new Set(sorted.map((b) => b.filingDate))];
    let lastFire: string | null = null;
    for (const F of days) {
      if (lastFire && (daysBetween(lastFire, F) ?? Infinity) <= windowDays) continue;
      const pool = sorted.filter((b) => b.filingDate <= F);
      let best: ClusterBuy[] = [];
      for (const e of sorted.filter((b) => b.filingDate === F)) {
        const T = e.txDate ?? F;
        const near = pool.filter((p) => Math.abs(daysBetween(p.txDate ?? p.filingDate, T) ?? Infinity) <= windowDays);
        const distinct = new Map<string, ClusterBuy>();
        for (const p of near) if (!distinct.has(p.member)) distinct.set(p.member, p);
        if (distinct.size > best.length) best = [...distinct.values()];
      }
      if (best.length >= minMembers) {
        out.push({ ticker, day: F, members: best.map((p) => ({ member: p.member, name: p.name ?? p.member, party: p.party ?? "–", txDate: p.txDate, filingDate: p.filingDate })) });
        lastFire = F;
      }
    }
  }
  return out.sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : a.ticker < b.ticker ? -1 : 1));
}

// ------------------------------------------------------------------ per-stock and per-member sums

/** The fields of a page row these sums read (TradeView carries them all). */
export type Trade = {
  bioguide: string | null;
  member: string;
  party: string;
  district: string;
  ticker: string | null;
  asset: string;
  assetType: string;
  tx: string;
  txDate: string | null;
  disclosed: string;
  lagDays: number | null;
  amountLo: number | null;
  /** The amount range's high end (null for "Over ..."; then the low end is counted as both). */
  amountHi?: number | null;
  overlap: boolean;
  sector: string | null;
  seats: Array<{ code: string; name: string }>;
};

const isBuy = (t: { tx: string }) => t.tx === "buy";
const isSell = (t: { tx: string }) => t.tx === "sell" || t.tx === "partial sale";
const memberKey = (t: Pick<Trade, "bioguide" | "member" | "district">) => t.bioguide ?? `${t.member}|${t.district}`;
const dayMinus = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

export type StockSum = {
  ticker: string;
  asset: string;
  sector: string | null;
  buys: number;
  sells: number;
  buyers: string[];
  sellers: string[];
  /** Distinct members buying minus distinct members selling. */
  net: number;
  /** Low ends of the amount ranges, summed (amounts are ranges: a floor, not a total). */
  buyFloor: number;
  sellFloor: number;
  /** High ends of the amount ranges, summed ("Over ..." ranges add their low end: the ceiling is then open). */
  buyCeil: number;
  sellCeil: number;
  /** Some range had no high end ("Over $50,000,000"), so the ceiling is open (either side; kept for older callers). */
  openCeil: boolean;
  /** e2e11: the same, per side, so a sale's open range never marks the bought range open (and the other way). */
  buyOpen: boolean;
  sellOpen: boolean;
  last: string;
  overlap: number;
  cluster: Cluster | null;
};

/** Per stock over trades disclosed on or after `since`: who bought and sold, net, floors, and any cluster. */
export function stockSums(trades: Trade[], since: string | null = null): StockSum[] {
  const by = new Map<string, StockSum & { b: Set<string>; s: Set<string>; names: Map<string, string> }>();
  for (const t of trades) {
    if (!t.ticker || (since && t.disclosed < since)) continue;
    if (!isBuy(t) && !isSell(t)) continue;
    const cur = by.get(t.ticker) ?? { ticker: t.ticker, asset: t.asset, sector: t.sector, buys: 0, sells: 0, buyers: [], sellers: [], net: 0, buyFloor: 0, sellFloor: 0, buyCeil: 0, sellCeil: 0, openCeil: false, buyOpen: false, sellOpen: false, last: t.disclosed, overlap: 0, cluster: null, b: new Set(), s: new Set(), names: new Map() };
    const hi = t.amountHi ?? t.amountLo ?? 0;
    const open = t.amountHi == null && t.amountLo != null && t.amountLo > 1_000_000;
    if (open) cur.openCeil = true;
    const k = memberKey(t);
    cur.names.set(k, `${t.member} (${t.party})`);
    if (isBuy(t)) {
      cur.buys++;
      cur.b.add(k);
      cur.buyFloor += t.amountLo ?? 0;
      cur.buyCeil += hi;
      if (open) cur.buyOpen = true;
    } else {
      cur.sells++;
      cur.s.add(k);
      cur.sellFloor += t.amountLo ?? 0;
      cur.sellCeil += hi;
      if (open) cur.sellOpen = true;
    }
    if (t.overlap) cur.overlap++;
    if (t.disclosed > cur.last) cur.last = t.disclosed;
    by.set(t.ticker, cur);
  }
  const clusters = clusterEvents(trades.filter((t) => isBuy(t) && t.ticker && t.assetType === "stock").map((t) => ({ ticker: t.ticker!, member: memberKey(t), filingDate: t.disclosed, txDate: t.txDate, name: t.member, party: t.party })));
  const newest = new Map<string, Cluster>();
  for (const c of clusters) if (!newest.has(c.ticker)) newest.set(c.ticker, c);
  return [...by.values()].map(({ b, s, names, ...rest }) => ({
    ...rest,
    buyers: [...b].map((k) => names.get(k)!),
    sellers: [...s].map((k) => names.get(k)!),
    net: b.size - s.size,
    cluster: newest.get(rest.ticker) && (!since || newest.get(rest.ticker)!.day >= since) ? newest.get(rest.ticker)! : null,
  }));
}

/** Most bought and most sold: by distinct members, then by trades, then by the newest disclosure. */
export function mostTraded(sums: StockSum[], n = 10): { bought: StockSum[]; sold: StockSum[] } {
  const bought = sums.filter((s) => s.buyers.length > 0).sort((a, b) => b.buyers.length - a.buyers.length || b.buys - a.buys || (a.last < b.last ? 1 : -1)).slice(0, n);
  const sold = sums.filter((s) => s.sellers.length > 0).sort((a, b) => b.sellers.length - a.sellers.length || b.sells - a.sells || (a.last < b.last ? 1 : -1)).slice(0, n);
  return { bought, sold };
}

export type MemberSum = { key: string; bioguide: string | null; name: string; party: string; district: string; trades: number; buys: number; sells: number; stocks: number; medianLag: number | null; fast: number; last: string; committees: string[] };

export function memberSums(trades: Trade[]): MemberSum[] {
  const by = new Map<string, { t: Trade[] }>();
  for (const t of trades) {
    const cur = by.get(memberKey(t));
    if (cur) cur.t.push(t);
    else by.set(memberKey(t), { t: [t] });
  }
  return [...by].map(([key, { t }]) => {
    const lags = t.map((x) => x.lagDays).filter((x): x is number => x != null && x >= 0);
    const seats = new Map<string, string>();
    for (const x of t) for (const s of x.seats) if (s.code.length === 4) seats.set(s.code, s.name);
    return {
      key,
      bioguide: t[0].bioguide,
      name: t[0].member,
      party: t[0].party,
      district: t[0].district,
      trades: t.length,
      buys: t.filter(isBuy).length,
      sells: t.filter(isSell).length,
      stocks: new Set(t.map((x) => x.ticker).filter(Boolean)).size,
      medianLag: median(lags),
      fast: lags.filter((l) => l <= FAST_DAYS).length,
      last: t.reduce((a, x) => (x.disclosed > a ? x.disclosed : a), ""),
      committees: [...seats.values()],
    };
  });
}

export type GroupSum = { key: string; name: string; trades: number; buys: number; sells: number; members: number; overlap: number; top: Array<{ ticker: string; n: number }> };

/** Trades grouped by committee (full committees the member sat on) or by the stock's sector. */
export function groupSums(trades: Trade[], by: "committee" | "sector"): GroupSum[] {
  const out = new Map<string, { name: string; t: Trade[] }>();
  for (const t of trades) {
    const keys: Array<[string, string]> = by === "sector" ? [[t.sector ?? "–", t.sector ?? "No sector on file"]] : t.seats.filter((s) => s.code.length === 4).map((s) => [s.code, s.name]);
    for (const [k, name] of keys) {
      const cur = out.get(k);
      if (cur) cur.t.push(t);
      else out.set(k, { name, t: [t] });
    }
  }
  return [...out]
    .map(([key, { name, t }]) => {
      const counts = new Map<string, number>();
      for (const x of t) if (x.ticker) counts.set(x.ticker, (counts.get(x.ticker) ?? 0) + 1);
      return {
        key,
        name,
        trades: t.length,
        buys: t.filter(isBuy).length,
        sells: t.filter(isSell).length,
        members: new Set(t.map(memberKey)).size,
        overlap: t.filter((x) => x.overlap).length,
        top: [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 5).map(([ticker, n]) => ({ ticker, n })),
      };
    })
    .sort((a, b) => b.trades - a.trades || (a.name < b.name ? -1 : 1));
}

// ------------------------------------------------------------------ the chip and the stock panel

export type StockActivity = { buyers: number; sellers: number; buys: number; sells: number; last: string | null; newest: { member: string; party: string; tx: string; amount: string; disclosed: string; overlap: boolean } | null; cluster: boolean };

/** Per stock, trades disclosed in the `days` before `today`: distinct buyers and sellers, the newest trade, a cluster. */
export function stockActivity(trades: Array<Trade & { amount: string }>, ticker: string, today: string, days = 90): StockActivity {
  const since = dayMinus(today, days);
  const t = trades.filter((x) => x.ticker === ticker && x.disclosed >= since && (isBuy(x) || isSell(x)));
  const newest = t.slice().sort((a, b) => (a.disclosed < b.disclosed ? 1 : -1))[0] ?? null;
  const sums = stockSums(t, since)[0];
  return {
    buyers: new Set(t.filter(isBuy).map(memberKey)).size,
    sellers: new Set(t.filter(isSell).map(memberKey)).size,
    buys: t.filter(isBuy).length,
    sells: t.filter(isSell).length,
    last: newest?.disclosed ?? null,
    newest: newest ? { member: newest.member, party: newest.party, tx: newest.tx, amount: newest.amount, disclosed: newest.disclosed, overlap: newest.overlap } : null,
    cluster: !!sums?.cluster,
  };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "3 members bought in the last 90 days, 1 sold" — null when nobody traded it. */
export function activityLine(a: Pick<StockActivity, "buyers" | "sellers">, days = 90): string | null {
  if (!a.buyers && !a.sellers) return null;
  const parts: string[] = [];
  if (a.buyers) parts.push(`${plural(a.buyers, "member", "members")} bought`);
  if (a.sellers) parts.push(a.buyers ? `${a.sellers} sold` : `${plural(a.sellers, "member", "members")} sold`);
  return `${parts[0]} in the last ${days} days${parts[1] ? `, ${parts[1]}` : ""}`;
}

/** The label a figure carries: an indicator only when its registered test passed. */
export function signalLabel(results: { verdict?: string; status?: string } | null | undefined, what: string): string {
  if (!results || results.status !== "scored") return `untested as a signal: ${what} not yet scored`;
  if (results.verdict === "did not pass") return `untested as a signal: the House test found no edge in ${what}`;
  return `${what}: a registered test passed in part; see the Tests tab`;
}

/** A member's record in words: n, mean, middle-half spread, "too few to tell" under MIN_RECORD. */
export function recordLine(r: { n: number; mean: number | null; q1: number | null; q3: number | null; beat: number | null } | null | undefined): string {
  const pct = (x: number | null) => (x == null ? "–" : `${signedFixed(x * 100, 1)}%`);
  if (!r || !r.n) return "No priced buys in the 2022-2026 record.";
  const base = `${plural(r.n, "buy", "buys")} 2022-2026: average ${pct(r.mean)} against SPY 60 sessions after the disclosure (after a 0.2% cost); the middle half ran ${pct(r.q1)} to ${pct(r.q3)}; ${r.beat == null ? "–" : `${Math.round(r.beat * 100)}%`} beat SPY.`;
  return r.n < MIN_RECORD ? `${base} Too few to tell (under ${MIN_RECORD}).` : base;
}

// ------------------------------------------------------------------ CSV (personal use only)

const csvCell = (v: unknown) => {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** The rows on screen as CSV, headed by the law line. For the reader's own use; not for resale or soliciting. */
export function toCsv(rows: Array<Record<string, unknown>>, columns: Array<[string, string]>, lawLine: string): string {
  const head = `# ${lawLine.replace(/\n/g, " ")} Personal use only.`;
  return [head, columns.map(([, label]) => csvCell(label)).join(","), ...rows.map((r) => columns.map(([k]) => csvCell(r[k])).join(","))].join("\n");
}

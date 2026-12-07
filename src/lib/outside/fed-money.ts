// Pure readers for the "Fed and money markets" section of the Economy tab (owner 2026-12-07). No requests here.
//
//   - New York Fed Markets API (markets.newyorkfed.org, no key; the host the site already reads for EFFR, SOFR and the
//     reverse repo): one request for every reference rate over the past year (EFFR with the target range, OBFR, SOFR,
//     BGCR, TGCR), one for every repo and reverse repo operation over the past year, and the weekly SOMA summary.
//   - Federal Reserve Board Data Download Program (www.federalreserve.gov, no key; the host of the FOMC calendar and the
//     H.10 release the site already reads): the H.4.1 release (factors affecting reserve balances, table 1, and the
//     consolidated statement, table 5) and the H.8 release (assets and liabilities of commercial banks, all banks,
//     seasonally adjusted), each as the release's own CSV package of the last 60 weeks.
// H.15 is not read: the policy and Treasury rates it carries are already on the site from the New York Fed, the
// Treasury's yield curve and FRED.
//
// Every figure is context only: none is used in a forecast, a pick or a score.

import { csvLine, num } from "./feed-parse.ts";

// ---------------------------------------------------------------- New York Fed

export const NYFED_HOST = "markets.newyorkfed.org";
export const NYFED_RATES_PAGE = "https://www.newyorkfed.org/markets/reference-rates/sofr";
export const NYFED_RRP_PAGE = "https://www.newyorkfed.org/markets/desk-operations/reverse-repo";
export const NYFED_SOMA_PAGE = "https://www.newyorkfed.org/markets/soma-holdings";
export const nyfedRatesUrl = (from: string, to: string) => `https://${NYFED_HOST}/api/rates/all/search.json?startDate=${from}&endDate=${to}`;
export const nyfedRpUrl = (from: string, to: string) => `https://${NYFED_HOST}/api/rp/results/search.json?startDate=${from}&endDate=${to}`;
export const NYFED_SOMA_URL = `https://${NYFED_HOST}/api/soma/summary.json`;

export const REF_RATES = ["SOFR", "EFFR", "OBFR", "TGCR", "BGCR"] as const;
export type RefRate = (typeof REF_RATES)[number];
/** One published day of one rate. r: the rate (percent); p1..p99: the published percentiles; v: volume ($bn); lo/hi: the FOMC's target range (EFFR only). */
export type RefPoint = { d: string; r: number; p1: number | null; p25: number | null; p75: number | null; p99: number | null; v: number | null; lo?: number; hi?: number };
export type RefRates = Record<RefRate, RefPoint[]>;

/** Every reference rate in the reply, each oldest first. Rows of other types (the SOFR averages and index) are skipped. */
export function parseRefRates(json: unknown): RefRates | null {
  const rows = (json as { refRates?: unknown } | null)?.refRates;
  if (!Array.isArray(rows)) return null;
  const out = Object.fromEntries(REF_RATES.map((k) => [k, [] as RefPoint[]])) as RefRates;
  for (const x of rows as Array<Record<string, unknown>>) {
    const type = typeof x?.type === "string" ? (x.type.toUpperCase() as RefRate) : null;
    const r = num(x?.percentRate);
    if (!type || !(REF_RATES as readonly string[]).includes(type) || typeof x.effectiveDate !== "string" || !/^\d{4}-\d\d-\d\d$/.test(x.effectiveDate) || r == null) continue;
    const p: RefPoint = { d: x.effectiveDate, r, p1: num(x.percentPercentile1), p25: num(x.percentPercentile25), p75: num(x.percentPercentile75), p99: num(x.percentPercentile99), v: num(x.volumeInBillions) };
    const lo = num(x.targetRateFrom);
    const hi = num(x.targetRateTo);
    if (lo != null && hi != null) Object.assign(p, { lo, hi });
    const list = out[type];
    if (!list.some((q) => q.d === p.d)) list.push(p);
  }
  for (const k of REF_RATES) out[k].sort((a, b) => (a.d < b.d ? -1 : 1));
  return REF_RATES.some((k) => out[k].length) ? out : null;
}

/** One day of the overnight reverse repo facility: amount taken ($bn), counterparties accepted, the award rate. */
export type RrpPoint = { d: string; bn: number; cpty: number | null; rate: number | null };
/** One day of the Fed's repo operations (the standing repo facility and any others): amount accepted ($bn). */
export type RepoPoint = { d: string; bn: number; ops: number };
export type RpOps = { rrp: RrpPoint[]; repo: RepoPoint[] };

/** Repo and reverse repo results by day, oldest first. Amounts arrive in dollars; operations of one kind on one day are added up. */
export function parseRpOps(json: unknown): RpOps | null {
  const ops = (json as { repo?: { operations?: unknown } } | null)?.repo?.operations;
  if (!Array.isArray(ops)) return null;
  const rrp = new Map<string, RrpPoint>();
  const repo = new Map<string, RepoPoint>();
  for (const o of ops as Array<Record<string, unknown>>) {
    const amt = num(o?.totalAmtAccepted);
    const d = o?.operationDate;
    if (typeof d !== "string" || !/^\d{4}-\d\d-\d\d$/.test(d) || amt == null || typeof o.operationType !== "string") continue;
    if (typeof o.auctionStatus === "string" && !/result/i.test(o.auctionStatus)) continue;
    const bn = amt / 1e9;
    if (/reverse/i.test(o.operationType)) {
      const details = Array.isArray(o.details) ? (o.details as Array<Record<string, unknown>>) : [];
      const rate = details.map((x) => num(x?.percentAwardRate) ?? num(x?.percentOfferingRate)).find((x) => x != null) ?? null;
      const was = rrp.get(d);
      const cpty = num(o.acceptedCpty);
      rrp.set(d, { d, bn: (was?.bn ?? 0) + bn, cpty: was?.cpty != null || cpty != null ? (was?.cpty ?? 0) + (cpty ?? 0) : null, rate: was?.rate ?? rate });
    } else if (/repo/i.test(o.operationType)) {
      const was = repo.get(d);
      repo.set(d, { d, bn: (was?.bn ?? 0) + bn, ops: (was?.ops ?? 0) + 1 });
    }
  }
  const sorted = <T extends { d: string }>(m: Map<string, T>) => [...m.values()].sort((a, b) => (a.d < b.d ? -1 : 1));
  const out = { rrp: sorted(rrp), repo: sorted(repo) };
  return out.rrp.length || out.repo.length ? out : null;
}

/** One week of the System Open Market Account, in $bn: Treasuries (bills, notes and bonds, TIPS, FRNs) and agency MBS. */
export type SomaPoint = { d: string; total: number; tsy: number | null; mbs: number | null };

/** The weekly SOMA summary, oldest first, the last `weeks` weeks. */
export function parseSomaHistory(json: unknown, weeks = 60): SomaPoint[] | null {
  const rows = (json as { soma?: { summary?: unknown } } | null)?.soma?.summary;
  if (!Array.isArray(rows)) return null;
  const bn = (x: unknown) => {
    const n = num(x);
    return n == null ? null : n / 1e9;
  };
  const out: SomaPoint[] = [];
  for (const r of rows as Array<Record<string, unknown>>) {
    const total = bn(r?.total);
    if (typeof r?.asOfDate !== "string" || !/^\d{4}-\d\d-\d\d$/.test(r.asOfDate) || total == null) continue;
    const parts = [bn(r.bills), bn(r.notesbonds), bn(r.tips), bn(r.frn)];
    const tsy = parts.every((x) => x == null) ? null : parts.reduce<number>((a, b) => a + (b ?? 0), 0);
    out.push({ d: r.asOfDate, total, tsy, mbs: bn(r.mbs) });
  }
  out.sort((a, b) => (a.d < b.d ? -1 : 1));
  return out.length ? out.slice(-weeks) : null;
}

// ---------------------------------------------------------------- Federal Reserve Board, Data Download Program

export const FRB_HOST = "www.federalreserve.gov";
export const H41_PAGE = "https://www.federalreserve.gov/releases/h41/current/";
export const H8_PAGE = "https://www.federalreserve.gov/releases/h8/current/";
/** The DDP's preformatted packages, as listed on Choose.aspx?rel=H41 / ?rel=H8 (2026-12-07). */
export const DDP_PACKAGES = {
  h41Table1: { rel: "H41", series: "f52e72511be65e16f71d4f5858951312" },
  h41Table5: { rel: "H41", series: "ccfdc0c8cb86be87af324da79a6f8826" },
  h8AllSa: { rel: "H8", series: "17951c643555bee48d63bb6957a4a92e" },
} as const;
export const ddpUrl = (p: { rel: string; series: string }, lastobs = 60) =>
  `https://${FRB_HOST}/datadownload/Output.aspx?rel=${p.rel}&series=${p.series}&lastobs=${lastobs}&from=&to=&filetype=csv&label=include&layout=seriescolumn&type=package`;

export type DdpSeries = { id: string; desc: string; mult: number; points: Array<[string, number | null]> };

/**
 * A DDP package in the "series in columns" layout: a block of header rows (Series Description, Unit:, Multiplier:,
 * Currency:, Unique Identifier:, Time Period) and then one row per date. Header rows are found by their first cell,
 * not their position. Values are multiplied out to units (dollars); "NA", "ND" and blanks are null.
 */
export function parseDdp(text: unknown): Map<string, DdpSeries> | null {
  if (typeof text !== "string" || !text.trim()) return null;
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim());
  const rows = lines.map((l) => csvLine(l).map((c) => c.trim()));
  const find = (re: RegExp) => rows.find((r) => re.test(r[0] ?? ""));
  const desc = find(/^Series Description/i);
  const mult = find(/^Multiplier/i);
  const ids = find(/^Time Period/i);
  if (!ids || ids.length < 2) return null;
  const start = rows.indexOf(ids) + 1;
  const out = new Map<string, DdpSeries>();
  ids.forEach((id, j) => {
    if (j === 0 || !id) return;
    const m = Number(mult?.[j]);
    out.set(id, { id, desc: desc?.[j] ?? id, mult: Number.isFinite(m) && m > 0 ? m : 1, points: [] });
  });
  for (const r of rows.slice(start)) {
    const d = r[0];
    if (!/^\d{4}-\d\d(-\d\d)?$/.test(d)) continue;
    ids.forEach((id, j) => {
      const s = j > 0 ? out.get(id) : undefined;
      if (!s) return;
      const raw = r[j];
      const v = raw == null || raw === "" || /^(NA|ND|n\.a\.)$/i.test(raw) ? null : Number(raw);
      s.points.push([d, v != null && Number.isFinite(v) ? v * s.mult : null]);
    });
  }
  for (const s of out.values()) s.points.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return out.size && [...out.values()].some((s) => s.points.some((p) => p[1] != null)) ? out : null;
}

/** H.4.1 series read (Wednesday levels, millions of dollars in the file). */
export const H41_SERIES = {
  totalAssets: "RESPPMA_N.WW", // table 5: total assets, less eliminations from consolidation
  reserves: "RESH4R_N.WW", // table 1: reserve balances with Federal Reserve Banks
  tga: "RESPPLLDT_N.WW", // table 1: U.S. Treasury, General Account
  onrrp: "RESPPLLRD_N.WW", // table 1: reverse repurchase agreements, others (the overnight facility's users)
  treasuries: "RESPPALGUO_N.WW", // table 1: U.S. Treasury securities held outright
  mbs: "RESPPALGASMO_N.WW", // table 1: mortgage-backed securities held outright
} as const;
export type H41Key = keyof typeof H41_SERIES;
/** One Wednesday of the H.4.1, in $bn. */
export type H41Week = { d: string } & Record<H41Key, number | null>;

/** The H.4.1 weeks from tables 1 and 5, oldest first, $bn. A week with no reserve balance and no total assets is dropped. */
export function buildH41(t1: Map<string, DdpSeries> | null, t5: Map<string, DdpSeries> | null): H41Week[] | null {
  if (!t1 && !t5) return null;
  const by = new Map<string, H41Week>();
  for (const [k, id] of Object.entries(H41_SERIES) as Array<[H41Key, string]>) {
    const s = t1?.get(id) ?? t5?.get(id);
    for (const [d, v] of s?.points ?? []) {
      const w = by.get(d) ?? ({ d, totalAssets: null, reserves: null, tga: null, onrrp: null, treasuries: null, mbs: null } as H41Week);
      w[k] = v == null ? null : v / 1e9;
      by.set(d, w);
    }
  }
  const out = [...by.values()].filter((w) => w.reserves != null || w.totalAssets != null).sort((a, b) => (a.d < b.d ? -1 : 1));
  return out.length ? out : null;
}

/** H.8 series read: all commercial banks, seasonally adjusted, millions of dollars in the file. */
export const H8_SERIES = { deposits: "B1058NCBA", loans: "B1020NCBA", securities: "B1002NCBA", totalAssets: "B1151NCBA" } as const;
export type H8Key = keyof typeof H8_SERIES;
export type H8Week = { d: string } & Record<H8Key, number | null>;

export function buildH8(pkg: Map<string, DdpSeries> | null): H8Week[] | null {
  if (!pkg) return null;
  const by = new Map<string, H8Week>();
  for (const [k, id] of Object.entries(H8_SERIES) as Array<[H8Key, string]>) {
    for (const [d, v] of pkg.get(id)?.points ?? []) {
      const w = by.get(d) ?? ({ d, deposits: null, loans: null, securities: null, totalAssets: null } as H8Week);
      w[k] = v == null ? null : v / 1e9;
      by.set(d, w);
    }
  }
  const out = [...by.values()].filter((w) => w.deposits != null || w.loans != null).sort((a, b) => (a.d < b.d ? -1 : 1));
  return out.length ? out : null;
}

// ---------------------------------------------------------------- summaries for the page

export type Change = { now: number; prior: number | null; diff: number | null; priorDate: string | null };

/** The latest value of `pick` and its change from the row about `days` earlier (within four days either way). */
export function changeOver<T extends { d: string }>(rows: T[] | null | undefined, pick: (r: T) => number | null, days: number): Change | null {
  if (!rows?.length) return null;
  const withV = rows.filter((r) => pick(r) != null);
  const last = withV[withV.length - 1];
  if (!last) return null;
  const now = pick(last)!;
  const target = Date.parse(`${last.d}T12:00:00Z`) - days * 86400_000;
  let best: T | null = null;
  for (const r of withV) {
    const gap = Math.abs(Date.parse(`${r.d}T12:00:00Z`) - target);
    if (r !== last && gap <= 4 * 86400_000 && (!best || gap < Math.abs(Date.parse(`${best.d}T12:00:00Z`) - target))) best = r;
  }
  const prior = best ? pick(best) : null;
  return { now, prior, diff: prior == null ? null : now - prior, priorDate: best?.d ?? null };
}

export type PolicySpread = {
  date: string;
  sofr: number;
  effr: number | null;
  lo: number | null;
  hi: number | null;
  /** SOFR less the top of the target range, in basis points (positive: SOFR printed above the range). */
  sofrVsTopBp: number | null;
  /** SOFR less EFFR, in basis points, on the same date. */
  sofrVsEffrBp: number | null;
  /** SOFR's 99th percentile less the top of the range, in basis points: how far the dearest trades went. */
  p99VsTopBp: number | null;
};

const bp = (a: number | null | undefined, b: number | null | undefined) => (a == null || b == null ? null : Math.round((a - b) * 100));

/** The newest SOFR set against the fed funds target range and EFFR of the same day (or the latest before it). */
export function policySpread(rates: RefRates | null | undefined): PolicySpread | null {
  const sofr = rates?.SOFR?.[rates.SOFR.length - 1];
  if (!sofr) return null;
  const effr = [...(rates?.EFFR ?? [])].reverse().find((p) => p.d <= sofr.d) ?? null;
  const lo = effr?.lo ?? null;
  const hi = effr?.hi ?? null;
  return { date: sofr.d, sofr: sofr.r, effr: effr?.d === sofr.d ? effr.r : null, lo, hi, sofrVsTopBp: bp(sofr.r, hi), sofrVsEffrBp: effr?.d === sofr.d ? bp(sofr.r, effr.r) : null, p99VsTopBp: bp(sofr.p99, hi) };
}

/** Days in the series where SOFR printed above the top of the target range, over the last `days` calendar days. */
export function daysAboveTop(rates: RefRates | null | undefined, days = 90): { above: number; of: number } | null {
  const sofr = rates?.SOFR ?? [];
  const effr = rates?.EFFR ?? [];
  if (!sofr.length || !effr.length) return null;
  const last = sofr[sofr.length - 1].d;
  const from = new Date(Date.parse(`${last}T12:00:00Z`) - days * 86400_000).toISOString().slice(0, 10);
  let above = 0;
  let of = 0;
  let j = 0;
  for (const p of sofr) {
    while (j + 1 < effr.length && effr[j + 1].d <= p.d) j++;
    const hi = effr[j]?.d <= p.d ? effr[j].hi : undefined;
    if (p.d < from || hi == null) continue;
    of++;
    if (p.r > hi) above++;
  }
  return { above, of };
}

// Market-wide context (feeds round 2, 2026-12-08): the OFR Financial Stress Index, money market fund holdings (OFR)
// and central bank policy rates (BIS). Parsers in outside/market-wide.ts; kept in kv under `market-wide:<section>`
// with feed-store.server.ts's refresh, retry and refusal rules (polite-fetch: one request at a time per host, one
// retry only after a network error or a 5xx, a refusal pauses the host for a day and is never worked around).
//
// Cadence and request budget (each host has this one reader):
//   www.financialresearch.gov  1 request (the FSI CSV, about 0.5 MB) every 12 hours; OFR updates it each trading day.
//   data.financialresearch.gov 2 requests (total and Treasury holdings) every 24 hours; the series is monthly.
//   stats.bis.org              2 requests (newest daily values, about 1 KB; two years of month-ends, about 16 KB) every
//                              12 hours; the BIS updates the policy rates weekly.
// At most 5 requests a day per host pair, all made by the collector's "market wide feeds" step. A page view reads the
// kept copies only (loadMarketWide, no outside request); before the step's first run the panel says so.

import { bisDailyUrl, bisMonthlyUrl, bisStartMonth, buildMmf, buildPolicyRates, FSI_URL, MMF_SERIES, mmfUrl, parseFsi, parseOfrSeries, type FsiView, type MmfView, type PolicyRate } from "./outside/market-wide.ts";
import { HostRefused, runSections, type FeedDeps, type Getter, type Section } from "./feed-store.server.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
export const MARKET_WIDE_PREFIX = "market-wide";
const HOUR = 3600_000;

const isoDay = (now: number) => new Date(now).toISOString().slice(0, 10);

export const marketWideSections = {
  fsi: {
    id: "ofr-fsi",
    host: "www.financialresearch.gov",
    freshMs: 12 * HOUR,
    // The whole history is read to place today's level in it; only the summary (about 5 KB) is kept.
    read: async (get: Getter) => parseFsi(await get.text(FSI_URL, "text/csv, text/plain, */*")),
  } satisfies Section<FsiView>,
  mmf: {
    id: "ofr-mmf",
    host: "data.financialresearch.gov",
    freshMs: 24 * HOUR,
    read: async (get: Getter, now: number) => {
      const start = `${Number(isoDay(now).slice(0, 4)) - 2}-01-01`;
      const total = parseOfrSeries(await get.json(mmfUrl(MMF_SERIES.total, start)));
      if (!total.length) return null;
      // The Treasury share is extra: a failed second read still keeps the total.
      const treasury = await get.json(mmfUrl(MMF_SERIES.treasury, start)).then(parseOfrSeries).catch((e) => (e instanceof HostRefused ? Promise.reject(e) : ([] as ReturnType<typeof parseOfrSeries>)));
      return buildMmf(total, treasury);
    },
  } satisfies Section<MmfView>,
  rates: {
    id: "bis-cbpol",
    host: "stats.bis.org",
    freshMs: 12 * HOUR,
    read: async (get: Getter, now: number) => {
      const daily = await get.text(bisDailyUrl(), "text/csv, */*");
      const monthly = await get.text(bisMonthlyUrl(bisStartMonth(isoDay(now))), "text/csv, */*");
      const rows = buildPolicyRates(daily, monthly, isoDay(now));
      return rows.length ? rows : null;
    },
  } satisfies Section<PolicyRate[]>,
};

type Key = keyof typeof marketWideSections;
export type MarketWideMeta = { readAt: string | null; note: string | null };
export type MarketWideView = { fsi: FsiView | null; mmf: MmfView | null; rates: PolicyRate[] | null; meta: Record<Key, MarketWideMeta> };

/** The collector's "market wide feeds" step: reads each section that is due, within the budget. Returns its note. */
export async function collectMarketWide(now: number = Date.now(), deps: FeedDeps = {}): Promise<string> {
  const s = await runSections(MARKET_WIDE_PREFIX, marketWideSections, now, { budgetMs: 20_000, ...deps });
  const parts = (Object.keys(marketWideSections) as Key[]).map((k) => {
    const st = s[k];
    if (st.note) return /turned a request down/.test(st.note) ? `${k} paused after a refusal` : `${k} not read this time`;
    return st.readAt && Date.parse(st.readAt) >= now - 1000 ? `${k} read` : `${k} up to date`;
  });
  const short = (Object.keys(marketWideSections) as Key[]).some((k) => s[k].note);
  return `market wide feeds${short ? " partial" : ""}: ${parts.join("; ")}`;
}

const asJson = (v: unknown): unknown => {
  if (typeof v !== "string") return v;
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
};

/** The kept copies only (no outside request): what a page view shows. A database failure is passed on. */
export async function loadMarketWide(deps: { sql?: Sql; now?: number } = {}): Promise<MarketWideView> {
  const sql = deps.sql ?? (await (await import("@/lib/db")).getSql());
  const now = deps.now ?? Date.now();
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key like ${MARKET_WIDE_PREFIX + ":%"}`;
  const store = new Map(rows.map((r) => [r.key, asJson(r.value) as { v?: number; at?: number; data?: unknown; every?: number } | null]));
  const meta = {} as Record<Key, MarketWideMeta>;
  const data = {} as Record<Key, unknown>;
  for (const k of Object.keys(marketWideSections) as Key[]) {
    const sec = marketWideSections[k];
    const kept = store.get(`${MARKET_WIDE_PREFIX}:${sec.id}`);
    const paused = store.get(`${MARKET_WIDE_PREFIX}:pause:${sec.host}`) as { at?: number } | null | undefined;
    const ok = kept && kept.v === 1 && typeof kept.at === "number" && kept.at > 0 && kept.data != null;
    data[k] = ok ? kept!.data : null;
    let note: string | null = null;
    if (paused && typeof paused.at === "number" && now - paused.at < 24 * HOUR) note = `${sec.host} turned a request down, so it is not being asked again for a day.`;
    else if (!ok) note = "Not read yet: the collector reads this source on its next run.";
    else if (now - kept!.at! > 2 * sec.freshMs) note = `Last read ${new Date(kept!.at!).toISOString().slice(0, 16).replace("T", " ")} UTC; the next collector run reads it again.`;
    meta[k] = { readAt: ok ? new Date(kept!.at!).toISOString() : null, note };
  }
  return { fsi: data.fsi as FsiView | null, mmf: data.mmf as MmfView | null, rates: data.rates as PolicyRate[] | null, meta };
}

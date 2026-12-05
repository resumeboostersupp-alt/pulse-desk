// Money-market rates, the Fed's balance sheet, Treasury cash and debt, and Treasury auctions, for the Macro tab.
// Context only: nothing here feeds a forecast, a pick or a score on the site.
// Kept in kv under `rates-extra:<section>`; see feed-store.server.ts for the refresh, retry and refusal rules.
// Requests per refresh: New York Fed 3 secured rates + 1 reverse repo (every 2 hours) + 1 SOMA summary (every 12
// hours; weekly data); Fiscal Data 3 (TGA and debt every 3 hours, the monthly statement every 12); TreasuryDirect 2
// (results every hour, upcoming every 2 hours).

import {
  DEBT_URL, MTS_URL, parseDebt, parseMts, parseRrp, parseSecured, parseSoma, parseTd, parseTga, rrpUrl, SECURED_RATES, securedUrl, SOMA_URL, TD_AUCTIONED, TD_UPCOMING, TGA_URL,
  type DebtView, type MtsView, type RatePoint, type RrpDay, type SecuredRate, type SomaView, type TdAuction, type Trail,
} from "./outside/rates-feeds.ts";
import { addDaysIso, isoDay } from "./outside/feed-parse.ts";
import { HostRefused, runSections, type FeedDeps, type Getter, type Section } from "./feed-store.server.ts";

export const RATES_PREFIX = "rates-extra";
const HOUR = 3600_000;

export const ratesSections = {
  secured: {
    id: "nyfed-secured",
    host: "markets.newyorkfed.org",
    freshMs: 2 * HOUR,
    read: async (get: Getter) => {
      const out: Partial<Record<SecuredRate, RatePoint[]>> = {};
      const got = await Promise.all(SECURED_RATES.map((r) => get.json(securedUrl(r)).then(parseSecured).catch((e) => (e instanceof HostRefused ? Promise.reject(e) : null))));
      SECURED_RATES.forEach((r, i) => {
        if (got[i]) out[r] = got[i]!;
      });
      return Object.keys(out).length ? out : null;
    },
  } satisfies Section<Partial<Record<SecuredRate, RatePoint[]>>>,
  rrp: {
    id: "nyfed-rrp",
    host: "markets.newyorkfed.org",
    freshMs: 2 * HOUR,
    read: async (get: Getter, now: number) => {
      const rows = parseRrp(await get.json(rrpUrl(addDaysIso(isoDay(now), -45))));
      return rows && rows.length ? rows : null;
    },
  } satisfies Section<RrpDay[]>,
  soma: { id: "nyfed-soma", host: "markets.newyorkfed.org", freshMs: 12 * HOUR, read: async (get: Getter) => parseSoma(await get.json(SOMA_URL)) } satisfies Section<SomaView>,
  tga: { id: "fiscal-tga", host: "api.fiscaldata.treasury.gov", freshMs: 3 * HOUR, read: async (get: Getter) => parseTga(await get.json(TGA_URL)) } satisfies Section<Trail>,
  debt: { id: "fiscal-debt", host: "api.fiscaldata.treasury.gov", freshMs: 3 * HOUR, read: async (get: Getter) => parseDebt(await get.json(DEBT_URL)) } satisfies Section<DebtView>,
  mts: { id: "fiscal-mts", host: "api.fiscaldata.treasury.gov", freshMs: 12 * HOUR, read: async (get: Getter) => parseMts(await get.json(MTS_URL)) } satisfies Section<MtsView>,
  auctioned: {
    id: "td-auctioned",
    host: "www.treasurydirect.gov",
    freshMs: HOUR,
    read: async (get: Getter) => parseTd(await get.json(TD_AUCTIONED), "newest"),
  } satisfies Section<TdAuction[]>,
  upcoming: {
    id: "td-upcoming",
    host: "www.treasurydirect.gov",
    freshMs: 2 * HOUR,
    read: async (get: Getter) => parseTd(await get.json(TD_UPCOMING), "soonest"),
  } satisfies Section<TdAuction[]>,
};

type Key = keyof typeof ratesSections;
export type RatesMeta = { readAt: string | null; note: string | null };
export type RatesExtraView = {
  secured: Partial<Record<SecuredRate, RatePoint[]>> | null;
  rrp: RrpDay[] | null;
  soma: SomaView | null;
  tga: Trail | null;
  debt: DebtView | null;
  mts: MtsView | null;
  auctioned: TdAuction[] | null;
  upcoming: TdAuction[] | null;
  meta: Record<Key, RatesMeta>;
};

export async function loadRatesExtra(now: number = Date.now(), deps: FeedDeps = {}): Promise<RatesExtraView> {
  const s = await runSections(RATES_PREFIX, ratesSections, now, deps);
  const meta = Object.fromEntries((Object.keys(ratesSections) as Key[]).map((k) => [k, { readAt: s[k].readAt, note: s[k].note }])) as Record<Key, RatesMeta>;
  return {
    secured: s.secured.data,
    rrp: s.rrp.data,
    soma: s.soma.data,
    tga: s.tga.data,
    debt: s.debt.data,
    mts: s.mts.data,
    auctioned: s.auctioned.data,
    upcoming: s.upcoming.data,
    meta,
  };
}

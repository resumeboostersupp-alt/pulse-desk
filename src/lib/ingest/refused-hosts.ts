// The hosts that refused this site, or that the owner ruled out, checked in (backend plan phase 3, feeds round 3,
// 2026-12-08). Until now the list lived only in the builders' briefs and ~/.config/pulse-desk. The reader framework
// (ingest/reader.ts) will not run a reader on one of these hosts, and feeds3.test.ts fails if a warmed feed names one.
//
// scope "everywhere": never contacted by the site or by a builder, by any route (no mirror, copy or other client).
// scope "builder machine": refused to the builders' own machine only; the deployed site's existing readers keep their
//   decisions (Kalshi's API is read by the deployed exchanges lane; SEC data by the deployed collector, owner D1).
// Existing references the site still has to a few of these hosts are an owner decision (backend plan D7), listed in
// the feeds3 report; this file does not change them.
export type RefusedHost = { host: string; scope: "everywhere" | "builder machine"; why: string };

export const REFUSED_HOSTS: readonly RefusedHost[] = [
  { host: "gdeltproject.org", scope: "everywhere", why: "GDELT refused this site; coverage and tone come from the site's own news counts instead" },
  { host: "wikimedia.org", scope: "everywhere", why: "Wikimedia refused automated reads" },
  { host: "wikipedia.org", scope: "everywhere", why: "Wikimedia's page-view and article hosts, same refusal" },
  { host: "stooq.com", scope: "everywhere", why: "refused" },
  { host: "stooq.pl", scope: "everywhere", why: "refused" },
  { host: "fred.stlouisfed.org", scope: "everywhere", why: "FRED's public CSV stopped answering; the FRED API (api.stlouisfed.org, owner key) is the route" },
  { host: "reddit.com", scope: "everywhere", why: "refused" },
  { host: "binance.com", scope: "everywhere", why: "refused" },
  { host: "cmegroup.com", scope: "everywhere", why: "refused" },
  { host: "betfair.com", scope: "everywhere", why: "refused" },
  { host: "www.bls.gov", scope: "everywhere", why: "refused; BLS data comes from api.bls.gov (key) and FRED release dates" },
  { host: "cdn.cboe.com", scope: "everywhere", why: "refused; Cboe indexes come through the Yahoo chart reader" },
  { host: "theocc.com", scope: "everywhere", why: "refused" },
  { host: "api.bybit.com", scope: "everywhere", why: "Bybit refused (2026-12-05); Deribit and Bitfinex carry open interest" },
  { host: "mesonet.agron.iastate.edu", scope: "everywhere", why: "refused (backend plan D7: the weather desk's existing reads are an owner decision)" },
  { host: "metaculus.com", scope: "everywhere", why: "refused" },
  { host: "draftkings.com", scope: "everywhere", why: "refused" },
  { host: "espn.com", scope: "everywhere", why: "refused; the NFL board reads nflverse" },
  { host: "cdn.nba.com", scope: "everywhere", why: "refused" },
  { host: "trends.google.com", scope: "everywhere", why: "Google Trends refused" },
  { host: "site.financialmodelingprep.com", scope: "everywhere", why: "refused automated reads (403); the owner judges its terms" },
  { host: "gasprices.aaa.com", scope: "everywhere", why: "AAA refused (accepted for good, feeds round 2); EIA's weekly average is the labelled fallback" },
  { host: "kalshi.com", scope: "builder machine", why: "Kalshi refuses the builders' machine; the deployed exchanges lane reads its API" },
  { host: "sec.gov", scope: "builder machine", why: "never from the builders' machine; the deployed collector and the Actions runner read SEC data (owner D1)" },
];

/** The refusal that covers a host (the host itself or a parent domain), or null. */
export function refusedHost(host: string, scope: RefusedHost["scope"] | "any" = "everywhere"): RefusedHost | null {
  const h = host.toLowerCase();
  return REFUSED_HOSTS.find((r) => (scope === "any" || r.scope === scope) && (h === r.host || h.endsWith(`.${r.host}`))) ?? null;
}

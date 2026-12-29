// The hosts that refused this site, or that the owner ruled out, checked in (backend plan phase 3, feeds round 3,
// 2026-12-08). Until now the list lived only in the builders' briefs and ~/.config/pulse-desk. The reader framework
// (ingest/reader.ts) will not run a reader on one of these hosts, and feeds3.test.ts fails if a warmed feed names one.
//
// scope "everywhere": never contacted by the site or by a builder, by any route (no mirror, copy or other client).
// scope "builder machine": refused to the builders' own machine only; the deployed site's existing readers keep their
//   decisions (Kalshi's API is read by the deployed exchanges lane; SEC data by the deployed collector, owner D1).
// Existing references the site still has to a few of these hosts are an owner decision (backend plan D7), listed in
// the feeds3 report; this file does not change them.
//
// THE GATE (feeds round 4, 2026-12-08). `gate: true` hosts are stopped at the one place every server request passes
// (net-meter.ts meteredFetch): no reader, probe, retry-after-a-week or page view can reach them, whatever its own pause
// record says. The answer the caller sees is a refusal (403) marked x-pulse-gate, so every reader's existing refusal
// handling applies and nothing left the server. A host leaves the gate only by an owner decision (delete the flag).
// Gated today: api.nasdaq.com (refused the deployed server on 2026-12-08; before this its readers' own records lifted
// after 7 days "for one more try" and the connection check kept probing it), and the "everywhere" hosts no reader has
// asked in the last day of the request tally. NOT gated, though listed: cdn.cboe.com and theocc.com, which answer the
// readers the site already had (backend plan D7). The owner decided on 2026-12-29 that those readers go on, at today's
// pace: `kept` below. They stay on this list so that no new reader is built on them, and one new refusal ends them. And
// wikimedia/wikipedia sit behind page code removed on 2026-12-08 (gated). The Iowa mesonet was gated on 2026-12-14
// (owner: "yes switch the weather desk"): the weather desk reads the Weather Service climate reports instead.
export type RefusedHost = { host: string; scope: "everywhere" | "builder machine"; why: string; gate?: boolean; /** The day the host refused (YYYY-MM-DD), where a page states it. */ since?: string; /** The day the owner decided that the readers running then go on: no new one, no higher rate, and any new refusal ends them (keptHost). */ kept?: string };

export const REFUSED_HOSTS: readonly RefusedHost[] = [
  { host: "centerforpolitics.org", scope: "builder machine", why: "robots.txt answered 403 with a bot check to a builder (media1, Sabato's Crystal Ball feed check); never read by the site", since: "2026-12-21" },
  { host: "www.geekwire.com", scope: "builder machine", why: "its terms page answered 403 to a builder (media7); never read by the site", since: "2026-12-20" },
  { host: "www.fiercebiotech.com", scope: "builder machine", why: "its home page answered 403 to a builder (media7); never read by the site", since: "2026-12-20" },
  { host: "gdeltproject.org", scope: "everywhere", why: "GDELT refused this site; coverage and tone come from the site's own news counts instead", gate: true },
  { host: "wikimedia.org", scope: "everywhere", why: "Wikimedia refused automated reads", gate: true },
  { host: "wikipedia.org", scope: "everywhere", why: "Wikimedia's page-view and article hosts, same refusal", gate: true },
  { host: "stooq.com", scope: "everywhere", why: "refused", gate: true },
  { host: "stooq.pl", scope: "everywhere", why: "refused", gate: true },
  { host: "fred.stlouisfed.org", scope: "everywhere", why: "FRED's public CSV stopped answering; the FRED API (api.stlouisfed.org, owner key) is the route", gate: true },
  { host: "reddit.com", scope: "everywhere", why: "refused", gate: true },
  { host: "binance.com", scope: "everywhere", why: "refused", gate: true },
  { host: "binance.vision", scope: "everywhere", gate: true, since: "2026-12-28", why: "Binance under another name: it refused this site as binance.com, so its public data address is not asked either (src21)" },
  { host: "cmegroup.com", scope: "everywhere", why: "refused", gate: true },
  { host: "betfair.com", scope: "everywhere", why: "refused", gate: true },
  { host: "www.bls.gov", scope: "everywhere", why: "refused; BLS data comes from api.bls.gov (key) and FRED release dates", gate: true },
  { host: "cdn.cboe.com", scope: "everywhere", kept: "2026-12-29", why: "refused earlier, answers now: the owner keeps today's readers (volatility index history, option chains) at today's pace; no new reader, and any new refusal stops them. Other Cboe indexes come through the Yahoo chart reader" },
  { host: "theocc.com", scope: "everywhere", kept: "2026-12-29", why: "refused earlier, answers now: the owner keeps today's reader (marketdata.theocc.com, daily options volume) at today's pace; no new reader, and any new refusal stops it" },
  { host: "api.bybit.com", scope: "everywhere", why: "Bybit refused (2026-12-05); Deribit and Bitfinex carry open interest", gate: true },
  { host: "mesonet.agron.iastate.edu", scope: "everywhere", gate: true, since: "2026-12-14", why: "refused list; gated 2026-12-14 by owner decision D7 (\"yes switch the weather desk\"): the weather desk's station days and month rain now come from the Weather Service climate reports (api.weather.gov), kept in the site's own store, with NOAA's daily summaries for older days" },
  { host: "barttorvik.com", scope: "everywhere", gate: true, since: "2026-12-28", why: "its robots.txt disallows /*.json for every program, the file the T-Rank line on college basketball questions was read from, and no terms say otherwise (bp14); the reader was removed (bp15)" },
  { host: "bea.gov", scope: "everywhere", gate: true, since: "2026-12-28", why: "stopped by the owner on 2026-12-28: its robots.txt disallows every path for programs" },
  { host: "cnbc.com", scope: "everywhere", gate: true, since: "2026-12-28", why: "stopped by the owner on 2026-12-28: its robots.txt disallows every path but for one search engine" },
  { host: "bankofcanada.ca", scope: "everywhere", gate: true, since: "2026-12-28", why: "stopped by the owner on 2026-12-28: its terms page answered 403 to a builder, so its terms could not be read" },
  { host: "cbssports.com", scope: "everywhere", gate: true, since: "2026-12-28", why: "stopped by the owner on 2026-12-28: its publisher's terms forbid automated gathering, though its robots.txt allows the file that was read" },
  { host: "federalregister.gov", scope: "everywhere", gate: true, since: "2026-12-28", why: "stopped by the owner on 2026-12-28: it showed a bot check to a builder" },
  { host: "boxofficemojo.com", scope: "everywhere", gate: true, since: "2026-12-28", why: "stopped by the owner on 2026-12-28: its terms forbid robots and screen scraping" },
  { host: "billboard.com", scope: "everywhere", gate: true, since: "2026-12-28", why: "stopped by the owner on 2026-12-28: its terms forbid tools that aggregate or analyse its content" },
  { host: "metaculus.com", scope: "everywhere", why: "refused", gate: true },
  { host: "draftkings.com", scope: "everywhere", why: "refused", gate: true },
  { host: "espn.com", scope: "everywhere", why: "refused; the NFL board reads nflverse", gate: true },
  { host: "cdn.nba.com", scope: "everywhere", why: "refused", gate: true },
  { host: "trends.google.com", scope: "everywhere", why: "Google Trends refused", gate: true },
  { host: "site.financialmodelingprep.com", scope: "everywhere", why: "refused automated reads (403); the owner judges its terms", gate: true },
  { host: "gasprices.aaa.com", scope: "everywhere", why: "AAA refused (accepted for good, feeds round 2); EIA's weekly average is the labelled fallback", gate: true },
  { host: "api.nasdaq.com", scope: "everywhere", gate: true, since: "2026-12-08", why: "refused the deployed server (403) on 2026-12-08; company figures come from SEC filings, the earnings calendar from Alpha Vantage (owner key), insider trades from SEC Form 4; option chains and analyst forecasts wait for an owner decision" },
  { host: "apnews.com", scope: "everywhere", why: "AP's feed refused automated reads (403) on 2026-12-08", gate: true },
  { host: "vlab.noaa.gov", scope: "everywhere", why: "refused (403) on 2026-12-08 (the LAMP archive page)", gate: true },
  { host: "kalshi.com", scope: "builder machine", why: "Kalshi refuses the builders' machine; the deployed exchanges lane reads its API" },
  { host: "api-sports.io", scope: "builder machine", why: "answered 403 to the builders' machine on 2026-12-09 (terms unread); on hold" },
  { host: "support.tomorrow.io", scope: "builder machine", why: "answered 403 to the builders' machine on 2026-12-09 (terms page)" },
  { host: "data.worldbank.org", scope: "builder machine", why: "answered 403 to the builders' machine on 2026-12-09; the deployed readers' World Bank reads are unaffected" },
  { host: "www.benzinga.com", scope: "builder machine", why: "its API page answered 403 to the builders' machine on 2026-12-09; the deployed news lane's own read is a separate question for the next feed audit" },
  { host: "sec.gov", scope: "builder machine", why: "never from the builders' machine; the deployed collector and the Actions runner read SEC data (owner D1)" },
  { host: "www.dol.gov", scope: "builder machine", why: "robots.txt answered 403 to the builders' machine on 2026-12-14 (betsmedia4, Labor Department news feed check); not asked again" },
  { host: "data.api.abs.gov.au", scope: "builder machine", since: "2026-12-14", why: "the Australian Bureau of Statistics data API answered 403 (\"Request blocked\") to robots.txt from the builders' machine on 2026-12-14 (sources2); not asked again, and www.abs.gov.au is not used to go around it" },
  { host: "rigcount.bakerhughes.com", scope: "builder machine", since: "2026-12-14", why: "Baker Hughes' rig count site answered 403 to robots.txt from the builders' machine on 2026-12-14 (sources2); not asked again" },
  { host: "www.faa.gov", scope: "builder machine", since: "2026-12-14", why: "robots.txt answered 403 to the builders' machine on 2026-12-14 (sources2, FAA newsroom feed check); not asked again" },
  { host: "www.fdic.gov", scope: "builder machine", since: "2026-12-14", why: "robots.txt answered 403 to the builders' machine on 2026-12-14 (media6 source check); not asked again" },
  { host: "www.cpsc.gov", scope: "builder machine", since: "2026-12-14", why: "robots.txt answered 403 to the builders' machine on 2026-12-14 (media6 source check); not asked again" },
  { host: "www.nrc.gov", scope: "builder machine", since: "2026-12-14", why: "robots.txt answered 403 to the builders' machine on 2026-12-14 (media6 source check); not asked again" },
  { host: "api.nhtsa.gov", scope: "builder machine", since: "2026-12-14", why: "robots.txt answered 403 to the builders' machine on 2026-12-14 (media6 source check); not asked again" },
  { host: "www.ferc.gov", scope: "builder machine", since: "2026-12-14", why: "the news feed answered 403 with a bot check to the builders' machine on 2026-12-14 (media6 source check); not asked again" },
];

/** The refusal that covers a host (the host itself or a parent domain), or null. */
export function refusedHost(host: string, scope: RefusedHost["scope"] | "any" = "everywhere"): RefusedHost | null {
  const h = host.toLowerCase();
  return REFUSED_HOSTS.find((r) => (scope === "any" || r.scope === scope) && (h === r.host || h.endsWith(`.${r.host}`))) ?? null;
}

/** The listed host whose running readers the owner keeps (weak48), or null. One new refusal of any kind ends them (stored-pauses.ts). */
export const keptHost = (host: string): RefusedHost | null => {
  const r = refusedHost(host);
  return r?.kept && !r.gate ? r : null;
};

/**
 * OWNER PAUSES (weak3, owner 2026-12-24: "yes" to pausing EIA). A host the owner paused is stopped at the same gate as a
 * refused one (net-meter.ts meteredFetch answers 403 marked x-pulse-gate, so every reader's refusal handling applies and
 * nothing leaves the server), but it is not a refusal and is not on REFUSED_HOSTS: health and the source watch say
 * "paused (owner 2026-12-24)". Reversible in code: set OWNER_PAUSE_ON to false (or delete a row) and the readers ask again
 * on their own schedules. Both EIA hosts refused most reads in the week before (api.eia.gov 76 of 76 on 2026-12-23,
 * www.eia.gov 50 of 71); EIA's weekly storage report still comes from ir.eia.gov (not paused).
 */
export const OWNER_PAUSE_ON = true;
export type OwnerPause = { host: string; since: string; why: string };
export const OWNER_PAUSES: readonly OwnerPause[] = [
  { host: "api.eia.gov", since: "2026-12-24", why: "paused (owner 2026-12-24): the EIA API refused the deployed server on every read of 2026-12-23" },
  { host: "www.eia.gov", since: "2026-12-24", why: "paused (owner 2026-12-24): EIA's history pages refused most reads of 2026-12-23" },
];
export const OWNER_PAUSE_WORDS = "paused (owner 2026-12-24)";

/** The owner's pause covering a host (exact host only), or null; none while OWNER_PAUSE_ON is false. */
export function ownerPausedHost(host: string, on: boolean = OWNER_PAUSE_ON): OwnerPause | null {
  if (!on) return null;
  const h = String(host ?? "").toLowerCase();
  return OWNER_PAUSES.find((p) => p.host === h) ?? null;
}

/** The gated refusal (or owner pause) covering a host (never contacted by the server, by any route), or null. */
export function gatedHost(host: string): (RefusedHost & { ownerPause?: true }) | null {
  const h = String(host ?? "").toLowerCase();
  if (!h) return null;
  const refused = REFUSED_HOSTS.find((r) => r.gate === true && (h === r.host || h.endsWith(`.${r.host}`)));
  if (refused) return refused;
  const paused = ownerPausedHost(h);
  return paused ? { host: paused.host, scope: "everywhere", why: paused.why, gate: true, since: paused.since, ownerPause: true } : null;
}

/** How a page names a gated host: "paused (owner 2026-12-24)" for an owner pause, else the refusal words given. */
export const gateWords = (hosts: readonly string[], refusedWords: string): string =>
  hosts.length > 0 && hosts.every((h) => gatedHost(h)?.ownerPause) ? OWNER_PAUSE_WORDS : refusedWords;

// Free sources, round 1 of 10 (owner 2026-12-24): one row per source added, with the clause from the provider's own
// page that allows this use (each page read once, with a plain request, 2026-12-24; robots.txt read first), the
// provider's limit, the site's own budget under it, and what it feeds. Quotes and the candidates turned down:
// research/src1/candidates.md and research/src1/audit.md. Pure: no request, no clock, no key (none of these needs one).
export type S1Source = {
  id: string;
  name: string;
  /** The one host the reader asks. */
  host: string;
  /** robots.txt as read. */
  robots: string;
  /** The clause that allows automated use, quoted from the provider's page. */
  terms: string;
  termsPage: string;
  /** Read only while the site is personal and non-commercial (site-terms.ts SITE_NONCOMMERCIAL). */
  personal: boolean;
  /** The provider's limit in its own words. */
  limit: string;
  /** The site's cap (ingest/quota.ts id) and cadence. */
  quota: string;
  budget: string;
  credit: string;
  feeds: string;
  keys: readonly string[];
};

export const S1_SOURCES: readonly S1Source[] = [
  {
    id: "cflmi",
    name: "Chicago Fed Labor Market Indicators (real-time unemployment rate forecast)",
    host: "api.data.chicagofed.org",
    robots: "www.chicagofed.org/robots.txt is empty (no rules); api.data.chicagofed.org is already read for the NFCI and CARTS files",
    terms: "\"The Federal Reserve Bank of Chicago hereby grants permission to reproduce written materials in which the Federal Reserve Bank of Chicago owns the copyright, provided that reproduction is not for the purpose of private and/or commercial gain and the materials are appropriately credited to the Federal Reserve Bank of Chicago.\"",
    termsPage: "https://www.chicagofed.org/utilities/legal-notices",
    personal: true,
    limit: "No limit published; the file is the bank's own download centre table, updated twice a month",
    quota: "cflmi",
    budget: "1 request every 12 hours (2 a day; cap 4 a day)",
    credit: "Federal Reserve Bank of Chicago, Chicago Fed Labor Market Indicators",
    feeds: "Economy tab (the Chicago Fed card) and the outside view of every unemployment-rate question: the bank's forecast of the coming BLS unemployment rate, beside the price. Context: no chance is drawn from it",
    keys: ["feed:s1-cflmi"],
  },
  {
    id: "sleeper",
    name: "Sleeper (NFL trending adds and drops, injury status)",
    host: "api.sleeper.app",
    robots: "api.sleeper.app/robots.txt bans nothing (its two lines are comments); sleeper.com/robots.txt: \"Allow: /\"",
    terms: "\"The Sleeper API is a read-only HTTP API that is free to use for non-commercial purposes\"; \"No API Token is necessary\"; \"Please give attribution to Sleeper you are using our trending data.\"",
    termsPage: "https://docs.sleeper.com/",
    personal: true,
    limit: "\"stay under 1000 API calls per minute, otherwise, you risk being IP-blocked\"; the players file \"once per day at most\" (about 5 MB)",
    quota: "sleeper",
    budget: "the players file once a day; the add and drop lists every 2 hours (25 requests a day; cap 10 a minute, 40 a day)",
    credit: "Trending data: Sleeper",
    feeds: "NFL tab injury section: the players fantasy managers add and drop most (a quick read of role news), and Sleeper's injury status beside the official report's",
    keys: ["feed:s1-sleeper-players", "feed:s1-sleeper-trending"],
  },
  {
    id: "rocketlaunch",
    name: "RocketLaunch.Live (next five launches)",
    host: "fdo.rocketlaunch.live",
    robots: "fdo.rocketlaunch.live/robots.txt disallows only /user, /users/, /poll-next-launch, /poll-launches, /contribute and /premium/; \"launch schedules are meant to be found\"",
    terms: "rocketlaunch.live/api: \"The next five launches are accessible freely using the following HTTP GET shortcut request\"; rocketlaunch.live/llms.txt: \"Next 5 launches (free, no key required)\", \"Please cite rocketlaunch.live when using this data.\"",
    termsPage: "https://www.rocketlaunch.live/api",
    personal: false,
    limit: "No rate published for the free feed; the full API is for paying members only (not used)",
    quota: "rocketlaunch",
    budget: "1 request every 3 hours (8 a day; cap 12 a day)",
    credit: "Launch schedule: RocketLaunch.Live",
    feeds: "The outside view of launch questions: a second schedule beside Launch Library 2, so a slipped date shows when the two disagree",
    keys: ["feed:s1-rocketlaunch"],
  },
];

export const s1ById = (id: string): S1Source | undefined => S1_SOURCES.find((s) => s.id === id);

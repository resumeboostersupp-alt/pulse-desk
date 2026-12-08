// Launch Library 2 (ll.thespacedevs.com, no key, about 15 requests an hour for callers without one): for questions
// on whether a named rocket launches by a date, or how many launches a rocket or company makes in a period. It
// reads the next launch the database lists for that rocket (its scheduled time, called "NET" for "no earlier than",
// and its status), and how many have flown so far in the period. Context only: a schedule is not a chance, and
// launch dates slip far more often than they hold.

import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";

export type Vehicle = {
  key: string;
  /** The rocket's name as a reader would know it. */
  name: string;
  /** Words in a title that name it. */
  words: RegExp;
  /** How Launch Library names its launches: "<Rocket> | <Mission>". */
  prefix: RegExp;
  /** The search word sent to Launch Library. */
  search: string;
};

export const VEHICLES: Vehicle[] = [
  { key: "starship", name: "Starship", words: /\bstarship\b/i, prefix: /^Starship\b/, search: "starship" },
  { key: "new-glenn", name: "New Glenn", words: /\bnew glenn\b/i, prefix: /^New Glenn\b/, search: "new glenn" },
  { key: "neutron", name: "Neutron", words: /\bneutron (rocket|launch)|rocket lab['’]?s? neutron\b|\bneutron\b(?=.*\b(rocket lab|launch|lift))/i, prefix: /^Neutron\b/, search: "neutron" },
  { key: "falcon-heavy", name: "Falcon Heavy", words: /\bfalcon heavy\b/i, prefix: /^Falcon Heavy\b/, search: "falcon heavy" },
  { key: "vulcan", name: "Vulcan", words: /\bvulcan( centaur)?\b(?=.*\b(ula|launch|rocket|lift))|\bula['’]?s? vulcan\b/i, prefix: /^Vulcan\b/, search: "vulcan" },
  { key: "ariane-6", name: "Ariane 6", words: /\bariane ?6\b/i, prefix: /^Ariane 6\d?\b/, search: "ariane 6" },
  { key: "sls", name: "SLS (Space Launch System)", words: /\bsls\b|\bspace launch system\b|\bartemis (ii|iii|2|3)\b/i, prefix: /^SLS\b/, search: "sls" },
];

export type Company = { key: string; name: string; words: RegExp; lsp: string };
export const COMPANIES: Company[] = [
  { key: "spacex", name: "SpaceX", words: /\bspacex\b/i, lsp: "SpaceX" },
  { key: "rocket-lab", name: "Rocket Lab", words: /\brocket lab\b/i, lsp: "Rocket Lab" },
  { key: "blue-origin", name: "Blue Origin", words: /\bblue origin\b/i, lsp: "Blue Origin" },
  { key: "ula", name: "United Launch Alliance", words: /\bula\b|\bunited launch alliance\b/i, lsp: "United Launch Alliance" },
];

export type LaunchQuestion =
  | { kind: "by-date"; vehicle: Vehicle; deadline: number | null; flight: number | null }
  | { kind: "count"; vehicle: Vehicle | null; company: Company | null; start: number; end: number };

/** Questions about something other than whether or how often a rocket lifts off. */
const NOT_LIFTOFF = /reusab|catch|chopstick|explod|blow up|splash ?down|booster land|land(s|ing)? (on|at)|crew(ed)?\b|astronaut|refuel|propellant transfer|orbit(al)? (insertion|refill)|\bipo\b|valuation|market cap|stock|shares|revenue|contract|mars\b|moon landing|lunar landing|land on the moon|tesla|starlink (subscribers|users|customers)|faa (license|approval)|investigation|scrub|delay(ed)? (by|until)|tower|deploy|payload|satellite count|record|speed|altitude record|fastest|first stage|second stage|ship \d+ (land|catch)|anomal|failure|fail\b|success(ful)? (splash|land|catch|orbit)/i;

const LAUNCH_SITE = /\bflorida\b|\bcape canaveral\b|\bkennedy\b|\bksc\b|\blc-?39|\bslc-?\d|\bvandenberg\b|\btexas\b|\bstarbase\b|\bboca chica\b|\bwallops\b|\bnew zealand\b|\bmahia\b|\bfrom (the )?(pad|site|cape)\b/i;

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const pad = (n: number) => String(n).padStart(2, "0");
const NAMED_DATE = /\b(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d\d)\b/i;

/** End of a written calendar date in New York time, as ms (11:59 PM ET, the usual deadline wording). */
export function endOfDayEt(text: string): number | null {
  const m = text.match(NAMED_DATE);
  if (!m) return null;
  const month = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1;
  const date = `${m[3]}-${pad(month)}-${pad(Number(m[2]))}`;
  const base = Date.parse(`${date}T23:59:59Z`);
  if (!Number.isFinite(base)) return null;
  // New York is UTC-4 from mid-March to early November, UTC-5 otherwise; the US rule is close enough at day scale.
  const summer = month > 3 && month < 11 || (month === 3 && Number(m[2]) >= 14) || (month === 11 && Number(m[2]) < 7);
  return base + (summer ? 4 : 5) * 3600_000;
}

/** The first "by <date>" in a question's rules, as the end of that day in New York time. */
export function rulesDeadline(rules: string): number | null {
  for (const m of rules.matchAll(/\b(?:by|before)\s+([A-Za-z]+\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+20\d\d)/g)) {
    const t = endOfDayEt(m[1]);
    if (t != null) return t;
  }
  return null;
}

const labelOf = (q: OutsideQuestion) => (q.outcomes?.length === 1 ? q.outcomes[0].label : "");
/** Several outcomes that are not a plain yes/no pair: each is its own deadline ("December 15", "December 31"). */
const manyDeadlines = (q: OutsideQuestion) => (q.outcomes?.length ?? 0) > 1 && !(q.outcomes!.length === 2 && q.outcomes!.every((o) => /^(yes|no)$/i.test(o.label.trim())));

/**
 * Whether a question asks if a named rocket lifts off by a date, or how many launches a rocket or company makes in a
 * period. Strict: one rocket (or one company for counts), liftoff wording, a deadline written in the title, the
 * single outcome, or the rules, and nothing about landings, catches, crews, money or records.
 */
export function matchLaunchQuestion(q: OutsideQuestion, now: number): LaunchQuestion | null {
  const title = q.title ?? "";
  const rules = q.rules ?? "";
  if (/sport/i.test(q.category ?? "")) return null;
  if (NOT_LIFTOFF.test(title)) return null;
  // A launch from a named site or region ("Starship Florida Launch") is a narrower event than the rocket's next launch.
  if (LAUNCH_SITE.test(title) || /\blaunch(es)?\s+from\s+(a\s+)?(launch\s+)?(pad|site|complex)\s+in\b/i.test(rules)) return null;
  const vehicles = VEHICLES.filter((v) => v.words.test(title));
  if (vehicles.length > 1) return null;
  const vehicle = vehicles[0] ?? null;
  const count = /\bhow many\b|\bnumber of\b|\blaunches (in|during) 20\d\d\b/i.test(title);
  if (count) {
    if (!/\blaunch(es)?\b|\bflights?\b/i.test(title)) return null;
    const companies = COMPANIES.filter((c) => c.words.test(title));
    if (companies.length > 1 || (!vehicle && !companies.length)) return null;
    // A rocket's own count when a rocket is named ("How many SpaceX Starship launches"), else the company's.
    const company = vehicle ? null : companies[0];
    const year = [...new Set([...title.matchAll(/\b(20\d\d)\b/g)].map((m) => m[1]))];
    if (year.length !== 1) return null;
    const start = Date.parse(`${year[0]}-01-01T05:00:00Z`);
    const end = Date.parse(`${Number(year[0]) + 1}-01-01T04:59:59Z`);
    if (end < now) return null;
    return { kind: "count", vehicle, company, start, end };
  }
  if (!vehicle) return null;
  if (!/\blaunch(es|ed)?\b|\blift ?off\b|\bflight( test)?\b|\bfly\b|\bflies\b/i.test(title)) return null;
  if (!/\blaunch|\blift(s)? off|\bliftoff/i.test(rules)) return null;
  const flight = title.match(/\bflight(?: test)?\s+(\d{1,3})\b/i);
  // One question with several date outcomes has no single deadline: the schedule is read, but not set against one.
  if (manyDeadlines(q)) {
    if (q.closesAt && Date.parse(q.closesAt) < now) return null;
    return { kind: "by-date", vehicle, deadline: null, flight: flight ? Number(flight[1]) : null };
  }
  const deadline = endOfDayEt(labelOf(q)) ?? endOfDayEt(title) ?? rulesDeadline(rules);
  if (deadline == null || deadline < now) return null;
  return { kind: "by-date", vehicle, deadline, flight: flight ? Number(flight[1]) : null };
}

export type Launch = { name: string; net: number; status: string; statusName: string; precision: string | null; url: string | null; provider: string };

/** The launches in a Launch Library list body (mode=list), and its total count. */
export function parseLaunches(body: unknown): { count: number; launches: Launch[] } | null {
  const b = body as { count?: unknown; results?: unknown } | null;
  if (!b || typeof b.count !== "number" || !Array.isArray(b.results)) return null;
  const launches: Launch[] = [];
  for (const r of b.results as Array<Record<string, unknown> | null>) {
    if (!r || typeof r.name !== "string" || typeof r.net !== "string") continue;
    const net = Date.parse(r.net);
    if (!Number.isFinite(net)) continue;
    const status = r.status as { abbrev?: unknown; name?: unknown } | undefined;
    const precision = r.net_precision as { name?: unknown } | undefined;
    launches.push({
      name: r.name,
      net,
      status: typeof status?.abbrev === "string" ? status.abbrev : "",
      statusName: typeof status?.name === "string" ? status.name : "",
      precision: typeof precision?.name === "string" ? precision.name : null,
      url: null,
      provider: typeof r.lsp_name === "string" ? r.lsp_name : "",
    });
  }
  return { count: b.count, launches };
}

/** The status in plain words. */
export function statusWords(l: Launch): string {
  switch (l.status) {
    case "Go": return "go for launch";
    case "TBC": return "date to be confirmed";
    case "TBD": return "date not yet set (a placeholder)";
    case "Hold": return "on hold";
    case "In Flight": return "in flight";
    case "Success": return "flew successfully";
    case "Failure": return "failed";
    case "Partial Failure": return "partly failed";
    default: return l.statusName ? l.statusName.toLowerCase() : "status unknown";
  }
}

const day = (t: number) => new Date(t).toISOString().slice(0, 10);
/** A deadline's calendar date in New York time, as the question writes it. */
export const etDay = (t: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(t));

/** How exactly a date is known, in words: "to the minute", "month only". */
export function precisionWords(p: string | null): string {
  if (!p) return "";
  if (/second|minute|hour/i.test(p)) return "";
  if (/day/i.test(p)) return " (day only)";
  if (/month/i.test(p)) return " (month only, a rough estimate)";
  return ` (${p.toLowerCase()} only, a rough estimate)`;
}

export type LaunchInputs = { question: OutsideQuestion; match: LaunchQuestion; now: number; upcoming: Launch[] | null; previous: { count: number; launches: Launch[] } | null };

/** The reads for a matched question. */
export function buildLaunchReads(input: LaunchInputs): OutsideRead[] {
  const { match, now, upcoming, previous } = input;
  const asOf = new Date(now).toISOString();
  const reads: OutsideRead[] = [];
  const base = { source: "Launch Library 2 (The Space Devs)", asOf };
  if (match.kind === "by-date") {
    const v = match.vehicle;
    const own = (upcoming ?? []).filter((l) => v.prefix.test(l.name)).sort((a, b) => a.net - b.net);
    const wanted = match.flight != null ? own.find((l) => new RegExp(`\\bflight (test )?${match.flight}\\b`, "i").test(l.name)) : own[0];
    const last = (previous?.launches ?? []).filter((l) => v.prefix.test(l.name)).sort((a, b) => b.net - a.net)[0];
    const what = match.flight != null ? `${v.name} Flight ${match.flight}` : `the next ${v.name} launch`;
    if (upcoming) {
      const deadline = match.deadline;
      const versus = wanted && deadline != null ? `, which is ${wanted.net <= deadline ? "on or before" : "after"} this question's deadline of ${etDay(deadline)}` : "";
      reads.push({
        ...base,
        id: "launch-library-next",
        url: LAUNCH_PAGE,
        label: `Scheduled date of ${what}`,
        value: wanted ? `${day(wanted.net)}${precisionWords(wanted.precision)}, ${statusWords(wanted)}` : "Not listed",
        detail: wanted
          ? `Launch Library lists "${wanted.name}" no earlier than ${day(wanted.net)} (UTC)${versus}. "No earlier than" dates for new rockets usually slip, often by weeks, so this is a schedule, not a forecast.`
          : `Launch Library lists no upcoming launch named ${what.replace(/^the /, "")}${own.length ? `; the next ${v.name} launch it lists is "${own[0].name}" on ${day(own[0].net)}${precisionWords(own[0].precision)}` : ""}. It sometimes names a flight by its mission rather than its number, and often adds a flight only once a date is announced, so a missing entry is not proof it will not fly.`,
        asOf,
      });
    }
    if (last) {
      reads.push({
        ...base,
        id: "launch-library-last",
        url: LAUNCH_PAGE,
        label: `Most recent ${v.name} launch`,
        value: `${day(last.net)}, ${statusWords(last)}`,
        detail: `"${last.name}". The gap since the last flight is a rough guide to the pace; it does not account for investigations or pad work announced since.`,
        asOf,
      });
    }
    return reads;
  }
  const who = match.vehicle?.name ?? match.company?.name ?? "";
  if (!previous) return [];
  const flown = match.vehicle ? previous.launches.filter((l) => match.vehicle!.prefix.test(l.name)) : null;
  const soFar = flown ? flown.length : previous.count;
  const outcomes = flown ? `${flown.filter((l) => l.status === "Success").length} listed as successful` : "";
  const firm = (upcoming ?? []).filter((l) => l.net <= match.end && (l.status === "Go" || l.status === "TBC") && (!match.vehicle || match.vehicle.prefix.test(l.name)));
  const year = new Date(match.end - 86400_000).getUTCFullYear();
  reads.push({
    ...base,
    id: "launch-library-count",
    url: LAUNCH_PAGE,
    label: `${who} launches so far in ${year}`,
    value: `${soFar}${outcomes ? ` (${outcomes})` : ""}${upcoming ? `; ${firm.length} more with a firm date before the year ends` : ""}`,
    detail: `Counted from Launch Library's record of launches since January 1, ${year}, counting attempts whatever their result. ${upcoming ? `"Firm date" means listed as go or to be confirmed; placeholder dates are left out, and some launches are added only days ahead. ` : ""}The question may count differently (for example only flights that reach space, or a company's own tally), so read the rules before comparing.`,
    asOf,
  });
  return reads;
}

/** A page a person can open with the same launch schedule (thespacedevs.com has no public page per launch). */
export const LAUNCH_PAGE = "https://nextspaceflight.com/launches/";

const HEADERS = { "User-Agent": "PulseDesk/1.0", Accept: "application/json" };
const API = "https://ll.thespacedevs.com/2.2.0/launch";

// Launch Library allows about 15 requests an hour without a key, so answers are kept for 20 minutes and shared by
// every question that asks the same thing.
const CACHE = new Map<string, { at: number; body: unknown }>();
const CACHE_MS = 20 * 60_000;
/** After a refusal (429 or 403) nothing is sent for an hour: the allowance is per hour, and retrying only extends it. */
let refusedAt = -Infinity;
const REFUSED_MS = 60 * 60_000;

async function getJson(url: string, now: number): Promise<unknown> {
  const hit = CACHE.get(url);
  if (hit && now - hit.at < CACHE_MS) return hit.body;
  if (now - refusedAt < REFUSED_MS) return null;
  try {
    const res = await politeFetch(url, { headers: HEADERS, signal: AbortSignal.timeout(8000) });
    if (res.status === 429 || res.status === 403) refusedAt = now;
    if (res.status !== 200) return null;
    const text = await res.text();
    if (!text.trim().startsWith("{")) return null;
    const body = JSON.parse(text);
    CACHE.set(url, { at: now, body });
    return body;
  } catch {
    return null;
  }
}

const iso = (t: number) => new Date(t).toISOString().slice(0, 19) + "Z";

export const launchesReader: OutsideReader = async (question, now) => {
  try {
    const match = matchLaunchQuestion(question, now);
    if (!match) return [];
    if (match.kind === "by-date") {
      const v = match.vehicle;
      const yearAgo = Date.parse(`${new Date(now).getUTCFullYear() - 1}-01-01T00:00:00Z`);
      const [up, prev] = await Promise.all([
        getJson(`${API}/upcoming/?search=${encodeURIComponent(v.search)}&limit=20&mode=list&ordering=net`, now),
        getJson(`${API}/previous/?search=${encodeURIComponent(v.search)}&net__gte=${iso(yearAgo)}&limit=20&mode=list`, now),
      ]);
      const upcoming = parseLaunches(up)?.launches ?? null;
      const previous = parseLaunches(prev);
      if (!upcoming && !previous) return [];
      return buildLaunchReads({ question, match, now, upcoming, previous });
    }
    const filter = match.vehicle ? `search=${encodeURIComponent(match.vehicle.search)}` : `lsp__name=${encodeURIComponent(match.company!.lsp)}`;
    const [prev, up] = await Promise.all([
      getJson(`${API}/previous/?${filter}&net__gte=${iso(match.start)}&limit=${match.vehicle ? 50 : 1}&mode=list`, now),
      getJson(`${API}/upcoming/?${filter}&net__lte=${iso(match.end)}&limit=100&mode=list&ordering=net`, now),
    ]);
    const previous = parseLaunches(prev);
    if (!previous) return [];
    // A rocket's count is taken from the listed launches (the search can catch other rockets' missions); a listing
    // longer than one page cannot be counted that way.
    if (match.vehicle && previous.count > previous.launches.length) return [];
    return buildLaunchReads({ question, match, now, upcoming: parseLaunches(up)?.launches ?? null, previous });
  } catch {
    return [];
  }
};

export default launchesReader;

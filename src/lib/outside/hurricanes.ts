// US National Hurricane Center (nhc.noaa.gov, no key): for questions on named storms, landfalls and season counts
// in the Atlantic or eastern/central Pacific, what is active now (CurrentStorms.json) and the season's storms so far
// (the advisory archive for the year, which lists every storm NHC has advised on with its strongest stage).
// Context only: neither is a chance for anything.

import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";

export type Basin = "al" | "ep" | "cp";
export const BASIN_NAME: Record<Basin, string> = { al: "Atlantic", ep: "eastern Pacific", cp: "central Pacific" };

export type StormQuestion = {
  /** The basin the question is about, or null when only a storm name ties it to one. */
  basin: Basin | null;
  year: number;
  /** A storm's name written in the title ("Hurricane Melissa"), upper case, or null. */
  storm: string | null;
  topic: "count" | "landfall" | "storm";
};

const SPORTS = /\b(carolina|miami)\s+hurricanes\b|\bcanes\b|hurricanes?\s+(vs\.?|v\.?|at|win|beat|cover|score)\b|\b(vs\.?|at|beat)\s+(the\s+)?hurricanes\b|\b(nhl|ncaa|acc|stanley cup|playoffs?|bowl|game|match|season record|wins?)\b/i;
/** Storms in other basins, which NHC does not cover. */
const OTHER_BASIN = /typhoon|cyclone\s+\w+\s+(in|hit)|western pacific|indian ocean|bay of bengal|arabian sea|australia|philippines|japan|taiwan|china|india|bangladesh|madagascar|mozambique/i;
/** Things a storm word appears in that are not about the weather itself. */
const NOT_WEATHER = /\binsur|cat(astrophe)? bond|\bstock|\bfema\b|budget|funding|price|gas|oil|orange juice|\bfutures\b|movie|film|song|album|anniversary|lawsuit|death toll|deaths|killed|damage|cost|power outage/i;
const ATLANTIC = /\batlantic\b|\bgulf\b|\bcaribbean\b|\bflorida\b|\btexas\b|\blouisiana\b|\bmississippi\b|\balabama\b|\bgeorgia\b|\bnorth carolina\b|\bsouth carolina\b|\bvirginia\b|\bnew york\b|\bnew england\b|\bpuerto rico\b|\bcuba\b|\bjamaica\b|\bbahamas\b|\bbermuda\b|\bhaiti\b|\bdominican\b|\bus landfall\b|\bu\.s\.|\b(?:us|united states|continental us|conus)\b/i;
const EAST_PACIFIC = /\beastern pacific\b|\beast pacific\b|\bnortheast pacific\b|\bbaja\b/i;
const CENTRAL_PACIFIC = /\bcentral pacific\b|\bhawaii\b/i;
/** Words that look like a name after "Hurricane" but are not one. */
const NOT_NAMES = new Set(["SEASON", "CENTER", "CENTRE", "HUNTERS", "WATCH", "WARNING", "LANDFALL", "CATEGORY", "STRENGTH", "FORCE", "MAKE", "MAKES", "HIT", "HITS", "BEFORE", "BY", "IN", "THIS", "NEXT", "WILL", "SEASONS", "NAMED", "COUNT", "ACTIVITY", "PREP", "PREPAREDNESS"]);

/**
 * Whether a question is about a tropical storm or hurricane that NHC advises on. Strict: storm words in the title,
 * not a sports team, not another basin's storm (typhoons, Indian Ocean cyclones), not money, damage or deaths, a
 * recognisable topic, and one basin (or a storm name to find it by).
 */
export function matchStormQuestion(q: OutsideQuestion, now: number): StormQuestion | null {
  const title = q.title ?? "";
  const rules = q.rules ?? "";
  if (/sport/i.test(q.category ?? "")) return null;
  if (!/\bhurricanes?\b|\btropical storms?\b|\bnamed storms?\b|\btropical cyclones?\b|\bsubtropical storms?\b/i.test(title)) return null;
  if (SPORTS.test(title) || OTHER_BASIN.test(title) || NOT_WEATHER.test(title)) return null;
  const nameMatch = title.match(/\b(?:Hurricane|Tropical Storm|Subtropical Storm)\s+([A-Z][a-z]+)\b/);
  const storm = nameMatch && !NOT_NAMES.has(nameMatch[1].toUpperCase()) ? nameMatch[1].toUpperCase() : null;
  let topic: StormQuestion["topic"] | null = null;
  if (/\bhow many\b|\bnumber of\b|\bnamed storms\b|\bhurricanes\b.*\bseason\b|\bseason\b.*\b(hurricanes|named storms)\b|\bmore than \d+\b|\bat least \d+\b/i.test(title)) topic = "count";
  else if (/\blandfall\b|\bmake[s]? landfall\b|\bhit(s)?\b|\bstrike(s)?\b/i.test(title)) topic = "landfall";
  else if (storm) topic = "storm";
  if (!topic) return null;
  const text = `${title} ${rules.slice(0, 600)}`;
  const flags: Basin[] = [];
  if (ATLANTIC.test(title) || (!EAST_PACIFIC.test(title) && !CENTRAL_PACIFIC.test(title) && /\batlantic\b/i.test(rules))) flags.push("al");
  if (EAST_PACIFIC.test(title) || (!flags.length && EAST_PACIFIC.test(text))) flags.push("ep");
  if (CENTRAL_PACIFIC.test(title) || (!flags.length && CENTRAL_PACIFIC.test(text))) flags.push("cp");
  if (flags.length > 1) return null;
  const basin = flags[0] ?? null;
  if (!basin && !storm) return null;
  const years = [...new Set([...title.matchAll(/\b(20\d\d)\b/g)].map((m) => Number(m[1])))];
  const thisYear = new Date(now).getUTCFullYear();
  if (years.length > 1) return null;
  const year = years[0] ?? thisYear;
  if (year !== thisYear) return null;
  return { basin, year, storm, topic };
}

export type ActiveStorm = {
  name: string;
  basin: Basin | null;
  /** NHC's class code: TD, TS, HU, STD, STS, PTC, PC. */
  classification: string;
  /** Maximum sustained wind, knots. */
  knots: number | null;
  lat: number | null;
  lon: number | null;
  lastUpdate: string | null;
  advisoryUrl: string | null;
};

const CLASS_WORDS: Record<string, string> = { TD: "Tropical depression", STD: "Subtropical depression", TS: "Tropical storm", STS: "Subtropical storm", HU: "Hurricane", PTC: "Potential tropical cyclone", PC: "Post-tropical cyclone", TY: "Typhoon" };

/** The storms in a CurrentStorms.json body. */
export function parseCurrentStorms(body: unknown): ActiveStorm[] | null {
  const list = (body as { activeStorms?: unknown } | null)?.activeStorms;
  if (!Array.isArray(list)) return null;
  const out: ActiveStorm[] = [];
  for (const s of list as Array<Record<string, unknown> | null>) {
    if (!s || typeof s.name !== "string" || typeof s.id !== "string") continue;
    const prefix = s.id.slice(0, 2).toLowerCase();
    const num = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
    const adv = s.publicAdvisory as { url?: unknown } | undefined;
    out.push({
      name: s.name.toUpperCase(),
      basin: prefix === "al" || prefix === "ep" || prefix === "cp" ? prefix : null,
      classification: typeof s.classification === "string" ? s.classification.toUpperCase() : "",
      knots: num(s.intensity),
      lat: num(s.latitudeNumeric),
      lon: num(s.longitudeNumeric),
      lastUpdate: typeof s.lastUpdate === "string" ? s.lastUpdate : null,
      advisoryUrl: typeof adv?.url === "string" && adv.url.startsWith("https://www.nhc.noaa.gov/") ? adv.url : null,
    });
  }
  return out;
}

export type ArchivedStorm = { basin: Basin; atcf: string; name: string; stage: string };

/** The storms in NHC's advisory archive page for a year (www.nhc.noaa.gov/archive/<year>/), one per ATCF id. */
export function parseArchive(html: string): ArchivedStorm[] {
  if (typeof html !== "string") return [];
  const out = new Map<string, ArchivedStorm>();
  for (const m of html.matchAll(/<!--\s*atcf_index=(al|ep|cp)(\d\d)\s*-->\s*<a[^>]*>\s*((?:Potential |Post-)?(?:Tropical|Subtropical) (?:Depression|Storm|Cyclone)|Hurricane|Remnants of)\s+([A-Z][A-Z-]*)\s*<\/a>/gi)) {
    const atcf = `${m[1].toLowerCase()}${m[2]}`;
    if (!out.has(atcf)) out.set(atcf, { basin: m[1].toLowerCase() as Basin, atcf, name: m[4].toUpperCase(), stage: m[3] });
  }
  return [...out.values()];
}

/** Named storms (tropical or subtropical storm strength or more) and hurricanes in a basin's archive list. */
export function seasonCounts(storms: ArchivedStorm[], basin: Basin): { named: number; hurricanes: number; depressionsOnly: number; names: string[] } {
  const own = storms.filter((s) => s.basin === basin);
  const named = own.filter((s) => /storm|hurricane/i.test(s.stage));
  return {
    named: named.length,
    hurricanes: own.filter((s) => /^hurricane$/i.test(s.stage)).length,
    depressionsOnly: own.filter((s) => /depression/i.test(s.stage)).length,
    names: named.map((s) => s.name),
  };
}

const title = (name: string) => name.charAt(0) + name.slice(1).toLowerCase();
const mph = (kt: number) => Math.round((kt * 1.15078) / 5) * 5;

export function describeActive(s: ActiveStorm): string {
  const cls = CLASS_WORDS[s.classification] ?? "Storm";
  const wind = s.knots != null ? `, winds about ${mph(s.knots)} mph` : "";
  const where = s.lat != null && s.lon != null ? `, at ${Math.abs(s.lat).toFixed(1)}°${s.lat >= 0 ? "N" : "S"} ${Math.abs(s.lon).toFixed(1)}°${s.lon >= 0 ? "E" : "W"}` : "";
  return `${cls} ${title(s.name)}${wind}${where}`;
}

export type StormInputs = { question: OutsideQuestion; match: StormQuestion; now: number; active: ActiveStorm[] | null; archive: ArchivedStorm[] | null };

/** The reads for a matched question: what is active now, and the season so far. */
export function buildStormReads(input: StormInputs): OutsideRead[] {
  const { match, now, active, archive } = input;
  const reads: OutsideRead[] = [];
  const asOf = new Date(now).toISOString();
  let basin = match.basin;
  const named = match.storm;
  const activeNamed = named && active ? active.find((s) => s.name === named) : undefined;
  const archivedNamed = named && archive ? archive.find((s) => s.name === named && (!basin || s.basin === basin)) : undefined;
  if (!basin) basin = activeNamed?.basin ?? archivedNamed?.basin ?? null;
  if (!basin) return [];
  const where = BASIN_NAME[basin];
  if (active) {
    const own = active.filter((s) => s.basin === basin);
    if (named) {
      reads.push({
        id: "nhc-active",
        source: "US National Hurricane Center",
        url: activeNamed?.advisoryUrl ?? "https://www.nhc.noaa.gov/",
        label: `Is ${title(named)} active now?`,
        value: activeNamed ? describeActive(activeNamed) : "Not active",
        detail: activeNamed
          ? `This is the latest public advisory${activeNamed.lastUpdate ? ` (${activeNamed.lastUpdate.slice(0, 16).replace("T", " ")} UTC)` : ""}. NHC's forecast cone and landfall timing are on the advisory page; nothing here is a chance of landfall.`
          : archivedNamed
            ? `NHC is not advising on ${title(named)} now. Its strongest listed stage this season was ${archivedNamed.stage.toLowerCase()}.`
            : `NHC lists no storm of that name active now or earlier this season in the ${where}; it may not have formed yet.`,
        asOf: activeNamed?.lastUpdate && Number.isFinite(Date.parse(activeNamed.lastUpdate)) ? new Date(activeNamed.lastUpdate).toISOString() : asOf,
      });
    } else {
      reads.push({
        id: "nhc-active",
        source: "US National Hurricane Center",
        url: "https://www.nhc.noaa.gov/",
        label: `Storms active now in the ${where}`,
        value: own.length ? own.map(describeActive).join("; ") : "None",
        detail: own.length
          ? "From NHC's latest advisories. Strength and track forecasts are on each storm's page; this is not a chance of landfall."
          : `NHC is advising on no storm in the ${where} right now. The ${where} hurricane season officially runs ${basin === "al" ? "June 1 to November 30" : "May 15 (eastern) or June 1 (central) to November 30"}, though storms can form outside it.`,
        asOf,
      });
    }
  }
  if (archive) {
    const counts = seasonCounts(archive, basin);
    reads.push({
      id: "nhc-season",
      source: "US National Hurricane Center advisory archive",
      url: `https://www.nhc.noaa.gov/archive/${match.year}/`,
      label: `${where} ${match.year} season so far`,
      value: `${counts.named} named storm${counts.named === 1 ? "" : "s"}, ${counts.hurricanes} of them hurricanes`,
      detail: `Counted from NHC's advisory archive, which lists each storm with its strongest stage; a named storm is one that reached tropical or subtropical storm strength (39 mph winds or more).${counts.names.length ? ` Named so far: ${counts.names.map(title).join(", ")}.` : ""} Major hurricanes (category 3 or more) are not separated here, and NHC's after-season review can add or reclassify a storm.`,
      asOf,
    });
  }
  return reads;
}

const HEADERS_JSON = { "User-Agent": "PulseDesk/1.0", Accept: "application/json" };
const HEADERS_HTML = { "User-Agent": "PulseDesk/1.0", Accept: "text/html" };

async function get(url: string, json: boolean): Promise<unknown> {
  try {
    const res = await politeFetch(url, { headers: json ? HEADERS_JSON : HEADERS_HTML, signal: AbortSignal.timeout(8000) });
    if (res.status !== 200) return null;
    if (json) {
      const text = await res.text();
      return text.trim().startsWith("{") ? JSON.parse(text) : null;
    }
    return await res.text();
  } catch {
    return null;
  }
}

export const hurricanesReader: OutsideReader = async (question, now) => {
  try {
    const match = matchStormQuestion(question, now);
    if (!match) return [];
    const [current, page] = await Promise.all([get("https://www.nhc.noaa.gov/CurrentStorms.json", true), get(`https://www.nhc.noaa.gov/archive/${match.year}/`, false)]);
    const active = parseCurrentStorms(current);
    const archive = typeof page === "string" && /atcf_index=/i.test(page) ? parseArchive(page) : null;
    if (!active && !archive) return [];
    return buildStormReads({ question, match, now, active, archive });
  } catch {
    return [];
  }
};

export default hurricanesReader;

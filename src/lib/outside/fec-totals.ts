// openFEC (api.open.fec.gov, the Federal Election Commission's API; key from https://api.data.gov/signup/): for a US
// Senate, House or presidential race named in a question, the candidates' money raised this election and cash on hand
// at their latest report. Context only: money raised is not a vote count, so no chance is stated.
//
// KEY: DATA_GOV_API_KEY (the api.data.gov key Congress.gov uses too, see congress-bills.ts). With none set this reader
// returns [] and makes no request. The FEC's OpenAPI spec (https://api.open.fec.gov/swagger/) declares both
// "ApiKeyHeaderAuth: in header, name X-Api-Key" and an api_key query parameter; this reader uses the header only.
//
// FREE TIER: api.data.gov's default is 1,000 requests an hour per key, shared across its APIs
// (https://api.data.gov/docs/developer-manual/); over it, 429 OVER_RATE_LIMIT and the key is blocked for an hour. FEC
// data is public. This reader makes one request per race and keeps it 12 hours (campaigns report monthly or
// quarterly), and stops on any 429 or 403.
//
// RESPONSE SHAPE relied on (the spec at https://api.open.fec.gov/swagger/, path /v1/candidates/totals/, response
// CandidateHistoryTotalPage): { pagination: { count, page, pages, per_page, is_count_exact }, results: [ { candidate_id,
// name: "PAXTON, KEN", party: "REP", party_full, office: "S", state: "TX", district: "00", election_year: 2026,
// receipts: 1234567.89, disbursements, cash_on_hand_end_period, coverage_end_date: "2026-09-30T00:00:00",
// candidate_inactive, ... } ] }. Query parameters used, all from the spec: election_year, office (H, S or P), state,
// district, election_full=true, is_active_candidate=true, sort=-receipts, per_page.

import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";
import { envKey, isStopStatus } from "./env-key.ts";
import { lookbehindRegex } from "../safe-regex.ts";

export const ENV = "DATA_GOV_API_KEY";
const API = "https://api.open.fec.gov/v1/candidates/totals/";
const CACHE_MS = 12 * 3600_000;

const STATE_CODES: Record<string, string> = {
  alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR", california: "CA", colorado: "CO", connecticut: "CT", delaware: "DE",
  florida: "FL", georgia: "GA", hawaii: "HI", idaho: "ID", illinois: "IL", indiana: "IN", iowa: "IA", kansas: "KS", kentucky: "KY",
  louisiana: "LA", maine: "ME", maryland: "MD", massachusetts: "MA", michigan: "MI", minnesota: "MN", mississippi: "MS", missouri: "MO",
  montana: "MT", nebraska: "NE", nevada: "NV", "new hampshire": "NH", "new jersey": "NJ", "new mexico": "NM", "new york": "NY",
  "north carolina": "NC", "north dakota": "ND", ohio: "OH", oklahoma: "OK", oregon: "OR", pennsylvania: "PA", "rhode island": "RI",
  "south carolina": "SC", "south dakota": "SD", tennessee: "TN", texas: "TX", utah: "UT", vermont: "VT", virginia: "VA",
  washington: "WA", "west virginia": "WV", wisconsin: "WI", wyoming: "WY",
};
const CODES = new Set(Object.values(STATE_CODES));

export type Race = { office: "S" | "H" | "P"; state: string | null; district: string | null; year: number };

/** The federal race a question names, or null. Governor, state legislature, mayor and non-US races are not federal. */
export function matchRace(q: Pick<OutsideQuestion, "title">): Race | null {
  const t = q.title ?? "";
  const ym = t.match(/\b(20[2-4]\d)\b/);
  if (!ym) return null;
  const year = Number(ym[1]);
  if (year % 2 !== 0) return null;
  if (lookbehindRegex(String.raw`\b(governor|gubernatorial|mayor\w*|state senate|state house|assembly|legislature|attorney general|secretary of state|caucus\w*|parliament|prime minister|uk|canada|france|germany|japan|india|brazil|(?<!new )mexico|australia)\b`, "i").test(t)) return null;
  // A race, not a vote in the chamber: "Will the Senate confirm the Ohio judge nominee in 2026?" names a state, a year
  // and the Senate, but no candidate's money says anything about it.
  if (/\b(confirm\w*|bills?|acts?|pass\w*|impeach\w*|filibuster|shutdown|resign\w*|retire\w*|veto\w*|hearing|testif\w*)\b/i.test(t)) return null;
  if (!/\b(elections?|elected|elect|win|wins|winner|won|race|nominee|nomination|primary|primaries|seat|runoff|candidates?|flip\w*|margin|vote share)\b/i.test(t)) return null;
  const lower = t.toLowerCase();
  const findState = (): string | null => {
    // Longest names first, so "west virginia" wins over "virginia".
    for (const name of Object.keys(STATE_CODES).sort((a, b) => b.length - a.length)) {
      if (new RegExp(`\\b${name}\\b`).test(lower)) return STATE_CODES[name];
    }
    return null;
  };
  const dm = t.match(/\b([A-Z]{2})-(\d{1,2}|AL)\b/);
  if (dm && CODES.has(dm[1])) {
    return { office: "H", state: dm[1], district: dm[2] === "AL" ? "00" : dm[2].padStart(2, "0"), year };
  }
  const dn = t.match(/\b(\d{1,2})(?:st|nd|rd|th) (?:congressional )?district\b/i);
  if (/\bhouse\b|\bcongressional\b|\bdistrict\b/i.test(t) && dn) {
    const st = findState();
    if (!st) return null;
    return { office: "H", state: st, district: dn[1].padStart(2, "0"), year };
  }
  if (/\bsenate\b|\bsenator\b/i.test(t)) {
    const st = findState();
    if (!st) return null;
    return { office: "S", state: st, district: null, year };
  }
  if (/\bpresident(?:ial)?\b|\bwhite house\b/i.test(t) && /\b(election|elected|win|wins|race|nominee|nomination|primary)\b/i.test(t) && year % 4 === 0) {
    if (findState()) return null; // a state's presidential vote is not a different FEC race, but its money figures mislead
    return { office: "P", state: null, district: null, year };
  }
  return null;
}

export type Total = { id: string; name: string; party: string | null; receipts: number; cash: number | null; through: string | null };

/** "PAXTON, KEN" → "Ken Paxton". */
export function displayName(fec: string): string {
  const [last, rest] = fec.split(",").map((s) => s.trim());
  const cap = (s: string) => s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase());
  return rest ? `${cap(rest)} ${cap(last)}` : cap(last);
}

/** The results array of a /candidates/totals/ response. Null on any shape this does not recognise. */
export function parseTotals(json: unknown): Total[] | null {
  const results = (json as { results?: unknown } | null)?.results;
  if (!Array.isArray(results)) return null;
  const out: Total[] = [];
  for (const raw of results) {
    const r = raw as { candidate_id?: unknown; name?: unknown; party?: unknown; receipts?: unknown; cash_on_hand_end_period?: unknown; coverage_end_date?: unknown; candidate_inactive?: unknown };
    if (typeof r?.candidate_id !== "string" || !/^[HSP][0-9A-Z]{8}$/.test(r.candidate_id)) continue;
    if (typeof r.name !== "string" || !r.name.trim()) continue;
    if (typeof r.receipts !== "number" || !Number.isFinite(r.receipts)) continue;
    if (r.candidate_inactive === true) continue;
    out.push({
      id: r.candidate_id,
      name: r.name.trim(),
      party: typeof r.party === "string" ? r.party : null,
      receipts: r.receipts,
      cash: typeof r.cash_on_hand_end_period === "number" && Number.isFinite(r.cash_on_hand_end_period) ? r.cash_on_hand_end_period : null,
      through: typeof r.coverage_end_date === "string" && /^\d{4}-\d{2}-\d{2}/.test(r.coverage_end_date) ? r.coverage_end_date.slice(0, 10) : null,
    });
  }
  out.sort((a, b) => b.receipts - a.receipts);
  return out;
}

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z ]/g, "").replace(/\s+/g, " ").trim();

/** The people a question names: its non-yes/no outcome labels, or the name in "Will <Name> win ...". */
export function namedPeople(q: Pick<OutsideQuestion, "title" | "outcomes">): string[] {
  const labels = (q.outcomes ?? []).map((o) => o.label ?? "").filter((l) => l && !/^(yes|no)$/i.test(l.trim()));
  const people = labels.filter((l) => /^[A-Z][\w.'’-]+(?: [A-Z][\w.'’-]+){1,3}$/.test(l.trim()));
  if (people.length) return people;
  const m = (q.title ?? "").match(/^Will ([A-Z][\w.'’-]+(?: [A-Z][\w.'’-]+){1,3}) (?:win|be elected|become)\b/);
  return m ? [m[1]] : [];
}

/** A named person's row: their last name must match one FEC name; two same-surname rows need the first name too. */
export function findPerson(person: string, totals: Total[]): Total | null {
  const parts = norm(person).split(" ");
  if (parts.length < 2) return null;
  const last = parts[parts.length - 1];
  const first = parts[0];
  const same = totals.filter((t) => norm(t.name.split(",")[0] ?? "") === last);
  if (same.length === 1) return same[0];
  const both = same.filter((t) => norm(t.name.split(",")[1] ?? "").split(" ")[0]?.startsWith(first.slice(0, 3)));
  return both.length === 1 ? both[0] : null;
}

const usd = (n: number) => (Math.abs(n) >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : `$${Math.round(n / 1000)}K`);

export function racePage(r: Race): string {
  if (r.office === "P") return `https://www.fec.gov/data/elections/president/${r.year}/`;
  if (r.office === "S") return `https://www.fec.gov/data/elections/senate/${r.state}/${r.year}/`;
  return `https://www.fec.gov/data/elections/house/${r.state}/${r.district}/${r.year}/`;
}

const RACE_NAME = (r: Race) => (r.office === "P" ? `${r.year} presidential race` : r.office === "S" ? `${r.year} ${r.state} Senate race` : `${r.year} ${r.state}-${r.district} House race`);

/** The read. Pure. Null when nobody in the race has reported money. */
export function buildFecRead(q: Pick<OutsideQuestion, "title" | "outcomes">, race: Race, totals: Total[], now: number): OutsideRead | null {
  if (!totals.length) return null;
  const people = namedPeople(q);
  const found = people.map((p) => findPerson(p, totals)).filter((t): t is Total => t != null);
  const unique = [...new Map(found.map((t) => [t.id, t])).values()];
  const shown = unique.length ? unique.slice(0, 6) : totals.slice(0, 3);
  const line = (t: Total) => `${displayName(t.name)}${t.party ? ` (${t.party})` : ""} raised ${usd(t.receipts)}${t.cash != null ? `, ${usd(t.cash)} on hand` : ""}${t.through ? ` through ${t.through}` : ""}`;
  const latest = shown.map((t) => t.through).filter(Boolean).sort().at(-1) ?? null;
  return {
    id: "fec-totals",
    source: "Federal Election Commission (openFEC)",
    url: racePage(race),
    label: unique.length ? `Campaign money in the ${RACE_NAME(race)}` : `Top fundraisers in the ${RACE_NAME(race)}`,
    value: shown.map(line).join("; "),
    detail:
      "Money raised by each candidate's own campaign committee for this election, from reports filed with the FEC; " +
      "outside spending by party committees and super PACs is not included. More money does not mean more votes, and figures lag by up to a quarter.",
    asOf: latest ? new Date(`${latest}T12:00:00Z`).toISOString() : new Date(now).toISOString(),
  };
}

const memo = new Map<string, { at: number; totals: Total[] }>();
/** Races whose request just failed: not asked again for FAIL_MS. */
const failed = new Map<string, number>();
/** Requests in flight, so questions read at the same moment share one request. */
const pending = new Map<string, Promise<Total[] | null>>();
const FAIL_MS = 15 * 60_000;
let stopped = false;

export function resetFecForTests(): void {
  memo.clear();
  failed.clear();
  pending.clear();
  stopped = false;
}

export function raceQuery(r: Race): string {
  const p = new URLSearchParams({ election_year: String(r.year), office: r.office, election_full: "true", is_active_candidate: "true", sort: "-receipts", per_page: "20" });
  if (r.state) p.set("state", r.state);
  if (r.district) p.set("district", r.district);
  return p.toString();
}

/** One race's candidates by receipts. Null with no key, after a 429/403, or on any failure. Never throws. */
export async function loadRace(r: Race, now: number, fetcher: typeof fetch = fetch): Promise<Total[] | null> {
  const key = envKey(ENV);
  if (!key || stopped) return null;
  const qs = raceQuery(r);
  const hit = memo.get(qs);
  if (hit && now - hit.at < CACHE_MS) return hit.totals;
  const fail = failed.get(qs);
  if (fail != null && now - fail < FAIL_MS) return null;
  const inflight = pending.get(qs);
  if (inflight) return inflight;
  const run = (async (): Promise<Total[] | null> => {
    try {
      const res = await fetcher(`${API}?${qs}`, { headers: { "X-Api-Key": key, Accept: "application/json", "User-Agent": "PulseDesk/1.0" }, signal: AbortSignal.timeout(10000) });
      if (isStopStatus(res.status)) {
        stopped = true;
        return null;
      }
      const totals = res.status === 200 ? parseTotals(await res.json()) : null;
      if (totals) memo.set(qs, { at: now, totals });
      else failed.set(qs, now);
      return totals;
    } catch {
      failed.set(qs, now);
      return null;
    }
  })();
  pending.set(qs, run);
  try {
    return await run;
  } finally {
    pending.delete(qs);
  }
}

export const fecTotalsReader: OutsideReader = async (question, now) => {
  try {
    if (!envKey(ENV)) return [];
    const race = matchRace(question);
    if (!race) return [];
    const totals = await loadRace(race, now);
    if (!totals) return [];
    const read = buildFecRead(question, race, totals, now);
    return read ? [read] : [];
  } catch {
    return [];
  }
};

export default fecTotalsReader;

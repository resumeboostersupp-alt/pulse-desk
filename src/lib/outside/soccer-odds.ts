// Football-Data (football-data.co.uk, no key): a fixtures file for the coming matches of the major European leagues
// (England's top four divisions, Scotland, Spain, Italy, Germany, France, the Netherlands, Belgium, Portugal, Turkey
// and Greece) with several bookmakers' odds on the 90-minute result: home win, draw, away win. For a question on the
// 90-minute result of one of those matches, the odds are turned into chances with each bookmaker's margin taken out.
//
// The file is refreshed about twice a week (for weekend matches on Friday, for midweek ones on Tuesday), so its odds
// can be a few days old by kickoff. The chance is given only when the file was written at most ODDS_AGE_LIMIT_H hours
// before kickoff and before now, and never within an hour of kickoff. One request, kept for two hours.
//
// The chance comes from the sharpest bookmaker in the file: Pinnacle when the file carries it (it did not on
// 2026-12-02), else the Betfair Exchange, else the average of every bookmaker listed. The read's id names which, so
// the forward record scores each kind on its own.
//
// Past seasons with closing odds (for a future registered test, not read here): football-data.co.uk/mmz4281/<season>
// /<div>.csv, e.g. 2627/E0.csv. In 2026-27 the closing columns are B365C*, BFDC*, BVC*, BWC*, PPC*, SKBC*, MaxC*,
// AvgC* and BFEC* (H, D, A); Pinnacle's PSC* columns are no longer there.
import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";
import { easternDate, gameDateInText, titleSides } from "./espn.ts";
import { normClub } from "./clubelo.ts";

export const FIXTURES_CSV = "https://football-data.co.uk/fixtures.csv";
/** The page a person can open: the site's list of fixtures and odds files. */
export const FIXTURES_PAGE = "https://www.football-data.co.uk/matches.php";
/** Longest a line may have been in the file before kickoff (and before now) for a chance to be given. */
export const ODDS_AGE_LIMIT_H = 96;
/** No chance this close to kickoff: the line is from days before, and team news lands in the last hour. */
export const KICKOFF_GUARD_MS = 3600_000;

export type Triple = { home: number; draw: number; away: number };
export type FdMatch = {
  div: string;
  kickoff: string;
  home: string;
  away: string;
  /** Decimal odds per bookmaker column prefix ("B365", "BFE", "Avg", ...), only where all three are present. */
  odds: Record<string, Triple>;
};

/** Bookmaker column prefixes in the order a chance is taken from them: the sharpest first. */
export const SHARP_ORDER: Array<{ col: string; name: string; id: string }> = [
  { col: "PS", name: "Pinnacle", id: "football-data-pinnacle" },
  { col: "BFE", name: "Betfair Exchange", id: "football-data-exchange" },
  { col: "Avg", name: "the average of the bookmakers listed", id: "football-data-average" },
];
const BOOK_NAMES: Record<string, string> = { B365: "Bet365", BFD: "Betfred", BV: "BetVictor", BW: "Betway", PP: "Paddy Power", SKB: "Sky Bet", WH: "William Hill", "1XB": "1xBet", PS: "Pinnacle", BFE: "Betfair Exchange", Max: "best price", Avg: "average" };

const DIV_NAMES: Record<string, string> = {
  E0: "Premier League", E1: "Championship", E2: "League One", E3: "League Two", EC: "National League",
  SC0: "Scottish Premiership", SC1: "Scottish Championship", SC2: "Scottish League One", SC3: "Scottish League Two",
  D1: "Bundesliga", D2: "2. Bundesliga", I1: "Serie A", I2: "Serie B", SP1: "La Liga", SP2: "La Liga 2", F1: "Ligue 1", F2: "Ligue 2",
  N1: "Eredivisie", B1: "Belgian Pro League", P1: "Primeira Liga", T1: "Super Lig", G1: "Greek Super League",
};
export const divName = (d: string) => DIV_NAMES[d] ?? d;

/** One CSV line split into cells; quoted cells may hold commas. */
export function csvCells(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') quoted = false;
      else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { out.push(cur); cur = ""; }
    else cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

/** An instant from a UK wall-clock date and time ("02/12/2026", "19:30"), British Summer Time applied. Null when unreadable. */
export function ukKickoff(date: string, time: string): string | null {
  const d = (date ?? "").match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  const t = (time ?? "").match(/^(\d{1,2}):(\d{2})$/);
  if (!d || !t) return null;
  const year = d[3].length === 2 ? 2000 + Number(d[3]) : Number(d[3]);
  const wall = Date.UTC(year, Number(d[2]) - 1, Number(d[1]), Number(t[1]), Number(t[2]));
  if (!Number.isFinite(wall)) return null;
  // London's wall clock at that instant, read back: the difference is the offset (0 in winter, 1 hour in summer).
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(wall));
  const get = (k: string) => Number(parts.find((p) => p.type === k)?.value);
  const seen = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"));
  const at = wall - (seen - wall);
  return Number.isFinite(at) ? new Date(at).toISOString() : null;
}

/** Decimal odds read from a cell: a number above 1, else null. */
const dec = (s: string | undefined) => {
  const v = Number(s);
  return s && Number.isFinite(v) && v > 1 ? v : null;
};

/** The matches in the fixtures file, each with every bookmaker's full set of home, draw and away odds. */
export function parseFixturesCsv(csv: string): FdMatch[] {
  if (typeof csv !== "string") return [];
  const lines = csv.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return [];
  const head = csvCells(lines[0]).map((h) => h.replace(/^\uFEFF/, ""));
  const at = (name: string) => head.indexOf(name);
  const [iDiv, iDate, iTime, iHome, iAway] = ["Div", "Date", "Time", "HomeTeam", "AwayTeam"].map(at);
  if ([iDiv, iDate, iHome, iAway].some((i) => i < 0)) return [];
  // Every prefix that has all three result columns (B365H, B365D, B365A); closing-odds columns (B365CH) are not read.
  const all = head.filter((h) => /^[A-Za-z0-9]+H$/.test(h)).map((h) => h.slice(0, -1)).filter((p) => at(`${p}D`) >= 0 && at(`${p}A`) >= 0);
  // A closing-odds prefix is an opening prefix plus "C" (B365 and B365C); closing odds are not known before kickoff.
  const prefixes = all.filter((p) => !(p.endsWith("C") && all.includes(p.slice(0, -1))));
  const out: FdMatch[] = [];
  for (const line of lines.slice(1)) {
    const c = csvCells(line);
    const kickoff = ukKickoff(c[iDate], iTime >= 0 ? c[iTime] : "");
    if (!kickoff || !c[iHome] || !c[iAway]) continue;
    const odds: Record<string, Triple> = {};
    for (const p of prefixes) {
      const home = dec(c[at(`${p}H`)]);
      const draw = dec(c[at(`${p}D`)]);
      const away = dec(c[at(`${p}A`)]);
      if (home && draw && away) odds[p] = { home, draw, away };
    }
    out.push({ div: c[iDiv], kickoff, home: c[iHome], away: c[iAway], odds });
  }
  return out;
}

/**
 * Decimal odds as chances with the bookmaker's margin removed by the power method: each 1 ÷ odds is raised to the
 * same power k, chosen so the three add up to 1. Adopted on 2026-12-02 after the registered test
 * 2026-12-02-devig-method (154,374 matches): it scored very slightly better than plain scaling, which shows long
 * shots a little too likely. The gain is tiny (under a tenth of one percent of the score) and was not seen in every
 * league. Null when the book is odd (no margin at all, or more than 20%).
 */
export function fairTriple(t: Triple): { chances: Triple; overround: number } | null {
  const inv = [1 / t.home, 1 / t.draw, 1 / t.away];
  const sum = inv[0] + inv[1] + inv[2];
  if (!inv.every((x) => Number.isFinite(x) && x > 0 && x < 1) || sum < 0.99 || sum > 1.2) return null;
  // The sum of inv^k falls as k rises, so the k that makes it 1 is found by halving an interval.
  let lo = 0.5;
  let hi = 3;
  for (let i = 0; i < 60; i++) {
    const k = (lo + hi) / 2;
    if (inv[0] ** k + inv[1] ** k + inv[2] ** k > 1) lo = k;
    else hi = k;
  }
  const k = (lo + hi) / 2;
  const p = inv.map((x) => x ** k);
  const total = p[0] + p[1] + p[2];
  return { chances: { home: p[0] / total, draw: p[1] / total, away: p[2] / total }, overround: sum - 1 };
}

/** The sharpest bookmaker in a match's odds with a sane book, and its margin-free chances. */
export function sharpest(m: FdMatch): { col: string; name: string; id: string; fair: Triple; overround: number } | null {
  for (const s of SHARP_ORDER) {
    const t = m.odds[s.col];
    const f = t ? fairTriple(t) : null;
    // An exchange's back prices add to about 100%; a set far above that is thin or stale and is passed over.
    if (f && (s.col !== "BFE" || f.overround <= 0.06)) return { ...s, fair: f.chances, overround: f.overround };
  }
  return null;
}

// ---- Club names ----

// Words that only say "club" or the company form, beyond those clubelo's normClub already drops.
const MORE_FILLER = new Set(["ud", "sd", "ssd", "vfb", "vfl", "tsg", "fsv", "bsc", "ogc", "acf", "cfc", "bc", "jk", "ss", "kv", "aj", "sco", "losc", "osc"]);
/** A club name in plain comparable words: "1. FSV Mainz 05" → "mainz", "Nott'm Forest" → "nott m forest". */
export function normTeam(s: string): string {
  return normClub(s).split(" ").filter((w) => w && !MORE_FILLER.has(w)).join(" ");
}

// Football-Data's short names whose long forms are not that name plus "City", "United" and the like.
export const FD_ALIASES: Record<string, string[]> = {
  "Nott'm Forest": ["Nottingham Forest"], "Man City": ["Manchester City"], "Man United": ["Manchester United"],
  Wolves: ["Wolverhampton Wanderers", "Wolverhampton"], Brighton: ["Brighton and Hove Albion", "Brighton Hove Albion"],
  Tottenham: ["Tottenham Hotspur", "Spurs"], "Sheffield Weds": ["Sheffield Wednesday"], "Sheffield United": ["Sheffield Utd"],
  QPR: ["Queens Park Rangers"], "West Brom": ["West Bromwich Albion"], Peterboro: ["Peterborough United", "Peterborough"],
  "Milton Keynes Dons": ["MK Dons"], "Bristol Rvs": ["Bristol Rovers"], Hearts: ["Heart of Midlothian"],
  "Ath Madrid": ["Atletico Madrid", "Atletico de Madrid"], "Ath Bilbao": ["Athletic Bilbao", "Athletic Club", "Athletic"],
  Sociedad: ["Real Sociedad"], Betis: ["Real Betis", "Real Betis Balompie"], Celta: ["Celta Vigo", "Celta de Vigo"],
  Espanol: ["Espanyol", "Espanyol Barcelona"], Vallecano: ["Rayo Vallecano", "Rayo Vallecano de Madrid"], Alaves: ["Deportivo Alaves"],
  "La Coruna": ["Deportivo La Coruna", "Deportivo"], "Sp Gijon": ["Sporting Gijon"], Oviedo: ["Real Oviedo"], Valladolid: ["Real Valladolid"],
  "Bayern Munich": ["Bayern Munchen", "Bayern"], Dortmund: ["Borussia Dortmund"], Leverkusen: ["Bayer Leverkusen"],
  "M'gladbach": ["Borussia Monchengladbach", "Monchengladbach", "Gladbach"], "Ein Frankfurt": ["Eintracht Frankfurt"], "FC Koln": ["Koln", "Cologne"],
  Hertha: ["Hertha Berlin"], Hamburg: ["Hamburger SV", "Hamburger"],
  "Paris SG": ["Paris Saint-Germain", "PSG"], Marseille: ["Olympique de Marseille", "Olympique Marseille"], Lyon: ["Olympique Lyonnais", "Olympique Lyon"],
  "St Etienne": ["Saint-Etienne"], Rennes: ["Stade Rennais"], Brest: ["Stade Brestois"], Strasbourg: ["Strasbourg Alsace"], Lille: ["Lille OSC"],
  Inter: ["Inter Milan", "Internazionale", "Internazionale Milano", "Inter Milano"], Verona: ["Hellas Verona"],
  "Sp Lisbon": ["Sporting CP", "Sporting Lisbon", "Sporting Clube de Portugal", "Sporting"], "Sp Braga": ["Sporting Braga", "Braga"],
  Guimaraes: ["Vitoria Guimaraes", "Vitoria"], Benfica: ["Sport Lisboa e Benfica"], "PSV Eindhoven": ["PSV"], "AZ Alkmaar": ["AZ", "Alkmaar"],
  "For Sittard": ["Fortuna Sittard"], Ajax: ["Ajax Amsterdam"], "St. Gilloise": ["Union Saint-Gilloise", "Royale Union Saint-Gilloise", "Union SG"],
  Olympiakos: ["Olympiacos", "Olympiacos Piraeus"], AEK: ["AEK Athens"],
};

/** Every comparable form of a Football-Data club name: the name itself and its known long forms. */
export function fdForms(name: string): string[] {
  return [...new Set([name, ...(FD_ALIASES[name] ?? [])].map(normTeam).filter(Boolean))];
}

// Words that, added after a short name, still name the same club ("Hull" and "Hull City").
const SUFFIX = new Set(["city", "town", "united", "albion", "hotspur", "wanderers", "rovers", "county", "athletic", "argyle", "alexandra", "orient", "rangers"]);

/**
 * True when a name on the exchange is this club: one of its forms, or a form plus one word such as "City". The
 * added-word form is refused when the name is exactly another listed club ("Dundee United" is never Dundee).
 */
export function sameTeam(name: string, team: string, others: string[], formsOf: (n: string) => string[]): boolean {
  const n = normTeam(name);
  if (!n) return false;
  const forms = formsOf(team);
  if (forms.includes(n)) return true;
  if (others.some((o) => o !== team && formsOf(o).includes(n))) return false;
  const words = n.split(" ");
  return forms.some((f) => {
    const own = f.split(" ");
    return words.length === own.length + 1 && own.every((w, i) => words[i] === w) && SUFFIX.has(words[words.length - 1]);
  });
}

// ---- Which questions ----

// Anything but the 90-minute result of one match: spreads, totals, exact scores, halves, scorers, cards, corners.
export const NOT_A_RESULT = /more markets|exact score|spread|handicap|\btotal\b|o\/u|over\/under|\bover\b|\bunder\b|both teams|btts|\bcorners?\b|\bcards?\b|\bhalf\b|half[- ]?time|first goal|\bscorer|to score|clean sheet|\(\s*[-+]\d|\bmargin\b|\bby \d/i;
// A tie, a cup run or a title is decided by more than one 90-minute result (title only: rules name the competition).
export const NOT_ONE_MATCH = /\badvance|\bqualif|\bprogress|\bto lift\b|\bchampion|\bwinner of the (?:cup|league|tie)|aggregate|\bseason\b|\brelegat|\bpromot|\btop (?:four|4|scorer)/i;
// Rules that settle on more than the 90 minutes.
export const RULES_NOT_90 = /\b(?:advances?|to advance|qualif(?:y|ies) for|progress(?:es)? to|on aggregate|including extra[- ]time|after extra[- ]time|penalty shoot-?out decides)\b/i;
// Other sports that share club names (Rangers, Kings, Panthers): never read here.
export const OTHER_SPORT = /\b(NHL|NBA|WNBA|NFL|MLB|NCAA|hockey|basketball|baseball|american football|tennis|cricket|rugby|esports|volleyball|handball|futsal)\b/i;
// Women's and youth matches share the clubs' names; the files here are men's senior football only.
export const NOT_MEN_SENIOR = /\bwomen|\bfemenin|\bfeminine|\bfrauen|\bU-?\d\d\b|\bunder[- ]\d\d\b|\breserves?\b|\bB team\b/i;
export const DRAW = /^\s*(draw|tie)\b/i;

export type SoccerFixture = { id: string; kickoff: string; home: string; away: string };
export type SoccerPick = { label: string; side: "home" | "draw" | "away"; price: number | null };

/** The one fixture a name pair is, and each outcome's side. Strict: three-way questions on the 90-minute result only. */
export function matchSoccerQuestion<F extends SoccerFixture>(q: OutsideQuestion, fixtures: F[], now: number, formsOf: (n: string) => string[]): { fixture: F; picks: SoccerPick[] } | null {
  const title = q.title ?? "";
  const rules = q.rules ?? "";
  if (NOT_A_RESULT.test(title) || NOT_ONE_MATCH.test(title) || OTHER_SPORT.test(`${title}\n${rules}\n${q.category ?? ""}`) || NOT_MEN_SENIOR.test(`${title}\n${rules}`)) return null;
  if (RULES_NOT_90.test(rules) && !/90 minutes/i.test(rules)) return null;
  const sides = titleSides(title);
  if (!sides) return null;
  const outcomes = q.outcomes ?? [];
  if (outcomes.length !== 3 || outcomes.filter((o) => DRAW.test(o.label ?? "")).length !== 1) return null;
  const ref = q.closesAt ? easternDate(q.closesAt) : easternDate(now);
  const stated = gameDateInText(`${title}\n${rules}`, ref);
  const close = q.closesAt ? Date.parse(q.closesAt) : NaN;
  const names = [...new Set(fixtures.flatMap((f) => [f.home, f.away]))];
  const sideOf = (name: string, f: F): "home" | "away" | null => {
    const h = sameTeam(name, f.home, names, formsOf);
    const a = sameTeam(name, f.away, names, formsOf);
    return h === a ? null : h ? "home" : "away";
  };
  const hits = fixtures.filter((f) => {
    const a = sideOf(sides[0], f);
    const b = sideOf(sides[1], f);
    if (!a || !b || a === b) return false;
    if (stated) return easternDate(f.kickoff) === stated;
    return Number.isFinite(close) && Math.abs(Date.parse(f.kickoff) - close) <= 3 * 3600_000;
  });
  if (hits.length !== 1) return null;
  const fixture = hits[0];
  if (!(Date.parse(fixture.kickoff) > now)) return null;
  const picks: SoccerPick[] = [];
  for (const o of outcomes) {
    const side = DRAW.test(o.label ?? "") ? "draw" : sideOf(o.label ?? "", fixture);
    if (!side || picks.some((p) => p.side === side)) return null;
    picks.push({ label: o.label, side, price: typeof o.price === "number" && Number.isFinite(o.price) ? o.price : null });
  }
  return { fixture, picks };
}

// ---- The read ----

const pct = (x: number) => `${(x * 100).toFixed(1).replace(/\.0$/, "")}%`;
const venueName = (v: string) => (/kalshi/i.test(v) ? "Kalshi" : /polymarket/i.test(v) ? "Polymarket" : v || "the exchange");
const shown = (label: string) => label.replace(/\s*\(.*\)\s*$/, "");

/** "Hull City AFC: bookmakers 25.7%, Polymarket 24.5¢ (1.2 points lower)". */
export function gapWords(label: string, chance: number, price: number | null, venue: string): string {
  if (price == null) return `${shown(label)}: bookmakers ${pct(chance)}, no price on ${venueName(venue)}`;
  const diff = Math.round((price - chance) * 1000) / 10;
  const how = Math.abs(diff) < 0.5 ? "about the same" : `${Math.abs(diff)} ${Math.abs(diff) === 1 ? "point" : "points"} ${diff > 0 ? "higher" : "lower"}`;
  return `${shown(label)}: bookmakers ${pct(chance)}, ${venueName(venue)} ${Math.round(price * 1000) / 10}¢ (${how})`;
}

/**
 * The reads for a matched fixture, one per outcome, each with that outcome's chance when the line is fresh enough.
 * `fileAt` is when the file was written (its Last-Modified time); without it no chance is given.
 */
export function buildSoccerReads(q: OutsideQuestion, m: FdMatch, picks: SoccerPick[], fileAt: string | null, now: number): OutsideRead[] {
  const best = sharpest(m);
  if (!best) return [];
  const avg = m.odds.Avg ? fairTriple(m.odds.Avg) : null;
  const kick = Date.parse(m.kickoff);
  const written = fileAt ? Date.parse(fileAt) : NaN;
  const ageAtKick = (kick - written) / 3600_000;
  const fresh = Number.isFinite(written) && ageAtKick <= ODDS_AGE_LIMIT_H && (now - written) / 3600_000 <= ODDS_AGE_LIMIT_H && written <= now;
  const early = kick - now >= KICKOFF_GUARD_MS;
  const giveChance = fresh && early;
  const f = best.fair;
  const value = `${m.home} win ${pct(f.home)}, draw ${pct(f.draw)}, ${m.away} win ${pct(f.away)} (${best.name})` + (avg && best.col !== "Avg" ? `; average of ${Object.keys(m.odds).filter((k) => !["Max", "Avg"].includes(k)).length} bookmakers: ${pct(avg.chances.home)}, ${pct(avg.chances.draw)}, ${pct(avg.chances.away)}` : "");
  const books = Object.keys(m.odds).filter((k) => !["Max", "Avg"].includes(k)).map((k) => BOOK_NAMES[k] ?? k).join(", ");
  const gaps = picks.map((p) => gapWords(p.label, f[p.side], p.price, q.venue)).join("; ");
  const ageWords = Number.isFinite(written) ? `The file was last written ${new Date(written).toISOString().slice(0, 16).replace("T", " ")} UTC, ${Math.max(0, Math.round(ageAtKick))} hours before kickoff.` : "The file gave no time it was written.";
  const why = giveChance ? "" : !Number.isFinite(written) ? " No chance is set because the file's age is unknown." : !fresh ? ` No chance is set because the line is more than ${ODDS_AGE_LIMIT_H} hours old.` : " No chance is set because kickoff is less than an hour away and this line is from days before.";
  const detail =
    `Odds from ${books} for the ${divName(m.div)} match ${m.home} v ${m.away} (${m.home} at home), as collected by Football-Data. Decimal odds pay that many times the stake; one divided by the odds is the chance they imply, and the bookmaker's built-in margin (${pct(best.overround)} here) is taken out by the power method (each is raised to one common power so the three add up to 100%, which trims long shots a little more than favourites). ` +
    `Against the exchange: ${gaps}. The result is after 90 minutes plus stoppage time. ${ageWords} The file is refreshed about twice a week, so the line may be a few days old and miss late team news.${why}`;
  return picks.map((p) => {
    const read: OutsideRead = {
      id: best.id,
      source: `Bookmakers' odds via Football-Data (${best.name})`,
      url: FIXTURES_PAGE,
      label: `Bookmakers' chance after 90 minutes: ${p.side === "draw" ? "a draw" : `${shown(p.label)} to win`} (${m.home} v ${m.away})`,
      value,
      detail,
      asOf: Number.isFinite(written) ? new Date(written).toISOString() : new Date(now).toISOString(),
    };
    if (giveChance) {
      read.chance = f[p.side];
      read.chanceFor = p.label;
      // algo28: the file states the kick-off, so the line carries it like the other bookmakers' (algo26, rule 3a).
      read.startsAt = m.kickoff;
      read.method = `${best.name === "the average of the bookmakers listed" ? "The average of the bookmakers'" : `${best.name}'s`} decimal odds for home, draw and away from Football-Data's fixtures file were turned into chances (1 ÷ odds) and raised to one common power so they add up to 1 (the power method) to remove the bookmaker's margin.`;
    }
    return read;
  });
}

// ---- Fetching ----

const HEADERS = { "User-Agent": "PulseDesk/1.0", Accept: "text/csv" };
const KEEP_MS = 2 * 3600_000;
let cache: { at: number; matches: FdMatch[]; fileAt: string | null } | null = null;

/** algo28: the fixtures file this process holds, or null. Asks nothing. */
export const heldFixtures = () => cache;

/** The fixtures file, read at most once every two hours. Never throws: a failure gives nothing (and is not kept). */
export async function loadFdFixtures(now: number): Promise<{ matches: FdMatch[]; fileAt: string | null }> {
  if (cache && now - cache.at < KEEP_MS) return cache;
  try {
    const res = await politeFetch(FIXTURES_CSV, { headers: HEADERS, signal: AbortSignal.timeout(8000) });
    if (res.status !== 200 || /html/i.test(res.headers.get("content-type") ?? "")) return { matches: [], fileAt: null };
    const text = await res.text();
    if (!/^\uFEFF?Div,/.test(text)) return { matches: [], fileAt: null };
    const matches = parseFixturesCsv(text);
    const lm = Date.parse(res.headers.get("last-modified") ?? "");
    const fileAt = Number.isFinite(lm) ? new Date(lm).toISOString() : null;
    if (matches.length) cache = { at: now, matches, fileAt };
    return { matches, fileAt };
  } catch {
    return { matches: [], fileAt: null };
  }
}

/** Only questions that could be the 90-minute result of one club match are fetched for at all. */
export function mightApply(q: OutsideQuestion): boolean {
  const title = q.title ?? "";
  const outcomes = q.outcomes ?? [];
  return /sport|soccer|football/i.test(q.category ?? "") && !!titleSides(title) && !NOT_A_RESULT.test(title) && outcomes.length === 3 && outcomes.some((o) => DRAW.test(o.label ?? ""));
}

export const soccerOddsReader: OutsideReader = async (question, now) => {
  try {
    if (!mightApply(question)) return [];
    const { matches, fileAt } = await loadFdFixtures(now);
    const fixtures = matches.map((m, i) => ({ id: String(i), kickoff: m.kickoff, home: m.home, away: m.away, m }));
    const hit = matchSoccerQuestion(question, fixtures, now, fdForms);
    if (!hit) return [];
    return buildSoccerReads(question, hit.fixture.m, hit.picks, fileAt, now);
  } catch {
    return [];
  }
};

export default soccerOddsReader;

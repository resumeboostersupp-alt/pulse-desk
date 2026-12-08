// Other real-money prediction markets that the site does not read elsewhere. Of the venues checked on 2026-12-02
// (Limitless, Futuur, Hyperliquid, Drift BET, Myriad, SX Bet), only Hyperliquid's outcome markets answered plainly
// without a key AND had live two-sided prices with real money resting on them:
//
// - Hyperliquid (api.hyperliquid.xyz/info, POST, no key): a crypto exchange that also lists "outcome" markets settled
//   in USDC (a dollar-pegged coin). Its public info endpoint lists every open outcome question ({"type":"outcomeMeta"})
//   and the order book of each side ({"type":"l2Book","coin":"#<outcome><side>"}). On 2026-12-02 it listed full-time
//   soccer results (English Premier League, La Liga, Bundesliga, Ligue 1, cup ties), season winners (Premier League,
//   Champions League, NFL, NBA) and the Fed's December decision, with books thousands of dollars deep.
//
// Dropped: Futuur answered 403 (a block page); Limitless answered, but its sports markets showed no volume and prices
// that did not add up (a 61% home win beside a 50% away win), and many of its markets copy Polymarket's; SX Bet's
// market list answered but its order endpoint said "OrderBook V2 is no longer supported" with no key-less
// replacement found; Drift's data host did not resolve; Myriad's guessed API path answered 404.
//
// Matching is strict: both teams and the date must agree for a match, the competition and season for a season
// winner, and the month for the Fed. A chance is given only from a two-sided book no more than 5 cents wide with at
// least $500 resting within 3 cents of the best price on each side, never within an hour of kick-off, and only for
// full-time results (the venue's soccer questions count 90 minutes plus stoppage time only).
//
// Requests: the question list is fetched once and kept for 10 minutes; each question then asks for at most two or
// three order books, so no question costs more than three requests.

import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";
import { gapSentence, pct } from "./manifold.ts";
import { gameDateInText, titleSides } from "./espn.ts";

const INFO = "https://api.hyperliquid.xyz/info";
const PAGE = "https://app.hyperliquid.xyz/";
const HEADERS = { "User-Agent": "PulseDesk/1.0", Accept: "application/json", "Content-Type": "application/json" };
const META_KEEP_MS = 10 * 60_000;
const FAIL_KEEP_MS = 2 * 60_000;
export const MAX_SPREAD = 0.05;
export const DEPTH_BAND = 0.03;
export const MIN_DEPTH_USD = 500;

// ---- the venue's question list ----

export type HlOutcome = { id: number; template: string; participant: string | null };
export type HlQuestion = {
  id: number;
  template: string;
  fields: Record<string, string>;
  outcomes: HlOutcome[];
};

/** "competition:English Premier League|participantA:Brentford|…" into a key/value map (the first colon splits). */
export function parseFields(description: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (description ?? "").split("|")) {
    const i = part.indexOf(":");
    if (i <= 0) continue;
    out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

/** The outcomeMeta answer as questions with their named outcomes; anything of an odd shape is left out. */
export function parseOutcomeMeta(json: unknown): HlQuestion[] {
  if (!json || typeof json !== "object") return [];
  const j = json as { outcomes?: unknown; questions?: unknown };
  if (!Array.isArray(j.outcomes) || !Array.isArray(j.questions)) return [];
  const byId = new Map<number, HlOutcome>();
  for (const o of j.outcomes as Array<Record<string, unknown>>) {
    if (!o || typeof o.outcome !== "number" || typeof o.name !== "string") continue;
    const f = parseFields(typeof o.description === "string" ? o.description : "");
    byId.set(o.outcome, { id: o.outcome, template: o.name.replace(/^template:/, ""), participant: f.participant ?? null });
  }
  const out: HlQuestion[] = [];
  for (const q of j.questions as Array<Record<string, unknown>>) {
    if (!q || typeof q.question !== "number" || typeof q.name !== "string" || !Array.isArray(q.namedOutcomes)) continue;
    if (Array.isArray(q.settledNamedOutcomes) && q.settledNamedOutcomes.length) continue;
    const outcomes = (q.namedOutcomes as unknown[]).map((id) => (typeof id === "number" ? byId.get(id) : undefined)).filter((o): o is HlOutcome => !!o);
    if (!outcomes.length) continue;
    out.push({ id: q.question, template: q.name.replace(/^template:/, ""), fields: parseFields(typeof q.description === "string" ? q.description : ""), outcomes });
  }
  return out;
}

/** "20261202-2015" (UTC) to milliseconds, or NaN. */
export function stamp(s: string | undefined): number {
  const m = (s ?? "").match(/^(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)$/);
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5])) : NaN;
}

// ---- team names ----

const GENERIC = new Set([
  "fc", "afc", "cf", "sc", "ac", "ssc", "as", "club", "de", "del", "la", "le", "futbol", "football", "calcio", "the", "cd", "ud", "sd", "rc", "sv",
  "vfl", "vfb", "tsg", "bv", "bsc", "fk", "pfc", "sk", "if", "bk", "ec", "cr", "ca", "and", "hove", "1",
]);
// Names that stand for a club only as the whole name ("Spurs" alone is Tottenham here; "San Antonio Spurs" is not).
const WHOLE_ALIAS: Record<string, string> = {
  psg: "paris saint germain",
  "man utd": "manchester united",
  "man united": "manchester united",
  "man city": "manchester city",
  spurs: "tottenham hotspur",
  wolves: "wolverhampton wanderers",
  internazionale: "inter",
  "inter milan": "inter",
  "ac milan": "milan",
};
const WORD_ALIAS: Record<string, string> = { munchen: "munich", muenchen: "munich" };
/**
 * Words that make the longer of two names a different side from the shorter: women's, youth and reserve teams, and
 * clubs that share a word with a bigger one ("Paris FC" is not Paris Saint-Germain, "Inter Miami" is not Inter,
 * "Arsenal Tula" is not Arsenal).
 */
const OTHER_SIDE = new Set([
  "women", "womens", "wfc", "ladies", "lfc", "femenino", "feminino", "feminine", "feminin", "frauen", "femminile", "w",
  "u17", "u18", "u19", "u20", "u21", "u23", "ii", "iii", "b", "c", "reserves", "reserve", "youth", "academy", "castilla",
  "saint", "germain", "miami", "tula", "sarandi", "montevideo", "vina", "mar",
]);

/** A team name as a set of distinctive words: accents, club initials ("FC", "AFC"), numbers and "&" dropped. */
export function teamTokens(name: string): string[] {
  const s = (name ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  let words = s.split(" ").filter((t) => t && !GENERIC.has(t) && !/^\d+$/.test(t));
  const whole = WHOLE_ALIAS[words.join(" ")];
  if (whole) words = whole.split(" ");
  return words.map((t) => WORD_ALIAS[t] ?? t);
}

/**
 * Whether two names are the same club: one's words all appear in the other's ("Brighton" = "Brighton & Hove Albion
 * FC", "Atletico Madrid" = "Club Atlético de Madrid"), but "Manchester United" ≠ "Manchester City".
 */
export function teamsAgree(a: string, b: string): boolean {
  const ta = teamTokens(a);
  const tb = teamTokens(b);
  if (!ta.length || !tb.length) return false;
  const [short, long] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  if (!short.some((t) => t.length >= 3)) return false;
  if (!short.every((t) => long.includes(t))) return false;
  return !long.some((t) => !short.includes(t) && OTHER_SIDE.has(t));
}

const DRAW = /^\s*(draw|tie)\b/i;

// ---- matching our question to one of the venue's ----

export type Pick = { label: string; outcome: HlOutcome; what: string };
export type VenueMatch = { question: HlQuestion; picks: Pick[]; kind: "match" | "season" | "fed"; startsAt: number | null; what: string };

/** Rules that settle on something other than the full-time result (or include extra time) rule a match out. */
const NOT_FULL_TIME =
  /half[- ]?time|first half|second half|1st half|2nd half|leading at|\bhandicap\b|\bspread\b|\btotal\b|over\/under|both teams|exact score|correct score|\bcorners?\b|\bcards?\b|to score|goalscorer|clean sheet|by more than|margin|\bqualif|\badvances?\b|\badvancing\b|to lift|extra[- ]time|penalt|overtime/i;
const SUFFIX_EVENT = /\s[-–]\s|\bmore markets\b|\bexact score\b|\bhalf[- ]?time\b|\bcorners\b|\bprops?\b/i;
const LINE_LABEL = /[+-]\s*\d|\d\.\d|\b(over|under|o\/u|handicap|spread|total|goals?|or more|by \d)\b/i;
/** Women's, youth and other sides the venue does not list, named anywhere in the title. */
const OTHER_TEAM = /\b(women'?s?|wfc|ladies|wsl|nwsl|u-?1[7-9]|u-?2[0-3]|youth|reserves?|futsal|esports?|fifa|efootball|ea fc)\b/i;

/** A soccer match question: both sides in the title agree with the venue's two clubs, and the date agrees. */
export function matchSoccer(q: OutsideQuestion, list: HlQuestion[]): VenueMatch | null {
  if (SUFFIX_EVENT.test(q.title) || OTHER_TEAM.test(q.title)) return null;
  const head = q.title.includes(":") && q.outcomes.length === 1 ? q.title.slice(0, q.title.indexOf(":")) : q.title;
  if (head.includes(":")) return null;
  const sides = titleSides(head);
  if (!sides) return null;
  if (NOT_FULL_TIME.test(`${q.title} ${q.rules}`)) return null;
  // A 90-minute result has a draw: a two-way question on a match (a cup tie's "who goes through") is another bet, and
  // a single outcome is paired only when the rules say the result counts 90 minutes.
  const hasDraw = q.outcomes.some((o) => DRAW.test(o.label));
  if (q.outcomes.length >= 2 && !hasDraw) return null;
  if (!hasDraw && !/\b90 minutes|regulation time|regular time|stoppage time|full[- ]time\b/i.test(q.rules)) return null;
  const closes = q.closesAt ? Date.parse(q.closesAt) : NaN;
  const hits = list.filter((h) => {
    if (h.template !== "sportsContestResult") return false;
    const f = h.fields;
    if (!/regulation time/i.test(f.countedPlay ?? "") || !/soccer|football/i.test(f.sport ?? "") || /^american/i.test(f.sport ?? "")) return false;
    const a = f.participantA ?? "";
    const b = f.participantB ?? "";
    const same = (teamsAgree(sides[0], a) && teamsAgree(sides[1], b) && !teamsAgree(sides[0], b)) || (teamsAgree(sides[0], b) && teamsAgree(sides[1], a) && !teamsAgree(sides[0], a));
    if (!same) return false;
    const start = stamp(f.scheduledStart);
    if (!Number.isFinite(start)) return false;
    const startDay = new Date(start).toISOString().slice(0, 10);
    const written = gameDateInText(`${q.title} ${q.rules.slice(0, 400)}`, startDay);
    if (written) {
      // A written kick-off date (US Eastern on both exchanges, so up to a day off the venue's UTC start).
      const ms = Date.parse(`${written}T12:00:00Z`);
      if (Math.abs(ms - Date.parse(`${startDay}T12:00:00Z`)) > 86400_000) return false;
      // Kalshi closes its game questions up to two weeks after the game; a close before the game or far after it is
      // another fixture.
      if (Number.isFinite(closes) && (closes < start - 6 * 3600_000 || closes - start > 16 * 86400_000)) return false;
    } else if (!Number.isFinite(closes) || Math.abs(closes - start) > 36 * 3600_000) {
      return false;
    }
    return true;
  });
  if (hits.length !== 1) return null;
  const h = hits[0];
  const picks: Pick[] = [];
  for (const o of q.outcomes) {
    // An outcome that carries a line or a number ("Arsenal -1.5", "Over 2.5") is a different bet.
    if (LINE_LABEL.test(o.label)) continue;
    let found: HlOutcome[];
    if (DRAW.test(o.label)) found = h.outcomes.filter((x) => /draw/i.test(x.template));
    else found = h.outcomes.filter((x) => x.participant && teamsAgree(o.label, x.participant));
    if (found.length !== 1) continue;
    if (picks.some((p) => p.outcome.id === found[0].id)) return null;
    const what = /draw/i.test(found[0].template) ? "a draw" : `${found[0].participant} to win`;
    picks.push({ label: o.label, outcome: found[0], what });
  }
  if (!picks.length) return null;
  const f = h.fields;
  return {
    question: h,
    picks,
    kind: "match",
    startsAt: stamp(f.scheduledStart),
    what: `${f.participantA} v ${f.participantB} (${f.competition}${f.stage ? `, ${f.stage}` : ""}), result after 90 minutes plus stoppage time`,
  };
}

const COMPETITIONS: Array<{ re: RegExp; hl: RegExp; name: string }> = [
  { re: /\b(english )?premier league\b|\bepl\b/i, hl: /^English Premier League$/i, name: "the English Premier League" },
  { re: /\b(uefa )?champions league\b|\bucl\b/i, hl: /^UEFA Champions League$/i, name: "the UEFA Champions League" },
  { re: /\bsuper bowl\b|\bnfl champion/i, hl: /National Football League/i, name: "the NFL (Super Bowl)" },
  { re: /\bnba (champion|finals|title)|\bnba\b.*\bchampion/i, hl: /^NBA\s*$/i, name: "the NBA" },
];
const NOT_WINNER =
  /\btop\s*\d|\btop goal|scorer|relegat|finish|qualif|runner|second|place\b|\bmvp\b|award|conference|division|\b(east|west)(ern)?\b|\bafc\b|\bnfc\b|rookie|coach|reach the|make the|playoffs?|semi|final four|quarter|group|round|stage|win \d|wins? total|record/i;

/** Season years a title or the question's closing year allows: "2026-27" → 2027; "2027" → 2027. */
export function seasonEndYear(q: OutsideQuestion): number | null {
  const t = q.title;
  const pair = t.match(/\b(20\d\d)\s*[-–/]\s*(\d{2}|20\d\d)\b/);
  if (pair) {
    const a = Number(pair[1]);
    const b = pair[2].length === 2 ? Math.floor(a / 100) * 100 + Number(pair[2]) : Number(pair[2]);
    return b === a + 1 ? b : null;
  }
  const years = [...t.matchAll(/\b(20\d\d)\b/g)].map((m) => Number(m[1]));
  if (years.length === 1) return years[0];
  if (years.length > 1) return null;
  if (!q.closesAt) return null;
  const c = Date.parse(q.closesAt);
  return Number.isFinite(c) ? new Date(c).getUTCFullYear() : null;
}

/** The season-winner question: the same competition and the season ending in the same year. */
export function matchSeason(q: OutsideQuestion, list: HlQuestion[]): VenueMatch | null {
  const comp = COMPETITIONS.find((c) => c.re.test(q.title));
  if (!comp) return null;
  if (COMPETITIONS.filter((c) => c.re.test(q.title)).length !== 1) return null;
  if (!/\b(champion|winner|win|title)\b/i.test(q.title)) return null;
  if (NOT_WINNER.test(q.title)) return null;
  if (/\b(championship league|efl championship)\b/i.test(q.title)) return null;
  // Same words, other competitions: other countries' premier leagues, other confederations' champions leagues,
  // women's and youth competitions, the NBA's in-season cup, other sports.
  if (OTHER_TEAM.test(q.title)) return null;
  if (/\b(indian|ipl|russian|ukrainian|egyptian|canadian|scottish|welsh|irish|northern|bangladesh|lanka|pakistan|caribbean|lebanese|jamaican|ghana|kenyan|nigerian|zambian|maltese|armenian|azerbaijan|kazakhstan|israeli|bosnian|belarusian|caf|concacaf|asian|african|ofc|cricket|darts|rugby|netball|kabaddi|hockey|volleyball|handball|basketball league|in-season|cup)\b/i.test(q.title)) return null;
  const end = seasonEndYear(q);
  if (end == null) return null;
  const hits = list.filter((h) => {
    if (h.template !== "sportsTournamentWinner" || !comp.hl.test(h.fields.competition ?? "")) return false;
    const deadline = stamp(h.fields.resolutionDeadline);
    return Number.isFinite(deadline) && new Date(deadline).getUTCFullYear() === end;
  });
  if (hits.length !== 1) return null;
  const h = hits[0];
  const names = h.outcomes.filter((o) => o.participant);
  const picks: Pick[] = [];
  for (const o of q.outcomes) {
    const found = names.filter((x) => teamsAgree(o.label, x.participant!));
    if (found.length !== 1) continue;
    if (q.outcomes.filter((other) => teamsAgree(other.label, found[0].participant!)).length !== 1) continue;
    picks.push({ label: o.label, outcome: found[0], what: `${found[0].participant} to win` });
  }
  if (!picks.length) return null;
  return { question: h, picks, kind: "season", startsAt: null, what: `the winner of ${comp.name}, season ${h.fields.season ?? end}` };
}

const MONTH_NAMES = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** The Fed's decision at one named meeting; only "No change" is paired, since the venue's "decrease" is any size of cut. */
export function matchFed(q: OutsideQuestion, list: HlQuestion[]): VenueMatch | null {
  if (!/\b(fed|fomc|federal reserve)\b/i.test(q.title)) return null;
  if (/\b(by|before|until|through|how many|cuts in|hikes in|decisions)\b/i.test(q.title)) return null;
  const months = MONTH_NAMES.filter((m) => new RegExp(`\\b${m.slice(0, 3)}(${m.slice(3)}|\\.)?(?![a-z])`, "i").test(q.title));
  if (months.length !== 1) return null;
  const year = (q.title.match(/\b(20\d\d)\b/) ?? [])[1] ?? (q.closesAt ? String(new Date(Date.parse(q.closesAt)).getUTCFullYear()) : null);
  if (!year) return null;
  const label = `${months[0]} ${year}`;
  const hits = list.filter((h) => h.template === "policyRateDecision" && /Federal Open Market Committee/i.test(h.fields.institution ?? "") && (h.fields.decisionLabel ?? "").toLowerCase() === label);
  if (hits.length !== 1) return null;
  const hold = hits[0].outcomes.filter((o) => /policyRateNoChange/.test(o.template));
  if (hold.length !== 1) return null;
  const ours = q.outcomes.filter((o) => /^\s*(no change|hold|unchanged|maintain\w*)\b/i.test(o.label));
  if (ours.length !== 1) return null;
  // The announcement time stands in for a kick-off: no chance within an hour of it, or after it.
  const at = stamp(hits[0].fields.scheduledDecision);
  return { question: hits[0], picks: [{ label: ours[0].label, outcome: hold[0], what: "no change in the Fed's rate" }], kind: "fed", startsAt: Number.isFinite(at) ? at : null, what: `the Fed's ${hits[0].fields.decisionLabel} decision` };
}

/** The first of the three matchers that fits, or null. */
export function matchVenue(q: OutsideQuestion, list: HlQuestion[]): VenueMatch | null {
  return matchSoccer(q, list) ?? matchSeason(q, list) ?? matchFed(q, list);
}

// ---- the order book ----

export type Book = { bid: number; ask: number; bidDepth: number; askDepth: number; at: number | null };

/** Best bid and ask of the "yes" side, and the dollars resting within 3 cents of each best price. */
export function parseBook(json: unknown): Book | null {
  if (!json || typeof json !== "object") return null;
  const levels = (json as { levels?: unknown }).levels;
  if (!Array.isArray(levels) || levels.length !== 2 || !Array.isArray(levels[0]) || !Array.isArray(levels[1])) return null;
  const side = (rows: unknown[]) =>
    rows
      .map((r) => {
        const o = r as { px?: unknown; sz?: unknown };
        return { px: Number(o?.px), sz: Number(o?.sz) };
      })
      .filter((r) => Number.isFinite(r.px) && Number.isFinite(r.sz) && r.px > 0 && r.px < 1 && r.sz > 0);
  const bids = side(levels[0]).sort((a, b) => b.px - a.px);
  const asks = side(levels[1]).sort((a, b) => a.px - b.px);
  if (!bids.length || !asks.length) return null;
  const bid = bids[0].px;
  const ask = asks[0].px;
  if (!(ask > bid)) return null;
  const bidDepth = bids.filter((r) => r.px >= bid - DEPTH_BAND - 1e-9).reduce((s, r) => s + r.px * r.sz, 0);
  const askDepth = asks.filter((r) => r.px <= ask + DEPTH_BAND + 1e-9).reduce((s, r) => s + r.px * r.sz, 0);
  const t = (json as { time?: unknown }).time;
  return { bid, ask, bidDepth, askDepth, at: typeof t === "number" && Number.isFinite(t) ? t : null };
}

/** Whether a book is good enough to quote as a chance: two-sided, at most 5 cents wide, $500 on each side near the top. */
export function bookUsable(b: Book): boolean {
  return b.ask - b.bid <= MAX_SPREAD + 1e-9 && b.bidDepth >= MIN_DEPTH_USD && b.askDepth >= MIN_DEPTH_USD;
}

const usd = (x: number) => (x >= 10000 ? `$${Math.round(x / 1000)}k` : `$${Math.round(x).toLocaleString("en-US")}`);
const cents = (x: number) => `${(x * 100).toFixed(1).replace(/\.0$/, "")}¢`;

/** The read for one paired outcome, with a chance only when the book is usable and the match is more than an hour away. */
export function toRead(q: OutsideQuestion, m: VenueMatch, pick: Pick, book: Book, now: number): OutsideRead {
  const mid = Number(((book.bid + book.ask) / 2).toFixed(4));
  const late = m.startsAt != null && now >= m.startsAt - 3600_000;
  const usable = bookUsable(book) && !late;
  const base: OutsideRead = {
    id: "hyperliquid-outcomes",
    source: "Hyperliquid (real-money outcome market)",
    url: PAGE,
    label: `Hyperliquid's price on ${pick.what}`,
    value: `${pct(mid)} (best bid ${cents(book.bid)}, best ask ${cents(book.ask)})`,
    detail:
      `Hyperliquid is a crypto exchange whose "outcome" markets are bought and sold for USDC (a dollar-pegged coin), so real money is behind the price. ` +
      `This is its market on ${m.what}. Resting near the top of its book: ${usd(book.bidDepth)} of buy orders and ${usd(book.askDepth)} of sell orders within 3 cents of the best prices. ` +
      (usable
        ? `The chance is the middle of the best bid and ask.`
        : late
          ? `It is within an hour of the ${m.kind === "fed" ? "announcement" : "start"} or past it, so no chance is given.`
          : `The book is too thin or too wide (over 5 cents, or under $500 near the top on a side) to read as a chance.`) +
      ` Its settlement rules are its own and can differ from this exchange's.` +
      (usable ? gapSentence(q, pick.label, mid) : ""),
    asOf: new Date(book.at ?? now).toISOString(),
  };
  if (!usable) return base;
  return {
    ...base,
    chance: mid,
    chanceFor: pick.label,
    method: "The middle of the best bid and best ask for this outcome's 'yes' side on Hyperliquid's order book, quoted only when the two are at most 5 cents apart with at least $500 resting within 3 cents of each.",
  };
}

// ---- fetching ----

async function post(body: unknown): Promise<unknown> {
  try {
    const res = await politeFetch(INFO, { method: "POST", headers: HEADERS, body: JSON.stringify(body), signal: AbortSignal.timeout(8000) });
    if (res.status !== 200) return null;
    if (!/json/i.test(res.headers.get("content-type") ?? "")) return null;
    return await res.json();
  } catch {
    return null;
  }
}

let metaCache: { at: number; list: HlQuestion[] } | null = null;

/** Clears the kept question list (for tests). */
export function resetCache(): void {
  metaCache = null;
}

/** Cheap words that must appear before the venue is asked at all: a match-up, a season winner, or the Fed. */
export function worthAsking(q: OutsideQuestion): boolean {
  return !!titleSides(q.title.split(":")[0]) || COMPETITIONS.some((c) => c.re.test(q.title)) || /\b(fed|fomc|federal reserve)\b/i.test(q.title);
}

export const readOtherVenues: OutsideReader = async (question, now) => {
  try {
    if (!worthAsking(question)) return [];
    let budget = 3;
    if (!metaCache || now - metaCache.at > (metaCache.list.length ? META_KEEP_MS : FAIL_KEEP_MS)) {
      budget--;
      const list = parseOutcomeMeta(await post({ type: "outcomeMeta" }));
      // A failed or empty answer is kept for a short while too, so a run of questions does not ask again and again.
      metaCache = { at: now, list };
    }
    if (!metaCache.list.length) return [];
    const m = matchVenue(question, metaCache.list);
    if (!m) return [];
    const reads: OutsideRead[] = [];
    for (const pick of m.picks.slice(0, budget)) {
      const book = parseBook(await post({ type: "l2Book", coin: `#${pick.outcome.id}0` }));
      if (book) reads.push(toRead(question, m, pick, book, now));
    }
    return reads;
  } catch {
    return [];
  }
};

export default readOtherVenues;

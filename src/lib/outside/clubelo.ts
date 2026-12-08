// ClubElo (clubelo.com, no key): club ratings for football (soccer) built from every result since the 1940s, and
// for the next few days' fixtures its own chances of a home win, a draw and an away win after 90 minutes. For a
// question on who wins one named club match, the three figures are shown beside the exchange's prices as context.
// It is a rating model, not a market, so no chance is set.
//
// The old CSV API (api.clubelo.com/Fixtures) did not accept a connection from this machine on 2026-12-01; the site's
// own fixtures page carries the same three figures in its HTML, so that page is read instead: one request, kept for
// an hour.
import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";
import { gameDateInText, easternDate, titleSides } from "./espn.ts";

export const FIXTURES_URL = "https://clubelo.com/Fixtures";

export type Club = { slug: string; name: string; rank: number | null };
export type Fixture = { id: string; kickoff: string; home: Club; away: Club; pHome: number; pDraw: number; pAway: number };

/** Plain text from an HTML fragment: tags dropped, the common entities decoded, spaces squeezed. */
export function htmlText(s: string): string {
  return (s ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&[a-z]+;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** One side's row of a fixture: the club and the first percentage after its "so far" points (its win chance, or the draw's for the home row too). */
function clubRow(row: string): { club: Club; pcts: number[] } | null {
  const link = row.match(/<a href="\/([^"]+)"><span class="max640">[^<]*<\/span><span class="min641">([^<]*)<\/span>/);
  if (!link) return null;
  const rank = row.match(/<small>\s*(\d+)\s*<\/small>/);
  const pcts = [...row.matchAll(/<span class="min1081">\s*([\d.]+)\s*<\/span>/g)].map((m) => Number(m[1]));
  return { club: { slug: link[1], name: htmlText(link[2]), rank: rank ? Number(rank[1]) : null }, pcts };
}

/**
 * The fixtures on ClubElo's fixtures page. Each fixture is two table rows: the home row (with the kickoff time, the
 * home club, its win chance and, spanning both rows, the draw chance) and the away row (the away club and its win
 * chance). A fixture whose three figures do not add up to about 100 is dropped.
 */
export function parseFixtures(html: string): Fixture[] {
  const out: Fixture[] = [];
  if (typeof html !== "string") return out;
  const starts = [...html.matchAll(/data-live-status-game-id="(\d+)"/g)];
  for (let i = 0; i < starts.length; i++) {
    try {
      const from = starts[i].index ?? 0;
      const to = i + 1 < starts.length ? (starts[i + 1].index ?? html.length) : Math.min(html.length, from + 20000);
      const seg = html.slice(from, to);
      const kickoff = seg.match(/data-utc-time='(\d{4}-\d\d-\d\dT\d\d:\d\dZ)'/)?.[1];
      if (!kickoff) continue;
      const split = seg.indexOf("</tr>");
      if (split < 0) continue;
      const homeRow = clubRow(seg.slice(0, split));
      const rest = seg.slice(split + 5);
      const awayEnd = rest.indexOf("</tr>");
      const awayRow = clubRow(awayEnd >= 0 ? rest.slice(0, awayEnd) : rest);
      if (!homeRow || !awayRow || homeRow.pcts.length < 2 || awayRow.pcts.length < 1) continue;
      const [pHome, pDraw] = homeRow.pcts;
      const pAway = awayRow.pcts[0];
      const sum = pHome + pDraw + pAway;
      if (![pHome, pDraw, pAway].every((p) => Number.isFinite(p) && p >= 0 && p <= 100) || Math.abs(sum - 100) > 1.5) continue;
      out.push({ id: starts[i][1], kickoff: new Date(kickoff).toISOString(), home: homeRow.club, away: awayRow.club, pHome: Math.round(pHome * 10) / 1000, pDraw: Math.round(pDraw * 10) / 1000, pAway: Math.round(pAway * 10) / 1000 });
    } catch { /* skip a malformed fixture */ }
  }
  return out;
}

// Words that only say "club" in some language, or the company form; they are dropped before names are compared.
const FILLER = new Set(["fc", "afc", "cf", "sc", "ac", "as", "cd", "ca", "ad", "club", "de", "del", "da", "do", "the", "futbol", "football", "fk", "pfc", "pfk", "sk", "ssc", "us", "sv", "rc", "rcd", "hnk", "gnk", "nk", "kaa", "kv", "aif", "if", "bk", "sad", "cp", "ec", "se", "fbc", "calcio"]);
// Words that, on their own after a ClubElo name, still name the same club ("Hull" and "Hull City").
const SUFFIX = new Set(["city", "town", "united", "albion", "hotspur", "wanderers", "rovers", "county", "athletic"]);
// ClubElo's short forms whose long form adds a word that is not in SUFFIX. Keys and values are already normalised.
const ALIASES: Record<string, string[]> = {
  "man city": ["manchester city"],
  "man united": ["manchester united"],
  forest: ["nottingham forest"],
  "paris sg": ["paris saint germain", "psg"],
  atletico: ["atletico madrid"],
  "bayern munchen": ["bayern munich", "bayern"],
  brighton: ["brighton and hove albion", "brighton hove albion"],
  wolves: ["wolverhampton wanderers", "wolverhampton"],
  "west ham": ["west ham united"],
  "sheffield united": ["sheffield utd"],
  benfica: ["sport lisboa e benfica", "sl benfica"],
  sporting: ["sporting cp", "sporting lisbon", "sporting clube de portugal"],
  porto: ["fc porto"],
  inter: ["inter milan", "internazionale", "inter milano"],
  milan: ["ac milan"],
  napoli: ["ssc napoli"],
  "rennes": ["stade rennais"],
  marseille: ["olympique marseille", "olympique de marseille"],
  lyon: ["olympique lyonnais", "olympique lyon"],
  "leverkusen": ["bayer leverkusen", "bayer 04 leverkusen"],
  dortmund: ["borussia dortmund"],
  gladbach: ["borussia monchengladbach", "monchengladbach"],
  frankfurt: ["eintracht frankfurt"],
  "rb leipzig": ["leipzig"],
  salzburg: ["red bull salzburg"],
  betis: ["real betis", "real betis balompie"],
  celta: ["celta vigo", "rc celta de vigo", "celta de vigo"],
  bilbao: ["athletic bilbao", "athletic club"],
  psv: ["psv eindhoven"],
  "az alkmaar": ["alkmaar"],
  alkmaar: ["az alkmaar"],
  alaves: ["deportivo alaves"],
  espanyol: ["espanyol barcelona"],
};

/** A club name lowercased, without accents, punctuation or filler words: "Club Atlético de Madrid" → "atletico madrid". */
export function normClub(s: string): string {
  return (s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ø/gi, "o").replace(/æ/gi, "ae").replace(/ß/g, "ss").replace(/ł/gi, "l").replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    // Founding years and numbers ("Paderborn 07", "Bayer 04 Leverkusen") are dropped too.
    .filter((w) => w && !FILLER.has(w) && !/^\d+$/.test(w))
    .join(" ");
}

/** Every normalised form that names a ClubElo club: its shown name, its page slug split into words, and known long forms. */
export function clubForms(club: Club): string[] {
  const slugWords = club.slug.replace(/[-_]/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2");
  const base = [normClub(club.name), normClub(slugWords)].filter(Boolean);
  const forms = new Set(base);
  for (const b of base) for (const a of ALIASES[b] ?? []) forms.add(normClub(a));
  return [...forms].filter(Boolean);
}

/** True when a name on the exchange is exactly one of this ClubElo club's forms, with no added word. */
export function exactClub(name: string, club: Club): boolean {
  const n = normClub(name);
  return !!n && clubForms(club).includes(n);
}

/**
 * True when a name on the exchange is this ClubElo club: the same words, or ClubElo's words plus one word such as
 * "City". The added-word form is refused when the name is exactly another club ClubElo lists: "Dundee United" is
 * ClubElo's Dundee United, never Dundee plus "United".
 */
export function sameClub(name: string, club: Club, others: Club[] = []): boolean {
  const n = normClub(name);
  if (!n) return false;
  const forms = clubForms(club);
  if (forms.includes(n)) return true;
  if (others.some((o) => o.slug !== club.slug && exactClub(name, o))) return false;
  for (const f of forms) {
    const extra = n.split(" ");
    const own = f.split(" ");
    if (extra.length === own.length + 1 && own.every((w, i) => extra[i] === w) && SUFFIX.has(extra[extra.length - 1])) return true;
  }
  return false;
}

/** The one side of a fixture a name stands for, or null when it names neither or both. `others` is every club listed, to refuse a near name that is another club. */
export function sideOf(name: string, f: Fixture, others: Club[] = []): "home" | "away" | null {
  const h = sameClub(name, f.home, others);
  const a = sameClub(name, f.away, others);
  return h === a ? null : h ? "home" : "away";
}

// Anything but the 90-minute result of one match: spreads, totals, exact scores, halves, scorers, cards, corners.
const NOT_A_RESULT = /more markets|exact score|spread|handicap|\btotal\b|o\/u|over\/under|\bover\b|\bunder\b|both teams|btts|\bcorners?\b|\bcards?\b|\bhalf\b|half[- ]?time|first goal|\bscorer|to score|clean sheet|\(\s*[-+]\d|\bmargin\b|\bby \d/i;
// A tie, a cup run or a title is decided by more than one 90-minute result. Read in the title only: a match's rules
// name its competition ("the upcoming UEFA Champions League game"), which must not refuse it.
const NOT_ONE_MATCH = /\badvance|\bqualif|\bprogress|\bto lift\b|\bchampion|\bwinner of the (?:cup|league|tie)|aggregate|\bseason\b|\brelegat|\bpromot|\btop (?:four|4|scorer)/i;
// Rules that settle on more than the 90 minutes: going through over two legs, or after extra time and penalties.
const RULES_NOT_90 = /\b(?:advances?|to advance|qualif(?:y|ies) for|progress(?:es)? to|on aggregate|including extra[- ]time|after extra[- ]time|penalty shoot-?out decides)\b/i;
// Other sports that share club names (Rangers, Kings, Panthers): never read here.
const OTHER_SPORT = /\b(NHL|NBA|WNBA|NFL|MLB|NCAA|hockey|basketball|baseball|american football|tennis|cricket|rugby|esports|volleyball|handball)\b/i;
const DRAW = /^\s*(draw|tie)\b/i;

export type Pick = { label: string; side: "home" | "draw" | "away"; price: number | null };

/**
 * The fixture a question is about and which outcome is which side: the title must be "A vs B", both sides must be
 * the two clubs of one fixture, one outcome must be the draw, and every outcome must be home, draw or away.
 */
export function matchQuestion(q: OutsideQuestion, fixtures: Fixture[], now: number): { fixture: Fixture; picks: Pick[] } | null {
  const title = q.title ?? "";
  const rules = q.rules ?? "";
  if (NOT_A_RESULT.test(title) || NOT_ONE_MATCH.test(title) || OTHER_SPORT.test(`${title}\n${rules}\n${q.category ?? ""}`)) return null;
  if (RULES_NOT_90.test(rules) && !/90 minutes/i.test(rules)) return null;
  const sides = titleSides(title);
  if (!sides) return null;
  const outcomes = q.outcomes ?? [];
  if (outcomes.length < 2 || outcomes.length > 3 || !outcomes.some((o) => DRAW.test(o.label ?? ""))) return null;
  const ref = q.closesAt ? easternDate(q.closesAt) : easternDate(now);
  const stated = gameDateInText(`${title}\n${rules}`, ref);
  const close = q.closesAt ? Date.parse(q.closesAt) : NaN;
  const known = fixtures.flatMap((f) => [f.home, f.away]);
  const hits = fixtures.filter((f) => {
    const a = sideOf(sides[0], f, known);
    const b = sideOf(sides[1], f, known);
    if (!a || !b || a === b) return false;
    const kick = Date.parse(f.kickoff);
    if (stated) return easternDate(f.kickoff) === stated;
    return Number.isFinite(close) && Math.abs(kick - close) <= 3 * 3600_000;
  });
  if (hits.length !== 1) return null;
  const fixture = hits[0];
  if (!(Date.parse(fixture.kickoff) > now)) return null;
  const picks: Pick[] = [];
  for (const o of outcomes) {
    const side = DRAW.test(o.label ?? "") ? "draw" : sideOf(o.label ?? "", fixture, known);
    if (!side) return null;
    if (picks.some((p) => p.side === side)) return null;
    picks.push({ label: o.label, side, price: typeof o.price === "number" && Number.isFinite(o.price) ? o.price : null });
  }
  return { fixture, picks };
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
export const venueName = (v: string) => (/kalshi/i.test(v) ? "Kalshi" : /polymarket/i.test(v) ? "Polymarket" : v || "the exchange");

/** "Hull City AFC: ClubElo 22%, Polymarket 24.5¢ (2.5 points higher)". */
export function gapLine(label: string, model: number, price: number | null, venue: string): string {
  const shown = label.replace(/\s*\(.*\)\s*$/, "");
  if (price == null) return `${shown}: ClubElo ${pct(model)}, no price on ${venueName(venue)}`;
  const diff = Math.round((price - model) * 1000) / 10;
  const cents = `${Math.round(price * 1000) / 10}¢`;
  const how = Math.abs(diff) < 0.5 ? "about the same" : `${Math.abs(diff)} points ${diff > 0 ? "higher" : "lower"}`;
  return `${shown}: ClubElo ${pct(model)}, ${venueName(venue)} ${cents} (${how})`;
}

/** The read for a matched fixture. Pure. */
export function buildClubEloRead(q: OutsideQuestion, fixture: Fixture, picks: Pick[], now: number): OutsideRead {
  const p = { home: fixture.pHome, draw: fixture.pDraw, away: fixture.pAway };
  const gaps = picks.map((k) => gapLine(k.label, p[k.side], k.price, q.venue)).join("; ");
  return {
    id: "clubelo",
    source: "ClubElo (club ratings)",
    url: FIXTURES_URL,
    label: `ClubElo's chances for ${fixture.home.name} v ${fixture.away.name} after 90 minutes`,
    value: `${fixture.home.name} win ${pct(fixture.pHome)}, draw ${pct(fixture.pDraw)}, ${fixture.away.name} win ${pct(fixture.pAway)}`,
    detail:
      `ClubElo gives every club a rating that rises or falls after each match by how surprising the result was, and turns the gap between two ratings (plus home advantage) into chances for the 90-minute result. ` +
      `${fixture.home.name} are at home. Against the exchange: ${gaps}. ` +
      `It is a rating model, not a market: it knows nothing of injuries, rested players or other team news, so a gap is a reason to look, not a verdict.`,
    asOf: new Date(now).toISOString(),
  };
}

const HEADERS = { "User-Agent": "PulseDesk/1.0", Accept: "text/html" };
let cache: { at: number; fixtures: Fixture[] } | null = null;

/** The fixtures page, read at most once an hour. Never throws: a failure gives an empty list (and is not kept). */
export async function loadFixtures(now: number): Promise<Fixture[]> {
  if (cache && now - cache.at < 3600_000) return cache.fixtures;
  try {
    const res = await politeFetch(FIXTURES_URL, { headers: HEADERS, signal: AbortSignal.timeout(8000) });
    if (res.status !== 200 || !/html/i.test(res.headers.get("content-type") ?? "")) return [];
    const fixtures = parseFixtures(await res.text());
    if (fixtures.length) cache = { at: now, fixtures };
    return fixtures;
  } catch {
    return [];
  }
}

/** Only questions that could be one club match are fetched for at all. */
export function mightApply(q: OutsideQuestion): boolean {
  const title = q.title ?? "";
  return /sport|soccer|football/i.test(`${q.category ?? ""}`) && !!titleSides(title) && !NOT_A_RESULT.test(title) && (q.outcomes ?? []).some((o) => DRAW.test(o.label ?? ""));
}

export const clubEloReader: OutsideReader = async (question, now) => {
  try {
    if (!mightApply(question)) return [];
    const fixtures = await loadFixtures(now);
    const hit = matchQuestion(question, fixtures, now);
    if (!hit) return [];
    return [buildClubEloRead(question, hit.fixture, hit.picks, now)];
  } catch {
    return [];
  }
};

export default clubEloReader;

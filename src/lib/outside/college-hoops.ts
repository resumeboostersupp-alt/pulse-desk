// Bart Torvik's T-Rank (barttorvik.com, no key): a men's college basketball rating model that publishes, as a public
// file, every game of the season with its own predicted winner, score and win chance (<season>_super_sked.json, where
// the season is named by the year it ends: 2027 for 2026-27). For a question on who wins one men's college game, the
// model's win chances are shown beside the exchange's prices as CONTEXT ONLY: it is a rating model, not a market, so
// no chance is set.
//
// One request (about 5 MB, served compressed), kept for an hour. ESPN's reader (espn.ts) declines college basketball,
// so there is no bookmaker line for these games on this site; if it ever reads one (leagueOf names a league for the
// question), this reader stays silent to avoid two reads on one game.
import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";
import { easternDate, gameDateInText, leagueOf, titleSides } from "./espn.ts";
import { normName } from "./basketball-model.ts";

export const TORVIK = "https://barttorvik.com";

export type TGame = { key: string; date: string; team1: string; team2: string; p1: number; p2: number; neutral: boolean; home: string | null; line: string; played: boolean };

/** The season a date falls in, named by the year it ends: games from August on belong to the next year's season. */
export function seasonOf(at: number): number {
  const d = new Date(at);
  return d.getUTCMonth() >= 7 ? d.getUTCFullYear() + 1 : d.getUTCFullYear();
}

/** "12/2/26" → "2026-12-02". Null when unreadable. */
export function skedDate(s: string): string | null {
  const m = (s ?? "").match(/^(\d{1,2})\/(\d{1,2})\/(\d{2})$/);
  if (!m) return null;
  return `20${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
}

/** The predicted winner and chance in Torvik's line: "Dayton -20.3, 78-58 (96%)" → Dayton, 0.96. Null when unreadable. */
export function lineChance(line: string): { team: string; chance: number } | null {
  const m = (line ?? "").trim().match(/^(.+?)(?:\s+-?\d+(?:\.\d+)?,\s*\d+-\d+)?\s+\((\d{1,3})%\)$/);
  if (!m) return null;
  const chance = Number(m[2]) / 100;
  return chance >= 0.5 && chance <= 1 ? { team: m[1].trim(), chance } : null;
}

/**
 * The games in Torvik's season file. Each row is an array: [1] date, [3] "57 Notre Dame vs. 54 Villanova" (vs. for a
 * neutral floor, "at" when the second team is at home), [4] the predicted line in words, [8] first team, [12] its win
 * chance, [14] second team, [18] its win chance, [24] the final result once played. Rows of another shape are skipped.
 */
export function parseSked(body: unknown): TGame[] {
  const out: TGame[] = [];
  if (!Array.isArray(body)) return out;
  for (const r of body) {
    if (!Array.isArray(r) || r.length < 25) continue;
    const date = skedDate(String(r[1] ?? ""));
    const team1 = String(r[8] ?? "").trim();
    const team2 = String(r[14] ?? "").trim();
    const p1 = Number(r[12]);
    const p2 = Number(r[18]);
    if (!date || !team1 || !team2 || !(p1 >= 0 && p1 <= 1) || !(p2 >= 0 && p2 <= 1) || Math.abs(p1 + p2 - 1) > 0.01) continue;
    // The line in words names the predicted winner and its chance; the two numbers must agree with it. Once a game
    // is played the file replaces the chances with its result (1 and 0), and such a row is then refused here.
    const said = lineChance(String(r[4] ?? ""));
    if (!said) continue;
    const named = said.team === team1 ? p1 : said.team === team2 ? p2 : null;
    if (named == null || Math.abs(named - said.chance) > 0.006) continue;
    const matchup = String(r[3] ?? "");
    const neutral = /\svs\.\s/.test(matchup);
    const home = !neutral && /\sat\s/.test(matchup) ? team2 : null;
    out.push({ key: String(r[0] ?? ""), date, team1, team2, p1, p2, neutral, home, line: String(r[4] ?? ""), played: String(r[24] ?? "").trim() !== "" });
  }
  return out;
}

// ---- Team names ----

// Torvik's names (as his file writes them) whose exchange form is not the same words. "St." is also read as "State".
const ALIASES: Record<string, string[]> = {
  Connecticut: ["UConn"], "N.C. State": ["North Carolina State", "NC State"], Mississippi: ["Ole Miss"], "UNC Greensboro": ["UNCG"],
  "UNC Wilmington": ["UNCW"], "UNC Asheville": ["UNCA"], "Miami FL": ["Miami", "Miami Florida"], "Miami OH": ["Miami Ohio", "Miami (OH)"],
  "Saint Mary's": ["Saint Marys", "St. Mary's"], "St. John's": ["Saint John's"], "Saint Joseph's": ["St. Joseph's"],
  "Little Rock": ["Arkansas Little Rock", "UALR"], "Louisiana Monroe": ["UL Monroe"], Louisiana: ["Louisiana Lafayette", "UL Lafayette"],
  "Texas A&M Corpus Chris": ["Texas A&M Corpus Christi", "Texas A&M-CC"], "UMass Lowell": ["Massachusetts Lowell"], Massachusetts: ["UMass"],
  "Southern Miss": ["Southern Mississippi"], "Cal St. Fullerton": ["CSU Fullerton"], "Cal St. Northridge": ["CSUN"], "Cal St. Bakersfield": ["CSU Bakersfield"],
  FIU: ["Florida International"], LIU: ["Long Island University", "Long Island"], Detroit: ["Detroit Mercy"], "Illinois Chicago": ["UIC"],
  "IU Indy": ["IUPUI", "IU Indianapolis"], "Purdue Fort Wayne": ["Fort Wayne"], "Tennessee Martin": ["UT Martin"], "Texas Rio Grande Valley": ["UTRGV", "UT Rio Grande Valley"],
  "Sam Houston St.": ["Sam Houston"], "McNeese St.": ["McNeese"], "Nicholls St.": ["Nicholls"], "Southeast Missouri St.": ["Southeast Missouri", "SEMO"],
  Albany: ["UAlbany"], Penn: ["Pennsylvania"], BYU: ["Brigham Young"], SMU: ["Southern Methodist"], TCU: ["Texas Christian"], UCF: ["Central Florida"],
  USC: ["Southern California"], LSU: ["Louisiana State"], VCU: ["Virginia Commonwealth"], UTEP: ["Texas El Paso"], UTSA: ["Texas San Antonio"],
  UNLV: ["Nevada Las Vegas"], UAB: ["Alabama Birmingham"], VMI: ["Virginia Military"], Omaha: ["Nebraska Omaha"], "Hawaii": ["Hawai'i"],
};
/** A school name in comparable words: lower case, no punctuation, "A&M" kept as "a m", "&" and "and" dropped. */
export function normSchool(s: string): string {
  return normName((s ?? "").replace(/\bA&M\b/gi, "A M").replace(/&/g, " ")).replace(/\band\b/g, " ").replace(/\s+/g, " ").trim();
}
const stateForm = (n: string) => n.replace(/\bst\b(?=\s|$)/g, "state");
const ALIAS_MAP = new Map(Object.entries(ALIASES).map(([k, v]) => [normSchool(k), v]));

/** Every comparable form of one of Torvik's team names. */
export function schoolForms(team: string): string[] {
  const n = normSchool(team);
  const forms = new Set([n, stateForm(n)]);
  for (const a of ALIAS_MAP.get(n) ?? []) {
    forms.add(normSchool(a));
    forms.add(stateForm(normSchool(a)));
  }
  // "St. John's" is a saint, not a state: its "state" form is dropped when the name starts with "St.".
  if (/^st\s/.test(n)) forms.delete(stateForm(n));
  return [...forms].filter(Boolean);
}

/**
 * The one Torvik team a name on the exchange stands for: "Rider Broncs" → Rider, "Connecticut Huskies" → Connecticut.
 * The name must be a team's form, or a form followed by a nickname of one or two words; the longest form wins
 * ("North Carolina State Wolfpack" is N.C. State, not North Carolina), and a tie between teams is no match.
 */
export function schoolOf(name: string, teams: string[]): string | null {
  const words = normSchool(name).split(" ").filter(Boolean);
  if (!words.length) return null;
  let best: { team: string; len: number }[] = [];
  for (const t of teams) {
    for (const f of schoolForms(t)) {
      const fw = f.split(" ");
      const extra = words.length - fw.length;
      if (extra < 0 || extra > 2 || !fw.every((w, i) => words[i] === w)) continue;
      if (!best.length || fw.length > best[0].len) best = [{ team: t, len: fw.length }];
      else if (fw.length === best[0].len && !best.some((b) => b.team === t)) best.push({ team: t, len: fw.length });
    }
  }
  return best.length === 1 ? best[0].team : null;
}

// ---- Which questions ----

const CBB = /\bCBB\b|college basketball|\bNCAAB\b|\bNCAAM\b|ncaa (?:men'?s )?basketball|men'?s college basketball/i;
const NOT_MEN = /\bwomen|\bWBB\b|\bCWBB\b|\bNCAAW\b|lady\b/i;
// Spreads, totals, halves and props: the title's own words, then the rules' settlement words.
const NOT_A_WINNER = /spread|handicap|\btotal\b|over\/under|\bo\/u\b|\bpoints\b|\bhalf\b|\b1H\b|\b2H\b|first half|second half|margin|\bby \d|race to|player|rebounds|assists|threes|three-pointers|\bseed\b|tournament|champion|final four|\bconference\b|season|march madness|bracket/i;
const RULES_NOT_WINNER = /\bwins? (?:the game )?by (?:more than |over |at least )?\d|\bby (?:more than|over) \d|combined (?:score|total|points)|points combined|at halftime|\bhalftime\b|first half|in regulation|regulation time/i;

export type HoopsMatch = { game: TGame; picks: Array<{ label: string; team: string; chance: number; price: number | null }> };

/**
 * The one Torvik game a question is about. Strict: the question must say it is men's college basketball, the title
 * must be "A vs. B" (or "A at B") with both sides naming one Torvik team each, the two teams must meet exactly once on
 * the stated day (US Eastern) or else on the day the question closes, the game must not be played yet, and every
 * outcome must name one of the two teams.
 */
export function matchHoops(q: OutsideQuestion, games: TGame[], now: number): HoopsMatch | null {
  const title = q.title ?? "";
  const rules = q.rules ?? "";
  const text = `${title}\n${rules}\n${q.category ?? ""}`;
  if (!CBB.test(text) || NOT_MEN.test(text) || NOT_A_WINNER.test(title) || RULES_NOT_WINNER.test(rules)) return null;
  const sides = titleSides(title);
  if (!sides) return null;
  const ref = q.closesAt ? easternDate(q.closesAt) : easternDate(now);
  const day = gameDateInText(`${title}\n${rules}`, ref) ?? (q.closesAt ? easternDate(q.closesAt) : null);
  if (!day) return null;
  const onDay = games.filter((g) => g.date === day);
  // Names are resolved against every team in the file, not only that day's: "North Carolina Central Eagles" must
  // resolve to North Carolina Central (or nothing), never to North Carolina because only North Carolina plays that day.
  const teams = [...new Set(games.flatMap((g) => [g.team1, g.team2]))];
  const a = schoolOf(sides[0], teams);
  const b = schoolOf(sides[1], teams);
  if (!a || !b || a === b) return null;
  const hits = onDay.filter((g) => (g.team1 === a && g.team2 === b) || (g.team1 === b && g.team2 === a));
  if (hits.length !== 1 || hits[0].played) return null;
  const game = hits[0];
  // A game on today's date may already be under way: Torvik's file has no tip-off time, so the question's close
  // (Polymarket closes a game question at tip-off) must still be ahead.
  if (q.closesAt && !(Date.parse(q.closesAt) > now)) return null;
  const picks: HoopsMatch["picks"] = [];
  for (const o of q.outcomes ?? []) {
    const t = schoolOf(o.label ?? "", [game.team1, game.team2]);
    if (!t || picks.some((p) => p.team === t)) return null;
    picks.push({ label: o.label, team: t, chance: t === game.team1 ? game.p1 : game.p2, price: typeof o.price === "number" && Number.isFinite(o.price) ? o.price : null });
  }
  if (!picks.length) return null;
  return { game, picks };
}

// ---- The read ----

const pct = (x: number) => (x < 0.01 || x > 0.99 ? `${(x * 100).toFixed(1)}%` : `${Math.round(x * 100)}%`);
const venueName = (v: string) => (/kalshi/i.test(v) ? "Kalshi" : /polymarket/i.test(v) ? "Polymarket" : v || "the exchange");

/** "Rider Broncs: T-Rank 3%, Polymarket 0.5¢ (2.5 points lower)". */
export function gapLine(label: string, model: number, price: number | null, venue: string): string {
  if (price == null) return `${label}: T-Rank ${pct(model)}, no price on ${venueName(venue)}`;
  const diff = Math.round((price - model) * 1000) / 10;
  const how = Math.abs(diff) < 0.5 ? "about the same" : `${Math.abs(diff)} ${Math.abs(diff) === 1 ? "point" : "points"} ${diff > 0 ? "higher" : "lower"}`;
  return `${label}: T-Rank ${pct(model)}, ${venueName(venue)} ${Math.round(price * 1000) / 10}¢ (${how})`;
}

/** The read for a matched game. Pure. Context only: no chance is set. */
export function buildHoopsRead(q: OutsideQuestion, m: HoopsMatch, now: number, season: number): OutsideRead {
  const g = m.game;
  const where = g.neutral ? "on a neutral floor" : g.home ? `at ${g.home}` : "";
  const gaps = m.picks.map((p) => gapLine(p.label, p.chance, p.price, q.venue)).join("; ");
  return {
    id: "torvik-trank",
    source: "Bart Torvik's T-Rank (rating model)",
    url: `${TORVIK}/schedule.php?date=${g.date.replace(/-/g, "")}&conlimit=`,
    label: `T-Rank's win chances for ${g.team1} v ${g.team2}${where ? ` ${where}` : ""}`,
    value: `${g.team1} ${pct(g.p1)}, ${g.team2} ${pct(g.p2)}${g.line ? ` (predicted: ${g.line})` : ""}`,
    detail:
      `T-Rank rates every men's college team by points scored and allowed per possession, adjusted for opponents and venue, and turns two ratings into a predicted score and a win chance. ` +
      `Against the exchange: ${gaps}. It is a rating model from the ${season - 1}-${String(season).slice(2)} season's results, not a market: it does not see injuries, rest or late news, so a gap is a reason to look, not a verdict.`,
    asOf: new Date(now).toISOString(),
  };
}

// ---- Fetching ----

const HEADERS = { "User-Agent": "PulseDesk/1.0", Accept: "application/json" };
const KEEP_MS = 3600_000;
let cache: { at: number; season: number; games: TGame[] } | null = null;

/** The season's games, read at most once an hour. Never throws: a failure gives an empty list (and is not kept). */
export async function loadSked(now: number): Promise<TGame[]> {
  const season = seasonOf(now);
  if (cache && cache.season === season && now - cache.at < KEEP_MS) return cache.games;
  try {
    const res = await politeFetch(`${TORVIK}/${season}_super_sked.json`, { headers: HEADERS, signal: AbortSignal.timeout(8000) });
    if (res.status !== 200 || !/json/i.test(res.headers.get("content-type") ?? "")) return [];
    const games = parseSked(await res.json());
    if (games.length) cache = { at: now, season, games };
    return games;
  } catch {
    return [];
  }
}

export const collegeHoopsReader: OutsideReader = async (question, now) => {
  try {
    const text = `${question.title ?? ""}\n${question.rules ?? ""}\n${question.category ?? ""}`;
    if (!CBB.test(text) || NOT_MEN.test(text) || !titleSides(question.title ?? "")) return [];
    // If ESPN's reader ever reads this game (it names a league for it), its bookmaker line is the better read.
    if (leagueOf(question)) return [];
    const games = await loadSked(now);
    const hit = matchHoops(question, games, now);
    if (!hit) return [];
    return [buildHoopsRead(question, hit, now, seasonOf(now))];
  } catch {
    return [];
  }
};

export default collegeHoopsReader;

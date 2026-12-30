// bp15 (2026-12-28): men's college basketball from CollegeBasketballData.com, built OFF. Pure: the addresses, the parsers,
// the budget rule and the chance. The requests live in cbb.server.ts, which nothing on the site calls while CBB_ON is false.
//
// Terms (bp14, read once 2026-12-28): scheduled reads, own models and private storage are allowed; republishing the raw
// data is not. So ratings and Elo figures are never shown, printed or returned by a route: counts and field names only.
// The API also serves betting lines. They are never asked for and are not an input.
//
// The field names below were found by the owner's three dry reads (mode=bp15-cbb-dry, 2026-12-28 to 12-30).
import type { TGame } from "../outside/college-hoops.ts";

/**
 * The switch. false: no request, no row, no chance. Turned on only with a register entry. Decided on 2026-12-30: no live test
 * in the 2026-27 season (register 2026-12-30-algo25-no-college-live-test). A writer, if there ever is one, stores the rating
 * before the start, from a read made after both teams' earlier games were over, and never reads it back later: the rating of a
 * game further ahead moves each time one of its teams plays.
 */
export const CBB_ON: boolean = false;
export const CBBD_HOST = "api.collegebasketballdata.com";

const enc = encodeURIComponent;
/** A season is named by the year it ends: 2027 for 2026-27 (games from August on belong to the next year's). */
export const cbbSeason = (at: number): number => new Date(at).getUTCFullYear() + (new Date(at).getUTCMonth() >= 7 ? 1 : 0);
export const teamsUrl = (season: number): string => `https://${CBBD_HOST}/teams?season=${season}`;
export const eloUrl = (season: number): string => `https://${CBBD_HOST}/ratings/elo?season=${season}`;
export const gamesUrl = (from: number, to: number): string => `https://${CBBD_HOST}/games?startDateRange=${enc(new Date(from).toISOString())}&endDateRange=${enc(new Date(to).toISOString())}`;

// ---- The budget: one free pool of 1,000 calls a month, shared with CollegeFootballData ----

/**
 * Football comes first. Its two readers can use at most 180 (keyed-sources.server.ts, three calls every 12 hours, not
 * counted in api_quota) and 600 (quota "cfbd") a month; this reader's own cap (quota "cbbd") is 124. 180 + 600 + 124 is
 * under 1,000, so football keeps every call it may make even if all three spend their caps. Second guard: past POOL_STOP
 * calls used by everyone, basketball stops, which leaves football more than a whole month of its planned 320.
 */
export const POOL = 1000;
export const FOOTBALL_UNCOUNTED = 180;
export const POOL_STOP = 450;

/** Whether basketball may ask once more. Every unknown stops it: football's calls are never risked on a missing count. */
export function mayAsk(use: { football: number | null; basketball: number | null; providerUsed?: number | null }, now: number): { ok: boolean; used: number | null; why: string | null } {
  if (use.football == null || use.basketball == null) return { ok: false, used: null, why: "this month's count could not be read" };
  const d = new Date(now);
  const days = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  const uncounted = Math.ceil((FOOTBALL_UNCOUNTED * d.getUTCDate()) / days);
  const used = Math.max(use.football + use.basketball + uncounted, use.providerUsed ?? 0);
  return used >= POOL_STOP ? { ok: false, used, why: `the shared month's calls are at ${used}: the rest is kept for football` } : { ok: true, used, why: null };
}

// ---- The parsers ----

type Row = Record<string, unknown>;
const rowsOf = (json: unknown): Row[] => (Array.isArray(json) ? json.filter((r): r is Row => r != null && typeof r === "object" && !Array.isArray(r)) : []);
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** The field names of an answer's rows (names only, never a value), for the dry read. */
export const fieldNames = (json: unknown): string[] => [...new Set(rowsOf(json).slice(0, 50).flatMap((r) => Object.keys(r)))].sort();

/** The schools in a teams answer, by the name its games use. */
export const parseTeams = (json: unknown): string[] => [...new Set(rowsOf(json).map((r) => text(r.school) ?? text(r.team)).filter((t): t is string => t != null))].sort();

export function parseElo(json: unknown): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rowsOf(json)) {
    const team = text(r.team);
    const elo = num(r.elo) ?? num(r.rating);
    if (team && elo != null) out.set(team, elo);
  }
  return out;
}

export type CbbGame = { id: string; start: number; home: string; away: string; neutral: boolean; homeElo: number | null; awayElo: number | null; played: boolean };

/**
 * Whether a game has begun or will not be played. The status word decides when it is known: a coming game may carry a
 * 0-0 score, so points speak only for a row whose status says neither (algo13, after the first dry read found no game
 * ahead).
 */
function begun(r: Row): boolean {
  const status = text(r.status)?.toLowerCase() ?? "";
  if (/final|progress|cancel|postpone/.test(status)) return true;
  if (/^(scheduled|pre|upcoming|not.?started)/.test(status)) return false;
  return num(r.homePoints) != null || num(r.awayPoints) != null;
}

/** Why a row is no game we can use, or null. */
function unusable(r: Row): "noId" | "noStart" | "noTeams" | "floorNotStated" | null {
  if (r.id == null) return "noId";
  if (!Number.isFinite(Date.parse(text(r.startDate) ?? ""))) return "noStart";
  const [home, away] = [text(r.homeTeam), text(r.awayTeam)];
  if (!home || !away || home === away) return "noTeams";
  return typeof r.neutralSite === "boolean" ? null : "floorNotStated";
}

/** Games with a start time, two teams and a stated floor. A game whose floor is not stated is left out, never guessed. */
export function parseGames(json: unknown): CbbGame[] {
  return rowsOf(json).filter((r) => unusable(r) == null).map((r) => ({ id: String(r.id), start: Date.parse(text(r.startDate)!), home: text(r.homeTeam)!, away: text(r.awayTeam)!, neutral: r.neutralSite as boolean, homeElo: num(r.homeTeamEloStart), awayElo: num(r.awayTeamEloStart), played: begun(r) }));
}

// ---- The chance ----

/** DRAFT, frozen only by a register entry: the usual 400-point Elo scale, and 65 points for playing at home. */
export const ELO_SCALE = 400;
export const HOME_ELO = 65;

/** The home side's chance from the two Elo ratings before the game; no edge on a neutral floor. Null without both. */
export function eloChance(g: Pick<CbbGame, "homeElo" | "awayElo" | "neutral">): number | null {
  if (g.homeElo == null || g.awayElo == null) return null;
  return 1 / (1 + 10 ** (-(g.homeElo - g.awayElo + (g.neutral ? 0 : HOME_ELO)) / ELO_SCALE));
}

const eastern = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });

/**
 * The games in the shape the exchange matcher takes (outside/college-hoops.ts matchHoops). A game already begun, or
 * without both ratings, carries `played: true`, which the matcher refuses: it is kept so that its two schools still
 * count when names are resolved.
 */
export function toMatchable(games: readonly CbbGame[], now: number): TGame[] {
  return games.map((g) => {
    const p = eloChance(g);
    return { key: g.id, date: eastern.format(new Date(g.start)), team1: g.away, team2: g.home, p1: p == null ? 0.5 : 1 - p, p2: p ?? 0.5, neutral: g.neutral, home: g.neutral ? null : g.home, line: "", played: g.played || g.start <= now || p == null };
  });
}

// MoneyPuck (moneypuck.com, no key): its own pre-game win chances for every NHL game, published as one small CSV
// file per game at moneypuck.com/moneypuck/predictions/<NHL game id>.csv, with the split between a win in regulation
// time and a win in overtime or a shootout. The NHL's own public schedule (api-web.nhle.com, no key) turns the
// question's two teams and date into that game id. Two requests per question.
//
// ESPN's reader (espn.ts) already shows ESPN's model and a sportsbook line for NHL games; this is a second,
// independent model. It is a rating model, not a market, so no chance is set: the figures are context.
import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";
import { easternDate, gameDateInText, looksLikeGame, rulesAreGameWinner, titleSides } from "./espn.ts";

export type NhlTeam = { abbrev: string; place: string; common: string };
export type NhlGame = { id: string; day: string; start: string; state: string; home: NhlTeam; away: NhlTeam };
export type Prediction = { gameId: string; home: string; away: string; homeReg: number; homeOT: number; homeAll: number; awayReg: number; awayOT: number; awayAll: number; bookHome: number | null };

const str = (v: unknown): string => (typeof v === "string" ? v : v && typeof v === "object" && typeof (v as { default?: unknown }).default === "string" ? String((v as { default: string }).default) : "");

/** The games in an api-web.nhle.com /v1/schedule/<date> body (the week from that date), with each one's US Eastern day. */
export function parseSchedule(body: unknown): NhlGame[] {
  const weeks = (body as { gameWeek?: unknown[] } | null)?.gameWeek;
  if (!Array.isArray(weeks)) return [];
  const out: NhlGame[] = [];
  for (const w of weeks as Array<Record<string, any>>) {
    const day = typeof w?.date === "string" ? w.date : "";
    for (const g of Array.isArray(w?.games) ? (w.games as Array<Record<string, any>>) : []) {
      const team = (t: any): NhlTeam | null => {
        const abbrev = str(t?.abbrev);
        const place = str(t?.placeName);
        const common = str(t?.commonName);
        return abbrev && place && common ? { abbrev, place, common } : null;
      };
      const home = team(g?.homeTeam);
      const away = team(g?.awayTeam);
      const id = g?.id != null ? String(g.id) : "";
      if (!home || !away || !/^\d{10}$/.test(id) || typeof g?.startTimeUTC !== "string" || !day) continue;
      out.push({ id, day, start: g.startTimeUTC, state: String(g?.gameState ?? ""), home, away });
    }
  }
  return out;
}

const norm = (s: string) => (s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[’'.]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/** The ways a question can name a team: "Florida Panthers", "Florida", "Panthers", "FLA", and Kalshi's "New York R". */
export function teamForms(t: NhlTeam): string[] {
  return [`${t.place} ${t.common}`, t.place, t.common, t.abbrev, `${t.place} ${t.common.slice(0, 1)}`].map(norm).filter(Boolean);
}

/** The one team, among all teams on the schedule, a name stands for; null when none, or when it could be two ("New York"). */
export function teamByName(name: string, teams: NhlTeam[]): NhlTeam | null {
  const n = norm(name);
  if (!n) return null;
  const seen = new Map<string, NhlTeam>();
  for (const t of teams) if (teamForms(t).includes(n)) seen.set(t.abbrev, t);
  return seen.size === 1 ? [...seen.values()][0] : null;
}

// Hockey must be named: "Panthers", "Kings", "Jets" and "Rangers" are also teams in other sports.
const HOCKEY = /\bNHL\b|\bice hockey\b|\bhockey\b/i;
const OTHER = /\b(NBA|WNBA|NFL|MLB|AHL|KHL|NCAA|college|basketball|baseball|soccer|football|women'?s hockey|PWHL|olympic)\b/i;

/** The one scheduled game a question is about, or null. Strict on league, the two teams, and the day. */
export function findNhlGame(q: OutsideQuestion, games: NhlGame[], now: number): NhlGame | null {
  const title = q.title ?? "";
  const text = `${title}\n${q.rules ?? ""}`;
  if (!HOCKEY.test(`${text}\n${q.category ?? ""}`) || OTHER.test(text)) return null;
  if (!looksLikeGame(title)) return null;
  const sides = titleSides(title);
  if (!sides) return null;
  const teams = games.flatMap((g) => [g.home, g.away]);
  const a = teamByName(sides[0], teams);
  const b = teamByName(sides[1], teams);
  if (!a || !b || a.abbrev === b.abbrev) return null;
  const ref = q.closesAt ? easternDate(q.closesAt) : easternDate(now);
  const stated = gameDateInText(q.rules ?? "", ref) ?? gameDateInText(title, ref);
  const close = q.closesAt ? Date.parse(q.closesAt) : NaN;
  const hits = games.filter((g) => {
    const pair = (g.home.abbrev === a.abbrev && g.away.abbrev === b.abbrev) || (g.home.abbrev === b.abbrev && g.away.abbrev === a.abbrev);
    if (!pair) return false;
    // With no date in the question, two meetings in one week cannot be told apart unless it closes at the start time.
    if (stated) return g.day === stated;
    return Number.isFinite(close) && Math.abs(Date.parse(g.start) - close) <= 12 * 3600_000;
  });
  if (hits.length !== 1) return null;
  const g = hits[0];
  // Only a game not yet begun: MoneyPuck's figure is a pre-game one, and a live price already knows the score.
  if (!(g.state === "FUT" || g.state === "PRE") || !(Date.parse(g.start) > now)) return null;
  return g;
}

/** One game's MoneyPuck prediction file. Every chance must be a number from 0 to 1 and the four regulation and overtime parts must add up to 1. */
export function parseMoneyPuck(text: string): Prediction | null {
  if (typeof text !== "string") return null;
  const lines = text.trim().split(/\r?\n/);
  if (lines.length < 2 || !/^gameID,/.test(lines[0])) return null;
  const head = lines[0].split(",").map((s) => s.trim());
  const row = lines[1].split(",").map((s) => s.trim());
  const at = (name: string) => row[head.indexOf(name)];
  const num = (name: string) => {
    const v = Number(at(name));
    return head.includes(name) && Number.isFinite(v) && v >= 0 && v <= 1 ? v : NaN;
  };
  const p: Prediction = {
    gameId: at("gameID") ?? "",
    home: at("homeTeamCode") ?? "",
    away: at("roadTeamCode") ?? "",
    homeReg: num("preGameHomeTeamWinInRegScore"),
    homeOT: num("preGameHomeTeamWinInOTScore"),
    homeAll: num("preGameHomeTeamWinOverallScore"),
    awayReg: num("preGameAwayTeamWinInRegScore"),
    awayOT: num("preGameAwayTeamWinInOTScore"),
    awayAll: num("preGameAwayTeamWinOverallScore"),
    bookHome: null,
  };
  const book = Number(at("preGameBettingOddsHomeWinPrediction"));
  p.bookHome = Number.isFinite(book) && book > 0 && book < 1 ? book : null;
  const parts = [p.homeReg, p.homeOT, p.homeAll, p.awayReg, p.awayOT, p.awayAll];
  if (!p.gameId || !p.home || !p.away || parts.some((x) => !Number.isFinite(x))) return null;
  if (Math.abs(p.homeReg + p.homeOT + p.awayReg + p.awayOT - 1) > 0.02 || Math.abs(p.homeAll + p.awayAll - 1) > 0.02) return null;
  return p;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const venueName = (v: string) => (/kalshi/i.test(v) ? "Kalshi" : /polymarket/i.test(v) ? "Polymarket" : v || "the exchange");
const fullName = (t: NhlTeam) => `${t.place} ${t.common}`;

/** Which side each of the question's outcomes is, for the gap line; outcomes that name neither team are left out. */
export function outcomeSides(q: OutsideQuestion, g: NhlGame): Array<{ label: string; side: "home" | "away"; price: number | null }> {
  const out: Array<{ label: string; side: "home" | "away"; price: number | null }> = [];
  for (const o of q.outcomes ?? []) {
    const t = teamByName(o.label ?? "", [g.home, g.away]);
    if (t) out.push({ label: o.label, side: t.abbrev === g.home.abbrev ? "home" : "away", price: typeof o.price === "number" && Number.isFinite(o.price) ? o.price : null });
  }
  return out;
}

// Regulation-time wording, and wording that says overtime and the shootout count (so the question is the full game).
const REGULATION = /after regulation|in regulation|regulation time|end of regulation|\b60 minutes\b/gi;
const OT_COUNTS = /includ\w* (?:any )?(?:overtime|ot\b|shoot-?outs?)|(?:overtime|shoot-?outs?)[^.]{0,40}\b(?:count|included|includes)\b/i;

/**
 * What a question's rules settle on: the full-game winner, the winner in regulation time (60 minutes, a tie
 * possible), or something else (a margin, a total, a period), which gets no read. Unclear wording gets none either.
 */
export function rulesKind(rules: string): "game" | "regulation" | null {
  const r = rules ?? "";
  if (rulesAreGameWinner(r)) return "game";
  const mentionsRegulation = new RegExp(REGULATION.source, "i").test(r);
  if (!mentionsRegulation) return null;
  // Taken out, the regulation wording must leave a plain winner question: no margin, total or period on top.
  if (!rulesAreGameWinner(r.replace(REGULATION, " "))) return null;
  return OT_COUNTS.test(r) ? "game" : "regulation";
}

/** The read for a matched game and its prediction, or null when the file is for another game or the rules are not about who wins. Pure. */
export function buildHockeyRead(q: OutsideQuestion, g: NhlGame, p: Prediction, asOf: string): OutsideRead | null {
  if (p.gameId !== g.id || p.home !== g.home.abbrev || p.away !== g.away.abbrev) return null;
  const kind = rulesKind(q.rules ?? "");
  if (!kind) return null;
  // At least one outcome must be one of the two teams (an over/under or a yes/no on something else is not this).
  if (!outcomeSides(q, g).length) return null;
  const regulation = kind === "regulation";
  const home = fullName(g.home);
  const away = fullName(g.away);
  const ot = p.homeOT + p.awayOT;
  const venue = venueName(q.venue);
  const gaps = outcomeSides(q, g).map((o) => {
    const model = regulation ? (o.side === "home" ? p.homeReg : p.awayReg) : o.side === "home" ? p.homeAll : p.awayAll;
    if (o.price == null) return "";
    const diff = Math.round((o.price - model) * 1000) / 10;
    return ` ${venue} prices ${o.label} at ${Math.round(o.price * 1000) / 10}¢, ${Math.abs(diff) < 0.5 ? "about the same as" : `${Math.abs(diff)} points ${diff > 0 ? "above" : "below"}`} MoneyPuck's ${pct(model)}.`;
  }).join("");
  // MoneyPuck writes a game's file about two days ahead and adds the bookmakers' line nearer the start; until then the
  // figure is an early one, usually made before the starting goalies are known (seen 2026-12-02: Sharks at Rangers,
  // 25% against 40 on Polymarket, with no line yet).
  const book = p.bookHome != null
    ? ` The bookmakers' line MoneyPuck shows gives ${home} ${pct(p.bookHome)}.`
    : " MoneyPuck has not added the bookmakers' line yet, so this is an early figure, usually made before the starting goalies are known.";
  return {
    id: "moneypuck",
    source: "MoneyPuck (NHL model)",
    url: "https://moneypuck.com/",
    label: regulation ? `MoneyPuck's chances for ${away} at ${home} in regulation time` : `MoneyPuck's win chances for ${away} at ${home}`,
    value: regulation
      ? `${away} ${pct(p.awayReg)}, ${home} ${pct(p.homeReg)}, tied after 60 minutes ${pct(ot)}`
      : `${away} ${pct(p.awayAll)}, ${home} ${pct(p.homeAll)} (overtime and shootout included)`,
    detail:
      `MoneyPuck's model rates teams mainly on the quality of the chances they create and allow ("expected goals"), plus goalies and rest. ` +
      (regulation
        ? `With overtime counted it has ${away} ${pct(p.awayAll)} and ${home} ${pct(p.homeAll)}.`
        : `It splits that as ${away} ${pct(p.awayReg)} and ${home} ${pct(p.homeReg)} in regulation time, with a ${pct(ot)} chance the game is tied after 60 minutes.`) +
      `${gaps}${book} It is a model, not a market: a late goalie change or injury may not be in it yet.`,
    asOf,
  };
}

const HEADERS_JSON = { "User-Agent": "PulseDesk/1.0", Accept: "application/json" };
const HEADERS_CSV = { "User-Agent": "PulseDesk/1.0", Accept: "text/csv" };

const schedules = new Map<string, { at: number; games: NhlGame[] }>();

/** The NHL schedule for the week from a day, kept for an hour (game states move, so not longer). Never throws. */
export async function loadSchedule(from: string, now: number): Promise<NhlGame[]> {
  const kept = schedules.get(from);
  if (kept && now - kept.at < 3600_000) return kept.games;
  try {
    const res = await politeFetch(`https://api-web.nhle.com/v1/schedule/${from}`, { headers: HEADERS_JSON, signal: AbortSignal.timeout(8000) });
    if (res.status !== 200 || !/json/i.test(res.headers.get("content-type") ?? "")) return [];
    const games = parseSchedule(await res.json());
    if (games.length) {
      if (schedules.size > 30) schedules.clear();
      schedules.set(from, { at: now, games });
    }
    return games;
  } catch {
    return [];
  }
}

export const hockeyModelReader: OutsideReader = async (question, now) => {
  try {
    const text = `${question.title ?? ""}\n${question.rules ?? ""}\n${question.category ?? ""}`;
    if (!/sport|hockey|nhl/i.test(question.category ?? "") || !HOCKEY.test(text) || !looksLikeGame(question.title ?? "") || !titleSides(question.title ?? "") || !rulesKind(question.rules ?? "")) return [];
    const ref = question.closesAt ? easternDate(question.closesAt) : easternDate(now);
    const day = gameDateInText(question.rules ?? "", ref) ?? gameDateInText(question.title ?? "", ref) ?? ref;
    // The schedule answers for the week starting on the day asked, so the day before is asked to catch late games.
    const from = new Date(Date.parse(`${day}T12:00:00Z`) - 86400_000).toISOString().slice(0, 10);
    const game = findNhlGame(question, await loadSchedule(from, now), now);
    if (!game) return [];
    const mp = await politeFetch(`https://moneypuck.com/moneypuck/predictions/${game.id}.csv`, { headers: HEADERS_CSV, signal: AbortSignal.timeout(8000) });
    if (mp.status !== 200) return [];
    const pred = parseMoneyPuck(await mp.text());
    if (!pred) return [];
    const modified = Date.parse(mp.headers.get("last-modified") ?? "");
    const read = buildHockeyRead(question, game, pred, new Date(Number.isFinite(modified) ? modified : now).toISOString());
    return read ? [read] : [];
  } catch {
    return [];
  }
};

export default hockeyModelReader;

// Tennis Abstract (tennisabstract.com, no key): Jeff Sackmann's current Elo ratings for every ATP and WTA player with
// ten or more tour-level, qualifying, Challenger or bigger ITF matches in the last year, overall and by surface,
// published as one HTML table per tour and updated about weekly. For a question on who wins one singles match, both
// players' ratings and the win chance the rating gap implies are shown as context. It is a rating model, not a
// market, so no chance is set. One request per tour, kept for an hour.
import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";
import { easternDate, gameDateInText } from "./espn.ts";

export type Tour = "atp" | "wta";
export type Surface = "hard" | "clay" | "grass";
export type Player = { name: string; elo: number; hard: number | null; clay: number | null; grass: number | null; rank: number; /** The official ATP or WTA ranking, when the table gives one. */ tourRank: number | null };
export type Table = { tour: Tour; updated: string | null; players: Player[] };

export const PAGE: Record<Tour, string> = {
  atp: "https://tennisabstract.com/reports/atp_elo_ratings.html",
  wta: "https://tennisabstract.com/reports/wta_elo_ratings.html",
};

const cellText = (s: string) =>
  s.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/\s+/g, " ").trim();

/**
 * The rating table on a Tennis Abstract Elo report. Columns: Elo rank, player, age, Elo, (gap), hard rank, hard Elo,
 * clay rank, clay Elo, grass rank, grass Elo, ... A row without a name or an overall Elo is skipped.
 */
export function parseEloTable(html: string, tour: Tour): Table {
  const players: Player[] = [];
  const updated = (typeof html === "string" ? html : "").match(/Last update:\s*(\d{4}-\d\d-\d\d)/)?.[1] ?? null;
  if (typeof html !== "string") return { tour, updated, players };
  for (const m of html.matchAll(/<tr><td align="right">\d+<\/td>[\s\S]*?<\/tr>/g)) {
    const cells = m[0].replace(/^<tr>/, "").split(/<\/td>/).map(cellText);
    const num = (i: number) => {
      const v = Number(cells[i]);
      return cells[i] !== "" && Number.isFinite(v) && v > 500 && v < 3500 ? v : null;
    };
    const rank = Number(cells[0]);
    const name = cells[1] ?? "";
    const elo = num(3);
    if (!name || elo == null || !Number.isFinite(rank)) continue;
    const tourRank = Number(cells[15]);
    players.push({ name, elo, hard: num(6), clay: num(8), grass: num(10), rank, tourRank: cells[15] && Number.isInteger(tourRank) && tourRank > 0 ? tourRank : null });
  }
  return { tour, updated, players };
}

/** A player's name for comparing: no accents, hyphens or dots, lowercase: "Valentin Gonzalez-Galino" → "valentin gonzalez galino". */
export function normName(s: string): string {
  return (s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ø/gi, "o").replace(/ł/gi, "l").replace(/đ/gi, "d").toLowerCase().replace(/[^a-z]+/g, " ").trim();
}

/** The one player whose full name is exactly this name; null when none or more than one (two players share it). */
export function findPlayer(name: string, table: Table): Player | null {
  const n = normName(name);
  if (!n || n.split(" ").length < 2) return null;
  const hits = table.players.filter((p) => normName(p.name) === n);
  return hits.length === 1 ? hits[0] : null;
}

// Anything but who wins one whole singles match.
const NOT_MATCH_WINNER = /\bset\s*\d|\bsets?\b|\bgames?\b|total|o\/u|over\/under|handicap|spread|tie-?break|\baces?\b|double faults?|\bbreaks?\b|\bwinner\b(?!.*\bvs)|to win the (?:title|tournament)|champion|\bdoubles\b|\/|exact score|retire|walkover/i;
// Rules that settle on part of a match.
const RULES_PART = /first set|\bset 1\b|second set|total (?:sets|games)|games handicap|number of (?:sets|games)|wins? the (?:first|second|third) set/i;

/** The two players of a singles match title: "Angers: Sonay Kartal vs Greet Minnen", "Sinner vs. Alcaraz". */
export function matchSides(title: string): [string, string] | null {
  let t = (title ?? "").trim().replace(/\?+$/, "");
  if (NOT_MATCH_WINNER.test(t)) return null;
  // A tournament prefix ends at the last ": " before the players.
  const colon = t.lastIndexOf(": ");
  if (colon >= 0) t = t.slice(colon + 2);
  t = t.replace(/^will\s+/i, "").replace(/\s*\((?:[^()]|\([^()]*\))*\)\s*/g, " ").trim();
  const parts = t.split(/\s+(?:vs\.?|v\.?|versus)\s+/i);
  if (parts.length !== 2) return null;
  const clean = (s: string) => s.replace(/\s+(?:win|wins|match|to win).*$/i, "").replace(/^\s*\[\d+\]\s*/, "").trim();
  const a = clean(parts[0]);
  const b = clean(parts[1]);
  return a && b && a.split(/\s+/).length >= 2 && b.split(/\s+/).length >= 2 ? [a, b] : null;
}

/** Which tour a question is on, from its title prefix (W35, M15) or rules (WTA, ATP); null when it does not say or says both. */
export function tourOf(q: OutsideQuestion): Tour | null {
  const text = `${q.title ?? ""}\n${q.rules ?? ""}`;
  const w = /^\s*W\d{2,3}\b/.test(q.title ?? "") || /\bWTA\b|women'?s singles/i.test(text);
  const m = /^\s*M\d{2,3}\b/.test(q.title ?? "") || /\bATP\b|men'?s singles/i.test(text);
  return w === m ? null : w ? "wta" : "atp";
}

/** The surface, when the question names it or a Grand Slam whose surface is fixed. */
export function surfaceOf(text: string): Surface | null {
  const t = text ?? "";
  const hits = new Set<Surface>();
  if (/\bclay\b|roland garros|french open/i.test(t)) hits.add("clay");
  if (/\bgrass\b|wimbledon/i.test(t)) hits.add("grass");
  if (/\bhard[- ]?court\b|\bhardcourt\b|australian open|\bus open\b|indoor hard/i.test(t)) hits.add("hard");
  return hits.size === 1 ? [...hits][0] : null;
}

/** Best of five sets: men's singles main draw at the four Grand Slams only. */
export function bestOfFive(q: OutsideQuestion, tour: Tour): boolean {
  const text = `${q.title ?? ""}\n${q.rules ?? ""}`;
  return tour === "atp" && /australian open|roland garros|french open|wimbledon|\bus open\b/i.test(text) && !/qualif/i.test(text) && !/best of three|best-of-three/i.test(text);
}

/** The chance the first player wins a best-of-three match from two Elo ratings: 1 / (1 + 10^(gap / 400)). */
export function eloChance(a: number, b: number): number {
  return 1 / (1 + Math.pow(10, (b - a) / 400));
}

/**
 * A best-of-three chance turned into best-of-five, by finding the per-set chance s that gives it
 * (p3 = s²(3 − 2s)) and playing five sets with it (p5 = s³(10 − 15s + 6s²)).
 */
export function toBestOfFive(p3: number): number {
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 60; i++) {
    const s = (lo + hi) / 2;
    if (s * s * (3 - 2 * s) < p3) lo = s;
    else hi = s;
  }
  const s = (lo + hi) / 2;
  return s * s * s * (10 - 15 * s + 6 * s * s);
}

/** The match's start written in the rules ("scheduled for December 2, 2026 at 4:00AM ET"), as epoch ms; the day's start in New York when no time is given. */
export function scheduledStart(q: OutsideQuestion, now: number): number | null {
  const ref = q.closesAt ? easternDate(q.closesAt) : easternDate(now);
  const text = `${q.rules ?? ""}\n${q.title ?? ""}`;
  const day = gameDateInText(text, ref);
  if (!day) return null;
  const tm = text.match(/\bat\s+(\d{1,2})(?::(\d\d))?\s*([AP])\.?M\.?\s*(?:ET|EST|EDT|Eastern)\b/i);
  let h = 0;
  let min = 0;
  if (tm) {
    h = Number(tm[1]) % 12 + (/p/i.test(tm[3]) ? 12 : 0);
    min = Number(tm[2] ?? 0);
  }
  return easternWallToUtc(day, h, min);
}

/** A New York wall-clock time on a YYYY-MM-DD day as epoch ms (daylight time handled). */
export function easternWallToUtc(day: string, h: number, min: number): number {
  const [y, m, d] = day.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d, h, min);
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(guess));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const shown = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"));
  return guess + (guess - shown);
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const venueName = (v: string) => (/kalshi/i.test(v) ? "Kalshi" : /polymarket/i.test(v) ? "Polymarket" : v || "the exchange");

/** The read for two matched players. Pure. */
export function buildTennisRead(args: { q: OutsideQuestion; table: Table; a: Player; b: Player; surface: Surface | null; five: boolean; now: number }): OutsideRead {
  const { q, table, a, b, surface, five, now } = args;
  const ra = (surface && a[surface]) || a.elo;
  const rb = (surface && b[surface]) || b.elo;
  const usedSurface = !!surface && a[surface] != null && b[surface] != null;
  const p3 = eloChance(usedSurface ? ra : a.elo, usedSurface ? rb : b.elo);
  const pa = five ? toBestOfFive(p3) : p3;
  const ratingWord = usedSurface ? `${surface}-court Elo` : "Elo";
  const shown = (p: Player) => (usedSurface && surface ? p[surface] ?? p.elo : p.elo);
  const gaps: string[] = [];
  for (const o of q.outcomes ?? []) {
    const n = normName(o.label ?? "");
    const side = n === normName(a.name) ? pa : n === normName(b.name) ? 1 - pa : null;
    if (side == null || typeof o.price !== "number" || !Number.isFinite(o.price)) continue;
    const diff = Math.round((o.price - side) * 1000) / 10;
    gaps.push(`${venueName(q.venue)} prices ${o.label} at ${Math.round(o.price * 1000) / 10}¢, ${Math.abs(diff) < 0.5 ? "about the same as" : `${Math.abs(diff)} points ${diff > 0 ? "above" : "below"}`} the ratings' ${pct(side)}.`);
  }
  // A player whose official ranking is far below the rating's has usually been away (injury, a break): the rating
  // keeps the old results, and the market discounts the return. Seen live 2026-12-01: Nicolas Jarry, Elo 169th,
  // ATP 746th, 93% by the ratings against 81.5 on Polymarket.
  const away = [a, b].filter((p) => p.tourRank != null && p.tourRank > 2.5 * p.rank + 50);
  const absence = away.map((p) => ` ${p.name}'s official ranking (${p.tourRank}) is far below the rating's (${p.rank}), which usually means a long absence, so the rating may be out of date.`).join("");
  return {
    id: "tennis-elo",
    source: "Tennis Abstract (Elo ratings)",
    url: PAGE[table.tour],
    label: `Elo ratings and the win chance they imply: ${a.name} v ${b.name}`,
    value: `${a.name} ${Math.round(shown(a))}, ${b.name} ${Math.round(shown(b))}: ${a.name} wins about ${pct(pa)} of the time`,
    detail:
      `An Elo rating goes up or down after every match by how surprising the result was, so it credits whom a player beat, not the round reached; ${a.name} is ranked ${a.rank} and ${b.name} ${b.rank} by it on the ${table.tour.toUpperCase()} list. ` +
      `A 100-point gap is about a 64% favourite over three sets.${usedSurface ? ` The ${surface}-court ratings are used because the question names the surface.` : " The overall ratings are used, since the question does not say the surface."}${five ? " Turned into best of five sets, which favours the stronger player." : ""} ` +
      `${gaps.join(" ")}${absence} Ratings are updated about weekly${table.updated ? ` (last ${table.updated})` : ""} and know nothing of injuries or form this week.`,
    asOf: table.updated ? `${table.updated}T00:00:00.000Z` : new Date(now).toISOString(),
  };
}

const HEADERS = { "User-Agent": "PulseDesk/1.0", Accept: "text/html" };
const cache = new Map<Tour, { at: number; table: Table }>();

/** One tour's table, read at most once an hour. Never throws. */
export async function loadTable(tour: Tour, now: number): Promise<Table | null> {
  const kept = cache.get(tour);
  if (kept && now - kept.at < 3600_000) return kept.table;
  try {
    const res = await politeFetch(PAGE[tour], { headers: HEADERS, signal: AbortSignal.timeout(8000) });
    if (res.status !== 200 || !/html/i.test(res.headers.get("content-type") ?? "")) return null;
    const table = parseEloTable(await res.text(), tour);
    if (table.players.length < 100) return null;
    cache.set(tour, { at: now, table });
    return table;
  } catch {
    return null;
  }
}

/** Whether a question is about one singles tennis match not yet begun, from its words alone. */
export function isSinglesMatch(q: OutsideQuestion, now: number): boolean {
  const text = `${q.title ?? ""}\n${q.rules ?? ""}`;
  if (!/\btennis\b|\bATP\b|\bWTA\b|\bITF\b/i.test(`${text}\n${q.category ?? ""}`)) return false;
  if (/doubles|mixed/i.test(text) || RULES_PART.test(q.rules ?? "")) return false;
  if (!matchSides(q.title ?? "")) return false;
  const start = scheduledStart(q, now);
  return start != null && start > now;
}

export const tennisEloReader: OutsideReader = async (question, now) => {
  try {
    if (!isSinglesMatch(question, now)) return [];
    const sides = matchSides(question.title ?? "");
    if (!sides) return [];
    const tour = tourOf(question);
    const tours: Tour[] = tour ? [tour] : ["atp", "wta"];
    const found: Array<{ table: Table; a: Player; b: Player }> = [];
    for (const t of tours) {
      const table = await loadTable(t, now);
      if (!table) continue;
      const a = findPlayer(sides[0], table);
      const b = findPlayer(sides[1], table);
      if (a && b && a !== b) found.push({ table, a, b });
    }
    // Both players on exactly one list; a name pair on both lists cannot say which match is meant.
    if (found.length !== 1) return [];
    const { table, a, b } = found[0];
    const text = `${question.title ?? ""}\n${question.rules ?? ""}`;
    return [buildTennisRead({ q: question, table, a, b, surface: surfaceOf(text), five: bestOfFive(question, table.tour), now })];
  } catch {
    return [];
  }
};

export default tennisEloReader;

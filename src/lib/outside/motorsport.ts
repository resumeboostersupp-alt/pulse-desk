// Jolpica (api.jolpi.ca, no key): the public successor to the Ergast Formula 1 database, with the current season's
// standings and calendar. For Formula 1 championship questions (who finishes 1st, 4th, or ahead of whom) it shows the
// points, the gaps, the races left and the most points still to be won, and says plainly when the arithmetic has
// already settled the question. For a race-winner question it shows how many races each named driver has won this
// season. All of it is context: points arithmetic and a season's win count are not a chance for one race, so no
// chance is set. Two requests per question, three for a constructors' question; kept for an hour.
import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";
import { gameDateInText } from "./espn.ts";

const API = "https://api.jolpi.ca/ergast/f1";

export type Driver = { id: string; given: string; family: string; code: string; points: number; wins: number; position: number; team: string };
export type Constructor = { id: string; name: string; points: number; wins: number; position: number };
export type Race = { round: number; name: string; date: string; start: string; sprint: boolean };
export type Standings<T> = { season: number; round: number; rows: T[] };

const num = (v: unknown) => (typeof v === "string" || typeof v === "number") && Number.isFinite(Number(v)) ? Number(v) : NaN;

/** The driver standings in a Jolpica driverStandings body; null when it is not one. */
export function parseDriverStandings(body: unknown): Standings<Driver> | null {
  const table = (body as any)?.MRData?.StandingsTable;
  const list = table?.StandingsLists?.[0];
  const season = num(list?.season);
  const round = num(list?.round);
  if (!Number.isFinite(season) || !Number.isFinite(round) || !Array.isArray(list?.DriverStandings)) return null;
  const rows: Driver[] = [];
  for (const r of list.DriverStandings as any[]) {
    const d = r?.Driver;
    const points = num(r?.points);
    const position = num(r?.position);
    if (typeof d?.driverId !== "string" || typeof d?.familyName !== "string" || !Number.isFinite(points)) continue;
    rows.push({ id: d.driverId, given: String(d.givenName ?? ""), family: d.familyName, code: String(d.code ?? ""), points, wins: num(r?.wins) || 0, position: Number.isFinite(position) ? position : rows.length + 1, team: String(r?.Constructors?.[0]?.name ?? "") });
  }
  rows.sort((a, b) => b.points - a.points || a.position - b.position);
  return rows.length ? { season, round, rows } : null;
}

/** The constructor standings in a Jolpica constructorStandings body; null when it is not one. */
export function parseConstructorStandings(body: unknown): Standings<Constructor> | null {
  const list = (body as any)?.MRData?.StandingsTable?.StandingsLists?.[0];
  const season = num(list?.season);
  const round = num(list?.round);
  if (!Number.isFinite(season) || !Number.isFinite(round) || !Array.isArray(list?.ConstructorStandings)) return null;
  const rows: Constructor[] = [];
  for (const r of list.ConstructorStandings as any[]) {
    const c = r?.Constructor;
    const points = num(r?.points);
    if (typeof c?.constructorId !== "string" || typeof c?.name !== "string" || !Number.isFinite(points)) continue;
    rows.push({ id: c.constructorId, name: c.name, points, wins: num(r?.wins) || 0, position: num(r?.position) || rows.length + 1 });
  }
  rows.sort((a, b) => b.points - a.points || a.position - b.position);
  return rows.length ? { season, round, rows } : null;
}

/** The races in a Jolpica season schedule body, with whether each weekend has a sprint. */
export function parseSchedule(body: unknown): { season: number; races: Race[] } | null {
  const t = (body as any)?.MRData?.RaceTable;
  const season = num(t?.season);
  if (!Number.isFinite(season) || !Array.isArray(t?.Races)) return null;
  const races: Race[] = [];
  for (const r of t.Races as any[]) {
    const round = num(r?.round);
    if (!Number.isFinite(round) || typeof r?.raceName !== "string" || !/^\d{4}-\d\d-\d\d$/.test(r?.date ?? "")) continue;
    const start = `${r.date}T${typeof r.time === "string" ? r.time : "12:00:00Z"}`;
    races.push({ round, name: r.raceName, date: r.date, start: Number.isFinite(Date.parse(start)) ? new Date(Date.parse(start)).toISOString() : `${r.date}T12:00:00.000Z`, sprint: !!r.Sprint });
  }
  races.sort((a, b) => a.round - b.round);
  return { season, races };
}

/**
 * The most points one driver or one team can still score after the standings' round. From 2025 there is no point
 * for the fastest lap: a race win is 25 and a sprint win 8; a team can take first and second (25 + 18, 8 + 7). For
 * earlier seasons the fastest-lap point is added. A weekend whose sprint is run but whose race is not yet in the
 * standings is still counted in full, which can only overstate what is left (never call a question settled too early).
 */
export function pointsLeft(season: number, round: number, races: Race[], who: "driver" | "team", now?: number): { races: number; sprints: number; max: number } {
  // A race whose start is still to come is counted even when the standings already carry its round (standings that
  // took in a sprint before the Sunday race), so the points still to be won are never understated.
  const left = races.filter((r) => r.round > round || (now != null && Date.parse(r.start) > now));
  const sprints = left.filter((r) => r.sprint).length;
  const lap = season < 2025 ? 1 : 0;
  const perRace = who === "driver" ? 25 + lap : 43 + lap;
  const perSprint = who === "driver" ? 8 : 15;
  return { races: left.length, sprints, max: left.length * perRace + sprints * perSprint };
}

const norm = (s: string) => (s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[’'.]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/** The one driver in the standings a name stands for: full name, short name ("Kimi Antonelli"), surname when unique, or the three-letter code. */
export function driverByName(name: string, drivers: Driver[]): Driver | null {
  const n = norm(name);
  if (!n) return null;
  const forms = (d: Driver) => {
    const given = norm(d.given).split(" ");
    return [norm(`${d.given} ${d.family}`), norm(`${given[given.length - 1]} ${d.family}`), norm(`${given[0]} ${d.family}`), norm(d.code)];
  };
  const full = drivers.filter((d) => forms(d).includes(n));
  if (full.length === 1) return full[0];
  if (full.length > 1) return null;
  const sur = drivers.filter((d) => norm(d.family) === n);
  return sur.length === 1 ? sur[0] : null;
}

/** The one team in the standings a name stands for: "Mercedes", "Red Bull" or "Red Bull Racing", "McLaren"; null when unsure. */
export function constructorByName(name: string, teams: Constructor[]): Constructor | null {
  const n = norm(name);
  if (!n) return null;
  const hits = teams.filter((t) => {
    const forms = [norm(t.name), norm(t.id.replace(/_/g, " "))];
    return forms.includes(n) || forms.some((f) => f && (n.startsWith(`${f} `) || f.startsWith(`${n} `)));
  });
  return hits.length === 1 ? hits[0] : null;
}

/**
 * Who can still finish in place `n` on points alone. A rival is surely above when it leads by more than the most
 * points left, and may end above when it could catch up (a tie counts as "may": ties go to count-back of best
 * results). A driver can finish n-th only if fewer than n rivals are surely above and at least n - 1 may end above.
 * That is a necessary condition, so "cannot" is certain and "can" means "not ruled out".
 */
export function canFinish(points: number[], i: number, n: number, max: number): boolean {
  let surely = 0;
  let may = 0;
  points.forEach((p, j) => {
    if (j === i) return;
    if (p > points[i] + max) surely++;
    if (p + max >= points[i]) may++;
  });
  return surely <= n - 1 && may >= n - 1;
}

export type Kind =
  | { kind: "place"; who: "driver" | "team"; place: number }
  | { kind: "ahead"; a: string; b: string }
  | { kind: "race"; name: string };

const OTHER_SERIES = /\b(F2|F3|Formula ?2|Formula ?3|Formula E|F1 Academy|MotoGP|Moto2|Moto3|IndyCar|Indy 500|NASCAR|WEC|Le Mans|Supercars|DTM|WRC|rally|Extreme E|esports|sim racing)\b/i;
const RACE_PROPS = /pole|practice|\bFP\d|qualif|fastest lap|podium|head-to-head|\bh2h\b|constructor|team|safety car|red flag|virtual|sprint|take place|scores? (?:1st|first)|\bpoints?\b|top \d|\bDNF|retire|classified|finish(?:es)? (?:in|ahead|above|top)|margin|lap\b|overtake|pit ?stop|crash|penalt|grid|start(?:s|ing)? (?:from|position)|lead(?:s|er)? (?:after|at)|nationality|\bteammate/i;
const PLACE_WORDS: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10 };

/** What kind of Formula 1 question this is, from its title and rules; null for anything else (props, other series, unclear). */
export function f1Kind(q: OutsideQuestion): Kind | null {
  const title = q.title ?? "";
  const text = `${title}\n${q.rules ?? ""}`;
  if (!/\bF1\b|Formula (?:1|One)\b/i.test(`${text}\n${q.category ?? ""}`) || OTHER_SERIES.test(text)) return null;
  const ahead = title.match(/\bwill (.+?) finish (?:ahead of|above|higher than) (.+?) in the (?:\d{4} )?(?:F1 |Formula (?:1|One) )?drivers'?(?:’)? championship/i);
  if (ahead) return { kind: "ahead", a: ahead[1].trim(), b: ahead[2].trim() };
  const champ = title.match(/\b(drivers?|constructors?)'?(?:’)?\s+(?:world\s+)?champion(?:ship)?\b/i);
  if (champ) {
    const who = /^constructor/i.test(champ[1]) ? "team" : "driver";
    if (/\b(?:lead(?:er)?|after|by (?:the )?(?:end of )?|at the summer|halfway|points?|margin|clinch(?:es)? (?:at|in|before))\b/i.test(title)) return null;
    // A range of places or a place counted from the bottom is not one place: refused rather than read as the title.
    if (/\btop[- ]?(?:\d|three|five|ten)|\bbottom\b|\blast\b|\bpodium\b|\bworst\b|\blowest\b|\bhighest\b|\bbetter than\b|\bworse than\b/i.test(title)) return null;
    // The place asked: "4th Place", "finish 2nd", "finishes in third", "runner-up"; none of these means the title.
    // Any ordinal left over that is not one of these ("win a 5th title") makes the question unclear, and it is refused.
    const ORD = "(\\d{1,2}(?:st|nd|rd|th)|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)";
    const placeRe = new RegExp(`\\b${ORD}\\s+place\\b|\\bfinish(?:es)?\\s+(?:in\\s+)?(?:the\\s+)?${ORD}\\b|\\bP(\\d{1,2})\\b`, "gi");
    const found = new Set<number>();
    for (const m of title.matchAll(placeRe)) {
      const raw = (m[1] ?? m[2] ?? m[3] ?? "").toLowerCase();
      const n = PLACE_WORDS[raw] ?? Number.parseInt(raw, 10);
      if (Number.isFinite(n)) found.add(n);
    }
    if (/\brunner[- ]?up\b/i.test(title)) found.add(2);
    const leftover = title.replace(placeRe, " ").match(/\b\d{1,2}(?:st|nd|rd|th)\b|\b(?:second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\b/i);
    if (found.size > 1 || leftover) return null;
    const place = found.size ? [...found][0] : 1;
    return place >= 1 && place <= 20 ? { kind: "place", who, place } : null;
  }
  const race = title.match(/\b((?:[A-Z][\p{L}'’.-]*\s+){1,4})Grand Prix\b/u);
  if (race && /winner|\bwin\b|who will win/i.test(title) && !RACE_PROPS.test(title)) return { kind: "race", name: `${race[1].trim()} Grand Prix` };
  return null;
}

const venueName = (v: string) => (/kalshi/i.test(v) ? "Kalshi" : /polymarket/i.test(v) ? "Polymarket" : v || "the exchange");
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
const pts = (n: number) => `${n % 1 ? n.toFixed(1) : n} point${n === 1 ? "" : "s"}`;

/** The season a question names ("2026 F1 season", "2026 Drivers' Championship"), or null when it names none or more than one. */
export function seasonNamed(q: OutsideQuestion): number | null {
  const years = new Set([...`${q.title ?? ""} ${q.rules ?? ""}`.matchAll(/\b(20\d\d)\s+(?:F1|Formula|FIA|season|drivers|constructors|world)/gi)].map((m) => Number(m[1])));
  for (const m of (q.title ?? "").matchAll(/\b(20\d\d)\b/g)) years.add(Number(m[1]));
  return years.size === 1 ? [...years][0] : null;
}

type Ctx = { q: OutsideQuestion; drivers: Standings<Driver>; races: Race[]; teams: Standings<Constructor> | null; now: number };

function afterLine(c: Ctx): string {
  const last = c.races.find((r) => r.round === c.drivers.round);
  return last ? `after round ${c.drivers.round} (${last.name}, ${last.date})` : `after round ${c.drivers.round}`;
}

function asOf(c: Ctx): string {
  const last = c.races.find((r) => r.round === c.drivers.round);
  return last ? last.start : new Date(c.now).toISOString();
}

const page = (season: number, who: "driver" | "team") => `https://www.formula1.com/en/results/${season}/${who === "driver" ? "drivers" : "team"}`;

/** The read for a championship-place question. Pure. Null when no outcome names someone in the standings. */
export function buildPlaceRead(c: Ctx, who: "driver" | "team", place: number): OutsideRead | null {
  const rows: Array<{ name: string; points: number; wins: number }> = who === "driver"
    ? c.drivers.rows.map((d) => ({ name: `${d.given} ${d.family}`.trim(), points: d.points, wins: d.wins }))
    : (c.teams?.rows ?? []).map((t) => ({ name: t.name, points: t.points, wins: t.wins }));
  const season = who === "driver" ? c.drivers.season : c.teams?.season;
  const round = who === "driver" ? c.drivers.round : c.teams?.round;
  if (!rows.length || season == null || round == null || place > rows.length) return null;
  const named = (c.q.outcomes ?? []).flatMap((o) => {
    const i = who === "driver"
      ? c.drivers.rows.indexOf(driverByName(o.label ?? "", c.drivers.rows) as Driver)
      : (c.teams?.rows ?? []).indexOf(constructorByName(o.label ?? "", c.teams?.rows ?? []) as Constructor);
    return i >= 0 ? [{ label: o.label, price: o.price, i }] : [];
  });
  if (!named.length) return null;
  const left = pointsLeft(season, round, c.races, who, c.now);
  const points = rows.map((r) => r.points);
  const able = rows.map((_, i) => canFinish(points, i, place, left.max));
  const contenders = rows.filter((_, i) => able[i]);
  const placeWord = place === 1 ? (who === "driver" ? "the drivers' title" : "the constructors' title") : `${ordinal(place)} place in the ${who === "driver" ? "drivers'" : "constructors'"} standings`;
  const leftLine = left.races === 0
    ? "No races are left on the calendar."
    : `${left.races} race${left.races === 1 ? "" : "s"}${left.sprints ? ` and ${left.sprints} sprint${left.sprints === 1 ? "" : "s"}` : ""} left: at most ${pts(left.max)} more for any one ${who === "driver" ? "driver" : "team"}.`;
  const around = rows.slice(Math.max(0, place - 3), Math.min(rows.length, place + 2)).map((r) => `${r.name} ${r.points}`).join(", ");
  const decided = contenders.length === 1;
  const venue = venueName(c.q.venue);
  const outLines = named.map((o) => `${o.label}: ${able[o.i] ? "still in reach" : "can no longer finish there"}${typeof o.price === "number" && Number.isFinite(o.price) ? ` (${venue} ${Math.round(o.price * 1000) / 10}¢)` : ""}`).join("; ");
  return {
    id: "jolpica-f1",
    source: "Jolpica F1 standings (Ergast successor)",
    url: page(season, who),
    label: `${season} Formula 1 standings ${afterLine(c)}: who can still take ${placeWord}`,
    value: decided
      ? `Settled by points: ${contenders[0].name} ${place === 1 ? "has won" : "will finish"} ${placeWord}${left.races ? `, with ${pts(left.max)} left to win` : ""}`
      : `${contenders.length} still in reach; ${around}`,
    detail:
      `${leftLine} ` +
      (decided
        ? `No one else can reach ${contenders[0].name}'s position on points, so the arithmetic has settled it (barring a penalty or disqualification that changes the official standings). `
        : `Still in reach on points: ${contenders.slice(0, 8).map((r) => `${r.name} (${r.points})`).join(", ")}. This is arithmetic, not a forecast: it says who could still get there, not how likely it is. `) +
      `${outLines}.`,
    asOf: asOf(c),
  };
}

/** " Polymarket prices Yes at 98.7¢." for a one-outcome yes/no question, else "". */
function yesPrice(q: OutsideQuestion): string {
  const o = q.outcomes ?? [];
  return o.length === 1 && typeof o[0].price === "number" && Number.isFinite(o[0].price) ? ` ${venueName(q.venue)} prices Yes at ${Math.round(o[0].price * 1000) / 10}¢.` : "";
}

/** The read for "will A finish ahead of B in the drivers' championship". Pure. */
export function buildAheadRead(c: Ctx, aName: string, bName: string): OutsideRead | null {
  const a = driverByName(aName, c.drivers.rows);
  const b = driverByName(bName, c.drivers.rows);
  if (!a || !b || a.id === b.id) return null;
  const left = pointsLeft(c.drivers.season, c.drivers.round, c.races, "driver", c.now);
  const gap = a.points - b.points;
  const lead = gap >= 0 ? a : b;
  const trail = gap >= 0 ? b : a;
  const g = Math.abs(gap);
  const settled = g > left.max;
  const tieOnly = g === left.max && left.max > 0;
  const name = (d: Driver) => `${d.given} ${d.family}`.trim();
  return {
    id: "jolpica-f1",
    source: "Jolpica F1 standings (Ergast successor)",
    url: page(c.drivers.season, "driver"),
    label: `${name(a)} against ${name(b)} in the ${c.drivers.season} drivers' standings, ${afterLine(c)}`,
    value: g === 0
      ? `level on ${pts(a.points)}, with ${pts(left.max)} left to win`
      : `${name(lead)} ahead by ${pts(g)} (${lead.points} to ${trail.points}), with ${pts(left.max)} left to win${settled ? ": settled" : ""}`,
    detail:
      (settled
        ? `${name(trail)} cannot make up ${pts(g)} when at most ${pts(left.max)} are left, so the arithmetic has settled this (barring a penalty that changes the official standings).`
        : tieOnly
          ? `${name(trail)} can only draw level by winning everything left while ${name(lead)} scores nothing; a tie goes to count-back of best results (${name(a)} ${a.wins} win${a.wins === 1 ? "" : "s"}, ${name(b)} ${b.wins}).`
          : `The gap can still close: at most ${pts(left.max)} are left for any one driver. This is arithmetic, not a forecast of how likely a change is.`) +
      yesPrice(c.q),
    asOf: asOf(c),
  };
}

/** The read for a race-winner question: the race on the calendar and each named driver's wins so far this season. Pure. */
export function buildRaceRead(c: Ctx, raceName: string): OutsideRead | null {
  const want = norm(raceName);
  const matches = c.races.filter((r) => norm(r.name) === want);
  if (matches.length !== 1) return null;
  const race = matches[0];
  // The race the question is about: on the date its rules give, still to come and after the standings.
  const ref = c.q.closesAt ? c.q.closesAt.slice(0, 10) : new Date(c.now).toISOString().slice(0, 10);
  const stated = gameDateInText(c.q.rules ?? "", ref);
  if (stated && stated !== race.date) return null;
  if (!stated) {
    const close = c.q.closesAt ? Date.parse(c.q.closesAt) : NaN;
    if (!(Number.isFinite(close) && close >= Date.parse(race.start) && close - Date.parse(race.start) <= 10 * 86400_000)) return null;
  }
  if (!(Date.parse(race.start) > c.now) || race.round <= c.drivers.round) return null;
  const named = (c.q.outcomes ?? [])
    .map((o) => ({ o, d: driverByName(o.label ?? "", c.drivers.rows) }))
    .filter((x): x is { o: { label: string; price: number | null }; d: Driver } => !!x.d);
  if (!named.length) return null;
  const run = c.drivers.round;
  const top = [...named].sort((x, y) => (y.o.price ?? -1) - (x.o.price ?? -1) || y.d.wins - x.d.wins).slice(0, 6);
  const leaders = [...c.drivers.rows].filter((d) => d.wins > 0).sort((x, y) => y.wins - x.wins).slice(0, 4);
  const venue = venueName(c.q.venue);
  return {
    id: "jolpica-f1",
    source: "Jolpica F1 standings (Ergast successor)",
    url: page(c.drivers.season, "driver"),
    label: `Race wins so far in ${c.drivers.season}, before the ${race.name} (round ${race.round}, ${race.date})`,
    value: leaders.map((d) => `${d.given} ${d.family} ${d.wins} of ${run}`).join(", ") || `no wins recorded in ${run} races`,
    detail:
      `Wins this season for the drivers ${venue} lists: ${top.map(({ o, d }) => `${o.label} ${d.wins}${typeof o.price === "number" && Number.isFinite(o.price) ? ` (${venue} ${Math.round(o.price * 1000) / 10}¢)` : ""}`).join("; ")}.` +
      " A season's share of wins is a base rate, not a forecast for this race: it knows nothing about this circuit, the car's latest upgrades, grid penalties or the weather.",
    asOf: asOf(c),
  };
}

const HEADERS = { "User-Agent": "PulseDesk/1.0", Accept: "application/json" };
const kept = new Map<string, { at: number; body: unknown }>();

/** Set when Jolpica refuses (403, 429): it is then left alone for twelve hours, never retried sooner. */
let refusedUntil = 0;

async function getJson(path: string, now: number): Promise<unknown> {
  const hit = kept.get(path);
  if (hit && now - hit.at < 3600_000) return hit.body;
  if (now < refusedUntil) throw new Error("refused earlier");
  const res = await politeFetch(`${API}${path}`, { headers: HEADERS, signal: AbortSignal.timeout(8000) });
  if (res.status === 403 || res.status === 429) refusedUntil = now + 12 * 3600_000;
  if (res.status !== 200) throw new Error(`status ${res.status}`);
  const body = await res.json();
  kept.set(path, { at: now, body });
  return body;
}

export const motorsportReader: OutsideReader = async (question, now) => {
  try {
    if (!/sport|f1|formula|motor|racing/i.test(question.category ?? "")) return [];
    const kind = f1Kind(question);
    if (!kind) return [];
    const [standingsBody, scheduleBody] = await Promise.all([getJson("/current/driverStandings.json", now), getJson("/current.json", now)]);
    const drivers = parseDriverStandings(standingsBody);
    const schedule = parseSchedule(scheduleBody);
    if (!drivers || !schedule || schedule.season !== drivers.season) return [];
    const year = seasonNamed(question);
    if (year != null && year !== drivers.season) return [];
    // A championship question that names no year is taken to be this season's only when it closes within two months
    // of this season's last race; otherwise it may be about next season, which these standings say nothing about.
    if (year == null && kind.kind !== "race") {
      const last = schedule.races[schedule.races.length - 1];
      const close = question.closesAt ? Date.parse(question.closesAt) : NaN;
      if (!last || !Number.isFinite(close) || close > Date.parse(last.start) + 60 * 86400_000) return [];
    }
    let teams: Standings<Constructor> | null = null;
    if (kind.kind === "place" && kind.who === "team") {
      teams = parseConstructorStandings(await getJson("/current/constructorStandings.json", now));
      if (!teams || teams.season !== drivers.season || teams.round !== drivers.round) return [];
    }
    const c: Ctx = { q: question, drivers, races: schedule.races, teams, now };
    const read = kind.kind === "place" ? buildPlaceRead(c, kind.who, kind.place) : kind.kind === "ahead" ? buildAheadRead(c, kind.a, kind.b) : buildRaceRead(c, kind.name);
    return read ? [read] : [];
  } catch {
    return [];
  }
};

export default motorsportReader;

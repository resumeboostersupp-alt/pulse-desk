// card7 (register 2026-12-31-card7-nba-before-start-history): our own chance for an NBA game before it starts, 'nba-v1', from past
// final scores, home and who played the day before. Pure: no price, no bookmaker's line, no request. All games of a day are answered
// from what was known before that day (look), then taken in together (takeDay). The fitted numbers are in fit.ts, made by
// research/card7/freeze.mjs.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
export type Kind = "winner" | "spread" | "total";
export const KINDS: readonly Kind[] = ["winner", "spread", "total"];
export const VERSION = "nba-v1";
/** A bet as the home side sees it: home wins by over `line`, away wins by over `line`, or the total is over it. */
export type Ask = { kind: Kind; side: "home" | "away" | "over"; line: number };
export type Fit = { K: number; S: number; C: number; B: number; J: number; T: number; A: number };
export type Meeting = { day: string; season: number; home: string; away: string; neutral: boolean };
export type Played = Meeting & { homePts: number; awayPts: number };
/** One team: margin rating, total rating, season and day of its last game, games since the last hole. */
export type Team = { r: number; d: number; season: number; last: string; n: number };
export type Walk = { day: string; H: number; L: number; V: number; W: number; teams: Record<string, Team>; /** the last games not on a neutral floor: margin, and total less L of its day */ past: Array<readonly [number, number]> };
export const RULE = { games: 10, holeDays: 200, share: 2460, homeStep: 0.002, missStep: 1 / 800, start: { H: 3, L: 190, V: 144, W: 324 } } as const;

/** Teams that moved keep their numbers; and the site's own short names for two teams the history file writes otherwise. */
const MOVED: Record<string, string> = { NJN: "BRK", BKN: "BRK", PHX: "PHO", SEA: "OKC", CHA: "CHO", CHH: "CHO", NOH: "NOP", NOK: "NOP", VAN: "MEM" };
export const teamKey = (t: string): string => MOVED[t] ?? t;
const dayNo = (day: string) => Math.round(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
/** The season a day falls in, by the year it ends: July to December belong to the next year, but for the late end of 2020. */
export const seasonOf = (day: string): number => { const y = Number(day.slice(0, 4)); return day.slice(5) >= "07-15" && !(y === 2020 && day < "2020-11-01") && !(y === 2021 && day < "2021-08-01") ? y + 1 : y; };

export const emptyWalk = (): Walk => ({ day: "", ...RULE.start, teams: {}, past: [] });
export const copyWalk = (w: Walk): Walk => ({ ...w, teams: Object.fromEntries(Object.entries(w.teams).map(([k, t]) => [k, { ...t }])), past: [...w.past] });
const isHole = (w: Walk, day: string) => w.day !== "" && dayNo(day) - dayNo(w.day) > RULE.holeDays;
function teamOn(w: Walk, team: string, g: { day: string; season: number }, f: Fit): Team {
  const t = w.teams[teamKey(team)];
  if (!t) return { r: 0, d: 0, season: g.season, last: "", n: 0 };
  const by = Math.max(0, g.season - t.season);
  return { r: t.r * f.S ** by, d: t.d * f.T ** by, season: g.season, last: t.last, n: isHole(w, g.day) ? 0 : t.n };
}

export type Seen = { margin: number; total: number; sdMargin: number; sdTotal: number; L: number; /** games each team has behind it since the last hole, the fewer */ games: number };
/** What is expected of a game on a day after every game taken in. `played`: who played the day before, where the list of games says so and the result is not in yet. */
export function look(w: Walk, g: Meeting, f: Fit, played?: { home: boolean; away: boolean }): Seen {
  const h = teamOn(w, g.home, g, f), a = teamOn(w, g.away, g, f), day = dayNo(g.day), tired = (t: Team, said?: boolean) => (said || (t.last && day - dayNo(t.last) === 1) ? 1 : 0);
  return { margin: (g.neutral ? 0 : w.H) + h.r - a.r + f.B * (tired(a, played?.away) - tired(h, played?.home)), total: w.L + h.d + a.d, sdMargin: Math.sqrt(w.V), sdTotal: Math.sqrt(w.W), L: w.L, games: Math.min(h.n, a.n) };
}
/** Takes the finished games of one day in, all from what stood before it. */
export function takeDay(w: Walk, games: readonly Played[], f: Fit): void {
  if (!games.length) return;
  const { day } = games[0], hole = isHole(w, day), L = w.L, V = w.V, W = w.W;
  const seen = games.map((g) => ({ g, s: look(w, g, f), h: teamOn(w, g.home, g, f), a: teamOn(w, g.away, g, f) }));
  if (hole) for (const t of Object.values(w.teams)) t.n = 0;
  for (const { g, s, h, a } of seen) {
    const margin = g.homePts - g.awayPts, total = g.homePts + g.awayPts, e = margin - s.margin, c = Math.max(-f.C, Math.min(f.C, e)), m = total - s.total;
    w.teams[teamKey(g.home)] = { r: h.r + f.K * c, d: h.d + f.J * m, season: g.season, last: day, n: h.n + 1 };
    w.teams[teamKey(g.away)] = { r: a.r - f.K * c, d: a.d + f.J * m, season: g.season, last: day, n: a.n + 1 };
    if (!g.neutral) { w.H += RULE.homeStep * e; w.past.push([margin, total - L]); }
    w.L += f.A * m;
    w.V += RULE.missStep * (e * e - V);
    w.W += RULE.missStep * (m * m - W);
  }
  if (w.past.length > RULE.share) w.past.splice(0, w.past.length - RULE.share);
  w.day = day;
}

/** The normal curve's share under x (Hart's sums, as West gives them; right to about 1e-14). */
export function below(x: number): number {
  const z = Math.abs(x);
  if (z > 37) return x > 0 ? 1 : 0;
  const e = Math.exp((-z * z) / 2);
  let c: number;
  if (z < 7.07106781186547) {
    const top = (((((0.0352624965998911 * z + 0.700383064443688) * z + 6.37396220353165) * z + 33.912866078383) * z + 112.079291497871) * z + 221.213596169931) * z + 220.206867912376;
    const under = ((((((0.0883883476483184 * z + 1.75566716318264) * z + 16.064177579207) * z + 86.7807322029461) * z + 296.564248779674) * z + 637.333633378831) * z + 793.826512519948) * z + 440.413735824752;
    c = (e * top) / under;
  } else c = e / (z + 1 / (z + 2 / (z + 3 / (z + 4 / (z + 0.65))))) / 2.506628274631;
  return x > 0 ? 1 - c : c;
}
/** Our chance that a bet comes true. */
export function chance(s: Seen, q: Ask): number {
  if (q.kind === "total") return below((s.total - q.line) / s.sdTotal);
  return below(((q.side === "home" ? s.margin : -s.margin) - (q.kind === "winner" ? 0 : q.line)) / s.sdMargin);
}
/** The share of the last games in which the same thing happened; for a total, at the same distance from the league's level then. */
export function plainShare(w: Walk, q: Ask): number {
  if (!w.past.length) return 0.5;
  const line = q.kind === "winner" ? 0 : q.line, off = line - w.L;
  let n = 0;
  for (const [m, t] of w.past) if (q.kind === "total" ? t > off : (q.side === "home" ? m : -m) > line) n++;
  return n / w.past.length;
}
/** Whether a bet came true. Lines end in a half and no NBA game ends level. */
export const cameTrue = (q: Ask, s: { home: number; away: number }): boolean => (q.kind === "total" ? s.home + s.away > q.line : (q.side === "home" ? s.home - s.away : s.away - s.home) > (q.kind === "winner" ? 0 : q.line));
export const clip = (p: number) => Math.min(0.99, Math.max(0.01, p));
export const logLoss = (p: number, y: boolean) => -Math.log(y ? clip(p) : 1 - clip(p));

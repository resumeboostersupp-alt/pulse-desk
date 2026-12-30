// The Other sports tab: every game the two exchanges price (Kalshi game markets and Polymarket two-team markets, from
// the site's own bets table), the NHL's week from its public schedule with scores, and the forward record of how
// often the exchanges' favourite wins NHL games (register entry 2026-12-07-sports-exchange-favourites-forward).
// Pure: the loaders in sports-slate.server.ts read and keep; everything that turns rows into figures is here.
//
// Nothing here is a model. The plain answer on each game is the exchanges' favourite and its price; how far to trust
// it is the exchanges' own record, which fills in game by game.
import { looksLikeGame, titleSides } from "./outside/espn.ts";
import { teamByName, type NhlTeam } from "./outside/hockey-model.ts";

// ---------------------------------------------------------------- leagues

/** Kalshi's game series by league code (KX<code>GAME), in the order the tab shows them. NFL lives on its own tab. */
export const LEAGUES: Array<{ code: string; name: string }> = [
  { code: "NBA", name: "NBA" },
  { code: "NHL", name: "NHL" },
  { code: "NCAAF", name: "College football" },
  { code: "NCAAMB", name: "Men's college basketball" },
  { code: "NCAAWB", name: "Women's college basketball" },
  { code: "WNBA", name: "WNBA" },
  { code: "MLB", name: "MLB" },
  { code: "EPL", name: "Premier League" },
  { code: "UCL", name: "Champions League" },
  { code: "LALIGA", name: "La Liga" },
  { code: "SERIEA", name: "Serie A" },
  { code: "BUNDESLIGA", name: "Bundesliga" },
  { code: "LIGUE1", name: "Ligue 1" },
  { code: "MLS", name: "MLS" },
];
export const leagueName = (code: string): string => LEAGUES.find((l) => l.code === code)?.name ?? code;

/** The months of the regular season and playoffs, for an empty state that says "off-season" rather than "no data". */
const SEASON_MONTHS: Record<string, number[]> = {
  NBA: [10, 11, 12, 1, 2, 3, 4, 5, 6], NHL: [10, 11, 12, 1, 2, 3, 4, 5, 6], NCAAF: [8, 9, 10, 11, 12, 1], NCAAMB: [11, 12, 1, 2, 3, 4],
  NCAAWB: [11, 12, 1, 2, 3, 4], WNBA: [5, 6, 7, 8, 9, 10], MLB: [3, 4, 5, 6, 7, 8, 9, 10, 11],
};
/** Whether a league is normally playing in the month of `now` (US Eastern month); null for leagues not in the table. */
export function inSeason(code: string, now: number): boolean | null {
  const months = SEASON_MONTHS[code];
  if (!months) return null;
  const m = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "numeric" }).format(new Date(now)));
  return months.includes(m);
}

/**
 * The leagues with nothing stored, said in two short lines (tabs1 stage A): those out of season, and those in season
 * (or of unknown season) with no game in the window. Either is null when it has no league.
 */
export function emptyLeagueLines(codes: readonly string[], now: number): { offSeason: string | null; noGames: string | null } {
  const off = codes.filter((c) => inSeason(c, now) === false).map(leagueName);
  const quiet = codes.filter((c) => inSeason(c, now) !== false).map(leagueName);
  return {
    offSeason: off.length ? `Out of season: ${off.join(", ")}.` : null,
    noGames: quiet.length ? `No game markets stored in the next three days for: ${quiet.join(", ")}.` : null,
  };
}

/** The fantasy slates worth a tab now: those in season (or of unknown season); the rest are named in one line. */
export function inSeasonSports<T extends string>(sports: readonly T[], now: number): { shown: T[]; off: T[] } {
  const shown = sports.filter((s) => inSeason(s.toUpperCase(), now) !== false);
  return { shown: shown.length ? shown : [...sports], off: shown.length ? sports.filter((s) => !shown.includes(s)) : [] };
}

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

/** A Kalshi game market id, KXNBAGAME-26DEC07LALBOS-LAL: the league code, the Eastern day, the pair and the side's code. */
export function parseKalshiGame(id: string): { league: string; day: string; pair: string; code: string } | null {
  const m = /^KX([A-Z0-9]+?)GAME-(\d{2})([A-Z]{3})(\d{2})([A-Z0-9]*)-([A-Z0-9]+)$/.exec(id);
  if (!m) return null;
  const month = MONTHS.indexOf(m[3]);
  if (month < 0) return null;
  return { league: m[1], day: `20${m[2]}-${String(month + 1).padStart(2, "0")}-${m[4]}`, pair: m[5], code: m[6] };
}

/** YYYY-MM-DD in US Eastern time. */
export const easternDay = (ms: number): string => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
const shiftDay = (day: string, days: number) => new Date(Date.parse(`${day}T12:00:00Z`) + days * 86400_000).toISOString().slice(0, 10);

// ---------------------------------------------------------------- the exchanges' game slate

export type SportsBetRow = { venue: string; id: string; event_id: string; event: string; outcome: string; other: string; category: string; price: number | null; bid: number | null; ask: number | null; change_day: number | null; volume_day: number | null; closes_at: string | null; seen_at: string | null; url: string };

export type SlateSide = { label: string; price: number; bid: number | null; ask: number | null; changeDay: number | null };
export type SlateGame = {
  key: string;
  venue: "kalshi" | "polymarket";
  league: string;
  title: string;
  /** US Eastern day of the game (Kalshi's id; Polymarket's close day). */
  day: string;
  /** Polymarket closes a game question at the start; Kalshi's close is later, so null there. */
  startsAt: string | null;
  sides: SlateSide[];
  favourite: SlateSide | null;
  /** The newest time any side of the game was stored by the site's exchange reader. */
  seenAt: string | null;
  url: string;
};

/** The side priced highest, when it is clearly ahead of the next (two points or more); otherwise null ("too close"). */
export function favouriteOf(sides: SlateSide[]): SlateSide | null {
  const sorted = [...sides].sort((a, b) => b.price - a.price);
  if (!sorted.length) return null;
  if (sorted.length > 1 && sorted[0].price - sorted[1].price < 0.02) return null;
  return sorted[0];
}

const okPrice = (p: number | null): p is number => typeof p === "number" && p > 0 && p < 1;

/**
 * Every game the exchanges price, from today (US Eastern) to three days ahead, NFL left out (it has its own tab).
 * Kalshi: rows of a KX<league>GAME series grouped by event; each row is one side ("Boston", "Tie"). Polymarket: two-
 * outcome Sports rows that look like one game ("Lakers vs. Celtics"), whose question closes within the window.
 */
export function exchangeSlate(rows: SportsBetRow[], now: number): SlateGame[] {
  const today = easternDay(now);
  const last = shiftDay(today, 3);
  const out = new Map<string, SlateGame>();
  for (const r of rows) {
    if (!okPrice(r.price)) continue;
    if (r.venue === "kalshi") {
      const k = parseKalshiGame(r.id);
      if (!k || k.league === "NFL" || k.day < shiftDay(today, -1) || k.day > last) continue;
      const key = `kalshi:${r.event_id}`;
      const g = out.get(key) ?? { key, venue: "kalshi" as const, league: k.league, title: r.event.replace(/\s*\((?:[^()]|\([^()]*\))*\)\s*$/, ""), day: k.day, startsAt: null, sides: [], favourite: null, seenAt: null, url: r.url };
      g.sides.push({ label: r.outcome, price: r.price, bid: r.bid, ask: r.ask, changeDay: r.change_day });
      if (r.seen_at && (!g.seenAt || r.seen_at < g.seenAt)) g.seenAt = r.seen_at; // kpm1: the two prices share one line, as old as its older read
      out.set(key, g);
    } else if (r.venue === "polymarket") {
      if (!r.other || r.event.includes(":") || !looksLikeGame(r.event) || !titleSides(r.event)) continue;
      const close = r.closes_at ? Date.parse(r.closes_at) : NaN;
      if (!Number.isFinite(close) || close < now - 6 * 3600_000 || close > now + 4 * 86400_000) continue;
      if (/\bNFL\b/i.test(r.event)) continue;
      const key = `polymarket:${r.event_id}:${r.id}`;
      out.set(key, {
        key, venue: "polymarket", league: "", title: r.event, day: easternDay(close), startsAt: new Date(close).toISOString(),
        sides: [{ label: r.outcome, price: r.price, bid: r.bid, ask: r.ask, changeDay: r.change_day }, { label: r.other, price: 1 - r.price, bid: r.ask == null ? null : 1 - r.ask, ask: r.bid == null ? null : 1 - r.bid, changeDay: r.change_day == null ? null : -r.change_day }],
        favourite: null, seenAt: r.seen_at, url: r.url,
      });
    }
  }
  const games = [...out.values()].filter((g) => g.sides.length >= 2);
  for (const g of games) {
    g.sides.sort((a, b) => b.price - a.price);
    g.favourite = favouriteOf(g.sides);
  }
  return games.sort((a, b) => a.day.localeCompare(b.day) || (a.startsAt ?? "").localeCompare(b.startsAt ?? "") || a.title.localeCompare(b.title));
}

// ---------------------------------------------------------------- the NHL week (api-web.nhle.com /v1/schedule/<day>)

export type NhlSide = NhlTeam & { score: number | null };
export type NhlWeekGame = {
  id: string;
  day: string;
  start: string;
  /** FUT, PRE, LIVE, CRIT, OFF, FINAL. */
  state: string;
  /** OK, PPD (postponed), SUSP, CNCL. */
  scheduleState: string;
  /** 1 pre-season, 2 regular season, 3 playoffs. */
  gameType: number;
  home: NhlSide;
  away: NhlSide;
  /** "OT" or "SO" when the game went past regulation. */
  ending: string | null;
  venue: string;
};

const str = (v: unknown): string => (typeof v === "string" ? v : v && typeof v === "object" && typeof (v as { default?: unknown }).default === "string" ? String((v as { default: string }).default) : "");
const intOrNull = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) ? v : null);

/** The games of an NHL schedule week, with scores where the game has started. Malformed games are skipped. */
export function parseNhlWeek(body: unknown): NhlWeekGame[] {
  const weeks = (body as { gameWeek?: unknown[] } | null)?.gameWeek;
  if (!Array.isArray(weeks)) return [];
  const out: NhlWeekGame[] = [];
  for (const w of weeks as Array<Record<string, unknown>>) {
    const day = typeof w?.date === "string" ? w.date : "";
    for (const g of Array.isArray(w?.games) ? (w.games as Array<Record<string, any>>) : []) {
      const side = (t: any): NhlSide | null => {
        const abbrev = str(t?.abbrev), place = str(t?.placeName), common = str(t?.commonName);
        return abbrev && place && common ? { abbrev, place, common, score: intOrNull(t?.score) } : null;
      };
      const home = side(g?.homeTeam), away = side(g?.awayTeam);
      const id = g?.id != null ? String(g.id) : "";
      if (!home || !away || !/^\d{10}$/.test(id) || typeof g?.startTimeUTC !== "string" || !day) continue;
      const last = str(g?.gameOutcome?.lastPeriodType) || str(g?.periodDescriptor?.periodType);
      out.push({ id, day, start: g.startTimeUTC, state: String(g?.gameState ?? ""), scheduleState: String(g?.gameScheduleState ?? ""), gameType: Number(g?.gameType) || 0, home, away, ending: last === "OT" || last === "SO" ? last : null, venue: str(g?.venue) });
    }
  }
  return out.sort((a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id));
}

export const nhlFinal = (g: NhlWeekGame): boolean => (g.state === "OFF" || g.state === "FINAL") && g.home.score != null && g.away.score != null;
export const nhlLive = (g: NhlWeekGame): boolean => g.state === "LIVE" || g.state === "CRIT";

// ---------------------------------------------------------------- matching stored prices to NHL games (the registered matcher)

export type HomePrice = { home: number; seenAt: string | null; url: string; changeDay: number | null };
export type NhlPrices = { kalshi: HomePrice | null; polymarket: HomePrice | null };

/**
 * The stored Kalshi and Polymarket prices for each NHL game, as the home side's chance (register entry
 * 2026-12-07-sports-exchange-favourites-forward). Kalshi: an id KXNHLGAME-<day>..., the game's Eastern day in the id,
 * the event title's two sides naming the game's two teams and the row's outcome naming one of them. Polymarket: a
 * two-outcome row whose outcome and other name the two teams, closing within 12 hours of the start.
 */
export function nhlPrices(rows: SportsBetRow[], games: NhlWeekGame[]): Record<string, NhlPrices> {
  const out: Record<string, NhlPrices> = {};
  for (const g of games) {
    const pair: NhlTeam[] = [g.home, g.away];
    const which = (name: string): "home" | "away" | null => {
      const t = teamByName(name, pair);
      return t ? (t.abbrev === g.home.abbrev ? "home" : "away") : null;
    };
    let kalshi: HomePrice | null = null;
    let polymarket: HomePrice | null = null;
    for (const r of rows) {
      if (!okPrice(r.price)) continue;
      if (r.venue === "kalshi") {
        const k = parseKalshiGame(r.id);
        if (!k || k.league !== "NHL" || k.day !== g.day) continue;
        const sides = titleSides(r.event);
        if (!sides) continue;
        const a = which(sides[0]), b = which(sides[1]);
        if (!a || !b || a === b) continue;
        const side = which(r.outcome);
        if (!side) continue;
        const cand = { home: side === "home" ? r.price : 1 - r.price, seenAt: r.seen_at, url: r.url, changeDay: r.change_day == null ? null : side === "home" ? r.change_day : -r.change_day };
        // Prefer the home side's own market when both are stored.
        if (!kalshi || side === "home") kalshi = cand;
      } else if (r.venue === "polymarket") {
        if (!r.other || r.event.includes(":")) continue;
        const a = which(r.outcome), b = which(r.other);
        if (!a || !b || a === b) continue;
        const close = r.closes_at ? Date.parse(r.closes_at) : NaN;
        if (!Number.isFinite(close) || Math.abs(close - Date.parse(g.start)) > 12 * 3600_000) continue;
        polymarket = { home: a === "home" ? r.price : 1 - r.price, seenAt: r.seen_at, url: r.url, changeDay: r.change_day == null ? null : a === "home" ? r.change_day : -r.change_day };
      }
    }
    out[g.id] = { kalshi, polymarket };
  }
  return out;
}

// ---------------------------------------------------------------- the forward record (2026-12-07-sports-exchange-favourites-forward)

export const FAV_FROM_DAY = "2026-12-08";
export const FAV_AHEAD_MS = 36 * 3600_000;
export const FAV_BAND_MIN = 30;

export type FavRow = { id: string; day: string; start: number; home: string; away: string; writtenAt: number; kalshi: number | null; kalshiAt: string | null; polymarket: number | null; polymarketAt: string | null };

/** Writes or rewrites rows for NHL games starting within 36 hours; locked from the scheduled start. Returns rows changed. */
export function favWrite(rows: Record<string, FavRow>, games: NhlWeekGame[], prices: Record<string, NhlPrices>, now: number): number {
  let changed = 0;
  for (const g of games) {
    if (g.gameType !== 2 && g.gameType !== 3) continue;
    if (g.scheduleState && g.scheduleState !== "OK") continue;
    if (g.day < FAV_FROM_DAY) continue;
    const start = Date.parse(g.start);
    if (!Number.isFinite(start) || now >= start || start - now > FAV_AHEAD_MS) continue;
    const p = prices[g.id];
    if (!p || (!p.kalshi && !p.polymarket)) continue;
    rows[g.id] = { id: g.id, day: g.day, start, home: g.home.abbrev, away: g.away.abbrev, writtenAt: now, kalshi: p.kalshi?.home ?? null, kalshiAt: p.kalshi?.seenAt ?? null, polymarket: p.polymarket?.home ?? null, polymarketAt: p.polymarket?.seenAt ?? null };
    changed++;
  }
  return changed;
}

/**
 * dataaudit6 G10: the price a FINISHED game's line quotes is the one locked before the start (the forward record's
 * row), never the newest stored price: the exchanges keep trading during play, so the newest price of a decided game
 * sits near 0 or 1 and every final read "favourite won". Kalshi first, then Polymarket, as on the open games; null
 * when no price was locked before the start.
 */
export function lockedPrice(row: Pick<FavRow, "kalshi" | "kalshiAt" | "polymarket" | "polymarketAt"> | null | undefined): { home: number; venue: "Kalshi" | "Polymarket"; seenAt: string | null } | null {
  if (!row) return null;
  if (typeof row.kalshi === "number" && Number.isFinite(row.kalshi)) return { home: row.kalshi, venue: "Kalshi", seenAt: row.kalshiAt };
  if (typeof row.polymarket === "number" && Number.isFinite(row.polymarket)) return { home: row.polymarket, venue: "Polymarket", seenAt: row.polymarketAt };
  return null;
}

export type FavBand = { from: number; to: number; n: number; said: number | null; won: number | null };
export type FavScore = { n: number; favourites: number; favouriteWon: number; logLoss: number | null; brier: number | null; bands: FavBand[] };
export type FavTally = {
  written: number;
  graded: number;
  /** Graded on the rows where both exchanges had a price. */
  both: number;
  kalshi: FavScore;
  polymarket: FavScore;
  /** For context, on every graded row: a 0.5 coin flip and "the home side always". */
  coinLogLoss: number | null;
  homeWon: number;
  /** Rows locked more than 7 days ago that never showed final (postponed, or the schedule no longer lists them). */
  dropped: number;
  status: "descriptive record";
};

const clamp = (p: number) => Math.min(0.999, Math.max(0.001, p));
/**
 * The 10-point band (0 = 50-60, ..., 4 = 90-100) a favourite's chance falls in. A hair is added before rounding down
 * because (0.6 - 0.5) * 10 is 0.9999999999999998 in floating point, which put a 60-cent favourite in the 50-60 band
 * and a 70-cent one in 60-70 (math audit 2026-12-07).
 */
export const favBandIndex = (favP: number) => Math.max(0, Math.min(4, Math.floor((favP - 0.5) * 10 + 1e-9)));
const ll = (p: number, y: number) => -(y * Math.log(clamp(p)) + (1 - y) * Math.log(1 - clamp(p)));

/** The record of one exchange's chances on graded rows: favourites, log loss, Brier, and 10-point bands from the priced side. */
export function favScore(graded: Array<{ p: number | null; y: number }>): FavScore {
  const rows = graded.filter((g): g is { p: number; y: number } => g.p != null);
  const n = rows.length;
  let favourites = 0, favouriteWon = 0, l = 0, b = 0;
  const bands: FavBand[] = Array.from({ length: 5 }, (_, i) => ({ from: 0.5 + i * 0.1, to: 0.6 + i * 0.1, n: 0, said: null, won: null }));
  const sums = bands.map(() => ({ said: 0, won: 0 }));
  for (const { p, y } of rows) {
    l += ll(p, y);
    b += (p - y) ** 2;
    if (p === 0.5) continue;
    favourites++;
    const favP = p > 0.5 ? p : 1 - p;
    const favY = p > 0.5 ? y : 1 - y;
    favouriteWon += favY;
    const i = favBandIndex(favP);
    bands[i].n++;
    sums[i].said += favP;
    sums[i].won += favY;
  }
  bands.forEach((band, i) => {
    if (band.n) {
      band.said = sums[i].said / band.n;
      band.won = sums[i].won / band.n;
    }
  });
  return { n, favourites, favouriteWon, logLoss: n ? l / n : null, brier: n ? b / n : null, bands };
}

/** Grades locked rows on the NHL's final scores. Decides nothing: the record is descriptive. */
export function favTally(rows: Record<string, FavRow>, games: NhlWeekGame[], now: number, finals: Record<string, { home: number; away: number }> = {}): FavTally {
  const byId = new Map(games.map((g) => [g.id, g]));
  const graded: Array<{ row: FavRow; y: number }> = [];
  let dropped = 0;
  for (const row of Object.values(rows)) {
    const g = byId.get(row.id);
    const f = g && nhlFinal(g) ? { home: g.home.score!, away: g.away.score! } : finals[row.id];
    if (!f) {
      if (now - row.start > 7 * 86400_000) dropped++;
      continue;
    }
    if (f.home === f.away) continue;
    graded.push({ row, y: f.home > f.away ? 1 : 0 });
  }
  const both = graded.filter((g) => g.row.kalshi != null && g.row.polymarket != null).length;
  return {
    written: Object.keys(rows).length,
    graded: graded.length,
    both,
    kalshi: favScore(graded.map((g) => ({ p: g.row.kalshi, y: g.y }))),
    polymarket: favScore(graded.map((g) => ({ p: g.row.polymarket, y: g.y }))),
    coinLogLoss: graded.length ? Math.log(2) : null,
    homeWon: graded.filter((g) => g.y === 1).length,
    dropped,
    status: "descriptive record",
  };
}

/** Final scores seen for rows, kept so a game that drops out of the schedule week can still be graded. */
export function keepFinals(kept: Record<string, { home: number; away: number }>, rows: Record<string, FavRow>, games: NhlWeekGame[]): number {
  let added = 0;
  for (const g of games) {
    if (!rows[g.id] || kept[g.id] || !nhlFinal(g)) continue;
    kept[g.id] = { home: g.home.score!, away: g.away.score! };
    added++;
  }
  return added;
}

/** The band of the record that holds a favourite's chance, when it has enough graded games to quote. */
export function bandFor(score: FavScore, favP: number): FavBand | null {
  if (!(favP >= 0.5)) return null;
  const b = score.bands[favBandIndex(favP)];
  return b && b.n >= FAV_BAND_MIN ? b : null;
}

// kpm166 (register 2026-12-31-kpm166-listed-games-matched): one bookmakers' line a listed game, from the lists the site has read
// anyway. The margin comes out of each book on its own: the power method for win-draw-win lines (it passed
// 2026-12-02-devig-method), plain scaling for two-way lines (2026-12-12-devig-two-way-history is not run and says so), with the
// other method kept inside the range. Books are averaged plainly and are NOT independent, so more of them never narrow a range.
// Pure. Our own chance never reads anything here.
import { FD_LEAGUES, ODDS_LEAGUES, type Names } from "../algo28/lists.ts";
import { power, proportional } from "../bet-models/devig.ts";
import type { BovEvent } from "../outside/bookmaker-lines.ts";
import { sharpest, type FdMatch } from "../outside/soccer-odds.ts";
import type { OddsEvent } from "../outside/the-odds-api.ts";
import { RULE } from "./ids.ts";

export type Sport = "basketball" | "football" | "hockey" | "baseball" | "soccer" | "cricket" | "fight";
/** How the list writes its teams; "pro": the big American leagues, city and nickname. */
export type LineNames = Exclude<Names, "nba"> | "pro";
export type GameLine = {
  source: "the-odds-api" | "football-data" | "bovada";
  /** the list's own id of the game */
  game: string;
  sport: Sport;
  /** as Kalshi names the league; null where the list does not say it that way */
  league: string | null;
  names: LineNames;
  women: boolean;
  home: string; away: string; start: string;
  books: number;
  /** home, draw, away; the draw null in a two-way line */
  p: [number, number | null, number]; low: [number, number | null, number]; high: [number, number | null, number];
  /** when the line stood: the oldest book's stamp, the read, or the file's time */
  said: string;
  read: string;
};
/** The order the site already takes an outside source in (reference.server.ts); never averaged together. */
export const ORDER: Record<GameLine["source"], number> = { "the-odds-api": 0, "football-data": 1, bovada: 2 };

const iso = (t: number) => new Date(t).toISOString();
const MIN = 60_000;
/** The Odds API's sports as this step names them: algo28's leagues, and the ones whose schedule is kept elsewhere. */
export const SPORTS: Record<string, { sport: Sport; league: string; names: LineNames }> = {
  ...Object.fromEntries(Object.entries(ODDS_LEAGUES).map(([k, v]) => [k, { sport: (k.startsWith("soccer") ? "soccer" : k.startsWith("basketball") ? "basketball" : "football") as Sport, league: v.league, names: (v.names === "nba" ? "pro" : v.names) as LineNames }])),
  americanfootball_nfl: { sport: "football", league: "NFL", names: "pro" },
  icehockey_nhl: { sport: "hockey", league: "NHL", names: "pro" },
  baseball_mlb: { sport: "baseball", league: "MLB", names: "pro" },
};

/** Each book's odds (home, draw or null, away) as one chance and range a side. Null with no usable book. */
export function joined(books: ReadonlyArray<readonly [number, number | null, number]>, width: number): Pick<GameLine, "p" | "low" | "high" | "books"> | null {
  const three = books[0]?.[1] != null;
  const rows = books.flatMap((b) => {
    const odds = b.filter((x): x is number => x != null);
    const plain = proportional(odds), pow = power(odds);
    return odds.length === (three ? 3 : 2) && plain && pow ? [{ use: three ? pow : plain, other: three ? plain : pow }] : [];
  });
  if (!rows.length) return null;
  const mean = (of: "use" | "other", i: number) => rows.reduce((s, r) => s + r[of][i], 0) / rows.length;
  const at = (f: (i: number) => number): [number, number | null, number] => (three ? [f(0), f(1), f(2)] : [f(0), null, f(1)]);
  return {
    books: rows.length,
    p: at((i) => mean("use", i)),
    low: at((i) => Math.max(0.005, Math.min(mean("use", i) - width, mean("other", i)))),
    high: at((i) => Math.min(0.995, Math.max(mean("use", i) + width, mean("other", i)))),
  };
}

export function oddsApiLine(e: OddsEvent, readAt: number): GameLine | null {
  const as = SPORTS[e.sport];
  if (!as) return null;
  const used = e.books.filter((b) => { const t = Date.parse(b.lastUpdate ?? ""); return readAt - t <= RULE.bookMin * MIN && t - readAt <= 5 * MIN; });
  const three = as.sport === "soccer";
  const j = joined(used.map((b) => [b.prices[e.home], three ? b.prices.Draw : null, b.prices[e.away]] as const), RULE.widthMany);
  if (!j || j.books < RULE.minBooks) return null;
  return { source: "the-odds-api", game: e.id, ...as, women: false, home: e.home, away: e.away, start: e.commence, ...j, said: iso(Math.min(readAt, ...used.map((b) => Date.parse(b.lastUpdate!)))), read: iso(readAt) };
}

const BOV_SPORTS: Record<string, Sport> = { soccer: "soccer", basketball: "basketball", football: "football", hockey: "hockey", baseball: "baseball", cricket: "cricket", "ufc-mma": "fight", boxing: "fight" };
export const WOMEN = /\bwom[ae]n(?:'s)?\b|\bladies\b|\(\s*w\s*\)|\bfemenin|\bfeminin|\bfrauen\b|\bWNBA\b|\bW\s*$/i;
export function bovadaLine(e: BovEvent, readAt: number): GameLine | null {
  const sport = BOV_SPORTS[e.link.split("/").filter(Boolean)[0] ?? ""];
  if (!sport || e.live) return null;
  // Soccer is the 90 minutes with the draw; elsewhere a two-way line counts only where no draw is on offer.
  const line = sport === "soccer" ? (e.line3?.period === "Regulation Time" ? e.line3 : null) : e.threeWay ? null : e.line2;
  const side = (t: "H" | "D" | "A") => line?.sides.find((s) => s.type === t);
  const h = side("H"), d = side("D"), a = side("A");
  if (!line || !h?.name || !a?.name) return null;
  const j = joined([[h.decimal, d ? d.decimal : null, a.decimal]], RULE.widthOne);
  if (!j) return null;
  return { source: "bovada", game: e.id, sport, league: null, names: "club", women: WOMEN.test(`${e.path} / ${h.name}`) || WOMEN.test(a.name), home: h.name, away: a.name, start: e.start, ...j, said: iso(readAt), read: iso(readAt) };
}

export function footballDataLine(m: FdMatch, readAt: number, fileAt: string | null): GameLine | null {
  const best = sharpest(m), league = FD_LEAGUES[m.div];
  if (!best || !league || !fileAt) return null;
  const o = m.odds[best.col], j = joined([[o.home, o.draw, o.away]], best.col === "Avg" ? RULE.widthMany : RULE.widthOne);
  return j && { source: "football-data", game: `${m.div}|${m.kickoff}|${m.home}|${m.away}`, sport: "soccer", league, names: "football-data", women: false, home: m.home, away: m.away, start: m.kickoff, ...j, said: iso(Date.parse(fileAt)), read: iso(readAt) };
}

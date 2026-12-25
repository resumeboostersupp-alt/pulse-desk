// src4 (register 2026-12-25-src4-sleeper-props-pre-kickoff-forward, version sleeper-props-v1): a pre-kickoff snapshot
// of Sleeper's 24-hour add and drop lists laid on every Props line, so a later read can say whether lines whose player
// fantasy managers were dropping (or adding) in the last day settle differently from what the exchange's price said,
// and from what the site's own Props chance said. Late news is where Props loses to the price (focus G1); this record
// measures whether a free crowd signal holds news the price had not taken in, BEFORE any model is allowed to read it.
// Descriptive: it adds no chance of its own. Each row keeps the board's own chance at the write ("ours"); the exchange
// price is never read at the write, only by the registered test after grading. Pure. Not advice.
//
// IMPORTS: relative ".ts" paths and type-only imports, so the node test runs this file.
import type { LateBoardGame } from "../models3/props-late.ts";
import type { SleeperPlayer, SleeperTrend } from "../src1/parse.ts";
import { src4Params } from "./params.ts";

const P = src4Params.sleeperProps;

/** New York calendar date (YYYY-MM-DD) of an instant. */
export function nyDay(ms: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
}

/** A name as one key: accents, suffixes (Jr, II...), punctuation AND spaces gone, so "D.J. Moore" = "DJ Moore". Pure. */
export function playerKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\b(jr|sr|ii|iii|iv|v)\b\.?/g, " ")
    .replace(/[^a-z0-9]+/g, "");
}

export type TrendFlag = { list: "add" | "drop"; count: number; rank: number };
export type SleeperIndex = { byKey: Map<string, { player: SleeperPlayer; trend: TrendFlag | null }[]> };

/**
 * The kept players file and lists as one look-up by name key. A player on both lists keeps the larger count's list
 * (a tie keeps "drop", the late-news side). Pure.
 */
export function sleeperIndex(players: readonly SleeperPlayer[], add: readonly SleeperTrend[], drop: readonly SleeperTrend[]): SleeperIndex {
  const flag = new Map<string, TrendFlag>();
  const lay = (list: readonly SleeperTrend[], kind: "add" | "drop") => {
    [...list].sort((a, b) => b.count - a.count).slice(0, P.listSize).forEach((t, i) => {
      const had = flag.get(t.id);
      if (!had || t.count > had.count || (t.count === had.count && kind === "drop")) flag.set(t.id, { list: kind, count: t.count, rank: i + 1 });
    });
  };
  lay(add, "add");
  lay(drop, "drop");
  const byKey = new Map<string, { player: SleeperPlayer; trend: TrendFlag | null }[]>();
  for (const p of players) {
    const k = playerKey(p.name);
    if (!k) continue;
    byKey.set(k, [...(byKey.get(k) ?? []), { player: p, trend: flag.get(p.id) ?? null }]);
  }
  return { byKey };
}

/** Team spellings compared loosely: "BAL" = "bal"; a missing side never blocks. */
const sameTeam = (a: string | null | undefined, b: string | null | undefined) => !a || !b || a.trim().toUpperCase() === b.trim().toUpperCase();

/**
 * One Props line's Sleeper reading. "listed" = on a list; "not listed" = the name is unambiguous and not on a list
 * (most players are not in the kept file at all: only listed and injured offence players are kept, so absence from
 * the file is "not listed"); "ambiguous" = two kept players share the name and the team does not settle it. Pure.
 */
export function readLine(idx: SleeperIndex, player: string, team: string | null): { state: "listed" | "not listed" | "ambiguous"; trend: TrendFlag | null; injury: string | null; sleeperId: string | null } {
  const hits = idx.byKey.get(playerKey(player)) ?? [];
  const mine = hits.length > 1 ? hits.filter((h) => sameTeam(h.player.team, team)) : hits;
  if (mine.length > 1) return { state: "ambiguous", trend: null, injury: null, sleeperId: null };
  const h = mine[0];
  if (!h) return { state: "not listed", trend: null, injury: null, sleeperId: null };
  return { state: h.trend ? "listed" : "not listed", trend: h.trend, injury: h.player.injury, sleeperId: h.player.id };
}

export type SleeperPropsRow = { ticker: string; slot: string; due: string; ours: number; detail: Record<string, unknown> };
export type SleeperPropsPlan = { rows: SleeperPropsRow[]; why: string | null; skipped: Record<string, number> };

/**
 * The rows for one collector turn. A game speaks once (the insert keeps the first row of a ticker and day), while its
 * kickoff is 1 to 4 hours ahead, when the kept lists were read within 3 hours before now and the kept board within
 * 12 hours. Lines with no chance of ours, no close time or an ambiguous name are skipped and counted. Pure.
 */
export function sleeperPropsPlan(
  games: readonly LateBoardGame[],
  boardAt: number | null,
  lists: { add: readonly SleeperTrend[]; drop: readonly SleeperTrend[]; readAt: number | null },
  players: readonly SleeperPlayer[],
  now: number,
): SleeperPropsPlan {
  const skipped: Record<string, number> = {};
  const skip = (w: string) => void (skipped[w] = (skipped[w] ?? 0) + 1);
  if (boardAt == null || !(boardAt <= now) || now - boardAt > P.boardFreshMs) return { rows: [], why: "no Props board read in the last 12 hours", skipped };
  if (lists.readAt == null || !(lists.readAt <= now) || now - lists.readAt > P.trendingFreshMs) return { rows: [], why: "no Sleeper lists read in the last 3 hours", skipped };
  // Both lists, or no row: a read whose quota ran out after the add list keeps no drop list, and a line would then be
  // written "not listed" for a player who was being dropped.
  if (!lists.add.length || !lists.drop.length) return { rows: [], why: "the kept Sleeper lists are not both there", skipped };
  const open = games.filter((g) => {
    const k = g.when != null ? Date.parse(g.when) : NaN;
    return Number.isFinite(k) && k - now > P.minAheadMs && k - now <= P.maxAheadMs;
  });
  if (!open.length) return { rows: [], why: "no game 1 to 4 hours before kickoff", skipped };
  const idx = sleeperIndex(players, lists.add, lists.drop);
  // A listed id the kept players file does not name yet (the file is read once a day, the lists every 2 hours) cannot
  // be matched to a line; each row carries the count, so the test can say how many listed players it could not see.
  const named = new Set(players.map((p) => p.id));
  const unnamed = [...lists.add.slice(0, P.listSize), ...lists.drop.slice(0, P.listSize)].filter((t) => !named.has(t.id)).length;
  const rows: SleeperPropsRow[] = [];
  const seen = new Set<string>();
  for (const g of open) {
    const kickoff = Date.parse(g.when as string);
    for (const r of g.rows) {
      if (r.ours == null || !Number.isFinite(r.ours)) { skip("no chance of ours"); continue; }
      if (!r.closes || !Number.isFinite(Date.parse(r.closes))) { skip("no close time"); continue; }
      if (seen.has(r.ticker)) continue;
      const read = readLine(idx, r.player, r.team);
      if (read.state === "ambiguous") { skip("name shared by two kept players"); continue; }
      seen.add(r.ticker);
      rows.push({
        ticker: r.ticker,
        slot: nyDay(kickoff),
        due: new Date(Date.parse(r.closes) + 2 * 3_600_000).toISOString(),
        ours: r.ours,
        detail: {
          v: P.version, registerId: P.registerId, group: "Props", game: g.label, kickoff: g.when, label: `${r.player} ${r.threshold}+ ${r.stat}`,
          player: r.player, team: r.team, stat: r.stat, threshold: r.threshold, ours: r.ours,
          list: read.trend?.list ?? null, count: read.trend?.count ?? null, rank: read.trend?.rank ?? null, injury: read.injury, sleeperId: read.sleeperId,
          unnamedListed: unnamed, listsReadAt: new Date(lists.readAt).toISOString(), boardAt: new Date(boardAt).toISOString(), hoursToKickoff: Math.round(((kickoff - now) / 3_600_000) * 100) / 100,
          lists: `Sleeper ${P.lookbackHours}-hour add and drop lists, top ${P.listSize} each`,
        },
      });
    }
  }
  return { rows, why: rows.length ? null : "no line to write", skipped };
}

// ------------------------------------------------------------------ the registered test's read (after grading)

export type SleeperPair = { list: "add" | "drop" | null; y: 0 | 1; price: number; ours: number; game: string; day: string };
export type CellRead = { n: number; games: number; days: number; meanPriceResid: number | null; meanOursResid: number | null; ci: [number, number] | null };

/** A small seeded generator (mulberry32), so the interval is the same on every read. Pure. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);

/**
 * One cell (the drop-listed lines, the add-listed lines, or the rest): mean (y - price) and mean (y - ours), with a
 * bootstrap over games (draws and seed frozen in params.ts) for the price's mean. Pure.
 */
export function readCell(pairs: readonly SleeperPair[]): CellRead {
  const games = [...new Set(pairs.map((p) => p.game))];
  const days = new Set(pairs.map((p) => p.day)).size;
  const meanPriceResid = mean(pairs.map((p) => p.y - p.price));
  const meanOursResid = mean(pairs.map((p) => p.y - p.ours));
  if (games.length < 2 || meanPriceResid == null) return { n: pairs.length, games: games.length, days, meanPriceResid, meanOursResid, ci: null };
  const byGame = new Map<string, number[]>();
  for (const p of pairs) byGame.set(p.game, [...(byGame.get(p.game) ?? []), p.y - p.price]);
  const rnd = seeded(P.bootstrap.seed);
  const draws: number[] = [];
  for (let d = 0; d < P.bootstrap.draws; d++) {
    const pick: number[] = [];
    for (let i = 0; i < games.length; i++) pick.push(...(byGame.get(games[Math.floor(rnd() * games.length)]) ?? []));
    draws.push(pick.reduce((s, x) => s + x, 0) / pick.length);
  }
  draws.sort((a, b) => a - b);
  const tail = (1 - P.bootstrap.level) / 2;
  const at = (q: number) => draws[Math.min(draws.length - 1, Math.max(0, Math.floor(q * draws.length)))];
  return { n: pairs.length, games: games.length, days, meanPriceResid, meanOursResid, ci: [at(tail), at(1 - tail)] };
}

/**
 * The registered verdict on the drop cell (register passRule). PASSES (the lists hold news the price had not taken
 * in) when the drop cell's mean (y - price) < 0 and its interval's upper end < 0; DOES NOT PASS when the mean >= 0 or
 * the lower end > 0; TOO FEW TO TELL before the judging point or when the interval straddles 0. Pure.
 */
export function verdictOf(drop: CellRead, judged: boolean): "running" | "passes" | "does not pass" | "too few to tell" {
  if (!judged) return "running";
  if (drop.n < 20 || drop.days < 3 || drop.meanPriceResid == null || !drop.ci) return "too few to tell";
  if (drop.meanPriceResid < 0 && drop.ci[1] < 0) return "passes";
  if (drop.meanPriceResid >= 0 || drop.ci[0] > 0) return "does not pass";
  return "too few to tell";
}

/** Whether the judging point has come (register passRule): enough graded drop lines over enough days, or the date. Pure. */
export function judgedNow(drop: CellRead, now: number): boolean {
  return (drop.n >= P.judgeAtDropRows && drop.days >= P.minDays) || now >= Date.parse(`${P.judgeAfter}T10:00:00Z`);
}

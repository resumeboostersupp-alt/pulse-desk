// e2e10 (2026-12-26, data end to end round 10 of 40): the Props page and its ledger rows traced end to end. Pure, so
// the read-only route (e2e10/checks.server.ts) and the tests run the same arithmetic.
//
// What the trace found (register 2026-12-26-e2e10-props-hours-to-kickoff):
//   - Kalshi closes every NFL player contract exactly 48 hours after its game's kickoff (5,653 of 5,653 rows of the
//     12-25 export that matched a kickoff), so a Props row's `hoursLeft` (hours to the close) is hours to kickoff plus
//     48, and its due time (close + 2 h) is kickoff + 50 h. Every Props cut "by hours left" reads 48 hours late.
//   - The due UTC day splits one Sunday slate in two (the night game's rows fall a day later) and joins a Saturday to the
//     Sunday after it, so a cluster by due day is not a cluster by slate.
//   - The site's own chance re-derives exactly from the season record (206 of 206 rows whose team's week was complete
//     in both season copies, to 1e-9).
//
// IMPORTS: relative ".ts" paths only, so node's test runner loads this file.
import { logFor, parsePropEvent, propChance, PROP_INFO, recalibrate, statOf, type Calibration, type PlayerLog, type PropStat } from "../props.ts";
import { nameKey } from "../odds.ts";
import type { GameRec } from "../nfl-model.ts";
import { spellingsBoth, spellingsOneWay } from "../team-spellings.ts";
import { shownGapPts } from "../desk-figures.ts";

/** Kalshi's NFL player contracts close this long after kickoff (every matched row of the 12-25 export). */
export const PROPS_CLOSE_AFTER_KICKOFF_H = 48;

/** One game of the schedule: the two teams as the schedule spells them and the kickoff (epoch ms). */
export type SchedGame = { away: string; home: string; kickoff: number | null };

/** The New York calendar date of an instant (Kalshi's event tickers carry the game's US date). */
export function nyDay(ms: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
}

const dayGap = (a: string, b: string) => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400_000;

/**
 * The kickoff of a Props contract's game, from its market ticker (KXNFLRSHYDS-26NOV29NELAC-NECKINER9-30: the event
 * part carries the game's date and the two teams run together, away first) and a schedule. Both spellings of each team
 * are tried (team-spellings.ts: the exchange writes JAC and WAS, the scoreboard JAX and WSH). The game whose New York
 * date is the ticker's is taken; else one a day either side; else null.
 */
export function kickoffOf(ticker: string, games: readonly SchedGame[]): number | null {
  const ev = parsePropEvent(String(ticker).split("-").slice(0, 2).join("-"));
  if (!ev) return null;
  let best: { k: number; gap: number } | null = null;
  for (const g of games) {
    if (g.kickoff == null || !Number.isFinite(g.kickoff)) continue;
    const pairs = spellingsBoth(g.away).flatMap((a) => spellingsBoth(g.home).map((h) => `${a}${h}`));
    if (!pairs.includes(ev.teams)) continue;
    const gap = dayGap(nyDay(g.kickoff), ev.day);
    if (gap > 1) continue;
    if (!best || gap < best.gap) best = { k: g.kickoff, gap };
  }
  return best?.k ?? null;
}

/** Hours from `at` to `kickoff`, rounded as the ledger rounds hoursLeft. Negative after kickoff. */
export const hoursTo = (kickoff: number, at: number) => Math.round((kickoff - at) / 3600_000);

/** Every season game's box-score lines as the Props board reads them (props.functions.ts readProps). */
type SeasonGames = ReadonlyArray<Pick<GameRec, "week" | "lines">>;

/** The board's player logs from a season record: the same loop as readProps. */
export function playerLogs(games: SeasonGames): { byPid: Map<string, PlayerLog>; pidsByName: Map<string, string[]> } {
  const byPid = new Map<string, PlayerLog>();
  const pidsByName = new Map<string, string[]>();
  for (const game of [...games].sort((a, b) => a.week - b.week)) {
    for (const line of game.lines) {
      const id = line.pid || `name:${nameKey(line.name)}`;
      const list = byPid.get(id) ?? [];
      list.push({ team: line.team, rush: statOf(line, "rush"), recyds: statOf(line, "recyds"), rec: statOf(line, "rec") });
      byPid.set(id, list);
      const key = nameKey(line.name);
      const ids = pidsByName.get(key) ?? [];
      if (!ids.includes(id)) ids.push(id);
      pidsByName.set(key, ids);
    }
  }
  return { byPid, pidsByName };
}

/** "Luther Burden III 50+ recyds" into the player, the total and the stat (the ledger's label). */
export function parseLabel(label: string | null | undefined): { player: string; threshold: number; stat: PropStat } | null {
  const m = String(label ?? "").match(/^(.+) (\d+(?:\.\d+)?)\+ (rush|recyds|rec)$/);
  return m ? { player: m[1], threshold: Number(m[2]), stat: m[3] as PropStat } : null;
}

/** The site's own chance for one line, worked again from the season record: propChance then the stored correction. */
export function oursAgain(logs: ReturnType<typeof playerLogs>, ticker: string, player: string, threshold: number, stat: PropStat, cal: Calibration): number | null {
  const ev = parsePropEvent(String(ticker).split("-").slice(0, 2).join("-"));
  if (!ev) return null;
  const log = logFor(logs.byPid, logs.pidsByName, player, ev.teams, spellingsOneWay);
  const raw = propChance(log.map((g) => g[stat]), threshold, PROP_INFO[stat].cv);
  return raw == null ? null : recalibrate(raw, cal);
}

/** One stored Props crowd row, as the route reads it (no outcome, no forward challenger's field). */
export type TraceRow = { subject: string; slot: string; madeAt: string; dueAt: string; quoted: number | null; ours: number | null; label: string | null; hoursLeft: number | null; seasonAt: string | null; priceAt: string | null };

const BANDS: ReadonlyArray<readonly [string, number, number]> = [["under 24 h", -1e9, 24], ["24-48 h", 24, 48], ["48-72 h", 48, 72], ["72-120 h", 72, 120], ["120 h and more", 120, 1e9]];
const bandOf = (h: number) => BANDS.find(([, lo, hi]) => h >= lo && h < hi)![0];
const bump = (o: Record<string, number>, k: string | number) => (o[String(k)] = (o[String(k)] ?? 0) + 1);

export type TraceOut = {
  rows: number;
  firstRows: number;
  kickoff: { matched: number; unmatched: number; closeMinusKickoffH: Record<string, number>; hoursLeftMinusToKickoff: Record<string, number>; writtenAfterKickoff: number };
  /** First rows per band of hours before the write, as stored (to the close) and to kickoff. */
  horizon: Array<{ band: string; byClose: number; byKickoff: number }>;
  /** First rows' clusters: due UTC days against game days (New York date of kickoff). */
  clusters: { dueDays: number; gameDays: number; slatesOnTwoDueDays: number; dueDaysWithTwoGameDays: number };
  ours: { checked: number; same: number; differ: number; skippedOtherSeason: number; noLabel: number; examples: Array<{ subject: string; stored: number | null; again: number | null }> };
  values: { quotedOutside: number; oursOutside: number; dupSubjectSlot: number };
  lines: string[];
};

/**
 * The trace over stored rows. `season` is the season copy the route loaded (its builtAt and games): a row's chance is
 * worked again only when the row says it read that same copy (seasonAt), so like is measured with like.
 */
export function traceProps(rows: readonly TraceRow[], schedule: readonly SchedGame[], season: { builtAt: string; games: SeasonGames } | null, cal: Calibration): TraceOut {
  const out: TraceOut = {
    rows: rows.length,
    firstRows: 0,
    kickoff: { matched: 0, unmatched: 0, closeMinusKickoffH: {}, hoursLeftMinusToKickoff: {}, writtenAfterKickoff: 0 },
    horizon: BANDS.map(([band]) => ({ band, byClose: 0, byKickoff: 0 })),
    clusters: { dueDays: 0, gameDays: 0, slatesOnTwoDueDays: 0, dueDaysWithTwoGameDays: 0 },
    ours: { checked: 0, same: 0, differ: 0, skippedOtherSeason: 0, noLabel: 0, examples: [] },
    values: { quotedOutside: 0, oursOutside: 0, dupSubjectSlot: 0 },
    lines: [],
  };
  const logs = season ? playerLogs(season.games) : null;
  const seen = new Set<string>();
  const first = new Map<string, TraceRow>();
  for (const r of rows) {
    const key = `${r.subject}|${r.slot}`;
    if (seen.has(key)) out.values.dupSubjectSlot += 1;
    seen.add(key);
    if (!(r.quoted != null && r.quoted > 0 && r.quoted < 1)) out.values.quotedOutside += 1;
    if (r.ours != null && !(r.ours >= 0 && r.ours <= 1)) out.values.oursOutside += 1;
    const f = first.get(r.subject);
    if (!f || Date.parse(r.madeAt) < Date.parse(f.madeAt)) first.set(r.subject, r);
    const close = Date.parse(r.dueAt) - 2 * 3600_000;
    const k = kickoffOf(r.subject, schedule);
    if (k == null || !Number.isFinite(close)) out.kickoff.unmatched += 1;
    else {
      out.kickoff.matched += 1;
      bump(out.kickoff.closeMinusKickoffH, Math.round((close - k) / 3600_000));
      const made = Date.parse(r.madeAt);
      if (r.hoursLeft != null) bump(out.kickoff.hoursLeftMinusToKickoff, r.hoursLeft - hoursTo(k, made));
      if (made >= k) out.kickoff.writtenAfterKickoff += 1;
    }
    // The chance again, only from the season copy the row itself read.
    const p = parseLabel(r.label);
    if (!p) out.ours.noLabel += 1;
    else if (!season || !logs || r.seasonAt !== season.builtAt) out.ours.skippedOtherSeason += 1;
    else {
      out.ours.checked += 1;
      const again = oursAgain(logs, r.subject, p.player, p.threshold, p.stat, cal);
      const same = (again == null && r.ours == null) || (again != null && r.ours != null && Math.abs(again - r.ours) < 1e-9);
      if (same) out.ours.same += 1;
      else {
        out.ours.differ += 1;
        if (out.ours.examples.length < 8) out.ours.examples.push({ subject: r.subject, stored: r.ours, again });
      }
    }
  }
  out.firstRows = first.size;
  const dueDays = new Set<string>();
  const gameDays = new Map<string, Set<string>>();
  const dueToGame = new Map<string, Set<string>>();
  for (const r of first.values()) {
    const due = r.dueAt.slice(0, 10);
    dueDays.add(due);
    const k = kickoffOf(r.subject, schedule);
    if (r.hoursLeft != null) out.horizon.find((b) => b.band === bandOf(r.hoursLeft!))!.byClose += 1;
    if (k == null) continue;
    out.horizon.find((b) => b.band === bandOf(hoursTo(k, Date.parse(r.madeAt))))!.byKickoff += 1;
    const g = nyDay(k);
    (gameDays.get(g) ?? gameDays.set(g, new Set()).get(g)!).add(due);
    (dueToGame.get(due) ?? dueToGame.set(due, new Set()).get(due)!).add(g);
  }
  out.clusters = {
    dueDays: dueDays.size,
    gameDays: gameDays.size,
    slatesOnTwoDueDays: [...gameDays.values()].filter((s) => s.size > 1).length,
    dueDaysWithTwoGameDays: [...dueToGame.values()].filter((s) => s.size > 1).length,
  };
  const c48 = out.kickoff.closeMinusKickoffH[String(PROPS_CLOSE_AFTER_KICKOFF_H)] ?? 0;
  out.lines.push(`${out.rows} Props rows (${out.firstRows} first rows); ${out.kickoff.matched} matched a kickoff, ${out.kickoff.unmatched} did not`);
  out.lines.push(`Kalshi's close is kickoff + ${PROPS_CLOSE_AFTER_KICKOFF_H} h on ${c48} of ${out.kickoff.matched}; written after kickoff: ${out.kickoff.writtenAfterKickoff}`);
  out.lines.push(`first rows by hours before the write, to the close / to kickoff: ${out.horizon.map((b) => `${b.band} ${b.byClose}/${b.byKickoff}`).join("; ")}`);
  out.lines.push(`clusters: ${out.clusters.dueDays} due days against ${out.clusters.gameDays} game days; ${out.clusters.slatesOnTwoDueDays} game days fall on two due days, ${out.clusters.dueDaysWithTwoGameDays} due days hold two game days`);
  out.lines.push(`our chance worked again from the season copy the row read: ${out.ours.same} of ${out.ours.checked} the same (${out.ours.skippedOtherSeason} rows read another copy)`);
  return out;
}

/** The kept board's rows worked again (the page's figures): its chance from its own season copy, and the shown text. */
export type BoardTraceRow = { ticker: string; player: string; stat: PropStat; threshold: number; crowd: number; ours: number | null };
export function traceBoard(rows: readonly BoardTraceRow[], season: { games: SeasonGames } | null, cal: Calibration): { checked: number; same: number; differ: number; shown: Array<{ ticker: string; kalshi: string; projection: string; gap: string }>; examples: Array<{ ticker: string; stored: number | null; again: number | null }> } {
  const logs = season ? playerLogs(season.games) : null;
  const out = { checked: 0, same: 0, differ: 0, shown: [] as Array<{ ticker: string; kalshi: string; projection: string; gap: string }>, examples: [] as Array<{ ticker: string; stored: number | null; again: number | null }> };
  for (const r of rows) {
    if (out.shown.length < 5) out.shown.push({ ticker: r.ticker, kalshi: `${Math.round(r.crowd * 100)}¢`, projection: r.ours == null ? "–" : `${Math.round(r.ours * 100)}%`, gap: r.ours == null ? "–" : shownGapPts(r.ours, r.crowd) });
    if (!logs) continue;
    out.checked += 1;
    const again = oursAgain(logs, r.ticker, r.player, r.threshold, r.stat, cal);
    if ((again == null && r.ours == null) || (again != null && r.ours != null && Math.abs(again - r.ours) < 1e-9)) out.same += 1;
    else {
      out.differ += 1;
      if (out.examples.length < 8) out.examples.push({ ticker: r.ticker, stored: r.ours, again });
    }
  }
  return out;
}

/**
 * The two fields each Props crowd row stores from the writer change of 2026-12-26-e2e10-props-hours-to-kickoff: the
 * board's kickoff for the game (its `when`, the schedule's) and the hours from the write to it, rounded as hoursLeft
 * is. Null both when the board has no kickoff for the game.
 */
export function kickoffFields(when: string | null | undefined, at: number): { kickoffAt: string | null; hoursToKickoff: number | null } {
  const k = when ? Date.parse(when) : NaN;
  return Number.isFinite(k) ? { kickoffAt: new Date(k).toISOString(), hoursToKickoff: hoursTo(k, at) } : { kickoffAt: null, hoursToKickoff: null };
}

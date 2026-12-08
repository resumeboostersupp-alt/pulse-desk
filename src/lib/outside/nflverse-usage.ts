// nflverse (github.com/nflverse/nflverse-data release files; free, CC-BY, kept up by volunteers): how much each
// quarterback, running back, receiver and tight end was used in the latest played week and over the season so far.
//
// Five files are read, each as a gzipped CSV streamed row by row so a multi-megabyte file is never held whole:
//   snap_counts/snap_counts_<season>.csv.gz          snaps and the share of the team's offensive snaps, per game
//   stats_player/stats_player_week_<season>.csv.gz   targets, carries, air yards, catches, yards, touchdowns, per game
//   nextgen_stats/ngs_{receiving,passing,rushing}.csv.gz   all seasons in one file; only this season's rows are kept
// The three Next Gen files are optional: any that does not finish inside the time budget is left out and named.
//
// The same statistics rows also give the props page its week-by-week usage and what each defense gave up to each
// position (nflverse-props.ts); the reader hands them over in `props`, and the loader stores them under their own key.
//
// These are facts about games already played. Nothing here is a projection, and nothing on this site's player
// projections reads this file.

export const NFLVERSE_BASE = "https://github.com/nflverse/nflverse-data/releases/download";
export const NFLVERSE_HEADERS = { "User-Agent": "PulseDesk/1.0 (personal research)", Accept: "*/*" };

/** GitHub answered 403 or 429: the caller stops asking for a day. */
export class NflverseRefused extends Error {
  status: number;
  constructor(status: number) {
    super(`nflverse refused (${status})`);
    this.status = status;
  }
}

// ---------------------------------------------------------------- CSV

/**
 * A streaming CSV parser: feed it text in any chunks, it calls `onRow` once per record. Quoted fields may hold
 * commas, line breaks and doubled quotes (""); a quote only opens a field at its start. Blank lines are skipped.
 */
export function csvStream(onRow: (row: string[]) => void): { push: (chunk: string) => void; end: () => void } {
  let field = "";
  let row: string[] = [];
  let quoted = false;
  /** The field began with a quote (so an empty quoted field still counts as a field). */
  let opened = false;
  /** A quote was the last character of the previous chunk, inside a quoted field: it may close the field or be half of "". */
  let pending = false;
  const endField = () => {
    row.push(field);
    field = "";
    opened = false;
  };
  const endRow = () => {
    endField();
    if (row.length > 1 || row[0] !== "") onRow(row);
    row = [];
  };
  const plain = /[,\n\r]/g;
  return {
    push(chunk: string) {
      let i = 0;
      const n = chunk.length;
      while (i < n) {
        if (pending) {
          pending = false;
          if (chunk[i] === '"') {
            field += '"';
            i += 1;
            continue;
          }
          quoted = false;
        }
        if (quoted) {
          const q = chunk.indexOf('"', i);
          if (q < 0) {
            field += chunk.slice(i);
            return;
          }
          field += chunk.slice(i, q);
          i = q + 1;
          if (i >= n) {
            pending = true;
            return;
          }
          if (chunk[i] === '"') {
            field += '"';
            i += 1;
          } else quoted = false;
          continue;
        }
        const c = chunk[i];
        if (c === '"' && field === "" && !opened) {
          quoted = true;
          opened = true;
          i += 1;
        } else if (c === ",") {
          endField();
          i += 1;
        } else if (c === "\n") {
          endRow();
          i += 1;
        } else if (c === "\r") {
          i += 1;
        } else {
          plain.lastIndex = i;
          const m = plain.exec(chunk);
          const stop = m ? m.index : n;
          field += chunk.slice(i, stop);
          i = stop;
        }
      }
    },
    end() {
      pending = false;
      quoted = false;
      if (field !== "" || opened || row.length) endRow();
    },
  };
}

/** A whole CSV text as rows. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  const p = csvStream((r) => rows.push(r));
  p.push(text);
  p.end();
  return rows;
}

// ---------------------------------------------------------------- the summary

export type Pos = "QB" | "RB" | "WR" | "TE";
export const POSITIONS: Pos[] = ["QB", "RB", "WR", "TE"];

/** One player's figures for one week, or summed over the season. Null where the source has no figure. */
export type UsageLine = {
  /** Offensive snaps, and the share of the team's offensive snaps (0 to 1). For the season the share is the average over games with a snap record. */
  snaps: number | null;
  snapPct: number | null;
  targets: number;
  /** Share of the team's targets (0 to 1). For the season: his targets over the team's targets in the games he appears in. */
  targetShare: number | null;
  carries: number;
  airYards: number;
  receptions: number;
  recYards: number;
  rushYards: number;
  /** Rushing and receiving touchdowns. */
  tds: number;
  passAtt: number;
  passYards: number;
  passTds: number;
};

/** NFL Next Gen Stats figures for the week and the season, where the league published them (it sets a minimum workload). */
export type NgsLine = {
  /** Average yards of separation from the nearest defender when the pass arrives. */
  separation?: number | null;
  separationSeason?: number | null;
  /** Average seconds from snap to throw. */
  timeToThrow?: number | null;
  timeToThrowSeason?: number | null;
  /** Rushing yards gained beyond what the blocking and defenders' positions predicted. */
  rushOverExpected?: number | null;
  rushOverExpectedSeason?: number | null;
};

export type UsagePlayer = {
  id: string;
  name: string;
  team: string;
  pos: Pos;
  week: UsageLine;
  season: UsageLine & { games: number };
  /** His previous game with a snap record this season, its snap share, and this week's share minus that one. */
  prevWeek: number | null;
  prevSnapPct: number | null;
  snapChange: number | null;
  ngs?: NgsLine;
};

import { propsUsage, type PropsUsage } from "./nflverse-props.ts";
import { historyOf, type OtherSnap, type UsageHistory } from "./nflverse-history.ts";

export type UsageSummary = {
  season: number;
  /** The latest week with any player statistics, and how many teams have a game in it so far. */
  week: number;
  teamsInWeek: number;
  /** The latest week the snap-count file reaches; it can trail the statistics. */
  snapWeek: number | null;
  players: UsagePlayer[];
  /** Files that could not be read in time, in plain words. */
  leftOut: string[];
  /** Week-by-week usage and defense against position for the props page; split off and stored under its own key. */
  props?: PropsUsage;
  /** Every team's usage game by game, for the injury section (nflverse-history.ts); split off and stored under its own key. */
  history?: UsageHistory;
};

export type SnapRow = { pfr: string; name: string; pos: string; team: string; week: number; snaps: number; pct: number };
export type StatRow = {
  id: string; name: string; pos: string; team: string; week: number;
  /** The defense faced that week (opponent_team). */
  opp?: string;
  targets: number; targetShare: number | null; carries: number; airYards: number; receptions: number; recYards: number; rushYards: number; tds: number;
  passAtt: number; passYards: number; passTds: number;
};
export type NgsRow = { id: string; week: number; value: number };
export type NgsKind = "receiving" | "passing" | "rushing";

const num = (s: string | undefined): number => {
  const x = s == null || s === "" ? NaN : Number(s);
  return Number.isFinite(x) ? x : 0;
};
const numOrNull = (s: string | undefined): number | null => {
  const x = s == null || s === "" || s === "NA" ? NaN : Number(s);
  return Number.isFinite(x) ? x : null;
};
const round = (x: number | null, d: number): number | null => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);

/** "Marvin Mims Jr." and "Marvin Mims" are the same player in the two files. */
export function normName(name: string): string {
  return name.toLowerCase().replace(/[.'’`,]/g, "").replace(/-/g, " ").replace(/\s+(jr|sr|ii|iii|iv|v)$/i, "").replace(/\s+/g, " ").trim();
}

/** The four positions this page shows; anything else (linemen, defenders, kickers) is null. */
export function skillPos(pos: string): Pos | null {
  const p = pos.toUpperCase();
  if (p === "QB" || p === "WR" || p === "TE") return p;
  if (p === "RB" || p === "HB" || p === "FB") return "RB";
  return null;
}

const emptyLine = (): UsageLine => ({ snaps: null, snapPct: null, targets: 0, targetShare: null, carries: 0, airYards: 0, receptions: 0, recYards: 0, rushYards: 0, tds: 0, passAtt: 0, passYards: 0, passTds: 0 });

/**
 * The per-player summary from the kept rows. Pure. A snap record (keyed by Pro Football Reference's id) is joined to
 * a statistics record (keyed by the league's id) only when the two share a name and were on the same team in the
 * same week, so two players who share a name are never merged.
 */
export function summarize(season: number, snaps: SnapRow[], stats: StatRow[], ngs: Partial<Record<NgsKind, NgsRow[]>> = {}, leftOut: string[] = []): UsageSummary | null {
  if (!stats.length && !snaps.length) return null;
  const week = stats.length ? Math.max(...stats.map((r) => r.week)) : Math.max(...snaps.map((r) => r.week));
  const snapWeek = snaps.length ? Math.max(...snaps.map((r) => r.week)) : null;

  // The team's targets in each week, for shares.
  const teamTargets = new Map<string, number>();
  for (const r of stats) teamTargets.set(`${r.team}|${r.week}`, (teamTargets.get(`${r.team}|${r.week}`) ?? 0) + r.targets);

  type Person = { id: string; name: string; pos: Pos | null; stats: Map<number, StatRow>; snaps: Map<number, SnapRow> };
  const people = new Map<string, Person>();
  const byNameTeamWeek = new Map<string, Person>();
  for (const r of stats) {
    let p = people.get(r.id);
    if (!p) people.set(r.id, (p = { id: r.id, name: r.name, pos: skillPos(r.pos), stats: new Map(), snaps: new Map() }));
    p.stats.set(r.week, r);
    byNameTeamWeek.set(`${normName(r.name)}|${r.team}|${r.week}`, p);
  }
  const byPfr = new Map<string, SnapRow[]>();
  for (const r of snaps) {
    const key = r.pfr || `${normName(r.name)}|${r.pos}`;
    const list = byPfr.get(key);
    if (list) list.push(r);
    else byPfr.set(key, [r]);
  }
  for (const [key, rows] of byPfr) {
    let owner: Person | undefined;
    for (const r of rows) {
      owner = byNameTeamWeek.get(`${normName(r.name)}|${r.team}|${r.week}`);
      if (owner) break;
    }
    if (!owner) {
      const pos = skillPos(rows[0].pos);
      if (!pos) continue;
      owner = { id: `pfr:${key}`, name: rows[0].name, pos, stats: new Map(), snaps: new Map() };
      people.set(owner.id, owner);
    }
    for (const r of rows) owner.snaps.set(r.week, r);
  }

  const ngsMap = new Map<string, number>();
  for (const kind of Object.keys(ngs) as NgsKind[]) for (const r of ngs[kind] ?? []) ngsMap.set(`${kind}|${r.id}|${r.week}`, r.value);
  const ngsAt = (kind: NgsKind, id: string, w: number): number | null => ngsMap.get(`${kind}|${id}|${w}`) ?? null;

  const players: UsagePlayer[] = [];
  const teams = new Set<string>();
  for (const r of stats) if (r.week === week) teams.add(r.team);
  for (const p of people.values()) {
    if (!p.pos) continue;
    const st = p.stats.get(week);
    const sn = p.snaps.get(week);
    // On the table only if he did something on offence this week.
    if (!st && !(sn && sn.snaps > 0)) continue;
    const line = emptyLine();
    if (st) {
      Object.assign(line, { targets: st.targets, carries: st.carries, airYards: st.airYards, receptions: st.receptions, recYards: st.recYards, rushYards: st.rushYards, tds: st.tds, passAtt: st.passAtt, passYards: st.passYards, passTds: st.passTds });
      const tt = teamTargets.get(`${st.team}|${week}`) ?? 0;
      line.targetShare = round(st.targetShare ?? (tt > 0 ? st.targets / tt : null), 3);
    }
    if (sn) {
      line.snaps = sn.snaps;
      line.snapPct = round(sn.pct, 3);
    }
    const total = { ...emptyLine(), games: 0 };
    let ownTargets = 0;
    let teamTotal = 0;
    for (const [w, r] of p.stats) {
      if (w > week) continue;
      total.targets += r.targets; total.carries += r.carries; total.airYards += r.airYards; total.receptions += r.receptions;
      total.recYards += r.recYards; total.rushYards += r.rushYards; total.tds += r.tds; total.passAtt += r.passAtt; total.passYards += r.passYards; total.passTds += r.passTds;
      ownTargets += r.targets;
      teamTotal += teamTargets.get(`${r.team}|${w}`) ?? 0;
    }
    total.targetShare = teamTotal > 0 ? round(ownTargets / teamTotal, 3) : null;
    const snapWeeks = [...p.snaps.keys()].filter((w) => w <= week).sort((a, b) => a - b);
    if (snapWeeks.length) {
      total.snaps = snapWeeks.reduce((sum, w) => sum + p.snaps.get(w)!.snaps, 0);
      total.snapPct = round(snapWeeks.reduce((sum, w) => sum + p.snaps.get(w)!.pct, 0) / snapWeeks.length, 3);
    }
    total.games = new Set([...p.stats.keys(), ...p.snaps.keys()].filter((w) => w <= week)).size;
    const before = snapWeeks.filter((w) => w < week);
    const prevWeek = sn && before.length ? before[before.length - 1] : null;
    const prevSnapPct = prevWeek != null ? round(p.snaps.get(prevWeek)!.pct, 3) : null;
    const out: UsagePlayer = {
      id: p.id, name: st?.name ?? p.name, team: st?.team ?? sn!.team, pos: p.pos, week: line, season: total,
      prevWeek, prevSnapPct, snapChange: line.snapPct != null && prevSnapPct != null ? round(line.snapPct - prevSnapPct, 3) : null,
    };
    const n: NgsLine = {};
    const put = (kind: NgsKind, a: keyof NgsLine, b: keyof NgsLine) => {
      const w = round(ngsAt(kind, p.id, week), 2);
      const s = round(ngsAt(kind, p.id, 0), 2);
      if (w != null) n[a] = w;
      if (s != null) n[b] = s;
    };
    put("receiving", "separation", "separationSeason");
    put("passing", "timeToThrow", "timeToThrowSeason");
    put("rushing", "rushOverExpected", "rushOverExpectedSeason");
    if (Object.keys(n).length) out.ngs = n;
    players.push(out);
  }
  players.sort((a, b) => (b.week.snapPct ?? -1) - (a.week.snapPct ?? -1) || a.name.localeCompare(b.name));
  return { season, week, teamsInWeek: teams.size, snapWeek, players, leftOut, ...(stats.length ? { props: propsUsage(stats, snaps, week) } : {}) };
}

// ---------------------------------------------------------------- reading the files

export type FetchLike = (url: string, init?: { headers?: Record<string, string>; signal?: AbortSignal }) => Promise<Response>;

/**
 * Streams one CSV (gunzipped when the address ends in .gz) through `rows`, which is given the header and returns the
 * per-row handler. Resolves "ok", or "missing" on a 404. Throws NflverseRefused on 403 or 429, and an error otherwise.
 */
export async function readCsv(url: string, rows: (col: (name: string) => number) => (row: string[]) => void, opts: { fetch?: FetchLike; signal?: AbortSignal } = {}): Promise<"ok" | "missing"> {
  const res = await (opts.fetch ?? (fetch as FetchLike))(url, { headers: NFLVERSE_HEADERS, signal: opts.signal });
  if (res.status === 403 || res.status === 429) throw new NflverseRefused(res.status);
  if (res.status === 404) return "missing";
  if (res.status !== 200 || !res.body) throw new Error(`status ${res.status}`);
  let handler: ((row: string[]) => void) | null = null;
  const parser = csvStream((row) => {
    if (handler) handler(row);
    else {
      const index = new Map(row.map((name, i) => [name.trim(), i]));
      handler = rows((name) => index.get(name) ?? -1);
    }
  });
  const bytes = url.endsWith(".gz") ? res.body.pipeThrough(new DecompressionStream("gzip") as unknown as ReadableWritablePair<Uint8Array, Uint8Array>) : res.body;
  const reader = bytes.getReader();
  const decoder = new TextDecoder();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parser.push(decoder.decode(value, { stream: true }));
  }
  parser.push(decoder.decode());
  parser.end();
  return "ok";
}

export const snapsUrl = (season: number) => `${NFLVERSE_BASE}/snap_counts/snap_counts_${season}.csv.gz`;
export const statsUrl = (season: number) => `${NFLVERSE_BASE}/stats_player/stats_player_week_${season}.csv.gz`;
export const ngsUrl = (kind: NgsKind) => `${NFLVERSE_BASE}/nextgen_stats/ngs_${kind}.csv.gz`;

const NGS_COLUMN: Record<NgsKind, string> = { receiving: "avg_separation", passing: "avg_time_to_throw", rushing: "rush_yards_over_expected" };
const NGS_WORDS: Record<NgsKind, string> = { receiving: "Next Gen receiving figures (separation)", passing: "Next Gen passing figures (time to throw)", rushing: "Next Gen rushing figures (yards over expected)" };

/** The season whose games are being played or were last played: it starts in September. */
export function seasonFor(now: number): number {
  const d = new Date(now);
  return d.getUTCMonth() >= 8 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
}

/** The weekly statistics file's row handler (QB, RB, WR and TE rows of the regular season and playoffs). */
function statsRows(stats: StatRow[]): (col: (name: string) => number) => (row: string[]) => void {
  return (col) => {
    const c = {
      id: col("player_id"), name: col("player_display_name"), pos: col("position"), team: col("team"), opp: col("opponent_team"), week: col("week"),
      targets: col("targets"), share: col("target_share"), carries: col("carries"), air: col("receiving_air_yards"), rec: col("receptions"),
      recYds: col("receiving_yards"), rushYds: col("rushing_yards"), rushTd: col("rushing_tds"), recTd: col("receiving_tds"),
      att: col("attempts"), passYds: col("passing_yards"), passTd: col("passing_tds"),
    };
    return (r) => {
      if (!skillPos(r[c.pos] ?? "")) return;
      const week = Number(r[c.week]);
      if (!Number.isInteger(week) || week < 1 || !r[c.id]) return;
      stats.push({
        id: r[c.id], name: r[c.name] ?? "", pos: r[c.pos], team: r[c.team] ?? "", opp: r[c.opp] ?? "", week,
        targets: num(r[c.targets]), targetShare: numOrNull(r[c.share]), carries: num(r[c.carries]), airYards: num(r[c.air]), receptions: num(r[c.rec]),
        recYards: num(r[c.recYds]), rushYards: num(r[c.rushYds]), tds: num(r[c.rushTd]) + num(r[c.recTd]),
        passAtt: num(r[c.att]), passYards: num(r[c.passYds]), passTds: num(r[c.passTd]),
      });
    };
  };
}

/**
 * The snap file's row handler: skill players into `snaps`; linemen and defenders into `others` with the larger of their
 * offense and defense share (the injury section's context lines tell a starting cornerback or tackle by it).
 */
function snapRows(snaps: SnapRow[], others: OtherSnap[] | null): (col: (name: string) => number) => (row: string[]) => void {
  return (col) => {
    const c = { pfr: col("pfr_player_id"), name: col("player"), pos: col("position"), team: col("team"), week: col("week"), snaps: col("offense_snaps"), pct: col("offense_pct"), dpct: col("defense_pct") };
    return (r) => {
      const week = Number(r[c.week]);
      if (!Number.isInteger(week) || week < 1) return;
      if (!skillPos(r[c.pos] ?? "")) {
        if (others && c.dpct >= 0) others.push({ name: r[c.name] ?? "", pos: r[c.pos] ?? "", team: r[c.team] ?? "", week, pct: Math.max(num(r[c.pct]), num(r[c.dpct])) });
        return;
      }
      snaps.push({ pfr: r[c.pfr] ?? "", name: r[c.name] ?? "", pos: r[c.pos], team: r[c.team] ?? "", week, snaps: num(r[c.snaps]), pct: num(r[c.pct]) });
    };
  };
}

/**
 * Only the game-by-game table (nflverse-history.ts) for one season: the statistics and snap files, both required. Used
 * once for last season's table, which no longer changes. Throws NflverseRefused on a 403 or 429.
 */
export async function readUsageHistory(season: number, opts: { fetch?: FetchLike; budgetMs?: number } = {}): Promise<UsageHistory | null> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), opts.budgetMs ?? 20000);
  const io = { fetch: opts.fetch, signal: stop.signal };
  const snaps: SnapRow[] = [];
  const stats: StatRow[] = [];
  const others: OtherSnap[] = [];
  try {
    // One file at a time: last season's table is never urgent.
    if ((await readCsv(statsUrl(season), statsRows(stats), io)) === "missing") return null;
    if ((await readCsv(snapsUrl(season), snapRows(snaps, others), io)) === "missing") return null;
    return historyOf(season, snaps, stats, others);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Reads the season's files and returns the summary, or null when the season has no statistics file yet. The weekly
 * statistics are required. Snap counts and the three Next Gen files are optional: whichever has not finished when
 * the budget runs out is dropped and named in `leftOut`. Throws NflverseRefused on a 403 or 429 from any of them.
 */
export async function readNflverseUsage(season: number, opts: { fetch?: FetchLike; budgetMs?: number } = {}): Promise<UsageSummary | null> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), opts.budgetMs ?? 9000);
  const io = { fetch: opts.fetch, signal: stop.signal };
  const snaps: SnapRow[] = [];
  const stats: StatRow[] = [];
  const ngs: Partial<Record<NgsKind, NgsRow[]>> = {};
  const leftOut: string[] = [];
  let refused: NflverseRefused | null = null;
  const optional = async (words: string, job: Promise<"ok" | "missing">, undo: () => void) => {
    try {
      if ((await job) === "missing") leftOut.push(`${words}: no file for this season yet`);
    } catch (e) {
      if (e instanceof NflverseRefused) {
        refused = e;
        stop.abort();
      }
      // A half-read file would give wrong totals, so nothing from it is kept.
      undo();
      leftOut.push(`${words}: could not be read in time`);
    }
  };
  const others: OtherSnap[] = [];
  try {
    const statsJob = readCsv(statsUrl(season), statsRows(stats), io);
    const otherJobs = [
      optional("Snap counts", readCsv(snapsUrl(season), snapRows(snaps, others), io), () => {
        snaps.length = 0;
        others.length = 0;
      }),
      ...(Object.keys(NGS_COLUMN) as NgsKind[]).map((kind) => {
        const kept: NgsRow[] = [];
        ngs[kind] = kept;
        return optional(NGS_WORDS[kind], readCsv(ngsUrl(kind), (col) => {
          const c = { season: col("season"), week: col("week"), id: col("player_gsis_id"), value: col(NGS_COLUMN[kind]) };
          const want = String(season);
          return (r) => {
            if (r[c.season] !== want) return;
            const value = numOrNull(r[c.value]);
            const week = Number(r[c.week]);
            if (value == null || !Number.isInteger(week) || !r[c.id]) return;
            kept.push({ id: r[c.id], week, value });
          };
        }, io), () => delete ngs[kind]);
      }),
    ];
    let found: "ok" | "missing";
    try {
      found = await statsJob;
    } catch (e) {
      stop.abort();
      await Promise.all(otherJobs);
      throw e;
    }
    await Promise.all(otherJobs);
    if (refused) throw refused;
    if (found === "missing") return null;
    const summary = summarize(season, snaps, stats, ngs, leftOut);
    // The injury section's table needs the snap file: without it the games a starter missed cannot be told apart.
    const history = snaps.length ? historyOf(season, snaps, stats, others) : null;
    return summary && history ? { ...summary, history } : summary;
  } finally {
    clearTimeout(timer);
  }
}

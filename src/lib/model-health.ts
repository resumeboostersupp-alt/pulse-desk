// Model health (dataaudit10 stage B, brief item 4): for every graded model and rule, its forward record against its
// history test (decay), its calibration drift, and whether its inputs or its writer went quiet. Built only from what the
// Track record's scorecard and the Data status step already store: nothing is scored or re-scored here, and no outside
// host is asked. Pure: model-health.server.ts hands in the scorecard and the dataset states.
import type { Board } from "./leaderboard.ts";
import type { Calibration, RecordLine } from "./call-scorecard.ts";
import { RECORD_ONLY_KINDS } from "./call-scorecard.ts";

export type HealthLevel = "red" | "amber" | "green";
export type HealthRow = {
  id: string;
  name: string;
  /** Where the row comes from: a model on the leaderboard, a chance's said-versus-happened table, or a forward record. */
  group: "model" | "chance" | "record";
  level: HealthLevel;
  /** The history test's verdict (models), or "–". */
  history: string;
  /** The forward record in one phrase. */
  forward: string;
  /** What needs a look, in plain words; empty when nothing does. */
  flags: string[];
};
export type DatasetState = { id: string; name: string; state: string };

/** Rows a kind reads, by its estimates kind (prefix rules; the Data status registry's ids). */
const INPUTS: ReadonlyArray<[RegExp, readonly string[]]> = [
  [/^(cheap|under10|breakout|explosive|exploder|swing|signals1|drivers|confluence|buying-window|big-calls|factor|model-portfolio)/, ["screen-days", "closes-daily"]],
  [/^squeeze/, ["screen-days", "closes-daily", "short-interest"]],
  [/^explosive4/, ["earnings-calendar"]],
  [/^(sentiment|coverage-spike)/, ["news", "screen-days"]],
  [/^(crowd|best-bet|props|game|nfl|pick|entry|exit)/, ["bets-lists", "bet-marks"]],
  [/^(btc15|coin)/, ["live-quotes", "coin-feeds"]],
  [/^(opt|options|unusual)/, ["screen-days"]],
  [/^congress/, ["congress"]],
  [/^weather/, ["climate-reports"]],
  [/^m5-/, ["live-quotes", "closes-daily"]],
];
export function inputsOf(kind: string): string[] {
  return [...new Set(INPUTS.filter(([re]) => re.test(kind)).flatMap(([, ids]) => ids))];
}

/** Kinds written once a session (or more often): a gap of more than QUIET_WRITER_DAYS calendar days means the writer or its input stopped. Event kinds (a deal, a cluster, a crossing) are not judged on this. */
export const QUIET_WRITER_DAYS = 5;
const DAILY = /(-day|-hour)$|^(btc15|crowd|entry|exit|props-book|props-gate|props-agree|weather-fwd|m5-range|m5-vol|best-bet|options-card-day)$/;
/** Records that are a log or bookkeeping, not a prediction (the halts log; the props tallies and markers). */
const NOT_A_PREDICTION = new Set(["halt", ...RECORD_ONLY_KINDS]);
/** Leaderboard rows whose forward record is stored under an estimates kind the board does not count (dataaudit10 O7). */
const BOARD_KINDS: Readonly<Record<string, readonly string[]>> = { "squeeze-v2": ["squeeze-v2-day"] };

const days = (iso: string | null, now: number) => (iso && Number.isFinite(Date.parse(iso)) ? (now - Date.parse(iso)) / 86_400_000 : null);
/** A said-versus-happened band this many percentage points off is drift worth a look. */
export const DRIFT_POINTS = 10;
/** A daily kind is judged quiet only once it has an established cadence (this many rows written). */
export const QUIET_MIN_WRITTEN = 20;
const rank: Record<HealthLevel, number> = { red: 0, amber: 1, green: 2 };

/** The inputs of a kind that the Data status step does not call fresh. */
function inputFlags(kind: string, datasets: readonly DatasetState[]): string[] {
  const by = new Map(datasets.map((d) => [d.id, d]));
  return inputsOf(kind)
    .map((id) => by.get(id))
    .filter((d): d is DatasetState => !!d && d.state !== "fresh" && d.state !== "waiting")
    .map((d) => `input ${d.name}: ${d.state}`);
}

export function modelHealth(args: { records: readonly RecordLine[]; calibrations: readonly Calibration[]; boards: readonly Board[]; datasets: readonly DatasetState[]; now: number }): HealthRow[] {
  const { records, calibrations, boards, datasets, now } = args;
  const out: HealthRow[] = [];
  const scored = new Map(records.map((r) => [r.kind, r.scored]));

  // 1. Every model the leaderboard lists as shown: its history verdict against its live record (decay).
  for (const b of boards) {
    if (b.role === "not shown") continue;
    const extra = (BOARD_KINDS[b.id] ?? []).reduce((s, k) => s + (scored.get(k) ?? 0), 0);
    const n = Math.max(b.forwardN, extra);
    const flags: string[] = [];
    let level: HealthLevel = "green";
    if (b.status === "below its baseline") {
      level = "red";
      flags.push(`decay: its live record fell below ${b.baseline}${/passed/.test(b.historyVerdict) ? ` although its history test ${b.historyVerdict}` : ""}`);
    }
    if (/did not pass/.test(b.historyVerdict) && b.role === "champion") {
      level = level === "red" ? level : "amber";
      flags.push("shown although its history test did not pass (labelled on its page)");
    }
    if (b.forward && n === 0 && b.status === "no live record") flags.push("no graded live row yet");
    const forward = b.skill ?? (b.judged ? `judged once on ${b.judged}` : n ? `${n.toLocaleString("en-US")} graded, ${b.status === "holding" ? "holding" : "too few to read yet"}` : b.forward ? "nothing graded yet" : "no forward test");
    out.push({ id: `model:${b.id}`, name: b.name, group: "model", level, history: b.historyVerdict, forward, flags });
  }

  // 2. Said against happened, for every chance with enough graded rows (calibration drift and skill).
  for (const c of calibrations) {
    if (!(c.n > 0)) continue;
    const flags: string[] = [];
    let level: HealthLevel = "green";
    // worstGap is in percentage points (call-scorecard.ts calibrationOf), among bands with enough rows.
    if (c.worstGap != null && c.n >= 50 && Math.abs(c.worstGap) >= DRIFT_POINTS) {
      level = "amber";
      flags.push(`calibration drift: a band is ${Math.round(Math.abs(c.worstGap))} points off what it said`);
    }
    if (c.brier != null && c.baseBrier != null && c.n >= 100 && c.brier >= c.baseBrier) {
      level = c.whose === "the site's model" ? "red" : "amber";
      flags.push(`no skill live: its miss score ${c.brier.toFixed(3)} is not better than always saying the overall rate (${c.baseBrier.toFixed(3)})`);
    }
    const forward = `${c.n.toLocaleString("en-US")} graded; said ${c.said == null ? "–" : `${Math.round(c.said * 100)}%`}, happened ${c.happened == null ? "–" : `${Math.round(c.happened * 100)}%`}${c.brier != null && c.baseBrier != null ? `; miss score ${c.brier.toFixed(3)} vs ${c.baseBrier.toFixed(3)} for the overall rate` : ""}`;
    out.push({ id: `chance:${c.kind}`, name: c.name, group: "chance", level, history: c.registerId ?? "–", forward, flags });
  }

  // 3. Every forward record: grading, its writer, and its inputs.
  for (const r of records) {
    if (NOT_A_PREDICTION.has(r.kind)) continue;
    const flags: string[] = [];
    let level: HealthLevel = "green";
    const bump = (l: HealthLevel) => {
      if (rank[l] < rank[level]) level = l;
    };
    if (r.state === "not grading") {
      bump("red");
      flags.push(`not grading${r.why ? `: ${r.why}` : ""}`);
    } else if (r.state === "behind") {
      bump("amber");
      flags.push(`${r.overdue.toLocaleString("en-US")} row${r.overdue === 1 ? "" : "s"} overdue${r.why ? `: ${r.why}` : ""}`);
    } else if (r.state === "stopped") {
      bump("amber");
      flags.push("nothing new written for two weeks");
    }
    const quiet = days(r.lastWritten, now);
    if (DAILY.test(r.kind) && r.written >= QUIET_MIN_WRITTEN && quiet != null && quiet > QUIET_WRITER_DAYS) {
      bump("red");
      flags.push(`no reading written since ${r.lastWritten!.slice(0, 10)}: the writer or one of its inputs stopped`);
    }
    for (const f of inputFlags(r.kind, datasets)) {
      bump("amber");
      flags.push(f);
    }
    // Counts only: what a "hit" means differs by record (a yes outcome, a right side, a range held), so no rate here.
    const forward = r.scored ? `${r.scored.toLocaleString("en-US")} graded of ${r.written.toLocaleString("en-US")} written` : `${r.written.toLocaleString("en-US")} written, none graded yet`;
    out.push({ id: `record:${r.kind}`, name: r.name ?? r.kind, group: "record", level, history: "–", forward, flags });
  }
  return out.sort((a, b) => rank[a.level] - rank[b.level] || a.group.localeCompare(b.group) || a.name.localeCompare(b.name));
}

/** One sentence for the fold's hint. */
export function healthSummary(rows: readonly HealthRow[]): string {
  const n = (l: HealthLevel) => rows.filter((r) => r.level === l).length;
  return `${rows.length} models and records: ${n("red")} need a look now, ${n("amber")} to watch, ${n("green")} fine`;
}

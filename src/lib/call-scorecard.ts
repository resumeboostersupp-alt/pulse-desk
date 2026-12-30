// "How our calls are doing" (insights round, stage B, 2026-12-12): one section on the Track record page, built only
// from what the database already holds: the stored estimates and their stored grades, the collector's own run notes
// and the stored source pauses. Nothing here scores or re-scores anything, and no outside host is asked.
//
//   1. SAID VERSUS HAPPENED for the records whose stored figure is a chance: bands of what was said against how often
//      it happened, the sample size, and the miss score (Brier) beside the score of always saying the overall rate.
//      Only kinds listed in CHANCE_KINDS, each checked in code: a record whose stored figure is a price, a count or a
//      level is not put in a calibration table.
//   2. EVERY RECORD'S STATE: written, outcomes recorded, waiting, overdue, newest write and newest grade, and one of
//      five plain states. A record that is overdue and has not graded since is "not grading", with why where the
//      database can say (a paused source, a grading step the collector keeps skipping for time) and "the database
//      does not say why" where it cannot.
//   3. AFTER COSTS, where a grader stores an after-cost figure (the four lists on What to buy and bet on).
//   4. READINGS SHOWN WITH NO FORWARD RECORD: listed, so their absence from the tables above is not read as a pass.
//
// Pure: no database, no clock. call-scorecard.server.ts reads the rows.
import { gatedHost } from "./ingest/refused-hosts.ts";
import { heldWhy, heldWords } from "./audit17/nasdaq-held.ts";

export type ChanceKind = {
  kind: string;
  name: string;
  /** What the stored chance is a chance of. */
  of: string;
  /** "side": the stored figure is the chance of an event and the grade is whether the likelier side was right, so the chance said is max(p, 1 - p). "event": the figure is the chance of the graded event itself. */
  basis: "event" | "side";
  /** Whose chance it is. The exchange's price is the market's, not the site's. */
  whose: "the site's model" | "the exchange's price";
  registerId: string | null;
};

/** Each checked against the step that writes it (file named beside it). */
export const CHANCE_KINDS: readonly ChanceKind[] = [
  { kind: "crowd", name: "Exchange prices (Kalshi and Polymarket questions)", of: "the outcome priced", basis: "event", whose: "the exchange's price", registerId: null }, // ledger.server.ts: quoted = row.crowd
  { kind: "btc15", name: "Bitcoin 15-minute questions: the likelier side", of: "the likelier side winning", basis: "event", whose: "the site's model", registerId: "2026-12-12-m5-btc15-forward" }, // ledger.server.ts: quoted = max(pAbove, 1 - pAbove); registered 2026-12-12 (models5) against the price-so-far rule; untested against the exchange price
  { kind: "game", name: "NFL games: the likelier team", of: "the likelier team winning", basis: "event", whose: "the site's model", registerId: "2026-12-05-nfl-game-model-history" }, // ledger.server.ts: quoted = max(homeWin, 1 - homeWin)
  { kind: "earnings-beat", name: "Earnings: chance of beating analysts' forecast", of: "the company beating the forecast", basis: "event", whose: "the site's model", registerId: "2026-12-02-earnings-beat" }, // earnings-outlook.server.ts: quoted = chance, hit = isBeat
  { kind: "revgrowth-est", name: "Revenue growth: will next quarter beat a year ago", of: "the likelier call (grows or not) being right", basis: "side", whose: "the site's model", registerId: "2026-12-08-revgrowth-forward" }, // revgrowth-forward.server.ts: quoted = pGrow, hit = (pGrow >= 0.5) === grew
];

export const BANDS = 5;
/** Fewer graded rows than this and the table says "too few to read" in place of bands. */
export const MIN_FOR_BANDS = 50;
export const MIN_PER_BAND = 10;

export type BandRow = { kind: string; band: number; n: number; said: number; happened: number; sq: number };
export type Band = { lo: number; hi: number; n: number; said: number | null; happened: number | null; gap: number | null; thin: boolean };
export type Calibration = {
  kind: string;
  name: string;
  of: string;
  whose: ChanceKind["whose"];
  registerId: string | null;
  n: number;
  said: number | null;
  happened: number | null;
  /** Mean squared miss, and the same for always saying the overall rate (lower is better). */
  brier: number | null;
  baseBrier: number | null;
  bands: Band[];
  /** The largest gap between said and happened among bands with enough rows, in points. */
  worstGap: number | null;
  line: string;
};

const pct = (x: number | null, d = 0) => (x == null || !Number.isFinite(x) ? "–" : `${(x * 100).toFixed(d)}%`);

/** One kind's said-versus-happened table from its band rows (SQL: band = least(floor(said * BANDS), BANDS - 1)). */
export function calibrationOf(def: ChanceKind, rows: readonly BandRow[]): Calibration {
  const mine = rows.filter((r) => r.kind === def.kind && r.n > 0);
  const n = mine.reduce((s, r) => s + r.n, 0);
  const sum = (f: (r: BandRow) => number) => mine.reduce((s, r) => s + f(r), 0);
  const said = n ? sum((r) => r.said * r.n) / n : null;
  const happened = n ? sum((r) => r.happened * r.n) / n : null;
  const brier = n ? sum((r) => r.sq) / n : null;
  const baseBrier = happened == null ? null : happened * (1 - happened);
  const bands: Band[] = Array.from({ length: BANDS }, (_, b) => {
    const r = mine.find((x) => x.band === b);
    return { lo: b / BANDS, hi: (b + 1) / BANDS, n: r?.n ?? 0, said: r ? r.said : null, happened: r ? r.happened : null, gap: r ? r.happened - r.said : null, thin: (r?.n ?? 0) < MIN_PER_BAND };
  });
  const solid = bands.filter((b) => !b.thin && b.gap != null);
  const worstGap = solid.length ? Math.max(...solid.map((b) => Math.abs(b.gap as number))) * 100 : null;
  let line: string;
  if (!n) line = "No graded row yet: nothing to compare.";
  else if (n < MIN_FOR_BANDS) line = `${n} graded: too few to read (the bands need at least ${MIN_FOR_BANDS}). Said ${pct(said)} on average; it happened ${pct(happened)} of the time.`;
  else {
    const better = brier != null && baseBrier != null ? (brier < baseBrier ? "better than" : brier > baseBrier ? "worse than" : "the same as") : null;
    line = `${n.toLocaleString("en-US")} graded. Said ${pct(said)} on average; it happened ${pct(happened)} of the time.${worstGap != null ? ` The widest band gap is ${worstGap.toFixed(0)} points.` : ""}${better ? ` Miss score ${(brier as number).toFixed(4)}, ${better} always saying the overall rate (${(baseBrier as number).toFixed(4)}).` : ""}`;
  }
  return { kind: def.kind, name: def.name, of: def.of, whose: def.whose, registerId: def.registerId, n, said, happened, brier, baseBrier, bands, worstGap, line };
}

// ------------------------------------------------------------------ every record's state

export type KindRow = {
  kind: string;
  written: number;
  /** Rows with an outcome recorded (graded_at set), and of those the ones with a yes or no. */
  closed: number;
  scored: number;
  hits: number;
  waiting: number;
  /** Waiting rows whose due time passed more than OVERDUE_GRACE_DAYS ago. */
  overdue: number;
  oldestOverdue: string | null;
  nextDue: string | null;
  lastWritten: string | null;
  lastGraded: string | null;
};

export const OVERDUE_GRACE_DAYS = 2;
/**
 * Kinds written as a record and never graded by design (props-book-line.server.ts writes one "props-book-tally" row
 * per game, stat and slot saying what could not be paired; props-gate.server.ts writes one "props-gate-event" row,
 * slot "done", per finished event so it is not read twice; nothing grades either). Their past-due rows are not a
 * backlog: the daily health check (health-daily.ts) and this scorecard both read this set.
 */
/** dataaudit10 O3: trading halts ("halt") are an event log, not a record that grades. */
/**
 * bp4 (register 2026-12-26-bp4-weather-settlement-day-forward): the settlement-day Weather rows ("wx-sday") are a record;
 * each range is labelled from its own contract's graded crowd row once, at the entry's judge date, so nothing grades them.
 */
// bp7: "props-news" keeps the Props rows right after inactives and after a newer report copy, store only (bp7/news.ts).
// algo4: "props-offline" keeps the price of a written Props contract the board no longer shows (algo4/offline.ts).
// algo9: "wx-morning" is our Weather chance on the morning of the day; a look reads the same contracts' graded crowd rows.
export const RECORD_ONLY_KINDS: ReadonlySet<string> = new Set(["props-book-tally", "props-gate-event", "halt", "wx-sday", "props-news", "props-offline", "wx-morning"]);
/** A record with overdue rows that has graded nothing for this long is "not grading". */
export const STALLED_DAYS = 3;
/** A record with nothing written for this long and nothing waiting is "stopped". */
export const QUIET_DAYS = 14;

export type RecordState = "grading" | "behind" | "not grading" | "waiting" | "stopped" | "record" | "held";
export const STATE_WORDS: Record<RecordState, string> = {
  grading: "grading",
  record: "kept as a record, not graded by design",
  behind: "grading, some overdue",
  "not grading": "not grading",
  waiting: "waiting: nothing due yet",
  stopped: "nothing new written",
  // audit17 (owner 2026-12-24: keep holding): a record whose source is a gated host; the line's own words name it.
  held: "held: its source refused",
};

const days = (from: string | null, now: number) => (from && Number.isFinite(Date.parse(from)) ? (now - Date.parse(from)) / 86400_000 : null);

export function stateOf(r: KindRow, now: number): RecordState {
  // Bookkeeping rows (tabs3 A1: the props book's tallies and the props gate's markers showed as "not grading, 1,983
  // past due" on Record) are never graded, so their past-due count is not a backlog.
  if (RECORD_ONLY_KINDS.has(r.kind)) return "record";
  const sinceGrade = days(r.lastGraded, now);
  const sinceWrite = days(r.lastWritten, now);
  if (r.overdue > 0) return sinceGrade == null || sinceGrade > STALLED_DAYS ? "not grading" : "behind";
  if (r.waiting > 0) return r.closed > 0 ? "grading" : "waiting";
  return sinceWrite != null && sinceWrite > QUIET_DAYS ? "stopped" : "grading";
}

/** Which stored pause, and which collector step, a record depends on. Only links read in the code; others get the plain line. */
export const KIND_LINKS: Readonly<Record<string, { pause?: string; steps?: readonly string[]; note?: string; held?: string; /** A gated refused host the record's grader reads (ingest/refused-hosts.ts): the line says since when, from the list, not from a kv write date. */ refused?: string }>> = {
  // models9 live read (2026-12-14): the top-scorer rows were "not grading" with "the database does not say why", though
  // the grader says why in code (ledger.server.ts gradeNfl): no allowed source gives the players' lines since ESPN refused.
  // nfl2 (2026-12-20): graded again, from nflverse's box scores (the season record); the rows held since 2026-12-08 are graded on the first run.
  "nfl-top": { steps: ["grade nfl"], note: "Graded from nflverse's box scores (the season record nfl-season.yml keeps), by the rule used before 2026-12-08; it waited from 2026-12-08 to 2026-12-20 for an allowed box-score source." },
  // bets13 (2026-12-22): the record said "held off since 2026-12-21", the date the gate's own answer last re-wrote the
  // pause; the host refused on 2026-12-08 and is gated. The refused list's own date is used now.
  "earnings-beat": { pause: "analyst-insider-refusal", refused: "api.nasdaq.com", note: "Graded from Nasdaq's reported results (earnings-outlook.server.ts)." },
  // polish1 (bets13's trace of every grader, research/bets13/audit.md): the kinds that had no line, so a stall read "the database does not say why".
  "buying-window": { steps: ["buying windows"], held: "Graded inside the collector step \"buying windows\" (buying-windows.server.ts gradeDue, stocks lane); after a Yahoo refusal that step holds for a day, and its grades wait with it." },
  "value1-month": { note: "Graded from stored closes by its own daily job (/api/jobs?mode=value1-grade, value1-grade.yml at 23:03, write window), not by the collector." },
  "screener4-best-day": { note: "Graded by the Screener's daily grading job (/api/jobs?screener=grade, screener-grade.yml at 13:03, write window), inside its shared 40-second budget after the wide and Opportunities records, not by the collector." },
  pick: { steps: ["bets"], held: "Graded inside the collector's bets step (top-picks.server.ts gradeTopPicks, at most every ten minutes), from the exchanges' settlements; a Kalshi pause stops it with the rest of the bets lane." },
  "ratings4-challenger-day": { held: "Each row is written already closed by the \"signals today\" step and judged only when the challenger report is read (ratings2 challengerReport); there is no per-row grader, so a past-due row here means a row was written open." },
  "ratings6-lag-short": { note: "Graded from closes_daily 120 sessions after each monthly laggard list by its own job (/api/jobs?mode=ratings6-lag-short-grade, run by learn2-laggards.yml, write window), not by the collector; nothing is due before the first list of January 2027." },
  "ratings6-insider-cluster": { note: "Graded from closes_daily by its own job (/api/jobs?mode=ratings6-insider-grade, run by learn2-laggards.yml, write window), not by the collector." },
  "coverage-spike-day": { note: "Graded from closes_daily 1 and 5 sessions after each record's write by its own daily job (/api/jobs?mode=bets13-coverage-grade, signals1-grade.yml, write window), not by the collector; judged once at 120 counted days or on 2027-12-31 (register 2026-12-08-coverage-spike-forward)." },
  "analyst-insider": { pause: "analyst-insider-refusal" },
  "analyst-target": { pause: "analyst-insider-refusal" },
  "cheap-growth-base": { pause: "cheap-growth-refusal", steps: ["grade cheap growth"] },
  "squeeze-watch-day": { steps: ["grade squeeze watch"] },
  "c4-explode": { steps: ["grade catalyst explode"], note: "Graded from closes_daily the session after each report (catalyst-explode.server.ts)." },
  "filings-fwd": { note: "Written at month ends and on filing events (filings/forward.server.ts); judged once on 2027-12-31 by the registered scorer, not graded row by row." },
  "filings-fwd-right": { note: "The filings record once more with the SEC's times read right, from 2026-12-31 (filings/forward.server.ts); judged once on 2028-01-18 by the same scorer, not graded row by row." },
  "c5-cal": { steps: ["grade catalysts5 forward"], note: "Graded from closes_daily the session after each event (catalysts5/calendar.server.ts)." },
  "m7-pdufa": { steps: ["catalysts5 calendar"], note: "FDA decision dates a company states in its own release, logged the first time the calendar holds them and graded against SPY from closes_daily after the last session before the date (media7/pdufa-forward.server.ts, register 2026-12-20-media7-pdufa-runup-forward); judged once at 60 graded or on 2027-12-31." },
  "squeeze-v2-day": { steps: ["grade squeeze v2"] },
  "squeeze-v3-day": { steps: ["grade squeeze v3"] },
  "explosive4-day": { steps: ["grade explosive4"] },
  "explosive-top-day": { steps: ["explosive today"], note: "Graded from the big-move record's own labels once that record is graded (explosive-today.server.ts)." },
  "explosive-spark-day": { steps: ["explosive today"], note: "Graded from the big-move record's own labels once that record is graded (explosive-today.server.ts, register 2026-12-13-explosive-fuel-spark-forward)." },
  "explosive-closes-day": { steps: ["explosive closes"], note: "Graded from stored closes 10 sessions on (explosive-closes.server.ts, register 2026-12-14-explosive-closes-only)." },
  "learn1-wl-day": { note: "Every rated stock's winners and losers rating, written once a session by its own job (/api/jobs?mode=learn1-ratings) and graded from closes_daily 20 trading days on by /api/jobs?mode=learn1-grade (learn1-ratings.yml, write window), not by the collector; judged once on 2027-06-30 or at 60 graded sessions (register 2026-12-14-learn1-wl-model-forward)." },
  "learn2-laggard-list": { note: "The month's likely-laggard list, written on the month's first stored session by its own job (/api/jobs?mode=learn2-laggards) and graded against SPY from closes_daily 120 trading days on by /api/jobs?mode=learn2-laggard-grade (learn2-laggards.yml, write window), not by the collector; judged once at 24 graded lists or on 2029-12-31 (register 2026-12-20-learn2-laggard-forward)." },
  "signals1-day": { note: "Graded from closes_daily 20 trading days on by its own daily job (/api/jobs?mode=signals1-grade, signals1-grade.yml, write window), not by the collector; judged once on 2027-06-30 or at 60 graded sessions (register 2026-12-14-signals1-indicator-rule-forward)." },
  "screener2-wide-day": { note: "The Screener's readings on stocks outside the nightly scan, written once a session by /api/jobs?screener=build and graded from each name's own stored closes 20 sessions on, against SPY after costs, by its own daily job (/api/jobs?screener=grade, screener-grade.yml, write window), not by the collector; judged once on 2027-06-30 or at 60 graded sessions (register 2026-12-20-screener2-wide-indicator-forward)." },
  "screener3-opps-day": { note: "Today's BUYs with their agreeing readings (the Screener's Opportunities view), written once a session by /api/jobs?screener=build and graded 20 sessions on, against SPY after costs, by the Screener's daily grading job (screener-grade.yml, write window), not by the collector; judged once on 2027-06-30 or at 60 graded sessions (register 2026-12-20-screener3-opportunities-forward)." },
  "screener3-wide-60": { note: "The same readings' 60-session figure, written closed once each window ends by the Screener's grading job; described only, never judged (register 2026-12-20-screener3-wide-60-describe)." },
  "signals1-assets-day": { note: "The coins' and futures' Signal readings kept once a day by the signals1 grading job; described only at the judgement, never graded, so each row is written closed." },
  "sig23-coins-day": { steps: ["readings record"], note: "What the coin pages read, one row a day (sig23/record.server.ts); described each year end from 2027-12-31, no verdict by design, so each row is written closed." },
  "sig23-futures-day": { steps: ["readings record"], note: "What the futures pages read, one row a day (sig23/record.server.ts); described each year end from 2027-12-31, no verdict by design, so each row is written closed." },
  "sig23-fx-day": { steps: ["readings record"], note: "What the currency pages read, one row a day (sig23/record.server.ts); described each year end from 2027-12-31, no verdict by design, so each row is written closed." },
  "under10-setup-day": { steps: ["under10 setup"], note: "Graded at 20 and at 60 sessions from stored closes (under10-setup.server.ts); fully graded after 60." },
  "explosive-board-day": { steps: ["grade explosive board"] },
  "swing-setups-day": { steps: ["grade swing setups"] },
  "swing2-top20-day": { steps: ["grade swing candidates"] },
  "sentiment-day": { steps: ["grade sentiment"] },
  "sentiment-v2-day": { steps: ["grade sentiment v2"] },
  "sentiment3-day": { steps: ["grade sentiment3"] },
  "sentiment4-events": { steps: ["grade sentiment4"] },
  "confluence-day": { steps: ["confluence record"] },
  "m5-range": { steps: ["range record"] },
  "m5-stock-ranges-day": { steps: ["range record"] },
  "props-book": { steps: ["grade props book"] },
  // models3 (register 2026-12-25-models3-props-injury-late-forward): written by the "nfl injury" step after each game
  // day's pre-kickoff read; each row takes its ticker's graded crowd row's result inside "grade nfl injury".
  "props-inj-late": { steps: ["grade nfl injury"], note: "Graded from the same contract's crowd row once the exchange has settled it (models3/props-late.server.ts), inside the step \"grade nfl injury\"." },
  "props-agree": { steps: ["grade props agree"] },
  "btc15": { steps: ["grade btc"] },
  "game": { steps: ["grade nfl"] },
  "crowd": { steps: ["grade crowd"] },
  "cflmi-ue": { steps: ["warm feeds"], note: "Written and graded from the store by the feeds lane's warm job src2 (src2.server.ts): each row takes its contract's graded crowd row's settlement; judged once at 60 graded pairs or after 2027-12-31 (register 2026-12-25-src2-cflmi-unemployment-chance-forward)." },
  "weather-fwd": { steps: ["settle weather forward"] },
  "wx-sday": { steps: ["weather settlement day"], note: "Written on each high station's own climate day at 13:00-16:00 local standard time (bp4/settlement-day.ts); a record, labelled from the same contracts' graded crowd rows at the register entry's judge date (2027-03-01)." },
  "wx-morning": { steps: ["weather morning"], note: "Written once on the morning of each high station's day (10:00 in the east, 09:00 in the middle, 08:00 in Los Angeles, local standard time; algo9/morning.ts); a record, read against the same contracts' graded crowd rows at the register entries' looks (first 2027-03-31)." },
  // src7 (register 2026-12-27-src7-weather-more-stations-nbm-forward): nine Kalshi temperature series the Weather page does not show.
  "wx-more": { steps: ["weather more", "grade crowd"], note: "Written for nine Kalshi daily temperature series the Weather page does not show, by the Weather page's own rule, beside bp5's blend-centred challenger; graded by the crowd grader from Kalshi's settlement after every crowd row (src7/; off until its dry read)." },
  "props-news": { steps: ["crowd"], note: "Written by the crowd step right after each game's inactives (85 to 10 minutes before kickoff) and once a day after a newer injury report copy (bp7/news.ts); a record of the Props rows at news time, not graded by design." },
  "props-offline": { steps: ["crowd"], note: "Written by the Props board read for a contract the ledger wrote and the board no longer shows (another line is nearer to even): its exchange price once a UTC day and once 85 to 10 minutes before kickoff (algo4/offline.ts); a price record for closing line value, not graded by design." },
};

export type PauseLite = { key: string; source: string; at: string };
export type SkippedStep = { step: string; times: number };

/** Why a record is not grading, from what the database holds. Never a guess: the last sentence says so when nothing explains it. */
export function whyOf(r: KindRow, state: RecordState, pauses: readonly PauseLite[], skipped: readonly SkippedStep[], runs: number, now: number): string | null {
  if (state !== "not grading" && state !== "behind" && state !== "stopped") return null;
  const link = KIND_LINKS[r.kind];
  const parts: string[] = [];
  if (state === "stopped") parts.push(`Nothing has been written since ${r.lastWritten?.slice(0, 10) ?? "it began"}.`);
  else {
    const late = days(r.oldestOverdue, now);
    parts.push(`${r.overdue.toLocaleString("en-US")} ${r.overdue === 1 ? "row is" : "rows are"} past due${late != null ? `, the oldest by ${Math.floor(late)} days` : ""}; ${r.lastGraded ? `the last grade was on ${r.lastGraded.slice(0, 10)}` : "none has ever been graded"}.`);
  }
  const gate = link?.refused ? gatedHost(link.refused) : null;
  if (gate) parts.push(`Not grading: source refused since ${gate.since ?? "an earlier day"} (${gate.host}); it is not asked again, and the site never switches to another host on a refusal.`);
  const pause = !gate && link?.pause ? pauses.find((p) => p.key === link.pause) : null;
  if (pause) parts.push(`Its source is held off: ${pause.source} (since ${pause.at.slice(0, 10)}; the site stopped asking after a refusal and waits for the owner).`);
  const skips = (link?.steps ?? []).map((s) => skipped.find((x) => x.step === s)).filter((x): x is SkippedStep => !!x);
  for (const s of skips) parts.push(`Its step "${s.step}" was skipped for want of time in ${s.times} of the last ${runs} collector runs.`);
  if (link?.held) parts.push(link.held);
  // polish1: a record graded by its own job (a note and no collector step) says which job, and where its runs are read.
  else if (!pause && !gate && !skips.length && link?.note && !link.steps?.length) parts.push(`${link.note} That job's runs are in GitHub Actions, not in the collector's notes: its last run says whether it ran.`);
  else if (!pause && !gate && !skips.length) parts.push(link?.steps?.length ? `Its step (${link.steps.join(", ")}) was not skipped for time in the last ${runs} runs; the database does not say why it is behind.` : "The database does not say why: no stored pause or skipped step is linked to this record.");
  return parts.join(" ");
}

export type RecordLine = KindRow & { state: RecordState; stateWords: string; why: string | null; name: string | null };

export function recordLines(rows: readonly KindRow[], pauses: readonly PauseLite[], skipped: readonly SkippedStep[], runs: number, now: number): RecordLine[] {
  const order: Record<RecordState, number> = { "not grading": 0, behind: 1, stopped: 2, held: 3, waiting: 4, grading: 5, record: 6 };
  return rows
    .map((r) => {
      // audit17: a record fed only by a gated host (api.nasdaq.com since 2026-12-08) is held, in amber, whatever its
      // rows say: it was "not grading" in red on the Record tab while the daily check read it amber and held.
      const base = stateOf(r, now);
      const held = base === "record" ? null : heldWords(r.kind, KIND_LINKS[r.kind]?.refused);
      const state: RecordState = held ? "held" : base;
      return { ...r, state, stateWords: held ?? STATE_WORDS[state], why: held ? heldWhy(r.kind, KIND_LINKS[r.kind]?.refused) : whyOf(r, state, pauses, skipped, runs, now), name: CHANCE_KINDS.find((c) => c.kind === r.kind)?.name ?? null };
    })
    .sort((a, b) => order[a.state] - order[b.state] || b.overdue - a.overdue || b.written - a.written);
}

/** The section's headline, counted from the lines. */
export function scorecardHeadline(lines: readonly RecordLine[]): string {
  const n = (s: RecordState) => lines.filter((l) => l.state === s).length;
  const not = n("not grading");
  const tail = [n("held") ? `${n("held")} ${n("held") === 1 ? "is" : "are"} held because ${n("held") === 1 ? "its" : "their"} source refused the site (${[...new Set(lines.filter((l) => l.state === "held").map((l) => /held: (\S+)/.exec(l.stateWords)?.[1]).filter(Boolean))].join(", ")})` : null, n("stopped") ? `${n("stopped")} ${n("stopped") === 1 ? "has" : "have"} had nothing new written for ${QUIET_DAYS} days` : null, n("record") ? `${n("record")} ${n("record") === 1 ? "is a bookkeeping record" : "are bookkeeping records"} that ${n("record") === 1 ? "is" : "are"} not graded by design` : null].filter(Boolean);
  const head = `${lines.length} records are kept. ${n("grading") + n("behind")} are grading${n("behind") ? ` (${n("behind")} with some rows overdue)` : ""}, ${n("waiting")} have nothing due yet, ${not} ${not === 1 ? "is" : "are"} not grading`;
  return tail.length === 0 ? `${head}.` : tail.length === 1 ? `${head}, and ${tail[0]}.` : `${head}, ${tail[0]}, and ${tail[1]}.`;
}

// ------------------------------------------------------------------ readings with no forward record

/**
 * Readings a page shows as a lean or a range that no step writes down before the outcome (insights phase 1,
 * research/insights-2026-12-12.md section 6; each checked there against the file named). Listed so that their absence
 * from the tables is not read as a clean record. Removing a line means its record now exists.
 */
export const NO_FORWARD_RECORD: ReadonlyArray<{ reading: string; where: string; history: string }> = [
  { reading: "Fear gauges at an extreme (VIX9D over VIX and the others)", where: "Options and Stock prices", history: "passed in part on history (2026-12-07-sentiment-gauges-history); no live record" },
  { reading: "The options market's implied move", where: "a stock's page and the big-move lists", history: "its history test did not pass (2026-12-02-options-implied-swing); shown as the market's figure, not recorded" },
  { reading: "Insider filings (Form 4) and the short-interest card", where: "a stock's Company tab", history: "insider buying is written down as a test and not run; neither card has a forward record of its own (the evidence block's record counts them from 2026-12-12)" },
  { reading: "Trading halts", where: "Live movers", history: "stored as events; no reading about what follows a halt is graded" },
  { reading: "Trend status and the 'before you buy' risk strip", where: "a stock's page and pick rows", history: "descriptions; neither is written down against an outcome" },
];

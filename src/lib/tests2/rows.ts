// tests2: how a stored forward row (table `estimates`) is read by the checker in known.ts. Every place in a row that holds a
// time is named here as an input, a thing still to come, a plain number, or a stamp added later; a place that is not named
// is itself a finding, so a new record cannot slip past. Written from the rows' own times and the register's words, never
// from the writers' code. Pure. Nothing here reads how a row ended: the reader drops graded_at, hit and outcome first.
import { addDay, checkRow, isTradingDay, momentOf, nextTradingDay, stockClose, stockOpen, type Finding, type Input, type InputKind } from "./known.ts";

/** A row as the export gives it, with its outcome columns already dropped. */
export type StoredRow = { kind: string; subject: string; slot: string; made_at: string; due_at?: string; detail: unknown };

type Use = readonly [InputKind, number?];
const stored: Use = ["stored"];

/** Input paths: the last part of the path decides, or "kind:path" for one record's own meaning. */
const INPUTS: Record<string, Use> = {
  // stamps the site or a source put on something it read
  ".at": stored, ".writtenAt": stored, ".madeAt": stored, ".readAt": stored, ".priceAt": ["quote"], ".bookAt": ["quote"], ".kalshiAt": ["quote"], ".boardAt": stored, ".quoteAt": ["quote"], ".refAsOf": stored,
  ".pictureAt": stored, ".forecastAt": stored, ".correctionAt": stored, ".injAt": ["injury report"], ".inj2At": ["injury report"], ".newsAt": stored, ".roleAt": stored, ".seasonAt": stored, ".nbmReadAt": stored,
  ".obsAt": ["station reading"], ".obsLatestAt": ["station reading"], ".obsHighAt": ["station reading"], ".obsTrail.at": ["station reading"], ".obsTrail.highAt": ["station reading"], ".obsTrail.latestAt": ["station reading"], ".obsTrail.dayStart": stored,
  ".listsReadAt": stored, ".fetchedAt": stored, ".occFetchedAt": stored, ".firstSeen": stored, ".siFirstSeen": ["short interest"], ".reportRead.at": ["injury report"], ".reportAt": ["injury report"], ".sessionReadAt": stored, ".confirmReadAt": stored,
  ".fitAt": stored, ".kx.at": ["quote"], ".kxPast[].close": ["settlement"], ".haltAt": stored, ".builtAt": stored, ".figuresReadAt": stored, ".writeCounts.at": stored, ".hourEnd": stored, ".dayStart": stored, ".events[][]": stored, ".newTrades[][][]": stored, ".newTrades[][]": stored, ".occDay": ["options volume"],
  // forecast runs: the shortest time each model needs to come out
  ".nbmCycle": ["forecast", 1], ".runs.gfs[]": ["forecast", 3.5], ".runs.ecmwf[]": ["forecast", 6], ".runs.icon[]": ["forecast", 2.5],
  // days whose close, report or list is the input
  ".day": ["close"], ".opened": ["close"], ".barDay": ["close"], ".barDays[]": ["close"], ".origin": ["close"], ".tableThrough": ["setting chosen"], ".tableThrough.h5": ["setting chosen"], ".tableThrough.h20": ["setting chosen"], ".model": ["company list"],
  ".siDate": ["short interest"], ".dilution.date": ["filing"], ".correctionDays.newest": ["daily climate report"], ".gasAnchorDate": ["company list"], ".gtempEra5Last": ["company list"], ".inputs.aaaAsOf": ["company list"], ".valueAsOf": ["company list"], ".rows[].day": ["close"],
  ".facts.latestEnd": ["company list"], ".facts.{}.latestEnd": ["company list"], ".latestEnd": ["company list"], ".haltDate": ["company list"], ".week": ["company list"], ".writtenOn": ["company list"],
  "after-hours-snap:.p": ["close"], "explosive4-day:.rows[][]": ["close"], "sig4-si-change:.date": ["short interest"], "sig4-si-change:.prior": ["short interest"], "coin-drivers-day:.day": ["coin day"], "model-portfolio:.from": ["company list"], "factor:.from": ["company list"],
  "breakout-day:.barDays[]": ["company list"], "wx-sday:.day": ["company list"], "wx-morning:.day": ["company list"], "analyst-insider:.day": ["company list"], "coverage-spike-day:.day": ["company list"],
};
/** Things still to come when the row is written: allowed to be later, never an input. */
const TO_COME = new Set([
  ".closesAt", ".endsOn", ".reportDate", ".eventDate", ".kickoffAt", ".kickoff", ".closes", ".date", ".expected", ".inputs.settleDate", ".target", ".entry", ".horizonDay", ".kx.close", ".rainGridLast", "after-hours-snap:.d",
  // the archive exam's rows are rebuilt from the exchange's own hourly record long after their games; its reader checks each unit's six hours before kick-off
  "props-gate:.close", "props-gate:.t6", "props-gate:.kickoffDay", "props-gate:.frozenOn",
]);
/** Dollar figures that only look like times. */
const NUMBERS = [/^\.facts\.(\{\}\.)?(burn|cash|revenue|ttm|ttmHi|ttmLo)$/, /^\.quarters\[\]\[\](\[\])?$/];
/** Stamps the site adds to a row after it was written, about what happened next (never read by the forecast). */
const ADDED = new Set(["halt:.resumption.at", "halt:.resumption.date", "halt:.resumptionFirstSeen", "halt:.resumptionUpdatedAt"]);
const NUMBER_KINDS = new Set(["screener3-opps-day:.rows[][]"]);

/**
 * Records of one stock-market session. "counted from": where the entry starts its count. A row is late when it was
 * written after the next session had opened; where the record's own rule says something else, it is said here.
 */
export type Session = { from: "close" | "next open or later"; /** What the row reads that comes out after that close. */ evening?: string; late?: string };
export const SESSIONS: Record<string, Session> = {
  "buying-window": { from: "close", evening: "the clearing house's options volume of the day (the heaviest-call-buying windows only)", late: "windows dated before the record began are marked and not counted (sig6)" },
  "explosive-board-day": { from: "close", evening: "the clearing house's options volume of the day" },
  "explosive-spark-day": { from: "close", evening: "the clearing house's options volume of the day" },
  "explosive-top-day": { from: "close", evening: "the earnings calendar and news as stored at the write" },
  "explosive4-day": { from: "close", evening: "the earnings calendar and news as stored at the write" },
  "explosive-closes-day": { from: "close" }, "explosive-direction-day": { from: "close" }, "explosive-direction-roll-clean-day": { from: "close" }, "breakout-day": { from: "close" },
  "exploder-pick": { from: "close" }, "exploder-week": { from: "close", late: "the first week (2026-11-27) was written on 2026-12-02 with no picks" }, "explosive-v2-week": { from: "close" },
  "drivers-day": { from: "close", evening: "board readings as stored at the write" }, "drivers-readings-day": { from: "close", evening: "board readings as stored at the write" },
  "squeeze-watch-day": { from: "close" }, "squeeze-v2-day": { from: "close" }, "squeeze-v3-day": { from: "close" }, "squeeze-sessions-day": { from: "close" },
  "cheap-a": { from: "close" }, "cheap-b": { from: "close" }, "cheap-base": { from: "close" }, "cheap-accel-acc": { from: "close" }, "cheap-accel-accp": { from: "close" }, "cheap-accel-base": { from: "close" },
  "cheap-growth-base": { from: "close", evening: "company figures and headlines as read that evening" }, "cheap-growth-e": { from: "close", evening: "company figures as read that evening" }, "cheap-growth-g": { from: "close", evening: "company figures as read that evening" },
  "cheap-growth-n": { from: "close", evening: "headlines as read that evening" }, "cheap-growth-nflip": { from: "close", evening: "headlines as read that evening" },
  "under10-setup-day": { from: "close" }, "unusual-cluster-day": { from: "close" }, "opt-base": { from: "close", evening: "the clearing house's options volume of the day" }, "opt-call": { from: "close", evening: "the clearing house's options volume of the day" }, "opt-put": { from: "close", evening: "the clearing house's options volume of the day" },
  "learn1-wl-day": { from: "close" }, "signals1-day": { from: "close" }, "ratings4-challenger-day": { from: "close" }, "screener2-wide-day": { from: "close" }, "screener3-opps-day": { from: "close" }, "screener4-best-day": { from: "close" }, "buys7-accel-list": { from: "close" },
  "m5-regime-day": { from: "close" }, "m5-stock-ranges-day": { from: "close" }, "m5-vol": { from: "close", late: "left out when the record is read (register 2026-12-29-tests2-swing-forecast-rows-on-time)" },
  "entry": { from: "next open or later" }, "exit": { from: "next open or later" }, "swing-setups-day": { from: "next open or later" }, "swing2-top20-day": { from: "next open or later" }, "confluence-day": { from: "next open or later" },
  "sentiment-day": { from: "next open or later" }, "sentiment-v2-day": { from: "next open or later" }, "sentiment3-day": { from: "next open or later" }, "sentiment4-events": { from: "next open or later" }, "sentiment7-live": { from: "next open or later" },
  "options-day": { from: "next open or later", late: "a stored copy of a published file, not a forecast: what is built on it has its own row and its own time" },
  "sig4-value-buys": { from: "next open or later", late: "a description of a kept list, no bar" }, "big-calls-event": { from: "next open or later", late: "written once the next morning's read confirms it; counted from that session's close" }, "big-calls-base": { from: "next open or later" },
};

type Time = { path: string; value: string | number };
/** Every time-like value of a row, with list places folded to [] and names of things to {}. */
export function timesOf(v: unknown, path = ""): Time[] {
  if (typeof v === "string") return /^\d{4}-\d\d-\d\d([T ]\d\d:\d\d.*)?$/.test(v) ? [{ path, value: v }] : [];
  if (typeof v === "number") return (v > 1.5e12 && v < 2.2e12) || (Number.isInteger(v) && v > 1.5e9 && v < 2.2e9) ? [{ path, value: v }] : [];
  if (Array.isArray(v)) return v.flatMap((x) => timesOf(x, `${path}[]`));
  if (v && typeof v === "object") return Object.entries(v).flatMap(([k, x]) => timesOf(x, `${path}.${/^[a-z][A-Za-z0-9_]*$/.test(k) && !/\d{4,}/.test(k) ? k : "{}"}`));
  return [];
}

/** A stamp as the database or a source wrote it, with its zone: a time with none is UTC, as the store keeps them. */
const zoned = (v: string | number): string | number => (typeof v === "string" && v.length > 10 ? (/(Z|[+-]\d\d(:?\d\d)?)$/.test(v) ? v.replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00") : `${v.replace(" ", "T")}Z`) : v);

export type RowFinding = Finding & { stored: { kind: string; subject: string; slot: string; made: string } };
export type RowRead = { findings: RowFinding[]; inputs: number; unnamed: string[]; evening: boolean };

/** One stored row through the checker. `slack` seconds: the write's own duration, the clock of two machines. */
export function readRow(r: StoredRow, slack = 60): RowRead {
  const id = `${r.kind} ${r.subject} ${r.slot}`, made = momentOf(zoned(r.made_at)), unnamed = new Set<string>(), inputs: Input[] = [];
  for (const { path, value } of timesOf(r.detail)) {
    const own = `${r.kind}:${path}`;
    if (TO_COME.has(own) || ADDED.has(own) || NUMBER_KINDS.has(own) || NUMBERS.some((n) => n.test(path))) continue;
    const use = INPUTS[own] ?? (TO_COME.has(path) ? null : INPUTS[path]);
    if (use === null) continue;
    if (!use) { unnamed.add(path); continue; }
    const isDay = typeof value === "string" && value.length === 10;
    // A day named as a session that is not one (a coin's Sunday) is a day of prices that ended at midnight UTC.
    const kind: InputKind = isDay && use[0] === "close" && !isTradingDay(value) ? "coin day" : isDay && use[0] === "stored" ? "company list" : use[0];
    inputs.push({ kind, what: path.slice(1), ...(isDay ? { day: value } : { at: zoned(value) }), ...(use[1] != null ? { delayHours: use[1] } : {}) });
  }
  const s = SESSIONS[r.kind], day = /^\d{4}-\d\d-\d\d/.exec(r.slot)?.[0];
  const outcomeFrom = s && day ? new Date(stockOpen(nextTradingDay(day)) + slack * 1000).toISOString() : undefined;
  const at = made == null ? r.made_at : new Date(made).toISOString();
  const found = checkRow({ id, wroteAt: at, standsAt: made == null ? undefined : new Date(made + slack * 1000).toISOString(), outcomeFrom, inputs: inputs.map((i) => (made == null || i.at == null ? i : shift(i, slack))) });
  return { findings: found.map((f) => ({ ...f, stored: { kind: r.kind, subject: r.subject, slot: r.slot, made: at } })), inputs: inputs.length, unnamed: [...unnamed], evening: !!s?.evening };
}
/** Takes the slack off an input's stamp, so a stamp a few seconds after the write is not called a leak. */
function shift(i: Input, slack: number): Input {
  const t = momentOf(i.at);
  return t == null ? i : { ...i, at: new Date(t - slack * 1000).toISOString() };
}

/** Records counted from a session's close: inputs that came out after that close and before the write. */
export function afterItsClose(r: StoredRow): string[] {
  const s = SESSIONS[r.kind], day = /^\d{4}-\d\d-\d\d/.exec(r.slot)?.[0];
  if (s?.from !== "close" || !day || !isTradingDay(day)) return [];
  const close = stockClose(day), out = new Set<string>();
  for (const { path, value } of timesOf(r.detail)) {
    if (![".siFirstSeen", ".figuresReadAt", ".occFetchedAt", ".newsAt"].includes(path)) continue;
    const t = momentOf(zoned(value));
    if (t != null && t > close) out.add(path);
  }
  return [...out];
}
export { addDay };

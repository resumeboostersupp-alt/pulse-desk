// The pace of the "Under $10" company-figures reader, in one place: how long a pass may read, how many companies at
// most, in what order, and when the backlog is expected to be cleared. Pure, so it is tested without a database
// or a network (src/lib/cheap-growth-pace.test.ts). The reader itself is rotateFigures in cheap-growth.server.ts.
//
// THE HOST. api.nasdaq.com publishes no request allowance. What is evidenced here is the rate this reader has
// already been using without a refusal: one company at a time, that company's two pages asked together, and a
// 300 ms pause before the next company. That request rate is NOT raised. What is raised is how long a pass keeps
// reading at that same rate, and the ceiling on companies a pass, which the old 30-second share (also spent on the
// SEC cross-check that runs first) reached long before the backlog was through.

/** How long one collector pass may spend reading company figures, once the SEC cross-check before it has finished. */
export const FIGURES_PASS_MS = 60_000;
/** At most this many companies' figures a pass, whatever the time allows. */
export const FIGURES_PER_PASS = 80;
/** The old ceilings, kept so the page and the tests can state the change. */
export const OLD_FIGURES_PASS_MS = 30_000;
export const OLD_FIGURES_PER_PASS = 40;
/** While a session is waiting to be written, the figures get this share of their time and the session the rest plus its own. */
export const SESSION_OWN_MS = 15_000;
/** The collector runs at most this often (runIfDue in ledger.server.ts), when a pinger or an open page nudges it. */
export const COLLECTOR_EVERY_MIN = 15;

export type FigIndex = Map<string, { readAt: string; status: string; flows: boolean }>;

/**
 * The order companies are read in, before the "is it due" filter:
 *   1. the stocks the price rules flagged in the newest session (their notes are on the page now),
 *   2. companies never read that one of the site's lists names now,
 *   3. every other company never read,
 *   4. everything else, oldest read first.
 * `listed` is whatever the site's lists name now; a symbol outside the cheap group is ignored.
 */
export function figuresOrder(members: string[], priority: string[], listed: Iterable<string>, index: FigIndex): string[] {
  const inGroup = new Set(members);
  const onList = new Set([...listed].filter((s) => inGroup.has(s)));
  const unread = members.filter((s) => !index.has(s));
  const oldest = [...members].sort((a, b) => (index.get(a)?.readAt ?? "").localeCompare(index.get(b)?.readAt ?? ""));
  return [...new Set([...priority.filter((s) => inGroup.has(s)), ...unread.filter((s) => onList.has(s)), ...unread, ...oldest])];
}

export type FinishEstimate = {
  /** Companies in the group never read. */
  unread: number;
  /** Companies read in the window the pace is measured over, and that window in hours. null when nothing was read in it. */
  readInWindow: number;
  windowHours: number;
  perHour: number | null;
  /** When the last unread company is expected to be read at that pace. null when there is no pace to go on, or nothing is left. */
  finishAt: string | null;
  /** The host refused, so nothing is read until a person clears it. */
  stopped: boolean;
};

/**
 * When the unread companies will all have been read, from the pace actually kept: the companies read in the last
 * `windowHours` (or since the first read, when that is more recent). A measured pace, not a promise: it moves with
 * how often the collector is nudged and how fast the host answers.
 */
export function finishEstimate(readAts: Array<string | number>, unread: number, now: number, stopped: boolean, windowHours = 6): FinishEstimate {
  const times = readAts.map((t) => (typeof t === "number" ? t : Date.parse(t))).filter((t) => Number.isFinite(t) && t <= now);
  const from = now - windowHours * 3600_000;
  const recent = times.filter((t) => t >= from);
  const first = times.length ? Math.min(...times) : NaN;
  // A reader that only started inside the window is measured from its first read, but never over less than a quarter hour.
  const span = Math.max(0.25, Number.isFinite(first) && first > from ? (now - first) / 3600_000 : windowHours);
  const perHour = recent.length ? recent.length / span : null;
  const finishAt = !stopped && unread > 0 && perHour ? new Date(now + (unread / perHour) * 3600_000).toISOString() : null;
  return { unread, readInWindow: recent.length, windowHours: Math.round(span * 10) / 10, perHour: perHour == null ? null : Math.round(perHour * 10) / 10, finishAt, stopped };
}

/** The sentence the page shows after its coverage counts. Never a bare date: it says what the estimate rests on. */
export function finishSentence(e: FinishEstimate, now: number): string {
  if (e.unread <= 0) return "Every company in the group has been read at least once.";
  if (e.stopped) return `The source refused this server, so the ${e.unread.toLocaleString("en-US")} unread companies wait until someone has checked; no finish time can be given.`;
  if (!e.finishAt || !e.perHour) return `No company was read in the last ${e.windowHours} hours, so no finish time can be given yet.`;
  const hours = (Date.parse(e.finishAt) - now) / 3600_000;
  const when = hours < 1.5 ? "within about an hour" : hours < 36 ? `in about ${Math.round(hours)} hours` : `in about ${Math.round(hours / 24)} days`;
  const day = new Date(e.finishAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", timeZone: "America/New_York" });
  return `At the pace of the last ${e.windowHours} hours (${e.readInWindow.toLocaleString("en-US")} read, about ${e.perHour.toLocaleString("en-US")} an hour) the ${e.unread.toLocaleString("en-US")} unread are expected to be done ${when}, around ${day} New York time. That is an estimate from the measured pace, not a promise.`;
}

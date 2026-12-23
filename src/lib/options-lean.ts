// Options lean: for one stock, how its options traded on the latest stored day (calls against puts), against its own
// recent sessions, in plain words; and what the site's tests say about whether that lean predicts anything. Pure: no
// network, no database (the reader is src/lib/options-lean.server.ts).
//
// The owner's view: leaning calls is positive, leaning puts is negative. Here it is shown as CONTEXT, labelled with
// its test status. No score, pick, flag or portfolio on the site uses it unless a registered test has passed and a
// new rule version has been registered for it (research/register.json 2026-12-05-options-lean-history, "models").
//
// Data: OCC's daily volume per underlying, stored by the collector (estimates kind "options-day", one row per
// session; src/lib/options-activity.server.ts). Standard products only; contracts, not shares. OCC does not say who
// bought, or whether a trade opened or closed a position.
import { correctionSentence } from "./sig1/correction.ts";
import { OPTIONS_RULE } from "./options-activity.ts";
import { signedFixed } from "./signed-text.ts";

/** Below this many contracts on a day the lean is not stated (the history test's own floor for counting a stock). */
export const LEAN_MIN_CONTRACTS = 100;
/**
 * Call share at or above this: "leans calls"; at or below LEANS_PUTS_AT: "leans puts"; otherwise "even". The site's
 * existing lines (OPTIONS_RULE in options-activity.ts, used by the Options tab and the Under $10 context row), so the
 * same day reads the same everywhere.
 */
export const LEANS_CALLS_AT = OPTIONS_RULE.callHeavy;
export const LEANS_PUTS_AT = OPTIONS_RULE.putHeavy;
/** Sessions in the stock's own average, and the fewest with trading needed to state it. */
export const USUAL_SESSIONS = 20;
export const USUAL_MIN = 10;
/** A day at least this far (in call share) from the stock's own average is called out against its usual. */
export const USUAL_GAP = 0.1;

export type LeanWord = "leans calls" | "leans puts" | "even" | "too few contracts" | "no options record";

/** One stored session for one stock: call and put contracts, or null when the stock had no standard options traded. */
export type LeanDay = { day: string; calls: number; puts: number } | { day: string; calls: null; puts: null };

export type OptionsLean = {
  symbol: string;
  /** The latest stored session (the collector's newest OCC day), or null when nothing is stored. */
  day: string | null;
  calls: number | null;
  puts: number | null;
  /** calls / (calls + puts) on `day`; null when no contracts or fewer than LEAN_MIN_CONTRACTS. */
  callShare: number | null;
  word: LeanWord;
  /** The mean call share over the prior up to USUAL_SESSIONS stored sessions with at least LEAN_MIN_CONTRACTS. */
  usualShare: number | null;
  usualSessions: number;
  /** Against its usual: "more calls than usual", "more puts than usual", "about usual", or null. */
  againstUsual: "more calls than usual" | "more puts than usual" | "about usual" | null;
};

export const shareOf = (calls: number | null, puts: number | null): number | null => {
  if (calls == null || puts == null) return null;
  const t = calls + puts;
  return t >= LEAN_MIN_CONTRACTS ? calls / t : null;
};

export function leanWord(callShare: number | null, total: number | null): LeanWord {
  if (total == null) return "no options record";
  if (callShare == null) return "too few contracts";
  if (callShare >= LEANS_CALLS_AT) return "leans calls";
  if (callShare <= LEANS_PUTS_AT) return "leans puts";
  return "even";
}

/** `days` oldest first; the last one is the latest stored session (whether or not this stock traded on it). */
export function leanFrom(symbol: string, days: LeanDay[]): OptionsLean {
  const last = days[days.length - 1];
  if (!last) return { symbol, day: null, calls: null, puts: null, callShare: null, word: "no options record", usualShare: null, usualSessions: 0, againstUsual: null };
  const total = last.calls == null ? null : last.calls + last.puts;
  const callShare = shareOf(last.calls, last.puts);
  const prior = days
    .slice(0, -1)
    .slice(-USUAL_SESSIONS)
    .map((d) => shareOf(d.calls, d.puts))
    .filter((x): x is number => x != null);
  const usualShare = prior.length >= USUAL_MIN ? prior.reduce((a, b) => a + b, 0) / prior.length : null;
  const againstUsual = callShare == null || usualShare == null ? null : callShare - usualShare >= USUAL_GAP ? "more calls than usual" : usualShare - callShare >= USUAL_GAP ? "more puts than usual" : "about usual";
  return { symbol, day: last.day, calls: last.calls, puts: last.puts, callShare, word: leanWord(callShare, total), usualShare, usualSessions: prior.length, againstUsual };
}

// ------------------------------------------------------------------ what the tests say

/** The fields read from src/lib/options-lean-results.ts (the history test). */
export type LeanHistoryRead = {
  registerId: string;
  from: string | null;
  to: string | null;
  counted: number;
  void: boolean;
  tooFew: boolean;
  cells: Array<{ id: string; arm: "calls" | "puts"; horizon: number; label: string; verdict: string; pass: boolean; usable: boolean; whole: { mean: number | null; t: number | null } }>;
  siteSentence: string;
} | null;

/** The two option signals the published-signal test scored (src/lib/short-signal-results.ts). */
export type ShortSignalRead = Array<{ id: string; what: string; verdict: string; from: string; to: string; firstGap: number | null; firstT: number | null; secondGap: number | null; secondT: number | null }>;

/** The forward test of unusual one-sided days (2026-12-02-options-unusual-forward): its arms' status words. */
export type UnusualForwardRead = Array<{ arm: "call" | "put"; status: string; graded: number }> | null;

export type LeanEvidence = {
  /** One plain sentence for every place the lean is shown. */
  status: string;
  /** Whether any registered test lets the lean count as a signal, per direction. Drives colour: no pass, no colour. */
  callsPassed: boolean;
  putsPassed: boolean;
  history: LeanHistoryRead;
  published: ShortSignalRead;
  forward: UnusualForwardRead;
};

const pct2 = (x: number | null) => (x == null || !Number.isFinite(x) ? "–" : `${signedFixed(x * 100, 2)}%`);

export function leanEvidence(history: LeanHistoryRead, published: ShortSignalRead, forward: UnusualForwardRead): LeanEvidence {
  const usable = (arm: "calls" | "puts") => !!history && !history.void && !history.tooFew && history.cells.some((c) => c.arm === arm && c.usable);
  const callsPassed = usable("calls");
  const putsPassed = usable("puts");
  const pub = published.length
    ? `Two published option signals scored here on complete data since ${published[0].from.slice(0, 4)} (${published.map((p) => p.id).join(", ")}): ${published.map((p) => p.verdict).every((v) => v === "no edge seen") ? "no edge seen" : published.map((p) => `${p.id} ${p.verdict}`).join(", ")}.`
    : "";
  // sig1: the stored sentence says a cell "cleared the bar"; that cell failed after costs (usable false) and the entry
  // does not survive the whole-register correction, so the line says both rather than reading as a pass.
  const unusable = history ? history.cells.filter((c) => c.pass && !c.usable) : [];
  const hist = history
    ? `${history.siteSentence}${unusable.length ? ` ${unusable.length === 1 ? "That cell did" : "Those cells did"} not hold after trading costs, so ${unusable.length === 1 ? "it is" : "they are"} not usable.${correctionSentence(history.registerId)}` : ""}`
    : "The two-year history test of options lean has not been run yet.";
  const fwd = forward && forward.length ? ` The forward test of unusual one-sided days is ${forward.every((a) => a.status === "collecting") ? "still collecting" : forward.map((a) => `${a.arm}s: ${a.status.toLowerCase()}`).join(", ")}.` : "";
  return { status: `${hist} ${pub}${fwd}`.replace(/\s+/g, " ").trim(), callsPassed, putsPassed, history, published, forward };
}

/** The badge's tone: coloured only in a direction a registered test passed; otherwise muted. */
export function leanTone(lean: Pick<OptionsLean, "word">, ev: Pick<LeanEvidence, "callsPassed" | "putsPassed">): "up" | "down" | "muted" {
  if (lean.word === "leans calls" && ev.callsPassed) return "up";
  if (lean.word === "leans puts" && ev.putsPassed) return "down";
  return "muted";
}

/** Short text for a list row: "Calls 72%" / "Puts 64%" / "Even 51%" / "–". */
export function badgeText(lean: Pick<OptionsLean, "word" | "callShare">): string {
  if (lean.callShare == null) return "–";
  const p = Math.round(lean.callShare * 100);
  if (lean.word === "leans calls") return `Calls ${p}%`;
  if (lean.word === "leans puts") return `Puts ${100 - p}%`;
  return `Even ${p}% calls`;
}

export const describeGap = pct2;

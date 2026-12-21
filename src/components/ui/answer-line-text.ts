// The words of the shared answer line (owner 2026-12-07: lead with up or down and how far to trust it, in plain words).
// Pure and display only: it maps a direction and a test state to words; it never decides either.

/** Which way a reading points. "none" is the honest default: no tested reading points either way. */
export type AnswerLean = "up" | "down" | "none";
/** How far to trust it, in the site's three words (the same states as buying-windows.ts and explosive-v3-plain.ts). */
export type AnswerTrust = "passed" | "no edge" | "untested";

export const LEAN_WORDS: Record<AnswerLean, string> = { up: "Up", down: "Down", none: "No clear lean" };
/** A shape beside each direction word, so the direction never rests on colour alone. */
export const LEAN_MARKS: Record<AnswerLean, string> = { up: "▲", down: "▼", none: "–" };
// Plain reading (stage B, 2026-12-13): the badge uses the site's fixed trust phrases (src/lib/plain/trust.ts), so one
// state reads the same on every tab. The line beside the badge says what was tested.
export const TRUST_BADGE: Record<AnswerTrust, string> = { passed: "Tested and passed", "no edge": "Tested, did not pass", untested: "Not tested yet" };
export const TRUST_TITLE: Record<AnswerTrust, string> = {
  passed: "A test written down before its data was looked at found this on past data. Past results do not promise future ones.",
  "no edge": "A registered test looked and found no edge after costs: this cannot tell you which way the price goes.",
  untested: "No registered test has decided this yet. Shown as context only; it says nothing about which way the price goes.",
};

/**
 * The direction a line may show. A direction is only shown when its test passed: anything else reads "No clear
 * lean", whatever the caller asked for, so the line can never imply a call the tests do not support.
 */
export function shownLean(lean: AnswerLean, trust: AnswerTrust): AnswerLean {
  return trust === "passed" ? lean : "none";
}

/** "Source: X · as of Y", with "–" for whichever is missing. */
export function sourceLine(source: string | null | undefined, asOf: string | null | undefined): string {
  const s = source && source.trim() ? source.trim() : "–";
  const a = asOf && asOf.trim() ? asOf.trim() : "–";
  return `Source: ${s} · as of ${a}`;
}

/**
 * fresh1 (2026-12-21): the session a close-built answer line names, from its as-of words ("the 2026-12-18 close"), so
 * the line carries the session chip (SessionAsOf: amber a session behind) instead of plain words. Null otherwise.
 */
export function sessionDayOf(asOf: string | null | undefined): string | null {
  const m = /\b(\d{4}-\d{2}-\d{2}) close\b/.exec(String(asOf ?? ""));
  return m ? m[1] : null;
}

/** The site's other trust spellings ("Tested: no edge", "tested, no edge", "no-edge") read as one of the three states. */
export function trustFrom(word: string | null | undefined): AnswerTrust {
  const w = String(word ?? "").toLowerCase();
  if (/no[ -]?edge|did not pass|failed|no edge/.test(w)) return "no edge";
  if (/^pass|passed/.test(w)) return "passed";
  return "untested";
}

/** An up/down number marked with ▲ or ▼ (and nothing for zero or missing), so colour is never the only signal. */
export function arrowOf(x: number | null | undefined): string {
  if (x == null || !Number.isFinite(x) || x === 0) return "";
  return x > 0 ? "▲" : "▼";
}

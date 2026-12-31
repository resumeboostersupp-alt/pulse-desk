// How much to trust a reading, in one of a fixed set of phrases. Every tab goes through here, so the twelve
// spellings the pages used ("did not pass", "failed its test", "no edge", "No edge on history", "Untested", "context,
// not a call", "passed on history", ...) come out as the same seven phrases. Two rules that are never broken:
//   1. Nothing is upgraded. An unknown word reads "Not tested yet"; "passed in part" never reads "passed".
//   2. "Passed" always names WHAT passed in the same phrase, because a pass for the size of a move was being read as
//      a pass for its direction (audit finding 3).
// Pure. The ledger's one comparison (verdictState) decides the state; this file only words it.
import { verdictState, type VerdictState } from "../test-ledger.ts";
import { TRUST_SET } from "./config.ts";

export type TrustKind = "passed" | "passed-past" | "part" | "failed" | "untested" | "too-few" | "void";
export const TRUST_KINDS: readonly TrustKind[] = ["passed", "passed-past", "part", "failed", "untested", "too-few", "void"];

export type TrustTone = "up" | "accent" | "down" | "muted";
type Words = { phrase: string; line: string; tone: TrustTone; mark: string };

/** The fixed phrases. `line` is the one sentence under the phrase. */
export const TRUST_WORDS: Record<TrustKind, Words> = {
  passed: { phrase: "Tested and passed", line: "It met the rule written down before the test, on past data and on the live record.", tone: "up", mark: "✓" },
  "passed-past": { phrase: "Tested and passed on past data; live check still running", line: "It met its rule on past data. The live record, written before each outcome, is not judged yet.", tone: "up", mark: "✓…" },
  part: { phrase: "Tested, passed in part", line: "Some parts of the test passed and others did not. Read which before leaning on it.", tone: "accent", mark: "◐" },
  failed: { phrase: "Tested, did not pass: treat as a description only", line: "It did no better than chance or the plain average in its test. It describes; it does not predict.", tone: "down", mark: "✕" },
  untested: { phrase: "Not tested yet", line: "No test has an outcome yet. Shown as context, not as a signal.", tone: "muted", mark: "○" },
  "too-few": { phrase: "Too little data", line: "There are too few results to judge either way.", tone: "muted", mark: "…" },
  void: { phrase: "Test could not be judged", line: "The test's own check of its method failed, or it was withdrawn, so it decided nothing.", tone: "muted", mark: "–" },
};

const FOUR: Record<TrustKind, TrustKind> = { passed: "passed", "passed-past": "passed", part: "passed", failed: "failed", untested: "untested", "too-few": "too-few", void: "untested" };

/** The kind for a ledger state. `liveOpen`: the history test passed but its forward record is not judged yet. */
export function trustKindOfState(state: VerdictState, liveOpen = false): TrustKind {
  switch (state) {
    case "pass": return liveOpen ? "passed-past" : "passed";
    case "part": return "part";
    case "fail": return "failed";
    case "too few": return "too-few";
    case "void": return "void";
    case "closed":
    case "record":
    case "open": return "untested";
  }
}

/** The kind for a ledger verdict word ("passed", "did not pass", "running", ...). Anything else: not tested yet. */
export const trustKindOfVerdict = (verdict: unknown, liveOpen = false): TrustKind => trustKindOfState(verdictState(verdict), liveOpen);

/**
 * The kind for a label a page already prints, for cards that hold only their chip's text. Order matters: the
 * failing and partial readings are looked for first, so a label that says both ("passed in part", "did not pass ...
 * the range passed") is never read as a clean pass.
 */
export function trustKindOfLabel(label: string | null | undefined): TrustKind {
  const s = (label ?? "").toLowerCase();
  if (!s.trim()) return "untested";
  if (/\bvoid\b|withdrawn|could not be judged/.test(s)) return "void";
  if (/too few|too early|too little|not enough/.test(s)) return "too-few";
  if (/in part|partly/.test(s)) return "part";
  if (/did not pass|not pass|failed|no edge|does not pass|not repeated|loses|lost to/.test(s)) return "failed";
  if (/untested|not (yet )?tested|not yet scored|not yet run|running|context|pending$|descriptive/.test(s) && !/pass/.test(s)) return "untested";
  if (/pass/.test(s)) return /history|past data|live check|pending|forward/.test(s) ? "passed-past" : "passed";
  return "untested";
}

export type Trust = {
  kind: TrustKind;
  /** The fixed phrase, with what passed named inside it for the passing kinds. */
  phrase: string;
  /** One sentence on what that means. */
  line: string;
  tone: TrustTone;
  mark: string;
  /** The registered test, when the card knows it: the phrase links to its record. */
  testId: string | null;
};

export type TrustOpts = {
  /** WHAT was tested, as "for the size of the move, not the direction". Shown inside every passing phrase. */
  what: string;
  /** For "passed in part": which part did not pass. */
  not?: string | null;
  /** A card's own extra sentence (its record), put after the fixed line. */
  record?: string | null;
  testId?: string | null;
};

/** The words for a kind. A passing kind without `what` says so plainly instead of reading as a pass for everything. */
export function trustFor(kind: TrustKind, opts: TrustOpts): Trust {
  const shown = TRUST_SET === "four" ? FOUR[kind] : kind;
  const w = TRUST_WORDS[shown];
  const what = opts.what.trim();
  let phrase = w.phrase;
  let line = w.line;
  if (kind === "passed" || kind === "passed-past") {
    const subject = what || "for what its test states: open the record";
    phrase = kind === "passed" ? `Tested and passed ${subject}` : TRUST_SET === "four" ? `Tested and passed ${subject}` : `Tested and passed on past data ${subject}; live check still running`;
    if (TRUST_SET === "four" && kind === "passed-past") line = TRUST_WORDS["passed-past"].line;
  } else if (kind === "part") {
    phrase = TRUST_SET === "four" ? `Tested and passed in part only${what ? ` (${what})` : ""}` : `${w.phrase}${what ? `: passed ${what}` : ""}`;
    if (opts.not) line = `What did not pass: ${opts.not.trim().replace(/\.$/, "")}.`;
    else if (TRUST_SET === "four") line = TRUST_WORDS.part.line;
  } else if (kind === "void" && TRUST_SET === "four") {
    line = TRUST_WORDS.void.line;
  }
  if (opts.record) line = `${line} ${opts.record.trim()}`;
  return { kind, phrase, line, tone: w.tone, mark: w.mark, testId: opts.testId ?? null };
}

/** From a ledger verdict. */
export const trustOfVerdict = (verdict: unknown, opts: TrustOpts & { liveOpen?: boolean }): Trust => trustFor(trustKindOfVerdict(verdict, opts.liveOpen), opts);
/** From a chip label a card already prints. */
export const trustOfLabel = (label: string | null | undefined, opts: TrustOpts): Trust => trustFor(trustKindOfLabel(label), opts);

/**
 * The short badge for a list's record state ("passed", "no edge", "too few", "too few to tell", anything else), in
 * the fixed phrases' leading words. For badges that sit beside a line saying what was tested. Never upgrades.
 */
export function trustBadgeOfState(state: string | null | undefined): string {
  const s = (state ?? "").toLowerCase().trim();
  return s === "passed" ? "Tested and passed" : s === "no edge" ? "Tested, did not pass" : s === "too few" || s === "too few to tell" ? "Too little data" : "Not tested yet";
}

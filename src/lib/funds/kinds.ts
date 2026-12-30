// fund1 (2026-12-30-fund1-what-funds-hold, "kinds"): what kind of manager files a report, from its own filings alone, and
// whether the rule that says so is good enough. The bars are the entry's, fixed before one manager was read. The rule below
// is version 0: a DRAFT written before a filing was seen, so that the program runs from end to end. It is not judged and
// nothing it says is shown: shownKind() answers "unclear" until a later version has passed. Pure.
import { lowEnd } from "../cause/sort-judge.ts";

export const KINDS = ["hedge-fund-like", "index house", "bank or broker", "adviser to private clients", "pension or endowment", "insurer", "company or family", "unclear"] as const;
export type Kind = (typeof KINDS)[number];
export const KIND_VERSION = 0;
/** The kinds that passed, with the version that did. Empty until round 2's judging. */
export const PASSED: { version: number; kinds: readonly Kind[] } = { version: 0, kinds: [] };
/** stocks: positions in shares; top10: share of the ten largest; options: puts and calls beside shares, by money; funds: share of value in exchange-traded funds; turnover: moves.ts, null without an earlier quarter; money: dollars; others: managers it reports for. */
export type Features = { name: string; stocks: number; top10: number | null; options: number | null; funds: number | null; turnover: number | null; money: number | null; others: number };

const has = (name: string, words: RegExp) => words.test(name.toUpperCase());
export function kindOf(f: Features): Kind {
  if (has(f.name, /\b(PENSION|RETIREMENT|TEACHERS|SUPERANNUATION|ENDOWMENT|UNIVERSITY|FOUNDATION)\b/)) return "pension or endowment";
  if (has(f.name, /\b(INSURANCE|ASSURANCE|REINSURANCE|LIFE INS)\b/)) return "insurer";
  if (has(f.name, /\b(BANK|BANCORP|BANCSHARES|TRUST CO|TRUST COMPANY|SECURITIES|BROKERAGE|N\.?A\.?)(\s|$|,)/)) return "bank or broker";
  if (f.stocks >= 2000 && f.turnover != null && f.turnover <= 0.05) return "index house";
  if ((f.funds ?? 0) >= 0.25 || has(f.name, /\b(WEALTH|FINANCIAL (PLANNING|ADVISORS?|SERVICES)|PRIVATE CLIENT|FAMILY WEALTH)\b/)) return "adviser to private clients";
  if (f.stocks <= 5 && (f.top10 ?? 0) > 0.99 && (f.turnover ?? 1) <= 0.02) return "company or family";
  if ((f.funds ?? 1) < 0.1 && ((f.turnover ?? 0) >= 0.2 || (f.options ?? 0) >= 0.1) && ((f.top10 ?? 0) >= 0.4 || (f.turnover ?? 0) >= 0.4)) return "hedge-fund-like";
  return "unclear";
}
/** The only way to a page: a kind the rule in use has passed for, else "unclear". */
export const shownKind = (f: Features): Kind => { const k = kindOf(f); return PASSED.version === KIND_VERSION && PASSED.kinds.includes(k) ? k : "unclear"; };

export const BARS = { least: 10, right: 0.85, rightHedge: 0.9, low: 0.7, found: 0.5, learn: 300, aside: 300, twice: 60, twiceAgree: 48, more: 40 } as const;
export const RESTS_ON = ["name", "holdings", "known firm"] as const;
export type Label = { cik: string; kind: Kind; on: (typeof RESTS_ON)[number] };
export type Verdict = "passed" | "did not pass" | "too few to tell";
export type KindLine = { kind: Kind; labelled: number; sorted: number; right: number; share: number | null; low: number | null; found: number | null; verdict: Verdict | null };
export function judgeKinds(labels: readonly Label[], said: ReadonlyMap<string, Kind>) {
  const rows = labels.map((l) => { const s = said.get(l.cik); if (!s) throw new Error(`no answer of the rule for ${l.cik}`); return { l, s }; });
  const kinds: KindLine[] = KINDS.map((kind) => {
    const labelled = rows.filter((r) => r.l.kind === kind).length, mine = rows.filter((r) => r.s === kind), right = mine.filter((r) => r.l.kind === kind).length;
    const share = mine.length ? right / mine.length : null, low = mine.length ? lowEnd(right, mine.length) : null, found = labelled ? right / labelled : null, need = kind === "hedge-fund-like" ? BARS.rightHedge : BARS.right;
    const verdict = kind === "unclear" ? null : mine.length < BARS.least && labelled < BARS.least ? "too few to tell" : mine.length >= BARS.least && share! >= need && low! >= BARS.low && found != null && found >= BARS.found ? "passed" : "did not pass";
    return { kind, labelled, sorted: mine.length, right, share, low, found, verdict };
  });
  return { managers: rows.length, agree: rows.filter((r) => r.l.kind === r.s).length, unclear: rows.filter((r) => r.s === "unclear").length, kinds };
}
export function sameTwice(one: readonly Label[], two: readonly Label[]) {
  const by = new Map(one.map((x) => [x.cik, x.kind])), both = two.filter((x) => by.has(x.cik)), agree = both.filter((x) => by.get(x.cik) === x.kind).length;
  return { managers: both.length, agree, clear: both.length >= BARS.twice && agree >= BARS.twiceAgree };
}

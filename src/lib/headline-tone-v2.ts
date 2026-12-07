// Headline tone, version 2 (owner 2026-12-07 sentiment upgrade). Pure; shared by the sentiment card and any other
// reader of headlines (the cheap-growth record keeps the frozen v1 lists of src/lib/cheap-growth.ts; this file never
// changes them). Untested: the forward record 2026-12-07-headline-tone-v2-forward decides whether it reads better.
//
// THE WORD LIST is the site's own, written for company headlines and documented here (no licensed lexicon is used:
// Loughran-McDonald is free for academic use only). Each entry carries a weight: 2 for words that nearly always mean
// a company's business got better or worse (beats, misses, bankruptcy), 1 for words that usually do. Phrases are
// matched before single words, and a word inside a matched phrase is not counted again.
//
// NEGATION: a cue ("not", "no", "never", "without", "fails to", "failed to", "unable to", "denies", "rejects",
// "won't", "isn't" ...) flips the sign of the next scored term within three words ("not profitable" reads bad;
// "fails to beat" reads bad; "no recall" reads good). "No" before a noun phrase flips only words, never a phrase that
// itself begins with a negation.
//
// HEADLINE SCORE: the weighted sum, clipped to -3..+3, so one long headline cannot outweigh many. STOCK TONE: the mean
// headline score over distinct headlines in the window (syndicated copies — the same title after dropping the outlet
// suffix, case and punctuation — count once).
import type { NewsItem } from "./cheap-growth.ts";

export const TONE_V2_ID = "2026-12-07-headline-tone-v2-forward";
export const TONE_V2_VERSION = "v2.0 (2026-12-07)";

/** [term, weight]: positive weights read good for the company, negative bad. Lower-case, letters, digits, spaces. */
export const TONE_V2_TERMS: ReadonlyArray<readonly [string, number]> = Object.freeze([
  // results against expectations
  ["beats estimates", 2], ["beat estimates", 2], ["tops estimates", 2], ["beats expectations", 2], ["tops expectations", 2], ["above expectations", 2], ["better than expected", 2],
  ["misses estimates", -2], ["missed estimates", -2], ["misses expectations", -2], ["below expectations", -2], ["worse than expected", -2], ["falls short", -2],
  ["beats", 1], ["beat", 1], ["tops", 1], ["misses", -2], ["missed", -2],
  // guidance and outlook
  ["raises guidance", 2], ["raised guidance", 2], ["raises outlook", 2], ["raises forecast", 2], ["boosts outlook", 2], ["lifts forecast", 2], ["raises full year", 2],
  ["cuts guidance", -2], ["lowers guidance", -2], ["cuts outlook", -2], ["lowers outlook", -2], ["cuts forecast", -2], ["lowers forecast", -2], ["slashes", -2], ["withdraws guidance", -2],
  ["profit warning", -2], ["warns", -1],
  // growth and demand
  ["record revenue", 2], ["record sales", 2], ["record profit", 2], ["record high", 1], ["all time high", 1],
  ["growth", 1], ["grows", 1], ["surges", 1], ["soars", 1], ["jumps", 1], ["rallies", 1], ["climbs", 1], ["gains", 1], ["rises", 1], ["strong demand", 2], ["robust", 1], ["strong", 1], ["accelerates", 1], ["expands", 1], ["expansion", 1],
  ["plunges", -1], ["tumbles", -1], ["sinks", -1], ["slumps", -1], ["falls", -1], ["drops", -1], ["slides", -1], ["declines", -1], ["decline", -1], ["weak", -1], ["weaker", -1], ["slowdown", -1], ["slows", -1], ["shrinks", -1], ["contraction", -1],
  // ratings and targets
  ["upgrade", 1], ["upgrades", 1], ["upgraded", 1], ["raises price target", 1], ["price target raised", 1], ["outperform", 1], ["overweight", 1], ["buy rating", 1],
  ["downgrade", -1], ["downgrades", -1], ["downgraded", -1], ["cuts price target", -1], ["price target cut", -1], ["underperform", -1], ["underweight", -1], ["sell rating", -1],
  // deals, products, approvals
  ["approval", 1], ["approved", 1], ["approves", 1], ["clearance", 1], ["wins contract", 2], ["awarded", 1], ["partnership", 1], ["launches", 1], ["breakthrough", 1], ["milestone", 1], ["buyback", 1], ["share repurchase", 1], ["dividend increase", 2], ["raises dividend", 2], ["acquire", 1], ["to be acquired", 1], ["takeover bid", 1],
  ["profitable", 1], ["profit", 1], ["turnaround", 1], ["beat and raise", 2],
  // trouble
  ["bankruptcy", -2], ["chapter 11", -2], ["default", -2], ["delisting", -2], ["going concern", -2], ["fraud", -2], ["investigation", -1], ["probe", -1], ["subpoena", -1], ["lawsuit", -1], ["sued", -1], ["class action", -1], ["recall", -1], ["layoffs", -1], ["job cuts", -1], ["restructuring", -1], ["resigns", -1], ["steps down", -1], ["halted", -1], ["halts", -1],
  ["loss", -1], ["losses", -1], ["net loss", -1], ["wider loss", -2], ["narrower loss", 1], ["dilution", -1], ["offering", -1], ["secondary offering", -1], ["rejected", -1], ["rejects", -1], ["crl", -2], ["complete response letter", -2], ["fails", -1], ["failed", -1], ["failure", -1], ["shortfall", -1], ["cut dividend", -2], ["suspends dividend", -2], ["writedown", -1], ["impairment", -1], ["delay", -1], ["delays", -1], ["delayed", -1],
]);

/** Cues that flip the next scored term within NEG_REACH words. Multi-word cues are matched as phrases. */
export const NEGATION_CUES: readonly string[] = Object.freeze(["not", "no", "never", "without", "fails to", "failed to", "fail to", "unable to", "denies", "deny", "denied", "won t", "isn t", "wasn t", "doesn t", "didn t", "cannot", "can t", "nor", "lacks", "avoids", "avoid", "averts", "rules out"]);
export const NEG_REACH = 3;
export const CLIP = 3;

/** Lower-case, apostrophes to spaces, everything not a letter or digit to a space, single spaces, padded. */
export const normalTitle = (s: string) => ` ${s.toLowerCase().replace(/['’]/g, " ").replace(/[^a-z0-9]+/g, " ").trim()} `;

export type ToneMatch = { term: string; weight: number; negated: boolean };
export type HeadlineTone = { score: number; matches: ToneMatch[] };

const TERMS_BY_LEN = [...TONE_V2_TERMS].sort((a, b) => b[0].split(" ").length - a[0].split(" ").length || b[0].length - a[0].length);
const CUES_BY_LEN = [...NEGATION_CUES].sort((a, b) => b.split(" ").length - a.split(" ").length);

/** One headline's score and the terms behind it (in headline order). */
export function headlineToneV2(title: string): HeadlineTone {
  const words = normalTitle(title).trim().split(" ").filter(Boolean);
  const used = new Array<boolean>(words.length).fill(false);
  // Negation cue positions (index of the cue's last word).
  const cueEnds: number[] = [];
  for (let i = 0; i < words.length; i++) {
    for (const cue of CUES_BY_LEN) {
      const parts = cue.split(" ");
      if (parts.every((p, k) => words[i + k] === p)) {
        cueEnds.push(i + parts.length - 1);
        for (let k = 0; k < parts.length; k++) used[i + k] = true;
        i += parts.length - 1;
        break;
      }
    }
  }
  const found: Array<{ at: number; term: string; weight: number }> = [];
  for (const [term, weight] of TERMS_BY_LEN) {
    const parts = term.split(" ");
    for (let i = 0; i + parts.length <= words.length; i++) {
      if (parts.every((p, k) => words[i + k] === p && !used[i + k])) {
        found.push({ at: i, term, weight });
        for (let k = 0; k < parts.length; k++) used[i + k] = true;
      }
    }
  }
  found.sort((a, b) => a.at - b.at);
  const consumed = new Set<number>();
  const matches: ToneMatch[] = found.map((f) => {
    const cue = cueEnds.find((c) => c < f.at && f.at - c <= NEG_REACH && !consumed.has(c));
    if (cue != null) consumed.add(cue);
    return { term: f.term, weight: cue != null ? -f.weight : f.weight, negated: cue != null };
  });
  const raw = matches.reduce((a, m) => a + m.weight, 0);
  return { score: Math.max(-CLIP, Math.min(CLIP, raw)), matches };
}

/** The key two syndicated copies share: the title without a trailing " - Outlet" / " | Outlet", normalised. */
export function syndicationKey(title: string): string {
  const cut = title.replace(/\s+[-–—|]\s+[^-–—|]{2,40}$/, "");
  return normalTitle(cut).trim();
}

/** Headlines in the `days` before `at` (an ISO time), syndicated copies removed (the earliest copy kept). */
export function distinctHeadlines(items: readonly NewsItem[], at: string, days = 14): NewsItem[] {
  const end = Date.parse(at);
  const start = end - days * 86400_000;
  const seen = new Set<string>();
  const out: NewsItem[] = [];
  for (const i of [...items].sort((a, b) => Date.parse(a.date) - Date.parse(b.date))) {
    const t = Date.parse(i.date);
    if (!(t > start && t <= end)) continue;
    const k = syndicationKey(i.title);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(i);
  }
  return out;
}

export type ToneV2 = { count: number; duplicates: number; mean: number | null; good: number; bad: number; label: "leaning good" | "mixed" | "leaning bad" | "–"; headlines: Array<NewsItem & HeadlineTone> };
export const TONE_V2_MIN = 3;
/** A mean headline score at or above this leans good; at or below its negative leans bad. Display only. */
export const TONE_V2_LEAN = 0.34;

/** A stock's tone v2 over the window: mean of distinct headlines' scores, with each headline and its matched terms. */
export function toneV2(items: readonly NewsItem[], at: string, days = 14): ToneV2 {
  const end = Date.parse(at);
  const inWindow = items.filter((i) => {
    const t = Date.parse(i.date);
    return t > end - days * 86400_000 && t <= end;
  }).length;
  const distinct = distinctHeadlines(items, at, days);
  const headlines = distinct.map((i) => ({ ...i, ...headlineToneV2(i.title) })).sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  const n = headlines.length;
  const mean = n ? headlines.reduce((a, h) => a + h.score, 0) / n : null;
  const label: ToneV2["label"] = n < TONE_V2_MIN || mean == null ? "–" : mean >= TONE_V2_LEAN ? "leaning good" : mean <= -TONE_V2_LEAN ? "leaning bad" : "mixed";
  return { count: n, duplicates: inWindow - n, mean, good: headlines.filter((h) => h.score > 0).length, bad: headlines.filter((h) => h.score < 0).length, label, headlines };
}

/** "+2 beats estimates, −1 not profitable (negated)" for a hover title. */
export function matchText(m: readonly ToneMatch[]): string {
  if (!m.length) return "No scored words.";
  return m.map((x) => `${x.weight > 0 ? "+" : "−"}${Math.abs(x.weight)} ${x.term}${x.negated ? " (negated)" : ""}`).join(", ");
}

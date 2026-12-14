// The MOOD of one bet outcome: what the matched coverage says about its Yes, as one plain line and a few signals
// (sentiment4, 2026-12-14). Pure; computed only from what the site knew at `now` (each story's first_seen), so the
// same function writes the forward record.
//
//   stance    per story toward this outcome: yes / no / neutral (the language model once it passes its registered
//             check, the rule reader until then: `source` says which)
//   window    tied to the question's horizon: a half-life of a quarter of the time left to close, between 6 hours and
//             7 days; stories older than three half-lives (at most 21 days) are not counted
//   novelty   copies of one story (the same headline words, Jaccard >= 0.6 on word pairs within 72 hours) count once,
//             the first seen standing for the rest
//   outlets   at most two stories from one outlet count (the newest stand)
//   weight    outlet tier (1: 1.0, 2: 0.7, 3: 0.4) x time decay; the official voice is not media and is left out
//   score     the weighted mean of +1 (yes), -1 (no), 0 (neutral), in [-1, 1]
//   buzz      stories first seen in the last 24 hours against the event's own usual day (mean of the 14 days before),
//             null until 3 earlier days exist
//   dispersion share of the minority among yes and no calls (0 = all one way, 0.5 = evenly split)
// The line counts plain stories, never the weights, so a reader can check it: "Recent coverage leans toward Yes: 7 of 9
// articles, 3 new today". Every line is "not tested yet" until a registered test passes.
export const MOOD_VERSION = 1;
export type MoodStance = "yes" | "no" | "neutral";
/**
 * firstSeen: when this site first saw the story linked (a story counts only from then: no look-ahead). published: the
 * story's own date when it is earlier; a story's AGE (decay, "new today", the window) runs from the earlier of the two,
 * which is known at firstSeen, so the record still cannot see the future.
 */
export type MoodStory = { newsId: string; title: string; outlet: string; tier: 1 | 2 | 3; firstSeen: number; published?: number | null; stance: MoodStance };
const bornOf = (s: MoodStory) => (s.published != null && Number.isFinite(s.published) && s.published < s.firstSeen ? s.published : s.firstSeen);
export type MoodWord = "leans yes" | "leans no" | "split" | "reporting" | "thin" | "none";
export type Mood = {
  v: 1;
  outcomeId: string | null;
  label: string;
  at: string;
  source: string;
  windowHours: number;
  n: number;
  yes: number;
  no: number;
  neutral: number;
  newToday: number;
  folded: number;
  capped: number;
  score: number | null;
  buzz: { today: number; usual: number; days: number; ratio: number | null } | null;
  dispersion: number | null;
  word: MoodWord;
  line: string;
  tested: false;
  /** The counted stories' ids, newest first, for the evidence list. */
  evidence: string[];
};

export const MOOD_RULE = Object.freeze({ minHalfLifeH: 6, maxHalfLifeH: 168, halfLives: 3, maxWindowH: 504, perOutlet: 2, thin: 3, leanBy: 2, foldJaccard: 0.6, foldHours: 72, usualDays: 14, usualMin: 3 });
const TIER_W: Record<1 | 2 | 3, number> = { 1: 1, 2: 0.7, 3: 0.4 };
const H = 3600_000;

/** The decay half-life in hours for a question closing at `closesAt` (ms, or null: the longest). */
export function halfLifeHours(closesAt: number | null, now: number): number {
  if (closesAt == null || !Number.isFinite(closesAt)) return MOOD_RULE.maxHalfLifeH;
  const left = Math.max(0, closesAt - now) / H / 4;
  return Math.min(MOOD_RULE.maxHalfLifeH, Math.max(MOOD_RULE.minHalfLifeH, left));
}

const pairs = (t: string): Set<string> => {
  const w = t.toLowerCase().replace(/[^a-z0-9$%]+/g, " ").trim().split(" ").filter(Boolean);
  const out = new Set<string>();
  for (let i = 0; i + 1 < w.length; i++) out.add(`${w[i]} ${w[i + 1]}`);
  if (w.length === 1) out.add(w[0]);
  return out;
};
export function jaccard(a: string, b: string): number {
  const x = pairs(a);
  const y = pairs(b);
  if (!x.size || !y.size) return 0;
  let both = 0;
  for (const k of x) if (y.has(k)) both++;
  return both / (x.size + y.size - both);
}

/** Copies folded: the first seen of each near-identical headline stands; returns the kept stories, oldest first, and how many were folded. */
export function foldCopies(stories: readonly MoodStory[]): { kept: MoodStory[]; folded: number } {
  const kept: MoodStory[] = [];
  let folded = 0;
  for (const s of [...stories].sort((a, b) => bornOf(a) - bornOf(b) || a.newsId.localeCompare(b.newsId))) {
    if (kept.some((k) => Math.abs(bornOf(s) - bornOf(k)) <= MOOD_RULE.foldHours * H && jaccard(k.title, s.title) >= MOOD_RULE.foldJaccard)) folded++;
    else kept.push(s);
  }
  return { kept, folded };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const span = (h: number) => (h <= 36 ? `${Math.round(h)} hours` : `${Math.round(h / 24)} days`);

/**
 * The mood of one outcome from its stories (each with the time this site first saw it linked). `firstSeenDays` are
 * the event's earlier link times (for buzz): any stories, all outcomes, so the baseline is the event's own.
 */
export function moodOf(input: { outcomeId: string | null; label: string; stories: readonly MoodStory[]; closesAt: number | null; now: number; source: string; eventLinkTimes?: readonly number[] }): Mood {
  const { now } = input;
  const half = halfLifeHours(input.closesAt, now);
  const windowH = Math.min(MOOD_RULE.maxWindowH, half * MOOD_RULE.halfLives);
  const known = input.stories.filter((s) => s.firstSeen <= now && now - bornOf(s) <= windowH * H);
  const { kept, folded } = foldCopies(known);
  const per = new Map<string, number>();
  let capped = 0;
  const counted: MoodStory[] = [];
  for (const s of [...kept].sort((a, b) => bornOf(b) - bornOf(a))) {
    const k = s.outlet.trim().toLowerCase();
    const n = per.get(k) ?? 0;
    if (n >= MOOD_RULE.perOutlet) {
      capped++;
      continue;
    }
    per.set(k, n + 1);
    counted.push(s);
  }
  const yes = counted.filter((s) => s.stance === "yes").length;
  const no = counted.filter((s) => s.stance === "no").length;
  const neutral = counted.length - yes - no;
  const newToday = counted.filter((s) => now - bornOf(s) < 24 * H).length;
  let wsum = 0;
  let ssum = 0;
  for (const s of counted) {
    const w = TIER_W[s.tier] * Math.pow(0.5, (now - bornOf(s)) / H / half);
    wsum += w;
    ssum += w * (s.stance === "yes" ? 1 : s.stance === "no" ? -1 : 0);
  }
  const score = wsum > 0 ? Math.round((ssum / wsum) * 1000) / 1000 : null;
  const dispersion = yes + no > 0 ? Math.round((Math.min(yes, no) / (yes + no)) * 1000) / 1000 : null;
  let buzz: Mood["buzz"] = null;
  if (input.eventLinkTimes) {
    const today = input.eventLinkTimes.filter((t) => t <= now && now - t < 24 * H).length;
    const earlier = input.eventLinkTimes.filter((t) => now - t >= 24 * H && now - t < (MOOD_RULE.usualDays + 1) * 24 * H);
    const oldest = earlier.length ? Math.min(...earlier) : now;
    const days = Math.min(MOOD_RULE.usualDays, Math.floor((now - 24 * H - oldest) / (24 * H)) + 1);
    const usual = earlier.length && days > 0 ? earlier.length / days : 0;
    buzz = { today, usual: Math.round(usual * 100) / 100, days: earlier.length ? days : 0, ratio: earlier.length && days >= MOOD_RULE.usualMin && usual > 0 ? Math.round((today / usual) * 100) / 100 : null };
  }
  const n = counted.length;
  const lean = yes - no >= MOOD_RULE.leanBy && yes >= 2 * no ? 1 : no - yes >= MOOD_RULE.leanBy && no >= 2 * yes ? -1 : 0;
  const word: MoodWord = n === 0 ? "none" : n < MOOD_RULE.thin ? "thin" : lean > 0 ? "leans yes" : lean < 0 ? "leans no" : yes >= 2 && no >= 2 ? "split" : "reporting";
  const toward = input.outcomeId == null || /^yes$/i.test(input.label) ? "Yes" : `"${input.label}"`;
  const fresh = `${newToday} new today`;
  const within = span(windowH);
  const line =
    word === "none"
      ? `No matched coverage in the last ${within}.`
      : word === "thin"
        ? `Thin coverage: ${plural(n, "matched article")} in the last ${within}, too few to call a lean (${fresh}).`
        : word === "leans yes"
          ? `Recent coverage leans toward ${toward}: ${yes} of ${plural(n, "article")}, ${fresh}.`
          : word === "leans no"
            ? `Recent coverage leans against ${toward}: ${no} of ${plural(n, "article")}, ${fresh}.`
            : word === "split"
              ? `Coverage is split on ${toward}: ${yes} toward, ${no} against, of ${plural(n, "article")} (${fresh}).`
              : `Coverage mostly reports without a lean on ${toward}: ${plural(n, "article")}, ${yes} toward, ${no} against (${fresh}).`;
  return { v: 1, outcomeId: input.outcomeId, label: input.label, at: new Date(now).toISOString(), source: input.source, windowHours: Math.round(windowH * 10) / 10, n, yes, no, neutral, newToday, folded, capped, score, buzz, dispersion, word, line, tested: false, evidence: counted.map((s) => s.newsId) };
}

/** The badge every mood carries until a registered test passes. */
export const MOOD_UNTESTED = "not tested yet";

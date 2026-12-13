// sentiment-core / aggregate: turns read headlines into one media score, and separate expert readings into one
// expert score. Pure (sentiment3, 2026-12-12). THE TWO ARE NEVER MERGED: what outlets write and what positioned
// money, filers and analysts do are different evidence, and the place they disagree is the point of the page.
//
// MEDIA   score = 100 x sum(weight x lean) / sum(weight) over stories ABOUT the asset from counted media outlets
//         (tier 1 to 3; a company's own release, a paid third-party release and tier 0 never count),
//         weight = tier weight (1.0 / 0.6 / 0.3) x 0.5^(age in days / 7); no outlet group with two or more stories
//         may carry more than 40% of the weight; fewer than three counted stories gives no score. Trend = last 7 days against the 30 before.
// EXPERTS each reading is mapped by its own stated rule to -1..+1 and the blend is the plain mean of those present;
//         fewer than two gives no blend. The parts are always listed beside it.
import type { Tier, Voice } from "./outlets.ts";
import type { Level } from "./relevance.ts";
import type { Stance } from "./stance.ts";
import type { Topic } from "./topics.ts";

export const AGGREGATE_VERSION = 1;
export const WEIGHTS = { tier: { 0: 0, 1: 1, 2: 0.6, 3: 0.3 } as Record<Tier, number>, halfLifeDays: 7, outletCap: 0.4, minStories: 3, windowDays: 37, recentDays: 7, priorDays: 30, minExpertParts: 2 } as const;

export type ReadItem = { at: string; tier: Tier; voice: Voice; group: string; level: Level; stance: Stance; topics: Topic[] };
export type MediaScore = {
  /** -100..+100, or null under the minimum. */
  score: number | null;
  /** Stories that counted (about the asset, media voice, tier 1 to 3, inside the window). */
  counted: number;
  up: number;
  down: number;
  flat: number;
  outlets: number;
  /** Last 7 days against the 30 days before; null when either side has fewer than three counted stories. */
  trend: { recent: number; prior: number; change: number } | null;
  /** True when the 40% cap moved the score. */
  capped: boolean;
};

const DIR: Record<Stance, number> = { positive: 1, negative: -1, neutral: 0 };

function scoreOf(items: ReadonlyArray<ReadItem & { w: number }>): { score: number | null; capped: boolean } {
  if (items.length < WEIGHTS.minStories) return { score: null, capped: false };
  const byGroup = new Map<string, number>();
  for (const i of items) byGroup.set(i.group, (byGroup.get(i.group) ?? 0) + i.w);
  const stories = new Map<string, number>();
  for (const i of items) stories.set(i.group, (stories.get(i.group) ?? 0) + 1);
  // Cap any one outlet group at 40% of the total weight; solved by scaling the heavy groups down.
  let scale = new Map<string, number>([...byGroup.keys()].map((g) => [g, 1]));
  let capped = false;
  if (byGroup.size >= 3) {
    for (let pass = 0; pass < 6; pass++) {
      const total = [...byGroup].reduce((a, [g, w]) => a + w * scale.get(g)!, 0);
      let moved = false;
      for (const [g, w] of byGroup) {
        const share = (w * scale.get(g)!) / total;
        // The cap is against one outlet's VOLUME: a single story is never scaled down.
        if (stories.get(g)! >= 2 && share > WEIGHTS.outletCap + 1e-9) {
          const others = total - w * scale.get(g)!;
          scale.set(g, ((WEIGHTS.outletCap / (1 - WEIGHTS.outletCap)) * others) / w);
          moved = capped = true;
        }
      }
      if (!moved) break;
    }
  } else scale = new Map([...byGroup.keys()].map((g) => [g, 1]));
  let num = 0;
  let den = 0;
  for (const i of items) {
    const w = i.w * scale.get(i.group)!;
    num += w * DIR[i.stance];
    den += w;
  }
  return { score: den > 0 ? Math.round((100 * num) / den) : null, capped };
}

/** Whether an item counts toward the media score. */
export const countsAsMedia = (i: Pick<ReadItem, "tier" | "voice" | "level">): boolean => i.level === "about" && i.voice === "media" && i.tier > 0;

export function aggregate(items: readonly ReadItem[], now: number): MediaScore {
  const day = 86_400_000;
  const inWindow = items.filter((i) => countsAsMedia(i) && Number.isFinite(Date.parse(i.at)) && now - Date.parse(i.at) <= WEIGHTS.windowDays * day && Date.parse(i.at) <= now + day);
  const weigh = (list: ReadItem[], ref: number) => list.map((i) => ({ ...i, w: WEIGHTS.tier[i.tier] * Math.pow(0.5, Math.max(0, ref - Date.parse(i.at)) / day / WEIGHTS.halfLifeDays) }));
  const all = scoreOf(weigh(inWindow, now));
  const recent = inWindow.filter((i) => now - Date.parse(i.at) <= WEIGHTS.recentDays * day);
  const prior = inWindow.filter((i) => now - Date.parse(i.at) > WEIGHTS.recentDays * day);
  // Inside each side every story weighs by tier only: the comparison is between two periods, not a decay.
  const flatW = (list: ReadItem[]) => list.map((i) => ({ ...i, w: WEIGHTS.tier[i.tier] }));
  const r = scoreOf(flatW(recent)).score;
  const p = scoreOf(flatW(prior)).score;
  return {
    score: all.score,
    counted: inWindow.length,
    up: inWindow.filter((i) => i.stance === "positive").length,
    down: inWindow.filter((i) => i.stance === "negative").length,
    flat: inWindow.filter((i) => i.stance === "neutral").length,
    outlets: new Set(inWindow.map((i) => i.group)).size,
    trend: r != null && p != null ? { recent: r, prior: p, change: r - p } : null,
    capped: all.capped,
  };
}

/** The word for a -100..+100 score. */
export function leanWord(score: number | null): "positive" | "leaning positive" | "mixed" | "leaning negative" | "negative" | "no reading" {
  if (score == null) return "no reading";
  if (score >= 40) return "positive";
  if (score >= 20) return "leaning positive";
  if (score <= -40) return "negative";
  if (score <= -20) return "leaning negative";
  return "mixed";
}

/**
 * The three to five most informative items: highest tier first, then those with a lean, then the newest; the first
 * pass takes one per topic so the list is not five versions of one story, the second fills what is left.
 */
export function pickInformative<T extends { at: string; tier: Tier; stance: Stance; topics: Topic[] }>(items: readonly T[], max = 5): T[] {
  const rank = (i: T) => (i.tier === 0 ? 9 : i.tier) * 10 + (i.stance === "neutral" ? 1 : 0);
  const sorted = [...items].sort((a, b) => rank(a) - rank(b) || Date.parse(b.at) - Date.parse(a.at));
  const out: T[] = [];
  const seen = new Set<string>();
  for (const i of sorted) {
    if (out.length >= max) break;
    const topic = i.topics.find((t) => t !== "price move") ?? i.topics[0] ?? "none";
    if (seen.has(topic)) continue;
    seen.add(topic);
    out.push(i);
  }
  for (const i of sorted) {
    if (out.length >= max) break;
    if (!out.includes(i)) out.push(i);
  }
  return out;
}

export type ExpertPart = { key: string; label: string; /** -1..+1 by the part's own stated rule, or null when it has no reading. */ value: number | null; detail: string; asOf: string | null; stale?: boolean };
export type ExpertScore = { score: number | null; used: number; parts: ExpertPart[] };

/** The plain mean of the expert readings present (stale ones are listed and left out), x100. */
export function blendExperts(parts: readonly ExpertPart[]): ExpertScore {
  const live = parts.filter((p) => p.value != null && !p.stale && Number.isFinite(p.value));
  const score = live.length >= WEIGHTS.minExpertParts ? Math.round((100 * live.reduce((a, p) => a + Math.max(-1, Math.min(1, p.value!)), 0)) / live.length) : null;
  return { score, used: live.length, parts: [...parts] };
}

export type Disagreement = { kind: "agree" | "disagree" | "one-sided" | "none"; line: string };
/** One line on where the two columns part. A gap needs opposite signs and at least 20 points on each side. */
export function disagreement(experts: number | null, media: number | null, expertWord = "Experts", mediaWord = "public and media"): Disagreement {
  if (experts == null && media == null) return { kind: "none", line: "Neither side has enough to read." };
  if (experts == null) return { kind: "one-sided", line: `Only the ${mediaWord} side has a reading (${leanWord(media)}); too few expert readings to compare.` };
  if (media == null) return { kind: "one-sided", line: `Only the expert side has a reading (${leanWord(experts)}); too little independent coverage to compare.` };
  if (Math.abs(experts) >= 20 && Math.abs(media) >= 20 && Math.sign(experts) !== Math.sign(media)) return { kind: "disagree", line: `${expertWord} read ${leanWord(experts)} (${experts > 0 ? "+" : ""}${experts}) while the ${mediaWord} read ${leanWord(media)} (${media > 0 ? "+" : ""}${media}).` };
  if (Math.abs(experts) < 20 && Math.abs(media) < 20) return { kind: "agree", line: "Both sides are mixed: no clear lean on either." };
  if (Math.abs(experts) < 20 || Math.abs(media) < 20) return { kind: "agree", line: `No disagreement: one side is mixed, the other ${leanWord(Math.abs(experts) >= 20 ? experts : media)}.` };
  return { kind: "agree", line: `Both sides read ${experts > 0 ? "positive" : "negative"}.` };
}

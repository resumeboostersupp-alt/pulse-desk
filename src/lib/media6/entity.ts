// One asset's news sentiment as model features (media6, 2026-12-14; register 2026-12-14-media6-entity-features-forward).
// Pure: no database, no clock. The job that reads news_items and writes entity_sentiment_features is entity.server.ts.
//
// POINT IN TIME. A story counts for an as-of time only if the site had stored it by then (news_items.fetched <= as-of);
// its age is measured from its own published time, never later than when it was stored. The 24-hour change recomputes
// the level 24 hours earlier from the stories stored by THAT time, so no feature uses anything stored after its as-of.
//
// WHICH STORIES. Only stories ABOUT the asset (sentiment-core's relevance rule). Each is weighed by who is speaking
// (reliability, fixed in advance, never fitted on outcomes): media tier 1 = 1.0, tier 2 = 0.6, tier 3 = 0.3; an
// official body's own notice 1.0; the company's own release 0.2 (its own voice, spun, but real news); a paid third-party
// release and tier-0 sites 0. Wire copies are folded: one story per news_items cluster (or, across clusters, per
// syndication key within 72 hours), first stored copy only, weighed by the most reliable copy stored by then, its stance read from that
// copy. Stance: sentiment-core's rule reader v3 (READER) until 2026-12-14-media6-scorer passes.
//
// THE FOUR FEATURES, each with the time it was known (the as-of time; the row's known_at is when it was written):
//   level     100 x weighted mean stance over 7 days, each story's weight halved every 72 hours; null under 2 stories
//   change    level now minus level 24 hours earlier (from what was stored by then)
//   surprise  (mean stance of the last 24 hours - the mean of the 30 earlier daily means) / their standard deviation,
//             floored at 0.25; null with no story in the last 24 hours or fewer than 5 earlier days with a story
//   buzz      ln((novel stories in 24 h + 1) / (mean novel stories a day over the 30 earlier days + 1))
// Plus the three stories that moved the level most (the "driving headlines"), shown on the page with their links.
import { outletOf, relevanceOf, stanceOf, syndicationKey, type AssetClass, type EntityProfile, type Stance, type Tier, type Voice } from "../sentiment-core/index.ts";

export const M6F_VERSION = "m6f1";
export const M6_TEST_ID = "2026-12-14-media6-entity-features-forward";
export const READER = "rules-v3";
export const M6_RULE = Object.freeze({
  levelDays: 7,
  halfLifeHours: 72,
  minLevelStories: 2,
  baselineDays: 30,
  minBaselineDays: 5,
  sdFloor: 0.25,
  windowDays: 38,
  tierWeight: { 0: 0, 1: 1, 2: 0.6, 3: 0.3 } as Record<Tier, number>,
  voiceWeight: { official: 1, company: 0.2, promoter: 0, social: 0 } as Partial<Record<Voice, number>>,
  drivers: 3,
});

const H = 3_600_000;
/** Copies with the same words are folded within this many hours of the first (sentiment-core folds syndication the same way). */
const FOLD_HOURS = 72;
const DAY = 24 * H;

export type M6Story = { id: string; title: string; snippet: string | null; url: string; source: string; outlet: string; fetched: string; published: string | null; cluster: string | null };
export type M6Read = { id: string; title: string; url: string; outlet: string; voice: Voice; tier: Tier; stance: Stance; dir: number; weight: number; at: number; fetched: number; key: string };
export type M6Driver = { title: string; url: string; outlet: string; at: string; stance: Stance; weight: number };
export type M6Features = {
  level: number | null;
  levelPrev: number | null;
  change: number | null;
  surprise: number | null;
  buzz: number;
  novel24h: number;
  /** Mean novel stories a day over the 30 earlier days. */
  usualPerDay: number;
  stories7d: number;
  sources7d: number;
  drivers: M6Driver[];
};

/** The weight of a speaker, from the fixed table above. */
export function reliability(voice: Voice, tier: Tier): number {
  if (voice === "media") return M6_RULE.tierWeight[tier] ?? 0;
  return M6_RULE.voiceWeight[voice] ?? 0;
}

const DIR: Record<Stance, number> = { positive: 1, negative: -1, neutral: 0 };
const ruleCls = (cls: AssetClass): Parameters<typeof stanceOf>[0] => cls;

/** Every stored story read once: about the asset or dropped, its speaker, weight, stance and story key. */
export function readStories(stories: readonly M6Story[], entity: EntityProfile, cls: AssetClass): M6Read[] {
  const out: M6Read[] = [];
  for (const s of stories) {
    const fetched = Date.parse(s.fetched);
    if (!s.title || !Number.isFinite(fetched)) continue;
    if (relevanceOf(s.title, s.snippet, entity).level !== "about") continue;
    const o = outletOf(s.outlet, s.source, s.url, s.title, s.snippet ?? "");
    const weight = reliability(o.voice, o.tier);
    if (weight <= 0) continue;
    const pub = s.published ? Date.parse(s.published) : NaN;
    const stance = stanceOf(ruleCls(cls), s.title, s.snippet).stance;
    out.push({ id: s.id, title: s.title.replace(/\s+/g, " ").trim().slice(0, 240), url: s.url, outlet: o.name ?? (s.outlet || "unnamed outlet"), voice: o.voice, tier: o.tier, stance, dir: DIR[stance], weight, at: Number.isFinite(pub) ? Math.min(pub, fetched) : fetched, fetched, key: syndicationKey(s.title) || s.id });
  }
  return out;
}

type Story = { at: number; dir: number; weight: number; stance: Stance; best: M6Read; outlets: Set<string> };

/** Wire copies folded into stories, from what was stored by `t` only (see the header). */
export function storiesAt(reads: readonly M6Read[], clusterOf: ReadonlyMap<string, string>, t: number): Story[] {
  const known = reads.filter((r) => r.fetched <= t).sort((a, b) => a.fetched - b.fetched || a.id.localeCompare(b.id));
  const groupOf = new Map<string, string>();
  const keyOf = new Map<string, { g: string; at: number }>();
  const groups = new Map<string, M6Read[]>();
  for (const r of known) {
    const c = clusterOf.get(r.id);
    // The same words count as a copy only within 72 hours of the story's first copy (a weekly headline is not a copy).
    const k = keyOf.get(r.key);
    const byKey = k && Math.abs(r.at - k.at) <= FOLD_HOURS * H ? k.g : undefined;
    const g = (c && groupOf.get(`c:${c}`)) ?? byKey ?? r.id;
    if (c) groupOf.set(`c:${c}`, g);
    if (!byKey) keyOf.set(r.key, { g, at: r.at });
    const list = groups.get(g) ?? [];
    list.push(r);
    groups.set(g, list);
  }
  return [...groups.values()].map((list) => {
    const best = [...list].sort((a, b) => b.weight - a.weight || a.fetched - b.fetched)[0];
    return { at: Math.min(...list.map((x) => x.at)), dir: best.dir, weight: best.weight, stance: best.stance, best, outlets: new Set(list.map((x) => x.outlet)) };
  });
}

const r2 = (x: number) => Math.round(x * 100) / 100;

function levelOf(stories: readonly Story[], t: number): number | null {
  const inWin = stories.filter((s) => s.at <= t && t - s.at < M6_RULE.levelDays * DAY);
  if (inWin.length < M6_RULE.minLevelStories) return null;
  let num = 0;
  let den = 0;
  for (const s of inWin) {
    const w = s.weight * Math.pow(0.5, (t - s.at) / H / M6_RULE.halfLifeHours);
    num += w * s.dir;
    den += w;
  }
  return den > 0 ? Math.round((100 * num) / den) : null;
}

const meanStance = (list: readonly Story[]): number | null => {
  const den = list.reduce((a, s) => a + s.weight, 0);
  return den > 0 ? list.reduce((a, s) => a + s.weight * s.dir, 0) / den : null;
};

/** The features as of `t` (see the header). */
export function featuresAt(reads: readonly M6Read[], clusterOf: ReadonlyMap<string, string>, t: number): M6Features {
  const now = storiesAt(reads, clusterOf, t);
  const before = storiesAt(reads, clusterOf, t - DAY);
  const level = levelOf(now, t);
  const levelPrev = levelOf(before, t - DAY);
  const inDay = (k: number) => now.filter((s) => s.at <= t - k * DAY && s.at > t - (k + 1) * DAY);
  const today = inDay(0);
  const days = Array.from({ length: M6_RULE.baselineDays }, (_, i) => inDay(i + 1));
  const means = days.map(meanStance).filter((x): x is number => x != null);
  let surprise: number | null = null;
  const m = meanStance(today);
  if (m != null && means.length >= M6_RULE.minBaselineDays) {
    const mu = means.reduce((a, x) => a + x, 0) / means.length;
    const sd = Math.sqrt(means.reduce((a, x) => a + (x - mu) ** 2, 0) / (means.length - 1));
    surprise = r2((m - mu) / Math.max(M6_RULE.sdFloor, sd));
  }
  const perDay = days.reduce((a, d) => a + d.length, 0) / M6_RULE.baselineDays;
  const week = now.filter((s) => s.at <= t && t - s.at < M6_RULE.levelDays * DAY);
  const drivers = week
    .filter((s) => s.dir !== 0)
    .map((s) => ({ s, pull: s.weight * Math.pow(0.5, (t - s.at) / H / M6_RULE.halfLifeHours) }))
    .sort((a, b) => b.pull - a.pull || b.s.at - a.s.at)
    .slice(0, M6_RULE.drivers)
    .map(({ s }) => ({ title: s.best.title, url: s.best.url, outlet: s.best.outlet, at: new Date(s.at).toISOString(), stance: s.stance, weight: r2(s.weight) }));
  return {
    level,
    levelPrev,
    change: level != null && levelPrev != null ? level - levelPrev : null,
    surprise,
    buzz: r2(Math.log((today.length + 1) / (perDay + 1))),
    novel24h: today.length,
    usualPerDay: r2(perDay),
    stories7d: week.length,
    sources7d: new Set(week.flatMap((s) => [...s.outlets])).size,
    drivers,
  };
}

/** 8-K items read as adverse for the company (an untested count, shown beside the features). */
export const ADVERSE_8K = ["1.03", "2.05", "2.06", "3.01", "4.01", "4.02"] as const;
export const isAdverse8k = (items: string): boolean => String(items ?? "").split(/[,\s]+/).some((i) => (ADVERSE_8K as readonly string[]).includes(i.trim()));

/** Plain words for the page: "+23 over 7 days; up 5 in 24 hours; today's stories 1.4 sd more positive than its usual; 4 new stories in 24 hours against about 1.2 a day before". */
export function featuresLine(f: Pick<M6Features, "level" | "change" | "surprise" | "novel24h" | "usualPerDay">): string {
  const sign = (x: number) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x)}`;
  const parts: string[] = [];
  parts.push(f.level == null ? "too few stories in 7 days for a level" : `${sign(f.level)} over 7 days`);
  if (f.change != null) parts.push(f.change === 0 ? "no change in 24 hours" : `${f.change > 0 ? "up" : "down"} ${Math.abs(f.change)} in 24 hours`);
  if (f.surprise != null) parts.push(Math.abs(f.surprise) < 0.05 ? "today's stories are about as usual" : `today's stories ${Math.abs(f.surprise).toFixed(1)} sd ${f.surprise > 0 ? "more positive" : "more negative"} than its usual`);
  parts.push(`${f.novel24h} new stor${f.novel24h === 1 ? "y" : "ies"} in 24 hours against about ${f.usualPerDay.toFixed(1)} a day before`);
  return parts.join("; ");
}

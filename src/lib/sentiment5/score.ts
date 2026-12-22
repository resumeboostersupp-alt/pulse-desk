// sentiment5 (owner 2026-12-22: "upgrade how we obtain sentiment and use it on each stock asset commodities and bets"):
// the ONE definition of the news sentiment score each asset class shows, its as-of time, and the evidence line said
// beside it. Pure and client-safe: no database, no network, no clock (callers pass `now`).
//
// ONE SCORE PER CLASS, ONE FRONT DOOR. The arithmetic is the registered one and is NOT changed here (running forward
// records are graded on it):
//   stock, fund, coin, commodity, currency   sentiment-core/aggregate.ts through sentiment3.ts buildView: -100..+100 =
//       100 x sum(w x lean) / sum(w) over stories ABOUT the asset from counted media outlets; w = outlet tier weight
//       (1 / 0.6 / 0.3; a company's own or paid release and tier 0 never count) x 0.5^(age in days / 7); copies of one
//       story across outlets folded within 72 hours (foldSyndicated, the higher-tier copy stands); one outlet group of
//       two or more stories at most 40% of the weight; fewer than 3 counted stories gives no score; window 37 days;
//       nothing published after the decision time counts (dataaudit10 F1). Lean read by the stance rules v4 (media7).
//   bet question   sentiment4/mood.ts: stance toward the outcome (rules v1), half-life a quarter of the time to close
//       (6 hours to 7 days), copies folded (word-pair Jaccard >= 0.6 within 72 hours), at most 2 stories per outlet,
//       tier weights 1 / 0.7 / 0.4, a story counted from the first time the site saw it linked.
// The time stamp a score is AS OF is the publish time of its newest counted story (never the time a feed was read).
// What this module adds: that as-of, the newest story's age, a stale guard per class, and the one evidence line
// (n, outlets, newest age, tested status, first grade, judging date) every surface shows beside the number.
import { MEDIA_TEST_ID } from "../sentiment3.ts";

export type S5Class = "stock" | "fund" | "coin" | "commodity" | "currency" | "bet";

export type ClassRule = {
  /** Where the arithmetic lives. */
  module: string;
  /** The newest counted story older than this: the score is stale (mostly older news), said so and not worded. */
  maxAgeHours: number;
  /** The registered forward test the score is judged by, its first record and its judging date. */
  test: string;
  firstRecord: string;
  /** The first session a record of it is graded (the first record plus its shortest horizon). */
  firstGrade: string;
  judgeOn: string;
};

const MARKET: Omit<ClassRule, "maxAgeHours"> = { module: "sentiment-core/aggregate.ts via sentiment3.ts", test: MEDIA_TEST_ID, firstRecord: "2026-12-14", firstGrade: "2026-12-21", judgeOn: "2027-06-30" };

export const SCORE5 = Object.freeze({
  version: 1,
  classes: Object.freeze({
    // A week: the score's half-life. Past it, more than half the weight is older news.
    stock: { ...MARKET, maxAgeHours: 168 },
    fund: { ...MARKET, maxAgeHours: 168 },
    // Coins trade every hour of every day and their trade press posts all day: three days.
    coin: { ...MARKET, maxAgeHours: 72 },
    commodity: { ...MARKET, maxAgeHours: 168 },
    currency: { ...MARKET, maxAgeHours: 168 },
    // The mood's longest half-life; marks are daily from 2026-12-14; the signal is a 24-hour change, graded on the next 24 hours, so the first grade is 2026-12-16.
    bet: { module: "sentiment4/mood.ts", maxAgeHours: 168, test: "2026-12-14-sentiment4-bet-leadlag", firstRecord: "2026-12-14", firstGrade: "2026-12-16", judgeOn: "2027-06-30" },
  } satisfies Record<S5Class, ClassRule>),
});

/** The class of a market page's asset (sentiment3's kind and class words). */
export function classOfAsset(kind: "equity" | "crypto" | "futures" | "fx", cls?: string | null, fund = false): S5Class {
  if (kind === "crypto") return "coin";
  if (kind === "fx" || cls === "fx") return "currency";
  if (kind === "futures") return "commodity";
  return fund ? "fund" : "stock";
}

export type Freshness = { newestAt: string | null; ageHours: number | null; stale: boolean; limitHours: number };

/** How old the newest counted story is at `now`; stale past the class's limit or with no dated story. */
export function freshness(cls: S5Class, newestAt: string | null | undefined, now: number): Freshness {
  const limitHours = SCORE5.classes[cls].maxAgeHours;
  const t = Date.parse(newestAt ?? "");
  if (!Number.isFinite(t)) return { newestAt: null, ageHours: null, stale: true, limitHours };
  const ageHours = Math.max(0, (now - t) / 3_600_000);
  return { newestAt: new Date(t).toISOString(), ageHours, stale: ageHours > limitHours, limitHours };
}

/** "under an hour", "6 hours", "3 days". */
export function ageWords(h: number): string {
  if (h < 1) return "under an hour";
  if (h < 48) return `${Math.round(h)} hour${Math.round(h) === 1 ? "" : "s"}`;
  const d = Math.round(h / 24);
  return `${d} day${d === 1 ? "" : "s"}`;
}

const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "UTC", hour12: false }) + " UTC";
const dayWords = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** The as-of sentence: when the newest counted story was published, and whether that makes the score stale. */
export function freshLine(f: Freshness): string {
  if (f.newestAt == null || f.ageHours == null) return "No dated counted story, so the score has no as-of time.";
  const base = `As of ${when(f.newestAt)}, the newest counted story (published ${ageWords(f.ageHours)} ago).`;
  return f.stale ? `Stale: the newest counted story was published ${ageWords(f.ageHours)} ago (${when(f.newestAt)}), past the ${Math.round(f.limitHours / 24)}-day limit for this kind of asset, so the score is mostly older news and no lean is worded from it.` : base;
}

/** The tested-status sentence, in ratings4's order: status, graded n when the caller read it, first grade, judging date. */
export function testLine(cls: S5Class, graded?: number | null): string {
  const r = SCORE5.classes[cls];
  const n = graded == null ? "" : ` ${graded.toLocaleString("en-US")} records graded so far;`;
  return `Not tested yet: a forward record since ${dayWords(r.firstRecord)} (${r.test});${n} first grades from ${dayWords(r.firstGrade)}, judged ${dayWords(r.judgeOn)}.`;
}

export type Evidence5 = { cls: S5Class; n: number; sources: number; /** sentiment6: counted stories with no publish time, left out of the as-of, and the sentence that says so ("" with none). */ undated: number; undatedNote: string; fresh: Freshness; /** "10 counted stories from 5 outlets." */ count: string; /** freshLine */ asOf: string; /** testLine */ tested: string; /** All three, in that order. */ line: string };

/** The one evidence line: n of counted stories, distinct outlets, the as-of and its age, the tested status. */
export function evidence(cls: S5Class, a: { n: number; sources: number; newestAt: string | null | undefined; graded?: number | null; undated?: number }, now: number): Evidence5 {
  const fresh = freshness(cls, a.newestAt, now);
  const undated = Math.max(0, Math.min(a.n, a.undated ?? 0));
  // sentiment6: a counted story with no publish time is counted in the score but never sets its as-of; the line says how many.
  const undatedNote = undated ? `${undated} counted stor${undated === 1 ? "y has" : "ies have"} no publish time and ${undated === 1 ? "is" : "are"} left out of the as-of.` : "";
  const count = `${a.n} counted stor${a.n === 1 ? "y" : "ies"} from ${a.sources} outlet${a.sources === 1 ? "" : "s"}.`;
  const asOf = freshLine(fresh);
  const tested = testLine(cls, a.graded);
  return { cls, n: a.n, sources: a.sources, undated, undatedNote, fresh, count, asOf, tested, line: `${count} ${asOf}${undatedNote ? ` ${undatedNote}` : ""} ${tested}` };
}

type ViewLike = { kind: "equity" | "crypto" | "futures" | "fx"; cls?: string | null; at: string; media: { counts: { independent: number; undated?: number }; score: { outlets: number }; newestCounted?: string | null; all: ReadonlyArray<{ at: string; counted: boolean; undated?: boolean }> } };

/** The evidence of a market page's stored view (sentiment3's S3View), judged at the view's own time. */
export function viewEvidence(view: ViewLike, fund = false): Evidence5 {
  const m = view.media;
  const newestAt = m.newestCounted !== undefined ? m.newestCounted : m.all.filter((i) => i.counted && !i.undated).reduce<string | null>((a, i) => (a == null || Date.parse(i.at) > Date.parse(a) ? i.at : a), null);
  return evidence(classOfAsset(view.kind, view.cls, fund), { n: m.counts.independent, sources: m.score.outlets, newestAt, undated: m.counts.undated ?? 0 }, Date.parse(view.at));
}

type MoodLike = { n: number; at: string; evidence: ReadonlyArray<{ at: string; outlet: string }>; spread?: { sources: number } | null };

/** The evidence of a bet card's coverage mood (sentiment4 CardMood), judged at `now`; null when its stories could not be found on the card (no as-of can be said). */
export function moodEvidence(mood: MoodLike, now: number, graded?: number | null): Evidence5 | null {
  const dated = mood.evidence.filter((e) => Number.isFinite(Date.parse(e.at)));
  if (!dated.length) return null;
  const newestAt = dated.reduce((a, e) => (Date.parse(e.at) > Date.parse(a) ? e.at : a), dated[0].at);
  return evidence("bet", { n: mood.n, sources: mood.spread?.sources ?? new Set(mood.evidence.map((e) => e.outlet)).size, newestAt, graded }, now);
}

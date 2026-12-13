// WHO is speaking about a bet (betsmedia3, 2026-12-12, owner: "surface really targeted and good information on what
// the public and experts are saying"). The outside view (outside-view.ts) is one number; this splits what stands
// behind it, and the stored headlines, into two sides shown side by side:
//   EXPERTS         people with money on it or a record: the other exchange's price ("traders with money on it"), a
//                   real-money crowd, and the site's stored forecasts and models (rate futures, weather models,
//                   bookmaker lines with the margin removed, a price model). Each is a chance for the SAME outcome.
//                   Beside them, never in the number: headlines in which a named forecaster, analyst, poll or survey
//                   is quoted (found by the words in QUOTED), with their stance.
//   PUBLIC & MEDIA  a play-money crowd's chance (anyone can move it, no money behind it), and the stance of matched
//                   headlines toward YES by outlet tier. An official source or a party's own release is listed as
//                   "its own voice" and is not counted as media.
// Each side gets its own summary, n, trend and its three to five most informative items; then where the two sides
// disagree, and whether either matches the market. Pure. Nothing here is a pick and nothing says "bet".
//
// What is NOT here, and is said on the card: an expert side's trend (no earlier expert reading is stored until the
// daily recorder ships), and any attention measure (the readers that could give one are refused hosts).
import type { Stance, StanceBalance } from "../bet-media/stance.ts";
import type { SentimentPort } from "../bet-media/sentiment-port.ts";
import { OUTSIDE_VIEW_RULE, costOf, type OutsideView, type ViewFocus, type ViewSource } from "./outside-view.ts";

export const VOICES_VERSION = 1;
export const VOICES_RULE = Object.freeze({ items: 5, /** The two sides' chances this far apart is a disagreement. */ apart: 0.05, days: 7 });

/** A headline that quotes a forecast: a named forecaster's, analyst's, poll's or survey's view, not an event. Unmeasured; items only. */
const QUOTED = /(?<![a-z])(?:forecasts?|predicts?|predictions?|projects?|projections?|analysts?|economists?|strategists?|survey|polls?|pollsters?|odds|price target|expects?|expected to|sees|outlook|model|bookmakers?|oddsmakers?)(?![a-z])/i;

export type VoiceStory = { title: string; outlet: string; sourceId?: string; url: string; at: string; tier: 1 | 2 | 3; official: boolean; opinion: boolean; stance: Stance; cue: string | null; why: string };
export type VoiceItem = {
  who: string;
  /** What kind of voice, in a few words: "traders with money on it", "forecast or model", "Tier 1 press", "its own voice". */
  tag: string;
  /** A headline, or the source's question. */
  text: string;
  chance: number | null;
  stance: Stance | null;
  cue: string | null;
  why: string | null;
  url: string | null;
  at: string | null;
  /** False when the item is listed and not counted in the side's number or balance. */
  counted: boolean;
  stale: boolean;
};
export type VoiceSide = {
  /** A chance for the outcome where the side has one. */
  chance: number | null;
  /** Sources behind the chance. */
  n: number;
  /** Stance counts where the side has headlines: 7 days. */
  stance: { yes: number; no: number; neutral: number; n: number } | null;
  summary: string;
  trend: string;
  /** Against the market's chance. */
  vsMarket: string;
  items: VoiceItem[];
  /** How many more there are than the items listed. */
  more: number;
};
export type Voices = { v: 1; outcomeId: string; label: string; experts: VoiceSide; public: VoiceSide; disagree: string; match: string; byTier: Array<{ tier: string; yes: number; no: number; neutral: number }> };

const pct = (x: number) => (x < 0.005 ? "under 1%" : x > 0.995 ? "over 99%" : `${Math.round(x * 100)}%`);
const pts = (x: number) => {
  const p = Math.abs(x * 100);
  const r = p < 9.95 ? Math.round(p * 10) / 10 : Math.round(p);
  return `${r} ${r === 1 ? "point" : "points"}`;
};
const mean = (s: readonly ViewSource[]) => {
  const w = s.reduce((a, x) => a + x.weight, 0);
  return w > 0 ? Math.round((s.reduce((a, x) => a + x.weight * x.chance, 0) / w) * 10000) / 10000 : null;
};
const isPlay = (s: ViewSource) => s.kind === "crowd" && s.parts.kind === OUTSIDE_VIEW_RULE.kind.crowdPlay;
const tagOf = (s: ViewSource) => (s.kind === "exchange" ? "traders with money on it" : s.kind === "reference" ? "forecast or model" : isPlay(s) ? "play-money crowd" : "real-money crowd");

/** One side's chance against the market: inside the cost to act, or which way. */
function against(venue: string, focus: ViewFocus, chance: number | null, who: string, whole: { verdict?: OutsideView["verdict"]; spread?: number | null } = {}): { word: "agree" | "higher" | "lower" | "none"; text: string } {
  if (chance == null || focus.price == null) return { word: "none", text: chance == null ? `${who}: no chance for this outcome to set against the market.` : `${who}: no market price is stored to set it against.` };
  const gap = chance - focus.price;
  const cost = costOf(venue, focus, gap >= 0 ? 1 : -1).cost ?? 0;
  if (Math.abs(gap) <= cost) return { word: "agree", text: `${who} ${pct(chance)} against the market's ${pct(focus.price)}: within the ${pts(cost)} it costs to act here.` };
  // One side of the sources can sit away from the market while the outside view as a whole does not lean: the sources
  // are further from each other than the whole is from the market. That is said as it is, and never as a signal.
  if (whole.verdict === "agree" || whole.verdict === "disagree" || whole.verdict === "thin")
    return { word: "agree", text: `${who} ${pct(chance)} against the market's ${pct(focus.price)}: ${pts(gap)} ${gap > 0 ? "higher" : "lower"} on this side alone. ${whole.verdict === "thin" ? "There is too little outside evidence in all to read that as a lean." : whole.verdict === "disagree" ? `The outside sources disagree with each other${whole.spread != null ? ` (${pts(whole.spread)} apart)` : ""}, so this is one side of a disagreement, not a lean.` : `Taken together the outside sources agree with the market${whole.spread != null ? `: they are ${pts(whole.spread)} apart from each other, which is more than the whole view is from the price` : ""}. Not a lean.`}` };
  const way = gap > 0 ? "higher" : "lower";
  const other = (whole.verdict === "higher" || whole.verdict === "lower") && whole.verdict !== way;
  return { word: other ? "agree" : way, text: `${who} ${pct(chance)} against the market's ${pct(focus.price)}: ${pts(gap)} ${way}, more than the ${pts(cost)} it costs to act here.${other ? ` The outside view as a whole leans ${whole.verdict}, the other way.` : ""}` };
}

/**
 * The two sides for one card. `stories` are the reading's listed stories (syndicated copies already folded), each with
 * its stance toward the focus outcome; `balance` is the card's stance balance over all its counted stories.
 */
export function voicesOf(venue: string, focus: ViewFocus, view: Pick<OutsideView, "sources" | "outcomeId" | "label"> & Partial<Pick<OutsideView, "verdict" | "spread">>, stories: readonly VoiceStory[], balance: StanceBalance | null, now: number, port?: Pick<SentimentPort, "outlet">): Voices {
  const tierOf = (s: VoiceStory): { tier: 0 | 1 | 2 | 3; official: boolean } => (port && s.sourceId != null ? port.outlet(s.outlet, s.sourceId, s.url) : { tier: s.tier, official: s.official });
  const DAY = 86400_000;
  const recent = stories.filter((s) => {
    const ms = Date.parse(s.at);
    return Number.isFinite(ms) && now - ms <= VOICES_RULE.days * DAY;
  });
  const sourceItem = (s: ViewSource): VoiceItem => ({ who: s.name, tag: tagOf(s), text: `${pct(s.chance)} for "${view.label}"`, chance: s.chance, stance: null, cue: null, why: s.note, url: s.url || null, at: s.asOf, counted: true, stale: s.stale });
  const storyItem = (s: VoiceStory, tag: string, counted: boolean): VoiceItem => ({ who: s.outlet, tag, text: s.title, chance: null, stance: s.stance, cue: s.cue, why: s.why, url: s.url, at: s.at, counted, stale: false });
  const informative = (a: VoiceStory, b: VoiceStory) => Number(b.stance !== "neutral") - Number(a.stance !== "neutral") || tierOf(a).tier - tierOf(b).tier || Date.parse(b.at) - Date.parse(a.at);
  const distinct = (list: VoiceStory[]) => {
    const seen = new Set<string>();
    return list.filter((s) => (seen.has(s.outlet) ? false : (seen.add(s.outlet), true)));
  };

  // ---- experts
  const expertSources = view.sources.filter((s) => !isPlay(s)).sort((a, b) => b.weight - a.weight);
  const quoted = distinct(recent.filter((s) => !tierOf(s).official && !s.opinion && tierOf(s).tier !== 3 && tierOf(s).tier !== 0 && QUOTED.test(s.title)).sort(informative));
  const eChance = mean(expertSources);
  const eItems = [...expertSources.map(sourceItem), ...quoted.map((s) => storyItem(s, `quoted forecast · Tier ${tierOf(s).tier} press`, false))];
  const qCount = { yes: quoted.filter((s) => s.stance === "yes").length, no: quoted.filter((s) => s.stance === "no").length, neutral: quoted.filter((s) => s.stance === "neutral").length, n: quoted.length };
  const whole = { verdict: view.verdict, spread: view.spread };
  const eVs = against(venue, focus, eChance, "Experts", whole);
  const experts: VoiceSide = {
    chance: eChance,
    n: expertSources.length,
    stance: quoted.length ? qCount : null,
    summary:
      (expertSources.length
        ? `${pct(eChance!)} for "${view.label}" from ${expertSources.length} ${expertSources.length === 1 ? "source" : "sources"} with money on it or a model behind it (${expertSources.map((s) => `${s.name} ${pct(s.chance)}`).join(", ")}).`
        : "No forecaster, model or real-money market the site reads prices this outcome.") +
      (quoted.length ? ` ${quoted.length} ${quoted.length === 1 ? "headline quotes" : "headlines quote"} a forecast, poll or analyst: ${qCount.yes} for yes, ${qCount.no} for no, ${qCount.neutral} neither (listed, not in the number).` : ""),
    trend: expertSources.length ? "Trend: not known yet. No earlier expert reading is stored; a daily record starts with the forward test." : "Trend: nothing to follow.",
    vsMarket: eVs.text,
    items: eItems.slice(0, VOICES_RULE.items),
    more: Math.max(0, eItems.length - VOICES_RULE.items),
  };

  // ---- public and media
  const play = view.sources.filter(isPlay);
  const pChance = mean(play);
  const own = recent.filter((s) => tierOf(s).official);
  const media = recent.filter((s) => !tierOf(s).official);
  const mediaTop = distinct([...media].sort(informative));
  const pItems = [...play.map(sourceItem), ...mediaTop.map((s) => storyItem(s, `${s.opinion ? "opinion · " : ""}Tier ${tierOf(s).tier} press`, true)), ...own.map((s) => storyItem(s, "its own voice: an official source or a party's release, not counted as media", false))];
  const byTier = ([1, 2, 3] as const).map((t) => {
    const of = media.filter((s) => tierOf(s).tier === t);
    return { tier: `Tier ${t}`, yes: of.filter((s) => s.stance === "yes").length, no: of.filter((s) => s.stance === "no").length, neutral: of.filter((s) => s.stance === "neutral").length };
  }).filter((r) => r.yes + r.no + r.neutral > 0);
  const pVs = against(venue, focus, pChance, "The play-money crowd", whole);
  const lean = balance?.reliable ? balance.word : null;
  const pub: VoiceSide = {
    chance: pChance,
    n: play.length,
    stance: balance ? balance.now : null,
    summary:
      (play.length ? `A play-money crowd puts "${view.label}" at ${pct(pChance!)} (${play.map((s) => s.name).join(", ")}; no money behind it). ` : "") +
      (balance ? balance.line : "No matched story about this question is stored.") +
      (own.length ? ` ${own.length} ${own.length === 1 ? "item is" : "items are"} an official source or a party's own release: listed as its own voice, not counted.` : ""),
    trend: balance && balance.now.n + balance.prior.n > 0 ? `Trend: ${balance.trend === "no earlier week" ? "no stories in the 7 days before to compare" : `${balance.trend === "unchanged" ? "unchanged from" : `${balance.trend} than`} the 7 days before (${balance.prior.yes} yes, ${balance.prior.no} no, ${balance.prior.neutral} neutral then)`}.` : "Trend: nothing to follow.",
    vsMarket: play.length ? pVs.text : balance && lean && (lean === "leans yes" || lean === "leans no") ? `Coverage ${lean}. A stance is a count of headlines, not a chance: it cannot be set against the market's ${focus.price == null ? "price" : pct(focus.price)} in points.` : "Nothing on this side gives a chance to set against the market.",
    items: pItems.slice(0, VOICES_RULE.items),
    more: Math.max(0, pItems.length - VOICES_RULE.items),
  };

  // ---- where the two sides disagree
  const parts: string[] = [];
  const expertsSay = eVs.word === "higher" || eVs.word === "lower" ? eVs.word : null;
  if (eChance != null && pChance != null) {
    const d = eChance - pChance;
    parts.push(Math.abs(d) >= VOICES_RULE.apart ? `Experts ${pct(eChance)}, the play-money crowd ${pct(pChance)}: ${pts(d)} apart, experts ${d > 0 ? "higher" : "lower"}.` : `Experts ${pct(eChance)} and the play-money crowd ${pct(pChance)} are within ${pts(VOICES_RULE.apart)} of each other.`);
  }
  if (lean === "leans yes" || lean === "leans no") {
    const mediaWay = lean === "leans yes" ? "higher" : "lower";
    if (expertsSay && expertsSay !== mediaWay) parts.push(`Coverage ${lean} while experts sit ${expertsSay === "higher" ? "above" : "below"} the market: the two point opposite ways.`);
    else if (expertsSay) parts.push(`Coverage ${lean} and experts sit ${expertsSay === "higher" ? "above" : "below"} the market: the same way.`);
    else if (eChance != null) parts.push(`Coverage ${lean}; experts are in line with the market.`);
  }
  if (quoted.length && balance?.reliable && qCount.yes !== qCount.no && (lean === "leans yes" || lean === "leans no") && (qCount.yes > qCount.no) !== (lean === "leans yes")) parts.push("Quoted forecasts lean the other way from the coverage as a whole.");
  const disagree = parts.length
    ? parts.join(" ")
    : eChance == null && pChance == null && !(balance && balance.now.n > 0)
      ? "Neither side has said anything the site stores about this outcome."
      : eChance == null
        ? "Only the public and media side has spoken: there is no expert reading to set it against."
        : !(balance && balance.now.n > 0) && pChance == null
          ? "Only the expert side has spoken: no public crowd or matched coverage to set it against."
          : "No disagreement can be read: coverage does not lean either way.";
  const match = `${eVs.text} ${pub.vsMarket}`;
  return { v: 1, outcomeId: view.outcomeId, label: view.label, experts, public: pub, disagree, match, byTier };
}

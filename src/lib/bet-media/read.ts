// "What the media is saying" about one event: the reading the card shows (betsmedia, 2026-12-08). Pure.
//
// From the stored headlines that are ABOUT the event (relevance.ts) and GOOD enough to show (quality.ts):
//   - distinct stories in the last 1, 7 and 14 days (syndicated copies of one story count once and are folded under the
//     original as "+N outlets"), set against the event's own usual: the mean per day over the 13 days before the last
//     day. A SPIKE is at least 3 stories in the last day and at least 3 times that usual;
//   - the TONE of the headlines toward each leading outcome, from a small word list with negation (TONE_TERMS). It is
//     the tone of the wording, not the truth of anything and not a forecast;
//   - at most five headlines to show: official sources first, then by source tier, then the most specific match, then
//     the newest, at most two from one outlet; tier 3 only when nothing better exists; a labelled opinion piece last;
//   - one plain summary line built from those tags.
// When nothing in 14 days qualifies, the newest qualifying headline of the last 60 days is shown as "older
// background"; when nothing does, the reading says so. Never filler.
//
// Copyright: a reading holds headline, outlet, time and link only.
import { matchHeadline, norm, profileOf, type EventIn, type Profile } from "./relevance.ts";
import { qualityOf, type FactKind, type Tier } from "./quality.ts";

export const TONE_VERSION = 1;
export const READ_RULE = Object.freeze({ days: 14, olderDays: 60, show: 5, fold: 15, perOutlet: 2, spikeMin: 3, spikeTimes: 3, toneMin: 2 });

export type Article = { id: string; title: string; outlet: string; source: string; url: string; /** ISO time the feed gave, else when the site first saw it. */ at: string };

export type ShownArticle = {
  title: string;
  outlet: string;
  url: string;
  at: string;
  tier: Tier;
  official: boolean;
  label: "opinion" | "less established source" | "older background" | null;
  /** Why it is on this card: "names J.D. Vance and the 2028 presidential nomination". */
  reason: string;
  /** The kind of fact the headline reports, as a short neutral clause. */
  clause: string | null;
  fact: FactKind | null;
  outcomeIds: string[];
  /** Other outlets that carried the same story. */
  also: string[];
  tone: number;
};

export type ToneRow = { outcomeId: string | null; label: string; n: number; score: number; word: ToneWord };
export type ToneWord = "positive" | "slightly positive" | "neutral" | "slightly negative" | "negative";

export type MediaRead = {
  v: 1;
  at: string;
  /** coverage: at least one good story in 14 days. older: only older background. none: nothing reliable. not-news: not a question news can be matched to. */
  state: "coverage" | "older" | "none" | "not-news";
  why: string | null;
  kind: string;
  n1: number;
  n7: number;
  n14: number;
  outlets: number;
  usual: number | null;
  spike: boolean;
  trend: "rising" | "steady" | "falling" | "quiet";
  tone: ToneRow[];
  shown: ShownArticle[];
  more: ShownArticle[];
  tiers: { official: number; tier1: number; tier2: number; tier3: number };
  summary: string;
  /** Times (ms) of the last day's stories, for the "who moved first" line beside the price path. */
  lastDay: number[];
};

// ------------------------------------------------------------------ tone

/** [term, weight]: lower case words or phrases. Written for politics, markets, sport and awards headlines. */
export const TONE_TERMS: ReadonlyArray<readonly [string, number]> = Object.freeze([
  ["wins", 2], ["won", 2], ["victory", 2], ["landslide", 2], ["cruises", 2], ["sweeps", 2], ["clinches", 2], ["confirmed", 1], ["approved", 1], ["approves", 1], ["endorses", 1], ["endorsed", 1], ["endorsement", 1], ["backs", 1],
  ["leads", 1], ["leading", 1], ["ahead", 1], ["front runner", 1], ["frontrunner", 1], ["favored", 1], ["favorite", 1], ["momentum", 1], ["surges", 1], ["surge", 1], ["soars", 1], ["rallies", 1], ["rally", 1], ["jumps", 1], ["climbs", 1],
  ["rises", 1], ["gains", 1], ["rebounds", 1], ["record high", 2], ["all time high", 2], ["beats", 1], ["tops", 1], ["boost", 1], ["boosts", 1], ["strong", 1], ["clears", 1], ["launches", 1], ["reinstate", 1], ["reinstated", 1], ["reclaim", 1],
  ["breakthrough", 1], ["deal reached", 2], ["agreement reached", 2], ["nominated", 1], ["nomination", 1], ["healthy", 1], ["returns", 1], ["cleared to play", 2], ["upgrade", 1],
  ["loses", -2], ["lost", -2], ["defeat", -2], ["defeated", -2], ["concedes", -2], ["drops out", -2], ["withdraws", -2], ["ends campaign", -2], ["rules out", -2], ["shuts down", -1], ["shoots down", -1], ["snub", -1], ["snubbed", -1],
  ["trails", -1], ["trailing", -1], ["behind", -1], ["slides", -1], ["slips", -1], ["falls", -1], ["fall", -1], ["drops", -1], ["plunges", -2], ["tumbles", -2], ["crash", -2], ["crashes", -2], ["sinks", -1], ["slump", -1], ["lows", -1],
  ["scandal", -2], ["indicted", -2], ["charged", -2], ["convicted", -2], ["arrested", -2], ["lawsuit", -1], ["sued", -1], ["probe", -1], ["investigation", -1], ["subpoena", -1], ["fired", -2], ["ousted", -2], ["resigns", -2], ["steps down", -2], ["step down", -2],
  ["slams", -1], ["slam", -1], ["criticized", -1], ["backlash", -1], ["under pressure", -1], ["setback", -1], ["struggles", -1], ["weak", -1], ["warns", -1], ["warning", -1], ["fears", -1], ["losses", -1], ["loss", -1], ["underwater", -1],
  ["injury", -1], ["injured", -2], ["out for", -2], ["suspended", -2], ["delays", -1], ["delayed", -1], ["blocked", -1], ["rejects", -1], ["rejected", -1], ["collapse", -2], ["call off", -2], ["calls off", -2], ["failed", -1], ["fails", -1], ["bomb", -1], ["downgrade", -1],
]);
const NEGATORS = ["not", "no", "never", "without", "won t", "isn t", "doesn t", "didn t", "fails to", "failed to", "denies", "avoids", "averts"];
const TERMS = [...TONE_TERMS].sort((a, b) => b[0].split(" ").length - a[0].split(" ").length || b[0].length - a[0].length);

/** The tone of one headline's wording, -2..+2: weighted words, the sign flipped when a negation stands within three words before. */
export function toneOf(headline: string): number {
  const words = norm(headline).replace(/[^a-z0-9]+/g, " ").trim().split(" ");
  const used = new Array<boolean>(words.length).fill(false);
  let score = 0;
  for (const [term, weight] of TERMS) {
    const t = term.split(" ");
    for (let i = 0; i + t.length <= words.length; i++) {
      if (used[i] || !t.every((w, k) => words[i + k] === w && !used[i + k])) continue;
      for (let k = 0; k < t.length; k++) used[i + k] = true;
      const before = ` ${words.slice(Math.max(0, i - 3), i).join(" ")} `;
      score += NEGATORS.some((n) => before.includes(` ${n} `)) ? -weight : weight;
    }
  }
  return Math.max(-2, Math.min(2, score));
}
export const toneWord = (x: number): ToneWord => (x >= 0.75 ? "positive" : x >= 0.25 ? "slightly positive" : x <= -0.75 ? "negative" : x <= -0.25 ? "slightly negative" : "neutral");

// ------------------------------------------------------------------ copies of one story

const titleKey = (t: string) => norm(t).replace(/\s+[-|–—]\s+[^-|–—]{2,40}$/u, "").replace(/[^a-z0-9]+/g, " ").trim();
/** Two headlines are one story when their words are the same, or eight in ten are shared on titles of six words or more. */
export function sameStory(a: string, b: string): boolean {
  const x = titleKey(a);
  const y = titleKey(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const wa = new Set(x.split(" "));
  const wb = new Set(y.split(" "));
  if (wa.size < 6 || wb.size < 6) return false;
  let both = 0;
  for (const w of wa) if (wb.has(w)) both++;
  return both / Math.max(wa.size, wb.size) >= 0.8;
}

// ------------------------------------------------------------------ the reading

type Cand = ShownArticle & { ms: number; specific: number; opinion: boolean };

function candidates(p: Profile, e: EventIn, articles: readonly Article[], now: number, days: number): Cand[] {
  const out: Cand[] = [];
  for (const a of articles) {
    const ms = Date.parse(a.at);
    if (!Number.isFinite(ms)) continue;
    const m = matchHeadline(p, a.title, ms, now, e.closesAt, days);
    if (!m) continue;
    const q = qualityOf(a.title, a.outlet, a.source, a.url);
    if (!q.show || q.tier === 0) continue;
    out.push({ title: a.title, outlet: a.outlet.replace(/\s+on MSN$/i, ""), url: a.url, at: new Date(ms).toISOString(), tier: q.tier, official: q.official, label: q.label, reason: m.reason, clause: q.clause, fact: q.fact, outcomeIds: m.outcomeIds, also: [], tone: toneOf(a.title), ms, specific: m.specific, opinion: q.label === "opinion" });
  }
  // One story once: the copy from the best source stands (the earliest among equals), the rest are "+N outlets".
  out.sort((a, b) => Number(b.official) - Number(a.official) || a.tier - b.tier || a.ms - b.ms);
  const stories: Cand[] = [];
  for (const c of out) {
    const same = stories.find((s) => s.url === c.url || sameStory(s.title, c.title));
    if (same) {
      if (same.outlet !== c.outlet && !same.also.includes(c.outlet)) same.also.push(c.outlet);
      continue;
    }
    stories.push(c);
  }
  return stories;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const FACT_WORD: Record<FactKind, string> = { announcement: "announcements", figure: "results and figures", legal: "legal steps", data: "polls and data", statement: "statements", talks: "talks and bids" };

/**
 * The reading for one event from the stored headlines. `lead` names the outcomes the tone is read toward (the card's
 * leading outcomes, in order); with none, the tone is toward the question as a whole.
 */
export function readMedia(e: EventIn, articles: readonly Article[], now: number, lead: ReadonlyArray<{ id: string; label: string }> = [], profile?: Profile): MediaRead {
  const p = profile ?? profileOf(e);
  const at = new Date(now).toISOString();
  const empty: MediaRead = { v: 1, at, state: "none", why: null, kind: p.kind, n1: 0, n7: 0, n14: 0, outlets: 0, usual: null, spike: false, trend: "quiet", tone: [], shown: [], more: [], tiers: { official: 0, tier1: 0, tier2: 0, tier3: 0 }, summary: `No reliable coverage of this event found in the last ${READ_RULE.days} days.`, lastDay: [] };
  if (p.none) return { ...empty, state: "not-news", why: p.none, summary: `No news is matched to this bet: it is ${p.none}.` };
  let stories = candidates(p, e, articles, now, READ_RULE.days);
  // Tier 3 only when nothing better exists.
  if (stories.some((s) => s.tier < 3)) stories = stories.filter((s) => s.tier < 3);
  if (!stories.length) {
    const older = candidates(p, e, articles, now, READ_RULE.olderDays).filter((s) => s.tier < 3).sort((a, b) => b.ms - a.ms)[0];
    if (!older) return empty;
    const { ms: _ms, specific: _s, opinion: _o, ...keep } = older;
    void _ms; void _s; void _o;
    return { ...empty, state: "older", shown: [{ ...keep, label: "older background" }], summary: `No reliable coverage in the last ${READ_RULE.days} days; one older story is shown as background.` };
  }
  const DAY = 86400_000;
  const within = (d: number) => stories.filter((s) => now - s.ms <= d * DAY).length;
  const n1 = within(1);
  const n7 = within(7);
  const n14 = stories.length;
  const usual = (n14 - n1) / 13;
  const spike = n1 >= READ_RULE.spikeMin && n1 >= READ_RULE.spikeTimes * usual;
  const prior = n14 - n7;
  const trend: MediaRead["trend"] = n14 < 3 ? "quiet" : n7 >= 3 && n7 > 1.5 * prior ? "rising" : prior >= 3 && n7 < prior / 1.5 ? "falling" : "steady";
  // Official first, then tier, then the most specific match, then the newest; an opinion piece last.
  const ranked = [...stories].sort((a, b) => Number(a.opinion) - Number(b.opinion) || Number(b.official) - Number(a.official) || a.tier - b.tier || b.specific - a.specific || b.ms - a.ms);
  const perOutlet = new Map<string, number>();
  const shown: Cand[] = [];
  const rest: Cand[] = [];
  for (const s of ranked) {
    const n = perOutlet.get(s.outlet) ?? 0;
    if (shown.length < READ_RULE.show && n < READ_RULE.perOutlet) {
      shown.push(s);
      perOutlet.set(s.outlet, n + 1);
    } else rest.push(s);
  }
  const strip = (c: Cand): ShownArticle => {
    const { ms: _ms, specific: _s, opinion: _o, ...keep } = c;
    void _ms; void _s; void _o;
    return keep;
  };
  const toneFor = (id: string | null, label: string, rows: Cand[]): ToneRow | null => {
    if (rows.length < READ_RULE.toneMin) return null;
    const score = rows.reduce((s, r) => s + r.tone, 0) / rows.length;
    return { outcomeId: id, label, n: rows.length, score: Math.round(score * 100) / 100, word: toneWord(score) };
  };
  const tone: ToneRow[] = [];
  for (const o of lead.slice(0, 3)) {
    const row = toneFor(o.id, o.label, stories.filter((s) => s.outcomeIds.includes(o.id)));
    if (row) tone.push(row);
  }
  if (!tone.length) {
    const row = toneFor(null, "this question", stories);
    if (row) tone.push(row);
  }
  const tiers = { official: stories.filter((s) => s.official).length, tier1: stories.filter((s) => !s.official && s.tier === 1).length, tier2: stories.filter((s) => s.tier === 2).length, tier3: stories.filter((s) => s.tier === 3).length };
  const outlets = new Set(stories.flatMap((s) => [s.outlet, ...s.also])).size;
  const facts = new Map<FactKind, number>();
  for (const s of stories) if (s.fact) facts.set(s.fact, (facts.get(s.fact) ?? 0) + 1);
  const top = [...facts].sort((a, b) => b[1] - a[1])[0];
  const head = spike ? "Coverage spiked" : trend === "rising" ? "Coverage is rising" : trend === "falling" ? "Coverage is fading" : trend === "quiet" ? "Light coverage" : "Coverage is steady";
  const toneText = tone.length ? `; tone ${tone.map((t) => `toward ${t.label} ${t.word}`).join(", ")}` : "; too few headlines to read a tone";
  const summary = `${head}: ${plural(n7, "story", "stories")} in 7 days (${n1} in the last day, ${n14} in 14) from ${plural(outlets, "outlet")}${top && top[1] * 2 > n14 ? `, mostly ${FACT_WORD[top[0]]}` : ""}${toneText}.`;
  return { v: 1, at, state: "coverage", why: null, kind: p.kind, n1, n7, n14, outlets, usual: Math.round(usual * 100) / 100, spike, trend, tone, shown: shown.map(strip), more: rest.slice(0, READ_RULE.fold).map(strip), tiers, summary, lastDay: stories.filter((s) => now - s.ms <= DAY).map((s) => s.ms).sort((a, b) => a - b) };
}

/** The compact chip's media word: "media ↑", "media ↓", "media steady", "media quiet", "no media". */
export function mediaChip(m: Pick<MediaRead, "state" | "trend" | "spike"> | null | undefined): string {
  if (!m || m.state === "none" || m.state === "not-news") return "no media";
  if (m.state === "older") return "media quiet";
  return m.spike || m.trend === "rising" ? "media ↑" : m.trend === "falling" ? "media ↓" : m.trend === "quiet" ? "media quiet" : "media steady";
}

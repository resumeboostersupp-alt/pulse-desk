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
// TWO TIERS (betsmedia2, 2026-12-09), so a card is never just empty:
//   1. "About this question": the strict matcher above, unchanged in its bar.
//   2. "Background: about the people and topic in it": stories that clear the QUALITY bar (tier 1 or 2, a reported
//      fact) and name one of the event's people, bodies or teams, but are not about its question. At most three, the
//      newest first, each saying which name it matched, labelled "background, not about this bet". Background never
//      feeds the counts, the tone, the summary or the forward test.
// When both are empty the reading carries what was SEARCHED (the names, the days, how many stored headlines, which
// sources are read and which are not), so the empty state says why.
//
// RESEARCH-ONLY headlines (a licensed feed the site may read but not show) are matched and counted; they are never in
// a shown, folded or background list. The reading says how many there were.
//
// Copyright: a reading holds headline, outlet, time and link only.
import { matchHeadline, norm, plainWord, profileOf, type EventIn, type Profile } from "./relevance.ts";
import { qualityOf, type FactKind, type Tier } from "./quality.ts";
import { TEAMS } from "./teams.ts";
import { balanceOf, stanceOf, stanceReliable, type Stance, type StanceBalance } from "./stance.ts";

export const TONE_VERSION = 1;
export const READ_RULE = Object.freeze({ days: 14, longDays: 30, longIfCloseDays: 30, olderDays: 60, show: 5, fold: 15, perOutlet: 2, spikeMin: 3, spikeTimes: 3, toneMin: 2 });

export type Article = { id: string; title: string; outlet: string; source: string; url: string; /** ISO time the feed gave, else when the site first saw it. */ at: string; /** True for a licensed feed the site may read but not show: matched and counted, never listed. */ hidden?: boolean };

export type BackgroundArticle = { title: string; outlet: string; url: string; at: string; tier: Tier; official: boolean; /** Which of the event's names the headline uses. */ entity: string; label: "background, not about this bet" };
/** What was looked through, for the empty state. */
export type Searched = { names: string[]; question: string; days: number; headlines: number; on: string[]; off: Array<{ name: string; why: string }>; /** The searches made for THIS question in the last 14 days, newest first (betsmedia3): which reader, when, the words, and how many headlines came back. Empty: none yet. */ asks?: SearchAsk[] };
export type SearchAsk = { reader: string; day: string; query: string; found: number; status: number | null };
export const BACKGROUND_RULE = Object.freeze({ show: 3, perName: 2, days: 14 });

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
  /** Stance toward YES on each of the card's leading outcomes (stance.ts), with the words that decided it. */
  stance?: ArticleStance[];
};
/** `o` is the outcome's id (null for a question with no listed outcome, read as its Yes). */
export type ArticleStance = { o: string | null; s: Stance; cue: string | null; why: string };
export type OutcomeStance = { outcomeId: string | null; label: string; balance: StanceBalance };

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
  /** betsmedia4: the window the reading counts (14 days; 30 for a question closing more than 30 days out) and the stories in it. */
  windowDays?: number;
  nWindow?: number;
  /** ISO time of the newest counted story. */
  newest?: string | null;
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
  /** Tier 2 (betsmedia2): stories about the event's people or topic, not its question. Never counted. */
  background?: BackgroundArticle[];
  /** What was searched; set by the step that knows the stored headlines and the sources. */
  searched?: Searched;
  /** Matched stories from a research-only feed: counted above, not listed. */
  hiddenStories?: number;
  /** The coverage mood toward the card's focus outcome (sentiment4), attached by cardReadings; never stored in bet_media. */
  mood?: import("../sentiment4/card.ts").CardMood | null;
  /** The balance of stance toward each leading outcome over 7 days and the 7 before (betsmedia3). Absent on a reading written before it. */
  stance?: OutcomeStance[];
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

type Cand = ShownArticle & { ms: number; specific: number; opinion: boolean; hidden: boolean };

/** The outcomes a reading's stance is read toward: the card's leading three, or the question's own Yes. */
export const stanceTargets = (lead: ReadonlyArray<{ id: string; label: string }>): Array<{ id: string; label: string }> => (lead.length ? lead.slice(0, 3).map((l) => ({ id: l.id, label: l.label })) : [{ id: "", label: "Yes" }]);

/**
 * The stance balance toward one outcome from a reading's listed stories: for a reading stored before stance was
 * written, or an outcome outside its leading three. Only the listed stories (at most twenty) are counted, which the
 * caller says.
 */
export function stanceFromListed(e: EventIn, target: { id: string; label: string }, m: Pick<MediaRead, "shown" | "more">, now: number): StanceBalance {
  const p = profileOf(e);
  return balanceOf([...m.shown, ...m.more].filter((a) => a.label !== "older background" && !a.official).map((a) => ({ ms: Date.parse(a.at), outlet: a.outlet, stance: stanceOf(e, target, a.title, p).stance })).filter((x) => Number.isFinite(x.ms)), now);
}

function candidates(p: Profile, e: EventIn, articles: readonly Article[], now: number, days: number): Cand[] {
  const out: Cand[] = [];
  for (const a of articles) {
    const ms = Date.parse(a.at);
    if (!Number.isFinite(ms)) continue;
    const m = matchHeadline(p, a.title, ms, now, e.closesAt, days);
    if (!m) continue;
    const q = qualityOf(a.title, a.outlet, a.source, a.url);
    if (!q.show || q.tier === 0) continue;
    out.push({ title: a.title, outlet: a.outlet.replace(/\s+on MSN$/i, ""), url: a.url, at: new Date(ms).toISOString(), tier: q.tier, official: q.official, label: q.label, reason: m.reason, clause: q.clause, fact: q.fact, outcomeIds: m.outcomeIds, also: [], tone: toneOf(a.title), ms, specific: m.specific, opinion: q.label === "opinion", hidden: a.hidden === true });
  }
  // One story once: the copy from the best source stands (the earliest among equals), the rest are "+N outlets".
  // A story the site may show stands for its copies, ahead of a research-only copy of the same story.
  out.sort((a, b) => Number(a.hidden) - Number(b.hidden) || Number(b.official) - Number(a.official) || a.tier - b.tier || a.ms - b.ms);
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
  /** Tier 2 is added to a reading with no on-question story in 14 days, and to one with coverage (after its own stories). */
  const withBackground = (r: MediaRead, used: ReadonlyArray<{ url: string; title: string }> = []): MediaRead => {
    const background = backgroundOf(p, e, articles, now, [...used, ...r.shown], lead);
    if (!background.length) return r;
    const names = [...new Set(background.map((b) => b.entity))];
    const tail = ` ${background.length === 1 ? "One background story" : `${background.length} background stories`} about ${names.slice(0, 2).join(" and ")}${names.length > 2 ? " and others" : ""} ${background.length === 1 ? "is" : "are"} below, labelled: not about this bet.`;
    return { ...r, background, summary: r.state === "coverage" ? r.summary : `${r.summary}${tail}` };
  };
  if (p.none) return withBackground({ ...empty, state: "not-news", why: p.none, summary: `No news is matched to this bet: it is ${p.none}.` });
  // A slow question (closing more than 30 days out) is read over 30 days (betsmedia4); n1, n7 and n14 keep their meaning.
  const closeMs = e.closesAt ? Date.parse(e.closesAt) : NaN;
  const win = Number.isFinite(closeMs) && closeMs - now > READ_RULE.longIfCloseDays * 86400_000 ? READ_RULE.longDays : READ_RULE.days;
  let stories = candidates(p, e, articles, now, win);
  // Tier 3 only when nothing better exists.
  if (stories.some((s) => s.tier < 3)) stories = stories.filter((s) => s.tier < 3);
  if (!stories.length) {
    const older = candidates(p, e, articles, now, READ_RULE.olderDays).filter((s) => s.tier < 3 && !s.hidden).sort((a, b) => b.ms - a.ms)[0];
    if (!older) return withBackground(empty);
    const { ms: _ms, specific: _s, opinion: _o, hidden: _h, ...keep } = older;
    void _ms; void _s; void _o; void _h;
    return withBackground({ ...empty, state: "older", shown: [{ ...keep, label: "older background" }], summary: `No reliable coverage in the last ${READ_RULE.days} days; one older story is shown as background.` });
  }
  const DAY = 86400_000;
  const within = (d: number) => stories.filter((s) => now - s.ms <= d * DAY).length;
  const n1 = within(1);
  const n7 = within(7);
  const n14 = within(14);
  const nWindow = stories.length;
  const usual = (n14 - n1) / 13;
  const spike = n1 >= READ_RULE.spikeMin && n1 >= READ_RULE.spikeTimes * usual;
  const prior = n14 - n7;
  const trend: MediaRead["trend"] = n14 < 3 ? "quiet" : n7 >= 3 && n7 > 1.5 * prior ? "rising" : prior >= 3 && n7 < prior / 1.5 ? "falling" : "steady";
  // Official first, then tier, then the most specific match, then the newest; an opinion piece last.
  const hiddenStories = stories.filter((s) => s.hidden).length;
  const ranked = stories.filter((s) => !s.hidden).sort((a, b) => Number(a.opinion) - Number(b.opinion) || Number(b.official) - Number(a.official) || a.tier - b.tier || b.specific - a.specific || b.ms - a.ms);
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
  // Stance toward each leading outcome, per story and as a balance (stance.ts). Read from the headline alone. An
  // official source or a party's own release is its own voice: it carries a stance tag and is not counted as media.
  const targets = stanceTargets(lead);
  const stanceOfStory = new Map<Cand, ArticleStance[]>();
  for (const s of stories) stanceOfStory.set(s, targets.map((t) => ({ o: t.id || null, ...(({ stance: st, cue, why }) => ({ s: st, cue, why }))(stanceOf(e, t, s.title, p)) })));
  const reliable = stanceReliable();
  const stance: OutcomeStance[] = targets.map((t, i) => ({ outcomeId: t.id || null, label: t.label, balance: balanceOf(stories.filter((s) => !s.official).map((s) => ({ ms: s.ms, outlet: s.outlet, stance: stanceOfStory.get(s)![i].s })), now, reliable) }));
  const strip = (c: Cand): ShownArticle => {
    const { ms: _ms, specific: _s, opinion: _o, hidden: _h, ...keep } = c;
    void _ms; void _s; void _o; void _h;
    return { ...keep, stance: stanceOfStory.get(c) };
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
  const outlets = new Set(stories.flatMap((s) => (s.hidden ? [] : [s.outlet, ...s.also]))).size + (hiddenStories ? 1 : 0);
  const facts = new Map<FactKind, number>();
  for (const s of stories) if (s.fact) facts.set(s.fact, (facts.get(s.fact) ?? 0) + 1);
  const top = [...facts].sort((a, b) => b[1] - a[1])[0];
  const head = spike ? "Coverage spiked" : trend === "rising" ? "Coverage is rising" : trend === "falling" ? "Coverage is fading" : trend === "quiet" ? "Light coverage" : "Coverage is steady";
  const toneText = tone.length ? `; tone ${tone.map((t) => `toward ${t.label} ${t.word}`).join(", ")}` : "; too few headlines to read a tone";
  const hiddenText = hiddenStories ? ` ${plural(hiddenStories, "of them is", "of them are")} from a licensed feed this site may read but not show.` : "";
  const summary = `${head}: ${plural(n7, "story", "stories")} in 7 days (${n1} in the last day, ${n14} in 14${win > 14 ? `, ${nWindow} in ${win}` : ""}) from ${plural(outlets, "outlet")}${top && top[1] * 2 > n14 ? `, mostly ${FACT_WORD[top[0]]}` : ""}${toneText}.${hiddenText}`;
  const read: MediaRead = { v: 1, at, state: "coverage", why: null, kind: p.kind, n1, n7, n14, windowDays: win, nWindow, newest: new Date(Math.max(...stories.map((x) => x.ms))).toISOString(), outlets, usual: Math.round(usual * 100) / 100, spike, trend, tone, shown: shown.map(strip), more: rest.slice(0, READ_RULE.fold).map(strip), tiers, summary, lastDay: stories.filter((s) => now - s.ms <= DAY).map((s) => s.ms).sort((a, b) => a - b), ...(hiddenStories ? { hiddenStories } : {}), stance };
  // Every on-question story counts as used, shown or folded, so none comes back as background.
  return withBackground(read, stories);
}

/**
 * Tier 2: stories about the event's people, bodies or teams that are NOT about its question. From a tier 1 or 2
 * source, passing the headline rules, in the last 14 days, the newest first, at most two per name and three in all.
 * A coin, a party or a city is not a name here (every crypto headline names Bitcoin), and neither is the weather.
 */
export function backgroundOf(p: Profile, e: EventIn, articles: readonly Article[], now: number, used: ReadonlyArray<{ url: string; title: string }>, lead: ReadonlyArray<{ id: string; label: string }> = []): BackgroundArticle[] {
  if (p.kind === "weather" || p.kind === "asset-price") return [];
  // A "person" read from two capitalised words may be no person at all ("Largest Company", "New York"): one counts
  // only when its FULL name stands in some stored headline. After that its shorter spellings count too.
  const titles = articles.map((a) => norm(a.title));
  const names = backgroundNames(p, lead).filter((x) => !x.full || titles.some((h) => x.full!.test(h)));
  if (!names.length) return [];
  const out: Array<BackgroundArticle & { ms: number }> = [];
  const DAYMS = 86400_000;
  for (const a of articles) {
    if (a.hidden) continue;
    const ms = Date.parse(a.at);
    if (!Number.isFinite(ms) || ms > now + 3600_000 || now - ms > BACKGROUND_RULE.days * DAYMS) continue;
    if (used.some((u) => u.url === a.url)) continue;
    const h = norm(a.title);
    const hit = names.find((x) => x.re.test(h));
    if (!hit) continue;
    const q = qualityOf(a.title, a.outlet, a.source, a.url);
    if (!q.show || q.tier === 0 || q.tier === 3 || q.label === "opinion" || !q.fact) continue;
    out.push({ title: a.title, outlet: a.outlet.replace(/\s+on MSN$/i, ""), url: a.url, at: new Date(ms).toISOString(), tier: q.tier, official: q.official, entity: hit.name, label: "background, not about this bet", ms });
  }
  out.sort((a, b) => b.ms - a.ms);
  const kept: BackgroundArticle[] = [];
  const perName = new Map<string, number>();
  for (const c of out) {
    if (kept.length >= BACKGROUND_RULE.show) break;
    if ((perName.get(c.entity) ?? 0) >= BACKGROUND_RULE.perName) continue;
    if (kept.some((k) => sameStory(k.title, c.title)) || used.some((u) => sameStory(u.title, c.title))) continue;
    perName.set(c.entity, (perName.get(c.entity) ?? 0) + 1);
    const { ms: _ms, ...keep } = c;
    void _ms;
    kept.push(keep);
  }
  return kept;
}

const escRe = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const nameRe = (alts: string[]) => new RegExp(`(?<![a-z0-9])(?:${alts.map(escRe).join("|")})(?:'s|s')?(?![a-z0-9])`, "i");
const NICKS = new Set(TEAMS.map((x) => norm(x.nick)));

/**
 * The names background may hang on, each with the spellings that count:
 *   - a PERSON in the title or among the leading outcomes, by the spellings the matcher already allows (a surname alone
 *     only when it is long, uncommon and not shared with another name in the title);
 *   - a body, company or place in the TITLE, by its full name only, when that name is not an ordinary word;
 *   - a team of a game whose league is known, by nickname or full name, never by its city alone.
 * Names that are a topic for everything (the president, the parties, a country) are left out.
 */
export function backgroundNames(p: Profile, lead: ReadonlyArray<{ id: string; label: string }> = []): Array<{ name: string; re: RegExp; /** For a person: the full name, which must be seen once before a shorter spelling counts. */ full?: RegExp }> {
  const leadIds = new Set(lead.map((l) => l.id));
  const out: Array<{ name: string; re: RegExp; full?: RegExp }> = [];
  for (const x of p.entities) {
    const full = norm(x.name).replace(/^the /, "");
    if (full.length < 4 || BACKGROUND_NOT.test(full)) continue;
    if (p.kind === "game") {
      const alts = x.alts.filter((a) => NICKS.has(a) || (a.includes(" ") && [...NICKS].some((n) => a.endsWith(` ${n}`))));
      if (alts.length) out.push({ name: x.name, re: nameRe(alts) });
      continue;
    }
    if (x.kind === "person") {
      if (x.from === "outcome" && leadIds.size && !x.outcomeIds.some((i) => leadIds.has(i))) continue;
      const alts = x.alts.filter((a) => !BACKGROUND_NOT.test(a));
      if (alts.length) out.push({ name: x.name, re: nameRe(alts), full: nameRe([full]) });
      continue;
    }
    if (x.kind !== "name" || x.from !== "title") continue;
    const words = full.split(/[^a-z0-9&]+/).filter(Boolean);
    if (words.length === 1 ? plainWord(words[0]) : words.every((w) => plainWord(w))) continue;
    out.push({ name: x.name, re: nameRe([full]) });
  }
  return out;
}
/** Names too broad to be a topic by themselves: the president, the parties, countries and markets as a whole. */
const BACKGROUND_NOT = /^(?:new york|los angeles|chicago|houston|boston|miami|dallas|washington|london|paris|san francisco|las vegas|new jersey|new england|north carolina|south carolina|new hampshire|new mexico|north dakota|south dakota|west virginia|rhode island|us|usa|america|united states|china|russia|europe|uk|india|israel|iran|congress|senate|house|white house|supreme court|democrats?|republicans?|the fed|fed|federal reserve|nfl|nba|mlb|nhl|ncaa|ai|bitcoin|ethereum|crypto|trump|donald trump|biden|joe biden|wall street|treasury|government|google|apple|amazon|microsoft|meta|tesla|nvidia)$/;

/** The compact chip's media word: "media ↑", "media ↓", "media steady", "media quiet", "no media". */
export function mediaChip(m: Pick<MediaRead, "state" | "trend" | "spike" | "background"> | null | undefined): string {
  if (m && m.state !== "coverage" && m.state !== "older" && m.background?.length) return "background only";
  if (!m || m.state === "none" || m.state === "not-news") return "no media";
  if (m.state === "older") return "media quiet";
  return m.spike || m.trend === "rising" ? "media ↑" : m.trend === "falling" ? "media ↓" : m.trend === "quiet" ? "media quiet" : "media steady";
}

/** A reading older than this is marked stale on the card: the bets run rewrites every reading about every half hour. */
export const READING_STALE_HOURS = 3;
/**
 * The stale line for a stored reading (betsmedia3 stage C, item 7: a failing or stale step shows its age, never a silent
 * blank). Null while fresh; an unreadable time is stale too.
 */
export function staleReading(at: string | null | undefined, now: number): string | null {
  const t = at ? Date.parse(at) : NaN;
  if (!Number.isFinite(t)) return "Stale: this reading has no time, so how old it is cannot be said.";
  const h = (now - t) / 3600_000;
  if (h <= READING_STALE_HOURS) return null;
  const age = h < 48 ? `${Math.round(h)} hours` : `${Math.round(h / 24)} days`;
  return `Stale: this reading is ${age} old; the matching step normally rewrites it every half hour, so newer stories may be missing.`;
}

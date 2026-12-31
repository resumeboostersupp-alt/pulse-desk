// "What people are saying" (sentiment3, 2026-12-12): the shapes and the pure assembly behind the block on every
// market page. The reading itself is src/lib/sentiment-core (pure, shared with the bet cards); the store reads are
// in sentiment3.server.ts. This file is pure: given stored headlines and stored expert readings it builds the view.
//
// TWO COLUMNS, NEVER MERGED.
//   EXPERTS           what people with money or a filing duty did: option traders, short sellers, company insiders,
//                     funds in the futures report, analysts whose actions reached a headline. Each is mapped to
//                     -1..+1 by its own stated rule; the blend is their plain mean and is UNTESTED (badge), its parts
//                     always listed. The company's own releases are listed here as "the company itself", unscored.
//   PUBLIC AND MEDIA  what independent outlets wrote about the asset. The public's own posts are NOT read: every
//                     social source refused or needs an account (src/lib/ingest/refused-hosts.ts). The column says so.
// The media lean is worded as a lean only for a class of asset whose stance rule cleared the bar on hand labels
// (sentiment-core/measured.ts). Today none does, so the column shows the counts and the stories and says "unclear".
import { moveOf, spreadOf, type NsMoves, type NsSpread } from "./media5/news-sentiment.ts";
import { stanceGateV4, stanceOfV4, STANCE_V4_MEASURED } from "./media7/stance-v4.ts";

/** media7: which stance reader a view uses. The pages read v4 (passed 2026-12-20-media7-scorer-v4); the daily records
 * behind five forward records (SENTIMENT3_VERSION 1) keep v3, the version those records name. */
export type S3Reader = "rules-v3" | "rules-v4";
import {
  aggregate, analystActionOf, analystActionText, blendExperts, coinEntity, companyEntity, countsAsMedia, disagreement, foldSyndicated, fundEntity, leanWord, macroEntity, outletOf, pickInformative, relevanceOf,
  RELEVANCE_MEASURED, STANCE_MEASURED, stanceGate, stanceOf, TIER_WORD, toneGate, topicsOf, VOICE_WORD, WEIGHTS,
  type AssetClass, type ToneGate, type Disagreement, type EntityProfile, type ExpertPart, type ExpertScore, type Gate, type Level, type MediaScore, type Stance, type Tier, type Topic, type Voice,
} from "./sentiment-core/index.ts";

export const SENTIMENT3_VERSION = 1;
export const BLEND_TEST_ID = "2026-12-12-sentiment3-expert-blend-forward";
export const MEDIA_TEST_ID = "2026-12-12-sentiment3-media-score-forward";

export type S3Kind = "equity" | "crypto" | "futures" | "fx";
export type RawHeadline = { title: string; snippet?: string | null; url: string; at: string; outlet: string; source: string; alsoOn?: string[]; /** sentiment6: the feed gave no publish time; `at` is when the site first saw it. */ undated?: boolean };
export type S3Item = {
  title: string;
  url: string;
  at: string;
  outlet: string;
  tier: Tier;
  tierWord: string;
  voice: Voice;
  level: Level;
  levelWhy: string;
  stance: Stance;
  stanceWhy: string;
  /** The words that decided the stance, for the chip's hover. */
  cues: string[];
  topics: Topic[];
  /** "UBS upgraded to Buy from Neutral" when the headline reports a broker's action. */
  analyst: string | null;
  analystDir: 1 | -1 | 0 | null;
  alsoOn: string[];
  counted: boolean;
  /** sentiment6: no publish time was stored (`at` is the first sight); never the score's as-of. */
  undated?: boolean;
};
export type ReaderState = { name: string; readAt: string | null; ageHours: number | null; stale: boolean; note: string };
export type S3View = {
  version: number;
  /** media7: the stance reader (absent on views stored before it). */
  reader?: S3Reader;
  symbol: string;
  kind: S3Kind;
  cls: AssetClass;
  name: string;
  at: string;
  /** False when the site has no name list for this asset, so no headline can be matched to it. */
  matched: boolean;
  /** sentiment6: a fund read as the market it holds (register rule 3): that market's row and its short name. */
  tracks?: { row: string; short: string };
  media: {
    score: MediaScore;
    /** Whether the lean is worded (the class's stance rule cleared the bar, and sentiment7's no-lean rule lets the class show a tone), and why or why not. */
    gate: Gate;
    /** sentiment7 (register 2026-12-22-sentiment7-no-lean-and-v3 rule 1): whether this class shows any tone at all; when not, `line` replaces every lean, count by lean, move and stance chip (absent on views stored before it). */
    tone?: ToneGate;
    /** sentiment7 (rule 7): said when more than half of the counted stories came from a feed the site no longer reads. */
    stopped?: string | null;
    word: string;
    picks: S3Item[];
    all: S3Item[];
    counts: { stored: number; about: number; mention: number; unrelated: number; company: number; promoter: number; notCounted: number; independent: number; /** Counted stories in the last 7 days. */ last7: number; /** sentiment6: counted stories with no publish time, left out of the as-of. */ undated?: number };
    /** media5: the score as it stood 24 hours and 7 days ago, from the stories published by then (same rules). */
    moves: NsMoves;
    /** media5: counted stories and distinct outlets behind the score, and the largest outlet's share. */
    spread: NsSpread;
    /** sentiment5: the publish time of the newest counted story (display: the score's as-of), null with none. sentiment6: an undated story never sets it. */
    newestCounted?: string | null;
    /** "Mostly the company's own releases; independent coverage: 3." or null. */
    ownVoiceLine: string | null;
    lookedFor: string;
    publicNote: string;
    crowd: ExpertPart[];
  };
  experts: { blend: ExpertScore; word: string; notRead: string[]; company: S3Item[]; analysts: Array<{ text: string; dir: 1 | -1 | 0; at: string; url: string; outlet: string }> };
  disagreement: Disagreement;
  readers: ReaderState[];
  measured: { stance: string; relevance: string };
  /** Limits of the whole store, said on every page: what share of stored news is companies' own voice, and what is not read at all. */
  limits: string[];
  /** sent3: views of outsiders in the last seven days (src/lib/views/part.ts); null when none may be shown, absent on the daily records. */
  views?: import("./views/part.ts").ViewsPart | null;
  /** media6: the asset's newest stored sentiment features (entity_sentiment_features), or null/absent when none are stored. */
  features?: S3Features | null;
};

/** media6's stored features as the page shows them (see media6/entity.ts; untested until 2026-12-14-media6-entity-features-forward is judged). */
export type S3Features = {
  asOf: string;
  knownAt: string;
  reader: string;
  level: number | null;
  levelPrev: number | null;
  change: number | null;
  surprise: number | null;
  buzz: number;
  novel24h: number;
  usualPerDay: number;
  stories7d: number;
  sources7d: number;
  drivers: Array<{ title: string; url: string; outlet: string; at: string; stance: string; weight: number }>;
};

export function classOf(kind: S3Kind, symbol: string): AssetClass {
  if (kind === "equity") return "equity";
  if (kind === "crypto") return "crypto";
  return macroEntity(symbol)?.cls ?? (kind === "fx" ? "fx" : "commodity");
}

export function entityFor(kind: S3Kind, symbol: string, name: string): EntityProfile | null {
  if (kind === "equity") return companyEntity(symbol, name || symbol);
  if (kind === "crypto") return coinEntity(symbol.replace(/-USDT?$|USDT?$/i, ""), undefined);
  return macroEntity(symbol);
}

export const PUBLIC_NOTE = "The public's own posts are not read: Reddit, X, StockTwits, Bluesky search, Google Trends and Wikipedia page views each refused or need an account, so nothing here stands in for them. This column is what outlets wrote.";

/** Reads every stored headline for one asset: who is speaking, whether it is about the asset, which way it leans, what it is about. */
export function readItems(raw: readonly RawHeadline[], entity: EntityProfile, cls: AssetClass, reader: S3Reader = "rules-v3"): S3Item[] {
  const withOutlet = raw.filter((r) => r.title && Number.isFinite(Date.parse(r.at))).map((r) => ({ ...r, o: outletOf(r.outlet, r.source, r.url, r.title, r.snippet ?? "") }));
  // One story once: a higher-tier copy stands for the story.
  const folded = foldSyndicated(withOutlet.map((r) => ({ ...r, outlet: r.o.name ?? r.outlet })), 72, (a, b) => (a.o.tier === 0 ? 9 : a.o.tier) < (b.o.tier === 0 ? 9 : b.o.tier));
  const out: S3Item[] = [];
  for (const r of folded) {
    const rel = relevanceOf(r.title, r.snippet, entity);
    const st = reader === "rules-v4" ? stanceOfV4(cls, r.title, r.snippet) : stanceOf(cls, r.title, r.snippet);
    const action = rel.level === "about" && cls === "equity" ? analystActionOf(r.title) : null;
    const item: S3Item = {
      title: r.title.replace(/\s+/g, " ").trim().slice(0, 240),
      url: r.url,
      at: r.at,
      outlet: r.o.name ?? (r.outlet || "unnamed outlet"),
      tier: r.o.tier,
      tierWord: r.o.voice === "media" ? TIER_WORD[r.o.tier] : VOICE_WORD[r.o.voice],
      voice: r.o.voice,
      level: rel.level,
      levelWhy: rel.why,
      stance: st.stance,
      stanceWhy: st.why,
      cues: st.cues.filter((c) => c.kind === "view" || st.priceMove !== 0).map((c) => `${c.dir > 0 ? "+" : "−"} ${c.text}${c.where === "summary" ? " (summary)" : ""}`).slice(0, 6),
      topics: topicsOf(r.title, r.snippet ?? ""),
      analyst: action ? analystActionText(action) : null,
      analystDir: action ? action.dir : null,
      alsoOn: [...new Set([...(r.alsoOn ?? [])])].slice(0, 6),
      counted: false,
    };
    if (r.undated) item.undated = true;
    item.counted = countsAsMedia({ tier: item.tier, voice: item.voice, level: item.level });
    out.push(item);
  }
  return out.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

const pct = (x: number | null) => (x == null ? "not measured" : `${Math.round(x * 100)}%`);

export function measuredLines(cls: AssetClass, reader: S3Reader = "rules-v3"): { stance: string; relevance: string } {
  const s = reader === "rules-v4" ? STANCE_V4_MEASURED[cls] : STANCE_MEASURED[cls];
  const r = RELEVANCE_MEASURED[cls];
  const where = (f: string) => (f === "fresh" ? "headlines labelled by hand before the rule ran on them" : f === "holdout first pass" ? "held-out hand-labelled headlines, on the rule's first pass" : "no labelled headlines");
  return {
    stance: s.pairs === 0 ? "Stance has not been measured for this kind of asset." : `Stance (positive, negative or neutral) matched the hand label on ${pct(s.accuracy)} of ${s.pairs} ${where(s.from)}; ${s.leanCalls === 0 ? "it called no lean on them" : `when it called a lean it was right ${s.leanRight} times in ${s.leanCalls}`}${s.wrongWay === 0 ? " and never called the opposite direction" : ` and called the opposite direction ${s.wrongWay} times`}. Its usual miss is reading a real lean as neutral.`,
    relevance: r.pairs === 0 ? "Relevance has not been measured for this kind of asset." : `"About this asset" was right ${pct(r.precision)} of the time it was said and found ${pct(r.recall)} of the stories that were (${r.pairs} ${where(r.from)}).`,
  };
}

/**
 * sentiment7 (register 2026-12-22-sentiment7-no-lean-and-v3 rule 7): Nasdaq.com's per-ticker feed has refused the
 * site's reader since 2026-12-14, so its stored stories leave the 37-day window by about 2027-01-20 and a stock that
 * leaned on it will show fewer stories, then none. Said when more than half of the counted stories came from it.
 */
export const STOPPED_SOURCES: Record<string, { name: string; since: string; goneBy: string }> = {
  "nasdaq-ticker": { name: "Nasdaq.com's news by ticker", since: "2026-12-14", goneBy: "2027-01-20" },
};
export function stoppedSourceLine(raw: ReadonlyArray<Pick<RawHeadline, "url" | "source">>, countedUrls: readonly string[]): string | null {
  if (!countedUrls.length) return null;
  const bySource = new Map(raw.map((r) => [r.url, r.source]));
  for (const [id, s] of Object.entries(STOPPED_SOURCES)) {
    const n = countedUrls.filter((u) => bySource.get(u) === id).length;
    if (n * 2 > countedUrls.length) {
      const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
      return `${n} of the ${countedUrls.length} counted stories came from ${s.name}, which has not answered the site's reader since ${day(s.since)}. Its stories leave the 37-day window by about ${day(s.goneBy)}, so this stock will show fewer stories, then none, unless another source covers it.`;
    }
  }
  return null;
}

export type StoreMix = { stories: number; own: number; media: number; windowDays: number };

/** The store-wide limits line: the share of stored stories that are companies' own (or paid) releases, from a count of the store itself. */
export function storeLimits(mix: StoreMix | null, kind: S3Kind): string[] {
  const out: string[] = [];
  if (mix && mix.stories > 0) {
    const share = Math.round((100 * mix.own) / mix.stories);
    out.push(`Of the ${mix.stories.toLocaleString("en-US")} stories the site stored in the last ${mix.windowDays} days, ${share}% are companies' own or paid releases, which this block lists but never counts as media; independent reporting is concentrated in the largest names, so most small stocks have little or none.`);
  } else out.push("The news store's mix could not be counted just now.");
  if (kind === "equity") out.push("Analyst consensus (ratings, price-target averages, estimate revisions): not read. No lawful free source is cleared since Nasdaq refused on Dec 8; a paid source is the owner's decision.");
  out.push("What ordinary investors post (Reddit, X, StockTwits): not read. Those sources refused or need an account.");
  return out;
}

export type BuildIn = { symbol: string; kind: S3Kind; name: string; /** sentiment6: a fund's page reads its holding's row (pages only, never the daily record). */ fund?: string; raw: RawHeadline[]; experts: ExpertPart[]; crowd?: ExpertPart[]; notRead: string[]; readers: ReaderState[]; lookedFor: string; now: number; mix?: StoreMix | null; reader?: S3Reader };

export function buildView(input: BuildIn): S3View {
  const { symbol, kind, name, now } = input;
  const fund = kind === "equity" && input.fund ? fundEntity(symbol, name) : null;
  const cls = fund ? fund.cls : classOf(kind, symbol);
  const entity = fund ?? entityFor(kind, symbol, name);
  const rd: S3Reader = input.reader ?? "rules-v3";
  const all = entity ? readItems(input.raw, entity, cls, rd) : [];
  const windowMs = WEIGHTS.windowDays * 86_400_000;
  // dataaudit10 F1: nothing published after `now` (a record read as of a past close must not see later stories).
  const inWindow = all.filter((i) => now - Date.parse(i.at) <= windowMs && Date.parse(i.at) <= now);
  const score = aggregate(inWindow.map((i) => ({ at: i.at, tier: i.tier, voice: i.voice, group: i.outlet, level: i.level, stance: i.stance, topics: i.topics })), now);
  // sentiment7: the no-lean rule first (headline matching under 80% on clean hand labels: no tone at all), then the stance gate.
  const tone = toneGate(cls);
  const stanceG = rd === "rules-v4" ? stanceGateV4(cls) : stanceGate(cls);
  const gate: Gate = tone.shown ? stanceG : { shown: false, why: tone.why };
  // media5: the same score as it stood 24 hours and 7 days ago, from the stories published by then.
  const scoreAt = (t: number) => aggregate(all.filter((i) => Date.parse(i.at) <= t).map((i) => ({ at: i.at, tier: i.tier, voice: i.voice, group: i.outlet, level: i.level, stance: i.stance, topics: i.topics })), t).score;
  const moves: NsMoves = { d1: moveOf(score.score, scoreAt(now - 86_400_000)), d7: moveOf(score.score, scoreAt(now - 7 * 86_400_000)) };
  const about = inWindow.filter((i) => i.level === "about");
  const company = about.filter((i) => i.voice === "company");
  const promoter = about.filter((i) => i.voice === "promoter");
  const counted = inWindow.filter((i) => i.counted);
  const notCounted = about.filter((i) => i.voice === "media" && i.tier === 0).length;
  const ownShare = about.length ? (company.length + promoter.length) / about.length : 0;
  const ownVoiceLine = about.length >= 3 && ownShare >= 0.5 ? `Mostly ${company.length >= promoter.length ? "the company's own releases" : "paid third-party releases (law-firm alerts and the like)"}: ${company.length + promoter.length} of the ${about.length} stored stories about it; independent coverage: ${counted.length}.` : company.length + promoter.length > 0 ? `${company.length + promoter.length} of the ${about.length} stored stories about it are the company's own or paid releases, not counted here; independent coverage: ${counted.length}.` : null;
  // Analyst actions that reached a headline, 30 days, one per story.
  const analysts = about.filter((i) => i.analyst && i.voice === "media" && now - Date.parse(i.at) <= 30 * 86_400_000).map((i) => ({ text: i.analyst!, dir: i.analystDir ?? 0, at: i.at, url: i.url, outlet: i.outlet }));
  const parts = [...input.experts];
  if (kind === "equity") {
    const dirs = analysts.filter((a) => a.dir !== 0);
    parts.push({
      key: "analyst-headlines",
      label: "Analyst actions in headlines",
      value: dirs.length ? dirs.reduce((a, x) => a + x.dir, 0) / dirs.length : null,
      detail: analysts.length ? `${analysts.length} in 30 days: ${analysts.filter((a) => a.dir > 0).length} up (upgrades, target raises), ${analysts.filter((a) => a.dir < 0).length} down. One firm on one day each; not a consensus.` : "No upgrade, downgrade or price-target change reached a stored headline in 30 days.",
      asOf: analysts[0]?.at.slice(0, 10) ?? null,
    });
  }
  const blend = blendExperts(parts);
  const mediaForCompare = gate.shown ? score.score : null;
  const d = disagreement(blend.score, mediaForCompare);
  const dis: Disagreement = !tone.shown && score.score != null ? { kind: blend.score == null ? "none" : "one-sided", line: `Not judged: ${tone.line}${blend.score != null ? ` Experts read ${leanWord(blend.score)}.` : ""}` } : !gate.shown && score.score != null ? { kind: blend.score == null ? "none" : "one-sided", line: `Not judged: the media lean is not worded for this kind of asset yet (${gate.why}).${blend.score != null ? ` Experts read ${leanWord(blend.score)}.` : ""}` } : d;
  const m = measuredLines(cls, rd);
  const stopped = stoppedSourceLine(input.raw, counted.map((i) => i.url));
  return {
    version: SENTIMENT3_VERSION,
    reader: rd,
    symbol,
    kind,
    cls,
    name,
    at: new Date(now).toISOString(),
    matched: !!entity,
    ...(fund && input.fund ? { tracks: { row: input.fund, short: fund.short } } : {}),
    media: {
      score,
      gate,
      tone,
      stopped,
      word: score.score == null ? (score.counted === 0 ? "no independent coverage" : "too few to score") : !tone.shown ? "no tone shown" : gate.shown ? leanWord(score.score) : "unclear",
      picks: pickInformative(counted.length ? counted : about.filter((i) => i.voice === "media"), 5),
      all: inWindow.slice(0, 60),
      counts: { stored: inWindow.length, about: about.length, mention: inWindow.filter((i) => i.level === "mention").length, unrelated: inWindow.filter((i) => i.level === "unrelated").length, company: company.length, promoter: promoter.length, notCounted, independent: counted.length, last7: counted.filter((i) => now - Date.parse(i.at) <= WEIGHTS.recentDays * 86_400_000).length, undated: counted.filter((i) => i.undated).length },
      moves,
      spread: spreadOf(inWindow.filter((i) => i.counted)),
      // sentiment6: a story with no publish time never sets the as-of (its time is the site's first sight of it).
      newestCounted: counted.filter((i) => !i.undated).reduce<string | null>((m, i) => (m == null || Date.parse(i.at) > Date.parse(m) ? i.at : m), null),
      ownVoiceLine,
      lookedFor: input.lookedFor,
      publicNote: PUBLIC_NOTE,
      crowd: input.crowd ?? [],
    },
    experts: { blend, word: leanWord(blend.score), notRead: input.notRead, company: company.slice(0, 4), analysts: analysts.slice(0, 6) },
    disagreement: dis,
    readers: input.readers,
    measured: m,
    limits: storeLimits(input.mix ?? null, kind),
  };
}

// ---------------------------------------------------------------- the expert mappings (each stated, each -1..+1)

const clip = (x: number) => Math.max(-1, Math.min(1, x));
const ageH = (iso: string | null, now: number) => (iso && Number.isFinite(Date.parse(iso)) ? Math.max(0, (now - Date.parse(iso)) / 3_600_000) : null);
const staleAfter = (iso: string | null, now: number, days: number) => {
  const a = ageH(iso, now);
  return a == null || a > days * 24;
};
const ord = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd", "th", "th", "th", "th", "th", "th"][n % 10]}`;
const usd = (n: number) => (Math.abs(n) >= 1e9 ? `$${(n / 1e9).toFixed(1)} billion` : Math.abs(n) >= 1e6 ? `$${(n / 1e6).toFixed(1)} million` : `$${Math.round(n).toLocaleString("en-US")}`);

/** Options traders: call share of the day's option volume as a percentile of the market; (pct - 0.5) x 2. */
export function optionsPart(rank: { calls: number; puts: number; pct: number } | null, day: string | null, now: number): ExpertPart {
  if (!rank || !day) return { key: "options", label: "Option traders", value: null, detail: "No option volume stored for this stock on the last session (under 100 contracts, or no listed options).", asOf: day };
  return { key: "options", label: "Option traders", value: clip((rank.pct - 0.5) * 2), detail: `Calls were ${Math.round((100 * rank.calls) / Math.max(1, rank.calls + rank.puts))}% of its option volume on ${day}: the ${ord(Math.round(rank.pct * 100))} percentile of the market (${rank.calls.toLocaleString("en-US")} calls, ${rank.puts.toLocaleString("en-US")} puts; OCC).`, asOf: day, stale: staleAfter(`${day}T21:00:00Z`, now, 5) };
}

/** Short sellers: the change in days to cover between the last two reports, sign flipped, a doubling = fully negative. */
export function shortPart(r: { date: string; change: number | null; daysToCover: number | null; daysToCoverBefore: number | null; split: boolean } | null, now: number): ExpertPart {
  if (!r) return { key: "short", label: "Short sellers", value: null, detail: "No short-interest report stored for this stock.", asOf: null };
  const viaDtc = r.daysToCover != null && r.daysToCoverBefore != null && r.daysToCoverBefore > 0;
  const move = viaDtc ? (r.daysToCover! - r.daysToCoverBefore!) / r.daysToCoverBefore! : r.split ? null : r.change;
  if (move == null) return { key: "short", label: "Short sellers", value: null, detail: `One report stored (${r.date}); a change needs two.`, asOf: r.date };
  return { key: "short", label: "Short sellers", value: clip(-move), detail: `${viaDtc ? `Days to cover went from ${r.daysToCoverBefore!.toFixed(1)} to ${r.daysToCover!.toFixed(1)}` : `Shares short ${move >= 0 ? "rose" : "fell"} ${Math.abs(Math.round(move * 100))}%`} in the report for ${r.date} (FINRA, twice a month). More shorting reads negative.`, asOf: r.date, stale: staleAfter(`${r.date}T00:00:00Z`, now, 30) };
}

/** Company insiders: open-market dollars bought minus sold over 91 days, sales under a pre-set plan left out; sign only; under $100,000 reads as zero. */
export function insiderPart(t: { bought: number; sold: number; boughtTrades: number; soldTrades: number; planSales: number; readAt: string } | null, now: number): ExpertPart {
  if (!t) return { key: "insiders", label: "Company insiders", value: null, detail: "No Form 4 filings stored for this stock (they are read when its page is opened, and nightly for the Under $10 list).", asOf: null };
  const net = t.bought - t.sold;
  return { key: "insiders", label: "Company insiders", value: Math.abs(net) < 100_000 ? 0 : Math.sign(net), detail: `Over 91 days insiders bought ${usd(t.bought)} (${t.boughtTrades} trades) and sold ${usd(t.sold)} (${t.soldTrades} trades) on the open market${t.planSales ? `; ${t.planSales} more sales under pre-set plans are left out` : ""} (SEC Form 4). Under $100,000 net reads as nothing.`, asOf: t.readAt.slice(0, 10), stale: staleAfter(t.readAt, now, 10) };
}

/** Funds in the futures report: where their net position sits among three years of weeks; (pct - 0.5) x 2. */
export function cotPart(r: { date: string; net: number; percentile: number | null; change: number | null } | null, who: string, market: string, now: number): ExpertPart {
  const label = `${who} (futures report)`;
  if (!r) return { key: "cot", label, value: null, detail: `No CFTC positions stored for ${market}.`, asOf: null };
  if (r.percentile == null) return { key: "cot", label, value: null, detail: `${who} are net ${r.net >= 0 ? "long" : "short"} ${Math.abs(r.net).toLocaleString("en-US")} contracts of ${market}; too little history to rank it.`, asOf: r.date };
  return { key: "cot", label, value: clip((r.percentile - 0.5) * 2), detail: `${who} are net ${r.net >= 0 ? "long" : "short"} ${Math.abs(r.net).toLocaleString("en-US")} contracts of ${market}: higher than in ${Math.round(r.percentile * 100)}% of weeks over three years${r.change != null ? `, ${r.change >= 0 ? "up" : "down"} ${Math.abs(r.change).toLocaleString("en-US")} on the week` : ""} (CFTC, counted ${r.date}).`, asOf: r.date, stale: staleAfter(`${r.date}T00:00:00Z`, now, 14) };
}

/** Coin derivatives traders: the mean 8-hour funding rate across venues; 0.05% = fully one-sided. A fixed scale, not a percentile. */
export function fundingPart(rates: number[] | null, readAt: string | null, now: number): ExpertPart {
  if (!rates || !rates.length) return { key: "funding", label: "Derivatives traders (funding)", value: null, detail: "No funding rate stored for this coin.", asOf: readAt?.slice(0, 10) ?? null };
  const mean = rates.reduce((a, b) => a + b, 0) / rates.length;
  return { key: "funding", label: "Derivatives traders (funding)", value: clip(mean / 0.0005), detail: `Longs ${mean >= 0 ? "pay" : "are paid"} ${Math.abs(mean * 100).toFixed(4)}% per 8 hours on average across ${rates.length} venue${rates.length === 1 ? "" : "s"}. Positive funding means more leveraged longs than shorts; 0.05% reads as fully one-sided.`, asOf: readAt?.slice(0, 10) ?? null, stale: staleAfter(readAt, now, 2) };
}

/** Funds: net flow into US spot bitcoin ETFs over the last five stored days against five typical days. */
export function etfPart(days: Array<{ date: string; net: number }> | null, now: number): ExpertPart {
  if (!days || days.length < 10) return { key: "etf", label: "Funds (US spot ETF flows)", value: null, detail: "Fewer than ten days of ETF flows are stored.", asOf: days?.[0]?.date ?? null };
  const sorted = [...days].sort((a, b) => b.date.localeCompare(a.date));
  const sum5 = sorted.slice(0, 5).reduce((a, d) => a + d.net, 0);
  const abs = sorted.map((d) => Math.abs(d.net)).sort((a, b) => a - b);
  const median = abs[Math.floor(abs.length / 2)] || 1;
  const times = sum5 / median;
  return { key: "etf", label: "Funds (US spot ETF flows)", value: clip(sum5 / (5 * median)), detail: `US spot bitcoin ETFs had a net ${sum5 >= 0 ? "inflow" : "outflow"} over the last five stored days (through ${sorted[0].date}) worth ${Math.abs(times).toFixed(1)} typical days of flow; five typical days one way reads as fully one-sided (TFTC tracker, CC BY 4.0).`, asOf: sorted[0].date, stale: staleAfter(`${sorted[0].date}T00:00:00Z`, now, 6) };
}

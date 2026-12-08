// For "will <company> release <model> (<version>+) by <date>" questions: what script-readable model lists say right
// now about that model family's newest version. Sources, each read once and kept for half an hour:
//  - the company's own public model page where a script can read it: Anthropic's models overview
//    (platform.claude.com) and xAI's models page (docs.grok.com);
//  - Hugging Face's public list of an organisation's newest uploads, for companies that publish their weights
//    (Moonshot's Kimi);
//  - OpenRouter's public model list (openrouter.ai/api/v1/models, no key), a service that resells access to most
//    companies' models, with the date each was added. Not official, but a model appears there only once the company
//    serves it to the public, so it is a useful second signal, and it covers OpenAI, Google and Meta, whose own model
//    pages a script cannot read.
// At most two requests per question (OpenRouter and one official or Hugging Face list).
//
// Context only. A listing is not the release the question defines (public availability as the company announces
// it), lists lag or lead an announcement by hours, and a preview can be listed before general release. No chance.

import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";

export const ANTHROPIC_PAGE = "https://platform.claude.com/docs/en/models/overview";
export const XAI_PAGE = "https://docs.grok.com/developers/models";
export const OPENROUTER_API = "https://openrouter.ai/api/v1/models";
export const OPENROUTER_PAGE = "https://openrouter.ai/models?order=newest";

export type Official = "anthropic" | "xai" | "hf-moonshotai" | null;

/** A model family a question can ask about: how its title names it and how its models are named on the lists. */
export type Family = {
  key: string;
  company: string;
  /** The family as it is shown to a reader, e.g. "Claude Opus". */
  name: string;
  /** OpenRouter's author prefix(es) for this company. */
  authors: string[];
  /** Every one of these words must be in a listed model's id. Empty means any of `anyOf`. */
  tokens: string[];
  /** For a family that is a set of lines ("Claude 6" counts any of Fable, Opus, Sonnet, Haiku). */
  anyOf?: string[];
  /** Listed models with any of these words are other lines that do not count. */
  exclude: RegExp;
  /** The version is the number right after "k" (Kimi K3.1), not the first number. */
  afterK?: boolean;
  official: Official;
  /** Words the question's rules must contain, to be sure the title's family is this company's. */
  rulesWord: RegExp;
};

export const FAMILIES: Array<Family & { title: RegExp }> = [
  { key: "claude-opus", company: "Anthropic", name: "Claude Opus", title: /\b(?:claude\s+)?opus\b/i, authors: ["anthropic"], tokens: ["opus"], exclude: /mythos/i, official: "anthropic", rulesWord: /anthropic/i },
  { key: "claude-sonnet", company: "Anthropic", name: "Claude Sonnet", title: /\b(?:claude\s+)?sonnet\b/i, authors: ["anthropic"], tokens: ["sonnet"], exclude: /mythos/i, official: "anthropic", rulesWord: /anthropic/i },
  { key: "claude-haiku", company: "Anthropic", name: "Claude Haiku", title: /\b(?:claude\s+)?haiku\b/i, authors: ["anthropic"], tokens: ["haiku"], exclude: /mythos/i, official: "anthropic", rulesWord: /anthropic/i },
  { key: "claude-fable", company: "Anthropic", name: "Claude Fable", title: /\b(?:claude\s+)?fable\b/i, authors: ["anthropic"], tokens: ["fable"], exclude: /mythos/i, official: "anthropic", rulesWord: /anthropic/i },
  { key: "claude", company: "Anthropic", name: "Claude (any line)", title: /\bclaude\s+\d/i, authors: ["anthropic"], tokens: [], anyOf: ["opus", "sonnet", "haiku", "fable"], exclude: /mythos|code|gov|security/i, official: "anthropic", rulesWord: /anthropic/i },
  { key: "grok", company: "xAI", name: "Grok", title: /\bgrok\b/i, authors: ["x-ai"], tokens: ["grok"], exclude: /code|imagine|image|vision|multi-agent|latest/i, official: "xai", rulesWord: /\b(xai|spacexai|x\.ai)\b/i },
  { key: "gpt-astra", company: "OpenAI", name: "GPT Astra", title: /\b(?:gpt[- ]?)?astra\b/i, authors: ["openai"], tokens: ["astra"], exclude: /cyber|codex|image|realtime|daybreak|latest/i, official: null, rulesWord: /openai/i },
  { key: "kimi-k", company: "Moonshot AI", name: "Kimi K", title: /\bkimi\s+k\s?\d|\bkimi\s+k\s+model\b/i, authors: ["moonshotai"], tokens: ["kimi"], exclude: /-vl|audio|-dev|linear|code|latest/i, afterK: true, official: "hf-moonshotai", rulesWord: /moonshot/i },
  { key: "gemini-carbon", company: "Google", name: "Gemini Carbon", title: /\bgemini\s+carbon\b/i, authors: ["google"], tokens: ["gemini", "carbon"], exclude: /latest|image|banana/i, official: null, rulesWord: /google/i },
  { key: "gemini-hydrogen", company: "Google", name: "Gemini Hydrogen", title: /\bgemini\s+hydrogen\b/i, authors: ["google"], tokens: ["gemini", "hydrogen"], exclude: /latest|image|banana/i, official: null, rulesWord: /google/i },
  { key: "gemini-neon", company: "Google", name: "Gemini Neon", title: /\bgemini\s+neon\b/i, authors: ["google"], tokens: ["gemini", "neon"], exclude: /latest|image|banana/i, official: null, rulesWord: /google/i },
  { key: "muse-spark", company: "Meta", name: "Muse Spark", title: /\bmuse\s+spark\b/i, authors: ["meta", "meta-llama"], tokens: ["muse", "spark"], exclude: /open|latest/i, official: null, rulesWord: /\bmeta\b/i },
];

export type ReleaseQuestion = { family: Family; min: string };

/** Other questions about the same models: debuts on leaderboards, scores, prices, outages. */
const NOT_RELEASE =
  /debut|arena|\bhle\b|humanity|benchmark|score|\brank|price|token|valuation|revenue|outage|down on|lawsuit|ipo|\bvs\.?\b|versus|announce[sd]? (?:a )?(?:millennium|solution)|open[- ]?(?:weights?|source)|\bin the (?:eu|uk|us|european union)\b|\bin (?:europe|china|india)\b|\bon (?:amazon|bedrock|azure|vertex|aws|github|hugging ?face|the app store)\b|\bfirst\b|\bwhich\b/i;

/**
 * Whether the question asks when the next model of one known family at or above a stated version is released, and
 * which family and version. Strict: the title says "released" with "by" or "on", names exactly one family and states
 * the version ("(5.6+)", "6.3+", "Claude 6", "Kimi K4"); the rules name the company.
 */
export function matchReleaseQuestion(q: OutsideQuestion): ReleaseQuestion | null {
  const title = q.title ?? "";
  const rules = q.rules ?? "";
  if (!/\breleased?\b/i.test(title) || !/\b(by|on|before)\b/i.test(title) || NOT_RELEASE.test(title)) return null;
  const hits = FAMILIES.filter((f) => f.title.test(title));
  // "Claude Opus 6" names both the "claude" pattern and the Opus line: prefer the line. Only an Anthropic line may
  // stand in for "claude"; "Grok 4.8+ released before Claude 6?" names two companies and is a race, not ours.
  const lines = hits.length > 1 && hits.some((f) => f.key === "claude") && hits.every((f) => f.company === "Anthropic") ? hits.filter((f) => f.key !== "claude") : hits;
  if (lines.length !== 1) return null;
  const family = lines[0];
  if (!family.rulesWord.test(rules)) return null;
  let min: string | null = null;
  const paren = /\(\s*(\d+(?:\.\d+)?)\s*\+\s*\)/.exec(title);
  const plus = /\b(\d+(?:\.\d+)?)\s*\+/.exec(title);
  if (paren) min = paren[1];
  else if (plus) min = plus[1];
  else if (family.afterK) min = /\bkimi\s+k\s?(\d+(?:\.\d+)?)\b/i.exec(title)?.[1] ?? null;
  else if (family.key === "claude") min = /\bclaude\s+(\d+(?:\.\d+)?)\b/i.exec(title)?.[1] ?? null;
  if (!min) return null;
  return { family, min };
}

/**
 * Whether version `v` is at or above `min` under both ways a version is read: as a decimal (4.20 = 4.2) and part by
 * part (4.20 is after 4.8). "yes" when both agree it is, "no" when both agree it is not, "unclear" otherwise.
 */
export function versionAtLeast(v: string, min: string): "yes" | "no" | "unclear" {
  const dec = Number(v) >= Number(min);
  const a = v.split(".").map(Number);
  const b = min.split(".").map(Number);
  let parts = true;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x !== y) {
      parts = x > y;
      break;
    }
  }
  return dec && parts ? "yes" : !dec && !parts ? "no" : "unclear";
}

export type Listed = { id: string; name: string; version: string; added: number | null };

/** The version a model id names for a family ("claude-opus-5.5" → "5.5", "kimi-k3.1-pro" → "3.1", "gpt-6-astra" → "6"). */
export function versionIn(id: string, family: Family): string | null {
  const s = id.toLowerCase().replace(/^[^/]*\//, "").replace(/:.*$/, "");
  if (family.afterK) return /\bkimi-?k(\d+(?:\.\d+)?)/.exec(s)?.[1] ?? null;
  // Dates and other long numbers ("-20250929", "-0905") are not versions.
  const cleaned = s.replace(/(^|[-_])\d{4,}(?=$|[-_])/g, "$1");
  return /(?:^|[-_a-z])(\d{1,2}(?:\.\d{1,2})?)(?=$|[-_a-z])/.exec(cleaned)?.[1] ?? null;
}

/** Whether a listed id belongs to the family: its words, not another line. */
export function inFamily(id: string, family: Family): boolean {
  const s = id.toLowerCase();
  if (s.startsWith("~") || family.exclude.test(s)) return false;
  if (family.tokens.length && !family.tokens.every((t) => new RegExp(`(^|[-_/.\\s])${t}($|[-_/.\\s\\d])`).test(s))) return false;
  if (family.anyOf && !family.anyOf.some((t) => new RegExp(`(^|[-_/.\\s])${t}($|[-_/.\\s\\d])`).test(s))) return false;
  if (family.afterK && !/kimi-?k\d/.test(s)) return false;
  return true;
}

/** OpenRouter's model list ({data: [{id, name, created (seconds)}]}): the family's models, one row per base id, newest version first. */
export function familyFromOpenRouter(json: unknown, family: Family): Listed[] {
  const data = (json as { data?: unknown })?.data;
  if (!Array.isArray(data)) return [];
  const seen = new Map<string, Listed>();
  for (const m of data as Array<Record<string, unknown> | null>) {
    if (!m || typeof m.id !== "string") continue;
    const id = m.id.replace(/:.*$/, "");
    const author = id.split("/")[0];
    if (!family.authors.includes(author) || !inFamily(id, family)) continue;
    const version = versionIn(id, family);
    if (!version) continue;
    const created = Number(m.created);
    const row: Listed = { id, name: typeof m.name === "string" ? m.name.replace(/\s*\(batch\)\s*$/, "") : id, version, added: Number.isFinite(created) && created > 0 ? created * 1000 : null };
    const prev = seen.get(id);
    if (!prev || (row.added ?? Infinity) < (prev.added ?? Infinity)) seen.set(id, row);
  }
  return sortListed([...seen.values()]);
}

/** Anthropic's models page: every Claude model id it names ("claude-opus-5-5", "claude-sonnet-4-5-20250929"), as versions. */
export function familyFromAnthropicPage(html: string, family: Family): Listed[] {
  if (typeof html !== "string") return [];
  const seen = new Map<string, Listed>();
  for (const m of html.matchAll(/\bclaude-(opus|sonnet|haiku|fable|mythos)-(\d{1,2})(?:-(\d{1,2}))?(?![\d])/g)) {
    const id = `claude-${m[1]}-${m[2]}${m[3] ? `-${m[3]}` : ""}`;
    if (!inFamily(`anthropic/${id}`, family)) continue;
    const version = m[3] ? `${m[2]}.${m[3]}` : m[2];
    if (!seen.has(id)) seen.set(id, { id, name: `Claude ${m[1][0].toUpperCase()}${m[1].slice(1)} ${version}`, version, added: null });
  }
  return sortListed([...seen.values()]);
}

/**
 * xAI's models page: the Grok models in the page's embedded model records ({"name":"grok-4.7",...}, also seen with
 * escaped quotes), as versions. Only those records are read: the page's links carry tracking words such as
 * "highlights-grok-47", which are not model ids (live 2026-12-02).
 */
export function familyFromXaiPage(html: string, family: Family): Listed[] {
  if (typeof html !== "string" || family.key !== "grok") return [];
  const seen = new Map<string, Listed>();
  for (const m of html.matchAll(/\\?"name\\?"\s*:\s*\\?"grok-(\d{1,2}(?:\.\d{1,2})?)((?:-[a-z0-9]+)*)\\?"/gi)) {
    const id = `grok-${m[1]}${m[2].toLowerCase()}`;
    if (!inFamily(`x-ai/${id}`, family)) continue;
    const base = `grok-${m[1]}`;
    if (!seen.has(base)) seen.set(base, { id: base, name: `Grok ${m[1]}`, version: m[1], added: null });
  }
  return sortListed([...seen.values()]);
}

/** Hugging Face's newest uploads for an organisation ([{id, createdAt}]): the family's models. */
export function familyFromHf(json: unknown, family: Family): Listed[] {
  if (!Array.isArray(json)) return [];
  const seen = new Map<string, Listed>();
  for (const m of json as Array<Record<string, unknown> | null>) {
    if (!m || typeof m.id !== "string") continue;
    const id = m.id.toLowerCase();
    if (!inFamily(id, family)) continue;
    const version = versionIn(id, family);
    if (!version) continue;
    const t = typeof m.createdAt === "string" ? Date.parse(m.createdAt) : NaN;
    if (!seen.has(id)) seen.set(id, { id: m.id, name: m.id.split("/")[1] ?? m.id, version, added: Number.isFinite(t) ? t : null });
  }
  return sortListed([...seen.values()]);
}

/**
 * Newest first: by the day a model was added when the list gives one for every row, otherwise by version read as a
 * decimal (xAI's "4.20" came out between 4.1 and 4.3), then part by part.
 */
function sortListed(rows: Listed[]): Listed[] {
  const dated = rows.length > 0 && rows.every((r) => r.added != null);
  const parts = (v: string) => v.split(".").map(Number);
  return rows.sort((a, b) => {
    if (dated && a.added !== b.added) return b.added! - a.added!;
    if (Number(a.version) !== Number(b.version)) return Number(b.version) - Number(a.version);
    const x = parts(a.version);
    const y = parts(b.version);
    for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (y[i] ?? 0) - (x[i] ?? 0);
    return (b.added ?? 0) - (a.added ?? 0);
  });
}

const dayText = (ms: number) => new Date(ms).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });

export type ListSource = { id: string; source: string; url: string; what: string };

export const SOURCES: Record<"openrouter" | "anthropic" | "xai" | "hf-moonshotai", ListSource> = {
  openrouter: { id: "openrouter-models", source: "OpenRouter (model list)", url: OPENROUTER_PAGE, what: "OpenRouter's public list of the models it resells, with the day each was added" },
  anthropic: { id: "anthropic-models-page", source: "Anthropic (models overview)", url: ANTHROPIC_PAGE, what: "Anthropic's own models overview page" },
  xai: { id: "xai-models-page", source: "xAI (models page)", url: XAI_PAGE, what: "xAI's own models page for developers" },
  "hf-moonshotai": { id: "huggingface-moonshotai", source: "Hugging Face (Moonshot AI uploads)", url: "https://huggingface.co/moonshotai", what: "Moonshot AI's newest model uploads on Hugging Face, with upload dates" },
};

/** One read for one list: the family's newest listed version and whether any listed version reaches the question's. */
export function buildReleaseRead(rq: ReleaseQuestion, listed: Listed[], src: ListSource, now: number): OutsideRead | null {
  if (listed.length === 0) return null;
  const { family, min } = rq;
  const top = listed[0];
  const verdicts = listed.map((l) => ({ l, v: versionAtLeast(l.version, min) }));
  const qualifying = verdicts.filter((x) => x.v === "yes").map((x) => x.l);
  const unclear = verdicts.filter((x) => x.v === "unclear").map((x) => x.l);
  const when = (l: Listed) => (l.added != null ? `, added ${dayText(l.added)}` : "");
  const value = qualifying.length
    ? `Listed at ${min} or above: ${qualifying.slice(0, 3).map((l) => `${l.name}${when(l)}`).join("; ")}`
    : `Newest listed: ${top.name}${when(top)}; nothing at ${min} or above`;
  const recent = listed.slice(0, 4).map((l) => `${l.name}${when(l)}`).join("; ");
  return {
    id: `${src.id}-${family.key}`,
    source: src.source,
    url: src.url,
    label: `Newest ${family.name} models listed by ${src.source}`,
    value,
    detail:
      `From ${src.what}. Newest ${family.name} versions there: ${recent}. ` +
      (unclear.length ? `Version ${unclear.map((l) => l.version).join(", ")} can be read either above or below ${min} (as a decimal or part by part), so it is not counted either way. ` : "") +
      `A listing is not the release this question defines: it settles on ${family.company} making a qualifying model publicly available, as the company announces it, and lists can lag an announcement by hours or show a preview first.`,
    asOf: new Date(now).toISOString(),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Fetching
// ---------------------------------------------------------------------------------------------------------------

const KEEP_MS = 30 * 60000;
const kept = new Map<string, { at: number; p: Promise<unknown> }>();

/** One URL's body (parsed JSON, or text for a page), kept for half an hour and shared. Null on any failure. Never throws. */
export function fetchKept(url: string, kind: "json" | "html", now: number): Promise<unknown> {
  const k = kept.get(url);
  if (k && Math.abs(now - k.at) < KEEP_MS) return k.p;
  const p = (async () => {
    try {
      const res = await politeFetch(url, { headers: { "User-Agent": "PulseDesk/1.0", Accept: kind === "json" ? "application/json" : "text/html" }, signal: AbortSignal.timeout(8000) });
      const type = res.headers.get("content-type") ?? "";
      if (res.status !== 200 || (kind === "json" ? !/json/i.test(type) : !/html/i.test(type))) return null;
      return kind === "json" ? await res.json() : await res.text();
    } catch {
      return null;
    }
  })();
  kept.set(url, { at: now, p });
  p.then((b) => {
    if (b == null && kept.get(url)?.p === p) kept.delete(url);
  });
  return p;
}

export const readAiReleases: OutsideReader = async (question, now) => {
  try {
    const rq = matchReleaseQuestion(question);
    if (!rq) return [];
    const closes = question.closesAt ? Date.parse(question.closesAt) : NaN;
    if (Number.isFinite(closes) && closes <= now) return [];
    const official = rq.family.official;
    const [or, off] = await Promise.all([
      fetchKept(OPENROUTER_API, "json", now),
      official === "anthropic"
        ? fetchKept(ANTHROPIC_PAGE, "html", now)
        : official === "xai"
          ? fetchKept(XAI_PAGE, "html", now)
          : official === "hf-moonshotai"
            ? fetchKept("https://huggingface.co/api/models?author=moonshotai&sort=createdAt&direction=-1&limit=20", "json", now)
            : Promise.resolve(null),
    ]);
    const reads: OutsideRead[] = [];
    if (official && off != null) {
      const listed =
        official === "anthropic" ? familyFromAnthropicPage(off as string, rq.family) : official === "xai" ? familyFromXaiPage(off as string, rq.family) : familyFromHf(off, rq.family);
      const r = buildReleaseRead(rq, listed, SOURCES[official], now);
      if (r) reads.push(r);
    }
    const r = buildReleaseRead(rq, familyFromOpenRouter(or, rq.family), SOURCES.openrouter, now);
    if (r) reads.push(r);
    return reads;
  } catch {
    return [];
  }
};

export default readAiReleases;


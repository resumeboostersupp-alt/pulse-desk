// The LMArena (arena.ai) Text Arena leaderboard, which "which company has the best AI model" questions settle on.
// The site itself sits behind a bot check, so this reads the copy LMArena publishes as a Hugging Face dataset
// (lmarena-ai/leaderboard-dataset, through the key-less datasets-server API): each model's score, rank and owner,
// with and without "style control" (an adjustment that discounts answers for length and formatting). It says which
// company leads now and by how much. Context only: today's table is not a chance for the check date, and the
// dataset is refreshed less often than the live site.

import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";

export type Board = "text" | "text_style_control";

export type ArenaQuestion = {
  board: Board;
  /** 1 for "best", 2 for "second-best", 3 for "third-best". */
  place: number;
  /** Only primarily Chinese companies count. */
  chinese: boolean;
  /** "best open-source model" questions: only models whose license is not proprietary. */
  openSource: boolean;
};

/** Company names as questions write them, mapped to the dataset's organisation ids. */
const ALIASES: Record<string, string> = {
  google: "google", googledeepmind: "google", deepmind: "google", anthropic: "anthropic", openai: "openai", meta: "meta", metaai: "meta",
  xai: "xai", spacexai: "xai", alibaba: "alibaba", qwen: "alibaba", moonshot: "moonshot", moonshotai: "moonshot", kimi: "moonshot",
  zai: "zai", zhipu: "zai", zhipuai: "zai", deepseek: "deepseek", xiaomi: "xiaomi", baidu: "baidu", bytedance: "bytedance",
  minimax: "minimax", tencent: "tencent", stepfun: "stepfun", meituan: "meituan", mistral: "mistral", mistralai: "mistral",
  microsoft: "microsoft", amazon: "amazon", nvidia: "nvidia", ibm: "ibm", cohere: "cohere", ai21: "ai21", ai21labs: "ai21",
};
/** The primarily Chinese companies Polymarket's rules list (they say "include but are not limited to"). */
export const CHINESE = new Set(["alibaba", "moonshot", "baidu", "zai", "xiaomi", "deepseek", "bytedance", "minimax", "meituan", "tencent", "stepfun"]);

/** How the dataset's organisation ids are written for a reader. */
export const DISPLAY: Record<string, string> = {
  google: "Google", anthropic: "Anthropic", openai: "OpenAI", meta: "Meta", xai: "xAI", alibaba: "Alibaba", moonshot: "Moonshot", zai: "Z.ai",
  deepseek: "DeepSeek", xiaomi: "Xiaomi", baidu: "Baidu", bytedance: "ByteDance", minimax: "MiniMax", tencent: "Tencent", stepfun: "StepFun",
  meituan: "Meituan", mistral: "Mistral", microsoft: "Microsoft", amazon: "Amazon", nvidia: "Nvidia", ibm: "IBM", cohere: "Cohere", ai21: "AI21",
};

/** The dataset's organisation id for an outcome label ("Z.ai" → "zai"), or null when it is not a known company. */
export function orgOf(label: string): string | null {
  const key = (label ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  return ALIASES[key] ?? null;
}

/** Other leaderboards and other kinds of question that share the words. */
const OTHER_BOARD = /\bmath\b|coding|\bcode\b|webdev|web dev|vision|image|video|search arena|\bagent|creative writing|hard prompts|multi-?turn|longer query|instruction following|\bexpert\b|debut|openrouter|market share|humanity['’]s last exam|\bhle\b|benchmark|swe-?bench|arc-?agi|release|released|valuation|ipo|revenue|elo of|score of|above \d|over \d|\bacquir|lawsuit/i;

/**
 * Whether a question settles on which company holds a place on the Text Arena (Overall) leaderboard. Strict: the
 * rules name the arena leaderboard and say whether style control is on or off, the title asks for a best, second or
 * third place, and the question is not about another arena board (math, coding, vision) or a model's debut.
 */
export function matchArenaQuestion(q: OutsideQuestion): ArenaQuestion | null {
  const title = q.title ?? "";
  const rules = q.rules ?? "";
  if (!/lmarena|arena\.ai|chatbot arena|text arena/i.test(rules)) return null;
  if (!/\bbest\b|#\s?[123]\b|\btop\b|\bfirst\b|\bnumber one\b|\branked\b/i.test(title)) return null;
  if (!/\bai\b|\bmodel\b|\blab\b|\barena\b/i.test(title)) return null;
  if (OTHER_BOARD.test(title)) return null;
  // The category the rules settle on must be Text (Overall), not a sub-board.
  if ([...rules.matchAll(/text arena\s*\|\s*(\w+)/gi)].some((m) => m[1].toLowerCase() !== "overall")) return null;
  if (/\bcategory\b(?!.*overall)/i.test(rules)) return null;
  const on = /style control on|style control\)|adjustments:\s*style control|\/text\/overall(?!-no)\b|text\/overall(?![-\w])/i.test(rules) || /style control on/i.test(title);
  const off = /style control off|adjustments:\s*none|overall-no-style-control|scoring=raw|style control is off/i.test(rules);
  if (on === off) return null;
  let place = 1;
  if (/\bsecond\b|#\s?2\b|\b2nd\b/i.test(title)) place = 2;
  else if (/\bthird\b|#\s?3\b|\b3rd\b/i.test(title)) place = 3;
  if (/\bfourth\b|\bfifth\b|#\s?[4-9]\b|\btop\s*(_|\d|three|five|ten)|_{2,}/i.test(title)) return null;
  const chinese = /\bchinese\b|\bchina\b/i.test(title);
  const openSource = /open[- ]source|open[- ]weights?/i.test(title);
  if (openSource && place !== 1) return null;
  return { board: on ? "text_style_control" : "text", place, chinese, openSource };
}

export type ArenaRow = { model: string; org: string; license: string; rating: number; lower: number | null; upper: number | null; rank: number; votes: number | null; published: string };

/** The rows of a datasets-server "filter" body, best first. */
export function parseArenaRows(body: unknown): ArenaRow[] {
  const rows = (body as { rows?: unknown } | null)?.rows;
  if (!Array.isArray(rows)) return [];
  const out: ArenaRow[] = [];
  for (const r of rows as Array<{ row?: Record<string, unknown> } | null>) {
    const x = r?.row;
    if (!x || typeof x.model_name !== "string" || typeof x.organization !== "string" || typeof x.rating !== "number" || typeof x.rank !== "number") continue;
    if (x.category !== "overall") continue;
    out.push({
      model: x.model_name,
      org: x.organization.toLowerCase().replace(/[^a-z0-9]/g, ""),
      license: typeof x.license === "string" ? x.license : "",
      rating: x.rating,
      lower: typeof x.rating_lower === "number" ? x.rating_lower : null,
      upper: typeof x.rating_upper === "number" ? x.rating_upper : null,
      rank: x.rank,
      votes: typeof x.vote_count === "number" ? x.vote_count : null,
      published: typeof x.leaderboard_publish_date === "string" ? x.leaderboard_publish_date : "",
    });
  }
  return out.sort((a, b) => a.rank - b.rank || b.rating - a.rating);
}

/** Companies in order of their best model, each with that model. */
export function companyOrder(rows: ArenaRow[], filter: (r: ArenaRow) => boolean = () => true): ArenaRow[] {
  const seen = new Set<string>();
  const out: ArenaRow[] = [];
  for (const r of rows) {
    if (!filter(r) || seen.has(r.org)) continue;
    seen.add(r.org);
    out.push(r);
  }
  return out;
}

const isOpen = (r: ArenaRow) => r.license !== "" && !/proprietary/i.test(r.license);
const pts = (x: number) => `${Math.round(x)} point${Math.round(x) === 1 ? "" : "s"}`;

/** The outcome label for an organisation id, when the question lists exactly one such outcome. */
export function labelFor(q: OutsideQuestion, org: string): string | null {
  const hits = (q.outcomes ?? []).filter((o) => orgOf(o.label) === org);
  return hits.length === 1 ? hits[0].label : null;
}

/** The read for a matched question. */
export function buildArenaRead(question: OutsideQuestion, match: ArenaQuestion, rows: ArenaRow[], now: number): OutsideRead | null {
  if (rows.length < 10) return null;
  const outcomes = question.outcomes ?? [];
  const style = match.board === "text_style_control" ? "style control on" : "style control off";
  // The pages the questions' rules name (arena.ai is LMArena's current address).
  const url = match.board === "text_style_control" ? "https://arena.ai/leaderboard/text/overall" : "https://arena.ai/leaderboard/text/overall-no-style-control";
  const published = rows[0].published;
  const asOf = /^\d{4}-\d\d-\d\d$/.test(published) ? `${published}T00:00:00.000Z` : new Date(now).toISOString();
  const stale = published ? ` The copy read here was published on ${published}; the live site may have added models since.` : "";
  const limit = " Today's order is not a forecast for the check date: new models are added often and can take the top within days.";
  const base = { id: "lmarena-text", source: "LMArena Text Arena leaderboard (Hugging Face copy)", url, asOf };
  const name = (r: ArenaRow) => labelFor(question, r.org) ?? DISPLAY[r.org] ?? r.org;

  if (match.openSource) {
    const top = rows[0];
    const open = rows.find(isOpen);
    if (!open) return null;
    return {
      ...base,
      label: `Best open-license model on the Text Arena (${style})`,
      value: `${open.model} (${DISPLAY[open.org] ?? open.org}), rank ${open.rank}, ${pts(top.rating - open.rating)} behind #1`,
      detail: `The leader is ${top.model} (${DISPLAY[top.org] ?? top.org}) at ${Math.round(top.rating)}. "Open-license" here means the dataset does not list the license as proprietary, which may not match the site's own "Open Source" filter exactly.${stale}${limit}`,
    };
  }

  const pool = match.chinese ? companyOrder(rows, (r) => CHINESE.has(r.org)) : companyOrder(rows);
  if (pool.length < match.place + 1) return null;
  const holder = pool[match.place - 1];
  const next = pool[match.place];
  const prev = match.place > 1 ? pool[match.place - 2] : null;
  // The leaders must be among the question's outcomes, or the mapping from company names is not trusted.
  const listed = outcomes.length >= 2 ? pool.slice(0, match.place + 1).every((r) => labelFor(question, r.org) != null) : true;
  if (!listed) return null;
  const overlap = holder.lower != null && next.upper != null && holder.lower <= next.upper;
  const order = pool.slice(0, 4).map((r, i) => `${i + 1}. ${name(r)} (${r.model}, ${Math.round(r.rating)})`).join("; ");
  const placeWord = match.place === 1 ? "first" : match.place === 2 ? "second" : "third";
  const among = match.chinese ? " among Chinese companies" : "";
  return {
    ...base,
    label: `Which company is ${placeWord}${among} on the Text Arena now (${style})`,
    value: `${name(holder)}, ${pts(holder.rating - next.rating)} ahead of ${name(next)}${prev ? ` and ${pts(prev.rating - holder.rating)} behind ${name(prev)}` : ""}`,
    detail: `Companies ranked by their best model: ${order}. Arena scores come from people voting between two anonymous answers; a gap of ${pts(holder.rating - next.rating)} is ${overlap ? "inside the board's own margin of error, so the order could flip without any new model; the live board may also give both the same rank and then order them by score" : "outside the board's margin of error"}.${stale}${limit}`,
  };
}

const HEADERS = { "User-Agent": "PulseDesk/1.0", Accept: "application/json" };

export function datasetUrl(board: Board): string {
  return `https://datasets-server.huggingface.co/filter?dataset=lmarena-ai/leaderboard-dataset&config=${board}&split=latest&where=${encodeURIComponent(`"category"='overall'`)}&orderby=${encodeURIComponent(`"rank"`)}&offset=0&length=100`;
}

// The dataset is republished about weekly and every arena question reads the same table, so one answer per board is
// kept for 30 minutes.
const CACHE = new Map<Board, { at: number; rows: ArenaRow[] }>();
const CACHE_MS = 30 * 60_000;

async function fetchRows(board: Board, now: number): Promise<ArenaRow[]> {
  const hit = CACHE.get(board);
  if (hit && now - hit.at < CACHE_MS) return hit.rows;
  try {
    const res = await politeFetch(datasetUrl(board), { headers: HEADERS, signal: AbortSignal.timeout(8000) });
    if (res.status !== 200) return [];
    const text = await res.text();
    if (!text.trim().startsWith("{")) return [];
    const rows = parseArenaRows(JSON.parse(text));
    if (rows.length) CACHE.set(board, { at: now, rows });
    return rows;
  } catch {
    return [];
  }
}

export const aiLeaderboardReader: OutsideReader = async (question, now) => {
  try {
    const match = matchArenaQuestion(question);
    if (!match) return [];
    if (question.closesAt && Date.parse(question.closesAt) < now) return [];
    const rows = await fetchRows(match.board, now);
    const read = buildArenaRead(question, match, rows, now);
    return read ? [read] : [];
  } catch {
    return [];
  }
};

export default aiLeaderboardReader;

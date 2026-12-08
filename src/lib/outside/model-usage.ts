// OpenRouter's market share by AI lab (openrouter.ai/rankings), which Polymarket's "#N AI lab by OpenRouter market
// share week of <date>" questions settle on. OpenRouter is a service that passes developers' requests on to most AI
// companies' models, and it publishes how its traffic splits between them. The chart itself is drawn in the browser,
// but the page carries the same figures as a plain-text table for screen readers: each lab's share of the most recent
// COMPLETE week. That table is read here (one request, kept for half an hour).
//
// Context only: last week's order is not this week's, the page counts requests (the rules break ties by tokens), and
// the question settles on the chart once the following week appears. No chance is given.
//
// Not covered: LiveBench's coding table and arena.ai's Agent Arena (both drawn in the browser from files a script
// would need several requests to piece together, or behind a bot check), and LMArena, which ai-leaderboard.ts reads.

import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";

export const RANKINGS_URL = "https://openrouter.ai/rankings";
const HEADERS = { "User-Agent": "PulseDesk/1.0", Accept: "text/html" };
const DAY_MS = 86400000;

export type ShareRow = { rank: number | null; author: string; share: number; change: string | null };
export type ShareTable = { weekStart: string; metric: "requests" | "tokens"; rows: ShareRow[] };

const MONTHS: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

/** "Nov 23, 2026" or "November 30, 2026" → "2026-11-23"; with no year, the year of `ref` (ISO date) nearest to it. */
export function dayOf(text: string, ref?: string): string | null {
  const m = /\b([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s*(\d{4}))?\b/.exec(text ?? "");
  if (!m || !(m[1].toLowerCase() in MONTHS)) return null;
  const mo = MONTHS[m[1].toLowerCase()];
  const d = Number(m[2]);
  let y = m[3] ? Number(m[3]) : NaN;
  if (!Number.isFinite(y)) {
    if (!ref) return null;
    const r = Date.parse(`${ref}T00:00:00Z`);
    const base = new Date(r).getUTCFullYear();
    const pick = [base - 1, base, base + 1].map((yy) => Date.UTC(yy, mo, d)).sort((a, b) => Math.abs(a - r) - Math.abs(b - r))[0];
    y = new Date(pick).getUTCFullYear();
  }
  const t = new Date(Date.UTC(y, mo, d));
  return t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null;
}

const cellText = (s: string) =>
  s.replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

/**
 * The market-share table the rankings page carries as text: the heading "Market share by model author, as text", a
 * sentence naming the week ("in the week beginning Nov 23, 2026") and what is counted ("share of text requests"),
 * then rows of rank, author, share and change. Null when any part is missing.
 */
export function parseShareTable(html: string): ShareTable | null {
  if (typeof html !== "string") return null;
  const at = html.search(/Market share by model author, as text/i);
  if (at < 0) return null;
  const seg = html.slice(at, at + 40000);
  const intro = cellText(seg.slice(0, seg.search(/<table/i) > 0 ? seg.search(/<table/i) : 2000));
  const week = /week beginning ([A-Za-z]{3,9}\.? \d{1,2}, \d{4})/i.exec(intro);
  const weekStart = week ? dayOf(week[1]) : null;
  if (!weekStart) return null;
  const metric = /share of (?:text )?requests/i.test(intro) ? "requests" : /share of (?:text )?tokens/i.test(intro) ? "tokens" : null;
  if (!metric) return null;
  const table = /<table[^>]*>([\s\S]*?)<\/table>/i.exec(seg)?.[1];
  if (!table) return null;
  const rows: ShareRow[] = [];
  for (const tr of table.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...tr[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => cellText(c[1]));
    if (cells.length < 3) continue;
    const share = /^(\d{1,3}(?:\.\d+)?)%$/.exec(cells[2]);
    if (!share) continue; // the header row
    const rank = /^\d+$/.test(cells[0]) ? Number(cells[0]) : null;
    if (!cells[1]) continue;
    rows.push({ rank, author: cells[1], share: Number(share[1]) / 100, change: cells[3] || null });
  }
  const ranked = rows.filter((r) => r.rank != null);
  if (ranked.length < 3 || ranked.some((r, i) => r.rank !== i + 1)) return null;
  const sum = rows.reduce((a, r) => a + r.share, 0);
  if (Math.abs(sum - 1) > 0.02) return null;
  return { weekStart, metric, rows };
}

/** A lab's name lowercased to letters and digits, with the forms the exchanges and OpenRouter use folded together. */
export function labKey(name: string): string {
  const k = (name ?? "").toLowerCase().replace(/\(.*?\)/g, "").replace(/[^a-z0-9]/g, "");
  const ALIASES: Record<string, string> = {
    zai: "zai", zhipu: "zai", zhipuai: "zai", glm: "zai",
    xai: "xai", spacexai: "xai", grok: "xai",
    mistral: "mistral", mistralai: "mistral",
    meta: "meta", metallama: "meta", metaai: "meta",
    moonshot: "moonshot", moonshotai: "moonshot", kimi: "moonshot",
    qwen: "qwen", alibaba: "qwen", alibabaqwen: "qwen",
    google: "google", googledeepmind: "google", gemini: "google",
    openai: "openai", anthropic: "anthropic", deepseek: "deepseek", tencent: "tencent", nvidia: "nvidia",
    minimax: "minimax", xiaomi: "xiaomi", amazon: "amazon", microsoft: "microsoft", stepfun: "stepfun", bytedance: "bytedance",
  };
  return ALIASES[k] ?? k;
}

const PLACE_WORDS: Record<string, number> = { first: 1, top: 1, second: 2, third: 3, fourth: 4, fifth: 5 };

export type UsageQuestion = { place: number; weekStart: string };

/**
 * Whether the question settles on the lab holding one place in OpenRouter's market-share chart for one week. Strict:
 * the title names OpenRouter, market share, a place (#2, second, top) and a week; the rules name openrouter.ai.
 */
export function matchUsageQuestion(q: OutsideQuestion): UsageQuestion | null {
  const title = q.title ?? "";
  const rules = q.rules ?? "";
  if (!/\bopenrouter\b/i.test(title) || !/market share/i.test(title) || !/openrouter\.ai/i.test(rules)) return null;
  // Model-level boards, apps, tokens counts and other questions that share the words.
  if (/\b(model|models|app|apps|token count|tokens|above|over|under|below|more than|less than)\b|%/i.test(title)) return null;
  // "Top 3" is a set of places, not one place.
  if (/\btop\s*\d/i.test(title)) return null;
  const hash = /#\s?(\d)\b/.exec(title);
  const word = /\b(first|top|second|third|fourth|fifth)\b/i.exec(title);
  const place = hash ? Number(hash[1]) : word ? PLACE_WORDS[word[1].toLowerCase()] : null;
  if (!place || place > 5) return null;
  if (hash && word && PLACE_WORDS[word[1].toLowerCase()] !== place) return null;
  const ref = q.closesAt ? q.closesAt.slice(0, 10) : undefined;
  const wk = /\bweek of ([A-Za-z]{3,9}\.? \d{1,2}(?:st|nd|rd|th)?(?:,? \d{4})?)/i.exec(title);
  const weekStart = wk ? dayOf(wk[1], ref) : null;
  if (!weekStart) return null;
  // The rules must speak of the same week.
  const rulesWeek = /for the week of ([A-Za-z]{3,9}\.? \d{1,2}(?:,? \d{4})?)/i.exec(rules);
  if (rulesWeek && dayOf(rulesWeek[1], ref) !== weekStart) return null;
  return { place, weekStart };
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const shortDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
const ordinal = (n: number) => ["", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"][n] ?? `number ${n}`;

/** The read for a matched question. Null when the table is for a later week than the question's. */
export function buildUsageRead(q: OutsideQuestion, uq: UsageQuestion, table: ShareTable, now: number): OutsideRead | null {
  const qWeek = Date.parse(`${uq.weekStart}T00:00:00Z`);
  const tWeek = Date.parse(`${table.weekStart}T00:00:00Z`);
  if (!(tWeek <= qWeek) || qWeek - tWeek > 28 * DAY_MS) return null;
  const labs = table.rows.filter((r) => r.rank != null);
  const byKey = new Map(labs.map((r) => [labKey(r.author), r]));
  const holder = labs.find((r) => r.rank === uq.place);
  const outcomeLines = q.outcomes
    .filter((o) => !/^(other|any other|ai lab [a-z]|company [a-z])$/i.test(o.label.trim()))
    .map((o) => {
      const r = byKey.get(labKey(o.label));
      return r ? `${o.label} ${ordinal(r.rank!)} at ${pct(r.share)}` : `${o.label} not among the ${labs.length} labs listed`;
    });
  const same = tWeek === qWeek;
  const top = labs.slice(0, Math.max(uq.place + 2, 5)).map((r) => `${r.rank}. ${r.author} ${pct(r.share)}`).join(", ");
  const gap = (() => {
    const a = labs.find((r) => r.rank === uq.place);
    const b = labs.find((r) => r.rank === uq.place + 1);
    return a && b ? ` The ${ordinal(uq.place)} and ${ordinal(uq.place + 1)} labs were ${((a.share - b.share) * 100).toFixed(1)} points apart.` : "";
  })();
  return {
    id: "openrouter-market-share",
    source: "OpenRouter (rankings)",
    url: RANKINGS_URL,
    label: `OpenRouter market share by AI lab, week beginning ${shortDay(table.weekStart)}${same ? " (this question's week)" : " (last complete week)"}`,
    value: top,
    detail:
      `OpenRouter passes developers' requests on to many AI companies' models and publishes each lab's share of its ${table.metric === "requests" ? "text requests" : "tokens"}. ` +
      `${holder ? `${holder.author} held the ${ordinal(uq.place)} place.` : ""}${gap} By outcome: ${outcomeLines.join("; ")}. ` +
      (same
        ? "This is the question's own week; it settles on the chart as shown once the next week's figures appear, so later changes to the page still count."
        : `This question is about the week beginning ${shortDay(uq.weekStart)}, which is not complete. The chart on OpenRouter's page also shows that week as it builds up, but the text this site reads carries only finished weeks, so traders watching the chart can know more than this; shares can move several points in a week when a lab releases or prices a model.`) +
      (table.metric === "requests" ? " The chart counts requests (OpenRouter says so on the page); only ties are broken by tokens." : ""),
    asOf: new Date(Math.min(now, tWeek + 7 * DAY_MS)).toISOString(),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Fetching
// ---------------------------------------------------------------------------------------------------------------

const KEEP_MS = 30 * 60000;
let kept: { at: number; p: Promise<ShareTable | null> } | null = null;

/** The market-share table: one request, kept for half an hour. Never throws. */
export function fetchShareTable(now: number): Promise<ShareTable | null> {
  if (kept && Math.abs(now - kept.at) < KEEP_MS) return kept.p;
  const p = (async () => {
    try {
      const res = await politeFetch(RANKINGS_URL, { headers: HEADERS, signal: AbortSignal.timeout(8000) });
      if (res.status !== 200 || !/html/i.test(res.headers.get("content-type") ?? "")) return null;
      return parseShareTable(await res.text());
    } catch {
      return null;
    }
  })();
  const mine = { at: now, p };
  kept = mine;
  p.then((t) => {
    if (!t && kept === mine) kept = null;
  });
  return p;
}

export const readModelUsage: OutsideReader = async (question, now) => {
  try {
    const uq = matchUsageQuestion(question);
    if (!uq) return [];
    const closes = question.closesAt ? Date.parse(question.closesAt) : NaN;
    if (Number.isFinite(closes) && closes <= now) return [];
    const table = await fetchShareTable(now);
    if (!table) return [];
    const read = buildUsageRead(question, uq, table, now);
    return read ? [read] : [];
  } catch {
    return [];
  }
};

export default readModelUsage;

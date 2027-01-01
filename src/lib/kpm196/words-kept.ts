// kpm196: the sources' own words, kept from answers the site already fetches. NO REQUEST IS ADDED.
//   Manifold   the description of a question with several answers, from the one read that fetches its answers (the lists carry none);
//   PredictIt  each question's end dates and both sides of each choice's quote, from the hourly feed (the feed has no rule text).
// Pure, with the one small store step at the end.
import type { Sql } from "../db.ts";

export const WORDS_KEY = "outside-source-words", PREDICTIT_WORDS_KEY = "predictit-words";
const MOST = 400, LONG = 1500;
export type KeptWords = Record<string, { rule: string; at: string }>;

/** Manifold's own words on how a market ends; null when the answer has none. */
export function manifoldWords(json: unknown): { url: string; rule: string } | null {
  const m = json as { url?: unknown; textDescription?: unknown } | null;
  const rule = typeof m?.textDescription === "string" ? m.textDescription.replace(/\s+/g, " ").trim() : "";
  return typeof m?.url === "string" && /^https:\/\/manifold\.markets\//.test(m.url) && rule ? { url: m.url, rule: rule.length > LONG ? `${rule.slice(0, LONG)}…` : rule } : null;
}
export function withWords(had: KeptWords | null, got: { url: string; rule: string }, now: number): KeptWords {
  const all = { ...(had ?? {}), [got.url]: { rule: got.rule, at: new Date(now).toISOString() } };
  return Object.fromEntries(Object.entries(all).sort((a, b) => (a[1].at < b[1].at ? 1 : -1)).slice(0, MOST));
}
export type PredictItWords = { at: string; markets: Record<string, { ends: string[]; /** [bid, ask] of each open choice, in the feed's order */ quotes: Array<[number | null, number | null]> }> };
const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);
export function predictItWords(json: unknown, now: number): PredictItWords {
  const markets: PredictItWords["markets"] = {}, list = (json as { markets?: unknown } | null)?.markets;
  for (const m of Array.isArray(list) ? (list as Array<Record<string, unknown>>) : []) {
    if (m?.status !== "Open" || typeof m.url !== "string" || !Array.isArray(m.contracts)) continue;
    const open = (m.contracts as Array<Record<string, unknown>>).filter((c) => c?.status === "Open");
    markets[m.url] = { ends: [...new Set(open.map((c) => c.dateEnd).filter((d): d is string => typeof d === "string" && /^\d{4}-/.test(d)))], quotes: open.map((c) => [num(c.bestSellYesCost), num(c.bestBuyYesCost)]) };
  }
  return { at: new Date(now).toISOString(), markets };
}

const put = (sql: Sql, key: string, value: unknown) => sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [key, JSON.stringify(value)]);
/** Both keepers stop nothing when they fail: the step that calls them has its own work. */
export const keepPredictItWords = (sql: Sql, json: unknown, now: number) => put(sql, PREDICTIT_WORDS_KEY, predictItWords(json, now)).then(() => undefined, () => undefined);
export async function keepManifoldWords(sql: Sql, json: unknown, now: number): Promise<void> {
  try {
    const got = manifoldWords(json);
    if (!got) return;
    const [row] = (await sql.query(`select value from kv where key = $1`, [WORDS_KEY])) as Array<{ value: unknown }>, had = (typeof row?.value === "string" ? JSON.parse(row.value) : row?.value ?? null) as KeptWords | null;
    await put(sql, WORDS_KEY, withWords(had, got, now));
  } catch {
    /* kept next time */
  }
}

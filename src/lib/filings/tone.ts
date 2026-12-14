// Filing tone from the Loughran-McDonald word lists (owneryes, 2026-12-14; register 2026-12-14-filings-f1-tone). Pure.
//
// Owner, 2026-12-14: "This is just for me it's not commercial. Yes to anything that adds capabilities to the platform".
// The authors' page says the lists are free for academic research and asks for a licence for commercial use; this site
// is personal and non-commercial. The lists are NEVER in this repository: the filings job (scripts/filings-features.mjs)
// fetches the master dictionary from the authors' published page inside GitHub Actions at run time and keeps its copy
// only in the Actions cache (owneryes.test.ts guards that no word-list file is tracked).
//
// The master file has one row per word and one column per category; a category cell holds the year the word was added
// (a positive year), 0 when not in the list, or minus the year it was removed. Only positive years count.

export const LM_PAGE = "https://sraf.nd.edu/loughranmcdonald-master-dictionary/";
export const LM_CATEGORIES = ["negative", "positive", "uncertainty", "litigious", "constraining"] as const;
export type LmCategory = (typeof LM_CATEGORIES)[number];
export type LmDictionary = Record<LmCategory, Set<string>> & { words: number };

const SHORT: Record<LmCategory, string> = { negative: "neg", positive: "pos", uncertainty: "unc", litigious: "lit", constraining: "con" };

/** The master dictionary CSV, read by column name. Null when the header is not the dictionary's. */
export function parseLmDictionary(csv: string): LmDictionary | null {
  const lines = String(csv ?? "").replace(/^﻿/, "").split(/\r?\n/);
  const head = (lines[0] ?? "").split(",").map((h) => h.trim().toLowerCase());
  const word = head.indexOf("word");
  const col = Object.fromEntries(LM_CATEGORIES.map((c) => [c, head.indexOf(c)])) as Record<LmCategory, number>;
  if (word < 0 || LM_CATEGORIES.some((c) => col[c] < 0)) return null;
  const out = Object.fromEntries(LM_CATEGORIES.map((c) => [c, new Set<string>()])) as Record<LmCategory, Set<string>>;
  let words = 0;
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i]) continue;
    const f = lines[i].split(",");
    const w = (f[word] ?? "").trim().toUpperCase();
    if (!/^[A-Z][A-Z'-]*$/.test(w)) continue;
    words++;
    for (const c of LM_CATEGORIES) if (Number(f[col[c]]) > 0) out[c].add(w);
  }
  return { ...out, words };
}

/** Shares of a text's words in each list (words = runs of letters, compared upper case). */
export function toneOf(text: string, d: LmDictionary): Record<LmCategory, number> & { words: number } {
  const toks = String(text ?? "").match(/[A-Za-z]+/g) ?? [];
  const n = toks.length;
  const hits = Object.fromEntries(LM_CATEGORIES.map((c) => [c, 0])) as Record<LmCategory, number>;
  for (const t of toks) {
    const u = t.toUpperCase();
    for (const c of LM_CATEGORIES) if (d[c].has(u)) hits[c]++;
  }
  const out = { words: n } as Record<LmCategory, number> & { words: number };
  for (const c of LM_CATEGORIES) out[c] = n ? hits[c] / n : 0;
  return out;
}

/** The stored feature keys for one part of a paper: tone_<part>_neg, _pos, _unc, _lit, _con. Empty with no words. */
export function toneFeatures(part: string, text: string, d: LmDictionary): Record<string, number> {
  const t = toneOf(text, d);
  if (!t.words) return {};
  const out: Record<string, number> = {};
  for (const c of LM_CATEGORIES) out[`tone_${part}_${SHORT[c]}`] = Math.round(t[c] * 1e6) / 1e6;
  return out;
}

/** The Google Drive file id of the master dictionary's CSV, from the authors' page. Null when not found. */
export function dictionaryLink(html: string): string | null {
  const a = /<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  for (let m = a.exec(html); m; m = a.exec(html)) {
    const text = m[2].replace(/<[^>]+>/g, "");
    if (!/MasterDictionary/i.test(text) || !/\.csv\b/i.test(text)) continue;
    const id = /\/file\/d\/([A-Za-z0-9_-]{20,})/.exec(m[1]) ?? /[?&]id=([A-Za-z0-9_-]{20,})/.exec(m[1]);
    if (id) return id[1];
  }
  return null;
}

/** The direct download address of a Drive file (the large-file confirmation accepted in the address). */
export const downloadUrl = (id: string): string => `https://drive.usercontent.google.com/download?id=${encodeURIComponent(id)}&export=download&confirm=t`;

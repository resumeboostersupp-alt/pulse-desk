// Congress.gov API (api.congress.gov, Library of Congress; key from https://api.congress.gov/sign-up/, issued through
// api.data.gov): for "will <bill> pass / be signed / become law" questions that name the bill's number (H.R. 1,
// S. 2296, H.J.Res. 7 ...), the bill's title, its latest action and whether it has become law. Context only: no chance.
//
// KEY: DATA_GOV_API_KEY (an api.data.gov key; the same key serves openFEC, see fec-totals.ts). With none set this
// reader returns [] and makes no request. It is sent in the X-Api-Key header, which api.data.gov accepts for every API
// it fronts (https://api.data.gov/docs/developer-manual/: "X-Api-Key HTTP header", "api_key GET query parameter" or
// basic auth), so no URL carries it.
//
// FREE TIER: Congress.gov's README (https://github.com/LibraryOfCongress/api.congress.gov) says "The rate limit is set
// to 5,000 requests per hour"; api.data.gov's default is 1,000 an hour per key across its APIs, and over the limit it
// answers 429 OVER_RATE_LIMIT and blocks the key for an hour. Attribution it suggests: "Data retrieved from
// Congress.gov." This reader keeps each bill 3 hours and stops on any 429 or 403.
//
// RESPONSE SHAPE relied on: Congress.gov documents the bill item's elements in BillEndpoint.md
// (https://github.com/LibraryOfCongress/api.congress.gov/blob/main/Documentation/BillEndpoint.md): number, type,
// congress, originChamber, introducedDate, title, latestAction { actionDate, text, actionTime }, laws [{ type, number }],
// policyArea { name }. With format=json the item comes back as { bill: { ... }, request: { ... } }. The doc lists the
// elements in their XML form; the JSON wrapper key "bill" and the exact JSON nesting of "laws" (array) were not shown
// on that page, so the parser accepts laws as an array or as { item: [...] } and gives null on anything else.

import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";
import { envKey, isStopStatus } from "./env-key.ts";

export const ENV = "DATA_GOV_API_KEY";
const API = "https://api.congress.gov/v3/bill/";
const CACHE_MS = 3 * 3600_000;

export type BillType = "hr" | "s" | "hjres" | "sjres" | "hconres" | "sconres" | "hres" | "sres";
export type BillRef = { congress: number; type: BillType; number: number };

const PAGE_TYPE: Record<BillType, string> = {
  hr: "house-bill",
  s: "senate-bill",
  hjres: "house-joint-resolution",
  sjres: "senate-joint-resolution",
  hconres: "house-concurrent-resolution",
  sconres: "senate-concurrent-resolution",
  hres: "house-resolution",
  sres: "senate-resolution",
};
const SHOW_TYPE: Record<BillType, string> = { hr: "H.R.", s: "S.", hjres: "H.J.Res.", sjres: "S.J.Res.", hconres: "H.Con.Res.", sconres: "S.Con.Res.", hres: "H.Res.", sres: "S.Res." };

/** The Congress in session on a date (the 119th runs 2025-2026). */
export function congressFor(now: number): number {
  const y = new Date(now).getUTCFullYear();
  return Math.floor((y - 1789) / 2) + 1;
}

const ORD = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;

/** The first bill number written in a text, e.g. "H.R. 1", "HR 4521", "S. 2296", "H.J.Res. 7", "S.Con.Res.12". */
export function findBill(text: string): Omit<BillRef, "congress"> | null {
  const s = text ?? "";
  const pats: Array<[RegExp, BillType]> = [
    [/\bH\.?\s?J\.?\s?Res\.?\s?(\d{1,5})\b/i, "hjres"],
    [/\bS\.?\s?J\.?\s?Res\.?\s?(\d{1,5})\b/i, "sjres"],
    [/\bH\.?\s?Con\.?\s?Res\.?\s?(\d{1,5})\b/i, "hconres"],
    [/\bS\.?\s?Con\.?\s?Res\.?\s?(\d{1,5})\b/i, "sconres"],
    [/\bH\.?\s?Res\.?\s?(\d{1,5})\b/i, "hres"],
    [/\bS\.?\s?Res\.?\s?(\d{1,5})\b/i, "sres"],
    [/\bH\.\s?R\.\s?(\d{1,5})\b|\bHR\s?(\d{1,5})\b/, "hr"],
    [/(?:^|[\s(])S\.\s?(\d{1,5})\b/, "s"],
  ];
  let best: { at: number; ref: Omit<BillRef, "congress"> } | null = null;
  for (const [re, type] of pats) {
    const m = re.exec(s);
    if (!m) continue;
    const n = Number(m[1] ?? m[2]);
    if (!Number.isInteger(n) || n < 1) continue;
    if (!best || m.index < best.at) best = { at: m.index, ref: { type, number: n } };
  }
  return best?.ref ?? null;
}

/** The title must say it is about a bill. Also the prefilter test for this reader (title only). */
export const ACT_WORDS = /\b(bills?|acts?|laws?|resolutions?|H\.\s?R\.?\s?\d+|HR\s?\d+|S\.\s?\d+|signed|veto\w*)\b/i;
const PASS_WORDS = /\b(pass\w*|sign\w*|enact\w*|become law|becomes law|into law|veto\w*|clear\w*|approv\w*|adopt\w*|vote)\b/i;

/** The bill a question is about, when its title is about a bill passing and its title or rules give the number. */
export function matchBillQuestion(q: Pick<OutsideQuestion, "title" | "rules">, now: number): BillRef | null {
  const title = q.title ?? "";
  const rules = q.rules ?? "";
  if (!ACT_WORDS.test(title) || !PASS_WORDS.test(title)) return null;
  if (/\b(uk|parliament|canada|australia|eu|european|state senate|state house|assembly|legislature)\b/i.test(title)) return null;
  const ref = findBill(title) ?? findBill(rules);
  if (!ref) return null;
  const cm = `${title}\n${rules}`.match(/\b(1\d{2})(?:st|nd|rd|th) Congress\b/i);
  const congress = cm ? Number(cm[1]) : congressFor(now);
  if (congress < 93 || congress > congressFor(now) + 1) return null;
  return { congress, ...ref };
}

export type BillStatus = { title: string; introduced: string | null; actionDate: string | null; actionText: string | null; law: string | null };

/** The bill item from a format=json response, checked against the bill asked for. Null on anything unrecognised. */
export function parseBillResponse(json: unknown, ref: BillRef): BillStatus | null {
  const b = (json as { bill?: unknown } | null)?.bill as
    | { congress?: unknown; type?: unknown; number?: unknown; title?: unknown; introducedDate?: unknown; latestAction?: { actionDate?: unknown; text?: unknown }; laws?: unknown }
    | undefined;
  if (!b || typeof b !== "object") return null;
  if (Number(b.congress) !== ref.congress || Number(b.number) !== ref.number || String(b.type ?? "").toLowerCase() !== ref.type) return null;
  if (typeof b.title !== "string" || !b.title.trim()) return null;
  const lawsRaw = Array.isArray(b.laws) ? b.laws : Array.isArray((b.laws as { item?: unknown })?.item) ? (b.laws as { item: unknown[] }).item : [];
  const law = lawsRaw
    .map((l) => l as { type?: unknown; number?: unknown })
    .filter((l) => typeof l?.number === "string" || typeof l?.number === "number")
    .map((l) => `${typeof l.type === "string" ? l.type : "Law"} ${l.number}`)[0] ?? null;
  const la = b.latestAction && typeof b.latestAction === "object" ? b.latestAction : {};
  return {
    title: b.title.trim(),
    introduced: typeof b.introducedDate === "string" ? b.introducedDate : null,
    actionDate: typeof la.actionDate === "string" ? la.actionDate : null,
    actionText: typeof la.text === "string" ? la.text.trim().slice(0, 400) : null,
    law,
  };
}

export function billPage(ref: BillRef): string {
  return `https://www.congress.gov/bill/${ORD(ref.congress)}-congress/${PAGE_TYPE[ref.type]}/${ref.number}`;
}

/** The read. Pure. */
export function buildBillRead(ref: BillRef, s: BillStatus, now: number): OutsideRead {
  const name = `${SHOW_TYPE[ref.type]} ${ref.number} (${ORD(ref.congress)} Congress)`;
  const latest = s.actionText ? `${s.actionDate ? `${s.actionDate}: ` : ""}${s.actionText}` : "no action listed";
  return {
    id: "congress-bill",
    source: "Congress.gov (Library of Congress)",
    url: billPage(ref),
    label: `Status of ${name}: ${s.title.slice(0, 140)}`,
    value: s.law ? `Became ${s.law}. Latest action ${latest}` : `Latest action ${latest}`,
    detail:
      (s.law
        ? "Congress.gov lists this bill as enacted. "
        : "Not enacted as of the latest action listed. A bill must pass both chambers in the same text and be signed (or a veto overridden) to become law. ") +
      `Check that this is the bill the question means: the number was read from the question's title or rules. Data retrieved from Congress.gov.`,
    asOf: s.actionDate && Number.isFinite(Date.parse(`${s.actionDate}T12:00:00Z`)) ? new Date(`${s.actionDate}T12:00:00Z`).toISOString() : new Date(now).toISOString(),
  };
}

const memo = new Map<string, { at: number; status: BillStatus }>();
/** Bills whose request just failed (a number that is not a bill gives 404): not asked again for FAIL_MS. */
const failed = new Map<string, number>();
/** Requests in flight, so questions read at the same moment share one request. */
const pending = new Map<string, Promise<BillStatus | null>>();
const FAIL_MS = 30 * 60_000;
let stopped = false;

export function resetCongressForTests(): void {
  memo.clear();
  failed.clear();
  pending.clear();
  stopped = false;
}

/** One bill. Null with no key, after a 429/403, or on any failure. Never throws. */
export async function loadBill(ref: BillRef, now: number, fetcher: typeof fetch = fetch): Promise<BillStatus | null> {
  const key = envKey(ENV);
  if (!key || stopped) return null;
  const cacheKey = `${ref.congress}/${ref.type}/${ref.number}`;
  const hit = memo.get(cacheKey);
  if (hit && now - hit.at < CACHE_MS) return hit.status;
  const fail = failed.get(cacheKey);
  if (fail != null && now - fail < FAIL_MS) return null;
  const inflight = pending.get(cacheKey);
  if (inflight) return inflight;
  const run = (async (): Promise<BillStatus | null> => {
    try {
      const res = await fetcher(`${API}${ref.congress}/${ref.type}/${ref.number}?format=json`, {
        headers: { "X-Api-Key": key, Accept: "application/json", "User-Agent": "PulseDesk/1.0" },
        signal: AbortSignal.timeout(8000),
      });
      if (isStopStatus(res.status)) {
        stopped = true;
        return null;
      }
      const status = res.status === 200 ? parseBillResponse(await res.json(), ref) : null;
      if (status) memo.set(cacheKey, { at: now, status });
      else failed.set(cacheKey, now);
      return status;
    } catch {
      failed.set(cacheKey, now);
      return null;
    }
  })();
  pending.set(cacheKey, run);
  try {
    return await run;
  } finally {
    pending.delete(cacheKey);
  }
}

export const congressBillsReader: OutsideReader = async (question, now) => {
  try {
    if (!envKey(ENV)) return [];
    const ref = matchBillQuestion(question, now);
    if (!ref) return [];
    const s = await loadBill(ref, now);
    return s ? [buildBillRead(ref, s, now)] : [];
  } catch {
    return [];
  }
};

export default congressBillsReader;

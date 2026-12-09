// The other crowds' open markets, read into one shape for the same-question matcher (crowd-match.ts). Pure parsing:
//   Manifold   play money. The public search endpoint lists open markets a thousand at a time (three sort orders are
//              read, so the most liquid, most traded and most popular are all held); a multiple-choice market's answers
//              come from its own market read, asked only for markets whose wording already agrees with an event.
//              Markets with fewer than 20 different traders are left out (the bar the question page already uses).
//   PredictIt  real money, small limits. One all-markets feed. A contract's chance is the middle of a quote no wider
//              than 10 cents, else its last trade held inside the quote (predictit.ts contractChance).
import { contractChance, parseFeed } from "../outside/predictit.ts";
import type { CrowdAnswer, CrowdMarket } from "./crowd-match.ts";

export const MANIFOLD_MIN_TRADERS = 20;
export const MANIFOLD_LISTS = ["liquidity", "24-hour-vol", "most-popular"] as const;
export const manifoldListUrl = (sort: (typeof MANIFOLD_LISTS)[number]) => `https://api.manifold.markets/v0/search-markets?term=&limit=1000&filter=open&sort=${sort}&offset=0`;
export const manifoldMarketUrl = (id: string) => `https://api.manifold.markets/v0/market/${encodeURIComponent(id)}`;
export const PREDICTIT_FEED = "https://www.predictit.org/api/marketdata/all/";

/** A chance to four places: a quote's middle is not 0.21000000000000002. */
const r4 = (x: number) => Math.round(x * 1e4) / 1e4;
const iso = (ms: unknown) => (typeof ms === "number" && Number.isFinite(ms) && ms > 0 && ms < 4e12 ? new Date(ms).toISOString() : null);

/** Manifold's list answer: open, play-money, yes/no or multiple-choice markets with enough traders. */
export function parseManifoldList(json: unknown): CrowdMarket[] {
  if (!Array.isArray(json)) return [];
  const out: CrowdMarket[] = [];
  for (const m of json as Array<Record<string, unknown>>) {
    if (!m || typeof m.id !== "string" || typeof m.question !== "string" || typeof m.url !== "string" || !/^https:\/\/manifold\.markets\//.test(m.url)) continue;
    if (m.isResolved === true || (m.token != null && m.token !== "MANA")) continue;
    if (typeof m.uniqueBettorCount !== "number" || m.uniqueBettorCount < MANIFOLD_MIN_TRADERS) continue;
    const binary = m.outcomeType === "BINARY";
    if (!binary && m.outcomeType !== "MULTIPLE_CHOICE") continue;
    const p = typeof m.probability === "number" && m.probability >= 0 && m.probability <= 1 ? m.probability : null;
    if (binary && p == null) continue;
    out.push({ source: "manifold", id: m.id, question: m.question.slice(0, 400), url: m.url, type: binary ? "binary" : "multi", chance: binary && p != null ? r4(p) : null, answers: binary ? null : parseManifoldAnswers(m), traders: m.uniqueBettorCount, closesAt: iso(m.closeTime), asOf: iso(m.lastBetTime) ?? iso(m.lastUpdatedTime) });
  }
  return out;
}

/** A multiple-choice market's open answers with their chances; null when the answer carried none. */
export function parseManifoldAnswers(json: unknown): CrowdAnswer[] | null {
  const answers = (json as { answers?: unknown } | null)?.answers;
  if (!Array.isArray(answers)) return null;
  const out: CrowdAnswer[] = [];
  for (const a of answers as Array<Record<string, unknown>>) {
    if (!a || typeof a.text !== "string" || typeof a.probability !== "number" || a.resolution) continue;
    if (a.probability < 0 || a.probability > 1) continue;
    out.push({ text: a.text.slice(0, 160), chance: r4(a.probability) });
  }
  return out.length ? out.slice(0, 120) : null;
}

/** PredictIt's feed: a one-contract market is yes/no, a several-contract market multiple choice. */
export function parsePredictIt(json: unknown, now: number): CrowdMarket[] {
  const out: CrowdMarket[] = [];
  const asOf = new Date(now).toISOString();
  for (const m of parseFeed(json)) {
    if (!/^https:\/\/www\.predictit\.org\//.test(m.url)) continue;
    if (m.contracts.length === 1) {
      const c = contractChance(m.contracts[0]);
      if (!c) continue;
      out.push({ source: "predictit", id: String(m.id), question: m.name.slice(0, 400), url: m.url, type: "binary", chance: r4(c.chance), answers: null, traders: null, closesAt: null, asOf });
      continue;
    }
    const answers: CrowdAnswer[] = [];
    for (const c of m.contracts) {
      const p = contractChance(c);
      if (p) answers.push({ text: c.name.slice(0, 160), chance: r4(p.chance) });
    }
    if (answers.length) out.push({ source: "predictit", id: String(m.id), question: m.name.slice(0, 400), url: m.url, type: "multi", chance: null, answers, traders: null, closesAt: null, asOf });
  }
  return out;
}

export const CROWD_NAMES: Record<string, { name: string; what: string }> = {
  manifold: { name: "Manifold", what: "play money: enthusiasts' opinion with nothing real at stake" },
  predictit: { name: "PredictIt", what: "real money with small position limits" },
  kalshi: { name: "Kalshi", what: "the other exchange, real money" },
  polymarket: { name: "Polymarket", what: "the other exchange, real money" },
};

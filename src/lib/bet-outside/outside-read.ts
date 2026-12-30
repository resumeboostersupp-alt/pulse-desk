// "What outside sources say" about one event, as the card and the bet page show it (betsmedia2, 2026-12-09). Pure.
//
// Built from what the site already stores, never on a page view:
//   - other CROWDS asking the same question (crowd-match.ts over the stored Manifold and PredictIt markets);
//   - the OTHER EXCHANGE's price for the same outcome, where the two are paired (the board's own pairing);
//   - a stored REFERENCE for the bet (bet-models: Fed funds futures, the options market, weather models, bookmakers'
//     lines), each with the family's registered test.
// Every row says how it maps to this bet: "same question" or "close proxy" with the difference in words. A CONSENSUS
// line is written only when at least two INDEPENDENT same-question sources price the same outcome; a proxy is never
// part of it. When nothing prices the question the reading says why, in a line specific to the kind of question, and
// names the nearest proxy as a proxy.
import type { EventIn } from "../bet-media/relevance.ts";
import { matchCrowd, eventSig, marketSig, type CrowdMarket, type CrowdMatch, type EventSig, type Sig } from "./crowd-match.ts";
import { CROWD_NAMES } from "./crowd-sources.ts";
import { outsideFamilyOf, type OutsideFamilyId } from "./families.ts";

export const OUTSIDE_VERSION = 1;
export const OUTSIDE_RULE = Object.freeze({ sameShown: 6, proxyShown: 2, pairsShown: 4, consensusMin: 2 });

export type OutsidePair = { outcomeId: string; label: string; theirs: string; chance: number };
export type OutsideRow = {
  /** manifold, predictit, kalshi, polymarket, or a reference's family ("fed", "weather", "sports", "crypto", "econ"). */
  source: string;
  sourceName: string;
  kind: "crowd" | "exchange" | "reference";
  relation: "same" | "proxy";
  /** How it maps to this bet, in words. */
  why: string;
  /** The other venue's own wording, or what the reference is. */
  question: string;
  url: string;
  asOf: string | null;
  pairs: OutsidePair[];
  /** A proxy's own yes chance, in its own terms. */
  chance: number | null;
  /** What kind of figure this is ("play money ...", "real money ...", "untested reference ..."). */
  note: string;
  traders: number | null;
};
export type OutsideConsensus = { outcomeId: string; label: string; n: number; low: number; high: number; mean: number; sources: string[]; line: string };
export type OutsideSummary = {
  v: 1;
  at: string;
  family: OutsideFamilyId;
  familyLabel: string;
  where: string[];
  /** same: at least one same-question figure. proxy: only labelled proxies. none: nothing, with the reason in whyNone. */
  state: "same" | "proxy" | "none";
  rows: OutsideRow[];
  consensus: OutsideConsensus | null;
  whyNone: string | null;
  /** What was searched, for the empty state. */
  checked: { crowdMarkets: number; crowdSources: string[]; crowdAt: string | null };
  line: string;
  /** algo26: a bookmakers' line that is not compared because the game is due within the hour, was due to have started, or has no known start: one sentence with the line. Absent when there is none. */
  past?: string;
};

export type ExchangePair = { venue: string; outcomeId: string; label: string; price: number; url: string | null; at: string | null };
export type RefIn = { family: string; outcomeId: string; label: string; p: number; method: string; asOf: string | null; status: string; testId: string | null; /** algo26: why this line is not compared with the price (game-start.ts lineWords); such a line is no same-question row. */ past?: string };
export type EventForOutside = EventIn & { venue: string; eventId: string };

const pct = (x: number) => (x < 0.01 ? "under 1%" : x > 0.99 ? "over 99%" : `${Math.round(x * 100)}%`);

/** The same-question and proxy matches among the stored crowd markets, best first. `sigs` are the markets' signatures, computed once. */
export function crowdRows(e: EventForOutside, markets: readonly CrowdMarket[], sigs: readonly Sig[], index: ReadonlyMap<string, number[]>, es: EventSig = eventSig(e)): { rows: OutsideRow[]; needAnswers: string[] } {
  const ids = new Set<number>();
  for (const w of es.sig.hard) for (const i of index.get(w) ?? []) ids.add(i);
  const found: Array<{ m: CrowdMarket; r: CrowdMatch }> = [];
  const needAnswers: string[] = [];
  for (const i of ids) {
    const m = markets[i];
    const r = matchCrowd(e, m, es, sigs[i]);
    if (!r) continue;
    if (r.needsAnswers) {
      needAnswers.push(m.id);
      continue;
    }
    found.push({ m, r });
  }
  // Same question first, the market with the most traders first; then proxies, the closest first.
  found.sort((a, b) => (a.r.relation === b.r.relation ? 0 : a.r.relation === "same" ? -1 : 1) || b.r.closeness - a.r.closeness || (b.m.traders ?? 0) - (a.m.traders ?? 0));
  const rows: OutsideRow[] = [];
  const perSource = new Map<string, number>();
  let proxies = 0;
  for (const { m, r } of found) {
    const name = CROWD_NAMES[m.source] ?? { name: m.source, what: "" };
    if (r.relation === "same") {
      // One market per venue per outcome set: a venue's second market on the same question adds a row only if it prices an outcome the first did not.
      const n = perSource.get(m.source) ?? 0;
      const seen = new Set(rows.filter((x) => x.source === m.source && x.relation === "same").flatMap((x) => x.pairs.map((p) => p.outcomeId)));
      if (n >= 2 || (n >= 1 && r.pairs.every((p) => seen.has(p.outcomeId)))) continue;
      perSource.set(m.source, n + 1);
    } else {
      if (proxies >= OUTSIDE_RULE.proxyShown) continue;
      proxies++;
    }
    rows.push({ source: m.source, sourceName: name.name, kind: "crowd", relation: r.relation, why: r.why, question: m.question, url: m.url, asOf: m.asOf, pairs: r.pairs.slice(0, 12), chance: r.relation === "proxy" ? r.chance : null, note: name.what, traders: m.traders });
  }
  return { rows, needAnswers };
}

/** The first word of every market's content words: an event is only scored against markets that share one. */
export function crowdIndex(markets: readonly CrowdMarket[]): { sigs: Sig[]; index: Map<string, number[]> } {
  const sigs = markets.map((m) => marketSig(m));
  const index = new Map<string, number[]>();
  sigs.forEach((s, i) => {
    for (const w of s.hard) {
      const list = index.get(w);
      if (list) list.push(i);
      else index.set(w, [i]);
    }
  });
  return { sigs, index };
}

const REF_NAME: Record<string, string> = { fed: "Fed funds futures", econ: "Cleveland Fed inflation nowcast", weather: "Weather models", sports: "Bookmakers' lines", crypto: "The options market" };

/**
 * The whole reading. `lead` is the event's leading outcomes in the card's order (the consensus is about the first of
 * them that at least two sources price).
 */
export function buildOutside(e: EventForOutside, parts: { crowd: OutsideRow[]; exchange: ExchangePair[]; refs: RefIn[]; lead: ReadonlyArray<{ id: string; label: string }>; checked: OutsideSummary["checked"]; /** algo26: see OutsideSummary.past. */ past?: string }, now: number): OutsideSummary {
  const fam = outsideFamilyOf(e);
  const rows: OutsideRow[] = [];
  // The other exchange: one row for all paired outcomes.
  const byVenue = new Map<string, ExchangePair[]>();
  for (const x of parts.exchange) if (x.price >= 0 && x.price <= 1) byVenue.set(x.venue, [...(byVenue.get(x.venue) ?? []), x]);
  for (const [venue, list] of byVenue) {
    const name = CROWD_NAMES[venue] ?? { name: venue, what: "" };
    rows.push({ source: venue, sourceName: name.name, kind: "exchange", relation: "same", why: "Same question: the two exchanges list the same bet (paired by the board, word for word)", question: e.title, url: list[0].url ?? "", asOf: list.map((x) => x.at).filter(Boolean).sort()[0] ?? null, pairs: list.slice(0, 12).map((x) => ({ outcomeId: x.outcomeId, label: x.label, theirs: x.label, chance: x.price })), chance: null, note: name.what, traders: null });
  }
  // Stored references: one row per family.
  const byFam = new Map<string, RefIn[]>();
  for (const r of parts.refs) if (r.p >= 0 && r.p <= 1) byFam.set(r.family, [...(byFam.get(r.family) ?? []), r]);
  for (const [family, list] of byFam) {
    rows.push({ source: family, sourceName: REF_NAME[family] ?? family, kind: "reference", relation: "same", why: `Same question: a chance worked out for this bet's own outcome (${list[0].method.replace(/\.$/, "")})`, question: list[0].method, url: "", asOf: list.map((x) => x.asOf).filter(Boolean).sort()[0] ?? null, pairs: list.slice(0, 12).map((x) => ({ outcomeId: x.outcomeId, label: x.label, theirs: "reference", chance: x.p })), chance: null, note: list[0].status === "passed" ? "a reference whose registered test passed" : `an untested reference${list[0].testId ? ` (test ${list[0].testId})` : ""}`, traders: null });
  }
  rows.push(...parts.crowd);
  const same = rows.filter((r) => r.relation === "same" && r.pairs.length > 0);
  const proxies = rows.filter((r) => r.relation === "proxy");
  const shown = [...same.slice(0, OUTSIDE_RULE.sameShown), ...proxies.slice(0, OUTSIDE_RULE.proxyShown)];
  // Consensus: the first leading outcome that at least two independent same-question sources price. Two Manifold
  // markets are one source; a proxy is never counted.
  let consensus: OutsideConsensus | null = null;
  const order = [...parts.lead, ...same.flatMap((r) => r.pairs.map((p) => ({ id: p.outcomeId, label: p.label })))];
  for (const o of order) {
    const bySource = new Map<string, number>();
    for (const r of same) {
      const p = r.pairs.find((x) => x.outcomeId === o.id);
      if (p && !bySource.has(r.source)) bySource.set(r.source, p.chance);
    }
    if (bySource.size >= OUTSIDE_RULE.consensusMin) {
      const cs = [...bySource.values()];
      const mean = cs.reduce((s, x) => s + x, 0) / cs.length;
      const names = [...bySource.keys()].map((s) => CROWD_NAMES[s]?.name ?? REF_NAME[s] ?? s);
      consensus = { outcomeId: o.id, label: o.label, n: cs.length, low: Math.min(...cs), high: Math.max(...cs), mean, sources: names, line: `${cs.length} outside sources on the same question put "${o.label}" between ${pct(Math.min(...cs))} and ${pct(Math.max(...cs))} (${names.join(", ")}). Proxies are not counted.` };
      break;
    }
  }
  const state: OutsideSummary["state"] = same.length ? "same" : proxies.length ? "proxy" : "none";
  const checkedText = `Checked: ${fam.where.join("; ")}${parts.checked.crowdMarkets ? ` (${parts.checked.crowdMarkets.toLocaleString("en-US")} open markets on ${parts.checked.crowdSources.join(" and ")})` : ""}.`;
  let whyNone: string | null = null;
  let line: string;
  if (state === "same") {
    const first = same[0];
    const p = first.pairs.find((x) => parts.lead.some((l) => l.id === x.outcomeId)) ?? first.pairs[0];
    line = consensus ? consensus.line : `${first.sourceName} has the same question: "${p.label}" at ${pct(p.chance)}. One outside source, so no consensus is stated.`;
  } else if (state === "proxy") {
    const n = proxies[0];
    whyNone = fam.whyNone;
    line = `No outside source has this exact question. Nearest: ${n.sourceName}'s "${n.question}"${n.chance != null ? ` at ${pct(n.chance)}` : ""}, a proxy (${n.why.replace(/^Close proxy, not the same bet: /, "")}).`;
  } else {
    whyNone = fam.whyNone;
    line = fam.whyNone;
  }
  return { v: 1, at: new Date(now).toISOString(), family: fam.id, familyLabel: fam.label, where: fam.where, state, rows: shown, consensus, whyNone: whyNone ? `${whyNone} ${checkedText}` : null, checked: parts.checked, line, ...(parts.past ? { past: parts.past } : {}) };
}

/** The reading for an event with nothing stored: its family's own "why nothing" line. */
export function emptyOutside(e: EventForOutside, checked: OutsideSummary["checked"], now: number): OutsideSummary {
  return buildOutside(e, { crowd: [], exchange: [], refs: [], lead: [], checked }, now);
}

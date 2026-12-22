// outside2 item 5: the corpus draw on the deployed server (register 2026-12-22-outside2-matcher-corpus). Read only:
// the stored board (bets, as the boards read it) and the stored crowd markets (crowd_markets), no outside request, no
// write. Reached only through the secret-guarded /api/jobs?outside2=corpus inside the database window. The integrator
// keeps its answer outside the repository; the labelling file is made from it by scripts/outside2-corpus.mjs.
import type { Sql } from "@/lib/db";
import { CORPUS_RULE, blind, candidates, drawCorpus, type CorpusEvent } from "./corpus.ts";

export async function readCorpus(sql: Sql, now = Date.now()): Promise<Record<string, unknown>> {
  const [{ storedBoard }, { storedCrowds }, { CROWD_MATCH_VERSION }] = await Promise.all([import("../bets-board.server.ts"), import("../bet-outside/outside.server.ts"), import("../bet-outside/crowd-match.ts")]);
  const s = await storedBoard(sql, now);
  type Group = CorpusEvent & { outcomes: Array<CorpusEvent["outcomes"][number]> };
  const groups = new Map<string, Group>();
  for (const r of s.rows) {
    if (r.closesAt && Date.parse(r.closesAt) <= now) continue;
    const k = `${r.venue}|${r.eventId || r.id}`;
    const g: Group = groups.get(k) ?? { venue: r.venue, eventId: r.eventId || r.id, title: r.event, closesAt: r.closesAt ?? null, outcomes: [] };
    // The board pairs the two exchanges only on keys it counts as matched (one row a side).
    g.outcomes.push({ id: r.id, label: r.outcome || r.event, matchKey: r.matchKey && s.matched.has(r.matchKey) ? r.matchKey : "" });
    if (r.closesAt && (!g.closesAt || r.closesAt < g.closesAt)) g.closesAt = r.closesAt;
    groups.set(k, g);
  }
  const events = [...groups.values()];
  const { markets, newest } = await storedCrowds(sql, now);
  const cands = candidates(events, markets);
  const { pairs, population, byKind } = drawCorpus(cands);
  return {
    ok: true,
    readAt: new Date(now).toISOString(),
    registerId: "2026-12-22-outside2-matcher-corpus",
    matcher: { crowd: CROWD_MATCH_VERSION, exchange: "bets.ts matchKey on matched keys" },
    rule: CORPUS_RULE,
    events: events.length,
    crowdMarkets: markets.length,
    crowdNewest: newest,
    candidates: cands.length,
    population,
    byKind,
    drawn: pairs.length,
    thirds: [0, 1, 2].map((t) => pairs.filter((p) => p.third === t).length),
    pairs,
    blind: blind(pairs),
  };
}

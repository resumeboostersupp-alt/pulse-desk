// The forward record of outside sources (2026-12-02-outside-forward), built one page of marks at a time so the
// page that shows it never has to hold every mark at once. The rule itself (entryFor, resultOf, tally, verdictOf)
// is the registered arithmetic in outside-ledger.ts and is only called here, never changed.
import { entryFor, NEEDED_BLOCKS, resultOf, tally, THRESHOLD, verdictOf, type Tally } from "./outside-ledger.ts";
import { beforeStart, isBookSource } from "./game-start.ts";

/** Readers that are the same source under several ids are scored together. */
export const family = (source: string) => source.replace(/^(cboe)-.*$/, "$1").replace(/^(deribit)-.*$/, "$1").replace(/^(cleveland)-.*$/, "$1").replace(/-(btc|eth)$/, "");
export const NAMES: Record<string, string> = { cboe: "Cboe options (S&P 500)", deribit: "Deribit options (coins)", "fed-futures": "Fed funds futures", "espn-moneyline": "Bookmakers' line (via ESPN)", "espn-predictor": "ESPN model", cleveland: "Cleveland Fed nowcast", predictit: "PredictIt", smarkets: "Smarkets", manifold: "Manifold (play money)", "weather-models": "Weather model ensembles", "open-meteo-ensemble": "Weather model ensembles" };

export type OutsideGap = { venue: string; event: string; outcome: string; url: string; source: string; chance: number; bid: number | null; ask: number | null; side: "yes" | "no"; price: number; edge: number; closesAt: string | null; at: string; /** How the source's chance was worked out, as written down with the mark; empty or missing when the source publishes the chance itself. */ method?: string | null; /** The time the source gave for its own figure, as written down with the mark. */ sourceAsOf?: string | null };
export type OutsideSource = { source: string; name: string; marks: number; open: number; settled: Tally; verdict: "usable" | "nothing found" | "filling in"; /** Log loss of the source and of the quote's middle on settled marks: lower is better. */ sourceLoss: number | null; priceLoss: number | null; scored: number };
export type OutsideRecord = { since: string | null; marks: number; needed: number; threshold: number; sources: OutsideSource[]; all: Tally; gaps: OutsideGap[] };

export type Mark = { venue: string; id: string; source: string; at: string; event_id: string; event: string; outcome: string; url: string; chance: number; bid: number | null; ask: number | null; closes_at: string | null; yes: boolean | null; settled: boolean; /** algo26: the game's start as the source stated it, on marks written since migration 0378. */ starts_at?: string | null; /** Display only: never read by the rule. */ method?: string | null; source_as_of?: string | null };

/**
 * Reads marks in the order they were written, a page at a time, and keeps only what the record needs: per source
 * the counts, the log-loss sums and the paper trades; per bet and source the first mark that triggered the rule
 * and the latest mark. Feeding the marks in one page or in many gives the same record.
 */
export function recordBuilder() {
  // The first mark of each bet and source that triggers the rule is the entry; later marks of that pair are ignored.
  const entered = new Set<string>();
  const bySource = new Map<string, { marks: number; open: number; rows: Array<{ block: string; result: number; won: boolean; price: number; fee: number }>; sLoss: number; pLoss: number; scored: number }>();
  // What is open now is read from the latest mark of each bet and source, not from the entry, whose quote may be days old.
  const latest = new Map<string, Mark>();
  const hold = (x: number) => Math.min(0.995, Math.max(0.005, x));
  let count = 0;
  let since: string | null = null;
  return {
    add(m: Mark, now: number) {
      if (count === 0) since = typeof m.at === "string" ? m.at.slice(0, 10) : null;
      count += 1;
      const source = family(m.source);
      const s = bySource.get(source) ?? { marks: 0, open: 0, rows: [], sLoss: 0, pLoss: 0, scored: 0 };
      bySource.set(source, s);
      s.marks += 1;
      if (m.settled && m.yes != null && m.bid != null && m.ask != null && m.ask > m.bid) {
        const mid = (Number(m.bid) + Number(m.ask)) / 2;
        s.sLoss += -Math.log(m.yes ? hold(Number(m.chance)) : 1 - hold(Number(m.chance)));
        s.pLoss += -Math.log(m.yes ? hold(mid) : 1 - hold(mid));
        s.scored += 1;
      }
      const key = `${m.venue}|${m.id}|${source}`;
      latest.set(key, m);
      if (entered.has(key)) return;
      const entry = entryFor(m.venue, Number(m.chance), m.bid == null ? null : Number(m.bid), m.ask == null ? null : Number(m.ask));
      if (!entry) return;
      entered.add(key);
      if (m.settled) {
        if (m.yes == null) return;
        const result = resultOf(entry, m.yes);
        s.rows.push({ block: `${source}|${m.venue}|${m.event_id}`, result, won: result > 0, price: entry.price, fee: entry.fee });
      } else if (!m.closes_at || Date.parse(m.closes_at) > now) {
        s.open += 1;
      }
    },
    finish(now: number): OutsideRecord {
      const gaps: OutsideGap[] = [];
      for (const m of latest.values()) {
        if (m.settled || (m.closes_at && Date.parse(m.closes_at) <= now)) continue;
        // algo26: a gap is open only while the bookmaker's line still speaks of a game that has not started.
        if (isBookSource(m.source) && !beforeStart({ venue: m.venue, id: m.id, stated: [m.starts_at] }, now)) continue;
        const entry = entryFor(m.venue, Number(m.chance), m.bid == null ? null : Number(m.bid), m.ask == null ? null : Number(m.ask));
        if (!entry) continue;
        const source = family(m.source);
        gaps.push({ venue: m.venue, event: m.event, outcome: m.outcome, url: m.url, source: NAMES[source] ?? source, chance: Number(m.chance), bid: m.bid, ask: m.ask, side: entry.side, price: entry.price, edge: entry.edge, closesAt: m.closes_at, at: m.at, ...(m.method ? { method: m.method } : {}), ...(m.source_as_of ? { sourceAsOf: m.source_as_of } : {}) });
      }
      const sources = [...bySource.entries()].map(([source, s]) => {
        const settled = tally(s.rows);
        return { source, name: NAMES[source] ?? source, marks: s.marks, open: s.open, settled, verdict: verdictOf(settled), sourceLoss: s.scored ? s.sLoss / s.scored : null, priceLoss: s.scored ? s.pLoss / s.scored : null, scored: s.scored };
      }).sort((a, b) => b.marks - a.marks);
      return { since, marks: count, needed: NEEDED_BLOCKS, threshold: THRESHOLD, sources, all: tally([...bySource.values()].flatMap((s) => s.rows.map((r) => ({ ...r, block: r.block.slice(r.block.indexOf("|") + 1) })))), gaps: gaps.sort((a, b) => b.edge - a.edge).slice(0, 40) };
    },
  };
}

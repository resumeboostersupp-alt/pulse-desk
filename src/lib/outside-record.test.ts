import { test } from "node:test";
import assert from "node:assert/strict";
import { entryFor, resultOf, tally, verdictOf, NEEDED_BLOCKS, THRESHOLD } from "./outside-ledger.ts";
import { family, NAMES, recordBuilder, type Mark, type OutsideGap, type OutsideRecord } from "./outside-record.ts";

/**
 * The record as it was computed before it was paged: every mark loaded at once and walked in the order written.
 * Copied from outside-ledger.server.ts as it stood on 2026-12-01, so the paged record can be checked against it.
 */
function wholeRecord(marks: Mark[], now: number): OutsideRecord {
  const entered = new Set<string>();
  const bySource = new Map<string, { marks: number; open: number; rows: Array<{ block: string; result: number; won: boolean; price: number; fee: number }>; sLoss: number; pLoss: number; scored: number }>();
  const latest = new Map<string, Mark>();
  const hold = (x: number) => Math.min(0.995, Math.max(0.005, x));
  for (const m of marks) {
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
    if (entered.has(key)) continue;
    const entry = entryFor(m.venue, Number(m.chance), m.bid == null ? null : Number(m.bid), m.ask == null ? null : Number(m.ask));
    if (!entry) continue;
    entered.add(key);
    if (m.settled) {
      if (m.yes == null) continue;
      const result = resultOf(entry, m.yes);
      s.rows.push({ block: `${source}|${m.venue}|${m.event_id}`, result, won: result > 0, price: entry.price, fee: entry.fee });
    } else if (!m.closes_at || Date.parse(m.closes_at) > now) {
      s.open += 1;
    }
  }
  const gaps: OutsideGap[] = [];
  for (const m of latest.values()) {
    if (m.settled || (m.closes_at && Date.parse(m.closes_at) <= now)) continue;
    const entry = entryFor(m.venue, Number(m.chance), m.bid == null ? null : Number(m.bid), m.ask == null ? null : Number(m.ask));
    if (!entry) continue;
    const source = family(m.source);
    gaps.push({ venue: m.venue, event: m.event, outcome: m.outcome, url: m.url, source: NAMES[source] ?? source, chance: Number(m.chance), bid: m.bid, ask: m.ask, side: entry.side, price: entry.price, edge: entry.edge, closesAt: m.closes_at, at: m.at });
  }
  const sources = [...bySource.entries()].map(([source, s]) => {
    const settled = tally(s.rows);
    return { source, name: NAMES[source] ?? source, marks: s.marks, open: s.open, settled, verdict: verdictOf(settled), sourceLoss: s.scored ? s.sLoss / s.scored : null, priceLoss: s.scored ? s.pLoss / s.scored : null, scored: s.scored };
  }).sort((a, b) => b.marks - a.marks);
  return { since: marks[0]?.at.slice(0, 10) ?? null, marks: marks.length, needed: NEEDED_BLOCKS, threshold: THRESHOLD, sources, all: tally([...bySource.values()].flatMap((s) => s.rows.map((r) => ({ ...r, block: r.block.slice(r.block.indexOf("|") + 1) })))), gaps: gaps.sort((a, b) => b.edge - a.edge).slice(0, 40) };
}

/** A made-up table of marks: a seeded generator, so a failure can be read again. */
function madeUpMarks(n: number, seed: number): Mark[] {
  let x = seed;
  const rand = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
  const pick = <T,>(list: T[]) => list[Math.floor(rand() * list.length)];
  const sources = ["cboe-spx", "cboe-vix1d", "deribit-btc", "deribit-dvol-eth", "fed-futures", "predictit", "smarkets", "espn-moneyline", "cleveland-cpi", "weather-models", "manifold-btc"];
  const start = Date.parse("2026-12-02T00:00:00Z");
  const rows: Mark[] = [];
  for (let i = 0; i < n; i++) {
    const venue = pick(["kalshi", "polymarket"]);
    const bet = Math.floor(rand() * 60);
    const event = Math.floor(bet / 4);
    const bid = rand() < 0.1 ? null : Math.round(rand() * 95) / 100;
    const ask = bid == null || rand() < 0.05 ? null : Math.min(0.99, Math.round((bid + 0.01 + rand() * 0.12) * 100) / 100);
    const settled = rand() < 0.45;
    const at = new Date(start + Math.floor(rand() * 20 * 86400) * 1000).toISOString().replace(/\.\d+Z$/, "Z");
    rows.push({
      venue, id: `${venue[0]}${bet}`, source: pick(sources), at, event_id: `ev${event}`, event: `Question ${event}`, outcome: `Outcome ${bet}`, url: `https://example.com/${bet}`,
      chance: Math.round(rand() * 1000) / 1000, bid, ask,
      closes_at: rand() < 0.1 ? null : new Date(start + Math.floor(rand() * 40 * 86400) * 1000).toISOString().replace(/\.\d+Z$/, "Z"),
      yes: settled ? (rand() < 0.15 ? null : rand() < 0.5) : null, settled,
    });
  }
  // The order the paged query reads them in: when written, then bet and source.
  return rows.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.venue < b.venue ? -1 : a.venue > b.venue ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : a.source < b.source ? -1 : a.source > b.source ? 1 : 0));
}

function paged(marks: Mark[], size: number, now: number): OutsideRecord {
  const build = recordBuilder();
  for (let i = 0; i < marks.length; i += size) for (const m of marks.slice(i, i + size)) build.add(m, now);
  return build.finish(now);
}

test("the paged record is identical to the record read in one go, for any page size", () => {
  const now = Date.parse("2026-12-12T00:00:00Z");
  for (const seed of [1, 7, 42, 2026]) {
    const marks = madeUpMarks(3000, seed);
    const whole = wholeRecord(marks, now);
    // A non-trivial set: some trades settled, some open, some gaps.
    assert.ok(whole.all.entries > 20 && whole.gaps.length > 5, `seed ${seed} made too few cases`);
    for (const size of [1, 7, 500, 5000]) assert.deepEqual(paged(marks, size, now), whole, `seed ${seed}, pages of ${size}`);
  }
});

test("an empty table gives an empty record, not an error", () => {
  const now = Date.parse("2026-12-12T00:00:00Z");
  assert.deepEqual(paged([], 5000, now), wholeRecord([], now));
  assert.equal(paged([], 5000, now).since, null);
});

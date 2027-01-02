// What Best bets shows of its stored list, at the moment it is looked at (kpm2, 2026-12-30). The list is worked out
// about twice an hour and stored with each quote's age as it was THEN, so a list built 50 minutes ago still said
// "quote 3 min ago". Here every age is worked out from the quote's own read time, the stale mark follows it, and a row
// that is only a comparison of two exchanges' prices (a pair lock-in, a price saving) is left out once either price is
// past the limit kpm1 set for every such mark (quote-age.ts). SHOWN rows only: the stored list, the daily record
// written from it and its tests do not read this file. Pure.
import { MAX_COMPARE_AGE_MIN, notCompared, quoteMinutes, tooOldToCompare, type QuoteLeg } from "./quote-age.ts";
import { agoWords, payoff, staleLine, type BestBet, type BestBetsPart, type Leg } from "./best-bets.ts";
import { isLong, longLast, waitWords, waitWordsEasy, type Wait } from "./card3/wait.ts";
import { rightWords } from "./kpm195/words.ts";
import { atNow, beaten } from "./kpm197/now.ts";
import { ORDER_SHARES, realCost, realCostWords } from "./real-cost.ts";

export type AgedRow = { key: string; name: string; label: string; why: string; /** Its exchange said a leg is not trading. */ closed?: boolean };
export type ShownBest = { part: BestBetsPart; aged: AgedRow[]; /** card3: how many rows stand last because they tie money up for more than 90 days. */ long: number };

/** card3: until when a lock-in ties money up; undefined for every other row. */
export function waitOfRow(r: BestBet): Wait | undefined {
  if (r.reason.type !== "lock-in") return undefined;
  return { until: r.setLegs.length ? (r.tiedUntil ?? null) : r.closesAt };
}
/** "$100 becomes about $100.90 ..." on a lock-in; null on every other row. */
export function rowWaitWords(r: BestBet, now: number, easy = false): string | null {
  const w = waitOfRow(r), sizes = [r.leg.size, r.second?.size].filter((x): x is number => x != null && x > 0);
  if (!w) return null;
  const fits = r.setLegs.length ? r.cost : sizes.length ? Math.min(...sizes) * r.cost : null;
  return easy ? waitWordsEasy(r.payoff.pct, w, now, fits, r.second || r.key.startsWith("lock-in:set:cross:") ? "both sites" : "whole set") : waitWords(r.payoff.pct, w, now, fits);
}
/** card3 (register 2026-12-31-card3-long-waits-last): the rows as a visitor sees them, long waits last, each in a group of its own so that no other row of the same question pulls it up. */
export function shownOrder(rows: readonly BestBet[], now: number): BestBet[] {
  return longLast(rows, waitOfRow, now).map((r, i) => {
    const long = isLong(waitOfRow(r), now);
    return { ...r, rank: i + 1, ...(long ? { eventKey: `${r.eventKey}|long`, payoff: { ...r.payoff, line: r.payoff.line.replace(" Over a year away: no yearly rate is shown.", "") } } : {}) };
  });
}

/** The two prices a row compares; [] for a row that rests on one exchange's price. */
export function comparedLegs(r: BestBet): QuoteLeg[] {
  if (r.reason.type === "lock-in" && r.second) return [{ venue: r.leg.venue, at: r.leg.quoteAt }, { venue: r.second.venue, at: r.second.quoteAt }];
  if (r.reason.type === "price-saving" && r.other) return [{ venue: r.leg.venue, at: r.leg.quoteAt }, { venue: r.other.venue, at: r.other.quoteAt }];
  return [];
}

const aged = (l: Leg, now: number): Leg => ({ ...l, ageMin: quoteMinutes(l.quoteAt, now) });
/**
 * kpm3-c: what the row really costs for the shares that can be had (real-cost.ts), the figure every other surface shows.
 * The list is worked out for 100 shares; where fewer stand at the price, Kalshi's rounding makes each dearer. Both legs
 * of a pair are bought in the same number. A leg kept without its fee rate keeps the figure it was stored with.
 */
function atItsSize(r: BestBet, builtAt: string | null | undefined, now: number): BestBet {
  if (r.setLegs.length) return r;
  const known = [r.leg, ...(r.second ? [r.second] : [])].map((l) => l.size).filter((x): x is number => x != null && x > 0);
  const order = r.second ? Math.min(ORDER_SHARES, ...known) : ORDER_SHARES;
  const real = (l: Leg): Leg => {
    const c = l.feeRate === undefined ? null : realCost(l.venue, l.price, l.size, l.feeRate, order);
    return c ? { ...l, fee: c.fee, cost: c.cost, real: c } : l;
  };
  const leg = real(r.leg);
  const second = r.second ? real(r.second) : null;
  const cost = leg.cost + (second?.cost ?? 0);
  if (Math.abs(cost - r.cost) < 1e-9) return { ...r, leg, second };
  const built = Date.parse(builtAt ?? "");
  const closes = r.payoff.days == null ? null : new Date((Number.isFinite(built) ? built : now) + r.payoff.days * 86400_000).toISOString();
  // The sentence keeps the stored figures; it says so only when the tenth of a cent a reader sees is another.
  const tenth = (x: number) => (x * 100).toFixed(1);
  const sentence = tenth(cost) === tenth(r.cost) ? r.reason.sentence : `${r.reason.sentence} That was worked out for 100 shares; for what is on offer ${second ? "the two together cost" : "it costs"} ${second || !leg.real ? `${tenth(cost)}¢ with the fees` : realCostWords(leg.real)}.`;
  return { ...r, leg, second, cost, payoff: payoff(cost, closes, now), reason: { ...r.reason, sentence } };
}
const oldest = (r: BestBet): number | null => {
  const ages = [r.leg.ageMin, ...(r.second ? [r.second.ageMin] : [])];
  return ages.some((a) => a == null) ? null : Math.max(...(ages as number[]));
};
const some = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function shownBest(part: BestBetsPart, now: number): ShownBest {
  const left: AgedRow[] = [];
  const gone: Record<string, number> = {};
  const off = new Set(part.notTrading ?? []);
  const drop = (r: BestBet) => {
    const k = r.lean ? "lean" : r.noFresh ? "no fresh" : r.reason.type;
    gone[k] = (gone[k] ?? 0) + 1;
  };
  const rows: BestBet[] = [];
  let notNow = 0;
  for (const kept of part.rows) {
    // kpm164: a pair joined with the kept set of the same two bets: when a price is too old to compare, the set's own row stands in its place.
    const legsOf = comparedLegs(kept), set = kept.one?.sets?.[0];
    const stored = set && legsOf.length && tooOldToCompare(legsOf, now) ? { ...set, one: kept.one!.setOne } : kept;
    const r = atItsSize(stored, part.at, now);
    if (off.has(r.key)) {
      left.push({ key: r.key, name: r.name, label: r.reason.label, why: "", closed: true });
      drop(r);
      continue;
    }
    const legs = comparedLegs(r);
    if (legs.length && tooOldToCompare(legs, now)) {
      left.push({ key: r.key, name: r.name, label: r.reason.label, why: notCompared(legs, now) ?? "" });
      drop(r);
      continue;
    }
    const at = { ...r, leg: aged(r.leg, now), second: r.second ? aged(r.second, now) : null };
    const age = oldest(at);
    // A kept set's sentence says when its check ran, in the words of the moment the list was built.
    const was = agoWords(r.leg.ageMin);
    const sentence = r.setLegs.length ? r.reason.sentence.replace(`the regular check read ${was}`, `the regular check read ${agoWords(at.leg.ageMin)}`) : r.reason.sentence;
    // kpm197: a row whose chance does not beat its cost now stays in the list, says so, and is not counted as a gap beyond cost.
    if (beaten(r)) { notNow++; drop(r); }
    rows.push(atNow(rightWords({ ...at, rank: rows.length + 1, stale: age == null || age > MAX_COMPARE_AGE_MIN, staleLine: staleLine(age, MAX_COMPARE_AGE_MIN), reason: { ...r.reason, sentence } }, now)));
  }
  // A set-aside question's ages were taken when the list was built: the time since then is added.
  const since = Math.max(0, quoteMinutes(part.at, now) ?? 0);
  const later = <T extends { ageMin: number | null }>(s: T): T => ({ ...s, ageMin: s.ageMin == null ? null : s.ageMin + since });
  const less = (n: number, k: string) => Math.max(0, n - (gone[k] ?? 0));
  const h = part.header;
  const [lockIns, outsideGaps, modelFlags, modelLeans, savings, divergences] = [less(h.lockIns, "lock-in"), less(h.outsideGaps, "outside-view"), less(h.modelFlags, "model-flag"), less(h.modelLeans, "lean"), less(h.savings, "price-saving"), less(h.divergences, "divergence")];
  const said = part.header.line.split("; ");
  if (said.length >= 4) {
    said[0] = lockIns === 0 ? "No true lock-in right now" : some(lockIns, "true lock-in", "true lock-ins");
    said[1] = said[1].replace(/^\d+ outside-view gaps?/, some(outsideGaps, "outside-view gap", "outside-view gaps"));
    said[2] = `${some(modelFlags, "model flag", "model flags")}${modelLeans ? ` and ${some(modelLeans, "weaker model lean", "weaker model leans")}` : ""}`;
    said[3] = some(savings, "price saving", "price savings");
    if (notNow) said.push(`${some(notNow, "row", "rows")} below with a chance that does not beat the cost now`);
  }
  return {
    part: {
      ...part,
      rows: shownOrder(rows, now),
      total: part.total - left.length,
      setAside: part.setAside.map((s) => ({ ...s, kalshi: later(s.kalshi), polymarket: later(s.polymarket) })),
      header: { ...h, lockIns, outsideGaps, modelFlags, modelLeans, savings, divergences, line: said.join("; ") },
    },
    aged: left,
    long: rows.filter((r) => isLong(waitOfRow(r), now)).length,
  };
}

// What Best bets shows of its stored list, at the moment it is looked at (kpm2, 2026-12-30). The list is worked out
// about twice an hour and stored with each quote's age as it was THEN, so a list built 50 minutes ago still said
// "quote 3 min ago". Here every age is worked out from the quote's own read time, the stale mark follows it, and a row
// that is only a comparison of two exchanges' prices (a pair lock-in, a price saving) is left out once either price is
// past the limit kpm1 set for every such mark (quote-age.ts). SHOWN rows only: the stored list, the daily record
// written from it and its tests do not read this file. Pure.
import { MAX_COMPARE_AGE_MIN, notCompared, quoteMinutes, tooOldToCompare, type QuoteLeg } from "./quote-age.ts";
import { agoWords, staleLine, type BestBet, type BestBetsPart, type Leg } from "./best-bets.ts";

export type AgedRow = { key: string; name: string; label: string; why: string; /** Its exchange said a leg is not trading. */ closed?: boolean };
export type ShownBest = { part: BestBetsPart; aged: AgedRow[] };

/** The two prices a row compares; [] for a row that rests on one exchange's price. */
export function comparedLegs(r: BestBet): QuoteLeg[] {
  if (r.reason.type === "lock-in" && r.second) return [{ venue: r.leg.venue, at: r.leg.quoteAt }, { venue: r.second.venue, at: r.second.quoteAt }];
  if (r.reason.type === "price-saving" && r.other) return [{ venue: r.leg.venue, at: r.leg.quoteAt }, { venue: r.other.venue, at: r.other.quoteAt }];
  return [];
}

const aged = (l: Leg, now: number): Leg => ({ ...l, ageMin: quoteMinutes(l.quoteAt, now) });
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
    const k = r.lean ? "lean" : r.reason.type;
    gone[k] = (gone[k] ?? 0) + 1;
  };
  const rows: BestBet[] = [];
  for (const r of part.rows) {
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
    rows.push({ ...at, rank: rows.length + 1, stale: age == null || age > MAX_COMPARE_AGE_MIN, staleLine: staleLine(age, MAX_COMPARE_AGE_MIN), reason: { ...r.reason, sentence } });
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
  }
  return {
    part: {
      ...part,
      rows,
      total: part.total - left.length,
      setAside: part.setAside.map((s) => ({ ...s, kalshi: later(s.kalshi), polymarket: later(s.polymarket) })),
      header: { ...h, lockIns, outsideGaps, modelFlags, modelLeans, savings, divergences, line: said.join("; ") },
    },
    aged: left,
  };
}

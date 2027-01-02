// kpm197: a Best bets row at the moment it is looked at. Its price is read again after the list was made, or its cost is worked out for
// the few shares on offer, while its sentence went on naming the older cost; and a row whose chance no longer beats what it costs now
// still said "Our lean". Here the sentence names the cost now first and the older one as what it is, and such a row says that it has no
// lean at this price. The rule (a chance must beat the cost) is the one the list is made by; no row is added, dropped or moved, and the
// stored list and every record written from it are not touched (best-bets-shown.ts calls this). Pure.
import type { BestBet } from "../best-bets.ts";
import { sideChance } from "../kpm170/newer.ts";

const EPS = 1e-9;
const c1 = (x: number) => `${(x * 100).toFixed(1)}¢`;
const count = (n: number) => (n >= 1 ? Math.floor(n + EPS).toLocaleString("en-US") : n.toFixed(2));
const NAME = { kalshi: "Kalshi", polymarket: "Polymarket" } as const;
export const NO_LEAN = "No lean at this price";

/** The chance of the row's side that stands beside its price: our own newer one where it took an old figure's place. null: the row has none. */
export const chanceNow = (r: BestBet): number | null =>
  r.reason.type !== "outside-view" && r.reason.type !== "model-flag" ? null : r.one?.newer ? sideChance(r.one.newer, r.leg.side) : (r.implied ?? null);
/** True for a single row with a chance that does not beat the cost now. */
export const beaten = (r: BestBet): boolean => { const p = r.setLegs.length || r.second ? null : chanceNow(r); return p != null && !(p > r.cost + EPS); };

const LATER = / That was worked out for 100 shares; for what is on offer it costs [^.]*(?:\.\d[^.]*)?\.$/;
const AGAINST = /against (a cost of )?(\d+(?:\.\d+)?¢) (?:here )?with the fee:/;
const SAVING = /costs (\d+(?:\.\d+)?¢) with the fee on (?:Kalshi|Polymarket) against \d+(?:\.\d+)?¢ on (?:Kalshi|Polymarket): \d+(?:\.\d+)?¢ less for (the same contract|what reads as the same question) \([^)]*\)/;

/** The reason with the cost now. Word for word as it was where the tenth of a cent a reader sees is the same. */
export function costNow(r: BestBet): string {
  const was = r.reason.sentence, part = r.leg.real?.size === "part" ? `, for the ${count(r.leg.real.shares)} on offer` : "";
  if (r.setLegs.length || r.second) return was;
  const s = was.replace(LATER, ""), a = AGAINST.exec(s);
  if (a) return a[2] === c1(r.cost) ? s : s.replace(AGAINST, `against ${a[1] ?? ""}${c1(r.cost)} now with the fee${part}. When the list was made, 100 shares cost ${a[2]} each:`);
  const b = r.reason.type === "price-saving" && r.other ? SAVING.exec(s) : null;
  if (!b || b[1] === c1(r.cost) || !(r.other!.cost > r.cost)) return b && b[1] === c1(r.cost) ? s : was;
  return s.replace(SAVING, `costs ${c1(r.cost)} with the fee on ${NAME[r.leg.venue]}${part} against ${c1(r.other!.cost)} on ${NAME[r.other!.venue]}: ${c1(r.other!.cost - r.cost)} less for ${b[2]}`);
}

export function atNow(r: BestBet): BestBet {
  const sentence = costNow(r), gone = beaten(r);
  if (!gone) return sentence === r.reason.sentence ? r : { ...r, reason: { ...r.reason, sentence } };
  // A limit above today's price cannot stand on a row whose cost for what is on offer is over its chance.
  const one = r.one?.limit.is === "upTo" ? { ...r.one, limit: { is: "none" as const, why: "not worked out" as const } } : r.one;
  return { ...r, lead: NO_LEAN, ...(one ? { one } : {}), reason: { ...r.reason, sentence } };
}

// kpm164: made-up rows for the tests, the pictures and the fresh readers. No name, price or question here is real.
import { buildBestBets, type BestBet, type BestBetsPart, type Leg, type ReasonType, type VenueId } from "../best-bets.ts";
import type { Added, Quote } from "./one-row.ts";
import { legFrom } from "./one-row.ts";

export const T0 = Date.UTC(2031, 0, 15, 15, 0);
export const ago = (min: number, now = T0) => new Date(now - min * 60_000).toISOString();
export const quote = (bid: number, ask: number, min: number, o: Partial<Quote> = {}): Quote => ({ url: "", bid, ask, bidSize: 500, askSize: 500, feeRate: null, at: ago(min), ...o });
const empty = () => buildBestBets({ pairs: [], flags: [], outside: [], moved: [], media: new Map(), locks: [], facts: new Map(), paths: new Map() }, T0);

type Made = { key?: string; type?: ReasonType; event: string; outcome?: string; leg: Leg; second?: Leg; implied?: number; score?: number; noFresh?: string; sentence?: string; set?: { outlay: number; pays: number; legs: string[] }; lead?: string; eventKey?: string };
export function madeRow(m: Made): BestBet {
  const type = m.type ?? "outside-view", cost = m.set ? m.set.outlay : m.leg.cost + (m.second?.cost ?? 0), win = m.set ? m.set.pays - m.set.outlay : 1 - cost;
  return {
    key: m.key ?? `${type}:${m.leg.venue}:${m.leg.id}:${m.leg.side}`, rank: 0, score: m.score ?? 0.1, scoreLine: "made up", eventKey: m.eventKey ?? m.event, eventTitle: m.event, outcome: m.outcome ?? "", name: m.outcome ? `${m.event}: ${m.outcome}` : m.event,
    leg: m.leg, second: m.second ?? null, other: null, implied: m.implied ?? null, cost, stale: false, staleLine: null, ...(m.noFresh ? { noFresh: m.noFresh } : {}), lead: m.lead ?? "Our lean (untested)",
    reason: { type, label: type, sentence: m.sentence ?? "Made up." }, also: [], tested: { badge: "Untested", testId: null, record: "Untested." }, wrongIf: "It is wrong if the made-up figure is off.",
    closesAt: new Date(T0 + 30 * 86400_000).toISOString(), payoff: { days: 30, perShare: win, pct: win / cost, annual: null, line: "Made up." }, rules: [], comparable: null, setLegs: m.set?.legs ?? [], drawer: { venue: m.leg.venue, id: m.leg.id },
  };
}
export const leg = (venue: VenueId, id: string, side: "yes" | "no", q: Quote): Leg => legFrom(`${venue}|${id}`, side, q)!;
export const partOf = (rows: BestBet[]): BestBetsPart => {
  const n = (t: ReasonType) => rows.filter((r) => r.reason.type === t && !r.noFresh).length, e = empty(), old = rows.filter((r) => r.noFresh).length;
  const h = { ...e.header, lockIns: n("lock-in"), outsideGaps: n("outside-view"), modelFlags: n("model-flag"), savings: n("price-saving"), divergences: n("divergence"), noFresh: old };
  return { ...e, view: 2, rows: rows.map((r, i) => ({ ...r, rank: i + 1 })), total: rows.length, header: { ...h, line: `${h.lockIns} true lock-ins; ${h.outsideGaps} outside-view gaps beyond cost and ${old} with no fresh chance (9 outcomes had an outside source); ${h.modelFlags} model flags; ${h.savings} price savings; ${h.divergences} news-and-price divergences` } };
};
export const noneAdded = (part: BestBetsPart, o: Partial<Added> = {}): Added => ({ v: 1, of: part.at, split: [], mates: {}, near: {}, apart: [], sets: {}, quotes: {}, ...o });

const setLeg = (venue: VenueId, outlay: number, min: number): Leg => ({ venue, side: "yes", id: "", url: "", price: outlay, fee: 0, cost: outlay, size: null, quoteAt: ago(min), ageMin: min });
/** Ten rows, one of each thing a row can say; `quotes` are the newer prices. */
export function tenRows(): { part: BestBetsPart; added: Added; quotes: Record<string, Quote> } {
  const L = (venue: VenueId, id: string, side: "yes" | "no", bid: number, ask: number, min = 50) => leg(venue, id, side, quote(bid, ask, min));
  const mayor = "Who will be mayor of Port Ellery?", rows = [
    madeRow({ key: "lock-in:ferry", type: "lock-in", event: "Will the Ellery ferry run in May?", leg: L("kalshi", "FER", "yes", 0.4, 0.42), second: L("polymarket", "fer", "no", 0.48, 0.5), score: 0.05 }),
    madeRow({ key: "lock-in:set:cross:Will the Ellery ferry run in May?", type: "lock-in", event: "Will the Ellery ferry run in May?", leg: setLeg("kalshi", 180.5, 20), set: { outlay: 180.5, pays: 188, legs: ["Will the Ellery ferry run in May?", "Ellery ferry in May?"] }, score: 0.04 }),
    madeRow({ key: "lock-in:set:field-no:Who wins the Tarn Cup?", type: "lock-in", event: "Who wins the Tarn Cup?", leg: setLeg("polymarket", 64.2, 12), set: { outlay: 64.2, pays: 66, legs: ["Ash", "Birch", "Cole", "Dunn"] }, score: 0.02 }),
    madeRow({ event: mayor, outcome: "Ida Marsh", leg: L("polymarket", "ida", "yes", 0.41, 0.43), implied: 0.58, score: 0.09 }),
    madeRow({ event: "Will the Sable bridge open by June?", leg: L("kalshi", "SAB", "no", 0.35, 0.37), implied: 0.72, score: 0.05 }),
    madeRow({ event: mayor, outcome: "Tom Reyes", leg: L("kalshi", "TOM", "no", 0.7, 0.72), implied: 0.37, score: 0.04 }),
    madeRow({ event: "Will Lake Orrin freeze this winter?", leg: L("polymarket", "orr", "yes", 0.22, 0.24, 9), implied: 0.35, noFresh: "No fresh chance: made up.", score: 0.03 }),
    madeRow({ type: "model-flag", event: "Will egg prices rise in March?", leg: L("kalshi", "EGG", "yes", 0.52, 0.54, 180), implied: 0.63 }),
    madeRow({ key: "price-saving:oat:yes", type: "price-saving", event: "Will the Oat Bowl sell out?", leg: L("polymarket", "oat", "yes", 0.6, 0.62), lead: "Cheapest Yes: Polymarket" }),
    madeRow({ type: "divergence", event: "Will Corin Vale host the show?", leg: L("polymarket", "cor", "no", 0.3, 0.33, 14), sentence: "The price moved up 9 points in a day." }),
  ];
  const twin = madeRow({ event: "Next mayor of Port Ellery", outcome: "Ida Marsh", leg: L("kalshi", "IDA", "yes", 0.44, 0.46), implied: 0.58, score: 0.06 });
  const part = partOf(rows.map((r) => (r.leg.id === "ida" ? { ...r, twins: [{ venue: "kalshi", id: "IDA", cost: 0.48, quoteAt: ago(50), url: "" }] } : r)));
  return {
    part,
    added: noneAdded(part, {
      split: [{ of: rows[3].key, row: twin, same: false }],
      mates: { "kalshi|SAB": "polymarket|sab", "polymarket|sab": "kalshi|SAB", "polymarket|oat": "kalshi|OAT", "kalshi|OAT": "polymarket|oat", "kalshi|TOM": "polymarket|tom", "polymarket|tom": "kalshi|TOM" },
      near: { [rows[3].key]: 0.53, [twin.key]: 0.53, [rows[4].key]: 0.67, [rows[5].key]: 0.32, [rows[7].key]: 0.6 },
      apart: [{ a: "polymarket|ida", b: "kalshi|IDA", easy: "The other exchange has a bet that looks the same. But the rules differ on what pays, so each has a row of its own.", full: "Not the same bet. Made up." }],
      sets: { [rows[1].key]: { kalshi: "FER", polymarket: "fer", yesOn: "kalshi" } },
    }),
    quotes: {
      "kalshi|FER": quote(0.41, 0.43, 6), "polymarket|fer": quote(0.48, 0.5, 8), "polymarket|ida": quote(0.41, 0.43, 7), "kalshi|IDA": quote(0.5, 0.52, 5), "kalshi|SAB": quote(0.35, 0.37, 4), "polymarket|sab": quote(0.38, 0.4, 11),
      "kalshi|TOM": quote(0.69, 0.71, 3), "polymarket|tom": quote(0.72, 0.74, 200), "polymarket|oat": quote(0.63, 0.65, 10), "kalshi|OAT": quote(0.57, 0.59, 12), "polymarket|cor": quote(0.3, 0.33, 14), "polymarket|orr": quote(0.22, 0.24, 9),
    },
  };
}

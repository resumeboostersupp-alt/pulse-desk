// kpm164 (register 2026-12-31-kpm164-one-row-best-price): the Best bets list a visitor sees, made from version 2's stored
// list: one row a bet, the cheaper exchange, the newest price held, and the most to pay. The stored list is never changed,
// and every record goes on reading that one. Pure: no database, no network, no change to its inputs.
import { MAX_COMPARE_AGE_MIN, quoteMinutes } from "../quote-age.ts";
import { byPlace, orderCheapYes, payoff, type BestBet, type BestBetsPart, type Leg, type VenueId } from "../best-bets.ts";
import { legFee } from "../bets-strategy.ts";
import { ORDER_SHARES, realCost } from "../real-cost.ts";
import { limitOf } from "../kpm157/card.ts";
import { standsBeside, type OwnChance } from "../kpm170/newer.ts";
import type { Spare } from "../kpm173/spare.ts";

export const ONE_ID = "2026-12-31-kpm164-one-row-best-price";
/** Our doubt about an outside figure, either way: the smallest range on the practice cards. */
export const DOUBT = 0.05;

/** One listing's price as held: Yes at the ask, No at a dollar less the bid. */
export type Quote = { url: string; bid: number | null; ask: number | null; bidSize: number | null; askSize: number | null; feeRate: number | null; at: string | null };
export type Quotes = Record<string, Quote>;
export type Apart = { a: string; b: string; easy: string; full: string };

/** What is kept beside a stored list, made in the same run (one.server.ts). Listings are named "venue|id". */
export type Added = {
  v: 1;
  /** The stored list these belong to: its own `at`. */
  of: string;
  /** Listings the stored list named in another's row, each with the row it would have had; `same` when the rule check calls the two one bet. */
  split: Array<{ of: string; row: BestBet; same: boolean }>;
  /** For a listing: the listing of the same bet on the other exchange, by the rule check. */
  mates: Record<string, string>;
  /** By row key: the near end of the range for the row's side. */
  near: Record<string, number>;
  /** Listings that look alike and are not called one bet, and why. */
  apart: Apart[];
  /** By row key: the two listings of a kept pair, and where its Yes was bought (null: not kept). */
  sets: Record<string, { kalshi: string; polymarket: string; yesOn: VenueId | null }>;
  /** kpm182: by row key, the listings of a kept set on one exchange, for its line on a call-off. No row, order or amount is made from it. */
  setListings?: Record<string, string[]>;
  quotes: Quotes;
  /** kpm170: by listing, our own coin chance for a row whose outside figure is old. Kept always, handed to the page only while its switch is on. */
  newer?: Record<string, OwnChance>;
  /** kpm173: by row key, a chance held for a row about news and price. Kept always, handed to the page only while its switch is on. */
  spare?: Record<string, Spare>;
  /** kpm173, for the counts: such a row has only an old figure from other sources. */
  looked?: Record<string, "old">;
};

export type Limit =
  | { is: "upTo"; most: number }
  /** The limit is below today's price; `most` null: no price from 2 to 95 cents is low enough. */
  | { is: "doubt"; most: number | null }
  /** The same bet costs more on the other exchange from here on. */
  | { is: "cheaper"; most: number }
  | { is: "both" }
  | { is: "bothGone" }
  | { is: "set"; pays: number }
  | { is: "none"; why: "old figure" | "no chance of ours" | "not worked out" };

export type OneRow = {
  limit: Limit;
  /** A kept pair across the exchanges: where its Yes was bought, when that was kept. */
  yesOn?: VenueId;
  /** The other exchange's price for the same bet and side. */
  other?: { venue: VenueId; cost: number; quoteAt: string | null };
  /** The other exchange has the lower price, but it was read too long ago to go by. */
  otherOld?: true;
  /** Why a row that looks the same stands apart. */
  apart?: Array<{ easy: string; full: string; /** The other row's key. */ with?: string }>;
  /** Kept sets of the very same two bets, joined into this row. */
  sets?: BestBet[];
  /** What such a set's own row says, for when a price of the pair is too old to compare. */
  setOne?: OneRow;
  /** kpm170: our own coin chance, used in place of an old outside figure. */
  newer?: OwnChance;
  /** kpm173: a held chance on a row about news and price. */
  spare?: Spare;
};

const EPS = 1e-9;
const round = (x: number) => Math.round(x * 1e6) / 1e6;
const id = (l: { venue: string; id: string }) => `${l.venue}|${l.id}`;
const time = (at: string | null | undefined) => Date.parse(at ?? "") || 0;
export const isOld = (at: string | null | undefined, now: number): boolean => { const m = quoteMinutes(at, now); return m == null || m > MAX_COMPARE_AGE_MIN; };

export const sidePrice = (q: Quote, side: "yes" | "no"): number | null => {
  const p = side === "yes" ? q.ask : q.bid == null ? null : round(1 - q.bid);
  return p != null && p > 0 && p < 1 && !(q.bid != null && q.ask != null && q.bid > q.ask) ? p : null;
};
/** One side of a held price as a leg, costed for 100 shares like every stored one. */
export function legFrom(key: string, side: "yes" | "no", q: Quote | undefined): Leg | null {
  const price = q ? sidePrice(q, side) : null;
  if (!q || price == null) return null;
  const bar = key.indexOf("|"), venue = key.slice(0, bar) as VenueId, fee = legFee(venue, price, q.feeRate, ORDER_SHARES);
  return { venue, side, id: key.slice(bar + 1), url: q.url, price, fee, cost: price + fee, size: side === "yes" ? q.askSize : q.bidSize, quoteAt: q.at, ageMin: null, feeRate: q.feeRate };
}
/** The leg at the newest price held; the stored one when nothing later is. */
const newest = (l: Leg, quotes: Quotes): Leg => {
  const n = legFrom(id(l), l.side, quotes[id(l)]);
  return n && time(n.quoteAt) > time(l.quoteAt) ? { ...n, url: n.url || l.url } : l;
};

/** Which of two offers of one bet to use: a price of the last 45 minutes before an older one, then the lower cost for the same number of shares. */
export function cheaper(a: Leg, b: Leg, now: number): { use: Leg; other: Leg; costs: [number, number] } {
  const n = Math.min(ORDER_SHARES, ...[a.size, b.size].filter((x): x is number => x != null && x > 0));
  const cost = (l: Leg) => realCost(l.venue, l.price, l.size, l.feeRate, n)?.cost ?? l.cost;
  const [ca, cb] = [cost(a), cost(b)], [oa, ob] = [isOld(a.quoteAt, now), isOld(b.quoteAt, now)];
  const first = oa !== ob ? !oa : ca <= cb + EPS;
  return first ? { use: a, other: b, costs: [ca, cb] } : { use: b, other: a, costs: [cb, ca] };
}

/** The near end of an outside view's range for a side: the lowest figure for it, and at least DOUBT under our own. */
export function nearOf(v: { chance: number | null; low: number | null; high: number | null }, side: "yes" | "no"): number | null {
  if (v.chance == null) return null;
  return round(side === "yes" ? Math.min(v.low ?? 1, v.chance - DOUBT) : Math.min(1 - (v.high ?? 0), 1 - v.chance - DOUBT));
}

function limitFor(r: BestBet, leg: Leg, near: number | undefined, otherCost: number | null, newer?: OwnChance): Limit {
  const why = r.reason.type;
  if (why === "divergence" && !newer) return { is: "none", why: "no chance of ours" };
  if (why === "price-saving") {
    if (otherCost == null) return { is: "none", why: "not worked out" };
    let most = 0;
    for (let c = 1; c < 100; c++) if (c / 100 + legFee(leg.venue, c / 100, leg.feeRate ?? null, ORDER_SHARES) <= otherCost + EPS) most = c / 100;
    return { is: "cheaper", most: Math.max(most, leg.price) };
  }
  if (r.noFresh && !newer) return { is: "none", why: "old figure" };
  if (newer) near = nearOf({ chance: newer.p, low: newer.low, high: newer.high }, leg.side) ?? undefined;
  if (near == null) return { is: "none", why: "not worked out" };
  const most = limitOf(near, leg.venue, leg.feeRate ?? null);
  return most != null && leg.price <= most + EPS ? { is: "upTo", most } : { is: "doubt", most };
}

const c1 = (x: number) => `${(x * 100).toFixed(1)}¢`;
const reread = (was: number, is: number): string | null => (Math.abs(was - is) < 0.0005 ? null : `The price has been read again since this was worked out: ${c1(is)} with the fee now, ${c1(was)} then.`);

/** One row at the newest prices, on the cheaper exchange, with the most to pay. */
function faced(r: BestBet, added: Added, quotes: Quotes, shut: (l: Leg) => boolean, now: number): BestBet {
  if (r.setLegs.length) { const on = added.sets[r.key]?.yesOn; return { ...r, one: { limit: { is: "set", pays: r.cost + (r.payoff.perShare ?? 0) }, ...(on ? { yesOn: on } : {}) } }; }
  if (r.second) {
    const [leg, second] = [newest(r.leg, quotes), newest(r.second, quotes)];
    if (leg === r.leg && second === r.second) return { ...r, one: { limit: { is: "both" } } };
    const cost = leg.cost + second.cost, said = reread(r.cost, cost);
    return { ...r, leg, second, cost, payoff: payoff(cost, r.closesAt, now), ...(said ? { newerLine: said } : {}), one: { limit: { is: cost < 1 - EPS ? "both" : "bothGone" } } };
  }
  const mate = added.mates[id(r.leg)], here = newest(r.leg, quotes), there = mate ? legFrom(mate, r.leg.side, quotes[mate]) : null;
  let leg = here, other: Leg | null = null, costs: [number, number] | null = null;
  if (there && !shut(there)) {
    if (shut(here)) leg = there;
    else { const c = cheaper(here, there, now); [leg, other, costs] = [c.use, c.other, c.costs]; }
  }
  // No price of the other exchange is held here: the one the list was made with stays in sight.
  const beside: BestBet["other"] = other && costs ? { venue: other.venue, id: other.id, cost: costs[1], quoteAt: other.quoteAt } : there || !r.other || shut({ ...r.leg, venue: r.other.venue, id: r.other.id, quoteAt: r.other.quoteAt ?? null }) ? null : r.other;
  const name = (v: VenueId) => (v === "kalshi" ? "Kalshi" : "Polymarket"), moved = leg.venue !== r.leg.venue;
  const said = moved ? `This was worked out on ${name(r.leg.venue)}, at ${c1(r.cost)} with the fee. ${name(leg.venue)} has the better price now: ${c1(leg.cost)} with its fee.` : reread(r.cost, leg.cost);
  // kpm170: the chance is of the listing the row was made with; the same bet on the other exchange may settle by another price, so there it is not used.
  const own = r.noFresh && r.reason.type === "outside-view" && !moved ? added.newer?.[id(r.leg)] : undefined, newer = standsBeside(own, leg.quoteAt, now) ? own : undefined;
  // kpm173: likewise for a row about news and price, where a fresh chance is held for the listing the row was made with.
  const held = r.reason.type === "divergence" && !moved ? added.spare?.[r.key] : undefined, spare = standsBeside(held, leg.quoteAt, now) ? held : undefined;
  return {
    ...r, leg, cost: leg.cost, drawer: { venue: leg.venue, id: leg.id },
    other: beside,
    ...(leg.cost === r.cost ? {} : { payoff: payoff(leg.cost, r.closesAt, now) }), ...(said ? { newerLine: said } : {}),
    ...(r.reason.type === "price-saving" && moved ? { lead: r.lead.replace(/: \w+$/, `: ${name(leg.venue)}`) } : {}),
    one: {
      limit: limitFor(r, leg, added.near[r.key], beside?.cost ?? null, newer ?? spare),
      ...(newer ? { newer } : {}), ...(spare ? { spare } : {}),
      ...(beside ? { other: { venue: beside.venue, cost: beside.cost, quoteAt: beside.quoteAt ?? null }, ...(beside.cost < (costs?.[0] ?? leg.cost) - EPS ? { otherOld: true as const } : {}) } : {}),
    },
  };
}

const sideKey = (r: BestBet) => `${id(r.leg)}|${r.leg.side}`;
const OPPOSITE = { easy: "Another row buys the same two bets the other way round. Those are two different deals.", full: "The kept pair bought Yes on the other exchange, so it is not joined with this one." };
const UNKNOWN = { easy: "Another row is about the same two bets. We did not keep which side it bought where.", full: "The kept pair does not say on which exchange its Yes was bought, so it is not joined with this one." };

export type Joined = { part: BestBetsPart; joined: number; split: number };
/** The list as shown. `part` is version 2's stored list after the page's older rules for kept sets; `quotes` the newest prices held. */
export function oneList(part: BestBetsPart, added: Added, quotes: Quotes, shut: (l: Leg) => boolean, now: number): Joined {
  const there = new Set(part.rows.map((r) => r.key)), notes = new Map<string, Array<{ easy: string; full: string; with?: string }>>();
  const note = (key: string, n: { easy: string; full: string; with?: string }) => notes.set(key, [...(notes.get(key) ?? []), n]);
  const own = added.split.filter((s) => !s.same && there.has(s.of)).map((s) => s.row);
  let rows = orderCheapYes([...part.rows.map(({ twins: _twins, ...r }): BestBet => r), ...own].sort(byPlace));

  // A kept pair and the same two listings bought the same way round are one row, at the higher of the two places.
  let joined = 0;
  const into = new Map<string, BestBet[]>();
  for (const s of rows) {
    const pair = s.setLegs.length ? added.sets[s.key] : undefined;
    const live = pair && rows.find((r) => r.second && !r.setLegs.length && [r.leg, r.second].every((l) => l.id === pair[l.venue]));
    if (!pair || !live) continue;
    const yes = live.leg.side === "yes" ? live.leg.venue : live.second!.venue;
    if (pair.yesOn === yes) { into.set(live.key, [...(into.get(live.key) ?? []), s]); joined++; }
    else for (const [k, w] of [[s.key, live.key], [live.key, s.key]]) note(k, { ...(pair.yesOn ? OPPOSITE : UNKNOWN), with: w });
  }
  const gone = new Set([...into.values()].flat().map((s) => s.key)), placed = new Set<string>();
  const owner = new Map([...into].flatMap(([k, sets]) => sets.map((s): [string, string] => [s.key, k])));
  rows = rows.flatMap((r) => {
    const key = owner.get(r.key) ?? r.key;
    if (placed.has(key)) return [];
    placed.add(key);
    return [key === r.key ? r : rows.find((x) => x.key === key)!];
  });

  const listed = new Map(rows.map((r) => [sideKey(r), r]));
  for (const x of added.apart) for (const side of ["yes", "no"]) {
    const [a, b] = [listed.get(`${x.a}|${side}`), listed.get(`${x.b}|${side}`)];
    if (a && b && a !== b) for (const [r, w] of [[a, b], [b, a]]) note(r.key, { easy: x.easy, full: x.full, with: w.key });
  }
  const done = rows.map((r, i) => {
    const f = faced(r, added, quotes, shut, now), sets = into.get(r.key), apart = notes.get(r.key);
    return { ...f, rank: i + 1, one: { ...f.one!, ...(sets ? { sets, setOne: faced(sets[0], added, quotes, shut, now).one } : {}), ...(apart ? { apart } : {}) } };
  });
  const old = own.filter((r) => r.noFresh).length, h = part.header, noFresh = (h.noFresh ?? 0) + old;
  const line = h.line.replace(/^(No true lock-in right now|\d+ true lock-ins?)/, (w) => (gone.size ? `${Math.max(0, h.lockIns - gone.size)} true ${h.lockIns - gone.size === 1 ? "lock-in" : "lock-ins"}` : w)).replace(/ and \d+ with no fresh chance/, ` and ${noFresh} with no fresh chance`);
  return {
    part: { ...part, one: added.of, rows: done, total: part.total + own.length - joined, header: { ...h, line, lockIns: Math.max(0, h.lockIns - joined), outsideGaps: h.outsideGaps + own.length - old, noFresh } },
    joined: joined + added.split.filter((s) => s.same && there.has(s.of)).length, split: own.length,
  };
}

/** Every listing the shown list may need a price for. */
export function wanted(part: Pick<BestBetsPart, "rows">, added: Pick<Added, "split" | "mates">): string[] {
  const legs = [...part.rows, ...added.split.map((s) => s.row)].flatMap((r) => [r.leg, ...(r.second ? [r.second] : [])]).filter((l) => l.id).map(id);
  return [...new Set(legs.flatMap((k) => (added.mates[k] ? [k, added.mates[k]] : [k])))];
}
/** Two sets of prices as one: for each listing the later read. */
export function laterQuotes(a: Quotes, b: Quotes): Quotes {
  const out = { ...a };
  for (const [k, q] of Object.entries(b)) if (!out[k] || time(q.at) >= time(out[k].at)) out[k] = q;
  return out;
}

const by = (name: string) => name.trim().replace(/\s+/g, " ");
/** What differs, by name, from the rule check's own sentence: at most two things, each in a short sentence. */
export function whatDiffers(full: string): string[] {
  const out: string[] = [], one = (re: RegExp, say: (m: RegExpExecArray) => string) => { const m = re.exec(full); if (m) out.push(say(m)); };
  one(/The last day that counts is (.{6,14}?) on Kalshi and (.{6,14}?) on Polymarket\./, (m) => `The last day that counts is ${m[1]} on Kalshi and ${m[2]} on Polymarket.`);
  one(/Kalshi is about (.{6,14}?), Polymarket about (.{6,14}?)\./, (m) => `Kalshi asks about ${m[1]}, Polymarket about ${m[2]}.`);
  one(/(Kalshi|Polymarket) looks at (.{6,14}?) alone, (Kalshi|Polymarket) at any time up to it\./, (m) => `On ${m[1]} only ${m[2]} counts. On ${m[3]} any time up to that day counts.`);
  one(/Kalshi reads it at (.{7,8}?) New York time, Polymarket at (.{7,8}?)\./, (m) => `Kalshi looks at ${m[1]} New York time, Polymarket at ${m[2]}.`);
  one(/Exactly ([\d.,]+) is Yes on (Kalshi|Polymarket) and No on (Kalshi|Polymarket)\./, (m) => `Exactly ${m[1]} is Yes on ${m[2]} and No on ${m[3]}.`);
  one(/Kalshi pays on (taking office|winning the election), Polymarket on (taking office|winning the election)\./, (m) => `Kalshi pays for ${m[1]}, Polymarket for ${m[2]}.`);
  one(/On (Kalshi|Polymarket) an announcement is enough;/, (m) => `On ${m[1]} it is enough that it is announced. The other rule does not say so.`);
  one(/\b(?:on|pays on|case of) a (?:draw|tie)\b/i, () => "They do not treat a draw the same way.");
  one(/Kalshi settles on "([^"]+)", Polymarket on "([^"]+)"/, (m) => (by(m[1]).length <= 40 && by(m[2]).length <= 40 ? `Kalshi goes by ${by(m[1])}, Polymarket by ${by(m[2])}.` : "The two go by different sources."));
  one(/(Kalshi|Polymarket)'s stored rule names no settlement source/, (m) => `The rule we hold from ${m[1]} does not say who decides.`);
  one(/neither listing's stored rule names its settlement source/, () => "The rules we hold do not say who decides.");
  one(/the two close (\d+) (days|hours) apart/, (m) => `One closes ${m[1]} ${m[2]} after the other.`);
  one(/one listing has no close time stored/, () => "For one of them we do not know when it closes.");
  return out.slice(0, 2);
}
/** The rule check's own sentence in easy words. */
export function easyApart(full: string): string {
  const said = whatDiffers(full).map((x) => ` ${x}`).join("");
  if (/no two-sided quote|closed already|stored no trade|a pair apart/.test(full)) return "The other exchange has a bet that looks the same. One of the two has no good price now, so each has a row of its own.";
  if (/^Not the same bet/.test(full)) return `The other exchange has a bet that looks the same. But the rules differ on what pays, so each has a row of its own.${said}`;
  return `The other exchange has a bet that looks the same. We cannot see that both pay on the same thing, so each has a row of its own.${said}`;
}
export const SAME_PLACE = "This exchange has two bets that look the same. Each has its own rules, so each has a row of its own.";

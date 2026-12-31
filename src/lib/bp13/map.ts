// bp13 (register 2026-12-28-bp13-buy-gate-map-read): what each family of markets needs before a bet there could earn a
// BUY. One table, read by the owner-only route (map.server.ts, which adds tonight's counts) and by the one plain sentence
// the bets board shows where it has no BUY. Facts about frozen gates only: nothing here is a bar, and a changed gate is a
// register entry, never an edit here. src/lib/bp13/bp13.test.ts checks every gate id and date against the register.
//
// IMPORTS: relative ".ts" paths and type-only imports, so the node test runs this file.
import type { Subject } from "../bets-board.ts";
import { ownAnswer, type Looks } from "../kpm180/own-answer.ts";
import { brierUnit, moneyUnit, passChance } from "./power.ts";

export type Gate = {
  id: string;
  /** What it asks, in plain words. */
  asks: string;
  /** "money": after fees against the asking price. "price": a closer chance than the price. */
  kind: "money" | "price";
  /** The first UTC day its answer can be read. */
  firstOn: string;
  /** The day the expected count is in, when that is later than the first look. */
  fullOn?: string;
  /** Fewest graded units it needs, and the units expected by its last date (null: nothing is being written). */
  needs: number;
  expected: number | null;
  /** Its bars: z overall and, when it has them, in each half. */
  overall: number;
  half: number | null;
  /**
   * How many units it takes to carry the news of one independent unit, when measured: bets that settle on the same day
   * move together (2026-12-28-bp13-own-chance-after-fees-history: 1.1 for Weather, 2.9 for Props).
   */
  crowding?: number;
  /** A unit's spread when the entry states one (Brier gates). */
  sd?: number;
  why?: string;
};
const flags = (family: string, needs: number, expected: number | null, why?: string): Gate => ({ id: `2026-12-08-bm-flags-${family}-forward`, asks: "does buying where an outside figure disagrees with the price pay after fees", kind: "money", firstOn: "2027-06-30", needs, expected, overall: 2, half: 2, why });

export const GATES = {
  weatherFlags: flags("weather", 300, null, "no row can be written: both of its forecasts are refused by the outside record's own rule (2026-12-02-outside-forward, amendment 2)"),
  weatherOwn: { id: "2026-12-28-bp13-weather-after-fees-forward", asks: "does buying where our own temperature chance disagrees with the price pay after fees", kind: "money", firstOn: "2027-03-31", fullOn: "2027-12-31", needs: 300, expected: 9000, overall: 2, half: 0, crowding: 1.1 },
  weatherPrice: { id: "2026-12-08-sig-01-weather-prob-vs-price", asks: "is a corrected blend forecast written at 18:00 closer than the price", kind: "price", firstOn: "2027-06-30", needs: 800, expected: null, overall: 2, half: 2, why: "it will not be run (closed 2026-12-31): its 18:00 write was never built" },
  propsGate: { id: "2026-12-02-props-model-gate", asks: "is the price, pulled a little toward our model, closer than the price itself", kind: "price", firstOn: "2027-02-16", needs: 2000, expected: 2850, overall: 2, half: null, sd: 0.094 },
  propsOwn: { id: "2026-12-28-bp13-props-after-fees-forward", asks: "does buying where our own player-prop chance disagrees with the price pay after fees", kind: "money", firstOn: "2027-02-17", fullOn: "2028-02-16", needs: 300, expected: 4000, overall: 2, half: 0, crowding: 2.9 },
  sportsFlags: flags("sports", 300, 300),
  nflGame: { id: "2026-12-05-nfl-game-model-forward", asks: "is our game model closer than the market", kind: "price", firstOn: "2028-01-10", needs: 400, expected: 400, overall: 2, half: null },
  cryptoFlags: flags("crypto", 300, 300),
  btc15: { id: "2026-12-26-bp4-btc15-exchange-quote-forward", asks: "is our 15-minute Bitcoin chance closer than Kalshi's price", kind: "price", firstOn: "2027-01-07", needs: 500, expected: 500, overall: 2, half: null },
  fedFlags: flags("fed", 60, 20, "eight Fed meetings a year"),
  econFlags: flags("econ", 60, 20, "about twelve inflation releases a year"),
  fair: { id: "2026-12-14-bets5-verdict-forward", asks: "do the board's own BUY calls pay after fees", kind: "money", firstOn: "2027-06-30", needs: 100, expected: 300, overall: 2.13, half: 1 },
} satisfies Record<string, Gate>;
export type GateKey = keyof typeof GATES;

export type FamilyKey = "weather" | "props" | "games" | "crypto" | "politics" | "economy" | "companies" | "other";
export type FamilyRow = {
  key: FamilyKey;
  name: string;
  subject: Subject;
  /** Our own chance made without the price, or null when we make none. */
  own: string | null;
  judgedAgainst: string;
  gates: GateKey[];
  blocks: string;
};

export const FAMILIES_MAP: readonly FamilyRow[] = [
  { key: "weather", name: "Weather", subject: "Weather", own: "yes: three weather models, corrected for the station", judgedAgainst: "the price every day; after fees from this round on", gates: ["weatherOwn", "weatherFlags", "weatherPrice"], blocks: "our chance trails the price and, on the rows graded so far, lost about 4 cents a share after fees; the older after-fee gate holds no row" },
  { key: "props", name: "Player props", subject: "Sports", own: "yes: the player's own games", judgedAgainst: "the price every day; the exam of the props gate; after fees from this round on", gates: ["propsOwn", "propsGate"], blocks: "our chance trails the price and, on the rows graded so far, broke even after fees; the gate's blend moves the price too little to clear a fee even if it passes" },
  { key: "games", name: "NFL and other games", subject: "Sports", own: "NFL winners only", judgedAgainst: "the market's chance; bookmakers' lines after fees for other games", gates: ["nflGame", "sportsFlags"], blocks: "about 270 NFL games a season; no chance of our own for other sports" },
  { key: "crypto", name: "Crypto", subject: "Crypto", own: "Bitcoin's next 15 minutes only", judgedAgainst: "Kalshi's quote; option prices after fees for daily levels", gates: ["btc15", "cryptoFlags"], blocks: "daily levels rest on another market's price, not a forecast of ours; few gaps clear the fee" },
  { key: "politics", name: "Politics", subject: "Politics", own: null, judgedAgainst: "nothing", gates: [], blocks: "no price-free chance of our own, and few races settle in a year" },
  { key: "economy", name: "Economy", subject: "Economy", own: "a few: weekly gasoline, mortgage rates, unemployment", judgedAgainst: "the price; outside figures after fees for the Fed and inflation", gates: ["fedFlags", "econFlags"], blocks: "too few releases a year for either gate to reach its count" },
  { key: "companies", name: "Companies", subject: "Other", own: null, judgedAgainst: "nothing", gates: [], blocks: "no price-free chance of our own" },
  { key: "other", name: "Everything else", subject: "Culture", own: null, judgedAgainst: "nothing", gates: [], blocks: "no price-free chance of our own" },
];

/** The chance a good and a useless forecast pass a gate by its last date, at the counts expected; 0 when it cannot fill. */
export function gatePower(g: Gate, n: number | null = g.expected): { good: number; useless: number; canPass2027: boolean } {
  if (n == null || n < g.needs) return { good: 0, useless: 0, canPass2027: false };
  const u = g.kind === "money" ? moneyUnit : brierUnit(g.sd);
  const alone = n / (g.crowding ?? 1);
  const good = passChance(u.mean, u.sd, alone, g.overall, g.half);
  return { good, useless: passChance(0, u.sd, alone, g.overall, g.half), canPass2027: good >= 0.05 && (g.fullOn ?? g.firstOn) <= "2027-12-31" };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayWords = (d: string) => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}, ${d.slice(0, 4)}`;

/** The gate that answers first in a subject among those that can hold rows, on or after today. */
export function nextAnswer(subject: Subject | null, today: string): { family: FamilyRow; gate: Gate } | null {
  const open = FAMILIES_MAP.filter((f) => subject == null || f.subject === subject)
    .flatMap((family) => family.gates.map((k) => ({ family, gate: GATES[k] as Gate })))
    // Only an answer about money after fees bears on a BUY, and only a gate that can reach its count is due an answer.
    .filter((x) => x.gate.kind === "money" && x.gate.expected != null && x.gate.expected >= x.gate.needs && x.gate.firstOn >= today)
    .sort((a, b) => a.gate.firstOn.localeCompare(b.gate.firstOn));
  return open[0] ?? null;
}

const NO_BUY = (subject: string | null | undefined) => `No BUY${subject ? ` in ${subject}` : ""} right now: no price clears our rule after fees`;
const familyOf = (subject: string | null | undefined) => FAMILIES_MAP.find((f) => f.subject === subject)?.subject ?? null;
const noForecast = (subject: string | null | undefined, known: Subject | null) => !!subject && (!known || !FAMILIES_MAP.some((f) => f.subject === known && f.gates.length));

/** One sentence for a board with no BUY: why, and when the first answer is due. It never promises a BUY. */
export function noBuySentence(subject: string | null | undefined, today: string): string {
  const known = familyOf(subject), start = NO_BUY(subject);
  if (noForecast(subject, known)) return `${start}, and we make no forecast of our own here to test against the price.`;
  const next = nextAnswer(known, today);
  if (!next) return `${start}, and no test that could change this is due.`;
  return `${start}, and our first test of whether such bets pay after fees${subject ? "" : ` (${next.family.name.toLowerCase()})`} is read on ${dayWords(next.gate.firstOn)}, which may well say no.`;
}

const OWN_KEYS = ["weatherOwn", "propsOwn"] as const;
/**
 * kpm180: the same sentence once a test of our own has had its first day. noBuySentence knows first days only, so from 1 April 2027 it
 * would say that no test is due in Weather while two more looks are, and it would call a later test "our first". Until the
 * first of those days is over, and no look is recorded, this is noBuySentence to the letter. Behind the switch card-when.
 */
export function noBuySentenceNow(subject: string | null | undefined, today: string, looks?: Looks): string {
  const known = familyOf(subject), start = NO_BUY(subject);
  const own = OWN_KEYS.map((k) => ({ id: GATES[k].id, family: FAMILIES_MAP.find((f) => f.gates.includes(k))!, at: ownAnswer(k, today, looks) }));
  if (noForecast(subject, known) || own.every((o) => o.at.is === "waiting" && o.at.read === 0)) return noBuySentence(subject, today);
  const mine = own.filter((o) => known == null || o.family.subject === known), first = nextAnswer(known, today);
  const due = [
    ...mine.flatMap((o) => (o.at.is === "waiting" || o.at.is === "late" ? [{ on: o.at.on, late: o.at.is === "late", again: o.at.read > 0, family: o.family }] : [])),
    ...(first && !own.some((o) => o.id === first.gate.id) ? [{ on: first.gate.firstOn, late: false, again: false, family: first.family }] : []),
  ].sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : 0))[0];
  const passed = mine.find((o) => o.at.is === "passed");
  if (passed && passed.at.is === "passed" && subject) return `${start}, though our own chance passed its test of such bets on ${dayWords(passed.at.on)}.`;
  if (!due) return `${start}, and no test that could change this is due.`;
  const what = `test of whether such bets pay after fees${subject ? "" : ` (${due.family.name.toLowerCase()})`}`;
  if (due.late) return `${start}, and our ${what} was due on ${dayWords(due.on)} but its answer is not here yet.`;
  if (due.again) return `${start}, and our ${what} is read again on ${dayWords(due.on)}, which may well say no.`;
  return `${start}, and our ${mine.some((o) => o.at.is !== "waiting" || o.at.read > 0) ? "next" : "first"} ${what} is read on ${dayWords(due.on)}, which may well say no.`;
}

// kpm151: one BUY as the map reads it (register 2026-12-30-kpm151-where-buys-go-wrong). Types and the free-to-read list only;
// the two programs (map-a.ts, map-b.ts) share nothing else.
export const MAP_ID = "2026-12-30-kpm151-where-buys-go-wrong";

export const KINDS = ["cross", "history", "fair", "ladder", "own", "best-lock-in", "best-outside-view", "best-model-flag", "best-price-saving", "best-divergence", "picks"] as const;
export type Kind = (typeof KINDS)[number];
export type StartState = "over an hour before" | "within the hour before" | "after the start" | "start not known" | "not a game";

export type BuyRow = {
  kind: Kind;
  venue: "kalshi" | "polymarket";
  /** The game or the question's event, the same on both exchanges: BUYs that share it count as one. */
  unit: string;
  subject: string;
  /** The side's price before the fee. */
  price: number;
  /** Cost with the fee as written, and at the first quote 1 to 60 minutes later (null when none was stored). */
  costWritten: number;
  costGot: number | null;
  /** The chance the rule gave this side; null for a kind that gives none. */
  chance: number | null;
  /** Written and closing, in milliseconds. */
  at: number;
  closeAt: number;
  ageMin: number | null;
  start: StartState;
  /** What it paid: 1 or 0 for a side, both legs together for a pair. */
  paid: number;
};

export type CellOut = {
  kind: Kind;
  cut: string;
  cell: string;
  units: number;
  /** First part: units, close days, mean result a unit, its standard error, t and one-sided p. */
  first: { units: number; days: number; mean: number; se: number; t: number; p: number } | null;
  /** Kept aside: read only for a cell found in the first part. */
  later: { units: number; days: number; mean: number; se: number; t: number } | null;
  state: "too few to tell" | "no fault found" | "found, not confirmed" | "fault";
  /** Units a close day times the loss in cents a share (against the rest of the kind when the whole kind is listed too). */
  rank: number | null;
};
export type Tenth = { from: number; n: number; chance: number; right: number };
export type KindOut = { kind: Kind; rows: number; noPrice: number; units: number; right: number | null; meanPrice: number | null; resultGot: number | null; resultWritten: number | null; tenths: Tenth[]; chanceGap: number | null };
export type MapOut = { cells: CellOut[]; kinds: KindOut[]; faults: CellOut[] };

/** The first day each kind may be read: after the last look of every open test that holds its contracts. */
export const FREE_FROM: Record<Kind, string> = {
  own: "2027-02-17", cross: "2027-06-30", history: "2027-06-30", fair: "2027-06-30", ladder: "2027-06-30",
  "best-lock-in": "2027-06-30", "best-outside-view": "2027-06-30", "best-model-flag": "2027-06-30", "best-price-saving": "2027-06-30", "best-divergence": "2027-06-30", picks: "2027-06-30",
};
/** The kinds that may be read on a day. The day alone is not enough: the judge's verdict must be written down first. */
export const mayRead = (day: string, judged: ReadonlySet<Kind>): Kind[] => KINDS.filter((k) => day >= FREE_FROM[k] && judged.has(k));

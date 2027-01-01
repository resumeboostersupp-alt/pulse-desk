// read1: THE CARD. One small file a source under sources/: what the source measures, in which unit, when it is published, how
// it writes "nothing", and a SECOND small reader made from the publisher's description, not from our code. The test
// (read.test.ts) runs our reader and the second one over the same raw answer and compares every field.
//
// A new card: copy the nearest file in sources/, add it to cards.ts, run read.test.ts. Nothing here asks a host.

/** The ten ways a figure can be wrong (research/read/round1.md). */
export const WAYS = {
  1: "unit or scale",
  2: "sign or side",
  3: "time: zone, day, counted or published",
  4: "corrected later by the publisher",
  5: "missing read as a figure, or an old answer given again",
  6: "the wrong thing",
  7: "split, payout or contract roll",
  8: "only the first page",
  9: "a column moved or renamed",
  10: "counted twice or cut off",
} as const;
export type Way = keyof typeof WAYS;

export type Value = string | number | boolean | null;
export type Row = Readonly<Record<string, Value>>;

export type Field = {
  name: string;
  /** In plain words, with its unit. */
  is: string;
  /** How far two right readings may lie apart (rounding). None: they must be equal. */
  within?: number;
};

export type Raw = {
  /** From the repo's root; null for an answer made up here. */
  file: string | null;
  /** A true answer of the publisher, or one made up in the shape it describes. Only a true one settles a source. */
  real: boolean;
  note?: string;
  made?: unknown;
};

export type Card = {
  id: string;
  publisher: string;
  /** As research/read/list.json writes them. */
  addresses: readonly string[];
  measures: string;
  unit: string;
  smallestStep: string;
  time: { is: string; zone: string };
  published: string;
  corrected: string;
  missing: string;
  /** Where the publisher's description was read: in the answer itself, in our notes, or not at hand. */
  description: { from: "the answer itself" | "our notes" | "not at hand"; where: string };
  /** Our reader: the file and the names the test runs. */
  reader: { file: string; names: readonly string[] };
  /** The fields that say which thing a row is about; two rows with the same key are one thing. */
  key: readonly string[];
  fields: readonly Field[];
  raws: readonly Raw[];
  checked: {
    on: string;
    round: number;
    /** "waits": both readers agree on a made-up answer only; the source is not settled until a true answer is at hand. */
    verdict: "right" | "mended" | "wrong, left" | "waits";
    says: string;
  };
  /** Ways the comparison cannot settle for this source, and what would. */
  open: ReadonlyArray<readonly [Way, string]>;
};

export type Source = {
  card: Card;
  /** Our reader's answer as rows of the card's fields. */
  ours: (raw: unknown) => Row[];
  /** The second reader: from the publisher's description only. It must not import our code. */
  second: (raw: unknown) => Row[];
  /** Whether the answer itself says there is more than it holds. */
  more?: (raw: unknown) => boolean;
};

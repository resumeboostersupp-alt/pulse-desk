// kpm166: one open question as the two programs are handed it, and the two answers a program can give. Types only.
export type GameQ = {
  venue: string; id: string; event: string; outcome: string;
  closes: string | null; rule: string | null;
  /** Polymarket's own start of the game (bet_rules.terms.game), where the listing gives one */
  game?: string | null;
};
export type Side = "home" | "draw" | "away";
/** `line`: its place in the list handed over. `no`: not about who wins one whole game. `unsure`: it is, but no single game and side. */
export type Said = { line: number; side: Side } | { no: string } | { unsure: string };

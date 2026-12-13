// Today: the sections with nothing to say today fold into one "Quiet today" line (tabs1 stage A, 2026-12-13). The
// review found Today's empty cards ("Nothing starred yet", "None of the thirteen states is on") taking the same room as
// the ones that speak. A card is quiet only when its data has loaded and is empty; one still loading is never quiet.
// The line names each quiet card and why, and one button shows them all again. Pure, tested in quiet-today.test.ts.

export type QuietInput = {
  watch: number;
  /** null while loading. */
  games: number | null;
  statesOn: number | null;
  soon: number | null;
};
export type QuietCard = { id: "watchlist" | "games" | "macro" | "coming"; title: string; why: string };

export function quietCards(x: QuietInput): QuietCard[] {
  const out: QuietCard[] = [];
  if (x.watch === 0) out.push({ id: "watchlist", title: "Your watchlist", why: "nothing starred yet" });
  if (x.games === 0) out.push({ id: "games", title: "Next games", why: "none left to kick off this week" });
  if (x.statesOn === 0) out.push({ id: "macro", title: "Macro states", why: "none of the thirteen is on" });
  if (x.soon === 0) out.push({ id: "coming", title: "Coming up", why: "nothing scheduled for these names in eight sessions" });
  return out;
}

/** "Quiet today: Your watchlist (nothing starred yet); Next games (…)." or null when none is quiet. */
export function quietLine(cards: readonly QuietCard[]): string | null {
  if (!cards.length) return null;
  return `Quiet today: ${cards.map((c) => `${c.title} (${c.why})`).join("; ")}.`;
}

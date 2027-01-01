// kpm184: the same answer worked out a second time, by another road: no pattern is matched; the two sentences the rule would hold if it
// were the one team's spread or the other's are written out and looked for. The count route and the tests set both side by side. Pure.
import type { Held, PolyListing } from "./read.ts";
const flat = (s: string) => s.split("\\").join("").split("“").join('"').split("”").join('"').split(/\s+/).join(" ").toLowerCase();
/** Points the FIRST side gives (it must win by over this; below zero: it gets them), or null. */
export function givenByFirst(b: PolyListing, held: Held | null | undefined): number | null {
  const cut = b.event.split(": "), last = cut.length === 2 ? cut[1].split(" ") : [], n = last.length === 2 && last[0] === "Spread" ? Number(last[1]) : NaN;
  if (!(n < 0) || !b.other || Math.abs(n) % 1 !== 0.5) return null;
  const text = flat(`${held?.rule ?? ""} ${held?.must ?? ""}`), need = String(Math.abs(n) + 0.5);
  const says = (t: string) => ["", "the "].some((the) => ["win", "wins"].some((w) => ["game", "match"].some((g) => text.includes(`"${t}" if ${the}${t} ${w} the ${g} by ${need} or more `))));
  const one = says(b.outcome.trim().toLowerCase()), two = says(b.other.trim().toLowerCase());
  return one === two ? null : one ? -n : n;
}

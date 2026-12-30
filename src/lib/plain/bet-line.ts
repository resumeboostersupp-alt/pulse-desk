/**
 * One plain line for a bet card, and what a dollar on the market's pick pays (stage c, betsread; owner 2026-12-14:
 * "we need each kalshi and poly market bet to be easy to read"). The card's pick read "No ↓ 35,000 90%" or
 * "Yes Above 3.4150"; this says it as a sentence. Words from the plain kit: chances "in 100", money in dollars and cents.
 */
const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

/** "51 in 100"; "over 99 in 100" and "under 1 in 100" at the ends, so an open question never reads 0 or 100. */
export function chanceInHundred(p: number | null | undefined): string | null {
  if (!fin(p) || p < 0 || p > 1) return null;
  if (p > 0.99) return "over 99 in 100";
  if (p < 0.01) return "under 1 in 100";
  return `${Math.round(p * 100)} in 100`;
}

/** "an" before a spoken vowel sound: "an 8 in 100", "an 11 in 100", "an 80 in 100", "an under 1 in 100". */
function article(words: string): string {
  if (words.startsWith("under") || words.startsWith("over")) return "an";
  const n = Number.parseInt(words, 10);
  return n === 8 || n === 11 || n === 18 || (n >= 80 && n <= 89) ? "an" : "a";
}

export type HeadlinePick = { label: string; line: string | null; side: "yes" | "no"; chance: number };

/**
 * "The market gives Jon Ossoff a 23 in 100 chance of being the one; closes Nov 7, 2028." `when` is the card's own
 * close or game wording, lower case. A line picked on No is said the way round a newcomer reads it: the line's own
 * chance, then No's.
 */
export function betHeadline(p: HeadlinePick, card: { exclusive: boolean; when: string }): string | null {
  const c = chanceInHundred(p.chance);
  if (!c) return null;
  const tail = card.when ? `; ${card.when}.` : ".";
  if (p.line) {
    if (p.side === "yes") return `The market gives "${p.line}" ${article(c)} ${c} chance${tail}`;
    const yes = chanceInHundred(1 - p.chance) as string;
    return `The market gives "${p.line}" ${article(yes)} ${yes} chance, so No is at ${c}${tail}`;
  }
  if (p.label === "Yes" || p.label === "No") {
    const happens = chanceInHundred(p.side === "yes" ? p.chance : 1 - p.chance) as string;
    return `The market gives this ${article(happens)} ${happens} chance of happening${tail}`;
  }
  return `The market gives ${p.label} ${article(c)} ${c} chance${card.exclusive ? " of being the one" : ""}${tail}`;
}

/** Cents as the drawer writes them: whole cents bare ("23"), otherwise one decimal ("22.7"). */
function centsText(x: number): string {
  const tenths = Math.round(x * 1000);
  return tenths % 10 === 0 ? String(tenths / 10) : (tenths / 10).toFixed(1);
}

/** "$1 on it pays back $4.13 if right (a $3.13 gain), nothing if wrong, at 23¢ plus a 1.2¢ fee a share." */
export function perDollar(ask: number | null | undefined, fee: number | null | undefined): string | null {
  if (!fin(ask) || !fin(fee) || ask <= 0 || fee < 0) return null;
  const cost = ask + fee;
  if (cost >= 1) return null;
  const back = 1 / cost;
  return `$1 on it pays back $${back.toFixed(2)} if right (a $${(back - 1).toFixed(2)} gain), nothing if wrong, at ${centsText(ask)}¢ plus a ${(fee * 100).toFixed(1)}¢ fee a share.`;
}

/** Words a period may follow without ending the sentence: initials, "U.S", month and title abbreviations. */
export const NOT_AN_END = /(?:^|[\s(.])(?:[A-Z]|U\.S|U\.K|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec|Mr|Mrs|Ms|Dr|St|Jr|Sr|vs|Inc|Corp|Co|Ltd|a\.m|p\.m|e\.g|i\.e|approx|est)$/;

/**
 * How a bet settles, in one sentence: the first sentence of the listing's own rule (bet_rules), whole words, at most
 * 220 characters (betsnext 2026-12-14, betsread2 item 1). Null when the listing gave no rule.
 */
export function settleSentence(rule: string | null | undefined, max = 220): string | null {
  const t = typeof rule === "string" ? rule.replace(/\s+/g, " ").trim() : "";
  if (!t) return null;
  let end = t.length;
  for (const m of t.matchAll(/[.!?]["”]?(?=\s+["“A-Z]|\s*$)/g)) {
    const at = m.index ?? 0;
    if (t[at] === "." && NOT_AN_END.test(t.slice(0, at))) continue;
    end = at + m[0].length;
    break;
  }
  const first = t.slice(0, end).trim();
  if (first.length <= max) return first;
  const cut = first.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 40)).trimEnd()}…`;
}

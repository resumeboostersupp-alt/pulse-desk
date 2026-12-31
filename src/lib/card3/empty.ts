// card3: the empty day in plain words: how many bets the last run looked at, how long ago, why none was good enough, and when we
// look again. Every count is the last run's own. words.test.ts holds each line to the rule for easy words. Pure.
import type { Why } from "../kpm157/card.ts";

const MIN = 60_000, EVERY_MIN = 30;
export type Look = { at: string; checked: number; cards: number; none: Partial<Record<Why, number>> };

const are = (n: number, one: string, many: string) => (n === 1 ? one : many);
/** The reasons a reader can tell apart. Those of one group are added up; a count never stands in two groups. */
const GROUPS: ReadonlyArray<{ why: readonly Why[]; say: (n: number) => string }> = [
  { why: ["tooDear"], say: (n) => `${n} ${are(n, "costs more than we think it is", "cost more than we think they are")} worth` },
  { why: ["oldPrice", "chance", "oldScore"], say: (n) => `for ${n} our ${are(n, "price was", "prices were")} too old` },
  { why: ["hours", "late", "notYet"], say: (n) => `${n} ${are(n, "ends", "end")} too soon or too late` },
  { why: ["extreme"], say: (n) => `${n} ${are(n, "is", "are")} nearly sure to win or lose` },
  { why: ["noPrice", "wide", "thin"], say: (n) => `for ${n} nobody offers a fair price` },
  { why: ["still"], say: (n) => `${n} would stop being good at the next small move` },
  { why: ["sameEvent", "eventFull", "dayFull", "small", "recordFull", "kind"], say: (n) => `${n} did not fit beside our other cards` },
];

export const agoWords = (at: string, now: number): string => { const m = Math.floor((now - Date.parse(at)) / MIN); return m < 1 ? "just now" : `${m} ${are(m, "minute", "minutes")} ago`; };

/** "We checked 182 Bitcoin and Ether bets 12 minutes ago. 14 cost more than we think they are worth, and for 93 our prices were too old. The other 75 failed our other checks." */
export function lookedWords(l: Look, noun: string, now: number): string {
  const n = l.checked, first = `We checked ${n} ${n === 1 ? noun.replace(" and ", " or ") : noun} ${are(n, "bet", "bets")} ${agoWords(l.at, now)}.`;
  const all = GROUPS.map((g) => ({ g, n: g.why.reduce((a, w) => a + (l.none[w] ?? 0), 0) })).filter((x) => x.n > 0);
  const dear = all.filter((x) => x.g.why[0] === "tooDear"), rest = all.filter((x) => !dear.includes(x)).sort((a, b) => b.n - a.n);
  // Too dear comes first, being the reason that says most; then the largest others. What is left over is counted, not named.
  const named = [...dear, ...rest].slice(0, dear.length + rest.length === 3 ? 3 : 2), left = n - l.cards - named.reduce((a, x) => a + x.n, 0);
  if (!named.length) return `${first} ${l.cards > 0 ? `The ${are(l.cards, "card", "cards")} we had ${are(l.cards, "is", "are")} no longer good.` : "None was good enough."}`;
  const says = (x: (typeof named)[number]) => (x.n === n && n > 1 ? x.g.say(n).replace(`for ${n} `, "for all of them ").replace(new RegExp(`^${n} `), "All of them ") : n === 1 ? x.g.say(1).replace("for 1 ", "").replace(/^1 /, "It ") : x.g.say(x.n));
  const up = (s: string) => `${s[0].toUpperCase()}${s.slice(1)}`, [a, b, c] = named.map(says);
  return [first, `${up(b ? `${a}, and ${b}` : a)}.`, c ? `${up(c)}.` : "", left > 0 ? `The other ${left} failed our other checks.` : "", l.cards > 0 ? `The ${are(l.cards, "card", "cards")} we had ${are(l.cards, "is", "are")} no longer good.` : ""].filter(Boolean).join(" ");
}

/** When the next look is due, from the runs there were: "We look again at about 10:41 p.m. New York time." */
export function nextLook(ats: ReadonlyArray<string | null | undefined>, now: number): string {
  const due = ats.flatMap((at) => (at ? [Date.parse(at) + EVERY_MIN * MIN] : [])).sort((a, b) => a - b)[0];
  if (due == null || now - due > (75 - EVERY_MIN) * MIN) return "We try again every half hour.";
  if (due <= now + MIN) return "We look again in the next few minutes, and then every half hour.";
  const [t, half] = new Date(due).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" }).split(/\s/);
  return `We look again at about ${t} ${half === "AM" ? "a.m." : "p.m."} New York time, and then every half hour.`;
}

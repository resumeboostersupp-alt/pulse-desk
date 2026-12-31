// card20: a row of Best bets with the verdict first, what moved and which way, what a share pays, and when the bet ends. The facts are
// the row's own (kpm164/words.ts, kpm170/short.ts); a sentence this file does not know is left as it was. Shown only while the switch
// is on. Pure.
import type { BestBet } from "../best-bets.ts";
import { MAX_COMPARE_AGE_MIN, quoteMinutes } from "../quote-age.ts";
import type { Limit } from "../kpm164/one-row.ts";
import { cents, faceOf, VENUE, type Face } from "../kpm164/words.ts";
import { shortOf, type Short } from "../kpm170/short.ts";
import { endWords } from "./when.ts";

const isOld = (at: string | null, now: number) => { const m = quoteMinutes(at, now); return m == null || m > MAX_COMPARE_AGE_MIN; };
const isSet = (r: BestBet) => r.setLegs.length > 0 || r.second != null;

/** The closed row's limit; null where the older words stay. */
function shortLimit(l: Limit, old: boolean): string | null {
  if (l.is === "upTo") return `${old ? "" : "Low enough now. "}Good at ${cents(l.most)} a share or less, plus fee.`;
  if (l.is === "doubt" && l.most != null) return `${old ? "It cost too much then." : "Too much now."} Good at ${cents(l.most)} a share or less, plus fee.`;
  return null;
}
export function easyShort(r: BestBet, now: number, rankOf?: ReadonlyMap<string, number>): Short | null {
  const s = shortOf(r, now, rankOf), say = s && r.one ? shortLimit(r.one.limit, isOld(r.leg.quoteAt, now)) : null;
  return s && say ? { ...s, limit: `${/^Old price: look on [^.]+ first\. /.exec(s.limit)?.[0] ?? ""}${say}` } : s;
}

function limitEasy(l: Limit, price: number, old: boolean): string | null {
  const p = cents(price);
  if (l.is === "upTo") return `${old ? `Low enough when we looked: it cost ${p}.` : `Low enough now: it costs ${p}.`} Good at ${cents(l.most)} a share or less, before the fee. Above ${cents(l.most)}, leave it.`;
  if (l.is !== "doubt") return null;
  const doubt = `The number we compare with can be wrong by a few points. At ${p}, that could wipe out all or nearly all the gain we see.`;
  return l.most == null ? `No price is low enough for us, so leave it. ${doubt}` : `${old ? `Too much when we looked: it cost ${p}.` : `Too much now: it costs ${p}.`} Good at ${cents(l.most)} a share or less, before the fee. ${doubt} So leave it unless the price falls.`;
}
/** What moved, and which way, from the row's own reason; null when that sentence is in words we do not know. */
export function movedWords(sentence: string, side: "yes" | "no"): string | null {
  const pick = side === "yes" ? "Yes" : "No", p = /^The price moved (up|down) (\d+) points in a day(?: to ([\d.]+)%)?/.exec(sentence);
  if (p) return `The price of Yes went ${p[1]} ${p[2]}¢ in one day${p[3] ? `, to ${p[3]}¢` : ""}. We found no news that explains it. Such a jump sometimes fades, so this row picks ${pick}. That is not proven.`;
  const n = /^Matched headlines moved toward (yes|no) \((\d+) for yes, (\d+) for no\b/.exec(sentence);
  return n ? `The news moved toward ${n[1] === "yes" ? "Yes" : "No"} this week: ${n[2]} headlines for Yes, ${n[3]} for No. The price has hardly moved. So this row picks ${pick}. That is not proven.` : null;
}
const BEFORE = [/^The price moved a lot in one day, and we found no news that explains it\./, /^The news leans one way now, and the price has not moved\./];

/** When the row's bet ends, as its own exchange states it. */
export function endLine(r: BestBet, now: number): string | null {
  const t = Date.parse(r.closesAt ?? ""), v = VENUE[r.leg.venue];
  if (r.setLegs.length) return null;
  if (!Number.isFinite(t)) return "We do not know when it ends.";
  if (r.starts?.includes(r.leg.venue)) return `${t <= now ? "The event was due to start before now." : `The event starts ${endWords(t, now)}.`} We do not know when the bet ends.`;
  return t <= now ? `The end that ${v} gives has passed. The bet may not be decided yet.` : `${v} says it ends ${endWords(t, now)}. It may be decided before or after that.`;
}

/** The opened row: the same lines, said easier, and one more on when it ends. */
export function easyFace(r: BestBet, now: number): Face | null {
  const f = faceOf(r, now), l = r.one?.limit;
  if (!f || !l) return f;
  const say: Record<string, (t: string) => string> = {
    Where: (t) => (isSet(r) ? t : `${t} A share pays $1 if right, $0 if wrong.`),
    "Pay at most": (t) => limitEasy(l, r.leg.price, isOld(r.leg.quoteAt, now)) ?? t,
    Why: (t) => { const m = r.reason.type === "divergence" ? movedWords(r.reason.sentence, r.leg.side) : null; return m ? BEFORE.reduce((a, re) => a.replace(re, () => m), t) : t; },
  };
  const end = endLine(r, now);
  return { ...f, lines: [...f.lines.map((x) => ({ ...x, text: say[x.label]?.(x.text) ?? x.text })), ...(end ? [{ label: "Ends", text: end }] : [])] };
}

// The claim a bet's outcome makes, as two plain sentences a language model can test a headline against (sentiment4,
// 2026-12-14). Pure. The stance model (an NLI cross-encoder run in GitHub Actions, sentiment-score.yml) reads
// "does this headline make the PRO sentence more likely, or the CON sentence?" for each (headline, outcome) pair.
//
// The question's FRAME comes from the rule reader (bet-media/stance.ts), so the two readers never disagree about what
// an outcome wants: an exact range, a total, a weather figure or a negative outcome makes no claim (null): the
// headline cannot say yes or no to it, and the pair stays neutral without being sent to the model.
import type { EventIn } from "../bet-media/relevance.ts";
import { levelWanted, ratesWanted, stanceOf, type StanceFrame } from "../bet-media/stance.ts";

export const CLAIM_VERSION = 1;
export type Claim = { frame: StanceFrame; pro: string; con: string };

/** The question without its trailing "?", its parenthetical close note and doubled spaces. */
export function cleanTitle(title: string): string {
  return title
    .replace(/\s*\((?:[^()]|\([^()]*\))*\)\s*$/g, "")
    .replace(/\s*\.\.\.\?$|\?+\s*$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const JOIN = new Set(["the", "a", "an", "of", "and", "&", "de", "la", "van", "von", "der", "del", "da", "u.s.", "us", "new"]);
/**
 * "Will the Fed cut rates in January" -> { subject: "the Fed", rest: "cut rates in January" }: the subject is the
 * leading run of capitalised words (with joiners such as "the", "and", "of"); null when the sentence does not start so.
 */
export function splitWill(body: string): { subject: string; rest: string } | null {
  const words = body.split(" ");
  let i = 0;
  let named = false;
  while (i < words.length) {
    const w = words[i];
    const cap = /^[A-Z0-9$"'“]/.test(w);
    if (cap) named = true;
    else if (!JOIN.has(w.toLowerCase())) break;
    i++;
  }
  // A trailing joiner belongs to the rest ("Tesla and" is not a subject).
  while (i > 0 && JOIN.has(words[i - 1].toLowerCase()) && !/^[A-Z]/.test(words[i - 1])) i--;
  if (!named || i === 0 || i >= words.length) return null;
  return { subject: words.slice(0, i).join(" "), rest: words.slice(i).join(" ") };
}

const BANK = /(?<![a-z])(the fed|fed|fomc|federal reserve|ecb|european central bank|bank of england|boe|bank of japan|boj|bank of canada|boc)(?![a-z])/i;
const ASSET = /(?<![a-z])(bitcoin|btc|ethereum|eth|solana|xrp|dogecoin|gold|silver|crude oil|oil|wti|brent|natural gas|s&p 500|s&p|nasdaq(?: 100)?|dow(?: jones)?|russell 2000|\d+-year (?:us )?treasury yield|\d+-year (?:treasury )?yield|us dollar|dollar|euro|yen)(?![a-z])/i;
/** A ticker in capitals ("NVDA", "TSLA"); case matters here, so "Will" and "How" are never read as one. */
const TICKER = /(?<![A-Za-z])([A-Z]{2,5})(?![A-Za-z])/;
const NOT_TICKER = new Set(["ET", "EST", "EDT", "PST", "UTC", "US", "USA", "UK", "EU", "CEO", "IPO", "GDP", "CPI", "PPI", "FOMC", "AM", "PM", "TV"]);
const assetOf = (title: string): string | null => {
  const named = title.match(ASSET)?.[1];
  if (named) return named;
  for (const m of title.matchAll(new RegExp(TICKER, "g"))) if (!NOT_TICKER.has(m[1])) return m[1];
  return null;
};

/** Lower-cases a close label for the end of a sentence: "Before Apr 1, 2027" -> "before Apr 1, 2027". */
const tail = (label: string) => (/^(?:before|by|in|on|after) /i.test(label) ? label.replace(/^\w/, (c) => c.toLowerCase()) : /^(?:[A-Z][a-z]+ \d{1,2}(?:,? \d{4})?|\d{4})$/.test(label) ? `by ${label}` : "");

/** The PRO and CON sentences for one outcome of a bet, or null when the outcome makes no claim a headline can test. */
export function claimOf(e: EventIn, target: { id: string; label: string }): Claim | null {
  const frame = stanceOf(e, target, "report").frame;
  if (frame === "exact" || frame === "none") return null;
  const title = cleanTitle(e.title);
  const label = target.label.trim();
  // A price question timed to a rate decision ("Gold at 3:30pm ET · Fed decision", "Above $3700") is about the price.
  const priced = /^(?:above|below|over|under|↑|↓)\s?\$?[\d,.]+|^\$[\d,.]+k? or (?:above|below)/i.test(label) && assetOf(title.split(/ · /)[0]) != null;
  if (frame === "rates" && !priced) {
    const want = ratesWanted(e.title, target.label);
    if (want == null) return null;
    const bank = (title.match(BANK)?.[1] ?? "the central bank").replace(/^fed$/i, "the Fed").replace(/^fomc$/i, "the Fed");
    const Bank = bank.replace(/^\w/, (c) => c.toUpperCase());
    if (want === 0) return { frame, pro: `${Bank} will keep interest rates unchanged.`, con: `${Bank} will change interest rates.` };
    // "How many cuts: 0" wants no cut (a hold counts too), not a hike; the mirror for hikes.
    if (want > 0 && /cuts?(?![a-z])/i.test(title) && !/hikes?(?![a-z])/i.test(title)) return { frame, pro: `${Bank} will not cut interest rates.`, con: `${Bank} will cut interest rates.` };
    if (want < 0 && /hikes?(?![a-z])/i.test(title) && !/cuts?(?![a-z])/i.test(title)) return { frame, pro: `${Bank} will not raise interest rates.`, con: `${Bank} will raise interest rates.` };
    return want > 0 ? { frame, pro: `${Bank} will raise interest rates.`, con: `${Bank} will cut interest rates.` } : { frame, pro: `${Bank} will cut interest rates.`, con: `${Bank} will raise interest rates.` };
  }
  if (frame === "level" || frame === "results" || frame === "rates") {
    const want = levelWanted(e.title, target.label);
    if (want === 0) return null;
    if (frame === "results") {
      const who = splitWill(title.replace(/^Will /, ""))?.subject ?? title.split(/ (?:delivered|revenue|earnings|reports?|sales|deliveries)\b/i)[0];
      const [up, down] = [`${who} will report strong business results.`, `${who} will report weak business results.`];
      return want > 0 ? { frame, pro: up, con: down } : { frame, pro: down, con: up };
    }
    const asset = assetOf(title.split(/ · /)[0]) ?? assetOf(title);
    if (!asset) return null;
    const [up, down] = [`The price of ${asset} will rise.`, `The price of ${asset} will fall.`];
    return want > 0 ? { frame, pro: up, con: down } : { frame, pro: down, con: up };
  }
  if (frame === "side") {
    // "Who will Trump pardon", "Who will endorse X": what someone else will do for this name; the rules do not read it either.
    if (/who will (?:[a-z]+ )?(?:endorse|pardon)|will (?:[a-z]+ )?(?:endorse|pardon)/i.test(title)) return null;
    if (/(?<![a-z])wins?(?![a-z])/i.test(label) && / vs\.? /i.test(title)) return { frame, pro: `${label}.`, con: `It is not true that: ${label}.` };
    const who = title.match(/who will ([a-z][^?:]*)/i)?.[1];
    if (who) return { frame, pro: `${label} will ${who.trim()}.`, con: `${label} will not ${who.trim()}.` };
    if (/(?<![a-z])(?:leave|leaves|out as|depart|resign|step down|fired|removed)(?![a-z])/i.test(title)) return { frame, pro: `${label} will leave their role.`, con: `${label} will stay in their role.` };
    if (/ vs\.? | v\. | at /i.test(title) || /game|match|spread|moneyline/i.test(title)) return { frame, pro: `${label} will win the game.`, con: `${label} will lose the game.` };
    if (/who will (?:run|announce)|run for|presidential run/i.test(title)) return { frame, pro: `${label} will run.`, con: `${label} will not run.` };
    return { frame, pro: `${label} will win: ${title}.`, con: `${label} will not win: ${title}.` };
  }
  // event: will the thing in the title happen (by the outcome's date, when the outcome is a date)?
  const when = /^yes$/i.test(label) ? "" : tail(label);
  const body = title.replace(/^(?:When )?[Ww]ill /, "").replace(/ by$/i, "");
  const split = /^(?:When )?[Ww]ill /.test(title) ? splitWill(body) : null;
  const end = when ? ` ${when}` : "";
  if (split) return { frame, pro: `${split.subject} will ${split.rest}${end}.`, con: `${split.subject} will not ${split.rest}${end}.` };
  return { frame, pro: `${body}${end}.`, con: `It will not happen: ${body}${end}.` };
}

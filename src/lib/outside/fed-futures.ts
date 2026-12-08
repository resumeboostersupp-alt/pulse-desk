// Fed funds futures (CME, quoted through Yahoo Finance) plus the New York Fed's effective federal funds rate.
// For a question about one Fed decision at a named meeting (hike / cut / hold, or by how many basis points), this
// works out what the futures price in, the standard way:
//   - a contract for a month settles on the average effective rate over that month, so its implied average
//     rate = 100 - price;
//   - when the question's rules give the decision date (day d of a month with N days), the rate after the meeting
//     = (monthAverage x N - currentRate x d) / (N - d);
//   - when the meeting is in the last week of its month, where that formula magnifies noise, the next month's
//     contract is used as the post-meeting rate, which assumes no other meeting moves rates then;
//   - the priced-in change against today's effective rate, divided by 25 basis points, is the chance of a
//     quarter-point move (and the part beyond 25, divided by 25 again, the chance of a half-point move).
// When the decision date cannot be found in the title or rules, only the expected rate is shown and NO chance is
// given: the next-month fallback then mixes in the next month's own meeting (it gave 84 where 95 was right).
// The reader does not know the Fed's meeting calendar; it takes the meeting month from the question.
// Requests per question: NY Fed (1) + one Yahoo contract (1) = 2.

import { politeFetch } from "../polite-fetch.ts";
import { fomcDecisionInMonth } from "./release-calendar.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";

const ID = "fed-futures";
const SOURCE = "Fed funds futures (CME, via Yahoo Finance) and the New York Fed";
const YAHOO_UA = "Mozilla/5.0 (compatible; PulseDesk/1.0)";
const EFFR_URL = "https://markets.newyorkfed.org/api/rates/unsecured/effr/last/1.json";

export const CONTRACT_LETTERS = "FGHJKMNQUVXZ";
const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const MONTH_RE =
  /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b\.?/gi;

/** Month index 0-11 from a month name or common abbreviation, else null. */
export function monthIndex(word: string): number | null {
  const w = word.toLowerCase().replace(/\.$/, "");
  const keys = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const i = keys.indexOf(w.slice(0, 3));
  return i >= 0 ? i : null;
}

export function daysInMonth(year: number, month0: number): number {
  return new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
}

/** Yahoo symbol of the 30-day fed funds future for a month, e.g. (2027, 0) -> "ZQF27.CBT". */
export function contractSymbol(year: number, month0: number): string {
  return `ZQ${CONTRACT_LETTERS[month0]}${String(year % 100).padStart(2, "0")}.CBT`;
}

export function impliedRate(price: number): number {
  return 100 - price;
}

/** Rate after a meeting on day `day` of a month with `days` days, from that month's implied average. */
export function postMeetingRate(monthAverage: number, currentRate: number, day: number, days: number): number {
  return (monthAverage * days - currentRate * day) / (days - day);
}

export type MoveChances = { direction: "hike" | "cut"; hold: number; move25: number; move50: number };

/** Chances of hold / 25 / 50 basis-point moves from a priced-in change in basis points; null beyond 50. */
export function moveChances(changeBp: number): MoveChances | null {
  if (!Number.isFinite(changeBp)) return null;
  const a = Math.abs(changeBp);
  const direction = changeBp >= 0 ? "hike" : "cut";
  if (a <= 25) {
    const move25 = Math.min(1, Math.max(0, a / 25));
    return { direction, hold: 1 - move25, move25, move50: 0 };
  }
  if (a <= 50) {
    const move50 = Math.min(1, Math.max(0, (a - 25) / 25));
    return { direction, hold: 0, move25: 1 - move50, move50 };
  }
  return null;
}

export type OutcomeKind =
  | { kind: "hold" }
  | { kind: "move"; dir: "hike" | "cut"; size: 25 | 50 | "any" }
  | { kind: "yes" }
  | { kind: "no" };

/** What a decision outcome label (or a yes/no question title) claims, or null when it is not clear. */
export function classifyOutcome(label: string): OutcomeKind | null {
  const l = label.toLowerCase().trim();
  if (l === "yes") return { kind: "yes" };
  if (l === "no") return { kind: "no" };
  const hike = /\b(hike[sd]?|rais(?:e|es|ed)|increase[sd]?|up)\b/.test(l);
  const cut = /\b(cut[s]?|lower(?:s|ed)?|decrease[sd]?|reduc(?:e|es|ed)|down)\b/.test(l);
  const holdWord = /\b(no change|hold[s]?|unchanged|maintain[s]?|maintained|pause[sd]?|steady|leave[s]? .*unchanged)\b/.test(l);
  const sizeM = l.match(/(>|≥|over |more than |at least )?\s*(\d{1,3})\s*(\+|or more)?\s*(?:bps?|basis[- ]points?)\b/);
  if (hike && cut) return null;
  const size = sizeM ? Number(sizeM[2]) : null;
  if (size === 0) return hike || cut || holdWord ? { kind: "hold" } : null;
  if (holdWord) return hike || cut ? null : { kind: "hold" };
  if (!hike && !cut) return null;
  const dir = hike ? "hike" : "cut";
  if (size === null) return { kind: "move", dir, size: "any" };
  // "Hike >25bps" / "over 25 bps" means strictly more than 25 (a half-point move in this method), while
  // "25+ bps increase" / "25 bps or more" / "at least 25 bps" (Polymarket's wording) means 25 or more: any hike.
  const strict = Boolean(sizeM?.[1] && /over|more than|>/.test(sizeM[1]));
  const orMore = !strict && Boolean(sizeM?.[1] || sizeM?.[3]);
  if (size === 25) return strict ? { kind: "move", dir, size: 50 } : orMore ? { kind: "move", dir, size: "any" } : { kind: "move", dir, size: 25 };
  if (size === 50 && !strict) return { kind: "move", dir, size: 50 };
  return null;
}

/** The futures-implied chance for an outcome kind, or null when the method cannot say (e.g. the opposite move). */
export function chanceForKind(kind: OutcomeKind, c: MoveChances): number | null {
  if (kind.kind === "hold") return c.hold;
  if (kind.kind !== "move") return null;
  if (kind.dir !== c.direction) return null;
  if (kind.size === 25) return c.move25;
  if (kind.size === 50) return c.move50;
  return c.move25 + c.move50;
}

const OTHER_BANKS =
  /\b(ecb|european central bank|bank of england|boe|boj|bank of japan|bank of canada|boc|rba|reserve bank|snb|pboc|riksbank|norges|rbi|banxico|turkey|cbrt)\b/i;
const FED_RE = /\b(fed|fomc|federal reserve|federal open market committee|fed funds|federal funds)\b/i;
const DECISION_RE = /\b(hikes?|cuts?|raises?|lowers?|decision|bps|basis points?|rates?|hold|unchanged|pause)\b/i;
const EXCLUDE_RE =
  /\b(how many|number of|chair|powell|warsh|hassett|nominee|nominat\w*|governors?|dissent\w*|minutes|speech|say|mention\w*|balance sheet|qt|emergency|inter-?meeting|before|by the end|by end|in total|total)\b/i;

export type Meeting = { year: number; month: number; day: number | null };

/** Whether this is a question about a single Fed decision. */
export function isFedDecisionQuestion(q: OutsideQuestion): boolean {
  const t = q.title;
  if (!FED_RE.test(t) && !(DECISION_RE.test(t) && FED_RE.test(q.rules) && /\brates?\b/i.test(t))) return false;
  if (!DECISION_RE.test(t)) return false;
  if (OTHER_BANKS.test(t)) return false;
  if (EXCLUDE_RE.test(t)) return false;
  // "Will the Fed cut by March?" spans several meetings.
  if (/\bby (the )?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i.test(t)) return false;
  return true;
}

function monthsIn(text: string): Array<{ month: number; index: number; raw: string }> {
  const out: Array<{ month: number; index: number; raw: string }> = [];
  for (const m of text.matchAll(MONTH_RE)) {
    const raw = m[1];
    // "may" is also a verb: only count it next to a year or after in/at/the.
    if (raw.toLowerCase() === "may") {
      const before = text.slice(Math.max(0, (m.index ?? 0) - 4), m.index).toLowerCase();
      const after = text.slice((m.index ?? 0) + 3, (m.index ?? 0) + 9);
      if (!/(in|at|the)\s$/.test(before) && !/^\s*('?\d{2}\b|\d{4}|\d{1,2}\b)/.test(after)) continue;
    }
    const month = monthIndex(raw);
    if (month !== null) out.push({ month, index: m.index ?? 0, raw: m[0] });
  }
  return out;
}

/** The meeting the question is about: month from the title, day and year from the title or rules. */
export function parseMeeting(q: OutsideQuestion, now: number): Meeting | null {
  const months = monthsIn(q.title);
  const distinct = new Set(months.map((m) => m.month));
  if (distinct.size !== 1) return null;
  const { month, index, raw } = months[0];
  const tail = q.title.slice(index + raw.length, index + raw.length + 16);
  let year: number | null = null;
  let day: number | null = null;
  const ty = tail.match(
    /^\s*(?:(\d{1,2})(?!\d)(?:\s*[-–]\s*(\d{1,2})(?!\d))?(?:st|nd|rd|th)?,?\s*)?(?:(\d{4})|'(\d{2}))?/,
  );
  if (ty) {
    if (ty[1]) day = Number(ty[2] ?? ty[1]);
    if (ty[3]) year = Number(ty[3]);
    else if (ty[4]) year = 2000 + Number(ty[4]);
  }
  if (!year) {
    const y = q.title.match(/\b(20\d\d)\b/);
    if (y) year = Number(y[1]);
  }
  // Rules: "December 8-9, 2026" or "December 9, 2026" for the same month, but only when it is named as the
  // meeting or decision date (a release or settlement date in the same month must not be taken for it).
  for (const m of q.rules.matchAll(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:\s*(?:[-–]|to)\s*(\d{1,2})(?:st|nd|rd|th)?)?,?\s+(\d{4})\b/gi,
  )) {
    if (monthIndex(m[1]) !== month) continue;
    const at = m.index ?? 0;
    const near = q.rules.slice(Math.max(0, at - 60), at + m[0].length + 25);
    if (!/\b(meeting|fomc|decision|announce\w*|policy statement)\b/i.test(near)) continue;
    if (/\b(releas\w*|publish\w*|settle\w*|expir\w*|clos\w*)\b/i.test(q.rules.slice(Math.max(0, at - 25), at))) continue;
    const ry = Number(m[4]);
    if (year && ry !== year) continue;
    year = ry;
    if (day === null) day = Number(m[3] ?? m[2]);
    break;
  }
  const d = new Date(now);
  if (!year) {
    const cy = d.getUTCFullYear();
    year = month >= d.getUTCMonth() ? cy : cy + 1;
  }
  if (day !== null && (day < 1 || day > daysInMonth(year, month))) day = null;
  return { year, month, day };
}

export function parseYahooPrice(json: unknown): { price: number; time: number } | null {
  const meta = (json as { chart?: { result?: Array<{ meta?: Record<string, unknown> }> } })?.chart?.result?.[0]?.meta;
  const price = meta?.regularMarketPrice;
  const time = meta?.regularMarketTime;
  if (typeof price !== "number" || !Number.isFinite(price) || price < 80 || price > 100.5) return null;
  return { price, time: typeof time === "number" ? time * 1000 : NaN };
}

export function parseEffr(
  json: unknown,
): { rate: number; date: string; from: number | null; to: number | null } | null {
  const r = (json as { refRates?: Array<Record<string, unknown>> })?.refRates?.[0];
  if (!r || typeof r.percentRate !== "number" || typeof r.effectiveDate !== "string") return null;
  return {
    rate: r.percentRate,
    date: r.effectiveDate,
    from: typeof r.targetRateFrom === "number" ? r.targetRateFrom : null,
    to: typeof r.targetRateTo === "number" ? r.targetRateTo : null,
  };
}

/** "Above 3.75%" style labels on the upper bound of the target range. */
export function parseRateThreshold(label: string): { op: ">" | ">=" | "<" | "<="; x: number } | null {
  const l = label.toLowerCase();
  const n = l.match(/(-?\d+(?:\.\d+)?)\s*%/);
  if (!n) return null;
  const x = Number(n[1]);
  if (/\b(above|over|more than|greater than|higher than)\b|>(?!=)/.test(l)) return { op: ">", x };
  if (/\b(at least|or (more|higher|above))\b|≥|>=/.test(l)) return { op: ">=", x };
  if (/\b(below|under|less than|lower than)\b|<(?!=)/.test(l)) return { op: "<", x };
  if (/\b(at most|or (less|lower|below))\b|≤|<=/.test(l)) return { op: "<=", x };
  return null;
}

export function upperBoundChance(
  th: { op: ">" | ">=" | "<" | "<="; x: number },
  upper: number,
  c: MoveChances,
): number {
  const sign = c.direction === "hike" ? 1 : -1;
  const cases: Array<[number, number]> = [
    [upper, c.hold],
    [upper + sign * 0.25, c.move25],
    [upper + sign * 0.5, c.move50],
  ];
  let p = 0;
  for (const [u, w] of cases) {
    const v = Math.round(u * 100) / 100;
    const hit = th.op === ">" ? v > th.x : th.op === ">=" ? v >= th.x : th.op === "<" ? v < th.x : v <= th.x;
    if (hit) p += w;
  }
  return p;
}

/**
 * Chances for the question's outcomes. Decision outcomes ("Cut 25bps", "No change", or a yes/no title like "Will
 * the Fed cut in December?") only when `nextMeeting`; "Above 3.75%" style outcomes on the upper bound of the target
 * range whenever `upper` is given (the rules speak of the upper bound).
 */
export function outcomeChances(
  q: OutsideQuestion,
  c: MoveChances,
  upper: number | null,
  nextMeeting: boolean,
): Array<{ label: string; chance: number; viaUpperBound: boolean }> {
  const out: Array<{ label: string; chance: number; viaUpperBound: boolean }> = [];
  const yes = q.outcomes.find((o) => /^yes$/i.test(o.label.trim()));
  const pick = (text: string): { p: number; via: boolean } | null => {
    const k = classifyOutcome(text);
    if (k && k.kind !== "yes" && k.kind !== "no") {
      if (!nextMeeting) return null;
      const p = chanceForKind(k, c);
      return p === null ? null : { p, via: false };
    }
    if (upper === null) return null;
    const th = parseRateThreshold(text);
    return th ? { p: upperBoundChance(th, upper, c), via: true } : null;
  };
  if (yes) {
    const r = pick(q.title);
    if (r) out.push({ label: yes.label, chance: Math.min(1, Math.max(0, r.p)), viaUpperBound: r.via });
    return out;
  }
  for (const o of q.outcomes) {
    const r = pick(o.label);
    if (r) out.push({ label: o.label, chance: Math.min(1, Math.max(0, r.p)), viaUpperBound: r.via });
  }
  return out;
}

const pct = (x: number) => `${x.toFixed(2)}%`;
const pc = (x: number) => `${Math.round(x * 100)}%`;

async function getJson(url: string, ua: string): Promise<unknown | null> {
  try {
    const res = await politeFetch(url, {
      headers: { "User-Agent": ua, Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    if (res.status !== 200) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export const readFedFutures: OutsideReader = async (question, now) => {
  try {
    if (!isFedDecisionQuestion(question)) return [];
    // A question that has already closed may be about a decision already made, which today's rate already holds.
    const closes = question.closesAt ? Date.parse(question.closesAt) : NaN;
    if (Number.isFinite(closes) && closes <= now) return [];
    const meeting = parseMeeting(question, now);
    if (!meeting) return [];
    // Where the question's own words give no decision date, the Fed's published meeting calendar does. The same
    // decision-date arithmetic then applies; the text below says where the date came from.
    let fromCalendar = false;
    if (meeting.day === null) {
      const scheduled = fomcDecisionInMonth(meeting.year, meeting.month);
      if (scheduled) {
        meeting.day = Number(scheduled.decision.slice(8, 10));
        fromCalendar = true;
      }
    }
    const today = new Date(now);
    const monthsAhead = (meeting.year - today.getUTCFullYear()) * 12 + (meeting.month - today.getUTCMonth());
    if (monthsAhead < 0 || monthsAhead > 12) return [];
    if (meeting.day !== null && Date.UTC(meeting.year, meeting.month, meeting.day + 1) <= now) return [];

    const effr = parseEffr(await getJson(EFFR_URL, "PulseDesk/1.0"));
    if (!effr) return [];

    const N = daysInMonth(meeting.year, meeting.month);
    const useFormula = meeting.day !== null && N - meeting.day >= 7;
    const cYear = useFormula ? meeting.year : meeting.month === 11 ? meeting.year + 1 : meeting.year;
    const cMonth = useFormula ? meeting.month : (meeting.month + 1) % 12;
    const symbol = contractSymbol(cYear, cMonth);
    const quote = parseYahooPrice(
      await getJson(`https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?range=5d&interval=1d`, YAHOO_UA),
    );
    if (!quote) return [];

    const avg = impliedRate(quote.price);
    const post = useFormula ? postMeetingRate(avg, effr.rate, meeting.day as number, N) : avg;
    const changeBp = (post - effr.rate) * 100;
    const chances = moveChances(changeBp);
    const meetingName = `${MONTH_NAMES[meeting.month]} ${meeting.year}`;
    const methodBase = useFormula
      ? `Took the ${MONTH_NAMES[meeting.month]} contract's price (${quote.price}) as an average rate of ${pct(avg)}, removed the ${meeting.day} days before the decision at today's ${pct(effr.rate)} to get ${pct(post)} after it, and divided the ${Math.round(changeBp)} basis-point gap by 25.`
      : `Took the ${MONTH_NAMES[cMonth]} contract's price (${quote.price}) as the rate after the ${MONTH_NAMES[meeting.month]} meeting (${pct(post)}), compared it with today's ${pct(effr.rate)} and divided the ${Math.round(changeBp)} basis-point gap by 25.`;
    const asOf = Number.isFinite(quote.time) ? new Date(quote.time).toISOString() : new Date(now).toISOString();
    const url = `https://finance.yahoo.com/quote/${encodeURIComponent(symbol)}/`;
    const limits =
      "Futures prices also carry a small risk premium and can shift daily; " +
      (useFormula
        ? (fromCalendar ? "the calculation uses the decision date from the Fed's published meeting calendar, since this question's rules do not state it." : "the calculation uses the decision date in this question's rules.")
        : meeting.day !== null
          ? "the meeting falls in the last week of its month, so this reads the following month's contract and assumes no meeting in that month moves rates, as on the Fed's usual calendar."
          : "the meeting date was not given, so this reads the following month's contract, which also takes in any move at a meeting in that month; if this month's meeting has already happened, today's rate already includes its decision and this read does not apply.");

    const dirWord = changeBp >= 0 ? "above" : "below";
    // Only the next meeting's change can be read off against today's rate; for a later meeting the gap also holds
    // any moves at meetings in between, so it only prices the LEVEL of the rate (upper-bound questions).
    const nextMeeting = monthsAhead === 0;
    // Without the decision date there is no chance at all. The fallback (the next month's contract as the rate
    // after the meeting) also takes in the next month's own meeting: for December 2026 it read the January
    // contract, which holds part of a January hike, and gave 84 in 100 for a 25-point hike where the December
    // contract with the December 9 date gives 95. The rate read below stays, with its limits spelled out.
    const dated = meeting.day !== null;
    const reads: OutsideRead[] = [
      {
        id: ID,
        source: SOURCE,
        url,
        label: `Rate the futures market expects after the ${meetingName} Fed meeting`,
        value: `about ${pct(post)}, ${Math.abs(Math.round(changeBp))} basis points ${dirWord} today's ${pct(effr.rate)}`,
        detail:
          `Fed funds futures are contracts that pay out on the average overnight bank lending rate in a month, so their price shows where traders expect that rate to be (a basis point is 0.01 percentage point; a usual Fed move is 25). ` +
          (!nextMeeting
            ? `This gap also includes any moves at Fed meetings before the ${MONTH_NAMES[meeting.month]} one, so it is not a chance for that meeting alone. `
            : !dated
              ? "The question's rules do not give the decision date, so no chance is worked out from this. "
              : chances
              ? `This works out to about a ${pc(chances.hold)} chance of no change, ${pc(chances.move25)} of a 25-point ${chances.direction}${chances.move50 > 0 ? ` and ${pc(chances.move50)} of a 50-point ${chances.direction}` : ""}. `
              : "The gap is too large to split into the usual quarter-point steps. ") +
          limits,
        asOf,
      },
    ];
    if (!chances || !dated) return reads;

    const upper = /\bupper bound\b/i.test(question.rules) ? effr.to : null;
    for (const oc of outcomeChances(question, chances, upper, nextMeeting).slice(0, 3)) {
      reads.push({
        id: ID,
        source: SOURCE,
        url,
        label: `Futures-implied chance: ${oc.label}`,
        value: `about ${pc(oc.chance)}`,
        detail:
          `What fed funds futures prices imply for "${oc.label}" at the ${meetingName} meeting. ` +
          `This method only splits the priced-in change into quarter-point steps in one direction, so it cannot price a surprise move the other way. ${limits}`,
        chance: oc.chance,
        chanceFor: oc.label,
        method:
          methodBase +
          (oc.viaUpperBound
            ? ` Applied those quarter-point steps to the current upper bound of the Fed's target range, ${pct(upper as number)}.`
            : ""),
        asOf,
      });
    }
    return reads;
  } catch {
    return [];
  }
};

export default readFedFutures;

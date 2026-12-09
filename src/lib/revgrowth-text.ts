// Reading the words of an earnings release or a report's discussion section for what they say about revenue
// continuing (owner 2026-12-08: "you can analyze this with earnings reports as well"). Pure: plain text in, quoted
// findings out. A finance word list and patterns, no language model (that is an owner step: design and cost).
//
// NOT WIRED TO A READER YET. The text is in each company's 8-K exhibit 99.1, 10-Q and 10-K on www.sec.gov, which only
// the deployed server may fetch; no reader of those documents exists on main, and the feeds round that owns the SEC
// reader path is still running. Until one hands text to these functions, the card says "Guidance: not read".
// Everything found here is CONTEXT, untested: a finding becomes a model input only after its own registered test.
//
//   guidanceFrom(text)   revenue guidance: the range, the period it is for, raised / held / cut / withdrawn, the sentence
//   backlogFrom(text)    backlog, bookings or remaining performance obligations in dollars, with the sentence
//   demandFrom(text)     demand, delay, cancellation, supply, liquidity and one-off language, each with its sentence
//   driversFrom(text)    what the company says drove the quarter: price, volume, acquisition, currency

export type Tone = "supports" | "warns" | "context";
export type Finding = { kind: string; tone: Tone; label: string; quote: string };

const UNIT: Record<string, number> = { thousand: 1e3, million: 1e6, billion: 1e9, k: 1e3, m: 1e6, mm: 1e6, b: 1e9, bn: 1e9 };
const money = (num: string, unit?: string): number | null => {
  const v = Number(num.replace(/,/g, ""));
  if (!Number.isFinite(v)) return null;
  const u = unit ? UNIT[unit.toLowerCase()] : 1;
  return u ? v * u : null;
};

/** Sentences of a text, whitespace squeezed; decimals and "U.S." do not end a sentence. */
export function sentences(text: string): string[] {
  const flat = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!flat) return [];
  return flat.split(/(?<=[.!?])\s+(?=[A-Z"“(])/).map((s) => s.trim()).filter((s) => s.length > 0);
}
const clipQuote = (s: string, max = 260) => (s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`);

const NEGATORS = /\b(no|not|without|nor|never|did not|have not|has not|absence of|free of)\b[^.;,]{0,40}$/i;
/** True when the words just before a match deny it ("no cancellations", "have not seen delays"). */
const negated = (sentence: string, index: number): boolean => NEGATORS.test(sentence.slice(Math.max(0, index - 60), index));

export type Guidance = {
  period: "next quarter" | "full year" | "unstated";
  lo: number;
  hi: number;
  action: "raised" | "held" | "cut" | "withdrawn" | "given";
  quote: string;
};

const MONEY = String.raw`\$\s?([\d,]+(?:\.\d+)?)\s?(thousand|million|billion|mm|bn|[kmb])?`;
const RANGE = new RegExp(String.raw`${MONEY}\s?(?:to|and|-|–|—)\s?${MONEY}`, "i");
const SINGLE = new RegExp(String.raw`(?:approximately|about|of|at least|to be)\s+${MONEY}`, "i");
const FORWARD = /\b(expects?|expecting|anticipates?|guidance|outlook|forecasts?|projects?|targets?|is expected to|we see)\b/i;
const REVENUE = /\b(revenues?|net sales|sales)\b/i;

/** Revenue guidance sentences. A sentence must look forward AND name revenue AND carry a dollar figure (or a withdrawal). */
export function guidanceFrom(text: string): Guidance[] {
  const out: Guidance[] = [];
  for (const s of sentences(text)) {
    if (!REVENUE.test(s) || !FORWARD.test(s)) continue;
    const withdrawn = /\b(withdraw(s|ing|n)?|suspend(s|ing|ed)?|not providing|no longer providing)\b[^.]{0,60}\b(guidance|outlook)\b/i.test(s);
    const range = RANGE.exec(s);
    const single = range ? null : SINGLE.exec(s);
    if (!range && !single && !withdrawn) continue;
    let lo = 0;
    let hi = 0;
    if (range) {
      const unit = range[4] ?? range[2];
      lo = money(range[1], range[2] ?? unit) ?? 0;
      hi = money(range[3], unit) ?? 0;
    } else if (single) lo = hi = money(single[1], single[2]) ?? 0;
    if (!withdrawn && !(lo > 0 && hi >= lo)) continue;
    const action: Guidance["action"] = withdrawn ? "withdrawn"
      : /\b(rais(es|ed|ing)|increas(es|ed|ing) (its|our|the)?[^.]{0,30}(guidance|outlook)|lifts?|above (its|our) prior)\b/i.test(s) ? "raised"
      : /\b(lower(s|ed|ing)|reduc(es|ed|ing)|cuts?|below (its|our) prior|revis(es|ed) down)\b/i.test(s) ? "cut"
      : /\b(reaffirm(s|ed|ing)?|reiterat(es|ed|ing)|maintain(s|ed|ing)?|unchanged)\b/i.test(s) ? "held" : "given";
    const period: Guidance["period"] = /\b(full[- ]year|fiscal (year )?\d{4}|for the year|annual|fy ?\d{2,4})\b/i.test(s) ? "full year" : /\b(first|second|third|fourth|next|current) quarter|\bq[1-4]\b/i.test(s) ? "next quarter" : "unstated";
    out.push({ period, lo, hi, action, quote: clipQuote(s) });
  }
  return out;
}

/** The growth a guidance range implies against a base (the same period a year earlier): [low, high] as fractions. */
export function impliedGrowth(g: Pick<Guidance, "lo" | "hi">, yearAgo: number | null | undefined): [number, number] | null {
  if (yearAgo == null || !(yearAgo > 0) || !(g.lo > 0)) return null;
  return [g.lo / yearAgo - 1, g.hi / yearAgo - 1];
}

export type Backlog = { what: "backlog" | "bookings" | "remaining performance obligations"; value: number; quote: string };
export function backlogFrom(text: string): Backlog[] {
  const out: Backlog[] = [];
  const re = new RegExp(String.raw`\b(backlog|bookings|remaining performance obligations?)\b[^.$]{0,60}${MONEY}`, "i");
  for (const s of sentences(text)) {
    const m = re.exec(s);
    if (!m) continue;
    const value = money(m[2], m[3]);
    if (value == null || !(value > 0)) continue;
    const w = m[1].toLowerCase();
    out.push({ what: w.startsWith("backlog") ? "backlog" : w.startsWith("booking") ? "bookings" : "remaining performance obligations", value, quote: clipQuote(s) });
  }
  return out;
}

type Term = { re: RegExp; kind: string; tone: Tone; label: string };
/** The word list, fixed here. Each term is a phrase a company uses about its own demand, supply, funding or one-offs. */
export const LEXICON: readonly Term[] = [
  { re: /\b(strong|robust|record|unprecedented|accelerating|growing) (customer |end[- ]market )?(demand|orders|bookings|backlog|pipeline)\b/i, kind: "demand", tone: "supports", label: "strong demand" },
  { re: /\bdemand (continues to |continued to )?(exceed|outpac|outstrip)\w*/i, kind: "demand", tone: "supports", label: "demand ahead of supply" },
  { re: /\b(sold out|capacity[- ]constrained|expanding (our )?(manufacturing )?capacity)\b/i, kind: "capacity", tone: "supports", label: "selling all it can make" },
  { re: /\b(new|multi[- ]year|follow[- ]on) (contract|order|award|agreement)s?\b/i, kind: "contracts", tone: "supports", label: "new contracts" },
  { re: /\b(soft(er|ness|ening)?|weak(er|ness|ening)?|slow(er|ing|down)?|declin(e|ed|ing)|lower) (customer |end[- ]market )?(demand|orders|bookings|volumes?)\b/i, kind: "demand", tone: "warns", label: "softer demand" },
  { re: /\b(delays?|delayed|push[- ]?outs?|pushed out|deferr(al|als|ed)) (in|of|by)?\b[^.]{0,40}\b(orders?|shipments?|projects?|deliver(y|ies)|purchases?|customers?)\b/i, kind: "delays", tone: "warns", label: "delays or push-outs" },
  { re: /\bcancell?(ation|ations|ed)\b/i, kind: "cancellations", tone: "warns", label: "cancellations" },
  { re: /\b(elongat\w+|longer|extended) sales cycles?\b/i, kind: "delays", tone: "warns", label: "longer sales cycles" },
  { re: /\b(inventory (digestion|correction|destocking)|destocking|excess (channel )?inventory)\b/i, kind: "inventory", tone: "warns", label: "customers working down inventory" },
  { re: /\b(supply (chain )?(constraints?|shortages?|disruptions?)|component shortages?)\b/i, kind: "supply", tone: "warns", label: "supply constraints" },
  { re: /\b(substantial doubt|going concern)\b/i, kind: "liquidity", tone: "warns", label: "going-concern warning" },
  { re: /\b(milestone|upfront|up-front|one[- ]time|non[- ]recurring) (payment|revenue|fee)s?\b/i, kind: "one-off", tone: "warns", label: "one-off revenue" },
  { re: /\b(licen[cs]e|collaboration|grant) revenues?\b/i, kind: "one-off", tone: "warns", label: "licence, collaboration or grant revenue" },
  { re: /\b(loss|non[- ]renewal|churn) of (a |an |our )?(major|significant|large(st)?|key) customers?\b/i, kind: "customers", tone: "warns", label: "loss of a major customer" },
];

/** Demand, delay, supply, liquidity and one-off language, each with the sentence it came from. A denied phrase is skipped. */
export function demandFrom(text: string, max = 12): Finding[] {
  const out: Finding[] = [];
  const seen = new Set<string>();
  for (const s of sentences(text)) {
    for (const t of LEXICON) {
      const m = t.re.exec(s);
      if (!m || negated(s, m.index)) continue;
      const key = `${t.label}|${s}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ kind: t.kind, tone: t.tone, label: t.label, quote: clipQuote(s) });
      if (out.length >= max) return out;
    }
  }
  return out;
}

const DRIVERS: readonly Term[] = [
  { re: /\b(acquisition|acquired|acquiring)\b[^.]{0,80}\b(contribut|added|includ)\w*/i, kind: "acquired", tone: "warns", label: "growth from an acquisition (not organic)" },
  { re: /\b(contribut|added|includ)\w*[^.]{0,80}\b(acquisition|acquired)\b/i, kind: "acquired", tone: "warns", label: "growth from an acquisition (not organic)" },
  { re: /\borganic(ally)? (revenue |sales )?(growth|grew|increase)\b/i, kind: "organic", tone: "supports", label: "organic growth stated" },
  { re: /\b(price increases?|higher (average )?(selling )?pric(es|ing)|pricing actions?)\b/i, kind: "price", tone: "context", label: "price" },
  { re: /\b(higher|increased|record) (unit |shipment )?(volumes?|units|shipments)\b/i, kind: "volume", tone: "supports", label: "volume" },
  { re: /\b(foreign (currency|exchange)|currency (headwind|tailwind|translation)|constant currency)\b/i, kind: "currency", tone: "context", label: "currency" },
];
/** What the company says drove the quarter's revenue: only in sentences that are about revenue. */
export function driversFrom(text: string): Finding[] {
  const out: Finding[] = [];
  const seen = new Set<string>();
  for (const s of sentences(text)) {
    if (!REVENUE.test(s)) continue;
    for (const t of DRIVERS) {
      const m = t.re.exec(s);
      if (!m || negated(s, m.index) || seen.has(t.label)) continue;
      seen.add(t.label);
      out.push({ kind: t.kind, tone: t.tone, label: t.label, quote: clipQuote(s) });
    }
  }
  return out;
}

/** A company's own record against its guidance: how often the reported figure landed above, inside or below the range. */
export function guidanceRecord(pairs: ReadonlyArray<{ lo: number; hi: number; actual: number }>): { n: number; above: number; inside: number; below: number; meanMissVsMid: number | null } {
  let above = 0, inside = 0, below = 0, sum = 0;
  for (const p of pairs) {
    if (p.actual > p.hi) above++;
    else if (p.actual < p.lo) below++;
    else inside++;
    sum += p.actual / ((p.lo + p.hi) / 2) - 1;
  }
  return { n: pairs.length, above, inside, below, meanMissVsMid: pairs.length ? sum / pairs.length : null };
}

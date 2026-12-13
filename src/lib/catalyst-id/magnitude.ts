// Size facts an item states about itself. Pure. Nothing here estimates: a fact is kept only when the words give it.
import type { Magnitude, SizeContext } from "./types.ts";

const UNIT: Record<string, number> = { thousand: 1e3, k: 1e3, million: 1e6, mln: 1e6, mm: 1e6, m: 1e6, billion: 1e9, bln: 1e9, bn: 1e9, b: 1e9, trillion: 1e12 };

/** The first dollar amount in the text ("$4.4 Million", "US$80 million", "$7,500,000,000", "$5M"). */
export function dollarsIn(text: string): number | undefined {
  const m = /\$\s?(\d[\d,]*(?:\.\d+)?)\s?(thousand|million|billion|trillion|mln|bln|bn|mm|[kmb])?\b/i.exec(text);
  if (!m) return undefined;
  const n = Number(m[1].replace(/,/g, ""));
  if (!Number.isFinite(n) || n <= 0) return undefined;
  const unit = m[2] ? UNIT[m[2].toLowerCase()] ?? 1 : 1;
  return n * unit;
}

/** A share count ("600 million Class A common shares", "2,500,000 shares"). */
export function sharesIn(text: string): number | undefined {
  const m = /\b(\d[\d,]*(?:\.\d+)?)\s?(thousand|million|billion)?\s(?:class [a-c] )?(?:common |ordinary )?(?:shares|ADSs|units)\b/i.exec(text);
  if (!m) return undefined;
  const n = Number(m[1].replace(/,/g, "")) * (m[2] ? UNIT[m[2].toLowerCase()] : 1);
  return Number.isFinite(n) && n >= 1000 ? n : undefined;
}

export function phaseIn(text: string): string | undefined {
  const m = /\bphase\s?(1\/2|2\/3|1b\/2a?|[123][ab]?|i{1,3}(?:\/i{1,3})?[ab]?|iv|4)\b/i.exec(text);
  if (!m) return undefined;
  const raw = m[1].toLowerCase();
  const roman: Record<string, string> = { i: "1", ii: "2", iii: "3", iv: "4" };
  return raw.split("/").map((p) => { const letter = /[ab]$/.test(p) && !/^i+$/.test(p) ? p.slice(-1) : ""; const core = letter ? p.slice(0, -1) : p; return (roman[core] ?? core) + letter; }).join("/");
}

const WORD_NUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fifteen: 15, twenty: 20 };

export function yearsIn(text: string): number | undefined {
  const m = /\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty)[- ]year\b(?! (?:high|low|anniversary|old))/i.exec(text);
  if (!m) return undefined;
  const n = WORD_NUM[m[1].toLowerCase()] ?? Number(m[1]);
  return n > 0 && n <= 50 ? n : undefined;
}

export function premiumIn(text: string): number | undefined {
  const m = /\b(\d{1,3}(?:\.\d+)?)\s?%\s(?:premium)\b|\bpremium of (?:approximately |about |roughly )?(\d{1,3}(?:\.\d+)?)\s?%/i.exec(text);
  const n = m ? Number(m[1] ?? m[2]) : NaN;
  return Number.isFinite(n) && n > 0 && n < 1000 ? n : undefined;
}

/** A reverse split's N in "1-for-N" / "one-for-N" / "1:N". */
export function ratioIn(text: string): number | undefined {
  const m = /\b(?:1|one)[- ](?:for|to)[- ](\d{1,4}|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty)\b|\b1:(\d{1,4})\b/i.exec(text);
  if (!m) return undefined;
  const n = m[1] ? WORD_NUM[m[1].toLowerCase()] ?? Number(m[1]) : Number(m[2]);
  return n > 1 ? n : undefined;
}

/** "raises full-year revenue guidance by 8%" / "cut its outlook roughly in half". Signed percent of the change. */
export function guidancePctIn(text: string): number | undefined {
  const m = /\b(rais\w+|lift\w+|increas\w+|boost\w+|cut\w*|lower\w+|reduc\w+|trim\w+)\b[^.]{0,60}\b(?:guidance|outlook|forecast)\b[^.]{0,30}?\bby (\d{1,3}(?:\.\d+)?)\s?%/i.exec(text);
  if (!m) return undefined;
  const down = /^(cut|lower|reduc|trim)/i.test(m[1]);
  return (down ? -1 : 1) * Number(m[2]);
}

export function magnitudeOf(text: string, ctx: SizeContext = {}): Magnitude {
  const out: Magnitude = {};
  const dollars = dollarsIn(text);
  if (dollars != null) {
    out.dollars = dollars;
    if (ctx.capUsd && ctx.capUsd > 0) out.pctOfCap = (dollars / ctx.capUsd) * 100;
    if (ctx.revenueUsd && ctx.revenueUsd > 0) out.pctOfRevenue = (dollars / ctx.revenueUsd) * 100;
  }
  const shares = sharesIn(text); if (shares != null) out.shares = shares;
  const phase = phaseIn(text); if (phase) out.phase = phase;
  const years = yearsIn(text); if (years != null) out.years = years;
  const premium = premiumIn(text); if (premium != null) out.premiumPct = premium;
  const ratio = ratioIn(text); if (ratio != null) out.ratio = ratio;
  const g = guidancePctIn(text); if (g != null) out.guidancePct = g;
  return out;
}

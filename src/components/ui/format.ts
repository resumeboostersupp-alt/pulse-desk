// Number and label formatting for the design system (UI/UX round 3, 2026-12-07). Pure, so it is tested without a
// browser (format.test.ts). Every helper only changes how a figure is written, never the figure: the same input
// always gives the same digits, a missing figure is "–", and a minus sign is the true minus (−) so columns line up.

import { CLOSE_MINUTE, OPEN_MINUTE, closeMinuteOf, isSession, nextSession, newYorkNow } from "../../lib/nyse-calendar.ts";

export const DASH = "–";
const MINUS = "−";

const ok = (n: number | null | undefined): n is number => typeof n === "number" && Number.isFinite(n);

/** A price: four decimals under 20 (currencies, small coins), two from 20, thousands separated. */
export function fmtPrice(n: number | null | undefined, digits?: number): string {
  if (!ok(n)) return DASH;
  const d = digits ?? (Math.abs(n) < 20 ? 4 : 2);
  const text = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  // A negative that rounds to zero is written without a sign (no "−0.0000"; math audit 3).
  return n < 0 && Number(text.replace(/,/g, "")) !== 0 ? `${MINUS}${text}` : text;
}

/** A fraction as a percent with its sign: 0.0123 → "+1.23%", −0.004 → "−0.40%". Zero has no sign. */
export function fmtPct(fraction: number | null | undefined, digits = 2): string {
  if (!ok(fraction)) return DASH;
  const v = fraction * 100;
  const text = Math.abs(v).toFixed(digits);
  if (Number(text) === 0) return `${(0).toFixed(digits)}%`;
  return `${v > 0 ? "+" : MINUS}${text}%`;
}

/**
 * Any figure with its sign and an optional unit: 2.5 → "+2.5", −0.04 at one decimal → "0.0" (a figure that rounds to
 * zero has no sign, so no "−0.0" or "+0.0"), with the true minus. `missing` is what a missing figure reads as.
 */
export function fmtSigned(n: number | null | undefined, digits = 1, unit = "", missing: string = DASH): string {
  if (!ok(n)) return missing;
  const text = Math.abs(n).toFixed(digits);
  if (Number(text) === 0) return `${(0).toFixed(digits)}${unit}`;
  return `${n > 0 ? "+" : MINUS}${text}${unit}`;
}

/** A fraction as a signed percent like fmtPct, with a chosen word or mark for a missing figure (default "–"). */
export function fmtSignedPct(fraction: number | null | undefined, digits = 1, missing: string = DASH): string {
  return ok(fraction) ? fmtPct(fraction, digits) : missing;
}

/** Billions of dollars in words: 872 → "$872 billion", −93.9 → "−$93.9 billion", 36,200 → "$36.20 trillion". */
export function fmtBillions(bn: number | null | undefined): string {
  if (!ok(bn)) return DASH;
  const a = Math.abs(bn);
  const body = a >= 1000 ? `${(a / 1000).toFixed(2)} trillion` : `${a.toFixed(a >= 100 ? 0 : 1)} billion`;
  return `${bn < 0 && Number(body.split(" ")[0]) !== 0 ? MINUS : ""}$${body}`;
}

/** A plain count with thousands separators: 1234567 → "1,234,567". */
export function fmtInt(n: number | null | undefined): string {
  if (!ok(n)) return DASH;
  const text = Math.round(Math.abs(n)).toLocaleString("en-US");
  return n < 0 && Math.round(Math.abs(n)) !== 0 ? `${MINUS}${text}` : text;
}

/** A big number, short: 1_234 → "1.2K", 1_200_000_000 → "1.2B", 3.4e12 → "3.4T". Under 1,000 it is written whole. */
export function fmtCompact(n: number | null | undefined, digits = 1): string {
  if (!ok(n)) return DASH;
  const a = Math.abs(n);
  // No "−0" for a small negative that rounds to zero (math audit 3).
  const sign = n < 0 && (a >= 1000 || Math.round(a) !== 0) ? MINUS : "";
  const steps: Array<[number, string]> = [
    [1e12, "T"],
    [1e9, "B"],
    [1e6, "M"],
    [1e3, "K"],
  ];
  for (const [size, unit] of steps) {
    if (a >= size) {
      let v = (a / size).toFixed(digits);
      // 999,950 rounds to "1000.0K": carry it up to the next unit instead.
      if (Number(v) >= 1000 && unit !== "T") {
        const up = steps[steps.findIndex(([s]) => s === size) - 1];
        return `${sign}${(a / up[0]).toFixed(digits).replace(/\.0+$/, "")}${up[1]}`;
      }
      v = v.replace(/\.0+$/, "");
      return `${sign}${v}${unit}`;
    }
  }
  return `${sign}${Math.round(a)}`;
}

/** Dollars, short for big sums: 1.2e9 → "$1.2B", 950 → "$950", −3e6 → "−$3M". */
export function fmtUsd(n: number | null | undefined, digits = 1): string {
  if (!ok(n)) return DASH;
  const body = fmtCompact(Math.abs(n), digits);
  return `${n < 0 ? MINUS : ""}$${body}`;
}

export type Tone = "up" | "down" | "flat";
/** Up, down or flat, for colour and the ▲▼ shape. A missing figure is flat. */
export const toneOf = (n: number | null | undefined): Tone => (!ok(n) || n === 0 ? "flat" : n > 0 ? "up" : "down");
/**
 * The colour class for a figure AS WRITTEN: up for a leading "+", down for a leading "−" or "-", muted otherwise. Colour
 * read from the raw number painted "0.00%" green when the move was +0.001% (math audit 3: 80 such cells on a market page);
 * reading the written text keeps sign and colour in step whatever the rounding.
 */
export function toneOfText(text: string | null | undefined, flat = "text-muted"): string {
  const t = (text ?? "").trim().replace(/^[▲▼]\s*/, "");
  return t.startsWith("+") ? "text-up" : t.startsWith(MINUS) || /^-\d/.test(t) ? "text-down" : flat;
}
/** The shape that goes with a tone, so up and down never rest on colour alone. */
export const arrowFor = (n: number | null | undefined): string => ({ up: "▲", down: "▼", flat: "" })[toneOf(n)];

/**
 * Funds that stand in for an index on the desk. A fund's price is not the index's level (SPY trades near 700 while the
 * S&P 500 is near 7,000), so wherever a row is named after the index the label says it is the fund: "S&P 500 fund".
 */
const INDEX_FUNDS: Record<string, string> = {
  SPY: "S&P 500",
  VOO: "S&P 500",
  IVV: "S&P 500",
  QQQ: "Nasdaq 100",
  IWM: "Russell 2000",
  DIA: "Dow",
  VTI: "Total US market",
};

/** The fund's honest short name when a fund is labelled with its index's name, else the name as given. */
export function fundLabel(symbol: string, name: string): string {
  const index = INDEX_FUNDS[symbol.toUpperCase()];
  if (!index) return name;
  const plain = name.trim().toLowerCase();
  // Only a bare index name is changed: "SPDR S&P 500 ETF Trust" already says what it is.
  if (plain === index.toLowerCase() || plain === `the ${index.toLowerCase()}`) return `${index} fund`;
  return name;
}

/** True when the symbol is a fund the desk shows in place of an index. */
export const isIndexFund = (symbol: string): boolean => symbol.toUpperCase() in INDEX_FUNDS;

/** A listing whose name says it is an exchange-traded fund or note (stocks6: such a row's "Next earnings" says "fund"). */
export const looksLikeFund = (symbol: string, name: string): boolean => isIndexFund(symbol) || /\b(ETFs?|ETNs?|Exchange[- ]Traded|Index Fund)\b/i.test(name);

const minuteText = (minute: number) => {
  const h = Math.floor(minute / 60);
  const m = minute % 60;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const dayName = (day: string) => WEEKDAY[new Date(`${day}T12:00:00Z`).getUTCDay()];

/**
 * The US stock market's state for the header, from the exchange calendar (holidays and half days included):
 * open with its close time, or closed with when it next opens. Times are New York time.
 */
export function marketClock(ms: number): { open: boolean; label: string; detail: string } {
  const { day, minute } = newYorkNow(ms);
  const close = closeMinuteOf(day);
  if (close != null && minute >= OPEN_MINUTE && minute < close) {
    return { open: true, label: "US market open", detail: `Closes ${minuteText(close)} ET${close !== CLOSE_MINUTE ? " (half day)" : ""}` };
  }
  const next = isSession(day) && minute < OPEN_MINUTE ? day : nextSession(day);
  const when = next === day ? "today" : dayName(next);
  return { open: false, label: "US market closed", detail: `Opens ${when} ${minuteText(OPEN_MINUTE)} ET` };
}

/** "just now", "4 min ago", "2 h ago", "3 d ago" for a time in ms; "–" when unknown. */
export function agoShort(at: number | null | undefined, now: number): string {
  if (!ok(at)) return DASH;
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}

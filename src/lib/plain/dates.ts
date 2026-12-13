// Dates and ages for reading: "Fri Dec 11" and "2 hours ago". The exact value always stays on hover (the component
// puts it in the title), and Detailed keeps the ISO date. Pure; times are read in New York, the market's clock.
import { ageWords } from "../display-text.ts";
import { DAY_WORD } from "./config.ts";

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Fri Dec 11" from "2026-12-11" (a calendar day: no time zone applies) or from a time in ms (read in New York). */
export function dayShort(at: string | number | null | undefined, nowMs?: number): string | null {
  let y: number, m: number, d: number;
  if (typeof at === "string") {
    const hit = /^(\d{4})-(\d{2})-(\d{2})/.exec(at.trim());
    if (hit && at.trim().length <= 10) [y, m, d] = [Number(hit[1]), Number(hit[2]), Number(hit[3])];
    else {
      const ms = Date.parse(at);
      if (!Number.isFinite(ms)) return null;
      return dayShort(ms, nowMs);
    }
  } else if (typeof at === "number" && Number.isFinite(at)) {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(at));
    const hit = /^(\d{4})-(\d{2})-(\d{2})$/.exec(parts);
    if (!hit) return null;
    [y, m, d] = [Number(hit[1]), Number(hit[2]), Number(hit[3])];
  } else return null;
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const base = `${DOW[dow]} ${MON[m - 1]} ${d}`;
  // A day more than 300 days from now names its year, so "Fri Dec 11" is never read as this December.
  return nowMs != null && Number.isFinite(nowMs) && Math.abs(nowMs - Date.UTC(y, m - 1, d)) > 300 * 86_400_000 ? `${base}, ${y}` : base;
}

/** "just now", "5 minutes ago", "2 hours ago", "3 days ago"; null when the time is unknown. */
export function agoWords(at: number | null | undefined, now: number): string | null {
  if (typeof at !== "number" || !Number.isFinite(at)) return null;
  if (now - at < 45_000) return "just now";
  // The age itself is the site's one shared formatter (display-text.ts ageWords), so every tab counts the same way.
  return `${ageWords(at, now)} ago`;
}

/** Every ISO date inside a sentence, written short. For sentences a builder function already made. */
export function shortDatesIn(text: string, nowMs?: number): string {
  return text.replace(/\b(\d{4}-\d{2}-\d{2})\b(?![-\dT])/g, (iso, _a, at: number) => {
    // An id such as "2026-12-08-picks-bets-forward" keeps its spelling.
    if (text[at + iso.length] === "-" || text[at - 1] === "-") return iso;
    return dayShort(iso, nowMs) ?? iso;
  });
}

/** "10 sessions" → "10 trading days", "63-session high" → "63-trading-day high". Visible text only. */
export function dayWords(text: string): string {
  if (DAY_WORD === "session") return text;
  return text
    .replace(/(\d+)-session\b/g, "$1-trading-day")
    .replace(/\b([Ss])essions\b/g, (_m, c: string) => (c === "S" ? "Trading days" : "trading days"))
    .replace(/\b([Ss])ession\b(?!-)/g, (_m, c: string) => (c === "S" ? "Trading day" : "trading day"));
}

/** How many trading days in everyday time: "about 2 weeks", "about 3 months". Null under 5. */
export function tradingDaysAbout(n: number | null | undefined): string | null {
  if (typeof n !== "number" || !Number.isFinite(n) || n < 5) return null;
  if (n < 21) { const w = Math.round(n / 5); return `about ${w} week${w === 1 ? "" : "s"}`; }
  if (n < 252) { const mo = Math.round(n / 21); return `about ${mo} month${mo === 1 ? "" : "s"}`; }
  const yr = Math.round((n / 252) * 10) / 10;
  return `about ${yr} year${yr === 1 ? "" : "s"}`;
}

export type ReadNumber = { text: string; exact: string };
/** A figure rounded for reading, with the exact one kept for the hover. Never changes which number is meant. */
export function readNumber(n: number | null | undefined, unit = ""): ReadNumber | null {
  if (typeof n !== "number" || !Number.isFinite(n)) return null;
  const a = Math.abs(n);
  const sign = n < 0 ? "−" : "";
  const exact = `${n.toLocaleString("en-US", { maximumFractionDigits: 6 })}${unit}`;
  let body: string;
  if (a >= 1e12) body = `${(a / 1e12).toFixed(1)} trillion`;
  else if (a >= 1e9) body = `${(a / 1e9).toFixed(1)} billion`;
  else if (a >= 1e6) body = `${(a / 1e6).toFixed(1)} million`;
  else if (a >= 10_000) body = `${Math.round(a / 1000).toLocaleString("en-US")},000`;
  else if (a >= 100) body = Math.round(a).toLocaleString("en-US");
  else if (a >= 10) body = (Math.round(a * 10) / 10).toString();
  else body = (Math.round(a * 100) / 100).toString();
  return { text: `${sign}${body.replace(/\.0(?= |$)/, "")}${unit}`, exact };
}

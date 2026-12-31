// kpm158: the second reading of a coin question. It cuts the text into words and works backwards: it takes the closing time the
// exchange gives, writes it as a New York day and hour, and asks whether the text says exactly those. It shares nothing with
// read-a.ts. Pure.
import type { CoinQuestion, CoinRead } from "./question.ts";

type Word = { w: string; n: number | null };
const words = (s: string): Word[] => (s.toLowerCase().match(/\d[\d,]*(?:\.\d+)?|[a-z]+(?:_[a-z]+)?|[<>]/g) ?? []).map((w) => ({ w, n: /^\d/.test(w) ? Number(w.replace(/,/g, "")) : null }));
/** Where a run of words (numbers as numbers) begins; -1 when it is not there. */
function find(ws: Word[], run: Array<string | number>, from = 0): number {
  for (let i = from; i + run.length <= ws.length; i++) if (run.every((r, k) => (typeof r === "number" ? ws[i + k].n === r : ws[i + k].w === r))) return i;
  return -1;
}
const has = (ws: Word[], ...run: Array<string | number>) => find(ws, run) >= 0;
const MOVES = ["hit", "hits", "ever", "reach", "reaches", "touch", "touches", "any", "cross", "starting", "until", "twap", "first", "highest", "lowest", "high", "low", "exceed"];

export function readB(q: CoinQuestion): CoinRead | null {
  const event = words(q.event), rule = words(q.rule ?? ""), out = words(q.outcome), close = new Date(q.closes ?? "");
  if (!rule.length || Number.isNaN(close.getTime())) return null;
  if ([...event, ...rule].some((x) => MOVES.includes(x.w))) return null;
  const names = { BTC: ["bitcoin", "btc", "brti", "btcusd_rti"], ETH: ["ethereum", "ether", "eth", "erti", "ethusd_rti"] } as const;
  const seen = (["BTC", "ETH"] as const).filter((c) => event.some((x) => (names[c] as readonly string[]).includes(x.w)));
  if (seen.length !== 1 || !rule.some((x) => (names[seen[0]] as readonly string[]).includes(x.w))) return null;
  const coin = seen[0], other = names[coin === "BTC" ? "ETH" : "BTC"] as readonly string[];
  if (rule.some((x) => other.includes(x.w)) || rule.some((x) => /^(sol|xrp|doge|bnb|hype|shib)/.test(x.w))) return null;

  const local = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", ...o }).format(close);
  const day = Number(local({ day: "numeric" })), year = Number(local({ year: "numeric" })), long = local({ month: "long" }).toLowerCase(), short = local({ month: "short" }).toLowerCase();
  const [h12, half] = local({ hour: "numeric", hour12: true }).toLowerCase().split(/\s/), hour = Number(h12), minute = Number(local({ minute: "numeric" }));
  const dated = (ws: Word[], withYear: boolean) => [long, short, ...(short === "sep" ? ["sept"] : [])].some((m) => has(ws, m, day, ...(withYear ? [year] : [])));
  const numbers = out.filter((x) => x.n !== null).map((x) => x.n as number), sign = out.map((x) => x.w), end = close.getTime();
  const cents = (a: number, b: number) => Math.abs(a - b) < Math.max(0.011, b * 1e-6);

  if (q.venue === "kalshi") {
    const at = minute ? [hour, minute, half] : [hour, half];
    if (minute ? !q.rule!.toLowerCase().includes(`${hour}:${String(minute).padStart(2, "0")} ${half}`) : !has(rule, "before", ...at)) return null;
    if (!has(rule, "cf", "benchmarks") || !(has(rule, "sixty", "seconds") || has(rule, 60, "seconds") || has(rule, 60, "second")) || !rule.some((x) => x.w === "average") || !dated(rule, true) || !dated(event, true)) return null;
    // The level: the numbers right after the one word of comparison.
    const spots = ["above", "below", "between"].map((w) => ({ w, i: rule.findIndex((x) => x.w === w) })).filter((x) => x.i >= 0);
    if (spots.length !== 1) return null;
    const { w, i } = spots[0], a = rule[i + 1]?.n ?? null, third = rule[i + 2], b = w === "between" ? (third?.n ?? (third?.w === "and" ? rule[i + 3]?.n : null) ?? null) : null;
    if (a === null) return null;
    if (w === "between") return b !== null && numbers.length === 2 && cents(numbers[0], a) && cents(numbers[1], b) && b > a ? { coin, lo: a, hi: b, end, source: "cf" } : null;
    if (numbers.length !== 1 || !cents(numbers[0], a) || !sign.includes(w)) return null;
    return w === "above" ? { coin, lo: a, hi: null, end, source: "cf" } : { coin, lo: null, hi: a, end, source: "cf" };
  }
  if (q.venue !== "polymarket") return null;
  const pair = coin === "BTC" ? "btc" : "eth";
  if (!has(rule, "binance", 1, "minute", "candle") || !has(rule, pair, "usdt") || !has(rule, "close", "price") || hour !== 12 || half !== "pm" || minute !== 0 || !has(rule, "noon") || !dated(event, false) || !has(rule, "date", "specified")) return null;
  const higher = has(rule, "higher", "than") || has(rule, "price", "above"), titleAbove = event.some((x) => x.w === "above");
  if (numbers.length !== out.filter((x) => x.w !== "<" && x.w !== ">").length) return null;
  if (higher && titleAbove && numbers.length === 1 && out.length === 1) return { coin, lo: numbers[0], hi: null, end, source: "binance" };
  if (higher || titleAbove || !event.some((x) => x.w === "price")) return null;
  if (numbers.length === 2 && out.length === 2 && numbers[1] > numbers[0]) return { coin, lo: numbers[0], hi: numbers[1], end, source: "binance" };
  if (numbers.length !== 1 || out.length !== 2) return null;
  return sign[0] === ">" ? { coin, lo: numbers[0], hi: null, end, source: "binance" } : { coin, lo: null, hi: numbers[0], end, source: "binance" };
}

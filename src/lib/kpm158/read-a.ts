// kpm158: the first reading of a coin question: patterns over the whole sentence, the time worked out from the words. It
// shares nothing with read-b.ts. Pure.
import type { CoinNot, CoinQuestion, CoinRead } from "./question.ts";

const N = String.raw`\$?\s?(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)`;
const num = (s: string) => Number(s.replace(/,/g, ""));
const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
const DATE = String.raw`(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? (\d{1,2})(?:, (\d{4}))?`;

/** The moment of a clock time in New York. */
function newYork(y: number, mo: number, d: number, h: number, mi: number): number | null {
  for (const off of [4, 5]) {
    const t = Date.UTC(y, mo, d, h + off, mi);
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", day: "numeric", hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(t).map((x) => [x.type, Number(x.value)]));
    if (p.day === d && p.hour % 24 === h && p.minute === mi) return t;
  }
  return null;
}
const clock = (h: string, mi: string | undefined, ap: string) => ({ h: (Number(h) % 12) + (/p/i.test(ap) ? 12 : 0), mi: Number(mi ?? 0) });

const LEFT: Array<[RegExp, string]> = [
  [/\bup or down\b/i, "up or down"],
  [/\bhit\b.*\bbefore \$?\d|\breach(?:es)? .*\bbefore (?:it |reaching)/i, "which is reached first"],
  [/\bhit\b|\bhow (?:high|low)\b|\bfall below\b|\brise above\b|\bcross\b|\bexceed\b|\breach(?:es)?\b|\ball[- ]time high\b|\bever\b|\bat any (?:time|point)\b|\bany (?:binance )?(?:1|one)[- ]minute candle\b|\bstarting\b/i, "touches at any time"],
];
const OTHER = /\b(solana|sol|xrp|ripple|doge|dogecoin|bnb|hype|hyperliquid|shiba|cardano|litecoin)\b/i;

export function readA(q: CoinQuestion): CoinRead | CoinNot {
  const event = q.event.replace(/\s+/g, " "), rule = (q.rule ?? "").replace(/\s+/g, " "), out = q.outcome.replace(/\s+/g, " ").trim();
  const btc = /\b(?:bitcoin|btc)\b/i.test(event), eth = /\b(?:ethereum|ether|eth)\b/i.test(event);
  if (OTHER.test(event)) return { left: "another coin" };
  if (btc === eth) return { unsure: "not one coin" };
  for (const [re, name] of LEFT) if (re.test(event) || re.test(rule)) return { left: name };
  if (!rule) return { unsure: "no rule stored" };
  if (/[€£¥₩₹]/.test(event + out + rule)) return { unsure: "not in dollars" };
  const coin = btc ? "BTC" : "ETH", close = Date.parse(q.closes ?? "");
  if (!Number.isFinite(close)) return { unsure: "no closing time" };
  const settled = (end: number | null, lo: number | null, hi: number | null, source: CoinRead["source"]): CoinRead | CoinNot => {
    if (end === null || Math.abs(end - close) > 15 * 60_000) return { unsure: "the settling time and the closing time differ" };
    if ((lo === null && hi === null) || (lo !== null && !(lo > 0)) || (hi !== null && !(hi > (lo ?? 0)))) return { unsure: "no clear level" };
    return { coin, lo, hi, end, source };
  };

  if (q.venue === "kalshi") {
    const index = coin === "BTC" ? /\b(?:BRTI|Bitcoin Real-Time Index)\b/ : /\b(?:ERTI|ETHUSD_RTI|Ether(?:eum)?(?:-Dollar)? Real-Time Index)\b/;
    if (!/CF Benchmarks/.test(rule) || !index.test(rule) || !/average\b.{0,60}\b(?:sixty|60) seconds?|\b60 second average\b/i.test(rule)) return { unsure: "the rule does not name the index over 60 seconds" };
    const at = rule.match(new RegExp(String.raw`(?:sixty seconds|60 seconds|60 second average)[^.]*? before (\d{1,2})(?::(\d{2}))? ?([ap]m) E[SD]?T\b`, "i"));
    const day = rule.match(new RegExp(String.raw`\bon ${DATE}`, "i"));
    if (!at || !day || !day[3]) return { unsure: "no settling minute in the rule" };
    const c = clock(at[1], at[2], at[3]), end = newYork(Number(day[3]), MONTHS.indexOf(day[1].toLowerCase()), Number(day[2]), c.h, c.mi);
    const two = rule.match(new RegExp(String.raw`\bis between ${N} ?(?:-|and|to) ?${N}`, "i")), up = rule.match(new RegExp(String.raw`\bis (?:strictly )?(?:above|greater than) ${N}`, "i")), down = rule.match(new RegExp(String.raw`\bis (?:strictly )?(?:below|less than) ${N}`, "i"));
    if ([two, up, down].filter(Boolean).length !== 1) return { unsure: "no clear level" };
    const lo = two ? num(two[1]) : up ? num(up[1]) : null, hi = two ? num(two[2]) : down ? num(down[1]) : null;
    // The outcome shown must say the same as the rule.
    const shown = [...out.matchAll(new RegExp(N, "g"))].map((m) => num(m[1])), same = (x: number, y: number) => Math.abs(x - y) <= 0.0002 * y;
    const ok = two ? shown.length === 2 && same(shown[0], lo!) && same(shown[1], hi!) : shown.length === 1 && same(shown[0], (lo ?? hi)!) && (up ? /\babove\b|\bor more\b/i.test(out) : /\bbelow\b|\bor less\b/i.test(out));
    return ok ? settled(end, lo, hi, "cf") : { unsure: "the outcome and the rule differ" };
  }

  if (q.venue === "polymarket") {
    const m = rule.match(/\bBinance 1[- ]minute candle for (?:Bitcoin |Ethereum )?\(?(BTC|ETH)\/?USDT\)? closing at (\d{1,2}):(\d{2}) in the ET timezone \((noon|midnight)\) on the date specified in the title/i);
    if (!m || m[1].toUpperCase() !== coin || !/\bfinal ["“”]?Close["“”]? price\b/i.test(rule)) return { unsure: "the rule does not name one Binance minute" };
    const day = event.match(new RegExp(String.raw`\bon ${DATE}\??$`, "i"));
    if (!day) return { unsure: "no single day in the title" };
    const mo = MONTHS.indexOf(day[1].toLowerCase()), y0 = new Date(close).getUTCFullYear();
    const ends = (day[3] ? [Number(day[3])] : [y0 - 1, y0, y0 + 1]).map((y) => newYork(y, mo, Number(day[2]), Number(m[2]), Number(m[3]))).filter((t): t is number => t !== null && Math.abs(t - close) <= 15 * 60_000);
    const end = ends[0] ?? null;
    const higher = /price (?:that is )?(?:higher than|above) the price specified/i.test(rule), byClose = /resolve according to the final/i.test(rule);
    const range = out.match(new RegExp(`^${N} ?[-–] ?${N}$`)), over = out.match(new RegExp(`^> ?${N}$`)), under = out.match(new RegExp(`^< ?${N}$`)), bare = out.match(new RegExp(`^${N}$`));
    if (higher && bare && /\babove\b/i.test(event)) return settled(end, num(bare[1]), null, "binance");
    if (byClose && !higher && range) return settled(end, num(range[1]), num(range[2]), "binance");
    if (byClose && !higher && over) return settled(end, num(over[1]), null, "binance");
    if (byClose && !higher && under) return settled(end, null, num(under[1]), "binance");
    return { unsure: "no clear level" };
  }
  return { unsure: "another exchange" };
}

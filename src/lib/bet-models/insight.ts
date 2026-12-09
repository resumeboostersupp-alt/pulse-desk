// "What's driving it", in plain words, for one bet with a reference: how the price moved in the last day and hour,
// how the reference moved since the day before, the two or three inputs that matter most, and headlines from the
// site's own news store that name the question's subject. Description only: a headline beside a move is not a cause,
// and the lines say "around the same time", never "because". Pure.
import type { Family, RefInput } from "./types.ts";

export type NewsLine = { title: string; url: string; source: string; at: string | null };
export type Insight = { lines: string[]; inputs: RefInput[]; news: NewsLine[] };

const STOP = new Set("will the and for with what when which who how above below between price high highest lowest temperature game match win wins winner beat over under than this that from into after before close closes yes no market markets question december january february march april may june july august september october november 2026 2027 city rate rates fed".split(" "));

/** The distinctive words of a question's title: names and rare words, lower-cased, at most four. */
export function keyWords(title: string): string[] {
  const words = (title ?? "").replace(/[^A-Za-z0-9' -]/g, " ").split(/\s+/).filter(Boolean);
  const out: string[] = [];
  for (const w of words) {
    const l = w.toLowerCase().replace(/'s$/, "");
    if (l.length < 4 || STOP.has(l) || /^\d+$/.test(l)) continue;
    // A capitalised word is a name; a long plain word is kept only when no name is.
    if (/^[A-Z]/.test(w) && !out.includes(l)) out.push(l);
  }
  return out.slice(0, 4);
}

const FAMILY_WORDS: Partial<Record<Family, RegExp>> = {
  fed: /\b(fed|fomc|powell|rate cut|rate hike|federal reserve)\b/i,
  econ: /\b(cpi|inflation|pce|consumer prices)\b/i,
};

/** Headlines of the last day that name the question's subject: a coin by its tag, the Fed or inflation by word, anything else by two of the title's names. */
export function newsFor(title: string, family: Family | null, news: Array<NewsLine & { coins?: string[] }>, max = 3): NewsLine[] {
  const coin = family === "crypto" ? (/\b(bitcoin|btc)\b/i.test(title) ? "BTC" : /\b(ethereum|ether|eth)\b/i.test(title) ? "ETH" : null) : null;
  const re = family ? FAMILY_WORDS[family] : undefined;
  const keys = keyWords(title);
  const hit = (n: NewsLine & { coins?: string[] }) => {
    if (coin) return (n.coins ?? []).includes(coin);
    if (re) return re.test(n.title);
    if (keys.length < 2) return false;
    const t = n.title.toLowerCase();
    return keys.filter((k) => t.includes(k)).length >= 2;
  };
  return news.filter(hit).slice(0, max).map((n) => ({ title: n.title, url: n.url, source: n.source, at: n.at }));
}

const pts = (x: number) => `${Math.abs(x * 100).toFixed(Math.abs(x) < 0.1 ? 1 : 0)} point${Math.abs(x * 100) === 1 ? "" : "s"}`;

export function insightFor(x: {
  title: string;
  family: Family | null;
  changeDay: number | null;
  changeHour: number | null;
  /** Today's reference and the last one written on an earlier day, when there is one. */
  p: number | null;
  prevP: number | null;
  prevDay: string | null;
  price: number | null;
  inputs: RefInput[];
  news: Array<NewsLine & { coins?: string[] }>;
}): Insight {
  const lines: string[] = [];
  if (x.changeDay != null && Math.abs(x.changeDay) >= 0.005) lines.push(`The price ${x.changeDay > 0 ? "rose" : "fell"} ${pts(x.changeDay)} in the last 24 hours${x.changeHour != null && Math.abs(x.changeHour) >= 0.01 ? `, ${pts(x.changeHour)} of it ${x.changeHour > 0 ? "up" : "down"} in the last hour` : ""}.`);
  else if (x.changeDay != null) lines.push("The price barely moved in the last 24 hours.");
  if (x.p != null && x.prevP != null && x.prevDay) {
    const d = x.p - x.prevP;
    lines.push(Math.abs(d) < 0.005 ? `The reference is where it was on ${x.prevDay}.` : `The reference ${d > 0 ? "rose" : "fell"} ${pts(d)} since ${x.prevDay}.`);
    if (x.changeDay != null && Math.abs(d) >= 0.02 && Math.abs(x.changeDay) >= 0.02 && Math.sign(d) !== Math.sign(x.changeDay)) lines.push("The price and the reference moved in opposite directions.");
  }
  if (x.p != null && x.price != null) lines.push(`Reference ${(x.p * 100).toFixed(0)}% against a price of ${(x.price * 100).toFixed(0)}¢.`);
  const news = newsFor(x.title, x.family, x.news);
  if (news.length) lines.push(`${news.length} headline${news.length === 1 ? "" : "s"} on this in the last day (listed below; around the same time, not a proven cause).`);
  return { lines, inputs: x.inputs.slice(0, 3), news };
}

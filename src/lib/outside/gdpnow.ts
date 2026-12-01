// Atlanta Fed GDPNow: the model's latest estimate of US real GDP growth for the current quarter, for questions on
// a quarter's GDP growth.
//
// Source choice: the Atlanta Fed's xlsx is about 11 MB and the repo has no xlsx reader, the GDPNow web page is a
// 2.4 MB script bundle with the figure rendered client-side, and FRED's graph CSV (series GDPNOW) timed out from
// this machine. The Atlanta Fed's own RSS feed (https://www.atlantafed.org/en/rss/GDPNow, ~16 KB, checked
// 2026-12-01) carries each update as an item whose description reads "The GDPNow model estimate for real GDP
// growth (seasonally adjusted annual rate) in the fourth quarter of 2026 is 3.1 percent on December 1, up from
// 2.9 percent on November 25." The model updates about once a week: the integrator should cache this for a few
// hours. One request per question.

import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";

const ID = "gdpnow";
const SOURCE = "Federal Reserve Bank of Atlanta (GDPNow)";
const PAGE = "https://www.atlantafed.org/research-and-data/data/gdpnow";
const FEED = "https://www.atlantafed.org/en/rss/GDPNow";
const ORDINALS = ["first", "second", "third", "fourth"];

export type GdpNow = {
  quarter: number; // 1-4
  year: number;
  value: number; // percent, annualised
  onDate: string; // "December 1"
  previous: number | null;
  previousDate: string | null;
  pubDate: string | null; // ISO
};

function decode(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/−/g, "-");
}

/** The newest GDPNow item in the feed, or null. */
export function parseGdpNowFeed(xml: string): GdpNow | null {
  if (typeof xml !== "string") return null;
  const items = xml.match(/<item>[\s\S]*?<\/item>/g);
  if (!items) return null;
  let best: GdpNow | null = null;
  let bestTime = -Infinity;
  for (const item of items) {
    const desc = decode(item.match(/<description>([\s\S]*?)<\/description>/)?.[1] ?? "");
    const m = desc.match(
      /GDPNow model estimate for real GDP growth \(seasonally adjusted annual rate\) in the (first|second|third|fourth) quarter of (\d{4}) is (-?\d+(?:\.\d+)?) percent on ([A-Z][a-z]+ \d{1,2})/,
    );
    if (!m) continue;
    const prev = desc.match(/(?:up|down|unchanged) from (-?\d+(?:\.\d+)?) percent on ([A-Z][a-z]+ \d{1,2})/);
    const pubRaw = item.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1]?.trim() ?? "";
    // "Tue, 01 Dec 2026 10:59:00 EST": Date.parse understands EST/EDT.
    const t = Date.parse(pubRaw);
    const g: GdpNow = {
      quarter: ORDINALS.indexOf(m[1]) + 1,
      year: Number(m[2]),
      value: Number(m[3]),
      onDate: m[4],
      previous: prev ? Number(prev[1]) : null,
      previousDate: prev ? prev[2] : null,
      pubDate: Number.isFinite(t) ? new Date(t).toISOString() : null,
    };
    const key = Number.isFinite(t) ? t : -1;
    if (best === null || key > bestTime) {
      best = g;
      bestTime = key;
    }
  }
  return best;
}

const NON_US =
  /\b(uk|u\.k\.|britain|british|england|scotland|euro ?zone|euro area|europe\w*|eu|canada|canadian|japan\w*|china|chinese|germany|german|australia\w*|new zealand|india|mexico|brazil|france|french|russia\w*|korea\w*|italy|spain|swiss|switzerland|sweden|norway|ireland|irish|israel|turkey|argentina|south africa|singapore|hong kong|taiwan|indonesia|nigeria|saudi|world|global)\b/i;
// A US state, city or region: GDPNow is for the whole country.
const US_PLACE =
  /\b(alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|georgia|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|new york|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|west virginia|wisconsin|wyoming|puerto rico|city|county|state|metro\w*|regional)\b/i;

/** The quarter a US real GDP growth question is about, or null. */
export function matchGdpQuestion(q: OutsideQuestion): { quarter: number; year: number } | null {
  const t = q.title;
  if (!/\bgdp\b|gross domestic product/i.test(t)) return null;
  if (NON_US.test(t) || US_PLACE.test(t)) return null;
  if (!/\b(growth|grow|grew|rate|annuali[sz]ed|saar|shrink|contract\w*|expand\w*|negative|positive)\b|%/i.test(`${t} ${q.outcomes.map((o) => o.label).join(" ")}`)) return null;
  if (/\bnominal\b|per capita|year[- ]over[- ]year|full[- ]year|annual (gdp|growth)|\bgdi\b|deflator|price index|revision|second estimate|third estimate|recession/i.test(t)) return null;
  if (/\bgdpnow\b/i.test(t)) return null; // questions about the model's own number need a dated reading, not this
  if (NON_US.test(q.rules) && !/\b(u\.s\.|united states|bea|bureau of economic analysis)\b/i.test(q.rules)) return null;
  const text = `${t} ${q.rules.slice(0, 300)}`;
  let m = text.match(/\bq([1-4])\s*'?(\d{4}|\d{2})\b/i);
  if (m) return { quarter: Number(m[1]), year: m[2].length === 2 ? 2000 + Number(m[2]) : Number(m[2]) };
  m = text.match(/\b([1-4])q\s*'?(\d{4}|\d{2})\b/i);
  if (m) return { quarter: Number(m[1]), year: m[2].length === 2 ? 2000 + Number(m[2]) : Number(m[2]) };
  m = text.match(/\b(first|second|third|fourth)[- ]quarter(?: of)?,? (\d{4})\b/i);
  if (m) return { quarter: ORDINALS.indexOf(m[1].toLowerCase()) + 1, year: Number(m[2]) };
  m = text.match(/\b(\d{4})\s*q([1-4])\b/i);
  if (m) return { quarter: Number(m[2]), year: Number(m[1]) };
  return null;
}

export type Threshold =
  | { op: ">" | ">=" | "<" | "<="; x: number }
  | { op: "range"; lo: number; hi: number };

export function parseThreshold(label: string): Threshold | null {
  const l = label.toLowerCase().replace(/−/g, "-");
  const nums = [...l.matchAll(/(-?\d+(?:\.\d+)?)\s*%/g)].map((m) => Number(m[1]));
  if (nums.length === 2 && /\b(to|and|through)\b|–|%\s*-\s*-?\d/.test(l)) {
    return { op: "range", lo: Math.min(nums[0], nums[1]), hi: Math.max(nums[0], nums[1]) };
  }
  if (nums.length !== 1) return null;
  const x = nums[0];
  if (/\b(at least|or (more|higher|above))\b|≥|>=/.test(l)) return { op: ">=", x };
  if (/\b(at most|or (less|lower|below))\b|≤|<=/.test(l)) return { op: "<=", x };
  if (/\b(above|over|more than|greater than|higher than|exceed\w*)\b|>/.test(l)) return { op: ">", x };
  if (/\b(below|under|less than|lower than)\b|</.test(l)) return { op: "<", x };
  return null;
}

export function meets(v: number, t: Threshold): boolean {
  const r = Math.round(v * 10 + 1e-9) / 10;
  const e = 1e-9;
  switch (t.op) {
    case ">": return r > t.x + e;
    case ">=": return r >= t.x - e;
    case "<": return r < t.x - e;
    case "<=": return r <= t.x + e;
    case "range": return r >= t.lo - e && r <= t.hi + e;
  }
}

export function buildGdpReads(q: OutsideQuestion, want: { quarter: number; year: number }, g: GdpNow, now: number): OutsideRead[] {
  if (g.quarter !== want.quarter || g.year !== want.year) return [];
  const inside = q.outcomes
    .map((o) => ({ label: o.label, t: parseThreshold(o.label) }))
    .filter((o): o is { label: string; t: Threshold } => o.t !== null && meets(g.value, o.t))
    .map((o) => `"${o.label}"`);
  const change =
    g.previous !== null && g.previousDate
      ? ` (${g.value > g.previous ? "up" : g.value < g.previous ? "down" : "unchanged"} from ${g.previous}% on ${g.previousDate})`
      : "";
  return [
    {
      id: ID,
      source: SOURCE,
      url: PAGE,
      label: `GDPNow model estimate of Q${g.quarter} ${g.year} US real GDP growth`,
      value: `${g.value}% at an annual rate, as of ${g.onDate}${change}`,
      detail:
        `GDPNow is the Atlanta Fed's running model estimate of growth before the government publishes it; "annual rate" means the quarter's growth scaled up to a full year, the way the official figure is reported. ` +
        (inside.length ? `That figure falls in ${inside.join(", ")}. ` : "") +
        `It is a model, not a forecast by Fed staff or the official figure: even its final estimates have typically missed the first official figure by around a percentage point (the Atlanta Fed publishes its track record on the page), and it misses by more earlier in the quarter.`,
      asOf: g.pubDate ?? new Date(now).toISOString(),
    },
  ];
}

export const readGdpNow: OutsideReader = async (question, now) => {
  try {
    const want = matchGdpQuestion(question);
    if (!want) return [];
    const res = await fetch(FEED, {
      headers: { "User-Agent": "PulseDesk/1.0", Accept: "application/rss+xml, application/xml, text/xml" },
      signal: AbortSignal.timeout(8000),
    });
    if (res.status !== 200) return [];
    const g = parseGdpNowFeed(await res.text());
    if (!g) return [];
    return buildGdpReads(question, want, g, now);
  } catch {
    return [];
  }
};

export default readGdpNow;

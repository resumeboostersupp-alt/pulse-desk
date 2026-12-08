// Box Office Mojo's yearly charts (boxofficemojo.com, public HTML tables, no key): the domestic chart by calendar-year
// gross, which Polymarket's "highest grossing movie in <year>" questions name in their rules, and the worldwide chart.
// For "highest grossing" questions it says which film leads now and by how much, and which of the question's films
// are not on the chart yet. For "total domestic gross by <date>" questions it gives the film's domestic total so far.
// Context only: a total so far is not a forecast of the final figure, and films still to open are not on the chart.
// Opening-weekend questions are left alone: no key-less table of opening weekends was found that a script may read.

import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";

const HEADERS = { "User-Agent": "PulseDesk/1.0", Accept: "text/html" };

export type Board = "domestic-calendar" | "domestic-total" | "worldwide";

export type LeaderQuestion = { kind: "leader"; year: number; board: Board; place: number };
export type GrossQuestion = { kind: "film-gross"; year: number; film: string };
export type BoxQuestion = LeaderQuestion | GrossQuestion;

const OTHER = /opening|weekend|\bweek\b|rotten|tomatoes|\bscore\b|searched|google|oscar|golden globe|award|nominat|trailer|imdb|letterboxd|streaming|netflix|\bcast\b|characters?\b|budget/i;

/**
 * Whether a question settles on a Box Office Mojo yearly chart (leader questions) or on a film's domestic total
 * (gross-by-date questions). Strict: the title asks for the highest-grossing film of a year, or a named film's
 * total domestic gross; opening-weekend, review-score and award questions do not match.
 */
export function matchBoxQuestion(q: Pick<OutsideQuestion, "title" | "rules">): BoxQuestion | null {
  const title = q.title ?? "";
  const rules = q.rules ?? "";
  if (OTHER.test(title)) return null;
  const leader = title.match(/^(?:(#\s?[123]|second|2nd|third|3rd)\s+)?highest[- ]grossing (?:movie|film) (?:of |in )?(20\d\d)\b/i);
  if (leader) {
    if (!/boxofficemojo\.com/i.test(rules)) return null;
    const word = (leader[1] ?? "").toLowerCase().replace(/\s/g, "");
    const place = /2|second/.test(word) ? 2 : /3|third/.test(word) ? 3 : 1;
    const worldwide = /worldwide|\/year\/world\//i.test(rules);
    const domestic = /domestic|\/year\/20\d\d/i.test(rules);
    if (worldwide === domestic) return null;
    const board: Board = worldwide ? "worldwide" : /calendargrosses|calendar gross/i.test(rules) ? "domestic-calendar" : "domestic-total";
    return { kind: "leader", year: Number(leader[2]), board, place };
  }
  const gross = title.match(/^["“](.+?)["”]\s+(?:total\s+)?domestic (?:box office\s+)?gross by (?:dec(?:ember)?\.? 31)\??/i);
  if (gross) {
    if (!/domestic/i.test(rules) || /worldwide|international/i.test(rules.slice(0, 300))) return null;
    const year = Number(rules.match(/december 31,? (20\d\d)/i)?.[1] ?? NaN);
    if (!Number.isFinite(year)) return null;
    return { kind: "film-gross", year, film: gross[1] };
  }
  return null;
}

export type FilmRow = { rank: number; title: string; gross: number | null; total: number | null; worldwide: number | null; released: string; href: string };

const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const money = (s: string): number | null => {
  const m = s.match(/^\$([\d,]+)$/);
  return m ? Number(m[1].replace(/,/g, "")) : null;
};

/** The rows of a Box Office Mojo yearly table (domestic or worldwide), in the page's order. */
export function parseMojoTable(html: string): FilmRow[] {
  const rows = html.match(/<tr[\s\S]*?<\/tr>/g) ?? [];
  const first = rows[0];
  if (!first) return [];
  const head = (first.match(/<th[\s\S]*?<\/th>/g) ?? []).map((h) => h.match(/title="([^"]+)"/)?.[1] ?? text(h));
  const col = (name: string) => head.findIndex((h) => h.toLowerCase() === name.toLowerCase());
  const iTitle = Math.max(col("Release"), col("Release Group"));
  const iGross = col("Gross");
  const iTotal = col("Total Gross");
  const iWorld = col("Worldwide");
  const iDate = col("Release Date");
  const iRank = col("Rank");
  if (iTitle < 0 || iRank < 0 || (iGross < 0 && iWorld < 0)) return [];
  const out: FilmRow[] = [];
  for (const row of rows.slice(1)) {
    const cells = row.match(/<td[\s\S]*?<\/td>/g) ?? [];
    if (cells.length < head.length) continue;
    const rank = Number(text(cells[iRank]));
    const title = text(cells[iTitle]);
    if (!Number.isFinite(rank) || !title) continue;
    out.push({
      rank,
      title,
      gross: iGross >= 0 ? money(text(cells[iGross])) : null,
      total: iTotal >= 0 ? money(text(cells[iTotal])) : null,
      worldwide: iWorld >= 0 ? money(text(cells[iWorld])) : null,
      released: iDate >= 0 ? text(cells[iDate]) : "",
      href: cells[iTitle].match(/href="(\/(?:release|releasegroup)\/[a-z0-9]+\/)/)?.[1] ?? "",
    });
  }
  return out;
}

/** A film title in a form two spellings of it share: lower case, no punctuation, no leading "the". */
export function filmKey(s: string): string {
  return (s ?? "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/^the /, "");
}

/** Dollar ranges as the questions write them: "300-320M", "<300M", "400M+", "8m-10m". Amounts in dollars. */
export function parseMoneyRange(label: string): { lo: number; hi: number } | null {
  const s = (label ?? "").replace(/\s/g, "").replace(/[–—]/g, "-").replace(/\$/g, "").toLowerCase();
  const unit = (u: string | undefined) => (u === "b" ? 1e9 : 1e6);
  let m = s.match(/^<(\d+(?:\.\d+)?)([mb])$/);
  if (m) return { lo: 0, hi: Number(m[1]) * unit(m[2]) };
  m = s.match(/^(\d+(?:\.\d+)?)([mb])\+$/);
  if (m) return { lo: Number(m[1]) * unit(m[2]), hi: Infinity };
  m = s.match(/^(\d+(?:\.\d+)?)([mb])?-(\d+(?:\.\d+)?)([mb])$/);
  if (m) return { lo: Number(m[1]) * unit(m[2] ?? m[4]), hi: Number(m[3]) * unit(m[4]) };
  return null;
}

const usd = (x: number) => (x >= 1e9 ? `$${(x / 1e9).toFixed(2)} billion` : `$${(x / 1e6).toFixed(1)} million`);

export function pageUrl(board: Board, year: number): string {
  if (board === "worldwide") return `https://www.boxofficemojo.com/year/world/${year}/`;
  if (board === "domestic-calendar") return `https://www.boxofficemojo.com/year/${year}/?grossesOption=calendarGrosses`;
  return `https://www.boxofficemojo.com/year/${year}/`;
}

const figureOf = (board: Board, r: FilmRow) => (board === "worldwide" ? r.worldwide : board === "domestic-calendar" ? r.gross : (r.total ?? r.gross));

/** The read for a matched question and the chart's rows. Pure. */
export function buildBoxRead(question: OutsideQuestion, match: BoxQuestion, rows: FilmRow[], now: number): OutsideRead | null {
  if (rows.length < 10) return null;
  const asOf = new Date(now).toISOString();
  const lag = " Box Office Mojo updates a day or two behind, and the figure is a total so far, not a forecast.";
  if (match.kind === "leader") {
    const board = match.board;
    // The calendar-year page also lists films released in an earlier year that still earned in this one; their "Total
    // Gross" includes the earlier year's takings (on 2026-12-02, Zootopia 2: $428.1M total, $90.2M in 2026). A
    // total-gross question ranks only this year's releases, which on that page are the rows whose total equals their
    // calendar-year gross.
    const ranked = rows
      .filter((r) => figureOf(board, r) != null && (board !== "domestic-total" || r.gross == null || r.total == null || r.total <= r.gross))
      .sort((a, b) => figureOf(board, b)! - figureOf(board, a)!);
    if (ranked.length < match.place + 1) return null;
    const holder = ranked[match.place - 1];
    const next = ranked[match.place];
    const prev = match.place > 1 ? ranked[match.place - 2] : null;
    // The question's outcomes that are films: those on the chart and those not on it yet.
    const keys = new Map(rows.map((r, i) => [filmKey(r.title), i]));
    const named = (question.outcomes ?? []).map((o) => o.label).filter((l) => l && !/^(other|yes|no|movie [a-z]|film [a-z])$/i.test(l.trim()));
    const missing = named.filter((l) => !keys.has(filmKey(l)));
    const likely = (question.outcomes ?? []).filter((o) => o.price != null && o.price >= 0.02).map((o) => o.label);
    const missingLikely = missing.filter((l) => likely.includes(l));
    const what = board === "worldwide" ? "worldwide gross" : board === "domestic-calendar" ? "domestic (US and Canada) gross earned in the calendar year" : "domestic (US and Canada) total gross";
    const placeWord = match.place === 1 ? "Highest" : match.place === 2 ? "Second-highest" : "Third-highest";
    const top = ranked.slice(0, 4).map((r, i) => `${i + 1}. ${r.title} ${usd(figureOf(board, r)!)}`).join("; ");
    return {
      id: "boxofficemojo-year",
      source: "Box Office Mojo",
      url: pageUrl(board, match.year),
      label: `${placeWord} ${match.year} ${board === "worldwide" ? "worldwide" : "domestic"} gross so far`,
      value: `${holder.title}, ${usd(figureOf(board, holder)!)}; ${usd(figureOf(board, holder)! - figureOf(board, next)!)} ahead of ${next.title}${prev ? ` and ${usd(figureOf(board, prev)! - figureOf(board, holder)!)} behind ${prev.title}` : ""}`,
      detail:
        `Ranked by ${what}: ${top}.` +
        (missingLikely.length
          ? ` Not on the chart's top 200, so not yet released or not yet reported: ${missingLikely.join(", ")}. A film still to open can pass the leader only if it earns the gap before the year ends.`
          : "") +
        lag,
      asOf,
    };
  }
  const row = rows.find((r) => filmKey(r.title) === filmKey(match.film));
  if (!row) return null;
  const total = row.total ?? row.gross;
  if (total == null) return null;
  const ranges = (question.outcomes ?? []).map((o) => ({ label: o.label, r: parseMoneyRange(o.label) })).filter((x): x is { label: string; r: { lo: number; hi: number } } => x.r != null);
  const now_ = ranges.find((x) => total >= x.r.lo && total < x.r.hi);
  return {
    id: "boxofficemojo-film",
    source: "Box Office Mojo",
    url: row.href ? `https://www.boxofficemojo.com${row.href}` : pageUrl("domestic-total", match.year),
    label: `${row.title}: domestic (US and Canada) gross so far`,
    value: `${usd(total)}${row.released ? ` since it opened (${row.released})` : ""}`,
    detail:
      (now_ ? `That is in the "${now_.label}" range today; the question counts takings through December 31, so the total can only rise from here. ` : "The total can only rise from here. ") +
      `The question settles on The Numbers' figure, which can differ slightly from Box Office Mojo's.` +
      lag,
    asOf,
  };
}

// One page serves every question on the same chart; it is kept for 30 minutes.
const CACHE = new Map<string, { at: number; rows: FilmRow[] }>();
const CACHE_MS = 30 * 60_000;

async function fetchRows(url: string, now: number): Promise<FilmRow[]> {
  const hit = CACHE.get(url);
  if (hit && now - hit.at < CACHE_MS) return hit.rows;
  try {
    const res = await politeFetch(url, { headers: HEADERS, signal: AbortSignal.timeout(8000) });
    if (res.status !== 200) return [];
    const rows = parseMojoTable(await res.text());
    if (rows.length) CACHE.set(url, { at: now, rows });
    return rows;
  } catch {
    return [];
  }
}

export const boxOfficeReader: OutsideReader = async (question, now) => {
  try {
    const match = matchBoxQuestion(question);
    if (!match) return [];
    // A film's total is on the domestic chart of the year it opened; a December 31 question is about that year.
    const url = match.kind === "leader" ? pageUrl(match.board === "domestic-total" ? "domestic-calendar" : match.board, match.year) : pageUrl("domestic-calendar", match.year);
    const read = buildBoxRead(question, match, await fetchRows(url, now), now);
    return read ? [read] : [];
  } catch {
    return [];
  }
};

export default boxOfficeReader;

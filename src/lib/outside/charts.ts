// Music charts for "#1 / #2 song" questions, read from public pages with no key:
//  - kworb.net's copy of Spotify's daily charts (global and US), whose "7Day" column is each song's streams over the
//    last seven charted days. Polymarket's weekly Spotify questions settle on Spotify's own weekly chart (Friday to
//    Thursday); the latest seven days are the closest public reading of that race while the week runs.
//  - Billboard's own chart pages (Hot 100 and Billboard 200): the latest published chart, the one before the week a
//    question settles on.
// It says who holds the place the question asks about now and by how much, and where the question's named songs
// stand. Context only: the current chart is not the chart the question settles on, and seasonal songs move fast.
// Year-end ("Wrapped") questions are left alone: Spotify's yearly ranking is not a sum of these public charts.

import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";

const HEADERS = { "User-Agent": "PulseDesk/1.0", Accept: "text/html" };

export type ChartKind = "spotify-global" | "spotify-us" | "hot-100" | "billboard-200";
export type ChartQuestion = { chart: ChartKind; place: number };

/**
 * Whether a question settles on one place of a weekly chart this reader can see: Spotify's weekly top songs
 * (global or US) or Billboard's Hot 100 or Billboard 200 for a named week. Strict: year-end, artist, album-release
 * and "any #1 this year" questions do not match.
 */
export function matchChartQuestion(q: Pick<OutsideQuestion, "title" | "rules">): ChartQuestion | null {
  const title = q.title ?? "";
  const rules = q.rules ?? "";
  if (/\b20\d\d\s*\??$|wrapped|\bartists?\b|\bthis year\b|\bmost weeks\b|\bdebut\b|\brelease\b/i.test(title)) return null;
  const placeOf = (s: string | undefined) => (s === "2" ? 2 : s === "3" ? 3 : 1);
  let m = title.match(/^(?:#\s?([123])|top)\s+spotify song(?: in the (us|u\.s\.))? this week\b/i);
  if (m) {
    if (!/spotify/i.test(rules) || !/\bweek\b/i.test(rules)) return null;
    const us = !!m[2] || /\bin the u\.?s\.?\b/i.test(title);
    if (us !== /weekly top songs - usa|in the u\.s\.|in the us\b/i.test(rules)) return null;
    return { chart: us ? "spotify-us" : "spotify-global", place: placeOf(m[1]) };
  }
  m = title.match(/^billboard hot 100 #\s?([123]) song week of [a-z]+ \d{1,2}\b/i);
  if (m) return /billboard\.com\/charts\/hot-100|billboard hot 100/i.test(rules) ? { chart: "hot-100", place: placeOf(m[1]) } : null;
  m = title.match(/^billboard 200 #\s?([123]) album week of [a-z]+ \d{1,2}\b/i);
  if (m) return /billboard\.com\/charts\/billboard-200|billboard 200/i.test(rules) ? { chart: "billboard-200", place: placeOf(m[1]) } : null;
  return null;
}

export type ChartRow = { rank: number; title: string; artist: string; /** Streams over the last 7 days (Spotify only). */ week: number | null; daily: number | null };
export type Chart = { rows: ChartRow[]; /** "2026/11/29" for kworb, "Week of December 5, 2026" for Billboard. */ dated: string };

const decode = (s: string) =>
  s
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&#0?39;|&apos;|&#8217;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const count = (s: string) => {
  const n = Number(decode(s).replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
};

/** A kworb.net Spotify daily chart page. */
export function parseKworb(html: string): Chart | null {
  const dated = html.match(/\b(20\d\d\/\d\d\/\d\d)\b/)?.[1] ?? "";
  const rows = html.match(/<tr[\s\S]*?<\/tr>/g) ?? [];
  const first = rows[0];
  if (!first) return null;
  const head = (first.match(/<th[\s\S]*?<\/th>/g) ?? []).map(decode);
  const iPos = head.indexOf("Pos");
  const iSong = head.indexOf("Artist and Title");
  const iStreams = head.indexOf("Streams");
  const iWeek = head.indexOf("7Day");
  if (iPos < 0 || iSong < 0 || iWeek < 0) return null;
  const out: ChartRow[] = [];
  for (const row of rows.slice(1)) {
    const cells = row.match(/<td[\s\S]*?<\/td>/g) ?? [];
    if (cells.length < head.length) continue;
    const rank = count(cells[iPos]);
    const song = cells[iSong];
    const track = song.match(/<a href="[^"]*track\/[^"]*">([\s\S]*?)<\/a>/);
    if (rank == null || !track) continue;
    const before = song.slice(0, song.indexOf(track[0]));
    const artist = decode(before).replace(/\s*-\s*$/, "");
    const after = decode(song.slice(song.indexOf(track[0]) + track[0].length));
    out.push({ rank, title: decode(track[1]) + (after ? ` ${after}` : ""), artist, week: count(cells[iWeek]), daily: iStreams >= 0 ? count(cells[iStreams]) : null });
  }
  return out.length ? { rows: out, dated } : null;
}

/** A billboard.com chart page (Hot 100 or Billboard 200). */
export function parseBillboard(html: string): Chart | null {
  const dated = html.match(/Week of [A-Z][a-z]+ \d{1,2}, 20\d\d/)?.[0] ?? "";
  const parts = html.split("o-chart-results-list-row-container").slice(1);
  const out: ChartRow[] = [];
  for (const p of parts) {
    const rank = Number(p.match(/<span class="[^"]*\bc-label\b[^"]*"[^>]*>\s*(\d{1,3})\s*<\/span>/)?.[1] ?? NaN);
    const title = p.match(/<h3[^>]*id="title-of-a-story"[^>]*>([\s\S]*?)<\/h3>/)?.[1];
    const artist = p.match(/<span class="[^"]*\bc-label\b[^"]*\ba-no-trucate\b[^"]*"[^>]*>([\s\S]*?)<\/span>/)?.[1];
    if (!Number.isFinite(rank) || title == null) continue;
    out.push({ rank, title: decode(title), artist: decode(artist ?? ""), week: null, daily: null });
  }
  return out.length >= 10 ? { rows: out, dated } : null;
}

/** A song or album title in a form two spellings share: lower case, no brackets, no "feat.", no punctuation. */
export function songKey(s: string): string {
  return (s ?? "")
    .toLowerCase()
    .replace(/[([].*?[)\]]/g, " ")
    .replace(/\b(feat|ft|with|w)\b\.?.*$/, " ")
    .replace(/&/g, " and ")
    .replace(/[’'`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** An outcome label "Song - Artist" (hyphen or dash) split in two; null when it has no artist part. */
export function splitLabel(label: string): { title: string; artist: string } | null {
  const m = (label ?? "").match(/^(.*\S)\s+[-–—]\s+(\S.*)$/);
  return m ? { title: m[1], artist: m[2] } : null;
}

/** Lower case, accents and punctuation gone, for comparing artist names: "ADÉLA" and "Adela" agree. */
const plain = (s: string) => (s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();

/**
 * The chart row an outcome label names: the same title, and the label's first-named artist among the row's artists
 * or the artists the row's title credits ("w/ Tame Impala, SZA"), or the row's first artist among the label's.
 */
export function findRow(rows: ChartRow[], label: string): ChartRow | null {
  const parts = splitLabel(label);
  if (!parts) return null;
  const first = plain(parts.artist.split(/\s*(?:,|&|\bx\b|\band\b|\bwith\b|\bfeat\.?|\bft\.?)\s*/i)[0] ?? "");
  const all = plain(parts.artist);
  if (!first) return null;
  const hits = rows.filter((r) => {
    if (songKey(r.title) !== songKey(parts.title)) return false;
    const credited = ` ${plain(r.artist)} ${plain(r.title)} `;
    const lead = plain(r.artist.split(/\s*(?:,|&)\s*/)[0] ?? "");
    return credited.includes(` ${first} `) || (lead !== "" && ` ${all} `.includes(` ${lead} `));
  });
  return hits.length === 1 ? hits[0] : null;
}

const millions = (x: number) => `${(x / 1e6).toFixed(2)} million`;
/** A gap as a share of a total; a gap under 0.05% is given in streams, since "0.0%" would read as a tie. */
const share = (gap: number, of: number) => (of > 0 && gap / of >= 0.0005 ? `${((gap / of) * 100).toFixed(1)}%` : `${Math.round(gap).toLocaleString("en-US")} streams (under 0.1%)`);

export function chartUrl(chart: ChartKind): string {
  if (chart === "spotify-us") return "https://kworb.net/spotify/country/us_daily.html";
  if (chart === "spotify-global") return "https://kworb.net/spotify/country/global_daily.html";
  if (chart === "hot-100") return "https://www.billboard.com/charts/hot-100/";
  return "https://www.billboard.com/charts/billboard-200/";
}

/** The read for a matched question. Pure. */
export function buildChartRead(question: OutsideQuestion, match: ChartQuestion, chart: Chart, now: number): OutsideRead | null {
  const spotify = match.chart === "spotify-us" || match.chart === "spotify-global";
  // Spotify's weekly order is by streams over the week: rank by the 7-day column, not by the latest day.
  const rows = spotify ? chart.rows.filter((r) => r.week != null).sort((a, b) => b.week! - a.week!) : [...chart.rows].sort((a, b) => a.rank - b.rank);
  if (rows.length < 10) return null;
  const at = (i: number) => rows[i];
  const holder = at(match.place - 1);
  const next = at(match.place);
  const prev = match.place > 1 ? at(match.place - 2) : null;
  const name = (r: ChartRow) => `${r.title} (${r.artist})`;
  const placeWord = match.place === 1 ? "#1" : `#${match.place}`;
  const where = match.chart === "spotify-us" ? "in the US " : match.chart === "spotify-global" ? "worldwide " : "";
  // Where the question's named songs stand (placeholders such as "Song 1" name no artist and are skipped).
  const named = (question.outcomes ?? [])
    .filter((o) => splitLabel(o.label))
    .slice(0, 6)
    .map((o) => {
      const i = (() => {
        const r = findRow(rows, o.label);
        return r ? rows.indexOf(r) : -1;
      })();
      return i >= 0 ? `${splitLabel(o.label)!.title} is ${spotify ? "" : "at "}#${i + 1}${spotify ? " by 7-day streams" : ""}` : `${splitLabel(o.label)!.title} is not in the chart's top ${rows.length}`;
    });
  const standing = named.length ? ` Of this question's ${match.chart === "billboard-200" ? "albums" : "songs"}: ${named.join("; ")}.` : "";
  if (spotify) {
    const gap = holder.week! - next.week!;
    const daily = chart.rows.filter((r) => r.daily != null).sort((a, b) => b.daily! - a.daily!).slice(0, 3);
    const asOf = /^\d{4}\/\d\d\/\d\d$/.test(chart.dated) ? `${chart.dated.replace(/\//g, "-")}T23:59:00.000Z` : new Date(now).toISOString();
    return {
      id: "kworb-spotify",
      source: "kworb.net (copy of Spotify's daily charts)",
      url: chartUrl(match.chart),
      label: `${placeWord} on Spotify ${where}by streams over the last 7 charted days`,
      value: `${name(holder)}, ${millions(holder.week!)} streams; ${share(gap, next.week!)} ahead of ${name(next)}${prev ? `, ${share(prev.week! - holder.week!, holder.week!)} behind ${name(prev)}` : ""}`,
      detail:
        `Seven days of Spotify's daily chart to ${chart.dated || "the latest day"}, summed by kworb.net.${standing}` +
        (daily.length ? ` On the latest day alone the order was: ${daily.map((r, i) => `${i + 1}. ${r.title} (${millions(r.daily!)})`).join("; ")}; a song rising or fading fast reads differently by the day than by the week.` : "") +
        ` The question settles on Spotify's weekly chart (Friday to Thursday), so the days counted here are not exactly its days, and a gap of a few percent can close in a day or two.`,
      asOf,
    };
  }
  const album = match.chart === "billboard-200";
  return {
    id: album ? "billboard-200" : "billboard-hot-100",
    source: "Billboard (latest published chart)",
    url: chartUrl(match.chart),
    label: `${placeWord} on the latest Billboard ${album ? "200" : "Hot 100"}${chart.dated ? ` (${chart.dated})` : ""}`,
    value: `${name(holder)}; next is ${name(next)}`,
    detail:
      `Top five now: ${rows.slice(0, 5).map((r, i) => `${i + 1}. ${r.title}`).join("; ")}.${standing.replace(/ by 7-day streams/g, "")} ` +
      `The question settles on a later week's chart, built from that week's ${album ? "sales and streams" : "streams, radio play and sales"}; a new release or a holiday surge can change the order.`,
    asOf: new Date(now).toISOString(),
  };
}

// One chart page answers every question on that chart; it is kept for 30 minutes.
const CACHE = new Map<ChartKind, { at: number; chart: Chart }>();
const CACHE_MS = 30 * 60_000;

async function fetchChart(kind: ChartKind, now: number): Promise<Chart | null> {
  const hit = CACHE.get(kind);
  if (hit && now - hit.at < CACHE_MS) return hit.chart;
  try {
    const res = await politeFetch(chartUrl(kind), { headers: HEADERS, signal: AbortSignal.timeout(8000) });
    if (res.status !== 200) return null;
    const html = await res.text();
    const chart = kind.startsWith("spotify") ? parseKworb(html) : parseBillboard(html);
    if (chart) CACHE.set(kind, { at: now, chart });
    return chart;
  } catch {
    return null;
  }
}

export const chartsReader: OutsideReader = async (question, now) => {
  try {
    const match = matchChartQuestion(question);
    if (!match) return [];
    const chart = await fetchChart(match.chart, now);
    if (!chart) return [];
    const read = buildChartRead(question, match, chart, now);
    return read ? [read] : [];
  } catch {
    return [];
  }
};

export default chartsReader;

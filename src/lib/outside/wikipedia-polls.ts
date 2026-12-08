// Opinion polls for election questions, read from Wikipedia's "Opinion polling for the <year> <election>" articles
// through the MediaWiki action API (no key). It finds the article, reads the first polling table's newest rows from
// the page source, and averages the latest polls (up to five) for each candidate that is also one of the question's
// outcomes. Context only: a candidate's share in a poll is not their chance of winning, and Wikipedia's tables are
// edited by volunteers. Pure text handling is exported and tested; the fetching reader is at the bottom.

import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";

const HEADERS = { "User-Agent": "PulseDesk/1.0", Accept: "application/json" };
const API = "https://en.wikipedia.org/w/api.php";
const FRESH_DAYS = 60;
const TAKE = 5;

// ---------------------------------------------------------------- does the question apply

const ELECTION = /\b(election|elections|primary|primaries|nomination|nominee|caucus(?:es)?)\b/i;
const OFFICE = /\b(president|presidential|governor|gubernatorial|senate|senator|mayor|mayoral|prime minister|chancellor|parliament|parliamentary)\b/i;
const NOMINATING = /\b(primary|primaries|nomination|nominee|nominate|caucus(?:es)?)\b/i;

export function yearOf(title: string): string | null {
  return title.match(/\b(20[2-4]\d)\b/)?.[1] ?? null;
}

/** Outcome labels that could be a candidate (not yes/no/other). */
export function candidateLabels(outcomes: OutsideQuestion["outcomes"]): string[] {
  return outcomes.map((o) => o.label.trim()).filter((l) => l.length >= 3 && !/^(yes|no|other|others|none|someone else|another candidate|field|any other.*)$/i.test(l));
}

export function pollsApply(q: Pick<OutsideQuestion, "title" | "outcomes">): boolean {
  const t = q.title ?? "";
  if (!yearOf(t)) return false;
  if (!ELECTION.test(t) && !OFFICE.test(t)) return false;
  return candidateLabels(q.outcomes ?? []).length >= 2;
}

// ---------------------------------------------------------------- choosing the article

const GENERIC = new Set(
  "opinion polling nationwide for the of in and party primaries primary election elections general presidential nomination caucuses caucus next".split(" "),
);
const PARTY = /^(democratic|republican|labour|conservative|liberal|green|reform|libertarian|socialist|national)$/i;
const US = /\b(U\.?S\.?|United States|America|American|presidential|President)\b/;

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const stem = (w: string) => fold(w).slice(0, 5);

/**
 * Whether a search result is the polling article for this question: it starts with "Opinion polling" or
 * "Nationwide opinion polling", has the question's year, and every distinctive word in it (place, party, office)
 * appears in the question. A nominating contest only takes a primaries article and the reverse.
 */
export function acceptArticle(articleTitle: string, questionText: string, year: string): boolean {
  if (!/^(Nationwide )?[Oo]pinion polling\b/.test(articleTitle)) return false;
  if (!new RegExp(`\\b${year}\\b`).test(articleTitle)) return false;
  const qStems = new Set(questionText.split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(stem));
  const nominating = NOMINATING.test(questionText);
  const primaries = /\b(primar|nominat|caucus)/i.test(articleTitle);
  if (nominating !== primaries) return false;
  const words = articleTitle.split(/[^\p{L}\p{N}]+/u).filter((w) => w && w !== year && !GENERIC.has(w.toLowerCase()));
  for (const w of words) {
    if (/^(United|States)$/.test(w) && US.test(questionText)) continue;
    if (/^gubernatorial$/i.test(w) && /\bgovern/i.test(questionText)) continue;
    if (/^mayoral$/i.test(w) && /\bmayor/i.test(questionText)) continue;
    if (/^parliamentary$/i.test(w) && /\bparliament|general election/i.test(questionText)) continue;
    if (/^(Senate|House)$/i.test(w) && new RegExp(`\\b${w}`, "i").test(questionText)) continue;
    if (PARTY.test(w) ? !qStems.has(stem(w)) && !(stem(w) === "democ" && /\bDems?\b/.test(questionText)) && !(stem(w) === "repub" && /\b(GOP|Reps?)\b/.test(questionText)) : !qStems.has(stem(w))) {
      return false;
    }
  }
  // The reverse: a question about one state ("Iowa caucus", "Pennsylvania winner") is not answered by nationwide
  // polls, so every US state the question names must be in the article's title too. In the article the name may run
  // on ("Georgian parliamentary election" for the country Georgia).
  const articleFolded = fold(articleTitle);
  for (const s of US_STATE_NAMES) {
    if (new RegExp(`\\b${s}\\b`, "i").test(fold(questionText)) && !new RegExp(`\\b${s}`).test(articleFolded)) return false;
  }
  return true;
}

const US_STATE_NAMES = [
  "alabama", "alaska", "arizona", "arkansas", "california", "colorado", "connecticut", "delaware", "florida", "georgia", "hawaii", "idaho",
  "illinois", "indiana", "iowa", "kansas", "kentucky", "louisiana", "maine", "maryland", "massachusetts", "michigan", "minnesota",
  "mississippi", "missouri", "montana", "nebraska", "nevada", "new hampshire", "new jersey", "new mexico", "new york", "north carolina",
  "north dakota", "ohio", "oklahoma", "oregon", "pennsylvania", "rhode island", "south carolina", "south dakota", "tennessee", "texas",
  "utah", "vermont", "virginia", "washington", "west virginia", "wisconsin", "wyoming",
];

/** The words to search Wikipedia with: the question title without scaffolding. */
export function searchText(title: string, year: string): string {
  const words = title
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .split(/\s+/)
    .filter((w) => w && !/^(will|who|what|which|win|wins|the|a|an|be|is|of|in|to|for|by|next|before|after|20\d\d)$/i.test(w));
  return `Opinion polling ${year} ${words.slice(0, 8).join(" ")}`.trim();
}

/** The first section that should hold a polling table (not the chart, the aggregators' averages, or the notes). */
export function pollSection(sections: Array<{ index: string; line: string; level: string }>): string | null {
  const skip = /graph|chart|summary|aggregat|average|see also|notes|references|external|footnotes|bibliography|methodology|background|candidates/i;
  for (const s of sections) {
    if (!skip.test(s.line)) return s.index;
  }
  return null;
}

// ---------------------------------------------------------------- reading the table

/** Remove a template whose name matches, with any templates nested inside it. */
function dropTemplates(s: string, name: RegExp): string {
  let out = "";
  let i = 0;
  while (i < s.length) {
    if (s.startsWith("{{", i)) {
      const nameMatch = s.slice(i + 2).match(/^\s*([^|}]+)/);
      if (nameMatch && name.test(nameMatch[1].trim())) {
        let depth = 0;
        let j = i;
        while (j < s.length) {
          if (s.startsWith("{{", j)) {
            depth++;
            j += 2;
          } else if (s.startsWith("}}", j)) {
            depth--;
            j += 2;
            if (depth === 0) break;
          } else j++;
        }
        i = j;
        continue;
      }
    }
    out += s[i];
    i++;
  }
  return out;
}

/** Strip notes and references, which carry pipes and dates of their own. */
export function preclean(wikitext: string): string {
  let s = wikitext.replace(/<!--.*?-->/gs, "");
  s = s.replace(/<ref[^>]*\/>/gi, "").replace(/<ref[^>]*>.*?<\/ref>/gis, "");
  s = dropTemplates(s, /^(efn|refn|efn-\w+|notetag|ref|sfn|cn|citation needed|cite \w+)$/i);
  return s;
}

/** The text of the first table ({| … |}) in the source, or null. */
export function firstTable(wikitext: string): string | null {
  const start = wikitext.search(/^\s*\{\|/m);
  if (start < 0) return null;
  let depth = 0;
  const lines = wikitext.slice(start).split("\n");
  const out: string[] = [];
  for (const line of lines) {
    if (/^\s*\{\|/.test(line)) depth++;
    out.push(line);
    if (/^\s*\|\}/.test(line)) {
      depth--;
      if (depth === 0) return out.join("\n");
    }
  }
  return null;
}

/** Split at a separator that is not inside [[ ]] or {{ }}. */
function splitTop(s: string, sep: string): string[] {
  const out: string[] = [];
  let depthL = 0;
  let depthT = 0;
  let cur = "";
  for (let i = 0; i < s.length; i++) {
    if (s.startsWith("[[", i)) depthL++;
    else if (s.startsWith("]]", i) && depthL) depthL--;
    else if (s.startsWith("{{", i)) depthT++;
    else if (s.startsWith("}}", i) && depthT) depthT--;
    if (!depthL && !depthT && s.startsWith(sep, i)) {
      // Treat "||" as one separator when splitting on "|".
      out.push(cur);
      cur = "";
      i += sep.length - 1;
      continue;
    }
    cur += s[i];
  }
  out.push(cur);
  return out;
}

/** Visible text of a cell's markup. */
export function cellText(s: string): string {
  return s
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1")
    .replace(/\[https?:\/\/\S+\s([^\]]*)\]/g, "$1")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/\{\{(?:nowrap|nobr|small|nowrap begin)\|([^{}]*)\}\}/gi, "$1")
    .replace(/\{\{[^{}]*\}\}/g, "")
    .replace(/'{2,}/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&ndash;/g, "–")
    .replace(/&mdash;/g, "—")
    .replace(/\s+/g, " ")
    .trim();
}

type RawCell = { text: string; header: boolean; rowspan: number; colspan: number };

/** A cell's attributes come before its first top-level single pipe, when that part looks like attributes. */
function parseCell(raw: string, header: boolean): RawCell {
  const parts = splitTop(raw, "|");
  let attrs = "";
  let body = raw;
  if (parts.length >= 2) {
    const left = parts[0];
    if (/=/.test(left) || /^\s*\{\{[^{}]*\}\}\s*$/.test(left) || !left.trim()) {
      attrs = left;
      body = parts.slice(1).join("|");
    }
  }
  const num = (re: RegExp) => Math.max(1, Math.min(50, Number(attrs.match(re)?.[1] ?? 1) || 1));
  return { text: cellText(body), header, rowspan: num(/rowspan\s*=\s*"?(\d+)/i), colspan: num(/colspan\s*=\s*"?(\d+)/i) };
}

/** The table as rows of cells, with row and column spans laid out on a grid. */
export function tableGrid(table: string): Array<{ header: boolean; cells: string[] }> {
  const rows: RawCell[][] = [];
  let cur: RawCell[] = [];
  let last: { raw: string; header: boolean } | null = null;
  const flushCell = () => {
    if (last) cur.push(parseCell(last.raw, last.header));
    last = null;
  };
  const lines = table.split("\n").slice(1);
  for (const line0 of lines) {
    const line = line0.trimStart();
    if (/^\|\}/.test(line)) break;
    if (/^\|\+/.test(line)) continue;
    if (/^\|-/.test(line)) {
      flushCell();
      if (cur.length) rows.push(cur);
      cur = [];
      continue;
    }
    if (line.startsWith("!") || line.startsWith("|")) {
      flushCell();
      const header = line.startsWith("!");
      const body = line.slice(1);
      const pieces = header ? splitTop(body, "!!").flatMap((p) => splitTop(p, "||")) : splitTop(body, "||");
      for (let k = 0; k < pieces.length; k++) {
        if (k < pieces.length - 1) cur.push(parseCell(pieces[k], header));
        else last = { raw: pieces[k], header };
      }
      continue;
    }
    if (last) last.raw += " " + line;
  }
  flushCell();
  if (cur.length) rows.push(cur);

  const grid: Array<{ header: boolean; cells: string[] }> = [];
  const carry: Array<{ text: string; left: number } | undefined> = [];
  for (const row of rows) {
    const cells: string[] = [];
    let col = 0;
    const take = () => {
      while (carry[col] && carry[col]!.left > 0) {
        cells[col] = carry[col]!.text;
        carry[col]!.left--;
        col++;
      }
    };
    for (const c of row) {
      take();
      for (let k = 0; k < c.colspan; k++) {
        cells[col] = c.text;
        if (c.rowspan > 1) carry[col] = { text: c.text, left: c.rowspan - 1 };
        col++;
      }
    }
    take();
    grid.push({ header: row.every((c) => c.header), cells: Array.from(cells, (x) => x ?? "") });
  }
  return grid;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** The last day of a field period such as "November 14–16, 2026", "October 30 – November 5, 2026" or "28 Nov – 2 Dec 2026". */
export function endDate(text: string, fallbackYear?: string): string | null {
  const t = text.replace(/[‐-―−]/g, "-").replace(/\bto\b/gi, "-");
  const years = [...t.matchAll(/\b(19|20)\d{2}\b/g)].map((m) => m[0]);
  const year = years.at(-1) ?? fallbackYear;
  if (!year) return null;
  const monthHits = [...t.matchAll(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?/gi)];
  const m = monthHits.at(-1);
  if (!m) return null;
  const month = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase());
  const lastSeg = t.split("-").at(-1) ?? t;
  const day = [...lastSeg.matchAll(/\b(\d{1,2})\b/g)].map((x) => Number(x[1])).find((d) => d >= 1 && d <= 31) ??
    [...t.matchAll(/\b(\d{1,2})\b/g)].map((x) => Number(x[1])).filter((d) => d >= 1 && d <= 31).at(-1);
  if (!day || month < 0) return null;
  const d = new Date(Date.UTC(Number(year), month, day));
  if (d.getUTCMonth() !== month) return null;
  return d.toISOString().slice(0, 10);
}

/** A poll share such as "16.5%" or "'''19%'''"; nothing for dashes, "<1%" or text. */
export function share(text: string): number | null {
  const m = text.match(/^\s*(\d{1,2}(?:\.\d+)?)\s*%?\s*$/);
  return m ? Number(m[1]) : null;
}

const norm = (s: string) => fold(s).replace(/[^a-z0-9\s-]/g, "").replace(/\s+/g, " ").trim();

/**
 * Which column holds each outcome: the whole name, or the same surname when one side gives only a surname or the
 * first initials agree. A column that two outcomes could claim, or an outcome two columns could, is left out.
 */
export function matchColumns(headers: string[], labels: string[]): Map<string, number> {
  const out = new Map<string, number>();
  const used = new Set<number>();
  const NOBODY = /^(other|others|undecided|none|someone else|dont know|unsure|no opinion|lead|margin|sample size|other undecided)$/;
  for (const label of labels) {
    const l = norm(label).split(" ");
    if (!l[0] || NOBODY.test(l.join(" "))) continue;
    const hits: number[] = [];
    headers.forEach((h, i) => {
      const hw = norm(h).split(" ");
      if (!hw[0] || hw.join(" ").length < 3) return;
      if (hw.join(" ") === l.join(" ")) return void hits.push(i);
      if (hw.at(-1) !== l.at(-1) || (l.at(-1) ?? "").length < 3) return;
      if (hw.length === 1 || l.length === 1 || hw[0][0] === l[0][0]) hits.push(i);
    });
    if (hits.length === 1 && !used.has(hits[0])) {
      out.set(label, hits[0]);
      used.add(hits[0]);
    }
  }
  return out;
}

export type Poll = { pollster: string; date: string; shares: Map<string, number> };

/** The polls in a table, with each matched outcome's share. Rows without a pollster, a date or any share are skipped. */
export function readPolls(table: string, labels: string[], fallbackYear?: string): { polls: Poll[]; matched: string[] } | null {
  const grid = tableGrid(table);
  const headRows = [];
  let i = 0;
  while (i < grid.length && grid[i].header) headRows.push(grid[i++]);
  if (!headRows.length) return null;
  const width = Math.max(...headRows.map((r) => r.cells.length));
  const headers: string[] = [];
  for (let c = 0; c < width; c++) {
    let name = "";
    for (const r of headRows) if (r.cells[c]?.trim()) name = r.cells[c].trim();
    headers.push(name);
  }
  const pollCol = headers.findIndex((h) => /poll(ster|ing firm| source)?$|^source|firm|commissioner/i.test(h));
  const dateCol = headers.findIndex((h) => /date|field ?work|conducted|administered/i.test(h));
  if (pollCol < 0 || dateCol < 0) return null;
  const cols = matchColumns(headers.map((h, k) => (k === pollCol || k === dateCol ? "" : h)), labels);
  const polls: Poll[] = [];
  const seen = new Set<string>();
  for (const row of grid.slice(i)) {
    if (row.header) continue;
    const pollster = row.cells[pollCol]?.trim() ?? "";
    const date = endDate(row.cells[dateCol] ?? "", fallbackYear);
    if (!pollster || !date || /^\d/.test(pollster)) continue;
    const shares = new Map<string, number>();
    for (const [label, c] of cols) {
      const v = share(row.cells[c] ?? "");
      if (v != null) shares.set(label, v);
    }
    if (!shares.size) continue;
    const key = `${pollster}|${date}`;
    if (seen.has(key)) continue;
    seen.add(key);
    polls.push({ pollster, date, shares });
  }
  return { polls, matched: [...cols.keys()] };
}

export type PollAverage = {
  averages: Array<{ label: string; average: number; polls: number }>;
  from: string;
  to: string;
  pollsters: string[];
  count: number;
};

/** The latest polls (up to five) inside the freshness window, averaged per outcome. Null unless there are three or more polls and two or more outcomes. */
export function averageLatest(polls: Poll[], now: number, take = TAKE, freshDays = FRESH_DAYS): PollAverage | null {
  const since = now - freshDays * 86400000;
  const recent = polls
    .filter((p) => {
      const t = Date.parse(`${p.date}T00:00:00Z`);
      return t >= since && t <= now + 86400000;
    })
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, take);
  if (recent.length < 3) return null;
  const labels = [...new Set(recent.flatMap((p) => [...p.shares.keys()]))];
  const averages = labels
    .map((label) => {
      const vals = recent.map((p) => p.shares.get(label)).filter((v): v is number => v != null);
      return { label, average: Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10, polls: vals.length };
    })
    .filter((a) => a.polls > 0)
    .sort((a, b) => b.average - a.average);
  if (averages.length < 2) return null;
  return {
    averages,
    from: recent.at(-1)!.date,
    to: recent[0].date,
    pollsters: [...new Set(recent.map((p) => p.pollster))],
    count: recent.length,
  };
}

/** Pure: the reads for an average. */
export function pollReads(avg: PollAverage, article: string, now: number, section = ""): OutsideRead[] {
  const url = `https://en.wikipedia.org/wiki/${encodeURIComponent(article.replace(/ /g, "_"))}`;
  const who = avg.pollsters.slice(0, 5).join(", ");
  // The section heading says which contest the table is (a head-to-head such as "Vance vs. Newsom" gives shares in
  // that pairing only), so it is named whenever it is more than a year.
  const where = section && !/^\d{4}$/.test(section.trim()) ? `, table "${section.trim()}"` : "";
  return avg.averages.slice(0, 8).map((a) => ({
    id: "wikipedia-polls",
    source: "Wikipedia poll table",
    url,
    label: `${a.label}: average share in the latest polls`,
    value: `${a.average}%${a.polls < avg.count ? ` (in ${a.polls} of ${avg.count} polls)` : ` (${avg.count} polls)`}`,
    detail:
      `Average of the ${avg.count} newest polls listed in "${article}"${where}, with fieldwork ending between ${avg.from} and ${avg.to} (${who}). ` +
      `A poll share is the portion of people surveyed who picked this candidate today; it is not a chance of winning, polls can miss (more so far from the vote), and the table is edited by volunteers.`,
    asOf: `${avg.to}T00:00:00.000Z`,
  }));
}

// ---------------------------------------------------------------- fetching

async function getJson(params: Record<string, string>): Promise<unknown | null> {
  try {
    const qs = new URLSearchParams({ ...params, format: "json", origin: "*" });
    const r = await politeFetch(`${API}?${qs}`, { headers: HEADERS, signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}

export const wikipediaPolls: OutsideReader = async (question, now) => {
  try {
    if (!pollsApply(question)) return [];
    const year = yearOf(question.title)!;
    const labels = candidateLabels(question.outcomes);
    const text = `${question.title} ${question.rules ?? ""}`.slice(0, 600);

    // 1. Find the article.
    const search = (await getJson({ action: "query", list: "search", srsearch: searchText(question.title, year), srlimit: "10" })) as {
      query?: { search?: Array<{ title?: string }> };
    } | null;
    const titles = (search?.query?.search ?? []).map((s) => s.title).filter((t): t is string => typeof t === "string");
    const article = titles.find((t) => acceptArticle(t, question.title, year)) ?? titles.find((t) => acceptArticle(t, text, year));
    if (!article) return [];

    // 2. Its sections, to find the first polling table.
    const secs = (await getJson({ action: "parse", page: article, prop: "sections", redirects: "1" })) as {
      parse?: { sections?: Array<{ index: string; line: string; level: string }> };
    } | null;
    const sections = secs?.parse?.sections ?? [];
    const index = sections.length ? pollSection(sections) : "0";
    if (index == null) return [];
    const line = sections.find((s) => s.index === index)?.line ?? "";

    // 3. That section's source.
    const page = (await getJson({ action: "parse", page: article, prop: "wikitext", section: index, redirects: "1" })) as {
      parse?: { wikitext?: { "*"?: string } };
    } | null;
    const wikitext = page?.parse?.wikitext?.["*"];
    if (typeof wikitext !== "string") return [];
    const table = firstTable(preclean(wikitext));
    if (!table) return [];
    // A date written without its year takes the year of the section it sits under ("== 2026 =="), never a guess.
    const read = readPolls(table, labels, /^\d{4}$/.test(line.trim()) ? line.trim() : undefined);
    if (!read || read.matched.length < 2) return [];
    const avg = averageLatest(read.polls, now);
    if (!avg) return [];
    return pollReads(avg, article, now, line);
  } catch {
    return [];
  }
};

export default wikipediaPolls;

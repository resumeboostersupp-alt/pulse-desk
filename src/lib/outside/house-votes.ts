// U.S. House roll-call votes (sources2 round 2, 2026-12-19; research/sources2.md row 2): the Clerk of the House's own
// record of every recorded vote, one XML file per vote at clerk.house.gov/evs/<year>/roll<NNN>.xml. For bill questions
// that name the bill's number ("Will the House pass H.R. 1234 ..."), the House's votes on that bill: what was voted
// on, the result, the tally and the day. The record a House-passage question settles on. Context only: no chance set.
// The Senate's twin is senate-votes.ts.
//
// TERMS: a US government work (17 U.S.C. 105), public domain. clerk.house.gov has no robots.txt (404, 2026-12-14).
// Two samples read from the builder's machine on 2026-12-19 (roll001.xml and roll020.xml of 2026, ~95 KB each).
// The Clerk publishes no index file, so the reader walks the numbers: new votes after the newest kept one first (a
// 404 means "not held yet": the walk stops), then older ones below the oldest kept, until the year is whole. At most
// HOUSE_READS_PER_RUN files a run, one at a time. The collector reads it; question pages read the kept copy.
//
// FILE SHAPE relied on (seen in both samples): <rollcall-vote><vote-metadata><congress>119</congress>
// <session>2nd</session><rollcall-num>20</rollcall-num><legis-num>H R 2270</legis-num><vote-question>On Motion to
// Recommit</vote-question><vote-result>Failed</vote-result><action-date>13-Jan-2026</action-date><vote-desc>...</vote-desc>
// <vote-totals>...<totals-by-vote><yea-total>209</yea-total><nay-total>213</nay-total>...</totals-by-vote>.

import type { OutsideQuestion, OutsideRead } from "./types.ts";
import { matchBillQuestion, type BillRef } from "./congress-bills.ts";

export const HOUSE_HOST = "clerk.house.gov";
export const HOUSE_SOURCE = "U.S. House (roll-call votes, Office of the Clerk)";
/** The most votes kept (a year is about 300-700; each kept vote is ~250 bytes). */
export const HOUSE_KEEP = 900;
/** Files read a run at most (each ~95 KB). */
export const HOUSE_READS_PER_RUN = 14;

export type HouseVote = {
  year: number;
  congress: number;
  session: number;
  number: number;
  /** YYYY-MM-DD. */
  date: string;
  /** As the Clerk writes it: "H R 2270", "H RES 12", "S 1582", "QUORUM", "". */
  legis: string;
  bill: { type: BillRef["type"]; number: number } | null;
  question: string;
  result: string;
  yeas: number | null;
  nays: number | null;
  desc: string;
};

export const houseRollUrl = (year: number, n: number) => `https://${HOUSE_HOST}/evs/${year}/roll${String(n).padStart(3, "0")}.xml`;
/** The vote's own file, for a person to open (the Clerk's vote page address was not checked, so the file is linked). */
export const houseVotePage = (v: Pick<HouseVote, "year" | "number">) => houseRollUrl(v.year, v.number);

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const tag = (s: string, name: string): string | null => {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`).exec(s);
  return m ? m[1] : null;
};
const decode = (s: string) =>
  s.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/\s+/g, " ").trim();

/** The Clerk's legis-num as a bill, or null (quorum calls, adjournment, the Speaker's election). Pure. */
export function houseBill(legis: string): HouseVote["bill"] {
  const m = /^(H|S)\s*(J\s*RES|CON\s*RES|RES|R)?\s*(\d{1,5})$/i.exec((legis ?? "").trim().replace(/\./g, " ").replace(/\s+/g, " "));
  if (!m) return null;
  const ch = m[1].toUpperCase();
  const kind = (m[2] ?? "").toUpperCase().replace(/\s+/g, "");
  const number = Number(m[3]);
  const type =
    ch === "H" ? (kind === "R" ? "hr" : kind === "RES" ? "hres" : kind === "JRES" ? "hjres" : kind === "CONRES" ? "hconres" : null)
      : kind === "" ? "s" : kind === "RES" ? "sres" : kind === "JRES" ? "sjres" : kind === "CONRES" ? "sconres" : null;
  return type && number > 0 ? { type, number } : null;
}

/** One vote file to a vote, or null when it is not a House roll-call file. Pure. */
export function parseHouseRoll(xml: string): HouseVote | null {
  if (typeof xml !== "string" || !xml.includes("<rollcall-vote")) return null;
  const meta = tag(xml, "vote-metadata") ?? "";
  const congress = Number(tag(meta, "congress"));
  const session = Number(/^(\d)/.exec((tag(meta, "session") ?? "").trim())?.[1]);
  const number = Number((tag(meta, "rollcall-num") ?? "").trim());
  const dm = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec((tag(meta, "action-date") ?? "").trim());
  const month = dm ? MONTHS[dm[2].toLowerCase()] : undefined;
  if (!Number.isInteger(congress) || congress < 100 || !(session === 1 || session === 2) || !Number.isInteger(number) || number < 1 || !dm || !month) return null;
  const totals = tag(meta, "totals-by-vote") ?? "";
  const num = (x: string | null) => (x != null && /^\s*\d+\s*$/.test(x) ? Number(x) : null);
  const legis = decode(tag(meta, "legis-num") ?? "").slice(0, 40);
  return {
    year: Number(dm[3]), congress, session, number,
    date: `${dm[3]}-${String(month).padStart(2, "0")}-${dm[1].padStart(2, "0")}`,
    legis, bill: houseBill(legis),
    question: decode(tag(meta, "vote-question") ?? "").slice(0, 120),
    result: decode(tag(meta, "vote-result") ?? "").slice(0, 60),
    yeas: num(tag(totals, "yea-total")), nays: num(tag(totals, "nay-total")),
    desc: decode(tag(meta, "vote-desc") ?? "").slice(0, 200),
  };
}

/** Newest first, one row per year and number, at most HOUSE_KEEP. Pure. */
export function mergeHouse(...lists: ReadonlyArray<readonly HouseVote[]>): HouseVote[] {
  const seen = new Map<string, HouseVote>();
  for (const l of lists) for (const v of l) seen.set(`${v.year}-${v.number}`, v);
  return [...seen.values()].sort((a, b) => b.year - a.year || b.number - a.number).slice(0, HOUSE_KEEP);
}

/** The years to walk on a day: this year, and in January also last year (December's votes). */
export function houseYears(now: number): number[] {
  const d = new Date(now);
  return d.getUTCMonth() === 0 ? [d.getUTCFullYear(), d.getUTCFullYear() - 1] : [d.getUTCFullYear()];
}

/**
 * Where the walk goes in one year, given the kept votes: forward from just after the newest kept number, and back
 * from just below the oldest kept one (null once the year reaches vote 1). With nothing kept: forwardFrom 1 and no
 * back walk; the caller looks for the newest number first (findNewest). Pure.
 */
export function houseWalk(kept: readonly HouseVote[], year: number): { forwardFrom: number; backFrom: number | null } {
  const mine = new Set(kept.filter((v) => v.year === year).map((v) => v.number));
  if (!mine.size) return { forwardFrom: 1, backFrom: null };
  const hi = Math.max(...mine);
  // The back walk starts below the run of numbers held without a gap from the newest down; stray older votes read
  // while looking for the newest do not stop it.
  let lo = hi;
  while (lo > 1 && mine.has(lo - 1)) lo--;
  return { forwardFrom: hi + 1, backFrom: lo > 1 ? lo - 1 : null };
}

/**
 * The numbers a first read (nothing kept for the year) asks while looking for the newest vote: doubling up from 1
 * until a number is missing, then halving the gap. `has(n)` asks for file n. At most ~2*log2(N) files. Returns the
 * newest number held (0 when the year has no vote yet) and the votes read on the way.
 */
export async function findNewest(has: (n: number) => Promise<HouseVote | null>, maxAsks = 24): Promise<{ newest: number; seen: HouseVote[] }> {
  const seen: HouseVote[] = [];
  let asks = 0;
  const ask = async (n: number) => {
    asks++;
    const v = await has(n);
    if (v) seen.push(v);
    return v != null;
  };
  if (!(await ask(1))) return { newest: 0, seen };
  let lo = 1;
  let hi = 2;
  while (asks < maxAsks && (await ask(hi))) {
    lo = hi;
    hi *= 2;
  }
  while (asks < maxAsks && hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (await ask(mid)) lo = mid;
    else hi = mid;
  }
  return { newest: lo, seen };
}

// ------------------------------------------------------------------ matching a question
const NOT_US_HOUSE = /\b(state house|state senate|house of commons|house of lords|uk|parliament|canada|australia|assembly|legislature)\b/i;
const HOUSE_WORDS = /\bhouse\b|\bcongress\b|\bpass\w*\b/i;

export type HouseMatch = { ref: BillRef; votes: HouseVote[] };

/** The House votes a bill question is about, or null. Pure. */
export function matchHouseQuestion(q: Pick<OutsideQuestion, "title" | "rules" | "outcomes">, votes: readonly HouseVote[], now: number): HouseMatch | null {
  const title = q.title ?? "";
  if (NOT_US_HOUSE.test(title) || !HOUSE_WORDS.test(title)) return null;
  const ref = matchBillQuestion(q, now);
  if (!ref) return null;
  const hits = votes.filter((v) => v.congress === ref.congress && v.bill?.type === ref.type && v.bill.number === ref.number);
  return hits.length ? { ref, votes: hits.slice(0, 5) } : null;
}

const DAY_WORDS = (iso: string) => {
  const d = new Date(`${iso}T12:00:00Z`);
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : iso;
};
/** One vote in plain words: "Passed 218-214 on Jan 13, 2026 (on passage)". */
export function houseVoteLine(v: HouseVote): string {
  // A quorum call records "present", not yeas and nays: no tally then.
  const tally = v.yeas != null && v.nays != null && v.yeas + v.nays > 0 ? ` ${v.yeas}-${v.nays}` : "";
  const what = v.question ? ` (${v.question.replace(/^On /, "on ").replace(/\s+/g, " ")})` : "";
  return `${v.result || "Result not stated"}${tally} on ${DAY_WORDS(v.date)}${what}`;
}

const PASSAGE = /^On (Passage|Agreeing to the Resolution|Motion to Suspend the Rules and Pass|Motion to Suspend the Rules and Agree|Concurring in the Senate Amendment|Motion to Concur)/i;

/** The read. Pure. */
export function houseRead(m: HouseMatch, readAt: string): OutsideRead {
  const latest = m.votes[0];
  const passage = m.votes.find((v) => PASSAGE.test(v.question));
  return {
    id: "house-votes",
    source: HOUSE_SOURCE,
    url: houseVotePage(latest),
    label: `House votes on ${latest.legis.replace(/^H R /, "H.R. ").replace(/^S /, "S. ")}`,
    value: m.votes.map(houseVoteLine).join("; "),
    detail:
      (passage
        ? `The House's own roll-call record shows a passage vote (${passage.result.toLowerCase() || "result not stated"}). A bill also needs the Senate in the same text and the President's signature to become law. `
        : "The House's own roll-call record shows procedural votes only on this bill (a rule, a motion to recommit or to table is not passage). ") +
      "Check that it is the same bill the question means, and its deadline: the match was made on the bill number. Voice votes leave no roll call. Context, not a chance.",
    asOf: Number.isFinite(Date.parse(`${latest.date}T12:00:00Z`)) ? new Date(`${latest.date}T12:00:00Z`).toISOString() : readAt,
  };
}

/** The reader: reads the kept copy only (the collector reads the host). Never throws. */
export const houseVotesReader = async (question: OutsideQuestion, now: number): Promise<OutsideRead[]> => {
  try {
    const title = question.title ?? "";
    if (!/\b(bill|act|resolution|H\.\s?R\.|HR\s?\d|S\.\s?\d)/i.test(title)) return [];
    const { votes, readAt } = await (await import("../sources2.server.ts")).keptHouseVotes();
    if (!votes.length || !readAt) return [];
    const m = matchHouseQuestion(question, votes, now);
    return m ? [houseRead(m, readAt)] : [];
  } catch {
    return [];
  }
};

export default houseVotesReader;

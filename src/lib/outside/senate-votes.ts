// U.S. Senate roll-call votes (sources2, 2026-12-14): the Senate's own record of every recorded vote this session,
// from one XML file per session on www.senate.gov (Senate Legislative Information System). For confirmation questions
// ("Will <name> be confirmed ...") and bill questions that name the bill's number, the votes on that nominee or bill:
// what was voted on, the result, the tally and the day. The official record a confirmation or Senate-passage question
// settles on. Context only: no chance is set.
//
// TERMS: a US government work (17 U.S.C. 105), public domain. www.senate.gov has no robots.txt (2026-12-14: the address
// answers a redirect to a not-found page) and states no reuse limit. One sample read from the builder's machine on
// 2026-12-14 (vote_menu_119_2.xml, 306 votes). The collector reads it (one file, twice a day; two in January, when the
// previous session's file still holds December's votes); question pages read the kept copy and ask nothing.
//
// FILE SHAPE relied on (seen in the sample): <vote_summary><congress/><session/><congress_year/><votes><vote>
// <vote_number>00306</vote_number><vote_date>11-Dec</vote_date><issue>PN1478</issue><question>On the Cloture Motion
// </question><result>Agreed to</result><vote_tally><yeas>51</yeas><nays>41</nays></vote_tally><title>...</title></vote>.
// A vote's day carries no year: the file's congress_year gives it.

import type { OutsideQuestion, OutsideRead } from "./types.ts";
import { congressFor, findBill, matchBillQuestion, type BillRef } from "./congress-bills.ts";

export const SENATE_HOST = "www.senate.gov";
export const SENATE_SOURCE = "U.S. Senate (roll-call votes)";
/** The most votes kept (a full session is about 300-650; the copy stays under ~150 KB). */
export const KEEP_VOTES = 700;

export type SenateVote = {
  congress: number;
  session: number;
  /** Zero-padded as the Senate writes it, e.g. "00306". */
  number: string;
  /** YYYY-MM-DD. */
  date: string;
  /** "PN1478", "PN1272-16", "H.R. 1520", "S. 2296", "S.J.Res. 5", or "" when the vote names none. */
  issue: string;
  question: string;
  result: string;
  yeas: number | null;
  nays: number | null;
  title: string;
  /** The person a nomination vote is about, read from the title ("Confirmation: Kevin Warsh, of Florida, to be ..."). */
  nominee: string | null;
};

/** The session file's address. The first session is the odd year, the second the even year. */
export function senateMenuUrl(congress: number, session: number): string {
  return `https://${SENATE_HOST}/legislative/LIS/roll_call_lists/vote_menu_${congress}_${session}.xml`;
}

/** The vote's own page on senate.gov (a person can open it). */
export function senateVotePage(v: Pick<SenateVote, "congress" | "session" | "number">): string {
  return `https://${SENATE_HOST}/legislative/LIS/roll_call_votes/vote${v.congress}${v.session}/vote_${v.congress}_${v.session}_${v.number}.htm`;
}

/** The session files to read on a day: this year's session, and in January also last year's (December's votes). */
export function sessionsToRead(now: number): Array<{ congress: number; session: number }> {
  const d = new Date(now);
  const at = (y: number) => ({ congress: congressFor(Date.UTC(y, 6, 1)), session: y % 2 === 1 ? 1 : 2 });
  const out = [at(d.getUTCFullYear())];
  if (d.getUTCMonth() === 0) out.push(at(d.getUTCFullYear() - 1));
  return out;
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const tag = (s: string, name: string): string | null => {
  const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(s);
  return m ? m[1] : null;
};
const decode = (s: string) =>
  s.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/\s+/g, " ").trim();

/** The nominee a nomination vote's title names, or null. */
export function nomineeOf(title: string): string | null {
  const m = /^(?:Confirmation|Motion to Invoke Cloture|Cloture Motion|Motion to Discharge)(?: of the Nomination)?:\s*(.+?)(?:,\s+of\s|\s+to\s+(?:be\s+)?(?:an?\s+|the\s+)?[A-Z])/.exec(title);
  if (!m) return null;
  const name = m[1].replace(/^(?:Lt\.|Gen\.|Maj\.|Col\.|Adm\.|Vice Adm\.|Rear Adm\.|Brig\.|Dr\.)\s+(?:Gen\.\s+)?/g, "").trim();
  if (/\ben bloc\b|\bnominations\b/i.test(name) || name.split(/\s+/).length < 2 || name.length > 60) return null;
  return name;
}

/** One session file to votes. Anything unrecognised gives an empty list (the kept copy then stays). Pure. */
export function parseSenateMenu(xml: string): SenateVote[] {
  if (typeof xml !== "string" || !xml.includes("<vote_summary>")) return [];
  const congress = Number(tag(xml, "congress"));
  const session = Number(tag(xml, "session"));
  const year = Number(tag(xml, "congress_year"));
  if (!Number.isInteger(congress) || congress < 100 || !(session === 1 || session === 2) || !Number.isInteger(year) || year < 1990) return [];
  const out: SenateVote[] = [];
  for (const m of xml.matchAll(/<vote>([\s\S]*?)<\/vote>/g)) {
    const v = m[1];
    const number = (tag(v, "vote_number") ?? "").trim();
    const dm = /^(\d{1,2})-([A-Za-z]{3})$/.exec((tag(v, "vote_date") ?? "").trim());
    const month = dm ? MONTHS[dm[2].toLowerCase()] : undefined;
    if (!/^\d{1,5}$/.test(number) || !dm || !month) continue;
    const date = `${year}-${String(month).padStart(2, "0")}-${dm[1].padStart(2, "0")}`;
    const tally = tag(v, "vote_tally") ?? "";
    const num = (x: string | null) => (x != null && /^\s*\d+\s*$/.test(x) ? Number(x) : null);
    // A question can carry a <measure> (an amendment number) inside it: keep the words only.
    const question = decode((tag(v, "question") ?? "").replace(/<measure>[\s\S]*?<\/measure>/g, ""));
    const title = decode(tag(v, "title") ?? "").slice(0, 240);
    out.push({
      congress, session, number: number.padStart(5, "0"), date,
      issue: decode(tag(v, "issue") ?? "").slice(0, 40),
      question: question.slice(0, 120),
      result: decode(tag(v, "result") ?? "").slice(0, 60),
      yeas: num(tag(tally, "yeas")), nays: num(tag(tally, "nays")),
      title,
      nominee: /^PN\d/.test(decode(tag(v, "issue") ?? "")) ? nomineeOf(title) : null,
    });
  }
  return out;
}

/** Newest first, one row per vote, at most KEEP_VOTES. Pure. */
export function mergeVotes(...lists: ReadonlyArray<readonly SenateVote[]>): SenateVote[] {
  const seen = new Map<string, SenateVote>();
  for (const list of lists) for (const v of list) seen.set(`${v.congress}-${v.session}-${v.number}`, v);
  return [...seen.values()].sort((a, b) => b.date.localeCompare(a.date) || b.congress - a.congress || b.session - a.session || b.number.localeCompare(a.number)).slice(0, KEEP_VOTES);
}

// ------------------------------------------------------------------ matching a question
const CONFIRM_WORDS = /\bconfirm(?:ed|s|ation)?\b|\bsenate (?:vote|approv\w*)\b/i;
const NOT_US_SENATE = /\b(state senate|uk|parliament|canada|australia|eu|european|philippine|mexic\w*|brazil\w*|ital\w*|french|france)\b/i;
const SUFFIX = /^(jr\.?|sr\.?|ii|iii|iv)$/i;
const STOP = new Set(["will", "the", "senate", "confirm", "confirmed", "confirmation", "be", "as", "by", "before", "who", "next", "a", "an", "of", "to", "for", "secretary", "director", "chair", "chairman", "judge", "ambassador", "attorney", "general", "us", "u.s.", "fed", "federal", "reserve", "trump", "trump's", "nominee", "nominated", "in", "on", "and", "or", "is", "what", "when", "how", "many"]);

/** First and last name tokens of a person's name ("Robert E. Long, Jr." -> ["robert", "long"]). */
export function nameKey(name: string): [string, string] | null {
  const words = name.replace(/,/g, " ").split(/\s+/).map((w) => w.replace(/[^A-Za-z'.-]/g, "")).filter((w) => w && !SUFFIX.test(w) && !/^[A-Z]\.$/.test(w));
  if (words.length < 2) return null;
  return [words[0].toLowerCase().replace(/\.$/, ""), words[words.length - 1].toLowerCase()];
}

/** Name-like runs in a question: outcome labels, and runs of two to four capitalised words in the title. */
export function namesIn(q: Pick<OutsideQuestion, "title" | "outcomes">): string[] {
  const out = new Set<string>();
  for (const o of q.outcomes ?? []) {
    const l = (o.label ?? "").trim();
    if (/^[A-Z][a-zA-Z'.-]+(?:\s+[A-Z][a-zA-Z'.-]*){1,3}$/.test(l)) out.add(l);
  }
  for (const m of (q.title ?? "").matchAll(/\b[A-Z][a-zA-Z'-]+(?:\s+(?:[A-Z]\.\s+)?[A-Z][a-zA-Z'-]+){1,3}\b/g)) {
    const words = m[0].split(/\s+/).filter((w) => !STOP.has(w.toLowerCase()));
    if (words.length >= 2) out.add(words.join(" "));
  }
  return [...out];
}

export type SenateMatch = { kind: "nominee"; name: string; votes: SenateVote[] } | { kind: "bill"; ref: BillRef; votes: SenateVote[] };

/** The votes a question is about, or null. Pure. */
export function matchSenateQuestion(q: Pick<OutsideQuestion, "title" | "rules" | "outcomes">, votes: readonly SenateVote[], now: number): SenateMatch | null {
  const title = q.title ?? "";
  if (NOT_US_SENATE.test(title)) return null;
  const bill = matchBillQuestion(q, now);
  if (bill) {
    const hits = votes.filter((v) => v.congress === bill.congress && (() => {
      const r = findBill(v.issue);
      return r != null && r.type === bill.type && r.number === bill.number;
    })());
    return hits.length ? { kind: "bill", ref: bill, votes: hits.slice(0, 4) } : null;
  }
  if (!CONFIRM_WORDS.test(title)) return null;
  for (const name of namesIn(q)) {
    const k = nameKey(name);
    if (!k) continue;
    const hits = votes.filter((v) => {
      if (!v.nominee) return false;
      const n = nameKey(v.nominee);
      return n != null && n[0] === k[0] && n[1] === k[1];
    });
    if (hits.length) return { kind: "nominee", name: hits[0].nominee as string, votes: hits.slice(0, 4) };
  }
  return null;
}

const DAY_WORDS = (iso: string) => {
  const d = new Date(`${iso}T12:00:00Z`);
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : iso;
};
/** One vote in plain words: "Confirmed 52-47 on Dec 11, 2026 (on the nomination)". */
export function voteLine(v: SenateVote): string {
  const tally = v.yeas != null && v.nays != null ? ` ${v.yeas}-${v.nays}` : "";
  const what = v.question ? ` (${v.question.replace(/^On /, "on ").replace(/\s+/g, " ")})` : "";
  return `${v.result || "Result not stated"}${tally} on ${DAY_WORDS(v.date)}${what}`;
}

/** The read. Pure. */
export function senateRead(m: SenateMatch, readAt: string): OutsideRead {
  const latest = m.votes[0];
  const confirm = m.kind === "nominee" ? m.votes.find((v) => /nomination/i.test(v.question)) : null;
  const passage = m.kind === "bill" ? m.votes.find((v) => /passage|on the (joint |concurrent )?resolution|on the bill/i.test(v.question)) : null;
  const who = m.kind === "nominee" ? m.name : `${latest.issue}`;
  return {
    id: "senate-votes",
    source: SENATE_SOURCE,
    url: senateVotePage(latest),
    label: m.kind === "nominee" ? `Senate votes on the nomination of ${who}` : `Senate votes on ${who}`,
    value: m.votes.map(voteLine).join("; "),
    detail:
      (m.kind === "nominee"
        ? confirm
          ? `The Senate's own roll-call record shows a vote on the nomination itself (${confirm.result.toLowerCase() || "result not stated"}). `
          : "The Senate's own roll-call record shows procedural votes only (cloture ends debate; confirmation is a separate, later vote). "
        : passage
          ? "The Senate's own roll-call record shows a passage vote. A bill also needs the House in the same text and the President's signature to become law. "
          : "The Senate's own roll-call record shows procedural votes only on this bill (a motion to proceed or cloture is not passage). ") +
      `Check that it is the same ${m.kind === "nominee" ? "person and post" : "bill"} the question means, and its deadline: the match was made on ${m.kind === "nominee" ? "the name" : "the bill number"}. Voice votes and unanimous consent leave no roll call. Context, not a chance.`,
    asOf: Number.isFinite(Date.parse(`${latest.date}T12:00:00Z`)) ? new Date(`${latest.date}T12:00:00Z`).toISOString() : readAt,
  };
}

/** The reader: reads the kept copy only (the collector reads the host). Never throws. */
export const senateVotesReader = async (question: OutsideQuestion, now: number): Promise<OutsideRead[]> => {
  try {
    const title = question.title ?? "";
    if (!CONFIRM_WORDS.test(title) && !/\b(bill|act|resolution|H\.\s?R\.|S\.\s?\d)/i.test(title)) return [];
    const { votes, readAt } = await (await import("../sources2.server.ts")).keptSenateVotes();
    if (!votes.length || !readAt) return [];
    const m = matchSenateQuestion(question, votes, now);
    return m ? [senateRead(m, readAt)] : [];
  } catch {
    return [];
  }
};

export default senateVotesReader;

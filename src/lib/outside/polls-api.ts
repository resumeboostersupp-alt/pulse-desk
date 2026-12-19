// VoteHub (polling.votehub.com, no key; api.votehub.com answers 410 "relocated" since 2026-12-18): a public list of US political polls, each with its type ("approval",
// "generic-ballot", "presidential-primary", "us-senator", "governor"…), subject, pollster, dates, sample, population
// and answers with percentages. The API takes a poll_type filter (checked 2026-12-02). Since its move (checked
// 2026-12-19) it answers {"items": [...], "total": n}, newest end date first, 50 a page unless limit= asks for more, and
// no longer applies from_date: the reader asks for 200 and keeps its own date window, as it always did.
//
// For a question about Donald Trump's job approval, the generic congressional ballot, a named presidential primary,
// or a named Senate or governor's race, the reader shows the latest polls and a plain average of the most recent
// ones (one poll per pollster, the newest; at most ten, from the last 30 days) for each option it can name.
//
// It is context only, never a chance: Polymarket's approval questions settle on RealClearPolling's average, which
// picks its own polls, and a share of a primary poll is not a chance of winning the nomination. The read says which
// aggregator the question settles on and that this average is not that figure.
//
// One request per question kind, kept for an hour (the list changes a few times a day).

import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";
import { labelsAgree } from "./manifold.ts";

export const API = "https://polling.votehub.com/polls";
/** Polls asked for per request: the newest 200 of a type reach back well past the 30-day window. */
export const LIMIT = 200;
const PAGE = "https://votehub.com/";
const KEEP_MS = 60 * 60_000;
const WINDOW_DAYS = 30;
const MAX_POLLS = 10;

export type Poll = {
  id: string;
  type: string;
  subject: string;
  pollster: string;
  population: string | null;
  sample: number | null;
  start: string;
  end: string;
  url: string | null;
  answers: Array<{ choice: string; pct: number }>;
  partisan: boolean;
};

/** The API's list as polls; any entry of an odd shape, or an internal or partisan poll, is left out. */
export function parsePolls(json: unknown): Poll[] {
  const list = Array.isArray(json) ? json : json && typeof json === "object" && Array.isArray((json as { items?: unknown }).items) ? (json as { items: unknown[] }).items : null;
  if (!list) return [];
  const out: Poll[] = [];
  for (const p of list as Array<Record<string, unknown>>) {
    if (!p || typeof p.id !== "string" || typeof p.poll_type !== "string" || typeof p.pollster !== "string") continue;
    if (typeof p.end_date !== "string" || !/^\d{4}-\d\d-\d\d$/.test(p.end_date)) continue;
    if (!Array.isArray(p.answers)) continue;
    const answers = (p.answers as Array<Record<string, unknown>>)
      .filter((a) => a && typeof a.choice === "string" && typeof a.pct === "number" && Number.isFinite(a.pct))
      .map((a) => ({ choice: a.choice as string, pct: a.pct as number }));
    if (!answers.length) continue;
    if (p.internal === true) continue;
    out.push({
      id: p.id,
      type: p.poll_type,
      subject: typeof p.subject === "string" ? p.subject : "",
      pollster: p.pollster.trim(),
      population: typeof p.population === "string" ? p.population : null,
      sample: typeof p.sample_size === "number" ? p.sample_size : null,
      start: typeof p.start_date === "string" ? p.start_date : p.end_date,
      end: p.end_date,
      url: typeof p.url === "string" ? p.url : null,
      answers,
      partisan: p.partisan != null && p.partisan !== "",
    });
  }
  return out;
}

// ---- what the question is about ----

export type PollAsk =
  | { kind: "approval"; type: "approval"; subject: "Donald Trump"; choice: "Approve" | "Disapprove"; deadline: boolean }
  | { kind: "generic"; type: "generic-ballot"; subject: string }
  | { kind: "primary"; type: "presidential-primary"; subject: string }
  | { kind: "race"; type: "us-senator" | "governor"; subject: string };

const STATES = [
  "Alabama", "Alaska", "Arizona", "Arkansas", "California", "Colorado", "Connecticut", "Delaware", "Florida", "Georgia", "Hawaii", "Idaho",
  "Illinois", "Indiana", "Iowa", "Kansas", "Kentucky", "Louisiana", "Maine", "Maryland", "Massachusetts", "Michigan", "Minnesota",
  "Mississippi", "Missouri", "Montana", "Nebraska", "Nevada", "New Hampshire", "New Jersey", "New Mexico", "New York", "North Carolina",
  "North Dakota", "Ohio", "Oklahoma", "Oregon", "Pennsylvania", "Rhode Island", "South Carolina", "South Dakota", "Tennessee", "Texas",
  "Utah", "Vermont", "Virginia", "Washington", "West Virginia", "Wisconsin", "Wyoming",
];

/** The year a question is about: the one year in its title, or the year it closes. */
function questionYear(q: OutsideQuestion): number | null {
  const years = [...q.title.matchAll(/\b(20\d\d)\b/g)].map((m) => Number(m[1]));
  if (years.length === 1) return years[0];
  if (years.length > 1) return null;
  const c = q.closesAt ? Date.parse(q.closesAt) : NaN;
  return Number.isFinite(c) ? new Date(c).getUTCFullYear() : null;
}

/**
 * The election a generic-ballot question is about: the first November election (held by the 8th) on or after the
 * day the question closes. A year the title names must be that one, or the question is refused.
 */
export function ballotCycle(q: OutsideQuestion): number | null {
  const c = q.closesAt ? Date.parse(q.closesAt) : NaN;
  if (!Number.isFinite(c)) return null;
  const d = new Date(c);
  let y = d.getUTCFullYear();
  if (y % 2 === 1) y += 1;
  else if (c > Date.UTC(y, 10, 8, 23, 59)) y += 2;
  const named = [...q.title.matchAll(/\b(20\d\d)\b/g)].map((m) => Number(m[1]));
  if (named.some((n) => n !== y)) return null;
  return y;
}

/** What poll list a question needs, or null when it is not one of the four kinds (strict). */
export function matchPollQuestion(q: OutsideQuestion): PollAsk | null {
  const t = q.title;
  if (/\b(uk|britain|canada|france|germany|japan|australia|israel|india|mexico|brazil|korea|italy|spain|poland|argentina)\b/i.test(t)) return null;
  if (/\bfavou?rab/i.test(t)) return null;
  // Trump's job approval.
  const stateIn = STATES.some((s) => new RegExp(`\\b${s}\\b`, "i").test(t));
  if (/\bapproval\b/i.test(t)) {
    if (!/\btrump\b/i.test(t)) return null;
    // Another Trump, a sub-group, a state, an issue, a comparison, or a pollster's own number.
    if (/\b(melania|ivanka|eric|barron|lara|jr|junior)\b/i.test(t) || stateIn) return null;
    if (/\b(vance|congress|supreme court|economy|immigration|inflation|tariffs?|handling|among|voters in|than|vs\.?|versus|gallup|rasmussen|quinnipiac|yougov|ipsos|emerson|net approval)\b/i.test(t)) return null;
    if (/\bdisapprov/i.test(t)) return { kind: "approval", type: "approval", subject: "Donald Trump", choice: "Disapprove", deadline: false };
    const deadline = /\b(how (low|high)|go|hit|reach|by|before|lowest|highest|any time|at any point)\b/i.test(t);
    return { kind: "approval", type: "approval", subject: "Donald Trump", choice: "Approve", deadline };
  }
  // The generic congressional ballot.
  if (/\bgeneric (congressional )?ballot\b/i.test(t)) {
    if (stateIn) return null;
    const cycle = ballotCycle(q);
    return cycle ? { kind: "generic", type: "generic-ballot", subject: String(cycle) } : null;
  }
  // A presidential primary or nomination: the title must say "president", and name no state or other office.
  const party = t.match(/\b(democratic|republican)\b.*\b(presidential )?(nominee|nomination|primary)\b/i);
  if (party && /\bpresident/i.test(t)) {
    if (stateIn || /\b(vp|vice|running mate|state|senate|senator|governor|house|congress\w*|mayor|district|attorney|secretary|seat|special)\b/i.test(t)) return null;
    // Questions about the nominee's traits, not who it is.
    if (/\b(woman|female|man|male|age|old|older|younger|born|gender|religion|race|ethnicity|margin|delegates?|ballots?)\b/i.test(t)) return null;
    const year = (t.match(/\b(2028|2032)\b/) ?? [])[1];
    if (!year) return null;
    const p = party[1][0].toUpperCase() + party[1].slice(1).toLowerCase();
    return { kind: "primary", type: "presidential-primary", subject: `${year} ${p}` };
  }
  // A named Senate or governor's race (general election).
  const office = /\bsenate\b/i.test(t) ? "us-senator" : /\bgovernor|gubernatorial\b/i.test(t) ? "governor" : null;
  if (office) {
    if (/\b(primary|nominee|nomination|runoff|control|majority|seats?|flip|margin|by \d|turnout|recall|state senate|district|special|lieutenant|lt\.?|house|mayor)\b/i.test(t)) return null;
    const states = STATES.filter((s) => new RegExp(`\\b${s}\\b`, "i").test(t) && !(s === "Virginia" && /\bwest virginia\b/i.test(t)) && !(s === "Washington" && /washington,? d\.?c/i.test(t)));
    if (states.length !== 1) return null;
    const year = questionYear(q);
    if (!year) return null;
    return { kind: "race", type: office, subject: `${year} ${states[0]}` };
  }
  return null;
}

// ---- averaging ----

const POP_RANK: Record<string, number> = { lv: 0, rv: 1, v: 2, a: 3 };

/** The newest poll from each pollster on this subject (likely voters preferred when one poll is reported several ways). */
export function latestPerPollster(polls: Poll[], ask: PollAsk, now: number): Poll[] {
  const since = new Date(now - WINDOW_DAYS * 86400_000).toISOString().slice(0, 10);
  const today = new Date(now).toISOString().slice(0, 10);
  const by = new Map<string, Poll>();
  for (const p of polls) {
    if (p.type !== ask.type || p.subject !== ask.subject || p.partisan) continue;
    if (p.end < since || p.end > today) continue;
    const kept = by.get(p.pollster);
    const rank = (x: Poll) => POP_RANK[x.population ?? ""] ?? 9;
    if (!kept || p.end > kept.end || (p.end === kept.end && rank(p) < rank(kept))) by.set(p.pollster, p);
  }
  return [...by.values()].sort((a, b) => (a.end < b.end ? 1 : a.end > b.end ? -1 : 0)).slice(0, MAX_POLLS);
}

/** A plain average of each choice across the polls that list it, with how many polls that is. */
export function averageChoices(polls: Poll[]): Array<{ choice: string; avg: number; n: number }> {
  const sums = new Map<string, { sum: number; n: number }>();
  for (const p of polls) {
    for (const a of p.answers) {
      const s = sums.get(a.choice) ?? { sum: 0, n: 0 };
      s.sum += a.pct;
      s.n += 1;
      sums.set(a.choice, s);
    }
  }
  return [...sums.entries()]
    .map(([choice, s]) => ({ choice, avg: Math.round((s.sum / s.n) * 10) / 10, n: s.n }))
    .sort((a, b) => b.avg - a.avg);
}

// ---- approval ranges ----

export type Range = { lo: number; hi: number };

/** An approval outcome label as a range: "<36.5", "36.5–36.9", "38.5+", "at least 38", "38.0 or higher". */
export function parseRange(label: string): Range | null {
  const l = label.replace(/−/g, "-").replace(/%/g, "").trim().toLowerCase();
  let m = l.match(/^(?:<|less than|under|below)\s*(\d+(?:\.\d+)?)$/);
  if (m) return { lo: -Infinity, hi: Number(m[1]) - 1e-9 };
  m = l.match(/^(\d+(?:\.\d+)?)\s*(?:–|-|to)\s*(\d+(?:\.\d+)?)$/);
  if (m) return { lo: Number(m[1]), hi: Number(m[2]) };
  m = l.match(/^(?:(\d+(?:\.\d+)?)\s*(?:\+|or (?:more|higher|above))|(?:≥|>=|at least)\s*(\d+(?:\.\d+)?))$/);
  if (m) return { lo: Number(m[1] ?? m[2]), hi: Infinity };
  return null;
}

/** The labels whose range holds a figure (rounded to one decimal, as the aggregators publish). */
export function rangesHolding(labels: string[], x: number): string[] {
  const r = Math.round(x * 10) / 10;
  return labels.filter((l) => {
    const range = parseRange(l);
    return range != null && r >= range.lo - 1e-9 && r <= range.hi + 1e-9;
  });
}

/** The aggregator a question's rules settle on, by name, or null. */
export function settlesOn(rules: string): string | null {
  const names: Array<[RegExp, string]> = [
    [/realclear(polling|politics)|\brcp\b/i, "RealClearPolling's average"],
    [/silver bulletin|nate silver/i, "Silver Bulletin's average"],
    [/new york times|nytimes|\bnyt\b/i, "The New York Times's average"],
    [/fivethirtyeight|\b538\b/i, "FiveThirtyEight's average"],
    [/\bgallup\b/i, "Gallup's poll"],
    [/economist/i, "The Economist's tracker"],
    [/decision desk|\bddhq\b/i, "Decision Desk HQ's average"],
  ];
  const hit = names.filter(([re]) => re.test(rules ?? ""));
  return hit.length === 1 ? hit[0][1] : null;
}

// ---- reads ----

const POP_NAME: Record<string, string> = { lv: "likely voters", rv: "registered voters", a: "adults", v: "voters" };

function pollLine(p: Poll, choices: string[]): string {
  const parts = choices.map((c) => {
    const a = p.answers.find((x) => x.choice === c);
    return a ? `${c} ${a.pct}%` : null;
  }).filter(Boolean);
  return `${p.pollster} (${p.end}${p.population ? `, ${POP_NAME[p.population] ?? p.population}` : ""}): ${parts.join(", ")}`;
}

export function buildReads(q: OutsideQuestion, ask: PollAsk, polls: Poll[], now: number): OutsideRead[] {
  const recent = latestPerPollster(polls, ask, now);
  if (recent.length < 2) return [];
  const avgs = averageChoices(recent);
  const newest = recent[0].end;
  const asOf = new Date(`${newest}T23:59:00Z`).toISOString();
  const base = {
    id: "votehub-polls",
    source: "VoteHub (public poll list)",
    url: PAGE,
    asOf: Date.parse(asOf) > now ? new Date(now).toISOString() : asOf,
  };
  const latest = recent.slice(0, 3);
  if (ask.kind === "approval") {
    const want = avgs.find((a) => a.choice === ask.choice);
    if (!want) return [];
    const agg = settlesOn(q.rules);
    const labels = q.outcomes.map((o) => o.label);
    const inside = ask.deadline ? [] : rangesHolding(labels, want.avg);
    return [{
      ...base,
      label: `Average of the latest Trump ${ask.choice.toLowerCase()} polls`,
      value: `${want.avg}% ${ask.choice.toLowerCase()} (${want.n} polls, newest ${newest})`,
      detail:
        `A plain average of the newest poll from each of ${want.n} pollsters in the last ${WINDOW_DAYS} days. Latest: ${latest.map((p) => pollLine(p, [ask.choice])).join("; ")}. ` +
        (inside.length === 1 ? `That figure would fall in "${inside[0]}". ` : "") +
        (agg
          ? `This question settles on ${agg}, which picks its own polls and dates, so the two can differ by several points and the range this average falls in need not be the one the question settles in.`
          : `This is not the average any exchange settles on; aggregators pick their own polls and can differ by several points.`) +
        (ask.deadline ? ` The question asks whether a level is reached at any point, which an average of today's polls does not answer.` : ""),
    }];
  }
  if (ask.kind === "generic") {
    const d = avgs.find((a) => /^dem/i.test(a.choice));
    const r = avgs.find((a) => /^rep/i.test(a.choice));
    if (!d || !r) return [];
    const lead = Math.round((d.avg - r.avg) * 10) / 10;
    return [{
      ...base,
      label: `Generic congressional ballot, average of the latest polls (${ask.subject})`,
      value: `Democrats ${d.avg}%, Republicans ${r.avg}% (${lead >= 0 ? "Democrats" : "Republicans"} +${Math.abs(lead)})`,
      detail:
        `The "generic ballot" asks which party's candidate for Congress people would vote for, without naming candidates. This is a plain average of the newest poll from each of ${recent.length} pollsters in the last ${WINDOW_DAYS} days. Latest: ${latest.map((p) => pollLine(p, p.answers.map((a) => a.choice))).join("; ")}. ` +
        (settlesOn(q.rules) ? `This question settles on ${settlesOn(q.rules)}, not this average.` : `Poll averages differ by which polls they include.`),
    }];
  }
  // Primary or race: the options named by our outcome labels.
  const choices = avgs.map((a) => a.choice);
  const named = q.outcomes
    .map((o) => {
      const hits = choices.filter((c) => labelsAgree(o.label, c));
      if (hits.length !== 1) return null;
      if (q.outcomes.filter((other) => labelsAgree(other.label, hits[0])).length !== 1) return null;
      return { label: o.label, ...avgs.find((a) => a.choice === hits[0])! };
    })
    .filter((x): x is { label: string; choice: string; avg: number; n: number } => x != null);
  if (!named.length) return [];
  const shown = named.slice(0, 6);
  const what = ask.kind === "primary" ? `the ${ask.subject} presidential primary` : `the ${ask.subject} ${ask.type === "us-senator" ? "Senate" : "governor's"} race`;
  return [{
    ...base,
    label: `Average of the latest polls of ${what}`,
    value: shown.map((x) => `${x.choice} ${x.avg}%`).join(", "),
    detail:
      `A plain average of the newest poll from each of ${recent.length} pollsters in the last ${WINDOW_DAYS} days (each name averaged over the polls that list it: ${shown.map((x) => `${x.n}`).join(", ")} polls). ` +
      (ask.kind === "primary"
        ? `A share of a primary poll is not a chance of winning the nomination: many voters are undecided this early and the field changes.`
        : `A poll lead is not a chance of winning: polls of a race have missed by several points.`),
  }];
}

// ---- fetching ----

const cache = new Map<string, { at: number; polls: Poll[] }>();

/** Clears the kept lists (for tests). */
export function resetCache(): void {
  cache.clear();
}

export const readPolls: OutsideReader = async (question, now) => {
  try {
    const ask = matchPollQuestion(question);
    if (!ask) return [];
    let kept = cache.get(ask.type);
    if (!kept || now - kept.at > KEEP_MS) {
      const from = new Date(now - (WINDOW_DAYS + 5) * 86400_000).toISOString().slice(0, 10);
      const res = await politeFetch(`${API}?poll_type=${encodeURIComponent(ask.type)}&from_date=${from}&limit=${LIMIT}`, {
        headers: { "User-Agent": "PulseDesk/1.0", Accept: "application/json" },
        signal: AbortSignal.timeout(8000),
      });
      if (res.status !== 200) return [];
      if (!/json/i.test(res.headers.get("content-type") ?? "")) return [];
      kept = { at: now, polls: parsePolls(await res.json()) };
      cache.set(ask.type, kept);
    }
    return buildReads(question, ask, kept.polls, now);
  } catch {
    return [];
  }
};

export default readPolls;

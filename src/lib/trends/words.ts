// earn6: the words of a yearly or quarterly report against the last four of the same company, and the finders of eight subjects
// (register 2026-12-30-earn6-document-words). UNTESTED: no real passage has been read. A subject may be used on a page only
// after the 300 passages are judged (scripts/earn6-corpus.mjs). Pure. No paid model reads a paper.
import { createHash } from "node:crypto";
import { goingConcern, normalizeSentence, sections, splitSentences } from "../filings/define.ts";

export const WORDS_VERSION = 1;
export const SUBJECTS = ["demand", "prices", "hiring", "layoffs", "backlog", "supply", "customers", "going-concern"] as const;
export type Subject = (typeof SUBJECTS)[number];
export const PARTS = ["risk", "talk", "business"] as const;
export type PartName = (typeof PARTS)[number];
export const KEEP = Object.freeze({ passages: 12, chars: 300, earlier: 4, least: 2 });

/** What could happen, against what did. A risk section is almost all of the first kind. */
const MAYBE = /\b(may|might|could|would|can|if|unless|potential(?:ly)?|there can be no assurance|no assurance|expos(?:e|es|ed) (?:us )?to)\b/i;
const DOES: Readonly<Record<Exclude<Subject, "going-concern">, RegExp>> = {
  demand: /\b(?:(?:increas|decreas|declin|reduc|lower|higher|weak|soft|strong|slow|grow)\w*\s+(?:\w+\s+){0,4}demand|demand\s+(?:\w+\s+){0,6}(?:increas|decreas|declin|weaken|soften|strengthen|slow|grew|grown|rose|fell|improv)\w*)\b/i,
  prices: /\b(?:(?:price|pricing)\s+(?:increases?|decreases?|reductions?|cuts?|actions?)|(?:increas|decreas|rais|lower|reduc|cut)\w*\s+(?:\w+\s+){0,3}(?:selling\s+)?prices|(?:higher|lower)\s+(?:average\s+)?(?:selling\s+)?pric(?:es|ing))\b/i,
  hiring: /\b(?:hir(?:ed|ing)\s+(?:of\s+)?(?:\w+\s+){0,4}(?:employees|personnel|staff|people|headcount)|(?:increas|grow|add)\w*\s+(?:\w+\s+){0,3}(?:headcount|employees|personnel)|headcount\s+(?:increas|grew|rose)\w*)\b/i,
  layoffs: /\b(?:lay-?offs?|laid off|workforce reductions?|reductions? in (?:force|workforce|headcount)|reduc(?:ed|ing) (?:our |its |the )?(?:\w+\s+)?(?:workforce|headcount)|eliminat(?:ed|ing|ion of)\s+(?:\w+\s+){0,4}(?:positions|jobs|roles)|severance)\b/i,
  backlog: /\b(?:backlog|remaining performance obligations?)\b/i,
  supply: /\b(?:supply (?:chain )?(?:shortages?|constraints?|disruptions?|delays?)|shortages? of|component shortages?|longer lead times|lead times\s+(?:\w+\s+){0,3}(?:increas|lengthen|improv|shorten)\w*|(?:unable|inability) to (?:obtain|source))\b/i,
  customers: /\b(?:(?:accounted for|represented|comprised)\s+(?:\w+\s+){0,3}\d{1,3}(?:\.\d+)?%\s+(?:or more\s+)?of\s+(?:\w+\s+){0,5}(?:revenues?|sales|receivables?)|(?:one|two|three|four|five|ten|\d+)\s+(?:largest\s+)?customers?\s+(?:\w+\s+){0,3}(?:accounted|represented|comprised))\b/i,
};
export type Said = { subject: Subject; happened: boolean };
/** Every subject a sentence is about, and whether it says that it happened or only that it could. */
export function saidIn(sentence: string): Said[] {
  if (sentence.length > 1200) return [];
  const happened = !MAYBE.test(sentence), out: Said[] = [];
  for (const [subject, re] of Object.entries(DOES)) {
    if (!re.test(sentence)) continue;
    if (subject === "customers" && !/customer|distributor|reseller|payor/i.test(sentence)) continue;
    out.push({ subject: subject as Subject, happened });
  }
  // the registered warning's own finder: "substantial doubt" beside "going concern", and not the sentence that explains the rule
  if (goingConcern(sentence)) out.push({ subject: "going-concern", happened: !/\b(whether|if|evaluat\w*|no substantial doubt|not raise substantial doubt|alleviat\w*)\b/i.test(sentence) });
  return out;
}

// ---------------------------------------------------------------- version 2 (earn7, register 2026-12-31-earn7-kept-sentences-lot)
// Written on the 90 clear sentences of that lot's first half only. Judged beside version 1 on the half kept apart. No page and no
// reader uses it.
/** A sentence that explains a measure or lists what could matter tells of nothing that happened. */
const EXPLAINS = /\b(we define|is defined as|are defined as|represents? (?:operating )?(?:costs|expenses|expenditures|charges)|excluding, as applicable|subject to (?:\w+ )?risks?|various factors|including,? but not limited to|risks and uncertainties|labor availability, supply)\b/i;
const PAY = /\b(?:payments? to|increases? in|increased|higher|growth in|additions? to)\s+(?:\w+\s+){0,4}(?:employees?|personnel)(?:\s+and\s+\w+)?(?:[ -]related)?(?:\s+(?:costs?|expenses?|compensation|spend(?:ing)?))?/gi;
const MORE: Readonly<Partial<Record<Subject, RegExp>>> = {
  demand: /\b(?:(?:increas|decreas|declin|lower|higher|reduc|fewer|grow)\w*\s+(?:(?!cost|expense)\w+\s+){0,3}(?:sales |unit |order |testing |shipment )?(?:volumes?|shipments|usage|adoption|traffic)|(?:sales|unit|order|shipment|testing)\s+volumes?\s+(?:\w+\s+){0,2}(?:increas|decreas|declin|grew|fell|rose)\w*|(?:gallons|units|tons|barrels) (?:sold|shipped)\s+(?:[\w.,%]+\s+){0,12}?(?:increas|decreas|declin|grew|fell|rose)\w*)\b/i,
  prices: /\b(?:(?:un)?favorable\s+(?:pric(?:e|ing))|new pricing|lower[- ]priced|pricing\s+(?:\w+\s+){0,2}(?:improv|increas|decreas|declin)\w*)\b/i,
  hiring: /\b(?:employee|staff|headcount|personnel) additions\b/i,
  supply: /\bsupply[- ]chain (?:issues?|challenges?|problems?)\b/i,
};
export function saidIn2(sentence: string): Said[] {
  if (sentence.length > 1200) return [];
  const explains = EXPLAINS.test(sentence), told = sentence.replace(/\banticipated (?:increase|decrease|growth) in demand\b/gi, ""), was = saidIn(told), out: Said[] = [];
  for (const subject of SUBJECTS) {
    const old = was.find((x) => x.subject === subject), more = MORE[subject]?.test(told) === true;
    // more pay for the people it has is not more people
    if (subject === "hiring" && old && !more && !saidIn(told.replace(PAY, "").replace(/\bhiring personnel, raising capital\b/i, "")).some((x) => x.subject === "hiring")) continue;
    if (old || more) out.push({ subject, happened: (old?.happened ?? !MAYBE.test(told)) && !(explains && subject !== "going-concern") });
  }
  return out;
}

/** Names a subject, whatever is said of it. */
export const NEAR = /\b(demand|pric(?:e|es|ing)|hir(?:e|ed|ing)|headcount|lay-?offs?|workforce|backlog|suppl(?:y|ier|iers)|shortages?|customers?|going concern)\b/i;

/** The three parts of a report: risk factors, management's discussion, the business section (yearly reports only). */
export function partsOf(text: string, form: string): Partial<Record<PartName, string>> {
  const s = sections(text, form), out: Partial<Record<PartName, string>> = {}, quarterly = /^10-Q/i.test(form);
  const risk = quarterly ? s.QII1A : s["1A"], talk = quarterly ? s.Q2 : s["7"], business = quarterly ? undefined : itemOne(text);
  if (risk) out.risk = risk;
  if (talk) out.talk = talk;
  if (business) out.business = business;
  return out;
}
/** Item 1 of a yearly report: the longest stretch from its heading to the next item's. */
function itemOne(text: string): string | undefined {
  const lines = text.split("\n"), heads = lines.flatMap((l, i) => { const m = /^\s*item\s*(\d{1,2}[a-c]?)\s*[.:\-–—]?\s*(.{0,120})$/i.exec(l); return m && l.trim().length < 160 ? [{ i, id: m[1].toUpperCase() }] : []; });
  let best = "";
  heads.forEach((h, k) => { if (h.id !== "1") return; const body = lines.slice(h.i + 1, heads[k + 1]?.i ?? lines.length).join("\n"); if (body.length > best.length) best = body; });
  return best.length >= 200 ? best : undefined;
}

/** Four bytes of a sentence with its figures and dates taken out: enough to tell two sentences of one company apart. */
const MONTH = /\b(january|february|march|april|may|june|july|august|september|october|november|december)\b/g;
export function markOf(sentence: string): string | null {
  const n = normalizeSentence(sentence)?.replace(MONTH, "").replace(/#+/g, "").replace(/\s+/g, " ").trim();
  return n && n.split(" ").length >= 4 ? createHash("sha1").update(n).digest("hex").slice(0, 8) : null;
}
/** The business section is in yearly reports only, so four reports hold it once: it is searched, never compared. */
export type Marks = { form: string; risk?: string[]; talk?: string[] };
/** new: in none of the last four reports. said: it could not be compared. lot: one sentence drawn by lot that names a subject and no finder took, for the corpus. What is gone is counted, not quoted: whole texts are not kept. */
export type Passage = [part: PartName, subject: Subject | null, how: "new" | "said" | "lot", sentence: string];
export type Read = {
  marks: Marks; compared: number;
  n: Partial<Record<PartName, { sentences: number; fresh: number | null; gone: number | null }>> & { said: Partial<Record<Subject, [happened: number, could: number]>> };
  passages: Passage[];
};
const cut = (s: string) => { const t = s.replace(/\s+/g, " ").trim(); return t.length <= KEEP.chars ? t : `${t.slice(0, KEEP.chars - 1)}…`; };

/** Marks as bytes: two counts, then four bytes a sentence. */
export function packMarks(m: Marks): Buffer {
  const head = Buffer.alloc(4), a = m.risk ?? [], b = m.talk ?? [];
  head.writeUInt16BE(Math.min(65_535, a.length), 0); head.writeUInt16BE(Math.min(65_535, b.length), 2);
  return Buffer.concat([head, Buffer.from([...a.slice(0, 65_535), ...b.slice(0, 65_535)].join(""), "hex")]);
}
export function unpackMarks(form: string, b: Buffer): Marks {
  const na = b.readUInt16BE(0), nb = b.readUInt16BE(2), at = (i: number) => b.subarray(4 + 4 * i, 8 + 4 * i).toString("hex");
  return { form, risk: Array.from({ length: na }, (_, i) => at(i)), talk: Array.from({ length: nb }, (_, i) => at(na + i)) };
}

/** One report against the marks of the company's earlier ones, newest first (four at most). With fewer than two, nothing is said to be new or gone. */
export function readWords(text: string, form: string, earlier: readonly Marks[]): Read | null {
  const yearly = (f: string) => /^10-K/i.test(f), parts = partsOf(text, form), marks: Marks = { form }, said: Read["n"]["said"] = {}, n: Read["n"] = { said }, found: Passage[] = [], last = earlier.slice(0, KEEP.earlier);
  if (!Object.keys(parts).length) return null;
  let compared = 0, lot: [mark: string, passage: Passage] | null = null;
  for (const part of PARTS) {
    const body = parts[part]; if (!body) continue;
    // Like with like: many quarterly reports leave the risk section out, so its new sentences need a yearly report among the
    // four; the discussion needs one of the same kind.
    const old = part === "business" ? [] : last.filter((m) => m[part]?.length), like = old.find((m) => (part === "risk" ? yearly(m.form) : yearly(m.form) === yearly(form)));
    const can = last.length >= KEEP.least && like != null, known = new Set(old.flatMap((m) => m[part as "risk" | "talk"]!)), mine = new Set<string>();
    let fresh = 0;
    for (const s of splitSentences(body)) {
      const mark = markOf(s); if (!mark || mine.has(mark)) continue;
      mine.add(mark);
      const isNew = can && !known.has(mark), subjects = saidIn(s);
      if (isNew) fresh++;
      for (const x of subjects) { const c = (said[x.subject] ??= [0, 0]); c[x.happened ? 0 : 1]++; }
      if (!subjects.length && s.length >= 40 && NEAR.test(s) && (!lot || mark < lot[0])) lot = [mark, [part, null, "lot", cut(s)]];
      const told = subjects.find((x) => x.happened);
      if (told && (isNew || !can)) found.push([part, told.subject, isNew ? "new" : "said", cut(s)]);
      else if (isNew && part === "risk" && s.length >= 60) found.push([part, subjects[0]?.subject ?? null, "new", cut(s)]);
    }
    if (can) compared = last.length;
    if (part !== "business") marks[part] = [...mine];
    n[part] = { sentences: mine.size, fresh: can ? fresh : null, gone: can && yearly(like.form) === yearly(form) ? like[part as "risk" | "talk"]!.filter((m) => !mine.has(m)).length : null };
  }
  const order = (p: Passage) => (p[1] === "going-concern" ? 0 : p[1] && p[2] === "new" ? 1 : p[1] ? 2 : 3), seen = new Map<string, number>();
  // at most three of one subject, so one long table of customers cannot take every place
  const passages = found.sort((a, b) => order(a) - order(b)).filter((p) => { const k = p[1] ?? "none", c = seen.get(k) ?? 0; seen.set(k, c + 1); return c < 3; }).slice(0, KEEP.passages - 1);
  if (lot) passages.push(lot[1]);
  return { marks, compared, n, passages };
}

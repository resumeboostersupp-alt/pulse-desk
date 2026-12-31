// The revenue-growth history run, in the parts both drivers share (register family revgrowth-2026-12-08;
// research/revgrowth-design.md section 9). Pure: lines and stored packs in, rows and the results file out.
//
// TWO DRIVERS, ONE PROCEDURE. scripts/backtest-revgrowth.mjs reads the SEC's Financial Statement Data Sets from zips on
// a disk (the Actions runner, which has no SEC contact to declare); revgrowth-history.server.ts reads the same files
// on the deployed server, where the contact is set, one file a pass, and keeps only what the registered parser keeps.
// Everything that decides a figure is here or in revgrowth-fsds.ts / revgrowth-score.ts and is the same code for both:
//   foldFile + panelRows   the script's own fold (moved here unchanged): a file's lines into the companies' vintages,
//                          then every company's decision rows, in the order the companies first appear;
//   FilePacker             the same file read once, kept as compact packs (every kept-form filing, and the revenue
//                          facts the parser would stage for it), split by company into PARTS groups;
//   foldPacks              a group's packs, files oldest first, through the SAME addFiling / addFact / commit calls in
//                          the same order, then decisionsOf: the rows of that group's companies;
//   mergeRows              the groups' rows back into the script's order (by where each company first appears).
// revgrowth-history.test.ts holds the proof the design note promises: on made-up files with restatements, amendments,
// repeated accession numbers and other tags, mergeRows(foldPacks(...)) is the same list, bit for bit, as panelRows.
//
// What a pack leaves out, and why it cannot matter: the company's name and SIC code (no rule reads them) and the tags
// outside the revenue list (EXTRA_TAGS: kept by the script for the extras entry, which no code scores yet; decisionsOf
// reads the revenue series only, and commit() folds each series on its own). The order in which filings first received
// a kept fact of ANY series is stored (`ord`), because commit() breaks a tie of equal acceptance times by it.
import { REVENUE_TAGS } from "./feed-math.ts";
import { addFact, addFiling, commit, decisionsOf, headerOf, newCompany, parseNum, parseSub, type Company, type Filing, type Header } from "./revgrowth-fsds.ts";
import { entryLine, scorePanel, type EntryLine, type RevgrowthResults, type Row, type Scored } from "./revgrowth-score.ts";
import type { Pace, RevClass } from "./revgrowth.ts";

/** Groups the companies are split into (by a hash of the CIK), so one pass never holds the whole history. */
export const PARTS = 32;
export function partOf(cik: string, parts: number = PARTS): number {
  let h = 2166136261;
  for (let i = 0; i < cik.length; i++) h = Math.imul(h ^ cik.charCodeAt(i), 16777619);
  return (h >>> 0) % parts;
}

/** 2012q1 .. the newest calendar quarter that has ended. */
export function fileNames(today: Date = new Date()): string[] {
  const out: string[] = [];
  const y1 = today.getUTCFullYear();
  const q1 = Math.floor(today.getUTCMonth() / 3); // quarters fully ended this year
  for (let y = 2012; y <= y1; y++) for (let q = 1; q <= 4; q++) if (y < y1 || q <= q1) out.push(`${y}q${q}`);
  return out;
}

const SUB_COLUMNS = ["adsh", "accepted", "form", "period"] as const;
const NUM_COLUMNS = ["adsh", "tag", "version", "ddate", "qtrs", "uom", "value"] as const;
export const subColumnsOk = (h: Header | null): boolean => !!h && SUB_COLUMNS.every((k) => h.has(k));
export const numColumnsOk = (h: Header | null): boolean => !!h && NUM_COLUMNS.every((k) => h.has(k));

type Lines = Iterable<string> | AsyncIterable<string>;

// ------------------------------------------------------------------ the script's fold (moved from the script, unchanged)

export type Panel = { companies: Map<string, Company>; files: string[]; panelEnd: string };
export const newPanel = (): Panel => ({ companies: new Map(), files: [], panelEnd: "" });

/** One data-set file's sub.txt and num.txt lines into the panel. Returns the filings kept and the facts kept. */
export async function foldFile(panel: Panel, name: string, sub: Lines, num: Lines): Promise<{ filings: number; kept: number }> {
  const { companies } = panel;
  const byAdsh = new Map<string, Company>();
  let header: Header | null = null;
  for await (const line of sub) {
    if (!header) { header = headerOf(line); continue; }
    const f = parseSub(header, line);
    if (!f) continue;
    const c = companies.get(f.cik) ?? companies.set(f.cik, newCompany(f.cik, f.name)).get(f.cik)!;
    c.name = f.name;
    addFiling(c, f);
    byAdsh.set(f.adsh, c);
    if (f.accepted > panel.panelEnd) panel.panelEnd = f.accepted;
  }
  if (!subColumnsOk(header)) throw new Error(`${name}: sub.txt does not have the expected columns (adsh, form, period, accepted)`);
  let nh: Header | null = null;
  let kept = 0;
  for await (const line of num) {
    if (!nh) { nh = headerOf(line); continue; }
    const f = parseNum(nh, line, (a) => byAdsh.has(a));
    if (!f) continue;
    addFact(byAdsh.get(f.adsh)!, f);
    kept++;
  }
  if (!numColumnsOk(nh)) throw new Error(`${name}: num.txt does not have the expected columns`);
  for (const c of new Set(byAdsh.values())) commit(c);
  panel.files.push(name);
  return { filings: byAdsh.size, kept };
}

/** "Stopped filing": the newest 10-Q/10-K period is more than this long before the newest acceptance time. */
export const STOPPED_DAYS = 485;
function stoppedFiling(c: Company, endMs: number): boolean {
  let newest = "";
  for (const f of c.filings.values()) if ((f.form === "10-Q" || f.form === "10-K") && f.period > newest) newest = f.period;
  return !!newest && endMs - Date.parse(`${newest}T00:00:00Z`) > STOPPED_DAYS * 86_400_000;
}

/** Every company's decision rows, companies in the order they first appeared; and the counts the results file states. */
export function panelRows(panel: Panel): { rows: Row[]; companies: number; stopped: number } {
  const rows: Row[] = [];
  let stopped = 0;
  let withRows = 0;
  const endMs = Date.parse(panel.panelEnd);
  for (const c of panel.companies.values()) {
    const r = decisionsOf(c, panel.panelEnd);
    if (!r.length) continue;
    withRows++;
    if (stoppedFiling(c, endMs)) stopped++;
    for (const x of r) rows.push(x);
  }
  return { rows, companies: withRows, stopped };
}

// ------------------------------------------------------------------ one file kept as compact packs

/** A kept filing: where it sits in the history (file number x 1e6 + its line in sub.txt), its identity, and the
 *  revenue facts the parser stages for it: [rank in REVENUE_TAGS, period end, quarters, value], first-seen order. */
export type PackFiling = { seq: number; adsh: string; cik: string; afs: string; form: string; period: string; accepted: string; ord: number | null; facts: Array<[number, string, number, number]> };
export type Pack = { file: string; part: number; filings: PackFiling[] };
export const SEQ_PER_FILE = 1_000_000;

const REVENUE_RANK = new Map<string, number>(REVENUE_TAGS.map((t, i) => [t, i]));

/**
 * Reads one data-set file exactly as foldFile does (the same parseSub / parseNum, the same accession filter) and keeps
 * what a later fold needs. Feed sub.txt's lines, then num.txt's, then call packs().
 */
export class FilePacker {
  readonly file: string;
  readonly fileIndex: number;
  private subHeader: Header | null = null;
  private numHeader: Header | null = null;
  private line = 0;
  private ord = 0;
  private readonly filings: PackFiling[] = [];
  /** Accession number -> the LAST sub.txt line that carried it (foldFile's byAdsh.set), and its staged facts. */
  private readonly byAdsh = new Map<string, { filing: PackFiling; staged: Map<string, { value: number; rank: number }> }>();
  panelEnd = "";
  /** Kept facts of any wanted tag (what the script logs) and of the revenue tags (what is stored). */
  kept = 0;
  revenueFacts = 0;
  /** Accession numbers that appear under two companies in one file: none are expected; the count is reported. */
  oddAdsh = 0;

  constructor(file: string, fileIndex: number) {
    this.file = file;
    this.fileIndex = fileIndex;
  }

  subLine(line: string): void {
    if (!this.subHeader) { this.subHeader = headerOf(line); return; }
    const n = this.line++;
    const f = parseSub(this.subHeader, line);
    if (!f) return;
    const filing: PackFiling = { seq: this.fileIndex * SEQ_PER_FILE + n, adsh: f.adsh, cik: f.cik, afs: f.afs, form: f.form, period: f.period, accepted: f.accepted, ord: null, facts: [] };
    this.filings.push(filing);
    const had = this.byAdsh.get(f.adsh);
    if (had && had.filing.cik !== f.cik) this.oddAdsh++;
    // The staged facts belong to the accession number; a repeated line moves them to the company of the last one.
    this.byAdsh.set(f.adsh, { filing, staged: had?.staged ?? new Map() });
    if (f.accepted > this.panelEnd) this.panelEnd = f.accepted;
  }

  numLine(line: string): void {
    if (!this.numHeader) { this.numHeader = headerOf(line); return; }
    const f = parseNum(this.numHeader, line, (a) => this.byAdsh.has(a));
    if (!f) return;
    this.kept++;
    const e = this.byAdsh.get(f.adsh)!;
    if (e.filing.ord == null) e.filing.ord = this.ord++;
    const rank = REVENUE_RANK.get(f.tag);
    if (rank == null) return; // a tag outside the revenue list: not read by any scored entry
    // addFact's rule: within a filing the first tag in the list wins a period; an equal rank keeps the first seen.
    const key = `${f.end}|${f.qtrs}`;
    const have = e.staged.get(key);
    if (!have || rank < have.rank) e.staged.set(key, { value: f.value, rank });
  }

  /** The header checks the script makes after reading each member. Throws with the script's own words. */
  check(): void {
    if (!subColumnsOk(this.subHeader)) throw new Error(`${this.file}: sub.txt does not have the expected columns (adsh, form, period, accepted)`);
    if (!numColumnsOk(this.numHeader)) throw new Error(`${this.file}: num.txt does not have the expected columns`);
  }

  /** The file's packs, one per group of companies (every group is returned, empty or not). */
  packs(parts: number = PARTS): Pack[] {
    this.check();
    for (const e of this.byAdsh.values()) {
      e.filing.facts = [];
      for (const [key, v] of e.staged) {
        const bar = key.lastIndexOf("|");
        e.filing.facts.push([v.rank, key.slice(0, bar), Number(key.slice(bar + 1)), v.value]);
        this.revenueFacts++;
      }
    }
    const out: Pack[] = Array.from({ length: parts }, (_, part) => ({ file: this.file, part, filings: [] }));
    for (const f of this.filings) out[partOf(f.cik, parts)].filings.push(f);
    return out;
  }

  get filingCount(): number {
    return this.byAdsh.size;
  }
}

// A number as JSON keeps exactly (the shortest text that reads back as the same double), except the four values JSON
// cannot hold. They are written as words so a stored row reads back bit for bit.
const enc = (v: number | null): number | string | null => (v == null ? null : Number.isFinite(v) && !Object.is(v, -0) ? v : Number.isNaN(v) ? "NaN" : v === Infinity ? "Inf" : v === -Infinity ? "-Inf" : "-0");
const dec = (v: number | string | null): number | null => (v == null ? null : typeof v === "number" ? v : v === "NaN" ? NaN : v === "Inf" ? Infinity : v === "-Inf" ? -Infinity : -0);

export const packToJson = (p: Pack): string =>
  JSON.stringify({ file: p.file, part: p.part, filings: p.filings.map((f) => [f.seq, f.adsh, f.cik, f.afs, f.form, f.period, f.accepted, f.ord, f.facts.map((x) => [x[0], x[1], x[2], enc(x[3])])]) });

export function packFromJson(text: string): Pack {
  const o = JSON.parse(text) as { file: string; part: number; filings: Array<[number, string, string, string, string, string, string, number | null, Array<[number, string, number, number | string]>]> };
  return { file: o.file, part: o.part, filings: o.filings.map((f) => ({ seq: f[0], adsh: f[1], cik: f[2], afs: f[3], form: f[4], period: f[5], accepted: f[6], ord: f[7], facts: f[8].map((x) => [x[0], x[1], x[2], dec(x[3]) as number]) })) };
}

// ------------------------------------------------------------------ packs -> rows

/** One company's rows with where the company first appears in the history (the script's row order). */
export type CompanyRows = { firstSeq: number; cik: string; stopped: boolean; rows: Row[] };

/**
 * One group's packs (any order; they are taken oldest file first, in `files` order) through the registered fold. Each
 * file replays foldFile's calls for the group's companies: every kept filing in sub.txt order (addFiling), the staged
 * facts filing by filing in the order the filings first received a kept fact (addFact), then commit; then decisionsOf.
 */
export function foldPacks(packs: readonly Pack[], files: readonly string[], panelEnd: string): CompanyRows[] {
  const at = new Map(files.map((f, i) => [f, i]));
  const ordered = packs.filter((p) => at.has(p.file)).slice().sort((a, b) => at.get(a.file)! - at.get(b.file)!);
  const companies = new Map<string, Company>();
  const firstSeq = new Map<string, number>();
  for (const p of ordered) {
    const byAdsh = new Map<string, Company>();
    for (const f of p.filings) {
      let c = companies.get(f.cik);
      if (!c) {
        c = newCompany(f.cik, "");
        companies.set(f.cik, c);
        firstSeq.set(f.cik, f.seq);
      }
      const filing: Filing = { adsh: f.adsh, cik: f.cik, name: "", sic: "", afs: f.afs, form: f.form, period: f.period, accepted: f.accepted };
      addFiling(c, filing);
      byAdsh.set(f.adsh, c);
    }
    const withFacts = p.filings.filter((f) => f.ord != null && f.facts.length).sort((a, b) => (a.ord as number) - (b.ord as number));
    for (const f of withFacts) {
      const c = byAdsh.get(f.adsh)!;
      for (const [rank, end, qtrs, value] of f.facts) addFact(c, { adsh: f.adsh, tag: REVENUE_TAGS[rank], end, qtrs, value });
    }
    for (const c of new Set(byAdsh.values())) commit(c);
  }
  const endMs = Date.parse(panelEnd);
  const out: CompanyRows[] = [];
  for (const c of companies.values()) {
    const rows = decisionsOf(c, panelEnd);
    if (!rows.length) continue;
    out.push({ firstSeq: firstSeq.get(c.cik)!, cik: c.cik, stopped: stoppedFiling(c, endMs), rows });
  }
  return out;
}

/** The groups' rows as the script would have listed them: companies by first appearance, each company's rows in order. */
export function mergeRows(groups: ReadonlyArray<readonly CompanyRows[]>): { rows: Row[]; companies: number; stopped: number } {
  const all = groups.flat().sort((a, b) => a.firstSeq - b.firstSeq);
  const rows: Row[] = [];
  let stopped = 0;
  for (const c of all) {
    if (c.stopped) stopped++;
    for (const r of c.rows) rows.push(r);
  }
  return { rows, companies: all.length, stopped };
}

type RowJson = [string, RevClass, 0 | 1, Array<number | string> | null, number | string | null, number | null, Pace, 0 | 1 | null, number | string | null, number | string | null, 0 | 1 | null, string | null, 0 | 1, 0 | 1 | null, number | string | null, string | null];

export const rowsToJson = (list: readonly CompanyRows[]): string =>
  JSON.stringify(list.map((c) => [c.firstSeq, c.cik, c.stopped ? 1 : 0, c.rows.map((r): RowJson => [r.t, r.cls, r.small ? 1 : 0, r.x ? Array.from(r.x, (v) => enc(v) as number | string) : null, enc(r.grow), r.band, r.pace, r.grew, enc(r.z), enc(r.nextGrowth), r.keptPace, r.knownAt, r.attrition ? 1 : 0, r.yd, enc(r.zd), r.knownAtD])]));

export function rowsFromJson(text: string): CompanyRows[] {
  const list = JSON.parse(text) as Array<[number, string, 0 | 1, RowJson[]]>;
  return list.map(([firstSeq, cik, stopped, rows]) => ({
    firstSeq,
    cik,
    stopped: stopped === 1,
    rows: rows.map((r): Row => ({
      cik, t: r[0], cls: r[1], small: r[2] === 1, x: r[3] ? Float64Array.from(r[3], (v) => dec(v) as number) : null, grow: dec(r[4]), band: r[5], pace: r[6],
      grew: r[7], z: dec(r[8]), nextGrowth: dec(r[9]), keptPace: r[10], knownAt: r[11], attrition: r[12] === 1, yd: r[13], zd: dec(r[14]), knownAtD: r[15],
    })),
  }));
}

// ------------------------------------------------------------------ rows -> the results file

const round = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * 1e6) / 1e6 : v);
const tidy = <T,>(o: T): T => JSON.parse(JSON.stringify(o, (_k, v) => (typeof v === "number" ? (Number.isFinite(v) ? round(v) : null) : v))) as T;

export type Built = { rows: Row[]; files: string[]; missing: string[]; companies: number; stopped: number };
export type Outcome = { results: RevgrowthResults; lines: Record<"a" | "b" | "c" | "d", EntryLine>; text: string; scored: Scored };

/**
 * The registered scoring (scorePanel, once) and the generated file src/lib/revgrowth-results.ts, exactly as the script
 * wrote it. `where` names the place the files were read, for the file's header comment only.
 */
export function scoreAndWrite(b: Built, scoredAt: string, where: string): Outcome {
  const s = scorePanel(b.rows, scoredAt);
  const lines = { a: entryLine("a", s), b: entryLine("b", s), c: entryLine("c", s), d: entryLine("d", s) };
  const first = b.files[0];
  const last = b.files[b.files.length - 1];
  const results: RevgrowthResults = tidy({
    family: "revgrowth-2026-12-08" as const,
    status: "scored" as const,
    scoredAt,
    headline: `Scored on ${s.counts.ok.toLocaleString("en-US")} company-quarters from ${b.companies.toLocaleString("en-US")} SEC filers (${b.stopped.toLocaleString("en-US")} of them later stopped filing), ${first} to ${last}. Keeps growing: ${s.entries.a.all.verdict} (small filers: ${s.entries.a.small.verdict}).`,
    coverage: { files: b.files, missingFiles: b.missing, companies: b.companies, stoppedFiling: b.stopped, decisions: s.counts.decisions, ok: s.counts.ok, lumpy: s.counts.lumpy, small: s.counts.small, firstDecision: s.counts.firstDecision, lastDecision: s.counts.lastDecision },
    scored: s,
  });
  const text = `// GENERATED by the revenue growth history run (register family revgrowth-2026-12-08). Do not edit by hand.
// Scored ${scoredAt} on the SEC's Financial Statement Data Sets (${first} to ${last}), read ${where}.
import type { EntryLine, RevgrowthResults } from "./revgrowth-score.ts";

export const revgrowthResults = ${JSON.stringify(results, null, 1)} as unknown as RevgrowthResults;

export const revgrowthA: EntryLine = ${JSON.stringify(lines.a)};
export const revgrowthB: EntryLine = ${JSON.stringify(lines.b)};
export const revgrowthC: EntryLine = ${JSON.stringify(lines.c)};
export const revgrowthD: EntryLine = ${JSON.stringify(lines.d)};
`;
  return { results, lines, text, scored: s };
}

// ------------------------------------------------------------------ the server run's state, in plain words

export type Stage = "gather" | "panel" | "ready" | "scored";
export type HistoryState = {
  on: boolean;
  /** The file list, fixed the first time the step runs (2012q1 to the newest quarter that had ended then). */
  files: string[] | null;
  /** Files stored, each with what it held. */
  done: Record<string, { filings: number; facts: number; bytes: number; ms: number }>;
  /** Files the SEC has not published (404), as the script lists them. */
  missing: string[];
  /** A file's failed reads so far (anything but 200 or 404; a refusal pauses the host instead). */
  failures: Record<string, { n: number; last: string }>;
  /** audit33: when the SEC refused a file (403). It waits three days while the others are read; it is never called missing. */
  refused?: Record<string, number>;
  /** True once someone has looked at the unexpected 404s and said to go on without those files. */
  allowMissing?: boolean;
  /** The newest acceptance time in the files read. */
  panelEnd: string;
  oddAdsh: number;
  parts: number;
  partsDone: number[];
  panel: { companies: number; stopped: number; rows: number; ms: number };
  stage: Stage;
  /** sha256 of each register entry when the step first ran: scoring refuses if one has changed since. */
  registerHash: Record<string, string> | null;
  scoreAttempts: number;
  scoredAt: string | null;
  startedAt: string | null;
  updatedAt: string | null;
  note: string;
};

export const newState = (): HistoryState => ({ on: false, files: null, done: {}, missing: [], failures: {}, panelEnd: "", oddAdsh: 0, parts: PARTS, partsDone: [], panel: { companies: 0, stopped: 0, rows: 0, ms: 0 }, stage: "gather", registerHash: null, scoreAttempts: 0, scoredAt: null, startedAt: null, updatedAt: null, note: "" });

export const REFUSED_FILE_MS = 3 * 86_400_000;
const unread = (s: HistoryState): string[] => (s.files ?? []).filter((f) => !s.done[f] && !s.missing.includes(f));

/** The next file to read: the first in the list neither stored nor missing, nor refused in the last three days. */
export function nextFile(s: HistoryState, now: number): string | null {
  return unread(s).find((f) => now - (s.refused?.[f] ?? -Infinity) >= REFUSED_FILE_MS) ?? null;
}
/** Files not read only because the SEC refused them a short while ago: the history is not worked out without them. */
export const refusedFiles = (s: HistoryState, now: number): string[] => (nextFile(s, now) == null ? unread(s) : []);

/** Missing files that are not simply "not published yet": every 404 except the newest two files of the list. */
export function unexpectedMissing(s: HistoryState): string[] {
  const files = s.files ?? [];
  return s.missing.filter((f) => files.indexOf(f) < files.length - 2);
}

/** A file is given up on for this pass after this many failed reads in a row; it is still never called missing. */
export const FILE_RETRIES = 5;

/** Where the run stands, in one sentence a visitor can read (health, the Tests tab, the note above the Under $10 lists). */
export function progressText(s: HistoryState | null, scoredHeadline: string | null = null): string {
  if (scoredHeadline) return scoredHeadline;
  if (!s || (!s.on && !s.files)) return "Not yet run. The history is read from SEC filings on the deployed server, one quarterly file at a time; it has not been switched on yet.";
  const total = s.files?.length ?? 0;
  const stored = Object.keys(s.done).length;
  const off = s.on ? "" : " The step is switched off just now.";
  if (s.stage === "scored") return `Scored${s.scoredAt ? ` on ${s.scoredAt.slice(0, 10)}` : ""}; the results file is being added to the site.`;
  if (s.stage === "ready") return `Every file is read (${stored} of ${total}${s.missing.length ? `, ${s.missing.length} not published by the SEC` : ""}) and the ${s.panel.rows.toLocaleString("en-US")} company-quarters are worked out; the four tests are scored next, once, in a server call of their own.${s.scoreAttempts ? ` ${s.scoreAttempts} scoring call${s.scoreAttempts === 1 ? "" : "s"} started so far.` : ""}${off}`;
  if (s.stage === "panel") return `Every file is read (${stored} of ${total}); working out each company's quarters as known at each report: ${s.partsDone.length} of ${s.parts} groups done. Not scored yet.${off}`;
  const stuck = Object.entries(s.failures).find(([f, v]) => v.n >= FILE_RETRIES && !s.done[f]);
  const holes = unexpectedMissing(s);
  if (holes.length && !s.allowMissing && stored + s.missing.length >= total) return `Reading the SEC's quarterly data sets on the deployed server: ${stored} of ${total} files stored, and the SEC answered "not found" for ${holes.length} that should exist (${holes.slice(0, 4).join(", ")}${holes.length > 4 ? ", ..." : ""}). The run has stopped before scoring until that is looked at.${off}`;
  return `Reading the SEC's quarterly data sets on the deployed server: ${stored} of ${total} files stored${stored ? ` (${Object.keys(s.done).sort()[0]} to ${Object.keys(s.done).sort().pop()})` : ""}${s.missing.length ? `, ${s.missing.length} not published` : ""}. Not scored yet; no chance is shown on any card until it is.${stuck ? ` The file ${stuck[0]} has not been readable ${stuck[1].n} times (${stuck[1].last}).` : ""}${off}`;
}

// The collector step "revgrowth history": the revenue-growth history test (register family revgrowth-2026-12-08) run
// where the SEC contact already is, the deployed server (owner 2026-12-08: "SEC is already connected"). The pure parts
// and the proof that this is the script's procedure are in revgrowth-history.ts; the written-down differences are in
// research/revgrowth-design.md section 9.
//
// HOST AND PACE. www.sec.gov only (the quarterly Financial Statement Data Sets), through the site's one SEC request
// function (outside/sec-facts.ts secRequest: the declared contact header, nothing asked without it, a 403 or 429
// throws) and the shared refusal record (company-fundamentals.server.ts: a refusal stops every SEC read on the site for
// a day, this step included, and this step's own refusal stops the others). ONE request per file, one file at a time,
// at least a second between two files: at most 1 request a second and in practice one every 10 to 40 seconds, beside
// the "sec figures" step's at most 2 a second to data.sec.gov. Together at most 3 a second against the SEC's limit of
// 10. Never from a builder's machine: without the contact (set on the deployed server only) nothing is requested.
//
// STAGES (kv "revgrowth-history" holds the cursor; table revgrowth_store, migration 0076, holds the data):
//   gather  one file a pass in the collector, several in a call of its own: download the zip, read sub.txt and num.txt
//           through the registered parser, keep every kept-form filing and its revenue facts as 32 small packs.
//           A file the SEC has not published (404) is listed as missing, as the script does; any other failure is
//           tried again on a later pass and never called missing.
//   panel   one group of companies at a time: its packs through the registered fold into decision rows, kept.
//   score   once, when a pass has SCORE_FLOOR_MS to itself: the registered scorePanel on the rows in the script's
//           order; the results go to kv "revgrowth-history-results" and out through /api/jobs?revgrowth=results as
//           the text of src/lib/revgrowth-results.ts for the normal patch route. Scored once: never again.
//           A 404 for any file but the newest two stops the run before scoring until it is looked at.
// Switched on and off with /api/jobs?mode=revgrowth-on|revgrowth-off (off by default).
import { createHash } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import type { Sql } from "./db.ts";
import { claimRun, finishRun, holderName } from "./run-lock.ts";
import { SecRefused, secRequest } from "./outside/sec-facts.ts";
import { REVGROWTH_IDS } from "./revgrowth-score.ts";
import { FILE_RETRIES, FilePacker, fileNames, foldPacks, mergeRows, newState, nextFile, refusedFiles, packFromJson, packToJson, progressText, rowsFromJson, rowsToJson, scoreAndWrite, unexpectedMissing, type CompanyRows, type HistoryState, type Pack } from "./revgrowth-history.ts";
import { eachLine } from "./revgrowth-zip.server.ts";

export const STATE_KEY = "revgrowth-history";
export const RESULTS_KEY = "revgrowth-history-results";
export const CLAIM_KEY = "revgrowth-history-claim";
export const FSDS_HOST = "https://www.sec.gov/files/dera/data/financial-statement-data-sets/";

/** A file is not started with less than this left in the pass (download, inflate, parse and store). */
export const GATHER_FLOOR_MS = 45_000;
/** A group of companies is not started with less than this left. */
export const PANEL_FLOOR_MS = 25_000;
/** Scoring is not started with less than this left: it cannot be resumed, so it needs a pass nearly to itself. */
export const SCORE_FLOOR_MS = 200_000;
/** The pause between two files (the script's own). */
export const FILE_GAP_MS = 1_000;
/** A zip larger than this is not read into memory (the largest quarterly file is well under it). */
export const MAX_ZIP_BYTES = 400 * 1024 * 1024;

type RegisterEntry = { id?: string; [k: string]: unknown };
export type HistoryDeps = {
  fetch?: typeof fetch;
  /** The register's entries (default: research/register.json, inlined at build time). */
  register?: () => Promise<RegisterEntry[]>;
  /** Whether the SEC contact is declared (default: sec-contact.ts). */
  contact?: boolean;
  /** Whether the committed results file already says "scored" (default: the file itself). */
  fileScored?: boolean;
  gapMs?: number;
  now?: () => number;
};

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const sleep = (ms: number) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

export async function readHistoryState(sql: Sql): Promise<HistoryState | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${STATE_KEY}`;
  return row ? { ...newState(), ...asJson<Partial<HistoryState>>(row.value) } : null;
}
async function saveState(sql: Sql, s: HistoryState, now: number): Promise<void> {
  s.updatedAt = new Date(now).toISOString();
  await sql`insert into kv (key, value, at) values (${STATE_KEY}, ${JSON.stringify(s)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

/** Switches the step on or off (/api/jobs?mode=revgrowth-on|revgrowth-off). Nothing stored is touched. */
export async function setRevgrowthMode(sql: Sql, on: boolean, now: number = Date.now()): Promise<HistoryState> {
  const s = (await readHistoryState(sql)) ?? newState();
  s.on = on;
  await saveState(sql, s, now);
  return s;
}

/**
 * What to do about files the SEC answered 404 for that should exist: "allow" goes on to scoring without them (they
 * are listed in the results file as missing, as the script lists them); "retry" asks for each again. Only while
 * gathering: neither can change a history that is already worked out or scored.
 */
export async function setMissingRule(sql: Sql, rule: "allow" | "retry", now: number = Date.now()): Promise<HistoryState> {
  const s = (await readHistoryState(sql)) ?? newState();
  if (s.stage !== "gather") return s;
  if (rule === "allow") s.allowMissing = true;
  else s.missing = [];
  await saveState(sql, s, now);
  return s;
}

type Kept = { scoredAt: string; headline: string; lines: unknown; text: string };
export async function readHistoryResults(sql: Sql): Promise<Kept | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${RESULTS_KEY}`;
  return row ? asJson<Kept>(row.value) : null;
}

/** Where the run stands, for /api/health?detail=1, the Tests tab and the note above the Under $10 lists. Never throws. */
export async function revgrowthProgress(sql: Sql): Promise<{ stage: string; on: boolean; text: string; files: { stored: number; total: number; missing: number }; groups: { done: number; total: number }; rows: number; scoredAt: string | null; updatedAt: string | null } | null> {
  try {
    const s = await readHistoryState(sql);
    if (!s) return null;
    const kept = s.stage === "scored" ? await readHistoryResults(sql).catch(() => null) : null;
    return { stage: s.stage, on: s.on, text: progressText(s, kept?.headline ?? null), files: { stored: Object.keys(s.done).length, total: s.files?.length ?? 0, missing: s.missing.length }, groups: { done: s.partsDone.length, total: s.parts }, rows: s.panel.rows, scoredAt: s.scoredAt, updatedAt: s.updatedAt };
  } catch {
    return null;
  }
}

async function registerEntries(deps: HistoryDeps): Promise<RegisterEntry[]> {
  if (deps.register) return deps.register();
  const raw = (await import("../../research/register.json?raw")).default as string;
  return (JSON.parse(raw) as { entries?: RegisterEntry[] }).entries ?? [];
}

/** sha256 of each of the four history entries, as the script's guard takes it. Throws when one is missing. */
export function registerHashes(entries: readonly RegisterEntry[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const id of [REVGROWTH_IDS.a, REVGROWTH_IDS.b, REVGROWTH_IDS.c, REVGROWTH_IDS.d]) {
    const e = entries.find((x) => x.id === id);
    if (!e) throw new Error(`register entry ${id} is missing`);
    out[id] = createHash("sha256").update(JSON.stringify(e)).digest("hex");
  }
  return out;
}

async function storePacks(sql: Sql, kind: "facts" | "rows", file: string, items: Array<{ part: number; text: string; n: number }>): Promise<number> {
  const rows = items.map((i) => ({ part: i.part, body: gzipSync(Buffer.from(i.text, "utf8")).toString("base64"), n: i.n }));
  const bytes = rows.reduce((a, r) => a + Math.floor((r.body.length * 3) / 4), 0);
  await sql`delete from revgrowth_store where kind = ${kind} and file = ${file} and part in (select (jsonb_array_elements_text(${JSON.stringify(items.map((i) => i.part))}::jsonb))::int)`;
  await sql`
    insert into revgrowth_store (kind, file, part, body, n)
    select ${kind}, ${file}, r.part, decode(r.body, 'base64'), r.n
    from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as r(part int, body text, n int)`;
  return bytes;
}
const unpack = (body: unknown): string => gunzipSync(Buffer.from(body as Uint8Array)).toString("utf8");

type FileOutcome = { kind: "stored"; note: string } | { kind: "missing"; note: string } | { kind: "retry"; note: string } | { kind: "refused"; note: string };

/** One data-set file: download, read through the registered parser, keep as packs. */
async function gatherFile(sql: Sql, s: HistoryState, name: string, until: number, deps: HistoryDeps): Promise<FileOutcome> {
  const now = deps.now ?? Date.now;
  const t0 = now();
  const seen: { status?: number } = {};
  const fail = (why: string): FileOutcome => {
    const f = s.failures[name] ?? { n: 0, last: "" };
    s.failures[name] = { n: f.n + 1, last: why };
    return { kind: "retry", note: `${name} ${why}` };
  };
  let zip: Buffer;
  try {
    const res = await secRequest(`${FSDS_HOST}${name}.zip`, deps.fetch ?? fetch, Math.max(10_000, Math.min(120_000, until - t0 - 20_000)), "application/zip", seen);
    if (!res) {
      if (seen.status === 404) {
        s.missing.push(name);
        return { kind: "missing", note: `${name} is not published (404)` };
      }
      return fail(seen.status == null ? "was not asked for (no SEC contact)" : `answered ${seen.status}`);
    }
    const length = Number(res.headers.get("content-length"));
    if (Number.isFinite(length) && length > MAX_ZIP_BYTES) {
      await res.body?.cancel().catch(() => undefined);
      return fail(`is ${Math.round(length / 1e6)} MB, more than this step reads into memory`);
    }
    zip = Buffer.from(await res.arrayBuffer());
  } catch (e) {
    if (e instanceof SecRefused) {
      const { noteSecRefusal } = await import("./company-fundamentals.server.ts");
      await noteSecRefusal(sql, now(), e.status);
      if (e.status === 403) s.refused = { ...s.refused, [name]: now() };
      return { kind: "refused", note: `the SEC turned the request for ${name} down (${e.status})` };
    }
    return fail(e instanceof Error && /abort|timeout/i.test(`${e.name} ${e.message}`) ? "timed out" : "did not answer");
  }
  if (zip.length > MAX_ZIP_BYTES) return fail(`is ${Math.round(zip.length / 1e6)} MB, more than this step reads into memory`);
  if (until - now() < 15_000) return { kind: "retry", note: `${name} downloaded too late in the pass to read; next pass` };
  let packs: Pack[];
  const packer = new FilePacker(name, (s.files ?? []).indexOf(name));
  try {
    await eachLine(zip, "sub.txt", (l) => packer.subLine(l));
    await eachLine(zip, "num.txt", (l) => packer.numLine(l));
    packs = packer.packs(s.parts);
  } catch (e) {
    return fail(`could not be read as a data set (${e instanceof Error ? e.message : "unknown"})`);
  }
  const bytes = await storePacks(sql, "facts", name, packs.map((p) => ({ part: p.part, text: packToJson(p), n: p.filings.length })));
  s.done[name] = { filings: packer.filingCount, facts: packer.revenueFacts, bytes, ms: now() - t0 };
  delete s.failures[name];
  delete s.refused?.[name];
  if (packer.panelEnd > s.panelEnd) s.panelEnd = packer.panelEnd;
  s.oddAdsh += packer.oddAdsh;
  return { kind: "stored", note: `${name} stored (${packer.filingCount} filings, ${packer.revenueFacts} revenue facts, ${Math.round(zip.length / 1e6)} MB zip, ${Math.round((now() - t0) / 1000)} s)` };
}

async function panelGroup(sql: Sql, s: HistoryState, part: number, now: () => number): Promise<void> {
  const t0 = now();
  const stored = await sql<{ file: string; body: unknown }>`select file, body from revgrowth_store where kind = 'facts' and part = ${part}`;
  const files = (s.files ?? []).filter((f) => s.done[f]);
  const have = new Set(stored.map((r) => r.file));
  const lost = files.filter((f) => !have.has(f));
  if (lost.length) throw new Error(`group ${part} has no stored pack for ${lost.slice(0, 3).join(", ")}`);
  const rows = foldPacks(stored.map((r) => packFromJson(unpack(r.body))), files, s.panelEnd);
  await storePacks(sql, "rows", "", [{ part, text: rowsToJson(rows), n: rows.reduce((a, c) => a + c.rows.length, 0) }]);
  s.partsDone.push(part);
  s.panel.companies += rows.length;
  s.panel.stopped += rows.filter((c) => c.stopped).length;
  s.panel.rows += rows.reduce((a, c) => a + c.rows.length, 0);
  s.panel.ms += now() - t0;
}

/** Every group's stored rows, as kept (for scoring here, or on the Actions runner when the server cannot finish). */
export async function storedRows(sql: Sql, part: number): Promise<Buffer | null> {
  const [row] = await sql<{ body: unknown }>`select body from revgrowth_store where kind = 'rows' and file = '' and part = ${part}`;
  return row ? Buffer.from(row.body as Uint8Array) : null;
}

async function score(sql: Sql, s: HistoryState, deps: HistoryDeps, now: () => number): Promise<string> {
  const hashes = registerHashes(await registerEntries(deps));
  for (const [id, h] of Object.entries(s.registerHash ?? {})) if (hashes[id] !== h) throw new Error(`register entry ${id} changed since the first pass (${s.startedAt}); refusing to score`);
  s.scoreAttempts++;
  await saveState(sql, s, now());
  const groups: CompanyRows[][] = [];
  for (let part = 0; part < s.parts; part++) {
    const body = await storedRows(sql, part);
    if (!body) throw new Error(`group ${part}'s rows are not stored`);
    groups.push(rowsFromJson(gunzipSync(body).toString("utf8")));
  }
  const merged = mergeRows(groups);
  const files = (s.files ?? []).filter((f) => s.done[f]);
  const scoredAt = new Date(now()).toISOString();
  const out = scoreAndWrite({ rows: merged.rows, files, missing: s.missing, companies: merged.companies, stopped: merged.stopped }, scoredAt, "on the deployed server");
  // Scored once: the row is written only when none exists, so a second call can never replace a verdict.
  const kept = { scoredAt, headline: out.results.headline, lines: out.lines, text: out.text };
  const wrote = await sql<{ key: string }>`insert into kv (key, value, at) values (${RESULTS_KEY}, ${JSON.stringify(kept)}::jsonb, now()) on conflict (key) do nothing returning key`;
  s.stage = "scored";
  s.scoredAt = wrote.length ? scoredAt : s.scoredAt;
  return wrote.length ? `scored ${merged.rows.length} company-quarters from ${merged.companies} filers; the results file waits at /api/jobs?revgrowth=results` : "already scored by another call; nothing replaced";
}

export type HistoryRun = { note: string; stage: string; state: HistoryState | null };

/**
 * One pass. `until` is when the pass must end; `maxFiles` caps the files read (the collector reads one a pass, a call
 * of its own as many as fit). Returns one line for the run log, in the collector's own words (collector-budget.ts).
 */
export async function runRevgrowthHistory(sql: Sql, opts: { until: number; source: string; maxFiles?: number; deps?: HistoryDeps }): Promise<HistoryRun> {
  const deps = opts.deps ?? {};
  const now = deps.now ?? Date.now;
  const left = () => opts.until - now();
  const s = await readHistoryState(sql);
  if (!s || !s.on) return { note: "revgrowth history off (switch on with /api/jobs?mode=revgrowth-on)", stage: s?.stage ?? "off", state: s };
  const fileScored = deps.fileScored ?? (await import("./revgrowth-results.ts")).revgrowthResults.status === "scored";
  if (fileScored || s.stage === "scored" || (await readHistoryResults(sql))) {
    if (s.stage !== "scored") { s.stage = "scored"; await saveState(sql, s, now()); }
    return { note: "revgrowth history done: scored once, not scored again", stage: "scored", state: s };
  }
  const holder = holderName(`revgrowth ${opts.source}`, now());
  if (!(await claimRun(sql, { key: CLAIM_KEY, holder, staleMinutes: 7 }))) return { note: "revgrowth history waits: another pass holds it", stage: s.stage, state: s };
  const notes: string[] = [];
  try {
    if (!s.files) {
      s.files = fileNames(new Date(now()));
      s.startedAt = new Date(now()).toISOString();
      s.registerHash = registerHashes(await registerEntries(deps));
      await saveState(sql, s, now());
    }
    const total = s.files.length;
    // ---- gather
    if (s.stage === "gather") {
      const contact = deps.contact ?? (await import("./outside/sec-contact.ts")).secContact() != null;
      if (!contact) return { note: "revgrowth history not run: no SEC contact is declared on this server, so nothing is asked of the SEC", stage: s.stage, state: s };
      const { secPausedAt } = await import("./company-fundamentals.server.ts");
      let read = 0;
      for (;;) {
        const name = nextFile(s, now());
        if (!name) {
          const waiting = refusedFiles(s, now());
          if (waiting.length) return { note: `revgrowth history waits: the SEC refused ${waiting.join(", ")}; asked again three days after that (${Object.keys(s.done).length} of ${total} files stored)`, stage: s.stage, state: s };
          // A 404 for any file but the newest two is not "not published yet": the address may be wrong. The test is
          // judged once, so it is not scored on a history with a hole until someone has looked and said so.
          const holes = unexpectedMissing(s);
          if (holes.length && !s.allowMissing) return { note: `revgrowth history paused: the SEC answered 404 for ${holes.length} file${holes.length === 1 ? "" : "s"} that should exist (${holes.slice(0, 6).join(", ")}${holes.length > 6 ? ", ..." : ""}); not going on to scoring until that is looked at (/api/jobs?mode=revgrowth-allow-missing accepts it, revgrowth-retry-missing asks again)`, stage: s.stage, state: s };
          s.stage = "panel";
          await saveState(sql, s, now());
          break;
        }
        if ((s.failures[name]?.n ?? 0) >= FILE_RETRIES && read === 0 && opts.source === "collector") {
          // Past its tries the collector stops asking by itself; a call of its own (/api/jobs?revgrowth=run) tries again.
          return { note: `revgrowth history failed: ${name} was not readable ${s.failures[name].n} times (${s.failures[name].last}); ${Object.keys(s.done).length} of ${total} files stored`, stage: s.stage, state: s };
        }
        if (read >= (opts.maxFiles ?? Infinity)) break;
        if (left() < GATHER_FLOOR_MS) {
          if (!read) return { note: `revgrowth history waits for a pass with ${GATHER_FLOOR_MS / 1000} s free (${Object.keys(s.done).length} of ${total} files stored)`, stage: s.stage, state: s };
          break;
        }
        if ((await secPausedAt(sql, now())) != null) return { note: `revgrowth history paused: the SEC turned a request down in the last day (${Object.keys(s.done).length} of ${total} files stored)`, stage: s.stage, state: s };
        if (read) await sleep(deps.gapMs ?? FILE_GAP_MS);
        const got = await gatherFile(sql, s, name, opts.until, deps);
        await saveState(sql, s, now());
        read++;
        if (got.kind === "refused") return { note: `revgrowth history stopped: ${got.note}; no SEC read for a day`, stage: s.stage, state: s };
        if (got.kind === "retry") return { note: `revgrowth history partial: ${got.note}; ${Object.keys(s.done).length} of ${total} files stored`, stage: s.stage, state: s };
        notes.push(got.note);
      }
      if (s.stage === "gather") return { note: `revgrowth history: ${notes.join("; ")}; ${Object.keys(s.done).length} of ${total} files stored`, stage: s.stage, state: s };
    }
    // ---- panel
    if (s.stage === "panel") {
      if (!Object.keys(s.done).length) return { note: "revgrowth history failed: no data-set file could be read", stage: s.stage, state: s };
      let did = 0;
      for (let part = 0; part < s.parts; part++) {
        if (s.partsDone.includes(part)) continue;
        if (left() < PANEL_FLOOR_MS) break;
        await panelGroup(sql, s, part, now);
        await saveState(sql, s, now());
        did++;
      }
      if (s.partsDone.length >= s.parts) { s.stage = "ready"; await saveState(sql, s, now()); }
      if (did) notes.push(`${s.partsDone.length} of ${s.parts} groups of companies worked out (${s.panel.rows} company-quarters so far)`);
      if (s.stage === "panel") return { note: `revgrowth history: ${notes.join("; ") || `waits for a pass with ${PANEL_FLOOR_MS / 1000} s free`}`, stage: s.stage, state: s };
    }
    // ---- score
    if (s.stage === "ready") {
      if (left() < SCORE_FLOOR_MS) {
        return { note: `revgrowth history: ${notes.length ? `${notes.join("; ")}; ` : ""}ready to score; waits for a call of its own with ${SCORE_FLOOR_MS / 1000} s free (/api/jobs?revgrowth=run)`, stage: s.stage, state: s };
      }
      notes.push(await score(sql, s, deps, now));
      await saveState(sql, s, now());
    }
    return { note: `revgrowth history: ${notes.join("; ")}`, stage: s.stage, state: s };
  } catch (e) {
    s.note = e instanceof Error ? e.message : "unknown";
    await saveState(sql, s, now()).catch(() => undefined);
    return { note: `revgrowth history failed: ${s.note}`, stage: s.stage, state: s };
  } finally {
    await finishRun(sql, holder, CLAIM_KEY).catch(() => undefined);
  }
}

/** Frees the stored packs and rows once the results are scored AND committed (the file says "scored"). */
export async function purgeRevgrowthStore(sql: Sql, deps: HistoryDeps = {}): Promise<string> {
  const fileScored = deps.fileScored ?? (await import("./revgrowth-results.ts")).revgrowthResults.status === "scored";
  if (!fileScored) return "nothing removed: the stored history is kept until src/lib/revgrowth-results.ts on the site says scored";
  const gone = await sql<{ n: number }>`with d as (delete from revgrowth_store returning 1) select count(*)::int as n from d`;
  return `removed ${Number(gone[0]?.n ?? 0)} stored packs`;
}

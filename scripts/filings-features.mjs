// The filings feature job (filings, 2026-12-14; register family filings-2026-12-14; .github/workflows/filings-features.yml).
// Runs on the GitHub Actions runner, never on the builders' Mac. It asks no outside host but the site: the deployed
// server is the only SEC reader and hands this job each document's plain text (/api/jobs?filings=docs) and each
// company's compact XBRL facts (?filings=facts). This job computes the registered features (src/lib/filings/define.ts,
// guidance.ts, xbrl.ts, version fl1), and posts them back (POST ?filings=store). No model, no paid service, no text kept
// by the site: only figures, hashes and at most five changed sentences per section for the panel.
//
// The site is touched only inside its database window (minutes 0-9 and 30-39); the job starts a few minutes early and
// waits. A refusal answer from the site (the SEC refused it) ends the run at once.
//
// State between runs (the year-earlier match needs the earlier paper): one JSON file per company under $FILINGS_STATE,
// holding its last six periodic papers' sentence-hash sets and flags. The workflow keeps the folder in the Actions cache.
// If the cache is lost, a paper whose year-earlier match is not in the state gets no similarity (counted, not guessed).
//
//   CRON_SECRET=... FILINGS_STATE=/tmp/fs node --experimental-strip-types scripts/filings-features.mjs
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { VERSION, auditorResigned, changedSentences, entrySession, formClass, goingConcern, jaccard, materialWeakness, priorComparable, sections, sentenceSet } from "../src/lib/filings/define.ts";
import { guidanceClass } from "../src/lib/filings/guidance.ts";
import { HISTORY_VERSION, cleanHistory, historyRows } from "../src/lib/filings/history.ts";
import { measuresAt } from "../src/lib/filings/xbrl.ts";
import { pickSaid } from "../src/lib/trends/picked.ts";
import { pickNames } from "../src/lib/trends/report-names.ts";
import { names as listedNames, plain } from "../src/lib/trends/store.server.ts";
import { nameList } from "../src/lib/trends/who-names.ts";
import { LM_PAGE, dictionaryLink, downloadUrl, parseLmDictionary, toneFeatures } from "../src/lib/filings/tone.ts";

const BASE = process.env.SITE_BASE ?? "https://pulse-desk-kappa-two.vercel.app";
const SECRET = process.env.CRON_SECRET ?? "";
const STATE = process.env.FILINGS_STATE ?? "/tmp/filings-state";
const auth = { Authorization: `Bearer ${SECRET}` };
const KEEP = 6;
/** Changed sentences are worked out only for papers filed in the last 400 days (the panel shows the latest). */
const CHANGES_WITHIN_DAYS = 400;
const REPEAT_DAYS = 365;

// FILINGS_TEST_MINUTE pins the clock's minute for the script's own test (a fake site); never set in the workflow.
const minuteInHalf = () => (process.env.FILINGS_TEST_MINUTE ? Number(process.env.FILINGS_TEST_MINUTE) : new Date().getUTCMinutes() % 30);
const windowOpen = () => minuteInHalf() < 9;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
// owneryes (2026-12-14; register 2026-12-14-filings-f1-tone): the Loughran-McDonald master dictionary, fetched here from
// the authors' published page at run time and kept ONLY in the Actions cache folder ($FILINGS_STATE/.lm-dict.csv, re-read
// after 30 days). It is never committed (owneryes.test.ts guards it). One request to the page and one download, at most
// once a month; a refusal or anything unexpected means no tone this run (counted), never a retry on another host.
// LM_SOURCE_PAGE and LM_DOWNLOAD_BASE exist only for the script's own test (a fake site); never set in the workflow.
const LM_DICT_FILE = join(STATE, ".lm-dict.csv");
const LM_MAX_AGE_DAYS = 30;
let DICT = null;
const toneInfo = { source: "", sha: "", words: 0, papers: 0, note: "" };
async function loadDictionary() {
  try {
    if (existsSync(LM_DICT_FILE) && (Date.now() - statSync(LM_DICT_FILE).mtimeMs) / 86_400_000 < LM_MAX_AGE_DAYS) {
      const kept = readFileSync(LM_DICT_FILE, "utf8");
      DICT = parseLmDictionary(kept);
      if (DICT) {
        Object.assign(toneInfo, { source: "Actions cache", sha: sha(kept), words: DICT.words });
        return;
      }
    }
    // The script's own test never asks an outside host: without a fake page it runs with no tone.
    if (process.env.FILINGS_TEST_MINUTE && !process.env.LM_SOURCE_PAGE) throw new Error("test run without a word-list page");
    const ua = { "User-Agent": "pulse-desk-filings-job (personal, non-commercial research)" };
    const page = await fetch(process.env.LM_SOURCE_PAGE ?? LM_PAGE, { headers: ua, signal: AbortSignal.timeout(30_000) });
    if (!page.ok) throw new Error(`the authors' page answered ${page.status}`);
    const id = dictionaryLink(await page.text());
    if (!id) throw new Error("no MasterDictionary .csv link on the authors' page");
    await sleep(2_000);
    const url = process.env.LM_DOWNLOAD_BASE ? `${process.env.LM_DOWNLOAD_BASE}?id=${encodeURIComponent(id)}` : downloadUrl(id);
    const res = await fetch(url, { headers: ua, signal: AbortSignal.timeout(120_000) });
    if (!res.ok) throw new Error(`the download answered ${res.status}`);
    const csv = await res.text();
    const d = parseLmDictionary(csv);
    if (!d || d.negative.size < 1 || d.positive.size < 1) throw new Error("the download is not the master dictionary");
    writeFileSync(LM_DICT_FILE, csv);
    DICT = d;
    Object.assign(toneInfo, { source: `authors' page (Drive file ${id})`, sha: sha(csv), words: d.words });
  } catch (e) {
    DICT = null;
    toneInfo.note = `no tone this run: ${String(e?.message ?? e).slice(0, 160)}`;
  }
}

const tally = { calls: 0, lastYear: 0, history: 0, historyEmpty: 0, historySales: 0, docs: 0, periodic: 0, withPrior: 0, noPrior: 0, events: 0, pr: 0, facts: 0, factFeatures: 0, stored: 0, refused: false, stops: [] };

function loadState(cik) {
  const f = join(STATE, `${cik}.json`);
  if (!existsSync(f)) return { papers: [], last: {} };
  try {
    return JSON.parse(readFileSync(f, "utf8"));
  } catch {
    return { papers: [], last: {} };
  }
}
function saveState(cik, st) {
  st.papers = st.papers.sort((a, b) => (a.filed < b.filed ? -1 : 1)).slice(-KEEP);
  writeFileSync(join(STATE, `${cik}.json`), JSON.stringify(st));
}
const sha = (s) => createHash("sha256").update(s).digest("hex").slice(0, 32);
const daysBetween = (a, b) => (Date.parse(b) - Date.parse(a)) / 86_400_000;
const words = (s) => (s.match(/[A-Za-z]+/g) ?? []).length;

/** The registered "risk factors" and "MD&A" and "legal" sections by form. */
const SEC_NAMES = { "10-K": { rf: "1A", mdna: "7", legal: "3", controls: "9A" }, "10-Q": { rf: "QII1A", mdna: "Q2", legal: "QII1" } };

async function getGz(url) {
  const res = await fetch(url, { headers: auth, signal: AbortSignal.timeout(120_000) });
  if (res.headers.get("content-type")?.includes("application/gzip")) {
    const rows = gunzipSync(Buffer.from(await res.arrayBuffer())).toString("utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
    return { head: rows[0], rows: rows.slice(1) };
  }
  const j = await res.json().catch(() => ({}));
  return { head: { summary: true, served: 0, stop: j.why ?? j.stop ?? j.error ?? `HTTP ${res.status}`, refused: !!j.refused }, rows: [] };
}

async function post(batch) {
  const body = JSON.stringify(batch);
  for (let tries = 0; tries < 30; tries++) {
    if (!windowOpen()) {
      say("waiting for the window to store");
      while (!windowOpen()) await sleep(20_000);
    }
    const res = await fetch(`${BASE}/api/jobs?filings=store`, { method: "POST", headers: { ...auth, "content-type": "application/json" }, body, signal: AbortSignal.timeout(120_000) });
    const j = await res.json().catch(() => ({}));
    if (res.status === 409) continue;
    if (!res.ok || !j.ok) throw new Error(`store failed: HTTP ${res.status} ${JSON.stringify(j).slice(0, 300)}`);
    tally.stored += (j.features ?? 0) + (j.events ?? 0) + (j.docs ?? 0);
    return j;
  }
  throw new Error("store: the window never opened");
}

function emptyBatch() {
  return { version: VERSION, docs: [], features: [], sections: [], changes: [], events: [], history: [], said: [], names: [] };
}
/** Splits a batch so each post stays well under the site's 2 MB limit. */
async function flush(b) {
  const keys = ["docs", "features", "sections", "changes", "events", "history", "said", "names"];
  let part = emptyBatch();
  let size = 0;
  for (const k of keys) {
    for (const x of b[k]) {
      const n = JSON.stringify(x).length;
      if (size + n > 1_500_000) {
        await post(part);
        part = emptyBatch();
        size = 0;
      }
      part[k].push(x);
      size += n;
    }
  }
  if (keys.some((k) => part[k].length)) await post(part);
}

/** earn2: the note reader.server.ts EARLY looks for: the paper is read once more in its company's order. */
const EARLY = "read ahead of its turn";
/** earn13: the names of listed companies to look for in a report; read once a run from the repository's own lists. */
let LISTED = null;
/** earn2: last year's paper, sent just before the new one: its sentence sets, to compare with when the state lacks them. Never kept in the state. */
const lastYear = new Map(); // cik -> papers
const memText = new Map(); // accession -> section texts of papers read this run (for changed sentences)

/** A report as the year-earlier match needs it. */
function paperOf(d, secs, docSet, secSets, neg) {
  return { accession: d.accession, form: d.form, filed: d.filed, words: words(d.text), gc: !!goingConcern(d.text), mw: !!materialWeakness(d.text), ...(neg != null ? { neg } : {}), sets: { DOC: [...docSet], ...Object.fromEntries(Object.entries(secSets).map(([k, v]) => [k, [...v]])) } };
}

function processDoc(d, b, now) {
  if (d.compareOnly) {
    if (d.text == null) return;
    tally.lastYear++;
    const secs = sections(d.text, d.form);
    const tone = DICT ? toneFeatures("doc", d.text, DICT) : {};
    const p = paperOf(d, secs, sentenceSet(d.text), Object.fromEntries(Object.entries(secs).map(([k, v]) => [k, sentenceSet(v)])), tone.tone_doc_neg);
    lastYear.set(d.cik, [...(lastYear.get(d.cik) ?? []).slice(-3), p]);
    memText.set(d.accession, secs);
    return;
  }
  tally.docs++;
  const accMs = d.accepted_at ? Date.parse(d.accepted_at) : NaN;
  const entry = Number.isFinite(accMs) ? entrySession(accMs) : null;
  const st = loadState(d.cik);
  // earn2: ahead of the company's back years nothing is kept in its state and no "new since the last paper" warning is
  // made: both need its papers in order. The paper comes again in its turn.
  const done = d.early ? { accession: d.accession, status: "done", note: EARLY } : { accession: d.accession, status: "done" };
  const event = (arm, quote) => {
    const last = st.last[arm];
    if (last && daysBetween(last, d.filed) < REPEAT_DAYS) return;
    st.last[arm] = d.filed;
    b.events.push({ accession: d.accession, arm, cik: d.cik, entry_session: entry, quote: quote ?? null });
    tally.events++;
  };
  if (d.kind === "event") {
    if (/^NT 10-[KQ]/.test(d.form)) event("LATE", null);
    else if (d.form === "8-K" && /(^|,)\s*4\.02/.test(d.items)) event("RESTATE", null);
    b.docs.push({ accession: d.accession, status: "done" });
    saveState(d.cik, st);
    return;
  }
  if (d.text == null) {
    b.docs.push({ accession: d.accession, status: "skip", note: d.note ?? "no text" });
    return;
  }
  if (d.kind === "auditor") {
    const q = auditorResigned(d.text);
    if (q) event("AUD_RESIGN", q);
    b.docs.push({ accession: d.accession, status: "done" });
    saveState(d.cik, st);
    return;
  }
  if (d.kind === "pr") {
    tally.pr++;
    const g = guidanceClass(d.text);
    const pf = { guidance: g.cls, pr_words: words(d.text) };
    if (DICT) {
      Object.assign(pf, toneFeatures("pr", d.text, DICT));
      const pos = pf.tone_pr_pos ?? 0;
      const neg = pf.tone_pr_neg ?? 0;
      if (pos + neg > 0) pf.pr_net_tone = Math.round(((pos - neg) / (pos + neg)) * 1e6) / 1e6;
      toneInfo.papers++;
    }
    b.features.push({ accession: d.accession, cik: d.cik, entry_session: entry, f: pf });
    if (g.sentence) b.changes.push({ accession: d.accession, section: "PR", prior: d.accession, shareNew: null, added: [g.sentence], removed: [] });
    b.docs.push({ accession: d.accession, status: "done" });
    return;
  }
  // periodic
  tally.periodic++;
  const cls = formClass(d.form).startsWith("10-Q") ? "10-Q" : "10-K";
  const secs = sections(d.text, d.form);
  const docSet = sentenceSet(d.text);
  const secSets = Object.fromEntries(Object.entries(secs).map(([k, v]) => [k, sentenceSet(v)]));
  const held = new Set(st.papers.map((p) => p.accession));
  const known = [...st.papers, ...(lastYear.get(d.cik) ?? []).filter((p) => !held.has(p.accession))];
  const prior = priorComparable({ form: formClass(d.form), filed: d.filed }, known.map((p) => ({ ...p, form: formClass(p.form) })));
  const f = { words_doc: words(d.text), sentences_doc: docSet.size };
  const names = SEC_NAMES[cls];
  const gc = goingConcern(d.text);
  const mw = materialWeakness(d.text);
  f.gc = gc ? 1 : 0;
  f.mw = mw ? 1 : 0;
  if (DICT) {
    Object.assign(f, toneFeatures("doc", d.text, DICT));
    if (secs[names.mdna]) Object.assign(f, toneFeatures("mdna", secs[names.mdna], DICT));
    toneInfo.papers++;
  }
  if (prior) {
    tally.withPrior++;
    const ps = (k) => new Set(prior.sets[k] ?? []);
    f.sim_doc_yoy = jaccard(docSet, ps("DOC"));
    for (const [nm, sec] of Object.entries(names)) {
      if (secSets[sec] && prior.sets[sec]) f[`sim_${nm}_yoy`] = jaccard(secSets[sec], ps(sec));
    }
    if (prior.words > 0) f.len_chg = Math.log(f.words_doc / prior.words);
    if (f.tone_doc_neg != null && typeof prior.neg === "number") f.tone_neg_chg = Math.round((f.tone_doc_neg - prior.neg) * 1e6) / 1e6;
    if (cls === "10-K" && secSets["1A"] && prior.sets["1A"]) {
      let fresh = 0;
      const before = new Set(prior.sets["1A"]);
      for (const h of secSets["1A"]) if (!before.has(h)) fresh++;
      f.rf_share_new = secSets["1A"].size ? fresh / secSets["1A"].size : null;
    }
    // what changed, for the panel: only recent papers, and only when the earlier paper's text was read this run
    const earlier = memText.get(prior.accession);
    if (earlier && daysBetween(d.filed, now) <= CHANGES_WITHIN_DAYS) {
      for (const sec of Object.values(names)) {
        if (!secs[sec] || !earlier[sec]) continue;
        const c = changedSentences(secs[sec], earlier[sec]);
        b.changes.push({ accession: d.accession, section: sec, prior: prior.accession, shareNew: c.shareNew, added: c.added, removed: c.removed });
      }
    }
  } else tally.noPrior++;
  // events: new going-concern doubt / material weakness against the previous periodic paper (any form)
  const prev = st.papers.filter((p) => p.filed < d.filed).sort((a, b2) => (a.filed < b2.filed ? 1 : -1))[0];
  if (prev && !d.early) {
    if (gc && !prev.gc) event("GC_NEW", gc);
    if (mw && !prev.mw) event("MW_NEW", mw);
  }
  // earn12: the sentence that states it, picked from the whole report, beside the registered events above, which stay as they are.
  // The site keeps it only while its own switch is on. A report read ahead of its turn is read again in its turn.
  if (!d.early && daysBetween(d.filed, now) <= CHANGES_WITHIN_DAYS) b.said.push({ accession: d.accession, cik: d.cik, form: d.form, filed: d.filed, ...pickSaid(d.text) });
  // earn13: the few sentences that name another listed company. They need no earlier paper, so a report read ahead of its turn is not
  // waited for. The site keeps them only while its own switch is on.
  if (LISTED && daysBetween(d.filed, now) <= CHANGES_WITHIN_DAYS) {
    const named = pickNames(d.text, LISTED, plain(d.symbol ?? ""), d.form);
    if (named.said.length) b.names.push({ accession: d.accession, cik: d.cik, form: d.form, filed: d.filed, ...named });
  }
  b.features.push({ accession: d.accession, cik: d.cik, entry_session: entry, f });
  b.sections.push({ accession: d.accession, section: "DOC", words: f.words_doc, sentences: docSet.size, sha: sha(d.text) });
  for (const [k, v] of Object.entries(secs)) b.sections.push({ accession: d.accession, section: k, words: words(v), sentences: secSets[k].size, sha: sha(v) });
  if (!d.early) {
    st.papers = st.papers.filter((p) => p.accession !== d.accession);
    st.papers.push(paperOf(d, secs, docSet, secSets, f.tone_doc_neg));
    saveState(d.cik, st);
  }
  memText.set(d.accession, secs);
  if (memText.size > 400) memText.delete(memText.keys().next().value);
  b.docs.push(done);
}

function processFacts(line, b) {
  tally.facts++;
  // buys2 (2026-12-27): the same file's figures as known on every day it was added to, only when the site asks for them
  if (line.history) {
    // buys10: a company with nothing to keep (or rows the store would refuse) is sent as empty, so it is marked read.
    // Not sent, it stayed due for ever and was asked of the SEC again every half hour.
    const rows = cleanHistory(historyRows(line.compact, line.sales)) ?? [];
    b.history.push({ cik: line.cik, v: HISTORY_VERSION, rows });
    if (rows.length) tally.history++;
    else tally.historyEmpty++;
    if (rows.length && rows.every((r) => r.length === 5)) tally.historySales++;
  }
  for (const fl of line.filings) {
    const m = measuresAt(line.compact, fl.filed, fl.report_date);
    if (!m.end) continue;
    const f = {};
    for (const k of ["share_chg_12m", "accruals", "gross_prof", "asset_growth", "sue_xbrl", "fscore", "runway_months", "interest_cover", "debt_assets"]) if (m[k] != null && Number.isFinite(m[k])) f[k] = m[k];
    if (m.shares_out != null && Number.isFinite(m.shares_out)) {
      f.shares_out = m.shares_out;
      f.shares_at = m.shares_at;
    }
    if (!Object.keys(f).length) continue;
    f.xbrl_end = m.end;
    const accMs = fl.accepted_at ? Date.parse(fl.accepted_at) : NaN;
    b.features.push({ accession: fl.accession, cik: line.cik, entry_session: Number.isFinite(accMs) ? entrySession(accMs) : null, f });
    tally.factFeatures++;
  }
}

async function main() {
  if (!SECRET) throw new Error("CRON_SECRET is not set");
  mkdirSync(STATE, { recursive: true });
  // Start a little early; wait for minute 2 of the half hour (the small-deals reader has minutes 1-5 at 4 a second; this one at 2 a second keeps the two under the SEC's 10).
  while (!(minuteInHalf() >= 2 && minuteInHalf() < 8)) {
    if (minuteInHalf() >= 8 && minuteInHalf() < 20) {
      say("started too late for this window; nothing done");
      return;
    }
    await sleep(15_000);
  }
  const now = process.env.FILINGS_TEST_TODAY ?? new Date().toISOString().slice(0, 10);
  await loadDictionary();
  LISTED = nameList([...(await listedNames())].map(([s, v]) => [s, v.name]));
  say(DICT ? `tone word lists: ${toneInfo.words} words (${toneInfo.source}, sha ${toneInfo.sha})` : toneInfo.note);
  // earn2: new papers first, until none waits (one quick "off" answer while that switch is off); then one facts call, then
  // the companies' back years until the window closes
  let what = "new";
  while (minuteInHalf() < 8) {
    tally.calls++;
    const { head, rows } = await getGz(`${BASE}/api/jobs?filings=${what}`);
    say(`${what}: ${rows.length} served; stop: ${head.stop}`);
    tally.stops.push(`${what}: ${head.stop}`);
    if (head.refused) {
      tally.refused = true;
      break;
    }
    const b = emptyBatch();
    for (const r of rows) {
      try {
        if (what === "facts") processFacts(r, b);
        else processDoc(r, b, now);
      } catch (e) {
        // Last year's paper sent for comparing is already done: a fault in reading it again must not mark it skipped.
        if (!r.compareOnly) b.docs.push({ accession: r.accession ?? "", status: "skip", note: `job error: ${String(e).slice(0, 150)}` });
      }
    }
    await flush(b);
    if (what === "docs" && !rows.length) break;
    if (what === "facts") what = "docs";
    else if (what === "new" && !(head.left > 0 && head.requests > 0)) what = "facts";
  }
  // After the New York close, the session's forward-record rows (the site writes each once; a repeat call adds nothing).
  const nyHour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", hourCycle: "h23" }).format(new Date()));
  if (!process.env.FILINGS_TEST_MINUTE && nyHour >= 17 && windowOpen()) {
    const res = await fetch(`${BASE}/api/jobs?filings=forward`, { headers: auth, signal: AbortSignal.timeout(120_000) });
    const j = await res.json().catch(() => ({}));
    const said = `forward: ${j.note ?? j.why ?? res.status}${j.right ? `; right clock: ${j.right}` : ""}`;
    say(said);
    tally.stops.push(said);
  }
}

try {
  await main();
} finally {
  const lines = [
    "## Filings features",
    `- Calls: ${tally.calls}; documents ${tally.docs}, last year's papers read beside them ${tally.lastYear} (periodic ${tally.periodic}: with a year-earlier match ${tally.withPrior}, without ${tally.noPrior}; results releases ${tally.pr}); events ${tally.events}`,
    `- XBRL companies ${tally.facts}, filings with measures ${tally.factFeatures}; rows stored ${tally.stored}; companies with figures day by day ${tally.history} (${tally.historySales} with sales by heading), with none ${tally.historyEmpty}`,
    `- Stops: ${tally.stops.join(" | ") || "none"}`,
    `- Tone (Loughran-McDonald, register 2026-12-14-filings-f1-tone): ${DICT ? `${toneInfo.papers} papers; dictionary ${toneInfo.words} words from ${toneInfo.source}, sha ${toneInfo.sha}` : toneInfo.note || "not loaded"}`,
  ];
  if (tally.refused) lines.push("", "**The SEC refused a request (403 or 429). Every SEC reader on the site is paused for a day.**");
  console.log(lines.join("\n"));
  if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n", { flag: "a" });
}

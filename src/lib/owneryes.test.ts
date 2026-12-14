// owneryes (2026-12-14): owner decisions, verbatim: "This is just for me it's not commercial. Yes to anything that adds
// capabilities to the platform". One failing-first test per decision.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BET_NEWS_NOT_ADDED, BET_NEWS_SOURCES, enabledSources } from "./bet-media/sources.ts";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

test("1. ProPublica, The Conversation and VOA are read behind the non-commercial switch (owner yes 2026-12-14)", () => {
  const on = enabledSources(undefined, { noncommercial: true }).map((s) => s.id);
  for (const id of ["propublica", "conversation", "voa-usa"]) assert.ok(on.includes(id), `${id} is read while the site is non-commercial`);
  const off = enabledSources(undefined, { noncommercial: false }).map((s) => s.id);
  for (const id of ["propublica", "conversation", "voa-usa"]) assert.ok(!off.includes(id), `${id} stops with the switch`);
  assert.ok(!BET_NEWS_NOT_ADDED.some((x) => x.host === "www.voanews.com"), "VOA is no longer in the not-added list");
  const voa = BET_NEWS_SOURCES.find((s) => s.id === "voa-usa");
  assert.ok(voa && voa.everyMin >= 1440, "VOA's feed is read at most once a day");
});

test("4. a rise in short interest is shown in a neutral colour (owner 2026-12-14)", () => {
  const src = read("../components/squeeze-watch.tsx");
  assert.ok(!/toneOfText\(signed\(r\.si\?\.change\)\)/.test(src), "the shares-short change is not coloured up or down");
  assert.match(src, /data-si-change/);
});

test("3. the swing drawer shows both 20-session ranges, each with its own test status", () => {
  const src = read("../components/swing2-panel.tsx");
  assert.match(src, /data-swing-ranges/);
  assert.match(src, /Current range/);
  assert.match(src, /Newer range \(conformal\)/);
  const lines = read("../components/models5-lines.tsx");
  assert.match(lines, /data-conformal-status/, "the conformal line names its test status");
});

// ------------------------------------------------------------------ 5. filings tone (Loughran-McDonald word lists)
import { execFileSync } from "node:child_process";
import { LM_CATEGORIES, dictionaryLink, downloadUrl, parseLmDictionary, toneOf, toneFeatures } from "./filings/tone.ts";

// A made-up dictionary in the master file's layout (none of the authors' words): the real list is never in the repo.
const FAKE_CSV = [
  "Word,Seq_num,Word Count,Word Proportion,Average Proportion,Std Dev,Doc Count,Negative,Positive,Uncertainty,Litigious,Strong_Modal,Weak_Modal,Constraining,Complexity,Syllables,Source",
  "GLOOMZ,1,0,0,0,0,0,2009,0,0,0,0,0,0,0,2,12of12inf",
  "SUNNYZ,2,0,0,0,0,0,0,2009,0,0,0,0,0,0,2,12of12inf",
  "MAYBEZ,3,0,0,0,0,0,0,0,2011,0,0,0,0,0,2,12of12inf",
  "SUEZ,4,0,0,0,0,0,0,0,0,2009,0,0,0,0,1,12of12inf",
  "OLDGLOOMZ,5,0,0,0,0,0,-2020,0,0,0,0,0,0,0,3,12of12inf",
].join("\n");

test("5. the word-list file is parsed by column name; a removed word (negative year) is left out", () => {
  const d = parseLmDictionary(FAKE_CSV);
  assert.ok(d);
  assert.deepEqual([...d!.negative], ["GLOOMZ"]);
  assert.deepEqual([...d!.positive], ["SUNNYZ"]);
  assert.deepEqual([...d!.uncertainty], ["MAYBEZ"]);
  assert.deepEqual([...d!.litigious], ["SUEZ"]);
  assert.equal(parseLmDictionary("not,a,dictionary\n1,2,3"), null, "a file without the header is refused");
  assert.deepEqual(LM_CATEGORIES, ["negative", "positive", "uncertainty", "litigious", "constraining"]);
});

test("5. tone is the share of words in each list, case-blind; features name the registered keys", () => {
  const d = parseLmDictionary(FAKE_CSV)!;
  const t = toneOf("Gloomz gloomz sunnyz maybez the the the the the suez", d);
  assert.equal(t.words, 10);
  assert.equal(t.negative, 0.2);
  assert.equal(t.positive, 0.1);
  assert.equal(t.uncertainty, 0.1);
  assert.equal(t.litigious, 0.1);
  const f = toneFeatures("doc", "Gloomz sunnyz x y", d);
  assert.deepEqual(Object.keys(f).sort(), ["tone_doc_con", "tone_doc_lit", "tone_doc_neg", "tone_doc_pos", "tone_doc_unc"]);
  assert.deepEqual(toneFeatures("doc", "", d), {}, "no words, no tone");
});

test("5. the authors' page link to the master CSV is found and turned into a direct download", () => {
  const html = `<p><a href="https://drive.google.com/file/d/AAA_xlsx_id_0123456789/view">Loughran-McDonald_MasterDictionary_1993-2025.xlsx</a>
    <a href="https://drive.google.com/file/d/1BCdefGhijKLmnopQRstuvWXyz_-01/view?usp=sharing">Loughran-McDonald_MasterDictionary_1993-2025.csv</a></p>`;
  assert.equal(dictionaryLink(html), "1BCdefGhijKLmnopQRstuvWXyz_-01");
  assert.equal(dictionaryLink("<p>nothing here</p>"), null);
  assert.equal(downloadUrl("1BCdefGhijKLmnopQRstuvWXyz_-01"), "https://drive.usercontent.google.com/download?id=1BCdefGhijKLmnopQRstuvWXyz_-01&export=download&confirm=t");
});

test("5. GUARD: no Loughran-McDonald word list is tracked in the public repository", () => {
  const files = execFileSync("git", ["ls-files"], { cwd: new URL("../..", import.meta.url), encoding: "utf8", maxBuffer: 64 << 20 }).split("\n");
  const named = files.filter((f) => /loughran|mcdonald|masterdictionary|lm[-_]?dict|lm[-_](negative|positive|uncertainty|litigious)/i.test(f));
  assert.deepEqual(named, [], "no file named like the word lists");
  const ignore = read("../../.gitignore");
  assert.match(ignore, /\.lm-dict/, "the job's cached copy is ignored");
  // The job keeps its copy only under the Actions cache folder, never in the checkout's tracked paths.
  const job = read("../../scripts/filings-features.mjs");
  assert.match(job, /LM_DICT_FILE/);
  assert.ok(!/writeFileSync\([^)]*(src|research|public)\//.test(job));
});

test("5. the tone test is registered before any outcome, with its ledger entry", () => {
  const reg = JSON.parse(read("../../research/register.json")) as { entries: Array<{ id: string; registeredAt?: string }> };
  const e = reg.entries.find((x) => x.id === "2026-12-14-filings-f1-tone");
  assert.ok(e && e.registeredAt, "registered");
  assert.match(read("./test-ledger.ts"), /"2026-12-14-filings-f1-tone"/);
});

// ------------------------------------------------------------------ 6. deal labels made by machine (source "machine")
import { MACHINE_RULES, machineLabel, machineLabels } from "./smalldeals/machine-labels.ts";
import { combinedLabels, precisionOf, type Label } from "./smalldeals/labels.ts";

const doc = (form: string, items: string, text: string) => ({ accession: "0000000001-26-000001", form, items, docs: [{ name: "a.htm", type: form, text }] });
const label = (d: ReturnType<typeof doc>) => {
  const l = machineLabel(d);
  assert.ok(l, "a filing with text gets a label");
  return l;
};

test("6. machine labels read the stored filing text with plain rules and are marked source machine", () => {
  const fin = label(doc("8-K", "1.01,3.02", "The Company entered into a Securities Purchase Agreement with certain institutional investors for a registered direct offering of 2,000,000 shares and pre-funded warrants. H.C. Wainwright acted as exclusive placement agent."));
  assert.equal(fin.cls, "financing");
  assert.equal(fin.source, "machine");
  assert.equal(fin.rules, MACHINE_RULES);
  const strat = label(doc("8-K", "1.01,3.02", "The Company entered into a strategic collaboration and license agreement with Bigpharma Corporation. Under a stock purchase agreement, Bigpharma will purchase 3,000,000 shares of common stock at a premium to market as a strategic investment."));
  assert.equal(strat.cls, "strategic");
  const ins = label(doc("8-K", "3.02", "The Company sold 500,000 shares of common stock in a private placement to its Chief Executive Officer and a member of the Board of Directors, related parties."));
  assert.equal(ins.cls, "insider");
  const com = label(doc("8-K", "1.01", "The Company entered into a supply agreement with a distributor for its products in Brazil. No securities were issued."));
  assert.equal(com.cls, "commercial");
  const none = label(doc("8-K", "5.02", "The Board appointed a new Chief Financial Officer."));
  assert.equal(none.cls, "not a deal");
  assert.ok(fin.why.length > 0, "every label says why");
  const noText = machineLabel({ accession: "x", form: "8-K", items: "3.02", docs: [] });
  assert.equal(noText, null, "no stored text, no label");
});

test("6. a hand label wins over a machine label for the same filing; precision counts both and reports the sources", () => {
  const hand: Label[] = [{ accession: "A", cls: "financing" }];
  const machine = [{ accession: "A", cls: "strategic" as const, source: "machine" as const, why: "x", rules: MACHINE_RULES }, { accession: "B", cls: "strategic" as const, source: "machine" as const, why: "y", rules: MACHINE_RULES }];
  const all = combinedLabels(hand, machine);
  assert.deepEqual(all.map((l) => [l.accession, l.cls, l.source]), [["A", "financing", "hand"], ["B", "strategic", "machine"]]);
  const p = precisionOf(all, new Map([["A", "strategic"], ["B", "strategic"]]));
  const s = p.find((x) => x.cls === "strategic")!;
  assert.equal(s.labelled, 2);
  assert.equal(s.right, 1);
  assert.deepEqual(s.bySource, { hand: 1, machine: 1 });
  assert.equal(machineLabels([{ accession: "C", form: "8-K", items: "", docs: [] }]).length, 0);
});

test("6. the firm-reading change is a NEW register entry; the old forward entry is unchanged", () => {
  const reg = JSON.parse(read("../../research/register.json")) as { entries: Array<Record<string, string>> };
  const old = reg.entries.find((x) => x.id === "2026-12-14-smalldeals-forward")!;
  assert.equal(old.registeredAt, "2026-12-14T09:55Z");
  assert.match(old.data, /firm is allowed only after the class earns it on hand labels/);
  const idx = (id: string) => reg.entries.findIndex((x) => x.id === id);
  const v2 = reg.entries.find((x) => x.id === "2026-12-14-smalldeals-firm-machine-labels");
  assert.ok(v2, "new entry");
  assert.ok(idx("2026-12-14-smalldeals-firm-machine-labels") > idx("2026-12-14-smalldeals-forward"), "appended after the old one");
  assert.match(v2!.claim, /source "machine"/);
  assert.match(read("./test-ledger.ts"), /"2026-12-14-smalldeals-firm-machine-labels"/);
});

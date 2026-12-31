// The ledger of registered tests: register id → the generated results file that scores it, the fields read from it,
// and the verdict those fields give. Nothing here is an opinion typed in: every verdict is read from a results file
// (its pass flags and its own per-part verdicts) or, for a forward record or a withdrawn entry, from the register.
// Kept free of server and bundler imports, so a node test can check it against the register and the files.
// Every verdict WORD read from a results file goes through readWord/readLead (verdict-words.ts): a word outside the
// field's fixed list throws, so the entry shows "see results file" and the ledger test fails, instead of a pass quietly
// reading as "did not pass".
import { readLead, readWord } from "./verdict-words.ts";
import { RESULTS_FILES } from "./results-files.ts";
import { bhAdjust, weakestP } from "./multiple-testing.ts";
import { sequentialLedgerRead } from "./bp7/sequential-looks.ts";
import { stopOf, stopWords } from "./algo21/stops.ts";

/** bp8: the sequential design of register entry 2026-12-27-bp8-props-role-questionable-forward, copied unchanged (its hash is
 * checked by the judge, and src/lib/bp8/bp8.test.ts checks it equals the register's), so the ledger reads it without the register file. */
export const BP8_ROLE_Q_ENTRY = { id: "2026-12-27-bp8-props-role-questionable-forward", registered: "2026-12-27", sequential: {"version": "seq-v1", "alpha": 0.025, "spending": "obf", "plannedRows": 320, "checkpoints": [{"date": "2027-01-13", "rows": 150}, {"date": "2027-01-28", "rows": 230}, {"date": "2027-02-17"}], "minRows": 150, "statistic": "mean d per unit (props-role-v1 Brier minus props-role-q-v1 Brier, chances as stored), t of the mean clustered by due UTC day (CR1), to z through the Student tail with G - 1 df (bp7 tToZ); under 3 due days no z", "hash": "36bd354f7035c147"} } as const;

/** bp9: the same for register entry 2026-12-27-bp9-props-late-news-worth-forward (checked by src/lib/bp9/bp9.test.ts). */
export const BP9_LATE_NEWS_ENTRY = { id: "2026-12-27-bp9-props-late-news-worth-forward", registered: "2026-12-27", sequential: {"version":"seq-v1","alpha":0.025,"spending":"obf","plannedRows":1300,"checkpoints":[{"date":"2027-01-08","rows":450},{"date":"2027-01-15","rows":900},{"date":"2027-02-17"}],"minRows":300,"statistic":"mean d per contract (the growth of our Brier gap to the price from the scored first crowd row to the inactives row), t of the mean clustered by due UTC day (CR1), to z through the Student tail with G - 1 df (bp7 tToZ); under 5 due days no z","hash":"c524b5983af8ece6"} } as const;

/**
 * passed: the register's pass rule is met and every part of it passed. passed in part: the rule is met for some
 * parts (classes, horizons, candidates) and not others; which ones is in `parts`. did not pass: the rule is not met.
 * too few to tell: the file says it had too little data to decide. void: the test's own check of its method failed,
 * so it decided nothing. withdrawn: a later register entry found a fault in its measure and withdrew its result.
 * descriptive record: published whatever it shows, with no pass or fail. running: a forward record that fills over
 * time in the database. not yet run: written down in advance, with no results file and no forward record yet.
 * will not be run: closed by a later dated entry because what it needs is not held; neither a pass nor a fail, and it still
 * counts as a try wherever tests are corrected for how many were tried (algo30).
 * see results file: the file alone cannot settle the rule (or could not be read).
 */
export type Verdict = "passed" | "passed in part" | "did not pass" | "too few to tell" | "void" | "withdrawn" | "descriptive record" | "running" | "not yet run" | "will not be run" | "see results file";

export const VERDICTS: readonly Verdict[] = ["passed", "passed in part", "did not pass", "too few to tell", "void", "withdrawn", "descriptive record", "running", "not yet run", "will not be run", "see results file"];

/**
 * The one comparison every page makes of a verdict: which pass-or-fail state it is in. "open": nothing is decided yet
 * (a forward record running, a test not yet run, or a file that cannot settle it). Pages bucket and count by this.
 */
export type VerdictState = "pass" | "part" | "fail" | "too few" | "void" | "record" | "open" | "closed";
export const VERDICT_STATE: Record<Verdict, VerdictState> = {
  passed: "pass",
  "passed in part": "part",
  "did not pass": "fail",
  "too few to tell": "too few",
  void: "void",
  withdrawn: "void",
  "descriptive record": "record",
  running: "open",
  "not yet run": "open",
  "will not be run": "closed",
  "see results file": "open",
};
/** A verdict's state; anything that is not a known verdict is "open" (decided nothing that a page may count). */
export const verdictState = (v: unknown): VerdictState => (typeof v === "string" && v in VERDICT_STATE ? VERDICT_STATE[v as Verdict] : "open");
/** Whether a verdict is one of these; typed, so a page cannot compare against a word that is not a verdict. */
export const verdictIs = (v: unknown, ...ws: Verdict[]): boolean => typeof v === "string" && (ws as string[]).includes(v);

/** For a test that passed in part: what passed, and what did not, grouped by the file's own verdict words. */
export type Parts = { passed: string[]; not: Array<{ verdict: string; items: string[] }> };

export type Outcome = { registerId: string; verdict: Verdict; said?: string | null; parts?: Parts | null };

export type RegisterEntry = { id: string; registered?: unknown; claim?: unknown; passRule?: unknown; faultFound?: unknown; [k: string]: unknown };

export type LedgerSource = {
  /** The generated results file, or null for a forward record or a withdrawn entry. */
  file: string | null;
  /** The export the mapping reads from that file. */
  exportName: string | null;
  /** Dotted paths into the export that the mapping reads; "*" walks every element of an array. */
  fields: string[];
  /** A few plain words naming the test, for places where the registered claim is too long to quote. */
  name?: string;
  read: (register: RegisterEntry[]) => Promise<Outcome>;
};

const words = (...xs: Array<string | null | undefined | false>) => xs.filter((x): x is string => typeof x === "string" && x.length > 0).join(" ") || null;

/** The verdict a plain pass flag gives; a fail the file itself calls "too few" reads as too few to tell. */
export function fromPass(registerId: string, pass: boolean | null, said: string | null = null): Outcome {
  if (pass == null) return { registerId, verdict: "see results file", said };
  if (pass) return { registerId, verdict: "passed", said };
  return { registerId, verdict: /too few/i.test(said ?? "") ? "too few to tell" : "did not pass", said };
}

type Unit = { label: string; ok: boolean; verdict: string };

/**
 * Math fix 2026-12-07: a test with several arms (exchanges, rules, classes) whose register claim names them all is not
 * fully "passed" when only some arms pass: it reads "passed in part", with the arms that did and did not. Only a claim
 * that is explicitly about "some" or "at least one" of a list (SOME_CLAIM below) reads "passed" on any one arm.
 */
export function fromArms(registerId: string, arms: Array<{ label: string; ok: boolean; verdict?: string }>, said: string | null = null): Outcome {
  const units = arms.map((a) => ({ label: a.label, ok: a.ok, verdict: a.verdict ?? (a.ok ? "passed" : "did not pass") }));
  return fromUnits(registerId, units.some((u) => u.ok), units, said);
}

/**
 * The register entries whose claim is explicitly "some"/"at least one" of a list, so one passing arm is the claim
 * passing (the test file checks each claim says so). Every other several-armed test goes through fromArms.
 */
export const SOME_CLAIM: readonly string[] = ["2026-11-30-published-signals", "2026-11-30-likelier-side", "2026-12-01-short-horizon-signals", "2026-12-02-archive-discover-confirm", "2026-12-02-rule-sweep"];

/** Group the parts that did not pass by the file's verdict words (with any bracketed figures dropped). */
export function partsOf(units: Unit[]): Parts {
  const not = new Map<string, string[]>();
  for (const u of units.filter((x) => !x.ok)) {
    const v = u.verdict.replace(/\s*\(.*\)\s*$/, "").trim() || "did not pass";
    not.set(v, [...(not.get(v) ?? []), u.label]);
  }
  return { passed: units.filter((u) => u.ok).map((u) => u.label), not: [...not].map(([verdict, items]) => ({ verdict, items })) };
}

/** A test scored part by part: passed when every part did, passed in part when some did, else from the flag. */
export function fromUnits(registerId: string, pass: boolean, units: Unit[], said: string | null = null): Outcome {
  if (!pass || !units.some((u) => u.ok)) return fromPass(registerId, false, said);
  if (units.every((u) => u.ok)) return { registerId, verdict: "passed", said };
  return { registerId, verdict: "passed in part", said, parts: partsOf(units) };
}

/**
 * Math fix 2026-12-07, a disclosure beside the registered verdict (which stands): the breakout test tried 36 rules at
 * once. Each rule's p is its weakest needed z (excess and matched, both halves; intersection-union), and the
 * Benjamini-Hochberg adjustment over all 36 (rules too thin to read count, at p = 1) says whether a pass would survive
 * a 5% false discovery rate.
 */
export function breakoutBhLine(r: { passed: Array<{ kind: string; id: string }>; classes: Record<string, { rules: Array<{ id: string; halves: Array<{ z: number | null; matchedZ: number | null }> }> } | undefined> }): string | null {
  const rules = (["equity", "crypto", "futures"] as const).flatMap((k) => (r.classes[k]?.rules ?? []).map((u) => ({ kind: k as string, id: u.id, p: weakestP(u.halves.flatMap((h) => [h.z, h.matchedZ])) })));
  if (!rules.length || !r.passed.length) return null;
  const q = bhAdjust(rules.map((x) => x.p));
  const named = (kind: string) => (kind === "equity" ? "stocks" : kind);
  const rows = r.passed.map((p) => { const i = rules.findIndex((x) => x.kind === p.kind && x.id === p.id); return { label: `${p.id} (${named(p.kind)})`, q: i >= 0 ? q[i] : 1 }; });
  const survive = rows.filter((x) => x.q <= 0.05).length;
  return `Not part of the registered verdict: adjusted for trying ${rules.length} rules at once (Benjamini-Hochberg, 5% false discovery rate, each rule judged on its weakest needed z), ${survive} of the ${rows.length} passing rules would still clear (${rows.map((x) => `${x.label} adjusted p ${x.q.toFixed(2)}`).join("; ")}).`;
}

/** A forward record: the register's own rule says it shows "filling in" until it decides. */
function running(id: string): LedgerSource {
  return {
    file: null,
    exportName: null,
    fields: [],
    read: async (register) => {
      const e = register.find((x) => x.id === id);
      const rule = typeof e?.passRule === "string" ? e.passRule : "";
      return /filling in/i.test(rule)
        ? { registerId: id, verdict: "running", said: "A forward record that fills over time; its tally is kept in the database, not in a results file, and it decides nothing until its rule's count is reached." }
        : { registerId: id, verdict: "see results file", said: null };
    },
  };
}

/** The yearly model-sources tests (scripts/backtest-model-sources.mjs): one part per feature. */
function yearlySources(id: string, exportName: "worldBankFxResults" | "owidCommoditiesResults", name: string): LedgerSource {
  return {
    file: "src/lib/model-sources-results.ts",
    exportName,
    name,
    fields: ["registerId", "features.*.key", "features.*.label", "features.*.verdict", "features.*.periods", "features.*.mean", "features.*.t"],
    read: async () => {
      const r = (await import("./model-sources-results.ts"))[exportName];
      const units = r.features.map((f) => ({ label: f.label, ok: f.verdict === "passed", verdict: f.verdict }));
      const said = r.features.map((f) => `${f.label}: ${f.periods} years, mean ${f.mean == null ? "–" : `${(f.mean * 100).toFixed(1)}%`} a year after cost, t ${f.t ?? "–"}, ${f.verdict}`).join("; ");
      const anyPass = units.some((u) => u.ok);
      if (!anyPass && units.every((u) => u.verdict === "too few to tell")) return { registerId: r.registerId, verdict: "too few to tell", said };
      return fromUnits(r.registerId, anyPass, units, said);
    },
  };
}

/** A test written down but not yet run: it has no results file and no forward record yet, so it decides nothing. */
function notYetRun(id: string): LedgerSource {
  return { file: null, exportName: null, fields: [], read: async () => ({ registerId: id, verdict: "not yet run", said: "Written down in advance; not yet run." }) };
}

/** A test a later dated entry closed without a run (its `closed` list names this id and says why). Without such an entry it reads "not yet run". */
function willNotBeRun(id: string): LedgerSource {
  return {
    file: null,
    exportName: null,
    fields: [],
    read: async (register) => {
      const by = register.flatMap((e) => (Array.isArray(e.closed) ? (e.closed as Array<{ id?: unknown; why?: unknown }>).filter((c) => c?.id === id).map((c) => ({ day: String(e.registered ?? ""), why: String(c.why ?? "") })) : []))[0];
      return by ? { registerId: id, verdict: "will not be run", said: `Closed on ${by.day} without a run: neither a pass nor a fail. ${by.why}` } : { registerId: id, verdict: "not yet run", said: "Written down in advance; not yet run." };
    },
  };
}

/** A test whose result a later register entry withdrew; the withdrawing entry is found by its faultFound naming this id. */
function withdrawn(id: string): LedgerSource {
  return {
    file: null,
    exportName: null,
    fields: [],
    read: async (register) => {
      const by = register.find((x) => typeof x.faultFound === "string" && x.faultFound.includes(id) && /withdrawn/i.test(x.faultFound));
      if (!by) return { registerId: id, verdict: "see results file", said: null };
      const first = String(by.faultFound).match(/^(.+?[.?!])(?:\s|$)/)?.[1] ?? String(by.faultFound);
      return { registerId: id, verdict: "withdrawn", said: `${first} Measured again, without the fault, as ${by.id}.` };
    },
  };
}

const cellLabel = (c: { label: string; horizon: string }) => `${c.label}, ${c.horizon}`;

/**
 * The two long research indexes (the "French" series) are evidence only, never a fund card: their label is glossed
 * so a part-pass on them is never read as a stock fund's. `from` is the first date the cell's history starts.
 */
const LONG_INDEX: Record<string, string> = { "us-long": "US stocks", "foreign-long": "Foreign stocks" };
const partLabel = (c: { cls: string; label: string; horizon: string }, from?: string | null) =>
  LONG_INDEX[c.cls] ? `${LONG_INDEX[c.cls]}${from ? ` since ${String(from).slice(0, 4)}` : ""} (a long research index, evidence only, not a fund), ${c.horizon}` : cellLabel(c);

// ------------------------------------------------------------------ the owner's "Explosive Moves" program (2026-12-06)

/** The three verdict words scripts/backtest-explosive.mjs writes; anything else throws (shown as "see results file"). */
const EXPLOSIVE_WORDS = ["holds", "fails", "inconclusive"] as const;
function explosiveWord(v: unknown): (typeof EXPLOSIVE_WORDS)[number] {
  if (typeof v === "string" && (EXPLOSIVE_WORDS as readonly string[]).includes(v)) return v as (typeof EXPLOSIVE_WORDS)[number];
  throw new Error(`explosive verdict: "${String(v)}" is not one of the words its results script writes`);
}

/** A history test of the program: holds = passed, fails = did not pass, inconclusive = too few to tell. */
function explosiveHistory(id: string, exportName: "explosiveH1" | "explosiveH5Daily" | "explosiveH6" | "explosiveH8History", name: string): LedgerSource {
  return {
    file: "src/lib/explosive-results.ts",
    exportName,
    name,
    fields: ["registerId", "status", "verdict", "headline"],
    read: async () => {
      const r = (await import("./explosive-results.ts"))[exportName];
      if (r.status !== "scored") return { registerId: r.registerId, verdict: "not yet run", said: r.headline };
      const w = explosiveWord(r.verdict);
      return { registerId: r.registerId, verdict: w === "holds" ? "passed" : w === "fails" ? "did not pass" : "too few to tell", said: r.headline };
    },
  };
}

/** A forward record of the program: kept in the site's kv store, decided at its registered count or date. */
function explosiveForward(id: string, name: string, said: string, verdict: Verdict = "running"): LedgerSource {
  return { file: null, exportName: null, fields: [], name, read: async () => ({ registerId: id, verdict, said }) };
}

/** The two explosive-direction history entries: one unit per (class, horizon) on the held-out months. */
function explosiveDirection(which: "vote" | "logit", exportName: string, name: string): LedgerSource {
  return {
    file: "src/lib/explosive-direction-results.ts",
    exportName,
    name,
    fields: ["registerId", "verdict", "headline", "judge.*.cls", "judge.*.h", "judge.*.verdict"],
    read: async () => {
      const r = (await import("./explosive-direction-results.ts")).explosiveDirectionResults[which];
      for (const c of r.judge) if (!["PASSED", "DID NOT PASS", "TOO FEW"].includes(c.verdict)) throw new Error(`explosive direction verdict "${String(c.verdict)}" is not one of the script's words`);
      if (!["passed in part", "did not pass"].includes(r.verdict)) throw new Error(`explosive direction file verdict "${String(r.verdict)}" is not one of the script's words`);
      const units = r.judge.map((c) => ({ label: `${c.cls} ${c.h} ${c.cls === "coin" ? "days" : "sessions"}`, ok: c.verdict === "PASSED", verdict: c.verdict.toLowerCase() }));
      return fromUnits(r.registerId, r.verdict !== "did not pass", units, r.headline);
    },
  };
}

export const LEDGER: Record<string, LedgerSource> = {
  "2026-11-30-published-signals": { file: "src/lib/signal-results.ts", exportName: "signalResults", fields: ["registerId", "usable"], read: async () => { const r = (await import("./signal-results.ts")).signalResults; return fromPass(r.registerId, r.usable.length > 0); } },
  "2026-11-30-likelier-side": { file: "src/lib/bets-backtest.ts", exportName: "betsBacktest", fields: ["registerId", "paid"], read: async () => { const r = (await import("./bets-backtest.ts")).betsBacktest; return fromPass(r.registerId, r.paid.length > 0); } },
  "2026-11-30-fund-entry-exit": { file: "src/lib/fund-timing-results.ts", exportName: "fundTiming", fields: ["registerId", "pullback.pass", "dailyPass", "stopPass"], read: async () => { const r = (await import("./fund-timing-results.ts")).fundTiming; return fromArms(r.registerId, [{ label: "A: buying on a pullback", ok: r.pullback.pass }, { label: "B: checking every day", ok: r.dailyPass }, { label: "C: a 10% trailing stop", ok: r.stopPass }]); } },
  "2026-11-30-pullback-repeat": withdrawn("2026-11-30-pullback-repeat"),
  // Its rule needs ORIGINAL HOLDS (not in this file) AND a repeat of REPEATED or PARTLY: "not repeated" alone settles
  // it as not passed; any other repeat verdict cannot be settled from this file.
  "2026-11-30-pullback-corrected": { file: "src/lib/pullback-repeat-results.ts", exportName: "pullbackRepeat", fields: ["registerId", "verdict"], read: async () => { const r = (await import("./pullback-repeat-results.ts")).pullbackRepeat; return fromPass(r.registerId, readWord(r.verdict, "pullbackRepeat") === "not repeated" ? false : null, r.verdict); } },
  "2026-12-01-short-horizon-signals": { file: "src/lib/short-signal-results.ts", exportName: "shortSignalResults", fields: ["registerId", "usable"], read: async () => { const r = (await import("./short-signal-results.ts")).shortSignalResults; return fromPass(r.registerId, r.usable.length > 0); } },
  "2026-12-01-bet-trend-attention": { file: "src/lib/bet-trend-results.ts", exportName: "betTrend", fields: ["registerId", "passed", "polymarket.trend.pass", "kalshi.trend.pass", "attention.pass"], read: async () => { const r = (await import("./bet-trend-results.ts")).betTrend; return fromArms(r.registerId, [{ label: "Polymarket price trend", ok: r.polymarket.trend.pass }, { label: "Kalshi price trend", ok: r.kalshi.trend.pass }, { label: "public attention", ok: r.attention.pass }]); } },
  "2026-12-01-better-than-price": { file: "src/lib/calibration-results.ts", exportName: "calibration", fields: ["registerId", "polymarket.passed", "kalshi.passed"], read: async () => { const r = (await import("./calibration-results.ts")).calibration; return fromArms(r.registerId, [{ label: "Polymarket", ok: r.polymarket.passed.length > 0 }, { label: "Kalshi", ok: r.kalshi.passed.length > 0 }]); } },
  "2026-12-01-polymarket-shrink": { file: "src/lib/shrink-results.ts", exportName: "shrinkResults", fields: ["registerId", "pass"], read: async () => { const r = (await import("./shrink-results.ts")).shrinkResults; return fromPass(r.registerId, r.pass); } },
  "2026-12-01-polymarket-cheap-yes": { file: "src/lib/cheap-yes-results.ts", exportName: "cheapYes", fields: ["registerId", "pass"], read: async () => { const r = (await import("./cheap-yes-results.ts")).cheapYes; return fromPass(r.registerId, r.pass); } },
  // Read once by its judge (algo22, /api/jobs?mode=looks) on 2026-12-30: the first 300 settled bets of each exchange.
  "2026-12-01-cheap-yes-forward": { file: null, exportName: null, fields: [], name: "Buying cheap 'yes' bets at the asking price, 2 to 20 in 100, a day or more before they close", read: async () => ({ registerId: "2026-12-01-cheap-yes-forward", verdict: "did not pass" as const, said: "Not usable on either exchange, at 300 settled bets on each. Kalshi: asked 12.3 cents on average, came true 5.7% of the time, a loss of 6.6 cents a share, 5.0 standard errors below zero. Polymarket: asked 12.5 cents, came true 7.3%, a loss of 5.1 cents a share, 3.2 standard errors below zero. Before any exchange fee. The bets were marked on a few days in early December and bets on one question are not grouped, so the true uncertainty is wider. Read once on 2026-12-30." }) },
  "2026-12-01-field-coherence": { file: "src/lib/field-coherence-results.ts", exportName: "fieldCoherence", fields: ["registerId", "pass"], read: async () => { const r = (await import("./field-coherence-results.ts")).fieldCoherence; return fromPass(r.registerId, r.pass); } },
  "2026-12-01-turn-of-month": { file: "src/lib/turn-of-month-results.ts", exportName: "turnOfMonth", fields: ["registerId", "pass", "verdict"], read: async () => { const r = (await import("./turn-of-month-results.ts")).turnOfMonth; return fromPass(r.registerId, r.pass, r.verdict); } },
  "2026-12-01-derisking-matched-risk": { file: "src/lib/matched-risk-results.ts", exportName: "matchedRisk", fields: ["registerId", "pass", "verdict"], read: async () => { const r = (await import("./matched-risk-results.ts")).matchedRisk; return fromPass(r.registerId, r.pass, r.verdict); } },
  "2026-12-01-lowvar-alpha": { file: "src/lib/lowvar-results.ts", exportName: "lowvar", fields: ["registerId", "pass", "verdict"], read: async () => { const r = (await import("./lowvar-results.ts")).lowvar; return fromPass(r.registerId, r.pass, r.verdict); } },
  "2026-12-01-accuracy-audit": { file: "src/lib/accuracy-results.ts", exportName: "accuracy", fields: ["registerId", "polymarket.corrections", "kalshi.corrections"], read: async () => { const r = (await import("./accuracy-results.ts")).accuracy; return fromArms(r.registerId, [{ label: "Polymarket", ok: r.polymarket.corrections.some((c) => c.pass) }, { label: "Kalshi", ok: r.kalshi.corrections.some((c) => c.pass) }]); } },
  "2026-12-01-below-line-swing": { file: "src/lib/below-line-swing-results.ts", exportName: "belowLineSwing", fields: ["registerId", "pass", "verdict"], read: async () => { const r = (await import("./below-line-swing-results.ts")).belowLineSwing; return fromPass(r.registerId, r.pass, r.verdict); } },
  "2026-12-01-check-flip-chance": { file: "src/lib/flip-chance-results.ts", exportName: "flipChance", fields: ["registerId", "pass", "verdict"], read: async () => { const r = (await import("./flip-chance-results.ts")).flipChance; return fromPass(r.registerId, r.pass, r.verdict); } },
  "2026-12-01-volshare-episodes": { file: "src/lib/volshare-results.ts", exportName: "volShare", fields: ["registerId", "pass", "verdict"], read: async () => { const r = (await import("./volshare-results.ts")).volShare; return fromPass(r.registerId, r.pass, r.verdict); } },
  "2026-12-01-cut-winners": { file: "src/lib/cut-winners-results.ts", exportName: "cutWinners", fields: ["registerId", "pass", "verdict"], read: async () => { const r = (await import("./cut-winners-results.ts")).cutWinners; return fromPass(r.registerId, r.pass, r.verdict); } },
  "2026-12-01-deep-break-exit": { file: "src/lib/deep-break-results.ts", exportName: "deepBreak", fields: ["registerId", "pass", "verdict"], read: async () => { const r = (await import("./deep-break-results.ts")).deepBreak; return fromPass(r.registerId, r.pass, r.verdictText ?? r.verdict); } },
  "2026-12-01-trend-age": { file: "src/lib/trend-age-results.ts", exportName: "trendAge", fields: ["registerId", "pass", "verdict"], read: async () => { const r = (await import("./trend-age-results.ts")).trendAge; return fromPass(r.registerId, r.pass, r.verdict); } },
  "2026-12-01-ten-month-fresh-markets": {
    file: "src/lib/fresh-markets-results.ts",
    exportName: "freshMarkets",
    fields: ["registerId", "pass", "classes.*.verdictKind", "classes.*.verdict"],
    read: async () => {
      const r = (await import("./fresh-markets-results.ts")).freshMarkets;
      const said = r.classes.map((c) => `${c.id}: ${c.verdict}`).join("; ");
      // Every class decided nothing: the test's own check failed everywhere, so it is void, not a fail.
      if (!r.pass && r.classes.length && r.classes.every((c) => c.verdictKind === "decided nothing")) return { registerId: r.registerId, verdict: "void", said };
      // One unit per market class (E1-E3): one class passing is "passed in part", not "passed" (math fix 2026-12-07).
      return fromArms(r.registerId, r.classes.map((c) => ({ label: c.id, ok: String(c.verdictKind).startsWith("PASS"), verdict: c.verdictKind })), said);
    },
  },
  "2026-12-01-century-trend-yearly": {
    file: "src/lib/century-trend-results.ts",
    exportName: "centuryTrend",
    fields: ["registerId", "pass", "rules.*.pass", "rules.*.verdict", "rules.*.id"],
    read: async () => {
      const r = (await import("./century-trend-results.ts")).centuryTrend;
      const said = r.rules.map((x) => `${x.id}: ${x.verdict}`).join("; ");
      if (!r.pass && r.rules.length && r.rules.every((x) => readLead(x.verdict, "centuryRule") === "decided nothing")) return { registerId: r.registerId, verdict: "void", said };
      // The claim is "each of two yearly rules": one rule passing is "passed in part" (math fix 2026-12-07).
      return fromArms(r.registerId, r.rules.map((x) => ({ label: x.id, ok: x.pass })), said);
    },
  },
  "2026-12-01-walkforward-family": { file: "src/lib/walkforward-results.ts", exportName: "walkforward", fields: ["registerId", "pass", "siteSentence", "classes.*.id", "classes.*.pass"], read: async () => { const r = (await import("./walkforward-results.ts")).walkforward; return fromArms(r.registerId, r.classes.map((c) => ({ label: c.id, ok: c.pass })), r.siteSentence); } },
  "2026-12-02-outside-forward": running("2026-12-02-outside-forward"),
  "2026-12-02-kalshi-longshot-fills": { file: "src/lib/kalshi-fills-results.ts", exportName: "kalshiFills", fields: ["registerId", "armA.pass", "armB.pass", "armA.verdict", "armB.verdict"], read: async () => { const r = (await import("./kalshi-fills-results.ts")).kalshiFills; return fromArms(r.registerId, [{ label: "(A) cheap yes fills", ok: r.armA.pass }, { label: "(B) resting no orders", ok: r.armB.pass }], words(r.armA.verdict && `(A) ${r.armA.verdict}`, r.armB.verdict && `(B) ${r.armB.verdict}`)); } },
  "2026-12-02-weather-bias-correction": { file: "src/lib/weather-bias-results.ts", exportName: "weatherBias", fields: ["registerId", "pass", "verdict", "kill.void"], read: async () => { const r = (await import("./weather-bias-results.ts")).weatherBias; return r.kill.void ? { registerId: r.registerId, verdict: "void", said: r.verdict } : fromPass(r.registerId, r.pass, r.verdict); } },
  "2026-12-02-archive-calibration-atlas": {
    file: "src/lib/archive-atlas-results.ts",
    exportName: "archiveAtlas",
    fields: ["registerId", "verdict.passRule", "verdict.kalshi", "verdict.polymarket", "integrityGate.overallPass"],
    read: async () => {
      const r = (await import("./archive-atlas-results.ts")).archiveAtlas;
      return { registerId: r.registerId, verdict: "descriptive record", said: words(r.verdict.kalshi, r.verdict.polymarket) };
    },
  },
  "2026-12-02-archive-discover-confirm": {
    file: "src/lib/archive-discover-results.ts",
    exportName: "archiveDiscover",
    fields: ["registerId", "verdict.kalshi", "verdict.polymarket", "verdict.entryVoid", "confirm.cells.*.forecast.confirmed"],
    read: async () => {
      const r = (await import("./archive-discover-results.ts")).archiveDiscover;
      const said = words(r.verdict.kalshi, r.verdict.polymarket);
      if (r.verdict.entryVoid) return { registerId: r.registerId, verdict: "void", said };
      return fromPass(r.registerId, r.confirm.cells.some((c) => c.forecast.confirmed), said);
    },
  },
  "2026-12-02-archive-same-question": {
    file: "src/lib/archive-same-question-results.ts",
    exportName: "archiveSameQuestion",
    fields: ["registerId", "verdict.void", "verdict.game", "verdict.oneDay", "verdict.headline"],
    read: async () => {
      const r = (await import("./archive-same-question-results.ts")).archiveSameQuestion;
      const said = words(r.verdict.game, r.verdict.oneDay);
      if (r.verdict.void) return { registerId: r.registerId, verdict: "void", said };
      // The rule: one exchange BETTER by 2 SE in both halves. The file's words say whether either was.
      // The deciding horizon is the headline's; the other horizon's "too few" is reported, not deciding.
      return { ...fromPass(r.registerId, !/neither exchange/i.test(r.verdict.headline), r.verdict.headline), said };
    },
  },
  "2026-12-02-swing-size-forecast": {
    file: "src/lib/swing-size-results.ts",
    exportName: "swingSize",
    name: "Forecasting how much a market moves",
    fields: ["registerId", "pass", "placeboVoid", "cells.*.cls", "cells.*.label", "cells.*.horizon", "cells.*.pass", "cells.*.verdict", "cells.*.halves.*.from"],
    read: async () => {
      const r = (await import("./swing-size-results.ts")).swingSize;
      if (r.placeboVoid) return { registerId: r.registerId, verdict: "void", said: "Its own check on made-up histories failed, so it decided nothing." };
      return fromUnits(r.registerId, r.pass, r.cells.map((c) => ({ label: partLabel(c, c.halves[0]?.from), ok: c.pass === true, verdict: c.verdict })));
    },
  },
  "2026-12-02-range-calibration": {
    file: "src/lib/range-calibration-results.ts",
    exportName: "rangeCalibration",
    name: "Ranges of how far a market may move",
    fields: ["registerId", "pass", "placeboVoid", "cells.*.cls", "cells.*.label", "cells.*.horizon", "cells.*.verdict", "cells.*.widthLabel", "cells.*.siteModel"],
    read: async () => {
      const r = (await import("./range-calibration-results.ts")).rangeCalibration;
      if (r.placeboVoid) return { registerId: r.registerId, verdict: "void", said: "Its own check with stale forecasts failed, so it decided nothing." };
      return fromUnits(
        r.registerId,
        r.pass,
        r.cells.map((c) => {
          const from = c.models[(c.siteModel ?? "har") as "har" | "ewma"]?.halves?.[0]?.from ?? null;
          const label = partLabel(c, from);
          return { label: c.widthLabel ? `${label} (${c.widthLabel})` : label, ok: readWord(c.verdict, "rangeCalibration") === "calibrated", verdict: c.verdict };
        }),
      );
    },
  },
  "2026-12-02-options-implied-swing": {
    file: "src/lib/options-swing-results.ts",
    exportName: "optionsSwing",
    fields: ["registerId", "pass", "placeboVoid", "cells.*.market", "cells.*.horizon", "cells.*.verdict"],
    read: async () => {
      const r = (await import("./options-swing-results.ts")).optionsSwing;
      const said = partsOf(r.cells.map((c) => ({ label: `${c.market} ${c.horizon}`, ok: false, verdict: c.verdict }))).not.map((g) => `${g.verdict}: ${g.items.join(", ")}`).join("; ");
      if (r.placeboVoid) return { registerId: r.registerId, verdict: "void", said };
      return fromPass(r.registerId, r.pass, said);
    },
  },
  "2026-12-02-portfolio-comovement": {
    file: "src/lib/portfolio-comovement-results.ts",
    exportName: "portfolioComovement",
    fields: ["registerId", "pass", "verdict", "placebo.void"],
    read: async () => {
      const r = (await import("./portfolio-comovement-results.ts")).portfolioComovement;
      return r.placebo.void ? { registerId: r.registerId, verdict: "void", said: r.verdict } : fromPass(r.registerId, r.pass, r.verdict);
    },
  },
  "2026-12-02-xasset-swing-within": {
    file: "src/lib/swing-within-results.ts",
    exportName: "swingWithin",
    fields: ["registerId", "pass", "verdict", "voidReason"],
    read: async () => {
      const r = (await import("./swing-within-results.ts")).swingWithin;
      return readWord(r.verdict, "swingWithin") === "VOID" ? { registerId: r.registerId, verdict: "void", said: r.voidReason } : fromPass(r.registerId, r.pass, r.verdict);
    },
  },
  "2026-12-02-levels-fill-odds": {
    file: "src/lib/levels-fill-results.ts",
    exportName: "levelsFill",
    name: "Whether price levels' stated odds of trading hold",
    fields: ["registerId", "pass", "void", "classes.*.label", "classes.*.verdict"],
    read: async () => {
      const r = (await import("./levels-fill-results.ts")).levelsFill;
      const said = partsOf(r.classes.map((c) => ({ label: c.label, ok: false, verdict: c.verdict }))).not.map((g) => `${g.verdict}: ${g.items.join(", ")}`).join("; ");
      if (r.void) return { registerId: r.registerId, verdict: "void", said };
      // A class passes only when its odds hold; the file's own verdict words decide "too few to tell".
      if (!r.pass && r.classes.length && r.classes.every((c) => readWord(c.verdict, "levelsFill") === "too few to tell")) return { registerId: r.registerId, verdict: "too few to tell", said };
      // The script writes "odds hold" for a class that holds; "holds as stated" is the older wording of the same.
      return fromUnits(r.registerId, r.pass, r.classes.map((c) => { const w = readWord(c.verdict, "levelsFill"); return { label: c.label, ok: w === "odds hold" || w === "holds as stated", verdict: c.verdict }; }), said);
    },
  },
  "2026-12-02-levels-wait-or-now": {
    file: "src/lib/levels-wait-results.ts",
    exportName: "levelsWait",
    name: "Whether resting an order beats trading at once",
    fields: ["registerId", "pass", "anyDirectionCalled", "classes.*.label", "classes.*.void", "classes.*.cells.*.side", "classes.*.cells.*.p", "classes.*.cells.*.verdict"],
    read: async () => {
      const r = (await import("./levels-wait-results.ts")).levelsWait;
      // Its rule gives each class, side and level a verdict (waiting cost, waiting saved, no clear difference); the
      // file's pass only says no class was voided. So the parts are the 36 cells, and a part "passes" where the rule
      // called a direction.
      if (r.classes.every((c) => c.void)) return { registerId: r.registerId, verdict: "void", said: r.passMeaning };
      const units = r.classes.flatMap((c) => (c.void ? [] : c.cells.map((x) => ({ label: `${c.label}, ${x.side} at ${Math.round(x.p * 100)} in 100${x.verdict !== "no clear difference" ? ` (${x.verdict} at the stated cost)` : ""}`, ok: readWord(x.verdict, "levelsWait") !== "no clear difference", verdict: x.verdict }))));
      const said = partsOf(units).not.map((g) => `${g.verdict}: ${g.items.length} of ${units.length} cells`).join("; ");
      if (!units.some((u) => u.ok)) return { registerId: r.registerId, verdict: "did not pass", said: `No direction called. ${said}` };
      return fromUnits(r.registerId, r.anyDirectionCalled, units, said);
    },
  },
  "2026-12-02-stock-fund-range-repair": {
    file: "src/lib/stock-fund-range-results.ts",
    exportName: "stockFundRange",
    name: "A repaired weekly range for stock funds",
    fields: ["registerId", "pass", "arms.*.arm", "arms.*.label", "arms.*.verdict", "arms.*.calibrated", "arms.*.void"],
    read: async () => {
      const r = (await import("./stock-fund-range-results.ts")).stockFundRange;
      if (r.arms.every((a) => a.void)) return { registerId: r.registerId, verdict: "void", said: "Its own check could not tell a stale forecast from a fresh one, so it decided nothing." };
      return fromUnits(r.registerId, r.pass, r.arms.map((a) => ({ label: `${a.arm === "F" ? "Foreign stock funds (EFA, EEM)" : "US stock funds (SPY, IWM, VNQ)"}, tested on ${a.label}`, ok: a.calibrated === true && !a.void, verdict: a.verdict })));
    },
  },
  "2026-12-02-stock-weekly-ranges": {
    file: "src/lib/stock-ranges-results.ts",
    exportName: "stockRanges",
    name: "Weekly ranges for single large stocks",
    fields: ["registerId", "pass", "verdict", "site.wording.card"],
    read: async () => {
      const r = (await import("./stock-ranges-results.ts")).stockRanges;
      if (readLead(r.verdict, "stockRanges") === "VOID") return { registerId: r.registerId, verdict: "void", said: r.verdict };
      return fromPass(r.registerId, r.pass, r.site.wording.card);
    },
  },
  "2026-12-02-xasset-swing-within-v2": {
    file: "src/lib/swing-within-v2-results.ts",
    exportName: "swingWithinV2",
    fields: ["registerId", "pass", "void", "verdict"],
    read: async () => {
      const r = (await import("./swing-within-v2-results.ts")).swingWithinV2;
      return r.void ? { registerId: r.registerId, verdict: "void", said: r.verdict } : fromPass(r.registerId, r.pass, r.verdict);
    },
  },
  "2026-12-02-xasset-flip-recal-v2": {
    file: "src/lib/flip-recal-v2-results.ts",
    exportName: "flipRecalV2",
    fields: ["registerId", "pass", "void", "verdict"],
    read: async () => {
      const r = (await import("./flip-recal-v2-results.ts")).flipRecalV2;
      return r.void ? { registerId: r.registerId, verdict: "void", said: r.verdict } : fromPass(r.registerId, r.pass, r.verdict);
    },
  },
  "2026-12-02-xasset-flip-recal": {
    file: "src/lib/flip-recal-results.ts",
    exportName: "flipRecal",
    fields: ["registerId", "pass", "verdict", "voidReason"],
    read: async () => {
      const r = (await import("./flip-recal-results.ts")).flipRecal;
      return readWord(r.verdict, "flipRecal") === "VOID" ? { registerId: r.registerId, verdict: "void", said: r.voidReason } : fromPass(r.registerId, r.pass, r.verdict);
    },
  },
  "2026-12-02-xasset-comovement-record": {
    file: "src/lib/comovement-record-results.ts",
    exportName: "comovementRecord",
    fields: ["registerId", "pass", "passMeaning"],
    read: async () => {
      const r = (await import("./comovement-record-results.ts")).comovementRecord;
      return r.pass == null ? { registerId: r.registerId, verdict: "descriptive record", said: `No pass or fail (${r.passMeaning}).` } : fromPass(r.registerId, r.pass);
    },
  },
  "2026-12-02-xasset-comovement-discover-confirm": {
    file: "src/lib/comovement-search-results.ts",
    exportName: "comovementSearch",
    name: "Ten candidates for how markets move together",
    fields: ["registerId", "pass", "headline", "placeboP2.entryVoid", "candidates.*.id", "candidates.*.label", "candidates.*.verdict", "disclosures"],
    read: async () => {
      const r = (await import("./comovement-search-results.ts")).comovementSearch;
      if (r.placeboP2.entryVoid) return { registerId: r.registerId, verdict: "void", said: r.headline };
      // "CONFIRMED and USABLE" and "CONFIRMED: a statistical lean…" are confirmed too, as the script itself counts them.
      return fromUnits(r.registerId, r.pass, r.candidates.map((c) => ({ label: c.label, ok: readLead(c.verdict, "comovementCandidate") === "CONFIRMED", verdict: c.verdict })), words(`${r.headline}.`, r.disclosures[0]));
    },
  },
  // Read once by its judge (algo22, /api/jobs?mode=looks) on 2026-12-30.
  "2026-12-02-live-scorecard-tier-test": { file: null, exportName: null, fields: [], name: "Whether thinly quoted bets are less accurate", read: async () => ({ registerId: "2026-12-02-live-scorecard-tier-test", verdict: "did not pass" as const, said: "Thinly quoted bets were not found to be less accurate. Over 2,938 events the difference was -0.018, 1.4 standard errors the other way, and the two other ways to weigh it agree. Only about 300 of the events had a thin quote, most of them Kalshi sports, so a small difference could be missed. Read once on 2026-12-30." }) },
  "2026-12-02-devig-method": {
    file: "src/lib/devig-results.ts",
    exportName: "devig",
    name: "Which way of removing a bookmaker's margin is most accurate",
    fields: ["registerId", "pass", "headline"],
    read: async () => {
      const r = (await import("./devig-results.ts")).devig;
      return fromPass(r.registerId, r.pass, r.headline);
    },
  },
  "2026-12-02-earnings-week-swing": {
    file: "src/lib/earnings-swing-results.ts",
    exportName: "earningsSwingResults",
    name: "How far a stock moves in its earnings week",
    fields: ["registerId", "headline"],
    read: async () => {
      const r = (await import("./earnings-swing-results.ts")).earningsSwingResults;
      return { registerId: r.registerId, verdict: "void", said: r.headline };
    },
  },
  "2026-12-02-fomc-week-swing": {
    file: "src/lib/fomc-swing-results.ts",
    exportName: "fomcSwing",
    name: "Whether bond funds swing more in Fed-meeting weeks",
    fields: ["registerId", "verdict", "headline"],
    read: async () => {
      const r = (await import("./fomc-swing-results.ts")).fomcSwing;
      const w = readWord(r.verdict, "passFailVoid");
      return w === "VOID" ? { registerId: r.registerId, verdict: "void", said: r.headline } : fromPass(r.registerId, w === "PASS", r.headline);
    },
  },
  "2026-12-02-polymarket-onchain-atlas": {
    file: "src/lib/onchain-atlas-results.ts",
    exportName: "onchainAtlas",
    name: "Polymarket's record, with outcomes read from the blockchain",
    fields: ["registerId", "headline"],
    read: async () => {
      const r = (await import("./onchain-atlas-results.ts")).onchainAtlas;
      return { registerId: r.registerId, verdict: "void", said: r.headline };
    },
  },
  "2026-12-02-bet-price-range": {
    file: "src/lib/bet-range-results.ts",
    exportName: "betRange",
    name: "A day-ahead range for a bet's own price",
    fields: ["registerId", "headline"],
    read: async () => {
      const r = (await import("./bet-range-results.ts")).betRange;
      return { registerId: r.registerId, verdict: "void", said: r.headline };
    },
  },
  "2026-12-02-our-pick-rule": { ...notYetRun("2026-12-02-our-pick-rule"), name: "The rule for what 'Our pick' shows" },
  "2026-12-02-weather-corrected-pick-hit": {
    file: "src/lib/weather-pick-results.ts",
    exportName: "weatherPick",
    name: "Whether the weather model's pick is right as often as the crowd's",
    fields: ["registerId", "verdict", "plain"],
    read: async () => {
      const r = (await import("./weather-pick-results.ts")).weatherPick;
      const w = readWord(r.verdict, "weatherPick");
      return w === "VOID" ? { registerId: r.registerId, verdict: "void", said: r.plain } : fromPass(r.registerId, w === "BEAT", r.plain);
    },
  },
  "2026-12-02-mortgage-treasury-conditional": { ...notYetRun("2026-12-02-mortgage-treasury-conditional"), name: "Mortgage rates from this week's Treasury move" },
  "2026-12-02-props-sportsbook-line": { file: "src/lib/props-sportsbook-line-results.ts", exportName: "propsSportsbookLine", name: "A sportsbook's price for the same player line", fields: ["registerId", "verdict", "headline"], read: async () => { const r = (await import("./props-sportsbook-line-results.ts")).propsSportsbookLine; return { registerId: r.registerId, verdict: r.verdict, said: r.headline }; } },
  "2026-12-02-props-model-gate": { file: "src/lib/props-gate-results.ts", exportName: "propsGate", name: "A fuller player model, mixed into the crowd's price", fields: ["registerId", "verdict", "headline"], read: async () => { const r = (await import("./props-gate-results.ts")).propsGate; return { registerId: r.registerId, verdict: r.verdict, said: r.headline }; } },
  "2026-12-02-cheap-stock-jump": { file: "src/lib/cheap-stocks-results.ts", exportName: "cheapStocksResults", name: "Whether a fixed rule finds cheap stocks that jump", fields: ["registerId", "headline"], read: async () => { const r = (await import("./cheap-stocks-results.ts")).cheapStocksResults; return { registerId: r.registerId, verdict: r.void ? "void" : r.arms.some((a) => readWord(a.verdict, "onHistory") === "PASS ON HISTORY") ? "passed in part" : "did not pass", said: `${r.headline} History only: the forward record, not yet decided, is the final word. ${(await import("./tests2/under10-traded.ts")).TRADED_NOTE}`, parts: r.void ? null : { passed: r.arms.filter((a) => readWord(a.verdict, "onHistory") === "PASS ON HISTORY").map((a) => `${a.id} on history`), not: [{ verdict: "not yet decided", items: ["the forward record, which is the final word"] }] } }; } },
  "2026-12-02-cheap-growth-forward": { file: null, exportName: null, fields: [], name: "Whether growing cheap companies with good news jump more often", read: async () => ({ registerId: "2026-12-02-cheap-growth-forward", verdict: "running", said: "A forward record that fills over time in the database; each arm (growing revenue, early revenue, good news) is judged once at 200 flagged stocks over 120 sessions or on 2027-12-31, and nothing has passed yet." }) },
  "2026-12-07-cheap-accel-forward": { file: null, exportName: null, fields: [], name: "Whether cheap companies with revenue speeding up jump more often", read: async () => ({ registerId: "2026-12-07-cheap-accel-forward", verdict: "running", said: "A forward record that fills over time in the database from the 2026-12-07 session on; each arm (revenue speeding up; speeding up with no cash burn and little dilution) is judged once at 60 and at 20 sessions, at 200 graded flags over 120 sessions or on 2028-06-30, and nothing has been judged yet." }) },
  "2026-12-02-options-unusual-forward": { ...notYetRun("2026-12-02-options-unusual-forward"), name: "Whether unusual one-sided options days say anything about the next week" },
  "2026-12-02-model-stock-portfolio": { file: "src/lib/model-portfolio-monthly-results.ts", exportName: "modelPortfolioMonthlyResults", name: "A fixed 20-stock portfolio against owning every stock", fields: ["registerId", "verdict", "why", "headline"], read: async () => { const r = (await import("./model-portfolio-monthly-results.ts")).modelPortfolioMonthlyResults; const w = readWord(r.verdict, "passNoEdgeVoid"); return { registerId: r.registerId, verdict: w === "PASS" ? "passed" : w === "VOID" ? "void" : "did not pass", said: `${r.comparedWithFirst.firstLine} ${r.headline} Second run on complete monthly prices (amendment 1), the result of record. History only: the forward record is kept separately in the database.` }; } },
  "2026-12-02-entry-open-or-close": { file: "src/lib/entry-open-close-results.ts", exportName: "entryOpenCloseResults", name: "Whether the open or the close is the better moment to buy", fields: ["registerId", "void", "headline", "groups.*.label", "groups.*.verdict"], read: async () => { const r = (await import("./entry-open-close-results.ts")).entryOpenCloseResults; if (r.void) return { registerId: r.registerId, verdict: "void", said: r.headline }; const units = r.groups.map((g) => ({ label: g.label, ok: g.verdict === "the close is the better entry", verdict: g.verdict })); return fromUnits(r.registerId, units.some((u) => u.ok), units, r.headline); } },
  "2026-12-02-entry-all-at-once-or-spread": { file: "src/lib/entry-spread-results.ts", exportName: "entrySpreadResults", name: "Going in all at once against spreading it over months", fields: ["registerId", "void", "headline", "cells.*.label", "cells.*.verdict"], read: async () => { const r = (await import("./entry-spread-results.ts")).entrySpreadResults; if (r.void || r.cells.every((c) => readWord(c.verdict, "entrySpread") === "VOID")) return { registerId: r.registerId, verdict: "void", said: r.headline }; const units = r.cells.map((c) => ({ label: c.label, ok: readWord(c.verdict, "entrySpread") === "PASSES", verdict: c.verdict.toLowerCase() })); if (!units.some((u) => u.ok)) return { registerId: r.registerId, verdict: r.cells.every((c) => readWord(c.verdict, "entrySpread") === "TOO FEW TO TELL") ? "too few to tell" : "did not pass", said: r.headline }; return fromUnits(r.registerId, true, units, r.headline); } },
  "2026-12-02-entry-after-earnings-gap": { file: "src/lib/entry-earnings-results.ts", exportName: "entryEarningsResults", name: "Whether the day after a strong earnings report is a better entry", fields: ["registerId", "headline"], read: async () => { const r = (await import("./entry-earnings-results.ts")).entryEarningsResults; const up = r.arms.find((a) => a.id === "UP"); return { registerId: r.registerId, verdict: r.void ? "void" : up && readWord(up.verdict, "passNoEdgeVoid") === "PASS" ? "passed" : "did not pass", said: r.headline }; } },
  "2026-12-02-exploder-score-forward": { file: null, exportName: null, fields: [], name: "The sharp-rise score, tested on picks written down in advance", read: async () => ({ registerId: "2026-12-02-exploder-score-forward", verdict: "running", said: "A forward record that fills over time in the database: each week the score's top tenth is written down before the next session opens and graded 60 sessions later against every eligible stock; it is judged once at 26 graded weeks or on 2028-01-31, and nothing has been judged yet." }) },
  "2026-12-02-exploder-exit-rules": { file: "src/lib/exploder-exits-results.ts", exportName: "exploderExitsResults", name: "Whether an exit rule keeps the sharp rises and cuts the collapses", fields: ["registerId", "anyPass", "verdicts", "findings"], read: async () => { const r = (await import("./exploder-exits-results.ts")).exploderExitsResults; return fromArms(r.registerId, Object.entries(r.verdicts).map(([arm, v]) => ({ label: arm, ok: v === "PASSES", verdict: v.toLowerCase() })), `${r.findings[0]} History only.`); } },
  "2026-12-02-picks-engine": { file: "src/lib/picks-engine-results.ts", exportName: "picksEngineResults", name: "A score re-learned each month from past data, picking stocks to hold and to avoid", fields: ["registerId", "verdicts", "headline"], read: async () => { const r = (await import("./picks-engine-results.ts")).picksEngineResults; const b = readWord(r.verdicts.buy, "onHistory"); const a = readWord(r.verdicts.avoid, "onHistory"); const said = `${r.headline.buy} ${r.headline.avoid} History only: the forward record, kept in the database and judged once at 36 graded months, is the final word.`; if (b === "VOID" || a === "VOID") return { registerId: r.registerId, verdict: "void", said }; if (b === "PASS ON HISTORY" && a === "PASS ON HISTORY") return { registerId: r.registerId, verdict: "passed", said }; if (b !== "PASS ON HISTORY" && a !== "PASS ON HISTORY") return { registerId: r.registerId, verdict: "did not pass", said }; return { registerId: r.registerId, verdict: "passed in part", said, parts: { passed: [b === "PASS ON HISTORY" ? "the highest-ranked list, on history, flattered by missing failed companies" : "the lowest-ranked list, on history, flattered by missing failed companies"], not: [{ verdict: "no edge", items: [b === "PASS ON HISTORY" ? "the lowest-ranked list" : "the highest-ranked list"] }, { verdict: "not yet decided", items: ["the forward record, which is the final word"] }] } }; } },
  "2026-12-02-price-target-12m": { file: "src/lib/price-target-results.ts", exportName: "priceTargetResults", name: "A 12-month price range and target for each stock, from its own swing", fields: ["registerId", "verdict", "headline"], read: async () => { const r = (await import("./price-target-results.ts")).priceTargetResults; return fromPass("2026-12-02-price-target-12m", readWord(r.verdict, "passFail") === "PASS", r.headline); } },
  "2026-12-02-rule-sweep": { file: "src/lib/rule-sweep-results.ts", exportName: "ruleSweepResults", fields: ["registerId", "passed.buy", "passed.sell", "voided"], read: async () => { const r = (await import("./rule-sweep-results.ts")).ruleSweepResults; return fromPass(r.registerId, r.voided ? null : r.passed.buy.length + r.passed.sell.length > 0, `${r.passed.buy.length} buy rules and ${r.passed.sell.length} sell rules passed`); } },
  "2026-12-02-earnings-beat": { file: "src/lib/earnings-beat-results.ts", exportName: "earningsBeatResults", fields: ["registerId", "pass", "verdict"], read: async () => { const r = (await import("./earnings-beat-results.ts")).earningsBeatResults; return fromPass(r.registerId, r.pass, r.verdict); } },
  "2026-12-02-exploder-anatomy": { file: "src/lib/exploder-results.ts", exportName: "exploderResults", name: "What comes before a stock's sharp rise: 30 conditions searched, then checked", fields: ["registerId", "void", "findings", "candidates.*.verdict", "candidates.*.label", "candidates.*.bestLabel", "score.verdict"], read: async () => { const r = (await import("./exploder-results.ts")).exploderResults; const ok = r.candidates.filter((c) => readWord(c.verdict, "exploderCandidate") === "CONFIRMED"); const scorePass = r.score != null && readWord(r.score.verdict, "passNoEdgeVoid") === "PASS"; const any = !r.void && (ok.length > 0 || scorePass); const not = ["NOT REPEATED", "NOT CARRIED", "VOID", "DROPPED"].map((v) => ({ verdict: v.toLowerCase(), items: r.candidates.filter((c) => readWord(c.verdict, "exploderCandidate") === v).map((c) => `${c.label}${c.bestLabel ? `, ${c.bestLabel}` : ""}`) })).filter((g) => g.items.length); return { registerId: r.registerId, verdict: r.void ? "void" : any ? "passed in part" : "did not pass", said: `${r.findings[0]} History only: the forward record, not yet decided, is the final word.`, parts: r.void || !any ? null : { passed: [...ok.map((c) => `${c.label}, ${c.bestLabel} on later history`), ...(scorePass ? ["the score's top tenth on later history (it also collapsed far more often)"] : [])], not: [...(r.score && !scorePass ? [{ verdict: r.score.verdict.toLowerCase(), items: ["the score's top tenth"] }] : []), ...not, { verdict: "not yet decided", items: ["the forward record, which is the final word"] }] } }; } },
  "2026-12-02-weather-forward-nbm": { ...notYetRun("2026-12-02-weather-forward-nbm"), name: "The Weather Service's own forecast as the weather pick, scored forward" },
  "2026-12-02-gas-weekly-3day": { ...notYetRun("2026-12-02-gas-weekly-3day"), name: "Weekly gas price, three days ahead" },
  "2026-12-05-nfl-game-model-history": { file: "src/lib/nfl-game-results.ts", exportName: "nflGameResults", name: "Whether a free-data NFL game model beats the betting market", fields: ["registerId", "passed", "parts", "headline"], read: async () => { const r = (await import("./nfl-game-results.ts")).nflGameResults; return fromUnits(r.registerId, r.passed.length > 0, r.parts.map((p) => ({ label: `${p.id}. ${p.label}`, ok: p.pass, verdict: p.verdict })), r.headline); } },
  "2026-12-05-nfl-game-model-forward": { file: null, exportName: null, fields: [], name: "The NFL game model, written down before each kickoff", read: async () => ({ registerId: "2026-12-05-nfl-game-model-forward", verdict: "running", said: "A forward record that fills over time in the site's kv store: from 2026 week 14 the frozen model's chance is written before each kickoff and graded on the final score; nothing is decided until 400 graded games or the end of the 2027 regular season." }) },
  "2026-12-06-nfl-game-anchored-forward": { file: null, exportName: null, fields: [], name: "A market-anchored NFL chance (injuries, quarterback, rest, travel, weather), written down before each kickoff", read: async () => ({ registerId: "2026-12-06-nfl-game-anchored-forward", verdict: "running", said: "A forward record that fills over time in the site's kv store: from 2026 week 14 the market's chance moved by small fixed amounts (at most 5 points) is written before each kickoff and graded on the final score against the market's own chance by log loss and Brier; nothing is decided until 400 graded games or 2028-01-10, and fewer than 100 games with a move is too few to tell." }) },
  "2026-12-21-accuracy2-nfl-closing-line-value": { file: null, exportName: null, fields: [], name: "Whether the NFL game model's and the market-anchored chance's leans away from the market are followed by the closing line moving their way", read: async () => ({ registerId: "2026-12-21-accuracy2-nfl-closing-line-value", verdict: "running", said: "A forward measure joined from the two NFL forward records and the games file's closing moneylines: when a figure leans at least a point away from the market chance written in its row, how far the market then moves its way by the close. Described on the NFL tab until it is judged once on 2028-01-10 (at least 150 leaned games over 12 weeks, mean above 0 at t 2.24 or more, with a shuffled-side placebo); closing NFL lines are efficient and no closing-line value is the expected result." }) },
  "2026-12-20-nfl2-qb-starter-from-play-by-play": { file: null, exportName: null, fields: [], name: "The NFL game model and the market-anchored chance: a finished game's quarterback read from play-by-play (the most pass attempts), not the schedule's named starter", read: async () => ({ registerId: "2026-12-20-nfl2-qb-starter-from-play-by-play", verdict: "running", said: "Part of the two NFL forward tests. The schedule named a quarterback who did not play most of the game for 20 of 422 sides; from 2026-12-20 a finished game's quarterback is the side's main passer in nflverse's play-by-play. Rows already written are graded as recorded, and both readings are reported side by side; the tests are judged exactly as first registered." }) },
  "2026-12-07-sports-exchange-favourites-forward": { file: null, exportName: null, fields: [], name: "How often the exchanges' favourite wins NHL games, written down before each start", read: async () => ({ registerId: "2026-12-07-sports-exchange-favourites-forward", verdict: "running", said: "A descriptive forward record that fills over time in the site's kv store: from 2026-12-08 the stored Kalshi and Polymarket prices for each NHL game are written down before the start and graded on the NHL's final score (favourite won, log loss, Brier, price bands). No pass or fail; published whatever it shows." }) },
  "2026-12-07-dfs-projection-vs-salary-forward": { file: null, exportName: null, fields: [], name: "Whether a DFS site's projection ranks DraftKings points better than the salary alone", read: async () => ({ registerId: "2026-12-07-dfs-projection-vs-salary-forward", verdict: "running", said: "A forward record that fills over time in the database: from 2026-12-07 Daily Fantasy Fuel's public DraftKings projections are stored before each slate locks and checked after the games (NFL from nflverse, NHL from the NHL's box scores) against the salary alone. Nothing is decided until 20 graded slates per sport." }) },
  "2026-12-05-breakout-rules-history": { file: "src/lib/breakout-results.ts", exportName: "breakoutResults", name: "Whether breakout chart patterns came before sharp rises", fields: ["registerId", "passed", "classes"], read: async () => { const r = (await import("./breakout-results.ts")).breakoutResults; const units = (["equity", "crypto", "futures"] as const).flatMap((k) => (r.classes[k]?.rules ?? []).map((u) => ({ label: `${k === "equity" ? "stocks" : k === "crypto" ? "coins" : "futures"}: ${u.id}`, ok: u.verdict === "PASS", verdict: u.verdict.toLowerCase() }))); return fromUnits(r.registerId, r.passed.length > 0, units, words(r.passed.length ? `Passed: ${r.passed.map((p) => `${p.id} (${p.kind === "equity" ? "stocks" : p.kind})`).join(", ")}. None beat the average return; every other rule showed no edge or too few cases.` : "No rule passed.", breakoutBhLine(r))); } },
  "2026-12-05-breakout-rules-forward": { file: null, exportName: null, fields: [], name: "Breakout rules, written down each session before the outcome", read: async () => ({ registerId: "2026-12-05-breakout-rules-forward", verdict: "running", said: "A forward record that fills over time in the database: from the 2026-12-07 session every rule is written down for a frozen list of stocks, coins and futures and graded 60 sessions later; it is judged on 2028-01-31 or at 200 graded flags (stocks) or 60 (coins, futures), and nothing has been judged yet." }) },
  "2026-12-05-options-lean-history": { file: "src/lib/options-lean-results.ts", exportName: "optionsLeanResults", name: "Whether leaning calls or puts says which way a stock goes next", fields: ["registerId", "status", "void", "tooFew", "pass", "cells", "headline"], read: async () => { const r = (await import("./options-lean-results.ts")).optionsLeanResults; if (r.status !== "scored") return { registerId: r.registerId, verdict: "not yet run", said: r.headline }; if (r.void) return { registerId: r.registerId, verdict: "void", said: r.headline }; if (r.tooFew) return { registerId: r.registerId, verdict: "too few to tell", said: r.headline }; return fromUnits(r.registerId, r.pass, r.cells.map((c) => ({ label: c.label, ok: c.pass, verdict: c.verdict.toLowerCase() })), r.headline); } },
  "2026-12-06-explosive-h1-days-to-cover": explosiveHistory("2026-12-06-explosive-h1-days-to-cover", "explosiveH1", "H1: whether heavily shorted stocks (days to cover) do worse afterwards"),
  "2026-12-06-explosive-h5-gap-rvol-daily": explosiveHistory("2026-12-06-explosive-h5-gap-rvol-daily", "explosiveH5Daily", "H5: whether high-volume gap-ups trend and low-volume gap-ups fade (daily bars)"),
  "2026-12-06-explosive-h6-max-effect": explosiveHistory("2026-12-06-explosive-h6-max-effect", "explosiveH6", "H6: whether the month's biggest one-day jumpers lag afterwards (MAX effect)"),
  "2026-12-06-explosive-h8-crypto-flush-history": explosiveHistory("2026-12-06-explosive-h8-crypto-flush-history", "explosiveH8History", "H8: whether crowded crypto longs come before open-interest flushes (history)"),
  "2026-12-06-explosive-h2-dtc-catalyst-rvol-forward": explosiveForward("2026-12-06-explosive-h2-dtc-catalyst-rvol-forward", "H2: shorted + earnings day + busy first five minutes, written down each session", "A forward record that fills over time in the site's kv store: from the 2026-12-07 session each watched stock's first-five-minute volume, catalyst and EXPLODE_1D are written after the close; nothing is decided until 100 firings or 2027-12-31."),
  "2026-12-06-explosive-h3-otm-calls-forward": explosiveForward("2026-12-06-explosive-h3-otm-calls-forward", "H3: unusual short-dated out-of-the-money call volume, written down each session", "A forward record in the site's kv store, filled only while the Alpaca chain reader is connected; nothing is decided until 60 firings or 2027-12-31."),
  "2026-12-06-explosive-h4-dealer-delta-forward": explosiveForward("2026-12-06-explosive-h4-dealer-delta-forward", "H4: dealer call delta as a share of shares outstanding", "Written down in advance. It cannot be measured with the site's free feeds yet: the chain feed carries no open interest. Nothing is recorded until a chain with open interest is stored.", "not yet run"),
  "2026-12-06-explosive-h5-gap-rvol-5min-forward": explosiveForward("2026-12-06-explosive-h5-gap-rvol-5min-forward", "H5: gap-ups by first-five-minute volume, written down each session", "A forward record that fills over time in the site's kv store from the 2026-12-07 session; nothing is decided until 60 gap-ups in each volume group or 2027-12-31."),
  "2026-12-06-explosive-h8-crypto-flush-forward": explosiveForward("2026-12-06-explosive-h8-crypto-flush-forward", "H8: crowded crypto longs and flushes, written down each day", "A forward record that fills over time in the site's kv store from the UTC day 2026-12-07; nothing is decided until 30 crowded-long onsets or 2028-06-30."),
  "2026-12-06-h9-maker-taker-split": { file: "src/lib/h9-maker-taker-results.ts", exportName: "h9MakerTaker", name: "H9: on Kalshi, maker or taker at 1-9 and 91-99 cents, after fees", fields: ["registerId", "headline", "placeboPass", "cells.*.label", "cells.*.verdict"], read: async () => { const r = (await import("./h9-maker-taker-results.ts")).h9MakerTaker; const said = `${r.headline} Same archive and series as the 2 December fills test, so not independent of it; that test's verdict stands.`; if (r.placeboPass || r.cells.every((c) => readWord(c.verdict, "h9Cell") === "VOID")) return { registerId: r.registerId, verdict: "void", said }; const units = r.cells.map((c) => ({ label: c.label, ok: readWord(c.verdict, "h9Cell") === "PASSES", verdict: c.verdict.toLowerCase() })); return fromUnits(r.registerId, units.some((u) => u.ok), units, said); } },
  "2026-12-06-h10-gap-sightings": { file: null, exportName: null, fields: [], name: "H10: how often prices lock in money after fees, and for how long", read: async () => ({ registerId: "2026-12-06-h10-gap-sightings", verdict: "running", said: "A descriptive forward record in the database from 2026-12-06: every spell of a gap that locked in money at live prices after fees, with how long it stayed open. No pass or fail; one reading ('lasting' or 'fleeting') is written on 2027-03-06." }) },
  "2026-12-06-cross-venue-lead-lag": { file: null, exportName: null, fields: [], name: "Whether Polymarket or Kalshi moves first on the same bet", read: async () => ({ registerId: "2026-12-06-cross-venue-lead-lag", verdict: "running", said: "A forward record in the database from 2026-12-06: both exchanges' quotes for the same bet read in one run every ten minutes or more; judged at 2,000 intervals over 30 pairs or on 2027-06-30, and nothing has been judged yet." }) },
  "2026-12-06-large-trade-imbalance": { file: null, exportName: null, fields: [], name: "Whether following large one-sided trades pays after costs", read: async () => ({ registerId: "2026-12-06-large-trade-imbalance", verdict: "running", said: "A forward record in the database from 2026-12-06: the public trade tapes of ten tracked markets per exchange per day; judged at 200 events in 30 markets or on 2027-06-30, and nothing has been judged yet." }) },
  "2026-12-06-indicator-direction-baselines": {
    file: "src/lib/indicator-direction-results.ts",
    exportName: "indicatorDirection",
    name: "Whether common chart indicators tell a stock's next week's direction",
    fields: ["registerId", "status", "headline", "models.*.id", "models.*.kind", "models.*.label", "models.*.verdict"],
    read: async () => {
      const r = (await import("./indicator-direction-results.ts")).indicatorDirection;
      if (r.status !== "scored") return { registerId: r.registerId, verdict: "not yet run", said: r.headline };
      const tested = r.models.filter((m) => m.kind !== "baseline");
      const words = tested.map((m) => readWord(m.verdict, "passNoEdgeVoid"));
      if (words.every((w) => w === "VOID")) return { registerId: r.registerId, verdict: "void", said: r.headline };
      return fromUnits(r.registerId, words.includes("PASS"), tested.map((m, i) => ({ label: m.label, ok: words[i] === "PASS", verdict: words[i].toLowerCase() })), r.headline);
    },
  },
  "2026-12-06-paper-market-making": { file: null, exportName: null, fields: [], name: "A paper market maker filled by the public tape", read: async () => ({ registerId: "2026-12-06-paper-market-making", verdict: "running", said: "A paper forward record in the database from 2026-12-06 (no order is ever placed): one contract rested at each side of the quote, filled only when the tape trades through it, held to settlement; judged at 300 settled fills in 40 markets or on 2027-06-30. The fill rule flatters: a real resting order queues behind others." }) },
  "2026-12-06-sentiment-agreement-forward": { file: null, exportName: null, fields: [], name: "Whether good headlines add to heavy call buying", read: async () => ({ registerId: "2026-12-06-sentiment-agreement-forward", verdict: "running", said: "A forward record that fills over time in the database: from the 2026-12-07 session, the stocks whose options lean calls most (top fifth) are written down after each close with their headline tone, and graded 20 sessions later; those with good headlines are set against the whole top fifth. Judged once at 120 counted sessions or on 2027-12-31, and nothing has been judged yet." }) },
  "2026-12-06-explosive-board-forward": { file: null, exportName: null, fields: [], name: "Whether stocks at any price with fuel, spark and confirmation together explode more often than their price band", read: async () => ({ registerId: "2026-12-06-explosive-board-forward", verdict: "running", said: "Paused on 2026-12-08, not judged: this record named Nasdaq's listing feed and earnings calendar, and that host refused the site, so no session after 2026-12-07 (the one session written) can be read as registered. Its one record stays as written and is not counted anywhere else. The same rules run on from session 2026-12-09 as 2026-12-08-explosive-board-forward-v2, on a listing that does not come from Nasdaq. By its own stop line this entry is reported as too few to tell on 2027-12-31 unless the owner reopens that host." }) },
  "2026-12-08-explosive-board-forward-v2": { file: null, exportName: null, fields: [], name: "Whether stocks at any price with fuel, spark and confirmation together explode more often than their price band (second version, on the listing built without Nasdaq)", read: async () => ({ registerId: "2026-12-08-explosive-board-forward-v2", verdict: "running", said: "A forward record that fills over time in the database, from session 2026-12-09: each session the stocks with all three parts are written down after the close, before the next open, and graded 5 sessions later against a fixed sample of their price band. Same rules as the paused first version; the day's last sale, change and volume now come from the listing master and the nightly Yahoo scans, and earnings dates from the stored calendar. It is judged at 300 arm stock-sessions over 60 counted sessions or on 2027-12-31, and nothing has been judged yet." }) },
  "2026-12-07-catalyst-range-coverage": { file: "src/lib/catalyst-range-results.ts", exportName: "catalystRangeResults", name: "Whether the weekly stock range holds less often in earnings weeks, and whether widening it repairs that", fields: ["registerId", "verdict", "headline", "rule.partsHeld.gap", "rule.partsHeld.repair"], read: async () => { const r = (await import("./catalyst-range-results.ts")).catalystRangeResults; const E = await import("./tests2/earnings-weeks.ts"); if (r.verdict === "VOID") return { registerId: r.registerId, verdict: "void", said: r.headline }; return fromUnits(r.registerId, r.rule.partsHeld.gap, [{ label: "earnings weeks break the range more often", ok: r.rule.partsHeld.gap, verdict: "did not pass" }, { label: "widening by the median earnings move repairs it", ok: r.rule.partsHeld.repair, verdict: "did not pass" }], `${E.EARNINGS_HEADLINE} ${E.EARNINGS_WHY}`); } },
  "2026-12-07-catalyst-window-forward": { file: null, exportName: null, fields: [], name: "Whether board and explosive signals with earnings inside the holding window turn out differently", read: async () => ({ registerId: "2026-12-07-catalyst-window-forward", verdict: "running", said: "A forward record that fills over time in the site's kv store from the 2026-12-07 session: each board and explosive signal is written down after the close with whether an earnings date falls inside its holding window, and graded at the end of the window. Judged once at 300 graded 'inside' rows or on 2027-12-31; nothing has been judged yet." }) },
  "2026-12-07-big-calls-forward": { file: null, exportName: null, fields: [], name: "Whether a big or unusual call confirmed by next-day open interest says anything about the stock", read: async () => ({ registerId: "2026-12-07-big-calls-forward", verdict: "running", said: "A forward record that fills over time in the database: from the 2026-12-07 session, stocks with a flagged out-of-the-money call whose open interest rose the next morning by at least half the volume are written down before that next close and graded 20 sessions later against the same-day average of optionable stocks; judged at 250 graded events or on 2027-12-31, and nothing has been judged yet." }) },
  "2026-12-07-props-usage-matchup-forward": { file: null, exportName: null, fields: [], name: "Whether NFL props where a player's usage trend and his opponent's matchup rank agree are mispriced by the exchange", read: async () => ({ registerId: "2026-12-07-props-usage-matchup-forward", verdict: "running", said: "A forward record that fills over time in the database: from NFL week 14 (kickoffs from 2026-12-08) every player prop on the exchange is written down at least an hour before kickoff with whether his usage trend and his opponent's matchup rank agree, and graded on the exchange's settlement; the exchange's price nudged toward the agreed side is scored against the price itself by Brier. Judged once at 400 graded agreeing props or after 2027 regular-season week 8, and nothing has been judged yet." }) },
  "2026-12-07-squeeze-setup-history": {
    file: "src/lib/squeeze-results.ts",
    exportName: "squeezeHistory",
    name: "Whether a squeeze setup score gives better-calibrated chances of big moves than the base rate and days to cover alone",
    fields: ["registerId", "status", "verdict", "headline", "pairs.*.arm", "pairs.*.target", "pairs.*.verdict"],
    read: async () => {
      const r = (await import("./squeeze-results.ts")).squeezeHistory;
      const PAIR = ["passed", "did not pass", "too few to tell", "void"];
      for (const p of r.pairs) if (!PAIR.includes(p.verdict)) throw new Error(`squeeze pair verdict "${String(p.verdict)}" is not one of the script's words`);
      const units = r.pairs.map((p) => ({ label: `${p.arm === "A" ? "setup score" : "100-point stage weights"}, ${p.target}`, ok: p.verdict === "passed", verdict: p.verdict }));
      if (r.verdict === "too few to tell") return { registerId: r.registerId, verdict: "too few to tell", said: r.headline };
      if (r.verdict === "void") return { registerId: r.registerId, verdict: "void", said: r.headline };
      if (!["passed", "passed in part", "did not pass"].includes(r.verdict)) throw new Error(`squeeze verdict "${String(r.verdict)}" is not one of the script's words`);
      return fromUnits(r.registerId, r.verdict !== "did not pass", units, r.headline);
    },
  },
  "2026-12-07-squeeze-v2-history": {
    file: "src/lib/squeeze-v2-results.ts",
    exportName: "squeezeV2History",
    name: "Whether squeeze-v2 (short-interest change size, days-to-cover change and same-day ignition) gives better-calibrated chances of big moves than squeeze-v1 and the base rate",
    fields: ["registerId", "status", "verdict", "headline", "targets.*.target", "targets.*.verdict"],
    read: async () => {
      const r = (await import("./squeeze-v2-results.ts")).squeezeV2History;
      if (r.status === "pending") return { registerId: r.registerId, verdict: "running", said: r.headline };
      const T = ["passed", "did not pass", "too few to tell", "void"];
      for (const t of r.targets) if (!T.includes(t.verdict)) throw new Error(`squeeze-v2 target verdict "${String(t.verdict)}" is not one of the script's words`);
      if (r.verdict === "too few to tell") return { registerId: r.registerId, verdict: "too few to tell", said: r.headline };
      if (r.verdict === "void") return { registerId: r.registerId, verdict: "void", said: r.headline };
      if (!["passed", "passed in part", "did not pass"].includes(r.verdict)) throw new Error(`squeeze-v2 verdict "${String(r.verdict)}" is not one of the script's words`);
      return fromUnits(r.registerId, r.verdict !== "did not pass", r.targets.map((t) => ({ label: `squeeze-v2, ${t.target}`, ok: t.verdict === "passed", verdict: t.verdict })), r.headline);
    },
  },
  "2026-12-07-sentiment-gauges-history": {
    file: "src/lib/sentiment-gauges-results.ts",
    exportName: "sentimentGaugesResults",
    name: "Whether extreme readings of each market-wide sentiment gauge (VIX and its term structure, SKEW, VVIX, put/call, crypto Fear & Greed, Michigan sentiment, the NY Fed's stock expectations) come before different returns",
    fields: ["registerId", "status", "headline", "gauges.*.name", "gauges.*.cells"],
    read: async () => {
      const r = (await import("./sentiment-gauges-results.ts")).sentimentGaugesResults;
      if (r.status !== "scored") return { registerId: r.registerId, verdict: "not yet run", said: r.headline };
      const units = r.gauges.flatMap((g) => g.cells.map((c) => ({ label: `${g.name}, extreme ${c.side}, ${c.h}`, ok: c.verdict === "PASS", verdict: c.verdict.toLowerCase() })));
      return fromUnits(r.registerId, r.passes > 0, units, r.headline);
    },
  },
  "2026-12-07-headline-tone-v2-forward": { file: null, exportName: null, fields: [], name: "Whether headline tone v2 (the site's own finance word list with negation, syndicated copies counted once) tells better stocks from worse over 20 sessions", read: async () => ({ registerId: "2026-12-07-headline-tone-v2-forward", verdict: "running", said: "A forward record that fills over time in the database: from the 2026-12-08 session, every $1 billion stock whose headlines were read in the session's window is written down with its tone v2 score, and graded 20 sessions later; the top third by tone is set against the bottom third. Judged once at 120 counted sessions or on 2027-12-31, and nothing has been judged yet." }) },
  "2026-12-08-coverage-spike-forward": { file: null, exportName: null, fields: [], name: "Whether stocks with a news coverage spike move more over the next 1 and 5 sessions", read: async () => ({ registerId: "2026-12-08-coverage-spike-forward", verdict: "running", said: "A forward record that fills over time in the database: from the 2026-12-08 day, the collector marks every company whose distinct stories in the last 24 hours are at least 3 and at least 3 standard deviations above its own 30-day usual, and their absolute 1- and 5-session moves are set against the other companies judged the same day. Judged once at 120 counted days or on 2027-12-31, and nothing has been judged yet." }) },
  "2026-12-12-confluence-forward": { file: null, exportName: null, fields: [], name: "Whether stocks with more independent evidence families active move more, and whether agreeing families tell direction", read: async () => ({ registerId: "2026-12-12-confluence-forward", verdict: "running", said: "A forward record that fills over time in the database: from the first session after 2026-12-12, six independent families of evidence (price and volume, revenue growth, options and short positioning, insiders and politicians, news and coverage, a catalyst ahead) are counted for every scanned stock after the close and graded 10 sessions later: stocks with 3 or more active against those with at most 1 for the size of the move, and stocks where 2 or more agree on a direction against the same-day average after a 0.5% round trip. Judged once at 120 counted sessions or on 2027-12-31, and nothing has been judged yet." }) },
  "2026-12-07-attention-accel-forward": { file: null, exportName: null, fields: [], name: "Whether stocks whose headline attention is accelerating move more over the next 5 sessions", read: async () => ({ registerId: "2026-12-07-attention-accel-forward", verdict: "running", said: "A forward record that fills over time in the database: from the 2026-12-08 session, the stocks whose 24-hour headline count is at least 2 standard deviations above their own usual and rising are marked, and their absolute 5-session move is set against the other stocks read the same session. Judged once at 120 counted sessions or on 2027-12-31, and nothing has been judged yet." }) },
  "2026-12-07-unusual-clusters-forward": { file: null, exportName: null, fields: [], name: "Whether the day's top unusual bought-side call clusters beat SPY over the next 5 sessions", read: async () => ({ registerId: "2026-12-07-unusual-clusters-forward", verdict: "running", said: "A forward record that fills over time in the database: from the 2026-12-07 session the day's top 20 call clusters with a bought-side unusual print (ranked by the unusual score, a ranking from free chain snapshots) are written down after the close and graded 22 sessions later against SPY and each stock's own base rate; judged at 600 graded events or on 2027-09-30, and nothing has been judged yet." }) },
  "2026-12-07-options-ivrank-forward": { file: null, exportName: null, fields: [], name: "Whether a stock's IV rank extremes say anything about its next 20 sessions", read: async () => ({ registerId: "2026-12-07-options-ivrank-forward", verdict: "running", said: "A forward record that fills over time in the database: from the 2026-12-07 session each stock's 30-day implied volatility and its rank against its own stored days are written after the close and graded 22 sessions later, high rank (0.8 or more) against low (0.2 or less); judged at 120 counted sessions or on 2027-12-31, and nothing has been judged yet." }) },
  "2026-12-07-options-unusual-strikes-forward": { file: null, exportName: null, fields: [], name: "Whether stocks with an unusual out-of-the-money call strike beat the other stocks read that day", read: async () => ({ registerId: "2026-12-07-options-unusual-strikes-forward", verdict: "running", said: "A forward record that fills over time in the database: from the 2026-12-07 session, stocks with an out-of-the-money call trading over 500 contracts and over 3 times its open interest are compared with every stock read after the same close over the next 5 sessions; judged at 600 events or on 2027-12-31, and nothing has been judged yet." }) },
  "2026-12-07-options-skew-forward": { file: null, exportName: null, fields: [], name: "Whether the stocks whose option skew fell most beat those whose skew rose most", read: async () => ({ registerId: "2026-12-07-options-skew-forward", verdict: "running", said: "A forward record that fills over time in the database: from the 2026-12-07 session each stock's 25-delta skew and its change are written after the close, and the tenth whose skew fell most is compared with the tenth whose skew rose most over the next 5 sessions; judged at 120 counted sessions or on 2027-12-31, and nothing has been judged yet." }) },
  "2026-12-07-options-gex-range-forward": { file: null, exportName: null, fields: [], name: "Whether SPY and QQQ move more than implied after sessions with negative estimated dealer gamma", read: async () => ({ registerId: "2026-12-07-options-gex-range-forward", verdict: "running", said: "A forward record that fills over time in the database: from the 2026-12-07 session SPY's and QQQ's dealer-gamma estimate (from public open interest; dealer positions are not public; the sign convention is an assumption) is written after the close, and the next session's move against its implied move is compared between negative and positive days; judged at 200 index-days or on 2027-12-31, and nothing has been judged yet." }) },
  "2026-12-07-squeeze-v2-forward": { file: null, exportName: null, fields: [], name: "Whether squeeze-v2's chances of +10% within 5 sessions score better than squeeze-v1's on the same live stocks", read: async () => ({ registerId: "2026-12-07-squeeze-v2-forward", verdict: "running", said: "A forward record that fills over time in the database: from the 2026-12-08 session every stock scored by both versions is written down after the close with v1's and v2's frozen chances, before the next open, and graded 20 sessions later; v2 passes if its Brier score on +10% within 5 sessions beats v1's. Judged at 60 counted sessions or on 2027-12-31, and nothing has been judged yet." }) },
  "2026-12-07-squeeze-watch-forward": { file: null, exportName: null, fields: [], name: "Whether stocks on the short squeeze watch reach +10% within 5 sessions more often than the other scored stocks", read: async () => ({ registerId: "2026-12-07-squeeze-watch-forward", verdict: "running", said: "A forward record that fills over time in the database: from the 2026-12-07 session the scored stocks and the watch list are written down after the close, before the next open, and graded 20 sessions later; judged at 300 watch stock-sessions over 60 counted sessions or on 2027-12-31, and nothing has been judged yet." }) },
  "2026-12-07-crypto-orderflow-forward": { file: null, exportName: null, fields: [], name: "Whether hourly order flow (taker buying against selling, and the order book within 1% of the price) tells the next 4 and 24 hours' direction of Bitcoin, Ether and Solana", read: async () => ({ registerId: "2026-12-07-crypto-orderflow-forward", verdict: "running", said: "A forward record that fills over time in the database: from the hour ending 2026-12-07 00:00 UTC each hour's OKX taker volume and Coinbase book imbalance are written down a few minutes after the hour closes, before any outcome, and graded 4 and 24 hours later against a coin flip and against the previous day's move by Brier score. Judged on 2027-03-07; nothing has been judged yet, so the coin pages show order flow as untested context." }) },
  "2026-12-07-after-hours-to-open-history": {
    file: "src/lib/after-hours-results.ts",
    exportName: "afterHoursResults",
    name: "Whether a big after-hours or pre-market move is carried into the open and followed by a session that continues or reverses it",
    fields: ["registerId", "verdict", "headline", "arms.*.label", "arms.*.verdict"],
    read: async () => {
      const r = (await import("./after-hours-results.ts")).afterHoursResults;
      const ARM = ["continuation", "reversal", "no edge", "too few to tell", "void"];
      for (const a of r.arms) if (!ARM.includes(a.verdict)) throw new Error(`after-hours arm verdict "${String(a.verdict)}" is not one of the script's words`);
      if (!["passed", "passed in part", "did not pass"].includes(r.verdict)) throw new Error(`after-hours verdict "${String(r.verdict)}" is not one of the script's words`);
      const units = r.arms.map((a) => ({ label: a.label, ok: a.verdict === "continuation" || a.verdict === "reversal", verdict: a.verdict }));
      return fromUnits(r.registerId, r.verdict !== "did not pass", units, r.headline);
    },
  },
  "2026-12-07-crypto-drivers-history": {
    file: "src/lib/crypto-drivers-results.ts",
    exportName: "cryptoDriversResults",
    name: "Whether the ten crypto drivers (the owner's weights, or a walk-forward model) tell a coin's 1-, 7- and 30-day direction and move better than the base rate and momentum",
    fields: ["registerId", "verdict", "headline", "arms.*.label", "arms.*.verdict", "quantiles.*.verdict"],
    read: async () => {
      const r = (await import("./crypto-drivers-results.ts")).cryptoDriversResults;
      for (const a of r.arms) if (!["PASS", "NO EDGE", "VOID"].includes(a.verdict)) throw new Error(`crypto drivers arm verdict "${String(a.verdict)}" is not one of the script's words`);
      for (const q of r.quantiles) if (!["PASS", "NO EDGE"].includes(q.verdict)) throw new Error(`crypto drivers quantile verdict "${String(q.verdict)}" is not one of the script's words`);
      if (!["passed", "passed in part", "did not pass"].includes(r.verdict)) throw new Error(`crypto drivers verdict "${String(r.verdict)}" is not one of the script's words`);
      const units = [
        ...r.arms.map((a) => ({ label: `${a.arm === "A" ? "Owner's weights" : "Walk-forward model"}, ${a.h} days`, ok: a.verdict === "PASS", verdict: a.verdict })),
        ...r.quantiles.map((q) => ({ label: `Move range, ${q.h} days`, ok: q.verdict === "PASS", verdict: q.verdict })),
      ];
      return fromUnits(r.registerId, r.verdict !== "did not pass", units, r.headline);
    },
  },
  "2026-12-07-crypto-drivers-forward": { file: null, exportName: null, fields: [], name: "Whether the crypto drivers' frozen forecasts, written down each day before the outcome, beat the base rate and momentum out of sample", read: async () => ({ registerId: "2026-12-07-crypto-drivers-forward", verdict: "running", said: "A forward record that fills over time in the database: from UTC day 2026-12-06 the collector writes each coin's driver readings and both arms' frozen forecasts once a day before any outcome and grades them 1, 7 and 30 days later from Coinbase hourly candles; judged on 2027-06-30, and nothing has been judged yet." }) },
  "2026-12-07-crypto-dev-history": {
    file: "src/lib/crypto-dev-results.ts",
    exportName: "cryptoDevResults",
    name: "Whether a jump in a coin's developer activity (12-week commits up by half or more) is followed by the coin beating Bitcoin over 30 and 90 days",
    fields: ["registerId", "verdict", "headline", "parts.*.h", "parts.*.verdict"],
    read: async () => {
      const r = (await import("./crypto-dev-results.ts")).cryptoDevResults;
      for (const p of r.parts) if (!["PASS", "NO EDGE", "TOO FEW"].includes(p.verdict)) throw new Error(`crypto dev verdict "${String(p.verdict)}" is not one of the script's words`);
      if (!["passed", "passed in part", "did not pass", "too few to tell"].includes(r.verdict)) throw new Error(`crypto dev verdict "${String(r.verdict)}" is not one of the script's words`);
      if (r.verdict === "too few to tell") return { registerId: r.registerId, verdict: "too few to tell", said: r.headline };
      const units = r.parts.map((p) => ({ label: `${p.h} days`, ok: p.verdict === "PASS", verdict: p.verdict }));
      return fromUnits(r.registerId, r.verdict !== "did not pass", units, r.headline);
    },
  },
  "2026-12-07-crypto-dev-forward": { file: null, exportName: null, fields: [], name: "Whether the same developer-activity flag, written down each week before its outcome, is followed by coins beating Bitcoin over 30 and 90 days", read: async () => ({ registerId: "2026-12-07-crypto-dev-forward", verdict: "running", said: "A forward record that fills over time in the database: from the week starting 2026-12-06, the collector writes each candidate coin's 12-week commit figures, the flag and the Saturday's Coinbase close within six days of the week's end, and grades them 30 and 90 days later; judged at 26 flagged weeks with 90-day outcomes or on 2027-12-31, and nothing has been judged yet." }) },
  "2026-12-07-after-hours-forward": { file: null, exportName: null, fields: [], name: "Whether live after-hours and pre-market readings, written before each open, are followed by sessions that continue or reverse them", read: async () => ({ registerId: "2026-12-07-after-hours-forward", verdict: "running", said: "A forward record that fills over time in the database: from the 2026-12-07 session the collector writes each evening's 20:00 and each morning's 09:25 reading before the open and grades them after the close; judged at 120 graded sessions or on 2027-12-31, and nothing has been judged yet." }) },
  "2026-12-07-drivers-ensemble-history": {
    file: "src/lib/drivers-results.ts",
    exportName: "driversHistory",
    name: "Whether a model on the driver engines gives better-calibrated chances of a higher close at 1, 5, 10 and 30 sessions than the base rate and momentum",
    fields: ["registerId", "status", "verdict", "headline", "horizons.*.h", "horizons.*.verdict"],
    read: async () => {
      const r = (await import("./drivers-results.ts")).driversHistory;
      if (r.status !== "scored") return { registerId: r.registerId, verdict: "not yet run", said: r.headline };
      const H = ["passed", "no edge", "too few to tell", "void"];
      for (const h of r.horizons) if (!H.includes(h.verdict)) throw new Error(`drivers horizon verdict "${String(h.verdict)}" is not one of the script's words`);
      if (r.verdict === "too few to tell") return { registerId: r.registerId, verdict: "too few to tell", said: r.headline };
      if (r.verdict === "void") return { registerId: r.registerId, verdict: "void", said: r.headline };
      if (!["passed", "passed in part", "no edge"].includes(r.verdict)) throw new Error(`drivers verdict "${String(r.verdict)}" is not one of the script's words`);
      const units = r.horizons.map((h) => ({ label: `${h.h} session${h.h === 1 ? "" : "s"}`, ok: h.verdict === "passed", verdict: h.verdict }));
      return fromUnits(r.registerId, r.verdict !== "no edge", units, r.headline);
    },
  },
  // Read from its results file (math audit 2026-12-07: the verdict was typed in here, so a re-run could not reach it).
  "2026-12-07-drivers-readings-history": {
    file: "src/lib/drivers-readings-results.ts",
    exportName: "readingsHistory",
    name: "Whether each price-based Drivers reading (near or far from the 52-week high, up 10% in 5 sessions, thin trading, sector fund leading or lagging, a recent reverse split) is followed by a better return than the same-day average, after cost",
    fields: ["registerId", "status", "coverage.datesUsed", "rules.*.label", "rules.*.verdict"],
    read: async () => {
      const r = (await import("./drivers-readings-results.ts")).readingsHistory;
      if (r.status !== "scored") return { registerId: r.registerId, verdict: "not yet run", said: null };
      const RULE = ["passed", "passed in part", "points the other way", "no edge", "too few to tell"];
      for (const x of r.rules) if (!RULE.includes(x.verdict)) throw new Error(`drivers readings verdict "${String(x.verdict)}" is not one of the script's words`);
      if (r.rules.every((x) => x.verdict === "too few to tell")) return { registerId: r.registerId, verdict: "too few to tell", said: null };
      // A rule "passes" only after cost; "passed in part" in this file means a lean too small to trade, so not a pass.
      const units = r.rules.map((x) => ({ label: x.label, ok: x.verdict === "passed", verdict: x.verdict }));
      const other = r.rules.filter((x) => x.verdict === "points the other way").map((x) => x.label.toLowerCase());
      const said = `Scored once on ${r.coverage.from.slice(0, 4)}-${r.coverage.to.slice(0, 4)} (${r.coverage.datesUsed} sample dates, today's listings only): ${units.filter((u) => u.ok).length} of ${units.length} readings beat the same-day average after a ${Math.round(r.cost * 1000) / 10}% cost at 5 or 20 sessions.${other.length ? ` Pointed the other way before cost: ${other.join("; ")} (survivorship may explain it).` : ""}`;
      return fromUnits(r.registerId, units.some((u) => u.ok), units, said);
    },
  },
  "2026-12-07-sources-worldbank-fx": yearlySources("2026-12-07-sources-worldbank-fx", "worldBankFxResults", "Whether World Bank yearly growth or inflation gaps against the US point the way a currency moves over the next year, after cost"),
  "2026-12-07-sources-owid-commodities": yearlySources("2026-12-07-sources-owid-commodities", "owidCommoditiesResults", "Whether slower world oil or gas production growth (Our World in Data) is followed by a higher oil or gas price over the next year, after cost"),
  "2026-12-07-sec-fundamentals-history": { file: null, exportName: null, fields: [], name: "Whether the Drivers readings revenue growth, no cash burn, short runway and share growth, from the companies' own SEC filings as filed at the time, are followed by a better return than the same-date average, after cost", read: async () => ({ registerId: "2026-12-07-sec-fundamentals-history", verdict: "running", said: "Runs on the server, where the SEC filings can be read: collector steps gather each company's filed quarters and closes, and the test is read once when 1,000 companies are covered (or on 2027-03-31 with at least 300). That one read was made on 10 December 2026 on 1,003 companies and 58 month-ends, and its kept answer is no edge for all five readings, at 5 and at 20 sessions: none earned more than the average stock after costs, and none came near the bar. We leave the verdict open because one step was not done as written: the entry asks that a stock have a price on the day, 5 and 20 sessions later, and the code asked only for the price its own figure needs. The case counts of the two spans differ by 1 to 5 a reading, out of 1,356 to 38,362, so it is most unlikely to matter. It is not scored again." }) },
  "2026-12-07-drivers-readings-forward": { file: null, exportName: null, fields: [], name: "Whether each Drivers reading that leans the count is followed by a better return than the same-session average, after cost, going forward", read: async () => ({ registerId: "2026-12-07-drivers-readings-forward", verdict: "running", said: "A forward record from the 2026-12-08 session: every leaning reading on the Explosive and Under $10 rows is written down after the close and graded 5 and 20 sessions later; each reading is judged at 60 counted sessions or on 2027-12-31, and nothing has been judged yet." }) },
  "2026-12-07-drivers-ensemble-forward": { file: null, exportName: null, fields: [], name: "Whether the drivers model's frozen 5-session chances beat the base rate and momentum on the Explosive board, going forward", read: async () => ({ registerId: "2026-12-07-drivers-ensemble-forward", verdict: "running", said: "A forward record that fills over time in the database: from the 2026-12-07 session the Explosive board's charted stocks are written down after the close with the frozen model's 5-session chance, and graded 5 sessions later by Brier score against the frozen base rate and momentum fit; judged at 60 counted sessions and 3,000 stock-sessions or on 2027-12-31, and nothing has been judged yet." }) },
  "2026-12-07-catalyst-size-history": {
    file: "src/lib/catalyst-size-results.ts",
    exportName: "catalystSizeResults",
    name: "Whether a catalyst size score ranks the size of earnings moves better than 20-day volatility or the stock's past earnings moves alone",
    fields: ["registerId", "verdict", "headline", "parts.*.label", "parts.*.ok", "parts.*.verdict"],
    read: async () => {
      const r = (await import("./catalyst-size-results.ts")).catalystSizeResults;
      const v: string = r.verdict;
      if (!["passed", "passed in part", "did not pass"].includes(v)) throw new Error(`catalyst size verdict "${v}" is not one of the script's words`);
      // Math audit 2026-12-07: the reported (not judged) placebo window with no report in it. When the score beats the
      // past report move by at least as much there, part B's edge is ordinary swing, not the report. Said beside it.
      const pl = r.placebo?.vsM8;
      const bNote = r.main.partB && pl?.mean != null && r.main.vsM8.mean != null && pl.mean >= r.main.vsM8.mean
        ? ` In a two-session window ten sessions later, with no report in it, the score beat the median past report move by more (gain ${pl.mean.toFixed(3)}, t ${pl.t}, against ${r.main.vsM8.mean.toFixed(3)} in report weeks), so the edge over past report moves reflects how much the stock swings in general, not the report.`
        : "";
      return fromUnits(r.registerId, v !== "did not pass", r.parts.map((p) => ({ label: p.label, ok: p.ok as boolean, verdict: p.verdict as string })), `${r.headline}${bNote}`);
    },
  },
  "2026-12-07-catalyst-size-partb-net": {
    file: "src/lib/mathfix-a-results.ts",
    exportName: "catalystSizeNetResults",
    name: "Whether the catalyst size score's edge over the stock's past report moves (Part B of the size test) is larger in report weeks than in the same stocks' weeks with no report",
    fields: ["registerId", "verdict", "net.mean", "net.t", "p", "bhP"],
    read: async () => {
      const r = (await import("./mathfix-a-results.ts")).catalystSizeNetResults;
      const v: string = r.verdict;
      if (!["passed", "did not pass", "too few to tell"].includes(v)) throw new Error(`catalyst size net verdict "${v}" is not one of the script's words`);
      return fromPass(r.registerId, v === "passed", `${v === "too few to tell" ? "Too few quarters. " : ""}Report-week gain over the median past report move ${r.gainReport.mean} minus the same gain in a no-report window ten sessions later ${r.gainNoReport.mean} = ${r.net.mean} (Newey-West t ${r.net.t}, ${r.groups} quarters, ${r.events.toLocaleString("en-US")} reports; randomization p ${r.p}, ${r.bhP} after Benjamini-Hochberg over the round). A no-report control window gave ${r.control.mean}. Part B of 2026-12-07-catalyst-size-history keeps its own verdict.`);
    },
  },
  "2026-12-07-squeeze-rebuilt-placebo-v2": {
    file: "src/lib/mathfix-a-results.ts",
    exportName: "squeezePlaceboV2Results",
    name: "Whether the rebuilt squeeze score's likely group reaches +25% within 10 sessions more often than random groups of the same size on the same dates (a placebo that can fail)",
    fields: ["registerId", "verdict", "S", "p", "bhP", "down.p"],
    read: async () => {
      const r = (await import("./mathfix-a-results.ts")).squeezePlaceboV2Results;
      const v: string = r.verdict;
      if (!["passed", "did not pass", "too few to tell"].includes(v)) throw new Error(`squeeze placebo v2 verdict "${v}" is not one of the script's words`);
      return fromPass(r.registerId, v === "passed", `${v === "too few to tell" ? "Too few dates. " : ""}The likely group's weaker half had Newey-West t ${r.S}; in ${r.rule.perms.toLocaleString("en-US")} shuffles of the outcomes within each date (same group sizes) 97.5% stayed below t ${r.perm.q975}: p ${r.p}, ${r.bhP} after Benjamini-Hochberg over the round. 25% falls: p ${r.down.p}, so it marks big moves both ways. 2026-12-07-squeeze-rebuilt-history keeps its own verdict.`);
    },
  },
  "2026-12-07-news-press-events-forward": { file: null, exportName: null, fields: [], name: "Whether press-release and regulator news of three kinds (contract or award, FDA, offering) is followed by different 1, 5 and 20-session returns than the stock's usual", read: async () => ({ registerId: "2026-12-07-news-press-events-forward", verdict: "running", said: "A forward record that fills over time in the database: from the 2026-12-08 session every high-confidence ticker on a press-release or regulator item of those kinds is written down after the close of the session it appeared in, before any later price exists, and graded 1, 5 and 20 sessions later from the site's stored closes against the stock's own average move; judged per kind at 100 graded rows or on 2027-12-31, and nothing has been judged yet, so the News tab's event chips are labels only." }) },
  "2026-12-07-catalyst-size-forward": { file: null, exportName: null, fields: [], name: "Whether the live catalyst size score, written before each report, ranks the size of the report move better than its parts", read: async () => ({ registerId: "2026-12-07-catalyst-size-forward", verdict: "running", said: "A forward record that fills over time in the database: from the 2026-12-08 session every stock with an earnings report the next session is written down after the close with its size score, 20-day volatility, past report moves and any options-implied move, and graded on the close after the report. Judged once at 1,500 graded reports or on 2027-12-31; nothing has been judged yet." }) },
  "2026-12-07-buying-windows-forward": { file: null, exportName: null, fields: [], name: "Whether the windows the Buying windows tab opens beat SPY from their anchor close to their scheduled end", read: async () => ({ registerId: "2026-12-07-buying-windows-forward", verdict: "running", said: "A forward record that fills over time in the database: every window the Buying windows tab opens is written down when it opens, before any outcome, and graded at its scheduled end against SPY over the same sessions; judged at 200 graded windows over 40 opening sessions or on 2027-12-31, and nothing has been judged yet." }) },
  "2026-12-07-buying-windows-tiers-forward": { ...running("2026-12-07-buying-windows-tiers-forward"), name: "Whether windows under the re-tiered rule (no failed or untested input may open or raise one) rise by more than a 0.5% cost more often than the instrument's own base rate, and beat SPY after cost, per tier" },
  "2026-12-07-commodity-shock-headlines-forward": { file: null, exportName: null, fields: [], name: "Whether a surge in supply-shock headlines naming a commodity is followed by a different 5 or 20-session move in its front future than its own usual move", read: async () => ({ registerId: "2026-12-07-commodity-shock-headlines-forward", verdict: "running", said: "A forward record that fills over time in the database: from the 2026-12-08 New York day each commodity's count of distinct supply-shock headlines is written down after the day ends, with its z against the commodity's own previous days, before any later close is stored, and graded 5 and 20 sessions later from the Commodities tab's kept front-future closes against the commodity's own non-surge days; judged at 100 graded surges or on 2027-12-31, and nothing has been judged yet, so the Supply-shock watch is headline counts only." }) },
  // Potential shortages (Commodities tab, 2026-12-12): the tightness score. The history entry is scored by
  // scripts/backtest-shortages.mjs on the parts with history; the forward record is written by the "shortages" step.
  "2026-12-12-shortage-tightness-history": {
    file: "src/lib/shortage-results.ts",
    exportName: "shortageResults",
    name: "Whether commodities with a high tightness score (inventories, price and positioning, the parts with history) move differently over the next 20 and 60 sessions than those with a low one",
    fields: ["registerId", "verdict", "headline", "parts.*.label", "parts.*.ok", "parts.*.verdict"],
    read: async () => {
      const r = (await import("./shortage-results.ts")).shortageResults;
      const words = ["PASSED", "NO EDGE", "TOO FEW TO TELL"];
      for (const p of r.parts) if (!words.includes(p.verdict)) throw new Error(`shortageResults part verdict "${String(p.verdict)}" is not one of the script's words`);
      const v: string = r.verdict;
      if (!["passed", "passed in part", "did not pass"].includes(v)) throw new Error(`shortageResults verdict "${v}" is not one of the script's words`);
      const units = r.parts.map((p) => ({ label: p.label as string, ok: p.ok as boolean, verdict: (p.verdict as string).toLowerCase() }));
      return fromUnits(r.registerId, v !== "did not pass", units, r.headline);
    },
  },
  "2026-12-12-shortage-tightness-forward": { file: null, exportName: null, fields: [], name: "Whether the full tightness score as shown sorts commodities by their front-future move over the next 20 and 60 sessions (forward)", read: async () => ({ registerId: "2026-12-12-shortage-tightness-forward", verdict: "running", said: "A forward record that fills over time in the database: from 2026-12-14, on each weekday after 22:00 UTC, every commodity's tightness score, level and parts are written down as shown, before any later close is stored, and graded 20 and 60 sessions later from the Commodities tab's kept front-future closes; judged at 250 graded market-days over 40 weeks or on 2027-12-31, and nothing has been judged yet, so the section describes the present and is not a forecast." }) },
  "2026-12-12-shortage-producers-forward": { file: null, exportName: null, fields: [], name: "Whether a commodity's listed producers beat their sector fund over the 20 and 60 sessions after its tightness level first reaches Tight (forward)", read: async () => ({ registerId: "2026-12-12-shortage-producers-forward", verdict: "running", said: "A forward record that fills over time in the database: when a commodity group's level first reaches Tight or above on a recorded day, the step writes down its basket of producers and its sector fund before any later close, then the closes 20 and 60 sessions on; judged at 30 events with a 60-session outcome or on 2027-12-31, and nothing has been judged yet, so the company lists say how shares HAVE moved with each commodity and make no forecast." }) },
  "2026-12-07-explosive-v2-history": {
    file: "src/lib/explosive-v2-results.ts",
    exportName: "explosiveV2Results",
    name: "Whether new ingredients (coiling, quiet buying, a quiet high, a peer's jump, earnings ahead, the squeeze setup) added to the frozen exploder score predict sharp rises better than the score alone",
    fields: ["registerId", "verdict", "headline", "targets.*.target", "targets.*.verdict"],
    read: async () => {
      const r = (await import("./explosive-v2-results.ts")).explosiveV2Results;
      const words = ["PASSED", "NOT BETTER THAN V1", "NO NEW INGREDIENT", "TOO FEW TO TELL", "VOID"];
      for (const t of r.targets) if (!words.includes(t.verdict)) throw new Error(`explosive-v2 target verdict "${String(t.verdict)}" is not one of the script's words`);
      if (!["passed", "passed in part", "did not pass"].includes(r.verdict)) throw new Error(`explosive-v2 verdict "${String(r.verdict)}" is not one of the script's words`);
      const units = r.targets.map((t) => ({ label: `v2 for ${t.target}`, ok: t.verdict === "PASSED", verdict: t.verdict.toLowerCase() }));
      return fromUnits(r.registerId, r.verdict !== "did not pass", units, `${r.headline} History only: the forward record is the final word.`);
    },
  },
  "2026-12-07-explosive-lifecycle-history": {
    file: "src/lib/explosive-lifecycle-results.ts",
    exportName: "explosiveLifecycleResults",
    name: "What followed each of six lifecycle stages (Dormant to Exhaustion), lead time before +25% moves, and ranking metrics of v1 and v2",
    fields: ["registerId", "status", "lead.ledShare", "lead.stage23Share"],
    read: async () => {
      const r = (await import("./explosive-lifecycle-results.ts")).explosiveLifecycleResults;
      if (r.status !== "descriptive record") throw new Error(`lifecycle status "${String(r.status)}" is not the script's word`);
      return { registerId: r.registerId, verdict: "descriptive record", said: `Of ${r.lead.starts.toLocaleString("en-US")} starts of a +25% move, ${Math.round((r.lead.ledShare ?? 0) * 1000) / 10}% were preceded by Accumulation or Pre-breakout, while ${Math.round((r.lead.stage23Share ?? 0) * 1000) / 10}% of all stock-sessions sit in those stages.` };
    },
  },
  "2026-12-07-explosive-v3-history": {
    file: "src/lib/explosive-v3-results.ts",
    exportName: "explosiveV3Results",
    name: "Whether twelve more signals (beating SPY and the sector, relative-strength and momentum acceleration, relative volume, money flow, a Keltner squeeze, higher lows, 12-1 momentum, an anomaly flag) added to the frozen exploder score predict sharp rises better than the score alone",
    fields: ["registerId", "verdict", "headline", "targets.*.target", "targets.*.verdict"],
    read: async () => {
      const r = (await import("./explosive-v3-results.ts")).explosiveV3Results;
      const words = ["PASSED", "NOT BETTER THAN V1", "NO NEW INGREDIENT", "TOO FEW TO TELL", "VOID"];
      for (const t of r.targets) if (!words.includes(t.verdict)) throw new Error(`explosive-v3 target verdict "${String(t.verdict)}" is not one of the script's words`);
      if (!["passed", "passed in part", "did not pass"].includes(r.verdict)) throw new Error(`explosive-v3 verdict "${String(r.verdict)}" is not one of the script's words`);
      const units = r.targets.map((t) => ({ label: `v3 for ${t.target}`, ok: t.verdict === "PASSED", verdict: t.verdict.toLowerCase() }));
      return fromUnits(r.registerId, r.verdict !== "did not pass", units, "History only. The lists find stocks likely to move a lot either way; they cannot tell up from down (2026-12-07-explosive-downside-history).");
    },
  },
  "2026-12-07-explosive-downside-history": {
    file: "src/lib/explosive-v3-results.ts",
    exportName: "explosiveDownsideResults",
    name: "Whether a simple filter separates the exploder score's top-tenth stocks that rise sharply from the ones that fall sharply",
    fields: ["registerId", "verdict", "candidates.*.verdict"],
    read: async () => {
      const d = (await import("./explosive-v3-results.ts")).explosiveDownsideResults;
      if (!["PASSED", "DID NOT PASS", "NO FILTER", "TOO FEW TO TELL"].includes(d.verdict)) throw new Error(`downside verdict "${String(d.verdict)}" is not one of the script's words`);
      const said = d.verdict === "NO FILTER" ? `No candidate carried and repeated (${d.candidates.map((c) => `${c.name}: ${c.verdict.toLowerCase()}`).join("; ")}): the lists cannot tell a coming rise from a coming fall.` : null;
      return { registerId: d.registerId, verdict: d.verdict === "PASSED" ? "passed" : d.verdict === "TOO FEW TO TELL" ? "too few to tell" : "did not pass", said };
    },
  },
  "2026-12-07-explosive-assets-history": {
    file: "src/lib/explosive-v3-results.ts",
    exportName: "explosiveAssetsResults",
    name: "Whether the same signals, computed for coins and futures, flag markets that go on to rise sharply (and rise rather than fall) more often than the rest of their class",
    fields: ["registerId", "verdict", "tests.*.id", "tests.*.verdict"],
    read: async () => {
      const a = (await import("./explosive-v3-results.ts")).explosiveAssetsResults;
      const words = ["PASSED", "NOT CONFIRMED ON JUDGE", "NOT REPEATED", "NOT CARRIED", "TOO FEW"];
      for (const t of a.tests) if (!words.includes(t.verdict)) throw new Error(`assets verdict "${String(t.verdict)}" is not one of the script's words`);
      const units = a.tests.map((t) => ({ label: `${t.id} ${t.group} ${t.side === "UP" ? "rises" : "rises minus falls"}`, ok: t.verdict === "PASSED", verdict: t.verdict.toLowerCase() }));
      return fromUnits(a.registerId, a.verdict !== "did not pass", units);
    },
  },
  "2026-12-07-explosive-direction-vote-history": explosiveDirection("vote", "explosiveDirectionVote", "Whether, after a coin or future makes the unusual move that puts it on the Explosive list, a vote of readings with fixed signs (trend, momentum, place in the year, an over-stretched move, volume, market fear) says up or down better than a coin flip and than the move's own direction"),
  "2026-12-07-explosive-direction-logit-history": explosiveDirection("logit", "explosiveDirectionLogit", "Whether, after the same unusual moves, a walk-forward regularised logistic on the same readings says whether the move carries on or turns back, per asset class"),
  "2026-12-07-explosive-direction-trend-agree-history": {
    file: "src/lib/explosive-direction-trend-results.ts",
    exportName: "explosiveDirectionTrend",
    name: "Whether, after the same unusual moves, a coin's or future's 3-month trend and year's momentum, where they agree, say which way the next 10 or 20 days go, per asset class",
    fields: ["registerId", "verdict", "headline", "judge.*.cls", "judge.*.h", "judge.*.verdict"],
    read: async () => {
      const r = (await import("./explosive-direction-trend-results.ts")).explosiveDirectionTrend;
      for (const c of r.judge) if (!["PASSED", "DID NOT PASS", "TOO FEW"].includes(c.verdict)) throw new Error(`explosive trend verdict "${String(c.verdict)}" is not one of the script's words`);
      if (!["passed in part", "did not pass"].includes(r.verdict)) throw new Error(`explosive trend file verdict "${String(r.verdict)}" is not one of the script's words`);
      const units = r.judge.map((c) => ({ label: `${c.cls} ${c.h} ${c.cls === "coin" ? "days" : "sessions"}`, ok: c.verdict === "PASSED", verdict: c.verdict.toLowerCase() }));
      return fromUnits(r.registerId, r.verdict !== "did not pass", units, r.headline);
    },
  },
  "2026-12-07-explosive-direction-commodity-forward": { file: null, exportName: null, fields: [], name: "Whether the one direction cell that passed on history (commodities, 10 sessions after an unusual move, the logistic) calls up or down better than a coin flip and the move's own direction on calls written down before the outcome", read: async () => ({ registerId: "2026-12-07-explosive-direction-commodity-forward", verdict: "running", said: "A forward record that fills over time in the database: from the 2026-12-08 session, after each close and before the next open, every commodity future that made an unusual move is written down with the stored model's call, and graded on the close 10 sessions later; judged once at 150 graded calls or on 2027-12-31, and nothing has been judged yet." }) },
  "2026-12-07-pead-history": {
    file: "src/lib/explosive-v3-results.ts",
    exportName: "peadResults",
    name: "Whether the biggest earnings beats beat SPY over the next 20 sessions by more than the biggest misses (post-earnings drift)",
    fields: ["registerId", "verdict", "spread20.mean", "spread20.t"],
    read: async () => {
      const p = (await import("./explosive-v3-results.ts")).peadResults;
      if (!["PASSED", "DID NOT PASS", "TOO FEW TO TELL"].includes(p.verdict)) throw new Error(`pead verdict "${String(p.verdict)}" is not one of the script's words`);
      const said = `${p.events} reports over ${p.months} months; top minus bottom fifth ${p.spread20.mean == null ? "–" : `${(p.spread20.mean * 100).toFixed(2)}%`} a month (t ${p.spread20.t ?? "–"}). Revenue confirmation not testable.`;
      return { registerId: p.registerId, verdict: p.verdict === "PASSED" ? "passed" : p.verdict === "TOO FEW TO TELL" ? "too few to tell" : "did not pass", said };
    },
  },
  "2026-12-07-explosive-v2-forward": { file: null, exportName: null, fields: [], name: "Whether v2's weekly chances of a +50% rise, written down before the outcome, beat v1 and the base rate", read: async () => ({ registerId: "2026-12-07-explosive-v2-forward", verdict: "running", said: "A forward record that fills over time in the database: it rides the exploder forward test's weekly read, writes v1 and v2 chances for every eligible stock before the next open, and is graded from that test's own 60-session outcomes; judged at 26 graded weeks or on 2028-01-31, and nothing has been judged yet." }) },
  "2026-12-07-congress-trades-history": {
    file: "src/lib/congress-trades-results.ts",
    exportName: "congressTradesResults",
    name: "Whether House members' disclosed stock buys, bought after the disclosure, beat SPY and their sector fund (with committee-overlap, amount and leadership sub-tests)",
    fields: ["registerId", "verdict", "headline", "parts.*.label", "parts.*.ok", "parts.*.verdict"],
    read: async () => {
      const r = (await import("./congress-trades-results.ts")).congressTradesResults;
      const words = ["PASSED", "NO EDGE", "TOO FEW TO TELL"];
      for (const p of r.parts) if (!words.includes(p.verdict)) throw new Error(`congress trades part verdict "${String(p.verdict)}" is not one of the script's words`);
      const v: string = r.verdict;
      if (!["passed", "passed in part", "did not pass"].includes(v)) throw new Error(`congress trades verdict "${v}" is not one of the script's words`);
      return fromUnits(r.registerId, v !== "did not pass", r.parts.map((p) => ({ label: p.label, ok: p.ok as boolean, verdict: (p.verdict as string).toLowerCase() })), r.headline);
    },
  },
  "2026-12-07-congress-clusters-history": {
    file: "src/lib/congress-signals-results.ts",
    exportName: "congressClustersResults",
    name: "Whether 3 or more House members buying the same stock within 30 days, bought after the disclosure, beat SPY",
    fields: ["registerId", "verdict", "headline", "parts.*.label", "parts.*.ok", "parts.*.verdict"],
    read: async () => {
      const r = (await import("./congress-signals-results.ts")).congressClustersResults;
      const words = ["PASSED", "NO EDGE", "TOO FEW TO TELL"];
      for (const p of r.parts) if (!words.includes(p.verdict)) throw new Error(`congressClustersResults part verdict "${String(p.verdict)}" is not one of the script's words`);
      const v: string = r.verdict;
      if (!["passed", "passed in part", "did not pass"].includes(v)) throw new Error(`congressClustersResults verdict "${v}" is not one of the script's words`);
      const units = r.parts.map((p) => ({ label: p.label as string, ok: p.ok as boolean, verdict: (p.verdict as string).toLowerCase() }));
      return fromUnits(r.registerId, v !== "did not pass", units, r.headline);
    },
  },
  "2026-12-07-congress-fast-filers-history": {
    file: "src/lib/congress-signals-results.ts",
    exportName: "congressFastFilersResults",
    name: "Whether House stock buys disclosed within 10 days of the trade beat SPY, and beat later-disclosed buys",
    fields: ["registerId", "verdict", "headline", "parts.*.label", "parts.*.ok", "parts.*.verdict"],
    read: async () => {
      const r = (await import("./congress-signals-results.ts")).congressFastFilersResults;
      const words = ["PASSED", "NO EDGE", "TOO FEW TO TELL"];
      for (const p of r.parts) if (!words.includes(p.verdict)) throw new Error(`congressFastFilersResults part verdict "${String(p.verdict)}" is not one of the script's words`);
      const v: string = r.verdict;
      if (!["passed", "passed in part", "did not pass"].includes(v)) throw new Error(`congressFastFilersResults verdict "${v}" is not one of the script's words`);
      const units = r.parts.map((p) => ({ label: p.label as string, ok: p.ok as boolean, verdict: (p.verdict as string).toLowerCase() }));
      return fromUnits(r.registerId, v !== "did not pass", units, r.headline);
    },
  },
  "2026-12-07-congress-sells-history": {
    file: "src/lib/congress-signals-results.ts",
    exportName: "congressSellsResults",
    name: "Whether stocks House members disclosed selling then did worse than SPY",
    fields: ["registerId", "verdict", "headline", "parts.*.label", "parts.*.ok", "parts.*.verdict"],
    read: async () => {
      const r = (await import("./congress-signals-results.ts")).congressSellsResults;
      const words = ["PASSED", "NO EDGE", "TOO FEW TO TELL"];
      for (const p of r.parts) if (!words.includes(p.verdict)) throw new Error(`congressSellsResults part verdict "${String(p.verdict)}" is not one of the script's words`);
      const v: string = r.verdict;
      if (!["passed", "passed in part", "did not pass"].includes(v)) throw new Error(`congressSellsResults verdict "${v}" is not one of the script's words`);
      const units = r.parts.map((p) => ({ label: p.label as string, ok: p.ok as boolean, verdict: (p.verdict as string).toLowerCase() }));
      return fromUnits(r.registerId, v !== "did not pass", units, r.headline);
    },
  },
  "2026-12-07-congress-member-persistence-history": {
    file: "src/lib/congress-signals-results.ts",
    exportName: "congressPersistenceResults",
    name: "Whether House members whose disclosed buys beat SPY earlier keep doing so later",
    fields: ["registerId", "verdict", "headline", "parts.*.label", "parts.*.ok", "parts.*.verdict"],
    read: async () => {
      const r = (await import("./congress-signals-results.ts")).congressPersistenceResults;
      const words = ["PASSED", "NO EDGE", "TOO FEW TO TELL"];
      for (const p of r.parts) if (!words.includes(p.verdict)) throw new Error(`congressPersistenceResults part verdict "${String(p.verdict)}" is not one of the script's words`);
      const v: string = r.verdict;
      if (!["passed", "passed in part", "did not pass"].includes(v)) throw new Error(`congressPersistenceResults verdict "${v}" is not one of the script's words`);
      const units = r.parts.map((p) => ({ label: p.label as string, ok: p.ok as boolean, verdict: (p.verdict as string).toLowerCase() }));
      return fromUnits(r.registerId, v !== "did not pass", units, r.headline);
    },
  },
  "2026-12-07-congress-self-directed-history": {
    file: "src/lib/congress-self-directed-results.ts",
    exportName: "congressSelfDirectedResults",
    name: "Whether House stock buys the members chose themselves (not managed accounts), bought after the disclosure, beat SPY over 60 sessions (and with committee overlap)",
    fields: ["registerId", "verdict", "headline", "parts.*.label", "parts.*.ok", "parts.*.verdict"],
    read: async () => {
      const r = (await import("./congress-self-directed-results.ts")).congressSelfDirectedResults;
      const words = ["PASSED", "NO EDGE", "TOO FEW TO TELL", "NOT CONFIRMED"];
      for (const p of r.parts) if (!words.includes(p.verdict)) throw new Error(`congressSelfDirectedResults part verdict "${String(p.verdict)}" is not one of the script's words`);
      const v: string = r.verdict;
      if (v === "void") return { registerId: r.registerId, verdict: "void", said: r.headline };
      if (!["passed", "passed in part", "did not pass"].includes(v)) throw new Error(`congressSelfDirectedResults verdict "${v}" is not one of the script's words`);
      const units = r.parts.map((p) => ({ label: p.label as string, ok: p.ok as boolean, verdict: (p.verdict as string).toLowerCase() }));
      return fromUnits(r.registerId, v !== "did not pass", units, r.headline);
    },
  },
  "2026-12-07-congress-trades-forward": { file: null, exportName: null, fields: [], name: "Whether House members' disclosed stock buys, entered at the first close after this site stored the report, beat SPY over 60 sessions", read: async () => ({ registerId: "2026-12-07-congress-trades-forward", verdict: "running", said: "A forward record that fills over time in the database: every disclosed House stock buy in a report the collector first reads from 2026-12-08 is written down with the first close after the read and SPY's, and graded 60 sessions later; judged at 300 graded events or on 2027-12-31, and nothing has been judged yet." }) },
  "2026-12-07-pm-price-ladder-history": {
    file: "src/lib/pm-fair-value-results.ts",
    exportName: "pmPriceLadder",
    name: "A chance from the site's own coin, S&P 500, 10-year yield and claims data against Kalshi's price-ladder price a day out",
    fields: ["registerId", "headline", "arms.*.label", "arms.*.verdict", "arms.*.said"],
    read: async () => {
      const r = (await import("./pm-fair-value-results.ts")).pmPriceLadder;
      const units = r.arms.map((a) => ({ label: a.label, ok: readWord(a.verdict, "pmLadderArm") === "EDGE FOUND", verdict: a.verdict.toLowerCase() }));
      if (r.arms.every((a) => a.verdict === "VOID")) return { registerId: r.registerId, verdict: "void", said: r.headline };
      if (!units.some((u) => u.ok) && r.arms.every((a) => a.verdict === "NOT ENOUGH DATA" || a.verdict === "VOID")) return { registerId: r.registerId, verdict: "too few to tell", said: r.headline };
      return fromUnits(r.registerId, units.some((u) => u.ok), units, r.headline);
    },
  },
  "2026-12-07-pm-source-vs-mid-forward": { ...running("2026-12-07-pm-source-vs-mid-forward"), name: "Whether any source the site reads beats the quote's middle a day before the close, after fees (forward)" },
  "2026-12-07-picks-engine-harness": picksModels("picks", "Whether the picks engine's 20-stock list beats the average stock after a 0.5% round-trip cost (re-scored through the shared harness)"),
  "2026-12-07-outlook-5d-harness": picksModels("outlook", "Whether the Drivers 5-session chance of a rise beats the base rate and, as a top-20 list, the day's average after cost (re-scored through the shared harness)"),
  "2026-12-07-combined-passed-signals-history": picksModels("combined", "Whether one model over only the signals that passed (squeeze-v2, catalyst size, short-end fear) beats squeeze-v2 alone on +25% within 10 sessions"),
  "2026-12-07-squeeze-rebuilt-history": {
    file: "src/lib/squeeze-rebuilt-results.ts",
    exportName: "squeezeRebuiltHistory",
    name: "Whether a rebuilt squeeze score (days to cover, the daily short-sale volume trend, a breakout on volume, a volume surge) picks stocks that reach +25% within 10 sessions after a cost more often than all stocks, in both halves",
    fields: ["registerId", "status", "verdict", "headline"],
    read: async () => {
      const r = (await import("./squeeze-rebuilt-results.ts")).squeezeRebuiltHistory;
      if (r.status !== "scored") return { registerId: r.registerId, verdict: "not yet run", said: r.headline };
      if (!["passed", "did not pass", "too few to tell", "void"].includes(r.verdict)) throw new Error(`squeeze rebuilt verdict "${String(r.verdict)}" is not one of the script's words`);
      // Math audit 2026-12-07: with the parts shuffled no stock reached twice the base rate, so the placebo had no
      // "likely" group to score; it could not void the result, and it did not test the measure either. Said, not hidden.
      // The site-wide check (withPlaceboCheck) adds the standard words; this names why for this test.
      const emptyPlacebo = r.placebo.early.meanE == null && r.placebo.late.meanE == null;
      return { registerId: r.registerId, verdict: r.verdict as Verdict, said: `${r.headline} ${r.answer}${emptyPlacebo ? ` Its placebo (parts shuffled within each date) formed no 'likely' group at all. ${PLACEBO_COULD_NOT_RUN}` : ""}` };
    },
  },
  "2026-12-07-drivers-weighted-history": {
    file: "src/lib/drivers-weighted-results.ts",
    exportName: "driversWeightedHistory",
    name: "Whether the Drivers lean, each reading weighted by its own earlier record, calls the next 5 and 20 sessions' direction better than the base rate, after cost",
    fields: ["registerId", "status", "verdict", "headline", "horizons.*.h", "horizons.*.verdict"],
    read: async () => {
      const r = (await import("./drivers-weighted-results.ts")).driversWeightedHistory;
      if (r.status !== "scored") return { registerId: r.registerId, verdict: "not yet run", said: r.headline };
      const H = ["passed", "did not pass", "too few to tell", "void"];
      for (const h of r.horizons) if (!H.includes(h.verdict)) throw new Error(`drivers weighted horizon verdict "${String(h.verdict)}" is not one of the script's words`);
      if (r.verdict === "too few to tell" || r.verdict === "void") return { registerId: r.registerId, verdict: r.verdict, said: r.headline };
      if (!["passed", "passed in part", "did not pass"].includes(r.verdict)) throw new Error(`drivers weighted verdict "${String(r.verdict)}" is not one of the script's words`);
      const units = r.horizons.map((h) => ({ label: `${h.h} sessions`, ok: h.verdict === "passed", verdict: h.verdict }));
      return fromUnits(r.registerId, r.verdict !== "did not pass", units, r.headline);
    },
  },
  "2026-12-07-ticker-header-readings-history": {
    file: "src/lib/ticker-header-results.ts",
    exportName: "tickerHeaderResults",
    name: "Whether any of the stock header's readings (close near the day's high or low, heavy or light volume, a 5% day, near the 52-week high or low, best or worst fifth this year) is followed by a rise or fall beyond the same-day average",
    fields: ["registerId", "verdict", "headline", "rows.*.bucket", "rows.*.h", "rows.*.verdict"],
    read: async () => {
      const r = (await import("./ticker-header-results.ts")).tickerHeaderResults;
      const words = ["PASSED", "NO EDGE", "TOO FEW TO TELL"];
      for (const x of r.rows) if (!words.includes(x.verdict)) throw new Error(`tickerHeaderResults row verdict "${String(x.verdict)}" is not one of the script's words`);
      const v: string = r.verdict;
      if (!["passed", "passed in part", "did not pass"].includes(v)) throw new Error(`tickerHeaderResults verdict "${v}" is not one of the script's words`);
      if (r.rows.every((x) => x.verdict === "TOO FEW TO TELL")) return { registerId: r.registerId, verdict: "too few to tell", said: r.headline };
      const units = r.rows.map((x) => ({ label: `${x.bucket}, ${x.h} sessions`, ok: x.verdict === "PASSED", verdict: x.verdict.toLowerCase() }));
      return fromUnits(r.registerId, v !== "did not pass", units, r.headline);
    },
  },
  "2026-12-07-big-move-either-way-history": modelUpgrade("bigMove", "Whether one model of only the readings that passed (squeeze-v2 parts, catalyst size rank, the Under $10 breakout) gives better chances of a 25% move EITHER way within 10 sessions than recent swing and price alone"),
  "2026-12-07-picks-boosted-trees-holdout": modelUpgrade("boost", "Whether a Picks list from small boosted trees on the same nine readings beats the average stock after a 0.5% round trip on the held-out 2021-12 to 2026 stretch, and beats the current list and plain momentum"),
  "2026-12-07-combined-regime-history": modelUpgrade("regime", "Whether the combined passed-signals chance helps more or less when fear is high (VIX 20 or more) or the market is falling (SPY below its 200-day average)"),
  "2026-12-07-nfl-role-news-history": {
    file: "src/lib/nfl-role-news-results.ts",
    exportName: "nflRoleNewsResults",
    name: "Whether an NFL player's next-game snap share moves the way a role headline (bigger or smaller role) said, beyond similar players",
    fields: ["registerId", "history.verdict", "history.headline", "history.all.n", "history.all.excessSnap", "history.all.t"],
    read: async () => {
      const r = (await import("./nfl-role-news-results.ts")).nflRoleNewsResults;
      const v: string = r.history.verdict;
      if (!["passed", "did not pass", "too few to tell", "void"].includes(v)) throw new Error(`nfl role news verdict "${v}" is not one of the script's words`);
      return { registerId: r.registerId, verdict: v as "passed" | "did not pass" | "too few to tell" | "void", said: r.history.headline };
    },
  },
  "2026-12-08-nfl-injury-benefit-forward": { file: null, exportName: null, fields: [], name: "Whether the teammate the NFL tab ranks first to gain from a starter's injury gains more than the depth chart's next man, and whether its estimated share beats 'no change'", read: async () => ({ registerId: "2026-12-08-nfl-injury-benefit-forward", verdict: "running", said: "A forward record that fills over time in the site's store: from NFL week 14 of 2026, every starting back, receiver, tight end or quarterback listed out, doubtful, questionable or on reserve is written down before kickoff with the teammates the site names to gain and their estimated share of snaps, targets and carries, and graded on the game from nflverse's snap counts and statistics. Judged once at 60 graded cases where the ranking and the depth chart differ, or after 2027-02-15, and nothing has been judged yet." }) },
  "2026-12-07-nfl-role-news-forward": { file: null, exportName: null, fields: [], name: "Whether a coach's or coordinator's word about a player's role comes true in his next game's usage beyond similar players, and in his props against the exchange's price", read: async () => ({ registerId: "2026-12-07-nfl-role-news-forward", verdict: "running", said: "A forward record that fills over time in the site's store: from NFL week 14 of 2026 (kickoffs from 2026-12-08), every bigger or smaller role claim about a back, receiver or tight end is written down when the site stores it, before his next kickoff, with who said it and his usage so far, and graded on his next game's snap share against similar players and on his props' settlement against the exchange's price. Judged once at 150 graded coach or coordinator claims or after the 2027 regular season's week 8, and nothing has been judged yet." }) },
  "2026-12-07-history-extremes": historyStudy("extremes", "Whether the US market's next week, month or three months differ after its worst and best day, week and month in ten years, a fall of 10, 20 or 30% from a high, or a new high (1926-2026)"),
  "2026-12-07-history-seasonality": historyStudy("seasonality", "Whether the session before a holiday, January for small stocks, November-April ('sell in May'), Fed announcement days or options expiry week beat other times (US stocks since 1926)"),
  "2026-12-07-history-lead-lag": historyStudy("leadLag", "Whether credit, the dollar, oil, copper against gold or the yield curve over the last day or week tells the S&P 500's next day or week"),
  "2026-12-07-history-crypto-weekend": historyStudy("weekend", "Whether Bitcoin's and Ether's weekends differ from their weekdays"),
  "2026-12-07-history-signals-forward": { file: null, exportName: null, fields: [], name: "Whether the market-history cells that passed (a bounce after the worst week in ten years, the rise carrying on after the best month, the pre-holiday session, January for small stocks) hold going forward on SPY and IWM", read: async () => ({ registerId: "2026-12-07-history-signals-forward", verdict: "running", said: "A forward record from the 2026-12-08 session: the readings are fixed functions of SPY's and IWM's public daily closes and the NYSE calendar (src/lib/history-signals.ts), so nothing is stored and nothing can be rewritten; judged once on 2029-12-31 (January small stocks on 2031-02-28), and nothing has been judged yet." }) },
  // Edge audit 2026-12-08: four tests written down before any of their figures existed. None has a grading step yet.
  "2026-12-08-catalyst-size-vs-implied-forward": { file: null, exportName: null, fields: [], name: "Whether the catalyst size score beats what options already charge for a report move", read: async () => ({ registerId: "2026-12-08-catalyst-size-vs-implied-forward", verdict: "not yet run", said: "Written down in advance. It reads the rows the catalyst size forward record writes from the 2026-12-08 session (score and options-implied move, before each report); no grading step exists yet, and it is judged at 1,500 usable rows or on 2027-12-31." }) },
  "2026-12-08-survivor-free-rules-history": { ...notYetRun("2026-12-08-survivor-free-rules-history"), name: "The four monthly buy rules and Under $10 arm B again, with companies that later failed or were bought" },
  // Tiingo round 2026-12-09 (research only; register family tiingo-2026-12-09): both wait for the research store's
  // 2,400-ticker sample (src/lib/tiingo-research.server.ts) and will be scored once on the deployed server.
  "2026-12-09-tiingo-rule-sweep-sample": { ...notYetRun("2026-12-09-tiingo-rule-sweep-sample"), name: "The four monthly buy rules on a random sample of US stocks that includes failed companies, with bad prints filtered out" },
  "2026-12-09-tiingo-explosive4-bars-survivor-audit": { ...notYetRun("2026-12-09-tiingo-explosive4-bars-survivor-audit"), name: "Whether the price-only core of the big-move chance holds once companies that later failed are included" },
  "2026-12-08-kalshi-dear-maker-tapes-forward": { file: null, exportName: null, fields: [], name: "Whether resting buys at 91-99¢ on Kalshi pay after the fee when filled only by a trade through the price", read: async () => ({ registerId: "2026-12-08-kalshi-dear-maker-tapes-forward", verdict: "not yet run", said: "Written down in advance; no paper order of this rule has been written yet. Judged at 1,000 filled paper orders or on 2027-12-31." }) },
  // bets13 (2026-12-22): the maker test's recorder rules and the coverage-spike grader's readings, registered before
  // the recorder's first paper order and before any coverage record was graded.
  "2026-12-22-bets13-kalshi-dear-maker-recorder-rules": { file: null, exportName: null, fields: [], name: "The Kalshi 91-99¢ resting-buy test's recorder rules: when the best bid is read, the fixed series list, the stored tapes and the fee in force at each fill", read: async () => ({ registerId: "2026-12-22-bets13-kalshi-dear-maker-recorder-rules", verdict: "not yet run", said: "Part of the Kalshi 91-99¢ resting-buy test. Fixes, before the first paper order, the daily quote read (first run at or after 2 pm New York), the 105-series list, the trade tapes read after each close and the series fee schedule stored by day. The test is judged exactly as first registered." }) },
  "2026-12-22-bets13-coverage-spike-grader-readings": { file: null, exportName: null, fields: [], name: "How the news coverage-spike test's grader reads its records: write time, sessions, closes, halves, the false-discovery family and the placebo", read: async () => ({ registerId: "2026-12-22-bets13-coverage-spike-grader-readings", verdict: "running", said: "Part of the news coverage-spike test. Fixes the readings its entry left open before any record was graded; the test is judged exactly as first registered, at 120 counted days or on 2027-12-31." }) },
  "2026-12-08-swing-scores-vs-implied-forward": { file: null, exportName: null, fields: [], name: "Whether the squeeze score's likely group moves more than options implied", read: async () => ({ registerId: "2026-12-08-swing-scores-vs-implied-forward", verdict: "not yet run", said: "Written down in advance. It reads the squeeze-v2 forward rows and the stored 30-day implied volatility from the 2026-12-08 session; no grading step exists yet, and it is judged at 120 counted sessions or on 2027-12-31." }) },
  // Swing setups tab (swing round, 2026-12-08).
  "2026-12-08-swing-setups-history": {
    file: "src/lib/swing-results.ts",
    exportName: "swingHistory",
    fields: ["registerId", "verdict", "families.*.name", "families.*.verdict"],
    name: "Five swing setup families scored as trades after costs (pullback, tight-range breakout, gap and hold, rebound, leader)",
    read: async () => {
      const r = (await import("./swing-results.ts")).swingHistory;
      return fromArms(r.registerId, r.families.map((f) => ({ label: f.name, ok: f.verdict === "passed", verdict: f.verdict })), "History on today's listings only (survivors), after a 0.5% round trip, against SPY and random entries.");
    },
  },
  "2026-12-08-swing-setups-forward": { file: null, exportName: null, fields: [], name: "The five swing setup families on candidates written down live", read: async () => ({ registerId: "2026-12-08-swing-setups-forward", verdict: "running", said: "A forward record that fills over time in the database: each session's swing candidates are written after the close and graded after their window from stored closes; each family is judged at 300 graded trades or on 2027-12-31." }) },
  // Swing round 2 (2026-12-08): scripts/backtest-swing2.mjs writes one results file for five history entries.
  "2026-12-08-sw2-families-history": swing2Test("families", "Nine more swing strategy families (momentum and trend, tested-ceiling breakout, pullback to the average, oversold reversal, sector leaders, accumulation, volatility contraction, earnings drift, squeeze with confirmation) scored as trades after costs"),
  "2026-12-08-sw2-flagship-history": swing2Test("flagship", "The combination of a tight range, accumulation, relative strength and earnings ahead, scored as trades after costs"),
  "2026-12-08-sw2-checklist-history": swing2Test("checklist", "Whether the fixed-weight 100-point swing checklist picks stocks that beat the average stock after costs"),
  "2026-12-08-sw2-ensemble-history": swing2Test("ensemble", "Whether one ranking from five engines (trend, momentum, reversal, breakout, catalyst) picks stocks that beat the average stock, random picks and a simple model after costs"),
  "2026-12-08-sw2-horizons-history": swing2Test("horizons", "Whether per-stock chances of being higher after 1 to 20 sessions, of a 3%, 5% or 10% rise or fall within 20 sessions, the expected return and its range, and the expected swing beat their base rates"),
  "2026-12-08-sw2-ensemble-forward": { file: null, exportName: null, fields: [], name: "The combined swing ranking's top 20, written down after every close", read: async () => ({ registerId: "2026-12-08-sw2-ensemble-forward", verdict: "running", said: "A forward record that fills over time in the database: each session's 20 highest model chances are written after the close, before any later price exists, and graded 20 sessions later from stored closes against SPY and the other stocks read that day; judged at 60 graded sessions or on 2027-12-31." }) },
  "2026-12-12-sw2-ensemble-forward-v2": { file: null, exportName: null, fields: [], name: "The combined swing ranking's list without narrow-range stocks, from the same written sessions", read: async () => ({ registerId: "2026-12-12-sw2-ensemble-forward-v2", verdict: "running", said: "A second forward record on the first record's own written sessions (from 2026-12-14): stocks whose ATR is under 1% of their price are left out and the next-ranked stocks move up; the same trade, cost and pass rule; judged at 60 graded sessions or on 2027-12-31. The table on screen changes only if it passes." }) },
  "2026-12-08-sig-07-earnings-realized-vs-implied": { ...notYetRun("2026-12-08-sig-07-earnings-realized-vs-implied"), name: "Whether earnings moves beat the options-implied move in the catalyst-size score's top third" },
  "2026-12-08-sig-10-earnings-announcement-premium": { ...notYetRun("2026-12-08-sig-10-earnings-announcement-premium"), name: "Whether stocks with a scheduled report beat others from 5 sessions before to the session after" },
  // sig2: scored by scripts/backtest-sig12-shortvol.mjs with the choices of 2026-12-23-sig2-sig12-scoring-choices.
  "2026-12-08-sig-12-finra-short-volume": {
    file: "src/lib/sig2/sig12-results.ts",
    exportName: "sig12Results",
    fields: ["registerId", "status", "verdict", "headline", "why"],
    name: "Whether unusually high FINRA short-sale volume is followed by weaker 5-session returns",
    read: async () => {
      const r = (await import("./sig2/sig12-results.ts")).sig12Results;
      const v = r.verdict as string;
      if (!["passed", "did not pass", "too few to tell", "void"].includes(v)) throw new Error(`sig-12 verdict "${v}" is not one of the script's words`);
      return { registerId: r.registerId, verdict: v as Verdict, said: words(r.headline, r.why) };
    },
  },
  "2026-12-08-sig-14-weekly-industry-adj-reversal": { ...notYetRun("2026-12-08-sig-14-weekly-industry-adj-reversal"), name: "Whether last week's biggest losers against their sector rebound the next week after costs" },
  "2026-12-08-sig-24-dividend-initiations": { ...notYetRun("2026-12-08-sig-24-dividend-initiations"), name: "Whether a first dividend after two years without one is followed by higher returns" },
  // Signals family 2026-12-08 (signals2 builder): 25 designs from research/signal-catalog-2026-12-08.md, registered
  // before any of their data was read; judged together under Benjamini-Hochberg at q = 0.10 (owner D2). None scored yet.
  "2026-12-08-sig-01-weather-prob-vs-price": { ...willNotBeRun("2026-12-08-sig-01-weather-prob-vs-price"), name: "Whether a corrected weather forecast's bucket chances beat the Kalshi price on daily high temperatures" },
  "2026-12-08-sig-02-industry-momentum": familyResult("2026-12-08-sig-02-industry-momentum", "sig02Results", "Whether the industries that rose most over the past year beat the average industry next month"),
  "2026-12-08-sig-03-coin-xs-momentum": models4Signal("sig-03", "Whether the coins that rose most recently beat the average coin next week"),
  "2026-12-08-sig-04-crypto-carry-crash": models4Signal("sig-04", "Whether very high perpetual funding warns of a 15% fall in Bitcoin or Ether"),
  "2026-12-08-sig-05-sportsbook-consensus-vs-exchange": { ...notYetRun("2026-12-08-sig-05-sportsbook-consensus-vs-exchange"), name: "Whether the sportsbooks' fair chance beats the exchange price on the same game" },
  "2026-12-08-sig-06-iv-spread": { ...notYetRun("2026-12-08-sig-06-iv-spread"), name: "Whether stocks whose call options are dear against their puts beat those where puts are dear" },
  "2026-12-08-sig-08-longshot-by-category-horizon": { ...notYetRun("2026-12-08-sig-08-longshot-by-category-horizon"), name: "Whether correcting Kalshi prices for long-shot bias, by category and horizon, beats the raw price" },
  "2026-12-08-sig-09-pre2001-osap-composite": models4Signal("sig-09", "Whether a composite of stock factors that held before 2001 still beats the market after"),
  "2026-12-12-devig-two-way-history": { file: "src/lib/algo30/devig-results.ts", exportName: "devigTwoWay", fields: ["registerId", "verdict", "used", "logLoss.first.t", "logLoss.second.t"], name: "Whether the power method of removing a bookmaker's margin beats plain scaling on two-way NFL moneylines", read: async () => { const r = (await import("./algo30/devig-results.ts")).devigTwoWay; return { registerId: r.registerId, verdict: r.verdict, said: `${r.used.toLocaleString("en-US")} games, seasons ${r.seasons.join(" to ")}. The rule asked for t of 2 or more in both halves; it was ${r.logLoss.first.t.toFixed(2)} and ${r.logLoss.second.t.toFixed(2)}. The two ways differ by ${(r.meanDifference * 100).toFixed(1)} points on average. Two-way lines stay on plain scaling.` }; } },
  "2026-12-08-sig-11-opportunistic-insider-buys": { ...notYetRun("2026-12-08-sig-11-opportunistic-insider-buys"), name: "Whether insiders' out-of-routine buys are followed by higher returns" },
  "2026-12-08-sig-13-weather-intraday-observed": { ...willNotBeRun("2026-12-08-sig-13-weather-intraday-observed"), name: "Whether the day's observed temperatures so far beat the Kalshi price late in the day" },
  // Sources round 4 (family sources4-2026-12-08): forward only, written down before any outcome; none is scored yet.
  "2026-12-08-s4-weather-observed-in-reference": { ...willNotBeRun("2026-12-08-s4-weather-observed-in-reference"), name: "Whether the day's airport readings so far improve the site's own weather reference" },
  "2026-12-08-s4-nbm-percentiles": { ...notYetRun("2026-12-08-s4-nbm-percentiles"), name: "Whether the National Blend's own percentiles give better temperature-range chances than a bell curve around its single figure" },
  "2026-12-08-s4-extra-forecasts": { ...notYetRun("2026-12-08-s4-extra-forecasts"), name: "Whether a third forecast (OpenWeatherMap, WeatherAPI.com, Visual Crossing) improves the station-corrected forecast" },
  "2026-12-08-s4-eia-retail-gasoline": { ...notYetRun("2026-12-08-s4-eia-retail-gasoline"), name: "Whether EIA's weekly gasoline price beats the exchange price on gas-price questions" },
  "2026-12-08-s4-global-temperature": { ...notYetRun("2026-12-08-s4-global-temperature"), name: "Whether daily global temperature (ERA5) beats the exchange price on NASA monthly-temperature questions" },
  "2026-12-08-s4-cfb-reference": { ...notYetRun("2026-12-08-s4-cfb-reference"), name: "Whether the bookmakers' consensus beats the exchange price on college football winners" },
  // Unlock round (family unlock-2026-12-09): Tomorrow.io as a fourth forecast, its own entry; forward only, not scored.
  "2026-12-09-unlock-tomorrow-forecast": { ...notYetRun("2026-12-09-unlock-tomorrow-forecast"), name: "Whether Tomorrow.io's forecast improves the station-corrected forecast" },
  "2026-12-08-sig-15-vol-managed-exposure": familyResult("2026-12-08-sig-15-vol-managed-exposure", "sig15Results", "Whether holding less stock when recent swings are high gives a better return for the risk"),
  "2026-12-08-sig-16-implied-borrow": { ...notYetRun("2026-12-08-sig-16-implied-borrow"), name: "Whether stocks that options say are costly to borrow do worse" },
  "2026-12-08-sig-17-fx-carry": models4Signal("sig-17", "Whether high-interest currencies beat low-interest ones after costs"),
  "2026-12-08-sig-18-commodity-basis": { ...willNotBeRun("2026-12-08-sig-18-commodity-basis"), name: "Whether commodities whose futures curve slopes down beat those whose curve slopes up" },
  "2026-12-08-sig-19-cot-hedging-pressure": models4Signal("sig-19", "Whether heavy producer hedging in the CFTC report says which way a future goes"),
  "2026-12-08-sig-20-fed-futures-vs-kalshi": { ...willNotBeRun("2026-12-08-sig-20-fed-futures-vs-kalshi"), name: "Whether Fed funds futures beat Kalshi's price on the Fed's decision" },
  "2026-12-08-sig-21-stress-conditioned-ranges": { ...notYetRun("2026-12-08-sig-21-stress-conditioned-ranges"), name: "Whether widening the site's weekly price ranges on stressful days keeps them right as often as they say" },
  "2026-12-08-sig-22-cpi-nowcast-vs-kalshi": { ...willNotBeRun("2026-12-08-sig-22-cpi-nowcast-vs-kalshi"), name: "Whether the Cleveland Fed's inflation nowcast beats Kalshi's price on the CPI print" },
  "2026-12-08-sig-23-crypto-threshold-options-implied": { ...notYetRun("2026-12-08-sig-23-crypto-threshold-options-implied"), name: "Whether coin options' chances beat Kalshi and Polymarket on coin price questions" },
  "2026-12-08-sig-25-country-etf-value-momentum": models4Signal("sig-25", "Whether cheap, rising country funds beat the average country fund"),
  // Squeeze-v3 (signals2 builder, research/squeeze3-design.md): which way a big mover goes, registered before any fit.
  "2026-12-08-squeeze-v3-direction-history": {
    file: "src/lib/squeeze-v3-results.ts",
    exportName: "squeezeV3History",
    name: "Whether squeeze-v3 tells which way a stock that moves 25% will go, better than the base rate and squeeze-v2's parts",
    fields: ["registerId", "status", "verdict", "headline", "answer", "direction.pass", "upChance.pass"],
    read: async () => {
      const r = (await import("./squeeze-v3-results.ts")).squeezeV3History;
      if (r.status !== "scored") return { registerId: r.registerId, verdict: "not yet run", said: r.headline };
      if (r.verdict === "too few to tell" || r.verdict === "void") return { registerId: r.registerId, verdict: r.verdict, said: words(r.headline, r.answer) };
      if (!["passed", "passed in part", "did not pass"].includes(r.verdict)) throw new Error(`squeeze-v3 verdict "${String(r.verdict)}" is not one of the script's words`);
      return fromUnits(r.registerId, r.verdict !== "did not pass", [
        { label: "squeeze-v3, which way (up vs down among 25% movers)", ok: r.direction.pass === true, verdict: r.direction.pass ? "passed" : "did not pass" },
        { label: "squeeze-v3, chance of +25% in 10 sessions vs v2", ok: r.upChance.pass === true, verdict: r.upChance.pass ? "passed" : "did not pass" },
      ], words(r.headline, r.answer));
    },
  },
  // Models4 (research/models4-design.md): its own two history tests, registered before any fit.
  "2026-12-08-m4-vol-forecast-history": models4Test("vol", "Whether boosted trees on top of the standard volatility model forecast the next month's swing size better"),
  "2026-12-08-m4-direction-once-history": models4Test("dir", "Whether a simple learned model tells next week's direction for SPY well enough to beat holding it after costs"),
  "2026-12-08-squeeze-v3-forward": { file: null, exportName: null, fields: [], name: "Whether squeeze-v3's frozen which-way chance holds on live stocks", read: async () => ({ registerId: "2026-12-08-squeeze-v3-forward", verdict: "not yet run", said: "Written down in advance. Rows are written from the first session after the history file is scored and the squeeze view carries v3's parts; graded 10 sessions later and judged at 300 big movers or on 2027-12-31." }) },
  // Explosive round 4 (2026-12-08): a calibrated chance of a big move either way, per asset class, and how it compares
  // with the options market's implied chance. Written down before any of these features' outcomes were computed.
  "2026-12-08-explosive4-stocks-history": e4History("2026-12-08-explosive4-stocks-history", "explosive4Stocks", "Whether a calibrated chance of a 25% move either way within 10 sessions beats the base rate and the current explosive score (stocks)"),
  "2026-12-08-explosive4-assets-history": e4History("2026-12-08-explosive4-assets-history", "explosive4Assets", "Whether a calibrated chance of a 2-sigma move either way within 10 days beats the base rate and the explosive-v3 flags (coins; futures)"),
  "2026-12-08-explosive4-coins-vs-implied-history": {
    file: "src/lib/explosive4-results.ts",
    exportName: "explosive4CoinsImplied",
    name: "Whether Bitcoin and Ether move big more often than options imply on days our chance is well above the implied one",
    fields: ["registerId", "status", "verdict", "headline", "answer"],
    read: async () => {
      const r = (await import("./explosive4-results.ts")).explosive4CoinsImplied;
      if (r.status !== "scored") return { registerId: r.registerId, verdict: "not yet run", said: r.headline };
      if (!["passed", "did not pass", "too few to tell"].includes(r.verdict)) throw new Error(`explosive4 implied verdict "${String(r.verdict)}" is not one of the script's words`);
      return { registerId: r.registerId, verdict: r.verdict as Verdict, said: words(r.headline, r.answer) };
    },
  },
  "2026-12-08-explosive4-forward": { file: null, exportName: null, fields: [], name: "Whether the frozen explosive4 chances beat the base rates on live stocks, coins and futures", read: async () => ({ registerId: "2026-12-08-explosive4-forward", verdict: "not yet run", said: "Written down in advance. Rows are written after each close from the first session after the history files are scored; graded 10 sessions later; judged per group at 60 sessions and 3,000 (stocks) or 1,000 (coins, futures) graded rows, or on 2027-12-31." }) },
  "2026-12-12-u10explode-ground-rules": { file: null, exportName: null, fields: [], name: "The rules every later version of the explosive size model and the Under $10 setup parts must follow", read: async () => ({ registerId: "2026-12-12-u10explode-ground-rules", verdict: "descriptive record", said: "Not a test: nothing here can pass or fail. It fixes in advance a budget of 3 model tries, judging new versions only on sessions from 2026-12, t above 3 for anything signed or found by search, and at least 100 events and 30 closed sessions before any verdict." }) },
  "2026-12-12-explosive-top10-forward": { file: null, exportName: null, fields: [], name: "Whether each day's 10 and 50 highest big-move chances move 25% more often than the 10 and 50 most volatile stocks from the same scored names", read: async () => ({ registerId: "2026-12-12-explosive-top10-forward", verdict: "running", said: "A forward record that fills over time in the database: from the 2026-12-14 session the model's top 10 and top 50 are written beside the 10 and 50 most volatile stocks of the same scored names, and both are graded on the big-move record's own label 10 sessions later. Judged at 60 graded sessions or on 2027-12-31; fewer than 30 then is too few to tell." }) },
  "2026-12-13-under10-setup-forward": { file: null, exportName: null, fields: [], name: "Whether the wide Under $10 list's top fifth by setup parts beats the rest, and whether its avoid flags fall 25% more often", read: async () => ({ registerId: "2026-12-13-under10-setup-forward", verdict: "running", said: "A forward record that fills over time in the database: from the 2026-12-14 session every wide-list stock's six setup parts and avoid flag are written, and graded on stored closes 20 and 60 sessions later. Judged at 60 closed sessions or on 2027-12-31; fewer than 30 then is too few to tell." }) },
  "2026-12-13-explosive4-audit-and-volatility-rescore": { file: null, exportName: null, fields: [], name: "Audit of the big-move model's history test, and how much of its chance is just how volatile a stock already is", read: async () => ({ registerId: "2026-12-13-explosive4-audit-and-volatility-rescore", verdict: "descriptive record", said: "Not a test: a descriptive audit (split-like days, earnings dates, missing failed companies) and a re-score of the same held-out predictions inside tenths of recent volatility, published either way." }) },
  "2026-12-13-explosive4-contraction-ablation": { file: null, exportName: null, fields: [], name: "Whether the big-move model's tight-range inputs add anything beyond its other inputs", read: async () => ({ registerId: "2026-12-13-explosive4-contraction-ablation", verdict: "did not pass", said: "Run once on 2026-12-13 (the full model reproduced the stored history result exactly). Removing the three tight-range inputs changed nothing measurable: held-out AUC 0.8613 with them, 0.8593 without; miss score 0.041891 with, 0.041903 without; per-date gain 0.000013 with t 0.26 over 35 dates, and the two halves disagree. No measurable help, so Today's 10 no longer gives tight ranges as a reason." }) },
  "2026-12-13-explosive-fuel-spark-forward": { file: null, exportName: null, fields: [], name: "Whether a dated earnings report inside the window adds to a top-tenth big-move chance beyond what the chance already prices", read: async () => ({ registerId: "2026-12-13-explosive-fuel-spark-forward", verdict: "running", said: "A forward record that fills over time in the database: from the 2026-12-15 session each day's top tenth by big-move chance is written with whether each name reports inside 10 sessions, and graded on the big-move record's own label. Judged at 60 graded sessions or on 2027-12-31; fewer than 30 counting sessions then is too few to tell." }) },
  // signals1 (2026-12-14): the Signal card's indicator rule, written down before any outcome; a forward record from 2026-12-15.
  "2026-12-20-screener2-wide-indicator-forward": { file: null, exportName: null, fields: [], name: "Whether stocks outside the $1B+ scan that the indicator rule reads as a buy, and that trade $1M or more a day, beat SPY over 20 sessions after costs", read: async () => ({ registerId: "2026-12-20-screener2-wide-indicator-forward", verdict: "running", said: "A forward record that fills over time in the database: from the 2026-12-21 session every listing outside the nightly scan that the rule reads on its own stored closes is written once, with its dollar volume, and graded on stored closes 20 sessions later against SPY. Judged on 2027-06-30 or at 60 closed sessions; thinly traded names are described, not judged. Until then the Screener says not tested yet." }) },
  "2026-12-20-screener3-opportunities-forward": { file: null, exportName: null, fields: [], name: "Whether today's tradable BUYs with two or more agreeing readings beat the BUYs resting on the BUY alone over 20 sessions, against SPY after costs", read: async () => ({ registerId: "2026-12-20-screener3-opportunities-forward", verdict: "running", said: "A forward record that fills over time in the database: from the 2026-12-21 session every BUY is written once with its evidence (BUY reading, Undervalued BUY, insider buying, likely laggard) and graded on stored closes 20 sessions later. Judged on 2027-06-30 or at 60 graded sessions; until then the Opportunities view says ranked by evidence, not yet tested." }) },
  "2026-12-21-screener4-best-buys-forward": { file: null, exportName: null, fields: [], name: "Whether the Screener's daily top 10 Best buys beat SPY after costs at 5, 20 and 60 sessions", read: async () => ({ registerId: "2026-12-21-screener4-best-buys-forward", verdict: "running", said: "A forward record that fills over time in the database: from the 2026-12-22 close the top 10 Best buys are written once a session and graded on stored closes 5, 20 and 60 sessions later against SPY after costs. Until it is judged, Best buys says ranked by registered evidence, tested forward, not yet proven." }) },
  // learn5 stage b (registered 2026-12-20 before scripts/learn5.mjs existed; one run, learn5-run.yml, results copied unchanged).
  "2026-12-20-learn5-wl-refit-repaired-history": {
    file: "src/lib/learn/learn5-arms.ts",
    exportName: "learn5Refit",
    fields: ["registerId", "horizons.*.h", "horizons.*.passes", "horizons.*.report.auc", "horizons.*.headToHead.gain"],
    name: "Whether the winners and losers model, refitted unchanged on the split-repaired data, passes its rule and beats the champion on held-out rows",
    read: async () => {
      const r = (await import("./learn/learn5-arms.ts")).learn5Refit as { registerId: string; horizons: Array<{ h: number; passes: boolean; report: { auc: number | null; from: string; to: string; spreadAfterCosts: { mean: number | null; t: number | null } }; headToHead: { gain: number | null; t: number | null; rows: number } }> };
      const units = r.horizons.map((h) => ({ label: `${h.h} sessions`, ok: h.passes, verdict: h.passes ? "passed on survivors" : "did not pass" }));
      const said = r.horizons.map((h) => `${h.h} sessions, held out ${h.report.from} to ${h.report.to}: AUC ${h.report.auc ?? "–"}, top minus bottom tenth ${((h.report.spreadAfterCosts.mean ?? 0) * 100).toFixed(2)}% after costs (t ${h.report.spreadAfterCosts.t ?? "–"}); against the champion on ${h.headToHead.rows} shared rows, log loss ${(h.headToHead.gain ?? 0) > 0 ? "lower" : "not lower"} by ${h.headToHead.gain} (t ${h.headToHead.t})`).join("; ");
      return fromUnits(r.registerId, units.some((u) => u.ok), units, said);
    },
  },
  "2026-12-20-learn5-wl-promotion-rule": {
    file: "src/lib/learn/learn5-arms.ts",
    exportName: "learn5Promotion",
    fields: ["registerId", "cells.*.h", "cells.*.promoted", "cells.*.why"],
    name: "The rule for when the refitted model replaces the champion",
    read: async () => {
      const r = (await import("./learn/learn5-arms.ts")).learn5Promotion as { registerId: string; cells: Array<{ h: number; promoted: boolean; why: string }> };
      return { registerId: r.registerId, verdict: "descriptive record" as const, said: `Applied once: ${r.cells.map((c) => `${c.h} sessions, ${c.promoted ? "promoted, not live" : c.why}`).join("; ")}.` };
    },
  },
  "2026-12-20-learn5-chance-recalibration-history": {
    file: "src/lib/learn/learn5-arms.ts",
    exportName: "learn5Recalibration",
    fields: ["registerId", "shipped", "horizons.*.h", "horizons.*.passes", "horizons.*.brierShown", "horizons.*.brierRecal"],
    name: "Whether a Platt recalibration of the model's shown chance lowers its Brier score in held-out years",
    read: async () => {
      const r = (await import("./learn/learn5-arms.ts")).learn5Recalibration as { registerId: string; shipped: boolean; horizons: Array<{ h: number; passes: boolean; brierShown: number; brierRecal: number; t: number | null; eceShown: number; eceRecal: number }> };
      const units = r.horizons.map((h) => ({ label: `${h.h} sessions`, ok: h.passes, verdict: h.passes ? "passed" : "did not pass" }));
      const said = `${r.horizons.map((h) => `${h.h} sessions: Brier ${h.brierShown} shown, ${h.brierRecal} recalibrated (t ${h.t}); calibration gap ${h.eceShown} shown, ${h.eceRecal} recalibrated`).join("; ")}. ${r.shipped ? "Shipped." : "Not shipped: the chance stays as it is."}`;
      return fromUnits(r.registerId, units.some((u) => u.ok), units, said);
    },
  },
  "2026-12-20-learn5-formula-robustness": {
    file: "src/lib/learn/learn5-arms.ts",
    exportName: "learn5RobustCheck",
    fields: ["registerId", "labels20.above100", "labels20.max", "formula.horizons.*.h", "formula.horizons.*.capped.mean", "formula.horizons.*.capped.t"],
    name: "How much of the best-buy formula's held-out result and the refit's spread comes from a few extreme moves (descriptive)",
    read: async () => {
      const r = (await import("./learn/learn5-arms.ts")).learn5RobustCheck as { registerId: string; labels20: { rows: number; above100: number; below90: number; max: number }; formula: { horizons: Array<{ h: number; median: number; capped: { mean: number; t: number }; withoutBestDate: { mean: number; t: number } }> } };
      const p = (x: number) => `${(x * 100).toFixed(2)}%`;
      return { registerId: r.registerId, verdict: "descriptive record" as const, said: `Of ${r.labels20.rows} labelled stock-dates in the held-out 20-session years, ${r.labels20.above100} beat SPY by over 100% and ${r.labels20.below90} trailed it by over 90% (largest ${Math.round(r.labels20.max * 100)}%), which is what drove the refit's spread. The formula with every name capped to -90%..+100%: ${r.formula.horizons.map((h) => `${h.h} sessions ${p(h.capped.mean)} (t ${h.capped.t}), median date ${p(h.median)}, without its best date ${p(h.withoutBestDate.mean)} (t ${h.withoutBestDate.t})`).join("; ")}.` };
    },
  },
  "2026-12-20-learn5-best-buy-formula": {
    file: "src/lib/learn/learn5-arms.ts",
    exportName: "learn5Formula",
    fields: ["registerId", "verdict", "forwardStarts", "horizons.*.h", "horizons.*.passes", "horizons.*.mean", "horizons.*.t"],
    name: "Whether one combined best-buy formula (model chance, BUY strength, insider buying, laggard veto) picks BUYs that beat SPY after costs in held-out years, then forward",
    read: async () => {
      const r = (await import("./learn/learn5-arms.ts")).learn5Formula as { registerId: string; verdict: string; forwardStarts: boolean; report: { dates: number; from: string; to: string }; horizons: Array<{ h: number; passes: boolean; mean: number | null; t: number | null; void: boolean; placebo: { mean: number | null } }> };
      const units = r.horizons.map((h) => ({ label: `${h.h} sessions`, ok: h.passes, verdict: h.void ? "void" : h.passes ? "passed on survivors" : "did not pass" }));
      const said = `Held-out backtest ${r.report.from} to ${r.report.to}, ${r.report.dates} dates, today's listings only: ${r.horizons.map((h) => `${h.h} sessions ${((h.mean ?? 0) * 100).toFixed(2)}% against SPY after costs (t ${h.t}; random BUYs ${((h.placebo.mean ?? 0) * 100).toFixed(2)}%)`).join("; ")}. ${r.forwardStarts ? "Its forward record starts from the build that writes it; it is not proven until that record passes." : "No forward record: the backtest did not pass at 20 sessions."}`;
      if (r.verdict === "too few to tell" || r.verdict === "void") return { registerId: r.registerId, verdict: r.verdict as "too few to tell" | "void", said };
      return fromUnits(r.registerId, units.some((u) => u.ok), units, said);
    },
  },
  // learn6 (registered 2026-12-21 before scripts/learn6.mjs existed; one run, learn6-run.yml, results copied unchanged).
  "2026-12-21-learn6-champion-on-screened-export": {
    file: "src/lib/learn/learn6-arms.ts",
    exportName: "learn6Screened",
    fields: ["registerId", "horizons.*.h", "horizons.*.championOnScreenedLabels", "horizons.*.labelsScreened"],
    name: "The champion's held-out check re-read on the price-screened history (described only, no promotion)",
    read: async () => {
      const [{ learn6Screened: r }, { screenedSaid }] = await Promise.all([import("./learn/learn6-arms.ts"), import("./learn/learn6-words.ts")]);
      return { registerId: (r as { registerId: string }).registerId, verdict: "descriptive record", said: screenedSaid(r) };
    },
  },
  "2026-12-21-learn6-signal-inputs-challenger": {
    file: "src/lib/learn/learn6-arms.ts",
    exportName: "learn6Challenger",
    fields: ["registerId", "verdict", "horizons.*.h", "horizons.*.formed", "promotion.cells.*.promoted"],
    name: "Whether a model fitted only on inputs that rank returns in the selection years beats the champion on held-out years after costs",
    read: async () => {
      const [{ learn6Challenger: r }, { challengerSaid }] = await Promise.all([import("./learn/learn6-arms.ts"), import("./learn/learn6-words.ts")]);
      const c = r as { registerId: string; promotion: { cells: Array<{ h: number; promoted: boolean }> } };
      const units = c.promotion.cells.map((x) => ({ label: `${x.h} sessions`, ok: x.promoted, verdict: x.promoted ? "promoted, not live" : "did not pass" }));
      return fromUnits(c.registerId, units.some((u) => u.ok), units, challengerSaid(r));
    },
  },
  "2026-12-21-learn6-bets-why-study": { file: null, exportName: null, fields: [], name: "Why the bets history backtests lost after fees: fees and spread, the price band (favourite or long shot) and time to close (described only)", read: async () => ({ registerId: "2026-12-21-learn6-bets-why-study", verdict: "descriptive record", said: "Read 2026-12-21 from the frozen 2026-12-21 judgement (195,102 sides on both exchanges, 6 price bands x 5 hours bands). In every price band on both exchanges the side won about as often as its marked price said (within 1 cent a share either way: no favourite-longshot gap to trade); the loss is what buying costs: the spread over the mark (1.2 to 4.8 cents) and the fee (0.2 to 1.7 cents), 1.5 to 5 cents a share in all, and more for Polymarket questions 3 to 14 days out (5 to 8 cents). The history BUYs lost a further 0.3 to 1.8 cents before costs against their own prices. No band met the registered trigger, so no forward test was registered (research/learn6/bets-why.json)." }) },
  "2026-12-21-learn7-quality-value-challenger": {
    file: "src/lib/learn/learn7-results.ts",
    exportName: "learn7Results",
    fields: ["registerId", "verdict", "horizons.*.h", "horizons.*.formed", "promotion.cells.*.promoted"],
    name: "Whether a stock model that adds the filings' quality and value inputs (joined per input) beats the champion after costs, once those inputs cover 30% of stock-dates",
    read: async () => {
      const [{ learn7Results: r }, { learn7Said }] = await Promise.all([import("./learn/learn7-results.ts"), import("./learn/buys2-words.ts")]);
      const c = r as { registerId: string; promotion: { cells: Array<{ h: number; promoted: boolean }> } };
      const units = c.promotion.cells.map((x) => ({ label: `${x.h} sessions`, ok: x.promoted, verdict: x.promoted ? "promoted, not live" : "did not pass" }));
      return fromUnits(c.registerId, units.some((u) => u.ok), units, learn7Said(r));
    },
  },
  "2026-12-21-learn7-bets-mark-fill-study": { file: null, exportName: null, fields: [], name: "Whether a resting limit at the mark, inside the spread, would have filled on the stored trade tapes, and what the fills earned after the maker fee (described only)", read: async () => ({ registerId: "2026-12-21-learn7-bets-mark-fill-study", verdict: "descriptive record", said: "Registered 2026-12-21: paper quotes at the midpoint of every stored quote with a 2 to 10 cent spread in markets with a stored tape, filled by the first later trade at or through them within 30 minutes, held to settlement after the maker fee, by exchange and price band. Read 2026-12-21: 3,963 paper fills, 1,222 of them settled in 65 markets. Three bands met the entry's trigger (Kalshi 90 to 98 cents; Polymarket 75 to 90 and 90 to 98 cents), but in the strongest of them all 18 markets settled the same way, so its error was far too small. The corrected read (2026-12-21-bets11-mark-fill-floored-read) clears no band, so no forward test was registered. No orders (research/learn7/mark-fill.json)." }) },
  // learn8 (registered 2026-12-21 before scripts/learn8.mjs existed).
  "2026-12-21-learn8-formula-fair-ties": {
    file: "src/lib/learn/learn8-arms.ts",
    exportName: "learn8Ties",
    fields: ["registerId", "leanedOnOrder", "horizons.*.h", "horizons.*.verdict", "horizons.*.mean", "horizons.*.t", "horizons.*.listOrder.mean"],
    name: "Whether the best-buy formula's held-out gain is still there when stocks with the same model chance are treated as level",
    read: async () => {
      const [{ learn8Ties: t }, { tiesSaid }] = await Promise.all([import("./learn/learn8-arms.ts"), import("./learn/learn8-words.ts")]);
      const r = t as { registerId: string; horizons: Array<{ h: number; verdict: "holds" | "does not hold" | "too few to tell" | "void" }> };
      const units = r.horizons.map((x) => ({ label: `${x.h} sessions`, ok: x.verdict === "holds", verdict: x.verdict }));
      return fromUnits(r.registerId, units.some((u) => u.ok), units, tiesSaid(t));
    },
  },
  "2026-12-21-learn8-rating-base-rates": {
    file: "src/lib/learn/learn8-arms.ts",
    exportName: "learn8Bases",
    fields: ["registerId", "computedOn", "ratings.*.rating", "ratings.*.h", "ratings.*.n"],
    name: "How often stocks went each rating's way beside how often any stock read on the same dates did, for buys and sells (described only)",
    read: async () => {
      const [{ learn8Bases: b }, { basesSaid }] = await Promise.all([import("./learn/learn8-arms.ts"), import("./learn/learn8-words.ts")]);
      return { registerId: (b as { registerId: string }).registerId, verdict: "descriptive record" as const, said: basesSaid(b) };
    },
  },
  "2026-12-21-learn8-edge-scan": {
    file: "src/lib/learn/learn8-arms.ts",
    exportName: "learn8Edges",
    fields: ["registerId", "verdict", "survived", "cells.*.id", "cells.*.verdict", "cells.*.holdout.mean", "cells.*.holdout.t"],
    name: "Six ideas not tried here before, tested once as one family after costs: stock splits, late earnings, share offerings, activist stakes, month-end bonds and month-end rebalancing",
    read: async () => {
      const [{ learn8Edges: e }, { edgesSaid }] = await Promise.all([import("./learn/learn8-arms.ts"), import("./learn/learn8-words.ts")]);
      const r = e as { registerId: string; cells: Array<{ id: string; verdict: string }> };
      const units = r.cells.map((x) => ({ label: x.id.toLowerCase(), ok: x.verdict === "survives", verdict: x.verdict }));
      return fromUnits(r.registerId, units.some((u) => u.ok), units, edgesSaid(e));
    },
  },
  "2026-12-21-learn8-edge-scan-early-look": { file: null, exportName: null, fields: [], name: "Disclosure: two of the six ideas in the learn8 edge scan were seen before the scan's count-only step", read: async () => ({ registerId: "2026-12-21-learn8-edge-scan-early-look", verdict: "descriptive record", said: "A test of the script read the real fund charts by mistake and printed the month-end bond and rebalancing results (later years: t 1.23 and 0.18; neither clears the bar of 2). Nothing in the scan was changed after it, and the registered run scores both again (research/learn8/edges-early-look.json)." }) },
  // signals1 (2026-12-21): the Best buys challenger (read later from two forward records) and the indicators' forward record.
  "2026-12-21-signals1-best-buys-formula-challenger": { file: null, exportName: null, fields: [], name: "Whether ordering Best buys by learn5's formula picks a top 10 that beats the current order's top 10 over 20 sessions vs SPY after costs, on the same sessions", read: async () => ({ registerId: "2026-12-21-signals1-best-buys-formula-challenger", verdict: "not yet run", said: "Registered 2026-12-21 before either record has a graded session: the formula's daily top 10 (learn5-formula-20) against the Best buys top 10 (screener4-best-20) on shared sessions, judged once at 40 shared sessions or on 2027-09-30. Only on a pass does Best buys lead with the formula's names." }) },
  "2026-12-21-signals1-empty-session-not-recorded": { file: null, exportName: null, fields: [], name: "Amendment: a forward record's session is written only when its rule read the session (the indicator rule's four empty sessions of 2026-12-15 to 12-18 stay as written)", read: async () => ({ registerId: "2026-12-21-signals1-empty-session-not-recorded", verdict: "running", said: "Amends when the indicator rule's and Best buys' record rows are written: a session where the rule read under half its stocks (SPY's closes were missing on 2026-12-15 to 12-18, so 0 were read) is tried again instead of being written empty. Nothing else in either test changes." }) },
  "2026-12-21-signals1-indicator-forward": { file: null, exportName: null, fields: [], name: "Whether the four screens and the 52-week-high and 3-month-strength chips pick scan stocks that beat the other scan stocks over 5 sessions after costs", read: async () => ({ registerId: "2026-12-21-signals1-indicator-forward", verdict: "running", said: "A forward record read later from stored rows (screen_days and closes_daily) for sessions from 2026-12-22, judged once on 2027-06-30 for each reading. Until then each is shown as described only." }) },
  "2026-12-20-screener3-wide-60-describe": { file: null, exportName: null, fields: [], name: "How the Screener's readings on stocks outside the $1B+ scan did 60 sessions on against SPY (described, never judged)", read: async () => ({ registerId: "2026-12-20-screener3-wide-60-describe", verdict: "descriptive record", said: "The 60-session figure of the same recorded readings, after the same costs, written once each window closes by the Screener's grading job. A description with no pass or fail: it never changes the 20-session entry's verdict." }) },
  "2026-12-14-signals1-indicator-rule-forward": { file: null, exportName: null, fields: [], name: "Whether stocks the indicator rule reads as a buy beat SPY over 20 sessions after costs, and its sells trail it", read: async () => ({ registerId: "2026-12-14-signals1-indicator-rule-forward", verdict: "running", said: "A forward record that fills over time in the database: from the 2026-12-15 session every scanned stock's reading (buy, watch, no signal, sell) is written once, and graded on stored closes 20 sessions later against SPY. Judged on 2027-06-30 or at 60 closed sessions; until then the card says not tested yet." }) },
  "2026-12-14-bets5-verdict-forward": { file: null, exportName: null, fields: [], name: "Whether markets the bets verdict calls BUY YES or BUY NO pay after fees: cross-exchange gaps, history at the price and outside fair values, each its own cell", read: async () => ({ registerId: "2026-12-14-bets5-verdict-forward", verdict: "running", said: "A forward record that fills over time in the database: from the first recording run after it is deployed, each BUY verdict on a Kalshi or Polymarket market is written once (table bet_verdicts) with its side, cost and edge after fees, and graded when the market settles. Judged once on 2027-06-30; nothing has been judged yet." }) },
  // learn1 (2026-12-14): the winners and losers model (history on the cache in Actions; forward from 2026-12-15).
  "2026-12-14-learn1-wl-model-history": {
    file: "src/lib/learn/wl-model-results.ts",
    exportName: "wlResults",
    fields: ["registerId", "horizons"],
    name: "Whether a calibrated model of 21 closes-only inputs sorts US stocks that beat SPY after costs over 5 and 20 sessions from those that trail it, in later untouched data",
    read: async () => {
      const { wlResults: r } = await import("./learn/wl-model-results.ts");
      if (!r || r.smoke) return { registerId: "2026-12-14-learn1-wl-model-history", verdict: "not yet run" as const, said: "Written down in advance; not yet run." };
      const pass = r.horizons.filter((h) => h.report.spreadAboveCosts && (h.report.auc ?? 0) > 0.5 && (h.report.brier ?? 1) < (h.report.brierBase ?? 0));
      const said = r.horizons.map((h) => `${h.h} sessions: AUC ${h.report.auc}, top minus bottom tenth ${((h.report.spreadAfterCosts.mean ?? 0) * 100).toFixed(2)}% after costs (t ${h.report.spreadAfterCosts.t}), ${h.report.n.toLocaleString("en-US")} stock-dates ${h.report.from} to ${h.report.to}`).join("; ");
      return { registerId: r.registerId, verdict: pass.length === r.horizons.length ? "passed" : pass.length ? "passed in part" : "did not pass", said: `${pass.length ? "Passed on survivors only (today's listings). " : ""}${said}. Ratings shown only where held-out data supports them.` };
    },
  },
  "2026-12-14-learn1-wl-model-history-spy-addendum": { ...notYetRun("2026-12-14-learn1-wl-model-history-spy-addendum"), name: "Where the winners and losers model's history test reads SPY's closes (addendum, before any training run)" },
  "2026-12-14-learn1-wl-model-history-spy-addendum-2": { ...notYetRun("2026-12-14-learn1-wl-model-history-spy-addendum-2"), name: "Where the winners and losers model's history test reads SPY's closes (second addendum, before any training run)" },
  // learn1 stage 2 (2026-12-19): challengers A1 and A2, the promotion rule and the survivorship check, all written before any run.
  "2026-12-19-learn1-wl-challenger-a1-history": {
    file: "src/lib/learn/wl-challenger-arms.ts",
    exportName: "wlChallengerA1",
    fields: ["registerId", "horizons"],
    name: "Whether the cached volume, short-interest, short-sale-volume, past-earnings and market inputs make the winners and losers model pass and beat the champion on the same rows",
    read: async () => {
      const { wlChallengerA1: run, wlPromotion } = await import("./learn/wl-challenger-arms.ts");
      if (!run) return { registerId: "2026-12-19-learn1-wl-challenger-a1-history", verdict: "not yet run" as const, said: "Written down in advance; not yet run." };
      const hs = run.horizons as Array<{ h: number; passes: boolean; gain: { mean: number | null; t: number | null }; challenger: { report: { auc: number | null; n: number; from: string; to: string; spreadAfterCosts: { mean: number | null; t: number | null } } } }>;
      const pass = hs.filter((h) => h.passes);
      const promoted = wlPromotion.filter((c) => c.promoted === "a1").map((c) => c.h);
      const said = hs.map((h) => `${h.h} sessions: AUC ${h.challenger.report.auc}, top minus bottom tenth ${((h.challenger.report.spreadAfterCosts.mean ?? 0) * 100).toFixed(2)}% after costs (t ${h.challenger.report.spreadAfterCosts.t}), log-loss gain over the champion ${h.gain.mean} (t ${h.gain.t}), ${h.challenger.report.n.toLocaleString("en-US")} stock-dates ${h.challenger.report.from} to ${h.challenger.report.to}`).join("; ");
      return { registerId: "2026-12-19-learn1-wl-challenger-a1-history", verdict: pass.length === hs.length ? "passed" : pass.length ? "passed in part" : "did not pass", said: `${pass.length ? "Passed on survivors only. " : ""}${said}. ${promoted.length ? `Promoted at ${promoted.join(" and ")} sessions, not live yet.` : "Not promoted: the champion keeps rating."}` };
    },
  },
  "2026-12-19-learn1-wl-challenger-a2-history": {
    file: "src/lib/learn/wl-challenger-arms.ts",
    exportName: "wlChallengerA2",
    fields: ["registerId", "horizons"],
    name: "Whether the stores' filing, insider, deal, halt, industry and fundamentals inputs and the deeper Marketstack history make the model pass and beat the champion",
    read: async () => {
      const { wlChallengerA2: run, wlPromotion } = await import("./learn/wl-challenger-arms.ts");
      if (!run) return { registerId: "2026-12-19-learn1-wl-challenger-a2-history", verdict: "not yet run" as const, said: "Written down in advance; not yet run." };
      const hs = run.horizons as Array<{ h: number; passes: boolean; gain: { mean: number | null; t: number | null }; challenger: { report: { auc: number | null; n: number; from: string; to: string; spreadAfterCosts: { mean: number | null; t: number | null } } } }>;
      const pass = hs.filter((h) => h.passes);
      const promoted = wlPromotion.filter((c) => c.promoted === "a2").map((c) => c.h);
      const said = hs.map((h) => `${h.h} sessions: AUC ${h.challenger.report.auc}, top minus bottom tenth ${((h.challenger.report.spreadAfterCosts.mean ?? 0) * 100).toFixed(2)}% after costs (t ${h.challenger.report.spreadAfterCosts.t}), log-loss gain over the champion ${h.gain.mean} (t ${h.gain.t}), ${h.challenger.report.n.toLocaleString("en-US")} stock-dates ${h.challenger.report.from} to ${h.challenger.report.to}`).join("; ");
      return { registerId: "2026-12-19-learn1-wl-challenger-a2-history", verdict: pass.length === hs.length ? "passed" : pass.length ? "passed in part" : "did not pass", said: `${pass.length ? "Passed on survivors only. " : ""}${said}. ${promoted.length ? `Promoted at ${promoted.join(" and ")} sessions, not live yet.` : "Not promoted: the champion keeps rating."}` };
    },
  },
  "2026-12-19-learn1-wl-challenger-value-ranking": { file: null, exportName: null, fields: [], name: "The challengers' inputs ranked by expected predictive value before any result was read, set beside what was measured", read: async () => ({ registerId: "2026-12-19-learn1-wl-challenger-value-ranking", verdict: "descriptive record" as const, said: (await import("./algo30/value-ranking.ts")).rankingSaid() }) },
  "2026-12-19-learn1-wl-promotion-rule": { ...notYetRun("2026-12-19-learn1-wl-promotion-rule"), name: "The rule a challenger must meet to replace the winners and losers champion (pass, beat it on the same rows by t 2, survive Holm)" },
  "2026-12-19-learn1-wl-challenger-b-survivorship": { ...notYetRun("2026-12-19-learn1-wl-challenger-b-survivorship"), name: "How much testing on today's listed stocks flatters the winners and losers model (Tiingo sample with dead names; totals only)" },
  // learn2 (2026-12-19): the A2 rerun on the fixed export and the trade-less model, written down before any run.
  "2026-12-19-learn2-a2-rerun-fixed-export": {
    file: "src/lib/learn/learn2-arms.ts",
    exportName: "learn2Rerun",
    fields: ["registerId", "horizons"],
    name: "Whether challenger A2, unchanged, passes on the fixed Marketstack export with foreign listings left out",
    read: async () => {
      const { learn2Rerun: r } = await import("./learn/learn2-arms.ts");
      if (!r) return { registerId: "2026-12-19-learn2-a2-rerun-fixed-export", verdict: "not yet run" as const, said: "Written down in advance; not yet run." };
      const hs = r.horizons as Array<{ h: number; passes: boolean; gain: { mean: number | null; t: number | null }; report: { auc: number | null; n: number; from: string; to: string; spreadGross: { mean: number | null; t: number | null }; spreadAfterCosts: { mean: number | null; t: number | null } } }>;
      const pass = hs.filter((h) => h.passes);
      const promoted = ((r.promotion ?? []) as Array<{ h: number; promoted: string | null }>).filter((c) => c.promoted).map((c) => c.h);
      const p2 = (x: number | null) => `${((x ?? 0) * 100).toFixed(2)}%`;
      const said = hs.map((h) => `${h.h} sessions: AUC ${h.report.auc}, top minus bottom tenth ${p2(h.report.spreadGross.mean)} before costs (t ${h.report.spreadGross.t}) and ${p2(h.report.spreadAfterCosts.mean)} after (t ${h.report.spreadAfterCosts.t}), log-loss gain over the champion ${h.gain.mean} (t ${h.gain.t}), ${h.report.n.toLocaleString("en-US")} stock-dates ${h.report.from} to ${h.report.to}`).join("; ");
      return { registerId: "2026-12-19-learn2-a2-rerun-fixed-export", verdict: pass.length === hs.length ? "passed" : pass.length ? "passed in part" : "did not pass", said: `${pass.length ? "Passed on survivors only. " : ""}${said}. ${promoted.length ? `Promoted at ${promoted.join(" and ")} sessions, not live yet.` : "Not promoted: the champion keeps rating."}` };
    },
  },
  "2026-12-19-learn2-wl-trade-less-history": {
    file: "src/lib/learn/learn2-arms.ts",
    exportName: "learn2TradeLess",
    fields: ["registerId", "horizons", "passed"],
    name: "Whether trading less (60 and 120 sessions, hysteresis or monthly holding, ranking by edge less cost) turns the model's before-cost edge into one after costs, on cleaned US data",
    read: async () => {
      const { learn2TradeLess: r } = await import("./learn/learn2-arms.ts");
      if (!r) return { registerId: "2026-12-19-learn2-wl-trade-less-history", verdict: "not yet run" as const, said: "Written down in advance; not yet run." };
      const arms = (r.horizons as Array<{ arms: { primary: Array<{ h: number; rule: string; side: string; annualNet: number | null; t: number | null; periods: number; passes: boolean }> } }>).flatMap((h) => h.arms.primary);
      const said = arms.map((a) => `${a.side} list, ${a.h} sessions, ${a.rule === "H" ? "hysteresis" : "monthly"}: ${a.side === "BUY" ? "beat SPY by" : "trailed SPY by"} ${((a.annualNet ?? 0) * 100).toFixed(1)}% a year after costs (t ${a.t}, ${a.periods} periods)`).join("; ");
      const n = (r.passed as string[]).length;
      return { registerId: "2026-12-19-learn2-wl-trade-less-history", verdict: n === arms.length ? "passed" : n ? "passed in part" : "did not pass", said: `${n ? `Passed (survivors only): ${(r.passed as string[]).join(", ")}. ` : "No arm cleared costs and Holm across the 8 arms, so every rating stays HOLD. "}${said}.` };
    },
  },
  "2026-12-20-learn2-laggard-forward": { file: null, exportName: null, fields: [], name: "Whether the monthly likely-laggard list (the top tenth by the frozen model's sell score) trails SPY over 120 sessions by more than its own costs", read: async () => ({ registerId: "2026-12-20-learn2-laggard-forward", verdict: "running", said: "A forward record that fills over time in the database: from the first session of January 2027 a list is written once a month and graded on stored closes 120 sessions later against SPY, after each name's own costs. Judged at 24 graded lists or on 2029-12-31; until then a listed stock shows 'Likely laggard: tested, not yet proven live', never a buy or an order." }) },
  // learn3 (2026-12-20): the second-source split screen rerun and where the laggard edge lives, written down before any run.
  "2026-12-20-learn3-second-source-rerun": {
    file: "src/lib/learn/learn3-arms.ts",
    exportName: "learn3Rerun",
    fields: ["registerId", "horizons", "passed", "data"],
    name: "Whether the trade-less test passes when a price jump counts as a split error only where a second source disagrees about it",
    read: async () => {
      const { learn3Rerun: r } = await import("./learn/learn3-arms.ts");
      if (!r) return { registerId: "2026-12-20-learn3-second-source-rerun", verdict: "not yet run" as const, said: "Written down in advance; not yet run." };
      const arms = (r.horizons as Array<{ arms: { primary: Array<{ h: number; rule: string; side: string; annualNet: number | null; t: number | null; periods: number; passes: boolean }> } }>).flatMap((h) => h.arms.primary);
      const said = arms.map((a) => `${a.side} list, ${a.h} sessions, ${a.rule === "H" ? "hysteresis" : "monthly"}: ${a.side === "BUY" ? "beat SPY by" : "trailed SPY by"} ${((a.annualNet ?? 0) * 100).toFixed(1)}% a year after costs (t ${a.t}, ${a.periods} periods)`).join("; ");
      const d = r.data;
      const screen = `Split screen: of the whole-number jumps both sources cover, ${d.uncovered.a} were real and ${d.uncovered.b} errors, so uncovered ones are kept; ${d.s3b.daysCut.toLocaleString("en-US")} bar-days cut in ${d.s3b.seriesCut} series against ${d.learn2S3.daysCut.toLocaleString("en-US")} in ${d.learn2S3.seriesCut} by the first screen on the same data`;
      const n = (r.passed as string[]).length;
      return { registerId: "2026-12-20-learn3-second-source-rerun", verdict: n === arms.length ? "passed" : n ? "passed in part" : "did not pass", said: `${n ? `Passed (survivors only): ${(r.passed as string[]).join(", ")}. ` : "No arm cleared costs and Holm across the 8 arms, so every rating stays HOLD. "}${screen}. ${said}.` };
    },
  },
  "2026-12-20-learn3-laggard-where": {
    file: "src/lib/learn/learn3-arms.ts",
    exportName: "learn3Where",
    fields: ["registerId", "cells", "passed"],
    name: "Whether the likely-laggard edge sits in one size third or sector, after its own costs and a correction for the cells tried",
    read: async () => {
      const { learn3Where: w } = await import("./learn/learn3-arms.ts");
      if (!w) return { registerId: "2026-12-20-learn3-laggard-where", verdict: "not yet run" as const, said: "Written down in advance; not yet run." };
      const cells = (w.cells as Array<{ id: string; annualNet: number | null; t: number | null; periods: number; inFamily: boolean }>).filter((c) => c.inFamily).sort((a, b) => (b.t ?? -9) - (a.t ?? -9));
      const said = cells.map((c) => `${c.id.replace(/^size:(.*)$/, "$1 trading size").replace(/^sector:/, "")} ${((c.annualNet ?? 0) * 100).toFixed(1)}% a year (t ${c.t})`).join("; ");
      const n = (w.passed as string[]).length;
      return { registerId: "2026-12-20-learn3-laggard-where", verdict: n ? "passed in part" : "did not pass", said: `${n ? `Passed: ${(w.passed as string[]).join(", ")} (report only; the likely-laggard list is not narrowed). ` : `No cell cleared Holm across ${w.family} cells. `}The monthly SELL list at 120 sessions trailed SPY by ${((w.arm.annualNet ?? 0) * 100).toFixed(1)}% a year after costs (t ${w.arm.t}); by cell: ${said}.` };
    },
  },
  "2026-12-20-learn3-asset-trend": {
    file: "src/lib/learn/learn3-arms.ts",
    exportName: "learn3AssetTrend",
    fields: ["registerId", "classes", "passed"],
    name: "Whether the 12-month trend rule (long when up, short when down, monthly) beats zero after costs in held-out years for currencies, commodity funds and coins",
    read: async () => {
      const { learn3AssetTrend: a } = await import("./learn/learn3-arms.ts");
      if (!a) return { registerId: "2026-12-20-learn3-asset-trend", verdict: "not yet run" as const, said: "Written down in advance; not yet run." };
      const cs = a.classes as Array<{ name: string; heldFrom: string; heldTo: string; months: number; annualNet: number | null; t: number | null; verdict: string; placebo: { share: number } }>;
      const said = cs.map((c) => `${c.name} ${c.heldFrom} to ${c.heldTo}: ${((c.annualNet ?? 0) * 100).toFixed(1)}% a year after costs (t ${c.t}, ${c.months} months, placebo ${(c.placebo.share * 100).toFixed(1)}%): ${c.verdict}`).join("; ");
      const n = (a.passed as string[]).length;
      return { registerId: "2026-12-20-learn3-asset-trend", verdict: n === cs.length ? "passed" : n ? "passed in part" : "did not pass", said: `${n ? "" : "No class passed, so no trend rating is shown. "}${said}.` };
    },
  },
  "2026-12-20-learn3-event-family": {
    file: "src/lib/learn/learn3-arms.ts",
    exportName: "learn3EventFamily",
    fields: ["registerId", "cells", "passed"],
    name: "Whether stocks beat SPY after costs over 20 or 60 sessions after a strong earnings reaction, a second insider purchase in 30 days, or a quarter fall in days to cover",
    read: async () => {
      const f = (await import("./learn/learn3-arms.ts")).learn3EventFamily;
      if (!f) return { registerId: "2026-12-20-learn3-event-family", verdict: "not yet run" as const, said: "Written down in advance; not yet run." };
      const cs = f.cells as Array<{ cell: string; h: number; months: number; meanMonthly: number | null; t: number | null; heldFrom: string | null; heldTo: string | null; verdict: string }>;
      const said = cs.map((c) => `${c.cell} ${c.h} sessions: ${c.verdict === "too few months" ? `too few months (${c.months})` : `${((c.meanMonthly ?? 0) * 100).toFixed(2)}% against SPY after costs over the sessions held, mean of the entry months (t ${c.t}, ${c.months} months ${c.heldFrom} to ${c.heldTo}): ${c.verdict}`}`).join("; ");
      const n = (f.passed as string[]).length;
      return { registerId: "2026-12-20-learn3-event-family", verdict: n ? "passed in part" : "did not pass", said: `${n ? "" : "No cell passed, so no event signal is shown. "}${said}. Analyst upgrade clusters were not tested: the stores hold no dated history of them.` };
    },
  },
  "2026-12-20-learn3-combined-score": {
    file: "src/lib/learn/learn3-arms.ts",
    exportName: "learn3Combined",
    fields: ["registerId", "months", "meanMonthly", "t", "verdict"],
    name: "Whether a monthly list ranked by the equal-weight mix of those events and relative strength beats SPY after costs",
    read: async () => {
      const c = (await import("./learn/learn3-arms.ts")).learn3Combined;
      if (!c) return { registerId: "2026-12-20-learn3-combined-score", verdict: "not yet run" as const, said: "Written down in advance; not yet run." };
      return { registerId: "2026-12-20-learn3-combined-score", verdict: c.verdict === "passed" ? "passed" : "did not pass", said: `${c.heldFrom} to ${c.heldTo}, ${c.months} months: ${((c.annualNet ?? 0) * 100).toFixed(1)}% a year against SPY after costs (t ${c.t}; first half ${((c.firstHalf ?? 0) * 100).toFixed(2)}%, second ${((c.secondHalf ?? 0) * 100).toFixed(2)}% a month; ${c.turnoverYear} turnover a year): ${c.verdict}.` };
    },
  },
  "2026-12-14-learn1-wl-model-forward": { file: null, exportName: null, fields: [], name: "Whether stocks the winners and losers model rates BUY beat SPY over 20 sessions after costs, and its SELLs trail it", read: async () => ({ registerId: "2026-12-14-learn1-wl-model-forward", verdict: "running", said: "A forward record that fills over time in the database: from the 2026-12-15 session every rated stock's chance and rating is written once, and graded on stored closes 20 sessions later against SPY. Judged at 60 closed sessions or on 2027-06-30; until then every rating says not tested live yet." }) },
  "2026-12-19-bets6-ladder-forward": { file: null, exportName: null, fields: [], name: "Whether ladder pairs the boards call BUY (Yes on the easier rung, No on the harder, under $1 after both fees on one exchange) pay after fees", read: async () => ({ registerId: "2026-12-19-bets6-ladder-forward", verdict: "running", said: "A forward record that fills over time in the database: from the first recording run after it is deployed, each ladder pair the board calls BUY is written once (table bet_verdicts, kind ladder) and graded when both rungs settle. Judged once on 2027-06-30; nothing has been judged yet." }) },
  // bets7 (2026-12-20): two backtests on the stored daily marks, written down before the job that runs them existed.
  // Judged 2026-12-21 (research/bets9/audit.md); the words here said "not yet run" until algo16.
  "2026-12-20-bets7-history-v2-backtest": { file: null, exportName: null, fields: [], name: "Whether the history-at-this-price edge, with its cells split by hours to close and built only from bets graded before each day, picks sides that pay after fees", read: async () => ({ registerId: "2026-12-20-bets7-history-v2-backtest", verdict: "too few to tell" as const, said: "Judged once on 2026-12-21. None of the five spans to the close passed: each had too few close days or trades to be read. The three spans with more than a handful of trades lost 1.6 to 2.7 cents a share after fees. No BUY is shown from it." }) },
  "2026-12-20-bets7-time-decay-backtest": { file: null, exportName: null, fields: [], name: "Whether any exchange, price band and hours-to-close cell of the stored daily marks pays after the taker fee", read: async () => ({ registerId: "2026-12-20-bets7-time-decay-backtest", verdict: "did not pass" as const, said: "Judged once on 2026-12-21. Of 60 kinds, 46 had enough questions to be read, and none passed after the fee. Nothing is shown from it." }) },
  // bets8 (2026-12-20): forward records for what the bets7 backtests may let the boards show, written down before the
  // backtests are judged (2026-12-21).
  "2026-12-20-bets8-history-v2-forward": { file: null, exportName: null, fields: [], name: "Whether the history BUYs the boards show from the hours-to-close rule (only where its backtest passed) pay after fees, forward", read: async () => ({ registerId: "2026-12-20-bets8-history-v2-forward", verdict: "running", said: "A forward record that fills over time in the database: each history BUY the boards show from the bets7 v2 rule is written once (table bet_verdicts, kind history-v2) and graded when the market settles. Nothing is written if the backtest passes no band. Judged once on 2027-06-30; nothing has been judged yet." }) },
  "2026-12-20-bets8-time-decay-forward": { file: null, exportName: null, fields: [], name: "Whether the exchange, price band and hours-to-close cells the time-decay backtest passed pay after the taker fee, forward", read: async () => ({ registerId: "2026-12-20-bets8-time-decay-forward", verdict: "running", said: "A forward record shown on no page: in each cell the time-decay backtest passed (if any), the side is written once per market (table bet_verdicts, kind decay) and graded when the market settles. Judged once on 2027-06-30; nothing has been judged yet." }) },
  "2026-12-20-bets8-history-v3-backtest": { file: null, exportName: null, fields: [], name: "Whether the history edge, measured as how far sides priced like this beat their own prices (not a band's win share against the cheapest side in it), pays after fees in some hours-to-close band", read: async () => ({ registerId: "2026-12-20-bets8-history-v3-backtest", verdict: "too few to tell" as const, said: "Judged once on 2026-12-21. None of the five spans to the close passed: each had too few close days or trades to be read. Of the three with more than one trade, one lost 4.1 cents a share after fees, one lost 0.4 and one made 0.4. No BUY is shown from it." }) },
  "2026-12-14-explosive-closes-only": { file: null, exportName: null, fields: [], name: "Whether a big-move model built from daily closes alone beats the base rate on every scanned stock", read: async () => ({ registerId: "2026-12-14-explosive-closes-only", verdict: "not yet run", said: "Written down in advance (the family's try 2 of 3). Fitted once on history, which is never quoted as its test; then a forward record of every scanned stock's chance from the first session a deployed recorder writes, graded from stored closes after 10 sessions. Judged once at 60 graded sessions or on 2027-12-31; until then it is a new version, not tested yet." }) },
  // dataaudit2 stage D (2026-12-14): two tests written down from code reading, before any outcome; scored once by the
  // integrator on the deployed server (the closes they need are not on the builder's machine).
  "2026-12-14-commodity-producer-next-day": { ...notYetRun("2026-12-14-commodity-producer-next-day"), name: "Whether a late move in a grain, soft or livestock future reaches its producers' shares the next session" },
  // Dividends (dividends round, 2026-12-12; entered 2026-12-13): the safety score and three dividend lists, both forward only from dividend_marks.
  "2026-12-12-dividend-safety-cut-forward": { file: null, exportName: null, fields: [], name: "Whether the Dividends tab's safety score separates payers that cut or stop their dividend within twelve months from those that do not", read: async () => ({ registerId: "2026-12-12-dividend-safety-cut-forward", verdict: "running", said: "A forward record that fills over time in the site's store: each month every scored payer on the Dividends tab is written down once with its score, its five parts and its figures, and judged by whether its regular payment was cut or stopped in the next 365 days. The score's rules were fixed before any mark was written. Judged once on 2028-07-15; nothing has been judged yet, and the score says untested until then." }) },
  "2026-12-12-dividend-portfolios-forward": { file: null, exportName: null, fields: [], name: "Whether the top thirty by yield, by dividend growth or by safety score, re-formed each month, beat the average dividend payer and the S&P 500 with dividends", read: async () => ({ registerId: "2026-12-12-dividend-portfolios-forward", verdict: "running", said: "A forward record from the same monthly marks: three lists of thirty, formed from figures written down before each month began and held one month, against the average payer and SPY with dividends. Judged once on 2028-08-15; nothing has been judged yet, and each list says described, not a tested signal, until then." }) },
  // audit1 (2026-12-21): impossible dividend marks left out of the portfolios test, before any cohort was formed.
  "2026-12-21-audit1-dividend-marks-impossible-excluded": { ...notYetRun("2026-12-21-audit1-dividend-marks-impossible-excluded"), name: "Dividend marks with an impossible close or yield are left out of the monthly dividend portfolios (amendment, before any cohort)" },
  "2026-12-14-index-yield-range-coverage": { ...notYetRun("2026-12-14-index-yield-range-coverage"), name: "Whether the 80% price range that passed for stocks covers 80% of moves on stock indexes and Treasury yields" },
  // bbsqueeze stage b (2026-12-14): the Bollinger squeeze in predictive modeling, written down before any outcome.
  // catalysts5 (2026-12-14): what came before past explosions, and the Catalysts tab's forward record; written down before any outcome.
  "2026-12-14-catalysts5-explosion-precursors-history": { ...notYetRun("2026-12-14-catalysts5-explosion-precursors-history"), name: "Which kinds of company events are followed by a +50% run within 5 sessions more often than matched stocks" },
  "2026-12-14-catalysts5-setup-lift-history": { ...notYetRun("2026-12-14-catalysts5-setup-lift-history"), name: "Whether a run-up, volume build, tight bands, strength or short fuel before an event adds to the chance of a 25%+ move around it" },
  "2026-12-14-catalysts5-calendar-forward": { ...notYetRun("2026-12-14-catalysts5-calendar-forward"), name: "Whether the Catalysts tab's history figure for each upcoming event holds on events not yet happened" },
  "2026-12-14-catalysts5-precursors-control-addendum": { file: null, exportName: null, fields: [], name: "Addendum: the control rule of the explosion-precursors test when a frequent event leaves too few matched stock-days", read: async () => ({ registerId: "2026-12-14-catalysts5-precursors-control-addendum", verdict: "descriptive record", said: "An addendum, written down before any outcome: when no +-60-session control cell has 30 stock-days, the +-20 rule is used and counted. No verdict of its own." }) },
  "2026-12-14-catalysts5-data-addendum": { file: null, exportName: null, fields: [], name: "Addendum: the explosion study reads Marketstack and stored closes only, not the Tiingo store", read: async () => ({ registerId: "2026-12-14-catalysts5-data-addendum", verdict: "descriptive record", said: "An addendum, written down before any outcome: the Tiingo store (with delisted names) is not read until the owner decides whether aggregates from it may be shown, so delisted names are missing. No verdict of its own." }) },
  "2026-12-14-catalysts5-onset-day-addendum": { file: null, exportName: null, fields: [], name: "Addendum: an explosion starts on the day its +50% is reached, so a filing on the jump day counts", read: async () => ({ registerId: "2026-12-14-catalysts5-onset-day-addendum", verdict: "descriptive record", said: "An addendum, written down before any outcome on stored data: the onset is the day the +50% (or doubling) is reached, measured from the lowest close of the window before. No verdict of its own." }) },
  "2026-12-14-bb-squeeze-expansion-history": {
    file: "src/lib/bb-squeeze-results.ts",
    exportName: "bbExpansionResults",
    fields: ["registerId", "members.*.member", "members.*.pass", "expansion.*.held.ratio", "expansion.*.held.squeeze", "expansion.*.held.unscaledSqueeze", "expansion.*.held.unscaledOther"],
    name: "Whether stocks in their narrowest Bollinger bands of the year move more over the next 5, 10 and 20 trading days than stocks equally quiet today",
    read: async () => {
      const r = (await import("./bb-squeeze-results.ts")).bbExpansionResults;
      const units = r.members.map((m) => ({ label: `${m.member.replace("h=", "")} trading days`, ok: m.pass === true, verdict: m.pass ? "passed" : "did not pass" }));
      const pct = (x: number | null) => (x == null ? "–" : `${Math.round((x - 1) * 100)}%`);
      const sz = (x: number | null) => (x == null ? "–" : `${(x * 100).toFixed(1)}%`);
      const lines = r.expansion.map((e) => `${e.h} days ${pct(e.held.ratio)} larger (${e.held.squeeze.toLocaleString("en-US")} squeeze stock-days)`).join("; ");
      const e5 = r.expansion[0];
      const said = `Run once in GitHub Actions (run ${r.actionsRun}) on held-out years 2024-12 to 2026-11, today's listings only: after a squeeze, moves were larger than for stocks equally quiet today by ${lines}. Measured against each stock's own recent calm: in plain size the squeezed stocks did not move more than other stocks (${sz(e5.held.unscaledSqueeze)} against ${sz(e5.held.unscaledOther)} over 5 days), so the quiet spell ends and moves return toward the stock's usual size. No direction.`;
      return fromUnits(r.registerId, units.some((u) => u.ok), units, said);
    },
  },
  // sources2 round 2 (2026-12-19): bitcoin and ether exchange net flow and MVRV against the next 30 days (Bitcoin panel).
  "2026-12-19-sources2-onchain-history": {
    file: "src/lib/onchain-history-results.ts",
    exportName: "onchainHistory",
    fields: ["registerId", "verdict", "members.m1.held.signedZ", "members.m2.held.signedZ", "members.m1.dev.signedZ", "members.m2.dev.signedZ", "members.m1.held.n"],
    name: "Whether bitcoin's and ether's net coin off exchanges, or MVRV, ranked the next 30 days' return",
    read: async () => {
      const r = (await import("./onchain-history-results.ts")).onchainHistory;
      const word = readWord(r.verdict, "passNoEdgeTooFew");
      const f = (z: number | null) => (z == null ? "–" : z.toFixed(2));
      const said = `Run once on Coin Metrics' free history (bitcoin from 2011, ether from 2015), one reading every 30 days so no two months overlap; held-out from 2023 (${r.members.m1.held.n} coin-months). Net coin off exchanges: signed Z ${f(r.members.m1.dev.signedZ)} early, ${f(r.members.m1.held.signedZ)} held-out. MVRV (lower before better months): ${f(r.members.m2.dev.signedZ)} early, ${f(r.members.m2.held.signedZ)} held-out. The bar was 2.24 on both; the exchange flows are today's revised values, which could only have helped.`;
      if (word === "TOO FEW") return { registerId: r.registerId, verdict: "too few to tell", said };
      return fromPass(r.registerId, word === "PASS", said);
    },
  },
  // catboll (2026-12-19): the Bollinger rows' BUY rule (squeeze break on 1.5x volume with the trend), registered before its scorer existed.
  "2026-12-19-catboll-squeeze-volume-break-history": {
    file: "src/lib/catboll/bb-break-results.ts",
    exportName: "bbBreakResults",
    fields: ["registerId", "verdict", "judged.held.filtered.trades", "judged.held.filtered.weeklyMean", "judged.held.filtered.t", "judged.dev.filtered.t", "judged.held.diff.mean"],
    name: "Whether a squeeze that breaks above its upper band on 1.5 times its usual volume, with the trend, beats SPY after costs over 10 trading days",
    read: async () => {
      const r = (await import("./catboll/bb-break-results.ts")).bbBreakResults;
      const word = readWord(r.verdict, "passNoEdgeTooFew");
      const h = r.judged.held.filtered;
      const d = r.judged.dev.filtered;
      const sgn = (x: number | null) => (x == null ? "–" : `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(2)}%`);
      const said = `Run once in GitHub Actions (run ${r.actionsRun}) on the same cached charts as the trend-only test (today's listings only). Squeeze break-ups on 1.5 times their usual volume, with the trend, did not beat SPY after costs: held-out ${h.trades.toLocaleString("en-US")} trades averaged ${sgn(h.weeklyMean)} against SPY over 10 trading days (weekly cohorts, t ${h.t == null ? "–" : h.t.toFixed(2)}); the early years ${sgn(d.weeklyMean)} (t ${d.t == null ? "–" : d.t.toFixed(2)}). The volume rule did a little better than the same break-ups without it (${sgn(r.judged.held.diff.mean)}), not enough to turn a loss into an edge.`;
      if (word === "TOO FEW") return { registerId: r.registerId, verdict: "too few to tell", said };
      return fromPass(r.registerId, word === "PASS", said);
    },
  },
  "2026-12-14-bb-squeeze-direction-history": {
    file: "src/lib/bb-squeeze-results.ts",
    exportName: "bbDirectionResults",
    fields: ["registerId", "members.*.pass", "direction.held.filtered.weeklyMean", "direction.held.filtered.t", "direction.held.filtered.trades"],
    name: "Whether a squeeze that breaks above its upper band with the trend and stronger than SPY beats SPY after costs over 10 trading days",
    read: async () => {
      const r = (await import("./bb-squeeze-results.ts")).bbDirectionResults;
      const h = r.direction.held.filtered;
      const pass = r.members.every((m) => m.pass === true);
      const sgn = (x: number | null) => (x == null ? "–" : `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(2)}%`);
      return fromPass(r.registerId, pass, `Run once in GitHub Actions (run ${r.actionsRun}). Squeeze break-ups with the trend did not beat SPY after costs: on held-out years the average of ${h.trades.toLocaleString("en-US")} trades was ${sgn(h.weeklyMean)} against SPY over its 10 trading days (trades grouped by the week they started, t ${h.t == null ? "–" : h.t.toFixed(2)}), no better than the same break-ups without the trend filter.`);
    },
  },
  "2026-12-14-m6-register-wide-fdr": { file: "src/lib/m6-register-fdr-results.ts", exportName: "m6RegisterFdr", fields: ["registerId", "m", "judged", "passes", "expectedByChance", "chanceOfThisMany", "bhSurvivors", "perEntry"], name: "How many of the register's passes survive one false-discovery correction across every idea it tried", read: async () => { const f = (await import("./m6-register-fdr-results.ts")).m6RegisterFdr; const ok = f.perEntry.filter((x) => x.word === "survives the whole-register correction").length; const not = f.perEntry.filter((x) => x.word === "does not survive the whole-register correction").length; return { registerId: f.registerId, verdict: "descriptive record", said: `${f.passes} of ${f.judged} judged tests passed at least in part, against about ${Math.round(f.expectedByChance)} expected by chance at 5% each, so the register as a whole finds more than chance; but counting all ${f.m} tested parts (every idea tried), ${ok} of the ${f.perEntry.length} passes ${ok === 1 ? "survives" : "survive"} the correction, ${not} do not, and ${f.perEntry.length - ok - not} give no one-sided p to check. Each pass keeps its own verdict; the word is shown beside it.` }; } },
  "2026-12-14-m6-commodity-direction-roll-clean-forward": { file: null, exportName: null, fields: [], name: "Whether the commodity direction model still calls the next 10 sessions when roll days are kept out of its events and grades", read: async () => ({ registerId: "2026-12-14-m6-commodity-direction-roll-clean-forward", verdict: "running", said: "A forward record beside the original one, filling in the database from the 2026-12-15 session: each commodity's day change is the board's own for the contract, a contract roll is marked and never counts as an unusual move, and the 10 sessions after a call are chained across any roll; the first calls come about 15 sessions in, once 15 roll-free days give the typical move. Judged once at 120 graded calls or on 2027-12-31; nothing has been judged yet." }) },
  "2026-12-14-m7-cheap-arms-vol-matched": {
    file: "src/lib/m7-vol-matched-results.ts",
    exportName: "m7VolMatchedResults",
    fields: ["registerId", "arms.*.id", "arms.*.jumpVerdict", "arms.*.returnVerdict", "arms.*.whole.mean.jump", "arms.*.whole.mean.r1", "arms.*.kept"],
    name: "Whether the two Under $10 lists beat cheap stocks of the same recent volatility, on 30% rises and on return after costs",
    read: async () => {
      const r = (await import("./m7-vol-matched-results.ts")).m7VolMatchedResults;
      const pts = (x: number | null) => (x == null ? "–" : `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(1)} points`);
      const units = r.arms.flatMap((a) => [
        { label: `arm ${a.id}: more 30% rises than stocks of the same volatility`, ok: a.jumpVerdict === "PASS ON HISTORY", verdict: a.jumpVerdict === "PASS ON HISTORY" ? "passed" : "did not pass" },
        { label: `arm ${a.id}: higher return after costs than stocks of the same volatility`, ok: a.returnVerdict === "PASS ON HISTORY", verdict: a.returnVerdict === "PASS ON HISTORY" ? "passed" : "did not pass" },
      ]);
      const arms = r.arms.map((a) => `arm ${a.id} (${a.kept.toLocaleString("en-US")} flags): 30% rises ${pts(a.whole.mean.jump)}, 30% falls ${pts(a.whole.mean.drop)}, 20-session return after costs ${pts(a.whole.mean.r1)} (earlier half ${pts(a.first.mean.r1)}, later half ${pts(a.second.mean.r1)})`).join("; ");
      return fromUnits(r.registerId, units.some((u) => u.ok), units, `Run once in GitHub Actions (run ${r.actionsRun}), today's listings only, against stocks of the same recent volatility on the same day: ${arms}. No rise signal: neither list's return beat its volatility peers in both halves. ${(await import("./tests2/under10-traded.ts")).TRADED_NOTE}`);
    },
  },
  "2026-12-14-m7-cheap-arms-survivor-free": { file: null, exportName: null, fields: [], name: "Whether the Under $10 lists' return against stocks of the same volatility holds on a sample that includes companies that later failed", read: async () => ({ registerId: "2026-12-14-m7-cheap-arms-survivor-free", verdict: "not yet run", said: "Written down in advance as the Under $10 lists' only route to Best plays. It runs on the site's survivor-free research store once that holds 1,200 names with at least 150 delisted ones and 3,000 flags (the store fills 400 symbols a month; expected about 2027-05)." }) },
  "2026-12-14-m8-squeeze-rebuilt-vol-matched": {
    file: "src/lib/m8-squeeze-vol-matched-results.ts",
    exportName: "m8SqueezeVolMatched",
    fields: ["registerId", "jumpVerdict", "returnVerdict", "kept", "size.whole.mean.jump", "ret.whole.mean.r1"],
    name: "Whether the rebuilt squeeze score's likely stocks beat stocks of the same recent volatility, on +25% moves and on return after costs",
    read: async () => {
      const r = (await import("./m8-squeeze-vol-matched-results.ts")).m8SqueezeVolMatched;
      const { volMatchedLine } = await import("./squeeze-rebuilt.ts");
      const units = [
        { label: "more +25% moves than stocks of the same volatility", ok: r.jumpVerdict === "PASS ON HISTORY", verdict: r.jumpVerdict === "PASS ON HISTORY" ? "passed" : "did not pass" },
        { label: "higher return after costs than stocks of the same volatility", ok: r.returnVerdict === "PASS ON HISTORY", verdict: r.returnVerdict === "PASS ON HISTORY" ? "passed" : "did not pass" },
      ];
      return fromUnits(r.registerId, units.some((u) => u.ok), units, `Run once in GitHub Actions (run ${r.actionsRun}), today's listings only, ${r.kept.toLocaleString("en-US")} likely stock-dates. ${volMatchedLine(r)}`);
    },
  },
  "2026-12-14-m8-forward-size-vol-companions": { file: null, exportName: null, fields: [], name: "Companion bars for the squeeze watch and Explosive board forward records: more big moves than stocks of the same recent volatility", read: async () => ({ registerId: "2026-12-14-m8-forward-size-vol-companions", verdict: "running", said: "Written down before either record had a graded row: if the squeeze watch or the Explosive board record passes against stocks at large, the same rows are also judged against stocks of the same recent volatility, and a pass on the first alone is shown as bigger moves, not a better pick. Neither is due before about 2027-03." }) },
  "2026-12-14-m9-explosive4-earnings-short-ablation": {
    file: "src/lib/m9-explosive4-ablation-results.ts",
    exportName: "m9Explosive4Ablation",
    fields: ["registerId", "reproduces", "sets.earn.verdict", "sets.short.verdict", "sets.earn.brierGain.t", "sets.short.brierGain.t"],
    name: "Whether explosive4's earnings dates and its short-selling inputs add anything to its chance of a big move",
    read: async () => {
      const r = (await import("./m9-explosive4-ablation-results.ts")).m9Explosive4Ablation;
      const words = ["helps", "hurts", "no measurable help", "too few to tell", "void"];
      for (const v of [r.sets.earn.verdict, r.sets.short.verdict]) if (!words.includes(v)) throw new Error(`m9 ablation verdict "${v}" is not one of the script's words`);
      if (!r.reproduces) return { registerId: r.registerId, verdict: "void", said: "The full model did not reproduce the stored history result, so nothing was judged." };
      const units = [
        { label: "earnings dates add skill", ok: r.sets.earn.verdict === "helps", verdict: r.sets.earn.verdict },
        { label: "short-selling inputs add skill", ok: r.sets.short.verdict === "helps", verdict: r.sets.short.verdict },
      ];
      const said = `Run once in GitHub Actions (run ${r.run.actionsRun}), the full model reproduced to the digit (AUC ${r.full.auc}, Brier ${r.full.brier}). Without the earnings dates: AUC ${r.sets.earn.ablated.auc}, per-date Brier loss ${r.sets.earn.brierGain.mean} (t ${r.sets.earn.brierGain.t}, both halves): ${r.sets.earn.verdict}, so part of the history skill rests on dates whose known-since time cannot be checked. Without the short-selling inputs: AUC ${r.sets.short.ablated.auc} (t ${r.sets.short.brierGain.t}): ${r.sets.short.verdict}, so Today's 10 no longer gives them as reasons.`;
      return fromUnits(r.registerId, units.some((u) => u.ok), units, said);
    },
  },
  "2026-12-14-m9-sw2-ensemble-vol-companion": { file: null, exportName: null, fields: [], name: "Companion bar for the swing combined list's record: better than the other stocks with the same swing size", read: async () => ({ registerId: "2026-12-14-m9-sw2-ensemble-vol-companion", verdict: "running", said: "Written down before any session of the list's record was graded: if the list beats SPY and the other stocks on its own bar, the same rows are also judged against stocks of the same daily range (ATR) that session, and a pass on the first alone is shown as a bigger-swings result. Not due before about 2027-03." }) },
  "2026-12-14-m9-catalysts5-vol-companion": {
    // The study's results file carries no registerId of its own (two parent ids in 'registered'); like the parents'
    // mappings this names no file, and reads the companion straight from the stored run once it exists.
    file: null,
    exportName: null,
    fields: [],
    name: "Catalysts study companions: do events (and pre-event readings) beat stocks that were equally volatile that day?",
    read: async () => {
      const r = (await import("./catalysts5/study-results.ts")).catalysts5Study;
      const vc = r.status === "scored" ? r.volCompanion : undefined;
      if (!vc) return { registerId: "2026-12-14-m9-catalysts5-vol-companion", verdict: "not yet run", said: "Written down before the catalysts study's first run: its controls match price and trading size but not how much a stock already swings, so each event type's lift and each reading's ratio is also computed against equally volatile stocks in the same run. The study's own verdicts are not changed by it." };
      const units = [
        ...vc.types.filter((t) => t.verdict !== "too few to tell").map((t) => ({ label: `${t.label}: against equally volatile stocks`, ok: t.verdict === "passed", verdict: t.verdict })),
        ...vc.setup.filter((t) => t.verdict !== "too few to tell").map((t) => ({ label: `${t.label} (${t.population}): against equally volatile event stocks`, ok: t.verdict === "passed", verdict: t.verdict })),
      ];
      return fromUnits("2026-12-14-m9-catalysts5-vol-companion", units.some((u) => u.ok), units);
    },
  },
  "2026-12-14-m9-live-vs-history-read": { file: null, exportName: null, fields: [], name: "Live records against their history claims (models9 read)", read: async () => ({ registerId: "2026-12-14-m9-live-vs-history-read", verdict: "descriptive record", said: "A read, not a test: each forward record with graded rows set beside the claim its history test made, with intervals that allow for rows settling together on the same day. It changes no verdict; what it finds is in research/models9-audit.md." }) },
  "2026-12-14-m7-forward-judge-day-ny": { file: null, exportName: null, fields: [], name: "Which tally is the verdict of record when a forward test reaches its end day (New York date, not UTC)", read: async () => ({ registerId: "2026-12-14-m7-forward-judge-day-ny", verdict: "descriptive record", said: "A rule, not a test: a forward tally counts its end day by the New York date, not UTC, so no verdict can be read from 19:00 New York time on the end day before that session is graded. The squeeze watch, v2 and v3 tallies count their day in New York since dataaudit6 (squeeze-day.ts); the roll-clean commodity tally does too since models7. Nothing had been judged under the old count (every end day is 2027-12-31 or a sample bar not yet met), so no verdict changes." }) },
  "2026-12-14-m6-next-open-rescore": {
    file: "src/lib/m6-next-open-results.ts",
    exportName: "m6NextOpenResults",
    fields: ["registerId", "oneX.arms.*.id", "oneX.arms.*.verdict", "oneX.arms.*.summary.flagged.jumpRate", "oneX.base.whole.jumpRate", "oneX.arms.*.summary.flagged.n"],
    name: "Whether the two Under $10 lists still find more 30% jumps when measured from the next open, the first price a reader can get",
    read: async () => {
      const r = (await import("./m6-next-open-results.ts")).m6NextOpenResults;
      const pc = (x: number | null) => (x == null ? "–" : `${(x * 100).toFixed(1)}%`);
      const units = r.oneX.arms.map((a) => ({ label: `arm ${a.id} from the next open`, ok: readWord(a.verdict, "onHistory") === "PASS ON HISTORY", verdict: readWord(a.verdict, "onHistory") === "PASS ON HISTORY" ? "passed" : "did not pass" }));
      const arms = r.oneX.arms.map((a) => `arm ${a.id} ${pc(a.summary.flagged.jumpRate)} jumped 30% within 20 sessions of the next open against ${pc(r.oneX.base.whole.jumpRate)} for any cheap stock (${a.summary.flagged.n.toLocaleString("en-US")} flags)`).join("; ");
      return fromUnits(r.registerId, units.some((u) => u.ok), units, `Run once in GitHub Actions (run ${r.actionsRun}), today's listings only: ${arms}. Measured from the flag-day close (the original test): ${r.sameCloseOriginal.map((o) => `arm ${o.id} ${pc((o.first.jumps + o.second.jumps) / Math.max(1, o.first.n + o.second.n))}`).join(", ")}; the difference is the first gap, which a reader cannot get. ${(await import("./tests2/under10-traded.ts")).TRADED_NOTE}`);
    },
  },
  "2026-12-08-explosive4-implied-forward": { file: null, exportName: null, fields: [], name: "Whether stocks and coins whose chance is well above the options-implied one move big more often than implied (forward)", read: async () => ({ registerId: "2026-12-08-explosive4-implied-forward", verdict: "not yet run", said: "Written down in advance. Rows with an implied chance are written with the explosive4 record; judged at 300 graded rows with 60 plays over 40 sessions, or on 2027-12-31." }) },
  // "What to buy and bet on" (picks round, 2026-12-08): one forward test per section of the page, judged together.
  "2026-12-08-picks-bets-forward": { file: null, exportName: null, fields: [], name: "Whether each day's top ten bets on the What to buy and bet on page make money after fees", read: async () => ({ registerId: "2026-12-08-picks-bets-forward", verdict: "running", said: "A forward record that fills over time in the site's store: from 2026-12-10 the day's top ten bets (an outside reference that beats the price after the fee even at the near end of its range) are written down once a day and graded when the bets settle. Judged on 2027-06-30 with at least 200 graded first picks." }) },
  "2026-12-08-picks-movers-forward": { file: null, exportName: null, fields: [], name: "Whether the ten stocks listed as most likely to move big do so more often than the rest of the scored list", read: async () => ({ registerId: "2026-12-08-picks-movers-forward", verdict: "running", said: "A forward record that fills over time in the site's store: each session's ten highest big-move chances are written down and graded 10 sessions later from the big-move list's own stored outcome. Judged at 120 counted sessions or on 2027-12-31." }) },
  "2026-12-08-picks-coins-forward": { file: null, exportName: null, fields: [], name: "Whether the five coins listed as most likely to move big do so more often than the other scored coins", read: async () => ({ registerId: "2026-12-08-picks-coins-forward", verdict: "running", said: "A forward record that fills over time in the site's store: each day's five highest coin rankings are written down and graded 10 days later. The coin model did not pass on history; judged at 120 counted days or on 2027-12-31." }) },
  "2026-12-08-picks-stocks-monthly-forward": { file: null, exportName: null, fields: [], name: "Whether the picks engine's ten highest-scored stocks each month beat the average stock after a 0.30% cost", read: async () => ({ registerId: "2026-12-08-picks-stocks-monthly-forward", verdict: "running", said: "A forward record that fills over time in the site's store: each month-end's ten highest scores are written down and graded a month later from the picks engine's own stored returns. Judged at 24 counted months or on 2029-12-31." }) },
  "2026-12-08-bm-flags-crypto-forward": { file: null, exportName: null, fields: [], name: "Whether bets flagged as a mismatch earn more than zero after fees: Bitcoin and Ether price questions, against the options market's own odds", read: async () => ({ registerId: "2026-12-08-bm-flags-crypto-forward", verdict: "running", said: "A forward record that fills over time in the site's store: from 2026-12-09, each bet whose price sits outside the site's reference range by more than the fee plus 2 cents is written down once, before it settles, with the side the reference leans to, and graded when the bet settles. Judged once on 2027-06-30: the mean result per share after fees must be above zero by 2 standard errors clustered by close date, overall and in both halves, with at least 60 close dates per half and 300 graded flags. Until then a flag is a mismatch to watch, not a pick." }) },
  "2026-12-08-bm-flags-fed-forward": { file: null, exportName: null, fields: [], name: "Whether bets flagged as a mismatch earn more than zero after fees: Fed decision questions, against fed funds futures", read: async () => ({ registerId: "2026-12-08-bm-flags-fed-forward", verdict: "running", said: "A forward record that fills over time in the site's store: from 2026-12-09, each bet whose price sits outside the site's reference range by more than the fee plus 2 cents is written down once, before it settles, with the side the reference leans to, and graded when the bet settles. Judged once on 2027-06-30: the mean result per share after fees must be above zero by 2 standard errors clustered by close date, overall and in both halves, with at least 12 close dates per half and 60 graded flags. Until then a flag is a mismatch to watch, not a pick." }) },
  "2026-12-08-bm-flags-econ-forward": { file: null, exportName: null, fields: [], name: "Whether bets flagged as a mismatch earn more than zero after fees: CPI and PCE release questions, against the Cleveland Fed's running estimate", read: async () => ({ registerId: "2026-12-08-bm-flags-econ-forward", verdict: "running", said: "A forward record that fills over time in the site's store: from 2026-12-09, each bet whose price sits outside the site's reference range by more than the fee plus 2 cents is written down once, before it settles, with the side the reference leans to, and graded when the bet settles. Judged once on 2027-06-30: the mean result per share after fees must be above zero by 2 standard errors clustered by close date, overall and in both halves, with at least 18 close dates per half and 60 graded flags. Until then a flag is a mismatch to watch, not a pick." }) },
  "2026-12-08-bm-flags-weather-forward": { file: null, exportName: null, fields: [], name: "Whether bets flagged as a mismatch earn more than zero after fees: daily temperature questions, against the site's station-corrected forecast", read: async () => ({ registerId: "2026-12-08-bm-flags-weather-forward", verdict: "running", said: "A forward record that fills over time in the site's store: from 2026-12-09, each bet whose price sits outside the site's reference range by more than the fee plus 2 cents is written down once, before it settles, with the side the reference leans to, and graded when the bet settles. Judged once on 2027-06-30: the mean result per share after fees must be above zero by 2 standard errors clustered by close date, overall and in both halves, with at least 60 close dates per half and 300 graded flags. Until then a flag is a mismatch to watch, not a pick." }) },
  "2026-12-08-bm-flags-sports-forward": { file: null, exportName: null, fields: [], name: "Whether bets flagged as a mismatch earn more than zero after fees: game-winner questions, against sportsbook lines with the bookmaker's cut removed", read: async () => ({ registerId: "2026-12-08-bm-flags-sports-forward", verdict: "running", said: "A forward record that fills over time in the site's store: from 2026-12-09, each bet whose price sits outside the site's reference range by more than the fee plus 2 cents is written down once, before it settles, with the side the reference leans to, and graded when the bet settles. Judged once on 2027-06-30: the mean result per share after fees must be above zero by 2 standard errors clustered by close date, overall and in both halves, with at least 60 close dates per half and 300 graded flags. Until then a flag is a mismatch to watch, not a pick." }) },
  // Betsvalue 2026-12-08: two forward tests written down before any of their data existed. The bets tabs' event cards
  // read their running state from the database (src/lib/bet-value.server.ts); the ledger says "running" until judged.
  "2026-12-08-favourite-longshot-bands-forward": { file: null, exportName: null, fields: [], name: "Whether buying a side in some exchange, subject and price band at the ask pays after the fee (favourite-longshot lean, forward)", read: async () => ({ registerId: "2026-12-08-favourite-longshot-bands-forward", verdict: "running", said: "A forward record that fills over time in the site's store: the daily marks written from 2026-12-09, scored at settlement in 84 cells (exchange x subject x price band of the side bought) after the taker fee. Judged once on 2027-06-30; nothing has been judged yet." }) },
  "2026-12-08-late-favourite-drift-forward": { file: null, exportName: null, fields: [], name: "Whether the favourite's price rises over the last day by more than buying it 24 hours out and selling 1 to 4 hours out costs (forward)", read: async () => ({ registerId: "2026-12-08-late-favourite-drift-forward", verdict: "running", said: "A forward record that fills over time in the site's store: each bets run copies the stored quote 20 to 28 hours and 1 to 4 hours before each close (bet_late). Judged once on 2027-06-30; nothing has been judged yet." }) },
  // Betsmedia 2026-12-08: "What the media is saying" and "Market sentiment" on the event cards are context until this
  // forward record is judged (src/lib/bet-media/media.server.ts writes bet_media_marks once a day).
  "2026-12-08-bet-media-forward": { file: null, exportName: null, fields: [], name: "Whether headline tone, a coverage spike or the gap between coverage and price says anything about a bet's next move or outcome beyond its price, after fees", read: async () => ({ registerId: "2026-12-08-bet-media-forward", verdict: "running", said: "A forward record that fills over time in the site's store: once a day each event with relevant stored coverage is written down with its leading outcome's quote and the media reading of that moment, and scored on the next day's and week's prices and at settlement in eight cells. Judged once on 2027-06-30; nothing has been judged yet." }) },
  "2026-12-09-bet-media-forward-v2": { file: null, exportName: null, fields: [], name: "Whether headline tone, a coverage spike or the gap between coverage and price says anything about a bet's next move or outcome beyond its price, after fees (matcher version 2)", read: async () => ({ registerId: "2026-12-09-bet-media-forward-v2", verdict: "running", said: "The same record as 2026-12-08-bet-media-forward for the stricter matcher of 2026-12-09 (version 1 was right 6 times in 10 on a later day's cards; version 2's marks are kept apart). A forward record that fills over time in the site's store: once a day each event with relevant stored coverage is written down with its leading outcome's quote and the media reading of that moment, and scored on the next day's and week's prices and at settlement in eight cells. Judged once on 2027-06-30; nothing has been judged yet." }) },
  "2026-12-13-bet-media-forward-v3": { file: null, exportName: null, fields: [], name: "Whether headline tone, a coverage spike or the gap between coverage and price says anything about a bet's next move or outcome beyond its price, after fees (matcher version 3)", read: async () => ({ registerId: "2026-12-13-bet-media-forward-v3", verdict: "running", said: "The same record as 2026-12-09-bet-media-forward-v2 for matcher version 3 of 2026-12-13, which stops weather cards from taking a team or a player named after a city as that city's weather (version 2 was relevant on 271 of 300 pairs the live cards showed on 12 December, and wrong on all 13 weather pairs). Its marks are kept apart from version 2's. Judged once on 2027-06-30; nothing has been judged yet." }) },
  "2026-12-14-bet-media-forward-v4": { file: null, exportName: null, fields: [], name: "Whether headline tone, a coverage spike or the gap between coverage and price says anything about a bet's next move or outcome beyond its price, after fees (matcher version 4)", read: async () => ({ registerId: "2026-12-14-bet-media-forward-v4", verdict: "running", said: "The same record as 2026-12-13-bet-media-forward-v3 for matcher version 4 of 2026-12-14, which finds news for many more bets: games named by team nickname, season outcomes, conflicts between named countries, macro data releases, and a 30-day window for questions far from closing. Its marks are kept apart from version 3's. Judged once on 2027-06-30; nothing has been judged yet." }) },
  "2026-12-14-bet-media-forward-v5": { file: null, exportName: null, fields: [], name: "Whether headline tone, a coverage spike or the gap between coverage and price says anything about a bet's next move or outcome beyond its price, after fees (matcher version 5)", read: async () => ({ registerId: "2026-12-14-bet-media-forward-v5", verdict: "running", said: "The same record as 2026-12-14-bet-media-forward-v4 for matcher version 5 of 2026-12-14, written from the wrong stories found on the most traded cards: another competition's story (the NBA Cup on the NBA title), a relegation fight on a title question, another name ending in the same word (Wake Forest), a team named for the weather, coin amounts read as prices, and week-old price stories on one-day questions are no longer shown. Its marks are kept apart from version 4's. Judged once on 2027-06-30; nothing has been judged yet." }) },
  // sentiment4 2026-12-14: the bet stance model and the mood's forward record (src/lib/sentiment4/).
  "2026-12-14-sentiment4-bet-stance-model": { file: null, exportName: null, fields: [], name: "Whether an open language model reads a headline's stance toward a bet's Yes at least as well as the rule reader (held-out and fresh labelled sets)", read: async () => ({ registerId: "2026-12-14-sentiment4-bet-stance-model", verdict: "did not pass", said: "Run once on 2026-12-14 (Actions run 49222781279). Chosen on the dev half: deberta-v3-base-zeroshot-v2.0 (MIT) with the rule reader first. Holdout (221 pairs): accuracy 0.891 against the rules' 0.900, yes precision 0.706 (bar 0.80), no precision 0.867. The bars were not met, so the cards keep the rule reader; the model's scores are kept as a shadow record. Alone, no candidate came near the rules (holdout accuracy 0.67 to 0.77 against 0.674 for always neutral). Figures: research/sentiment4-data/stance-check-1.json." }) },
  "2026-12-14-sentiment4-bet-leadlag": { file: null, exportName: null, fields: [], name: "Whether a bet's coverage mood or buzz moves ahead of its price, after fees (forward)", read: async () => ({ registerId: "2026-12-14-sentiment4-bet-leadlag", verdict: "running", said: "Forward record bet_mood_marks, one mark per event, outcome and day from 2026-12-15; stories count from when this site first saw them, prices only after the mark. Judged once on 2027-06-30; nothing judged yet." }) },
  "2026-12-14-sentiment4-bet-gap": { file: null, exportName: null, fields: [], name: "Whether a gap between coverage mood and price predicts the next move or the settlement better than the price alone, after fees (forward)", read: async () => ({ registerId: "2026-12-14-sentiment4-bet-gap", verdict: "running", said: "Same forward record as the lead-lag entry; four cells (24 h, 7 d, to settlement, Brier against the price). Judged once on 2027-06-30; nothing judged yet." }) },
  "2026-12-14-sentiment4-mood-calibration": { file: null, exportName: null, fields: [], name: "Whether coverage that 'leans toward' an outcome settles Yes more often than its price said (forward)", read: async () => ({ registerId: "2026-12-14-sentiment4-mood-calibration", verdict: "running", said: "Display check on the same marks with a settlement; judged once on 2027-06-30; nothing judged yet." }) },
  "2026-12-14-sentiment4-asset-stance-model": { file: null, exportName: null, fields: [], name: "Whether an open language model (FinBERT-type or NLI) reads a headline's stance toward a stock, coin or commodity better than the rules", read: async () => ({ registerId: "2026-12-14-sentiment4-asset-stance-model", verdict: "did not pass", said: "Run 49227982360 (2026-12-14): chosen on dev, DeBERTa-v3-large NLI aimed at the asset, rules-first, tau 0.9: holdout 0.850 (186), fresh 0.678 (59) with 0 wrong-way, under the bars (fresh 0.745, holdout 0.70 met). Rules: fresh 0.695. Best licensed FinBERT-type (distilroberta, Apache-2.0): holdout 0.758, fresh 0.695, 6 wrong-way on holdout. ProsusAI/finbert (CC BY-NC-SA) and finbert-tone (no licence) excluded. Asset pages keep the rule reader." }) },
  "2026-12-14-sentiment4-asset-ic": { file: null, exportName: null, fields: [], name: "Whether news mood, new-story stance or buzz ranks the next 5 and 20 sessions of stock returns (information coefficient, after costs)", read: async () => ({ registerId: "2026-12-14-sentiment4-asset-ic", verdict: "running", said: "Registered 2026-12-14 on sentiment3's point-in-time daily records; judged once on 2027-06-30; monthly re-check kept." }) },
  "2026-12-14-sentiment4-event-study": { file: null, exportName: null, fields: [], name: "Whether stocks move the way the headline says after ratings, guidance, legal, FDA and contract news (event study, after costs)", read: async () => ({ registerId: "2026-12-14-sentiment4-event-study", verdict: "running", said: "Forward from 2026-12-15; events written once a session; judged once on 2027-06-30." }) },
  // formulas1 (2026-12-21): the event session from the real NYSE close (half days, daylight saving), as the entry says; before any outcome was read.
  "2026-12-21-formulas1-sentiment4-session-close": { ...notYetRun("2026-12-21-formulas1-sentiment4-session-close"), name: "The news event study puts an item on the first session whose real close (16:00 New York, 13:00 on a half day) is after it (amendment)" },
  "2026-12-14-bet-media-forward-v6": { file: null, exportName: null, fields: [], name: "Whether headline tone, a coverage spike or the gap between coverage and price says anything about a bet's next move or outcome beyond its price, after fees (matcher version 6)", read: async () => ({ registerId: "2026-12-14-bet-media-forward-v6", verdict: "running", said: "The same record as 2026-12-14-bet-media-forward-v5 for matcher version 6 of 2026-12-14 (betsnext): a season story naming another sport (volleyball on the college basketball title), an award push or a 'called out by' story on a title question, an unnamed Cup final on a league title, and a school's students are no longer shown; country-leader questions and rate decisions more than 35 days out now read stories. Its marks are kept apart from version 5's. Judged once on 2027-06-30; nothing has been judged yet." }) },
  "2026-12-14-weather-correction-cli-forward": { file: null, exportName: null, fields: [], name: "Whether the Weather page's station correction, now read from the Weather Service climate-report store, beats the uncorrected forecast on log loss (forward)", read: async () => ({ registerId: "2026-12-14-weather-correction-cli-forward", verdict: "running", said: "Registered 2026-12-14 with the weather switch, before any row carried the uncorrected chance: the crowd step's Weather rows from 2026-12-15 keep both the corrected and the uncorrected chance; judged once on 2027-04-07 at 300 station-days over 45 days or more. The 2026-12-02 correction's pass stands for its own source and shape only." }) },
  "2026-12-14-cross-venue-match-precision": { file: null, exportName: null, fields: [], name: "Whether a Kalshi bet and a Polymarket bet the site pairs word for word settle the same way (precision of the match, at least 95% of 100 drawn pairs)", read: async () => ({ registerId: "2026-12-14-cross-venue-match-precision", verdict: "running", said: "Registered 2026-12-14 (betsnext) before any pair was drawn or labelled: 100 pairs drawn once by a seeded shuffle, each labelled same, different or unclear from both exchanges' rules before either price is read. Nothing has been drawn or labelled yet." }) },
  // filings (2026-12-14): what the companies' own filings say, tested before anything is shown as a lean (research/filings-plan.md).
  "2026-12-14-filings-a1-lazy-prices-daily": { ...notYetRun("2026-12-14-filings-a1-lazy-prices-daily"), name: "Whether companies whose 10-K or 10-Q barely changed from a year earlier beat those whose filing changed most (2021-2026, 20 sessions)" },
  "2026-12-14-filings-a2-lazy-prices-long": { ...notYetRun("2026-12-14-filings-a2-lazy-prices-long"), name: "Whether companies whose 10-K barely changed beat those whose 10-K changed most, month by month, 2002-2026" },
  "2026-12-14-filings-b1-event-flags": { ...notYetRun("2026-12-14-filings-b1-event-flags"), name: "Whether a new going-concern doubt, material weakness, restatement, late filing or auditor resignation is followed by weaker returns (60 sessions)" },
  "2026-12-14-filings-b2-guidance": { ...notYetRun("2026-12-14-filings-b2-guidance"), name: "Whether stocks do better after a results release that raises guidance than after one that cuts or withdraws it (20 sessions)" },
  "2026-12-14-filings-c1-fundamental-sorts": { ...notYetRun("2026-12-14-filings-c1-fundamental-sorts"), name: "Whether share issuance, accruals, gross profitability, asset growth, earnings surprise or the F-score from filed figures rank next month's returns" },
  "2026-12-14-filings-d1-forward": { file: null, exportName: null, fields: [], name: "Whether the filing readings keep their direction on months after they were written down (forward)", read: async () => ({ registerId: "2026-12-14-filings-d1-forward", verdict: "running", said: "Registered 2026-12-14 before any reading was recorded; one row a session per company with a reading; judged once on 2027-12-31; nothing judged yet." }) },
  "2026-12-30-earn-filings-readings-forward-right-clock": { file: null, exportName: null, fields: [], name: "The filing readings on later months, once more, with each filing's time read right (forward)", read: async () => ({ registerId: "2026-12-30-earn-filings-readings-forward-right-clock", verdict: "running", said: "Registered 2026-12-30 before any reading was recorded. The same rules as the test that began on 2026-12-14, but a paper from before the open counts from that morning. First day 2026-12-31; judged once on 2028-01-18; nothing judged yet." }) },
  "2026-12-14-filings-d1-forward-rows-addendum": { file: null, exportName: null, fields: [], name: "Addendum: the filings forward record writes a row at each month end and on each event's entry session", read: async () => ({ registerId: "2026-12-14-filings-d1-forward-rows-addendum", verdict: "descriptive record", said: "An addendum, written down before any row: monthly readings at month end, event readings on their entry session, no row otherwise. No verdict of its own." }) },
  "2026-12-14-filings-size-addendum": { file: null, exportName: null, fields: [], name: "Addendum: how the filings tests size a company when the price store's closes are split-adjusted", read: async () => ({ registerId: "2026-12-14-filings-size-addendum", verdict: "descriptive record", said: "An addendum, written down before any outcome: market value = adjusted close x filed shares x the splits detected later in the filed share counts. No verdict of its own." }) },
  // owneryes (2026-12-14): the owner's yes to the Loughran-McDonald word lists (fetched in Actions, never committed).
  "2026-12-14-filings-f1-tone": { ...notYetRun("2026-12-14-filings-f1-tone"), name: "Whether a rise in a filing's negative words, or a results release more upbeat than its numbers, is followed by weaker returns (20 and 60 sessions)" },
  "2026-12-14-filings-e1-composite-candidate": { file: null, exportName: null, fields: [], name: "Addendum: only filing readings that pass are offered to the models6 composite, as one equal-weight predictor", read: async () => ({ registerId: "2026-12-14-filings-e1-composite-candidate", verdict: "descriptive record", said: "An addendum, written down before any outcome: passed filing readings only, equal weights and registered signs, judged under models6's own entry. No verdict of its own." }) },
  // Small-company deals (smalldeals-4, 2026-12-14): strategic vs financing deals in the $0.01-$5 band, forward only; judged once by
  // /api/jobs?mode=smalldeals-judge (kv smalldeals-forward-verdict). "running" here until that verdict is read into a results file.
  "2026-12-14-smalldeals-firm-machine-labels": { file: null, exportName: null, fields: [], name: "Addendum: the deals' firm reading may be earned on machine-made labels (source machine), hand labels winning", read: async () => ({ registerId: "2026-12-14-smalldeals-firm-machine-labels", verdict: "descriptive record", said: "An addendum, written down before any machine label: from the day machine labels are first stored, the strategic arm's firm gate counts hand and machine labels together, each marked by source. No verdict of its own." }) },
  "2026-12-14-smalldeals-keyword-discovery": { file: null, exportName: null, fields: [], name: "Addendum: the deal reader also reads band filings found by a deal phrase (strategic investment, partnership, joint venture ...), each marked found by keyword", read: async () => ({ registerId: "2026-12-14-smalldeals-keyword-discovery", verdict: "descriptive record", said: "An addendum, written down before any keyword search: filings the SEC's full-text search finds for ten deal phrases join what the deal reader reads, each stored as found by keyword so the forward test can also be read without them. No verdict of its own." }) },
  // media5 2026-12-14: whether the News and sentiment block's lean matches the next move (markets next session, bets 24 hours).
  "2026-12-14-media5-lean-next-move": { file: null, exportName: null, fields: [], name: "Whether the news lean on a page matches the next move (next session for stocks, coins, futures and currencies; 24 hours for bets)", read: async () => ({ registerId: "2026-12-14-media5-lean-next-move", verdict: "running", said: "Registered 2026-12-14 before any next-move row was read, on sentiment3's daily records and the bet mood marks. Judged once on 2027-03-31; until a cell passes, the lean is context, not tested." }) },
  "2026-12-14-media6-scorer": { file: null, exportName: null, fields: [], name: "Whether a reader aimed at the part of a headline about the asset (a Loughran-McDonald word-list reader or a licensed FinBERT-type model) reads its stance better than the rules, on newly labelled headlines", read: async () => ({ registerId: "2026-12-14-media6-scorer", verdict: "did not pass", said: "Run once on 2026-12-14 (media6-eval workflow, run 49370989956) on 323 newly hand-labelled headlines: the reader chosen on the development set (the rules on the asset's part of the headline) scored macro-F1 0.589 against the rules' 0.598, short of the 0.628 needed; the best word-list reader 0.614 and the best model reader 0.528. The rules are kept. Stored in research/media6-data/scorer-check-1.json." }) },
  // media7 (2026-12-20): the run-up into a company's stated FDA decision date, written down before any row or close.
  "2026-12-22-sentiment5-btc-fund-flows-history": {
    file: "src/lib/sentiment5/flows-results.ts",
    exportName: "flowsResults",
    name: "Whether money going into the US spot bitcoin funds over five sessions, as a share of their assets, ranks bitcoin's next 5 and 20 days after costs",
    fields: ["registerId", "status", "headline"],
    read: async () => {
      const r = (await import("./sentiment5/flows-results.ts")).flowsResults;
      if (r.status !== "scored" || !r.verdict) return { registerId: r.registerId, verdict: "not yet run", said: `${r.headline} Until it is scored, the fund-flow figures on the Crypto tab are context, not a tested signal.` };
      if (r.verdict === "passed in part") return fromUnits(r.registerId, true, r.cells.map((c) => ({ label: `bitcoin's next ${c.h} days`, ok: c.verdict === "PASS", verdict: c.verdict === "PASS" ? "passed" : c.verdict === "NO EDGE" ? "did not pass" : "too few to tell" })), r.headline);
      return { registerId: r.registerId, verdict: r.verdict, said: r.headline };
    },
  },
  "2026-12-22-sentiment5-inputs-fresh-and-matched": { file: null, exportName: null, fields: [], name: "Amendment: the largest stocks' company headlines are re-read when a day old, class shares' headlines reach their pages, and Best bets' news-and-price reason skips a media reading over 2 hours old", read: async () => ({ registerId: "2026-12-22-sentiment5-inputs-fresh-and-matched", verdict: "running", said: "From its deploy: the collector re-reads the company headline feed of the 300 largest stocks when the stored read is over a day old (after the options lists, inside the same caps); a dotted class-share ticker in a headline (BRK.B) is stored as the site writes it (BRK-B); and the divergence reason of Best bets treats a question's media reading over 2 hours old as no reading. No row written before is changed; no pass rule changes." }) },
  "2026-12-22-sentiment6-matching-and-asof": { file: null, exportName: null, fields: [], name: "Amendment: commodity and currency headlines matched by rules checked on a hand-labelled corpus, fund pages read as their holding, and undated stories never set a score's as-of time", read: async () => ({ registerId: "2026-12-22-sentiment6-matching-and-asof", verdict: "running", said: "From its deploy: the matching rules for futures, indexes, currencies and rates are version 2 only if they meet the bar written down before they were measured (held-out precision at least 0.85 and 0.10 over version 1, recall within 0.05); a fund holding one commodity, currency, Treasuries or US stocks is read on its page as that market; a story with no publish time never sets a score's as-of time; the News tab board and the top coins' tapes are kept by the collector. Stocks' and coins' matching, the score arithmetic and every pass rule are unchanged; no row written before is changed." }) },
  "2026-12-22-sentiment7-corpus-pool-widened": { file: null, exportName: null, fields: [], name: "Amendment: the fresh matching corpus also draws from a read-only list of each market's stored headlines, because the market pages list only the newest 60", read: async () => ({ registerId: "2026-12-22-sentiment7-corpus-pool-widened", verdict: "running", said: "From its deploy: /api/sentiment3?part=corpus lists a market's stored headlines with no matching fields, so the corpus of at least 600 headlines can be drawn; the draw, the held-out third, the labels and the bar are unchanged. Matching version 3 is measured once on that corpus; until then commodities, currencies, indexes and rates show no news tone." }) },
  "2026-12-22-sentiment7-no-lean-and-v3": { file: null, exportName: null, fields: [], name: "Amendment: a market whose headline matching is right under 80% of the time shows no news tone at all, and a third version of the commodity and currency matcher is measured once on a fresh hand-labelled corpus", read: async () => ({ registerId: "2026-12-22-sentiment7-no-lean-and-v3", verdict: "running", said: "From its deploy: a kind of asset whose 'about this asset' matching is right under 80% of the time on hand-labelled headlines (or has no clean check) shows no score, lean, counts by lean, move or stance chip, only the stories and one sentence saying why; matching version 3 ships only if it meets the bar written down before it was measured (held-out precision at least 0.85 and 0.10 over version 1, recall within 0.05); each other reading on a page is said to agree or disagree with the media score, never averaged. Records, the score arithmetic and every pass rule are unchanged." }) },
  "2026-12-22-sentiment7-live-record": { file: null, exportName: null, fields: [], name: "Whether the news tone a market page shows points the way the asset goes over the next 5 sessions, after costs, in each kind of asset (forward)", read: async () => ({ registerId: "2026-12-22-sentiment7-live-record", verdict: "running", said: "Registered 2026-12-22 before the recorder existed; one record a session from 2026-12-28 (estimates kind sentiment7-live, its own job), what each page shows: shown, hidden by the no-lean rule, not worded, stale or no score. First grades from the 2027-01-05 close; judged once on 2027-06-30. Expected answer: no edge." }) },
  "2026-12-22-sentiment7-event-score-change": { file: null, exportName: null, fields: [], name: "How much a stock's media score moves across earnings, guidance, ratings, legal, FDA, contract news and 8-K filings (descriptive, stored history)", read: async () => ({ registerId: "2026-12-22-sentiment7-event-score-change", verdict: "not yet run", said: "Registered 2026-12-22 before any read. Read once from the stored daily records by /api/sentiment3?part=events after deploy; described in research/sentiment7/audit.md. No pass or fail." }) },
  "2026-12-22-sentiment7-bet-stance-lead-or-follow": { file: null, exportName: null, fields: [], name: "Whether a bet story's stance agrees with the price move before the site saw it or the move after (descriptive, stored rows)", read: async () => ({ registerId: "2026-12-22-sentiment7-bet-stance-lead-or-follow", verdict: "descriptive record" as const, said: "Read once on 2026-12-23. In the 24 hours after the site first saw a story, a Kalshi price moved the way the story leaned 58.7% of the time (752 stories, 54.8 to 62.5%); on Polymarket 53.9%, not apart from chance. No fee is taken and part of the move may have come before the story. No pass or fail." }) },
  "2026-12-20-media7-pdufa-runup-forward": { file: null, exportName: null, fields: [], name: "Whether stocks drift up against SPY, after costs, from the first session after their company states a PDUFA date to the session before it (forward)", read: async () => ({ registerId: "2026-12-20-media7-pdufa-runup-forward", verdict: "running", said: "Registered 2026-12-20 before the recorder existed; rows from the first Catalysts calendar build after it (estimates kind m7-pdufa). Judged once at 60 graded events or on 2027-12-31; until then the FDA decision rows on Catalysts are dates, not a tested signal." }) },
  "2026-12-20-media7-scorer-v4": { file: null, exportName: null, fields: [], name: "Whether the headline rules v4 (aimed at the rules' worst miss: a real lean read as neutral) read a headline's stance toward its asset better than the rules v3, on newly labelled headlines", read: async () => ({ registerId: "2026-12-20-media7-scorer-v4", verdict: "passed", said: "Run once on 2026-12-20 (scripts/media7-scorer.mjs) on 289 headlines labelled by hand before either reader ran: macro-F1 0.549 against the rules v3's 0.496 (0.526 needed), wrong-way calls 5 against 5 (cap 8); McNemar p 0.09. The gain is in stocks (0.48 to 0.60); coins, commodities and currencies read the same. The News and sentiment block now reads v4; stocks' media lean is worded again (right on 74% of 193 stocks' headlines, 24 of 33 lean calls). The forward records keep v3. Stored in research/media7-data/scorer-v4-1.json." }) },
  "2026-12-14-media6-entity-features-forward": { file: null, exportName: null, fields: [], name: "Whether a stock's media6 news surprise, change, level or buzz, known before the open, ranks its next 5 sessions against SPY", read: async () => ({ registerId: "2026-12-14-media6-entity-features-forward", verdict: "running", said: "Registered 2026-12-14 before any feature row existed; rows from 2026-12-15. Judged once on 2027-06-30; until a cell passes, the score is context, not tested." }) },
  // value1 (2026-12-14): the Undervalued list's value score, written down before any score or outcome; monthly cohorts from the first month the recorder is live.
  "2026-12-14-value1-value-score-forward": { file: null, exportName: null, fields: [], name: "Whether the top fifth of the Undervalued list beats SPY and its own sector fund over 63 sessions after costs, and whether its value-trap label picks the cheap stocks that trail", read: async () => ({ registerId: "2026-12-14-value1-value-score-forward", verdict: "running", said: "A forward record that fills over time in the database: the whole ranked list is written once a month from the first month the recorder is live, and graded from stored closes 63 sessions later against SPY and each stock's sector fund. Judged on 2028-06-30 or at 18 closed cohorts; until then every value score says not tested yet. December 2026's list is marked: it was formed before the share-count fix, so every result is also shown without it and with its names formed on a wrong share count dropped (2026-12-20-value1-value-score-forward-december-marks; described, never judged)." }) },
  "2026-12-20-value1-value-score-forward-december-marks": { file: null, exportName: null, fields: [], name: "December 2026's Undervalued list, formed before the share-count fix: every result also without it, and with its names formed on a wrong share count dropped (described, never judged)", read: async () => ({ registerId: "2026-12-20-value1-value-score-forward-december-marks", verdict: "running", said: "Part of the Undervalued forward test. The names of the December 2026 list whose market value differs by more than 10% from the value on the share count the fixed code gives are marked once by the grader; each cell is also reported without December and with those names dropped. Described only; the test is judged exactly as first registered." }) },
  "2026-12-20-value1-value-score-forward-common-shares-only": { file: null, exportName: null, fields: [], name: "The Undervalued list from January 2027 on: preferred shares, warrants, units, rights and notes left out (they cannot be valued on the common's filings)", read: async () => ({ registerId: "2026-12-20-value1-value-score-forward-common-shares-only", verdict: "running", said: "Part of the Undervalued forward test. From the first monthly record after 2026-12-20, listings the exchanges' symbol file marks as preferred shares, warrants, units, rights or notes are left out of the list with why; records already written are graded as recorded. The test is judged exactly as first registered." }) },
  // tabs20 item 3: a data rule (descriptive), applied to the export (body version 4) and the Screener's Marketstack merge.
  "2026-12-21-tabs20-history-price-screen": { file: null, exportName: null, fields: [], name: "The stored price history's screen: a split applied twice multiplied back; placeholder closes, share-basis steps and steps onto no volume left out (a data rule, not a test)", read: async () => ({ registerId: "2026-12-21-tabs20-history-price-screen", verdict: "descriptive record", said: "The screen put back closes where a split had been applied twice and left out placeholder closes, share-basis steps and steps onto no volume. Extreme 20-session moves became fewer. How many is not published, because the data provider's agreement does not allow publishing tests of its service. Many of the moves left are real. No registered verdict was re-scored." }) },
  // pipeline7 (2026-12-21): the scan store and the long store written by session, the official close winning, gaps and splits filled.
  "2026-12-21-pipeline7-scan-store-by-session": { file: null, exportName: null, fields: [], name: "The stored daily closes and scan rows from 2026-12-21 on: measured by session, the official close kept, missing sessions and splits filled (amendment)", read: async () => ({ registerId: "2026-12-21-pipeline7-scan-store-by-session", verdict: "running", said: "Part of every registered test that reads the site's stored daily closes. The nightly scan kept some closes read before the official one and measured some days over a missing session; both are corrected, and missing sessions and splits are filled from closes and split lists already stored. Grades already recorded stay as recorded; each test also reports its result without the corrected rows (described only) and is judged exactly as first registered." }) },
  "2026-12-21-pipeline7-screener-newest-read": { file: null, exportName: null, fields: [], name: "Screener rows from 2026-12-21 on: measured from the newest stored read of the session's close (amendment)", read: async () => ({ registerId: "2026-12-21-pipeline7-screener-newest-read", verdict: "running", said: "Part of the Screener's three forward records. About 2% of the Screener's rows, mostly OTC and foreign listings, were measured from an earlier read of the session's close than the newest one stored; they now use the newest. Picks already recorded stay as recorded, and each record is judged exactly as first registered." }) },
  "2026-12-21-pipeline7-split-basis-nearer": { file: null, exportName: null, fields: [], name: "Stored splits: applied only when the stored prices clearly still sit on the old share count (amendment)", read: async () => ({ registerId: "2026-12-21-pipeline7-split-basis-nearer", verdict: "running", said: "Part of the tests that read the stored daily closes. A trial run that wrote nothing showed the split repair would have adjusted about a dozen stocks a second time. A split is now applied only when the stored jump is clearly the split's size, and left alone when it could be read either way. Each test is judged exactly as first registered." }) },
  "2026-12-21-pipeline8-early-read-second-source": { file: null, exportName: null, fields: [], name: "Scan rows more than 2% from the official close: corrected only where Marketstack holds the same official close (amendment)", read: async () => ({ registerId: "2026-12-21-pipeline8-early-read-second-source", verdict: "running", said: "Part of the tests that read the stored daily closes. Nine scan rows from late November and early December still hold a price read before the close. Four are corrected because a second stored source holds the same official close; the other five cannot be settled this way and stay as they were. Each test is judged exactly as first registered." }) },
  "2026-12-21-pipeline9-previous-session-close": { file: null, exportName: null, fields: [], name: "The day change from 2026-12-21 on: measured from the session before, never from an older close (amendment)", read: async () => ({ registerId: "2026-12-21-pipeline9-previous-session-close", verdict: "running", said: "Part of the Explosive board's forward test, of the tests that read that board's rows, and of the Screener's three forward records. When the price source left out the session before, the day change was a two-session move. It is now measured from the site's own stored close of that session, or left empty with the reason. Records already written stay as written, and each test is judged exactly as first registered." }) },
  "2026-12-21-pipeline9-holes-and-repeats": { file: null, exportName: null, fields: [], name: "Missing closes filled and repeated dividends counted once, from 2026-12-21 on (amendment)", read: async () => ({ registerId: "2026-12-21-pipeline9-holes-and-repeats", verdict: "running", said: "Part of the Screener's three forward records and of the two dividend records. A session missing from a stock's stored closes is filled from the site's own daily closes, and a dividend that Yahoo lists on two sessions in a row is counted once. Records already written stay as written, and each test is judged exactly as first registered." }) },
  "2026-12-21-pipeline10-dropped-days": { file: null, exportName: null, fields: [], name: "Sessions the price source leaves out are filled from the site's own stored closes, from 2026-12-21 on (amendment)", read: async () => ({ registerId: "2026-12-21-pipeline10-dropped-days", verdict: "running", said: "Part of the forward tests that are measured or graded on daily closes. The price source leaves out a day when its close sits exactly on the line between the closes beside it, so a 5-session result could be taken a session late. Such a day is now filled from the site's own stored close, or stays missing. Records already written and graded stay as they are, and each test is judged exactly as first registered." }) },
  "2026-12-21-pipeline11-share-basis": { file: null, exportName: null, fields: [], name: "Stored closes kept on one share basis across splits, from 2026-12-21 on (amendment)", read: async () => ({ registerId: "2026-12-21-pipeline11-share-basis", verdict: "running", said: "Part of the forward tests that read the stored daily closes. A row beside a split, a missing day before a split and a yearly stock dividend are put on the same share basis as the rows around them, and a large one-day move that a second price source also shows is read as a real move. Records already written and graded stay as they are, and each test is judged exactly as first registered." }) },
  "2026-12-22-pipeline12-same-day-shares": { file: null, exportName: null, fields: [], name: "A market value on the share count of the price's own day, from 2026-12-22 on (amendment)", read: async () => ({ registerId: "2026-12-22-pipeline12-same-day-shares", verdict: "running", said: "Part of the forward tests that read the Undervalued list. A filed share count is brought to the price's day through real splits only; a spin-off or stock dividend listed as a split after the count's date leaves the stock without a market value until its next filing. Records already written and graded stay as they are, and each test is judged exactly as first registered." }) },
  "2026-12-21-bets11-nfl-exchange-closing-line": { file: null, exportName: null, fields: [], name: "Whether the NFL game model's and the market-anchored chance's leans away from the Kalshi and Polymarket prices are followed by those exchanges' own prices moving their way by kickoff", read: async () => ({ registerId: "2026-12-21-bets11-nfl-exchange-closing-line", verdict: "running", said: "A second closing line for the NFL forward figures, from prices the site already stores: when a figure leans at least a point away from an exchange's price written in its row, how far that exchange then moves its way by its last stored quote before kickoff. Four readings (two figures, two exchanges), judged once on 2028-01-10 (at least 150 leaned games over 12 weeks, mean above 0 at t 2.24 or more, with a shuffled-side placebo). Shown nowhere on the page; no closing-line value is the expected result." }) },
  "2026-12-21-bets11-mark-fill-floored-read": { file: null, exportName: null, fields: [], name: "The mark-fill study read again with an honest error where every market in a band settled the same way", read: async () => ({ registerId: "2026-12-21-bets11-mark-fill-floored-read", verdict: "descriptive record", said: "learn7's paper fills of resting quotes at the mark, read again with one change: where every market in a price band settled the same way, the error includes the coin-flip spread at the price paid. A band clears only when learn7's fixed counts hold and its t is at least 2; then a forward test may be registered, with no orders. learn7's own entry is unchanged. Read 2026-12-21: 3,989 paper fills, 1,222 settled. No band clears on 60 fills in 15 markets with t of 2 or more (the highest such t is 1.4), so no forward test of quotes at the mark is registered (research/bets11/mark-fill-floored.json)." }) },
  "2026-12-20-lists1-scan-lists-common-shares-only": { file: null, exportName: null, fields: [], name: "The scan lists from 2026-12-20 on: preferred shares and notes left out of the $1B+ list and the cheap list (owner: \"Yes, amend and drop\")", read: async () => ({ registerId: "2026-12-20-lists1-scan-lists-common-shares-only", verdict: "running", said: "Part of 51 registered tests that read the two scan lists. 22 listings (12 symbols: six notes and six preferreds) were dropped from them on 2026-12-20; grades already recorded stay as recorded, each test also reports its result with and without those names (described only), and each is judged exactly as first registered." }) },
  "2026-12-14-smalldeals-forward": { file: null, exportName: null, fields: [], name: "Whether strategic deals in $0.01-$5 stocks are followed by better returns than financing deals (20, 60 and 120 sessions, forward)", read: async () => ({ registerId: "2026-12-14-smalldeals-forward", verdict: "running", said: "Registered 2026-12-14 before any entry was written; deals accepted from 2026-12-15 enter at the first close after acceptance; judged once when 60 strategic and 60 financing entries are graded at 120 sessions, or on 2027-12-31; nothing judged yet." }) },
  // Revgrowth 2026-12-08: "will revenue growth continue?". Four history tests scored on the deployed server (revgrowth-history.server.ts) from the
  // SEC's Financial Statement Data Sets (scripts/backtest-revgrowth.mjs); "not yet run" until that run writes the file.
  "2026-12-08-revgrowth-a-keeps-growing-history": revgrowthEntry("2026-12-08-revgrowth-a-keeps-growing-history", "revgrowthA", "Whether a company's revenue keeps growing next quarter (against the base rate, persistence and a fade)"),
  "2026-12-08-revgrowth-b-keeps-pace-history": revgrowthEntry("2026-12-08-revgrowth-b-keeps-pace-history", "revgrowthB", "Whether a growing company keeps at least half its growth rate next quarter"),
  "2026-12-08-revgrowth-c-next-quarter-range-history": revgrowthEntry("2026-12-08-revgrowth-c-next-quarter-range-history", "revgrowthC", "Whether next quarter's revenue growth falls in the 80% range given"),
  "2026-12-08-revgrowth-d-year-ahead-history": revgrowthEntry("2026-12-08-revgrowth-d-year-ahead-history", "revgrowthD", "Whether revenue is higher a year on"),
  "2026-12-08-revgrowth-extras-history": { file: null, exportName: null, fields: [], name: "Whether deferred revenue, working capital, margin, funding or industry growth add to the revenue-growth estimate", read: async () => ({ registerId: "2026-12-08-revgrowth-extras-history", verdict: "not yet run", said: "Written down in advance; not yet run. The history run on the deployed server keeps the revenue figures only, so the five groups need their own pass over the same SEC files after the core model is scored." }) },
  "2026-12-08-revgrowth-forward": { file: null, exportName: null, fields: [], name: "Whether the growth cards' revenue-continuation chances are right about as often as they say (forward)", read: async () => ({ registerId: "2026-12-08-revgrowth-forward", verdict: "not yet run", said: "Written down in advance. A row is written per company and reported quarter once a scored model exists, and graded at the company's next report; judged at 400 graded rows over 4 months, or on 2027-12-31." }) },
  // Bets, outside view (betsmedia3, 2026-12-12): whether the weighted consensus of same-question outside sources says anything the price does not.
  "2026-12-12-bet-outside-view-forward": { file: null, exportName: null, fields: [], name: "Whether the outside view on a Kalshi or Polymarket card (the weighted consensus of other venues and references that price the same question) forecasts the outcome better than the price, alone or blended with it, and whether a gap larger than fees and the sources' own spread makes money to settlement", read: async () => ({ registerId: "2026-12-12-bet-outside-view-forward", verdict: "running", said: "A forward record that fills over time in the site's store: once a day each event that an outside source prices as the same question is written down with its focus outcome's price, bid and ask, the outside view of that moment, the gap and the card's wording, and graded when the bet settles in three cells (outside view against price, a half-and-half blend against price, and taking the side of a leaning gap after fees). Weights and wording rules were fixed before any outcome was read. Judged once on 2027-06-30; nothing has been judged yet, and every gap on the cards says untested until then." }) },
  "2026-12-12-bet-outside-view-history": { file: null, exportName: null, fields: [], name: "Whether the outside view rebuilt from rows the site stored at the time (family references and PredictIt, beside the exchange's quote, 2 to 13 December 2026) forecast the outcome better than the price, alone or blended, and whether a gap larger than fees and spread made money to settlement", read: async () => ({ registerId: "2026-12-12-bet-outside-view-history", verdict: "running", said: "A one-off look back at outside readings already stored with the exchange's bid and ask at the time (bet_refs from 8 December, PredictIt in outside_marks from 2 December, up to 13 December), scored by the same three cells as the forward record once those bets have settled. Judged once on or after 2026-12-31; the number of usable events was not known when it was registered, and too few to tell is the likely verdict." }) },
  "2026-12-13-datafound-j1-filing-reaction": { file: null, exportName: null, fields: [], name: "Whether a results filing's stored acceptance time places it on the session that moved", read: async () => ({ registerId: "2026-12-13-datafound-j1-filing-reaction", verdict: "running", said: "A data-alignment check, not a trading test: it is scored on the deployed server from the stored SEC filings and daily closes once enough results filings are stored. Not scored yet. Its rows were placed with the SEC's time read 4 to 5 hours late, so no study may read them; the same check on the right time is 2026-12-30-earn6-filing-reaction-right-clock." }) },
  "2026-12-13-datafound-j5-halts-descriptive": { file: null, exportName: null, fields: [], name: "What followed past trading halts, by halt group (a description, not a test)", read: async () => ({ registerId: "2026-12-13-datafound-j5-halts-descriptive", verdict: "running", said: "A description only, with no pass rule: halts are stored from 2026-12-02 on, and the counts are filled in on the deployed server. It cannot pass or fail and is not evidence that a halt predicts anything." }) },
  "2026-12-12-bestbets-lockin-forward": { file: null, exportName: null, fields: [], name: "Whether rows the Best bets list calls a true lock-in pay at least $1 at settlement", read: async () => ({ registerId: "2026-12-12-bestbets-lockin-forward", verdict: "running", said: "A forward record that fills over time in the site's store: from 2026-12-13 the listed lock-ins (Yes on one exchange plus No on the other under $1 after fees, same source and close) are written down once a day and graded when both listings settle. Judged on 2027-06-30 with at least 30 graded pairs." }) },
  "2026-12-12-bestbets-outside-forward": { file: null, exportName: null, fields: [], name: "Whether Best bets rows listed for an outside-view gap make money after fees", read: async () => ({ registerId: "2026-12-12-bestbets-outside-forward", verdict: "running", said: "A forward record that fills over time in the site's store: from 2026-12-13 the listed outside-view gaps (outside sources differ from the price by more than their spread, the cost and the quote's age) are written down once a day and graded when the bets settle. Judged on 2027-06-30 with at least 200 graded first rows." }) },
  // formulas1 (2026-12-21): the Cboe reader counts sessions from the NYSE calendar (holidays add nothing, half days 210 minutes).
  "2026-12-21-formulas1-cboe-sessions-calendar": { ...notYetRun("2026-12-21-formulas1-cboe-sessions-calendar"), name: "The Cboe outside reader counts trading sessions to a close from the NYSE calendar (amendment)" },
  "2026-12-21-ratings2-wide-unread-session": { file: null, exportName: null, fields: [], name: "Amendment: the every-other-listing BUY record writes a session only when its rule read it", read: async () => ({ registerId: "2026-12-21-ratings2-wide-unread-session", verdict: "running", said: "Amends when a session's row is written in the BUY record of stocks outside the $1B+ scan: a session where the rule read under half the listings it could read is tried again instead of being written empty. Nothing else in the test changes." }) },
  "2026-12-21-ratings2-opportunities-unread-session": { file: null, exportName: null, fields: [], name: "Amendment: the Opportunities and Best buys records write a session only when both halves of the Screener were read", read: async () => ({ registerId: "2026-12-21-ratings2-opportunities-unread-session", verdict: "running", said: "Amends when a session's row is written in the Opportunities and Best buys records: a session where under half of either the $1B+ stocks or the other readable listings had a reading is tried again instead of being kept empty or half read. Nothing else in the tests changes." }) },
  "2026-12-21-ratings2-scan-stock-label-closes": { file: null, exportName: null, fields: [], name: "Amendment: the Opportunities, Best buys and best-buy formula records grade a $1B+ stock on split-adjusted closes", read: async () => ({ registerId: "2026-12-21-ratings2-scan-stock-label-closes", verdict: "running", said: "Amends which stored closes grade a $1B+ stock in the Opportunities, Best buys and best-buy formula records: the split-adjusted daily closes, because the store named before does not take a split in for those stocks. Nothing else in the tests changes." }) },
  "2026-12-21-ratings2-undervalued-sell-other-listings": { file: null, exportName: null, fields: [], name: "Amendment: Undervalued's BUY verdict reads the Signal card's Sell on stocks outside the $1B+ scan too", read: async () => ({ registerId: "2026-12-21-ratings2-undervalued-sell-other-listings", verdict: "running", said: "Amends one agreeing reading of the Opportunities and Best buys records: a stock outside the $1B+ scan whose Signal card reads Sell is not an Undervalued BUY. The value score's own record does not read this verdict and is unchanged." }) },
  "2026-12-21-ratings2-formula-tied-chances": { file: null, exportName: null, fields: [], name: "Amendment: the best-buy formula's forward record gives names with the same model chance the same rank", read: async () => ({ registerId: "2026-12-21-ratings2-formula-tied-chances", verdict: "running", said: "Amends how names with an equal model chance are ranked in the formula's forward record: they share one rank, then go by symbol, where before the order they arrived in decided. The scored history result is unchanged." }) },
  "2026-12-12-bestbets-model-forward": { file: null, exportName: null, fields: [], name: "Whether Best bets rows listed for a model flag make money after fees", read: async () => ({ registerId: "2026-12-12-bestbets-model-forward", verdict: "running", said: "A forward record that fills over time in the site's store: from 2026-12-13 the listed model flags (the site's reference beats the price after the fee at the near end of its range) are written down once a day and graded when the bets settle; model leans are kept apart. Judged on 2027-06-30 with at least 200 graded first rows." }) },
  "2026-12-12-bestbets-saving-forward": { file: null, exportName: null, fields: [], name: "Whether a price saving on the Best bets list is a real saving: the two listings settle the same way", read: async () => ({ registerId: "2026-12-12-bestbets-saving-forward", verdict: "running", said: "A forward record that fills over time in the site's store: from 2026-12-13 the listed price savings (the same contract cheaper on one exchange after both fees) are written down once a day and graded when both listings settle. Judged on 2027-06-30 with at least 30 graded rows." }) },
  "2026-12-12-bestbets-divergence-forward": { file: null, exportName: null, fields: [], name: "Whether Best bets rows listed because news and price moved apart make money after fees", read: async () => ({ registerId: "2026-12-12-bestbets-divergence-forward", verdict: "running", said: "A forward record that fills over time in the site's store: from 2026-12-13 the listed divergences (a price move with no matched story, or headlines moving while the price did not) are written down once a day and graded when the bets settle. Judged on 2027-06-30 with at least 200 graded first rows." }) },
  // What people are saying (sentiment3, 2026-12-12): the media score and the expert blend on every market page, forward records.
  "2026-12-12-sentiment3-media-score-forward": { file: null, exportName: null, fields: [], name: "Whether the public-and-media score on a market page (what independent outlets wrote, read by the site's stance rule) tells the next 5 or 20 sessions after costs, or only the size of the move", read: async () => ({ registerId: "2026-12-12-sentiment3-media-score-forward", verdict: "running", said: "A forward record that fills over time in the site's store: after each session every stock, fund, coin, future and currency whose block has a media score is written down with it, and graded 5 and 20 sessions later: high scores against low after costs, and scored assets against the middle for size alone. Judged once on 2027-06-30; nothing has been judged yet, and the score says untested until then." }) },
  "2026-12-12-sentiment3-expert-blend-forward": { file: null, exportName: null, fields: [], name: "Whether the experts blend on a market page (option traders, short sellers, insiders, analyst actions in headlines, funds in the futures report, coin funding and ETF flows) tells the next 5 or 20 sessions after costs, or only the size of the move", read: async () => ({ registerId: "2026-12-12-sentiment3-expert-blend-forward", verdict: "running", said: "A forward record that fills over time in the site's store: after each session every asset whose block has an expert blend is written down with it and its parts, and graded 5 and 20 sessions later: high blends against low after costs, and blended assets against the middle for size alone. Judged once on 2027-06-30; nothing has been judged yet, and the blend says untested until then." }) },
  "2026-12-13-sentiment3-disagreement-forward": { file: null, exportName: null, fields: [], name: "Whether, where the experts and the media lean opposite ways, the experts' side wins over 20 sessions after costs, or such names only move more", read: async () => ({ registerId: "2026-12-13-sentiment3-disagreement-forward", verdict: "running", said: "A forward record that fills over time in the site's store: the daily sentiment record marks every stock where the expert blend and the media score lean opposite ways by 20 or more, and grades them 20 sessions later (the experts' side after costs) and 5 sessions later (size against names where both agree). Judged once on 2027-06-30; nothing has been judged yet." }) },
  "2026-12-13-sentiment3-analyst-trend-forward": { file: null, exportName: null, fields: [], name: "Whether stocks with two or more net analyst upgrades or target raises in headlines over 30 days beat those with two or more net downgrades over 20 sessions after costs", read: async () => ({ registerId: "2026-12-13-sentiment3-analyst-trend-forward", verdict: "running", said: "A forward record that fills over time in the site's store: the daily sentiment record keeps each stock's net analyst actions that reached a headline, and grades the net-up against the net-down group 20 sessions later. Judged once on 2027-06-30; nothing has been judged yet, and thin coverage makes too few to tell likely." }) },
  "2026-12-13-sentiment3-priced-in-forward": { file: null, exportName: null, fields: [], name: "Whether the media's stance on a stock follows its price (the move came before the stories) or leads it (the move comes after)", read: async () => ({ registerId: "2026-12-13-sentiment3-priced-in-forward", verdict: "running", said: "A forward record that fills over time in the site's store: each session the stocks with fresh counted stories are signed by those stories' stance, and the five sessions before and after are compared. Judged once on 2027-06-30; nothing has been judged yet." }) },
  // Politicians' trades round 4 (congress4, family congress4-lean-2026-12-12): the "what recent trades point to" score.
  // The history entry is scored by scripts/backtest-congress-lean.mjs; the forward record is written by congress-lean-forward.server.ts.
  "2026-12-12-congress-lean-history": {
    file: "src/lib/congress-lean-results.ts",
    exportName: "congressLeanResults",
    name: "Whether the 10 stocks House members' recent trades lean to most (the tab's score) beat SPY and the average disclosed stock over 1, 3 and 6 months, and whether the 10 most sold trail SPY",
    fields: ["registerId", "verdict", "headline", "parts.*.label", "parts.*.ok", "parts.*.verdict"],
    read: async () => {
      const r = (await import("./congress-lean-results.ts")).congressLeanResults;
      const words = ["PASSED", "NO EDGE", "TOO FEW TO TELL"];
      for (const p of r.parts) if (!words.includes(p.verdict)) throw new Error(`congressLeanResults part verdict "${String(p.verdict)}" is not one of the script's words`);
      const v: string = r.verdict;
      if (v === "void") return { registerId: r.registerId, verdict: "void", said: r.headline };
      if (!["passed", "passed in part", "did not pass"].includes(v)) throw new Error(`congressLeanResults verdict "${v}" is not one of the script's words`);
      const units = r.parts.map((p) => ({ label: p.label as string, ok: p.ok as boolean, verdict: (p.verdict as string).toLowerCase() }));
      return fromUnits(r.registerId, v !== "did not pass", units, r.headline);
    },
  },
  "2026-12-12-congress-lean-forward": { file: null, exportName: null, fields: [], name: "Whether each week's 10 most-bought and 10 most-sold stocks by the same score, written down before the outcome, beat or trail SPY (forward)", read: async () => ({ registerId: "2026-12-12-congress-lean-forward", verdict: "running", said: "A forward record that fills over time in the database (collector steps 'congress lean record' and 'grade congress lean', built 2026-12-14): one week's two lists written each Monday, graded at 21, 63 and 126 sessions; judged at 52 graded weeks or on 2028-06-30, and nothing is decided before then." }) },
  // models5 stage A (2026-12-12/13): conformal ranges and calibration layers. History tests read their results files;
  // forward records fill in the database (range-record.server.ts, chance-record.server.ts).
  "2026-12-12-m5-conformal-stocks-history": m5RangeEntry("2026-12-12-m5-conformal-stocks-history", "m5Stocks", "Whether a conformal range for a US stock, with its own tables for earnings windows and swing thirds, holds 80 in 100 at 5 and 20 sessions (survivors only)"),
  "2026-12-12-m5-conformal-assets-history": m5RangeEntry("2026-12-12-m5-conformal-assets-history", "m5Assets", "Whether a conformal range for funds, coins, currencies and futures holds 80 in 100 at 5 and 20 bars, in every class and swing third"),
  "2026-12-12-m5-conformal-price-12m-history": m5RangeEntry("2026-12-12-m5-conformal-price-12m-history", "m5Price12m", "Whether an adaptive conformal 12-month range for a US stock holds 80 in 100, and at least 60 in its worst year (survivors only)"),
  "2026-12-12-m5-calibration-weather-history": {
    file: "src/lib/models5-calibration-results.ts",
    exportName: "m5Weather",
    name: "Whether a calibration layer fitted on earlier weather contracts makes the corrected weather chance say what happens",
    fields: ["registerId", "status", "verdict", "headline"],
    read: async () => {
      const r = (await import("./models5-calibration-results.ts")).m5Weather;
      if (r.status !== "scored") return { registerId: r.registerId, verdict: "not yet run", said: r.headline };
      const v = String(r.verdict);
      if (!["passed", "did not pass", "too few to tell", "void"].includes(v)) throw new Error(`m5Weather verdict "${v}" is not one of the script's words`);
      if (v === "void") return { registerId: r.registerId, verdict: "void", said: r.headline };
      return fromPass(r.registerId, v === "passed", r.headline);
    },
  },
  "2026-12-12-m5-shown-ranges-forward": m5Forward("2026-12-12-m5-shown-ranges-forward", "Whether the ranges already on screen (weekly and monthly, stock-fund, 12-month, the swing drawer's interval and swing) hold live as often as they say", "A forward record that fills over time in the database (step 'range record'): each range the site shows is written while its period is open and graded after it. Read per model at 60 graded ranges over 12 periods; nothing has been read yet."),
  "2026-12-12-m5-conformal-stocks-forward": m5Forward("2026-12-12-m5-conformal-stocks-forward", "Whether the conformal 5- and 20-session stock ranges hold 80 in 100 live, and more nearly than the swing drawer's interval", "A forward record that fills over time in the database: written weekly from the frozen table of its passed history test; read at 12 graded weeks with 5,000 graded ranges per horizon."),
  "2026-12-12-m5-chance-table-forward": m5Forward("2026-12-12-m5-chance-table-forward", "Whether reading the swing ranking's chance and the revenue-growth chance through their own history tables scores better live", "A forward record that fills over time in the database (step 'chance record'): read per chance at 300 graded rows over 20 periods. Part H (the drawer's horizon chances) cannot run as written, because the swing record does not store them; it is read under 2026-12-13-m5-drawer-horizons-forward."),
  "2026-12-12-m5-btc15-forward": m5Forward("2026-12-12-m5-btc15-forward", "Whether the Bitcoin 15-minute chance says more than the price already says", "A forward record that fills over time in the database (step 'chance record'): the estimate against the price-so-far rule, read at 1,000 graded windows."),
  "2026-12-13-m5-drawer-horizons-forward": m5Forward("2026-12-13-m5-drawer-horizons-forward", "Whether the swing drawer's chances of a close 5% higher or lower, read through their history tables, score better live", "A forward record that fills over time in the database: the drawer's two chances are written in the weekly stock row and graded on stored closes 20 sessions later; read at 300 graded rows over 20 sessions."),
  "2026-12-13-m5-btc15-vs-exchange-forward": m5Forward("2026-12-13-m5-btc15-vs-exchange-forward", "Whether the Bitcoin 15-minute chance beats the exchange's own price for the same window", "A forward record read from stored exchange quotes only: it pairs once the exchange's 15-minute Bitcoin market is in the stored lists, and is read at 500 paired windows. Until then the estimate is worded 'untested against the exchange price'."),
  "2026-12-13-m5-conformal-assets-forward": m5Forward("2026-12-13-m5-conformal-assets-forward", "Whether the conformal 5- and 20-bar ranges for funds, coins and currencies hold 80 in 100 live", "A forward record that fills over time in the database (step 'range record'): read per horizon at 120 graded ranges over 12 weeks."),
  "2026-12-13-m5-vol-panel-history": {
    file: "src/lib/models5-b-results.ts",
    exportName: "m5Vol",
    name: "Whether a pooled-panel HAR forecast of a stock's swing (three nested tries) beats the EWMA swing the ranges use, at 5 and 20 sessions (survivors only)",
    fields: ["registerId", "verdicts.V1.verdict", "verdicts.V2.verdict", "verdicts.V3.verdict", "horizons.*.qlikeEwma"],
    read: async () => {
      const r = (await import("./models5-b-results.ts")).m5Vol;
      if (!r.verdicts) return { registerId: r.registerId, verdict: "not yet run", said: null };
      const known = ["passed on survivors", "did not pass"];
      const units = (["V1", "V2", "V3"] as const).map((v) => {
        const w = String(r.verdicts[v].verdict);
        if (!known.includes(w)) throw new Error(`m5Vol ${v} verdict "${w}" is not one of the script's words`);
        return { label: { V1: "close-to-close HAR", V2: "plus high-low ranges and gaps", V3: "plus earnings and VIX" }[v], ok: w === "passed on survivors", verdict: w };
      });
      const H = (h: number) => r.horizons.find((x: { h: number }) => x.h === h);
      const said = `Survivors only. QLIKE against the EWMA swing: ${H(5)?.qlikeEwma} to ${H(5)?.tries?.V3?.qlike} at 5 sessions and ${H(20)?.qlikeEwma} to ${H(20)?.tries?.V3?.qlike} at 20 for the full try; the plain close-to-close version did not pass on its own.`;
      return fromUnits(r.registerId, units.some((u) => u.ok), units, said);
    },
  },
  "2026-12-13-m5-regime-history": {
    file: "src/lib/models5-b-results.ts",
    exportName: "m5Regime",
    name: "Whether a fixed calm / mixed / stressed market label separates weeks needing a wider stock range, with the range holding 80 in 100 in each (survivors only)",
    fields: ["registerId", "verdict", "horizons.*.cells.all.held80"],
    read: async () => {
      const r = (await import("./models5-b-results.ts")).m5Regime;
      const v = String(r.verdict ?? "not yet run");
      if (v === "not yet run" || v === "not scored") return { registerId: r.registerId, verdict: "not yet run", said: r.why ?? null };
      if (!["passed on survivors", "did not pass", "too few to tell"].includes(v)) throw new Error(`m5Regime verdict "${v}" is not one of the script's words`);
      const said = r.horizons.map((h: { h: number; widthRatio: number; cells: Record<string, { held80: number }> }) => `${h.h} sessions: held ${["calm", "mixed", "stressed"].map((s) => `${s} ${Math.round((h.cells[s]?.held80 ?? 0) * 1000) / 10}`).join(", ")} in 100; stressed range ${h.widthRatio} times as wide as calm.`).join(" ");
      return v === "too few to tell" ? { registerId: r.registerId, verdict: "too few to tell", said } : fromPass(r.registerId, v === "passed on survivors", said);
    },
  },
  "2026-12-13-m5-ranker-history": {
    file: "src/lib/models5-b-results.ts",
    exportName: "m5Ranker",
    name: "Whether ridge or gradient-boosted trees on stored inputs rank stocks well enough that the top tenth beats the bottom tenth after costs, at 5 and 20 sessions",
    fields: ["registerId", "tries.*.verdict", "tries.*.net.mean"],
    read: async () => {
      const r = (await import("./models5-b-results.ts")).m5Ranker;
      if (!r.tries) return { registerId: r.registerId, verdict: "not yet run", said: null };
      const units = r.tries.map((x: { id: string; verdict: string }) => {
        if (!["passed on survivors", "did not pass", "void"].includes(x.verdict)) throw new Error(`m5Ranker ${x.id} verdict "${x.verdict}" is not one of the script's words`);
        return { label: x.id, ok: x.verdict === "passed on survivors", verdict: x.verdict };
      });
      if (units.every((u: { verdict: string }) => u.verdict === "void")) return { registerId: r.registerId, verdict: "void", said: null };
      const said = r.tries.map((x: { id: string; ic: { mean: number }; net: { mean: number; t: number } }) => `${x.id}: rank correlation ${x.ic.mean}, top minus bottom tenth after costs ${(x.net.mean * 100).toFixed(2)}% (t ${x.net.t})`).join("; ");
      return fromUnits(r.registerId, units.some((u: { ok: boolean }) => u.ok), units, said);
    },
  },
  "2026-12-13-m5-commodity-hp-history": {
    file: "src/lib/models5-b-results.ts",
    exportName: "m5CommodityHp",
    name: "Whether adding producers' hedging pressure to the commodity direction logistic lets it say whether an unusual move continues",
    fields: ["registerId", "verdict", "judge.*.verdict"],
    read: async () => {
      const r = (await import("./models5-b-results.ts")).m5CommodityHp;
      if (!r.judge) return { registerId: r.registerId, verdict: "not yet run", said: null };
      const units = r.judge.map((c: { h: number; verdict: string; failed: string | null }) => {
        if (!["PASSED", "DID NOT PASS", "TOO FEW"].includes(c.verdict)) throw new Error(`m5CommodityHp verdict "${c.verdict}" is not one of the script's words`);
        return { label: `${c.h} sessions`, ok: c.verdict === "PASSED", verdict: c.verdict === "TOO FEW" ? "too few to tell" : c.verdict.toLowerCase() };
      });
      const f10 = r.finalFits?.find((f: { h: number }) => f.h === 10)?.fit?.beta?.at(-1);
      const said = `A second look at months already judged. The 10-session cell passed its bar again, as it did without hedging pressure; hedging pressure's coefficient in the final fit is ${f10} (standardised), so it added nothing.`;
      return fromUnits(r.registerId, units.some((u: { ok: boolean }) => u.ok), units, said);
    },
  },
  "2026-12-13-m5-stage-b-forward": m5Forward("2026-12-13-m5-stage-b-forward", "Whether the stage B swing forecast and market state hold up live", "A forward record that fills over time in the database (step 'range record'): the market state is written weekly with the week's range coverage; the swing part is recorded under 2026-12-13-m5-vol-forward-pages because the store holds no highs or lows; the ranker is not recorded because no try passed."),
  "2026-12-13-m5-vol-forward-pages": m5Forward("2026-12-13-m5-vol-forward-pages", "Whether the pooled-panel swing forecast keeps beating the EWMA swing live", "A forward record written when a stock's 'Where prices are heading' block is read, graded on stored closes 20 sessions later; read at 300 graded rows over 20 sessions per horizon."),
  "2026-12-13-catalysts4-event-study": {
    file: "src/lib/catalyst-study-results.ts",
    exportName: "catalystStudy",
    name: "Which catalysts move stocks most: whether an earnings report (any, beat, miss) moves a stock 25% or more more often than an ordinary day of a stock its size",
    fields: ["registerId", "verdict", "headline", "cells.*.label", "cells.*.bucket", "cells.*.h1.verdict"],
    read: async () => {
      const r = (await import("./catalyst-study-results.ts")).catalystStudy;
      const v: string = r.verdict;
      if (v === "too few to tell") return { registerId: r.registerId, verdict: "too few to tell", said: r.headline };
      if (!["passed in part", "did not pass"].includes(v)) throw new Error(`catalyst study verdict "${v}" is not one of the script's words`);
      const units = r.cells.filter((c) => c.h1.verdict !== "too few to tell").map((c) => ({ label: `${c.label}, ${c.bucket}`, ok: c.h1.verdict === "passed", verdict: c.h1.verdict as string }));
      return fromUnits(r.registerId, v !== "did not pass", units, r.headline);
    },
  },
  "2026-12-13-catalysts4-after-the-news": {
    file: "src/lib/catalyst-study-results.ts",
    exportName: "catalystAfterNews",
    name: "Whether a stock keeps moving the same way for 20 sessions after an earnings beat, miss or 10% reaction, beyond SPY and costs",
    fields: ["registerId", "verdict", "headline", "parts.*.label", "parts.*.verdict"],
    read: async () => {
      const r = (await import("./catalyst-study-results.ts")).catalystAfterNews;
      const v: string = r.verdict;
      if (v === "too few to tell") return { registerId: r.registerId, verdict: "too few to tell", said: r.headline };
      if (!["passed", "passed in part", "did not pass"].includes(v)) throw new Error(`after-the-news verdict "${v}" is not one of the script's words`);
      const units = r.parts.filter((p) => p.verdict !== "too few to tell").map((p) => ({ label: `${p.id}: ${p.label}`, ok: p.verdict === "passed", verdict: p.verdict as string }));
      return fromUnits(r.registerId, v !== "did not pass", units, r.headline);
    },
  },
  "2026-12-13-catalysts4-explode-next-forward": { ...running("2026-12-13-catalysts4-explode-next-forward"), name: "Whether the 'most likely to explode next' list puts the earnings reports that move a stock 25% or more near its top (forward)" },
  "2026-12-22-ratings4-union-long-store-wins": { file: null, exportName: null, fields: [], name: "Where the scan's stored close and the long store disagree, the long store's close on today's shares is used, from 2026-12-22 on (amendment)", read: async () => ({ registerId: "2026-12-22-ratings4-union-long-store-wins", verdict: "running", said: "Part of the forward tests whose readers join the scan's stored closes to the long store. On a day the two disagree and no clean split is found, the long store's close, kept on today's shares, is used instead of the scan's as-traded one, so a split no longer reads as a crash (SITM read Sell on 2026-12-21 for that reason). Records already written and graded stay as they are, and each test is judged exactly as first registered." }) },
  "2026-12-22-ratings4-buy-challengers-forward": { file: null, exportName: null, fields: [], name: "Two challengers to the Signal card's BUY: the BUYs not on the likely-laggard list, and the BUYs whose stored closes were neither short nor disputed, each against all BUYs over 20 sessions after costs", read: async () => ({ registerId: "2026-12-22-ratings4-buy-challengers-forward", verdict: "running", said: "Written down before any outcome: each session the Signal card's BUYs are recorded with whether the stock was on the likely-laggard list and whether its stored closes were short or disputed. Each challenger is judged once at 60 graded sessions or on 2027-06-30 against all BUYs, and replaces nothing unless the owner chooses it. Expected answer: no difference." }) },
  "2026-12-22-ratings4-newest-jump-not-rated": { file: null, exportName: null, fields: [], name: "Amendment: a stock whose newest close is more than 3x from the one before, unconfirmed, is not rated and shows no moves until a later close", read: async () => ({ registerId: "2026-12-22-ratings4-newest-jump-not-rated", verdict: "running", said: "A newest close more than 3x above or below the close before, with no second store for the day, is read as a likely reverse split or bad bar: the Signal card, Every stock and the forward records do not rate it, and its moves are not shown, until a later close is stored. No row written before is changed." }) },
  // ratings5 (2026-12-22, owner "Do two more buy ratings audits. The goal is to Find edges"): registered before any outcome.
  "2026-12-22-ratings5-edge-family": {
    file: "src/lib/ratings5/edge-results.ts",
    exportName: "ratings5EdgeRun",
    fields: ["registerId", "cells", "survived", "family"],
    name: "An edge search, six cells: the likely-laggard list sold short after borrow (20, 60, 120 sessions), spin-off parents (120, 250) and listing-rule notices sold short (60), each after costs, against the whole register's false-discovery check",
    read: async (): Promise<Outcome> => {
      const f = (await import("./ratings5/edge-results.ts")).ratings5EdgeRun;
      if (!f) return { registerId: "2026-12-22-ratings5-edge-family", verdict: "not yet run" as const, said: "Written down in advance; not yet run." };
      const cs = f.cells as Array<{ id: string; verdict: string; why: string; later: { mean: number | null; t: number | null; n: number } }>;
      const said = cs.map((c) => `${c.id}: ${c.later.mean == null ? "no later result" : `${(c.later.mean * 100).toFixed(2)}% after costs (t ${c.later.t}, ${c.later.n} later periods)`}, ${c.verdict} (${c.why})`).join("; ");
      const passed = cs.filter((c) => c.verdict === "survives").map((c) => c.id);
      const notVerdicts = [...new Set(cs.filter((c) => c.verdict !== "survives").map((c) => c.verdict))];
      const not = notVerdicts.map((v) => ({ verdict: v, items: cs.filter((c) => c.verdict === v).map((c) => c.id) }));
      return { registerId: "2026-12-22-ratings5-edge-family", verdict: passed.length ? ("passed in part" as const) : ("did not pass" as const), said: `${passed.length ? "Survived on history; a forward test decides before anything is shown. " : "No cell survived, so nothing is shown as an edge. "}${said}. The whole-register correction counted ${f.family?.m} cells.`, ...(passed.length ? { parts: { passed, not } } : {}) };
    },
  },
  "2026-12-22-ratings5-insider-cluster-forward": { file: null, exportName: null, fields: [], name: "Whether stocks beat SPY after costs over 20 and 60 sessions after three or more different insiders buy in the open market within 10 sessions (forward)", read: async () => ({ registerId: "2026-12-22-ratings5-insider-cluster-forward", verdict: "running", said: "A forward record from the stored Form 4 rows, which are never changed once kept: only clusters that became known after 2026-12-22 count. The first 60-session result can exist about 2027-03-22; it is judged once at 150 graded clusters or on 2027-12-31. Nothing is graded yet." }) },
  "2026-12-22-ratings5-survivorship-measure": { file: null, exportName: null, fields: [], name: "How much testing only today's listings moved the rule sweep's four buy rules and Under $10's strongest-run list (a measurement on the survivor-free sample)", read: async () => ({ registerId: "2026-12-22-ratings5-survivorship-measure", verdict: "descriptive record", said: "A measurement with no pass or fail, written down before it was run: on the survivor-free research sample, the gap of each rule on every name against its gap on the names still trading. Not run yet; it runs on the deployed server." }) },
  "2026-12-22-ratings5-before-costs-breakeven": { file: null, exportName: null, fields: [], name: "The round-trip cost at which each 'edge before costs only' result would clear two standard errors (from published figures)", read: async () => ({ registerId: "2026-12-22-ratings5-before-costs-breakeven", verdict: "descriptive record", said: "Arithmetic on figures already published, with no new outcome and no pass or fail; no verdict changes." }) },
  "2026-12-22-formulas2-one-session-spike-not-a-price": { file: null, exportName: null, fields: [], name: "Amendment: a one-session spike (over 3x both neighbouring closes, undone the next session) that no other store holds is left out of the Screener's and the Signal card's figures", read: async () => ({ registerId: "2026-12-22-formulas2-one-session-spike-not-a-price", verdict: "running", said: "Part of the forward tests that read the Screener's ratings. A stored close more than 3x above or below both neighbours, undone the next session and held by no second store, no longer sets a 52-week or 63-day high or low, the usual move or the indicator facts. Records already written stay as they are, and each test is judged exactly as first registered." }) },
  "2026-12-22-datacheck2-one-basis-one-payment": { file: null, exportName: null, fields: [], name: "Amendment: the nightly scan's figures are measured on the long store's share basis, and a Marketstack dividend stored on two ex-days is read once", read: async () => ({ registerId: "2026-12-22-datacheck2-one-basis-one-payment", verdict: "running", said: "Part of every registered test that reads the site's stored daily closes and scan rows. The nightly scan now measures each day's moves through the share changes the long store records (a 5% stock dividend, a split Yahoo's chart lacks), as the morning repair already did, and a Marketstack dividend stored twice a few days apart is counted once. Grades already recorded stay as recorded, and each test is judged exactly as first registered." }) },
  "2026-12-22-datacheck2-pair-keys-once": { file: null, exportName: null, fields: [], name: "Amendment: a stored bet still on its pair key from before the year was added to it is re-keyed from its own stored words", read: async () => ({ registerId: "2026-12-22-datacheck2-pair-keys-once", verdict: "running", said: "Part of the tests that pair a Kalshi bet with a Polymarket bet. Since the pair key carries the year a question covers, a quiet Polymarket question that is rarely re-read kept its old key and lost its partner; a repair now gives such rows the key the reader would write, from their own stored words. Pairs already collected stay as recorded, and each test is judged exactly as first registered." }) },
  "2026-12-22-formulas2-uncertain-copy-and-sub-cent-rows": { file: null, exportName: null, fields: [], name: "Amendment: Every stock rows of a stock whose two price copies disagree unsettled show no move or rating; no percentage move under a cent", read: async () => ({ registerId: "2026-12-22-formulas2-uncertain-copy-and-sub-cent-rows", verdict: "running", said: "Part of the forward tests that read the Screener's rows. A stock whose two stored price copies disagree with nothing to settle them is shown with both figures and is not rated; a move between closes under a cent, where one price step is more than 1% of the price, is not shown. Records already written stay as they are, and each test is judged exactly as first registered." }) },
  "2026-12-22-formulas2-crowd-gap-clustered": { file: null, exportName: null, fields: [], name: "Description: the crowd-combination gap with its error clustered by event, beside the scored studies", read: async () => ({ registerId: "2026-12-22-formulas2-crowd-gap-clustered", verdict: "running", said: "A description, not a test: the same gaps as the scored crowd and props studies, with a standard error that counts the rungs of one event as one outcome. Not read yet. The scored verdicts stand as registered." }) },
  // ratings6 (2026-12-22, owner "Do two more buy ratings audits. The goal is to Find edges", the second): registered before any outcome.
  "2026-12-22-ratings6-lag-short-forward": { file: null, exportName: null, fields: [], name: "Whether the borrowable names of each monthly likely-laggard list, sold short against SPY for 120 sessions after costs and borrow, beat the same short on random names of the same list day (forward)", read: async () => ({ registerId: "2026-12-22-ratings6-lag-short-forward", verdict: "running", said: "Written down before any list exists: it reads the monthly likely-laggard lists from January 2027 on, 120 sessions later. Judged once at 24 graded lists or on 2029-12-31; nothing is graded yet, and nothing is shown as a sell or an edge." }) },
  "2026-12-22-ratings6-lag-short-attack": {
    file: "src/lib/ratings6/results.ts",
    exportName: "ratings6Attack",
    fields: ["registerId", "verdict", "checks"],
    name: "An adversarial check of the likely-laggard short's history result (ten ways it could break: rebuilt code, inputs known in time, overlapping windows, harsher costs and borrow, one stock or month, larger names, another period)",
    read: async (): Promise<Outcome> => {
      const a = (await import("./ratings6/results.ts")).ratings6Attack;
      if (!a) return { registerId: "2026-12-22-ratings6-lag-short-attack", verdict: "not yet run" as const, said: "Written down in advance with its ten break rules; not run yet. It cannot make the short pass: only its forward test can." };
      const cs = a.checks as Array<{ check: string; broke: boolean; value: number | null; note: string }>;
      const broke = cs.filter((c) => c.broke).map((c) => `${c.check} (${c.note})`);
      return { registerId: "2026-12-22-ratings6-lag-short-attack", verdict: "did not pass" as const, said: a.verdict === "broken" ? `The short broke under ${broke.length} of its registered checks: ${broke.join("; ")}. It stays 'did not survive' (ratings5); only its forward reading can change that.` : "None of the ten checks broke it, which is not a pass: it stays 'did not survive' (ratings5) until its forward reading is judged." };
    },
  },
  "2026-12-22-ratings6-dividend-family": {
    file: "src/lib/ratings6/results.ts",
    exportName: "ratings6Dividends",
    fields: ["registerId", "cells", "family"],
    name: "An edge search, four cells: buying at the ex-dividend close after a first dividend in two years (120, 250 sessions) or a raise of 10% or more (60, 120), after costs, against SPY and any stock that day, with the whole register's false-discovery check",
    read: async (): Promise<Outcome> => {
      const f = (await import("./ratings6/results.ts")).ratings6Dividends;
      if (!f) return { registerId: "2026-12-22-ratings6-dividend-family", verdict: "not yet run" as const, said: "Written down in advance; not run yet." };
      const cs = f.cells as Array<{ id: string; verdict: string; why: string; later: { mean: number | null; t: number | null; n: number } }>;
      const said = cs.map((c) => `${c.id}: ${c.later.mean == null ? "no later result" : `${(c.later.mean * 100).toFixed(2)}% after costs (t ${c.later.t}, ${c.later.n} later periods)`}, ${c.verdict} (${c.why})`).join("; ");
      const passed = cs.filter((c) => c.verdict === "survives").map((c) => c.id);
      return { registerId: "2026-12-22-ratings6-dividend-family", verdict: passed.length ? ("passed in part" as const) : ("did not pass" as const), said: `${passed.length ? "Survived on history; a forward test decides before anything is shown. " : "No cell survived, so nothing is shown as an edge. "}${said}. The earlier period (1995-2009) held no event the run could score, so every cell missed its earlier-period condition. The whole-register correction counted ${f.family?.m} cells.` };
    },
  },
  "2026-12-22-ratings6-forward-graders": { file: null, exportName: null, fields: [], name: "How the insider-cluster grader and the Kalshi maker recorder read their registered rules (procedural)", read: async () => ({ registerId: "2026-12-22-ratings6-forward-graders", verdict: "descriptive record", said: "A procedural record with no pass or fail: which stored rows the graders read, written before the code. No bar or verdict changes." }) },
  "2026-12-22-outside1-ladder-history": {
    file: "src/lib/outside1/ladder-results.ts",
    exportName: "ladderHistory",
    name: "Whether a base rate from the site's own settled questions (same series or family, same price band) forecasts a bet as well as its market price",
    fields: ["registerId", "status", "cells.*.verdict"],
    read: async () => {
      const r = (await import("./outside1/ladder-results.ts")).ladderHistory as unknown as { registerId: string; status: string; cells: ReadonlyArray<{ family: string; n: number; verdict: string; brierMarket: number | null; brierRung: number | null }> };
      if (r.status !== "scored") return { registerId: r.registerId, verdict: "not yet run" as const, said: "Written down before any stored row was read; not scored yet. Until it is, every base rate on the bets boards is context." };
      const all = r.cells.find((c) => c.family === "all");
      const ok = r.cells.filter((c) => c.verdict === "beats the market" || c.verdict === "matches the market").map((c) => c.family);
      const b = (x: number | null | undefined) => (x == null ? "–" : x.toFixed(4));
      const said = `Scored once on ${all?.n.toLocaleString("en-US") ?? 0} settled bets, walk-forward: the market's Brier ${b(all?.brierMarket)}, the base rate's ${b(all?.brierRung)} (lower is better). ${ok.length ? `Matches or beats the market in ${ok.join(", ")}; context elsewhere.` : "The base rate does not match the market in any family with enough settled bets (too few in the rest), so every base rate is shown as context, never as a gap or a pick."}`;
      return { registerId: r.registerId, verdict: ok.length ? ("passed in part" as const) : ("did not pass" as const), said };
    },
  },
  "2026-12-22-outside1-ladder-forward": { file: null, exportName: null, fields: [], name: "Whether each outside view the bets board shows (another venue or forecast, a base rate) forecasts the outcome as well as the market price, graded forward", read: async () => ({ registerId: "2026-12-22-outside1-ladder-forward", verdict: "running", said: "A forward record: once a day each open event's outside view (best rung, the stored outside view, the base rate) beside the market price, graded when the bet settles. Judged once on 2027-03-22, again only for cells then too small on 2027-06-30. Expected: the market is better." }) },
  // outside2 (2026-12-22): registered before any row of its data was opened (the class test) or drawn (the corpus).
  "2026-12-22-outside2-class-history": {
    file: "src/lib/outside2/class-results.ts",
    exportName: "classHistory",
    name: "Whether a finer base rate (by days to close or field size), the price corrected by how such prices settled, or a base rate for nearly decided bets forecasts a bet as well as its market price",
    fields: ["registerId", "status", "chosen", "q1.verdict", "q2.*.verdict", "q3.*.verdict", "q4.verdict", "q5.verdict", "q6.verdict"],
    read: async () => {
      const r = (await import("./outside2/class-results.ts")).classHistory as unknown as { registerId: string; status: string; chosen: string; q1: { verdict: string }; q2: ReadonlyArray<{ family: string; n: number; verdict: string; brierMarket: number | null; brierRung: number | null }>; q3: ReadonlyArray<{ family: string; verdict: string; a: number | null; b: number | null }>; q4: { verdict: string }; q5: { verdict: string }; q6: { verdict: string; diff: number | null } };
      if (r.status !== "scored") return { registerId: r.registerId, verdict: "not yet run" as const, said: "Written down before any row of its data was opened; not scored yet." };
      const b = (x: number | null | undefined) => (x == null ? "–" : x.toFixed(4));
      const all = r.q2.find((c) => c.family === "all");
      const adj = r.q3.find((c) => c.family === "all");
      const ok = [...r.q2.filter((c) => c.verdict === "beats the market" || c.verdict === "matches the market").map((c) => `the class in ${c.family}`), ...r.q3.filter((c) => c.verdict === "beats the market").map((c) => `the corrected price in ${c.family}`), ...(r.q4.verdict === "beats the market" ? ["nearly decided bets"] : []), ...(r.q1.verdict === "the finer class beats the coarse one" ? ["the finer class"] : [])];
      const said = `Scored once, walk-forward, the class rule fixed on the earlier half: the earlier half kept ${r.chosen === "coarse" ? "the coarse class (no finer class did better)" : `the ${r.chosen} class`}. Later half: the market's Brier ${b(all?.brierMarket)}, the base rate's ${b(all?.brierRung)}; the price corrected by its class's record ${b(adj?.b)} (worse than the price). Nearly decided bets: ${r.q4.verdict}; pooled classes: ${r.q5.verdict}; Age: ${r.q6.verdict}. ${ok.length ? `Passed: ${ok.join(", ")}.` : "Nothing matched or beat the market, so every base rate stays context."}`;
      return { registerId: r.registerId, verdict: ok.length ? ("passed in part" as const) : ("did not pass" as const), said };
    },
  },
  "2026-12-22-outside2-matcher-corpus": { file: null, exportName: null, fields: [], name: "How often the cross-venue matchers pair two different questions, and how many same questions they miss, on a hand-labelled corpus", read: async () => ({ registerId: "2026-12-22-outside2-matcher-corpus", verdict: "did not pass" as const, said: "Drawn and measured once on 2026-12-22: 345 pairs labelled blind, 245 of them held out. Version 3 was right on 16 of the 18 pairs it called the same question (89%, bar 95%) and found 16 of 19, no better than version 2, so version 2 stays. The exchange matcher had no same pair to find there." }) },
  "2026-12-22-outside2-view-history-age-split": { file: null, exportName: null, fields: [], name: "The outside view's history test also reports its record by the age of its newest source (procedural)", read: async () => ({ registerId: "2026-12-22-outside2-view-history-age-split", verdict: "descriptive record", said: "Adds one reported split (sources up to 6 hours, 6 to 72 hours, over 72 hours old) to 2026-12-12-bet-outside-view-history before it is scored. Its rows, cells, pass rule and family are unchanged." }) },
  "2026-12-22-outside2-ladder-forward-versions": { file: null, exportName: null, fields: [], name: "The outside-view forward record grades each ladder version on its own (procedural)", read: async () => ({ registerId: "2026-12-22-outside2-ladder-forward-versions", verdict: "descriptive record", said: "Before any row is graded: rows written by a later ladder version (base rates for nearly decided bets, pooled classes) are never pooled with version 1's; version 1 keeps its scorer, bars and dates." }) },
  // outside3 (2026-12-22): registered before any corpus pair was labelled and before any outcome of its tests was read.
  "2026-12-22-outside3-corpus-as-drawn": { file: null, exportName: null, fields: [], name: "Amendment: the matcher corpus as drawn, and the order it is labelled in (procedural)", read: async () => ({ registerId: "2026-12-22-outside3-corpus-as-drawn", verdict: "descriptive record", said: "Records the drawn corpus (345 pairs; every unrelated pair drawn falls in the held-out third because the draw takes the lowest hashes) and fixes the order: the two working thirds labelled first, any matcher version 3 written from them, then the held-out third labelled blind and both versions measured on it once." }) },
  "2026-12-22-outside3-combination": { file: null, exportName: null, fields: [], name: "Whether one combined outside view (another venue or forecast with the base rate) beats the market, and the best single view", read: async () => ({ registerId: "2026-12-22-outside3-combination", verdict: "not yet run", said: "The rule is fixed now (weights by each view's error on the earlier half); it is scored once with the outside view's history test, on or after 2026-12-31. Until a combination beats the best single view, the views are shown separately." }) },
  "2026-12-22-outside3-disagreement": { file: null, exportName: null, fields: [], name: "Whether the market moves more, or toward the outside view, when the outside views disagree with each other", read: async () => ({ registerId: "2026-12-22-outside3-disagreement", verdict: "running", said: "Graded from the daily outside-view record: on days the other venue or forecast and the base rate disagree by more than their own error, does the price move more the next day than for bets priced alike, and toward the outside view? Judged once on 2027-03-22. Expected: too few to tell, or no." }) },
  "2026-12-22-outside3-edge-check": {
    file: "src/lib/outside3/edge-results.ts",
    exportName: "edgeCheck",
    name: "Whether trading the side a base rate points to, where its gap beats fees and the spread, makes money",
    fields: ["registerId", "status", "verdict", "cells.*.verdict"],
    read: async () => {
      const r = (await import("./outside3/edge-results.ts")).edgeCheck as unknown as { registerId: string; status: string; verdict: string; read: { laterUnits: number }; cells: ReadonlyArray<{ rung: string; family: string; trades: number; meanReturn: number | null; verdict: string }> };
      if (r.status !== "scored") return { registerId: r.registerId, verdict: "not yet run" as const, said: "Registered before the stored history was read again; not scored yet." };
      const all = r.cells.find((c) => c.rung === "coarse" && c.family === "all");
      const found = r.cells.filter((c) => c.verdict === "edge found");
      const few = r.cells.filter((c) => c.verdict === "too few to tell").length;
      const cents = (x: number | null | undefined) => (x == null ? "–" : `${(x * 100).toFixed(1).replace("-", "−")}¢`);
      const said = `Scored once on ${r.read.laterUnits.toLocaleString("en-US")} later-half bet-days: paper trades at the stored quote after the taker fee, only where the view's gap was larger than the cost. ${found.length ? `An edge was found in ${found.length} of 12 cells.` : `No edge in any of the 12 cells (${few} too few to tell).`} The base rate across every kind of question: ${all?.trades.toLocaleString("en-US") ?? "–"} trades, ${cents(all?.meanReturn)} a share on average after fees.`;
      return { registerId: r.registerId, verdict: found.length ? ("passed in part" as const) : few === r.cells.length ? ("too few to tell" as const) : ("did not pass" as const), said };
    },
  },
  "2026-12-22-outside3-live-record-display": { file: null, exportName: null, fields: [], name: "Amendment: the outside views' forward record is shown as it fills, per view and kind of question (procedural)", read: async () => ({ registerId: "2026-12-22-outside3-live-record-display", verdict: "descriptive record", said: "Shows the daily outside-view record's counts and dates per view and kind of question, with 'too few to tell' until a cell has 300 settled events from 50 questions; nothing of the forward test changes and the display decides nothing." }) },
  "2026-12-22-outside3-v3-measure": { file: null, exportName: null, fields: [], name: "Amendment: how the crowd matcher's version 3 is measured on the held-out third (procedural)", read: async () => ({ registerId: "2026-12-22-outside3-v3-measure", verdict: "descriptive record", said: "Fixed before the held-out third was labelled: version 3 is version 2 on four rewritten wordings, taken from the working thirds; on a pair whose shown words the rewrites leave alone it gives version 2's own verdict. The bar is unchanged." }) },
  "2026-12-23-bets14-stance-model-key-amendment": { file: null, exportName: null, fields: [], name: "Amendment: the bets14 stance scorer reads the stored model key (procedural)", read: async () => ({ registerId: "2026-12-23-bets14-stance-model-key-amendment", verdict: "descriptive record", said: "The scorer's model filter lacked the stored key's #c1 claim suffix and matched no row; any history answer written before the fix was computed on zero rows and is void. The history is scored once under bets14-stance-history-v2; the test itself is unchanged." }) },
  // bets14 (2026-12-23, owner "Find edges" / "Let's continue upgrading our bet tabs"): a bet story's stance as a trade after costs, registered before any return was read.
  "2026-12-23-bets14-stance-first-seen-history": {
    // The results file is written by scripts/bets14-results.mjs from the job's kept answer (kv bets14-stance-history-v2).
    file: "src/lib/bets14/results.ts",
    exportName: "bets14History",
    fields: ["registerId", "status", "verdict", "headline"],
    name: "Whether buying the side a bet story leans to, at the first quote after the site scored it, and selling a day later pays after the spread and fees (stored history)",
    read: async (): Promise<Outcome> => {
      const h = (await import("./bets14/results.ts")).bets14History;
      if (!h) return { registerId: "2026-12-23-bets14-stance-first-seen-history", verdict: "not yet run" as const, said: "Registered 2026-12-23 before any return was read. Scored once on the stored stances and quotes by the site's job after deploy; Kalshi is the primary cell. Expected: no edge after costs." };
      const words = ["passed", "did not pass", "too few to tell", "void"];
      if (h.registerId !== "2026-12-23-bets14-stance-first-seen-history" || !words.includes(h.verdict)) throw new Error(`bets14 history verdict "${String(h.verdict)}" is not one of the script's words`);
      return { registerId: h.registerId, verdict: h.verdict as "passed" | "did not pass" | "too few to tell" | "void", said: String(h.headline) };
    },
  },
  "2026-12-23-bets14-stance-first-seen-forward": {
    file: null,
    exportName: null,
    fields: [],
    name: "Whether buying the side a bet story leans to, at the first quote after the site scored it, and selling a day later pays after the spread and fees (forward)",
    read: async (): Promise<Outcome> => {
      const f = (await import("./bets14/results.ts")).bets14Forward;
      if (!f) return { registerId: "2026-12-23-bets14-stance-first-seen-forward", verdict: "running" as const, said: "A forward record of stored paper rows (no order is placed) from stories the site first scores on or after 2026-12-24, graded a day after each entry on the bets grading job. Judged once on 2027-06-30; nothing judged yet." };
      const words = ["passed", "did not pass", "too few to tell", "void"];
      if (f.registerId !== "2026-12-23-bets14-stance-first-seen-forward" || !words.includes(f.verdict)) throw new Error(`bets14 forward verdict "${String(f.verdict)}" is not one of the script's words`);
      return { registerId: f.registerId, verdict: f.verdict as "passed" | "did not pass" | "too few to tell" | "void", said: String(f.headline) };
    },
  },
  // models8 (2026-12-23, owner "Can we upgrade our prediction modeling"): challengers to the shown chances, registered before any held-out outcome was read.
  "2026-12-23-models8-bet-pick-pooled-held-out": {
    // The results file is written by scripts/models8-score.mjs from one saved estimates read (the bets14 pattern: not listed
    // as `file`, since its one export holds three entries under held.*); its registerId and verdict word are checked here.
    file: null, exportName: null, fields: [], name: "Whether the bet cards' own chance scores better when mixed toward the price by a weight fitted on the earlier period (held-out)",
    read: async () => {
      const r = (await import("./models8-results.ts")).models8Results;
      const c = r?.held?.pooled;
      if (!c) return { registerId: "2026-12-23-models8-bet-pick-pooled-held-out", verdict: "not yet run" as const, said: "Registered 2026-12-23 before any held-out outcome was read. Fitted on rows due before 2026-12-15, judged once on rows due 2026-12-15 to 2026-12-22. Expected: no improvement over the current chance." };
      if (c.registerId !== "2026-12-23-models8-bet-pick-pooled-held-out" || !["passed", "did not pass", "too few to tell"].includes(c.verdict)) throw new Error(`models8 pooled verdict "${String(c.verdict)}" is not one of the script's words`);
      const b = c.result?.brier;
      const said = b ? `Held-out ${c.result.n} rows over ${c.result.days} days: miss score ${b.challenger.toFixed(3)} against ${b.current.toFixed(3)} for the current chance (t ${c.result.vsCurrent.t?.toFixed(2) ?? "–"}, whole-register adjusted p ${c.adjustedP?.toFixed(2) ?? "–"}).${c.failed?.length ? ` Missed: ${c.failed.join("; ")}.` : ""}` : "Scored.";
      return { registerId: "2026-12-23-models8-bet-pick-pooled-held-out", verdict: c.verdict, said };
    },
  },
  "2026-12-23-models8-bet-pick-recalibrated-held-out": {
    // The results file is written by scripts/models8-score.mjs from one saved estimates read (the bets14 pattern: not listed
    // as `file`, since its one export holds three entries under held.*); its registerId and verdict word are checked here.
    file: null, exportName: null, fields: [], name: "Whether the bet cards' own chance scores better after a shrunk recalibration fitted on the earlier period (held-out)",
    read: async () => {
      const r = (await import("./models8-results.ts")).models8Results;
      const c = r?.held?.recalibrated;
      if (!c) return { registerId: "2026-12-23-models8-bet-pick-recalibrated-held-out", verdict: "not yet run" as const, said: "Registered 2026-12-23 before any held-out outcome was read. Same rows and periods as the pooled entry. Expected: no improvement over the current chance." };
      if (c.registerId !== "2026-12-23-models8-bet-pick-recalibrated-held-out" || !["passed", "did not pass", "too few to tell"].includes(c.verdict)) throw new Error(`models8 recalibrated verdict "${String(c.verdict)}" is not one of the script's words`);
      const b = c.result?.brier;
      const said = b ? `Held-out ${c.result.n} rows over ${c.result.days} days: miss score ${b.challenger.toFixed(3)} against ${b.current.toFixed(3)} for the current chance (t ${c.result.vsCurrent.t?.toFixed(2) ?? "–"}, whole-register adjusted p ${c.adjustedP?.toFixed(2) ?? "–"}).${c.failed?.length ? ` Missed: ${c.failed.join("; ")}.` : ""}` : "Scored.";
      return { registerId: "2026-12-23-models8-bet-pick-recalibrated-held-out", verdict: c.verdict, said };
    },
  },
  "2026-12-23-models8-btc15-recalibrated-held-out": {
    // The results file is written by scripts/models8-score.mjs from one saved estimates read (the bets14 pattern: not listed
    // as `file`, since its one export holds three entries under held.*); its registerId and verdict word are checked here.
    file: null, exportName: null, fields: [], name: "Whether the Bitcoin 15-minute chance scores better after a shrunk recalibration fitted on the earlier period (held-out)",
    read: async () => {
      const r = (await import("./models8-results.ts")).models8Results;
      const c = r?.held?.btc15;
      if (!c) return { registerId: "2026-12-23-models8-btc15-recalibrated-held-out", verdict: "not yet run" as const, said: "Registered 2026-12-23 before any held-out outcome was read. Fitted on windows due before 2026-12-15, judged once on windows due 2026-12-15 to 2026-12-22. Expected: no improvement over the current chance." };
      if (c.registerId !== "2026-12-23-models8-btc15-recalibrated-held-out" || !["passed", "did not pass", "too few to tell"].includes(c.verdict)) throw new Error(`models8 btc15 verdict "${String(c.verdict)}" is not one of the script's words`);
      const b = c.result?.brier;
      const said = b ? `Held-out ${c.result.n} rows over ${c.result.days} days: miss score ${b.challenger.toFixed(3)} against ${b.current.toFixed(3)} for the current chance (t ${c.result.vsCurrent.t?.toFixed(2) ?? "–"}, whole-register adjusted p ${c.adjustedP?.toFixed(2) ?? "–"}).${c.failed?.length ? ` Missed: ${c.failed.join("; ")}.` : ""}` : "Scored.";
      return { registerId: "2026-12-23-models8-btc15-recalibrated-held-out", verdict: c.verdict, said };
    },
  },
  "2026-12-23-models8-challengers-forward": { file: null, exportName: null, fields: [], name: "The three models8 challengers, parameters frozen, against their current models on rows made after registration (forward)", read: async () => ({ registerId: "2026-12-23-models8-challengers-forward", verdict: "running", said: "A forward record computed from stored rows made from 2026-12-23T06:00Z (no new writer). Judged once on 2027-02-15; counts only until then." }) },
  "2026-12-23-models8-wl-chance-shrunk-forward": { file: null, exportName: null, fields: [], name: "Whether the winners and losers model's shown chance beats the plain base rate on its live record (forward)", read: async () => ({ registerId: "2026-12-23-models8-wl-chance-shrunk-forward", verdict: "running", said: "A forward comparison on the parent's own labelled rows (2026-12-14-learn1-wl-model-forward), judged with the parent at 60 closed sessions or on 2027-06-30. Nothing graded yet." }) },
  "2026-12-23-models8-live-scorecard-read": { file: null, exportName: null, fields: [], name: "One dated read of every shown chance's and range's live record (descriptive)", read: async () => ({ registerId: "2026-12-23-models8-live-scorecard-read", verdict: "descriptive record", said: "Graded rows, Brier and log loss against each record's natural baseline, reliability bands and range coverage, with day-clustered errors; decides nothing and changes no verdict." }) },
  // ownerdec1 (owner 2026-12-23, "Yes on 1 and 2"): the Weather page's "Our pick" follows the exchange price from this date.
  "2026-12-23-ownerdec1-weather-pick-price-amendment": { file: null, exportName: null, fields: [], name: "Amendment: the Weather page's 'Our pick' follows the exchange price (owner decision, procedural)", read: async () => ({ registerId: "2026-12-23-ownerdec1-weather-pick-price-amendment", verdict: "descriptive record" as const, said: "Owner decision 2026-12-23: on Weather the pick shown is the crowd's likeliest range at the exchange price (weight b 0, was 1), because the site's own forecast scored Brier 0.125 against the price's 0.101 live (t 4.2). The own forecast is still stored and shown as context; every test reading it is unchanged, and each crowd row keeps the b it was written with, so the shown-pick record changes only from this date." }) },
  // weak1 (2026-12-23, owner "Can we audit every weakness you just mentioned 10 times and upgrade this each time", W2): bets14's stance trade with only its entry delay changed, registered before the scorer existed.
  "2026-12-23-weak1-stance-fast-entry-history": {
    // The results file is written by scripts/stance-variants-results.mjs from the job's kept answer (kv weak1-fast-entry-history), whole-register BH applied (weak2).
    file: "src/lib/weak2/stance-variants-results.ts",
    exportName: "weak1FastHistory",
    fields: ["registerId", "status", "verdict", "headline"],
    name: "Whether the bet-story stance trade pays after costs when entered at the first exchange tick within 60 minutes (history)",
    read: async (): Promise<Outcome> => {
      const h = (await import("./weak2/stance-variants-results.ts")).weak1FastHistory;
      if (!h) return { registerId: "2026-12-23-weak1-stance-fast-entry-history", verdict: "not yet run" as const, said: "Registered 2026-12-23 before any return under this rule was read. bets14's trade with one change: entry at the first stored tick within 60 minutes of the stance instead of the first quote within 24 hours (median 6.5 h). Scored once by the site's job after deploy. Expected: too few to tell or no edge after costs." };
      const words = ["passed", "did not pass", "too few to tell", "void"];
      if (h.registerId !== "2026-12-23-weak1-stance-fast-entry-history" || !words.includes(h.verdict)) throw new Error(`stance variant verdict "${String(h.verdict)}" is not one of the script's words`);
      return { registerId: h.registerId, verdict: h.verdict as "passed" | "did not pass" | "too few to tell" | "void", said: String(h.headline) };
    },
  },
  "2026-12-23-weak1-stance-fast-entry-forward": { file: null, exportName: null, fields: [], name: "Whether the bet-story stance trade pays after costs when entered at the first exchange tick within 60 minutes (forward)", read: async (): Promise<Outcome> => ({ registerId: "2026-12-23-weak1-stance-fast-entry-forward", verdict: "running", said: "Stories the site first knows from 2026-12-24 on, scored once on or after 2027-06-30 from the stored ticks, marks and results by the same rule. Nothing judged yet." }) },
  // weak2 (2026-12-23, owner "Can we audit every weakness you just mentioned 10 times and upgrade this each time"): the stance trade bought with a resting order, and a descriptive read of input age; registered before any outcome was read.
  "2026-12-23-weak2-stance-maker-entry-history": { file: null, exportName: null, fields: [], name: "Whether the bet-story stance trade pays after costs when bought with a resting order at the first exchange tick within 60 minutes and filled from the stored tape (history)", read: async (): Promise<Outcome> => ({ registerId: "2026-12-23-weak2-stance-maker-entry-history", verdict: "not yet run", said: "Registered 2026-12-23 before any fill, exit or return under this rule was read. bets14's trade with one change: a paper resting order at the side's own best price on the first stored tick within 60 minutes, filled only when the stored tape trades through it within 24 hours (unfilled orders cost nothing and are counted). Scored once by the site's job after deploy. Expected: too few to tell or no edge after costs." }) },
  "2026-12-23-weak2-stance-maker-entry-forward": { file: null, exportName: null, fields: [], name: "Whether the bet-story stance trade pays after costs when bought with a resting order at the first exchange tick within 60 minutes and filled from the stored tape (forward)", read: async (): Promise<Outcome> => ({ registerId: "2026-12-23-weak2-stance-maker-entry-forward", verdict: "running", said: "Stories the site first knows from 2026-12-24 on, scored once on or after 2027-06-30 from the stored ticks, trades, marks and results by the same rule. Nothing judged yet." }) },
  "2026-12-23-weak2-bet-input-age-read": {
    // Written by scripts/weak2-input-age.mjs from saved reads of the estimates table (read 2026-12-23T12:00Z); descriptive.
    file: "src/lib/weak2/input-age-results.ts",
    exportName: "weak2InputAge",
    fields: ["registerId", "verdict", "readAt", "rows", "props.byLag", "groups.Climate.rows", "groups.Economy.rows", "weather.rowsWithInputTimes"],
    name: "How old the props and weather inputs were when each bet chance was written, against the price (descriptive)",
    read: async (): Promise<Outcome> => {
      const r = (await import("./weak2/input-age-results.ts")).weak2InputAge;
      if (r.verdict !== "descriptive record") throw new Error(`input-age verdict "${String(r.verdict)}" is not the script's word`);
      const lag = (k: keyof typeof r.props.byLag) => { const b = r.props.byLag[k]; return b.n ? `${b.gap! > 0 ? "+" : ""}${b.gap} (n ${b.n}, ${b.days} days)` : "no graded rows yet"; };
      return { registerId: r.registerId, verdict: "descriptive record", said: `Read ${r.readAt.slice(0, 10)}: the props chance's Brier score minus the price's was ${lag("lag 0 (early)")} with a current season record and ${lag("lag 1-2 pooled")} with one or two weeks of games missing. ${r.weather.rowsWithInputTimes ? `${r.weather.rowsWithInputTimes} weather rows store their forecast's time` : "No weather row read stores its forecast's time yet"}; ${Object.values(r.groups).some((g) => g.withPriceTime > 0) ? "some groups store" : "no group stored"} the price's read time. Climate ${r.groups.Climate.rows} rows, written ${r.groups.Climate.firstMade.slice(0, 10)} to ${r.groups.Climate.lastMade.slice(0, 10)}; Economy ${r.groups.Economy.rows} rows, ${r.groups.Economy.gradedFirstDay} graded.` };
    },
  },
  // sig1 (2026-12-23, signals audit round 1 of 20): amendments entered before any affected outcome existed.
  "2026-12-23-sig1-laggard-dollar-volume": { file: null, exportName: null, fields: [], name: "Amendment: the likely-laggard list reads stored dollar volumes (Marketstack's rows, else the Screener's packs), because closes_daily holds none", read: async () => ({ registerId: "2026-12-23-sig1-laggard-dollar-volume", verdict: "running", said: "Amends where the monthly likely-laggard list reads volume for its $1M-a-day rule and its cost: closes_daily stores no volume, so every list would have been skipped with 0 eligible names. A missing session is missing, never 0; under 10 stored of 20 sessions is not eligible. No list existed when this was entered; nothing else changes." }) },
  "2026-12-23-sig1-insider-cluster-dollar-volume": { file: null, exportName: null, fields: [], name: "Amendment: the insider-cluster record reads stored dollar volumes, so a cluster is not called ineligible for a volume the store never kept", read: async () => ({ registerId: "2026-12-23-sig1-insider-cluster-dollar-volume", verdict: "running", said: "Amends the insider-cluster grader's $1M-a-day rule and its baseline to the same stored dollar volumes as the laggard list; a cluster written ineligible only because of the zero volume is decided again once, before any label. No cluster had a label when this was entered." }) },
  "2026-12-23-sig1-insider-evidence-known-by-close": { file: null, exportName: null, fields: [], name: "Amendment: Opportunities and Best buys count an insider purchase only once it was known by the session's close; Best buys waits for 95% of labels", read: async () => ({ registerId: "2026-12-23-sig1-insider-evidence-known-by-close", verdict: "running", said: "Amends the insider reading of the Opportunities and Best buys records: a Form 4 accepted or stored after the close no longer counts for that session, and an empty owner is not an insider; Best buys waits for 95% of its names' labels as Opportunities does. Rows written before the deploy stay as written; no session was graded." }) },
  // sig2 (2026-12-23, signals audit round 2 of 20): amendments and a descriptive read entered before any affected outcome existed, and the sig-12 scoring choices before its script read an outcome.
  "2026-12-23-sig2-pack-label-splits": { file: null, exportName: null, fields: [], name: "Amendment: a pack-based label that spans a stored split is left out, counted and named (a reverse split never reads as a gain)", read: async () => ({ registerId: "2026-12-23-sig2-pack-label-splits", verdict: "running", said: "Amends the labels of the every-listing indicator record, Opportunities, Best buys and the best-buy formula for listings outside the $1B+ scan: a pack is never re-based after a split, so a name with a stored split (Marketstack's or Yahoo's) between the two closes gets no label instead of a false +900% or -50%, is counted and named, and does not hold the session's grade back. No label existed when this was entered." }) },
  "2026-12-23-sig2-liquid-five-volumes": { file: null, exportName: null, fields: [], name: "Amendment: 'liquid' ($1M a day) needs the median of 5 or more stored sessions, not one heavy session", read: async () => ({ registerId: "2026-12-23-sig2-liquid-five-volumes", verdict: "running", said: "Amends the tradable reading of the every-listing record, Opportunities, Best buys and the formula: a one-session dollar volume (fewer than 5 stored, or Marketstack's last session) that would read liquid is unknown, so one heavy session does not make a thin name tradable. Sessions already recorded are graded as written." }) },
  "2026-12-23-sig2-best-tier-a-session": { file: null, exportName: null, fields: [], name: "Amendment: Best buys' tier A counts a passing rule's firing only for a BUY of the session it was read for", read: async () => ({ registerId: "2026-12-23-sig2-best-tier-a-session", verdict: "running", said: "Amends tier A of the Best buys record: a board or learned-rule firing counts only when its list or ratings view was read for the BUY's own session. Tier A was empty when this was entered, so no recorded row changes." }) },
  "2026-12-23-sig2-unlabelled-last-close-read": { file: null, exportName: null, fields: [], name: "The names Best buys and Opportunities leave unlabelled, read to their last stored close (descriptive)", read: async () => ({ registerId: "2026-12-23-sig2-unlabelled-last-close-read", verdict: "descriptive record", said: "Beside each record's hit rate: how many names had no close on the horizon day (a delisting, halt or stale feed), how many a split left out, and the others' excess over SPY to their last stored close after costs. Decides nothing and is never part of a mean, hit rate, t or judgement." }) },
  "2026-12-23-sig2-sig12-scoring-choices": { file: null, exportName: null, fields: [], name: "The FINRA short-volume test's scoring choices, fixed before its script read an outcome (procedure)", read: async () => ({ registerId: "2026-12-23-sig2-sig12-scoring-choices", verdict: "descriptive record", said: "The choices 2026-12-08-sig-12-finra-short-volume left to its script (z over each stock's own 60 FINRA sessions, the $5M-a-day universe without the $300M floor, weekly non-overlapping formations, halves, placebo, survivors-only kill), entered before scripts/backtest-sig12-shortvol.mjs read any outcome. Changes no claim, cost or pass rule." }) },
  "2026-12-23-audit16-gap-sightings-field-fee": { file: null, exportName: null, fields: [], name: "Amendment: a one-winner field counts as locking in money only after each exchange's published fee, rounded as the exchange rounds an order", read: async () => ({ registerId: "2026-12-23-audit16-gap-sightings-field-fee", verdict: "running", said: "Amends the gap sightings record (descriptive): a field's fee is a No on each outcome at its own rate, Kalshi's rounded up to the cent, Polymarket's at its listed rate (it was free in the stored list). Spells already written stay as written; cross pairs and ladders are unchanged." }) },
  // weak3 (owner 2026-12-24: "our pick needs to be unique", Weather "Yes, our own"): entered before any page shows the change or any split is computed.
  "2026-12-24-weak3-weather-pick-own-amendment": { file: null, exportName: null, fields: [], name: "Amendment: the Weather page's 'Our pick' is our own forecast again (owner decision, procedural)", read: async () => ({ registerId: "2026-12-24-weak3-weather-pick-own-amendment", verdict: "descriptive record" as const, said: "Owner decision 2026-12-24: on Weather the pick shown is the site's own corrected forecast again (weight b 1, was 0 since 2026-12-23), with the exchange price's range beside it. Each crowd row keeps the b it was written with, so the shown-pick record counts the day of price-following picks as they were shown." }) },
  "2026-12-24-weak3-weather-sharpened-forward": { file: null, exportName: null, fields: [], name: "Challenger, forward: our own Weather range chances raised to one power k, fitted then frozen at 0.65, which flattens them (registered as 'made sharper'; never the price)", read: async () => ({ registerId: "2026-12-24-weak3-weather-sharpened-forward", verdict: "running", said: "Registered 2026-12-24 with its expected answer before any forward row existed; judged once on 2027-02-15. Until then the forward record is filling in." }) },
  "2026-12-24-weak3-props-stat-recalibrated-forward": { file: null, exportName: null, fields: [], name: "Challenger, forward: our own Props chance recalibrated per stat (fitted then frozen; never the price)", read: async () => ({ registerId: "2026-12-24-weak3-props-stat-recalibrated-forward", verdict: "running", said: "Registered 2026-12-24 with its expected answer before any forward row existed; judged once on 2027-02-15. Until then the forward record is filling in." }) },
  "2026-12-24-weak3-pick-gap-why-read": {
    // Written by scripts/weak3-pick-gap.mjs from saved reads of the estimates table (models8's and weak2's); descriptive.
    file: "src/lib/weak3/pick-gap-results.ts",
    exportName: "weak3PickGap",
    fields: ["registerId", "verdict", "rows", "groups.Props.rows", "groups.Weather.rows", "groups.Props.all.gap", "groups.Weather.all.gap"],
    name: "Where our own Props and Weather chances lose to the price: calibration, resolution, lead time, stat and station (descriptive)",
    read: async (): Promise<Outcome> => {
      const r = (await import("./weak3/pick-gap-results.ts")).weak3PickGap;
      if (r.verdict !== "descriptive record") throw new Error(`pick-gap verdict "${String(r.verdict)}" is not the script's word`);
      const line = (g: "Props" | "Weather") => { const x = r.groups[g]; return `${g}: Brier ${x.ours!.brier} against the price's ${x.price!.brier} on ${x.rows} rows (gap ${x.all.gap}, t ${x.all.t}); calibration ${x.ours!.reliability} against ${x.price!.reliability}, resolution ${x.ours!.resolution} against ${x.price!.resolution}`; };
      return { registerId: r.registerId, verdict: "descriptive record", said: `${line("Props")}. ${line("Weather")}. Most of each gap is resolution (the price separates what happens from what does not better), not calibration.` };
    },
  },
  // sig3 (2026-12-23, signals audit round 3 of 20): amendments and a descriptive addition entered before any affected outcome existed.
  "2026-12-23-sig3-record-liquidity-basis": { file: null, exportName: null, fields: [], name: "Each recorded Opportunities, Best buys and formula name keeps the dollar volume and basis its liquidity was read from (descriptive)", read: async () => ({ registerId: "2026-12-23-sig3-record-liquidity-basis", verdict: "descriptive record", said: "From the deploy on, each recorded name also stores its dollar volume and whether it was a usual figure (5 or more stored sessions), one session or Marketstack's queue figure, so 'liquid' can be checked after the fact. Decides nothing; every grader reads the rows as before." }) },
  "2026-12-23-sig3-tier-a-board-sessions": { file: null, exportName: null, fields: [], name: "Amendment: Best buys' tier A reads the earnings list for its New York session and the options list for the session after its OCC day", read: async () => ({ registerId: "2026-12-23-sig3-tier-a-board-sessions", verdict: "running", said: "Amends tier A's session rule: the earnings-record list counts for the last session closed when the board was built (not the UTC calendar day), and the options top-fifth list for OCC day D counts only for a BUY of the next session, when OCC's file was public and when its history test entered. Tier A was empty when this was entered, so no recorded row changes." }) },
  "2026-12-23-sig3-laggard-list-in-force": { file: null, exportName: null, fields: [], name: "Amendment: Opportunities, Best buys and the formula read the likely-laggard list in force on the session, not the newest", read: async () => ({ registerId: "2026-12-23-sig3-laggard-list-in-force", verdict: "running", said: "Amends the laggard part of Opportunities and Best buys and the formula's veto: a session reads the newest list dated on or before it, so a list built on a later close cannot count. No list existed when this was entered." }) },
  "2026-12-23-sig3-squeeze-si-known-by-close": { file: null, exportName: null, fields: [], name: "Amendment: the squeeze records read only a short-interest report the site had seen by the session's close", read: async () => ({ registerId: "2026-12-23-sig3-squeeze-si-known-by-close", verdict: "running", said: "Amends the three squeeze forward records: the record of a session reads the newest FINRA report first seen by that session's close (the page still shows the newest), and stores which report it read. Recorded sessions stay as written." }) },
  "2026-12-24-sig3-own-cost-reread": { file: null, exportName: null, fields: [], name: "Best buys, Opportunities and the every-listing record re-read at the site's own cost line (descriptive, owner yes 2026-12-24)", read: async () => ({ registerId: "2026-12-24-sig3-own-cost-reread", verdict: "descriptive record", said: "Each graded session's names re-costed at the site's own line (2% a round trip under $5, 1% from $5 to $10, 0.5% above) beside the records' registered 1% and 0.5%. Expected lower means for names under $10. Decides nothing; the registered figures and judgements are unchanged." }) },
  "2026-12-24-sig3-family-placebo-gross-one-sided": { file: null, exportName: null, fields: [], name: "Amendment: the 16 unscored signals-2026-12-08 entries score their placebo before costs and enter the family BH one-sided (owner yes 2026-12-24)", read: async () => ({ registerId: "2026-12-24-sig3-family-placebo-gross-one-sided", verdict: "running", said: "For the family's 16 unscored entries only: the placebo is scored on the statistic before costs and counts paths in the claimed direction, so a cost alone no longer makes an entry void; the family BH takes each primary's one-sided p, so a wrong-signed result enters near 1. Pass rules are unchanged, and the 9 scored entries keep their scores and verdicts." }) },
  // weak4 (owner 2026-12-24: "our pick needs to be unique"; "Yes on everything"): four price-free challengers, entered before any forward row exists.
  "2026-12-24-weak4-weather-observed-today-forward": { file: null, exportName: null, fields: [], name: "Challenger, forward: our own Weather chance with the station correction moved toward today's observed miss (METAR running high so far; never the price)", read: async () => ({ registerId: "2026-12-24-weak4-weather-observed-today-forward", verdict: "running", said: "Registered 2026-12-24 with its expected answer before any forward row existed; judged once on 2027-02-15. Until then the forward record is filling in." }) },
  "2026-12-24-weak4-props-injury-news-forward": { file: null, exportName: null, fields: [], name: "Challenger, forward: our own Props chance with the stored injury report read in (the player's own listing and listed-out teammates; never the price)", read: async () => ({ registerId: "2026-12-24-weak4-props-injury-news-forward", verdict: "running", said: "Registered 2026-12-24 with its expected answer before any forward row existed; judged once on 2027-02-15. Until then the forward record is filling in." }) },
  "2026-12-24-weak4-gas-rbob-forward": { file: null, exportName: null, fields: [], name: "Challenger, forward: our own weekly gas forecast from stored inputs (EIA's weekly retail figure and the RBOB future), against carrying the last figure forward; never the price", read: async () => ({ registerId: "2026-12-24-weak4-gas-rbob-forward", verdict: "running", said: "Registered 2026-12-24 with its expected answer before any forward row existed; judged once on 2027-06-30. Until then the forward record is filling in." }) },
  "2026-12-24-weak4-rain-month-forward": { file: null, exportName: null, fields: [], name: "Challenger, forward: our own chance for the monthly rain questions from the rain so far and the forecast grid, in a month's last week; never the price as an input", read: async () => ({ registerId: "2026-12-24-weak4-rain-month-forward", verdict: "running", said: "Registered 2026-12-24 with its expected answer before any forward row existed; judged once on 2027-06-30. Until then the forward record is filling in." }) },
  // sig4 (2026-12-24, signals audit round 4 of 20): two amendments and one new forward record, entered before any affected outcome existed.
  "2026-12-24-sig4-value-list-in-force": { file: null, exportName: null, fields: [], name: "Amendment: Opportunities and Best buys read the Undervalued list in force on the session (built for an earlier session by its close), not the newest", read: async () => ({ registerId: "2026-12-24-sig4-value-list-in-force", verdict: "running", said: "Amends the value part of Opportunities and Best buys: each session's Undervalued BUY names are kept, and the record of a session reads the newest list for one of the 5 sessions before it that was built by its close, so a list built on later closes or later filings cannot count. Each record names the list sessions it read. No session had been graded when this was entered." }) },
  "2026-12-24-sig4-month-flags-session": { file: null, exportName: null, fields: [], name: "Amendment: in Best buys' tier A a board list dated by its month counts for that month's last session", read: async () => ({ registerId: "2026-12-24-sig4-month-flags-session", verdict: "running", said: "Amends tier A's session rule: the rule sweep's month-end flags, dated by month, count only for the month's last session, the close its history test entered at; before, the month was read as midnight on the 1st and counted for the session before the month began. Tier A was empty and the rule sweep not testable when this was entered." }) },
  "2026-12-24-sig4-si-change-forward": { file: null, exportName: null, fields: [], name: "Forward record: do stocks whose FINRA short interest rose most trail stocks that swing as much over 20 sessions? (expected: no edge)", read: async () => ({ registerId: "2026-12-24-sig4-si-change-forward", verdict: "running", said: "Each new FINRA report first seen after the entry is recorded once: every site stock's change in short interest, the top fifth (risers) and bottom fifth, entering at the first close after the record is written. Graded 20 sessions later against same-volatility stocks; judged once from 2027-12-31 with 20 or more graded reports. Expected answer written first: no edge." }) },
  // sig5 (2026-12-24, signals audit round 5 of 20): two amendments, entered before any affected row existed.
  "2026-12-24-sig5-picks-first-session-deadline": { file: null, exportName: null, fields: [], name: "Amendment: the Picks month-end may be written until the next month's first NYSE session, not its first weekday", read: async () => ({ registerId: "2026-12-24-sig5-picks-first-session-deadline", verdict: "running", said: "Amends the Picks engine's write deadline: a month's lists and rule flags may be written until 13:30 UTC on the next month's first NYSE session. For December 2026 that is 2027-01-04 instead of the New Year's Day holiday, so the month-end has 3.5 days instead of 13.5 hours and one refusal pause cannot lose it. No live month-end had been written when this was entered." }) },
  "2026-12-24-sig5-si-change-cost-close": { file: null, exportName: null, fields: [], name: "Amendment: the short-interest change record charges each name's cost at its entry close as traded, not on the split basis", read: async () => ({ registerId: "2026-12-24-sig5-si-change-cost-close", verdict: "running", said: "Clarifies the short-interest change record's cost: each name's cost bracket uses its entry session's close as stored that day, so a later split cannot move a $3 stock into a cheaper bracket. Returns and volatility stay on the split basis. No record existed when this was entered." }) },
  // sig6 (2026-12-24, signals audit round 6 of 20): one amendment, entered before any affected row had an outcome.
  "2026-12-24-sig6-monthly-on-time": { file: null, exportName: null, fields: [], name: "Amendment: a month counts in the model portfolio's forward record (and the Plays list's record) only when written before the next month's first session", read: async () => ({ registerId: "2026-12-24-sig6-monthly-on-time", verdict: "running", said: "Makes the registered 'written before the next month's prices exist' checkable: a month-end row counts only when the database's write time is before 13:30 UTC on the next month's first NYSE session; a later row is graded and shown, marked, and not counted. The model portfolio's first row (November 2026, written 2 December) and the Plays list's October 2026 row (written 30 November) are the late ones. No affected row was graded when this was entered." }) },
  "2026-12-24-sig6-windows-from-registration": { file: null, exportName: null, fields: [], name: "Amendment: a buying-window signal's own line counts windows opened from the record's start (2026-12-07) only", read: async () => ({ registerId: "2026-12-24-sig6-windows-from-registration", verdict: "running", said: "The 54 windows opened on 2026-12-04 were written on 2026-12-07 during that session, before the record's registered start, and are graded from the 12-04 close. They stay in the first-version line and leave each signal's own line. No window was graded when this was entered." }) },
  // audit20 (2026-12-24, audit track round 9 of 20): one amendment to a descriptive record, entered before the code it describes.
  "2026-12-24-audit20-gap-sightings-at-size": { file: null, exportName: null, fields: [], name: "Amendment: a cross pair or ladder counts as locking in money at the size on offer, each leg one order, past a first pair eaten by the round-up", read: async () => ({ registerId: "2026-12-24-audit20-gap-sightings-at-size", verdict: "running", said: "Amends the gap sightings record (descriptive): the walk down both books goes on past a first stretch eaten by Kalshi's round-up while a pair costs under a dollar before fees and keeps the run that locks in the most; a Kalshi ladder with a size on offer is logged by what its pairs lock in as one order a leg. Spells already written stay as written; fields are unchanged." }) },
  // audit21 ran it (no network, committed files only): scripts/audit21-register-fdr.mjs, m6's compute() unchanged.
  "2026-12-24-audit20-register-wide-fdr": { file: "src/lib/audit21/register-fdr-results.ts", exportName: "audit20RegisterFdr", fields: ["registerId", "cutoffId", "m", "judged", "passes", "expectedByChance", "chanceOfThisMany", "bhSurvivors", "perEntry", "wordChanged"], name: "The whole-register false-discovery count made again over today's register, for the edge page's family", read: async () => { const f = (await import("./audit21/register-fdr-results.ts")).audit20RegisterFdr; const ok = f.perEntry.filter((x) => x.word === "survives the whole-register correction").length; const not = f.perEntry.filter((x) => x.word === "does not survive the whole-register correction").length; return { registerId: f.registerId, verdict: "descriptive record", said: `Counted on ${f.generatedAt} over the register up to ${f.cutoffId} (${f.registerEntries} entries; the 2026-12-14 count covered ${f.previous.judged} judged tests): ${f.passes} of ${f.judged} judged tests passed at least in part, against about ${Math.round(f.expectedByChance)} expected by chance at 5% each; counting all ${f.m} tested parts, ${ok} of the ${f.perEntry.length} passes ${ok === 1 ? "survives" : "survive"} the correction, ${not} do not, and ${f.perEntry.length - ok - not} give no one-sided p to check. ${f.wordChanged.length ? `${f.wordChanged.length} passed ${f.wordChanged.length === 1 ? "entry's word differs" : "entries' words differ"} from the 2026-12-14 count.` : "No passed entry's word differs from the 2026-12-14 count."} Each pass keeps its own verdict.` }; } },
  // sig7 (2026-12-24, signals audit round 7 of 20): two owner-approved amendments, entered before any affected record was graded.
  "2026-12-24-sig7-one-class-per-company": { file: null, exportName: null, fields: [], name: "Amendment: Best buys and Opportunities hold one share class per company, the most liquid kept", read: async () => ({ registerId: "2026-12-24-sig7-one-class-per-company", verdict: "running", said: "Owner yes 2026-12-24. From the first session written with it, the session's BUYs are grouped by the SEC's company number (the stored ticker list) and one class stays: a tradable one first, then the larger dollar volume. BRK-A and BRK-B, and BH-A and BH, were both in earlier pools. Sessions already written stay as written; none was graded when this was entered." }) },
  "2026-12-24-sig7-scan-marketstack-liquidity": { file: null, exportName: null, fields: [], name: "Amendment: a $1B+ scan stock with no usable pack volume reads its liquidity from Marketstack's stored dollar volume", read: async () => ({ registerId: "2026-12-24-sig7-scan-marketstack-liquidity", verdict: "running", said: "Owner yes 2026-12-24. On 2026-12-23 all 235 unknown-liquidity scan BUYs were unknown because their refilled packs held fewer than 5 stored volumes, so the Best buys pool fell to 59. From the next written session those names read on Marketstack's stored figure (no new request). Nothing outside the scan changes; none was graded when this was entered." }) },
  // models1 (2026-12-24, prediction models audit round 1 of 20): the inventory read, entered before any of its splits was computed.
  "2026-12-24-models1-inventory-read": { file: null, exportName: null, fields: [], name: "Every forecast the site makes, scored live against the exchange price and a naive base rate (descriptive)", read: async () => ({ registerId: "2026-12-24-models1-inventory-read", verdict: "descriptive record" as const, said: "One read of the stored forecasts (2026-12-24): rows, grades, and for each bet group our own chance against the price and against the group's base rate, with the calibration and resolution split, ties with the price and inputs stamped after the write. Decides nothing; the figures are in research/models1/inventory.md." }) },
  "2026-12-24-models1-weather-nws-blend-forward": { file: null, exportName: null, fields: [], name: "Challenger, forward: our own Weather chance with its centre moved a quarter of the way to the Weather Service's own figure (never the price)", read: async () => ({ registerId: "2026-12-24-models1-weather-nws-blend-forward", verdict: "running", said: "Registered 2026-12-24 with its expected answer before any forward row existed; judged once on 2027-02-15. Until then the forward record is filling in." }) },
  "2026-12-24-models1-economy-no-copied-pick": { file: null, exportName: null, fields: [], name: "Amendment: an Economy card with no outside source shows no 'Our pick' instead of the crowd's (owner decision, procedural)", read: async () => ({ registerId: "2026-12-24-models1-economy-no-copied-pick", verdict: "descriptive record" as const, said: "Owner decision 2026-12-24: our pick never copies the price. Where no outside source states a chance, the Economy card shows the crowd's pick once and says this site has no pick of its own there. Rows keep what they were written with; no chance or verdict changes." }) },
  "2026-12-24-e2e1-polymarket-unknown-fee": { file: null, exportName: null, fields: [], name: "Amendment: a Polymarket listing that charges fees but gives no readable rate is stored as an unknown fee, not a free one", read: async () => ({ registerId: "2026-12-24-e2e1-polymarket-unknown-fee", verdict: "running", said: "The stored fee rate was 0 for such a listing, so every after-fees figure built on it treated the leg as free. It is now stored as unknown, which every reader charges at Polymarket's highest listed rate (5%). Rows already written stay as written; no verdict changes because of this entry." }) },
  // weak7 (owner yes 2026-12-24, item A): the rain challenger's new version with NOAA's rain normals, entered before any forward row exists; v1 is unchanged.
  "2026-12-24-weak7-rain-month-normals-forward": { file: null, exportName: null, fields: [], name: "Challenger, forward: our own chance for the monthly rain questions before a month's last week, from the rain so far, the forecast grid and NOAA's 1991-2020 rain normals for the days past it; never the price as an input", read: async () => ({ registerId: "2026-12-24-weak7-rain-month-normals-forward", verdict: "running", said: "Registered 2026-12-24 with its expected answer before any forward row existed or any normal was read; judged once on 2027-06-30 on the rows with more than 7 days of the month left. Until then the forward record is filling in." }) },
  // sig8 (2026-12-24, buy signals and indicators round 8 of 40): one descriptive read, entered before the records it reads were written.
  "2026-12-24-sig8-first-one-class-records-read": { file: null, exportName: null, fields: [], name: "The first Best buys and Opportunities records written under one class per company and the scan liquidity fallback (descriptive)", read: async () => ({ registerId: "2026-12-24-sig8-first-one-class-records-read", verdict: "descriptive record" as const, said: "One read of the 2026-12-24 session's Best buys and Opportunities records (written about 05:00Z on 2026-12-25): pool size, top 10, the share classes left out and the Undervalued list session read, against an answer written first. Decides nothing; the figures are in research/sig8/audit.md." }) },
  // audit21 (2026-12-24, audit track round 10 of 30): one amendment to a descriptive record, entered before the code it describes.
  "2026-12-24-audit21-gap-books-walked": { file: null, exportName: null, fields: [], name: "Amendment: the gap check walks Kalshi's whole book for every listed pair with a live gap, not only twelve", read: async () => ({ registerId: "2026-12-24-audit21-gap-books-walked", verdict: "running", said: "Amends the gap sightings record (descriptive): every listed cross pair with a live gap has Kalshi's book read through the exchange pacer (before, at most 12 a check), so a pair whose money sits below Kalshi's best price is logged at the depth on offer. A refusal or the check's time stops the reads, and the check says how many it read. Spells already written stay as written; ladders and fields are unchanged." }) },
  // models2 (2026-12-24, prediction models audit round 2): the forward plumbing read, entered before any of its counts was computed.
  "2026-12-24-models2-forward-plumbing-read": { file: null, exportName: null, fields: [], name: "The forward challengers' rows checked for plumbing, the Weather write hour, the Props season record's age and the buy records' grades (descriptive)", read: async () => ({ registerId: "2026-12-24-models2-forward-plumbing-read", verdict: "descriptive record" as const, said: "One read of the stored forecasts (2026-12-24 23:01Z): every registered price-free challenger's rows counted for duplicates, late inputs, ties with the price and version stamps; the Weather centre's miss by write hour; the Props season record's age at each write; which buy records hold graded rows. Decides nothing; the figures are in research/models2/audit.md." }) },
  // models2: a new version of the forward log's NBM and HRRR voices (station-shifted), and how an NFL favourite row grades a tie; both entered before any affected row or code.
  "2026-12-24-models2-weather-voices-station-shift-forward": { file: null, exportName: null, fields: [], name: "Challenger, forward: the forward log's NBM and HRRR figures with each one's own recent miss at the station added and its spread widened to that miss, against the same voice unshifted (never the price)", read: async () => ({ registerId: "2026-12-24-models2-weather-voices-station-shift-forward", verdict: "running", said: "Registered 2026-12-24 with its expected answer before any shifted figure existed; judged once on 2027-03-31 for each voice on its own. Until then the forward record is filling in." }) },
  "2026-12-24-models2-nfl-favourite-tie-void": { file: null, exportName: null, fields: [], name: "Amendment: an NFL game that ends level is graded void on the 'likelier team' rows, not as a miss (procedural)", read: async () => ({ registerId: "2026-12-24-models2-nfl-favourite-tie-void", verdict: "descriptive record" as const, said: "The rows grade the betting line's two-way win chance, which leaves ties out, so a tie is now void rather than a miss. Rows already graded stay as stored; one tie (Baltimore at Pittsburgh, 13 to 13, 2026-12-20) was graded a miss before this." }) },
  // models2 (owner YES 2026-12-25): a second injury-report read before the day's first kickoff, entered before the read existed.
  "2026-12-25-models2-injury-report-pre-kickoff-read": { file: null, exportName: null, fields: [], name: "Input timing, forward: one more read of the injury report 90 to 125 minutes before each game day's first kickoff, for the injury news record (same host, through the pacer)", read: async () => ({ registerId: "2026-12-25-models2-injury-report-pre-kickoff-read", verdict: "running", said: "Registered 2026-12-25 with its expected answer before the read existed: how often the game-day read finds a changed report is counted, and the rows written from it are judged with the injury news record's own rule, apart from it. Until then the record is filling in." }) },
  // e2e3 (2026-12-25, data and formulas end to end round 3 of 40): one amendment, entered before the code it describes.
  "2026-12-25-e2e3-board-cut-dollars": { file: null, exportName: null, fields: [], name: "Amendment: the bets board's 20,000-row cut ranks by dollars a day, so Kalshi contracts and Polymarket dollars are one unit", read: async () => ({ registerId: "2026-12-25-e2e3-board-cut-dollars", verdict: "running", said: "Amends the stored list the bets recorders choose from (owner yes 2026-12-25): the board keeps its 20,000 rows by dollars traded in the day (Kalshi contracts at the price, Polymarket dollars as given) instead of raw volume, which mixed contracts and dollars. Each record's rules and grades are unchanged; rows already written stay as written." }) },
  // models3 (2026-12-25, prediction models audit round 3): the one tie row's void (owner YES), and two forward versions, each entered before any row or code it describes.
  "2026-12-25-models3-nfl-tie-row-void": { file: null, exportName: null, fields: [], name: "Amendment: the one NFL 'likelier team' row graded a miss on a tie before the tie rule (Baltimore at Pittsburgh, 13 to 13, 2026-12-20) is re-marked void by that rule, with the owner's yes (procedural)", read: async () => ({ registerId: "2026-12-25-models3-nfl-tie-row-void", verdict: "descriptive record" as const, said: "Voided by the registered tie rule (2026-12-24-models2-nfl-favourite-tie-void) with the owner's yes of 2026-12-25: the row's hit becomes void and its stored grade is kept beside it, when the integrator runs the route once. No other row changes." }) },
  "2026-12-25-models3-props-injury-late-forward": { file: null, exportName: null, fields: [], name: "Challenger, forward: weak4's Props injury rule written again after the game day's pre-kickoff injury read, before each game's one-hour freeze, against the site's own chance (never the price)", read: async () => ({ registerId: "2026-12-25-models3-props-injury-late-forward", verdict: "running", said: "Registered 2026-12-25 with its expected answer before any row existed; judged once on 2027-02-15. Until then the forward record fills in." }) },
  "2026-12-25-models3-weather-voices-ensemble-forward": { file: null, exportName: null, fields: [], name: "Challenger, forward: our Weather chances with the centre at the plain mean of the forward log's station-shifted NBM and HRRR and the Weather Service's own figure, against the site's own chance (never the price)", read: async () => ({ registerId: "2026-12-25-models3-weather-voices-ensemble-forward", verdict: "running", said: "Registered 2026-12-25 with its expected answer before any row existed; the three voices were chosen on 11 stored climate dates, disclosed in the entry. Judged once on 2027-02-28. Until then the forward record fills in." }) },
  // audit22 (2026-12-25, audit track round 11 of 40; owner yes, item C): an amendment to a descriptive record, entered before the code it describes.
  "2026-12-25-audit22-gap-record-at-100": { file: null, exportName: null, fields: [], name: "Amendment: the gap record logs a cross pair and a ladder at no more than 100 contracts a side, the size the gaps list shows", read: async () => ({ registerId: "2026-12-25-audit22-gap-record-at-100", verdict: "running", said: "Amends the gap sightings record (descriptive): a cross pair's walk down both books stops at 100 pairs and a ladder is logged by what at most 100 of its pairs lock in, each leg one order, so the record and the page show one size. Pairs and ladders of 100 or fewer log as before; spells already written stay as written." }) },
  // audit22 (owner yes 2026-12-25, item D): an amendment to a descriptive record, entered before the code it describes.
  "2026-12-25-audit22-gap-fields-at-sets": { file: null, exportName: null, fields: [], name: "Amendment: a one-winner field is logged at its sets (at most 100), each leg one order, so a field eaten on one set but paying at its sets is logged", read: async () => ({ registerId: "2026-12-25-audit22-gap-fields-at-sets", verdict: "running", said: "Amends the gap sightings record (descriptive): a field whose sets are known is logged by what those sets (at most 100) lock in as one order a leg, at the published fees; before, only a field paying on one set was logged, at the one-set figure times its sets. A field with one set or no known size logs as before; spells already written stay as written." }) },
  // src2 (free sources round 2, 2026-12-25): the Chicago Fed's real-time forecast as a chance on the unemployment rungs, entered before any row existed.
  "2026-12-25-src2-cflmi-unemployment-chance-forward": { file: null, exportName: null, fields: [], name: "Unemployment rate, forward: a chance on each monthly rung from the Chicago Fed's real-time forecast alone (cflmi-ue-v1), against the price", read: async () => ({ registerId: "2026-12-25-src2-cflmi-unemployment-chance-forward", verdict: "running", said: "Registered 2026-12-25 with its expected answer (the price as good or better) before any row existed: each rung's chance is written from the bank's forecast with a spread fixed in advance, graded from the exchange's settlement, and judged at 60 graded pairs or after 2027-12-31. Until then the record is filling in." }) },
  // e2e4: the squeeze chart parts counted by NYSE session (a new version, descriptive) and the SEC twelve months' figures from the same fiscal year (amendment), entered before the code.
  "2026-12-25-e2e4-squeeze-chart-by-session": { file: null, exportName: null, fields: [], name: "The squeeze watch's two chart parts counted by NYSE session beside the position count (descriptive, new version)", read: async () => ({ registerId: "2026-12-25-e2e4-squeeze-chart-by-session", verdict: "descriptive record" as const, said: "Each session, beside squeeze-v1's record: the 20-session average and 5-session rise counted by NYSE session (not read across a missing session) against the position count, per stock. Decides nothing; read once after 20 sessions. Squeeze-v1, v2 and v3 keep their parts as registered." }) },
  "2026-12-25-e2e4-sec-ttm-same-twelve-months": { file: null, exportName: null, fields: [], name: "Amendment: a twelve-month figure one quarter lacks is the fiscal year's own when the four quarters are that year", read: async () => ({ registerId: "2026-12-25-e2e4-sec-ttm-same-twelve-months", verdict: "running", said: "Part of the forward tests that read the Undervalued list. When the newest four quarters end on the fiscal year's end, a figure one quarter lacks is the year's filed figure for the same twelve months; otherwise it stays not known. Records already written and graded stay as they are." }) },
  // models4 (2026-12-25, prediction models audit round 4): two descriptive reads, each entered with its expected answer before any figure it names exists.
  "2026-12-25-models4-weather-obs-trail-read": { file: null, exportName: null, fields: [], name: "Descriptive: each Weather row stores its station's observed temperatures so far that day, so the observation-trend idea can be measured before any model reads it", read: async () => ({ registerId: "2026-12-25-models4-weather-obs-trail-read", verdict: "descriptive record" as const, said: "Registered 2026-12-25 with its expected answer before any trail was stored: the trail is checked for plumbing, then one fixed measurement is read on 2027-01-20. No chance changes; a model from it would be its own entry." }) },
  "2026-12-25-models4-props-current-record-read": { file: null, exportName: null, fields: [], name: "Descriptive: the Props gap to the price re-read on rows written from a current season record", read: async () => ({ registerId: "2026-12-25-models4-props-current-record-read", verdict: "descriptive record" as const, said: "Registered 2026-12-25 with its expected answer before any such row was graded: most of the scored Props record was written while the season record stood at week 12. Read on 2027-01-12. No chance changes." }) },
  // audit23 (2026-12-25, audit track round 12 of 40): two entries, each before its code and before any count is read.
  "2026-12-25-audit23-gap-reading-by-rule": { file: null, exportName: null, fields: [], name: "Amendment: the gap record's 2027-03-06 reading is also given per rule, each spell under the rule in force at its first sighting", read: async () => ({ registerId: "2026-12-25-audit23-gap-reading-by-rule", verdict: "running", said: "Amends the gap sightings record (descriptive): the registered reading is written as registered over every spell, and beside it the same reading per source, kind and rule (a spell belongs to the rule in force at its first sighting; the 3 hours after a rule reached main are counted apart). Nothing about what is logged changes." }) },
  "2026-12-25-audit23-settlement-cross-check": { file: null, exportName: null, fields: [], name: "Our stored outcomes checked against the exchanges' own settled results, from the grading requests already sent (descriptive)", read: async () => ({ registerId: "2026-12-25-audit23-settlement-cross-check", verdict: "running", said: "Registered 2026-12-25 with its expected answer before the code: each settled market read again on a field our verdict does not use, stored results asked again a day later in the grading requests' free places, and every graded bet record graded again from today's results. Differences are listed for the owner and never applied. Until then the check is filling in." }) },
  // src3 (2026-12-25, free sources round 3 of 10, G2): a descriptive check, entered before its code and before any count is read.
  "2026-12-25-src3-kalshi-archive-settle": { file: null, exportName: null, fields: [], name: "Kalshi's settled-market archive read for the markets the grader can no longer reach, and old stored results checked against both exchanges (descriptive)", read: async () => ({ registerId: "2026-12-25-src3-kalshi-archive-settle", verdict: "running", said: "Registered 2026-12-25 with its expected answer before the code: Kalshi markets the grader keeps asking but that Kalshi has moved to its archive are settled from the archive by the grader's own rule, and a daily sample of stored results 30 to 200 days old is asked again on both exchanges. Differences are listed for the owner and never applied. Until then the check is filling in." }) },
  // models5 (2026-12-25, prediction models audit round 5): one forward version, entered with its expected answer before any row or code it describes.
  "2026-12-25-models5-props-injury-team-week-forward": { file: null, exportName: null, fields: [], name: "Challenger, forward: weak4's Props injury rule with the week being played read per team (a team's report counts until that team has played the week), at the daily write and after the game day's pre-kickoff read, against the site's own chance (never the price)", read: async () => ({ registerId: "2026-12-25-models5-props-injury-team-week-forward", verdict: "running", said: "Registered 2026-12-25 with its expected answer before any row existed; judged once on 2027-02-15. Until then the forward record fills in." }) },
  // e2e6 (data and formulas end to end, round 6): two amendments, entered before the code: the Opportunities and Best buys records keep their own counts at the write, and the squeeze session record's third part (volume, board rows).
  "2026-12-25-e2e6-record-write-counts": { file: null, exportName: null, fields: [], name: "Amendment: the Opportunities and Best buys records keep, at the write, every BUY read and why each one left out was left out", read: async () => ({ registerId: "2026-12-25-e2e6-record-write-counts", verdict: "running", said: "Part of the Opportunities and Best buys forward tests. Each session's record now keeps how many BUY rows it was made from, how much of the session was read, and how many were left out as of a later session, outside the registered data or another share class; the names a record holds are unchanged. Records already written stay as they are." }) },
  "2026-12-25-e2e6-squeeze-rvol2-by-session": { file: null, exportName: null, fields: [], name: "The squeeze session record's third part: the 2x-volume part counted by NYSE session on board rows, and the sessions each board chart is missing (descriptive)", read: async () => ({ registerId: "2026-12-25-e2e6-squeeze-rvol2-by-session", verdict: "descriptive record" as const, said: "Beside squeeze-v1's record, each board row also keeps the 2x-volume part counted by NYSE session (not read across a missing session) and how many of its last 55 sessions the chart is missing. Decides nothing; read with the session record after 20 sessions. Squeeze-v1, v2 and v3 keep their parts as registered." }) },
  "2026-12-25-e2e6-futures-rolls-kept-joined": { file: null, exportName: null, fields: [], name: "Amendment: a futures contract roll, once found, stays joined on later reads, so the stored RBOB week change never spans two contracts", read: async () => ({ registerId: "2026-12-25-e2e6-futures-rolls-kept-joined", verdict: "running", said: "Part of the gas forecast's forward test (and the Commodities tab's figures). A roll is joined on the day it is the newest bar, as before, and from then on its gap is kept and laid on the older closes, so a week or month change after a roll compares one contract. Rows already written stay as they are." }) },
  // src4 (free sources round 4, 2026-12-25): the props gate reads Kalshi's archive for archived events (amendment), and Sleeper's pre-kickoff lists laid on the Props lines (descriptive forward), each entered before the code.
  "2026-12-25-src4-props-gate-archive-amendment": { file: null, exportName: null, fields: [], name: "Amendment: the props gate reads an archived event's markets and T-6h candles from Kalshi's archive instead of writing it done with nobody in it (procedural)", read: async () => ({ registerId: "2026-12-25-src4-props-gate-archive-amendment", verdict: "descriptive record" as const, said: "Registered 2026-12-25 before the code: an event the live market list answers with nothing is archived, not empty, so it is no longer written done; with the switch on it is read from Kalshi's archive by the same T-6h rule. The quote's definition, the weeks and the pass rule are unchanged." }) },
  "2026-12-25-src4-sleeper-props-pre-kickoff-forward": { file: null, exportName: null, fields: [], name: "Props, forward: lines whose player is on Sleeper's 24-hour drop list 1 to 4 hours before kickoff, against the price (sleeper-props-v1, descriptive)", read: async () => ({ registerId: "2026-12-25-src4-sleeper-props-pre-kickoff-forward", verdict: "running", said: "Registered 2026-12-25 with its expected answer (the price has already taken the drop list's news in) before any row existed: each Props line is written once before kickoff with the Sleeper list its player is on, graded from the exchange's settlement, and judged at 40 graded drop-listed lines over 4 game days or after 2027-02-16." }) },
  // audit24 (2026-12-25, audit track round 13 of 40): two entries, each before its code and before any count is read.
  "2026-12-25-audit24-bar-volume-gaps": { file: null, exportName: null, fields: [], name: "How often a stored stock chart lacks a session the stock bar parser dropped for an empty volume, and which records read those bars (descriptive)", read: async () => ({ registerId: "2026-12-25-audit24-bar-volume-gaps", verdict: "running", said: "Registered 2026-12-25 with its expected answer before the code: the stored Under $10 charts' missing NYSE sessions inside their spans and their newest bars behind the read's session, each judged by the second price store. Descriptive; nothing is changed by it. Until the first read the count is filling in." }) },
  "2026-12-25-audit24-bars-b2-proposal": { file: null, exportName: null, fields: [], name: "Proposed second stock bar parser: a bar with a good close and no volume is kept, its volume marked not known", read: async () => ({ registerId: "2026-12-25-audit24-bars-b2-proposal", verdict: "not yet run", said: "A proposal registered with its expected answer before any record reads it. Wired to nothing: the registered parser reads as before, and a later entry with an owner yes would run it as a shadow first." }) },
  // e2e7 (2026-12-25, data and formulas end to end round 7 of 40): a clarifying amendment, entered before any spell row is read by it.
  "2026-12-25-e2e7-gap-spells-joined-reading": { file: null, exportName: null, fields: [], name: "Amendment: the gap record's 2027-03-06 reading is also given on spells joined across one missed check, with how each seen-once spell ended", read: async () => ({ registerId: "2026-12-25-e2e7-gap-spells-joined-reading", verdict: "running", said: "Amends the gap sightings record (descriptive): the registered reading and its per-rule rows are written as registered, and beside them the same reading on spells of one key joined when at most one regular check ran between them (the check now runs about every 30 minutes, so one missed check ends every open spell under the 50-minute rule). Nothing about what is logged changes." }) },
  // src5 (free sources round 5, 2026-12-25): two procedural amendments of the props gate, each entered before the code.
  "2026-12-25-src5-props-gate-settlement-value": { file: null, exportName: null, fields: [], name: "Amendment: Kalshi's settlement value kept beside every props gate unit that settled neither yes nor no (procedural, scores nothing)", read: async () => ({ registerId: "2026-12-25-src5-props-gate-settlement-value", verdict: "descriptive record" as const, said: "Registered 2026-12-25 before the code: the 36 practice-week units Kalshi settled as a part value are read once on Kalshi's own settlement fields and kept beside the frozen units, which are never rewritten. How such a unit is scored is not decided by this entry." }) },
  "2026-12-25-src5-event-candles-same-quote": { file: null, exportName: null, fields: [], name: "Amendment: the props gate may read one event's candles in one request, only after a check that every frozen quote comes out the same (procedural)", read: async () => ({ registerId: "2026-12-25-src5-event-candles-same-quote", verdict: "descriptive record" as const, said: "Registered 2026-12-25 with its expected answer (the same quote on every rung) before the code: the switch stays off until a dry check compares at least 100 frozen rungs over 2 events with no difference." }) },
  // models7 (prediction models round 7, 2026-12-25): the props gate's freeze trigger and disclosure, entered before the model's code.
  "2026-12-25-models7-props-gate-freeze-trigger": { file: null, exportName: null, fields: [], name: "Amendment: the props gate's model and b are frozen on the first deploy of the build that makes them, fitted on the practice weeks only (procedural)", read: async () => ({ registerId: "2026-12-25-models7-props-gate-freeze-trigger", verdict: "descriptive record" as const, said: "Registered 2026-12-25 before the model's code, with its expected answer: the model is built after weeks 13 to 16 were played, but no exam unit is read until a one-time write freezes b, fitted on weeks 9 to 12 only. Part-value settlements are left out of both sides. Every pass bar, the unit, the weeks and the void line are unchanged." }) },
  // sig13 (owner yes 2026-12-25 20:47Z): blank-check listings near the cash in trust are left out of three buy records, entered before the code.
  "2026-12-25-sig13-blank-check-trust-band": { file: null, exportName: null, fields: [], name: "Amendment: blank-check listings trading near the cash held in trust are not read, and are left out of Opportunities, Best buys and the wide forward record", read: async () => ({ registerId: "2026-12-25-sig13-blank-check-trust-band", verdict: "running", said: "Owner yes 2026-12-25. From the first session written with it, a listing whose name marks a blank-check company and whose close is $9.50 to $12.50 is shown as not read (it trades near the cash held in trust) and left out of the three records and their placebo pools; each record row lists the names it left out. On 2026-12-24, 22 such BUYs; Opportunities and the wide record held two. Sessions already written stay as written; none was graded when this was entered." }) },
  // e2e8 (2026-12-25, data end to end round 8 of 40): owner yes 20:47Z; entered before its code and before any spell is logged under it.
  "2026-12-25-e2e8-gap-spell-two-missed": { file: null, exportName: null, fields: [], name: "Amendment: a gap spell ends only after two missed checks, from its deploy on", read: async () => ({ registerId: "2026-12-25-e2e8-gap-spell-two-missed", verdict: "running", said: "Amends the gap sightings record (descriptive), forward only: a sighting continues its spell unless two or more of its check's rows were written since the spell's last sighting. A check that wrote no row is not counted; a thin check counts as one miss. Spells first seen from the rule's first deployed check are read as their own rule; every spell logged before is unchanged." }) },
  "2026-12-26-audit26-squeeze-under10-chart-for-session": { file: null, exportName: null, fields: [], name: "Amendment: the squeeze records take each Under $10 row from a chart read after the session settled, and wait for those reads (procedural)", read: async () => ({ registerId: "2026-12-26-audit26-squeeze-under10-chart-for-session", verdict: "running", said: "Amends the three squeeze forward records and the session-counted record: an Under $10 chart read during a session ends at the session before, each chart is read once per session after the close, and a session's records wait for those reads (at most 6 hours after the close). Before, about half the Under $10 rows were left out as a session behind and some were scored on an intraday price. Recorded sessions stay as written." }) },
  // models8 (prediction models round 8, 2026-12-26): how the props gate's exam units get their three chances, entered before any exam input is read.
  "2026-12-26-models8-props-gate-exam-reader": { file: null, exportName: null, fields: [], name: "Amendment: how the props gate's exam units get their stacked, shuffled and lagged chances, and a read-only reader that scores nothing (procedural)", read: async () => ({ registerId: "2026-12-26-models8-props-gate-exam-reader", verdict: "descriptive record" as const, said: "Registered 2026-12-26 after the freeze and before any exam unit, exam injury report or exam box score was read: the stacked chance uses the frozen b and model; the exam weeks' injury report is read once after the freeze and a week not yet read waits; placebo (2) draws a same-position teammate's inputs 200 times with a fixed seed; placebo (3) lags every input one week. The reader prints counts and a hash, never a score or a verdict." }) },
  // models8: the Weather challengers' write time is stamped after the board read (procedural).
  "2026-12-26-models8-weather-challengers-write-time": { file: null, exportName: null, fields: [], name: "Amendment: the daily crowd write stamps its write time after it reads the Weather board, so wx-nws-v1 and wx-ens-v1 are no longer silenced by their own clock (procedural)", read: async () => ({ registerId: "2026-12-26-models8-weather-challengers-write-time", verdict: "descriptive record" as const, said: "Registered 2026-12-26 before the fix, with its expected answer: on 12-26 both Weather challengers were silent on every row (board read after the write) because the write time was taken before a fresh board read. The stamp now follows the read; no formula, cell, pass rule or judging date changes, and no written row changes." }) },
  // sig14 (2026-12-26): which stored rows the squeeze session record's 20-session read counts, entered before the code.
  "2026-12-26-sig14-sessions-read-v1-stocks": { file: null, exportName: null, fields: [], name: "Amendment: the squeeze session record's read counts only the stocks squeeze-v1 stored for the same session (procedural)", read: async () => ({ registerId: "2026-12-26-sig14-sessions-read-v1-stocks", verdict: "descriptive record" as const, said: "Registered 2026-12-26 before the code: the 2026-12-24 session record was written a day late with 313 rows against squeeze-v1's 71, so the read keeps only v1's stocks (and leaves out that record's board rows, read before the session parts existed). Nothing stored is rewritten; the 2% line and the read date are unchanged." }) },
  // src6 (free sources round 6, 2026-12-26): the props gate's exam injury lists read by the site itself, entered before the code.
  "2026-12-26-src6-props-exam-injury-site-read": { file: null, exportName: null, fields: [], name: "Amendment: the props gate's exam weeks' injury lists may come from the site's own weekly read, append-only, after the freeze (procedural, scores nothing)", read: async () => ({ registerId: "2026-12-26-src6-props-exam-injury-site-read", verdict: "descriptive record" as const, said: "Registered 2026-12-26 before the code: the site reads nflverse's injury file once a completed exam week is not yet kept, only after the freeze and with its switch on; a kept week is never rewritten, and weeks committed by hand come first. Expected: weeks 13 to 15 match the committed lists." }) },
  // e2e9 (2026-12-26, data end to end round 9 of 40): two input amendments, each entered before the code.
  "2026-12-26-e2e9-futures-tab-kept-rolls-direction": { file: null, exportName: null, fields: [], name: "Amendment: the commodity direction record's volatility and 52-week inputs read one contract across a futures roll once the roll has been seen", read: async () => ({ registerId: "2026-12-26-e2e9-futures-tab-kept-rolls-direction", verdict: "running", said: "Part of the commodity direction record's forward test. The Futures tab now lays the contract rolls the Commodities tab has kept on its own closes, so a roll is not read as a day's move in the 20-day volatility or the 52-week range. Each changed row also keeps the event as it would have been without the kept rolls. Rows already written stay as they are." }) },
  "2026-12-26-e2e9-futures-tab-kept-rolls-roll-clean": { file: null, exportName: null, fields: [], name: "Amendment: the roll-clean commodity direction record's 52-week edge reads one contract across a futures roll once the roll has been seen", read: async () => ({ registerId: "2026-12-26-e2e9-futures-tab-kept-rolls-roll-clean", verdict: "running", said: "Part of the roll-clean commodity direction record's forward test. Its 52-week place now reads the kept contract rolls laid on the Futures tab's closes; its roll days, volatility and grade are unchanged. Each changed row also keeps the event as it would have been without them. Rows already written stay as they are." }) },
  "2026-12-26-e2e9-roll-clean-roll-day-raw-step": { file: null, exportName: null, fields: [], name: "Amendment: the roll-clean commodity direction record tells a roll day from the futures series' own last step again, not from the step after the Futures tab joined the roll", read: async () => ({ registerId: "2026-12-26-e2e9-roll-clean-roll-day-raw-step", verdict: "running", said: "Part of the roll-clean commodity direction record's forward test. Since 2026-12-14 the Futures tab joins a contract roll on the day it happens, which hid that day's jump from this record's roll-day test; the test now reads the step before the join, as registered. Rows already written stay as they are." }) },
  // sig15 (2026-12-26, buy signals round 15 of 40): the blank-check corpus test, entered before the code and before any corpus row is read.
  "2026-12-26-sig15-blank-check-corpus": { file: null, exportName: null, fields: [], name: "Corpus test: can a blank-check company named otherwise be told apart near $10 (descriptive; widens nothing by itself)", read: async () => ({ registerId: "2026-12-26-sig15-blank-check-corpus", verdict: "descriptive record" as const, said: "Registered 2026-12-26 before the code: near-$10 Screener rows labelled from stored SEC data only (SIC 6770, else revenue on file), split in two by a hash of the symbol; three wider rules judged on the held-out half at 0.95 precision with at least 300 labelled rows. Changes no record; a rule that clears needs its own amendment." }) },
  // sig16 (2026-12-26, buy signals round 16 of 40): the corpus test's SIC label read from either SEC reader's kept copy, entered before the code.
  "2026-12-26-sig16-corpus-sic-source": { file: null, exportName: null, fields: [], name: "Clarification: the blank-check corpus test's SIC label also comes from the filing-list backfill's kept copy (same SEC field; labels, split, rules and bar unchanged)", read: async () => ({ registerId: "2026-12-26-sig16-corpus-sic-source", verdict: "descriptive record" as const, said: "Registered 2026-12-26 before the code: the SIC code the company's SEC filing list states, kept by the Form 4 reader or else by the filing-list backfill (reached by the security master's CIK). The corpus test's labels, split, rules, choice and bar are unchanged; no read is re-scored." }) },
  // bp2 (beat the price, round 2 of 30, 2026-12-26): the Props role challenger and the read-only scoreboard, entered before the code.
  "2026-12-26-bp2-props-role-forward": { file: null, exportName: null, fields: [], name: "Challenger, forward: the site's own Props chance moved by the player's role (recent share of his team's carries or targets, and the share of teammates listed out handed to him), against the site's own chance (never the price)", read: async () => ({ registerId: "2026-12-26-bp2-props-role-forward", verdict: "running", said: "Registered 2026-12-26 with its expected answer before any row existed; judged once on or after 2027-02-16, after the props gate decides. Until then the forward record fills in." }) },
  "2026-12-26-bp2-scoreboard-read": { file: null, exportName: null, fields: [], name: "Descriptive: the read-only scoreboard of the site's own chance against the price, by group, stat, station, hours left and disagreement (no pass or fail)", read: async () => ({ registerId: "2026-12-26-bp2-scoreboard-read", verdict: "descriptive record" as const, said: "Registered 2026-12-26 before the route's code: it reads only the crowd rows' own shown chance and price, never a forward challenger's field or another kind, and decides nothing." }) },
  // bp3 (beat the price, round 3 of 30, 2026-12-26): the sportsbook-informed and the count-shaped Props challengers, entered before the code.
  "2026-12-26-bp3-props-book-forward": { file: null, exportName: null, fields: [], name: "Challenger, forward: the site's own Props chance re-centred on the stored sportsbook line (else the game line's implied team points), against the site's own chance", read: async () => ({ registerId: "2026-12-26-bp3-props-book-forward", verdict: "running", said: "Registered 2026-12-26 with its expected answer before any row existed (owner decision 12-26: sportsbook lines may feed our own Props chance); judged once on or after 2027-02-16, after the props gate decides. Never reads the exchange price. Until then the forward record fills in." }) },
  "2026-12-26-bp3-props-book-v2-forward": { file: null, exportName: null, fields: [], name: "Challenger, forward: props-book-v1 with its sportsbook anchor made exact (one log-odds correction), against the site's own chance", read: async () => ({ registerId: "2026-12-26-bp3-props-book-v2-forward", verdict: "running", said: "Registered 2026-12-26 with its expected answer before any row of it or of v1 existed; v1 is judged too, as registered. Judged once on or after 2027-02-16, after the props gate decides. Never reads the exchange price." }) },
  "2026-12-26-bp3-props-count-forward": { file: null, exportName: null, fields: [], name: "Challenger, forward: a count model for Props receptions (targets times catch rate through a negative binomial tail, the props gate's frozen player model), against the site's own chance", read: async () => ({ registerId: "2026-12-26-bp3-props-count-forward", verdict: "running", said: "Registered 2026-12-26 with its expected answer before any row existed; price-free; judged once on or after 2027-02-16, after the props gate decides. Until then the forward record fills in." }) },
  // e2e10 (2026-12-26, data end to end round 10 of 40): what a Props row's hoursLeft measures, and a kickoff field, entered before the writer change.
  "2026-12-26-e2e10-props-hours-to-kickoff": { file: null, exportName: null, fields: [], name: "Disclosure: a Props row's hours left run to the exchange's close, 48 hours after kickoff; new rows also store the kickoff (no chance, grade or verdict changes)", read: async () => ({ registerId: "2026-12-26-e2e10-props-hours-to-kickoff", verdict: "descriptive record" as const, said: "Registered 2026-12-26 before the writer change: Kalshi closes each NFL player contract 48 hours after kickoff, so a Props row's hours left is its hours to kickoff plus 48. New rows also store the kickoff and the hours to it, from the same board as their price. A read-only route traces the rows; nothing is re-scored." }) },
  // audit27 (2026-12-26, data, formulas and grading round 16 of 40): the Weather board and its ledger rows traced, entered before the code and before any live row is read.
  "2026-12-26-audit27-weather-trace": { file: null, exportName: null, fields: [], name: "Check: the Weather board's chances and its written rows re-derived from their own inputs, and their grades from the settled readings (descriptive)", read: async () => ({ registerId: "2026-12-26-audit27-weather-trace", verdict: "descriptive record" as const, said: "Registered 2026-12-26 before the code: each written Weather row's chance re-derived from one centre and spread per city and day, its grade from the settled temperature, the Record page's Weather scores from the rows, and the board's shown chances from its kept forecast and station record. Changes no record." }) },
  // bp4 (beat the price, round 4 of 30, 2026-12-26): the settlement-day Weather chance and the btc15 quote stored on the row, entered before the code.
  "2026-12-26-bp4-weather-settlement-day-forward": { file: null, exportName: null, fields: [], name: "Challenger, forward: on the settlement day, the Weather range chance that knows the airport's highest reading so far, against the site's own same-day chance", read: async () => ({ registerId: "2026-12-26-bp4-weather-settlement-day-forward", verdict: "running", said: "Registered 2026-12-26 with its expected answer before any settlement-day row existed (owner decision 12-26: a settlement-day Weather write is allowed); judged once on 2027-03-01. Never reads the exchange price. Until then the forward record fills in." }) },
  "2026-12-26-bp4-btc15-exchange-quote-forward": { file: null, exportName: null, fields: [], name: "Comparison, forward: the Bitcoin 15-minute chance against Kalshi's own price for the same window, read by the same write", read: async () => ({ registerId: "2026-12-26-bp4-btc15-exchange-quote-forward", verdict: "running", said: "Registered 2026-12-26 with its expected answer before any btc15 row carried a quote (owner decision 12-26: store Kalshi's 15-minute Bitcoin quote on each window); read at 500 pairs. Until then the Bitcoin chance is untested against the exchange price." }) },
  // bp5 (beat the price, round 5 of 30, 2026-12-26): the Weather centre from the National Blend of Models' station median, entered before the code.
  "2026-12-26-bp5-weather-nbm-centre-forward": { file: null, exportName: null, fields: [], name: "Challenger, forward: the Weather range chance centred on the National Blend of Models' own station median (read once a day), against the site's own chance", read: async () => ({ registerId: "2026-12-26-bp5-weather-nbm-centre-forward", verdict: "running", said: "Registered 2026-12-26 with its expected answer before any row existed (owner decision 12-26: NOAA's blend station text may be read once a day); price-free; off until the integrator's dry read and switch; judged once on 2027-03-15. Until then the forward record fills in." }) },
  // audit28 (2026-12-26, data, formulas and grading round 17 of 40): the METAR running high's age measured by its newest report, entered before the code.
  "2026-12-26-audit28-metar-newest-report-age": { file: null, exportName: null, fields: [], name: "Amendment: the two Weather records that read the airport's running high (settlement day, observed today) also need the newest report to be under 90 minutes old, from its deploy on", read: async () => ({ registerId: "2026-12-26-audit28-metar-newest-report-age", verdict: "descriptive record" as const, said: "Amends wx-sday-v1 and wx-obs-v1, forward only: the stored airport reports were checked by when they were fetched, but one fetch on 12-26 held reports six hours old, so five settlement-day station-hours used a morning high. From the deploy on, a read whose newest report is over 90 minutes old makes the version silent and says so. No judge date, bar or written row changes." }) },
  // algo1 (the learning engine, round 1 of 75, 2026-12-26): the nightly history scan, drift watch and proposals table, entered before the code.
  "2026-12-26-algo1-learning-engine-read": { file: null, exportName: null, fields: [], name: "Descriptive: the learning engine's nightly history scan of our own chance against the price, its drift watch and its proposed challengers (no pass or fail; proposes only)", read: async () => ({ registerId: "2026-12-26-algo1-learning-engine-read", verdict: "descriptive record" as const, said: "Registered 2026-12-26 before the engine's code: it scores only the crowd rows' own shown chance against the price, never a forward challenger's value before its judge date, and its proposals change nothing until a builder registers one and that forward test passes." }) },
  "2026-12-27-algo2-learning-rule-forward": { file: null, exportName: null, fields: [], name: "Learning rule, forward: a nightly exponential-weights blend of our own chance with fixed price-free forecasters (base rate, tempered, sharpened, recalibrated), Props and Weather, against our own chance", read: async () => ({ registerId: "2026-12-27-algo2-learning-rule-forward", verdict: "running", said: "Registered 2026-12-27 before any of its code, with its expected answer first: the blend is stored beside our chance and never shown; judged once on 2027-02-20; passed challengers may join its menu only after their own verdicts. Until then the forward record fills in." }) },
  // sig17 (signals, round 17 of 50, 2026-12-27): the weekly progress scorecard (owner item 7), entered before the code.
  "2026-12-27-sig17-weekly-scorecard-read": { file: null, exportName: null, fields: [], name: "Descriptive: the weekly progress scorecard (our chance against the price per group per ISO week from graded rows, and each judged register entry with its verdict and date)", read: async () => ({ registerId: "2026-12-27-sig17-weekly-scorecard-read", verdict: "descriptive record" as const, said: "Registered 2026-12-27 before the scorecard's code: per group per week, the site's own shown chance against the price on graded rows only (rows closed with no yes or no are counted, never scored); btc15 counts only until its exchange comparison is judged; every judged register entry with its verdict and date, and every other entry only as waiting until its date." }) },
  // audit29 (2026-12-28): the stricter words the weekly scorecard shows, entered before the code.
  "2026-12-28-audit29-weekly-scorecard-shown-wording": { file: null, exportName: null, fields: [], name: "Descriptive: the weekly scorecard's shown word needs 5 due days and Student's 5% point for that many days", read: async () => ({ registerId: "2026-12-28-audit29-weekly-scorecard-shown-wording", verdict: "descriptive record" as const, said: "Registered 2026-12-28 before its code: a week is called for one side only with 30 graded rows, 5 due days and a t past the two-sided 5% point for that number of days. The earlier rule (two days, a t of 2) is still computed beside it on the same rows." }) },
  // audit29 (2026-12-28): an input rule for buys7's lists, entered before the code and before the first list.
  "2026-12-28-audit29-accel-partial-revenue-left-out": { file: null, exportName: null, fields: [], name: "Descriptive: a company whose kept filings hold only part of its revenue is left out of the ten-fastest-accelerations lists", read: async () => ({ registerId: "2026-12-28-audit29-accel-partial-revenue-left-out", verdict: "descriptive record" as const, said: "Registered 2026-12-28 before its code and before any list, after the ten names of a dry read were seen (it removes one of them; no return was read): a company is left out, and counted, when operating cash flow is above revenue in all of its newest 7 quarters. The test's own rule is unchanged." }) },
  // sig19 (2026-12-28): a company's revenue read right; entered before the code.
  "2026-12-28-sig19-revenue-not-known-when-wrong": { file: null, exportName: null, fields: [], name: "Amendment: a kept filing copy's revenue that cannot be right reads as not known, on pages and in scores", read: async () => ({ registerId: "2026-12-28-sig19-revenue-not-known-when-wrong", verdict: "descriptive record" as const, said: "Registered 2026-12-28 before its code: a company's kept revenue is set aside when its operating cash is above it in every quarter kept, its profit is above it in every year kept, or it is more than 20% away from the second stored source. No recorded list or grade is changed." }) },
  "2026-12-28-sig19-total-revenue-tag-rule": { file: null, exportName: null, fields: [], name: "Reader check: total revenue chosen from the tags a company files, against today's fixed order, judged on agreement with the second source on a held-out half", read: async () => ({ registerId: "2026-12-28-sig19-total-revenue-tag-rule", verdict: "running" as const, said: "Registered 2026-12-28 before any file was read by it. Judged once, when at least 80% of the kept copies hold the tag figures, on at least 300 held-out companies. Until then no page and no score uses it." }) },
  "2026-12-28-sig19-records-on-wrong-revenue-note": { file: null, exportName: null, fields: [], name: "Descriptive: how many rows of records already written rest on a company whose revenue is now set aside", read: async () => ({ registerId: "2026-12-28-sig19-records-on-wrong-revenue-note", verdict: "descriptive record" as const, said: "Registered 2026-12-28: the rows stay as written and are never scored again; the count is printed beside a record's verdict and cannot change it." }) },
  // bp8 (beat the price, round 8 of 40, 2026-12-27): props-role-q-v1, the first entry with a pre-registered sequential design, entered before the code.
  "2026-12-27-bp8-props-role-questionable-forward": { file: null, exportName: null, fields: [], name: "Challenger, forward: props-role-v1 with a Questionable same-position teammate's recent share handed out at the measured sit rate (0.39), against props-role-v1 on the rows it touches (never the price); read only at checkpoints fixed in advance", read: async () => sequentialLedgerRead(BP8_ROLE_Q_ENTRY, new Date().toISOString().slice(0, 10)) },
  // src7 (sources, round 7 of 20, 2026-12-27): the sources4 NBM reader's whole-block amendment and the more-stations Weather record, entered before the code.
  "2026-12-27-src7-s4-nbm-percentiles-input-amendment": { file: null, exportName: null, fields: [], name: "Amendment: the research NBM percentile reader keeps a station's whole bulletin block (bp6's fix), from its deploy on", read: async () => ({ registerId: "2026-12-27-src7-s4-nbm-percentiles-input-amendment", verdict: "descriptive record" as const, said: "Amends 2026-12-08-s4-nbm-percentiles' data path only, forward only: a station whose block the byte range cut was never kept (most likely why Chicago Midway never held a row). From the deploy on, the reader reads the whole block. Rows already stored stay as written; no cell, bar or judge date changes." }) },
  "2026-12-27-src7-weather-more-stations-nbm-forward": { file: null, exportName: null, fields: [], name: "Challenger, forward, sequential: the Weather range chance centred on the National Blend of Models' station median, on nine more Kalshi temperature series the Weather page does not show, against the site's own Weather rule", read: async () => {
    const { sequentialLedgerRead } = await import("./bp7/sequential-looks.ts");
    const design = { version: "seq-v1", alpha: 0.025, spending: "obf", plannedRows: 1200, checkpoints: [{ date: "2027-01-18", rows: 300 }, { date: "2027-02-08", rows: 700 }, { date: "2027-03-01" }], minRows: 300, statistic: "mean d per unit (unit = the first wx-more row per ticker with oursNbm, graded yes or no), clustered t by due UTC day (CR1), to z through the Student tail with G - 1 df", hash: "b2581ccafd0128d5" };
    return sequentialLedgerRead({ id: "2026-12-27-src7-weather-more-stations-nbm-forward", registered: "2026-12-27", sequential: design }, new Date().toISOString().slice(0, 10));
  } },
  "2026-12-27-algo3-clv-leads-weather-forward": { file: null, exportName: null, fields: [], name: "Closing line value, forward (Weather): does the sign of our chance's move toward the close in a station-day agree with the sign of our Brier gap to the price there", read: async () => ({ registerId: "2026-12-27-algo3-clv-leads-weather-forward", verdict: "running", said: "Registered 2026-12-27 before any CLV figure existed, with its expected answer first and a sequential design (looks 2027-01-20, 2027-02-10, final 2027-03-03). CLV never changes a shown chance; if it passes it may only order what the engine looks at first." }) },
  "2026-12-27-algo3-clv-leads-props-forward": { file: null, exportName: null, fields: [], name: "Closing line value, forward (Props): does the sign of our chance's move toward the close in a stat-day agree with the sign of our Brier gap to the price there", read: async () => ({ registerId: "2026-12-27-algo3-clv-leads-props-forward", verdict: "running", said: "Registered 2026-12-27 before any CLV figure existed, with its expected answer first and a sequential design (looks 2027-01-27, final 2027-02-24). CLV never changes a shown chance; if it passes it may only order what the engine looks at first." }) },
  "2026-12-27-algo3-skeptic-gate-read": { file: null, exportName: null, fields: [], name: "Descriptive: the engine's skeptic (look-ahead, overlap with earlier ideas and registered entries, drop-one-due-day, sign-flip luck test) on every proposal (no pass or fail; proposes only)", read: async () => ({ registerId: "2026-12-27-algo3-skeptic-gate-read", verdict: "descriptive record" as const, said: "Registered 2026-12-27 before the gate's code ran on any proposal: four fixed checks and their bars; each proposal stores 'clears the skeptic' or 'held by the skeptic' with the failed checks; the engine still registers nothing." }) },
  "2026-12-27-algo3-edge-labels-read": { file: null, exportName: null, fields: [], name: "Descriptive: edge labels (proven-edge, no-edge, too-little-data) per cell of our chance against the price and per registered challenger, from judged evidence only (no pass or fail)", read: async () => ({ registerId: "2026-12-27-algo3-edge-labels-read", verdict: "descriptive record" as const, said: "Registered 2026-12-27 before any label was computed: fixed thresholds (300 rows, 10 due days, the interval, both halves); a challenger is labelled only by its own register verdict; analysis only, no advice." }) },
  // models9 (prediction models round 9 of 40, 2026-12-26): our own chance on the yearly global temperature question, entered before its code.
  "2026-12-26-models9-gtemp-ytd-forward": { file: null, exportName: null, fields: [], name: "Challenger, forward: our own chance on Kalshi's yearly global temperature question from NASA GISTEMP's months so far and Copernicus ERA5's days for the months not yet published; never the price as an input", read: async () => ({ registerId: "2026-12-26-models9-gtemp-ytd-forward", verdict: "running", said: "Registered 2026-12-26 with its expected answer before its code and before any stored temperature, price, rule text or outcome was read by its builder; speaks only when the question's rule names NASA first; judged once on 2029-03-31. Until then the forward record is filling in." }) },
  // models10 (prediction models round 10 of 50, 2026-12-27): gtemp-ytd-v2, the line the rule text states; entered before its code.
  "2026-12-27-models10-gtemp-rule-line-forward": { file: null, exportName: null, fields: [], name: "Challenger, forward: our own chance on Kalshi's yearly global temperature question measured against the line its rule text states (version 2; version 1 read the contract's 0 as a temperature); never the price as an input", read: async () => ({ registerId: "2026-12-27-models10-gtemp-rule-line-forward", verdict: "running", said: "Registered 2026-12-27, before any row of it exists. Judged once on 2029-03-31; about one question a year settles, so too few to tell is expected. Counts only before then." }) },
  "2026-12-27-e2e12-climate-store-ncei-feed": { file: null, exportName: null, fields: [], name: "Amendment: while api.weather.gov stays refused, the climate-report store can be fed from NOAA's daily summaries, and the rain records' month so far adds NOAA's days after the newest climate report, from the switch on", read: async () => ({ registerId: "2026-12-27-e2e12-climate-store-ncei-feed", verdict: "descriptive record" as const, said: "Amends rain-month-v1 and v2, forward only and only while the feed's switch is on: the month's rain so far starts from the newest Weather Service climate report and adds NOAA's daily totals for the days after it. The switch goes on only after a dry read shows how often NOAA agrees with the stored reports. No judge date, bar or written row changes." }) },
  "2026-12-27-e2e12-climate-store-acis-feed": { file: null, exportName: null, fields: [], name: "Amendment: while api.weather.gov stays refused, the rain records' month so far adds the NOAA regional climate centers' (ACIS) daily totals after the newest climate report, from the switch on; NOAA's daily summaries were 10 to 11 days behind, so their switch never goes on", read: async () => ({ registerId: "2026-12-27-e2e12-climate-store-acis-feed", verdict: "descriptive record" as const, said: "Amends rain-month-v1 and v2, forward only and only while the feed's switch is on: the month's rain so far starts from the newest Weather Service climate report and adds ACIS's daily totals for the days after it. The switch goes on only after a dry read shows how often ACIS agrees with the stored reports. No judge date, bar or written row changes." }) },
  // bp9 (beat the price, round 9 of 40, 2026-12-27): what the news after our scored Props row is worth, entered before the cell's code.
  "2026-12-27-bp9-props-late-news-worth-forward": { file: null, exportName: null, fields: [], name: "Forward: how much our Brier gap to the price grows between the scored Props row and the game-day inactives write (what the news in between is worth); read only at checkpoints fixed in advance", read: async () => sequentialLedgerRead(BP9_LATE_NEWS_ENTRY, new Date().toISOString().slice(0, 10)) },
  // sig18 (signals, round 18 of 50, 2026-12-27): a blank-check label from stored SEC form history, and the Props gap's label, entered before the code.
  "2026-12-27-sig18-blank-check-form-label": { file: null, exportName: null, fields: [], name: "Corpus test: blank-check companies near $10 labelled by their stored SEC form history, not their industry code (descriptive; widens nothing by itself)", read: async () => ({ registerId: "2026-12-27-sig18-blank-check-form-label", verdict: "descriptive record" as const, said: "Registered 2026-12-27 before the code: a company is operating when an 8-K states results (2.02) or the end of shell status (5.06), a blank check when its listing's 8-Ks state both the trust agreements (1.01) and the sponsor's private placement (3.02). The rules, split and 0.95 bar are the earlier corpus test's, whose verdict stands. Three gates come first; if one fails, only counts are printed." }) },
  "2026-12-27-sig18-props-wide-gap-label": { file: null, exportName: null, fields: [], name: "Descriptive: the NFL props table's Gap column labelled by how our chance did against the price at that distance (graded rows only)", read: async () => ({ registerId: "2026-12-27-sig18-props-wide-gap-label", verdict: "descriptive record" as const, said: "Registered 2026-12-27 before the label's read: the registered scoreboard's own distance bands on graded Props rows, each reading price was closer, ours was closer or no clear difference by its t clustered by due day. No pass or fail; it changes no chance, price or order." }) },
  // algo4 (the learning engine, round 4 of 175, 2026-12-27): closing line value v2, its censoring read, conformal intervals and
  // their forward coverage, and the search that skips repeats, entered before their code.
  "2026-12-27-algo4-clv-v2-props-last-price-forward": { file: null, exportName: null, fields: [], name: "Closing line value v2, forward (Props): with the close read from every stored price before kickoff, does the sign of our chance's move toward the close in a stat-day agree with the sign of our Brier gap to the price there", read: async () => ({ registerId: "2026-12-27-algo4-clv-v2-props-last-price-forward", verdict: "running", said: "Registered 2026-12-27 before any v2 figure existed, with its expected answer first and a sequential design (looks 2027-01-30, final 2027-02-24). Strongly dependent on the v1 entry, which is unchanged. CLV never changes a shown chance." }) },
  "2026-12-27-algo4-clv-censoring-read": { file: null, exportName: null, fields: [], name: "Descriptive: which Props contracts have no closing price, and whether that explains the wrong-way history reading (no pass or fail)", read: async () => ({ registerId: "2026-12-27-algo4-clv-censoring-read", verdict: "descriptive record" as const, said: "Registered 2026-12-27 before its code; history rows only. Read the same day: 2,074 contracts have one write before kickoff, 1,944 were replaced on the board by another rung, and only 15 of those show a price move, so the missing closes are early quotes away from even, not big moves, and do not explain the wrong-way reading (0.317 without them, 0.341 with the 15)." }) },
  "2026-12-27-algo4-conformal-intervals-read": { file: null, exportName: null, fields: [], name: "Descriptive: conformal intervals by due date for our Brier gap to the price, per group, with their coverage on held-out due days (no pass or fail)", read: async () => ({ registerId: "2026-12-27-algo4-conformal-intervals-read", verdict: "descriptive record" as const, said: "Registered 2026-12-27 before the interval's code: one fixed score, scale and 2-day gap, levels 80% and 90%, a normal-theory rival; units due from 2026-12-28 are never in the replay." }) },
  "2026-12-27-algo4-conformal-weather-coverage-forward": { file: null, exportName: null, fields: [], name: "Coverage, forward (Weather): does the engine's stored 80% interval for a station-day's Brier gap cover clearly more than 70% and at most 90% of station-days it was made before", read: async () => ({ registerId: "2026-12-27-algo4-conformal-weather-coverage-forward", verdict: "running", said: "Registered 2026-12-27 before the interval's code, with its expected answer first; judged once on 2027-03-03. The interval never changes a shown chance." }) },
  "2026-12-27-algo4-search-skips-repeats-read": { file: null, exportName: null, fields: [], name: "Descriptive: the engine's candidate search skips a cut that repeats a registered entry, a stored proposal or a member of the learning rule, before scoring it (no pass or fail)", read: async () => ({ registerId: "2026-12-27-algo4-search-skips-repeats-read", verdict: "descriptive record" as const, said: "Registered 2026-12-27 before the search's code changed: the check reads training rows only, so a skipped cut is never a try and skipping cannot pick winners." }) },
  // bp10 (beat the price, round 10 of 40, 2026-12-27): where the Weather gap to the price lives, entered before any of its cuts was computed.
  "2026-12-27-bp10-weather-gap-cells-read": { file: null, exportName: null, fields: [], name: "Descriptive: which cells hold our Weather gap to the price (named on the earlier half of the days, checked on the later half), and whether our centre or our width is wrong (no pass or fail)", read: async () => ({ registerId: "2026-12-27-bp10-weather-gap-cells-read", verdict: "descriptive record" as const, said: "Registered 2026-12-27 with its cuts, halves and expected answer before any of them was computed; stored graded rows and the site's own shown chance only, never a forward challenger's field. It changes no chance." }) },
  // buys1 (accurate BUY ratings, round 1 of 10, 2026-12-27): three studies on stored history, entered before their script.
  "2026-12-27-buys1-signal-buy-why": { file: "src/lib/buys1/words.ts", exportName: "buys1Why", fields: ["registerId", "helps", "hurts", "cells"], name: "Why the Signal card's BUY has shown no skill: 47 splits by the stock, the market and the rule's five conditions, two periods", read: async () => (await import("./buys1/words.ts")).whyLedger() },
  "2026-12-27-buys1-formula-attack": { file: "src/lib/buys1/words.ts", exportName: "buys1Attack", fields: ["registerId", "verdict", "broke", "checks", "base", "otherYears"], name: "The best-buy formula's past gain under ten break rules, among them the same recipe on years it never saw", read: async () => (await import("./buys1/words.ts")).attackLedger() },
  "2026-12-27-buys1-strict-buy-history": { file: "src/lib/buys1/words.ts", exportName: "buys1Strict", fields: ["registerId", "verdict", "why", "chosen", "confirmation"], name: "One stricter stock BUY, chosen on dates to 2019 and scored once on dates from April 2020", read: async () => (await import("./buys1/words.ts")).strictLedger() },
  "2026-12-27-buys1-strict-buy-forward": { file: null, exportName: null, fields: [], name: "The stricter stock BUY every page shows, forward: strong BUYs that trade $20M or more a day, near their 52-week high, with SPY above its 200-day average, against SPY and against any stock as easy to trade (read only at checkpoints fixed in advance)", read: async () => {
    const { sequentialLedgerRead } = await import("./bp7/sequential-looks.ts");
    const design = {"version": "seq-v1", "alpha": 0.025, "spending": "obf", "plannedRows": 35, "checkpoints": [{"date": "2028-01-31", "rows": 10}, {"date": "2029-01-31", "rows": 22}, {"date": "2030-01-31"}], "minRows": 10, "statistic": "the smaller of two z values, each from the mean of consecutive 20-session entry blocks (row = one block with a name on 5 or more sessions and every outcome graded): (a) the rule's mean net return over SPY, (b) that minus the equally tradable stocks' mean; Newey-West lag 1 on the blocks, t to z through the Student tail with blocks - 1 df", "hash": "9676f5d60b9ff3f5"};
    const read = sequentialLedgerRead({ id: "2026-12-27-buys1-strict-buy-forward", registered: "2026-12-27", sequential: design }, new Date().toISOString().slice(0, 10));
    return { ...read, said: `${read.said} ${(await import("./tests2/strict-next.ts")).NEXT_CLOSE_NOTE}` };
  } },
  // buys2 (accurate BUY ratings, round 2, 2026-12-27): company fundamentals as filed, entered before their script.
  "2026-12-27-buys2-revenue-acceleration-buy": {
    file: "src/lib/learn/buys2-results.ts",
    exportName: "buys2Revenue",
    fields: ["registerId", "verdict", "cells.*.h", "cells.*.verdict"],
    name: "Whether liquid companies whose reported revenue growth is speeding up beat SPY and any other liquid company over 60, 120 or 250 sessions, after costs, on figures as filed",
    read: async () => {
      const [{ buys2Revenue: r }, { revenueSaid }] = await Promise.all([import("./learn/buys2-results.ts"), import("./learn/buys2-words.ts")]);
      const c = r as { registerId: string; cells: Array<{ h: number; verdict: string }> };
      const units = c.cells.map((x) => ({ label: `${x.h} sessions`, ok: x.verdict === "passed", verdict: x.verdict }));
      return fromUnits(c.registerId, units.some((u) => u.ok), units, revenueSaid(r));
    },
  },
  "2026-12-27-buys2-quality-value-buy": { file: null, exportName: null, fields: [], name: "Whether liquid companies ranking high on quality, on value, or on both beat SPY and any other liquid company over 60, 120 or 250 sessions, after costs, on figures as filed", read: async () => ({ registerId: "2026-12-27-buys2-quality-value-buy", verdict: "not yet run" as const, said: "Written down in advance with its expected answer (no cell passes). It runs once, when the company figures have finished loading and reach back to 2013 for at least half of the liquid companies in every year." }) },
  "2026-12-27-buys2-traded-close-addendum": { file: null, exportName: null, fields: [], name: "Amendment: in this round's two company-figure tests the $5 floor is read on the price as traded that day, not on today's share basis", read: async () => ({ registerId: "2026-12-27-buys2-traded-close-addendum", verdict: "descriptive record" as const, said: "Written down before any count or return was read. A floor on today's share basis would leave out, years earlier, the companies that later rose and split. No arm, bar, period or expected answer changes." }) },
  "2026-12-27-buys2-history-source-addendum": { file: null, exportName: null, fields: [], name: "Amendment: the quality and value test reads each company's figures as known on every day it filed from 2009, from one store, used from the session after the filed day", read: async () => ({ registerId: "2026-12-27-buys2-history-source-addendum", verdict: "descriptive record" as const, said: "Written down before the store existed. A restated figure counts only from the day it was filed. No arm, cut, bar, period or expected answer changes." }) },
  // buys3 (accurate BUY ratings, round 3 of 20, 2026-12-27): longer holds, cost and failed companies, entered before their script.
  "2026-12-27-buys3-company-base-recheck": { file: "src/lib/buys3/results.ts", exportName: "buys3Base", fields: ["registerId", "membership", "companies"], name: "Descriptive: whether buys1's readings of the BUYs change when their comparison holds companies only, with funds and unmatched names out (no pass or fail)", read: async () => (await import("./buys3/words.ts")).baseLedger() },
  "2026-12-27-buys3-round-trip-cost-record": { file: "src/lib/buys3/results.ts", exportName: "buys3Cost", fields: ["registerId", "bands", "cells"], name: "Descriptive: what buying and selling a stock once costs by dollar volume and price, estimated from stored daily prices (no pass or fail)", read: async () => (await import("./buys3/words.ts")).costLedger() },
  "2026-12-27-buys3-failed-companies-bound": { file: "src/lib/buys3/results.ts", exportName: "buys3Failed", fields: ["registerId", "horizons", "bound"], name: "Descriptive: how far companies missing from the price history could move each stored BUY result (no pass or fail)", read: async () => (await import("./buys3/words.ts")).failedLedger() },
  "2026-12-27-buys3-long-hold-liquid": { file: "src/lib/buys3/results.ts", exportName: "buys3Hold", fields: ["registerId", "verdict", "cells.*.arm", "cells.*.h", "cells.*.verdict"], name: "Whether the Signal card's BUY or STRONG BUY on liquid companies, held 120 or 250 sessions, beats SPY and any other equally tradable company after a measured round-trip cost", read: async () => (await import("./buys3/words.ts")).holdLedger() },
  // buys6 (2026-12-28): the stricter stock BUY drawn on the pages by the owner's decision, entered before its code.
  "2026-12-28-buys6-strict-buy-shown": { file: null, exportName: null, fields: [], name: "Descriptive: the stricter stock BUY is the one the pages show, in place of the Signal card's rule (no pass or fail)", read: async () => ({ registerId: "2026-12-28-buys6-strict-buy-shown", verdict: "descriptive record" as const, said: "Written down before its code. A display change by the owner's decision, not evidence: on past dates the stricter rule lost less than the present one and still trailed SPY after costs. Every forward record keeps its own rule and names." }) },
  // buys14 (owner's yes 2026-12-28): when our own Weather or Props chance may be called a BUY; entered before its code.
  "2026-12-28-buys14-own-chance-buy-shown": { file: null, exportName: null, fields: [], name: "A display rule: our own Weather or Props chance is called a BUY only after its own after-fee test has passed, and stops being one if it later loses (no pass or fail)", read: async () => ({ registerId: "2026-12-28-buys14-own-chance-buy-shown", verdict: "descriptive record" as const, said: "Registered 2026-12-28 before its code. Neither test has been read yet and neither is expected to pass; until one does, nothing is shown. First answers: Props 2027-02-17, Weather 2027-03-31." }) },
  // weak46 (2026-12-28): the version of the formula behind our own chance, and what a changed one keeps shut; entered before its code.
  "2026-12-28-weak46-own-chance-version": { file: null, exportName: null, fields: [], name: "A display rule: each Weather and Props row names the version of the formula behind our own chance, and a passed test opens nothing for any other version (no pass or fail)", read: async () => ({ registerId: "2026-12-28-weak46-own-chance-version", verdict: "descriptive record" as const, said: "Registered 2026-12-28 before its code. It can only keep our own BUY away, never open it. Rows written before it name no version and stay that way." }) },
  // algo5 (the learning engine, round 5 of 175, 2026-12-28): inputs our chances do not use, tested on history once; entered before its scripts existed.
  "2026-12-28-algo5-input-census-history": { file: null, exportName: null, fields: [], name: "History, once: do 21 inputs our Props and Weather chances do not use (opponent, pace, rest, travel, players out, venue, coach, air yards; dew point, cloud, wind, rain, pressure, model disagreement) lower the log loss on later box scores and station readings", read: async () => ({ registerId: "2026-12-28-algo5-input-census-history", verdict: "passed in part" as const, parts: { passed: ["how far the weather models disagree", "which weather model stands apart", "rain", "wind direction by station"], not: [{ verdict: "did not pass", items: ["the other 6 Weather inputs", "all 11 Props inputs"] }] }, said: "Scored once on later box scores and station readings, no price read: 4 of 21 inputs lower the log loss after a correction over all 21, all Weather: how far the three models disagree, which model stands apart, rain, wind direction by station. None of 11 Props inputs does. The two clearest go forward in shadow under their own entries; nothing shown changes." }) },
  // algo5: the engine names the input it is missing; entered before its code.
  "2026-12-28-algo5-missing-input-nightly-read": { file: null, exportName: null, fields: [], name: "Descriptive: each night, which stored input our chance does not use separates our misses in the weakest cells, against 1,999 shuffles (names and counts only, no pass or fail)", read: async () => ({ registerId: "2026-12-28-algo5-missing-input-nightly-read", verdict: "descriptive record" as const, said: "Registered 2026-12-28 before its code: fixed cells, inputs, shuffles and a correction over the night's pairs. It proposes only; no size or direction is stored." }) },
  // algo5: the stock BUY forward records under the engine's nightly watch, counts only; entered before its code.
  "2026-12-28-algo5-stock-records-watch-read": { file: null, exportName: null, fields: [], name: "Descriptive: the stock BUY forward records in the learning engine's nightly watch: sessions written, missed and graded, and names a session (counts only, no return read)", read: async () => ({ registerId: "2026-12-28-algo5-stock-records-watch-read", verdict: "descriptive record" as const, said: "Registered 2026-12-28 before its code: it reads no return, hit or grade, only whether one is stored, and names each record's first look." }) },
  // algo5: the two Weather winners of the input census, in shadow; entered before their code and before any row.
  "2026-12-28-algo5-weather-width-forward": { file: null, exportName: null, fields: [], name: "Challenger, forward, sequential: our Weather range chance made wider on days the three weather models disagree more than usual and narrower when they agree, against our own chance as stored", read: async () => {
    const { sequentialLedgerRead } = await import("./bp7/sequential-looks.ts");
    const design = {"version": "seq-v1", "alpha": 0.025, "spending": "obf", "plannedRows": 14000, "checkpoints": [{"date": "2027-03-31", "rows": 3000}, {"date": "2027-06-30", "rows": 6500}, {"date": "2027-09-30", "rows": 10000}, {"date": "2027-12-31"}], "minRows": 3000, "statistic": "mean d per unit (unit = the first crowd row per ticker of group Weather carrying a number in both chances, graded yes or no), clustered t by due UTC day (CR1), to z through the Student tail with G - 1 df", "hash": "a4c0f50cec538f4d"};
    return sequentialLedgerRead({ id: "2026-12-28-algo5-weather-width-forward", registered: "2026-12-28", sequential: design }, new Date().toISOString().slice(0, 10));
  } },
  "2026-12-28-algo5-weather-which-model-forward": { file: null, exportName: null, fields: [], name: "Challenger, forward, sequential: our Weather range chance with its centre moved by which of the three weather models stands apart from the others, against our own chance as stored", read: async () => {
    const { sequentialLedgerRead } = await import("./bp7/sequential-looks.ts");
    const design = {"version": "seq-v1", "alpha": 0.025, "spending": "obf", "plannedRows": 14000, "checkpoints": [{"date": "2027-03-31", "rows": 3000}, {"date": "2027-06-30", "rows": 6500}, {"date": "2027-09-30", "rows": 10000}, {"date": "2027-12-31"}], "minRows": 3000, "statistic": "mean d per unit (unit = the first crowd row per ticker of group Weather carrying a number in both chances, graded yes or no), clustered t by due UTC day (CR1), to z through the Student tail with G - 1 df", "hash": "a4c0f50cec538f4d"};
    return sequentialLedgerRead({ id: "2026-12-28-algo5-weather-which-model-forward", registered: "2026-12-28", sequential: design }, new Date().toISOString().slice(0, 10));
  } },
  // algo6 (the learning engine, round 6 of 175, 2026-12-28): five entries written before their scripts or code existed.
  "2026-12-28-algo6-weather-joint-history": { file: null, exportName: null, fields: [], name: "History, held-out months only: do four Weather inputs used together, with stations pooled, lower the log loss more than either input alone", read: async () => ({ registerId: "2026-12-28-algo6-weather-joint-history", verdict: "passed" as const, said: "Scored once on 17 held-out months (9,324 station-days), no price read: the four inputs fitted together lower the log loss by 0.050 a station-day, against 0.008 and 0.005 for the two single inputs, in both halves; all 9 stations gain. The inputs were chosen on later days, so this is not a clean proof: a forward shadow has its own entry. Nothing shown changes." }) },
  "2026-12-28-algo6-weather-ranges-history": { file: null, exportName: null, fields: [], name: "History, once: does the Weather test versions' gain survive as a Brier gain on ranges shaped like Kalshi's", read: async () => ({ registerId: "2026-12-28-algo6-weather-ranges-history", verdict: "passed" as const, said: "Scored once on 465 days of made-up ladders shaped like Kalshi's, no price read: both Weather versions in shadow also lower the Brier score (which model 0.0015 a range, width 0.0005), in both halves. On 1,113 stored ranges both are within noise. Both versions were picked on these same days (2026-12-28-algo5-input-census-history), so this is not a clean proof: their live tests decide. Nothing shown changes." }) },
  "2026-12-28-algo6-props-shape-history": { file: null, exportName: null, fields: [], name: "History, once: does a differently shaped Props distribution (skewed, wider, or with room for a short night) beat the site's formula on later box scores, with the same inputs", read: async () => ({ registerId: "2026-12-28-algo6-props-shape-history", verdict: "passed" as const, said: "Scored once on 11,706 later box scores, no price read: all four shapes beat the site's formula with a refitted line, by 0.0017 to 0.0031 log loss a line; the one with room for a short night was clearest and goes forward in shadow under its own entry. Nothing shown changes." }) },
  "2026-12-28-algo6-stock-watch-two-read": { file: null, exportName: null, fields: [], name: "Descriptive: the ten fastest revenue accelerations in the learning engine's nightly watch, and stock records whose stored company figures cannot be right (counts and names only, no return read)", read: async () => ({ registerId: "2026-12-28-algo6-stock-watch-two-read", verdict: "descriptive record" as const, said: "Registered 2026-12-28 before its code: it reads no return, hit or grade, and a flag never changes a list." }) },
  "2026-12-28-algo6-idea-kinds-read": { file: null, exportName: null, fields: [], name: "Descriptive: which kinds of change to our own bet chance have passed when judged, on history and forward (no pass or fail)", read: async () => ({ registerId: "2026-12-28-algo6-idea-kinds-read", verdict: "descriptive record" as const, said: "Registered 2026-12-28 before its code. It orders what the engine looks at; it never passes or fails an idea." }) },
  // algo6: the two history studies' winners, in shadow; entered before their code and before any row.
  "2026-12-28-algo6-weather-joint-forward": { file: null, exportName: null, fields: [], name: "Challenger, forward, sequential: our Weather range chance with four forecast inputs fitted together (which model stands apart, rain, wind direction, how far the models disagree), against our own chance as stored", read: async () => {
    const { sequentialLedgerRead } = await import("./bp7/sequential-looks.ts");
    const design = {"version":"seq-v1","alpha":0.025,"spending":"obf","plannedRows":14000,"checkpoints":[{"date":"2027-03-31","rows":3000},{"date":"2027-06-30","rows":6500},{"date":"2027-09-30","rows":10000},{"date":"2027-12-31"}],"minRows":3000,"statistic":"mean d per unit (unit = the first crowd row per ticker of group Weather carrying a number in both chances, graded yes or no), clustered t by due UTC day (CR1), to z through the Student tail with G - 1 df","hash":"a4c0f50cec538f4d"};
    return sequentialLedgerRead({ id: "2026-12-28-algo6-weather-joint-forward", registered: "2026-12-28", sequential: design }, new Date().toISOString().slice(0, 10));
  } },
  "2026-12-28-algo6-props-shape-forward": { file: null, exportName: null, fields: [], name: "Challenger, forward, sequential: our Props chance with a skewed curve that leaves room for a short night, against the same formula with only its calibration line refitted", read: async () => {
    const { sequentialLedgerRead } = await import("./bp7/sequential-looks.ts");
    const design = {"version":"seq-v1","alpha":0.025,"spending":"obf","plannedRows":17000,"checkpoints":[{"date":"2027-02-17","rows":1500},{"date":"2027-11-17","rows":8000},{"date":"2028-02-16"}],"minRows":1500,"statistic":"mean d per unit (unit = the first crowd row per ticker of group Props carrying a number in oursShape, oursLine and ours, graded yes or no), clustered t by due UTC day (CR1), to z through the Student tail with G - 1 df","hash":"c0f6207e22edf620"};
    return sequentialLedgerRead({ id: "2026-12-28-algo6-props-shape-forward", registered: "2026-12-28", sequential: design }, new Date().toISOString().slice(0, 10));
  } },
  // algo7 (the learning engine, round 7 of 175, 2026-12-28): four entries written before their scripts or code existed.
  "2026-12-28-algo7-weather-base-gap-read": { file: null, exportName: null, fields: [], name: "Descriptive: why the Weather chance rebuilt from history differs from the chance we stored (run age, correction, spread; no pass or fail)", read: async () => ({ registerId: "2026-12-28-algo7-weather-base-gap-read", verdict: "descriptive record" as const, said: "On 1,113 contracts the rebuilt chance is 4.9 points off the stored one. Since 2026-12-14, 85% of that is the forecast itself (our first write reads an older run than the study did), 12% the station correction, 3% the spread; rounding, station and day add nothing. No outcome and no price is used and no chance changes." }) },
  "2026-12-28-algo7-weather-run-age-history": { file: null, exportName: null, fields: [], name: "History, once: should our Weather spread follow the age of the forecast it rests on, wider when old and narrower when fresh", read: async () => ({ registerId: "2026-12-28-algo7-weather-run-age-history", verdict: "passed in part" as const, parts: { passed: ["a wider spread for an older forecast, on station readings"], not: [{ verdict: "did not pass", items: ["the same change on our own stored ranges"] }] }, said: "Scored once on 478 later days: two-day-old forecasts need a spread 1.21 times wider for highs and 1.36 for lows (t 12.8). Our first write needs about 1.08 times, never a narrower one. On our own 896 stored rows that change gained nothing (t -0.1), so by its rule no test version starts. No price is read; nothing shown changes." }) },
  "2026-12-28-algo7-props-line-refresh-history": { file: null, exportName: null, fields: [], name: "History, once: would refitting the Props calibration line every week on finished games have helped, week by week, and does that line hold on Kalshi's own contracts", read: async () => ({ registerId: "2026-12-28-algo7-props-line-refresh-history", verdict: "passed in part" as const, parts: { passed: ["a weekly refit against the site's line, on box scores"], not: [{ verdict: "did not pass", items: ["a weekly refit against one refit", "the refitted line on Kalshi's own contracts"] }] }, said: "Scored once: a weekly refit beat the site's line on box scores in 32 of 33 weeks, but no more than a line refitted once, and on 3,457 stored Kalshi contracts it was worse than our chance (t -4.1). The line is not stale: it was fitted on listed contracts, where players do better than the average player. No price is read; nothing shown changes." }) },
  "2026-12-28-algo7-weather-family-one-count": { file: null, exportName: null, fields: [], name: "A reading rule: overlapping Weather test versions are corrected together from 2027-03-31 on, one primary, one count (it changes no entry)", read: async () => ({ registerId: "2026-12-28-algo7-weather-family-one-count", verdict: "descriptive record" as const, said: "Registered 2026-12-28 before any look and before any row of its members was graded. It adds a family verdict beside each entry's own and changes none." }) },
  // bp13 (beat the price, round 13, 2026-12-28): what a bet needs to earn a BUY, and our own chances after fees, entered before the code.
  "2026-12-28-bp13-buy-gate-map-read": { file: null, exportName: null, fields: [], name: "Descriptive: per market family, whether we make our own chance, the gate it must pass, and how likely a good or a useless forecast is to pass by its date (no pass or fail)", read: async () => ({ registerId: "2026-12-28-bp13-buy-gate-map-read", verdict: "descriptive record" as const, said: "Registered 2026-12-28 before its code. It describes the gates that stand; it moves none and promises no BUY." }) },
  "2026-12-28-bp13-own-chance-after-fees-history": { file: null, exportName: null, fields: [], name: "History: buying the side our own Weather or Props chance favours, after fees, on the rows already graded", read: async () => ({ registerId: "2026-12-28-bp13-own-chance-after-fees-history", verdict: "did not pass" as const, said: "Scored once on the rows graded to 2026-12-28, at the middle of the price less and plus a cent. Weather: 442 flagged of 1,115, on 27 days, -4.3 cents a share after fees (t -1.8), both halves below 0. Props: 1,472 of 3,803, on 17 days, +0.2 cents (t 0.1): no money either way, better than the loss expected. Neither passes, and nothing shown changes." }) },
  "2026-12-28-bp13-weather-after-fees-forward": { file: null, exportName: null, fields: [], name: "Forward, sequential: buying the side our own Weather chance favours at the real asking price, after fees, on every temperature range we write", read: async () => {
    const { sequentialLedgerRead } = await import("./bp7/sequential-looks.ts");
    const design = {"version": "seq-v1", "alpha": 0.025, "spending": "obf", "plannedRows": 9000, "checkpoints": [{"date": "2027-03-31", "rows": 1500}, {"date": "2027-06-30", "rows": 4000}, {"date": "2027-12-31"}], "minRows": 300, "statistic": "mean result per flagged share after the fee (unit = the first row per ticker with a flag, graded yes or no), clustered t by due UTC day (CR1), to z through the Student tail with G - 1 df", "hash": "688ba3a2b64dceb3"};
    return sequentialLedgerRead({ id: "2026-12-28-bp13-weather-after-fees-forward", registered: "2026-12-28", sequential: design }, new Date().toISOString().slice(0, 10));
  } },
  "2026-12-28-bp13-props-after-fees-forward": { file: null, exportName: null, fields: [], name: "Forward, sequential: buying the side our own Props chance favours at the real asking price, after fees", read: async () => {
    const { sequentialLedgerRead } = await import("./bp7/sequential-looks.ts");
    const design = {"version": "seq-v1", "alpha": 0.025, "spending": "obf", "plannedRows": 4000, "checkpoints": [{"date": "2027-02-17", "rows": 500}, {"date": "2027-11-17", "rows": 2000}, {"date": "2028-02-16"}], "minRows": 300, "statistic": "mean result per flagged share after the fee (unit = the first row per ticker with a flag, graded yes or no), clustered t by due UTC day (CR1), to z through the Student tail with G - 1 df", "hash": "a487cfa3279abb58"};
    return sequentialLedgerRead({ id: "2026-12-28-bp13-props-after-fees-forward", registered: "2026-12-28", sequential: design }, new Date().toISOString().slice(0, 10));
  } },
  // algo8 (the learning engine, round 8 of 175, 2026-12-28): the morning-write study and how the looks of 2027 are read, each entered before its script or code.
  "2026-12-28-algo8-weather-morning-write-history": { file: null, exportName: null, fields: [], name: "History, once: what a Weather chance written on the morning of the day is worth against our first and overnight writes, with only the forecast run published by then", read: async () => ({ registerId: "2026-12-28-algo8-weather-morning-write-history", verdict: "passed in part" as const, parts: { passed: ["a morning run against the first write's", "a morning run against the overnight write's"], not: [{ verdict: "too few to tell" as const, items: ["the rule for a forward test version (1,416 station-days of the 1,500 it asked for)"] }] }, said: "Scored once on 1,416 station-days of 2026, no price read, on NOAA's own blend because ours is not kept by run: a chance made at 08:00 on the day beats our first write's by 0.0088 a range and the overnight one's by 0.0052, in both halves. At the three eastern stations the run was mostly not out yet by 08:00, so the count fell short of the entry's 1,500 and no forward version was made. Nothing shown changes." }) },
  "2026-12-28-algo8-shadow-looks-reading-rule": { file: null, exportName: null, fields: [], name: "A reading rule: how the 2027 looks of the three Weather test versions, their family and the Props shape are read from stored rows (it changes no entry)", read: async () => ({ registerId: "2026-12-28-algo8-shadow-looks-reading-rule", verdict: "descriptive record" as const, said: "Registered 2026-12-28 before its code and before any look: a contract's first row counts, only if it carries every number; each look is read once and kept. It changes no entry." }) },
  // bp11 (beat the price, round 11): the age of the Weather correction's readings, and their second source.
  "2026-12-27-bp11-weather-correction-age-read": { file: null, exportName: null, fields: [], name: "Descriptive: whether the ageing station correction has cost our Weather chance accuracy since 2026-12-23, and what the overnight write read that the day-before write had not (no pass or fail)", read: async () => ({ registerId: "2026-12-27-bp11-weather-correction-age-read", verdict: "descriptive record" as const, said: "Registered 2026-12-27 with its rules and expected answer before any figure was computed; stored graded rows and the site's own shown chance only, never a forward challenger's chance. It changes no chance." }) },
  "2026-12-27-bp11-weather-correction-acis-input": { file: null, exportName: null, fields: [], name: "Amendment: while api.weather.gov stays refused, the station correction's daily readings come from the NOAA regional climate centers (ACIS) on days the climate-report store does not hold, from the switch on", read: async () => ({ registerId: "2026-12-27-bp11-weather-correction-acis-input", verdict: "descriptive record" as const, said: "Amends the source of the readings behind Weather's 21-day station correction, forward only and only while its switch is on: the climate report where stored, else the ACIS day, else NOAA's daily summary. Same formula and same kind of reading; every row stores how many days came from each. No verdict, bar or judge date changes, and no gain is claimed." }) },
  // buys4 (accurate BUY ratings, round 4, 2026-12-27): leave the losers out, and when to make no call; entered before their script.
  "2026-12-27-buys4-laggard-veto-history": { file: "src/lib/buys4/words.ts", exportName: "buys4Veto", fields: ["registerId", "verdict", "chosen", "cells"], name: "Whether the Signal card's BUYs do better over 120 sessions, after costs, with likely laggards left out than with them in", read: async () => (await import("./buys4/words.ts")).vetoLedger() },
  "2026-12-27-buys4-no-call-history": { file: "src/lib/buys4/words.ts", exportName: "buys4NoCall", fields: ["registerId", "verdict", "why", "chosen", "tried"], name: "Whether there are days, known at the close, when saying 'no BUY today' would have saved money", read: async () => (await import("./buys4/words.ts")).noCallLedger() },
  // models11 (prediction models round 11 of 50, 2026-12-28): role inputs for thin histories, counted first; entered before any count.
  "2026-12-28-models11-role-coverage-read": { file: null, exportName: null, fields: [], name: "Descriptive: how many Props rows, above all those read from 3 to 6 past games, have the player's depth-chart order and snap share on hand at the write and at his stored games (counts only, no outcome read)", read: async () => ({ registerId: "2026-12-28-models11-role-coverage-read", verdict: "descriptive record" as const, said: "Registered 2026-12-28 before any count: depth order and snap share from files the site already reads, with the time each was public. It decides only whether a role challenger is worth registering (80% covered on each, 25% changed)." }) },
  // models11: the previous season behind thin histories, one variant, one fresh season; entered before the 2023 file was read.
  "2026-12-28-models11-previous-season-2024-read": { file: null, exportName: null, fields: [], name: "History, once: adding last season's games at a quarter weight to our Props formula where this season holds 3 to 6 games, on 2024 with 2023 behind it", read: async () => ({ registerId: "2026-12-28-models11-previous-season-2024-read", verdict: "did not pass", said: "Registered 2026-12-28 before the 2023 file was read; scored once on box scores, no price: Brier better by 0.0022 a line (95% interval 0.0009 to 0.0035, t 3.72, 2,481 player-games over 13 weeks), but p 0.003 becomes 0.30 after the whole-register correction its rule asks for." }) },
  // models11: our Props chance moved by a change of role since the player's stored games, history test; entered before its fit script existed.
  "2026-12-28-models11-props-role-change-history": { file: null, exportName: null, fields: [], name: "History, once: our Props chance moved by the change in depth-chart rank and snap share since the player's stored games, fitted on earlier weeks' box scores, against our own chance and against the price where 3 to 6 past games are stored", read: async () => ({ registerId: "2026-12-28-models11-props-role-change-history", verdict: "did not pass", said: "Registered 2026-12-28 before the fit. It stopped at its own first step: on box scores of 2026 weeks 6 to 12 the change of role improved log loss by 0.0018 a line (95% interval -0.0013 to 0.0049, t 1.43, 2,226 player-games, 7 weeks) where t 2 was asked for, so the rows with prices were never scored and no forward test opens." }) },
  // models11: whether our Props formula says too little for every thin history or only for those the exchange lists; entered before its script.
  "2026-12-28-models11-thin-history-bias-read": { file: null, exportName: null, fields: [], name: "Descriptive: on two seasons of box scores, what our Props formula says against what happened for players with 3 to 6 past games, by whether their role had grown (no pass or fail)", read: async () => ({ registerId: "2026-12-28-models11-thin-history-bias-read", verdict: "descriptive record" as const, said: "Registered 2026-12-28 before any figure: box scores only, no price; it only ranks the weakness for the next round." }) },
  // buys5 (accurate BUY ratings, round 5, 2026-12-28): one event with a true public time; entered before its script.
  "2026-12-28-buys5-filing-day-shift": { file: "src/lib/buys5/words.ts", exportName: "buys5FilingDay", fields: ["registerId", "verdict", "cells", "family.m"], name: "Whether companies that file a report at least 5 days earlier, or later, than a year before go on to beat, or trail, SPY and equally tradable companies", read: async () => (await import("./buys5/words.ts")).filingDayLedger() },
  // buys7 (accurate BUY ratings, round 7, 2026-12-28): buys2's one lead, as a forward record in shadow; entered before its code.
  "2026-12-28-buys7-ten-fastest-forward-60": { file: null, exportName: null, fields: [], name: "The ten companies whose revenue growth is speeding up fastest, forward, in shadow, over 60 sessions: against SPY and against other companies as easy to trade that filed revenue on the same basis, with companies that stop trading counted (read only at checkpoints fixed in advance)", read: async () => {
    const { sequentialLedgerRead } = await import("./bp7/sequential-looks.ts");
    const design = {"version":"seq-v1","alpha":0.025,"spending":"obf","plannedRows":28,"checkpoints":[{"date":"2029-12-31","rows":10},{"date":"2032-01-31","rows":20},{"date":"2034-01-31"}],"minRows":10,"statistic":"the smaller of two z values, each from the mean of consecutive 60-session blocks of lists (row = one block with at least 6 lists of 5 or more names, every one of them graded): (a) the ten names' mean net return over SPY, (b) that minus the other companies' mean; Newey-West lag 1 on the blocks, t to z through the Student tail with blocks - 1 df","hash":"7956ce04feea5e30"};
    return sequentialLedgerRead({ id: "2026-12-28-buys7-ten-fastest-forward-60", registered: "2026-12-28", sequential: design }, new Date().toISOString().slice(0, 10));
  } },
  "2026-12-28-buys7-ten-fastest-forward-120": { file: null, exportName: null, fields: [], name: "The ten companies whose revenue growth is speeding up fastest, forward, in shadow, over 120 sessions: against SPY and against other companies as easy to trade that filed revenue on the same basis, with companies that stop trading counted (read only at checkpoints fixed in advance)", read: async () => {
    const { sequentialLedgerRead } = await import("./bp7/sequential-looks.ts");
    const design = {"version":"seq-v1","alpha":0.025,"spending":"obf","plannedRows":15,"checkpoints":[{"date":"2031-06-30","rows":8},{"date":"2033-01-31","rows":11},{"date":"2035-01-31"}],"minRows":8,"statistic":"the smaller of two z values, each from the mean of consecutive 120-session blocks of lists (row = one block with at least 12 lists of 5 or more names, every one of them graded): (a) the ten names' mean net return over SPY, (b) that minus the other companies' mean; Newey-West lag 1 on the blocks, t to z through the Student tail with blocks - 1 df","hash":"86328dfb73227fdb"};
    return sequentialLedgerRead({ id: "2026-12-28-buys7-ten-fastest-forward-120", registered: "2026-12-28", sequential: design }, new Date().toISOString().slice(0, 10));
  } },
  // bp12 (beat the price, round 12): the Climate line's 30 rows, and the bulletin blocks of Denver and Philadelphia.
  "2026-12-28-bp12-climate-gap-trace": { file: null, exportName: null, fields: [], name: "Descriptive: why the Climate line trails the price on its 30 graded rows, each traced to its cause (no pass or fail)", read: async () => ({ registerId: "2026-12-28-bp12-climate-gap-trace", verdict: "descriptive record" as const, said: "Descriptive only; the traced rows are in research/bp12." }) },
  "2026-12-28-bp12-nbm-denver-philadelphia-input": { file: null, exportName: null, fields: [], name: "Amendment: the blend-centred Weather challenger reads Denver's and Philadelphia's bulletin blocks from the research copy the site already keeps", read: async () => ({ registerId: "2026-12-28-bp12-nbm-denver-philadelphia-input", verdict: "descriptive record" as const, said: "Amendment of an input, forward only; the amended test keeps its own verdict and dates." }) },
  // buys8 (accurate BUY ratings, round 8, 2026-12-28): companies that stop trading; entered before their code.
  "2026-12-28-buys8-stopped-company-endings": { file: null, exportName: null, fields: [], name: "Descriptive: why companies left the US exchanges since December 2026, from filings the site already stores (no pass or fail)", read: async () => ({ registerId: "2026-12-28-buys8-stopped-company-endings", verdict: "descriptive record" as const, said: "Registered 2026-12-28 before any count: bankrupt, bought, left after an exchange notice, left by its own filing, a blank check wound up, or no stored filing says. No share is given under 20 explained companies." }) },
  "2026-12-28-buys8-strict-buy-stopped-forward": { file: null, exportName: null, fields: [], name: "The stricter stock BUY every page shows, forward, with companies that stop trading graded at their last price instead of left out: against SPY and against any stock as easy to trade (read only at checkpoints fixed in advance)", read: async () => {
    const { sequentialLedgerRead } = await import("./bp7/sequential-looks.ts");
    const design = {"version":"seq-v1","alpha":0.025,"spending":"obf","plannedRows":35,"checkpoints":[{"date":"2028-01-31","rows":10},{"date":"2029-01-31","rows":22},{"date":"2030-01-31"}],"minRows":10,"statistic":"the smaller of two z values, each from the mean of consecutive 20-session entry blocks (row = one block with a name on 5 or more sessions and every outcome graded, companies that stopped trading included): (a) the rule's mean net return over SPY, (b) that minus the equally tradable stocks' mean; Newey-West lag 1 on the blocks, t to z through the Student tail with blocks - 1 df","hash":"5d42697048730d1b"};
    return sequentialLedgerRead({ id: "2026-12-28-buys8-strict-buy-stopped-forward", registered: "2026-12-28", sequential: design }, new Date().toISOString().slice(0, 10));
  } },
  "2026-12-28-buys8-fails-file-prices-dry": { file: null, exportName: null, fields: [], name: "Not run yet: whether the SEC's fails-to-deliver files hold enough closing prices of companies that later stopped trading (one file, counts only)", read: async () => ({ registerId: "2026-12-28-buys8-fails-file-prices-dry", verdict: "descriptive record" as const, said: "Registered 2026-12-28 before any file was read. The one read is built and switched off, and keeps counts only: the owner decides whether it is made." }) },
  // buys10 (accurate BUY ratings, round 10, 2026-12-28)
  "2026-12-28-buys10-quality-value-readiness-addendum": { file: null, exportName: null, fields: [], name: "Amendment: the quality and value test scores only once the company figures back to 2009 have finished loading", read: async () => ({ registerId: "2026-12-28-buys10-quality-value-readiness-addendum", verdict: "descriptive record" as const, said: "Written down before any return was read. A history two thirds loaded could have met the test's own trigger, and its one scoring would have rested on whichever companies were read first. No arm, cut, bar, period or expected answer changes." }) },
  "2026-12-28-buys10-quality-value-part-sales-addendum": { file: null, exportName: null, fields: [], name: "Amendment: the quality and value test also prints a reading without sales figures that hold only part of a company's sales", read: async () => ({ registerId: "2026-12-28-buys10-quality-value-part-sales-addendum", verdict: "descriptive record" as const, said: "Written down after a fault was counted in the stored figures and before any return was read. Rent, premiums and interest are missing from the stored sales of some companies. The judged cells keep the figures as registered; this reading stands beside them and can pass nothing." }) },
  // buys11 (accurate BUY ratings, round 11, 2026-12-28): how the stricter BUY loses, entered before their script.
  "2026-12-28-buys11-strict-buy-bad-stretches": { file: "src/lib/buys11/ledger.ts", exportName: "buys11Bad", fields: ["registerId", "againstSpy"], name: "Descriptive: what was true in the stricter stock BUY's worst tenth of past sessions, counted in separate stretches", read: async () => (await import("./buys11/ledger.ts")).badLedger() },
  "2026-12-28-buys11-strict-buy-crowding": { file: "src/lib/buys11/ledger.ts", exportName: "buys11Crowd", fields: ["registerId", "all"], name: "Descriptive: how many separate stocks the stricter BUY's list has moved like, beside as many other easily traded stocks", read: async () => (await import("./buys11/ledger.ts")).crowdLedger() },
  "2026-12-28-buys11-spy-line-flips": { file: "src/lib/buys11/ledger.ts", exportName: "buys11Flips", fields: ["registerId", "cells"], name: "Descriptive: how often the stricter BUY's whole list goes off and comes back as SPY crosses its 200-day average, and how BUYs given then did", read: async () => (await import("./buys11/ledger.ts")).flipsLedger() },
  // buys12 (accurate BUY ratings, round 12, 2026-12-28): the best evidence we own, entered before its script.
  "2026-12-28-buys12-stock-idea-league-table": { file: "src/lib/buys12/ledger.ts", exportName: "buys12League", fields: ["registerId", "againstSpy"], name: "Descriptive: every judged stock and fund idea after costs, each pulled back for having been picked out of many tries", read: async () => (await import("./buys12/ledger.ts")).leagueLedger() },
  "2026-12-28-buys12-shown-calls-against-spy": { file: "src/lib/buys12/ledger.ts", exportName: "buys12Calls", fields: ["registerId", "rows"], name: "Descriptive: what each stock call the site shows has done against SPY after costs, and how sure that is", read: async () => (await import("./buys12/ledger.ts")).callsLedger() },
  // buys13 (accurate BUY ratings, round 13, 2026-12-28): why a stock list takes years to judge, and one steadier list; entered before their script.
  "2026-12-28-buys13-noise-split": { file: "src/lib/buys13/ledger.ts", exportName: "buys13Split", fields: ["registerId", "lists"], name: "Descriptive: how much of a stock list's swing against SPY is market, sector, size and single stocks, and which part makes its test slow", read: async () => (await import("./buys13/ledger.ts")).splitLedger() },
  "2026-12-28-buys13-steady-buy-noise": { file: "src/lib/buys13/ledger.ts", exportName: "buys13Steady", fields: ["registerId", "noise"], name: "Descriptive: how steadily one fixed list, the older stock BUY with SPY's own sector, size and market tilts, moves beside SPY", read: async () => (await import("./buys13/ledger.ts")).steadyLedger() },
  "2026-12-28-buys13-steady-buy-forward": { file: null, exportName: null, fields: [], name: "The steadier stock list, forward, in shadow: the older BUY held with SPY's own sector and size weights, against SPY after costs (read only at checkpoints fixed in advance)", read: async () => {
    const { sequentialLedgerRead } = await import("./bp7/sequential-looks.ts");
    const design = {"version":"seq-v1","alpha":0.025,"spending":"obf","plannedRows":25,"checkpoints":[{"date":"2027-12-31","rows":10},{"date":"2028-07-31","rows":17},{"date":"2029-01-31"}],"minRows":10,"statistic":"z of the mean of consecutive 20-session blocks (row = one block with 5 or more graded sessions, companies that stopped trading included) of the steady list's return minus its beta times SPY's minus its trading cost; Newey-West lag 1 on the blocks, t to z through the Student tail with blocks - 1 df","hash":"baebe974e0a19118"};
    return sequentialLedgerRead({ id: "2026-12-28-buys13-steady-buy-forward", registered: "2026-12-28", sequential: design }, new Date().toISOString().slice(0, 10));
  } },
  // algo9 (the learning engine, round 9 of 175, 2026-12-28): each entered before its script or code.
  "2026-12-28-algo9-overnight-write-why-read": { file: null, exportName: null, fields: [], name: "Descriptive: why our overnight Weather write scored no better than the first, when a fresher forecast run gains on history (no pass or fail)", read: async () => ({ registerId: "2026-12-28-algo9-overnight-write-why-read", verdict: "descriptive record" as const, said: "Registered 2026-12-28 with its rules and expected answer before any figure was computed; rows already graded and public forecast files only, no price. Read once on 1,091 contracts over 27 days: our overnight chance against our first is -0.0003 a range (95% from -0.0059 to 0.0053), so neither no gain nor the 0.0036 seen on a year of history can be ruled out; on the same contracts NOAA's own later run gains 0.0025 (t 1.7). No fault of ours was found. It changes no chance." }) },
  "2026-12-28-algo14-weather-morning-bulletin-copy": { file: null, exportName: null, fields: [], name: "Amendment: the morning Weather chance's NOAA reading takes the newest kept bulletin that still gives the day's high", read: async () => ({ registerId: "2026-12-28-algo14-weather-morning-bulletin-copy", verdict: "descriptive record" as const, said: "Amendment of a reading stored beside the test, forward only; the amended test keeps its own verdict and dates." }) },
  "2026-12-28-algo9-weather-morning-forward": { file: null, exportName: null, fields: [], name: "Challenger, forward, sequential: our Weather chance made on the morning of the day, against the first one we write the day before", read: async () => {
    const { sequentialLedgerRead } = await import("./bp7/sequential-looks.ts");
    const design = {"version":"seq-v1","alpha":0.025,"spending":"obf","plannedRows":5700,"checkpoints":[{"date":"2027-03-31","rows":2700},{"date":"2027-06-30"}],"minRows":1500,"statistic":"mean d per unit (unit = a contract with a wx-morning row and a first crowd row of the day before, graded yes or no), clustered t by station day's date (CR1), to z through the Student tail with G - 1 df","hash":"9b79d207d26e1fa7"};
    return sequentialLedgerRead({ id: "2026-12-28-algo9-weather-morning-forward", registered: "2026-12-28", sequential: design }, new Date().toISOString().slice(0, 10));
  } },
  "2026-12-28-algo9-weather-morning-after-fees-forward": { file: null, exportName: null, fields: [], name: "Forward, sequential: buying the side our morning Weather chance favours, at the asking price of the same hour, after fees", read: async () => {
    const { sequentialLedgerRead } = await import("./bp7/sequential-looks.ts");
    const design = {"version":"seq-v1","alpha":0.025,"spending":"obf","plannedRows":4300,"checkpoints":[{"date":"2027-03-31","rows":800},{"date":"2027-06-30","rows":1800},{"date":"2027-12-31"}],"minRows":300,"statistic":"mean result per flagged share after the fee (unit = a wx-morning row with a flag, graded yes or no), clustered t by station day's date (CR1), to z through the Student tail with G - 1 df","hash":"9abbde3584700895"};
    return sequentialLedgerRead({ id: "2026-12-28-algo9-weather-morning-after-fees-forward", registered: "2026-12-28", sequential: design }, new Date().toISOString().slice(0, 10));
  } },
  "2026-12-28-algo9-props-rungs-record": { file: null, exportName: null, fields: [], name: "A record: our chance and the quote for the other rungs of each listed player, so a later test need not use only the contract the price picks", read: async () => ({ registerId: "2026-12-28-algo9-props-rungs-record", verdict: "descriptive record" as const, said: "Registered 2026-12-28 before its code: a record only, with the contract a fair test must use fixed in advance and without the price. It changes no chance, no shown contract and no judged row." }) },
  // audit30 (2026-12-28): twelve-month sales against the filed year; entered before the code.
  "2026-12-28-audit30-year-and-quarters-disagree": { file: null, exportName: null, fields: [], name: "Data guard: twelve-month sales read as not known when their quarters do not add up to the filed year", read: async () => ({ registerId: "2026-12-28-audit30-year-and-quarters-disagree", verdict: "descriptive record" as const, said: "Registered 2026-12-28 before its code: when the four quarters of a company's newest filed fiscal year miss that year's own sales by over 5% and the twelve months shown still hold one of them, its revenue reads as not known until they no longer do. When the twelve months are that year, the filed year is shown instead. Not a signal; no recorded list or grade is changed." }) },
  "2026-12-28-src21-role-news-source-stop-amendment": { file: null, exportName: null, fields: [], name: "Amendment: the coach and coordinator role record takes its items from Google News only", read: async () => ({ registerId: "2026-12-28-src21-role-news-source-stop-amendment", verdict: "descriptive record" as const, said: "Amends 2026-12-07-nfl-role-news-forward's data path only, forward only: CBS Sports is no longer read, because its publisher's terms forbid automated gathering. Rows already written stay and are graded as before; new ones come from Google News searches. No claim, test, bar or date changes. Rows from before and after the stop are also counted apart when the record is read." }) },
  // sig20 (2026-12-28): the other worked-out company figures against the filings; entered before the code.
  "2026-12-28-sig20-worked-out-figures-not-known-when-wrong": { file: null, exportName: null, fields: [], name: "Data guard: profit, cash, debt and per-share figures read as not known when the company's own filings speak against them", read: async () => ({ registerId: "2026-12-28-sig20-worked-out-figures-not-known-when-wrong", verdict: "descriptive record" as const, said: "Registered 2026-12-28 before its code, after the stored copies were read: a figure the site works out (a fourth quarter, twelve months, profit a share, debt) reads as not known when the company's own filed figures do not fit it, and is mended only where filed figures settle it. Not a signal; no recorded list or grade is changed." }) },
  "2026-12-28-sig20-quality-value-doubtful-rows-addendum": { file: null, exportName: null, fields: [], name: "Amendment: the quality and value test is also read without rows whose sales look impossible", read: async () => ({ registerId: "2026-12-28-sig20-quality-value-doubtful-rows-addendum", verdict: "descriptive record" as const, said: "Written down after doubtful sales were counted in the stored figures and before any return was read. The verdict is scored as registered. A second reading leaves out rows whose twelve-month sales have an impossible or suspect shape; if the two disagree, the result may not be used to change any BUY." }) },
  "2026-12-28-src21-federal-register-source-amendment": { file: null, exportName: null, fields: [], name: "Amendment: Federal Register documents reach the news events record from GovInfo", read: async () => ({ registerId: "2026-12-28-src21-federal-register-source-amendment", verdict: "descriptive record" as const, said: "Amends 2026-12-07-news-press-events-forward's data path only, forward only: Federal Register documents come from the Government Publishing Office's own service, once its dry read is clean, in place of the site stopped on 2026-12-28. Same tagging, event and dating rules; no claim, test, bar or date changes. Rows from the two sources are counted apart when the record is read." }) },
  // algo13 (2026-12-28): the college basketball curve's two numbers, chosen once on last season; entered before the code.
  "2026-12-28-algo13-college-elo-curve-fit-history": { file: null, exportName: null, fields: [], name: "History, a choice and no edge: the home edge and scale that turn two college basketball Elo ratings into a chance, fitted once on the 2025-26 season", read: async () => ({ registerId: "2026-12-28-algo13-college-elo-curve-fit-history", verdict: "descriptive record" as const, said: "Registered 2026-12-28 before its code and before any game of that season was read. Two numbers are fitted on games before February 2026 and used only if they score better on the later games than the usual 65 and 400. No price is read. It proves nothing about new games, and nothing is shown from it." }) },
  // algo15 (2026-12-28): which kinds of contract the price gets wrong, on our own stored rows; entered before the study's code.
  "2026-12-28-algo15-which-contracts-mispriced-history": { file: null, exportName: null, fields: [], name: "History: whether one of twelve kinds of Kalshi contract was priced wrong by more than the fee and the spread, on later days than those used to find it", read: async () => ({ registerId: "2026-12-28-algo15-which-contracts-mispriced-history", verdict: "too few to tell" as const, said: "Run once on 2026-12-28. A kind is only read with 300 settled contracts on 30 days, at an asking price with a known number on offer, and with every contract of an open forward test left out. Six contracts on 2 days were left, so no kind could be read and no outcome was looked at. This says nothing about whether prices are right." }) },
  // algo17 (2026-12-28): an alarm for our own chance getting worse against the price; entered before any outcome was read.
  "2026-12-28-algo17-drift-alarm-own-chance": { file: null, exportName: null, fields: [], name: "An alarm that notices when our own Weather or Props chance gets worse against the price, with a stated rate of false alarms", read: async () => ({ registerId: "2026-12-28-algo17-drift-alarm-own-chance", verdict: "did not pass" as const, said: "Run on 2026-12-28 on made-up series only. In 20.04% of made-up years it raised a false alarm somewhere, and its own limit was 20%. So it stopped there and never read our stored results. A second version, which waits for more evidence, has its own line." }) },
  "2026-12-28-algo17-drift-alarm-v2-own-chance": { file: null, exportName: null, fields: [], name: "The same alarm, second version: it waits for more evidence", read: async () => ({ registerId: "2026-12-28-algo17-drift-alarm-v2-own-chance", verdict: "too few to tell" as const, said: "Read once on 2026-12-28. On made-up series it raised a false alarm in 17% of years over four kinds of bet together, and noticed a doubled gap in about 38 days, against about 100 by waiting for the dates already set. On our own results it raised no alarm, but only 9 Weather days and 1 Props day could be watched, so nothing shows yet that it finds a real slip. It changes no page." }) },
  // algo18 (2026-12-29): our own college basketball rating, from who won alone; entered before any winner was read.
  "2026-12-29-algo18-own-college-rating-history": { file: null, exportName: null, fields: [], name: "History: whether a college basketball rating of our own, made only from who won, says more than who is at home", read: async () => ({ registerId: "2026-12-29-algo18-own-college-rating-history", verdict: "too few to tell" as const, said: "Read once on 2026-12-29. Whether it matches the market price cannot be told: every game we hold with a price belongs to a test that is still open, so none was compared. On its own, over 243 later games on 10 days, it did slightly better than knowing only who is at home (0.620 against 0.634 in log loss, lower is better), which met its bar. It named no more winners than always picking the home side. Nothing is shown from it." }) },
  // sig21 (2026-12-29): twenty empty cells of the strategy map, one batch; entered before any result was read.
  "2026-12-29-sig21-empty-cells-batch": { file: "src/lib/sig21/results.ts", exportName: "sig21Run", fields: ["registerId", "cells", "family.m"], name: "Twenty published rules on groups of funds they were never tried on here (stock, commodity, currency and bond funds), after costs, against the whole register's false-discovery check", read: async (): Promise<Outcome> => (await import("./sig21/ledger.ts")).sig21BatchOutcome() },
  // algo19 (2026-12-29): the weekly scan for our own weakest spot; only counted, no result was read.
  "2026-12-29-algo19-weekly-weak-spot": { file: null, exportName: null, fields: [], name: "History: whether a weekly scan can name where our own chance is weakest, and whether that spot is still weak on later days", read: async () => ({ registerId: "2026-12-29-algo19-weekly-weak-spot", verdict: "too few to tell" as const, said: "Counted on 2026-12-29 and stopped there. The scan needs 30 days of results in at least 5 of its 20 fixed slices. Leaving out every contract that a test still open holds, the longest slice has 15 days. No result was read, and no weak spot was named. It changes no page." }) },
  // algo20 (2026-12-29): a rule for readers of contracts that open forward tests hold; it changes no entry and scores nothing.
  "2026-12-29-algo20-open-test-contracts-rule": { file: null, exportName: null, fields: [], name: "A rule for readers: who may see how a contract ended while an open test still holds it (it changes no entry)", read: async () => ({ registerId: "2026-12-29-algo20-open-test-contracts-rule", verdict: "descriptive record" as const, said: "Registered 2026-12-29 before anything reads under it. Nobody reads the result of a contract an open test holds, except that test's own judge, the graders and the readers that were already registered. A new reader may only name a place to look, and a finding counts only on contracts first written afterwards." }) },
  // audit31 (2026-12-29): debt, share counts and quarters from two versions of a year; entered before the code.
  "2026-12-29-audit31-debt-share-count-two-versions": { file: null, exportName: null, fields: [], name: "Data guard: a debt that fell with nothing to show for it, a share count the exchange list disagrees with, and a quarter from two versions of a year read as not known", read: async () => ({ registerId: "2026-12-29-audit31-debt-share-count-two-versions", verdict: "descriptive record" as const, said: "Registered 2026-12-29 before its code, after the stored copies were read: these figures read as not known until a later filing or read settles them. Not a signal; no recorded list or grade is changed." }) },
  "2026-12-29-audit31-sales-below-zero": { file: null, exportName: null, fields: [], name: "Data guard: a quarter's sales that work out below zero read as not known, with the twelve months that add them", read: async () => ({ registerId: "2026-12-29-audit31-sales-below-zero", verdict: "descriptive record" as const, said: "Registered 2026-12-29 before its code, after the stored copies were read: when a company's filed year is smaller than the quarters it filed for it, the site no longer works sales out from the two. Not a signal; no recorded list or grade is changed." }) },
  // algo21 (2026-12-29): the owner's yes to ending 16 overlapping tests at their next look, entered before any of those looks.
  "2026-12-29-algo21-overlapping-tests-end": { file: null, exportName: null, fields: [], name: "Sixteen forecast tests that overlap others end at their next result date (owner decision; it changes no rule or verdict)", read: async () => ({ registerId: "2026-12-29-algo21-overlapping-tests-end", verdict: "descriptive record" as const, said: "Owner decision 2026-12-29. Each of the 16 is read once more by its own rule, on its next result date, and its answer is kept. After that it has no later look and writes no new rows, unless another test still reads them. No verdict is changed and no row is deleted." }) },
  // algo21: which stored row the three-voices judge takes, in the entry's own words, entered before any count under it.
  "2026-12-29-algo21-voices-first-such-row": { file: null, exportName: null, fields: [], name: "Clarification: the three-voices Weather test counts the first row of a contract that carries its chance, as its entry says (no date, bar or floor changes)", read: async () => ({ registerId: "2026-12-29-algo21-voices-first-such-row", verdict: "descriptive record" as const, said: "Registered 2026-12-29 before any count under it. The judge looked only at a contract's earliest row, which is written before two of the three forecasts arrive, so it counted nothing. It now takes the first row that carries the chance, which is what the entry says." }) },
  "2026-12-29-tests2-direction-fear-reading-day-before": { file: null, exportName: null, fields: [], name: "Check, history: how much the commodity direction results owe to a same-day VIX close that came after the futures' own close", read: async () => ({ registerId: "2026-12-29-tests2-direction-fear-reading-day-before", verdict: "descriptive record" as const, said: "Registered 2026-12-29 before any figure: two history results on commodity direction read the VIX close of the same day, set up to three hours after the futures' close they enter at. They are run again with the day before's. No verdict changes here." }) },
  "2026-12-29-tests2-under-ten-band-on-traded-prices": { file: null, exportName: null, fields: [], name: "Check, history: the Under $10 results with the $1 and $10 lines read on prices as they traded, not as later splits moved them", read: async () => ({ registerId: "2026-12-29-tests2-under-ten-band-on-traded-prices", verdict: "descriptive record" as const, said: "Registered 2026-12-29 before any figure: the saved prices are adjusted for later splits, so some stocks that traded under $1 were counted in the $1 to $10 group. The two results are run again on prices as they traded. No verdict changes here." }) },
  "2026-12-29-tests2-swing-forecast-rows-on-time": { file: null, exportName: null, fields: [], name: "Amendment: the live record of the swing forecast on a stock's page counts only rows written before the next session opened, and reads no later VIX close", read: async () => ({ registerId: "2026-12-29-tests2-swing-forecast-rows-on-time", verdict: "descriptive record" as const, said: "Registered 2026-12-29 before its code, from write times only: some rows were written after the next session had opened, and a few of those held a VIX close from after the day they stand for. They are no longer counted. None was graded yet; the bar does not change." }) },
  "2026-12-29-tests2-strict-buy-written-on-time": { file: null, exportName: null, fields: [], name: "Amendment: the live record of the stock BUY we show never holds a session written after the next one opened", read: async () => ({ registerId: "2026-12-29-tests2-strict-buy-written-on-time", verdict: "descriptive record" as const, said: "Registered 2026-12-29 before its code and before the record's first row: a session not written before 13:30 UTC on the next session is left out and said. The rule, the bar and the dates do not change." }) },
  "2026-12-29-tests2-direction-positions-when-published": { file: null, exportName: null, fields: [], name: "Check, history: how much the commodity result with producers' positions owes to positions not yet published", read: async () => ({ registerId: "2026-12-29-tests2-direction-positions-when-published", verdict: "descriptive record" as const, said: "Registered 2026-12-29 before any figure: a history result counts the CFTC's positions as known at Friday's futures close, about an hour or two before they are published, and on time through the 2025 government shutdown. It is run again with the positions known only when they were. No verdict changes here." }) },
  "2026-12-29-tests2-under-ten-same-close-on-traded-prices": { file: null, exportName: null, fields: [], name: "Check, history: the first Under $10 result, from the flag day's close, on prices as they really traded", read: async () => ({ registerId: "2026-12-29-tests2-under-ten-same-close-on-traded-prices", verdict: "descriptive record" as const, said: "Registered 2026-12-29 before any figure: the first test's averages were taken on prices changed by later share splits. It is run again with the $1 to $10 group chosen on the prices of the day. No verdict changes here." }) },
  "2026-12-29-tests2-strict-buy-from-next-close": { file: null, exportName: null, fields: [], name: "Clarification: the stock BUY we show is also counted from the next session's close, a price a reader could really have got (described only)", read: async () => ({ registerId: "2026-12-29-tests2-strict-buy-from-next-close", verdict: "descriptive record" as const, said: "Registered 2026-12-29 before its code and before the record's first row: the same lists and the same last day, counted from the next session's close. It is printed beside the registered figures at the dates fixed for them, and it can pass nothing." }) },
  "2026-12-31-tests3-strict-buy-history-on-traded-prices": { file: null, exportName: null, fields: [], name: "Correction, history: the past test of the stock BUY we show, with its price lines read on prices as they traded", read: async () => (await import("./tests3/traded.ts")).strictTradedLedger() },
  "2026-12-31-tests3-older-buy-and-swing-on-traded-prices": { file: null, exportName: null, fields: [], name: "Correction, history: the older stock BUY and the five swing setups, with their price lines read on prices as they traded", read: async () => (await import("./tests3/traded.ts")).olderTradedLedger() },
  "2026-12-31-tests3-answer-key-check": { file: null, exportName: null, fields: [], name: "Check: were our finished tests marked with the right answers?", read: async () => (await import("./tests3/traded.ts")).answerKeyLedger() },
  "2026-12-31-tests3c-win-rate-and-base-rates-on-traded-prices": { file: null, exportName: null, fields: [], name: "Correction, history: the win-rate model, the past figures beside a BUY and the best-buy formula, with their price lines read on prices as they traded", read: async () => (await import("./tests3/round3c.ts")).winRateTradedLedger() },
  "2026-12-31-tests3c-big-moves-and-squeeze-on-traded-prices": { file: null, exportName: null, fields: [], name: "Correction, history: the chance of a big move and the squeeze chance, with their price lines read on prices as they traded", read: async () => (await import("./tests3/round3c.ts")).movesTradedLedger() },
  "2026-12-31-lag1-laggard-lists-companies-only": { file: null, exportName: null, fields: [], name: "Amendment: the likely-laggard lists hold companies only", read: async () => ({ registerId: "2026-12-31-lag1-laggard-lists-companies-only", verdict: "running", said: "Entered before any list was written. Funds, preferred shares, warrants, units, blank-check companies and listings of unknown kind cannot be on the monthly likely-laggard lists, nor among the names drawn at random beside them. The model, the bars and the dates do not change. A pass becomes less likely, because many funds trail SPY almost by nature." }) },
  "2026-12-31-lag2-laggard-lists-second-proof-of-a-company": { file: null, exportName: null, fields: [], name: "Amendment: a second proof that a listing is a company, for the likely-laggard lists", read: async () => ({ registerId: "2026-12-31-lag2-laggard-lists-second-proof-of-a-company", verdict: "running", said: "Entered before any list was written. The companies-only rule left out 33 of 465 names, mostly real companies whose SEC code and revenue are not kept here. The industry label of the site's own stock lists now counts as proof too, except labels that funds also carry. The live store held one fund, not many as we had warned. The model, the bars and the dates do not change." }) },
  "2026-12-31-tests3d-squeeze-tests-with-a-steady-fit-and-traded-prices": { file: null, exportName: null, fields: [], name: "Correction, history: the squeeze and big-move chances with a fit that cannot run away, and on prices as they traded", read: async () => (await import("./tests3/round3d.ts")).squeezeSteadyLedger() },
  "2026-12-31-tests3d-bollinger-squeeze-tests-on-traded-prices": { file: null, exportName: null, fields: [], name: "Correction, history: the Bollinger squeeze tests with their $5 line read on prices as they traded", read: async () => (await import("./tests3/round3d.ts")).bandsTradedLedger() },
  "2026-12-31-tests3e-sharp-rise-tests-on-traded-prices": { file: null, exportName: null, fields: [], name: "Correction, history: the sharp-rise tests with every price level read on prices as they traded", read: async () => (await import("./tests3/round3e.ts")).sharpRiseLedger() },
  "2026-12-29-sig23-coins-page-reading-record": { file: null, exportName: null, fields: [], name: "Record, forward: following the BUY on coin pages, after costs, beside holding the coins and holding cash (no verdict)", read: async () => ({ registerId: "2026-12-29-sig23-coins-page-reading-record", verdict: "descriptive record" as const, said: "Registered 2026-12-29 before any row. No verdict, by design: a test this size cannot tell by the end of 2027. It records what following the BUY on coin pages makes after costs, beside holding the coins and holding cash. First figures 2027-12-31." }) },
  "2026-12-29-sig23-commodities-page-reading-record": { file: null, exportName: null, fields: [], name: "Record, forward: following the BUY on commodity futures pages, after costs, beside holding them and holding cash (no verdict)", read: async () => ({ registerId: "2026-12-29-sig23-commodities-page-reading-record", verdict: "descriptive record" as const, said: "Registered 2026-12-29 before any row. No verdict, by design: a test this size cannot tell by the end of 2027. It records what following the BUY on commodity pages makes after costs, beside holding them and holding cash. First figures 2027-12-31." }) },
  "2026-12-29-sig23-currencies-page-reading-record": { file: null, exportName: null, fields: [], name: "Record, forward: following the BUY on currency pages, after costs, beside holding the pair and holding cash (no verdict)", read: async () => ({ registerId: "2026-12-29-sig23-currencies-page-reading-record", verdict: "descriptive record" as const, said: "Registered 2026-12-29 before any row. No verdict, by design: a test this size cannot tell by the end of 2027. It records what following the BUY on currency pages makes after costs, beside holding the pair and holding cash. First figures 2027-12-31." }) },
  // weak48: the forward weather log's stop after a refusal becomes the site's short wait, entered before the code.
  "2026-12-29-weak48-weather-forward-short-wait-amendment": { file: null, exportName: null, fields: [], name: "Input change: the forward weather log asks the Weather Service again after a short wait, not only after a person clears it (no date, bar or floor changes)", read: async () => ({ registerId: "2026-12-29-weak48-weather-forward-short-wait-amendment", verdict: "descriptive record" as const, said: "Registered 2026-12-29 before its code. When the Weather Service's site turns a request down, the forward weather log stops for that run, waits an hour (longer if it keeps refusing) and asks once more. Before, it stayed stopped until a person cleared it. Days it misses stay missing." }) },
  // weak48: ACIS beside the climate report, counts only, entered before the code.
  "2026-12-29-weak48-weather-forward-acis-dry": { file: null, exportName: null, fields: [], name: "A dry count: does a second official record of daily temperatures agree with the climate report (it settles nothing)", read: async () => ({ registerId: "2026-12-29-weak48-weather-forward-acis-dry", verdict: "descriptive record" as const, said: "Registered 2026-12-29 before its code. A count of how often a second official record of daily highs and lows gives the same reading as the climate report that settles the weather log. It settles nothing: the climate report stays the only source of results." }) },
  "2026-12-30-src22-dwd-station-forecast-feed": { file: null, exportName: null, fields: [], name: "Feed: the German weather service's station forecasts for six airports, stored and used by nothing yet", read: async () => ({ registerId: "2026-12-30-src22-dwd-station-forecast-feed", verdict: "descriptive record" as const, said: "Registered 2026-12-30 before its code. The forecasts are stored from the day the feed is switched on. No chance, test or word reads them; using them needs an entry of its own." }) },
  "2026-12-30-src22-futures-positions-history-feed": { file: null, exportName: null, fields: [], name: "Feed: who holds currency, coin and interest-rate futures, every week since 2006 with the moment it was published", read: async () => ({ registerId: "2026-12-30-src22-futures-positions-history-feed", verdict: "descriptive record" as const, said: "Registered 2026-12-30 before its code. The history is stored once the feed is switched on. No chance, test or word reads it; a study on it needs an entry of its own." }) },
  "2026-12-30-sig22-pages-buy-coins-history": { file: "src/lib/sig22/results.ts", exportName: "sig22Coins", fields: ["registerId", "cells"], name: "History: following the BUY shown on coin pages, after costs, against cash and against holding the coins", read: async (): Promise<Outcome> => (await import("./sig22/ledger.ts")).pagesOutcome("coins") },
  "2026-12-30-sig22-pages-buy-commodities-history": { file: "src/lib/sig22/results.ts", exportName: "sig22Commodities", fields: ["registerId", "cells"], name: "History: following the BUY shown on commodity pages, after costs, against cash and against holding them", read: async (): Promise<Outcome> => (await import("./sig22/ledger.ts")).pagesOutcome("commodities") },
  "2026-12-30-sig22-pages-buy-currencies-history": { file: "src/lib/sig22/results.ts", exportName: "sig22Currencies", fields: ["registerId", "cells"], name: "History: following the BUY shown on currency pages, after costs, against cash and against holding the pairs", read: async (): Promise<Outcome> => (await import("./sig22/ledger.ts")).pagesOutcome("currencies") },
  "2026-12-30-sig22-coin-cells-batch": { file: "src/lib/sig22/coins-results.ts", exportName: "sig22CoinRun", fields: ["registerId", "cells", "family.m"], name: "Five published rules on 28 coins together, after costs, against the whole register's false-discovery check", read: async (): Promise<Outcome> => (await import("./sig22/ledger.ts")).coinCellsOutcome() },
  // algo22 (2026-12-29): which rows the judges of tests read at a count take, each entered before its judge and before any count.
  "2026-12-29-algo22-cheap-yes-rows": { file: null, exportName: null, fields: [], name: "Clarification: which 300 bets on each exchange decide whether buying cheap 'yes' bets pays (no bar changes)", read: async () => ({ registerId: "2026-12-29-algo22-cheap-yes-rows", verdict: "descriptive record" as const, said: "Registered 2026-12-29 before any count under it. The first 300 cheap bets on each exchange to settle are read, once. Each is taken at the last price written down at least 24 hours before its close." }) },
  // algo22: the thin-quote test's rows, and the weights its entry does not name.
  "2026-12-29-algo22-live-scorecard-rows": { file: null, exportName: null, fields: [], name: "Clarification: which 1,500 events decide whether thinly quoted bets are less accurate, and what happens where the entry leaves a choice open (no bar changes)", read: async () => ({ registerId: "2026-12-29-algo22-live-scorecard-rows", verdict: "descriptive record" as const, said: "Registered 2026-12-29 before any count under it. One price per event is read, in the order results came in, once. The entry does not say how to weigh its groups, so three usual ways are worked out; if they disagree, the test stays open." }) },
  // algo22: the Catalysts calendar's rows.
  "2026-12-29-algo22-catalysts-calendar-rows": { file: null, exportName: null, fields: [], name: "Clarification: which 1,000 events decide whether the Catalysts calendar's history figures hold up (no bar changes)", read: async () => ({ registerId: "2026-12-29-algo22-catalysts-calendar-rows", verdict: "descriptive record" as const, said: "Registered 2026-12-29 before any count under it. The first 1,000 events to be graded are read, once. An event that left the calendar before its day is left out, and a move counts as 25% by the same measure as the history figure beside it." }) },
  // algo22: the 'explode next' list's rows.
  "2026-12-29-algo22-explode-next-rows": { file: null, exportName: null, fields: [], name: "Clarification: which 400 earnings reports decide whether the 'explode next' list ranks big moves (no bar changes)", read: async () => ({ registerId: "2026-12-29-algo22-explode-next-rows", verdict: "descriptive record" as const, said: "Registered 2026-12-29 before any count under it. The first 400 reports to be graded, with at least 80 from the top fifth of the list, are read once. A report whose date changed is left out." }) },
  // algo22: the usage and matchup props rows.
  "2026-12-29-algo22-props-usage-matchup-rows": { file: null, exportName: null, fields: [], name: "Clarification: which 400 player props decide whether usage and matchup together beat the price (no bar changes)", read: async () => ({ registerId: "2026-12-29-algo22-props-usage-matchup-rows", verdict: "descriptive record" as const, said: "Registered 2026-12-29 before any count under it. The first 400 agreeing props to settle are read, once, with the last price stored at least an hour before the game." }) },
  // algo22: NFL role news rows.
  "2026-12-29-algo22-nfl-role-news-rows": { file: null, exportName: null, fields: [], name: "Clarification: which 150 coach statements decide whether NFL role news comes true, and what happens if its check cannot be run (no bar changes)", read: async () => ({ registerId: "2026-12-29-algo22-nfl-role-news-rows", verdict: "descriptive record" as const, said: "Registered 2026-12-29 before any count under it. The first 150 graded coach statements are read, once. The entry's check on chance needs older games the site may no longer hold; without it no verdict is given." }) },
  // kpm1 (2026-12-30, Kalshi and Polymarket tabs round 1): an amendment to an input's freshness, entered before the code it describes.
  "2026-12-30-kpm1-matched-pair-quotes": { file: null, exportName: null, fields: [], name: "Amendment: the Kalshi side of questions both exchanges list is read each half hour, so the board's verdicts rest on recent quotes", read: async () => ({ registerId: "2026-12-30-kpm1-matched-pair-quotes", verdict: "running", said: "Amends the board four forward records choose their rows from: while its switch is on, a matched question's Kalshi quote is read twice an hour and shown when newer than the stored one. Every rule, limit, cost, grade and judging date is unchanged; the switch keeps the time it was turned on, so rows before and after can be told apart." }) },
  "2026-12-30-rise1-held-back-years": { file: null, exportName: null, fields: [], name: "Rule: 2023 and 2024 are held back from the study of what made stocks go up", read: async () => ({ registerId: "2026-12-30-rise1-held-back-years", verdict: "descriptive record" as const, said: "Registered 2026-12-30 before any rise was counted. Rises that touch 2023 or 2024 are counted and never looked at until round 38 of the study opens them once." }) },
  "2026-12-30-rise1-bar-fields-against-yahoo": { file: null, exportName: null, fields: [], name: "Data check: do the open, high, low and volume of the 15-year price history agree with a second source?", read: async () => ({ registerId: "2026-12-30-rise1-bar-fields-against-yahoo", verdict: "passed in part" as const, parts: { passed: ["open", "high", "low"], not: [{ verdict: "did not pass", items: ["volume"] }] }, said: "Volume did not pass, so no rule uses it as a checked figure. Open, high and low passed. The figures are not published, because the data provider's agreement does not allow publishing tests of its service." }) },
  "2026-12-30-rise1-big-rises-list": { file: null, exportName: null, fields: [], name: "The big rises of US stocks since 2011: how many, when, what size and which sector (no causes, nothing after a rise)", read: async () => ({ registerId: "2026-12-30-rise1-big-rises-list", verdict: "descriptive record" as const, said: "16,846 big rises of stocks at $5 or more that traded $1 million or more a day, and 22,716 of smaller names, outside the held-back years. It describes past rises. It names no cause and says nothing about what followed one." }) },
  "2026-12-30-rise1-listings-gone-by-year": { file: null, exportName: null, fields: [], name: "How many US stocks of each year since 2011 have stopped trading, and how many of them our price history holds", read: async () => ({ registerId: "2026-12-30-rise1-listings-gone-by-year", verdict: "descriptive record" as const, said: "Registered 2026-12-30 before its code. It counts the companies missing from the 15-year price history, year by year. Nothing passes or fails." }) },
  "2026-12-30-sig24-price-history-missing-sessions": { file: null, exportName: null, fields: [], name: "Correction: the long price history our stock studies export lacks a few whole sessions of April and June 2026", read: async () => ({ registerId: "2026-12-30-sig24-price-history-missing-sessions", verdict: "descriptive record" as const, said: "Up to four sessions of June 2026 are missing for most stocks, and five for SPY. Taking the same sessions out of the stock BUY's history moved its figures by a tenth of a point or less and changed no verdict. The other studies were not run again. No score is changed." }) },
  // kpm2 (2026-12-30): a correction of what counts as a lock-in set.
  "2026-12-30-kpm2-lockin-set-rule": { file: null, exportName: null, fields: [], name: "Correction: a set of bets counted as a lock-in when nothing made one of its outcomes win", read: async () => ({ registerId: "2026-12-30-kpm2-lockin-set-rule", verdict: "descriptive record" as const, said: "A film called Nobody was read as the outcome for everyone not named, by its label alone, and a Kalshi outcome waiting for its result as one that could not win. Sets of this kind written to the gap record before the fix stay as written and are reported apart. No graded test held one." }) },
  // kpm5 (2026-12-30): a correction of which pairs across the two exchanges the Best bets list calls a lock-in.
  "2026-12-30-kpm5-cheap-yes-below": { file: null, exportName: null, fields: [], name: "Amendment: in Best bets, cheap Yes bets priced 2 to 20 cents go below the other bets listed for the same reason", read: async () => ({ registerId: "2026-12-30-kpm5-cheap-yes-below", verdict: "descriptive record" as const, said: "Decided by the owner on 30 December 2026, after 300 cheap Yes bets on each exchange lost money in our test. Nothing is removed and no bar moves. Each row written down says which order it was listed under, and the two parts are reported separately." }) },
  "2026-12-30-kpm5-lockin-pairs-unchecked": { file: null, exportName: null, fields: [], name: "Correction: pairs across Kalshi and Polymarket listed as true lock-ins without a check that they are the same bet", read: async () => ({ registerId: "2026-12-30-kpm5-lockin-pairs-unchecked", verdict: "descriptive record" as const, said: "On 30 December 2026 all 21 lock-ins on the Best bets list were pairs its own rule check had set aside. From the fix, only a pair that check accepts is a lock-in. Such pairs could never be graded, so no verdict held one. Rows written before the fix stay as written and are told apart by time." }) },
  "2026-12-30-kpm2-reading-plan": { file: null, exportName: null, fields: [], name: "Amendment: the half-hourly Kalshi re-read stops asking about markets known to be over and spends those places on prices that matter more", read: async () => ({ registerId: "2026-12-30-kpm2-reading-plan", verdict: "running", said: "While its switch is on, a Kalshi market that is closed or settled is asked again after six hours instead of every half hour. The freed places read other markets for the lists visitors see, and those reads stay out of what the forward records use. No request is added, and every rule, limit, cost, grade and judging date is unchanged." }) },
  "2026-12-30-rise2-big-rises-list-v2": { file: null, exportName: null, fields: [], name: "The big rises of US stocks since 2011, second version: an earlier company under the same ticker is told apart", read: async () => ({ registerId: "2026-12-30-rise2-big-rises-list-v2", verdict: "descriptive record" as const, said: "Replaced the same day by the third version and used for nothing: its rule for telling companies apart did not allow for prices stored to the cent and called about 40 low-priced stocks an earlier company." }) },
  "2026-12-30-rise2-big-rises-list-v3": { file: null, exportName: null, fields: [], name: "The big rises of US stocks since 2011, third version: earlier companies apart, wrong prices out", read: async () => ({ registerId: "2026-12-30-rise2-big-rises-list-v3", verdict: "descriptive record" as const, said: "16,286 rises over SPY by today's companies on the main list, 303 by an earlier company under the ticker, 126 not settled. Of 200 drawn by lot and read by an AI model, 1 was wrong (a split that never happened). It names no cause and says nothing about what followed a rise." }) },
  "2026-12-30-rise2-matched-controls-and-power": { file: null, exportName: null, fields: [], name: "How a stock like another one is chosen, for looking back from a big rise and forward from an event, and how many events each kind needs", read: async () => ({ registerId: "2026-12-30-rise2-matched-controls-and-power", verdict: "descriptive record" as const, said: "A method, no pass or fail. 15,186 of 16,286 big rises (93%) have at least three like stocks. Even on dollars traded and filings; not even on daily swings, price and earlier gains. To see a 2-point edge over 20 sessions with 30 kinds of event tried takes about 540 events, 1,148 for the wildest stocks." }) },
  "2026-12-30-rise2-events-at-rises-first-look": { file: null, exportName: null, fields: [], name: "What stored events fell around the big rises since 2019, and how often the same is so for like stocks", read: async () => ({ registerId: "2026-12-30-rise2-events-at-rises-first-look", verdict: "descriptive record" as const, said: "Of 5,991 one-session rises since 2019, 49% had company news on the day or the session before, against 12% of like stocks; 46% had nothing in what we hold, against 81%. An event 'happened with' a rise; no cause is claimed and nothing here can feed a BUY." }) },
  "2026-12-30-rise2-gone-companies-price-test": { file: null, exportName: null, fields: [], name: "Can we get the prices of US companies that are gone: twenty names", read: async () => ({ registerId: "2026-12-30-rise2-gone-companies-price-test", verdict: "did not pass" as const, said: "No, not enough of them. Companies that are gone stay missing from our 15-year price history, which makes past results look better than they were. The counts are not published, because the data provider's agreement does not allow publishing tests of its service." }) },
  "2026-12-30-rise3-after-results": { file: null, exportName: null, fields: [], name: "After company results: how many stocks rose, how many fell, against stocks like them, from the first open one could surely get", read: async () => ({ registerId: "2026-12-30-rise3-after-results", verdict: "did not pass" as const, said: "None of 14 groups went on rising, or falling, by more than stocks like them (28 cells, each asked both ways). All results since 2012 without 2023 and 2024: 21 sessions after the first sure open the mean was 0.14 points ahead of like stocks (78,044 results days, t 0.9) and a round trip costs 0.67; 49.5% ended ahead of them. A big rise and a big fall were about as common, 3.8% and 3.0%. Companies that are gone are missing: were one in ten of them to have fallen to nothing after its last results, the mean would be below zero." }) },
  "2026-12-30-rise4-after-company-news": { file: null, exportName: null, fields: [], name: "After each kind of company news since 2019: how many stocks rose, how many fell, against stocks like them, from the first open one could surely get", read: async () => ({ registerId: "2026-12-30-rise4-after-company-news", verdict: "did not pass" as const, said: "None of seven kinds of news (agreements, closed deals, private share sales, changes of chiefs, other news, passive stakes, runs of insider forms) went on rising, or falling, by more than stocks like them: 98 cells, each asked both ways; 32 had too few events to tell. After 21 sessions the lead over like stocks ran from 1.39 points behind (private share sales) to 0.05 behind (insider forms), before a round trip of about 0.63. Private share sales, closed deals and agreements came closest to holding up as a fall (corrected p 0.08, line 0.05). 2019 to 2022 with 2025 and 2026. Companies that are gone are missing, which flatters every kind." }) },
  "2026-12-30-rise5-sector-waves": { file: null, exportName: null, fields: [], name: "One stock of an industry jumps or drops on its news: do the others follow, from the next open one could buy at, against like stocks and SPY", read: async () => ({ registerId: "2026-12-30-rise5-sector-waves", verdict: "did not pass" as const, said: "After the run the site's stored filing times were found to be four or five hours late, and 57% of the jumps are dated with one. Run once more with the right times, as a test of its own, the answer was the same. As first run: no. 11,779 times since 2012 (without 2023 and 2024) one or more stocks of an industry moved 10% or more on results or news. That same day the others moved the same way, 0.36 points more than like stocks after a jump and 0.31 after a drop. From the next open they were level with like stocks: 0.00 points after 1 session, within 0.03 after 5, within 0.05 after 20, and a round trip costs about 0.65. None of 42 cells (seven groups, jumps and drops, three horizons, each asked both ways) held up. The industry is today's, and companies that are gone are missing." }) },
  // earn3 (the filing clock): rise3 and rise4 once more, with the filings' days worked out from the SEC's times read right.
  "2026-12-30-earn3-company-news-right-clock": { file: null, exportName: null, fields: [], name: "After company results and seven kinds of company news, once more, with the filing times read right: how many stocks rose, how many fell, against stocks like them", read: async () => ({ registerId: "2026-12-30-earn3-company-news-right-clock", verdict: "did not pass" as const, said: "The same answer as the first two runs: no. None of 126 cells, each asked both ways, went on rising or falling by more than stocks like them. After all results the mean was 0.14 points ahead of like stocks after 21 sessions (78,045 results days) and a round trip costs 0.67. After seven kinds of news it ran from 1.42 points behind (private share sales) to 0.03 behind (insider forms). Private share sales, closed deals and agreements came close to holding up as a fall again, and again did not (corrected p 0.08, the line is 0.05). Only the filing days were changed. Companies that are gone are missing." }) },
  "2026-12-30-earn3-filing-clock-correction": { file: null, exportName: null, fields: [], name: "Correction: filing times were read 4 to 5 hours late, and which tests used them", read: async () => ({ registerId: "2026-12-30-earn3-filing-clock-correction", verdict: "descriptive record" as const, said: "The SEC gives its times in UTC and the site read them as New York time. Never early, so no test used a paper before it was public. Of 71,347 results papers 2.6% were counted a trading day late, of quarterly and yearly reports about 16%. No verdict or figure is changed; the tests after results and after company news are run once more, and five running records keep the reading they began with." }) },
  "2026-12-30-earn3-sector-waves-right-clock": { file: null, exportName: null, fields: [], name: "One stock of an industry jumps or drops on its news, run once more with the SEC's times read right: do the others follow, from the next open one could buy at", read: async () => ({ registerId: "2026-12-30-earn3-sector-waves-right-clock", verdict: "did not pass" as const, said: "The same answer as the first run: no. 11,828 times one or more stocks of an industry moved 10% or more on results or news, 49 more than before. That same day the others moved the same way, 0.36 points more than like stocks after a jump and 0.30 after a drop. From the next open they were level with like stocks: 0.00 points after 1 session, within 0.03 after 5 and within 0.05 after 20, and a round trip costs about 0.65. None of 42 cells, each asked both ways, held up. The industry is today's, and companies that are gone are missing." }) },
  "2026-12-30-rise5-crash-rebounds": { file: null, exportName: null, fields: [], name: "After a market fall of 10% or more: which stocks led the way back, and did what held before 2020 hold in the next falls", read: async () => ({ registerId: "2026-12-30-rise5-crash-rebounds", verdict: "too few to tell" as const, said: "Three falls before 2020 to learn from and three later ones (2020, 2022, 2025) to judge: too few for a verdict. Of eight things one could see on the day of the turn, one pointed the same way in all three earlier falls, a higher share price, and weakly. In the later falls it was not ahead of the average stock each time. Stocks that swung most led after 2020 and 2025 and trailed in 2022. After each of the three turns of 2022 that can be followed so far, SPY stood lower 63 sessions later. Companies that went under are missing, which flatters every way back." }) },
  "2026-12-30-algo26-rows-after-the-start": { file: null, exportName: null, fields: [], name: "Correction: flags on games written after the start, or within the hour before it, do not count in the test of bookmakers' lines", read: async () => ({ registerId: "2026-12-30-algo26-rows-after-the-start", verdict: "descriptive record" as const, said: "The test of bookmakers' lines counts only flags written more than an hour before a game starts. The site could also write one later, setting a line from before the game beside a price from during it. Such flags, and those whose start is not known, are left out of the verdict and counted beside it. Decided from the times alone, before any count or result. No row is deleted and no bar moves." }) },
  "2026-12-30-cause1-news-archive-and-its-clock": { file: null, exportName: null, fields: [], name: "Rule: how past headlines are kept, which days are fetched first, and how their times are proved", read: async () => ({ registerId: "2026-12-30-cause1-news-archive-and-its-clock", verdict: "descriptive record" as const, said: "Registered before the feed was asked for one past story. It fixes what is kept of a headline, which days are fetched first, drawn by lot, and how the times of the stories are proved against papers whose minute the SEC gives. A story written because the price moved is never counted as news before the move. No price is read here." }) },
  "2026-12-30-algo27-prices-during-games": { file: null, exportName: null, fields: [], name: "Clarification: daily bet prices from during a game stay in the tests that read them, and are counted beside each verdict", read: async () => ({ registerId: "2026-12-30-algo27-prices-during-games", verdict: "descriptive record" as const, said: "Kalshi keeps a game's question open for days after the game, so a price a day before the close can be from during the game. The tests that read the site's daily prices count time to the close or from a news item, never to a game's start, so by their own words these prices stay in. How many there were is said beside each verdict. Decided from the entries' words, before any count per test and before any result." }) },
  "2026-12-30-algo28-starts-still-not-known": { file: null, exportName: null, fields: [], name: "Rule: where a game's start may be read from, what replaces a start that was put off, and how old each price behind a BUY was", read: async () => ({ registerId: "2026-12-30-algo28-starts-still-not-known", verdict: "descriptive record" as const, said: "Most Kalshi games carry only their day. This rule names the lists the site already reads that may state a start, keeps one name for one game, and says when a later start replaces an earlier one. The exchange's expected result time is never taken for a start. Every new BUY keeps when its prices were read. It holds back no BUY and changes no verdict." }) },
  "2026-12-30-algo29-score-chance-history": { file: "src/lib/algo29/score-chance-results.ts", exportName: "scoreChanceHistory", name: "A chance for a running NFL or NHL game from the score and the time left", fields: ["registerId", "kinds.*.league", "kinds.*.kind", "kinds.*.passes"], read: async () => { const r = (await import("./algo29/score-chance-results.ts")).scoreChanceHistory; return fromArms(r.registerId, r.kinds.map((k) => ({ label: `${k.league} ${k.kind}`, ok: k.passes })), "Read once on four seasons kept aside, 1,139 NFL and 5,592 NHL games. Knowing the score and the time left gives a far better chance than our view from before the game, and than the pace carried on, for all six kinds of bet. The winner and the total are also well calibrated: when it says 70%, about 70 in 100 came true. The spread is not (off by up to 8 points), so it writes no spread BUYs. It says nothing about beating a price."); } },
  "2026-12-30-algo29-score-buys-nhl-forward": { file: null, exportName: null, fields: [], name: "BUYs that know the score, NHL, from 8 January 2027", read: async () => ({ registerId: "2026-12-30-algo29-score-buys-nhl-forward", verdict: "running" as const, said: "Runs beside today's BUYs and changes none of them. Judged once on 2027-05-01: is the chance better than the one from before the game, and do its BUYs come out above zero after the fee. Until then only counts are shown." }) },
  "2026-12-30-algo29-score-buys-nfl-forward": { file: null, exportName: null, fields: [], name: "BUYs that know the score, NFL, from 8 January 2027", read: async () => ({ registerId: "2026-12-30-algo29-score-buys-nfl-forward", verdict: "running" as const, said: "Runs beside today's BUYs and changes none of them. Judged once on 2028-02-20, because only about 25 games are left this season. It starts only when the stored scores show which team's comes first. Until then only counts are shown." }) },
  "2026-12-30-algo29-before-start-history": { file: "src/lib/algo29/prestart-results.ts", exportName: "beforeStartHistory", name: "Our own chance for an NFL or NHL game before it starts", fields: ["registerId", "kinds.*.league", "kinds.*.kind", "kinds.*.passes"], read: async () => { const { beforeStartHistory: r } = await import("./algo29/prestart-results.ts"); return fromArms(r.registerId, r.kinds.map((k) => ({ label: `${k.league} ${k.kind}`, ok: k.passes })), "Before the game, with no score to go on: better than the plain share of past games for all six kinds of bet, but only the NHL spread was also well calibrated, so only that one may be shown. The seasons had been read once before for the other test, so the live record is the real answer. It says nothing about beating a price."); } },
  "2026-12-30-algo29-before-start-nhl-forward": { file: null, exportName: null, fields: [], name: "Our own chance before the start, NHL, from 8 January 2027", read: async () => ({ registerId: "2026-12-30-algo29-before-start-nhl-forward", verdict: "running" as const, said: "Judged once on 2027-05-01: is the chance better than the plain share of past games, and would its BUYs come out above zero after the fee. Until then only counts are shown." }) },
  "2026-12-30-algo29-before-start-nfl-forward": { file: null, exportName: null, fields: [], name: "Our own chance before the start, NFL, from 8 January 2027", read: async () => ({ registerId: "2026-12-30-algo29-before-start-nfl-forward", verdict: "running" as const, said: "Judged once on 2028-02-20. Until then only counts are shown." }) },
  "2026-12-30-kpm158-coins-own-chance-history": { file: "src/lib/kpm158/history-results.ts", exportName: "coinsOwnHistory", name: "Our own chance that Bitcoin or Ether ends above a level, from its own past prices", fields: ["registerId", "keptAside.better", "keptAside.groups.*.group", "keptAside.groups.*.calibrated"], read: async () => { const r = (await import("./kpm158/history-results.ts")).coinsOwnHistory; return fromArms(r.registerId, [{ label: "smaller miss than a plain bell curve", ok: r.keptAside.better }, ...r.keptAside.groups.map((g) => ({ label: `right as often as it says, ${g.group} hours left`, ok: g.calibrated }))], "Read once on 140 days kept aside, 16 July to 2 December 2025. The chance has a smaller miss than a plain bell curve of the last 30 days, almost all of it with up to a day left; from three days on there is no gain. Near the price and far from it, what it said and what came true were within 3 points; prices fell in that stretch, so chances of ending above were up to 4 points too high. Levels were made up and no bet's price was read: it says nothing about beating a price."); } },
  "2026-12-30-kpm158-coins-own-chance-forward": { file: null, exportName: null, fields: [], name: "Live: our own chance for daily Bitcoin and Ether questions against the price, and after fees", read: async () => {
    const [{ sequentialLedgerRead }, { FORWARD }] = await Promise.all([import("./bp7/sequential-looks.ts"), import("./kpm158/ids.ts")]);
    return sequentialLedgerRead(FORWARD, new Date().toISOString().slice(0, 10));
  } },
  "2026-12-30-kpm158-coins-own-chance-buy-shown": { file: null, exportName: null, fields: [], name: "A display rule: our own coin chance is called a BUY only after its live test has passed (no pass or fail)", read: async () => ({ registerId: "2026-12-30-kpm158-coins-own-chance-buy-shown", verdict: "descriptive record" as const, said: "The live test is not expected to pass, because firms with faster prices watch these markets. Until it does, a bet shows our chance as untested and no call changes. First answer: 2027-04-20 at the earliest." }) },
  "2026-12-31-kpm166-listed-games-matched": { file: null, exportName: null, fields: [], name: "Rule: every game on the bookmakers' lists the site reads anyway is kept and set beside the exchanges' questions", read: async () => ({ registerId: "2026-12-31-kpm166-listed-games-matched", verdict: "descriptive record" as const, said: "Two programs must name the same game and side, or no line is used. On 324 pairs from real open questions of 31 December 2026, with near misses beside them, 314 were found, 10 were left as not sure and none was wrong. The lists' team names there came from fixed tables, not from a bookmaker, so live lists are counted apart. No request is added and our own chance never uses a line." }) },
  "2026-12-31-kpm166-game-lines-forward": { file: null, exportName: null, fields: [], name: "Live: the bookmakers' line on a game against the exchange's price, after fees", read: async () => {
    const [{ sequentialLedgerRead }, { FORWARD }] = await Promise.all([import("./bp7/sequential-looks.ts"), import("./kpm166/ids.ts")]);
    return sequentialLedgerRead(FORWARD, new Date().toISOString().slice(0, 10));
  } },
  "2026-12-30-kpm151-where-buys-go-wrong": { file: null, exportName: null, fields: [], name: "Map: in which places the BUYs on Kalshi and Polymarket are wrong too often", read: async () => ({ registerId: "2026-12-30-kpm151-where-buys-go-wrong", verdict: "descriptive record" as const, said: "One map for every kind of BUY on the two exchanges: how often it was right, against the price paid and after fees. How large and how often a fault must be was fixed first. It reads a kind only after that kind's own test has been judged, so today it holds nothing. It can name a fault; it cannot say that a BUY works." }) },
  "2026-12-30-kpm156-outside-view-v2-forward": { file: null, exportName: null, fields: [], name: "Whether the outside view on the newest chance and price forecasts better than the older version, and whether its leans pay after fees", read: async () => ({ registerId: "2026-12-30-kpm156-outside-view-v2-forward", verdict: "running", said: "A forward record beside the older version's. Once a day, for each question an outside source also prices, both versions' chances and the newest price are written down at one moment. Judged once on 2027-06-30: is the newer chance closer to how it ended, on at least 300 questions, and do its leans make money at the asking price after fees, on at least 150. The older version keeps its own record and judge. Until then every such row is untested." }) },
  "2026-12-30-kpm156-outside-chance-reading-places": { file: null, exportName: null, fields: [], name: "Rule: free places in the half-hourly Kalshi reads go to questions that have an outside chance", read: async () => ({ registerId: "2026-12-30-kpm156-outside-chance-reading-places", verdict: "descriptive record" as const, said: "Two re-reads of Kalshi leave places empty or fill them by money traded. While the switch is on, those places go to questions an outside source also prices, so the chance can be set beside a fresh price. No request is added. The added prices reach only the lists visitors see, never what a registered record reads. It changes no rule and no verdict." }) },
  "2026-12-30-kpm156-outside-matching-resumes": { file: null, exportName: null, fields: [], name: "Rule: outside figures are matched to every open question in turn, and both exchanges' shared questions are all on the board", read: async () => ({ registerId: "2026-12-30-kpm156-outside-matching-resumes", verdict: "descriptive record" as const, said: "Each half hour the site sets outside figures against open questions. It ran out of time after the most traded ones and began again with the same ones, so others were never reached and old figures stayed. It now goes on from where it stopped. The boards visitors see also hold every question listed on both exchanges, not only the heavily traded ones. How a question is matched does not change, and no verdict does." }) },
  "2026-12-30-kpm156-party-source-read": { file: null, exportName: null, fields: [], name: "Rule: a party named as the source in Polymarket's rule is read as the source", read: async () => ({ registerId: "2026-12-30-kpm156-party-source-read", verdict: "descriptive record" as const, said: "Polymarket's rule on the 2028 nominees says it settles on official party sources. Our reader missed that wording and stored no source, so these pairs could not be compared with Kalshi's. It now reads the party's name. The comparison itself does not change, and no verdict does." }) },
  "2026-12-31-card3-coin-bet-places": { file: null, exportName: null, fields: [], name: "Rule: empty places in the half-hourly gap check go to Bitcoin and Ether bets that can have a card", read: async () => ({ registerId: "2026-12-31-card3-coin-bet-places", verdict: "descriptive record" as const, said: "The gap check asks about at most 60 names in requests that have room for 100. While the switch is on, the empty places ask about open Bitcoin and Ether bets with 8 to 24 hours left, right when the coin's own price is stored. No request is added and nobody loses a place. Only the coin cards read these prices; no list and no record does." }) },
  "2026-12-31-card3-long-waits-last": { file: null, exportName: null, fields: [], name: "Rule: bets that lock money up for more than 90 days are listed after the others, and say how much they gain a year", read: async () => ({ registerId: "2026-12-31-card3-long-waits-last", verdict: "descriptive record" as const, said: "An order and words only. Each such row says what $100 becomes after fees, when it is paid and the gain a year. Nothing is hidden, and every stored list and record keeps its own order." }) },
  "2026-12-31-card1-coin-cards-rule": { file: null, exportName: null, fields: [], name: "Rule: practice cards for daily Bitcoin and Ether bets, how they are chosen and when they end (no pass or fail)", read: async () => ({ registerId: "2026-12-31-card1-coin-cards-rule", verdict: "descriptive record" as const, said: "Only bets with 8 to 24 hours left, at most one for a coin and settling time. Each card names the coin price at which it stops holding, because our prices are read twice an hour. The amount is out of a made-up $100 and real money reads $0." }) },
  "2026-12-31-card1-coin-cards-forward": { file: null, exportName: null, fields: [], name: "Practice bets on the coin cards, Bitcoin and Ether: do they make money after fees", read: async () => ({ registerId: "2026-12-31-card1-coin-cards-forward", verdict: "running" as const, said: "Every card is written down before its bet settles, with the price and the practice amount. Judged once on 2028-01-08, because other tests hold the same bets until the end of 2027. Expected: it does not pass, or there are too few to tell. Until then only counts are shown." }) },
  "2026-12-31-algo34-price-after-buy-counts": { file: null, exportName: null, fields: [], name: "Count: can we tell, in a sensible time, whether prices move toward our BUYs after we show them", read: async () => ({ registerId: "2026-12-31-algo34-price-after-buy-counts", verdict: "descriptive record" as const, said: "A count and a rule, not a test. It counts new questions a day, stored later prices and fit bets to compare with, by kind of BUY. A test is built for a kind only if a move of 2 cents could be seen within half a year. No later price of a BUY of ours is read, and no result." }) },
  "2026-12-31-kpm171-listings-that-leave": { file: null, exportName: null, fields: [], name: "Count: which bets leave our price list, how soon, and by which door", read: async () => ({ registerId: "2026-12-31-kpm171-listings-that-leave", verdict: "descriptive record" as const, said: "A count and an alarm, not a test. Our list holds open bets only, so a bet leaves it when its exchange no longer lists it as open. The count says how many leave long before their closing time and how many come back. More than 5 in 100 of either turns a row on the health page amber. No price and no result is kept." }) },
  "2026-12-31-card5-btc15-after-fees-forward": { file: null, exportName: null, fields: [], name: "Bitcoin in 15 minutes on Kalshi: does buying by our own chance make money after fees", read: async () => ({ registerId: "2026-12-31-card5-btc15-after-fees-forward", verdict: "running" as const, said: "Off until switched on. Each buy is written down at the asking price read a second time, at least 20 seconds later, with the fee. Judged once on 2027-07-08. Expected: it loses money, because these prices follow Bitcoin faster than we do. Half a year is needed to see a gain of 3 cents a contract. Until then only counts are shown." }) },
  "2026-12-31-card7-nba-before-start-history": { file: "src/lib/card7/nba-before-start-results.ts", exportName: "nbaBeforeStart", name: "Our own chance for an NBA game before it starts", fields: ["registerId", "kinds.*.kind", "kinds.*.passes"], read: async () => { const { nbaBeforeStart: r } = await import("./card7/nba-before-start-results.ts"); return fromArms(r.registerId, r.kinds.map((k) => ({ label: k.kind, ok: k.passes })), "From past final scores, home and who played the day before: on six parts of past seasons kept aside, better than two plain chances, and a stated 60 came true about 60 times in 100. It does not know who is hurt, and it says nothing about beating a price."); } },
  "2026-12-31-card7-nba-before-start-forward": { file: null, exportName: null, fields: [], name: "Our own NBA chance, written down before each game, against the plain share of recent games", read: async () => ({ registerId: "2026-12-31-card7-nba-before-start-forward", verdict: "running" as const, said: "Off until switched on. A chance is written in the last three hours before a game, with the price at that time. Judged once on 2027-07-01 by final scores. Until then only counts are shown." }) },
  "2026-12-31-card7-nba-cards-forward": { file: null, exportName: null, fields: [], name: "Practice bets on the NBA cards: do they make money after fees", read: async () => ({ registerId: "2026-12-31-card7-nba-cards-forward", verdict: "running" as const, said: "Off until switched on. Every card is written down before its game, with the price and the practice amount. Judged once on 2028-07-01. Expected: it does not pass, because the price knows who is hurt and we do not. Until then only counts are shown." }) },
  "2026-12-31-card18-practice-size-seasons": { file: "src/lib/card18/season-results.ts", exportName: "practiceSeasons", fields: ["registerId", "verdict", "halfLost"], name: "Check: is the practice amount on a bet card a sound one? (made-up winters only)", read: async () => ({ registerId: "2026-12-31-card18-practice-size-seasons", verdict: "descriptive record" as const, said: "Two programs made up thousands of winters. If our number is right, the made-up $100 almost never fell by half. If it is no better than the price, it did in about half of the winters for hockey and weather cards, and in 81 of 100 for NBA cards. We tried 15 lower limits, and none met the bars we had written first. So the amounts stay as they are, out of made-up money, and real money stays at $0." }) },
  "2026-12-31-card8-nfl-v2-fit": { file: "src/lib/card8/nfl-v2-fit-results.ts", exportName: "nflV2Fit", fields: ["registerId", "verdict", "fit"], name: "Rule: how the second version of our own NFL chance is made and on which seasons (no pass or fail)", read: async () => ({ registerId: "2026-12-31-card8-nfl-v2-fit", verdict: "descriptive record" as const, said: "Made from past final scores and the home side only, on games of 2020 to 2022. It uses the shares of margins that games really end with, and one number that says how sure it may be. Every past season was read before, so the fit proves nothing. Only games to come can test it." }) },
  "2026-12-31-card8-nfl-before-start-forward": { file: null, exportName: null, fields: [], name: "Our own NFL chance, version two, written down before each game, against the plain share of recent games", read: async () => ({ registerId: "2026-12-31-card8-nfl-before-start-forward", verdict: "running" as const, said: "Off until switched on. A chance is written in the last three hours before a game. The winner and the spread are judged once on 2029-02-20, the points in all on 2031-02-20: one season has too few games to tell an honest chance from one that is too sure. Until then only counts are shown." }) },
  "2026-12-31-card8-nfl-cards-rule": { file: null, exportName: null, fields: [], name: "Rule: when football games may get a practice card (no pass or fail)", read: async () => ({ registerId: "2026-12-31-card8-nfl-cards-rule", verdict: "descriptive record" as const, said: "Not yet. Every kind of card shown today passed a test on past seasons first, and football has no past season left to test on. A kind may open only after its live record has passed, in February 2029 at the earliest." }) },
  "2026-12-31-card13-weather-high-history": { file: "src/lib/card13/weather-high-results.ts", exportName: "weatherHigh", name: "A new version of our own chance for the day's high in seven cities, and the cards it would have given, on past days and prices", fields: ["registerId", "parts.*.part", "parts.*.verdict"], read: async () => { const { weatherHigh: r } = await import("./card13/weather-high-results.ts"); return fromArms(r.registerId, r.parts.map((p) => ({ label: p.part === "high" ? "cards above 20 cents" : "long shots, 2 to 20 cents", ok: p.verdict === "passed" })), "Read once on 238 days kept aside. Cards above 20 cents made nothing. Long shots made 4.6 cents a share after the fee on 337 cards, but only just clear of chance, and all of it in the second half. For those picks our own number was about twice too high."); } },
  "2026-12-31-card13-weather-high-forward": { file: null, exportName: null, fields: [], name: "The new version of our own chance for the day's high, written down the evening before", read: async () => ({ registerId: "2026-12-31-card13-weather-high-forward", verdict: "running" as const, said: "Off until switched on. A chance is written the evening before the day, with the price at that time. Judged once on 2028-01-08. Until then only counts are shown." }) },
  "2026-12-31-wx1-weather-high-source-forward": { file: null, exportName: null, fields: [], name: "The same weather chance, for bets that The Weather Company decides", read: async () => ({ registerId: "2026-12-31-wx1-weather-high-source-forward", verdict: "running" as const, said: "Kalshi's rules for a day's high now name The Weather Company. A chance is written the evening before the day, with the price at that time. We take its reading to be the same as the National Weather Service's; that is checked on the day of the verdict. Judged once on 2028-01-08. Until then only counts are shown." }) },
  "2026-12-31-wx2-weather-marks-source-count": { file: null, exportName: null, fields: [], name: "Count: do two weather tests that go by the Weather Service's report also hold for Kalshi's bets", read: async () => ({ registerId: "2026-12-31-wx2-weather-marks-source-count", verdict: "descriptive record" as const, said: "A count, not a test. Two of our weather tests are marked by the Weather Service's report. Kalshi's rules now name The Weather Company. On 2027-03-31 we count on how many days both named the same range. Until then those two tests speak about the report, not about the bet." }) },
  "2026-12-31-wx2-weather-afternoon-price-forward": { file: null, exportName: null, fields: [], name: "Our chance for the day's high at two in the afternoon, against Kalshi's price at that time", read: async () => ({ registerId: "2026-12-31-wx2-weather-afternoon-price-forward", verdict: "running" as const, said: "The chance knows the airport's highest reading so far. It is marked by how Kalshi settled the bets. Judged once on 2027-06-30. Expected: it does not pass, because the price sees the same readings. Until then only counts are shown." }) },
  "2026-12-31-wx2-weather-observed-own-forward": { file: null, exportName: null, fields: [], name: "Does the airport's highest reading so far make our own chance for the day's high better", read: async () => ({ registerId: "2026-12-31-wx2-weather-observed-own-forward", verdict: "running" as const, said: "Our chance at one in the afternoon with that reading, against the same chance without it. It is marked by how Kalshi settled the bets, on days from March 2027. Judged once on 2027-06-30. Expected: it passes. That would say nothing about the price. Until then only counts are shown." }) },
  "2026-12-31-wx2-three-weather-tests-will-not-be-run": { file: null, exportName: null, fields: [], name: "Three weather tests that will not be run, and why (it changes no rule or verdict)", read: async () => ({ registerId: "2026-12-31-wx2-three-weather-tests-will-not-be-run", verdict: "descriptive record" as const, said: "Decided 2026-12-31. None of the three ever had a row, and no program scores them. Two of their questions are asked again on rows we do write, marked by how Kalshi settled. The third is asked by the record of our evening weather chance." }) },
  "2026-12-31-card13-weather-cards-forward": { file: null, exportName: null, fields: [], name: "Practice bets on weather long shots: do they make money after fees", read: async () => ({ registerId: "2026-12-31-card13-weather-cards-forward", verdict: "running" as const, said: "Off until switched on. Every card is written down before its day, with the price and the practice amount. Judged once on 2028-01-08. Expected: it does not pass. On past days such picks made money, but only just, and all of it in the second half. Until then only counts are shown." }) },
  "2026-12-31-card10-mlb-before-start-history": { file: "src/lib/card10/mlb-before-start-results.ts", exportName: "mlbBeforeStart", name: "Our own chance for baseball games before they start, on past seasons kept aside", fields: ["registerId", "kinds.*.kind", "kinds.*.passes"], read: async () => { const { mlbBeforeStart: r } = await import("./card10/mlb-before-start-results.ts"); return fromArms(r.registerId, r.kinds.map((k) => ({ label: k.kind, ok: k.passes })), "From past final scores, home, park and who played the day before, read once on five past seasons kept aside. All three kinds beat the plain share of recent games, but only winning by two runs or more was honest enough in every tenth. For who wins, one group was 5.1 points off where 5 was allowed; for the runs in all, one was 5.7 points off. It is no cleverer than a simple rating of the teams (Elo). It does not know who pitches, and it says nothing about beating a price."); } },
  "2026-12-31-card10-mlb-before-start-forward": { file: null, exportName: null, fields: [], name: "Our own baseball chance, written down before each game, against the plain share of recent games", read: async () => ({ registerId: "2026-12-31-card10-mlb-before-start-forward", verdict: "running" as const, said: "Off until switched on. A chance is written in the last three hours before a game. Judged once on 2028-11-20 by final scores, after two seasons: baseball games are so close to even that one season cannot tell. Until then only counts are shown." }) },
  "2026-12-31-kpm170-own-coin-chance-for-an-old-figure": { file: null, exportName: null, fields: [], name: "Rule: our own coin chance beside a Best bets row whose outside figure is old (no pass or fail)", read: async () => ({ registerId: "2026-12-31-kpm170-own-coin-chance-for-an-old-figure", verdict: "descriptive record" as const, said: "Off until switched on. A Bitcoin or Ether row whose only outside figure is over an hour older than its price then uses our own untested chance to say the most to pay. No row moves, and every record goes on as before." }) },
  "2026-12-31-kpm174-half-hours-without-kalshi": { file: null, exportName: null, fields: [], name: "Count: half hours without a read of Kalshi's list, and why", read: async () => ({ registerId: "2026-12-31-kpm174-half-hours-without-kalshi", verdict: "descriptive record" as const, said: "A count and an alarm, not a test. We read Kalshi's list every half hour. When Kalshi asks us to wait, or our run starts too late, a half hour passes without a read. Two in a row turn a row on the health page amber." }) },
  "2026-12-31-kpm175-our-own-checks-ask-less": { file: null, exportName: null, fields: [], name: "Count: does Kalshi refuse us less often once our own checks of the site ask less", read: async () => ({ registerId: "2026-12-31-kpm175-our-own-checks-ask-less", verdict: "descriptive record" as const, said: "A count, not a test. Our own check opens every page after each release and made us ask Kalshi again for prices we had just stored. Off until switched on: it then reads the stored ones. Expected: about 6 refusals a day instead of 10. Read once, after seven days." }) },
  "2026-12-31-kpm178-politics-prices-by-name": { file: null, exportName: null, fields: [], name: "Count: may we ask Kalshi less for the Politics page without changing the daily record", read: async () => ({ registerId: "2026-12-31-kpm178-politics-prices-by-name", verdict: "descriptive record" as const, said: "A count, not a test. We write down politics prices every day. On 26 of 32 days a new one came in after the first run of the day. An older list would have missed it or been late. So that record goes on as before, and only what a visitor's page asks for may change. Off until switched on." }) },
  "2026-12-31-kpm173-old-prices-and-unused-chances": { file: null, exportName: null, fields: [], name: "Rule and count: old Kalshi prices on Best bets, and rows that name no price though a chance is held", read: async () => ({ registerId: "2026-12-31-kpm173-old-prices-and-unused-chances", verdict: "descriptive record" as const, said: "Two rules, not a test. Off until switched on. Old Kalshi prices on Best bets are then read in empty places of requests we send anyway. And a row about news and price says how likely the bet looks, where we already hold a fresh number for it. No row moves, and every record goes on as before." }) },
  "2026-12-31-kpm164-one-row-best-price": { file: null, exportName: null, fields: [], name: "Rule: Best bets with one row a bet, the cheaper exchange and the most to pay (no pass or fail)", read: async () => ({ registerId: "2026-12-31-kpm164-one-row-best-price", verdict: "descriptive record" as const, said: "Off until switched on. The page then joins two rows only where the rule check calls them one bet, and says the most to pay. Every record goes on reading the stored list as before." }) },
  "2026-12-31-card10-mlb-cards-rule": { file: null, exportName: null, fields: [], name: "Rule: when baseball games may get a practice card (no pass or fail)", read: async () => ({ registerId: "2026-12-31-card10-mlb-cards-rule", verdict: "descriptive record" as const, said: "Not yet. A kind may open only by a new entry, and only if it passed the test on past seasons. The card will say first that we do not know who pitches." }) },
  "2026-12-31-card2-lines-on-time-rule": { file: null, exportName: null, fields: [], name: "Rule: bookmakers' lines read shortly before the games that have the most open bets (no pass or fail)", read: async () => ({ registerId: "2026-12-31-card2-lines-on-time-rule", verdict: "descriptive record" as const, said: "Up to three more requests a day, each about 50 minutes before the largest group of a league's games, right after the exchanges' prices are stored. They stop before any other reader of the same source when the month's allowance runs low, and no running record is fed by them. Off until switched on." }) },
  "2026-12-31-card2-names-matched": { file: null, exportName: null, fields: [], name: "Rule: the names of college teams, as the exchanges and lists of games write them (a check, no bet)", read: async () => ({ registerId: "2026-12-31-card2-names-matched", verdict: "descriptive record" as const, said: "A fixed table of names with two programs that must agree. It passes with no wrong pair and at least 80 in 100 found on listings kept aside. If it does not pass, college games get no card." }) },
  "2026-12-31-card2-line-cards-forward": { file: null, exportName: null, fields: [], name: "Practice bets on cards made from the bookmakers' odds: do they make money after fees", read: async () => ({ registerId: "2026-12-31-card2-line-cards-forward", verdict: "running" as const, said: "Off until switched on. The chance on these cards is the bookmakers', not ours. Every card is written down before its game, with the price and the practice amount. Judged once on 2028-07-08. Expected: too few cards to tell. Until then only counts are shown." }) },
  "2026-12-31-algo30-three-tests-will-not-be-run": { file: null, exportName: null, fields: [], name: "Three tests that will not be run, and why (it changes no rule or verdict)", read: async () => ({ registerId: "2026-12-31-algo30-three-tests-will-not-be-run", verdict: "descriptive record" as const, said: "Decided 2026-12-31. Each of the three needs figures the site does not hold and has no program. They are neither a pass nor a fail, and still count as tried wherever many tests are corrected for." }) },
  "2026-12-31-algo30-devig-two-way-reading": { file: null, exportName: null, fields: [], name: "How the two-way margin test is read: which copy, which seasons, which order (written before its programs)", read: async () => ({ registerId: "2026-12-31-algo30-devig-two-way-reading", verdict: "descriptive record" as const, said: "Written 2026-12-31 before either program existed. It fixes what 2026-12-12-devig-two-way-history left open and changes none of its rules. Its answer is on that test." }) },
  "2026-12-31-kpm159-bet-card-rule": { file: null, exportName: null, fields: [], name: "Rule: which bets may have a card, what it says, and how the amount is worked out (no pass or fail)", read: async () => ({ registerId: "2026-12-31-kpm159-bet-card-rule", verdict: "descriptive record" as const, said: "A card names a side, the most to pay and a small amount. Only a chance that no running test forbids to show may have one: today hockey. Until a kind of card has passed its own test, the amount is out of a made-up $100 and real money reads $0." }) },
  "2026-12-31-kpm159-practice-cards-forward": { file: null, exportName: null, fields: [], name: "Practice bets on the cards, NHL: do they make money after fees", read: async () => ({ registerId: "2026-12-31-kpm159-practice-cards-forward", verdict: "running" as const, said: "Every card is written down before its event ends, with the price and the practice amount. Judged once on 2027-07-01, each kind on its own, on at least 100 games. Expected: it does not pass. Until then only counts are shown." }) },
  "2026-12-31-kpm157-shown-buys-forward": { file: null, exportName: null, fields: [], name: "BUYs exactly as shown on Kalshi and Polymarket, and the leans of Best bets below its first 20: do they make money after fees", read: async () => ({ registerId: "2026-12-31-kpm157-shown-buys-forward", verdict: "running" as const, said: "An older record keeps the first rule's BUYs, which are often not what the page shows. This one keeps what a visitor saw. Judged once on 2027-07-01, each kind on its own. Until then only counts are shown." }) },
  "2026-12-30-rise6-long-slow-winners": { file: null, exportName: null, fields: [], name: "What company accounts looked like at the start of a long, slow rise, and how often the same accounts were followed by nothing", read: async () => ({ registerId: "2026-12-30-rise6-long-slow-winners", verdict: "descriptive record" as const, said: "Looked back once, seven starts from June 2013 to June 2019. Of 592 cases with rising sales, a profit, cash coming in and few new shares, 31 went on to a long, slow rise, about 5 in 100; without all four also about 5 in 100. It describes the past; nothing passes or fails. A first reading, on 1,957 of 4,319 companies, and companies that have since gone are missing. Looking forward was not run: too few separate stretches." }) },
  "2026-12-30-rise7-rises-with-no-cause-found": { file: null, exportName: null, fields: [], name: "Big rises with nothing we can name beside them: how many, what we hold but had not joined, and what they share", read: async () => ({ registerId: "2026-12-30-rise7-rises-with-no-cause-found", verdict: "descriptive record" as const, said: "It describes the past; nothing passes or fails. Of 6,435 one-day rises of 15% or more over SPY since 2019 (stocks at $5 or more, 2023 and 2024 left out), 47% had company news that day or the day before, 16% only a move of their industry, their raw material, the market or many stocks at once, and 37% nothing we could name. On ordinary days of the same stocks it is 85%. Among cheaper and less traded stocks 63% had nothing. In a check of 160 by one reader, an AI model, nearly all were real moves; a likely cause came to mind for 99, most often a whole theme moving. Those causes are in headlines we do not hold, so nothing found does not mean there was no reason." }) },
  "2026-12-30-rise7-after-rises-with-no-cause": { file: null, exportName: null, fields: [], name: "After a one-day jump with no cause found: did the stock go on, or fall back, against like stocks", read: async () => ({ registerId: "2026-12-30-rise7-after-rises-with-no-cause", verdict: "did not pass" as const, said: "No. After 2,122 one-day jumps with no cause found, bought at the next open, the average result was level with like stocks after 5, 21 and 63 sessions, before costs: 0.2, 0.3 and 0.8 points ahead, all well inside the error. The typical stock did worse: 55%, 57% and 59% fell, and the middle one was down 10% after 63 sessions while its like stocks were up 2%. A few big winners make up the difference. Companies that have gone since are missing, which flatters it." }) },
  "2026-12-30-rise8-stocks-that-moved-with-it": { file: null, exportName: null, fields: [], name: "Big one-day rises with no cause found: had the stocks that usually move like it, found from prices alone, risen too", read: async () => ({ registerId: "2026-12-30-rise8-stocks-that-moved-with-it", verdict: "descriptive record" as const, said: "It describes the past; no stock pick passes or fails here. Of 1,748 one-day rises of 15% or more with nothing else found beside them, the 20 stocks that usually move like that stock had risen together too beside 12 in 100. On ordinary days of the same stocks it is 1.5 in 100, for like stocks the same day 2 in 100, and for 20 stocks drawn by lot 0.3 in 100. It met all four lines set beforehand, so stock pages show it. Rises with nothing found go from 37 to 34 in 100. Among cheaper and less traded stocks it is there for only 4 in 100. Most rises from January to July 2025 could not be looked at." }) },
  "2026-12-30-rise8-papers-beside-rises": { file: null, exportName: null, fields: [], name: "Foreign companies' papers, takeover papers and other filings no study had used, beside big one-day rises", read: async () => ({ registerId: "2026-12-30-rise8-papers-beside-rises", verdict: "descriptive record" as const, said: "It describes the past; no stock pick passes or fails here. Beside one-day rises of 15% or more without company news, a foreign company's 6-K stands in 5.5 of 100, against 2.4 on ordinary days of the same stocks. That met the line, so stock pages name it, without reading what it says. New debt, write-downs, other 8-K subjects and foreign yearly reports did not. Takeover and listing papers could not be looked at: the site does not store them, and that part stays open. Rises with nothing found are now 32 in 100, and 57 in 100 among cheaper and less traded stocks." }) },
  "2026-12-30-rise9-before-the-rise": { file: null, exportName: null, fields: [], name: "What could be seen at the close before a big rise, beyond swing, past gain, price and dollars traded", read: async () => ({ registerId: "2026-12-30-rise9-before-the-rise", verdict: "descriptive record" as const, said: "It describes the past; no stock pick passes or fails here. Of seven things seen at the close before, none pointed to a rise of 15% rather than a fall. Results due within five sessions came before 67 rises and 48 falls in 1,000 days, against 25 and 17 on like days. Companies that have since left the market are missing." }) },
  "2026-12-30-cause2-when-the-move-began": { file: null, exportName: null, fields: [], name: "Rule: what the time of a past headline may be used for, and when a big one-day move began", read: async () => ({ registerId: "2026-12-30-cause2-when-the-move-began", verdict: "descriptive record" as const, said: "Registered before one minute price was asked for. It fixes when a move counts as begun, what is done with a stock that hardly trades, how that minute is put beside the company's own paper, and what a headline's time may be used for. It describes the past; nothing passes or fails." }) },
  "2026-12-30-cause2-what-was-left": { file: null, exportName: null, fields: [], name: "Of all stocks up 5% or more at a given minute, how much was left by the close, after costs", read: async () => ({ registerId: "2026-12-30-cause2-what-was-left", verdict: "not yet run" as const, said: "Registered before any minute price was asked for. It is scored once, when the reader has read the days drawn by lot. The days are chosen by what could be seen at that minute, not by how the day ended." }) },
  "2026-12-30-cause2-days-drawn-again": { file: null, exportName: null, fields: [], name: "Correction: the days for the study of when big moves began were drawn a second time", read: async () => ({ registerId: "2026-12-30-cause2-days-drawn-again", verdict: "descriptive record" as const, said: "The first draw took a missing opening price for a fall of 100%. It was found before one minute price had been asked for. A missing price now counts as unknown, and the days were drawn again by the same lot. Nothing passes or fails." }) },
  "2026-12-30-earn6-company-trends": { file: "src/lib/trends/turn-results.ts", exportName: "turnResults", fields: ["registerId", "readings.sales.backIn100", "readings.margin.backIn100", "readings.shares.backIn100"], name: "Rule: when a company's reported figures count as turning, when that is known, and when an industry's companies turn the same way", read: async () => ({ registerId: "2026-12-30-earn6-company-trends", verdict: "descriptive record" as const, said: "Registered before one turn was counted. It fixes which figure of a quarter counts (the first one filed), nine readings, what a turn is over 7 to 13 quarters, how often a turn turns back, and when most companies of an industry are said to move the same way. No price is read here and nothing passes or fails." }) },
  "2026-12-30-earn6-document-words": { file: null, exportName: null, fields: [], name: "Rule: how the words of a yearly or quarterly report are compared with the last four, and how often a finder must be right before a page uses it", read: async () => ({ registerId: "2026-12-30-earn6-document-words", verdict: "descriptive record" as const, said: "Registered before the finders were written. A finder must be right 85 times in 100 on passages it was not written on before a page may use it. The reader is built and off, so its finders are untested. The stored label 'forecast cut' was right 24 times in 109 and no page may use it." }) },
  "2026-12-30-earn6-filing-reaction-right-clock": { file: null, exportName: null, fields: [], name: "Whether the SEC's own time of a results filing, read right, places it on the day that moved", read: async () => ({ registerId: "2026-12-30-earn6-filing-reaction-right-clock", verdict: "running" as const, said: "A check of the store, not a trading test, and not judged yet. Counted on 2026-12-31: 71 results filings have the SEC's own time kept. The three parts need 300, 100 and 100 cases and had 28, 17 and 0, so there is no answer. It is counted again when more results filings are in; once a part has enough it is judged and stays so. The check from 2026-12-13 that it corrects was never scored." }) },
  "2026-12-31-sent3-who-says-what-and-why": { file: null, exportName: null, fields: [], name: "Rule: which words of a headline count as somebody's view of a stock, coin, commodity or currency, and how often the reader must be right", read: async () => ({ registerId: "2026-12-31-sent3-who-says-what-and-why", verdict: "descriptive record" as const, said: "Registered before the reader was written and before one headline was drawn. Views of outsiders are read from headlines by word rules: who speaks, which way, why, for how long and how sure. A class is shown only if it is right at least 8 times in 10 on headlines kept apart, labelled by an AI reader that did not write the rules. The same view told twice counts once. The first version fell short: right 24 times in 30, with a low end of 66 in 100 against a bar of 70. No price is tested and it feeds no BUY." }) },
  "2026-12-31-sent3-who-says-what-v2": { file: "src/lib/views/reader-results.ts", exportName: "readerResults", fields: ["registerId", "pairs"], name: "Rule: the second version of the reader of views, judged on new headlines", read: async () => ({ registerId: "2026-12-31-sent3-who-says-what-v2", verdict: "descriptive record" as const, said: "Judged once, on 318 new headlines labelled by an AI reader that did not write the rules: when the reader said a headline holds an outside view it was right 150 times in 218, about 69 in 100, against a bar of 80. It did not pass, so no page shows or counts these views. Of its classes only analysts passed (32 of 36); by the rule set beforehand that alone shows nothing. No price is tested and it feeds no BUY." }) },
  "2026-12-30-earn6-industry-rule-stricter": { file: null, exportName: null, fields: [], name: "Rule: a stricter bar for saying that most companies of an industry turn the same way", read: async () => ({ registerId: "2026-12-30-earn6-industry-rule-stricter", verdict: "descriptive record" as const, said: "The first rule let 17 in 100 industry-quarters through by luck alone, so a stricter one was registered before it was counted. Turns in months of cash and in long-term debt turn back as often as chance and are not listed. No price is read and nothing passes or fails." }) },
  "2026-12-31-earn7-kept-sentences-lot": { file: "src/lib/trends/earn7-results.ts", exportName: "keptSentences", fields: ["registerId", "versions.v1", "versions.v2"], name: "How often the finders of eight subjects are right on report sentences the site already keeps", read: async () => ({ registerId: "2026-12-31-earn7-kept-sentences-lot", verdict: "descriptive record" as const, said: "A check of a reader, not a trading test. Judged once on 85 sentences kept apart. Of eight finders one reached the bar: job cuts, right 13 times in 13 and 13 of 14 found. Demand, prices and hiring had 5 to 7 sentences where 12 are needed, the other four none, so nothing is said of them. It holds only for the long new sentences the site keeps. No page uses a finder, and no price is read." }) },
  "2026-12-31-earn7-forecast-label-lot": { file: "src/lib/trends/earn7-results.ts", exportName: "forecastLabel", fields: ["registerId", "versions.fl1", "versions.fw2"], name: "Whether rules can tell from a company's own sentence that it raised, cut or kept its forecast", read: async () => ({ registerId: "2026-12-31-earn7-forecast-label-lot", verdict: "descriptive record" as const, said: "A check of a reader, not a trading test. Judged once on 131 sentences kept apart. New rules for 'raised' reached the bar: right 37 times in 43, though the sure lower end is 75 in 100. 'Cut' did not: right 9 times in 15. The old rules were right 38 in 50 for raised and 14 in 49 for cut. Whole releases are not checked yet, so no page uses the label. No price is read." }) },
  "2026-12-31-earn7-do-turns-pay": { file: "src/lib/trends/turns-pay-results.ts", exportName: "turnsPay", fields: ["registerId", "word", "main.n", "main.mean", "main.t", "main.before2021.mean", "main.from2021.mean"], name: "Whether stocks do better after a good turn in reported sales growth, margin or share count, and worse after a bad one", read: async () => ({ registerId: "2026-12-31-earn7-do-turns-pay", verdict: "did not pass" as const, said: "Nothing clear, as expected. Scored once. After 3,450 turns in 129 months the stock went the way the turn pointed by 0.42 points more than like stocks in 63 sessions, before costs: t 1.18, where 3 was needed. Before 2021 it was 0.45 points the other way, from 2021 0.94 points the right way. None of the 24 single groups held up: 12 did not, 12 had too few cases to tell. Two programs written apart gave the same counts, gains and t. Companies that failed or were bought are missing." }) },
  "2026-12-31-earn8-number-trends": { file: "src/lib/trends/numbers-results.ts", exportName: "numbersResults", fields: ["registerId", "judged", "kinds"], name: "How often our finder of trends in a company's reported figures is right", read: async () => ({ registerId: "2026-12-31-earn8-number-trends", verdict: "descriptive record" as const, said: "A check of a reader, not a trading test. Judged once on 304 real company-quarters that AI readers had labelled without knowing our rules. Five of ten kinds passed: sales growth slowing (right 39 times in 42), more left of each sale (31 of 31), cash running low (27 of 28), more shares (28 of 28) and fewer shares (25 of 25). Sales growing faster (41 of 48) and a first profit (14 of 23) were wrong too often, less left of each sale was missed too often (27 of 39 found), and a first loss and cash turning positive had too few cases. Those five are on no page. No price is read." }) },
  "2026-12-31-earn12-weak-controls-ws4": { file: "src/lib/trends/said-results.ts", exportName: "ws4Results", fields: ["registerId", "judged", "taken", "right", "there", "answer"], name: "How often our third reading of a company's own sentence about weak controls is right", read: async () => ({ registerId: "2026-12-31-earn12-weak-controls-ws4", verdict: "descriptive record" as const, said: "A check of a reader, not a trading test. Judged once on 400 stored sentences nobody had read: passed, on a small number. AI readers who did not know our rule saw 38 that say the company has weak controls. Our finder took 39, of them 36 right (92 in 100, where 90 were needed; with so few it could be as low as 80), and found 95 in 100 (70 needed). It is the third version: the first had too few to tell and the second did not pass. Such a sentence may be shown with its paper, behind a switch that is off. No price is read." }) },
  "2026-12-31-earn12-doubt-ws3": { file: "src/lib/trends/said-results.ts", exportName: "ws3Results", fields: ["registerId", "judged", "taken", "right", "there", "answer"], name: "How often our second reading of a company's own sentence about doubt that it can go on is right", read: async () => ({ registerId: "2026-12-31-earn12-doubt-ws3", verdict: "descriptive record" as const, said: "A check of a reader, not a trading test. Judged once on 400 stored sentences nobody had read: passed. AI readers who did not know our rule saw 267 that say there is doubt that the company can go on. Our finder took 243, of them 238 right (98 in 100, where 90 were needed), and found 89 in 100 (70 needed). It is the second version: the first was right 71 of 90 times and did not pass. Such a sentence may be shown with its paper, behind a switch that is off. No price is read." }) },
  "2026-12-31-earn12-weak-controls-ws2": { file: "src/lib/trends/said-results.ts", exportName: "ws2Results", fields: ["registerId", "judged", "taken", "right", "there", "answer"], name: "How often our second reading of a company's own sentence about weak controls is right", read: async () => ({ registerId: "2026-12-31-earn12-weak-controls-ws2", verdict: "descriptive record" as const, said: "A check of a reader, not a trading test. Judged once on 400 stored sentences nobody had read: did not pass. AI readers who did not know our rule saw 28 that say the company has weak controls. Our finder took 24, of them 18 right (75 in 100, where 90 were needed), and found 64 in 100 (70 needed). It is not used. A second part, on sentences picked from whole reports, is read from 2027-04-15. No price is read." }) },
  "2026-12-31-earn11-signs-of-trouble": { file: "src/lib/trends/sign-results.ts", exportName: "signResults", fields: ["registerId", "judged", "weak", "labelShownToday.right"], name: "Which papers may stand as a sign of trouble, and how often our reading of a company's own sentence is right", read: async () => ({ registerId: "2026-12-31-earn11-signs-of-trouble", verdict: "descriptive record" as const, said: "A check of a reader, not a trading test. Part one, judged once on 102 stored sentences about weak controls: too few to tell. AI readers who did not know our rule saw 8 that say the company has such a weakness, and our finder took 5, of them 4 right; 12 were needed of each. So neither such sentences nor those on doubt about going on are shown as a sign. The older label 'Material weakness' on lists and stock pages rests on the same sentences and was right for 8 of 102. Part two, judged once on 150 stored sentences about doubt that a company can go on: did not pass. Our finder took 90, of them 71 right (79 in 100, where 90 were needed), and found 87 in 100. Part two was not run for weak controls: later finders have tests of their own. Late notices and withdrawn figures are facts by the kind of paper. No price is read." }) },
  "2026-12-31-earn9-trends-across-companies": { file: "src/lib/trends/waves-results.ts", exportName: "wavesResults", fields: ["registerId", "cells", "lines", "byLot.quartersWithLinePer100"], name: "When a trend in company reports counts as shared by an industry", read: async () => ({ registerId: "2026-12-31-earn9-trends-across-companies", verdict: "descriptive record" as const, said: "A check of a rule, not a trading test. Counted once. Too few to tell: of 964 times an industry, a kind of trend and a quarter were looked at, the rule was met 2 times, both for more shares at drug companies, where 12 were needed. So nothing is shown on a page. Luck is well held down: with the industries dealt out by lot, 0.3 of 100 quarters had such a line, where 5 were allowed. The rule corrects for every industry and kind looked at, so it misses small waves. The two blind readers were not asked, because two cases could not have met the bar. No price is read." }) },
  "2026-12-30-fund1-what-funds-hold": { file: null, exportName: null, fields: [], name: "Rule: what counts as a fund's buy, sale, new and closed position between two quarter ends, and when a manager may be called hedge-fund-like", read: async () => ({ registerId: "2026-12-30-fund1-what-funds-hold", verdict: "descriptive record" as const, said: "Registered before one holdings report was read. It fixes which report counts (the first one filed), how wrong units and shares reported twice are handled, what a buy, a sale, a new and a closed position are between two quarter ends, how a holding gets its ticker, and how often a rule that sorts managers into kinds must be right on managers it was not written on. No price after a filing is read here." }) },
  "2026-12-30-sent1-how-a-voice-source-is-added": { file: null, exportName: null, fields: [], name: "Rule: how a new source of what people say is added, counted once, timed and kept without names", read: async () => ({ registerId: "2026-12-30-sent1-how-a-voice-source-is-added", verdict: "descriptive record" as const, said: "Registered before one post was read. It fixes that a source's own terms are read first, how the same words said twice count once, how a source's times are checked for being a reader's batch, that no name or handle is kept and words go after 72 hours, and how often the matching of posts to stocks and coins must be right before it is shown. No price is read here." }) },
  "2026-12-30-cause3-companies-own-words": { file: null, exportName: null, fields: [], name: "Rule: how the companies' own news papers are kept, drawn and sorted by kind, and how good the sorting must be", read: async () => ({ registerId: "2026-12-30-cause3-companies-own-words", verdict: "descriptive record" as const, said: "Registered before one of these papers was read. It fixes what is kept of a company's own news paper, which papers are read first, how those to be labelled are drawn by lot, and how often a rule that sorts them must be right, kind by kind, on papers it was not written on. The labels are an AI reader's. No price is read here." }) },
  "2026-12-30-cause6-drug-and-device-news": { file: null, exportName: null, fields: [], name: "FDA decisions and first postings of trial results beside the big one-day moves of drug and device companies, and what the stocks did after all of them", read: async () => ({ registerId: "2026-12-30-cause6-drug-and-device-news", verdict: "did not pass" as const, said: "After 4,687 days with trial results first posted on the public register, stocks bought at the next open ended level with like stocks after 5, 21 and 63 sessions, before costs; on the day itself 4,489 moved less than 5%. FDA decisions are too few for a verdict: of 199 approvals with a company news filing that day or the next, 14 stocks jumped 15% or more and 3 fell; of 27 refusals, 10 fell and 1 jumped. Most of those big moves was there at the open. Of 3,953 one-day rises of 15% or more of drug and device companies, 28 had an FDA approval or refusal beside them and 2,459 had nothing we hold; of 2,107 such falls, 22 and 979. A trial's first word, a halted trial and an FDA panel are in no register with a day, so they were not looked for. Companies that have gone since are missing." }) },
  "2026-12-30-cause9-state-when-news-lands": { file: null, exportName: null, fields: [], name: "In which state of a stock its news brought big one-day rises and falls, beyond swing, past gain, price and dollars traded", read: async () => ({ registerId: "2026-12-30-cause9-state-when-news-lands", verdict: "descriptive record" as const, said: "It describes the past; no stock pick passes or fails here. Of ten states and six pairs, none made news bring clearly more rises than falls of 15%. Stocks that had moved 10% or more on average on their last results days jumped on 128 of the next 1,000 and fell on 125, about twice as often as like stocks both ways. Of all results days, 42 and 42. After other company papers most states had too few big moves to tell. Companies that have since left the market are missing." }) },
  "2026-12-30-cause5-what-the-results-said": { file: null, exportName: null, fields: [], name: "What a company's results said, beside the days they made its stock jump and the days they made it fall", read: async () => ({ registerId: "2026-12-30-cause5-what-the-results-said", verdict: "descriptive record" as const, said: "It explains days that are over; nothing was left to buy at the next open. Of 1,000 results days with profit per share up on the year and sales growing faster, 103 jumped 15% or more and 27 fell; with both the other way 28 jumped and 95 fell. A raised forecast, sales, profit, margin and kinder words each stood apart too; debt, cash, share count and the last reaction did not clearly. One plain rule made on 2019 to 2022 named the side of a big move 62 times in 100 in 2025 and 2026, against 51 for always naming the commoner side. After the next open every group trailed or matched like stocks once costs are paid. Companies that have since left the market are missing." }) },
  // algo23: which sessions the judges of round 23's seven tests read, entered before the judges and before any count.
  "2026-12-30-earn5-filings-forward-judge-rows": { file: null, exportName: null, fields: [], name: "Clarification: how the two running records of filing readings will be read on their days, where their entries leave a word out (no bar changes)", read: async () => ({ registerId: "2026-12-30-earn5-filings-forward-judge-rows", verdict: "descriptive record" as const, said: "Registered 2026-12-30 before any outcome was read. Most of the readings cannot have enough months or events by their day and will say too few to tell; a new material weakness and changed guidance can be judged. A stock that is gone is counted and also shown at its last price." }) },
  "2026-12-30-algo23-round23-rows": { file: null, exportName: null, fields: [], name: "Clarification: which sessions decide seven tests of big moves, the drivers count and the Under $10 count, and what happens where an entry leaves a word out (no bar changes)", read: async () => ({ registerId: "2026-12-30-algo23-round23-rows", verdict: "descriptive record" as const, said: "Registered 2026-12-30 before any count under it. Each test reads its sessions in date order, once, when its own count is reached. Where related tests must be corrected together and some are not read yet, a close result stays open until they are." }) },
  "2026-12-30-kpm3-one-line-at-kalshi": { file: null, exportName: null, fields: [], name: "Amendment: every request to Kalshi takes its turn in one line for the whole site, and closed markets are asked about a hundred at a time", read: async () => ({ registerId: "2026-12-30-kpm3-one-line-at-kalshi", verdict: "running", said: "Requests to Kalshi go at least 0.4 seconds apart whichever part of the site sends them, and none while any part has just been turned away. A grading request holds up to 100 markets instead of 60. No rule or judge date changes." }) },
  "2026-12-30-sig24-missing-sessions-reread": { file: null, exportName: null, fields: [], name: "Whether putting back the missing sessions changes the stock studies behind a shown rule or a pass", read: async () => ({ registerId: "2026-12-30-sig24-missing-sessions-reread", verdict: "descriptive record" as const, said: "Registered 2026-12-30 before any figure. Each study runs twice on the same stored prices, with and without the missing sessions. Nothing passes or fails." }) },
  "2026-12-30-sig24-repairs-reread": { file: null, exportName: null, fields: [], name: "Whether the wider repair of the stored price history changes the same stock studies", read: async () => ({ registerId: "2026-12-30-sig24-repairs-reread", verdict: "descriptive record" as const, said: "Registered 2026-12-30 before any figure. A third reading of the same studies, with the shared missing weeks and another listing's closes put right as well. Nothing passes or fails." }) },
  "2026-12-30-sig24-reread-result": { file: null, exportName: null, fields: [], name: "Correction: what the missing sessions did to the studies behind the strict BUY, the likely laggard and the best-buy order", read: async () => ({ registerId: "2026-12-30-sig24-reread-result", verdict: "descriptive record" as const, said: "No verdict changes. With the missing days put back, the strict BUY's lead over equally tradable stocks on past dates is no longer clear of chance (t 1.7, scored at 2.0). The other two answers stand." }) },
  // buytest2: the shared bench's own check, and what the 19 open tests' prices differ by. No verdict of another test changes.
  "2026-12-30-buytest2-bench-check": { file: null, exportName: null, fields: [], name: "One shared bench for every BUY: does it say yes to nothing no more often than it states, and find a true lead as often as it states", read: async () => ({ registerId: "2026-12-30-buytest2-bench-check", verdict: "did not pass", said: "Four of its five lines held. The fifth asked two separately written programs to agree on every call of 300 made-up worlds, and they gave a different reason on 1 of 18,000. The rules were mended and entered again as a second version." }) },
  "2026-12-30-buytest2-bench-check-v2": { file: null, exportName: null, fields: [], name: "The shared bench, second version: does it say yes to nothing no more often than it states, and find a true lead as often as it states", read: async () => ({ registerId: "2026-12-30-buytest2-bench-check-v2", verdict: "passed", said: "On 1,000 made-up worlds a case it said yes to nothing in about 4 of 100, under the 5 it allows, and found a true lead of 1, 2 and 3 points at least as often as stated. A second program, written apart, gave the same answer on every one of 18,000 calls and on two judged strategies, whose verdicts did not change. This says the tool counts right, not that any BUY works." }) },
  // sig25: ten questions on old tests that were not a fair test. Old verdicts stay.
  "2026-12-30-sig25-faulty-ones-again": { file: "src/lib/sig25/results.ts", exportName: "sig25", fields: ["registerId", "cells"], name: "Old tests that were not a fair test, asked again on days they did not use: owning less in wild months, stocks that just jumped, fixed ways out, two swing setups, new against old uptrends", read: async () => (await import("./sig25/said.ts")).sig25Outcome() },
  // algo25 (2026-12-30): college basketball decided once: no live test this season.
  "2026-12-30-algo25-no-college-live-test": { file: null, exportName: null, fields: [], name: "A decision: no live test of a men's college basketball forecast this season", read: async () => ({ registerId: "2026-12-30-algo25-no-college-live-test", verdict: "descriptive record" as const, said: "Decided 2026-12-30. About 1,820 games with a price are left. Even a forecast that is right where the price is wrong by 4.75 points would pass our full bar only about 15 times in 100, and we expected ours not to beat the price. Two draft tests are dropped; neither was registered or had started. After June the finished season can be read once, as history." }) },
  "2026-12-30-buytest2-open-test-cautions": { file: null, exportName: null, fields: [], name: "How far 19 open tests' prices are from what a person could have paid, in points for a typical trade on past days", read: async () => ({ registerId: "2026-12-30-buytest2-open-test-cautions", verdict: "descriptive record" as const, said: "12 of the 19 could be priced with stand-ins on past days. Counting the best price in a window reads 13 to 25 points better than a person could have made; starting before the news up to 5; a missing or low cost under 1. Seven cannot be priced from what is stored. No row of an open test was read and none was changed." }) },
  // strat1: the bench for coins, currencies and commodities.
  "2026-12-30-strat1-closes-bench-check": { file: null, exportName: null, fields: [], name: "One bench for BUYs on coins, currencies and commodities: do two programs agree on the stored prices, does it say yes to nothing no more often than it states, and find a true lead as often as it states", read: async () => ({ registerId: "2026-12-30-strat1-closes-bench-check", verdict: "passed", said: "All five lines held. Two programs written apart gave the same answer on 20,000 calls on stored prices and 18,000 on made-up ones. After scoring we found that one of the five stored sets held some days twice; its 4,000 calls were scored again, both scores are kept, and both show no difference. Names picked by lot looked like a winner in 2 to 5 of 100 runs, under the 7.5 allowed, and a true lead was found about as often as stated. On joined futures charts, 96 of 105 jumps fell on days a contract may change, but natural gas and oil make almost all of that: in gold, silver and platinum it was 4 of 11, so those are better tested through funds that hold the metal. This says the tool counts right, not that any BUY works." }) },
  // strat2: a bond of fixed length worked out from yields.
  "2026-12-30-strat2-bond-line-check": { file: null, exportName: null, fields: [], name: "What a Treasury bond of fixed length earned, worked out from published yields: does it follow the real bond funds", read: async () => (await import("./strat2/said.ts")).bondLineOutcome() },
  "2026-12-30-strat2-bond-batch": { file: "src/lib/strat2/results.ts", exportName: "strat2", fields: ["registerId", "cells"], name: "Four ideas on Treasury bonds: own them when the curve is steep, own the length that gains most if it stays, more of a short bond with borrowed money, the last four days of the month", read: async () => (await import("./strat2/said.ts")).bondBatchOutcome() },
  // strat3: what holding a currency earned, interest included.
  "2026-12-30-strat3-currency-line-check": { file: "src/lib/strat3/results.ts", exportName: "strat3", fields: ["registerId", "holds"], name: "What holding a currency earned, interest included, worked out from daily rates and policy rates: does it follow the real dollar fund", read: async () => (await import("./strat3/said.ts")).currencyLineOutcome() },
  // audit32: at what moment a stored daily price was taken.
  "2026-12-30-audit32-price-clock-rule": { file: null, exportName: null, fields: [], name: "Correction: a currency pair's daily close is a price from the start of its day, and which tests used it", read: async () => ({ registerId: "2026-12-30-audit32-price-clock-rule", verdict: "descriptive record" as const, said: "Yahoo's daily close of a currency pair is, on most days since about 2010, a price from the start of that day. No other kind of price the site keeps does this. No verdict changes: no currency answer that says yes depends on a close. One answer for currencies, whether the open or the close is the better moment, says nothing either way, because the two were the same price. New tests take the end of the day from the next day's open." }) },
  "2026-12-30-audit32-currency-end-price": { file: null, exportName: null, fields: [], name: "Correction: the record of the currency pages' readings counts gains from the end of a day", read: async () => ({ registerId: "2026-12-30-audit32-currency-end-price", verdict: "descriptive record" as const, said: "The record that began on 2026-12-30 gave a reader a price from before the page's reading was made. From now on it keeps the price at the end of each day beside the close and counts gains from that. Nothing had been worked out from it yet." }) },
  "2026-12-30-audit32-coin-close-of-its-day": { file: null, exportName: null, fields: [], name: "Correction: when news tone is graded on coins, the close is that of the day itself", read: async () => ({ registerId: "2026-12-30-audit32-coin-close-of-its-day", verdict: "descriptive record" as const, said: "The tests of news tone could take a coin's close from the day before the news. They now take the close of the day itself, as their own words say, before any row was graded. The stock parts, which decide the verdicts, are not touched." }) },
};

/** A models5 range history test: one part per horizon, each with the script's own verdict. */
function m5RangeEntry(id: string, exportName: "m5Stocks" | "m5Assets" | "m5Price12m", name: string): LedgerSource {
  return {
    file: "src/lib/models5-ranges-results.ts",
    exportName,
    name,
    fields: ["registerId", "status", "verdict", "headline", "horizons.*.verdict"],
    read: async () => {
      const r = (await import("./models5-ranges-results.ts"))[exportName];
      if (r.status !== "scored") return { registerId: r.registerId, verdict: "not yet run", said: r.headline };
      const known = ["passed", "passed in part", "did not pass", "too few to tell"];
      for (const h of r.horizons) if (!known.includes(String(h.verdict))) throw new Error(`${exportName} horizon verdict "${String(h.verdict)}" is not one of the script's words`);
      if (r.horizons.every((h) => h.verdict === "too few to tell")) return { registerId: r.registerId, verdict: "too few to tell", said: r.headline };
      const units = r.horizons.map((h) => ({ label: `${h.h} ${exportName === "m5Price12m" ? "months" : exportName === "m5Assets" ? "bars" : "sessions"} ahead`, ok: h.verdict === "passed", verdict: String(h.verdict) }));
      return fromUnits(r.registerId, units.some((u) => u.ok), units, r.headline);
    },
  };
}

/** A models5 forward record: fills in the database; decides nothing until its own read rule is met. */
function m5Forward(id: string, name: string, said: string): LedgerSource {
  return { file: null, exportName: null, fields: [], name, read: async () => ({ registerId: id, verdict: "running", said }) };
}

/** The signals family's history tests scored on this machine (scripts/backtest-signals-family.mjs); the file writes ledger words. */
function familyResult(id: string, exportName: "sig02Results" | "sig15Results", name: string): LedgerSource {
  return {
    file: "src/lib/signals-family-results.ts",
    exportName,
    fields: ["registerId", "status", "verdict", "headline", "why"],
    name,
    read: async () => {
      const r = (await import("./signals-family-results.ts"))[exportName];
      if (r.status !== "scored") return { registerId: r.registerId, verdict: "not yet run", said: r.headline };
      const v = r.verdict as string;
      if (!["passed", "did not pass", "too few to tell", "void"].includes(v)) throw new Error(`${id} verdict "${v}" is not one of the script's words`);
      return { registerId: r.registerId, verdict: v as Verdict, said: words(r.headline, r.why) };
    },
  };
}

const LEDGER_WORDS: readonly string[] = ["passed", "did not pass", "too few to tell", "void", "not yet run"];

/** Signals-family entries whose inputs models4 built, scored by scripts/backtest-models4-signals.mjs; the file writes ledger words. */
function models4Signal(key: "sig-03" | "sig-04" | "sig-09" | "sig-17" | "sig-19" | "sig-25", name: string): LedgerSource {
  return {
    file: "src/lib/models4-signals-results.ts",
    exportName: `m4${key.replace("sig-", "Sig")}`,
    fields: ["registerId", "status", "verdict", "headline"],
    name,
    read: async () => {
      const m = await import("./models4-signals-results.ts");
      const r = ({ "sig-03": m.m4Sig03, "sig-04": m.m4Sig04, "sig-09": m.m4Sig09, "sig-17": m.m4Sig17, "sig-19": m.m4Sig19, "sig-25": m.m4Sig25 } as const)[key] as { registerId: string; verdict: string; headline: string; why: string | null };
      if (!LEDGER_WORDS.includes(r.verdict)) throw new Error(`${key} verdict "${r.verdict}" is not one of the script's words`);
      return { registerId: r.registerId, verdict: r.verdict as Verdict, said: words(r.headline, r.why) };
    },
  };
}

/** Models4's own two tests (scripts/backtest-models4.mjs); the file writes ledger words. */
/** Swing round 2 (scripts/backtest-swing2.mjs): one results file, one export per entry; arm verdicts in the script's words. */
function swing2Test(part: "families" | "flagship" | "checklist" | "ensemble" | "horizons", name: string): LedgerSource {
  const spec = {
    families: { exportName: "sw2Families", fields: ["registerId", "arms.*.name", "arms.*.verdict"] },
    flagship: { exportName: "sw2Flagship", fields: ["registerId", "verdict"] },
    checklist: { exportName: "sw2Checklist", fields: ["registerId", "verdict"] },
    ensemble: { exportName: "sw2Ensemble", fields: ["registerId", "verdict", "L.verdict", "U.verdict"] },
    horizons: { exportName: "sw2Horizons", fields: ["registerId", "arms.*.label", "arms.*.verdict"] },
  }[part];
  const survivors = "History on today's listings only (survivors), after a 0.5% round trip.";
  return {
    file: "src/lib/swing2-results.ts",
    ...spec,
    name,
    read: async () => {
      const r = await import("./swing2-results.ts");
      const fam = (v: string) => (v === "passed" || v === "too few to tell" || v === "void" ? v : "did not pass");
      if (part === "families") return fromArms(r.sw2Families.registerId, r.sw2Families.arms.map((a) => ({ label: a.name, ok: a.verdict === "passed", verdict: fam(a.verdict) })), `${survivors} Each family against the average qualifying stock entered the same day and against random entries.`);
      if (part === "flagship") return { registerId: r.sw2Flagship.registerId, verdict: fam(r.sw2Flagship.verdict) as Verdict, said: `${survivors} Against the average qualifying stock entered the same day and against random entries.` };
      if (part === "checklist") return fromPass(r.sw2Checklist.registerId, r.sw2Checklist.verdict === "passed", `${survivors} The 20 highest scores on each date against the average stock.`);
      if (part === "ensemble") return fromPass(r.sw2Ensemble.registerId, r.sw2Ensemble.verdict === "passed", `${survivors} The page's list (top 20 of the 60 stocks read): ${r.sw2Ensemble.L.verdict}; the research arm (top tenth of every stock): ${r.sw2Ensemble.U.verdict}.`);
      return fromArms(r.sw2Horizons.registerId, (r.sw2Horizons.arms as unknown as Array<{ label: string; verdict: string; passed: boolean }>).map((a) => ({ label: a.label, ok: a.passed, verdict: a.passed ? "passed" : a.verdict })), "Forecasts of what happens after an entry, not trades; history on today's listings only.");
    },
  };
}

function models4Test(key: "vol" | "dir", name: string): LedgerSource {
  return {
    file: "src/lib/models4-results.ts",
    exportName: key === "vol" ? "m4Vol" : "m4Dir",
    fields: ["registerId", "status", "verdict", "headline"],
    name,
    read: async () => {
      const m = await import("./models4-results.ts");
      const r = (key === "vol" ? m.m4Vol : m.m4Dir) as { registerId: string; verdict: string; headline: string; why: string | null };
      if (!LEDGER_WORDS.includes(r.verdict)) throw new Error(`models4 ${key} verdict "${r.verdict}" is not one of the script's words`);
      return { registerId: r.registerId, verdict: r.verdict as Verdict, said: words(r.headline, r.why) };
    },
  };
}

/** The market-history study (scripts/backtest-history-study.mjs): one results file, four entries, cell verdicts in lower case. */
function historyStudy(part: "extremes" | "seasonality" | "leadLag" | "weekend", name: string): LedgerSource {
  return {
    file: "src/lib/history-results.ts",
    exportName: ({ extremes: "historyExtremes", seasonality: "historySeasonality", leadLag: "historyLeadLag", weekend: "historyWeekend" } as const)[part],
    fields: ["registerId", "status", "verdict", "headline", "cells.*.label", "cells.*.verdict"],
    name,
    read: async () => {
      const r = (await import("./history-results.ts")).historyResults[part];
      const CELL = ["passed", "did not pass", "too few to tell"];
      for (const c of r.cells) if (!CELL.includes(c.verdict)) throw new Error(`history ${part} cell verdict "${String(c.verdict)}" is not one of the script's words`);
      if (!["passed in part", "did not pass", "too few to tell"].includes(r.verdict)) throw new Error(`history ${part} verdict "${String(r.verdict)}" is not one of the script's words`);
      if (r.verdict === "too few to tell") return { registerId: r.registerId, verdict: "too few to tell", said: r.headline };
      return fromUnits(r.registerId, r.verdict === "passed in part", r.cells.map((c) => ({ label: c.label, ok: c.verdict === "passed", verdict: c.verdict })), r.headline);
    },
  };
}

/** The three 2026-12-07 harness re-scores (scripts/backtest-picks-models.mjs); the file writes lower-case ledger words. */
function picksModels(part: "picks" | "outlook" | "combined", name: string): LedgerSource {
  return {
    file: "src/lib/picks-models-results.ts",
    exportName: ({ picks: "picksEngineHarness", outlook: "outlookHarness", combined: "combinedHarness" } as const)[part],
    fields: ["registerId", "status", "verdict", "headline"],
    name,
    read: async () => {
      const r = (await import("./picks-models-results.ts")).picksModelsResults[part];
      if (r.status !== "scored") return { registerId: r.registerId, verdict: "not yet run", said: r.headline };
      const v = r.verdict as string | null;
      if (!v || !["passed", "passed in part", "did not pass", "void"].includes(v)) throw new Error(`picks-models ${part} verdict "${String(v)}" is not one of the script's words`);
      const parts = part === "outlook" && v === "passed in part" && "parts" in r && r.parts
        ? partsOf([{ label: "chance of a rise", ok: r.parts.a, verdict: "did not pass" }, { label: "top-20 list after cost", ok: r.parts.b, verdict: "did not pass" }])
        : null;
      return { registerId: r.registerId, verdict: v as Verdict, said: r.headline, parts };
    },
  };
}

/** The value at a dotted path, or every value when the path walks an array with "*"; undefined marks a missing field. */
export function valuesAt(obj: unknown, path: string): unknown[] {
  let at: unknown[] = [obj];
  for (const key of path.split(".")) {
    const next: unknown[] = [];
    for (const v of at) {
      if (key === "*") {
        if (Array.isArray(v)) next.push(...v);
        else next.push(undefined);
      } else next.push(v != null && typeof v === "object" ? (v as Record<string, unknown>)[key] : undefined);
    }
    at = next;
  }
  return at;
}

/** Read one register entry's verdict through the ledger; a missing mapping or an unreadable file shows "see results file". */
// ------------------------------------------------------------------ placebos that produced no statistic (2026-12-07)

/** Keys that hold a placebo's statistic (its t, z, p, mean gap, pass share and the like), not its settings. */
const PLACEBO_STAT = /^(t|z|p|mean|meanE|meanGain|gain|gainBase|hit|rho|rate|share|passShare|beaten|median|p95|tClustered|meanDbar|meanZ|placeboP|pPlacebo|placeboT|placeboShare|placeboPassShare|placeboBeaten)$/;
/** Paths that are settings, prose or a part that decides nothing (a development fold, a descriptive line). */
const PLACEBO_SKIP = /(^|\.)(settings|method|rule|plainWords|mustAlsoReport|development|fallingDescriptive|verdict)(\.|\[|$)/;

/**
 * Where a results file's placebo produced no statistic: the placebo is null, or every statistic it carries is
 * null/not a number (e.g. no 'likely' group formed, so nothing was scored). A placebo like that cannot void the
 * result, but it did not check the measure either, so it must never read as a placebo that passed.
 */
export function placeboGaps(x: unknown, path = ""): string[] {
  if (!x || typeof x !== "object") return [];
  if (PLACEBO_SKIP.test(path)) return [];
  if (Array.isArray(x)) return x.flatMap((v, i) => placeboGaps(v, `${path}[${i}]`));
  const out: string[] = [];
  // A part (a row with its own verdict) that did not pass is not reported: its placebo decides nothing either way.
  if (path && partNotPassed(x as Record<string, unknown>)) return [];
  for (const [k, v] of Object.entries(x as Record<string, unknown>)) {
    const p = path ? `${path}.${k}` : k;
    if (PLACEBO_SKIP.test(p)) continue;
    if (/placebo/i.test(k)) {
      if (v === null && /^(placebo|placebos|placeboP|pPlacebo|placeboT|placeboPassShare)$/.test(k)) out.push(p);
      else if (v && typeof v === "object" && !Array.isArray(v) && !noStatistic(v as Record<string, unknown>)) continue;
      else if (v && typeof v === "object" && !Array.isArray(v)) out.push(p);
      continue;
    }
    if (v && typeof v === "object") out.push(...placeboGaps(v, p));
  }
  return out;
}

/** A row inside a results file that carries its own verdict or pass flag and did not pass. */
function partNotPassed(o: Record<string, unknown>): boolean {
  if (o.pass === false || o.passes === false || o.ok === false) return true;
  return typeof o.verdict === "string" && !/^pass/i.test(o.verdict.trim());
}

/** True when a placebo object (or every sub-object holding its statistics) has statistic keys and none is a number. */
function noStatistic(o: Record<string, unknown>): boolean {
  const stats: unknown[] = [];
  const walk = (v: unknown, depth: number) => {
    if (!v || typeof v !== "object" || depth > 3) return;
    for (const [k, w] of Object.entries(v as Record<string, unknown>)) {
      if (PLACEBO_STAT.test(k) && (w === null || typeof w === "number")) stats.push(w);
      else if (w && typeof w === "object" && !Array.isArray(w)) walk(w, depth + 1);
    }
  };
  walk(o, 0);
  return stats.length > 0 && stats.every((w) => w == null || !Number.isFinite(w as number));
}

/** The words every page shows for a test whose placebo produced no statistic. */
export const PLACEBO_COULD_NOT_RUN = "The placebo could not run (it produced no statistic), so it could not void the result and did not check the measure either.";

/** A passed or passed-in-part outcome whose file has a placebo with no statistic says so, and never "placebo passed". */
export async function withPlaceboCheck(src: LedgerSource, out: Outcome): Promise<Outcome> {
  if (!verdictIs(out.verdict, "passed", "passed in part") || !src.file || !src.exportName) return out;
  const load = Object.hasOwn(RESULTS_FILES, src.file) ? RESULTS_FILES[src.file] : null;
  if (!load) throw new Error(`${src.file} is not in RESULTS_FILES, so its placebo cannot be checked`);
  const mod = await load();
  if (placeboGaps(mod[src.exportName]).length === 0) return out;
  const said = (out.said ?? "").replace(/\s*[^.]*\bplacebo\b[^.]*\b(passed|cleared)\b[^.]*\./gi, "").trim();
  return { ...out, said: /placebo could not run/i.test(said) ? said : words(said, PLACEBO_COULD_NOT_RUN) };
}

/**
 * A passed or passed-in-part outcome adds its whole-register false-discovery word (2026-12-14-m6-register-wide-fdr,
 * scripts/m6-register-fdr.mjs) beside its own verdict, which it never changes. Only when the count was made from the
 * same raw verdict: a verdict that has moved since shows no word rather than a stale one.
 */
export async function withRegisterCorrection(out: Outcome): Promise<Outcome> {
  if (!verdictIs(out.verdict, "passed", "passed in part")) return out;
  const f = (await import("./m6-register-fdr-results.ts")).m6RegisterFdr;
  const e = f.perEntry.find((x) => x.registerId === out.registerId);
  if (!e || e.raw !== out.verdict) return out;
  const count = `${f.m} tested parts counted across the register, every idea tried; ${f.passes} of ${f.judged} judged tests passed at least in part, where about ${Math.round(f.expectedByChance)} would by chance alone`;
  const line =
    e.word === "survives the whole-register correction"
      ? `Survives the whole-register false-discovery correction (${count}).`
      : e.word === "does not survive the whole-register correction"
        ? `Does not survive the whole-register false-discovery correction: its strongest part's adjusted p is ${e.bestBh} (${count}), so it could be one of the chance passes; its own registered bar still stands.`
        : `Its results file gives no one-sided p, so the whole-register false-discovery correction (${count}) cannot confirm it; its own registered bar still stands.`;
  const said = (out.said ?? "").trim();
  return { ...out, said: words(said && !/[.!?)]$/.test(said) ? `${said}.` : said, line) };
}

export async function verdictFor(id: string, register: RegisterEntry[]): Promise<Outcome & { file: string | null; name: string | null }> {
  const src = LEDGER[id];
  if (!src) return { registerId: id, verdict: "see results file", said: null, file: null, name: null };
  try {
    const read = await src.read(register);
    // A file that names another test is not this test's result.
    if (read.registerId !== id) return { registerId: id, verdict: "see results file", said: null, file: src.file, name: src.name ?? null };
    const out = await withRegisterCorrection(await withPlaceboCheck(src, read));
    // algo21: an overlapping test says when it ends and why, for as long as it is open.
    const stop = verdictState(out.verdict) === "open" ? stopOf(id) : null;
    return { ...out, ...(stop ? { said: words(stopWords(stop), out.said) } : {}), file: src.file, name: src.name ?? null };
  } catch {
    return { registerId: id, verdict: "see results file", said: null, file: src.file, name: src.name ?? null };
  }
}

/** The three 2026-12-07 model upgrades (scripts/backtest-models3.mjs); the file writes lower-case ledger words. */
function modelUpgrade(part: "bigMove" | "boost" | "regime", name: string): LedgerSource {
  return {
    file: "src/lib/model-upgrade-results.ts",
    exportName: ({ bigMove: "bigMoveResults", boost: "boostResults", regime: "regimeResults" } as const)[part],
    fields: part === "regime" ? ["registerId", "status", "verdict", "headline", "regimes.*.words", "regimes.*.verdict"] : ["registerId", "status", "verdict", "headline"],
    name,
    read: async () => {
      const r = (await import("./model-upgrade-results.ts")).upgradeResults[part];
      if (r.status !== "scored") return { registerId: r.registerId, verdict: "not yet run", said: r.headline };
      const v = r.verdict as string | null;
      if (!v || !["passed", "passed in part", "did not pass", "too few to tell", "void"].includes(v)) throw new Error(`model upgrade ${part} verdict "${String(v)}" is not one of the script's words`);
      if (part === "regime" && "regimes" in r && v === "passed in part") {
        const words = ["depends", "no dependence", "too few to tell", "void"];
        for (const g of r.regimes) if (!words.includes(g.verdict)) throw new Error(`model upgrade regime verdict "${String(g.verdict)}" is not one of the script's words`);
        return { registerId: r.registerId, verdict: "passed in part", said: r.headline, parts: partsOf(r.regimes.map((g) => ({ label: g.words, ok: g.verdict === "depends", verdict: g.verdict }))) };
      }
      return { registerId: r.registerId, verdict: v as Verdict, said: r.headline };
    },
  };
}

/** Explosive round 4's two history files share one shape: a group verdict per group (stocks; coins and futures). */
function e4History(id: string, exportName: "explosive4Stocks" | "explosive4Assets", name: string): LedgerSource {
  return {
    file: "src/lib/explosive4-results.ts",
    exportName,
    name,
    fields: ["registerId", "status", "verdict", "headline", "answer", "groups"],
    read: async () => {
      const r = (await import("./explosive4-results.ts"))[exportName];
      if (r.status !== "scored") return { registerId: id, verdict: "not yet run", said: r.headline };
      const known = ["passed", "passed in part", "did not pass", "void", "too few to tell"];
      if (!known.includes(r.verdict)) throw new Error(`explosive4 verdict "${String(r.verdict)}" is not one of the script's words`);
      for (const g of r.groups) if (!known.includes(g.verdict)) throw new Error(`explosive4 ${g.group} verdict "${String(g.verdict)}" is not one of the script's words`);
      if (r.verdict === "void" || r.verdict === "too few to tell") return { registerId: id, verdict: r.verdict, said: words(r.headline, r.answer) };
      const parts = r.verdict === "passed in part" && r.groups.length > 1 ? partsOf(r.groups.map((g) => ({ label: g.group, ok: g.verdict === "passed", verdict: g.verdict }))) : null;
      return { registerId: id, verdict: r.verdict as Verdict, said: words(r.headline, r.answer), parts };
    },
  };
}

/**
 * The one-line claim the Model tab's folded rows show: the claim's first sentence, unless that sentence is only the
 * register's boilerplate for a record ("Descriptive only, with no pass or fail."), in which case the next sentence,
 * which names what is recorded. Bug sweep 2026-12-07: two records both read "Descriptive only, with no pass or fail."
 * when folded and could not be told apart.
 */
export function claimLine(claim: string): string {
  const firstOf = (text: string) => {
    const t = text.trim();
    const m = t.match(/^(.+?[.?!])(?:\s|$)/);
    return m ? m[1] : t;
  };
  const all = String(claim ?? "").trim();
  const first = firstOf(all);
  if (/^Descriptive only\b/i.test(first) && first.length < 60 && all.length > first.length) return firstOf(all.slice(first.length)) || first;
  return first;
}

/** The four revenue-continuation history tests (revgrowth-history.server.ts on the deployed server; scripts/backtest-revgrowth.mjs elsewhere): overall and small filers are the two parts. */
function revgrowthEntry(id: string, exportName: "revgrowthA" | "revgrowthB" | "revgrowthC" | "revgrowthD", name: string): LedgerSource {
  return {
    file: "src/lib/revgrowth-results.ts",
    exportName,
    name,
    fields: ["registerId", "status", "verdict", "smallVerdict", "headline"],
    read: async () => {
      const r = (await import("./revgrowth-results.ts"))[exportName];
      if (r.status !== "scored") return { registerId: r.registerId, verdict: "not yet run", said: r.headline };
      const known = ["passed", "did not pass", "too few to tell"];
      if (!known.includes(String(r.verdict)) || !known.includes(String(r.smallVerdict))) throw new Error(`revgrowth verdict "${String(r.verdict)}" is not one of the script's words`);
      if (r.verdict === "too few to tell" && r.smallVerdict !== "passed") return { registerId: r.registerId, verdict: "too few to tell", said: r.headline };
      const units = [{ label: "all filers", ok: r.verdict === "passed", verdict: String(r.verdict) }, { label: "small filers (where the Under $10 cards live)", ok: r.smallVerdict === "passed", verdict: String(r.smallVerdict) }];
      return fromUnits(r.registerId, units.some((u) => u.ok), units, r.headline);
    },
  };
}

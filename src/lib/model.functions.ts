import { createServerFn } from "@tanstack/react-start";
import type { SourceRecord } from "@/lib/outside-observe.server";
import { claimLine, verdictFor, type Parts, type RegisterEntry, type Verdict } from "@/lib/test-ledger";

export type { CalibrationBand, GroupedFigure, SourceRecord } from "@/lib/outside-observe.server";
export type { Parts, Verdict } from "@/lib/test-ledger";

/** Every outside source's track record so far: descriptive measurement, not a registered test. */
export type ModelRecord = { sources: SourceRecord[]; asOf: string };

/** The track record of every outside source, or null when the database or its table is not there. */
export const loadModelRecord = createServerFn({ method: "GET" }).handler(async (): Promise<ModelRecord | null> => {
  try {
    const { getSql } = await import("@/lib/db");
    const { sourceRecord } = await import("@/lib/outside-observe.server");
    const sql = await getSql();
    return { sources: await sourceRecord(sql), asOf: new Date().toISOString() };
  } catch {
    return null;
  }
});

/**
 * One registered test, for display. The verdict is read from the test's own results file (its pass flags and its own
 * per-part verdicts), or for a forward record or a withdrawn entry from the register, through the ledger in
 * test-ledger.ts; never typed in here. A test the ledger does not map, or whose file names another register id,
 * shows "see results file".
 */
export type RegisteredTest = {
  id: string;
  /** The day it was registered, YYYY-MM-DD. */
  date: string;
  /** The claim's first sentence, as registered. */
  claim: string;
  /** The whole claim, as registered (for a folded-away "more"). */
  claimFull: string;
  verdict: Verdict;
  /** The results file's own words for its verdict, when it writes one. */
  said: string | null;
  /** For "passed in part": which parts passed and which did not, in the file's own words. */
  parts: Parts | null;
  /** A few plain words naming the test, where the ledger gives them. */
  name: string | null;
  /** The generated file the verdict was read from, when one is mapped. */
  resultsFile: string | null;
};

/** The first sentence of a claim (the whole claim when it has one sentence). */
/** The first sentence of a claim (kept for callers; the Model tab uses claimLine, which skips record boilerplate). */
export function firstSentence(claim: string): string {
  const s = (claim ?? "").trim();
  const m = s.match(/^(.+?[.?!])(?:\s|$)/);
  return m ? m[1] : s;
}

/** The register's entries with each one's verdict from its results file, newest last as the register keeps them. */
export async function registeredTests(): Promise<RegisteredTest[]> {
  // Read at build time (the bundler inlines the file as text); only on the server, so pages do not carry it.
  const raw = (await import("../../research/register.json?raw")).default as string;
  const entries = ((JSON.parse(raw) as { entries?: RegisterEntry[] }).entries ?? []).filter((e) => typeof e?.id === "string");
  return Promise.all(
    entries.map(async (e): Promise<RegisteredTest> => {
      const id = String(e.id);
      const claimFull = typeof e.claim === "string" ? e.claim : "";
      const out = await verdictFor(id, entries);
      return { id, date: typeof e.registered === "string" ? e.registered : "", claim: claimLine(claimFull), claimFull, verdict: out.verdict, said: out.said ?? null, parts: out.parts ?? null, name: out.name, resultsFile: out.file };
    }),
  );
}

/** Every registered test, its one-line claim and its verdict from its results file; null if the register cannot be read. */
export const loadRegister = createServerFn({ method: "GET" }).handler(async (): Promise<RegisteredTest[] | null> => {
  try {
    return await withRevgrowthProgress(await registeredTests());
  } catch {
    return null;
  }
});

/**
 * The four revenue-growth history tests are gathered and scored on the deployed server over several passes
 * (revgrowth-history.server.ts). Until their results file is on the site their rows say "not yet run"; this adds
 * where the run stands (files stored, groups worked out, scored and waiting for the file). The verdict itself is never
 * taken from here: it comes from the results file, like every other test's. Never throws.
 */
async function withRevgrowthProgress(tests: RegisteredTest[]): Promise<RegisteredTest[]> {
  const mine = (t: RegisteredTest) => /^2026-12-08-revgrowth-[abcd]-.*-history$/.test(t.id) && t.verdict === "not yet run";
  if (!tests.some(mine)) return tests;
  try {
    const [{ getSql }, { revgrowthProgress }] = await Promise.all([import("@/lib/db"), import("@/lib/revgrowth-history.server")]);
    const p = await revgrowthProgress(await getSql());
    if (!p) return tests;
    const said = p.stage === "scored" ? "Scored on the deployed server; the verdict shows here when its results file is added to the site." : p.text;
    return tests.map((t) => (mine(t) ? { ...t, said } : t));
  } catch {
    return tests;
  }
}

export type { ConnReport } from "@/lib/connections";
export type { SourceWatch } from "@/lib/source-watch";

/** The source watch's last verdict (which sources have been in trouble for a day or more); null before its first run. */
export const loadSourceWatchView = createServerFn({ method: "GET" }).handler(async (): Promise<import("@/lib/source-watch").SourceWatch | null> => {
  try {
    const [{ getSql }, { loadSourceWatch }] = await Promise.all([import("@/lib/db"), import("@/lib/source-watch.server")]);
    return await loadSourceWatch(await getSql());
  } catch {
    return null;
  }
});

/**
 * Which outside sources answer, which refuse, and which free keys are set. The kept report (with its check time) is
 * answered at once; past 30 minutes a fresh check runs after the answer (connectionsForPage). Null with no database.
 */
export const loadConnections = createServerFn({ method: "GET" }).handler(async (): Promise<import("@/lib/connections").ConnReport | null> => {
  try {
    const [{ getSql }, { connectionsForPage }] = await Promise.all([import("@/lib/db"), import("@/lib/connections.server")]);
    return await connectionsForPage(await getSql());
  } catch {
    return null;
  }
});

/** The forward record of the 34 tested buy and sell rules (register 2026-12-02-rule-sweep). Null when the store did not answer. */
export const loadRuleForwardView = createServerFn({ method: "GET" }).handler(async () => {
  try {
    return await (await import("@/lib/rule-forward.server")).loadRuleForward();
  } catch {
    return null;
  }
});

export type { TestDetail } from "@/lib/test-figures.server";

/**
 * One registered test's own register fields (pass rule, kill rule, placebo, amendments and the rest) and every figure
 * in its results file, with long lists shortened. Read when a test's fold is opened. Null when the id is not known.
 */
export const loadTestDetail = createServerFn({ method: "POST" })
  .validator((input: { id: string }) => ({ id: String(input?.id ?? "").slice(0, 120) }))
  .handler(async ({ data }): Promise<import("@/lib/test-figures.server").TestDetail | null> => {
    try {
      const raw = (await import("../../research/register.json?raw")).default as string;
      const entries = (JSON.parse(raw) as { entries?: Array<Record<string, unknown>> }).entries ?? [];
      return await (await import("@/lib/test-figures.server")).testDetail(data.id, entries);
    } catch {
      return null;
    }
  });

export type { SourceHistoryView } from "@/lib/source-watch.server";

/** Each source's stored history (in its present state since when, and when it last answered); null before the watch's first run. */
export const loadSourceHistoryView = createServerFn({ method: "GET" }).handler(async (): Promise<import("@/lib/source-watch.server").SourceHistoryView | null> => {
  try {
    const [{ getSql }, { loadSourceHistory }] = await Promise.all([import("@/lib/db"), import("@/lib/source-watch.server")]);
    return await loadSourceHistory(await getSql());
  } catch {
    return null;
  }
});

export type { WeatherForwardDay } from "@/lib/weather-forward.server";

/** The newest rows of the forward weather log, one line per station, day and forecast. Null when the store did not answer. */
export const loadWeatherForwardLog = createServerFn({ method: "GET" }).handler(async (): Promise<import("@/lib/weather-forward.server").WeatherForwardDay[] | null> => {
  try {
    return await (await import("@/lib/weather-forward.server")).loadWeatherForwardLog();
  } catch {
    return null;
  }
});

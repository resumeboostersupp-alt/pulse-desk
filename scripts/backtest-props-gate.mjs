// Register entry 2026-12-02-props-model-gate (plan item 8): the fixed yardstick, and the gate's scoring once a
// model and b are frozen. Writes src/lib/props-gate-results.ts. scripts/backtest-props.mjs is left untouched.
//
//   node scripts/backtest-props-gate.mjs [--from <export.json>]
//
// The yardstick fixes the plan lists, all here: no .slice(0, 450); no page cap (the server freezer walks every
// settled event); non-playing contracts kept and scored as the exchange settled them; the error bar clustered by
// game; wide-quote drops logged by week and stat; the priced T-6h quotes frozen in data/props-crowd-2026.json
// (append-only: a unit already frozen is never changed; a differing copy is reported, not written).
// This script makes no network request. The quotes come from the deployed freezer (src/lib/props-gate.server.ts)
// via its export. EXAM units (2026 week 13 on) are counted but never scored unless data/props-gate-model.json holds
// a model and b frozen before the exam quotes were read; the LEARN weeks (9-12) are the only ones scored here now.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = (p) => new URL(p, import.meta.url).href;
const { REGISTER_ID, decideGate, LEARN_WEEKS } = await import(at("../src/lib/props-gate.ts"));
const { clusteredMean } = await import(at("../src/lib/props-score.ts"));
const { nameKey } = await import(at("../src/lib/props-book-line.ts"));

const FROZEN = fileURLToPath(new URL("../data/props-crowd-2026.json", import.meta.url));
const MODEL = fileURLToPath(new URL("../data/props-gate-model.json", import.meta.url));
const OUT = fileURLToPath(new URL("../src/lib/props-gate-results.ts", import.meta.url));

const asObj = (v) => (typeof v === "string" ? JSON.parse(v) : v ?? {});

/** Export rows to frozen units, keyed by game|stat|player. */
export function unitsFrom(rows) {
  return rows.map((row) => {
    const d = asObj(row.detail);
    const o = asObj(row.outcome);
    return { key: row.subject, game: d.game, stat: d.stat, player: d.player, team: null, pos: null, season: Number(d.season), week: Number(d.week), phase: d.phase, kickoffDay: d.kickoffDay, threshold: Number(d.threshold), ticker: d.ticker, crowd: d.crowd == null ? null : Number(d.crowd), bid: d.bid ?? null, ask: d.ask ?? null, wide: d.wide === true, t6AfterGameDay: d.t6AfterGameDay === true, result: typeof o?.result === "string" ? o.result : null, played: null };
  }).filter((u) => u.key && u.game && u.stat);
}

/** Append-only freeze: units not frozen yet are added; a unit already frozen is kept as it was and any difference reported. */
export function mergeFrozen(frozen, incoming) {
  const byKey = new Map(frozen.map((u) => [u.key, u]));
  const conflicts = [];
  let added = 0;
  for (const u of incoming) {
    const was = byKey.get(u.key);
    if (!was) {
      byKey.set(u.key, u);
      added += 1;
    } else if (JSON.stringify({ ...was, played: null, pos: null }) !== JSON.stringify({ ...u, played: null, pos: null })) conflicts.push(u.key);
  }
  return { units: [...byKey.values()].sort((a, b) => a.key.localeCompare(b.key)), added, conflicts };
}

const brier = (p, yes) => (p - (yes ? 1 : 0)) ** 2;

/** The yardstick on scored units: crowd Brier with a game-clustered error bar; drops by week and stat. */
export function yardstick(units) {
  const settled = units.filter((u) => u.result === "yes" || u.result === "no");
  const priced = settled.filter((u) => !u.wide && u.crowd != null);
  const crowd = clusteredMean(priced.map((u) => brier(u.crowd, u.result === "yes")), priced.map((u) => u.game));
  const wide = {};
  for (const u of settled.filter((x) => x.wide)) {
    const k = `w${u.week} ${u.stat}`;
    wide[k] = (wide[k] ?? 0) + 1;
  }
  return {
    units: units.length,
    settled: settled.length,
    priced: priced.length,
    nonPlaying: priced.filter((u) => u.played === false).length,
    nonPlayingYesRate: (() => { const np = priced.filter((u) => u.played === false); return np.length ? np.filter((u) => u.result === "yes").length / np.length : null; })(),
    // "non-playing contracts and their scores": the crowd's Brier on them, clustered by game.
    nonPlayingCrowdBrier: (() => { const np = priced.filter((u) => u.played === false); return np.length ? clusteredMean(np.map((u) => brier(u.crowd, u.result === "yes")), np.map((u) => u.game)).mean : null; })(),
    unitsByWeek: units.reduce((acc, u) => ({ ...acc, [`w${u.week}`]: (acc[`w${u.week}`] ?? 0) + 1 }), {}),
    // Priced after the game's own date: if this is above zero, T (the exchange's close time) is not a pre-game time.
    t6AfterGameDay: units.filter((u) => u.t6AfterGameDay === true).length,
    crowdBrier: crowd.mean,
    crowdBrierSe: crowd.se,
    games: crowd.clusters,
    wideDropsByWeekStat: wide,
    unsettled: units.length - settled.length,
  };
}

/** The live page's model (season box scores, its stored correction) against the crowd on LEARN units: report only, no rule. */
export async function liveModelGap(units, nflSeason) {
  const { propChance, recalibrate, statOf, PROP_INFO } = await import(at("../src/lib/props.ts"));
  const { propsResults } = await import(at("../src/lib/props-results.ts"));
  const byName = new Map();
  for (const g of [...nflSeason.games].sort((a, b) => a.week - b.week)) for (const l of g.lines) {
    const k = nameKey(l.name);
    if (!byName.has(k)) byName.set(k, []);
    byName.get(k).push({ week: g.week, date: g.date, line: l });
  }
  const gaps = [];
  const games = [];
  for (const u of units) {
    const log = byName.get(nameKey(u.player)) ?? [];
    u.played = log.some((e) => e.date && Math.abs(Date.parse(`${e.date}T00:00:00Z`) - Date.parse(`${u.kickoffDay}T00:00:00Z`)) <= 86400000);
    if (u.wide || u.crowd == null || !(u.result === "yes" || u.result === "no")) continue;
    const history = log.filter((e) => e.week < u.week).map((e) => statOf(e.line, u.stat));
    const raw = propChance(history, u.threshold, PROP_INFO[u.stat].cv);
    if (raw == null) continue;
    const ours = recalibrate(raw, propsResults.calibration);
    gaps.push(brier(u.crowd, u.result === "yes") - brier(ours, u.result === "yes"));
    games.push(u.game);
  }
  const g = clusteredMean(gaps, games);
  return { units: g.n, gap: g.mean, se: g.se, t: g.t, games: g.clusters, note: "Crowd's Brier minus the live model's, clustered by game; positive would mean the model missed by less. Report only: no rule is judged on it." };
}

async function main() {
  const args = process.argv.slice(2);
  const from = args.includes("--from") ? args[args.indexOf("--from") + 1] : null;
  let frozen = existsSync(FROZEN) ? JSON.parse(readFileSync(FROZEN, "utf8")).units ?? [] : [];
  let merge = { added: 0, conflicts: [] };
  if (from) {
    const exported = JSON.parse(readFileSync(from, "utf8"));
    if (exported.registerId && exported.registerId !== REGISTER_ID) throw new Error(`Export is for ${exported.registerId}, not ${REGISTER_ID}`);
    const m = mergeFrozen(frozen, unitsFrom(exported.units ?? []));
    frozen = m.units;
    merge = m;
    writeFileSync(FROZEN, JSON.stringify({ registerId: REGISTER_ID, note: "T-6h Kalshi quotes on the near-even rung, frozen append-only by scripts/backtest-props-gate.mjs.", units: frozen }, null, 0) + "\n");
  }
  const model = existsSync(MODEL) ? JSON.parse(readFileSync(MODEL, "utf8")) : null;
  const siteModel = args.includes("--decision") ? JSON.parse(readFileSync(args[args.indexOf("--decision") + 1], "utf8")).stored : null;
  const frozenModel = !!siteModel || !!(model && typeof model.b === "number" && typeof model.frozenAt === "string");
  const learn = frozen.filter((u) => u.phase === "learn");
  const exam = frozen.filter((u) => u.phase === "exam" || u.phase === "extension");
  let live = null;
  try {
    const { nflSeason } = await import(at("../src/lib/nfl-season.ts"));
    live = learn.length ? await liveModelGap(learn, nflSeason) : null;
  } catch { /* no season file */ }
  const examByWeek = {};
  for (const u of exam) examByWeek[`${u.season}-w${u.week}`] = (examByWeek[`${u.season}-w${u.week}`] ?? 0) + 1;
  // Exam units carry no model chance until a frozen model supplies one; the decision then reads them.
  // audit33: the site's own decision (/api/jobs?mode=props-gate-decide&go=1, saved to a file) is taken over as it stands.
  const saved = siteModel?.decision ?? null;
  if (args.includes("--decision") && !(saved?.registerId === REGISTER_ID && saved.decided === true)) throw new Error("The file holds no decision of this gate.");
  const decision = saved ?? decideGate({ units: exam.map((u) => ({ ...u, stackedChance: null, shuffledChances: null, laggedChance: null })), frozen: frozenModel, now: Date.now() });
  const results = {
    generatedAt: new Date().toISOString(),
    registerId: REGISTER_ID,
    verdict: decision.verdict,
    decided: decision.decided,
    reason: decision.reason,
    modelFrozen: frozenModel,
    fittedB: frozenModel ? (siteModel?.b ?? model.b) : null,
    counts: { frozenUnits: frozen.length, learnUnits: learn.length, examUnits: saved ? saved.examUnits : exam.length, examByWeek, addedThisRun: merge.added, conflicts: merge.conflicts.length },
    learnWeeks: LEARN_WEEKS,
    yardstick: yardstick(learn),
    liveModelOnLearnWeeks: live,
    placebo: decision.placeboNull ? { simulatedNull: decision.placeboNull, shuffledInputs: decision.placeboShuffle, laggedInputs: decision.placeboLag } : { outcome: "not run: no model is frozen, so there is nothing to test against the crowd" },
    headline: frozenModel
      ? `The props model gate is ${decision.verdict}: ${decision.reason}`
      : `Not run yet: the better props model has not been built and frozen, so no exam week is scored and the props pick stays the crowd's.`,
  };
  const header = `// Generated by \`node scripts/backtest-props-gate.mjs\`. Do not edit by hand.
/** Register entry ${REGISTER_ID}: the fixed props yardstick on the LEARN weeks, and the gate's verdict (running until a model and b are frozen and the exam is over). */
export const propsGate: {
  generatedAt: string;
  registerId: string;
  verdict: "running" | "void" | "passed" | "did not pass";
  decided: boolean;
  reason: string;
  modelFrozen: boolean;
  fittedB: number | null;
  counts: { frozenUnits: number; learnUnits: number; examUnits: number; examByWeek: Record<string, number>; addedThisRun: number; conflicts: number };
  learnWeeks: number[];
  yardstick: { units: number; settled: number; priced: number; nonPlaying: number; nonPlayingYesRate: number | null; nonPlayingCrowdBrier: number | null; unitsByWeek: Record<string, number>; t6AfterGameDay: number; crowdBrier: number | null; crowdBrierSe: number | null; games: number; wideDropsByWeekStat: Record<string, number>; unsettled: number };
  liveModelOnLearnWeeks: { units: number; gap: number | null; se: number | null; t: number | null; games: number; note: string } | null;
  placebo: unknown;
  headline: string;
} = `;
  writeFileSync(OUT, `${header}${JSON.stringify(results, null, 1)};\n`);
  console.log(`${REGISTER_ID}: ${results.verdict}. ${results.headline}`);
  console.log(`Frozen units ${frozen.length} (learn ${learn.length}, exam ${exam.length}); added ${merge.added}; conflicts ${merge.conflicts.length}.`);
  console.log(`Wrote ${OUT}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();

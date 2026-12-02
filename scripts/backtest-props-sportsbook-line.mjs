// Scores register entry 2026-12-02-props-sportsbook-line (plan item 7) from the forward pairs the deployed collector
// wrote (src/lib/props-book-line.server.ts), and writes src/lib/props-sportsbook-line-results.ts.
//
//   node scripts/backtest-props-sportsbook-line.mjs [--from <export.json>]
//
// The export is the JSON the collector route returns for exportPropsBookLine (see that file). This script makes no
// network request: it never reads Kalshi or Bovada itself. With no export on this machine it writes a "running"
// result with zero units. The entry is decided once, at 1,500 settled units or after 2027 regular-season week 8,
// whichever comes first, by the pure rule in src/lib/props-book-line.ts; nothing here is tuned to a result.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = (p) => new URL(p, import.meta.url).href;
const { REGISTER_ID, decideBook, nameKey } = await import(at("../src/lib/props-book-line.ts"));

const OUT = fileURLToPath(new URL("../src/lib/props-sportsbook-line-results.ts", import.meta.url));
const DEFAULT_FROM = fileURLToPath(new URL("../data/props-book-units.json", import.meta.url));

const asObj = (v) => (typeof v === "string" ? JSON.parse(v) : v ?? {});

/** Export rows to units: one per player-stat-game, the last pair written (all at least two hours before kickoff). */
export function unitsFrom(rows, posOf = () => null) {
  return rows.map((row) => {
    const d = asObj(row.detail);
    const o = asObj(row.outcome);
    return {
      subject: row.subject,
      game: d.game,
      stat: d.stat,
      player: d.player,
      pos: d.pos ?? posOf(nameKey(String(d.player ?? ""))) ?? null,
      week: Number(d.week),
      season: Number(d.season),
      kickoff: d.kickoff,
      hoursBefore: Number(d.hoursBefore),
      crowd: Number(d.crowd),
      book: Number(d.book),
      result: typeof o?.result === "string" ? o.result : null,
    };
  }).filter((u) => u.game && u.stat && Number.isFinite(u.crowd) && Number.isFinite(u.book));
}

const HOUR_BANDS = [[2, 4], [4, 8], [8, 16], [16, 36.0001]];

/** The entry's must-also-report figures. */
export function report(units, tallies) {
  const byWeek = {};
  for (const u of units) byWeek[`${u.season}-w${u.week}`] = (byWeek[`${u.season}-w${u.week}`] ?? 0) + 1;
  const byStat = { rush: 0, recyds: 0, rec: 0 };
  for (const u of units) byStat[u.stat] = (byStat[u.stat] ?? 0) + 1;
  const byHours = HOUR_BANDS.map(([lo, hi]) => ({ hours: `${lo}-${Math.round(hi)}`, units: units.filter((u) => u.hoursBefore >= lo && u.hoursBefore < hi).length }));
  let players = 0;
  let noExact = 0;
  const wideByWeek = {};
  for (const t of tallies.map((r) => asObj(r.detail))) {
    players += Number(t.players) || 0;
    noExact += Number(t.noExactMatch) || 0;
    const wk = `${t.season}-w${t.week}`;
    wideByWeek[wk] = (wideByWeek[wk] ?? 0) + (Number(t.wideDrops) || 0);
  }
  return { byWeek, byStat, byHours, noExactMatchShare: players ? noExact / players : null, playersOnLadders: players, wideByWeek };
}

export function headlineOf(decision) {
  if (decision.verdict === "running") return `Still collecting: ${decision.units} sportsbook-and-exchange pairs written so far, and nothing is judged until 1,500 have settled or 2027 week 8 has passed.`;
  if (decision.verdict === "void") return `No verdict: ${decision.reason}`;
  const r = decision.rule;
  return decision.verdict === "passed"
    ? `On ${r.n} player props, the sportsbook's over/under chance missed by less than the exchange's price (Brier gap ${r.gap.toFixed(4)}, t ${r.t.toFixed(2)}), so it earns a place beside the crowd's price.`
    : `On ${r.n} player props, the sportsbook's over/under chance was not reliably closer than the exchange's price, so sportsbook prop prices stay context only.`;
}

async function main() {
  const args = process.argv.slice(2);
  const fromArg = args.includes("--from") ? args[args.indexOf("--from") + 1] : null;
  const from = fromArg ?? (existsSync(DEFAULT_FROM) ? DEFAULT_FROM : null);
  const exported = from ? JSON.parse(readFileSync(from, "utf8")) : { units: [], tallies: [] };
  if (exported.registerId && exported.registerId !== REGISTER_ID) throw new Error(`Export is for ${exported.registerId}, not ${REGISTER_ID}`);
  // Positions for the shuffle placebo, from the season file when the collector could not attach one.
  const pos = new Map();
  try {
    const { nflSeason } = await import(at("../src/lib/nfl-season.ts"));
    for (const g of nflSeason.games) for (const l of g.lines) if (nflSeason.pos[l.pid]) pos.set(nameKey(l.name), nflSeason.pos[l.pid]);
  } catch { /* no season file */ }
  const units = unitsFrom(exported.units ?? [], (k) => pos.get(k) ?? null);
  const decision = decideBook(units, Date.now());
  const rep = report(units, exported.tallies ?? []);
  const results = {
    generatedAt: new Date().toISOString(),
    registerId: REGISTER_ID,
    source: from ? "export of the deployed collector's pairs" : "none on this machine",
    exportedAt: exported.exportedAt ?? null,
    verdict: decision.verdict,
    decided: decision.decided,
    reason: decision.reason,
    units: decision.units,
    settledUnits: units.filter((u) => u.result === "yes" || u.result === "no").length,
    scoredUnits: decision.scoredUnits,
    rule: decision.rule,
    placebo: {
      simulatedNull: decision.placeboNull,
      shuffledBook: decision.placeboShuffle,
      outcome: decision.placeboNull ? (decision.placeboNull.ok && decision.placeboShuffle.ok ? "both placebos passed in 5% of runs or fewer" : "a placebo passed too often: void") : "not run yet: the entry is not decided",
    },
    report: rep,
    headline: headlineOf(decision),
  };
  const header = `// Generated by \`node scripts/backtest-props-sportsbook-line.mjs\`. Do not edit by hand.
/** Results of register entry ${REGISTER_ID}: the sportsbook's margin-removed over/under chance against Kalshi's mid on the near-even rung. */
export const propsSportsbookLine: {
  generatedAt: string;
  registerId: string;
  source: string;
  exportedAt: string | null;
  verdict: "running" | "void" | "passed" | "did not pass";
  decided: boolean;
  reason: string;
  units: number;
  settledUnits: number;
  scoredUnits: number;
  rule: unknown;
  placebo: { simulatedNull: unknown; shuffledBook: unknown; outcome: string };
  report: { byWeek: Record<string, number>; byStat: Record<string, number>; byHours: Array<{ hours: string; units: number }>; noExactMatchShare: number | null; playersOnLadders: number; wideByWeek: Record<string, number> };
  headline: string;
} = `;
  writeFileSync(OUT, `${header}${JSON.stringify(results, null, 1)};\n`);
  console.log(`${REGISTER_ID}: ${results.verdict}. ${results.headline}`);
  console.log(`Wrote ${OUT}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();

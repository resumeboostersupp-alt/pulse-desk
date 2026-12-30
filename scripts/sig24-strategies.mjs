// sig24: writes research/sig24/strategies.json, every strategy in the code: its name, where the code is, its register
// entries with today's verdicts, where a page shows it, and its markets. An entry and its later forms (history, forward,
// a second version of the same question) are one strategy. Nothing here is scored.
//   node --experimental-strip-types scripts/sig24-strategies.mjs
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { MARKETS, FAMILIES } from "../src/lib/sig21/axes.ts";
import { PLACED, NOT_STRATEGY } from "../src/lib/sig21/placements.ts";
import { verdictFor } from "../src/lib/test-ledger.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const json = (p) => JSON.parse(readFileSync(root + p, "utf8"));

/** What is left of an id once the date and the words for its kind of test are gone. */
export const stemOf = (id) => {
  let s = id.replace(/^\d{4}-\d{2}-\d{2}-/, "");
  for (let was = ""; was !== s; ) { was = s; s = s.replace(/-(history|forward|backtest|shown|judge|rerun|rescore|audit|confirm|replication|v\d+|\d+)$/, ""); }
  return s;
};

/** Rules the pages use, or scripts tested, that have no register entry of their own. */
const NO_ENTRY = [
  { name: "The older rule on funds, preferreds and warrants", markets: ["F"], code: ["src/lib/signals/asset-signal.ts"], shown: ["Fund, preferred and warrant pages and rows: LEANS UP or NOT A BUY"], note: "sig21 followed this rule on whole groups of funds (register 2026-12-29-sig21-empty-cells-batch): no lead on stock, commodity or bond funds, too few cases on currency funds. No day's fund readings are kept, so nothing is counted forward." },
  { name: "Popular fund strategies against holding SPY", markets: ["F"], code: ["scripts/backtest-challenge.mjs", "scripts/backtest-rotation.mjs", "scripts/backtest-trend.mjs", "scripts/backtest-portfolio.mjs", "scripts/backtest-french.mjs", "scripts/backtest-factors.mjs"], shown: [], note: "Written before the register began." },
  { name: "Entry timing and volume screens", markets: ["L", "M", "S"], code: ["scripts/backtest-entry.mjs", "scripts/backtest-volume.mjs", "scripts/backtest-screens.mjs", "scripts/backtest.mjs"], shown: [], note: "Written before the register began." },
  { name: "Economic figures that move together with prices", markets: ["F"], code: ["scripts/backtest-macro.mjs"], shown: ["Economy: 'No edge' chip"], note: "It keeps no pair today." },
  { name: "The crowd's price as a forecast", markets: ["ke", "km", "kp", "ko", "pe", "pm", "pp", "po"], code: ["scripts/backtest-crowd.mjs"], shown: [], note: "Written before the register began." },
];

export async function build() {
  const entries = json("research/register.json").entries.filter((e) => typeof e.id === "string");
  const claims = json("research/tests/shown-claims.json").claims;
  const files = [];
  const walk = (d) => { for (const f of readdirSync(root + d, { withFileTypes: true })) { if (f.isDirectory()) walk(`${d}/${f.name}`); else if (/\.(ts|tsx|mjs|py)$/.test(f.name) && !/\.test\./.test(f.name)) files.push(`${d}/${f.name}`); } };
  walk("src"); walk("scripts");
  const LISTS = /test-ledger|sig21\/(placements|samples)|changelog|-results\.ts$|results-files|edge-ledger|tests1\/|sig24|\/ledger\.ts$/;
  const where = new Map();
  for (const f of files) {
    if (LISTS.test(f)) continue;
    for (const m of new Set(readFileSync(root + f, "utf8").match(/20\d\d-\d\d-\d\d-[a-z0-9-]+/g) ?? [])) where.set(m, [...(where.get(m) ?? []), f]);
  }
  const why = new Map(Object.entries(NOT_STRATEGY).flatMap(([k, ids]) => ids.map((id) => [id, k])));
  const by = new Map(), left = {};
  for (const e of entries) {
    const own = e.strategyMap, placed = PLACED[e.id] ?? (Array.isArray(own) ? own : null);
    const reason = placed ? null : why.get(e.id) ?? (typeof own === "string" ? own : "described");
    // A chance of a big move is a rule the pages use, so it is a strategy here though the map leaves it out.
    if (!placed && reason !== "size") { (left[reason] ??= []).push(e.id); continue; }
    const k = stemOf(e.id), s = by.get(k) ?? { id: k, name: null, kinds: new Set(), markets: new Set(), entries: [], code: new Set(), shown: new Set() };
    const v = await verdictFor(e.id, entries);
    s.name ??= v.name ?? String(e.claim ?? "").split(/(?<=[.:;])\s/)[0].slice(0, 220);
    for (const [f, m] of placed ?? []) { s.kinds.add(FAMILIES[f]); for (const x of m.split(" ")) s.markets.add(x); }
    if (!placed) s.kinds.add("How big a move, not which way");
    s.entries.push({ id: e.id, verdict: v.verdict });
    for (const f of where.get(e.id) ?? []) s.code.add(f);
    for (const c of claims) if (c.entries.includes(e.id)) s.shown.add(`${c.page}: ${c.words}`);
    by.set(k, s);
  }
  const strategies = [...by.values()].map((s) => ({ ...s, kinds: [...s.kinds], markets: [...s.markets].map((m) => MARKETS[m] ?? m), code: [...s.code].sort(), shown: [...s.shown] })).sort((a, b) => (b.shown.length > 0) - (a.shown.length > 0) || (a.id < b.id ? -1 : 1));
  return { upTo: entries.at(-1).id, entries: entries.length, strategies, withoutEntry: NO_ENTRY.map((x) => ({ ...x, markets: x.markets.map((m) => MARKETS[m]) })), leftOut: left };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const r = await build();
  writeFileSync(root + "research/sig24/strategies.json", JSON.stringify(r, null, 1) + "\n");
  console.log(r.strategies.length, "strategies of", r.entries, "entries;", r.strategies.filter((s) => s.shown.length).length, "shown;", r.strategies.filter((s) => !s.code.length).length, "with no code found; left out", JSON.stringify(Object.fromEntries(Object.entries(r.leftOut).map(([k, v]) => [k, v.length]))));
}

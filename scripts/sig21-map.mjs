// sig21: writes the committed strategy map from the register, the test ledger and the results files.
//   node --experimental-strip-types scripts/sig21-map.mjs          writes research/sig21/strategy-map.md and .json
// No network, no prices: committed files only.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as M from "../src/lib/sig21/map.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const SHORT = { passed: "PASS", failed: "failed", before: "before costs", score: "score", saving: "saving", undecided: "too few", running: "running", notrun: "not run", open: "OPEN", nodata: "no data", nosense: "-" };
const HEAD = { L: "Large", M: "Mid", S: "Small", F: "Funds", C: "Commod.", X: "Curr.", K: "Coins", B: "Bonds", ke: "K econ.", km: "K market", kp: "K polit.", ko: "K other", pe: "P econ.", pm: "P market", pp: "P polit.", po: "P other", sp: "Sports", w: "Weather", pr: "Props" };

export async function render(entries) {
  const map = await M.buildMap(entries);
  if (map.missing.length) throw new Error(`no place on the map for: ${map.missing.join(", ")}`);
  if (map.unexplained.length) throw new Error(`no test and no reason for: ${map.unexplained.join(", ")}`);
  const n = M.countsOf(map.cells), byKey = new Map(map.cells.map((c) => [`${c.family} ${c.market}`, c]));
  const ids = [...new Set(map.cells.flatMap((c) => c.tests.map((t) => t.id)))].sort();
  const samples = {};
  for (const id of ids) { const s = await M.sampleOf(id); if (s) samples[id] = s; }
  const json = {
    upTo: entries.at(-1).id, entries: map.entries, strategies: map.strategies, notStrategies: map.notStrategies, counts: n,
    samples,
    cells: map.cells.map((c) => ({ cell: `${c.family} ${c.market}`, state: c.state, ...(c.why ? { why: c.why } : {}), ...(c.tests.length ? { tests: c.tests.map((t) => [t.id, t.measure, t.verdict, ...(t.why ? [t.why] : [])]) } : {}) })),
  };
  const L = [];
  L.push("# Every strategy against every market", "", "Written by scripts/sig21-map.mjs from the register, the test ledger and the results files. Do not edit by hand.", "");
  L.push(`The register up to ${entries.at(-1).id}. Run the script again after new results; the test only fails when a new entry has no place.`, "");
  L.push(`${map.entries} register entries. ${map.strategies} test a strategy and are on the map; ${map.entries - map.strategies} do not:`, "");
  for (const [r, k] of Object.entries(map.notStrategies)) L.push(`- ${k}: ${M.REASON_WORDS[r]}`);
  L.push("", "## Counts", "", "| Cells | Number |", "|---|---|", `| All (${M.FAMILY_IDS.length} strategies x ${M.MARKET_IDS.length} markets) | ${n.cells} |`, `| Tested with a finished result | ${n.tested} |`);
  for (const s of Object.keys(M.STATE_WORDS)) L.push(`| ${s === "passed" || s === "failed" || s === "before" || s === "score" || s === "saving" || s === "undecided" ? "... " : ""}${M.STATE_WORDS[s]} | ${n[s]} |`);
  L.push("", "A pass here is a pass on past data. It is not a BUY. \"What became of the passes\" below says how each one stands.", "");
  L.push("Most stock tests pooled large, mid-size and small companies, and most Kalshi and Polymarket tests pooled every kind of question. One such test fills each of its markets, so filled cells are fewer separate tests than they look.", "");
  L.push("## The table", "", "K is Kalshi, P is Polymarket. The number is how many register entries sit in the cell. OPEN: no test, and stored data could answer.", "");
  L.push(`| Strategy | ${M.MARKET_IDS.map((m) => HEAD[m]).join(" | ")} |`, `|---|${M.MARKET_IDS.map(() => "---").join("|")}|`);
  for (const f of M.FAMILY_IDS) L.push(`| ${M.FAMILIES[f]} | ${M.MARKET_IDS.map((m) => { const c = byKey.get(`${f} ${m}`); return M.isEmpty(c.state) ? SHORT[c.state] : `${SHORT[c.state]} ${c.tests.length}`; }).join(" | ")} |`);
  L.push("", "## What became of the passes", "", "| Entry | Where | Cases | Since |", "|---|---|---|---|");
  const passes = new Map();
  for (const c of map.cells) for (const t of c.tests) if (t.measure === "after" && (t.verdict === "passed" || t.verdict === "passed in part")) { if (!passes.has(t.id)) passes.set(t.id, []); passes.get(t.id).push(`${M.FAMILIES[c.family]}: ${M.MARKETS[c.market]}`); }
  for (const [id, where] of [...passes].sort()) L.push(`| ${id} | ${where.join("; ")} | ${samples[id] ?? "in its results file"} | ${M.SINCE[id] ?? ""} |`);
  const work = M.WORK.filter((w) => byKey.get(w.cell)?.state === "open").sort((a, b) => M.rankWork(b) - M.rankWork(a));
  L.push("", "## Work list: open cells, best first", "", "Rank = square root of the separate looks, times (1 + newness), divided by (1 + twice the cost in points). Looks are rough planning numbers, not a measured sample.", "", "| Strategy | Market | Rough looks | Round trip | Newness (1 to 3) | Note |", "|---|---|---|---|---|---|");
  for (const w of work) { const [f, m] = w.cell.split(" "); L.push(`| ${M.FAMILIES[f]} | ${M.MARKETS[m]} | ${w.looks} | ${w.cost}% | ${w.fresh} | ${w.note} |`); }
  for (const [state, title] of [["nodata", "Cannot be tested: what is missing"], ["nosense", "Does not apply"]]) {
    L.push("", `## ${title}`, "", "| Strategy | Markets | Why |", "|---|---|---|");
    for (const f of M.FAMILY_IDS) {
      const by = new Map();
      for (const c of map.cells) if (c.family === f && c.state === state) by.set(c.why, [...(by.get(c.why) ?? []), M.MARKETS[c.market]]);
      for (const [why, ms] of by) L.push(`| ${M.FAMILIES[f]} | ${ms.join(", ")} | ${why} |`);
    }
  }
  L.push("", "## Every cell with a test", "", "Cases are the most the test had, read from its results file.", "", "| Strategy | Market | State | Entries (verdict, measure, cases) |", "|---|---|---|---|");
  for (const c of map.cells) if (c.tests.length) L.push(`| ${M.FAMILIES[c.family]} | ${M.MARKETS[c.market]} | ${M.STATE_WORDS[c.state]} | ${c.tests.map((t) => `${t.id} (${t.verdict}, ${M.MEASURE_WORDS[t.measure]}${samples[t.id] ? `, ${samples[t.id]}` : ""})`).join("; ")} |`);
  return { md: L.join("\n") + "\n", json: JSON.stringify(json, null, 1) + "\n", counts: n, map };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const r = await render(JSON.parse(readFileSync(`${ROOT}research/register.json`, "utf8")).entries);
  writeFileSync(`${ROOT}research/sig21/strategy-map.md`, r.md);
  writeFileSync(`${ROOT}research/sig21/strategy-map.json`, r.json);
  console.log(JSON.stringify(r.counts));
}

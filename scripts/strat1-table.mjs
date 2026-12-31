// strat1: every market, every kind of strategy practised there, and what was found here. Joins the hand-written table
// (research/strat1/strategies.json, sources.json) to the map of tests (sig21), the fairness audit (sig24) and the test
// ledger. No verdict is typed: a citation the map does not place in that family and market stops the program.
//   node --experimental-strip-types scripts/strat1-table.mjs     writes research/strat1/map.json, map.md and src/lib/strat1/found.ts
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as M from "../src/lib/sig21/map.ts";
import { verdictFor } from "../src/lib/test-ledger.ts";
import { bondVerdict } from "../src/lib/strat2/said.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url)), read = (p) => JSON.parse(readFileSync(ROOT + p, "utf8"));
/** Tests registered after the fairness audit of 2026-12-29 and priced on the shared bench or against like stocks. Their own files say what they could not see. */
export const FAIR_SINCE = new Set(["2026-12-30-rise3-after-results", "2026-12-30-rise4-after-company-news", "2026-12-30-sig25-faulty-ones-again"]);
/** Passed in part after that audit, on past data only and just over the bar. card13: weather long shots at t 2.37, all of it in the second half; the dearer cards of the same test did not pass. */
export const FRAGILE_SINCE = new Set(["2026-12-31-card13-weather-high-history"]);
/** algo29: a chance for a running game that held up against two plain opponents on seasons kept aside; it says nothing about a price. */
export const NO_PRICE_SINCE = new Set(["2026-12-30-algo29-score-chance-history", "2026-12-30-algo29-before-start-history", /* kpm158: a coin's chance against a plain curve on its own past prices */ "2026-12-30-kpm158-coins-own-chance-history", /* card7: an NBA chance against two plain ones */ "2026-12-31-card7-nba-before-start-history", /* card10: a baseball chance against the plain share; one kind of three passed */ "2026-12-31-card10-mlb-before-start-history"]);
/** A batch whose questions belong to different strategies: the strategy names its own part ("part": "Q1") and gets that part's verdict. */
export const PARTS = { "2026-12-30-strat2-bond-batch": (part) => ({ "did not pass": "fair", "too few to tell": "unfair", passed: "fragile" })[bondVerdict(part)] };
export const WORDS = {
  size: "Held up, about how much it moves and not about profit", fair: "Fair test, did not pass", fragile: "Passed on past data only, and fragile", unfair: "Tested, but not a fair test, or too weak to tell",
  live: "Live record running", notrun: "Written down, never run", none: "Not tested",
};
const ORDER = ["size", "fair", "fragile", "unfair", "live", "notrun"];

export async function build(entries = read("research/register.json").entries, hand = read("research/strat1/strategies.json"), sources = read("research/strat1/sources.json")) {
  const map = await M.buildMap(entries), audit = new Map(read("research/sig24/verdicts.json").rows.map((r) => [r.id, r.call])), known = new Set(entries.map((e) => e.id)), where = new Map(), wrong = [];
  for (const c of map.cells) for (const t of c.tests) { if (!where.has(t.id)) where.set(t.id, []); where.get(t.id).push([c.family, c.market]); }
  const kinds = new Map(), kindOf = async (id) => {
    if (kinds.has(id)) return kinds.get(id);
    const call = audit.get(id), verdict = (await verdictFor(id, entries)).verdict;
    const k = FAIR_SINCE.has(id) || call === "fair test and failed" || (call !== "not a fair test" && call !== "fragile pass" && verdict === "did not pass") ? "fair" : call === "pass that holds, not about profit" || NO_PRICE_SINCE.has(id) ? "size" : call === "fragile pass" || FRAGILE_SINCE.has(id) ? "fragile" : call === "not a fair test" || verdict === "too few to tell" ? "unfair" : verdict === "running" ? "live" : verdict === "not yet run" || verdict === "will not be run" ? "notrun" : `? ${verdict}`;
    if (k.startsWith("?")) wrong.push(`${id}: no word for the verdict ${verdict}`);
    kinds.set(id, k); return k;
  };
  const seen = new Set(), markets = [];
  for (const m of hand.markets) {
    const cells = map.cells.filter((c) => m.markets.includes(c.market) && (m.families.includes("*") || m.families.includes(c.family))), here = new Map();
    for (const c of cells) for (const t of c.tests) { if (!here.has(t.id)) here.set(t.id, new Set()); here.get(t.id).add(c.family); }
    const cited = new Set(), rows = [];
    for (const s of m.strategies) {
      if (s.source && !sources[s.source]) wrong.push(`${m.id}: ${s.name}: no source ${s.source}`);
      if (!s.source && !s.note) wrong.push(`${m.id}: ${s.name}: neither a source nor a word on why`);
      for (const id of s.tests) if (!known.has(id) || !(where.get(id) ?? []).some(([f, k]) => (s.family ?? "").split(" ").includes(f) && m.markets.includes(k))) wrong.push(`${m.id}: ${s.name}: ${id} is not on the map under ${s.family}`);
      const tests = [];
      for (const id of [...s.tests, ...(s.aboutSize ?? [])]) { cited.add(id); seen.add(id); tests.push([id, s.part && PARTS[id] ? PARTS[id](s.part) : await kindOf(id)]); }
      // a failed test of how MUCH a price moves is no fair test of a strategy that says WHICH WAY
      const about = new Set(s.aboutSize ?? []), state = ORDER.find((k) => tests.some((t) => t[1] === k && (k !== "fair" || !about.has(t[0])))) ?? "none";
      if (state === "none" && !s.note) wrong.push(`${m.id}: ${s.name}: not tested, and no word on what is missing`);
      rows.push({ name: s.name, family: s.family, source: s.source, state, tests, ...(s.note ? { note: s.note } : {}) });
    }
    const others = [];
    for (const [id, f] of here) { seen.add(id); if (!cited.has(id)) others.push([id, await kindOf(id), [...f].map((x) => M.FAMILIES[x]).join("; ")]); }
    const all = new Map([...rows.flatMap((r) => r.tests), ...others.map((o) => [o[0], o[1]])]), count = Object.fromEntries(ORDER.map((k) => [k, [...all.values()].filter((x) => x === k).length]));
    const { strategies: _s, families: _f, ...words } = m;
    markets.push({ ...words, count, strategies: rows, others });
  }
  const left = [...where.keys()].filter((id) => !seen.has(id));
  if (left.length) wrong.push(`in no market's table: ${left.join(", ")}`);
  if (wrong.length) throw new Error(wrong.join("\n"));
  return { upTo: entries.at(-1).id, onTheMap: where.size, markets, sources };
}

const link = (s) => `[${s.by}, ${s.year}](${s.url})`;
export function page(t, rounds) {
  const L = ["# Every market, what people try there, and what we found", "", "Written by scripts/strat1-table.mjs. Verdicts come from the test ledger and the fairness audit, never by hand.", "",
    `Register up to ${t.upTo}. ${t.markets.length} markets, ${t.markets.reduce((n, m) => n + m.strategies.length, 0)} strategies, ${t.onTheMap} register entries placed.`, "",
    `A study here is one whose record we opened. ${Object.values(t.sources).filter((s) => s.read === "summary read").length} were read as far as their summary; for the rest we saw little more than the title and authors, and the list at the end says which. We did not read the full papers, and a study is no proof that a strategy pays today.`, "",
    "| Market | Strategies | Fair tests | Not fair | Fragile passes | Live records | Never run |", "|---|---|---|---|---|---|---|"];
  for (const m of t.markets) L.push(`| [${m.title}](#${m.id}) | ${m.strategies.length} | ${m.count.fair + m.count.size} | ${m.count.unfair} | ${m.count.fragile} | ${m.count.live} | ${m.count.notrun} |`);
  L.push("", "One test often covers several markets, so the columns do not add up to the whole.", "", ...(rounds ? [rounds.trim().replace(/\{(\w+)\}/g, (_, id) => { const c = t.markets.find((m) => m.id === id).count; return `${c.fair + c.size}`; }), ""] : []));
  for (const m of t.markets) {
    L.push(`<a id="${m.id}"></a>`, "", `## ${m.title}`, "", ...[["How it is priced", "priced"], ["Who trades it", "who"], ["When", "when"], ["What it costs", "costs"], ["What a visitor can hold", "hold"], ["Data we hold", "held"], ["Data we lack", "missing"], ["Unused days", "unused"], ["What comes next", "next"]].map(([a, k]) => `- ${a}. ${m[k]}`), "", "| Strategy | Study | What we found | Tests here | Note |", "|---|---|---|---|---|");
    for (const s of m.strategies) L.push(`| ${s.name} | ${s.source ? link(t.sources[s.source]) : "-"} | ${WORDS[s.state]} | ${s.tests.map((x) => x[0]).join("<br>") || "-"} | ${s.note ?? ""} |`);
    if (m.others.length) L.push("", `Other tests placed in this market (${m.others.length}):`, "", ...m.others.map(([id, k, f]) => `- ${id}: ${WORDS[k].toLowerCase()} (${f.toLowerCase()})`));
    L.push("");
  }
  L.push("## Studies", "", ...Object.values(t.sources).sort((a, b) => (a.by < b.by ? -1 : 1)).map((s) => `- ${s.by} (${s.year}). ${s.title}.${s.in ? ` ${s.in}.` : ""} ${s.url} (${s.read})`));
  return L.join("\n") + "\n";
}

/** The few words a coin, commodity, currency, yield or bond fund page shows: names and states only. */
export const PAGES = { coins: "coins", energy: "energy", metals: "metals", currencies: "fx", bonds: "bonds" };
export function foundFile(t) {
  const rows = (id) => t.markets.find((m) => m.id === id).strategies.map((s) => [s.name, s.state]);
  return `// Generated by scripts/strat1-table.mjs from research/strat1/map.json. Do not edit by hand (scripts/strat1-table.test.mjs compares them).\n// What people try on each kind of market, and how far it was tested here.\nimport type { Found } from "./words.ts";\n\nexport const found: Record<"${Object.keys(PAGES).join('" | "')}", readonly Found[]> = {\n${Object.entries(PAGES).map(([k, id]) => `  ${k}: ${JSON.stringify(rows(id))},`).join("\n")}\n};\n`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const t = await build();
  let rounds = ""; try { rounds = readFileSync(`${ROOT}research/strat1/rounds.md`, "utf8"); } catch { /* written last */ }
  writeFileSync(`${ROOT}research/strat1/map.json`, JSON.stringify(t, null, 1) + "\n"); writeFileSync(`${ROOT}research/strat1/map.md`, page(t, rounds)); writeFileSync(`${ROOT}src/lib/strat1/found.ts`, foundFile(t));
  console.log(t.markets.map((m) => `${m.id}: ${m.strategies.length} strategies, ${JSON.stringify(m.count)}, others ${m.others.length}; ${m.strategies.map((s) => s.state).join(" ")}`).join("\n"));
}

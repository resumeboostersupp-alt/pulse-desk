// read1: THE LIST. Every outside address the site reads, by program: its reader, where the answer is kept, which tabs, BUY
// kinds and open tests rest on it, when its reader last changed, what earlier checks named it, which of the ten ways it can
// go wrong, its round and its card.
//   node --experimental-strip-types research/read/list.mjs            says what changed
//   ... --write                                                       writes list.json and list.md
// Reach is wide, as in research/src22: a branch never taken still counts, and a test that shares a file with others is
// counted for everything the file reads. Nothing here opens a page, a database or an outside host.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildGraph, tabRoots, HUBS } from "../src22/reach.mjs";
import { addresses } from "./addresses.mjs";
import { NOT_A_SOURCE, roundOf } from "./rounds.mjs";
import { SOURCES } from "../../src/lib/read/cards.ts";
import { gatedHost } from "../../src/lib/ingest/refused-hosts.ts";
import { PARSERS, parserKey } from "../../src/lib/parser-versions.ts";
import { TAB_IDS } from "../../src/lib/nav.ts";
import { verdictFor, verdictState } from "../../src/lib/test-ledger.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const at = (p) => `${root}research/read/${p}`;
const g = buildGraph(root);

/** Where each kind of BUY is made. A name that is gone from the code stops the script: the line must be mended, not dropped. */
const BUYS = {
  "bets: outside view": ["bet-outside/view.server.ts#writeOutsideViews", "bet-outside/outside.server.ts#matchBetOutside"],
  // The sources that bet-models/families.ts (familyOfSource) lets make a chance, each by its reader.
  "bets: our own chance": ["bet-models/reference.server.ts#runBetModels", "outside/fed-futures.ts#readFedFutures", "outside/cleveland-nowcast.ts#readClevelandNowcast", "outside/weather-models.ts#weatherModelsReader", "outside/weather-corrected.ts#weatherCorrectedReader", "outside/the-odds-api.ts#ask", "outside/soccer-odds.ts#FIXTURES_CSV", "outside/bookmaker-lines.ts#loadCoupon", "outside/deribit-options.ts#fetchChain"],
  "bets: two exchanges or two steps": ["best-bets.server.ts#buildBest"],
  "bets: the board's price": ["bets-board.server.ts#rawVerdicts", "bets-board.server.ts#storedBoard"],
  "stocks": ["buys6/shown.server.ts#strictDayOf"],
  "undervalued list": ["value/view.server.ts#buildValueView"],
};
const TABLES = new Set();
for (const f of readdirSync(`${root}migrations`)) if (f.endsWith(".sql")) for (const m of readFileSync(`${root}migrations/${f}`, "utf8").matchAll(/create table (?:if not exists )?"?([a-z_0-9]+)/gi)) TABLES.add(m[1].toLowerCase());
for (const t of ["kv", "collector_runs", "estimates", "outside_marks", "outside_seen"]) TABLES.delete(t); // the shared store, the run log and the record of every outside reading hold everything; "from estimates" is prose

const namers = new Map();
for (const [id, n] of g.nodes) for (const r of n.refs) (namers.get(r) ?? namers.set(r, new Set()).get(r)).add(id);
const writes = new Map(), reads = new Map(), copies = new Map();
for (const [id, n] of g.nodes) {
  const w = new Set(), r = new Set(), c = new Set();
  for (const m of n.text.matchAll(/\b(insert into|update|from|join)\s+([a-z][a-z_0-9]+)/g)) if (TABLES.has(m[2])) (/^(from|join)$/.test(m[1]) ? r : w).add(m[2]);
  for (const m of n.text.matchAll(/["'`]([a-z0-9][a-z0-9-]*(?::[a-zA-Z0-9_-]+)?:?)(?:["'`]|\$\{)/g)) { const k = parserKey(m[1]) ?? (PARSERS[m[1]] ? m[1] : null); if (k) c.add(k); }
  if (w.size) writes.set(id, w); if (r.size) reads.set(id, r); if (c.size) copies.set(id, c);
}
/** From the reader upwards to the first code that keeps the answer. */
function keptIn(by) {
  const tables = new Set(), keys = new Set(), seen = new Set(by);
  let front = [...by];
  for (let d = 0; d < 7 && front.length; d++) {
    const next = [];
    for (const id of front) {
      const w = writes.get(id), c = copies.get(id);
      w?.forEach((t) => tables.add(t)); c?.forEach((k) => keys.add(k));
      if (w || c) continue;
      for (const up of namers.get(id) ?? []) if (!seen.has(up) && !HUBS.test(g.nodes.get(up).file) && !/^src\/(components|routes)\//.test(g.nodes.get(up).file)) { seen.add(up); next.push(up); }
    }
    front = next;
  }
  return { tables, keys };
}
/** What a piece of code can reach: declarations, and the tables and kept copies it reads. */
function reachOf(ids) {
  const nodes = g.walk(ids), t = new Set(), k = new Set();
  for (const id of nodes) { reads.get(id)?.forEach((x) => t.add(x)); copies.get(id)?.forEach((x) => k.add(x)); }
  return { nodes, t, k };
}
/** A table that answers of more than SHARED addresses land in is a log of reads: that a page reads it says nothing of one source. */
const SHARED = 25, landsIn = new Map();
const touches = (r, s) => [...s.by].some((id) => r.nodes.has(id)) || [...s.kept.tables].some((t) => landsIn.get(t) <= SHARED && r.t.has(t)) || [...s.kept.keys].some((k) => r.k.has(k));

const buys = Object.entries(BUYS).map(([kind, names]) => {
  const ids = names.map((n) => `src/lib/${n}`);
  for (const id of ids) if (!g.nodes.has(id)) throw new Error(`BUY kind "${kind}": the code has no ${id}`);
  return { kind, r: reachOf(ids) };
});
const roots = tabRoots(g, [...TAB_IDS]);
const tabs = TAB_IDS.map((t) => ({ tab: t, r: reachOf(roots.get(t)) }));
const register = JSON.parse(readFileSync(`${root}research/register.json`, "utf8")).entries;
const skip = /^src\/components\/|results?\.ts$/;
const tests = [];
for (const e of register) {
  if (verdictState((await verdictFor(e.id, register)).verdict) !== "open") continue;
  const own = [...g.nodes].filter(([, n]) => !skip.test(n.file) && !HUBS.test(n.file) && n.text.includes(e.id)).map(([id]) => id);
  const start = new Set(own.flatMap((id) => [id, ...(namers.get(id) ?? [])]).filter((id) => !skip.test(g.nodes.get(id).file)));
  tests.push({ id: e.id, r: reachOf(start) });
}

/** Earlier rounds that asked whether figures are right, and what they name. */
const docs = [];
const walkDocs = (d) => { for (const f of readdirSync(`${root}research/${d}`, { withFileTypes: true })) if (f.isDirectory()) walkDocs(`${d}/${f.name}`); else if (/\.md$/.test(f.name)) docs.push([`${d}/${f.name}`, readFileSync(`${root}research/${d}/${f.name}`, "utf8")]); };
for (const d of ["sig24", "datacheck1", "datacheck2"]) walkDocs(d);
for (const f of readdirSync(`${root}research`)) if (/^(dataaudit\d*-|api-audit|data-audit).*\.md$/.test(f)) docs.push([f, readFileSync(`${root}research/${f}`, "utf8")]);
for (const f of ["card/wx2.md", ...readdirSync(`${root}research/tests`).filter((x) => /^round3.*\.md$/.test(x)).map((x) => `tests/${x}`)]) docs.push([f, readFileSync(`${root}research/${f}`, "utf8")]);

/** The ten ways, by what the reader's own code does. A hint for the order of work, not a finding. */
const WAYS = [
  [1, /[*/]\s*(100|1000|1e\d|1_000)\b|per cent|percent|thousand|million|\bbps\b|cents?/i], [2, /\b(short|long|yes|no|home|away|put|call|bid|ask|buy|sell|payable|receivable)\b/i],
  [3, /Date\.|new Date|T00|timeZone|utc|slice\(0, 10\)|\bET\b/i], [4, /revis|correct|amend|prelim|supersed|restat|final/i], [5, /Number\(|parseFloat|\?\? 0|\|\| 0|isFinite|"-"|"\."/],
  [6, /symbol|ticker|team|match|slug|alias|\bname\b/i], [7, /split|dividend|adjclose|roll|contract/i], [8, /limit|offset|page|cursor|\$top|size=/i],
  [9, /split\(["'`/]|\[\d+\]|indexOf|header|match\(/], [10, /concat|push\(\.\.\.|distinct|new Set|new Map|slice\(/],
];
const changed = new Map();
const lastChange = (file) => changed.get(file) ?? changed.set(file, execFileSync("git", ["log", "-1", "--format=%cs", "--", file], { cwd: root }).toString().trim()).get(file);

const all = [...addresses(g).values()];
// The stock price supplier is not named in this list: its host is found by a path only it has, and its name is masked.
const PAID = all.find((a) => /\/v2\/etfholdings$/.test(a.address))?.host;
if (!PAID) throw new Error("the paid price supplier's host was not found: it cannot be masked");
const masked = (t) => t.replaceAll(PAID, "price-supplier").replaceAll(PAID.split(".").at(-2), "price-supplier");
const list = [], sources = [];
for (const a of all) {
  if (!a.read || a.base || NOT_A_SOURCE.test(a.address)) continue;
  const longer = all.some((b) => b !== a && b.read && !NOT_A_SOURCE.test(b.address) && (b.address.startsWith(`${a.address}/`) || b.address.startsWith(`${a.address}*`)));
  const onlyConst = [...a.by].every((id) => /^[A-Z][A-Z0-9_]*$/.test(g.nodes.get(id).name));
  if (longer && onlyConst) continue;
  sources.push({ a, by: a.by, kept: keptIn(a.by) });
}
for (const s of sources) for (const t of s.kept.tables) landsIn.set(t, (landsIn.get(t) ?? 0) + 1);
for (const s of sources) {
  const a = s.a;
  const files = [...new Set([...a.by].map((id) => g.nodes.get(id).file))].sort();
  const code = [...a.by].flatMap((id) => [id, ...[...(namers.get(id) ?? [])].slice(0, 6), ...g.nodes.get(id).refs]).map((id) => g.nodes.get(id).text).join("\n");
  const stopped = gatedHost(a.host);
  const base = files.map((f) => f.split("/").pop());
  const address = masked(a.address), [round, group] = roundOf(address);
  list.push({
    address, round, group, readers: [...a.by].sort().map((x) => masked(x.replace(/^src\/lib\//, ""))), changed: files.map(lastChange).sort().at(-1),
    keptIn: [...[...s.kept.tables].sort(), ...[...s.kept.keys].sort()].map(masked),
    buys: buys.filter((b) => touches(b.r, s)).map((b) => b.kind), tests: tests.filter((t) => touches(t.r, s)).length, tabs: tabs.filter((t) => touches(t.r, s)).map((t) => t.tab),
    namedIn: docs.filter(([, t]) => t.includes(a.host) || base.some((b) => t.includes(b))).map(([n]) => masked(n)),
    ways: WAYS.filter(([, re]) => re.test(code)).map(([n]) => n),
    ...(stopped ? { stopped: stopped.ownerPause ? "paused by the owner" : "refused, not read" } : {}),
    card: SOURCES.find((s) => s.card.addresses.includes(address))?.card.id ?? null,
  });
}
// The order of work: what touches a BUY or an open test, then how many tabs show it, then how many ways it can go wrong;
// a source nobody asks any more comes last.
const score = (x) => [x.stopped ? 1 : 0, x.buys.length ? 0 : x.tests ? 1 : 2, -x.buys.length, -x.tabs.length, -x.ways.length + (x.namedIn.length ? 1 : 0)];
list.sort((p, q) => { const a = score(p), b = score(q); for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i]; return p.address < q.address ? -1 : 1; });
list.forEach((x, i) => (x.rank = i + 1));

console.log("shared tables left out of the joins:", masked([...landsIn].filter(([, n]) => n > SHARED).map(([t, n]) => `${t} ${n}`).join(", ")));
const old = existsSync(at("list.json")) ? JSON.parse(readFileSync(at("list.json"), "utf8")).sources : [];
const had = new Set(old.map((x) => x.address)), has = new Set(list.map((x) => x.address));
for (const x of list) if (!had.has(x.address)) console.log(`new    ${x.address}`);
for (const x of old) if (!has.has(x.address)) console.log(`gone   ${x.address}${x.card ? " (has a card)" : ""}`);
const n = (f) => list.filter(f).length;
const sum = { sources: list.length, hosts: new Set(list.map((x) => x.address.split("/")[0])).size, asked: n((x) => !x.stopped), touchABuy: n((x) => !x.stopped && x.buys.length), touchATestOnly: n((x) => !x.stopped && !x.buys.length && x.tests), pagesOnly: n((x) => !x.stopped && !x.buys.length && !x.tests && x.tabs.length), nothingFound: n((x) => !x.stopped && !x.buys.length && !x.tests && !x.tabs.length), neverNamedInACheck: n((x) => !x.stopped && !x.namedIn.length), withACard: n((x) => x.card) };
console.log(JSON.stringify(sum));
if (process.argv.includes("--write")) {
  writeFileSync(at("list.json"), `{\n"about": "read1: every outside address the site reads. Written by research/read/list.mjs; do not edit. Reach is wide: it says what the code can reach.",\n"counts": ${JSON.stringify(sum)},\n"sources": [\n${list.map((x) => JSON.stringify(x)).join(",\n")}\n]\n}\n`);
  const rounds = [...new Map(list.map((x) => [x.round, x.group])).entries()].sort((a, b) => a[0] - b[0]);
  const md = ["# Everything we read", "", "Written by list.mjs; do not edit. The whole of each line is in list.json.", "", ...Object.entries(sum).map(([k, v]) => `- ${k}: ${v}`), ""];
  for (const [r, name] of rounds) {
    const xs = list.filter((x) => x.round === r);
    md.push(`## Round ${r}: ${name} (${xs.filter((x) => x.card).length} of ${xs.length} with a card)`, "", "| Rank | Address | Kept in | BUY kinds | Open tests | Tabs | Ways | Card |", "|---|---|---|---|---|---|---|---|");
    for (const x of xs) md.push(`| ${x.rank} | ${x.address.replace(/\*/g, "…")}${x.stopped ? ` (${x.stopped})` : ""} | ${x.keptIn.slice(0, 3).join(", ") || "not found"}${x.keptIn.length > 3 ? " +" + (x.keptIn.length - 3) : ""} | ${x.buys.join("; ") || "-"} | ${x.tests} | ${x.tabs.length} | ${x.ways.join(" ")} | ${x.card ?? ""} |`);
    md.push("");
  }
  writeFileSync(at("list.md"), md.join("\n"));
}

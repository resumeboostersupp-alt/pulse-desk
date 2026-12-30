// src22: THE MAP. Every tab and every open forward test, against each stored input its code can reach.
//   node --experimental-strip-types research/src22/map.mjs [--ages <saved /api/feeds answer>] [--write]
// Later rounds run it again; they never edit map.json by hand. What a script cannot know (a backup, and whether it was
// ever really used) stands in hand.json, by input. Ages come from a saved answer of the site's own /api/feeds.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildGraph, tabRoots } from "./reach.mjs";
import { FEED_RULES as RULES } from "../../src/lib/feed-classes.ts";
import { PARSERS } from "../../src/lib/parser-versions.ts";
import { FEED_SOURCES } from "../../src/lib/feed-sources.ts";
import { feedMaxAgeHours } from "../../src/lib/source-watch.ts";
import { DATASETS } from "../../src/lib/data-status/registry.ts";
import { NAV } from "../../src/lib/nav.ts";
import { TAB_IDS } from "../../src/lib/nav.ts";
import { TAB_SOURCES, sourceId } from "../../src/lib/tab-freshness.ts";
import { verdictFor, verdictState } from "../../src/lib/test-ledger.ts";

// Copies a job of their own keeps have no feed rule; the list of parsers names them.
const FEED_RULES = [...RULES, ...Object.keys(PARSERS).filter((k) => !RULES.some((r) => r.key === k || (r.prefix && k.startsWith(r.key)))).map((key) => ({ key, cls: "no feed rule: kept by a job of its own", everyMs: NaN }))];
const root = fileURLToPath(new URL("../../", import.meta.url));
const at = (p) => `${root}research/src22/${p}`;
const json = (p) => JSON.parse(readFileSync(p, "utf8"));
const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const hand = existsSync(at("hand.json")) ? json(at("hand.json")) : { inputs: {} };
const old = existsSync(at("map.json")) ? json(at("map.json")) : null;
const saved = arg("--ages") ? json(arg("--ages")) : null;
const agesAt = saved ? saved.meta?.servedAt ?? null : old?.agesAt ?? null;
const read = saved ? new Map(saved.feeds.map((f) => [f.key, { lastRead: f.lastRead, state: f.state }])) : new Map((old?.inputs ?? []).map((i) => [i.id, { lastRead: i.lastRead, state: i.state }]));

const g = buildGraph(root);
const tableOf = new Map(DATASETS.flatMap((d) => d.tables.map((t) => [t, d.id])));
/** The inputs written in one declaration. A template such as `macro-extra:${x}` stands for every key it could make. */
const heldBy = new Map();
for (const [id, n] of g.nodes) {
  const got = new Set();
  for (const m of n.text.matchAll(/["'`]([a-z0-9][a-z0-9-]*:[a-zA-Z0-9:_-]*)(["'`]|\$\{)/g)) for (const r of FEED_RULES) if (m[2] === "${" ? m[1].length > 5 && r.key.startsWith(m[1]) : r.key === m[1] || (r.prefix && m[1].startsWith(r.key))) got.add(r.key);
  for (const m of n.text.matchAll(/\b(?:from|join)\s+([a-z][a-z_0-9]+)/g)) if (tableOf.has(m[1])) got.add(`data:${tableOf.get(m[1])}`);
  if (got.size) heldBy.set(id, got);
}
const inputsOf = (ids) => { const out = new Set(); for (const id of g.walk(ids)) for (const k of heldBy.get(id) ?? []) out.add(k); return out; };

// ---- tabs
const label = new Map(NAV.flatMap((x) => x.items).map((i) => [i.id, i.label]));
const reach = new Map(), roots = tabRoots(g, [...TAB_IDS]);
const tabs = TAB_IDS.map((t) => {
  const got = inputsOf(roots.get(t));
  // The site's own list of what stands behind a tab's main figures always counts, even where the walk cannot follow it.
  for (const x of TAB_SOURCES[t] ?? []) if (x.kind === "feed") got.add(x.key);
  reach.set(t, got);
  return { tab: t, label: label.get(t) ?? t, main: (TAB_SOURCES[t] ?? []).map((s) => ({ what: s.label, id: sourceId(s) })), inputs: [...got].sort() };
});

// ---- open forward tests: the entry's own code, and one step out to whatever names it
const register = json(`${root}research/register.json`).entries;
const skip = /^src\/components\/|results?\.ts$/;
const namers = new Map();
for (const [id, n] of g.nodes) for (const r of n.refs) (namers.get(r) ?? namers.set(r, new Set()).get(r)).add(id);
const { HUBS } = await import("./reach.mjs");
const tests = [];
for (const e of register) {
  if (verdictState((await verdictFor(e.id, register)).verdict) !== "open") continue;
  const own = [...g.nodes].filter(([, n]) => !skip.test(n.file) && !HUBS.test(n.file) && n.text.includes(e.id)).map(([id]) => id);
  const start = new Set(own.flatMap((id) => [id, ...(namers.get(id) ?? [])]).filter((id) => !skip.test(g.nodes.get(id).file)));
  const got = inputsOf(start);
  tests.push({ id: e.id, how: own.length ? (got.size ? "code" : "code names it but reaches no kept feed or table: read the entry's data field") : "not named in the code outside pages and lists: read the entry's data field", files: [...new Set(own.map((id) => g.nodes.get(id).file.replace(/^src\/lib\//, "")))].sort(), inputs: [...got].sort() });
}

// ---- inputs
const users = (id) => ({ tabs: tabs.filter((t) => t.inputs.includes(id)).map((t) => t.tab), tests: tests.filter((t) => t.inputs.includes(id)).map((t) => t.id) });
const more = (id) => { const h = hand.inputs[id] ?? {}; return { backup: h.backup ?? "none written down", backupTried: h.tried ?? "no", ...(h.note ? { note: h.note } : {}) }; };
const inputs = [
  ...FEED_RULES.map((r) => ({
    id: r.key, kind: "feed", publisher: FEED_SOURCES[r.key.replace(/^feed:/, "").split(":")[0]] ?? r.hosts?.join(", ") ?? "see the reader", hosts: r.hosts ?? [], class: r.cls, everyHours: Number.isFinite(r.everyMs) ? Math.round(r.everyMs / 36e3) / 100 : null,
    alarmHours: feedMaxAgeHours(r.key), lastRead: read.get(r.key)?.lastRead ?? null, state: read.get(r.key)?.state ?? null, ...more(r.key), ...users(r.key),
  })),
  ...DATASETS.map((d) => ({ id: `data:${d.id}`, kind: "stored data", name: d.name, publisher: d.source, rule: d.rule, usedBy: d.usedBy, ...(d.waiting ? { waiting: d.waiting } : {}), ...more(`data:${d.id}`), ...users(`data:${d.id}`) })),
];
const lost = Object.keys(hand.inputs).filter((k) => !inputs.some((i) => i.id === k));
if (lost.length) console.error(`hand.json names inputs that no longer exist: ${lost.join(", ")}`);
const lines = (xs) => xs.map((x) => JSON.stringify(x)).join(",\n");
const out = `{\n"about": "src22: every tab and every open forward test against each stored input its code can reach. Written by research/src22/map.mjs; do not edit. Reach is wide: a branch never taken still counts. A tab's main figures are under main. If an input stops, what is under its tabs and tests loses it.",\n"agesAt": ${JSON.stringify(agesAt)},\n"tabs": [\n${lines(tabs)}\n],\n"tests": [\n${lines(tests)}\n],\n"inputs": [\n${lines(inputs)}\n]\n}\n`;
if (process.argv.includes("--write")) writeFileSync(at("map.json"), out);
const n = (xs, f) => xs.filter(f).length;
console.log(`${tabs.length} tabs, ${tests.length} open tests, ${inputs.length} inputs (${n(inputs, (i) => i.kind === "feed")} feeds). ${n(inputs, (i) => i.backupTried !== "no")} with a backup really used, ${n(inputs, (i) => /^none/.test(i.backup))} with none written down.`);
console.log(`Tests with no input found by code: ${n(tests, (t) => !t.inputs.length)}. Inputs no tab and no open test reaches: ${n(inputs, (i) => !i.tabs.length && !i.tests.length)}.`);
for (const t of tabs) console.log(`${t.tab}: ${t.inputs.length}`);

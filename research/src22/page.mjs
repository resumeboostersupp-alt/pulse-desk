// Prints map.json and ranked.json as two readable pages, map.md and ranked.md. Later rounds change the data, never the pages.
//   node research/src22/page.mjs
import { readFileSync, writeFileSync } from "node:fs";
const at = (f) => new URL(f, import.meta.url), json = (f) => JSON.parse(readFileSync(at(f), "utf8"));
const cell = (x) => String(x ?? "").replace(/\|/g, "/").replace(/\n/g, " ") || "-";
const table = (head, rows) => [`| ${head.join(" | ")} |`, `| ${head.map(() => "---").join(" | ")} |`, ...rows.map((r) => `| ${r.map(cell).join(" | ")} |`)].join("\n");
const m = json("map.json"), r = json("ranked.json"), served = Date.parse(m.agesAt);
const age = (i) => { const h = (served - Date.parse(i.lastRead ?? "")) / 3600e3; return Number.isFinite(h) ? (h < 48 ? `${Math.max(0, h).toFixed(1)} h` : `${(h / 24).toFixed(0)} days`) : "not in the public answer"; };
const every = (i) => (i.everyHours ? (i.everyHours < 1 ? `${Math.round(i.everyHours * 60)} min` : `${i.everyHours} h`) : "-");
const inputs = [...m.inputs].sort((a, b) => b.tabs.length - a.tabs.length || b.tests.length - a.tests.length || (a.id < b.id ? -1 : 1));
const none = m.inputs.filter((i) => i.backup === "none written down").length, noInput = m.tests.filter((t) => !t.inputs.length);
writeFileSync(at("map.md"), `# What each tab and each open test reads

Written by page.mjs from map.json (map.mjs builds it from the code; hand.json holds the backups). Ages as the site gave them at ${m.agesAt}.

- ${m.tabs.length} tabs, ${m.tests.length} open tests, ${m.inputs.length} inputs. ${none} inputs have no backup anyone has written down.
- "Reads" means the code of the tab or test can reach the input. A test that shares a file with others is counted for everything that file reads, so the counts of tests are upper bounds. ${noInput.length} tests name no input the script could find: read their register entry.
- What breaks when an input stops: the tabs and the tests on its line. The full lists are in map.json.

## Inputs, most used first

${table(["Input", "Publisher", "Every", "Age", "State", "Tabs", "Tests", "Backup", "Really tried"], inputs.map((i) => [i.id, i.publisher || (i.hosts ?? []).join(", "), every(i), age(i), i.state, i.tabs.length, i.tests.length, i.backup, i.backupTried]))}

## Tabs

${table(["Tab", "Inputs", "Without a backup", "Late or paused"], m.tabs.map((t) => { const xs = t.inputs.map((id) => m.inputs.find((i) => i.id === id)).filter(Boolean); return [t.label, xs.length, xs.filter((i) => i.backup === "none written down").length, xs.filter((i) => i.state && i.state !== "ok").map((i) => i.id).join(", ")]; }))}

## Open tests

${table(["Test", "Inputs reached"], m.tests.map((t) => [t.id, t.inputs.length || "none found by the script"]))}
`);
writeFileSync(at("ranked.md"), `# Free sources for rounds 23 to 40

Written by page.mjs from ranked.json. ${r.about}

${table(["Rank", "Round", "Source", "Gives", "Feeds", "Verdict"], r.sources.map((s) => [s.rank, s.round, s.name, s.gives, s.feeds, s.verdict]))}

## Terms, limits, size

${table(["Source", "Terms, in our words", "Page", "Robots", "Limits", "Needs", "History", "MB a year", "Note"], r.sources.map((s) => [s.name, s.terms, s.termsPage, s.robots, s.limits, s.needs, s.history, s.diskMbYear, s.note]))}

## What we lost

${r.lost.map((l) => `- **${l.what}.** ${l.answer}`).join("\n")}

## For the owner

${table(["Source", "Page", "Gives", "Needs"], r.owner.map((o) => [o.name, o.page, o.gives, o.needs]))}

## Looked at and dropped

${r.dropped.map((d) => `- ${d}`).join("\n")}
`);

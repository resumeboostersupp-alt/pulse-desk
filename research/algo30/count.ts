// algo30: the look-back's count, out of the register, the test ledger and sig21's placements. Nothing is typed here.
//   node --experimental-strip-types research/algo30/count.ts [YYYY-MM-DD]
// Prints the count by state, what the passes showed by area (past days against new days), our own guesses, the next answers.
import { readFileSync, writeFileSync } from "node:fs";
import { passOf, isLive } from "../../src/lib/algo30/count.ts";
import { standingOf, standingWords } from "../../src/lib/algo30/standing.ts";
import { verdictFor, verdictState, type RegisterEntry } from "../../src/lib/test-ledger.ts";
const at = (p: string) => new URL(`../../${p}`, import.meta.url), today = process.argv[2] ?? new Date().toISOString().slice(0, 10);
const entries = (JSON.parse(readFileSync(at("research/register.json"), "utf8")) as { entries: RegisterEntry[] }).entries;
const judged = [];
for (const e of entries) judged.push({ id: e.id, verdict: (await verdictFor(e.id, entries)).verdict });
const s = standingOf(entries, judged, today), of = new Map(entries.map((e) => [e.id, e])), words: Record<string, number> = {};
for (const j of judged) words[j.verdict] = (words[j.verdict] ?? 0) + 1;
const passes = judged.filter((j) => ["pass", "part"].includes(verdictState(j.verdict))).map((j) => ({ id: j.id, verdict: j.verdict, days: isLive(j.id) ? "new" : "past", ...passOf(of.get(j.id)!, j.verdict) }));
writeFileSync(at("research/algo30/count.json"), `${JSON.stringify({ about: "Made by research/algo30/count.ts from the register, the ledger and the map. No stored row.", today, verdicts: words, ...s, passes }, null, 1)}\n`);
console.log(JSON.stringify(words)); console.log(standingWords(s.count).lead);
console.table(s.count.areas.map((a) => ({ area: a.area, "better chance, past": a.past.chance, "gain after costs, past": a.past.money, "chance, new days": a.live.chance, "gain, new days": a.live.money })));
console.table([s.guesses.total, ...s.guesses.tens, ...s.guesses.areas]);
for (const n of s.next) console.log(n.day, n.money ? "MONEY" : "", n.ask);

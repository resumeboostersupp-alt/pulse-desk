// card42: the two tables of research/card/round42.md, printed from the code and enough.json so that no figure is typed by hand.
//   node --experimental-strip-types research/card42/table.mjs
import { readFileSync } from "node:fs";
import { AFTER } from "../../src/lib/card42/after.ts";
import { byDay } from "../../src/lib/card42/kinds.ts";
const rows = new Map(JSON.parse(readFileSync(new URL("./enough.json", import.meta.url), "utf8")).rows.map((r) => [r.id, r]));
console.log("| Judged on | Kind | Part | Needed, on days | Last day that counts | A day needed in season | A day guessed: low, middle, high | Enough in 100: low, middle, high |\n|---|---|---|---|---|---|---|---|");
for (const k of byDay()) for (const p of k.parts) { const r = rows.get(p.part); console.log(`| ${p.on} | ${k.name}${k.sort === "cards" ? "" : k.sort === "closed" ? " (chance only, cards closed)" : " (no card)"} | ${p.name} | ${p.units} ${k.unit}, ${p.days} | ${p.by} | ${r?.neededADay ?? "-"} | ${r ? r.aDay.join(", ") : "no guess"} | ${r ? r.enoughIn100.join(", ") : "-"} |`); }
const NAME = { pass: "Pass", fail: "Fail", few: "Too few", void: "Void" };
for (const k of byDay()) {
  console.log(`\n**${k.name}** (\`${k.entry}\`)\n\n| Answer | The entry says | Words | Amount | Switches | Who | The entry is silent on | Proposal, not decided |\n|---|---|---|---|---|---|---|---|`);
  for (const [a, x] of Object.entries(AFTER[k.id])) console.log(`| ${NAME[a]} | ${x.says.map((s) => `"${s.words}"${s.entry === k.entry ? "" : ` (${s.entry})`}`).join(" ")} | ${x.words} | ${x.amount} | ${x.switches} | ${x.who} | ${x.silent ?? "-"} | ${x.propose ?? "-"} |`);
}

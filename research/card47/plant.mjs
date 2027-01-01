// card47: can the check find a fault? Each of these is put into the site's own code as it is loaded (no file is changed), the rows
// are run again, and the result is set beside the second program's.   node research/card47/plant.mjs <folder with cases.json and second.json>
import { spawnSync } from "node:child_process";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
export const PLANTS = [
  ["the other team: a lay of goals turned round", "kpm157/questions.ts", 'side: q.side === "home" ? "away" : "home", line', "side: q.side, line"],
  ["yes and no turned round on Polymarket", "kpm157/questions.ts", '{ yes: `"${r.outcome}"`, no: `"${r.otherName}"` }', '{ yes: `"${r.otherName}"`, no: `"${r.outcome}"` }'],
  ["one goal off in a total", "kpm157/questions.ts", "goals(Math.ceil(q.line))} or more in all", "goals(Math.floor(q.line))} or more in all"],
  ["the price of the wrong side of the book", "kpm157/card.ts", 'side === "yes" ? ask : 1 - bid) * 1e6', 'side === "yes" ? bid : 1 - ask) * 1e6'],
  ["the far end in place of the near end", "kpm157/card.ts", 'near = side === "yes" ? x.low : 1 - x.high', 'near = side === "yes" ? x.high : 1 - x.low'],
  ["the limit without the fee", "kpm157/card.ts", "near - p - feeOf(venue, p, rate) >= RULE.room", "near - p >= RULE.room"],
  ["the cost rounded down", "kpm157/card.ts", "Math.ceil((n * price + n * feeOf(venue, price, rate, n)) * 100 - 1e-6)", "Math.floor((n * price + n * feeOf(venue, price, rate, n)) * 100)"],
  ["a long shot at the full 5%", "kpm157/card.ts", "? RULE.perLongShot : RULE.perBet", "? RULE.perBet : RULE.perBet"],
  ["the clock of London in place of New York", "kpm157/words.ts", 'timeZone: "America/New_York", month: "short"', 'timeZone: "UTC", month: "short"'],
  ["the day before on a coin card", "card1/coins.ts", "const dayOf = (t: number) => new Date(t)", "const dayOf = (t: number) => new Date(t - 86_400_000)"],
  ["a price one minute too old let through", "kpm157/card.ts", "now - priceAt > (k.live ? RULE.livePriceMin : RULE.priceMin) * MIN", "now - priceAt > (k.live ? RULE.livePriceMin + 1 : RULE.priceMin + 1) * MIN"],
];
const n = process.env.CARD47_PLANT;
if (n != null) {
  const [, file, from, to] = PLANTS[Number(n)];
  registerHooks({ load(url, ctx, next) { const r = next(url, ctx); if (!url.endsWith(`/src/lib/${file}`)) return r; const s = String(r.source); if (!s.includes(from)) throw new Error(`the place for plant ${n} is not in ${file}`); return { ...r, source: s.replaceAll(from, to) }; } });
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = process.argv[2], trace = fileURLToPath(new URL("./trace.mjs", import.meta.url)), me = import.meta.url;
  let found = 0;
  for (let i = 0; i < PLANTS.length; i++) {
    const a = spawnSync(process.execPath, ["--import", me, trace, out, "again", `plant-${i}`], { env: { ...process.env, CARD47_PLANT: String(i) }, encoding: "utf8" });
    if (a.status) { console.log(`${PLANTS[i][0]}: the run failed: ${a.stderr.split("\n").find((l) => /Error/.test(l))}`); continue; }
    const lines = spawnSync(process.execPath, [trace, out, "compare", `plant-${i}`], { encoding: "utf8" }).stdout.split("\n").filter((l) => l.startsWith("row "));
    found += lines.length ? 1 : 0;
    console.log(`${lines.length ? "FOUND" : "MISSED"}  ${PLANTS[i][0]}: ${lines.length} differences; ${lines[0]?.slice(0, 170) ?? ""}`);
  }
  console.log(`${found} of ${PLANTS.length} planted faults found`);
}

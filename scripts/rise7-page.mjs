// rise7: what was found beside each one-day rise of 15% or more over SPY since 2019, for the stock pages: the study's own
// rows (scripts/rise7-causes.mjs mark), as days and letters. No price and no size of a rise is written.
//   node --experimental-strip-types scripts/rise7-page.mjs <rows main> <rows small> <counts.json>
import { readFileSync, writeFileSync } from "node:fs";
import { LETTER } from "../src/lib/rise/beside-words.ts";
import { DAY0 } from "../src/lib/rise/beside-words.ts";

const [main, small, counts] = process.argv.slice(2), c = JSON.parse(readFileSync(counts, "utf8")), got = new Set(c.main.windows["1"].joined), by = new Map();
for (const f of [main, small]) for (const l of readFileSync(f, "utf8").split("\n")) {
  if (!l) continue;
  const r = JSON.parse(l); if (r.w !== 1 || r.early) continue;
  const n = Math.round((Date.parse(r.to) - Date.parse(DAY0)) / 86_400_000).toString(36).padStart(3, "0"), kinds = [...new Set([...r.news.map((k) => LETTER[k]), ...r.joins.filter((k) => got.has(k)).map((k) => LETTER[k])])];
  if (kinds.some((k) => !k)) throw new Error(`no letter for ${JSON.stringify([r.news, r.joins])}`);
  by.set(r.s, [...(by.get(r.s) ?? []), `${n}${r.held ? kinds.join("") : "Q"}`]);
}
const lines = [...by].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([s, x]) => `${s}:${x.sort().join(",")}`);
writeFileSync(new URL("../src/lib/rise/beside-days.ts", import.meta.url), `// rise7: made by scripts/rise7-page.mjs from the study of ${c.to} (2026-12-30-rise7-rises-with-no-cause-found). A ticker, then its one-day
// rises of 15% or more over SPY since 2019 without 2023 and 2024: the day (days since 2019-01-01, base 36) and a letter for each
// thing found beside it (beside-words.ts). Read on the server only. No price is here.
export const TO = "${c.to}";
export const LIST = \`
${lines.join("\n")}
\`;
`);
const p = (l) => { const z = c[l].windows["1"]; return { rises: z.rises, none: z.none.x, usual: z.none.y }; };
console.log(lines.length, "stocks", JSON.stringify({ main: p("main"), small: p("small") }));

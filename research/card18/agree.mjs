// card18: do the two programs agree, as the entry asks?  node research/card18/agree.mjs [seed]
// Within 4 points on "$50 or less"; within $6 or 6%, whichever is wider, on the middle result and the worst tenth.
import { cells, HOWS, POTS, WORLDS } from "./table.mjs";
const seed = process.argv[2] ?? "1", js = cells("js", "1", "3", seed), py = cells("py", "1", "3", seed);
let checked = 0;
const far = [], worst = { half: 0, middle: 0, tenth: 0 };
for (const rule of Object.keys(py)) for (const pot of POTS) for (const w of WORLDS) for (const h of HOWS) {
  const a = js[rule][pot][`${w}|${h}`], b = py[rule][pot][`${w}|${h}`];
  if (!a || !b) continue;
  checked++;
  worst.half = Math.max(worst.half, Math.abs(a.half - b.half));
  if (Math.abs(a.half - b.half) > 4) far.push(`${rule} ${pot} ${w} ${h}: $50 or less ${a.half} and ${b.half}`);
  for (const k of ["middle", "tenth"]) {
    const gap = Math.abs(a[k] - b[k]);
    worst[k] = Math.max(worst[k], gap);
    if (gap > Math.max(6, 0.06 * a[k])) far.push(`${rule} ${pot} ${w} ${h}: ${k} ${a[k]} and ${b[k]}`);
  }
}
console.log(checked, "cells compared; widest gaps", JSON.stringify(worst));
console.log(far.length ? `NOT within the entry's limits:\n${far.join("\n")}` : "all within the entry's limits");

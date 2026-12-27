// sig18 (register 2026-12-27-sig18-props-wide-gap-label): writes src/lib/sig18/props-gap-results.ts from one kept answer
// of GET /api/jobs?mode=bp-scoreboard (read by a person inside the database window). Only group Props' all-rows count
// and disagreement.bySize are copied; no figure is worked out here.
//   node scripts/sig18-props-gap.mjs <scoreboard.json>
import { readFileSync, writeFileSync } from "node:fs";

/** @param {any} board */
export function propsGapOf(board) {
  const g = board?.groups?.Props;
  if (board?.ok !== true || !g?.all || !g?.disagreement?.bySize) throw new Error("not a scoreboard answer with a Props group");
  const bands = Object.entries(g.disagreement.bySize).map(([key, v]) => {
    const m = /^([\d.]+)-([\d.]+)$/.exec(key);
    const b = /** @type {any} */ (v);
    if (!m) throw new Error(`unknown band ${key}`);
    return { from: Number(m[1]), to: Number(m[2]), n: b.n, days: b.days, brierOurs: b.brierOurs, brierPrice: b.brierPrice, gap: b.gap, t: b.t ?? null };
  });
  bands.sort((a, b) => a.from - b.from);
  if (bands.reduce((s, b) => s + b.n, 0) !== g.all.n) throw new Error("the bands do not add up to the scored rows");
  return { registerId: "2026-12-27-sig18-props-wide-gap-label", readAt: board.readAt, rows: g.all.n, days: g.all.days, brierOurs: g.all.brierOurs, brierPrice: g.all.brierPrice, t: g.all.t ?? null, bands };
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop() ?? "-") && process.argv[2]) {
  const r = propsGapOf(JSON.parse(readFileSync(process.argv[2], "utf8")));
  const out = `// Written by scripts/sig18-props-gap.mjs from one read of the registered Props scoreboard. Do not edit by hand.\nimport type { PropsGapResults } from "./props-gap.ts";\n\nexport const propsGapResults: PropsGapResults = ${JSON.stringify(r, null, 2)};\n`;
  writeFileSync(new URL("../src/lib/sig18/props-gap-results.ts", import.meta.url), out);
  console.log(`${r.rows} rows, ${r.bands.length} bands, read ${r.readAt}`);
}

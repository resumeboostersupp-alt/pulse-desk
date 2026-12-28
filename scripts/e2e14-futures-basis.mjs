// e2e14: what the Futures list showed, from the live check's own saved reports (this repository's Actions artifacts;
// the site is not asked anything). Prints one line per run, view and future: when, trade status, price, change text.
//   node scripts/e2e14-futures-basis.mjs <dir of <run>.json reports> > rows.tsv
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2];
for (const f of readdirSync(dir).filter((x) => x.endsWith(".json")).sort()) {
  let r;
  try {
    r = JSON.parse(readFileSync(join(dir, f), "utf8"));
  } catch {
    continue;
  }
  (r.loads ?? []).forEach((l, i) => {
    if (!/^futures\/(all|prices)$/.test(l.target ?? "")) return;
    for (const t of l.tables ?? []) {
      if (!(t.head ?? t.headers ?? t.columns ?? []).some?.((h) => /Vs prior close/.test(h)) && !JSON.stringify(t).includes("Vs prior close")) continue;
      for (const row of t.rows ?? []) {
        const id = String(row[0]).split(" ")[0];
        if (!id.endsWith("=F")) continue;
        console.log([f.replace(".json", ""), r.summary?.at ?? "", i, l.target, l.viewport, id, row[2], row[3], row[4]].map((x) => String(x).replace(/\s+/g, " ")).join("\t"));
      }
    }
  });
}

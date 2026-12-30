// cause6: the FDA decisions and first postings of trial results found beside the study's big one-day rises, for the stock
// pages: days, register numbers and names only. No price and no size of a rise is written.
//   node --experimental-strip-types scripts/cause6-page.mjs <events.json> <rows.json> <list dir>
import { readFileSync, writeFileSync } from "node:fs";
const [events, rows, dir] = process.argv.slice(2), read = (f) => JSON.parse(readFileSync(f, "utf8")), { found, events: ev } = read(events), { days } = read(`${dir}/board.json`), at = new Map(days.map((d, i) => [d, i]));
// a decision stands on its own session and on the session of the company's paper about it
const on = new Map(), put = (s, t, f) => { const k = `${s}|${t}`; on.set(k, new Map(on.get(k)).set(`${f.kind}|${f.id}|${f.day}`, f)); };
for (const f of found) put(f.s, f.t, f);
for (const e of ev) if (["new-drug", "new-use", "device-approved", "rejection"].includes(e.kind)) for (const f of e.items) put(e.s, e.t, f);
const short = (x) => { const w = x.replace(/ \((co)?packaged\)$/i, ""); return w.length <= 90 ? w : `${w.slice(0, 90).replace(/\s+\S*$/, "")}…`; }, out = {};
for (const r of read(rows).A.filter((x) => x.side === "rises").sort((p, q) => (p.s + p.day < q.s + q.day ? -1 : 1))) {
  const t = at.get(r.day), l = [...new Map([...(on.get(`${r.s}|${t - 1}`) ?? []), ...(on.get(`${r.s}|${t}`) ?? [])]).values()];
  if (l.length) (out[r.s] ??= {})[r.day] = l.map((f) => [f.kind, f.id, f.day, f.kind === "rejection" ? "" : short(f.what)]);
}
writeFileSync(new URL("../src/lib/cause/drug-days.ts", import.meta.url), `// cause6: made by scripts/cause6-page.mjs from the study of 2026-12-30 (2026-12-30-cause6-drug-and-device-news). A ticker, the day of
// a one-day rise of 15% or more over SPY, and each FDA decision or first posting of trial results of that day or the trading day
// before: kind, register number, the register's day, name. Sources: openFDA; ClinicalTrials.gov, read 2026-12-30. Read on the
// server only. No price is here.
import type { Kind } from "./drug-news.ts";
export const DRUG_DAYS: Readonly<Record<string, Readonly<Record<string, ReadonlyArray<readonly [kind: Kind, id: string, day: string, what: string]>>>>> = {
${Object.entries(out).map(([s, x]) => `  ${JSON.stringify(s)}: ${JSON.stringify(x)},`).join("\n")}
};
`);
console.log(Object.values(out).reduce((n, x) => n + Object.keys(x).length, 0), "rises of", Object.keys(out).length, "stocks");

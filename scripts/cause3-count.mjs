// cause3 (the companies' own words): how many news papers stand beside the days drawn by lot in cause1 and beside every big
// one-day move of the open years with its matched days, by subject and year, from the filing days already stored
// (/api/jobs?catalysts5=days on the right clock, and /api/jobs?rise=papers). No request, no price, nothing after a day.
//   node --max-old-space-size=2600 --experimental-strip-types scripts/cause3-count.mjs <list dir> <rise7 rows-main.jsonl> <days dir> <papers dir> <counts.json> <all-moves days file>
// The stored days hold one row a paper and subject, not the paper's number. So papers are counted between two bounds: a paper
// on two subjects is two rows; a session that also has results may hold one paper for both. /api/jobs?papers=dry counts exactly.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { pickLine } from "../src/lib/cause/units.ts";
import { draw } from "./cause1-picks.mjs";
import { daysOf } from "./rise2-events.mjs";

/** The subjects whose papers are read: agreement made or ended, a deal closed or control changed, other news. */
export const READ = ["agreement", "agreement-ended", "acquisition-done", "other-events"];
const SAID = { agreement: "1.01 agreement", "agreement-ended": "1.02 agreement ended", "acquisition-done": "2.01 or 5.01 deal closed, control changed", "other-events": "7.01 or 8.01 other news", earnings: "2.02 results", "exec-change": "5.02 chiefs", "unregistered-sale": "3.02 private share sale", "listing-notice": "3.01 listing notice", bankruptcy: "1.03 bankruptcy" };
const no = (d) => Math.round(Date.parse(`${d}T00:00:00Z`) / 86_400_000);
/** One stock-session: papers at least and at most. */
export function bounds(kinds) {
  const n = READ.map((k) => kinds.get(k) ?? 0), most = n.reduce((a, b) => a + b, 0), least = kinds.has("earnings") ? 0 : Math.max(...n);
  return { least, most };
}
async function main([dir, rowsFile, daysDir, papersDir, out, allFile]) {
  const by = new Map(), foreign = new Map(), put = (m, s, n, k) => { const id = `${s}|${n}`, x = m.get(id) ?? m.set(id, new Map()).get(id); x.set(k, (x.get(k) ?? 0) + 1); };
  const stored = new Map(), everyYear = {};
  for (const [s, x] of daysOf(daysDir)) { stored.set(s, x.ev.length ? Math.min(...x.ev.map((e) => e[0])) : Infinity); for (const [n, k] of x.ev) if (k in SAID) put(by, s, n, k); }
  for (const f of readdirSync(papersDir).filter((z) => /^papers-\d+\.json\.gz$/.test(z))) for (const x of JSON.parse(gunzipSync(readFileSync(`${papersDir}/${f}`)).toString("utf8")).symbols) for (const [n, k] of x.papers) if (k === "6-K") put(foreign, x.s, n, k);
  for (const [id, k] of by) { const y = new Date(Number(id.split("|")[1]) * 86_400_000).toISOString().slice(0, 4), b = bounds(k), z = (everyYear[y] ??= { least: 0, most: 0 }); z.least += b.least; z.most += b.most; }
  const res = { registerId: "2026-12-30-cause3-companies-own-words", note: "Counts of papers beside days. No price, nothing after a day. Papers are given as at least and at most (see the script's head).", subjectsRead: READ.map((k) => SAID[k]), allCompanies: everyYear, scopes: {} };
  for (const [scope, most] of [["drawn", (n) => n], ["all", () => Infinity]]) {
    const { b, picks } = await draw(dir, rowsFile, most), at = new Map(b.days.map((d, i) => [d, i])), seen = new Set(), sum = { least: 0, most: 0, foreign: 0 }, side = {};
    if (scope === "all") { writeFileSync(allFile, `${picks.map(pickLine).join("\n")}\n`); }
    const look = (name, s, a, t) => {
      const y = t.slice(0, 4), subj = new Map(); let news = false, results = false, six = false, any = false;
      const held = (stored.get(s) ?? Infinity) <= no(a);
      for (const d of [a, t]) {
        // a paper of a day without trading counts for the next session, as the study's own days do
        const i = at.get(d), from = no(b.days[i - 1]) + 1;
        for (let n = from; n <= no(d); n++) {
          const id = `${s}|${n}`, k = by.get(id), f = foreign.get(id);
          if (f) { six = true; if (!seen.has(`f${id}`)) { seen.add(`f${id}`); sum.foreign += f.get("6-K"); } }
          if (!k) continue;
          any = true; if (k.has("earnings")) results = true;
          for (const q of k.keys()) subj.set(q, 1);
          if (!READ.some((q) => k.has(q))) continue;
          news = true;
          if (!seen.has(id)) { seen.add(id); const x = bounds(k); sum.least += x.least; sum.most += x.most; }
        }
      }
      for (const key of [y, "all years"]) {
        const z = ((side[name] ??= {})[key] ??= { days: 0, listHeld: 0, withNews: 0, newsWithoutResults: 0, results: 0, noPaperAtAll: 0, foreign6K: 0, bySubject: {} });
        z.days++; if (held) z.listHeld++; if (news) z.withNews++; if (news && !results) z.newsWithoutResults++; if (results) z.results++; if (!any && !six) z.noPaperAtAll++; if (six) z.foreign6K++;
        for (const q of subj.keys()) z.bySubject[SAID[q]] = (z.bySubject[SAID[q]] ?? 0) + 1;
      }
    };
    for (const p of picks) {
      look(p.kind === "J" ? "jumps" : "falls", p.s, p.from, p.to);
      for (const s of p.like) look("like stocks", s, p.from, p.to);
      for (const [a, t] of p.ordinary) look("ordinary days", p.s, a, t);
    }
    res.scopes[scope] = { moves: picks.length, papersToRead: { least: sum.least, most: sum.most }, foreignPapersNotRead: sum.foreign, sides: side };
  }
  writeFileSync(out, `${JSON.stringify(res, null, 1)}\n`);
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main(process.argv.slice(2));

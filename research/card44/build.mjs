// card44: the two folds under the cards as a static page of made-up cards, for a browser without a network. Run card34's builder first:
//   node research/card34/build.mjs <folder>    then: node research/card44/build.mjs <folder>    (adds past.html)
// The server functions are stood in for by made-up rows, so the list, its filters and "Show older cards" can be used.
import { existsSync, writeFileSync } from "node:fs";
import { rolldown } from "rolldown";
const R = process.cwd(), S = process.argv[2], { fourOld, NOW, waiting } = await import(`${R}/src/lib/card44/made-up.ts`), { sumsOf } = await import(`${R}/src/lib/card44/record.ts`);
const cases = JSON.parse((await import("node:fs")).readFileSync(`${R}/research/card44/cases.json`, "utf8"));
const o = fourOld(), rows = [o.weather, o.coin, o.nba, o.hockey, ...Array.from({ length: 11 }, (_, i) => ({ ...o.hockey, id: `OLD-${i}`, firstAt: new Date(Date.parse(o.hockey.firstAt) - (i + 1) * 86400e3).toISOString() }))];
const s = sumsOf(cases["a long year, a little bad"]), sum = (x) => Object.values(x).reduce((a, b) => a + b, 0);
const said = { readOn: "2027-07-01", end: s.end, worstFall: s.worstFall, goneOn: s.goneOn, oneDollar: s.oneDollar, points: s.points, counted: s.counted, left: sum(s.left), parts: [{ name: "who wins, during the game", verdict: "did not pass", counted: s.counted, came: s.came, needed: s.needed }, { name: "long shots", verdict: "too few", counted: 0, came: null, needed: null }] };
const day = waiting().map((l) => (l.id === "hockey" ? { ...l, said } : l));
writeFileSync(`${S}/past.tsx`, `import { createRoot } from "react-dom/client";
import { PastCards } from "@/components/past-cards";
createRoot(document.getElementById("root")!).render(<main className="mx-auto max-w-5xl p-3"><PastCards /></main>);
`);
const FN = `const d=window.DATA,q=new URLSearchParams(location.search);const ny=(t)=>new Date(t).toLocaleDateString("en-CA",{timeZone:"America/New_York"});const of={hockey:/^(nhl|winner-live|total-live|spread)/,nba:/^nba/,coins:/^coin/,weather:/^wx/,lines:/^line/};
export const loadPastCards=async({data})=>{if(q.get("fail"))throw new Error("made-up");const key=(c)=>c.firstAt+c.id;let r=d.rows.filter((c)=>(!data.group||of[data.group].test(c.kind))&&(!data.day||ny(c.firstAt)===data.day));if(data.after)r=r.slice(r.findIndex((c)=>data.after.key.includes("|"+c.id+"|"))+1);return{now:d.now,rows:r.slice(0,10),more:r.length>10}};
export const loadCardRecord=async()=>q.get("day")?d.day:d.waiting;`;
const b = await rolldown({ logLevel: "silent", input: `${S}/past.tsx`, platform: "browser", transform: { define: { "process.env.NODE_ENV": '"production"', "import.meta.env": "({})" }, jsx: "react-jsx" }, plugins: [{ name: "made-up", resolveId(id) {
  if (id === "@tanstack/react-start") return "\0start";
  if (id.includes("past.functions")) return "\0fn";
  if (/\.server(\.ts)?$|\?raw$/.test(id)) return "\0empty";
  if (id.startsWith("react") && !id.startsWith(".")) return this.resolve(id, `${R}/src/x.ts`, { skipSelf: true });
  if (id.startsWith("@/")) for (const e of [".ts", ".tsx", ""]) if (existsSync(`${R}/src/${id.slice(2)}${e}`)) return `${R}/src/${id.slice(2)}${e}`;
}, load(id) { return id === "\0empty" ? "export default {}" : id === "\0fn" ? FN : id === "\0start" ? "export const useServerFn=f=>f;" : undefined; } }] });
await b.write({ file: `${S}/past.js`, format: "iife", codeSplitting: false });
writeFileSync(`${S}/past.html`, `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Made-up old cards</title><link rel="stylesheet" href="out.css"></head><body><div id="root"></div><script>window.DATA=${JSON.stringify({ rows, now: new Date(NOW).toISOString(), waiting: waiting(), day }).replace(/</g, "\\u003c")}</script><script src="past.js"></script></body></html>`);

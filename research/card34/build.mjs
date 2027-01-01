// card34: the page's own component in a static file of made-up cards, for a browser without a network.
//   node research/card34/build.mjs <folder>    then: node research/card34/measure.mjs <folder> <path of a headless Chromium> [name]
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { compile } from "@tailwindcss/node";
import { Scanner } from "@tailwindcss/oxide";
import { rolldown } from "rolldown";
const R = process.cwd(), S = process.argv[2], { MEASURE, NOW } = await import("./pages.mjs");
mkdirSync(S, { recursive: true });
writeFileSync(`${S}/entry.tsx`, `import { useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { BetCardsPart } from "@/components/bet-cards";
const w = window as any, q = new URLSearchParams(location.search), at = w.PAGES[q.get("p") ?? "full"];
function App() {
  const [s, set] = useState<any>({ view: q.get("first") ? { ...at.view, first: true } : at.view, now: w.NOW });
  w.STATE = s; w.setCards = (x: any) => flushSync(() => set((o: any) => ({ ...o, ...x })));
  return <main className="mx-auto max-w-5xl p-3"><BetCardsPart view={s.view} now={s.now} /></main>;
}
createRoot(document.getElementById("root")!).render(<App />);
`);
const START = "const never=()=>new Promise(()=>{});const chain=()=>Object.assign(never,{middleware:chain,inputValidator:chain,validator:chain,handler:chain});export const createServerFn=chain;export const createMiddleware=()=>({server:()=>({}),client:()=>({})});export const useServerFn=f=>f;export const createIsomorphicFn=()=>({server:()=>({client:f=>f}),client:f=>f});";
const b = await rolldown({ logLevel: "silent", input: `${S}/entry.tsx`, platform: "browser", transform: { define: { "process.env.NODE_ENV": '"production"', "import.meta.env": "({})" }, jsx: "react-jsx" }, plugins: [{ name: "made-up", resolveId(id) {
  if (id === "@tanstack/react-start") return "\0start";
  if (/\.server(\.ts)?$|\?raw$/.test(id)) return "\0empty";
  if (id.includes("cards.functions")) return "\0fn";
  if (id.startsWith("react") && !id.startsWith(".")) return this.resolve(id, `${R}/src/x.ts`, { skipSelf: true });
  if (id.startsWith("@/")) for (const e of [".ts", ".tsx", ""]) if (existsSync(`${R}/src/${id.slice(2)}${e}`)) return `${R}/src/${id.slice(2)}${e}`;
}, load(id) { return id === "\0empty" ? "export default {}" : id === "\0fn" ? "export const loadBetCards=()=>new Promise(()=>{});" : id === "\0start" ? START : undefined; } }] });
await b.write({ file: `${S}/out.js`, format: "iife", codeSplitting: false });
const c = await compile(readFileSync(`${R}/src/styles.css`, "utf8"), { base: `${R}/src`, onDependency() {} });
writeFileSync(`${S}/out.css`, c.build(new Scanner({ sources: [{ base: `${R}/src/components`, pattern: "**/*.tsx", negated: false }] }).scan()).replaceAll("font-display: optional", "font-display: block"));
cpSync(`${R}/src/assets/fonts`, `${S}/assets/fonts`, { recursive: true });
writeFileSync(`${S}/index.html`, `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Made-up cards</title><link rel="stylesheet" href="out.css"></head><body><div id="root"></div><script>window.NOW=${NOW};window.PAGES=${JSON.stringify(MEASURE).replace(/</g, "\\u003c")}</script><script src="out.js"></script></body></html>`);

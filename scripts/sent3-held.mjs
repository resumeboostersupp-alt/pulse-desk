// sent3: what the stored headlines hold, from the 900 labelled pairs of the first lot, each heap weighted back to its size
// (register 2026-12-31-sent3-who-says-what-and-why, "alsoReported"). The lot, the pool and the labels lie outside the
// repository; what is written holds counts and outlet names only.
//   node scripts/sent3-held.mjs <pool.json> <lot.json> <labels folder>
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const [poolFile, lotFile, dir] = process.argv.slice(2);
if (!dir) throw new Error("say the pool, the lot and the labels folder");
const pool = JSON.parse(readFileSync(poolFile, "utf8")), lot = JSON.parse(readFileSync(lotFile, "utf8"));
const kind = (p) => (p.cls === "equity" ? "stock" : p.cls === "crypto" ? "coin" : "other"), heap = (p) => `${kind(p)}|${p.net ? "net" : "rest"}`;
const label = new Map(readdirSync(dir).filter((f) => /^(learn|sealed)-.*\.lab$/.test(f)).flatMap((f) => readFileSync(`${dir}/${f}`, "utf8").split("\n").filter(Boolean)).map((l) => { const x = l.split("|").map((s) => s.trim()); return [Number(x[0]), x]; }));
const count = (list, by) => list.reduce((m, p) => m.set(by(p), (m.get(by(p)) ?? 0) + 1), new Map());
const size = count(pool, heap), drawn = count(lot, heap), weight = (p) => size.get(heap(p)) / drawn.get(heap(p));
const what = (p) => { const [, holds, speaker] = label.get(p.n); return holds === "view" ? (speaker === "company" ? "company about itself" : "outside view") : holds === "fact" ? "fact" : holds === "other" ? "about something else" : "not sure"; };
const shares = (list) => { const out = {}; let sum = 0; for (const p of list) { const w = weight(p); sum += w; out[what(p)] = (out[what(p)] ?? 0) + w; } return { labelled: list.length, in100: Object.fromEntries(Object.entries(out).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, Math.round((v / sum) * 1000) / 10])) }; };
const outlets = [...count(lot, (p) => p.outlet)].filter(([, n]) => n >= 20).sort((a, b) => b[1] - a[1]).map(([o]) => o);
const views = lot.filter((p) => what(p) === "outside view"), tally = (i) => Object.fromEntries([...count(views, (p) => label.get(p.n)[i])].sort((a, b) => b[1] - a[1]));
const out = { registerId: "2026-12-31-sent3-who-says-what-and-why", readOn: "2026-12-31", labelledBy: "a separate AI reader per batch, not a person", frame: "269 assets, 37 days, at most the newest 60 stories of one asset", pairs: pool.length, labelled: lot.length, all: shares(lot), byKind: Object.fromEntries(["stock", "coin", "other"].map((k) => [k, { pairs: pool.filter((p) => kind(p) === k).length, ...shares(lot.filter((p) => kind(p) === k)) }])), byOutlet: Object.fromEntries(outlets.map((o) => [o, shares(lot.filter((p) => p.outlet === o))])), outsideViews: { labelled: views.length, speaker: tally(2), direction: tally(3), reason: tally(4), span: tally(5), sure: tally(6) } };
writeFileSync(fileURLToPath(new URL("../research/sent/round3-held.json", import.meta.url)), `${JSON.stringify(out, null, 1)}\n`);
console.log(JSON.stringify(out));

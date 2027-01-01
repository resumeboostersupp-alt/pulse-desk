// sent7: how often the rule for what a piece is on, and the site's own tone rules, are right on 200 titles labelled before
// either was run (register 2027-01-01-sent7-what-professionals-say, "bar"). The titles and labels lie outside the repository; only counts are written.
// usage: node --experimental-strip-types scripts/sent7-judge.mjs <folder> [--learn] [--write]
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { SENT7_ID } from "../src/lib/sent7/pieces.ts";
import { topicOf, toneOf } from "../src/lib/sent7/words.server.ts";

const [dir, ...flags] = process.argv.slice(2), learn = flags.includes("--learn");
const rows = JSON.parse(readFileSync(join(dir, learn ? "learn.json" : "judged.json"), "utf8"));
const labels = (f) => new Map(readFileSync(join(dir, f), "utf8").trim().split("\n").map((l) => l.split("\t")).map(([n, topic, tone]) => [Number(n), { topic, tone }]));
const low = (k, n) => { if (!n) return null; const z = 1.645, p = k / n, d = 1 + (z * z) / n; return (p + (z * z) / (2 * n) - z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d; };
const verdict = (hits) => { const n = hits.length, right = hits.filter(Boolean).length, l = low(right, n); return { n, right, low: l == null ? null : Math.round(l * 1000) / 1000, passed: n >= 20 && right / n >= 0.8 && l >= 0.7 }; };
const a = labels(learn ? "a-learn.tsv" : "a-judged.tsv"), xs = rows.map((r, i) => ({ src: r.src, title: r.title, label: a.get(i + 1), topic: topicOf(r.title), tone: toneOf(r.title) }));
if (learn) { for (const x of xs) if (x.topic !== x.label.topic) console.log(x.topic, "|", x.label.topic, "|", x.title); }
const TOPICS = ["rates", "economy", "banks", "money", "other"], SOURCES = [...new Set(xs.map((x) => x.src))].sort();
const count = (f) => xs.filter(f).length;
const out = { registerId: SENT7_ID, judged: xs.length, labelledBy: "an AI reader, not a person", bySource: Object.fromEntries(SOURCES.map((s) => [s, count((x) => x.src === s)])),
  labelled: { topics: Object.fromEntries(TOPICS.map((t) => [t, count((x) => x.label.topic === t)])), cautious: count((x) => x.label.tone === "cautious"), hopeful: count((x) => x.label.tone === "hopeful") },
  topics: Object.fromEntries(TOPICS.map((t) => [t, verdict(xs.filter((x) => x.topic === t).map((x) => x.label.topic === t))])),
  tone: Object.fromEntries(["all", ...SOURCES].map((s) => [s, verdict(xs.filter((x) => x.tone !== "neither" && (s === "all" || x.src === s)).map((x) => x.tone === x.label.tone))])) };
if (!learn) {
  const b = labels("b-judged.tsv");
  out.agreement = { topic: [...a].filter(([n, l]) => b.get(n).topic === l.topic).length, tone: [...a].filter(([n, l]) => b.get(n).tone === l.tone).length };
  out.labelsSha256 = createHash("sha256").update(readFileSync(join(dir, "a-judged.tsv"))).digest("hex");
}
console.log(JSON.stringify(out, null, 1));
if (flags.includes("--write") && !learn) writeFileSync(new URL("../src/lib/sent7/judged-results.ts", import.meta.url), `// Written by scripts/sent7-judge.mjs. Register: ${SENT7_ID}. Counts only; the titles are not kept.\nexport const sent7Judged = ${JSON.stringify(out, null, 1)} as const;\n`);

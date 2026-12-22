// sentiment7 (register 2026-12-22-sentiment7-no-lean-and-v3 rule 3): draws the fresh relevance corpus from stored
// asset-view reads. Pure apart from the files it is handed; no network, no database.
//   node scripts/sentiment7-corpus-draw.mjs --out <draw.json> --exclude research/sentiment6/corpus.json <read dir> ...
// Each read dir holds m-<SYMBOL>.json answers of /api/sentiment3?symbol=..&kind=futures|fx, and (amendment
// 2026-12-22-sentiment7-corpus-pool-widened) c-<SYMBOL>.json answers of /api/sentiment3?part=corpus&symbol=.., which
// carry no rules fields at all. The rules fields of each asset-view item (level, levelWhy, stance, cues, counted) are
// DROPPED here, so the labeller never sees them.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2);
const opt = (k) => (args.includes(k) ? args[args.indexOf(k) + 1] : null);
const out = opt("--out");
const exclude = opt("--exclude");
const dirs = args.filter((a, i) => !a.startsWith("--") && !["--out", "--exclude"].includes(args[i - 1]));
const sha = (s) => createHash("sha256").update(s).digest("hex");

export const DRAW = Object.freeze({ salt: "sentiment7", holdoutSalt: "sentiment7-holdout", first: 20, step: 4, target: 600 });

/** One item per (asset, url) from every read, the first read's copy kept; urls in the excluded corpus left out. */
export function poolOf(reads, excluded) {
  const pool = new Map();
  for (const { read, asset, cls, items } of reads) {
    for (const it of items) {
      if (!it?.url || excluded.has(it.url)) continue;
      const k = `${asset}|${it.url}`;
      if (!pool.has(k)) pool.set(k, { asset, cls, title: String(it.title ?? ""), outlet: String(it.outlet ?? ""), at: String(it.at ?? ""), url: it.url, read });
    }
  }
  return [...pool.values()];
}

/** Per asset by sha256(salt|asset|url): the first 20, then rounds of 4 more per asset until 600 or the pool is used. */
export function draw(pool) {
  const by = new Map();
  for (const p of pool) {
    if (!by.has(p.asset)) by.set(p.asset, []);
    by.get(p.asset).push({ ...p, h: sha(`${DRAW.salt}|${p.asset}|${p.url}`) });
  }
  for (const xs of by.values()) xs.sort((a, b) => (a.h < b.h ? -1 : a.h > b.h ? 1 : 0));
  let take = DRAW.first;
  const pick = () => [...by.values()].flatMap((xs) => xs.slice(0, take));
  let got = pick();
  while (got.length < DRAW.target && [...by.values()].some((xs) => xs.length > take)) {
    take += DRAW.step;
    got = pick();
  }
  return got.map(({ h, ...r }) => ({ ...r, split: Number.parseInt(sha(`${DRAW.holdoutSalt}|${r.url}`).slice(0, 8), 16) % 3 === 0 ? "holdout" : "train" })).sort((a, b) => (a.asset === b.asset ? (a.url < b.url ? -1 : 1) : a.asset < b.asset ? -1 : 1)).map((r, n) => ({ n, ...r }));
}

if (out) {
  const excluded = new Set(exclude ? JSON.parse(readFileSync(exclude, "utf8")).rows.map((r) => r.url) : []);
  const reads = [];
  for (const d of dirs) {
    for (const f of readdirSync(d).filter((x) => /^(?:m|f|x|c)-.*\.json$/.test(x))) {
      let j;
      try {
        j = JSON.parse(readFileSync(join(d, f), "utf8"));
      } catch {
        continue;
      }
      const c = j?.corpus;
      if (c?.items) {
        reads.push({ read: d.split("/").slice(-2).join("/"), asset: c.row, cls: c.cls, items: c.items });
        continue;
      }
      const v = j?.view;
      if (!v?.media?.all) continue;
      reads.push({ read: d.split("/").slice(-2).join("/"), asset: v.symbol, cls: v.cls, items: v.media.all });
    }
  }
  const pool = poolOf(reads, excluded);
  const rows = draw(pool);
  writeFileSync(out, JSON.stringify({ pool: pool.length, assets: new Set(pool.map((p) => p.asset)).size, rows }, null, 1));
  console.log(`pool ${pool.length} items over ${new Set(pool.map((p) => p.asset)).size} assets; drew ${rows.length} (${rows.filter((r) => r.split === "holdout").length} held out)`);
}

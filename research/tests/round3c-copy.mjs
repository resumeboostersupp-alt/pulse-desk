// tests3-c: a scratch copy of the code with a few named lines changed, so a published history script can be run as it was
// and with its price lines read on prices as they traded. Nothing in the repository is changed, and the kept charts are
// only linked: folders a script writes to are made new. Used by the round3c programs.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { patched, splitsOf } from "./round2-traded-band.mjs";

export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

/** Dated splits per stock from the price store's files, up to the last saved day. */
export function factorFile(parts, scratch) {
  const file = `${scratch}/factors.json`;
  if (!existsSync(file)) {
    const all = {};
    for (const f of readdirSync(parts).filter((x) => /^c5-\d+\.json\.gz$/.test(x)).sort()) Object.assign(all, splitsOf(JSON.parse(gunzipSync(readFileSync(`${parts}/${f}`)).toString("utf8")).symbols));
    writeFileSync(file, JSON.stringify(all));
  }
  return file;
}

/** src, scripts and the register copied to `dir`; `edits` made there; `links`: names in the kept cache to link, folders file by file. */
export function codeCopy(dir, edits = [], cache = null, links = null) {
  rmSync(dir, { recursive: true, force: true });
  for (const d of ["src", "scripts"]) cpSync(`${REPO}/${d}`, `${dir}/${d}`, { recursive: true });
  mkdirSync(`${dir}/research`, { recursive: true });
  for (const f of ["register.json"]) cpSync(`${REPO}/research/${f}`, `${dir}/research/${f}`);
  if (cache) for (const f of readdirSync(cache)) {
    if (links && !links.test(f)) continue;
    const from = `${cache}/${f}`, to = `${dir}/data/cache/${f}`;
    mkdirSync(`${dir}/data/cache`, { recursive: true });
    if (!statSync(from).isDirectory()) { symlinkSync(from, to); continue; }
    mkdirSync(to); // never the kept folder itself: a script may write into it
    for (const g of readdirSync(from)) if (!/register-hash|\.log$/.test(g)) symlinkSync(`${from}/${g}`, `${to}/${g}`);
  }
  patched(dir, edits);
  return dir;
}

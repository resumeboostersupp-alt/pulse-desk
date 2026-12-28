#!/usr/bin/env node
// weak46 (2026-12-28): a fingerprint of the code behind our own Weather and Props chances, so that it cannot change
// without its version (src/lib/weak46/ours-version.ts). It reads the source as written: every function and constant the
// chance is worked out with, followed through the files it is imported from. Comments, spacing and quote marks do not
// count; anything else does, a tidy-up included, because no one can tell by eye that a tidy-up changed nothing.
//
//   node scripts/weak46-formula.mjs                      what has changed since the versions now in use
//   node scripts/weak46-formula.mjs Weather wx-ours-v2   adds a version to research/weak46/formulas.json
// A new version also needs its line in ours-version.ts and a register entry that names it with its hash.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

export const ROOT = fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "");
export const STORE = "research/weak46/formulas.json";

/**
 * Where each chance is worked out. `inner`: statements inside one function, by the names they declare; `loop`: the loop
 * holding this text; `given`: what those statements are handed (data, not formula). `roots`: declarations of a file.
 * `stop`: not followed, and why. `places`: lists whose present rows may not change, though rows may be added.
 */
export const FORMULAS = {
  Weather: {
    inner: { file: "src/lib/weather.functions.ts", in: "readCity", names: ["misses", "shift", "values", "ensemble", "center", "strike", "oursRaw", "ours"], given: ["missesRead", "members", "day", "m"] },
    roots: ["src/lib/weather.functions.ts#modelsByDay", "src/lib/weather.functions.ts#stationMisses"],
    stop: {
      "src/lib/weather.functions.ts#json": "the request itself",
      "src/lib/market.functions.ts#stationHistory": "the station's official readings: data, and every row names their source (correctionDays)",
      "src/lib/bp11/correction.ts#correctionDaysOf": "a note kept beside the correction",
      "src/lib/bp11/correction.ts#voicesOf": "read by two shadow versions only",
    },
    places: ["src/lib/weather.functions.ts#CITIES", "src/lib/src7/params.ts#MORE_CITIES"],
  },
  Props: {
    inner: { file: "src/lib/props.functions.ts", in: "readProps", names: ["chanceOf", "log", "history"], loop: "byPid.set(", given: ["byPid", "pidsByName", "nflSeason", "prop", "event", "stat", "spellings"] },
    roots: ["src/lib/props.functions.ts#spellings"],
    stop: { "src/lib/props-results.ts#propsResults": "a results file; its correction is taken by value below" },
    places: [],
    /** The correction the chance is passed through: a and b, as numbers. */
    value: async (root) => ["src/lib/props-results.ts#propsResults.calibration", JSON.stringify((await import(join(root, "src/lib/props-results.ts"))).propsResults.calibration)],
  },
};

const sha = (s, n = 16) => createHash("sha256").update(s).digest("hex").slice(0, n);

/** The code of a node as its words, without comments, spacing, quote style or trailing commas. */
export function wordsOf(node, sf) {
  const out = [];
  const walk = (n) => {
    if (n.kind >= ts.SyntaxKind.FirstJSDocNode && n.kind <= ts.SyntaxKind.LastJSDocNode) return;
    if (ts.isStringLiteral(n)) return void out.push(JSON.stringify(n.text));
    const kids = n.getChildren(sf);
    if (kids.length) kids.forEach(walk);
    else if (n.getWidth(sf)) out.push(n.getText(sf));
  };
  walk(node);
  return out.filter((w, i) => !(w === "," && [")", "]", "}"].includes(out[i + 1])) && w !== ";").join(" ");
}

function reader(root) {
  const files = new Map();
  return (file) => {
    if (files.has(file)) return files.get(file);
    const sf = ts.createSourceFile(file, readFileSync(join(root, file), "utf8"), ts.ScriptTarget.Latest, true);
    const own = new Map(), imported = new Map();
    const at = (spec) => {
      const base = spec.startsWith("@/") ? `src/${spec.slice(2)}` : spec.startsWith(".") ? join(dirname(file), spec) : null;
      return base && ([base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find((p) => /\.\w+$/.test(p) && existsSync(join(root, p))) ?? null);
    };
    for (const s of sf.statements) {
      if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) if (ts.isIdentifier(d.name)) own.set(d.name.text, d);
      if ((ts.isFunctionDeclaration(s) || ts.isClassDeclaration(s) || ts.isEnumDeclaration(s)) && s.name) own.set(s.name.text, s);
      const named = ts.isImportDeclaration(s) && !s.importClause?.isTypeOnly ? s.importClause?.namedBindings : ts.isExportDeclaration(s) && s.moduleSpecifier ? s.exportClause : null;
      const from = named && at(s.moduleSpecifier.text);
      if (from && (ts.isNamedImports(named) || ts.isNamedExports(named))) for (const e of named.elements) if (!e.isTypeOnly) imported.set(e.name.text, [from, (e.propertyName ?? e.name).text]);
    }
    const got = { sf, own, imported };
    files.set(file, got);
    return got;
  };
}

/** Names a node reads as values: not types, not property names, not what it declares itself. */
function namesIn(node) {
  const used = new Set(), declared = new Set();
  const declare = (n) => (ts.isIdentifier(n) ? declared.add(n.text) : n.elements?.forEach((e) => e.name && declare(e.name)));
  const walk = (n) => {
    if (ts.isTypeNode(n)) return;
    if ((ts.isVariableDeclaration(n) || ts.isParameter(n)) && n !== node) declare(n.name);
    if (ts.isIdentifier(n)) {
      const p = n.parent;
      const label = (ts.isPropertyAccessExpression(p) && p.name === n) || (ts.isPropertyAssignment(p) && p.name === n) || (ts.isBindingElement(p) && p.propertyName === n);
      if (!label) used.add(n.text);
    }
    n.forEachChild(walk);
  };
  walk(node);
  return [...used].filter((x) => !declared.has(x));
}

const GLOBALS = new Set(["Math", "Number", "Object", "Map", "Set", "Array", "String", "Promise", "Infinity", "undefined", "encodeURIComponent", "JSON", "Date"]);

/** { units: { "file#name": hash }, places, hash } of one formula, from the source under `root`. */
export async function fingerprint(group, root = ROOT) {
  const spec = FORMULAS[group], load = reader(root), units = {};
  const visit = (file, name) => {
    const id = `${file}#${name}`;
    if (id in units || id in spec.stop) return;
    const f = load(file), node = f.own.get(name);
    if (!node) {
      const from = f.imported.get(name);
      if (from) return visit(...from);
      throw new Error(`${id} was not found: name the code that took its place in scripts/weak46-formula.mjs`);
    }
    units[id] = sha(wordsOf(node, f.sf));
    follow(file, node, name);
  };
  const follow = (file, node, self) => {
    const f = load(file);
    for (const n of namesIn(node)) if (n !== self && (f.own.has(n) || f.imported.has(n))) visit(file, n);
  };

  const { file, in: fn, names, given, loop } = spec.inner, f = load(file), host = f.own.get(fn);
  if (!host) throw new Error(`${file}#${fn} was not found`);
  const found = new Map();
  const seek = (n) => {
    if (ts.isVariableDeclaration(n)) {
      const says = ts.isIdentifier(n.name) ? [n.name.text] : n.name.elements.flatMap((e) => (e.name && ts.isIdentifier(e.name) ? [e.name.text] : []));
      const mine = says.find((x) => names.includes(x));
      if (mine && !found.has(mine)) found.set(mine, { node: n, says });
    }
    if (loop && ts.isForOfStatement(n) && !found.has("loop") && n.getText(f.sf).includes(loop)) found.set("loop", { node: n, says: [] });
    n.forEachChild(seek);
  };
  seek(host);
  const all = new Set([...found.values()].flatMap((x) => x.says).concat(given));
  for (const name of [...names, ...(loop ? ["loop"] : [])]) {
    const at = found.get(name);
    if (!at) throw new Error(`${file}#${fn}: "${name}" was not found: name the code that took its place in scripts/weak46-formula.mjs`);
    units[`${file}#${fn}.${name}`] = sha(wordsOf(at.node, f.sf));
    // A new input to the chance must be named here, so nothing enters it unseen.
    for (const n of namesIn(at.node)) if (!all.has(n) && !GLOBALS.has(n) && !f.own.has(n) && !f.imported.has(n)) throw new Error(`${file}#${fn}.${name} now reads "${n}": add it to names (formula) or given (data) in scripts/weak46-formula.mjs`);
    follow(file, at.node, null);
  }
  for (const r of spec.roots) visit(...r.split("#"));
  if (spec.value) {
    const [id, text] = await spec.value(root);
    units[id] = sha(text);
  }
  const places = spec.places.flatMap((r) => {
    const [pf, pn] = r.split("#"), p = load(pf), list = p.own.get(pn)?.initializer;
    const rows = list && (ts.isAsExpression(list) || ts.isSatisfiesExpression(list) ? list.expression : list);
    if (!rows || !ts.isArrayLiteralExpression(rows)) throw new Error(`${r} is not a plain list any more`);
    return rows.elements.map((e) => wordsOf(e, p.sf));
  });
  const sorted = Object.fromEntries(Object.entries(units).sort(([a], [b]) => (a < b ? -1 : 1)));
  return { hash: sha(JSON.stringify(sorted)), units: sorted, places };
}

/** What differs between a kept version and the code now; empty when nothing does. A place that was added is no difference. */
export function changes(kept, now) {
  const ids = [...new Set([...Object.keys(kept.units), ...Object.keys(now.units)])];
  return [
    ...ids.filter((id) => kept.units[id] !== now.units[id]).map((id) => `${id} ${!(id in now.units) ? "is gone" : !(id in kept.units) ? "is new" : "changed"}`),
    ...kept.places.filter((p) => !now.places.includes(p)).map((p) => `the place ${p} changed or is gone`),
  ];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const store = existsSync(join(ROOT, STORE)) ? JSON.parse(readFileSync(join(ROOT, STORE), "utf8")) : {};
  const [group, version] = process.argv.slice(2);
  if (group) {
    if (!FORMULAS[group] || !/^[a-z]+-ours-v\d+$/.test(version ?? "")) throw new Error("give a group (Weather or Props) and a version such as wx-ours-v2");
    if (store[version]) throw new Error(`${version} is kept already: a version is never written again`);
    store[version] = { group, ...(await fingerprint(group)) };
    writeFileSync(join(ROOT, STORE), `${JSON.stringify(store, null, 1)}\n`);
    console.log(version, store[version].hash);
  } else {
    for (const g of Object.keys(FORMULAS)) {
      const [name, kept] = Object.entries(store).filter(([, v]) => v.group === g).at(-1) ?? [];
      const diff = kept ? changes(kept, await fingerprint(g)) : ["no version kept"];
      console.log(`${g}: ${name ?? "–"} ${diff.length ? `\n  ${diff.join("\n  ")}` : "unchanged"}`);
    }
  }
}

// e2e14: which code turns an outside answer into the figures a kept copy holds, read from the source with the TypeScript
// parser, so a test can say "this parser changed and its version did not" (parser-versions.test.ts). Node only (reads
// files); never imported by the site.
//
// A kept copy is found where its spec is written: an object with a `key` (loadFeed, runReader) or, for runSections, an
// `id` beside a `host` and a `read`. Its parser is that object's `read`, `parse` and `checks`, with every constant,
// function and class they reach, in the same file or an imported one, however deep. Left out, because a change there does
// not change what a kept figure means: the machinery (INFRA), types, comments, spacing, and the spec's own times, names
// and limits. The print is a hash of that code.
import ts from "typescript";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { STORE_PARSERS } from "./parser-stores.ts";

/** How a request is made, spaced, counted and stored: never what an answer is read as. */
const INFRA = /(^|\/)(feed-cache\.server|feed-store\.server|polite-fetch|net-meter|db|read-clock|feed-classes|build-id|stored-answer\.server|parser-versions|own-market-feeds|outside\/safe-fetch|source-keys(\.server)?|parser-reread\.server|site-terms|outside\/env-(alias|key)|ingest\/(reader|quota(\.server)?|refused-hosts|door(\.server)?))\.ts$/;
const PARSER_PROPS = new Set(["read", "parse", "checks"]);

type Mod = { file: string; sf: ts.SourceFile; tops: Map<string, ts.Node>; imports: Map<string, { file: string; name: string }>; stars: Map<string, string>; reexports: Map<string, { file: string; name: string }> };
export type ParserSite = { key: string; file: string; line: number; print: string; /** The files its code is in. */ files: string[] };

export class ParserScan {
  root: string;
  #mods = new Map<string, Mod | null>();
  #printer = ts.createPrinter({ removeComments: true });
  constructor(root: string) {
    this.root = root;
  }

  #resolve(from: string, spec: string): string | null {
    const base = spec.startsWith("@/") ? join(this.root, "src", spec.slice(2)) : spec.startsWith(".") ? join(dirname(from), spec) : null;
    if (!base) return null;
    for (const p of [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts")]) if (/\.tsx?$/.test(p) && existsSync(p)) return p;
    return null;
  }

  mod(file: string): Mod | null {
    const had = this.#mods.get(file);
    if (had !== undefined) return had;
    const sf = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const m: Mod = { file, sf, tops: new Map(), imports: new Map(), stars: new Map(), reexports: new Map() };
    this.#mods.set(file, m);
    for (const s of sf.statements) {
      if (ts.isImportDeclaration(s) && ts.isStringLiteral(s.moduleSpecifier) && !s.importClause?.isTypeOnly) {
        const to = this.#resolve(file, s.moduleSpecifier.text);
        const b = s.importClause?.namedBindings;
        if (!to || !b) continue;
        if (ts.isNamespaceImport(b)) m.stars.set(b.name.text, to);
        else for (const e of b.elements) if (!e.isTypeOnly) m.imports.set(e.name.text, { file: to, name: (e.propertyName ?? e.name).text });
      } else if (ts.isExportDeclaration(s) && s.moduleSpecifier && ts.isStringLiteral(s.moduleSpecifier) && s.exportClause && ts.isNamedExports(s.exportClause)) {
        const to = this.#resolve(file, s.moduleSpecifier.text);
        if (to) for (const e of s.exportClause.elements) m.reexports.set(e.name.text, { file: to, name: (e.propertyName ?? e.name).text });
      } else if (ts.isVariableStatement(s)) {
        for (const d of s.declarationList.declarations) for (const name of bound(d.name)) m.tops.set(name, d);
      } else if ((ts.isFunctionDeclaration(s) || ts.isClassDeclaration(s) || ts.isEnumDeclaration(s)) && s.name) m.tops.set(s.name.text, s);
    }
    return m;
  }

  /** The value of a string constant, following imports; a template's fixed start for a per-symbol key ("feed:coin-tape:"). */
  #text(m: Mod, e: ts.Expression, scope: ts.Node | null, depth = 0): string | null {
    if (ts.isStringLiteralLike(e)) return e.text;
    if (ts.isAsExpression(e) || ts.isParenthesizedExpression(e)) return this.#text(m, e.expression, scope, depth);
    if (ts.isTemplateExpression(e)) {
      let out = e.head.text;
      for (const s of e.templateSpans) {
        const v = this.#text(m, s.expression, scope, depth + 1);
        if (v == null) return out || null;
        out += v + s.literal.text;
      }
      return out;
    }
    if (ts.isPropertyAccessExpression(e) && ts.isIdentifier(e.expression) && depth < 6) {
      const at = this.#find(m, e.expression.text);
      const init = at && ts.isVariableDeclaration(at.node) ? at.node.initializer : undefined;
      const obj = init && ts.isAsExpression(init) ? init.expression : init;
      const p = obj && ts.isObjectLiteralExpression(obj) ? obj.properties.find((x) => x.name && ts.isIdentifier(x.name) && x.name.text === e.name.text) : undefined;
      return at && p && ts.isPropertyAssignment(p) ? this.#text(at.mod, p.initializer, null, depth + 1) : null;
    }
    if (ts.isIdentifier(e) && depth < 6) {
      const local = scope ? localOf(scope, e.text) : null;
      if (local && ts.isVariableDeclaration(local) && local.initializer) return this.#text(m, local.initializer, scope, depth + 1);
      const at = this.#find(m, e.text);
      if (at && ts.isVariableDeclaration(at.node) && at.node.initializer) return this.#text(at.mod, at.node.initializer, null, depth + 1);
    }
    return null;
  }

  #find(m: Mod, name: string, hops = 0): { mod: Mod; node: ts.Node } | null {
    const own = m.tops.get(name);
    if (own) return { mod: m, node: own };
    const to = m.imports.get(name) ?? m.reexports.get(name);
    const next = to && hops < 6 ? this.mod(to.file) : null;
    return next && to ? this.#find(next, to.name, hops + 1) : null;
  }

  /** The hash of `roots` and everything they reach. */
  #print(m: Mod, roots: ts.Node[], scope: ts.Node | null): { print: string; files: string[] } {
    const seen = new Map<ts.Node, string>();
    const files = new Set<string>();
    const queue: Array<{ mod: Mod; node: ts.Node; scope: ts.Node | null }> = roots.map((node) => ({ mod: m, node, scope }));
    const add = (hit: { mod: Mod; node: ts.Node } | null, sc: ts.Node | null = null) => {
      if (hit && !seen.has(hit.node) && !INFRA.test(hit.mod.file)) queue.push({ ...hit, scope: sc });
    };
    while (queue.length) {
      const { mod, node, scope: sc } = queue.shift()!;
      if (seen.has(node)) continue;
      files.add(relative(this.root, mod.file));
      seen.set(node, this.#clean(mod, node));
      const dynamic: Mod[] = [];
      const names: string[] = [];
      const visit = (n: ts.Node): void => {
        if (ts.isTypeNode(n) || ts.isTypeAliasDeclaration(n) || ts.isInterfaceDeclaration(n)) return;
        if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword && n.arguments[0] && ts.isStringLiteralLike(n.arguments[0])) {
          const to = this.#resolve(mod.file, n.arguments[0].text);
          const d = to ? this.mod(to) : null;
          if (d) dynamic.push(d);
        }
        if (ts.isPropertyAccessExpression(n)) {
          const star = ts.isIdentifier(n.expression) ? mod.stars.get(n.expression.text) : undefined;
          const s = star ? this.mod(star) : null;
          if (s) add(this.#find(s, n.name.text));
          // `deps.claims(now)`: the reader the site runs is the one in the file's REAL.
          const real = ts.isIdentifier(n.expression) && n.expression.text === "deps" ? mod.tops.get("REAL") : undefined;
          const init = real && ts.isVariableDeclaration(real) && real.initializer && ts.isObjectLiteralExpression(real.initializer) ? real.initializer.properties.find((p) => p.name && ts.isIdentifier(p.name) && p.name.text === n.name.text) : undefined;
          if (init) add({ mod, node: init });
          names.push(n.name.text);
          visit(n.expression);
          return;
        }
        if (ts.isIdentifier(n)) {
          names.push(n.text);
          const isName = n.parent && (ts.isPropertyAssignment(n.parent) || ts.isPropertySignature(n.parent)) && n.parent.name === n;
          if (!isName) {
            const local = sc ? localOf(sc, n.text) : null;
            if (local && !contains(node, local)) add({ mod, node: local }, sc);
            else if (!local) add(this.#find(mod, n.text));
          }
        }
        ts.forEachChild(n, visit);
      };
      visit(node);
      for (const d of dynamic) for (const name of new Set(names)) if (d.tops.has(name) || d.reexports.has(name)) add(this.#find(d, name));
    }
    const text = [...new Set(seen.values())].sort().join("\n");
    return { print: createHash("sha256").update(text).digest("hex").slice(0, 10), files: [...files].sort() };
  }

  /** A node's code without comments, types' own statements or spacing. */
  #clean(m: Mod, n: ts.Node): string {
    return this.#printer.printNode(ts.EmitHint.Unspecified, n, m.sf).replace(/\s+/g, " ").trim();
  }

  /** Every kept copy whose spec is written in `file`. `unread`: loader calls whose key could not be worked out. */
  sites(file: string): { sites: ParserSite[]; unread: string[] } {
    const m = this.mod(file);
    const sites: ParserSite[] = [];
    const unread: string[] = [];
    if (!m) return { sites, unread };
    let prefix: string | null = null;
    const findPrefix = (n: ts.Node): void => {
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === "runSections" && n.arguments[0]) prefix = this.#text(m, n.arguments[0], null);
      ts.forEachChild(n, findPrefix);
    };
    findPrefix(m.sf);
    const macro = file.endsWith("/macro-extra.server.ts");
    const visit = (n: ts.Node): void => {
      // fed-money's loadOnHost(host, key, source, every, budget, build) and the Macro tab's safe("bls", bls).
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) {
        const scope = outerFunction(n);
        const line = m.sf.getLineAndCharacterOfPosition(n.getStart(m.sf)).line + 1;
        if (n.expression.text === "loadOnHost" && n.arguments.length >= 6) {
          const text = this.#text(m, n.arguments[1], scope);
          if (text) sites.push({ key: text, file: relative(this.root, file), line, ...this.#print(m, [n.arguments[5]], scope) });
          else unread.push(`${relative(this.root, file)}:${line}`);
        }
        // `const base = { key, … }` then `runReader({ ...base, read })`: the key is in the object spread in.
        const arg = n.arguments[0];
        if (/^(loadFeed|runReader)$/.test(n.expression.text) && arg && ts.isObjectLiteralExpression(arg) && !arg.properties.some((p) => p.name && ts.isIdentifier(p.name) && p.name.text === "key")) {
          const own = arg.properties.filter((p) => p.name && ts.isIdentifier(p.name) && PARSER_PROPS.has(p.name.text));
          const spread = arg.properties.find(ts.isSpreadAssignment);
          const from = spread && ts.isIdentifier(spread.expression) && scope ? localOf(scope, spread.expression.text) : null;
          const obj = from && ts.isVariableDeclaration(from) && from.initializer && ts.isObjectLiteralExpression(from.initializer) ? from.initializer : null;
          const k = obj?.properties.find((p) => p.name && ts.isIdentifier(p.name) && p.name.text === "key");
          const text = k && ts.isPropertyAssignment(k) ? this.#text(m, k.initializer, scope) : null;
          // A store-only read of another spec (`read: async () => null`) parses nothing.
          if (text) sites.push({ key: text, file: relative(this.root, file), line, ...this.#print(m, own, scope) });
          else if (!/read: async \(\) => null/.test(arg.getText(m.sf))) unread.push(`${relative(this.root, file)}:${line}`);
        }
        if (macro && n.expression.text === "safe" && ts.isStringLiteral(n.arguments[0]) && ts.isIdentifier(n.arguments[1])) {
          const run = scope ? localOf(scope, n.arguments[1].text) : null;
          if (run) sites.push({ key: `macro-extra:${n.arguments[0].text}`, file: relative(this.root, file), line, ...this.#print(m, [run], scope) });
          else unread.push(`${relative(this.root, file)}:${line}`);
        }
      }
      if (ts.isObjectLiteralExpression(n)) {
        const prop = (name: string) => n.properties.find((p) => p.name && ts.isIdentifier(p.name) && p.name.text === name);
        const scope = outerFunction(n);
        const k = prop("key");
        const isSpec = !!k && (!!prop("refreshMs") || !!prop("cadenceMs"));
        const isSection = !!prefix && !!prop("id") && !!prop("host") && !!prop("freshMs") && !!prop("read");
        if (isSpec || isSection) {
          const from = isSection ? prop("id")! : k!;
          const value = ts.isPropertyAssignment(from) ? from.initializer : ts.isShorthandPropertyAssignment(from) ? from.name : null;
          const text = value ? this.#text(m, value, scope) : null;
          const line = m.sf.getLineAndCharacterOfPosition(n.getStart(m.sf)).line + 1;
          if (!text) unread.push(`${relative(this.root, file)}:${line}`);
          else {
            const own = n.properties.filter((p) => p.name && ts.isIdentifier(p.name) && PARSER_PROPS.has(p.name.text));
            // A spec whose read is written elsewhere (`{ ...spec, read }`): the whole function or constant around it.
            const roots = own.length ? own : [scope ?? topOf(n)];
            sites.push({ key: isSection ? `${prefix}:${text}` : text, file: relative(this.root, file), line, ...this.#print(m, roots, scope) });
          }
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(m.sf);
    return { sites, unread };
  }

  /** The print of named functions or constants: a kept copy written without a loader. */
  named(file: string, names: readonly string[]): { print: string; files: string[] } {
    const m = this.mod(join(this.root, file));
    const nodes = names.map((x) => m?.tops.get(x));
    const gone = names.filter((_, i) => !nodes[i]);
    if (!m || gone.length) throw new Error(`${file} has no ${gone.join(", ")}`);
    return this.#print(m, nodes as ts.Node[], null);
  }
}

const bound = (n: ts.BindingName): string[] => (ts.isIdentifier(n) ? [n.text] : n.elements.flatMap((e) => (ts.isBindingElement(e) ? bound(e.name) : [])));
const contains = (a: ts.Node, b: ts.Node) => a.getSourceFile() === b.getSourceFile() && b.pos >= a.pos && b.end <= a.end;
const topOf = (n: ts.Node): ts.Node => (n.parent && !ts.isSourceFile(n.parent) ? topOf(n.parent) : n);

/** The outermost function around a node, or null at the top of a file. */
function outerFunction(n: ts.Node): ts.Node | null {
  let out: ts.Node | null = null;
  for (let p: ts.Node | undefined = n.parent; p; p = p.parent) if (ts.isFunctionLike(p)) out = p;
  return out;
}

const locals = new WeakMap<ts.Node, Map<string, ts.Node>>();
/** What a name stands for inside a function: a variable or function written in it, or one of its parameters. */
function localOf(fn: ts.Node, name: string): ts.Node | null {
  let map = locals.get(fn);
  if (!map) {
    map = new Map();
    const visit = (n: ts.Node): void => {
      if (ts.isVariableDeclaration(n) || ts.isParameter(n)) for (const x of bound(n.name)) if (!map!.has(x)) map!.set(x, n);
      if (ts.isFunctionDeclaration(n) && n.name && n !== fn && !map!.has(n.name.text)) map!.set(n.name.text, n);
      ts.forEachChild(n, visit);
    };
    visit(fn);
    locals.set(fn, map);
  }
  return map.get(name) ?? null;
}

/** Every kept copy read through a loader, in the whole source tree. */
export function scanParsers(root: string): { sites: ParserSite[]; unread: string[]; scan: ParserScan } {
  const scan = new ParserScan(root);
  const sites: ParserSite[] = [];
  const unread: string[] = [];
  for (const e of readdirSync(join(root, "src"), { recursive: true, withFileTypes: true })) {
    if (!e.isFile() || !e.name.endsWith(".ts") || /\.test\.|\.d\.ts$/.test(e.name)) continue;
    const file = join(e.parentPath, e.name);
    if (INFRA.test(file) || !/loadFeed|runReader|runSections|macro-extra:/.test(readFileSync(file, "utf8"))) continue;
    const got = scan.sites(file);
    sites.push(...got.sites);
    unread.push(...got.unread);
  }
  return { sites: sites.sort((a, b) => a.key.localeCompare(b.key) || a.file.localeCompare(b.file) || a.line - b.line), unread, scan };
}

/** Loaders one function runs for several copies: their keys are in a table, so they are named here with the code they share. */
const SHARED: ReadonlyArray<{ keys: readonly string[]; file: string; names: readonly string[] }> = [
  { keys: ["usd", "chf", "nok", "sek", "aud"].map((c) => `feed:macro-rate-${c}`), file: "src/lib/macro-markets.server.ts", names: ["loadPolicyRate", "RATE_SPECS"] },
  { keys: ["owm", "weatherapi", "vc", "tomorrow", "xweather"].map((c) => `feed:s4-${c}-forecast`), file: "src/lib/sources4.server.ts", names: ["loadExtraForecast", "FC"] },
  { keys: ["deribit", "hyperliquid", "kraken"].map((v) => `feed:s4-funding-${v}`), file: "src/lib/sources4.server.ts", names: ["loadFundingBackfill"] },
  { keys: ["feed:bp5-nbm"], file: "src/lib/bp5/nbm-read.server.ts", names: ["readBoardBulletin"] },
  { keys: ["feed:algo6-air"], file: "src/lib/algo6/air-read.server.ts", names: ["readAir"] },
  { keys: ["feed:algo8-runs"], file: "src/lib/algo8/run-read.server.ts", names: ["readRuns"] },
];
/** Specs whose key is a parameter: the shared ones above, and two helpers whose callers are each found by themselves. */
export const BY_PARAMETER: Readonly<Record<string, number>> = { "src/lib/bp5/nbm-read.server.ts": 1, "src/lib/fed-money.server.ts": 1, "src/lib/macro-markets.server.ts": 1, "src/lib/sources4.server.ts": 4 };

/** key: the print of its parser, for every kept copy; two loaders of one key are printed together. */
export function parserPrints(root: string, shared: typeof SHARED = [...SHARED, ...STORE_PARSERS]): { prints: Map<string, { print: string; files: string[] }>; unread: string[] } {
  const { sites, unread, scan } = scanParsers(root);
  const by = new Map<string, Array<{ print: string; files: string[] }>>();
  for (const s of sites) by.set(s.key, [...(by.get(s.key) ?? []), s]);
  for (const s of shared) for (const key of s.keys) by.set(key, [scan.named(s.file, s.names)]);
  const prints = new Map([...by].sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, xs]) => {
    const all = [...new Set(xs.map((x) => x.print))].sort();
    return [key, { print: all.length === 1 ? all[0] : createHash("sha256").update(all.join("\n")).digest("hex").slice(0, 10), files: [...new Set(xs.flatMap((x) => x.files))].sort() }] as const;
  }));
  return { prints, unread: unread.map((u) => u.replace(/:\d+$/, "")).sort() };
}

// src22: which stored inputs a piece of the site's code can reach, read from the source files themselves.
//
// Every top-level declaration of every file under src is one node; an edge goes from it to each declaration it names
// (through imports, re-exports, `await import(...)` and "/api/..." addresses). A node also holds the feed keys and the
// database tables written in its text. So "what does the Macro tab read" is a walk from the tab's own part of desk.tsx.
// It errs on the wide side: a branch the page never takes still counts, and a module imported whole counts whole.
import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import ts from "typescript";

/** Lists about everything, and the machinery that runs every reader: walking through them would join all to all. */
const HUBS = /(^src\/routeTree|\/(feed-classes|feed-sources|feed-warm\.server|source-watch|parser-versions|connections|sources|site-map|changelog|test-ledger|leaderboard|collector|collect|jobs|holds-up|nav|page-views|api-quotas|fetch-memo|api-http|read-clock|tab-freshness|mcp-tools\.server)\.tsx?$|\/data-status\/|\/jobs\/|\/sig21\/|\/algo1[01]\/|health[^/]*\.tsx?$|routes\/api\/(jobs|collect|tick|health|connections)|results?\.ts$)/;

export function buildGraph(root) {
  const files = execSync("git ls-files src", { cwd: root, maxBuffer: 1e8 }).toString().trim().split("\n").filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$|\.d\.ts$/.test(f));
  const known = new Set(files);
  const resolve = (from, spec) => {
    const base = spec.startsWith("@/") ? `src/${spec.slice(2)}` : spec.startsWith(".") ? normalize(join(dirname(from), spec)) : null;
    return base == null ? null : [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].find((p) => known.has(p)) ?? null;
  };
  const nodes = new Map(); // "file#name" -> { file, name, refs:Set, text, node }
  const exportsOf = new Map(); // file -> Map(exported -> "file#name" | {file,name})
  const parsed = new Map();
  for (const file of files) {
    const text = readFileSync(join(root, file), "utf8");
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const imports = new Map(), decls = new Map(), exp = new Map(), stars = [];
    const add = (name, node) => { const id = `${file}#${name}`; decls.set(name, id); nodes.set(id, { file, name, refs: new Set(), text: node.getText(sf), node, sf }); return id; };
    for (const s of sf.statements) {
      const isExp = !!s.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
      if (ts.isImportDeclaration(s)) {
        if (s.importClause?.isTypeOnly) continue;
        const to = resolve(file, s.moduleSpecifier.text);
        if (!to || !s.importClause) continue;
        if (s.importClause.name) imports.set(s.importClause.name.text, [to, "default"]);
        const b = s.importClause.namedBindings;
        if (b && ts.isNamespaceImport(b)) imports.set(b.name.text, [to, "*"]);
        if (b && ts.isNamedImports(b)) for (const e of b.elements) if (!e.isTypeOnly) imports.set(e.name.text, [to, (e.propertyName ?? e.name).text]);
      } else if (ts.isExportDeclaration(s)) {
        const to = s.moduleSpecifier ? resolve(file, s.moduleSpecifier.text) : null;
        if (!s.exportClause) { if (to) stars.push(to); } else if (ts.isNamedExports(s.exportClause)) for (const e of s.exportClause.elements) exp.set(e.name.text, to ? [to, (e.propertyName ?? e.name).text] : [file, (e.propertyName ?? e.name).text]);
      } else if (ts.isVariableStatement(s)) {
        for (const d of s.declarationList.declarations) for (const n of ts.isIdentifier(d.name) ? [d.name.text] : d.name.elements.filter((e) => e.name && ts.isIdentifier(e.name)).map((e) => e.name.text)) { add(n, d); if (isExp) exp.set(n, [file, n]); }
      } else if ((ts.isFunctionDeclaration(s) || ts.isClassDeclaration(s))) {
        const n = s.name?.text ?? "default"; add(n, s);
        if (isExp) exp.set(s.modifiers.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword) ? "default" : n, [file, n]);
      } else if (ts.isExportAssignment(s) && ts.isIdentifier(s.expression)) {
        exp.set("default", [file, s.expression.text]); // read1: `export default nwsReader;` (most outside readers) had no edge at all
      } else if (!ts.isInterfaceDeclaration(s) && !ts.isTypeAliasDeclaration(s)) add(`(top ${s.pos})`, s);
    }
    parsed.set(file, { imports, decls, exp, stars });
  }
  const find = (file, name, seen = new Set()) => {
    const k = `${file}#${name}`;
    if (seen.has(k)) return []; seen.add(k);
    const p = parsed.get(file);
    if (!p) return [];
    if (name === "*") return [...p.exp.keys()].flatMap((n) => find(file, n, seen));
    const e = p.exp.get(name);
    if (e && !(e[0] === file && e[1] === name && !p.decls.has(name))) { if (e[0] === file && p.decls.has(e[1])) return [p.decls.get(e[1])]; if (e[0] === file && p.imports.has(e[1])) return find(...p.imports.get(e[1]), seen); return find(e[0], e[1], seen); }
    if (p.decls.has(name)) return [p.decls.get(name)];
    return p.stars.flatMap((s) => find(s, name, seen));
  };
  /** The declarations an AST part names, seen from `file`. */
  const refsOf = (part, file) => {
    const p = parsed.get(file), out = new Set();
    const visit = (n) => {
      if (ts.isTypeNode(n) && !ts.isExpressionWithTypeArguments(n)) return;
      if (ts.isIdentifier(n)) {
        const par = n.parent;
        if (!(ts.isPropertyAccessExpression(par) && par.name === n) && !(ts.isPropertyAssignment(par) && par.name === n) && !ts.isJsxAttribute(par)) {
          if (p.imports.has(n.text)) { const [to, name] = p.imports.get(n.text); for (const x of name === "*" && ts.isPropertyAccessExpression(par) ? find(to, par.name.text) : find(to, name)) out.add(x); }
          else if (p.decls.has(n.text)) out.add(p.decls.get(n.text));
        }
      }
      if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword && ts.isStringLiteralLike(n.arguments[0])) {
        const to = resolve(file, n.arguments[0].text);
        if (to) for (const name of namesTaken(n)) for (const x of find(to, name)) out.add(x);
      }
      if (ts.isStringLiteralLike(n) && n.text.startsWith("/api/")) {
        const at = `src/routes${n.text.split("?")[0]}.ts`;
        if (parsed.has(at)) for (const x of parsed.get(at).decls.values()) out.add(x);
      }
      ts.forEachChild(n, visit);
    };
    visit(part);
    return out;
  };
  for (const [id, n] of nodes) { n.refs = refsOf(n.node, n.file); n.refs.delete(id); }
  /** Everything reachable from some declarations, never walking through a hub file. */
  const walk = (ids) => {
    const seen = new Set(), todo = [...ids];
    while (todo.length) {
      const id = todo.pop();
      if (seen.has(id) || HUBS.test(nodes.get(id).file)) continue;
      seen.add(id);
      for (const r of nodes.get(id).refs) if (!seen.has(r)) todo.push(r);
    }
    return seen;
  };
  return { nodes, parsed, refsOf, walk, files };
}

/** What is taken from an `import(...)`: names after `.then((m) => m.x)`, `(await import()).x`, `const { x } = await import()`; "*" when it cannot be told. */
function namesTaken(call) {
  let n = call.parent;
  while (n && (ts.isParenthesizedExpression(n) || ts.isAwaitExpression(n) || ts.isAsExpression(n))) n = n.parent;
  if (n && ts.isPropertyAccessExpression(n)) {
    if (n.name.text !== "then") return [n.name.text];
    const fn = n.parent.arguments?.[0];
    const arg = fn?.parameters?.[0]?.name;
    if (arg && ts.isObjectBindingPattern(arg)) return arg.elements.map((e) => (e.propertyName ?? e.name).getText());
    if (arg) { const got = new Set(); const v = (x) => { if (ts.isPropertyAccessExpression(x) && x.expression.getText() === arg.getText()) got.add(x.name.text); ts.forEachChild(x, v); }; v(fn.body); if (got.size) return [...got]; }
  }
  if (n && ts.isVariableDeclaration(n)) {
    if (ts.isObjectBindingPattern(n.name)) return n.name.elements.map((e) => (e.propertyName ?? e.name).getText());
    if (ts.isIdentifier(n.name)) {
      let top = n; while (top.parent && !ts.isFunctionLike(top) && !ts.isSourceFile(top)) top = top.parent;
      const got = new Set(); const v = (x) => { if (ts.isPropertyAccessExpression(x) && x.expression.getText() === n.name.text) got.add(x.name.text); ts.forEachChild(x, v); }; v(top);
      if (got.size) return [...got];
    }
  }
  return ["*"];
}

/** Each tab's own part of desk.tsx: what stands behind `tab === "x"`. The last "else" of the chain is Markets. */
export function tabRoots(g, tabIds, file = "src/components/desk.tsx") {
  const roots = new Map(tabIds.map((t) => [t, new Set()]));
  const sf = [...g.nodes.values()].find((n) => n.file === file).sf;
  const tabsIn = (cond) => [...cond.getText(sf).matchAll(/\btab === "([a-z0-9-]+)"/g)].map((m) => m[1]);
  const add = (ts_, part) => { const refs = g.refsOf(part, file); for (const t of ts_) if (roots.has(t)) for (const r of refs) roots.get(t).add(r); };
  const visit = (n) => {
    if (ts.isConditionalExpression(n) && tabsIn(n.condition).length) add(tabsIn(n.condition), n.whenTrue);
    // A desk card: { tab: "options", id: ..., node: <...> }.
    if (ts.isObjectLiteralExpression(n)) { const t = n.properties.find((q) => ts.isPropertyAssignment(q) && q.name.getText(sf) === "tab" && ts.isStringLiteralLike(q.initializer)); if (t && n.properties.length > 2) add([t.initializer.text], n); }
    if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken && tabsIn(n.left).length) add(tabsIn(n.left), n.right);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  // The end of the longest chain.
  let last = null, depth = 0;
  const chain = (n, d) => { if (ts.isConditionalExpression(n) && tabsIn(n.condition).length) { if (d > depth && !ts.isConditionalExpression(strip(n.whenFalse))) { depth = d; last = n.whenFalse; } chain(strip(n.whenFalse), d + 1); } else ts.forEachChild(n, (c) => chain(c, 0)); };
  const strip = (n) => (ts.isParenthesizedExpression(n) ? strip(n.expression) : n);
  chain(sf, 0);
  if (last && roots.has("markets")) add(["markets"], last);
  // Live movers stays mounted behind its own flag, so no `tab ===` stands before it.
  for (const id of g.nodes.keys()) if (id === `${file}#LiveMonitorPage` && roots.has("live")) roots.get("live").add(id);
  return roots;
}
export { ts, HUBS };

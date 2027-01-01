// read1: every outside address written in the site's code, found by program. Used by list.mjs and by the cards' test.
//
// An address is a web address inside a string or a template. A template that begins with another constant is joined to it,
// so `${API}/coins` counts as the address it makes, and changing parts are written *. Each is then told apart as
// "read" (it is handed to a call, or is the address of a reader's spec) or "link" (shown or cited). The telling goes by the
// shape of the code and can be wrong both ways: list.json keeps both, so a mistake can be seen.
import { ts } from "../src22/reach.mjs";

const LINK_PROP = /^(sourceUrl|page|href|link|source|links|docs?|probe|signup|terms|cite|evidence|note|why|limit|text|home|site|what)$/i;
const LINK_NAME = /(_PAGE|PAGE_|Page|_SITE|_GUIDE|_DOCS?|_LINK|_TERMS|Link|SIGNUP|Catalysts$|Source$|^page$|^pageOf$|^build[A-Z]\w*Reads?$)/;
const LINK_FILE = /(^src\/components\/|^src\/routes\/(?!api\/)|results?(-ts)?\.ts$|\/(connections|sources|sources4\/catalog|src1\/catalog|changelog|strategic-data|strategic-importance|site-terms|refused-hosts|legal|fake-dom|net-meter|nav)\.ts$|^src\/lib\/auth\/|commodity-calendar\.ts$)/;
const norm = (s) => s.replace(/^https?:\/\//i, "").split(/[?#]/)[0].replace(/\$\{[^}]*\}+/g, "*").replace(/\{[a-zA-Z]+\}/g, "*").replace(/\/+$/, "").trim();

/** The text of a string or template, with a leading constant joined. */
function textOf(g, n, x, depth = 0) {
  if (ts.isStringLiteralLike(x)) return x.text;
  if (!ts.isTemplateExpression(x)) return null;
  let out = x.head.text;
  for (const s of x.templateSpans) {
    let v = null;
    if (ts.isIdentifier(s.expression) && depth < 3) {
      for (const id of g.refsOf(s.expression, n.file)) {
        const d = g.nodes.get(id), init = d?.node.initializer;
        if (init && (ts.isStringLiteralLike(init) || ts.isTemplateExpression(init))) v = textOf(g, d, init, depth + 1);
      }
    }
    out += (v ?? "${x}") + s.literal.text;
  }
  return out;
}

export function addresses(g) {
  const out = new Map(); // address -> { address, host, read, by:Set(declaration) }
  for (const [id, n] of g.nodes) {
    if (!/https?:|\$\{/.test(n.text)) continue;
    const visit = (x) => {
      if (ts.isStringLiteralLike(x) || ts.isTemplateExpression(x)) {
        const t = textOf(g, n, x);
        if (t && /^https?:\/\/[a-z0-9]/i.test(t) && !/\s/.test(t.trim())) {
          const a = norm(t), host = a.split("/")[0].toLowerCase();
          if (/\.[a-z]{2,}$/.test(host) && !/^(localhost|example\.|site\.invalid)/.test(host) && !/\.(test|invalid|example)$/.test(host)) {
            let p = x.parent, prop = null, call = false;
            while (p && p !== n.node.parent) {
              if (ts.isPropertyAssignment(p) && prop == null) prop = p.name.getText(n.sf);
              if (ts.isCallExpression(p) && p.arguments.some((q) => q.pos <= x.pos && q.end >= x.end)) call = true;
              p = p.parent;
            }
            const link = LINK_FILE.test(n.file) || (prop != null && LINK_PROP.test(prop)) || (LINK_NAME.test(n.name) && !call);
            const had = out.get(a) ?? out.set(a, { address: a, host, read: false, by: new Set(), cited: new Set() }).get(a);
            if (link) had.cited.add(id); else { had.read = true; had.by.add(id); }
          }
        }
      }
      ts.forEachChild(x, visit);
    };
    visit(n.node);
  }
  // A base that only ever stands in front of longer addresses is not an address of its own.
  for (const [a, v] of out) if (v.read && !a.includes("/")) { if ([...out.keys()].some((b) => b !== a && b.startsWith(`${a}/`) && out.get(b).read)) v.base = true; }
  return out;
}

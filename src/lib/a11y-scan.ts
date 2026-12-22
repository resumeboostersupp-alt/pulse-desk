// uiux3: measurable accessibility checks over the components' source (TSX syntax trees, no browser), run by
// uiux3.test.ts so a new break shows with its file and line. Node only (reads files); never imported by the site.
//   clickNoKey   an element that is not a control (div, span, li, td, g…) whose own click does something, with no way to
//                reach it by keyboard: no tabIndex (rows: table-keys.ts presses a focused row), no key handler, and no
//                link or button inside doing it. A click that only stops the event, or a dialog's backdrop, is not one.
//   tableNoTh    a <table> with no header cell (th) anywhere in its source and no head passed in.
//   fadedText    text made fainter with opacity (opacity-40..70, text-muted/NN) outside a loading or disabled state:
//                the site's muted colour is already at its contrast floor, so a faded copy of it fails 4.5:1.
import ts from "typescript";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

export type A11yScan = { files: number; clickNoKey: string[]; tableNoTh: string[]; fadedText: string[] };

const NOT_CONTROL = new Set(["div", "span", "li", "tr", "td", "p", "section", "article", "g", "rect", "path", "circle", "svg", "img", "ul", "ol", "header", "footer", "dt", "dd", "h2", "h3"]);
const FADED = /(?<![\w:-])(?:opacity-(?:40|50|60|70)|text-(?:muted|fg)\/(?:[1-7]\d))(?![\w/-])/;
// A faded class is fine while a part reloads (busy, loading, a value still undefined) or for a disabled control.
const FADED_OK = /\b(busy|loading|pending)\b|disabled|=== undefined/;

function filesUnder(dir: string): string[] {
  const out: string[] = [];
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) out.push(...filesUnder(p));
    else if (p.endsWith(".tsx") && !p.endsWith(".test.tsx")) out.push(p);
  }
  return out.sort();
}

export function scanComponents(root: string): A11yScan {
  const files = filesUnder(join(root, "src/components"));
  const res: A11yScan = { files: files.length, clickNoKey: [], tableNoTh: [], fadedText: [] };
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const rel = relative(root, file);
    const at = (n: ts.Node) => `${rel}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}`;
    const visit = (n: ts.Node) => {
      if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n)) {
        const open = ts.isJsxElement(n) ? n.openingElement : n;
        const tag = open.tagName.getText(sf);
        const attrs = new Map<string, string>();
        for (const p of open.attributes.properties) if (ts.isJsxAttribute(p)) attrs.set(p.name.getText(sf), p.initializer ? p.initializer.getText(sf) : "true");
        const click = attrs.get("onClick");
        // aria-hidden parts (a backdrop that also closes on Escape, a status dot) are neither read nor reached.
        const hidden = attrs.get("aria-hidden") === '"true"';
        if (NOT_CONTROL.has(tag) && click && !/^\{\s*\(?\w*\)?\s*=>\s*\w+\.stopPropagation\(\)\s*\}$/.test(click)) {
          const role = attrs.get("role") ?? "";
          const body = ts.isJsxElement(n) ? n.getText(sf) : "";
          const keyed = attrs.has("onKeyDown") || attrs.has("onKeyUp") || (tag === "tr" ? attrs.has("tabIndex") : attrs.has("tabIndex") && !!role);
          const inner = /<(button|a|SiteLink|TickerLink)\b/.test(body.slice(open.getText(sf).length));
          // role="row" rows belong to a grid whose own key handler moves the cursor (screen-all).
          if (!keyed && !inner && !hidden && role !== '"row"') res.clickNoKey.push(`${at(open)} <${tag}>`);
        }
        if (tag === "table" && ts.isJsxElement(n) && !/<th[\s>]|<thead|\{head\}|head=/.test(n.getText(sf))) res.tableNoTh.push(at(open));
        const cls = attrs.get("className") ?? "";
        if (FADED.test(cls) && !FADED_OK.test(cls) && !hidden) res.fadedText.push(`${at(open)} ${cls.match(FADED)![0]}`);
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return res;
}

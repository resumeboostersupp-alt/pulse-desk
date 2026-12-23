// charts2 item 8: a small stand-in for a browser page, enough for the chart engine (lightweight-charts) to make a chart,
// lay it out and paint it in node --test with no browser: elements, styles, events and a 2D canvas that records what is
// drawn. Test-only; nothing in the site imports it.

type Listener = (e: unknown) => void;

/** Every call a fake canvas received, in order: [method, ...arguments]. */
export type CanvasLog = Array<[string, ...unknown[]]>;

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
/** A #rgb, #rrggbb, rgb(), rgba() or transparent colour as a browser's computed style writes it (the engine asks for some). */
function computedColor(c: string): string {
  const none = 0;
  if (c.trim() === "transparent") return `rgba(${none}, ${none}, ${none}, ${none})`;
  const rgb = /^rgba?\(([^)]+)\)$/.exec(c.trim());
  if (rgb) {
    const p = rgb[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    return p.length > 3 && p[3] !== 1 ? `rgba(${p[0]}, ${p[1]}, ${p[2]}, ${p[3]})` : `rgb(${p[0]}, ${p[1]}, ${p[2]})`;
  }
  const m = HEX.exec(c.trim());
  if (!m) return "";
  const h = m[1].length === 3 ? m[1].split("").map((x) => x + x).join("") : m[1];
  const n = parseInt(h, 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
}

class FakeStyle {
  [k: string]: unknown;
  setProperty(k: string, v: string) {
    this[k] = v;
  }
  removeProperty(k: string) {
    delete this[k];
  }
  getPropertyValue(k: string) {
    return (this[k] as string) ?? "";
  }
}

export class FakeElement {
  tagName: string;
  style = new FakeStyle();
  children: FakeElement[] = [];
  parentElement: FakeElement | null = null;
  attributes = new Map<string, string>();
  listeners = new Map<string, Set<Listener>>();
  textContent = "";
  width = 0;
  height = 0;
  log: CanvasLog = [];
  ownerDocument: FakeDocument;
  /** The box's size, for an element the test sizes (the chart's container). */
  box = { width: 0, height: 0 };
  constructor(tag: string, doc: FakeDocument) {
    this.tagName = tag.toUpperCase();
    this.ownerDocument = doc;
  }
  get parentNode() {
    return this.parentElement;
  }
  get firstChild() {
    return this.children[0] ?? null;
  }
  get childNodes() {
    return this.children;
  }
  get clientWidth(): number {
    return this.box.width || (this.parentElement?.clientWidth ?? 0);
  }
  get clientHeight(): number {
    return this.box.height || (this.parentElement?.clientHeight ?? 0);
  }
  get offsetWidth() {
    return this.clientWidth;
  }
  get offsetHeight() {
    return this.clientHeight;
  }
  appendChild<T extends FakeElement>(c: T): T {
    c.parentElement?.removeChild(c);
    c.parentElement = this;
    this.children.push(c);
    return c;
  }
  insertBefore<T extends FakeElement>(c: T, ref: FakeElement | null): T {
    c.parentElement?.removeChild(c);
    c.parentElement = this;
    const i = ref ? this.children.indexOf(ref) : -1;
    if (i < 0) this.children.push(c);
    else this.children.splice(i, 0, c);
    return c;
  }
  removeChild<T extends FakeElement>(c: T): T {
    this.children = this.children.filter((x) => x !== c);
    c.parentElement = null;
    return c;
  }
  remove() {
    this.parentElement?.removeChild(this);
  }
  setAttribute(k: string, v: string) {
    this.attributes.set(k, String(v));
  }
  getAttribute(k: string) {
    return this.attributes.get(k) ?? null;
  }
  removeAttribute(k: string) {
    this.attributes.delete(k);
  }
  hasAttribute(k: string) {
    return this.attributes.has(k);
  }
  toggleAttribute(k: string, on?: boolean) {
    const want = on ?? !this.attributes.has(k);
    if (want) this.attributes.set(k, "");
    else this.attributes.delete(k);
    return want;
  }
  contains(o: FakeElement | null): boolean {
    return !!o && (o === this || this.children.some((c) => c.contains(o)));
  }
  dispatchEvent() {
    return true;
  }
  setPointerCapture() {}
  releasePointerCapture() {}
  addEventListener(type: string, fn: Listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(fn);
  }
  removeEventListener(type: string, fn: Listener) {
    this.listeners.get(type)?.delete(fn);
  }
  getClientRects() {
    return this.clientWidth ? [this.getBoundingClientRect()] : [];
  }
  getBoundingClientRect() {
    return { left: 0, top: 0, right: this.clientWidth, bottom: this.clientHeight, width: this.clientWidth, height: this.clientHeight, x: 0, y: 0 };
  }
  get classList() {
    const set = new Set((this.attributes.get("class") ?? "").split(/\s+/).filter(Boolean));
    const save = () => this.attributes.set("class", [...set].join(" "));
    return { add: (...c: string[]) => (c.forEach((x) => set.add(x)), save()), remove: (...c: string[]) => (c.forEach((x) => set.delete(x)), save()), contains: (c: string) => set.has(c), toggle: (c: string) => (set.has(c) ? set.delete(c) : set.add(c), save()) };
  }
  set className(v: string) {
    this.attributes.set("class", v);
  }
  get className() {
    return this.attributes.get("class") ?? "";
  }
  set innerHTML(v: string) {
    this.textContent = v;
    this.children = [];
  }
  get innerHTML() {
    return this.textContent;
  }
  /** Every element under this one (itself included). */
  all(): FakeElement[] {
    return [this, ...this.children.flatMap((c) => c.all())];
  }
  querySelector() {
    return null;
  }
  querySelectorAll() {
    return [];
  }
  getContext(kind: string) {
    if (kind !== "2d" || this.tagName !== "CANVAS") return null;
    const log = this.log;
    const state: Record<string, unknown> = { canvas: this, lineWidth: 1, font: "10px sans-serif", fillStyle: "#000", strokeStyle: "#000", globalAlpha: 1, lineDashOffset: 0 };
    return new Proxy(state, {
      get(t, k: string) {
        if (k in t) return t[k];
        if (k === "measureText") return (s: string) => ({ width: String(s).length * 6, actualBoundingBoxAscent: 7, actualBoundingBoxDescent: 2 });
        if (k === "getLineDash") return () => [];
        if (k === "createLinearGradient") return (...a: unknown[]) => (log.push(["createLinearGradient", ...a]), { addColorStop: () => {} });
        if (k === "getTransform") return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
        return (...a: unknown[]) => {
          log.push([k, ...a]);
        };
      },
      set(t, k: string, v) {
        t[k] = v;
        if (k === "fillStyle" || k === "strokeStyle") log.push([k, v]);
        return true;
      },
    });
  }
  focus() {}
  blur() {}
}

export class FakeDocument {
  body: FakeElement;
  documentElement: FakeElement;
  defaultView: unknown = null;
  listeners = new Map<string, Set<Listener>>();
  constructor() {
    this.documentElement = new FakeElement("html", this);
    this.body = this.documentElement.appendChild(new FakeElement("body", this));
  }
  createElement(tag: string) {
    return new FakeElement(tag, this);
  }
  createElementNS(_ns: string, tag: string) {
    return new FakeElement(tag, this);
  }
  createTextNode(t: string) {
    const e = new FakeElement("#text", this);
    e.textContent = t;
    return e;
  }
  addEventListener(type: string, fn: Listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(fn);
  }
  removeEventListener(type: string, fn: Listener) {
    this.listeners.get(type)?.delete(fn);
  }
}

/** Puts a fake page on globalThis (window, document, rAF, ResizeObserver); returns it with a frame pump and an undo. */
export function installFakeDom(size = { width: 720, height: 344 }) {
  const doc = new FakeDocument();
  const g = globalThis as Record<string, unknown>;
  const before = new Map<string, unknown>();
  const frames = new Map<number, (t: number) => void>();
  let frameId = 0;
  const observers: Array<{ cb: (e: unknown[]) => void; el: FakeElement }> = [];
  const set = (k: string, v: unknown) => {
    before.set(k, Object.getOwnPropertyDescriptor(g, k));
    Object.defineProperty(g, k, { value: v, configurable: true, writable: true });
  };
  const win = {
    document: doc,
    devicePixelRatio: 2,
    navigator: { userAgent: "node", maxTouchPoints: 0, platform: "test" },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }),
    getComputedStyle: (el: FakeElement) => ({ color: computedColor(String(el.style.color ?? "")), getPropertyValue: (k: string) => String(el.style[k] ?? "") }),
    addEventListener() {},
    removeEventListener() {},
    requestAnimationFrame: (fn: (t: number) => void) => {
      frames.set(++frameId, fn);
      return frameId;
    },
    cancelAnimationFrame: (id: number) => frames.delete(id),
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    performance,
  } as Record<string, unknown>;
  win.location = { href: "http://localhost/", host: "localhost", hostname: "localhost", origin: "http://localhost", protocol: "http:" };
  win.window = win;
  doc.defaultView = win;
  for (const [k, v] of Object.entries(win)) if (k !== "setTimeout" && k !== "clearTimeout" && k !== "setInterval" && k !== "clearInterval" && k !== "performance") set(k, v);
  set("window", win);
  set("location", win.location);
  set("navigator", win.navigator);
  set("HTMLElement", FakeElement);
  set("HTMLCanvasElement", FakeElement);
  set(
    "ResizeObserver",
    class {
      cb: (e: unknown[]) => void;
      watched = new Set<FakeElement>();
      constructor(cb: (e: unknown[]) => void) {
        this.cb = cb;
      }
      observe(el: FakeElement) {
        this.watched.add(el);
        observers.push({ cb: this.cb, el });
        const w = el.clientWidth || size.width;
        const h = el.clientHeight || size.height;
        const entry = { target: el, contentRect: { width: w, height: h }, contentBoxSize: [{ inlineSize: w, blockSize: h }], devicePixelContentBoxSize: [{ inlineSize: w * 2, blockSize: h * 2 }] };
        // A browser reports a watched box's size after layout, and never after it stops watching.
        queueMicrotask(() => this.watched.has(el) && this.cb([entry]));
      }
      unobserve(el: FakeElement) {
        this.watched.delete(el);
      }
      disconnect() {
        this.watched.clear();
      }
    },
  );
  const pump = async (rounds = 4) => {
    for (let r = 0; r < rounds; r++) {
      await new Promise((res) => setTimeout(res, 0));
      const now = [...frames.values()];
      frames.clear();
      for (const f of now) f(performance.now());
    }
  };
  const undo = () => {
    for (const [k, d] of before) {
      if (d) Object.defineProperty(g, k, d as PropertyDescriptor);
      else delete g[k];
    }
  };
  return { doc, pump, undo, observers };
}

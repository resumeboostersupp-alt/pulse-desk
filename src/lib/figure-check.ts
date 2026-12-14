// What a page shows against the server's stored value at the same moment (fresh1, owner 2026-12-14: "make sure all
// data is being displayed accurately"). Pure: tested in figure-check.test.ts.
//
// A figure drawn from a stored list carries where it came from in the page itself:
//   <span data-fig="spikes|rows[symbol=AAPL].ret1" data-fig-scale="100">+4.2%</span>
// The live check (scripts/smoke.mjs) reads a sample of such figures on each page, asks /api/figures for the stored
// values at that moment, and fails when a shown figure differs from its stored value by more than the rounding of what
// is drawn. A figure that follows a live price marks itself only while it shows the stored value.
//
// Path grammar: "<kv key>|<step>(.<step>)*", a step is a field name, a list index "[3]" or a row selector
// "[field=value]" (the first row whose field equals the value, compared as text). Only kv keys on the allow list
// (the per-tab freshness map's stored lists) can be read, so nothing else in kv is ever exposed.

export type FigureRef = { key: string; steps: Array<{ field: string } | { index: number } | { where: string; equals: string }> };

/** Parses "key|a.b[2][s=KO].c"; null when malformed. */
export function parseFigureRef(ref: string): FigureRef | null {
  const bar = ref.indexOf("|");
  if (bar <= 0 || ref.length > 200) return null;
  const key = ref.slice(0, bar);
  const path = ref.slice(bar + 1);
  if (!/^[a-z0-9:_-]+$/i.test(key) || !path) return null;
  const steps: FigureRef["steps"] = [];
  const re = /\.?([A-Za-z_$][\w$]*)|\[(\d+)\]|\[([A-Za-z_$][\w$]*)=([^\]]*)\]/y;
  let i = 0;
  while (i < path.length) {
    re.lastIndex = i;
    const m = re.exec(path);
    if (!m || m.index !== i) return null;
    if (m[1] != null) steps.push({ field: m[1] });
    else if (m[2] != null) steps.push({ index: Number(m[2]) });
    else steps.push({ where: m[3], equals: m[4] });
    i = re.lastIndex;
  }
  return { key, steps };
}

/** The value at a path inside a stored value; undefined when any step is missing. */
export function resolveFigure(value: unknown, steps: FigureRef["steps"]): unknown {
  let cur: unknown = typeof value === "string" ? safeParse(value) : value;
  for (const s of steps) {
    if (cur == null) return undefined;
    if ("field" in s) cur = (cur as Record<string, unknown>)[s.field];
    else if ("index" in s) cur = Array.isArray(cur) ? cur[s.index] : undefined;
    else cur = Array.isArray(cur) ? cur.find((row) => row != null && String((row as Record<string, unknown>)[s.where]) === s.equals) : undefined;
  }
  return cur;
}

const safeParse = (s: string): unknown => {
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
};

/**
 * The number a figure shows and how many decimals it was drawn with: "+4.2%" -> 4.2 (1), "$1,234.50" -> 1234.5 (2),
 * "−0.35" (a typographic minus) -> -0.35 (2), "1.2K" -> 1200 (1, of the thousands). Null when no number is shown.
 */
export function parseShown(text: string): { value: number; decimals: number; unit: number } | null {
  const t = text.replace(/−/g, "-").replace(/,/g, "").trim();
  const m = /(-|\+)?\$?\s*(\d+(?:\.(\d+))?)\s*([KMBT])?/i.exec(t);
  if (!m) return null;
  const unit = m[4] ? { K: 1e3, M: 1e6, B: 1e9, T: 1e12 }[m[4].toUpperCase() as "K" | "M" | "B" | "T"] : 1;
  const v = Number(m[2]) * (m[1] === "-" ? -1 : 1);
  if (!Number.isFinite(v)) return null;
  return { value: v * unit, decimals: m[3]?.length ?? 0, unit };
}

export type FigureVerdict = { ok: boolean; shown: number; stored: number | null; diff: number | null; allowed: number; why: string };

/**
 * Whether a shown figure matches its stored value: the stored value times `scale` (100 for a fraction drawn as a
 * percentage), rounded as drawn, may differ from the shown one by at most half a unit of its last decimal (plus a
 * hair for floating point).
 */
export function compareFigure(shownText: string, stored: unknown, scale = 1): FigureVerdict | null {
  const shown = parseShown(shownText);
  if (!shown) return null;
  const n = typeof stored === "number" ? stored : typeof stored === "string" && stored.trim() !== "" ? Number(stored) : NaN;
  const allowed = (0.5 * shown.unit) / 10 ** shown.decimals + 1e-9 * Math.max(1, Math.abs(shown.value));
  if (!Number.isFinite(n)) return { ok: false, shown: shown.value, stored: null, diff: null, allowed, why: "no stored number at that path" };
  const want = n * scale;
  const diff = Math.abs(want - shown.value);
  return { ok: diff <= allowed, shown: shown.value, stored: want, diff, allowed, why: diff <= allowed ? "matches as rounded" : `shown ${shown.value} but stored ${want}` };
}

/** How many figures the live check compares on one page at most. */
export const FIGURES_PER_PAGE = 6;
/** A stored list written this recently may still be changing under a server's short memo: its figures are not judged. */
export const SETTLE_MS = 15 * 60_000;

// sent3: how often the reader of views is right, class by class (register 2026-12-31-sent3-who-says-what-and-why, "bar"). Pure.
import { isOutsideView, REASONS, SPEAKERS, type ViewRead } from "./types.ts";
import type { ClassScore } from "./part.ts";

export const FIELDS = ["holds", "speaker", "direction", "reason", "span", "sure"] as const;
export type Label = Pick<ViewRead, (typeof FIELDS)[number]>;
export const BAR = { right: 0.8, low: 0.7, least: 20, z: 1.6448536 } as const;
/** The lower end of the 90% range (Wilson). */
export function wilson90(right: number, n: number): number | null {
  if (!n) return null;
  const p = right / n, z2 = BAR.z ** 2;
  return (p + z2 / (2 * n) - BAR.z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / (1 + z2 / n);
}
const CLASSES: ReadonlyArray<readonly [(typeof FIELDS)[number], readonly string[]]> = [
  ["speaker", SPEAKERS.filter((s) => s !== "company")], ["direction", ["up", "down", "mixed"]], ["reason", REASONS], ["span", ["short", "middle", "long"]], ["sure", ["may", "will"]],
];
const outside = (l: Label): boolean => isOutsideView({ ...l, name: null, action: false });

/** "holds:view" is the outside view; every other class is judged only where the reader says there is one, and is wrong where the label finds none. */
export function judgeViews(pairs: ReadonlyArray<{ label: Label; read: Label }>): Record<string, ClassScore> {
  const out: Record<string, ClassScore> = {};
  const put = (key: string, said: (r: Label) => boolean) => {
    const n = pairs.filter((p) => said(p.read)).length, right = pairs.filter((p) => said(p.read) && said(p.label)).length, labelled = pairs.filter((p) => said(p.label)).length;
    const low = wilson90(right, n);
    out[key] = { n, right, low: low == null ? null : Math.round(low * 1e4) / 1e4, passed: n >= BAR.least && right / n >= BAR.right && low! >= BAR.low, labelled, found: right };
  };
  put("holds:view", outside);
  for (const [field, list] of CLASSES) for (const c of list) put(`${field}:${c}`, (r) => outside(r) && r[field] === c);
  return out;
}

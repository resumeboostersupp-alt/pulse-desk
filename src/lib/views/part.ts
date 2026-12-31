// sent3: "What people are saying" on an asset's page: the counted views in plain words (register
// 2026-12-31-sent3-who-says-what-and-why, "display"). Pure. Only classes that passed the one judging are shown or counted;
// a view whose direction or reason did not pass is still a view, without the part that did not pass.
import { countOnce, type Said, type Voice } from "./once.ts";
import type { Reason, Speaker } from "./types.ts";

export type ClassScore = { n: number; right: number; low: number | null; passed: boolean; labelled: number; found: number };
export type Passed = Readonly<Record<string, ClassScore | undefined>>;
export const ENOUGH = 3;
export const has = (p: Passed, cls: string): boolean => p[cls]?.passed === true;

export const REASON_SAID: Record<Reason, string> = {
  results: "its results", forecast: "its forecast or growth", price: "the price is already high or low", demand: "demand", costs: "costs", rates: "interest rates and inflation", rules: "rules and courts",
  deal: "a deal", product: "a product or technology", supply: "supply", war: "war and trade", flows: "money moving in or out", chart: "the chart",
};
export const SPEAKER_SAID: Record<Exclude<Speaker, "company">, string> = { analyst: "analyst", economist: "economist", fund: "investor", official: "official", journalist: "the outlet itself" };

export type ViewLine = { title: string; url: string; at: string; outlet: string; who: string | null; kind: string | null };
export type Side = { n: number; /** The most frequent reasons that passed, two at most, each with its newest headline. */ reasons: Array<{ reason: Reason; said: string; n: number; line: ViewLine }>; /** Without a reason we can name: the newest headlines, so that a side shows two lines when it has them. */ others: ViewLine[] };
export type ViewsPart = { at: string; days: number; total: number; enough: boolean; up: Side; down: Side; mixed: number; noDirection: number; toldAgain: number; headlines: number; /** Times of the counted views, for the move before them. */ times: string[]; /** True when both "up" and "down" passed, so a lean may be said. */ lean: boolean; rightOf: { n: number; right: number } };

const line = (v: Voice, passed: Passed): ViewLine => ({ title: v.title, url: v.url, at: v.at, outlet: v.outlet, who: v.who, kind: v.read.speaker !== "unsure" && v.read.speaker !== "company" && has(passed, `speaker:${v.read.speaker}`) ? SPEAKER_SAID[v.read.speaker] : null });

function side(voices: readonly Voice[], passed: Passed): Side {
  const by = new Map<Reason, Voice[]>();
  for (const v of voices) if (v.read.reason !== "none" && has(passed, `reason:${v.read.reason}`)) by.set(v.read.reason, [...(by.get(v.read.reason) ?? []), v]);
  const reasons = [...by].sort((a, b) => b[1].length - a[1].length || Date.parse(b[1][0].at) - Date.parse(a[1][0].at)).slice(0, 2).map(([reason, vs]) => ({ reason, said: REASON_SAID[reason], n: vs.length, line: line(vs[0], passed) }));
  const used = new Set(reasons.map((r) => r.line.url));
  return { n: voices.length, reasons, others: voices.filter((v) => !used.has(v.url)).slice(0, Math.max(0, 2 - reasons.length)).map((v) => line(v, passed)) };
}

/** Null when "outside view" itself did not pass: then nothing of this is shown anywhere. */
export function viewsPart(said: readonly Said[], now: number, passed: Passed): ViewsPart | null {
  const base = passed["holds:view"];
  if (!base?.passed) return null;
  const { voices, headlines, toldAgain } = countOnce(said, now);
  const lean = has(passed, "direction:up") && has(passed, "direction:down");
  const dir = (d: "up" | "down") => (lean ? voices.filter((v) => v.read.direction === d) : []);
  const mixed = lean && has(passed, "direction:mixed") ? voices.filter((v) => v.read.direction === "mixed").length : 0;
  const up = dir("up"), down = dir("down");
  return { at: new Date(now).toISOString(), days: 7, total: voices.length, enough: voices.length >= ENOUGH, up: side(up, passed), down: side(down, passed), mixed, noDirection: voices.length - up.length - down.length - mixed, toldAgain, headlines, times: voices.map((v) => v.at), lean, rightOf: { n: base.n, right: base.right } };
}

/** "7 people or firms outside the company spoke: 5 expect it to rise or do well, 1 to fall or do badly, 1 gave no direction." */
export function viewsLine(p: ViewsPart): string {
  if (!p.enough) return `Not enough people have said anything in the last ${p.days} days (${p.total === 0 ? "nobody" : p.total === 1 ? "one view" : `${p.total} views`}; we ask for ${ENOUGH}).`;
  if (!p.lean) return `${p.total} views from outside in the last ${p.days} days.`;
  const parts = [`${p.up.n} good`, `${p.down.n} bad`, ...(p.mixed ? [`${p.mixed} both ways`] : []), ...(p.noDirection ? [`${p.noDirection} not clear`] : [])];
  return `${p.total} views from outside in the last ${p.days} days: ${parts.join(", ")}.`;
}
export function leanSaid(p: ViewsPart): string {
  if (!p.enough || !p.lean) return "";
  const n = p.up.n + p.down.n;
  if (n < ENOUGH) return "Too few say which way.";
  return p.up.n >= 2 * p.down.n ? "Most are good." : p.down.n >= 2 * p.up.n ? "Most are bad." : "They do not agree.";
}

/** The asset's move over the five closes that ended with the last close before each view: the plain mean and how many views had one. */
export function moveBefore(closes: ReadonlyArray<readonly [day: string, close: number]>, times: readonly string[], n = 5): { mean: number; views: number } | null {
  const c = closes.filter(([, x]) => Number.isFinite(x) && x > 0).sort((a, b) => a[0].localeCompare(b[0])), moves: number[] = [];
  for (const t of times) {
    const day = t.slice(0, 10);
    // A close of the view's own day may come after the view: only earlier days count.
    let i = -1;
    for (let k = 0; k < c.length && c[k][0] < day; k++) i = k;
    // A chart that stops more than a week before the view says nothing about the days before it.
    if (i >= n && Date.parse(day) - Date.parse(c[i][0]) <= 7 * 86_400_000) moves.push(c[i][1] / c[i - n][1] - 1);
  }
  return moves.length ? { mean: moves.reduce((a, b) => a + b, 0) / moves.length, views: moves.length } : null;
}
export function beforeSaid(m: { mean: number; views: number } | null, total: number): string | null {
  if (!m) return null;
  const pct = Math.abs(m.mean * 100), way = m.mean > 0 ? "risen" : "fallen";
  return `${pct < 0.05 ? "The price had hardly moved" : `The price had already ${way} ${pct.toFixed(1)}% on average`} in the five trading days before these views${m.views < total ? ` (${m.views} of ${total} had prices)` : ""}. Views often follow the price.`;
}
export const NOT_SHOWN_TO_PREDICT = "This has not been shown to predict the price.";

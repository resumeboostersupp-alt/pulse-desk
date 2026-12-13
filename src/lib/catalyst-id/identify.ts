// identify(): one stored item in, one typed reading out (or null when it is not a catalyst). Pure.
import { ACCURACY, MIN_HELDOUT, PRECISION_BAR } from "./accuracy-results.ts";
import { magnitudeOf, phaseIn } from "./magnitude.ts";
import { readText } from "./rules.ts";
import { readCalendar, readForm, readHalt, readItems } from "./structured.ts";
import type { CatalystType, Confidence, Identified, IdInput, SizeContext, SourceKind, Timing } from "./types.ts";

/** A text-ruled type is firm only when its measured held-out precision clears the bar on enough cases. */
export function textConfidence(type: CatalystType): Confidence {
  const a = ACCURACY.heldout.byType[type];
  return a && a.predicted >= MIN_HELDOUT && a.precision != null && a.precision >= PRECISION_BAR ? "firm" : "possible";
}

const SCHEDULED: ReadonlySet<CatalystType> = new Set<CatalystType>(["earnings"]);
const nyDay = (at: string | null): string | null => {
  if (!at) return null;
  const ms = Date.parse(at);
  if (!Number.isFinite(ms)) return /^\d{4}-\d{2}-\d{2}/.test(at) ? at.slice(0, 10) : null;
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
};
const laneKind = (lane: string): SourceKind => (lane === "press" ? "press" : lane === "regulator" ? "regulator" : "news");

function fromText(title: string, snippet: string, ctx: SizeContext, base: { symbol: string | null; day: string | null; sourceKind: SourceKind; sourceId: string }): Identified | null {
  const read = readText(title, snippet);
  if (read.solicitation) {
    return { type: "solicitation", subtype: "law_firm", direction: "unknown", magnitude: {}, timing: "surprise", confidence: textConfidence("solicitation"), matched: [read.solicitation], also: [], pumpPattern: false, echo: false, ...base };
  }
  const [top, ...rest] = read.hits;
  if (!top) return null;
  const guidance = top.type === "earnings" ? rest.find((h) => h.type === "guidance") : undefined;
  const timing: Timing = SCHEDULED.has(top.type) ? "scheduled" : "surprise";
  return {
    type: top.type,
    subtype: top.subtype,
    direction: top.direction === "unknown" && guidance ? guidance.direction : top.direction,
    magnitude: magnitudeOf(`${title}. ${snippet}`, ctx),
    timing,
    confidence: textConfidence(top.type),
    matched: guidance ? [...top.matched, ...guidance.matched] : top.matched,
    also: [...new Set(rest.map((h) => h.type))].filter((t) => t !== top.type),
    pumpPattern: !!top.pump || rest.some((h) => h.pump),
    echo: read.echo,
    ...base,
  };
}

/** The reading of one stored item, or null. `ctx` puts a stated dollar figure in proportion when the company's size is known. */
export function identify(input: IdInput, ctx: SizeContext = {}): Identified | null {
  switch (input.kind) {
    case "news":
      return fromText(input.title, input.snippet, ctx, { symbol: input.tickers[0] ?? null, day: nyDay(input.at), sourceKind: laneKind(input.lane), sourceId: input.id });
    case "filing": {
      const base = { symbol: input.symbol, day: input.day, sourceKind: "filing" as const, sourceId: `${input.form}:${input.day}` };
      const code = readForm(input.form) ?? (/^8-K/i.test(input.form) ? readItems(input.items) : null);
      const text = input.headline ? fromText(input.headline, "", ctx, base) : null;
      if (code && text && text.type !== "solicitation") {
        // The item code decides the type unless it is a coarse one; the exhibit headline refines it.
        const useText = code.confidence === "possible" || text.type === code.type;
        if (useText) return { ...text, confidence: text.type === code.type ? "firm" : text.confidence, matched: [{ rule: "filing code", text: code.why }, ...text.matched] };
        return { type: code.type, subtype: code.subtype, direction: code.direction, magnitude: text.magnitude, timing: code.timing, confidence: code.confidence, matched: [{ rule: "filing code", text: code.why }], also: [text.type], pumpPattern: text.pumpPattern, echo: false, ...base };
      }
      if (code) return { type: code.type, subtype: code.subtype, direction: code.direction, magnitude: {}, timing: code.timing, confidence: code.confidence, matched: [{ rule: "filing code", text: code.why }], also: [], pumpPattern: false, echo: false, ...base };
      return text && text.type !== "solicitation" ? text : null;
    }
    case "halt": {
      const code = readHalt(input.code);
      return code ? { type: code.type, subtype: code.subtype, direction: code.direction, magnitude: {}, timing: code.timing, confidence: code.confidence, matched: [{ rule: "halt code", text: code.why }], also: [], pumpPattern: false, echo: false, symbol: input.symbol, day: input.day, sourceKind: "halt", sourceId: `${input.symbol}:${input.day}:${input.code}` } : null;
    }
    case "calendar": {
      const code = readCalendar(input.calendarKind, input.title);
      return code ? { type: code.type, subtype: code.subtype, direction: code.direction, magnitude: {}, timing: code.timing, confidence: code.confidence, matched: [{ rule: "calendar row", text: code.why }], also: [], pumpPattern: false, echo: false, symbol: input.symbol, day: input.date, sourceKind: "calendar", sourceId: `${input.calendarKind}:${input.symbol ?? ""}:${input.date}` } : null;
    }
    case "fda-approval":
      return { type: "fda", subtype: "approval", direction: "positive", magnitude: {}, timing: "surprise", confidence: "firm", matched: [{ rule: "openFDA approval row", text: `${input.brand}${input.priority ? " (priority review)" : ""}` }], also: [], pumpPattern: false, echo: false, symbol: input.symbol, day: input.date, sourceKind: "registry", sourceId: `openfda:${input.brand}:${input.date}` };
    case "fda-recall":
      return { type: "legal", subtype: "recall", direction: "negative", magnitude: {}, timing: "surprise", confidence: "firm", matched: [{ rule: "openFDA recall row", text: input.product.slice(0, 80) }], also: [], pumpPattern: false, echo: false, symbol: input.symbol, day: input.date, sourceKind: "registry", sourceId: `openfda-recall:${input.firm}:${input.date}` };
    case "trial": {
      const phase = phaseIn(input.title);
      return { type: "trial", subtype: "primary_completion", direction: "unknown", magnitude: phase ? { phase } : {}, timing: "scheduled", confidence: "firm", matched: [{ rule: "ClinicalTrials.gov row", text: `${input.nct}: main results ${input.estimated ? "expected" : "completed"} ${input.date}` }], also: [], pumpPattern: false, echo: false, symbol: input.symbol, day: input.date, sourceKind: "registry", sourceId: input.nct };
    }
    case "award": {
      const magnitude = input.amount != null && input.amount > 0 ? { dollars: input.amount, ...(ctx.capUsd ? { pctOfCap: (input.amount / ctx.capUsd) * 100 } : {}), ...(ctx.revenueUsd ? { pctOfRevenue: (input.amount / ctx.revenueUsd) * 100 } : {}) } : {};
      return { type: "contract", subtype: "government_award", direction: "positive", magnitude, timing: "surprise", confidence: "firm", matched: [{ rule: "USAspending award row", text: `${input.agency}: ${input.description}`.slice(0, 120) }], also: [], pumpPattern: false, echo: false, symbol: input.symbol, day: input.date, sourceKind: "registry", sourceId: `award:${input.id}` };
    }
  }
}

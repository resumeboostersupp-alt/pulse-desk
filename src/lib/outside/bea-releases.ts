// The latest published quarterly change in real GDP and the latest monthly PCE price index (headline and core), for
// questions on the next GDP or PCE release. Context only: the last released figure, never a chance (the GDPNow and
// Cleveland Fed readers carry the forecasts).
//
// src21 (2026-12-28): the figures are BEA's, read from FRED's copy of them (src21/bea-fred.ts, kept by the collector). The
// request this file made to apps.bea.gov is gone: that site's robots.txt asks every program to stay out. A question page
// makes no outside request here. parseBeaResponse still reads BEA's own answer shape for the tests of the wording.

import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";
import { percents, withoutMonthlyReport } from "./bls.ts";
import { BEA_FRED_SERIES, seriesPage, type BeaKept, type FigureKey } from "../src21/bea-fred.ts";

const GDP_PAGE = "https://www.bea.gov/data/gdp/gross-domestic-product";
const PCE_PAGE = "https://www.bea.gov/data/personal-consumption-expenditures-price-index";

export type BeaRow = { line: string; description: string; period: string; value: number };
export type BeaTable = { rows: BeaRow[]; updated: string | null };

/** "2026Q3" → { year, q }, "2026M10"/"2026M1" → { year, m (0-11) }. */
export function parsePeriod(p: string): { year: number; q?: number; m?: number } | null {
  let mm = p.match(/^(\d{4})Q([1-4])$/);
  if (mm) return { year: Number(mm[1]), q: Number(mm[2]) };
  mm = p.match(/^(\d{4})M(\d{1,2})$/);
  if (mm && Number(mm[2]) >= 1 && Number(mm[2]) <= 12) return { year: Number(mm[1]), m: Number(mm[2]) - 1 };
  return null;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** A "Last updated: February 5, 2026" / "LastRevised: October 30, 2026" date in the notes, as YYYY-MM-DD. */
export function noteDate(notes: unknown): string | null {
  if (!Array.isArray(notes)) return null;
  for (const n of notes) {
    const t = typeof (n as { NoteText?: unknown })?.NoteText === "string" ? (n as { NoteText: string }).NoteText : "";
    const m = t.match(/last\s*(?:revised|updated)(?:\s+on)?\s*:?\s*([A-Z][a-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})/i);
    if (!m) continue;
    const mi = MONTHS.findIndex((x) => x.toLowerCase().startsWith(m[1].toLowerCase().slice(0, 3)));
    if (mi < 0) continue;
    return `${m[3]}-${String(mi + 1).padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  }
  return null;
}

/** The data rows of a GetData response. Null on an error result or any shape this does not recognise. */
export function parseBeaResponse(json: unknown, table: string): BeaTable | null {
  const results = (json as { BEAAPI?: { Results?: unknown; Error?: unknown } } | null)?.BEAAPI?.Results as
    | { Data?: unknown; Notes?: unknown; Error?: unknown }
    | Array<{ Data?: unknown; Notes?: unknown }>
    | undefined;
  if (!results) return null;
  const r = Array.isArray(results) ? results[0] : results;
  if (!r || (r as { Error?: unknown }).Error || !Array.isArray(r.Data)) return null;
  const rows: BeaRow[] = [];
  for (const raw of r.Data) {
    const d = raw as { TableName?: unknown; LineNumber?: unknown; LineDescription?: unknown; TimePeriod?: unknown; DataValue?: unknown };
    if (typeof d?.TableName === "string" && d.TableName !== table) continue;
    if (typeof d?.TimePeriod !== "string" || !parsePeriod(d.TimePeriod)) continue;
    const v = typeof d.DataValue === "string" ? Number(d.DataValue.replace(/,/g, "")) : typeof d.DataValue === "number" ? d.DataValue : NaN;
    if (!Number.isFinite(v)) continue;
    rows.push({ line: String(d.LineNumber ?? ""), description: typeof d.LineDescription === "string" ? d.LineDescription.trim() : "", period: d.TimePeriod, value: v });
  }
  return rows.length ? { rows, updated: noteDate(r.Notes) } : null;
}

function order(a: BeaRow, b: BeaRow): number {
  const pa = parsePeriod(a.period)!;
  const pb = parsePeriod(b.period)!;
  return pb.year - pa.year || (pb.q ?? pb.m ?? 0) - (pa.q ?? pa.m ?? 0);
}

/** One line's rows, newest first. */
export function lineRows(t: BeaTable, pick: (r: BeaRow) => boolean): BeaRow[] {
  return t.rows.filter(pick).sort(order);
}

const NON_US =
  /\b(uk|u\.k\.|britain|british|england|euro ?zone|euro area|europe\w*|eu|canada|canadian|japan\w*|china|chinese|germany|german|australia\w*|new zealand|india|mexico|brazil|france|french|italy|spain|korea\w*|russia\w*|turkey|switzerland|swiss|world|global|state|county|metro\w*)\b/i;

export type BeaMatch = { topic: "gdp" } | { topic: "pce"; core: boolean; measure: "mom" | "yoy" };

/** Whether a question is about US GDP or the PCE price index, and which figure. */
export function matchBeaQuestion(q: Pick<OutsideQuestion, "title" | "rules" | "outcomes">): BeaMatch | null {
  const t = q.title ?? "";
  if (NON_US.test(t)) return null;
  if (/\bgdp\b|gross domestic product/i.test(t)) {
    if (/\bgdp ?now\b|per capita|nominal|by industry|\bgdi\b|deflator|price index/i.test(t)) return null;
    return { topic: "gdp" };
  }
  if (/\bpce\b|personal consumption expenditures?/i.test(t)) {
    if (/\b(spending|outlays|real|income|saving)\b/i.test(t) && !/\b(price|inflation|index)\b/i.test(t)) return null;
    const core = /\bcore\b|excluding food|ex(?:\.|cl\.?)? food|less food/i.test(t);
    const YOY = /year[- ]over[- ]year|\byoy\b|12[- ]month|twelve[- ]month|annual(?!ized)|from a year (?:earlier|ago)/i;
    const MOM = /month[- ]over[- ]month|\bm\/?o\/?m\b|monthly|one[- ]month|from the (?:previous|prior) month/i;
    const ty = YOY.test(t), tm = MOM.test(t);
    let measure: "mom" | "yoy" | null = ty !== tm ? (ty ? "yoy" : "mom") : null;
    if (!measure) {
      const rules = withoutMonthlyReport(q.rules ?? "");
      const ry = YOY.test(rules), rm = MOM.test(rules);
      if (ry !== rm) measure = ry ? "yoy" : "mom";
    }
    const xs = percents(`${t} ${(q.outcomes ?? []).map((o) => o.label).join(" ")}`);
    const looksMom = xs.length > 0 && xs.every((x) => Math.abs(x) <= 1.2);
    const looksYoy = xs.length > 0 && xs.every((x) => x >= 1.5);
    if (!measure) measure = looksMom ? "mom" : looksYoy ? "yoy" : null;
    else if ((measure === "mom" && looksYoy) || (measure === "yoy" && looksMom)) return null;
    if (!measure) return null;
    return { topic: "pce", core, measure };
  }
  return null;
}

const sign = (x: number) => `${x > 0 ? "+" : x < 0 ? "-" : ""}${Math.abs(x).toFixed(1)}`;
const pct = (newer: number, older: number) => Math.round(((newer / older - 1) * 100 + 1e-9) * 10) / 10;
const qName = (p: string) => {
  const x = parsePeriod(p)!;
  return x.q ? `Q${x.q} ${x.year}` : `${MONTHS[x.m!]} ${x.year}`;
};
const released = (d: string | null) => (d ? `BEA's table says it was last updated ${d}. ` : "");

/** Which of FRED's three kept series a question asks for. */
const figureOf = (m: BeaMatch): FigureKey => (m.topic === "gdp" ? "gdp" : m.core ? "corePce" : "pce");

/** FRED's kept series as the table the wording below reads. Null when that series is not kept. Pure. */
export function tableFromFred(m: BeaMatch, kept: Pick<BeaKept, "figures"> | null | undefined): BeaTable | null {
  const key = figureOf(m);
  const f = kept?.figures?.[key];
  if (!f || !Array.isArray(f.points)) return null;
  const description = key === "gdp" ? "Gross domestic product" : key === "pce" ? "Personal consumption expenditures (PCE)" : "PCE excluding food and energy";
  const rows = f.points
    .filter((p) => /^\d{4}-\d{2}-\d{2}$/.test(p.d) && Number.isFinite(p.v))
    .map((p) => ({ line: "1", description, period: key === "gdp" ? `${p.d.slice(0, 4)}Q${Math.floor((Number(p.d.slice(5, 7)) - 1) / 3) + 1}` : `${p.d.slice(0, 4)}M${Number(p.d.slice(5, 7))}`, value: p.v }));
  return rows.length ? { rows, updated: f.updated } : null;
}

/** The same read, saying it came through FRED and linking there. Pure. */
export function viaFred(m: BeaMatch, read: OutsideRead): OutsideRead {
  const id = BEA_FRED_SERIES.find((x) => x.key === figureOf(m))!.id;
  return {
    ...read,
    source: "US Bureau of Economic Analysis, through FRED",
    url: seriesPage(id),
    detail: read.detail
      .replace(", as in BEA's Table 1.1.1", ` (FRED series ${id})`)
      .replace("BEA's monthly price index (Table 2.8.4)", `BEA's monthly price index (FRED series ${id})`)
      .replace("BEA's table says it was last updated", "FRED last changed its copy on"),
  };
}

/** The read for a matched question. Pure. */
export function buildBeaRead(m: BeaMatch, table: BeaTable, now: number): OutsideRead | null {
  const already = "This is the last figure already published, not a forecast of the next one, and BEA revises each quarter's and month's figures in later releases.";
  const asOf = table.updated ? new Date(`${table.updated}T12:00:00Z`).toISOString() : new Date(now).toISOString();
  if (m.topic === "gdp") {
    const rows = lineRows(table, (r) => r.line === "1" || /^gross domestic product$/i.test(r.description)).filter((r) => parsePeriod(r.period)?.q);
    if (rows.length < 2) return null;
    const [a, b] = rows;
    return {
      id: "bea-gdp",
      source: "US Bureau of Economic Analysis",
      url: GDP_PAGE,
      label: "US real GDP: latest published change (annual rate)",
      value: `${sign(a.value)}% in ${qName(a.period)}, after ${sign(b.value)}% in ${qName(b.period)}`,
      detail: `Percent change from the quarter before, seasonally adjusted and expressed at an annual rate, as in BEA's Table 1.1.1. ${released(table.updated)}${already}`,
      asOf,
    };
  }
  const pick = m.core ? (r: BeaRow) => /^PCE excluding food and energy$/i.test(r.description) : (r: BeaRow) => /^Personal consumption expenditures(?: \(PCE\))?$/i.test(r.description);
  const rows = lineRows(table, pick).filter((r) => parsePeriod(r.period)?.m != null);
  if (rows.length < 3) return null;
  const name = m.core ? "Core PCE prices (excluding food and energy)" : "PCE prices";
  if (m.measure === "mom") {
    const [a, b, c] = rows;
    return {
      id: "bea-pce",
      source: "US Bureau of Economic Analysis",
      url: PCE_PAGE,
      label: `${name}: latest published change from the month before`,
      value: `${sign(pct(a.value, b.value))}% in ${qName(a.period)}, after ${sign(pct(b.value, c.value))}% in ${qName(b.period)}`,
      detail: `Worked out from BEA's monthly price index (Table 2.8.4), rounded to one decimal as BEA publishes; BEA's own rounded figure can differ by 0.1 in rare cases. ${released(table.updated)}${already}`,
      asOf,
    };
  }
  const yearAgo = (r: BeaRow) => {
    const p = parsePeriod(r.period)!;
    return rows.find((x) => {
      const px = parsePeriod(x.period)!;
      return px.year === p.year - 1 && px.m === p.m;
    });
  };
  const [a, b] = rows;
  const ay = yearAgo(a), by = yearAgo(b);
  if (!ay || !by) return null;
  return {
    id: "bea-pce",
    source: "US Bureau of Economic Analysis",
    url: PCE_PAGE,
    label: `${name}: latest published change from a year earlier`,
    value: `${sign(pct(a.value, ay.value))}% in ${qName(a.period)}, after ${sign(pct(b.value, by.value))}% in ${qName(b.period)}`,
    detail: `Worked out from BEA's monthly price index (Table 2.8.4), rounded to one decimal as BEA publishes. ${released(table.updated)}${already}`,
    asOf,
  };
}

export const beaReleasesReader: OutsideReader = async (question, now) => {
  try {
    const m = matchBeaQuestion(question);
    if (!m) return [];
    const { keptBea } = await import("../src21/feeds.server.ts");
    const kept = await keptBea({ now });
    const table = tableFromFred(m, kept?.data);
    const read = table && kept ? buildBeaRead(m, table, Date.parse(kept.readAt)) : null;
    return read ? [viaFred(m, read)] : [];
  } catch {
    return [];
  }
};

export default beaReleasesReader;

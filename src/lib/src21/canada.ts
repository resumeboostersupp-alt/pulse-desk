// src21 (2026-12-28): the Bank of Canada's policy rate from the Bank for International Settlements' table of central bank
// policy rates (stats.bis.org, WS_CBPOL), which the site already reads for forty banks (outside/market-wide.ts) and whose
// figures may be reused with the BIS named. It replaces www.bankofcanada.ca, whose terms page could not be read (owner
// stop, 2026-12-28). One request: three years of Canada's daily values, kept as the days the rate changed. The BIS
// updates the table about weekly, so the newest day can be a week or two old and a decision after it is not in it: every
// place that shows the rate shows its day. Pure.
import type { BankData, Point } from "../outside/central-banks.ts";

export const CANADA_KEY = "feed:bis-canada";
export const CANADA_SOURCE = "Bank for International Settlements (central bank policy rates)";
/** Older than this the rate is not shown as the rate now. */
export const CANADA_STALE_DAYS = 21;
export const canadaUrl = (start: string) => `https://stats.bis.org/api/v1/data/WS_CBPOL/D.CA?startPeriod=${start}&format=csv&detail=dataonly`;

export type CanadaKept = { /** The first value and each day it changed, oldest first. */ steps: Point[]; last: Point };

const cells = (line: string) => line.split(",").map((c) => c.trim().replace(/^"|"$/g, ""));

export function parseCanada(csv: unknown): CanadaKept | null {
  const lines = (typeof csv === "string" ? csv : "").trim().split(/\r?\n/);
  const head = cells(lines[0] ?? "");
  const [f, a, t, v] = ["FREQ", "REF_AREA", "TIME_PERIOD", "OBS_VALUE"].map((h) => head.indexOf(h));
  if (a < 0 || t < 0 || v < 0) return null;
  const points: Point[] = [];
  for (const line of lines.slice(1)) {
    const c = cells(line);
    if (c[a] !== "CA" || (f >= 0 && c[f] !== "D") || !/^\d{4}-\d{2}-\d{2}$/.test(c[t] ?? "") || !c[v]) continue;
    const value = Number(c[v]);
    // A policy rate outside this range is a unit or column fault, not a rate.
    if (Number.isFinite(value) && value >= -2 && value <= 25) points.push({ date: c[t], value });
  }
  points.sort((x, y) => x.date.localeCompare(y.date));
  if (!points.length) return null;
  return { steps: points.filter((p, i) => i === 0 || Math.abs(p.value - points[i - 1].value) > 1e-9), last: points[points.length - 1] };
}

/** What an answer lacks for parseCanada and canadaBank, in words; empty when it has everything (the dry read only). */
export function canadaMissing(csv: unknown, today: string): string[] {
  const text = typeof csv === "string" ? csv.trim() : "";
  if (!text) return ["an answer with anything in it"];
  if (text.startsWith("<")) return [/^<!doctype html|^<html/i.test(text) ? "a table: this is a web page" : "a table: this is XML"];
  const lines = text.split(/\r?\n/);
  const head = cells(lines[0]);
  const gone = ["REF_AREA", "TIME_PERIOD", "OBS_VALUE"].filter((h) => !head.includes(h));
  if (gone.length) return gone.map((h) => `the column ${h}`);
  if (lines.length < 2) return ["any row under the column names"];
  const kept = parseCanada(csv);
  if (!kept) return [`a daily row for Canada with a day and a rate (${lines.length - 1} rows came)`];
  return canadaBank(kept, today) ? [] : [`a rate newer than ${CANADA_STALE_DAYS} days (the newest is from ${kept.last.date})`];
}

/** The kept steps in the shape the central-bank readers use; null when the newest day is too old. */
export function canadaBank(kept: CanadaKept | null | undefined, today: string): BankData | null {
  if (!kept?.last || !Array.isArray(kept.steps) || !kept.steps.length) return null;
  if ((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${kept.last.date}T00:00:00Z`)) / 86_400_000 > CANADA_STALE_DAYS) return null;
  const steps = kept.steps.filter((p) => p.date < kept.last.date);
  return { policy: [...steps, kept.last], overnight: [] };
}

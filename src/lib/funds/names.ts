// fund1 (2026-12-30-fund1-what-funds-hold, "tickers"): a holding's ticker, from the open identifier in the filing, else from
// name and class, with a price beside it where one is stored. A match is a claim: 200 are drawn by lot and read before names
// are shown as matched. The holding's own number is never given out. Pure.
import { createHash } from "node:crypto";

export const NAMES_VERSION = 1, NAME_LOT = 200, NAME_WRONG = 4, PRICE_NEAR = 0.1;
/** Common words written one way; the empty ones are dropped. */
const ONE: Record<string, string> = {
  INCORPORATED: "", INC: "", CORPORATION: "", CORP: "", COMPANY: "", COMPANIES: "", COS: "", CO: "", LIMITED: "", LTD: "", LTDA: "", PLC: "", LLC: "", LP: "", SA: "", NV: "", AG: "", SE: "", THE: "", DEL: "", NEW: "", OF: "", AND: "", "&": "",
  HLDGS: "HOLDING", HLDG: "HOLDING", HOLDINGS: "HOLDING", GRP: "GROUP", INTL: "INTERNATIONAL", INTERNATL: "INTERNATIONAL", TECH: "TECHNOLOGY", TECHNOLOGIES: "TECHNOLOGY", TECHS: "TECHNOLOGY", PHARMACEUTICALS: "PHARMA", PHARMACEUTICAL: "PHARMA", PHARMACEUTIC: "PHARMA", THERAPEUTICS: "THERAPEUTIC",
  SYS: "SYSTEM", SYSTEMS: "SYSTEM", SVCS: "SERVICE", SVC: "SERVICE", SERVICES: "SERVICE", FINL: "FINANCIAL", FIN: "FINANCIAL", BANCORPORATION: "BANCORP", BK: "BANK", MTRS: "MOTOR", MOTORS: "MOTOR", LABS: "LABORATORY", LABORATORIES: "LABORATORY", LAB: "LABORATORY", COMMUNICATIONS: "COMMUNICATION", COMMUNICATNS: "COMMUNICATION", COMM: "COMMUNICATION",
  RES: "RESOURCE", RESOURCES: "RESOURCE", PPTYS: "PROPERTY", PROPERTIES: "PROPERTY", PPTY: "PROPERTY", RLTY: "REALTY", TR: "TRUST", INDS: "INDUSTRY", INDUSTRIES: "INDUSTRY", INDL: "INDUSTRIAL", MFG: "MANUFACTURING", NATL: "NATIONAL", AMER: "AMERICA", AMERN: "AMERICAN", ENTMT: "ENTERTAINMENT", MGMT: "MANAGEMENT", MATLS: "MATERIAL", MATERIALS: "MATERIAL", PRODS: "PRODUCT", PRODUCTS: "PRODUCT", SOLUTIONS: "SOLUTION", STORES: "STORE", BRANDS: "BRAND", ENTERPRISES: "ENTERPRISE", ENTPRS: "ENTERPRISE", PLATFORMS: "PLATFORM", NETWORKS: "NETWORK", INSTRS: "INSTRUMENT", INSTRUMENTS: "INSTRUMENT", SCIENCES: "SCIENCE", ELEC: "ELECTRIC", PWR: "POWER", CTLS: "CONTROL", CTRL: "CONTROL", CONTROLS: "CONTROL", GENL: "GENERAL", STL: "STEEL", CHEMS: "CHEMICAL", CHEMICALS: "CHEMICAL", PETE: "PETROLEUM", AIRLS: "AIRLINE", AIRLINES: "AIRLINE",
};
/** Words that say which paper it is, not whose. */
const PAPER = /\b(COMMON|ORDINARY SHARES?|CAPITAL STOCK|STOCK|STK|COM|COMSTK|SHARES|SHS|ORD|CLASS [A-Z]|CL [A-Z]|SER(IES)? [A-Z]|SPONSORED|SPONS?|UNSPONSORED|ADR|ADS|AMERICAN DEPOSITARY|DEPOSITARY|NEW YORK REGISTRY|NY REG)\b.*$/;
export function plainName(raw: string): string {
  const up = raw.toUpperCase().replace(/\(.*?\)/g, " ").replace(/['’.]/g, "").replace(/\s[-–]\s.*$/, " ").replace(/[^A-Z0-9& ]+/g, " ").replace(/\s+/g, " ").trim(), cut = up.replace(PAPER, "").trim() || up;
  return cut.split(" ").map((w) => ONE[w] ?? w).filter(Boolean).join(" ");
}
/** The class letter a name or a class says, "" when it says none. */
export const classLetter = (s: string): string => /\b(?:CLASS|CL|SER|SERIES)\s+([A-Z])\b/.exec(s.toUpperCase())?.[1] ?? "";
export type PaperKind = "stock" | "adr" | "fund" | "other";
export function paperKind(name: string, cls: string): PaperKind {
  const t = `${name} ${cls}`.toUpperCase();
  if (/\b(NOTE|BOND|DEBT|WTS?|WARRANTS?|RIGHTS?|RTS?|UNITS?|PFD|PREFERRED|CONV|DBCV|PRF)\b/.test(cls.toUpperCase())) return "other";
  if (/\b(ETF|ETN|INDEX|ISHARES|SPDR|PROSHARES|VANGUARD|FUND|FD|FDS)\b/.test(t)) return "fund";
  return /\b(ADR|ADS|DEPOSITARY|SPON\w*)\b/.test(cls.toUpperCase()) ? "adr" : "stock";
}
export type Holding = { s: number; name: string; cls: string; figi: string | null; ref: number | null };
/** kind: the listing master's code (s stock, a ADR, f fund, ...). close: a stored close of that quarter end, when there is one. */
export type Listed = { id: string; symbol: string; name: string; kind: string; figi: string | null; close: number | null };
export type Match = { s: number; id: string; symbol: string; how: "identifier" | "name and price" | "name" };
export type NoMatch = { s: number; why: "no such name" | "several listings of that name" | "the price does not agree" | "not a stock or fund" };
const FIT: Record<PaperKind, readonly string[]> = { stock: ["s", "a"], adr: ["a", "s"], fund: ["f"], other: [] };
export function matchAll(holdings: readonly Holding[], listed: readonly Listed[]): { matched: Match[]; not: NoMatch[] } {
  const figi = new Map<string, Listed[]>(), names = new Map<string, Listed[]>(), add = (m: Map<string, Listed[]>, k: string, l: Listed) => { if (k) (m.get(k) ?? m.set(k, []).get(k)!).push(l); };
  for (const l of listed) { add(figi, l.figi ?? "", l); add(names, plainName(l.name), l); }
  const matched: Match[] = [], not: NoMatch[] = [];
  for (const h of holdings) {
    const f = h.figi ? figi.get(h.figi) : undefined;
    if (f?.length === 1) { matched.push({ s: h.s, id: f[0].id, symbol: f[0].symbol, how: "identifier" }); continue; }
    const kind = paperKind(h.name, h.cls), same = (names.get(plainName(h.name)) ?? []).filter((l) => FIT[kind].includes(l.kind));
    if (kind === "other") { not.push({ s: h.s, why: "not a stock or fund" }); continue; }
    if (!same.length) { not.push({ s: h.s, why: "no such name" }); continue; }
    const letter = classLetter(h.cls) || classLetter(h.name), fit = same.filter((l) => { const o = classLetter(l.name); return !letter || !o ? true : o === letter; }), exact = letter ? fit.filter((l) => classLetter(l.name) === letter) : fit, left = exact.length ? exact : fit;
    if (left.length !== 1) { not.push({ s: h.s, why: left.length ? "several listings of that name" : "no such name" }); continue; }
    const [l] = left;
    if (h.ref != null && l.close != null) {
      if (Math.abs(h.ref / l.close - 1) > PRICE_NEAR) { not.push({ s: h.s, why: "the price does not agree" }); continue; }
      matched.push({ s: h.s, id: l.id, symbol: l.symbol, how: "name and price" });
    } else matched.push({ s: h.s, id: l.id, symbol: l.symbol, how: "name" });
  }
  // One listing, one holding: when two numbers claim the same ticker by name, the one whose price agrees keeps it, else none does.
  const claims = new Map<string, Match[]>();
  for (const m of matched) (claims.get(m.id) ?? claims.set(m.id, []).get(m.id)!).push(m);
  const out: Match[] = [];
  for (const l of claims.values()) {
    const sure = l.filter((m) => m.how !== "name"), keep = l.length === 1 ? l : sure.length === 1 ? sure : [];
    out.push(...keep);
    for (const m of l) if (!keep.includes(m)) not.push({ s: m.s, why: "several listings of that name" });
  }
  return { matched: out.sort((a, b) => a.s - b.s), not: not.sort((a, b) => a.s - b.s) };
}
/** The matches to be read by hand, by lot. */
export const nameLot = (matched: readonly Match[], n = NAME_LOT): Match[] => [...matched].map((m) => [createHash("sha256").update(`fund1 names 2026-12-30|${m.s}`).digest("hex"), m] as const).sort((a, b) => (a[0] < b[0] ? -1 : 1)).slice(0, n).map(([, m]) => m);

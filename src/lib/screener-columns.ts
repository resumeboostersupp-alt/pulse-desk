// tabs18 (screener4's hand-back, Screener item 5): the Unusual moves table's last column filters, its phone layout and
// "new today / dropped today" for each saved preset. Pure; the table is src/components/screener-table.tsx. Everything
// here runs in the browser on the rows already loaded: no server read, nothing stored outside this browser.
import type { ScreenLine } from "./daily-tabs.ts";

/** Filters on the columns daily-tabs' ScreenFilters has none for: the stock (symbol or name), Today and Past month. */
export type ColumnFilters = {
  /** Symbol or name contains this (case ignored); "" = no filter. */
  text: string;
  /** Today's move at least / at most (fractions); null = no bound. */
  ret1Min: number | null;
  ret1Max: number | null;
  /** The past month's move at least / at most (fractions); null = no bound. */
  ret20Min: number | null;
  ret20Max: number | null;
};

export const NO_COLUMN_FILTERS: ColumnFilters = { text: "", ret1Min: null, ret1Max: null, ret20Min: null, ret20Max: null };

const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

/** Whether a row passes the column filters. A bound on a figure the row lacks leaves the row out. */
export function passesColumns(r: ScreenLine, f: ColumnFilters): boolean {
  const t = f.text.trim().toLowerCase();
  if (t && !r.symbol.toLowerCase().includes(t) && !r.name.toLowerCase().includes(t)) return false;
  const within = (v: number | null, lo: number | null, hi: number | null) => (lo == null && hi == null) || (fin(v) && (lo == null || v >= lo) && (hi == null || v <= hi));
  return within(r.ret1, f.ret1Min, f.ret1Max) && within(r.ret20, f.ret20Min, f.ret20Max);
}

export function columnFiltersOn(f: ColumnFilters): number {
  return (f.text.trim() ? 1 : 0) + [f.ret1Min, f.ret1Max, f.ret20Min, f.ret20Max].filter((x) => x != null).length;
}

const bound = (x: unknown): number | null => (fin(x) && x >= -10 && x <= 100 ? x : null);

/**
 * The column filters saved with each preset, by preset name, from the same localStorage list (PRESETS_KEY): a preset
 * saved before tabs18 has none. daily-tabs' parsePresets reads the rest of each preset and ignores this field.
 */
export function parsePresetColumns(text: string | null | undefined): Record<string, ColumnFilters> {
  let raw: unknown;
  try {
    raw = text ? JSON.parse(text) : null;
  } catch {
    return {};
  }
  if (!Array.isArray(raw)) return {};
  const out: Record<string, ColumnFilters> = {};
  for (const p of raw.slice(0, 40)) {
    const name = typeof p?.name === "string" ? p.name.trim().slice(0, 40) : "";
    const c = p?.columns;
    if (!name || !c || typeof c !== "object") continue;
    out[name] = { text: typeof c.text === "string" ? c.text.slice(0, 40) : "", ret1Min: bound(c.ret1Min), ret1Max: bound(c.ret1Max), ret20Min: bound(c.ret20Min), ret20Max: bound(c.ret20Max) };
  }
  return out;
}

// ------------------------------------------------------------------ new today / dropped today, per preset

/** Each preset's members on the scan days this browser saw, newest last, at most PRESET_DAYS_KEEP days. */
export type PresetDays = Record<string, Array<{ day: string; s: string[] }>>;
export const PRESET_DAYS_KEY = "pulse-desk-screener-preset-days";
export const PRESET_DAYS_KEEP = 3;
const MAX_MEMBERS = 600;

export function parsePresetDays(text: string | null | undefined): PresetDays {
  let raw: unknown;
  try {
    raw = text ? JSON.parse(text) : null;
  } catch {
    return {};
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: PresetDays = {};
  for (const [name, days] of Object.entries(raw as Record<string, unknown>).slice(0, 40)) {
    if (!Array.isArray(days)) continue;
    const ok = days
      .filter((d): d is { day: string; s: string[] } => !!d && typeof d.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d.day) && Array.isArray(d.s))
      .map((d) => ({ day: d.day, s: d.s.filter((x): x is string => typeof x === "string").slice(0, MAX_MEMBERS) }))
      .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
      .slice(-PRESET_DAYS_KEEP);
    if (ok.length) out[name.slice(0, 40)] = ok;
  }
  return out;
}

/** The store with `day`'s members of preset `name` written (today's replaced), older days kept up to the limit; presets not in `names` dropped. */
export function rememberPresetDay(store: PresetDays, names: readonly string[], name: string, day: string, members: readonly string[]): PresetDays {
  const keep = new Set(names);
  const out: PresetDays = {};
  for (const [n, days] of Object.entries(store)) if (keep.has(n)) out[n] = days;
  const days = (out[name] ?? []).filter((d) => d.day !== day);
  out[name] = [...days, { day, s: [...members].sort().slice(0, MAX_MEMBERS) }].sort((a, b) => (a.day < b.day ? -1 : 1)).slice(-PRESET_DAYS_KEEP);
  return out;
}

/**
 * What changed in a preset's list against the newest earlier scan day this browser kept for it: the names new today
 * and the names dropped. `basis` null: no earlier day kept (the first look), so nothing is called new.
 */
export function presetChange(store: PresetDays, name: string, day: string, members: readonly string[]): { basis: string | null; added: string[]; dropped: string[] } {
  const before = [...(store[name] ?? [])].filter((d) => d.day < day).at(-1) ?? null;
  if (!before) return { basis: null, added: [], dropped: [] };
  const was = new Set(before.s);
  const now = new Set(members);
  return { basis: before.day, added: [...now].filter((s) => !was.has(s)).sort(), dropped: [...was].filter((s) => !now.has(s)).sort() };
}

// ------------------------------------------------------------------ the phone layout

/** The table's columns a phone can show beside symbol, price, change and reading (one at a time; the rest fold). */
export const PHONE_EXTRA = ["ret20", "driversAgree", "ahMove", "squeezeScore", "dtc", "pilePct", "catalystIn"] as const;
export type PhoneExtra = (typeof PHONE_EXTRA)[number];
export const PHONE_COL_KEY = "pulse-desk-screener-phone-column";
/** How many rows each "Show more" adds on a phone (the first draw is PHONE_FIRST). */
export const PHONE_PAGE = 40;
/** tabs35: a phone starts with the top 15 rows (40 cards made Unusual moves 13,310 px tall in the live check); each "Show more" adds PHONE_PAGE. */
export const PHONE_FIRST = 15;

export function phoneColumnOf(text: string | null | undefined): PhoneExtra {
  return (PHONE_EXTRA as readonly string[]).includes(text ?? "") ? (text as PhoneExtra) : "ret20";
}

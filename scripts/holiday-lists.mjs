// Exchange holiday lists, merged across reads (lists1, 2026-12-20). Pure. The official calendars publish one year at a
// time (NSE's and TWSE's) or a rolling two or three (Hong Kong's), so a list rebuilt in December may hold only the next
// year: written alone, it would lose the rest of this year (TWSE's read of 2026-12-07 held 2027 only, so Taipei's
// December 2026 holidays became "not known"). A fresh list therefore replaces the kept list's days only inside its own
// years, and the two are joined when they meet or overlap. A source that did not answer keeps the kept list.

const yearStart = (d) => `${d.slice(0, 4)}-01-01`;
const dayBefore = (d) => new Date(Date.parse(`${d}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

/** One exchange's list: the kept one and a fresh read (either may be missing). */
export function mergeHolidayList(kept, fresh) {
  if (!fresh || !Array.isArray(fresh.days) || !fresh.days.length) return kept ?? null;
  if (!kept) return fresh;
  const freshFrom = fresh.from ?? yearStart(fresh.days[0]);
  // A gap between the two (the kept list ends more than a day before the fresh one starts) leaves days not known:
  // the fresh list stands alone.
  if (kept.through < dayBefore(freshFrom)) return fresh;
  const checked = fresh.checked ?? kept.checked;
  const days = [...new Set([...kept.days.filter((d) => d < freshFrom || d > fresh.through), ...fresh.days])].sort();
  const from = kept.from == null || fresh.from == null ? undefined : kept.from < fresh.from ? kept.from : fresh.from;
  const through = kept.through > fresh.through ? kept.through : fresh.through;
  return { source: fresh.source, days, ...(from ? { from } : {}), through, ...(checked ? { checked } : {}) };
}

/** Every exchange in either set, merged. */
export function mergeHolidayLists(kept, fresh) {
  const out = {};
  for (const code of [...new Set([...Object.keys(kept ?? {}), ...Object.keys(fresh ?? {})])].sort()) {
    const m = mergeHolidayList(kept?.[code], fresh?.[code]);
    if (m) out[code] = m;
  }
  return out;
}

/** The kept lists from the generated file's text (src/lib/world-holidays-data.ts). */
export function parseHolidayFile(text) {
  const at = text.indexOf("> = ");
  if (at < 0) throw new Error("not the generated holiday file");
  return JSON.parse(text.slice(at + 4).trim().replace(/;\s*$/, ""));
}

/**
 * One year's no-trading days from TWSE's own schedule page (www.twse.com.tw .../holidaySchedule?date=YYYY0101):
 * { stat: "ok", data: [["YYYY-MM-DD", name, note], ...] }. The open API's rule: rows naming a first or last trading day
 * are sessions; every other row is a day without trading. Null unless the page answered for that year.
 */
export function twseYearDays(json, year) {
  if (!json || json.stat !== "ok" || !Array.isArray(json.data)) return null;
  const days = json.data
    .filter((r) => Array.isArray(r) && typeof r[0] === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r[0]) && r[0].startsWith(`${year}-`) && !/(開始|最後)交易日/.test(String(r[1] ?? "")))
    .map((r) => r[0]);
  return days.length ? [...new Set(days)].sort() : null;
}

// Small pure helpers shared by the free context readers (weather-live, hazards, rates-extra, activity-index).

/** A finite number from a number or numeric string, else null. "", "null", "M", "MM" and NaN are null. */
export function num(x: unknown): number | null {
  if (typeof x === "number") return Number.isFinite(x) ? x : null;
  if (typeof x !== "string") return null;
  const t = x.trim().replace(/,/g, "");
  if (!t || !/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Splits one CSV line, honouring double quotes. */
export function csvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      out.push(cur);
      cur = "";
    } else cur += c;
  }
  out.push(cur);
  return out;
}

export const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const addDaysIso = (date: string, n: number) => isoDay(Date.parse(`${date}T00:00:00Z`) + n * 86400_000);

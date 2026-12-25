// models6 (prediction models audit, round 6 of 40, 2026-12-25): why the forward weather log has no NBM or HRRR row for a
// station-day. On 2026-12-22 and 2026-12-23 the 17Z write stored the crowd and the Weather Service rows at all seven
// stations and neither model voice, and the run's note could not say why: an Open-Meteo answer whose NBM day was short
// left no note at all (only HRRR's was noted), and neither note said how short. This names each missing voice with the
// hours it had. Notes only: no figure, rule or row of the registered log (2026-12-02-weather-forward-nbm) changes.
// Pure. Not advice.
//
// IMPORTS: none, so the node test runs this file.

/** The hours of the climate day `date` (standard-time stamps "YYYY-MM-DDTHH:MM") that carry a finite figure. */
export function hoursWithFigure(times: unknown, values: unknown, date: string): { hours: number; finite: number } {
  if (!Array.isArray(times) || !Array.isArray(values)) return { hours: 0, finite: 0 };
  let hours = 0;
  let finite = 0;
  times.forEach((stamp, i) => {
    if (typeof stamp !== "string" || !stamp.startsWith(`${date}T`)) return;
    hours += 1;
    const v = values[i];
    if (typeof v === "number" && Number.isFinite(v)) finite += 1;
  });
  return { hours, finite };
}

/**
 * One note per model voice that has no figure for the day: "<station> nbm incomplete (18 of 24 hours)", or
 * "(no hours)" when the answer held none. A voice with a figure adds nothing.
 */
export function modelVoiceNotes(station: string, date: string, hourly: Record<string, unknown> | null | undefined, figures: { nbm: number | null; hrrr: number | null }): string[] {
  const h = hourly ?? {};
  const out: string[] = [];
  for (const [voice, key] of [["nbm", "temperature_2m_ncep_nbm_conus"], ["hrrr", "temperature_2m_ncep_hrrr_conus"]] as const) {
    if (figures[voice] != null) continue;
    const { hours, finite } = hoursWithFigure(h.time, h[key], date);
    out.push(`${station} ${voice} incomplete (${hours ? `${finite} of ${hours} hours` : "no hours"})`);
  }
  return out;
}

/** The note for an Open-Meteo answer that failed without a refusal, with the error's own words (at most 80 characters). */
export function unavailableNote(station: string, error: unknown): string {
  const words = error instanceof Error ? error.message : String(error);
  return `${station} open-meteo unavailable: ${words.replace(/\s+/g, " ").trim().slice(0, 80)}`;
}

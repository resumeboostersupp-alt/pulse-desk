// models2: the read behind wx-fwd-shift-v1 (register 2026-12-24-models2-weather-voices-station-shift-forward): each NBM
// and HRRR voice's own settled forward-log rows at each station. Read only; no request.
import type { Sql } from "@/lib/db";
import { models2Params } from "./params.ts";
import type { VoiceMiss } from "./voice-shift.ts";

/**
 * models2: each NBM and HRRR voice's own settled rows at each station for climate dates D-22 to D-2 (wx-fwd-shift-v1),
 * keyed "<station>|<voice>". Only rows settled with a reading before `now`. A failed read gives none (the shifted voice
 * then says why it is silent); it never stops the frozen rows.
 */
export async function voiceMisses(sql: Sql, date: string, now: number): Promise<Map<string, VoiceMiss[]>> {
  const out = new Map<string, VoiceMiss[]>();
  const from = new Date(Date.parse(`${date}T00:00:00Z`) - (models2Params.voices.windowDays + 1) * 86400_000).toISOString().slice(0, 10);
  const to = new Date(Date.parse(`${date}T00:00:00Z`) - 2 * 86400_000).toISOString().slice(0, 10);
  try {
    const rows = await sql<{ subject: string; slot: string; center: string | null; reading: string | null; graded_at: string }>`
      select subject, slot, detail->>'center' as center, outcome->>'reading' as reading, to_char(graded_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as graded_at
      from estimates where kind = 'weather-fwd' and slot >= ${from} and slot <= ${to} and graded_at is not null and graded_at < ${new Date(now).toISOString()}::timestamptz
        and (subject like '%|nbm' or subject like '%|hrrr') limit 2000`;
    for (const r of rows) {
      const center = Number(r.center);
      const reading = Number(r.reading);
      if (r.center == null || r.reading == null || !Number.isFinite(center) || !Number.isFinite(reading)) continue;
      const list = out.get(r.subject) ?? [];
      list.push({ slot: String(r.slot), center, reading, gradedAt: r.graded_at });
      out.set(r.subject, list);
    }
  } catch {
    // none: every shifted voice says it has too few misses
  }
  return out;
}

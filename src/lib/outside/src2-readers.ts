// Outside reads from the free sources round 2 store (2026-12-25): the kept copy only (the collector reads the host),
// so a question page makes no new outside request. Context only: no chance is set.
//   mosReader   station high and low temperature questions: the GFS MOS (MAV) high or low for that station and date
import type { OutsideRead, OutsideReader } from "./types.ts";
import { matchTempQuestion } from "./nws.ts";
import { MOS_PAGE, mosFor, type MosStation } from "../src2/parse.ts";

const server = () => import("../src2.server.ts");

/** Pure: the read for one temperature question from a kept station block. */
export function mosRead(kind: "high" | "low", date: string, stationName: string, s: MosStation | null | undefined, readAt: string): OutsideRead | null {
  const t = mosFor(s, kind, date);
  if (!t || !s) return null;
  return {
    id: "nws-gfs-mos",
    source: "NOAA National Weather Service (GFS MOS)",
    url: MOS_PAGE,
    label: `GFS MOS forecast ${kind} at ${stationName} for ${date}`,
    value: `${t.f}°F`,
    detail: `From the ${s.cycle.slice(11, 13)}:00 UTC GFS run of ${s.cycle.slice(0, 10)}, tuned to this station by NOAA's model output statistics. MOS's ${kind} covers the ${kind === "high" ? "daytime hours (7 am to 7 pm local standard time)" : "night (7 pm to 8 am local standard time)"}, which can differ from the calendar-day ${kind} the question settles on. Context, not a chance.`,
    asOf: readAt,
  };
}

export const mosReader: OutsideReader = async (question, now) => {
  try {
    const m = matchTempQuestion(question, now);
    if (!m) return [];
    const v = await (await server()).loadMos({ storeOnly: true });
    const s = v.data?.rows.find((x) => x.id === m.station.id);
    const r = v.readAt ? mosRead(m.kind, m.date, m.station.name, s, v.readAt) : null;
    return r ? [r] : [];
  } catch {
    return [];
  }
};

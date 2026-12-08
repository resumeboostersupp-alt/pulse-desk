// Outside reads from the sources round 3 stores (2026-12-08): each reads the kept copy only (the collector reads the
// hosts), so a question page makes no new outside request. Context only: no reader here sets a chance.
//   nbmTextReader      temperature questions: the National Blend's station high or low with its spread (NBM text)
//   nhsnReader         flu, COVID-19 and RSV hospital admission questions: CDC NHSN's weekly national count
//   blsDatesReader     CPI, jobs, PPI and JOLTS questions: when the next BLS release comes out (dates from FRED)
//   mptReader          Fed decision questions: the Atlanta Fed tracker's cut and hike odds for the nearest quarter
import type { OutsideReader, OutsideRead } from "./types.ts";
import { matchTempQuestion } from "./nws.ts";
import { matchRespQuestion, respRead } from "./nhsn-resp.ts";
import { blsDateRead, matchBlsRelease } from "./bls-dates-fred.ts";
import { isFedDecisionQuestion } from "./fed-futures.ts";
import { MPT_PAGE, type MptRead } from "./atlanta-mpt.ts";
import { NBM_PAGE, nbmFor, type NbmStation } from "./nbm-text.ts";

const server = () => import("../sources3.server.ts");

/** Pure: the read for one temperature question from a kept station bulletin. */
export function nbmRead(kind: "high" | "low", date: string, stationName: string, s: NbmStation | null | undefined, readAt: string): OutsideRead | null {
  const t = nbmFor(s, kind, date);
  if (!t || !s) return null;
  return {
    id: "nbm-text",
    source: "NOAA National Blend of Models (station text)",
    url: NBM_PAGE,
    label: `Blend's forecast ${kind} at ${stationName} for ${date}`,
    value: `${t.f}°F${t.sd != null ? ` ± ${t.sd}°F (one standard deviation)` : ""}`,
    detail: `From the blend's ${s.cycle.slice(11, 13)}:00 UTC run of ${s.cycle.slice(0, 10)}. The blend's ${kind} covers the ${kind === "high" ? "daytime hours (to 00 UTC)" : "night ending at 12 UTC"}, which can differ from the calendar-day ${kind} the question settles on. Context, not a chance.`,
    asOf: readAt,
  };
}

export const nbmTextReader: OutsideReader = async (question, now) => {
  try {
    const m = matchTempQuestion(question, now);
    if (!m) return [];
    const v = await (await server()).loadNbm({ storeOnly: true });
    const s = v.data?.stations.find((x) => x.id === m.station.id);
    const r = v.readAt ? nbmRead(m.kind, m.date, m.station.name, s, v.readAt) : null;
    return r ? [r] : [];
  } catch {
    return [];
  }
};

export const nhsnReader: OutsideReader = async (question) => {
  try {
    const virus = matchRespQuestion(question);
    if (!virus) return [];
    const v = await (await server()).loadNhsn({ storeOnly: true });
    const r = v.data && v.readAt ? respRead(virus, v.data, v.readAt) : null;
    return r ? [r] : [];
  } catch {
    return [];
  }
};

export const blsDatesReader: OutsideReader = async (question, now) => {
  try {
    const key = matchBlsRelease(question);
    if (!key) return [];
    const { view, next } = await (await server()).blsNext({ now });
    const r = view.readAt ? blsDateRead(key, next, view.readAt) : null;
    return r ? [r] : [];
  } catch {
    return [];
  }
};

/** Pure: the read for a Fed decision question from the kept tracker estimates. */
export function mptRead(m: MptRead, readAt: string): OutsideRead | null {
  const c = m.contracts[0];
  if (!c || (c.cut == null && c.hike == null)) return null;
  const p = (x: number | null) => (x == null ? "–" : `${x < 1 && x > 0 ? x.toFixed(1) : x.toFixed(0)}%`);
  return {
    id: "atlanta-mpt",
    source: "Atlanta Fed Market Probability Tracker",
    url: MPT_PAGE,
    label: `SOFR options: 25 bp cut or hike for the quarter from ${c.start}`,
    value: `cut ${p(c.cut)}, hike ${p(c.hike)}`,
    detail: `Estimated by the Atlanta Fed on ${m.asOf} from options on three-month SOFR futures, against the then-current target range${m.targetRange ? ` (${m.targetRange} basis points)` : ""}. It is about the average rate over the three months from ${c.start}, not one meeting's decision, so it is a second view beside fed funds futures, not the same question. Context, not a chance.`,
    asOf: readAt,
  };
}

export const mptReader: OutsideReader = async (question) => {
  try {
    if (!isFedDecisionQuestion(question)) return [];
    const v = await (await server()).loadMpt({ storeOnly: true });
    const r = v.data && v.readAt ? mptRead(v.data, v.readAt) : null;
    return r ? [r] : [];
  } catch {
    return [];
  }
};

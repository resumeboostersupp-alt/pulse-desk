// Outside reads from the free sources round 1 stores (2026-12-24): each reads the kept copy only (the collector reads
// the hosts), so a question page makes no new outside request. Context only: neither reader sets a chance.
//   cflmiReader         US unemployment rate questions: the Chicago Fed's real-time forecast of the BLS rate
//   rocketLaunchReader  "will <rocket> launch by <date>" questions: RocketLaunch.Live's listing, beside Launch Library 2
import type { OutsideRead, OutsideReader, OutsideQuestion } from "./types.ts";
import { matchBlsQuestion } from "./bls.ts";
import { matchLaunchQuestion, type Vehicle } from "./launches.ts";
import { CFLMI_PAGE, cflmiLatest, monthWords, RLL_PAGE, type CflmiMonth, type RllLaunch } from "../src1/parse.ts";

const server = () => import("../src1.server.ts");

/** Pure: the read for an unemployment-rate question from the kept table. */
export function cflmiRead(rows: readonly CflmiMonth[], readAt: string): OutsideRead | null {
  const { latest, previous } = cflmiLatest(rows);
  if (!latest || latest.forecast == null) return null;
  return {
    id: "chicagofed-cflmi",
    source: "Federal Reserve Bank of Chicago (Labor Market Indicators)",
    url: CFLMI_PAGE,
    label: `Chicago Fed's real-time forecast of the unemployment rate for ${monthWords(latest.month)}`,
    value: `${latest.forecast.toFixed(2)}%`,
    detail: `The bank's own forecast, made from its layoffs and hiring rates before the jobs report${previous?.forecast != null ? `; for ${monthWords(previous.month)} it said ${previous.forecast.toFixed(2)}%` : ""}. The BLS rounds the rate to one decimal. Context beside the price, not a chance.`,
    asOf: readAt,
  };
}

/** Pure: the listed launch for a vehicle, matched on the vehicle's name the way Launch Library's are. */
export function rllForVehicle(launches: readonly RllLaunch[], v: Vehicle): RllLaunch | null {
  return launches.find((l) => (l.vehicle != null && (v.prefix.test(l.vehicle) || v.words.test(l.vehicle))) || v.prefix.test(l.name)) ?? null;
}

/** Pure: the read for a by-date launch question, or null when the vehicle is not among the next five listed. */
export function rllRead(q: OutsideQuestion, launches: readonly RllLaunch[], v: Vehicle, deadline: number | null, readAt: string): OutsideRead | null {
  const l = rllForVehicle(launches, v);
  if (!l) return null;
  const when = l.at ? `${l.at.slice(0, 16).replace("T", " ")} UTC` : l.day ? `${l.day} (no time set)` : l.dateText ?? "no date set";
  const t = l.at ? Date.parse(l.at) : l.day ? Date.parse(`${l.day}T23:59:59Z`) : NaN;
  const side = deadline != null && Number.isFinite(t) ? (t <= deadline ? " That is before the question's deadline." : " That is after the question's deadline.") : "";
  return {
    id: "rocketlaunch-live",
    source: "RocketLaunch.Live",
    url: RLL_PAGE,
    label: `RocketLaunch.Live's listing for the next ${v.name} launch`,
    value: `${l.name}: ${when}`,
    detail: `A second launch schedule beside Launch Library 2${l.location ? `, from ${l.location}` : ""}.${side} Listed dates slip often; a schedule is not a chance.`,
    asOf: readAt,
  };
}

export const cflmiReader: OutsideReader = async (question) => {
  try {
    if (matchBlsQuestion(question)?.topic !== "unemployment") return [];
    const v = await (await server()).loadCflmi({ storeOnly: true });
    const r = v.data && v.readAt ? cflmiRead(v.data.rows, v.readAt) : null;
    return r ? [r] : [];
  } catch {
    return [];
  }
};

export const rocketLaunchReader: OutsideReader = async (question, now) => {
  try {
    const m = matchLaunchQuestion(question, now);
    if (!m || m.kind !== "by-date") return [];
    const v = await (await server()).loadRocketLaunch({ storeOnly: true });
    const r = v.data && v.readAt ? rllRead(question, v.data.rows, m.vehicle, m.deadline, v.readAt) : null;
    return r ? [r] : [];
  } catch {
    return [];
  }
};

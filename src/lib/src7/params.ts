// src7 (sources, round 7 of 20, 2026-12-27): the frozen figures of the more-stations Weather record (register
// 2026-12-27-src7-weather-more-stations-nbm-forward), set before any row exists. A change to any figure here is a new
// registered version with its expected answer first. Nothing here was fitted on any outcome. Not advice.
//
// IMPORTS: type-only, so the node test runs this file.
import type { CityDef } from "../weather.functions.ts";

export const src7Params = {
  more: {
    registerId: "2026-12-27-src7-weather-more-stations-nbm-forward",
    version: "wx-more-v1",
    /** The estimates kind (graded by the crowd grader from Kalshi's own settlement, after every crowd ticker). */
    kind: "wx-more",
    group: "Weather more",
    /** The switch (off until the dry read and mode=src7-wx-more-on) and the board read's own kept copies. */
    modeKey: "src7-wx-more-mode",
    keptKey: "src7-wx-more-kept",
    inputsKey: "src7-wx-more-inputs",
    /** At most this many wx-more tickers a crowd-grader run (they take only the slots the crowd rows leave). */
    gradeRows: 300,
    /** Contracts closing within this many days are written (the crowd writer's own rule). */
    soonDays: 45,
    dueAfterCloseMs: 2 * 3600_000,
  },
} as const;

/**
 * Kalshi's daily temperature series the Weather page does not show (series, latitude, longitude, kind, place, station,
 * standard-time offset), at stations already in the site's station list (outside/nws.ts STATIONS). A series that lists
 * no event writes nothing and the dry read and the check say so.
 */
export const MORE_CITIES: readonly CityDef[] = [
  ["KXHIGHNY", 40.78, -73.97, "high", "New York Central Park", "KNYC", 5],
  ["KXHIGHDEN", 39.85, -104.66, "high", "Denver International", "KDEN", 7],
  ["KXHIGHPHIL", 39.87, -75.23, "high", "Philadelphia International", "KPHL", 5],
  ["KXLOWTCHI", 41.79, -87.75, "low", "Chicago Midway", "KMDW", 6],
  ["KXLOWTMIA", 25.8, -80.29, "low", "Miami International", "KMIA", 5],
  ["KXLOWTAUS", 30.19, -97.67, "low", "Austin-Bergstrom", "KAUS", 6],
  ["KXLOWTLAX", 33.94, -118.41, "low", "Los Angeles International", "KLAX", 8],
  ["KXLOWTDEN", 39.85, -104.66, "low", "Denver International", "KDEN", 7],
  ["KXLOWTPHIL", 39.87, -75.23, "low", "Philadelphia International", "KPHL", 5],
];

// tests3: what the site's own calendar and station days say, printed for research/tests/second/round3_key.py.
//   node --experimental-strip-types research/tests/round3-key-site.mjs <out.json>
import { writeFileSync } from "node:fs";
import { nyseHalfDays, nyseHolidays, isSession } from "../../src/lib/nyse-calendar.ts";
import { CLIMATE_STATIONS, addDays, dayEndsAt, stationToday } from "../../src/lib/climate-days.ts";
const holidays = [], halfDays = [], sessions = [], stations = {};
for (let y = 2013; y <= 2026; y++) { holidays.push(...nyseHolidays(y)); halfDays.push(...nyseHalfDays(y)); }
for (let d = "2013-01-01"; d <= "2026-12-01"; d = addDays(d, 1)) if (isSession(d)) sessions.push(d);
for (const [s, { stdOffset }] of Object.entries(CLIMATE_STATIONS)) for (let d = "2025-12-01"; d < "2026-12-01"; d = addDays(d, 1)) {
  const end = dayEndsAt(d, stdOffset), start = dayEndsAt(addDays(d, -1), stdOffset);
  stations[`${s} ${d}`] = [start, end, stationToday(stdOffset, start), stationToday(stdOffset, end - 1), stationToday(stdOffset, end)];
}
writeFileSync(process.argv[2], JSON.stringify({ holidays, halfDays, sessions, stations }));

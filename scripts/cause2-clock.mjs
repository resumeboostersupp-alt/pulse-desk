// cause2: how the story times of the drawn windows spread over the half hour. Reads the parts of /api/jobs?cause=part from a
// folder outside the repository and writes counts only: no headline, no ticker, no request.
//   node --experimental-strip-types scripts/cause2-clock.mjs <parts dir> <out.json>
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { spreadBy, spreadOf } from "../src/lib/cause/story-clock.ts";

const [dir, out] = process.argv.slice(2), stories = new Map(); let windows = 0;
for (const f of readdirSync(dir).filter((x) => x.endsWith(".gz")).sort()) for (const w of JSON.parse(gunzipSync(readFileSync(`${dir}/${f}`)).toString("utf8")).windows) { if (!w.done) continue; windows++; for (const s of w.stories) stories.set(s.id, s); }
const all = [...stories.values()], ms = (s) => s.made * 1000, minuteOfHour = new Array(60).fill(0); for (const s of all) minuteOfHour[Math.floor(s.made / 60) % 60]++;
writeFileSync(out, `${JSON.stringify({ registerId: "2026-12-30-cause2-when-the-move-began", note: "Counts of story times, each story once. No headline, no price.", windowsRead: windows, all: spreadOf(all.map(ms)), minuteOfHour, bySite: spreadBy(all, (s) => s.src.split("|")[1] || "none", ms), byMonth: spreadBy(all, (s) => new Date(ms(s)).toISOString().slice(0, 7), ms) }, null, 1).replace(/\n\s+(-?\d+(?:\.\d+)?,?)(?=\n)/g, " $1")}\n`);

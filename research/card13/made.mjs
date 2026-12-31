// card13: made-up weather, contracts and trades in the shape of the real files, to try both programs on first.
//   node research/card13/made.mjs <folder> [cents a share the made-up price is wrong in our favour]
import { mkdirSync, writeFileSync } from "node:fs";
const [dir, gift = "0"] = process.argv.slice(2); mkdirSync(dir, { recursive: true });
let s = 13; const rnd = () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }, g = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
const CITY = { AUS: "KAUS", CHI: "KMDW", DEN: "KDEN", LAX: "KLAX", MIA: "KMIA", NY: "KNYC", PHIL: "KPHL" }, MON = "JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split(" "), M = ["gfs_seamless", "ecmwf_ifs025", "icon_seamless"];
const phi = (x) => { const t = 1 / (1 + 0.2316419 * Math.abs(x)), d = 0.3989423 * Math.exp((-x * x) / 2), p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return x > 0 ? 1 - p : p; };
const C = [], R = [], T = []; let id = 0;
for (const [c, st] of Object.entries(CITY)) {
  const bias = 2 * g(), hourly = {}, acis = [];
  for (let n = Date.UTC(2024, 1, 6) / 864e5; n <= Date.UTC(2025, 11, 31) / 864e5; n++) {
    const day = new Date(n * 864e5).toISOString().slice(0, 10), y = day.slice(0, 4), h = (hourly[y] ??= { time: [], ...Object.fromEntries(M.map((m) => [`temperature_2m_previous_day1_${m}`, []])) });
    const base = 65 - 20 * Math.cos((2 * Math.PI * (n % 365)) / 365) + 5 * g(), sees = M.map(() => base + 1.5 * g()), high = Math.round(base + bias + 1.5 * g());
    for (let k = 0; k < 24; k++) { h.time.push(`${day}T${String(k).padStart(2, "0")}:00`); M.forEach((m, i) => h[`temperature_2m_previous_day1_${m}`].push(rnd() < 0.0002 ? null : Math.round(10 * (sees[i] - 0.3 * Math.abs(k - 14))) / 10)); }
    acis.push([day, rnd() < 0.005 ? "M" : String(high)]);
    if (day < "2024-03-01" || day > "2025-11-24") continue;
    const low = Math.round(base + bias) - 4, event = `KXHIGH${c}-${day.slice(2, 4)}${MON[+day.slice(5, 7) - 1]}${day.slice(8)}`, sold = [["-inf", low - 1, `T${low}`], ...[0, 2, 4, 6].map((k) => [low + k, low + k + 1, `B${low + k + 0.5}`]), [low + 8, "inf", `T${low + 7}`]];
    for (const [a, b, name] of sold) {
      const t = `${event}-${name}`, lo = a === "-inf" ? -Infinity : a, hi = b === "inf" ? Infinity : b; C.push([t, c, day, a, b].join("\t")); if (rnd() > 0.004) R.push(`${t}\t${high >= lo && high <= hi ? "yes" : "no"}`);
      const fair = phi((hi + 0.5 - base - bias) / 1.6) - phi((lo - 0.5 - base - bias) / 1.6); // the made-up price knows more than the three forecasts
      for (let k = 0; k < 6; k++) { const side = rnd() < 0.5 ? "yes" : "no", p = Math.round(100 * ((side === "yes" ? fair : 1 - fair) + 0.06 * g()) + 1 - +gift); if (p >= 1 && p <= 99) T.push([t, side, p, 1 + Math.floor(100 * rnd()), Date.parse(`${day}T01:00:00Z`) + Math.floor(5 * 3600e3 * rnd()), `id${String(id++).padStart(8, "0")}`].join("\t")); }
    }
  }
  for (const y of ["2024", "2025"]) writeFileSync(`${dir}/weather-bias-om-${st}-${y}.json`, JSON.stringify({ hourly: hourly[y] }));
  writeFileSync(`${dir}/weather-bias-acis-${st}.json`, JSON.stringify({ data: acis }));
}
writeFileSync(`${dir}/contracts.tsv`, C.sort().join("\n") + "\n"); writeFileSync(`${dir}/results.tsv`, R.sort().join("\n") + "\n"); writeFileSync(`${dir}/trades.tsv`, T.sort().join("\n") + "\n");

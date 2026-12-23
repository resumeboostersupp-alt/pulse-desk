// charts2: fixture bars for the price chart's tests (price-plot.test.ts, lwc-smoke.test.ts): five New York sessions of
// 5-minute bars added up to 30-minute bars, as CAL's 5D chart is drawn. Test-only; nothing in the site imports it.
import { CHART_TOKENS, type Palette } from "./chart-palette.ts";
import type { PricePlotInput } from "./price-plot.ts";
import { aggregateBars, sessionAxis, withBreaks, type AxisBar } from "./session-axis.ts";
import { chartRows } from "./chart-rows.ts";

export const MIN = 60_000;
export const TZ = "America/New_York";
/** A fake palette: each token's colour is a distinct hex, so a drawn colour names the token it came from. */
export const PAL: Palette = Object.assign(Object.fromEntries(CHART_TOKENS.map((k, i) => [k, `#${(0x101010 + i * 0x050301).toString(16).slice(-6)}`])), { font: "Geist", scheme: "dark" as const }) as Palette;
export const tokenAt = (hex: string) => CHART_TOKENS.find((k) => PAL[k] === hex);

function fiveDays(): AxisBar[] {
  const out: AxisBar[] = [];
  for (const d of ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18"])
    for (let i = 0; i < 78; i++) {
      const c = 10 + Math.sin(out.length / 9) * 0.4 + out.length * 0.002;
      out.push({ t: Date.parse(`${d}T14:30:00Z`) + i * 5 * MIN, o: c - 0.01, h: c + 0.03, l: c - 0.03, c, v: i === 77 ? 900_000 : 10_000 + i * 50 });
    }
  return out;
}

export function fixtureInput(over: Partial<PricePlotInput> = {}): PricePlotInput {
  const read = fiveDays();
  const bars = aggregateBars(read, 30 * MIN, 5 * MIN, TZ);
  const rows = chartRows(bars as never, bars.length);
  const axis = sessionAxis(rows, { barMs: 30 * MIN, tz: TZ, weekdays: true });
  const data = withBreaks(rows.map((r) => ({ ...r, vAvg: 12_000 })), axis) as PricePlotInput["data"];
  return {
    key: "CAL|5D|1800000",
    data,
    barMs: 30 * MIN,
    tz: TZ,
    weekdays: true,
    span: "5D",
    zoneLabel: "ET",
    until: null,
    candles: true,
    log: false,
    yd: 2,
    lines: [{ id: "sma20", key: "sma20", color: "series-amber", width: 2 }],
    bollinger: false,
    donchian: false,
    ichimoku: false,
    squeezeRuns: [],
    breakMarks: [],
    cmp: false,
    rel: false,
    fan: null,
    windowZone: null,
    hl52: null,
    pivots: null,
    fibs: [],
    prevClose: { price: 10.1, words: "previous session close 10.10" },
    last: { price: rows[rows.length - 1].c, ref: 10.1, digits: 3 },
    profile: [],
    verdict: null,
    ahead: null,
    sessionBands: [],
    sessionNames: { pre: "Pre-market", post: "After hours", overnight: "Overnight" },
    separators: axis.sessions.slice(1).map((s) => s.x - 0.5),
    vol: { cap: 200_000, barWord: "bar" },
    panes: [],
    onlyDays: null,
    dayOf: (t) => new Date(t).toISOString().slice(0, 10),
    liq: null,
    rings: [],
    ...over,
  };
}


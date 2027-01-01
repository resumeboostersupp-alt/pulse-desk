// kpm193: made-up bets whose true w is known, for the proof and the plan. No real price, chance or ending is in here. Pure.
import type { ShareRow } from "./share.ts";

export type World = { days: number; units: number; bets: number; /** how far our chance is from the price, as a spread */ apart: number; w: number;
  /** how far units of one day share their luck, 0 to 1 */ together: number; /** the gap between bid and ask: the middle is off by up to half of it */ gap?: number;
  /** news between the two prices, as a spread */ moves?: number; /** our chance already had that news when it was written: the early price was old */ knew?: boolean };
export function dice(seed: number) {
  let s = seed | 0;
  const u = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { u, n: () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u()) };
}
function below(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z)), p = 0.3989423 * Math.exp((-z * z) / 2) * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? 1 - p : p;
}
const clip = (x: number, room: number) => Math.min(room, Math.max(-room, x));
/** All bets of a unit hang on one draw. The truth is the later price + w x how far our chance was off it, news apart. */
export function madeUp(k: World, d: ReturnType<typeof dice>): ShareRow[] {
  const out: ShareRow[] = [];
  for (let day = 0; day < k.days; day++) {
    const shared = d.n(), units = Math.max(1, Math.round(k.units * (0.5 + d.u())));
    for (let g = 0; g < units; g++) {
      const luck = below(Math.sqrt(k.together) * shared + Math.sqrt(1 - k.together) * d.n()), lean = d.n(), news = d.n();
      for (let b = 0; b < k.bets; b++) {
        const late = 0.1 + 0.8 * d.u(), room = Math.min(late, 1 - late) * 0.95, differs = clip(k.apart * (0.8 * lean + 0.6 * d.n()), room);
        const moved = clip((k.moves ?? 0) * (0.8 * news + 0.6 * d.n()), room), early = late - moved, off = () => (k.gap ?? 0) * (d.u() - 0.5);
        out.push({ unit: `${day}|${g}`, day: String(day).padStart(4, "0"), p: k.knew ? late + differs : early + differs, early: early + off(), late: late + off(), yes: luck < late + k.w * differs });
      }
    }
  }
  return out;
}
